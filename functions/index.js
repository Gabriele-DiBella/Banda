/* =============================================================
 * Banda - Cloud Functions
 * -------------------------------------------------------------
 * Due servizi necessari al funzionamento in produzione:
 *
 * 1) login  (HTTPS onRequest)
 *    Valida l'identita (email + nome + cognome) sull'anagrafica in
 *    Firestore (collezione `users`, gestita dagli admin) e rilascia
 *    un Firebase Auth CUSTOM TOKEN legato all'id utente. Il client
 *    usa quel token (signInWithCustomToken) così `request.auth` e
 *    valorizzato e le regole di sicurezza funzionano davvero.
 *
 * 2) push (trigger Firestore + Web Push VAPID)
 *    - onEventCreate/Update: notifica a TUTTI i dispositivi iscritti
 *      quando un evento viene pubblicato o modificato.
 *    - onExchangeCreate: quando una richiesta di divisa crea un
 *      abbinamento, notifica i dispositivi dell'ALTRO membro.
 *
 * Configurazione push (da fare UNA volta): creare functions/.env da
 *   functions/.env.example con VAPID_PUBLIC / VAPID_PRIVATE / VAPID_SUBJECT
 *   (il file .env e in .gitignore, non va committato), poi:
 *   cd functions && npm install && firebase deploy --only functions
 * ============================================================= */

const functions = require("firebase-functions");
const admin = require("firebase-admin");
const webpush = require("web-push");
const { defineString } = require("firebase-functions/params");

admin.initializeApp();
const db = admin.firestore();

/* =============================================================
 * Config VAPID per il Web Push (env vars via `params`)
 * Valori in: functions/.env  (NON committare il file).
 *   VAPID_PUBLIC=...
 *   VAPID_PRIVATE=...
 *   VAPID_SUBJECT=mailto:banda@example.com
 * ============================================================= */
const VAPID_PUBLIC = defineString("VAPID_PUBLIC");
const VAPID_PRIVATE = defineString("VAPID_PRIVATE");
const VAPID_SUBJECT = defineString("VAPID_SUBJECT", {
  default: "mailto:bandarozzano@gmail.com"
});

function pushConfigured() {
  return !!(VAPID_PUBLIC.value() && VAPID_PRIVATE.value());
}

function ensureVapid() {
  if (!pushConfigured()) {
    throw new Error(
      "VAPID non configurato. Aggiungi VAPID_PUBLIC e VAPID_PRIVATE in functions/.env"
    );
  }
  webpush.setVapidDetails(VAPID_SUBJECT.value(), VAPID_PUBLIC.value(), VAPID_PRIVATE.value());
}

/* =============================================================
 * CORS per la funzione di login (chiamata dal browser)
 * ============================================================= */
function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8"
  };
}

/* =============================================================
 * 1) LOGIN
 *    Endpoint: POST https://REGION-PROJECT.cloudfunctions.net/login
 *    Body: { firstName, lastName, email }
 *    -> 200 { token, user }  |  404 { error: "not_found" }
 * ============================================================= */
exports.login = functions.https.onRequest(async (req, res) => {
  res.set(corsHeaders());
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  const body = req.body || {};
  const firstName = String(body.firstName || "").trim();
  const lastName = String(body.lastName || "").trim();
  const email = String(body.email || "").trim().toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return res.status(400).json({ error: "bad_request" });
  }

  try {
    const snap = await db
      .collection("users")
      .where("email", "==", email)
      .limit(1)
      .get();

    if (snap.empty) {
      return res.status(404).json({ error: "not_found" });
    }

    const user = { id: snap.docs[0].id, ...snap.docs[0].data() };

    // Verifica nome e cognome per evitare il solo utilizzo dell'email.
    const matchFirst = firstName === "" || user.firstName.toLowerCase() === firstName.toLowerCase();
    const matchLast = lastName === "" || user.lastName.toLowerCase() === lastName.toLowerCase();
    if (!matchFirst || !matchLast) {
      return res.status(404).json({ error: "not_found" });
    }

    // Custom token: uid == id utente nell'anagrafica.
    const token = await admin.auth().createCustomToken(user.id);

    const safeUser = {
      id: user.id,
      firstName: user.firstName || "",
      lastName: user.lastName || "",
      email: user.email || "",
      instruments: user.instruments || [],
      uniform: user.uniform || [],
      role: user.role || "user",
      firstLoginDone: user.firstLoginDone === true,
      createdAt: user.createdAt || null,
      updatedAt: user.updatedAt || null
    };

    return res.status(200).json({ token: token, user: safeUser });
  } catch (err) {
    return res.status(500).json({ error: "server_error" });
  }
});

/* =============================================================
 * Invio push a un elenco di sottoscrizioni (rimuove quelle rotte)
 * ============================================================= */
async function deliverToSubscriptions(subs, payload) {
  if (!pushConfigured()) return;
  ensureVapid();

  const body = {
    title: payload.title,
    body: payload.body,
    icon: payload.icon || "./assets/icons/icon-192.png",
    badge: payload.badge || "./assets/icons/icon-192.png",
    data: payload.data || {},
    tag: payload.tag || "banda-event"
  };

  await Promise.allSettled(
    subs.map(async (doc) => {
      const sub = doc.data();
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            expirationTime: sub.expirationTime || null,
            keys: sub.keys || {}
          },
          JSON.stringify(body)
        );
      } catch (err) {
        // 404/410: sottoscrizione rimossa -> eliminala.
        if (err.statusCode === 404 || err.statusCode === 410) {
          await doc.ref.delete().catch(() => {});
        }
      }
    })
  );
}

/* Notifica a tutti i dispositivi della banda. */
async function notifyAll(payload) {
  if (!pushConfigured()) return;
  const snap = await db.collection("push_subscriptions").get();
  if (snap.empty) return;
  await deliverToSubscriptions(snap.docs, payload);
}

/* Notifica soltanto i dispositivi di un utente (per il match divisa). */
async function notifyUser(userId, payload) {
  if (!userId || !pushConfigured()) return;
  const snap = await db
    .collection("push_subscriptions")
    .where("userId", "==", userId)
    .get();
  if (snap.empty) return;
  await deliverToSubscriptions(snap.docs, payload);
}

/* Helpers per normalizzare una taglia. */
function norm(size) {
  return String(size || "").trim().toUpperCase();
}

/* =============================================================
 * 2a) EVENTI: notifica a tutta la banda alla pubblicazione/modifica
 * ============================================================= */
exports.onEventWrite = functions.firestore
  .document("events/{eventId}")
  .onWrite(async (change, context) => {
    const event = change.after.data();
    if (!event) return; // evento eliminato

    const isNew = !change.before.exists;
    const when = event.date ? (event.date + (event.time ? " " + event.time : "")) : "";

    await notifyAll({
      title: isNew ? (event.title || "Nuovo evento") : "Evento aggiornato",
      body: (isNew ? "" : "Dati aggiornati: ") +
        (event.title || "Evento") +
        (when ? " - " + when : "") +
        (event.location ? " - " + event.location : ""),
      tag: event.id || "banda-event",
      data: { url: "./index.html?view=events" }
    });
  });

/* =============================================================
 * 2b) DIVISA: quando nasce una richiesta che crea un match,
 *     avvisa i dispositivi dell'ALTRO membro.
 * ============================================================= */
exports.onExchangeCreate = functions.firestore
  .document("exchange_requests/{requestId}")
  .onCreate(async (snap) => {
    const req = snap.data();
    if (!req || !req.ownerId || !req.item) return;

    const snapAll = await db.collection("exchange_requests").get();
    if (snapAll.empty) return;

    let targetOwner = null;
    for (const d of snapAll.docs) {
      const other = d.data();
      if (other.ownerId === req.ownerId) continue;
      if (other.item !== req.item) continue;
      if (
        norm(other.haveSize) === norm(req.wantSize) &&
        norm(other.wantSize) === norm(req.haveSize)
      ) {
        targetOwner = other.ownerId;
        break;
      }
    }

    if (!targetOwner) return;

    await notifyUser(targetOwner, {
      title: "Match divisa!",
      body: "Qualcuno vuole scambiare il tuo " + (req.item || "capo") +
        " (" + norm(req.haveSize) + ").",
      tag: "exchange-match",
      data: { url: "./index.html?view=exchange" }
    });
  });
