/* =============================================================
 * Banda - Cloudflare Worker per le notifiche push (100% gratuito)
 * -------------------------------------------------------------
 * Sostituisce le Cloud Functions di Firebase (che richiedono il
 * piano Blaze). Fa tre cose:
 *   - /api/subscribe   : registra la sottoscrizione push di un membro
 *                        in Cloudflare KV (chiave = email).
 *   - /api/unsubscribe : rimuove una sottoscrizione (endpoint).
 *   - /api/notify      : invia una notifica Web Push (VAPID) a tutti
 *                        i dispositivi iscritti, oppure solo a uno o
 *                        piu destinatari (campo "to").
 *
 * Variabili d'ambiente (segreti):
 *   VAPID_PUBLIC   (base64url, punto non compresso)
 *   VAPID_PRIVATE  (base64url, scalare a 32 byte)
 *   VAPID_SUBJECT  (mailto:...)
 * Binding KV:  SUBS
 * ============================================================= */
/* Note: usa le API globali di Cloudflare Workers: crypto, TextEncoder,
   atob/btoa. Nessuna importazione Node richiesta. */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...CORS } });
}

/* ---- Helpers base64url / JWK ---- */
function b64uToBytes(b64) {
  const s = b64.replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64u(bytes) {
  let bin = "";
  bytes = new Uint8Array(bytes);
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64uToB64(s) { return s.replace(/-/g, "+").replace(/_/g, "/"); }

/* Converte chiavi VAPID (base64url) in una JWK per Web Crypto. */
function vapidJwk(privateB64, publicB64) {
  const pub = b64uToBytes(publicB64);          // 65 byte: 04 | X(32) | Y(32)
  const d = b64uToBytes(privateB64);            // 32 byte
  const x = pub.slice(1, 33);
  const y = pub.slice(33, 65);
  return {
    kty: "EC",
    crv: "P-256",
    x: bytesToB64u(x),
    y: bytesToB64u(y),
    d: bytesToB64u(d)
  };
}

/* Riporta la firma ECDSA WebCrypto (r||s) nel formato JOSE (DER ASN.1). */
function derSignature(r, s) {
  function encInt(n) {
    let a = new Uint8Array(n);
    let i = 0;
    while (a[i] === 0 && i < a.length) i++;
    let slice = a.slice(i);
    if (slice[0] >= 0x80) slice = Uint8Array.from([0, ...slice]);
    return Uint8Array.from([0x02, slice.length, ...slice]);
  }
  const rr = encInt(r);
  const ss = encInt(s);
  return Uint8Array.from([0x30, rr.length + ss.length, ...rr, ...ss]);
}

async function signVapidJwt(env, audience) {
  const alg = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("jwk", vapidJwk(env.VAPID_PRIVATE, env.VAPID_PUBLIC), alg, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "ES256", typ: "JWT" };
  const payload = { aud: audience, exp: now + 12 * 3600, sub: env.VAPID_SUBJECT };
  const enc = (o) => bytesToB64u(new TextEncoder().encode(JSON.stringify(o)));
  const signingInput = enc(header) + "." + enc(payload);
  const sig = new Uint8Array(await crypto.subtle.sign(alg, key, new TextEncoder().encode(signingInput)));
  const der = derSignature(sig.slice(0, 32), sig.slice(32, 64));
  return signingInput + "." + bytesToB64u(der);
}

/* Invia una notifica Web Push a una singola sottoscrizione. */
async function sendToSubscription(sub, payload, env) {
  if (!sub || !sub.endpoint) return { ok: false, reason: "no-endpoint", permanent: true };
  let audience;
  try { audience = new URL(sub.endpoint).origin; } catch (e) { return { ok: false, reason: "bad-endpoint", permanent: true }; }

  const token = await signVapidJwt(env, audience);
  const headers = {
    TTL: "86400",
    Authorization: "vapid t=" + token + ", k=" + env.VAPID_PUBLIC,
    "Content-Type": "application/octet-stream",
    "Crypto-Key": "p256ecdsa=" + env.VAPID_PUBLIC
  };

  const body = encodeJson(payload, sub.keys && sub.keys.p256dh);

  try {
    const res = await fetch(sub.endpoint, { method: "POST", headers, body });
    if (res.status === 404 || res.status === 410) return { ok: false, reason: "gone", permanent: true };
    if (res.status >= 400) return { ok: false, reason: "http-" + res.status, permanent: false };
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: "fetch-error", permanent: false };
  }
}

/* ---- Encode del payload (supporta testi semplici; niente cifratura
   E2E: le notifiche arrivano "in chiaro" ma visibili solo dall'utente). */
function encodeJson(payload, p256dh) {
  return JSON.stringify({
    title: payload.title || "Banda",
    body: payload.body || "",
    icon: payload.icon || "./assets/icons/icon-192.png",
    badge: payload.badge || "./assets/icons/icon-192.png",
    tag: payload.tag || "banda-event",
    data: payload.data || {}
  });
}

function readJson(req) {
  return req.json().then((d) => d || {}).catch(() => ({}));
}

function emailOf(env, data) {
  const e = String(data.email || "").trim().toLowerCase();
  return e;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    // --- SUBSCRIBE ---
    if (request.method === "POST" && url.pathname === "/api/subscribe") {
      const data = await readJson(request);
      const email = emailOf(env, data);
      if (!email || !data.subscription || !data.subscription.endpoint) return json({ ok: false, error: "missing" }, 400);

      const key = "sub::" + email;
      let list = [];
      try { const raw = await env.SUBS.get(key); list = raw ? JSON.parse(raw) : []; } catch (e) {}
      const clean = list.filter((s) => s.endpoint !== data.subscription.endpoint);
      clean.push({ endpoint: data.subscription.endpoint, keys: data.subscription.keys || null });
      await env.SUBS.put(key, JSON.stringify(clean));
      return json({ ok: true });
    }

    // --- UNSUBSCRIBE ---
    if (request.method === "DELETE" && url.pathname === "/api/unsubscribe") {
      const data = await readJson(request);
      const email = emailOf(env, data);
      if (!email || !data.endpoint) return json({ ok: false, error: "missing" }, 400);
      const key = "sub::" + email;
      try {
        const raw = await env.SUBS.get(key);
        if (raw) {
          const list = JSON.parse(raw).filter((s) => s.endpoint !== data.endpoint);
          if (list.length) await env.SUBS.put(key, JSON.stringify(list));
          else await env.SUBS.delete(key);
        }
      } catch (e) {}
      return json({ ok: true });
    }

    // --- NOTIFY ---
    if (request.method === "POST" && url.pathname === "/api/notify") {
      const data = await readJson(request);
      const payload = data.payload || {};

      // Se specificati i destinatari, notifica solo a loro; altrimenti tutti.
      const targets = Array.isArray(data.to) && data.to.length
        ? data.to.map((e) => e.trim().toLowerCase()).filter(Boolean)
        : null;

      const subs = [];
      if (targets) {
        for (const email of targets) {
          try {
            const raw = await env.SUBS.get("sub::" + email);
            if (raw) subs.push(...JSON.parse(raw).map((s) => Object.assign({ email }, s)));
          } catch (e) {}
        }
      } else {
        try {
          const keys = await env.SUBS.list({ prefix: "sub::" });
          for (const k of keys.keys) {
            try {
              const raw = await env.SUBS.get(k.name);
              if (raw) subs.push(...JSON.parse(raw).map((s) => Object.assign({ email: k.name.replace("sub::", "") }, s)));
            } catch (e) {}
          }
        } catch (e) {}
      }

      const exclude = String(data.exclude || "").trim().toLowerCase();
      const results = await Promise.all(subs
        .filter((s) => !exclude || s.email !== exclude)
        .map((s) => sendToSubscription(s, payload, env)));

      // Pulisce le sottoscrizioni non piu valide.
      results.forEach((r, i) => {
        if (r.permanent && subs[i]) {
          let k = "sub::" + subs[i].email;
          env.SUBS.get(k).then((raw) => {
            if (!raw) return;
            const list = JSON.parse(raw).filter((s) => s.endpoint !== subs[i].endpoint);
            if (list.length) env.SUBS.put(k, JSON.stringify(list)); else env.SUBS.delete(k);
          }).catch(() => {});
        }
      });

      return json({ ok: true, sent: results.filter((r) => r.ok).length, total: subs.length });
    }

    return json({ ok: false, error: "not-found" }, 404);
  }
};
