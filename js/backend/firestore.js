/* =============================================================
 * Banda - js/backend/firestore.js
 * Driver di accesso ai dati basato su Firebase (Firestore).
 *
 * L'SDK Firebase (compat) viene caricato dinamicamente solo quando
 * questo driver è attivo, quindi il resto dell'app rimane leggero.
 * I PDF (spartiti) vengono salvati su Google Drive tramite
 * window.DriveStore; il campo content resta come fallback data URL.
 *
 * Collezioni:
 *   users               { id, firstName, lastName, email, instruments,
 *                         uniform, role, firstLoginDone, createdAt, updatedAt }
 *   events              { id, title, date, time, location, setlist, notes, createdAt, updatedAt }
 *   presences           doc "{eventId}_{memberId}" { eventId, memberId, status, note, updatedAt }
 *   exchange_requests   { id, ownerId, ownerName, item, itemLabel, haveSize, wantSize, createdAt }
 *   exchanges           (storico, riservato a un futuro worker transazionale)
 *   folders             { id, name, parentId, instruments, createdAt, updatedAt }
 *   scores              { id, folderId, name, instruments, size, mime,
 *                         driveFileId, content, createdAt, updatedAt }
 *   push_subscriptions  { id: hashEndpoint, endpoint, keys, deviceId, userAgent, updatedAt }
 * ============================================================= */

window.backendFirestore = (function () {
  "use strict";

  var FIREBASE_BASE = "https://www.gstatic.com/firebasejs/10.12.0/";
  var SDKS = [
    FIREBASE_BASE + "firebase-app-compat.js",
    FIREBASE_BASE + "firebase-auth-compat.js",
    FIREBASE_BASE + "firebase-firestore-compat.js"
  ];

  var state = {
    app: null,
    db: null,
    sdkLoaded: false,
    deviceId: null,
    currentUserId: null
  };

  function cfg() {
    return (window.APP_CONFIG && window.APP_CONFIG.firebase) || {};
  }

  function isConfigured() {
    var c = cfg();
    return !!(c.apiKey && c.projectId);
  }

  /* Carica l'SDK Firebase in sequenza, una sola volta. */
  function loadSdk() {
    if (state.sdkLoaded) return Promise.resolve();
    if (state._loading) return state._loading;

    state._loading = new Promise(function (resolve, reject) {
      var remaining = SDKS.slice();
      var i = 0;

      function next() {
        if (!remaining.length) {
          state.sdkLoaded = true;
          return resolve();
        }
        var src = remaining.shift();
        var script = document.createElement("script");
        script.src = src;
        script.async = true;
        script.onload = function () { next(); };
        script.onerror = function () { reject(new Error("SDK Firebase non caricato: " + src)); };
        document.head.appendChild(script);
        i += 1;
      }

      next();
    });
    return state._loading;
  }

  function app() {
    if (state.app) return state.app;
    var c = cfg();
    state.app = window.firebase.initializeApp(c);
    state.db = window.firebase.firestore();
    return state.app;
  }

  function db() {
    return state.db || app() && state.db;
  }

  /* Converte un doc Firestore in oggetto con id. */
  function out(doc) {
    var data = doc.data() || {};
    return Object.assign({ id: doc.id }, data);
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function newId(prefix) {
    return prefix + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  function getDeviceId() {
    if (state.deviceId) return state.deviceId;
    try {
      var id = window.localStorage.getItem("banda.deviceId");
      if (!id) {
        id = newId("dev");
        window.localStorage.setItem("banda.deviceId", id);
      }
      state.deviceId = id;
      return id;
    } catch (e) {
      return newId("dev");
    }
  }

  /* ----------------------------------------------------------
   * Utenti (anagrafica + login)
   * -------------------------------------------------------- */
  function getUsers() {
    // Nessun orderBy composito: su Firestore free una query con due
    // orderBy richiederebbe un indice composito; ordino qui in memoria.
    return db().collection("users").get().then(function (snap) {
      var list = snap.docs.map(out);
      list.sort(function (a, b) {
        var la = String(a.lastName || "").toLowerCase();
        var lb = String(b.lastName || "").toLowerCase();
        if (la !== lb) return la < lb ? -1 : 1;
        var fa = String(a.firstName || "").toLowerCase();
        var fb = String(b.firstName || "").toLowerCase();
        if (fa !== fb) return fa < fb ? -1 : 1;
        return 0;
      });
      return list;
    });
  }

  function userById(id) {
    return db().collection("users").doc(id).get().then(function (doc) {
      return doc.exists ? out(doc) : null;
    });
  }

  function createUser(payload) {
    var source = payload || {};
    var email = String(source.email || "").trim().toLowerCase();
    if (!email) return Promise.resolve(null);

    var stamp = nowIso();
    var user = {
      firstName: String(source.firstName || "").trim(),
      lastName: String(source.lastName || "").trim(),
      email: email,
      instruments: Array.isArray(source.instruments) ? source.instruments.slice() : [],
      uniform: Array.isArray(source.uniform) ? source.uniform.slice() : [],
      role: (source.role === "admin" || source.role === "superAdmin") ? source.role : "user",
      firstLoginDone: source.firstLoginDone === true,
      createdAt: stamp,
      updatedAt: stamp
    };
    // Chiave del documento = email del membro (minuscola).
    var id = email;
    // Se l'admin fornisce una password, creiamo prima l'account Firebase Auth
    // (email+password) così il membro può poi fare login diretto.
    var password = String(source.password != null ? source.password : "");
    var createAuth = (password === "")
      ? Promise.resolve(true)
      : createAuthUser(email, password);

    return createAuth.then(function () {
      return db().collection("users").doc(id).set(user);
    }).then(function () {
      return Object.assign({ id: id }, user);
    });
  }

  function updateUser(id, payload) {
    var ref = db().collection("users").doc(id);
    var data = {};
    var source = payload || {};

    if (source.email != null) data.email = String(source.email).trim().toLowerCase();
    if (source.firstName != null) data.firstName = String(source.firstName).trim();
    if (source.lastName != null) data.lastName = String(source.lastName).trim();
    if (Array.isArray(source.instruments)) data.instruments = source.instruments.slice();
    if (Array.isArray(source.uniform)) data.uniform = source.uniform.slice();
    if (source.role === "admin" || source.role === "user" || source.role === "superAdmin") data.role = source.role;
    if (typeof source.firstLoginDone === "boolean") data.firstLoginDone = source.firstLoginDone;
    data.updatedAt = nowIso();

    return ref.update(data).then(function () {
      return userById(id);
    });
  }

  function deleteUser(id) {
    return db().collection("users").doc(id).delete().then(function () { return true; })
      .catch(function () { return false; });
  }

  /* ----------------------------------------------------------
   * Autenticazione sicura via Cloud Function + custom token
   * -------------------------------------------------------- */
  function authenticationEndpoint() {
    var c = cfg();
    var region = c.functionsRegion || "us-central1";
    return "https://" + region + "-" + c.projectId + ".cloudfunctions.net/login";
  }

  function firebaseAuth() {
    return firebase.auth();
  }

  /* Email della sessione corrente (minuscola). */
  function currentEmail() {
    var u = firebase.auth().currentUser;
    return (u && u.email) ? u.email.toLowerCase() : null;
  }

  function actionCodeSettings() {
    var url = window.location.href.split("#")[0];
    return { url: url, handleCodeInApp: true };
  }

  /* Fase 1: invia il magic link all'email del membro. */
  function sendLoginLink(email) {
    email = String(email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return Promise.resolve({ ok: false, error: "invalid_email" });
    }
    try { window.localStorage.setItem("banda.authEmail", email); } catch (e) {}
    return firebaseAuth().sendSignInLinkToEmail(email, actionCodeSettings()).then(function () {
      return { ok: true };
    }).catch(function () {
      return { ok: false, error: "send_failed" };
    });
  }

  /* Vero se l'URL corrente e il ritorno dal magic link. */
  function isEmailLink() {
    try { return firebaseAuth().isSignInWithEmailLink(window.location.href); }
    catch (e) { return false; }
  }

  /* Fase 2: completa l'accesso dal link e restituisce l'anagrafica. */
  function completeLoginLink(email) {
    email = String(email || "").trim().toLowerCase();
    if (!email) {
      try { email = window.localStorage.getItem("banda.authEmail"); } catch (e) {}
    }
    if (!email) return Promise.resolve(null);
    return firebaseAuth().signInWithEmailLink(email, window.location.href).then(function (cred) {
      var e = ((cred.user && cred.user.email) || email).toLowerCase();
      state.currentUserId = e;
      try { window.localStorage.removeItem("banda.authEmail"); } catch (err) {}
      return fetchUserByEmail(e);
    }).catch(function () {
      return null;
    });
  }

  function fetchUserByEmail(email) {
    if (!email) return Promise.resolve(null);
    return db().collection("users").doc(email).get().then(function (doc) {
      if (!doc.exists) return null;
      var u = out(doc); u.id = email;
      return u;
    }).catch(function () {
      return null;
    });
  }

  /* Sincronizza il ruolo del mittente in security_roles/{uid} (usato dalle
     regole di sicurezza per autorizzare admin/own in modo affidabile via UID). */
  function syncAuthRole() {
    var u = firebaseAuth().currentUser;
    if (!u || !u.uid) return Promise.resolve(false);
    var email = String(u.email || "").trim().toLowerCase();
    if (!email) return Promise.resolve(false);
    return db().collection("users").doc(email).get()
      .then(function (d) {
        var src = d.exists ? d.data() : {};
        var role = (src.role === "admin" || src.role === "superAdmin") ? src.role : "user";
        return db().collection("security_roles").doc(u.uid).set({
          email: email,
          role: role,
          updatedAt: nowIso()
        }, { merge: true });
      })
      .then(function () { return true; })
      .catch(function () { return false; });
  }

  /* Utente corrente dall'anagrafica (se autenticato). */
  function getAuthUser() {
    var e = currentEmail();
    if (!e) return Promise.resolve(null);
    return syncAuthRole().then(function () {
      return fetchUserByEmail(e);
    });
  }

  /* Login con email + password (sessione persistita da Firebase Auth,
     niente email inviate, quindi niente quota quotidiana). */
  function signInWithPassword(email, password) {
    email = String(email || "").trim().toLowerCase();
    if (!email || !password) return Promise.resolve(null);
    return firebaseAuth().signInWithEmailAndPassword(email, password).then(function (cred) {
      var e = (cred.user && cred.user.email || email).toLowerCase();
      state.currentUserId = e;
      return syncAuthRole().then(function () {
        return fetchUserByEmail(e);
      });
    }).catch(function () {
      return null;
    });
  }

  /* Crea l'account Firebase Auth (email+password) di un membro.
     Usato dall'admin quando aggiunge un membro all'anagrafica.
     IMPORTANTE: crea l'account su un'istanza Firebase separata e temporanea,
     perché `createUserWithEmailAndPassword` sull'app principale cambierebbe la
     sessione (farebbe il logout dell'admin). Su un'app temporanea nello stesso
     progetto la sessione dell'admin resta intatta. */
  function createAuthUser(email, password) {
    email = String(email || "").trim().toLowerCase();
    if (!email || !password) return Promise.resolve(false);
    var c = cfg();
    var tempApp = null;
    try {
      tempApp = firebase.initializeApp(c, "bandaTemp" + Date.now());
    } catch (e) {
      return Promise.resolve(false);
    }
    return tempApp.auth().createUserWithEmailAndPassword(email, password).then(function () {
      return true;
    }).catch(function () {
      return false;
    }).then(function (ok) {
      try { if (tempApp) tempApp.delete(); } catch (e) {}
      return ok;
    });
  }

  function signOut() {
    try { window.localStorage.removeItem("banda.authEmail"); } catch (e) {}
    state.currentUserId = null;
    return firebaseAuth().signOut().then(function () { return true; }).catch(function () { return false; });
  }

  /* Ripristina la sessione: ascolta lo stato Firebase Auth.
     Le regole di sicurezza (request.auth.token.email) restano valide
     tra una visita e l'altra grazie alla persistenza di Firebase Auth. */
  function restoreAuth() {
    return new Promise(function (resolve) {
      firebaseAuth().onAuthStateChanged(function (user) {
        if (user && user.email) {
          state.currentUserId = user.email.toLowerCase();
          syncAuthRole();
        } else {
          state.currentUserId = null;
        }
        resolve(!!user);
      });
    });
  }

  /* ----------------------------------------------------------
   * Eventi
   * -------------------------------------------------------- */
  function eventTimestamp(event) {
    var date = (event && event.date) || "";
    var time = (event && event.time) || "00:00";
    var value = new Date(date + "T" + time).getTime();
    return isNaN(value) ? 0 : value;
  }

  function normalizeEvent(payload, existing) {
    var source = payload || {};
    var base = existing || {};

    function pick(value, fallback) { return value != null ? value : fallback; }

    return {
      id: base.id || source.id || newId("evt"),
      title: String(pick(source.title, base.title) || "").trim(),
      date: String(pick(source.date, base.date) || ""),
      time: String(pick(source.time, base.time) || ""),
      location: String(pick(source.location, base.location) || "").trim(),
      setlist: String(pick(source.setlist, base.setlist) || ""),
      notes: String(pick(source.notes, base.notes) || ""),
      createdAt: base.createdAt || nowIso(),
      updatedAt: nowIso()
    };
  }

  function getEvents() {
    return db().collection("events").get().then(function (snap) {
      var list = snap.docs.map(out);
      return list.sort(function (a, b) { return eventTimestamp(a) - eventTimestamp(b); });
    });
  }

  function getEvent(id) {
    return db().collection("events").doc(id).get().then(function (doc) {
      return doc.exists ? out(doc) : null;
    });
  }

  function createEvent(payload) {
    var event = normalizeEvent(payload, null);
    return db().collection("events").doc(event.id).set(event).then(function () {
      notifyAll(pushPayload(event, true), currentEmail());
      return event;
    });
  }

  function updateEvent(id, payload) {
    return getEvent(id).then(function (current) {
      if (!current) return null;
      var event = normalizeEvent(payload, current);
      return db().collection("events").doc(id).set(event).then(function () {
        notifyAll(pushPayload(event, false), currentEmail());
        return event;
      });
    });
  }

  function deleteEvent(id) {
    return db().collection("events").doc(id).delete().then(function () {
      /* Rimuove anche le presenze dell'evento. */
      return db().collection("presences").where("eventId", "==", id).get().then(function (snap) {
        var batch = db().batch();
        snap.docs.forEach(function (d) { batch.delete(d.ref); });
        return batch.commit();
      });
    }).then(function () { return true; }).catch(function () { return false; });
  }

  /* ----------------------------------------------------------
   * Presenze
   * -------------------------------------------------------- */
  function getPresences() {
    return db().collection("presences").get().then(function (snap) {
      var map = {};
      snap.docs.forEach(function (doc) {
        var p = out(doc);
        if (!map[p.eventId]) map[p.eventId] = {};
        map[p.eventId][p.memberId] = {
          status: p.status != null ? p.status : null,
          note: p.note || "",
          updatedAt: p.updatedAt || null
        };
      });
      return map;
    });
  }

  function getPresence(eventId, memberId) {
    return db().collection("presences").doc(eventId + "_" + memberId).get().then(function (doc) {
      if (!doc.exists) return null;
      var p = out(doc);
      return { status: p.status != null ? p.status : null, note: p.note || "", updatedAt: p.updatedAt };
    });
  }

  function savePresence(eventId, memberId, payload) {
    var id = eventId + "_" + memberId;
    var ref = db().collection("presences").doc(id);
    var data = {
      eventId: eventId,
      memberId: memberId,
      status: payload && payload.status != null ? payload.status : null,
      note: (payload && payload.note) || "",
      updatedAt: nowIso()
    };
    return ref.set(data).then(function () {
      return { status: data.status, note: data.note, updatedAt: data.updatedAt };
    });
  }

  function getMembers() {
    return db().collection("users").get().then(function (snap) {
      var members = snap.docs.map(out);
      return members.map(function (m) {
        return {
          id: m.id,
          firstName: m.firstName || "",
          lastName: m.lastName || "",
          instruments: Array.isArray(m.instruments) ? m.instruments.slice() : [],
          role: m.role || "user",
          local: m.id === state.currentUserId
        };
      }).sort(function (a, b) {
        if (a.local && !b.local) return -1;
        if (b.local && !a.local) return 1;
        return (a.lastName || "").localeCompare(b.lastName || "");
      });
    });
  }

  function syncLocalMember(profile) {
    if (!profile || !profile.id) return Promise.resolve(profile);
    state.currentUserId = profile.id;

    /* Aggiorna l'anagrafica utente con strumenti/divisa, senza
       sovrascrivere email/ruolo gestiti dall'amministratore. */
    var ref = db().collection("users").doc(profile.id);
    return ref.get().then(function (doc) {
      var patch = {
        instruments: profile.instruments || [],
        uniform: profile.uniform || [],
        updatedAt: nowIso()
      };
      if (profile.firstName) patch.firstName = profile.firstName;
      if (profile.lastName) patch.lastName = profile.lastName;
      if (!doc.exists) {
        patch.email = profile.email || "";
        patch.createdAt = nowIso();
        return ref.set(patch);
      }
      return ref.update(patch);
    }).then(function () { return profile; });
  }

  /* ----------------------------------------------------------
   * Scambi di divisa
   * -------------------------------------------------------- */
  function getExchanges() {
    return db().collection("exchange_requests").get().then(function (snap) {
      return snap.docs.map(out).sort(function (a, b) {
        return String(a.createdAt).localeCompare(String(b.createdAt));
      });
    });
  }

  function createExchange(payload) {
    var request = {
      ownerId: payload.ownerId || "",
      ownerName: String(payload.ownerName || ""),
      item: payload.item || "",
      itemLabel: String(payload.itemLabel || ""),
      haveSize: String(payload.haveSize || ""),
      wantSize: String(payload.wantSize || ""),
      createdAt: nowIso()
    };
    var id = newId("xchg");
    return db().collection("exchange_requests").doc(id).set(request).then(function () {
      checkExchangeMatch(request);
      return Object.assign({ id: id }, request);
    });
  }

  function normSize(s) { return String(s || "").trim().toUpperCase(); }

  /* Se la richiesta crea un abbinamento, avvisa l'ALTRO membro. */
  function checkExchangeMatch(req) {
    db().collection("exchange_requests").get().then(function (snap) {
      var target = null;
      snap.docs.forEach(function (d) {
        var o = d.data();
        if (o.ownerId === req.ownerId) return;
        if (o.item !== req.item) return;
        if (normSize(o.haveSize) === normSize(req.wantSize) &&
            normSize(o.wantSize) === normSize(req.haveSize)) {
          target = o.ownerId;
        }
      });
      if (target) {
        notifyTo([target], {
          title: "Match divisa!",
          body: "Qualcuno vuole scambiare il tuo " + (req.itemLabel || req.item) +
            " (" + normSize(req.haveSize) + ").",
          tag: "exchange-match",
          data: { url: "./index.html?view=exchange" }
        });
      }
    }).catch(function () {});
  }

  function deleteExchange(id) {
    return db().collection("exchange_requests").doc(id).delete()
      .then(function () { return true; })
      .catch(function () { return false; });
  }

  /* ----------------------------------------------------------
   * Riepilogo presenze
   * -------------------------------------------------------- */
  function buildSummary(eventId, presences, members) {
    var forEvent = presences[eventId] || {};
    var present = [], absent = [], pending = [];

    members.forEach(function (member) {
      var record = forEvent[member.id] || null;
      var status = record ? record.status : null;
      var entry = {
        member: member,
        status: status,
        note: record ? record.note || "" : ""
      };
      if (status === "yes") present.push(entry);
      else if (status === "no") absent.push(entry);
      else pending.push(entry);
    });

    return {
      eventId: eventId,
      present: present,
      absent: absent,
      pending: pending,
      counts: {
        yes: present.length,
        no: absent.length,
        pending: pending.length,
        total: members.length,
        responded: present.length + absent.length
      }
    };
  }

  function getAttendanceSummary(eventId) {
    return Promise.all([getPresences(), getMembers()]).then(function (results) {
      return buildSummary(eventId, results[0], results[1]);
    });
  }

  function getAttendanceOverviews() {
    return Promise.all([getEvents(), getPresences(), getMembers()]).then(function (results) {
      var events = results[0];
      var presences = results[1];
      var members = results[2];
      var overviews = {};
      events.forEach(function (event) {
        overviews[event.id] = buildSummary(event.id, presences, members).counts;
      });
      return overviews;
    });
  }

  /* ----------------------------------------------------------
   * Spartiti (cartelle + PDF)
   * I PDF in Drive: score.driveFileId punta al file; getScoreContent
   * restituisce l'URL di Drive. Senza Drive, fallback data URL.
   * -------------------------------------------------------- */
  var MAX_SCORE_BYTES = 1048576;

  function byName(a, b) {
    return String(a.name || "").localeCompare(String(b.name || ""));
  }

  function normalizeFolderName(name) {
    var value = String(name || "").trim().replace(/[\/\\]/g, "-");
    if (value.length > 60) value = value.slice(0, 60);
    return value;
  }

  function normalizeFileName(name) {
    var value = String(name || "").trim().replace(/[\/\\]/g, "-").replace(/\.pdf$/i, "");
    if (!value) value = "spartito";
    if (value.length > 76) value = value.slice(0, 76);
    return value + ".pdf";
  }

  function stripContent(file) {
    var copy = {};
    Object.keys(file).forEach(function (key) {
      if (key !== "content") copy[key] = file[key];
    });
    return copy;
  }

  function getFolders() {
    return db().collection("folders").get().then(function (snap) {
      var folders = snap.docs.map(out);
      return Promise.all([
        db().collection("scores").get().then(function (s) { return s.docs.map(out); }),
        folders
      ]).then(function (results) {
        var scores = results[0];
        var subCount = {};
        var fileCount = {};

        folders.forEach(function (folder) {
          subCount[folder.parentId || ""] = (subCount[folder.parentId || ""] || 0) + 1;
        });
        scores.forEach(function (file) {
          fileCount[file.folderId || ""] = (fileCount[file.folderId || ""] || 0) + 1;
        });

        return folders.map(function (folder) {
          return {
            id: folder.id,
            name: folder.name,
            parentId: folder.parentId || null,
            subfolderCount: subCount[folder.id] || 0,
            fileCount: fileCount[folder.id] || 0,
            instruments: Array.isArray(folder.instruments) ? folder.instruments.slice() : [],
            createdAt: folder.createdAt,
            updatedAt: folder.updatedAt
          };
        }).sort(byName);
      });
    });
  }

  function getScores(folderId) {
    var id = folderId || null;
    return db().collection("scores").get().then(function (snap) {
      var files = snap.docs.map(out).filter(function (file) {
        return (file.folderId || null) === id;
      });
      files.sort(byName);
      return { folderId: id, files: files.map(stripContent) };
    });
  }

  function createFolder(payload) {
    var source = payload || {};
    var name = normalizeFolderName(source.name);
    if (!name) return Promise.resolve(null);

    var stamp = nowIso();
    var folder = {
      name: name,
      parentId: source.parentId || null,
      instruments: Array.isArray(source.instruments) ? source.instruments.slice() : [],
      createdAt: stamp,
      updatedAt: stamp
    };
    var fId = newId("fld");
    return db().collection("folders").doc(fId).set(folder).then(function () {
      return Object.assign({ id: fId }, folder);
    });
  }

  function renameFolder(id, name) {
    var value = normalizeFolderName(name);
    if (!value) return Promise.resolve(null);
    return db().collection("folders").doc(id).update({ name: value, updatedAt: nowIso() })
      .then(function () {
        return db().collection("folders").doc(id).get().then(function (doc) {
          return doc.exists ? out(doc) : null;
        });
      });
  }

  function deleteFolder(id) {
    /* Cancella cartella, discendenti e PDF (incluso file Drive). */
    function collect(ids) {
      if (!ids.length) return Promise.resolve([]);
      return db().collection("folders").where("parentId", "in", ids).get().then(function (snap) {
        var childIds = snap.docs.map(function (d) { return d.id; });
        return collect(childIds).then(function (deeper) {
          return ids.concat(deeper.map(function (x) { return x.id; })).concat(deeper.length ? [] : []);
        });
      });
    }

    return collect([id]).then(function (allIds) {
      var folders = allIds.slice();
      folders.unshift(id);
      var uniq = [];
      folders.forEach(function (f) { if (uniq.indexOf(f) === -1) uniq.push(f); });

      return db().collection("scores").get().then(function (snap) {
        var batch = db().batch();
        var removedDrive = [];
        snap.docs.forEach(function (doc) {
          var file = out(doc);
          if (uniq.indexOf(file.folderId || "") !== -1) {
            if (file.driveFileId) removedDrive.push(file.driveFileId);
            batch.delete(doc.ref);
          }
        });
        uniq.forEach(function (fid) {
          batch.delete(db().collection("folders").doc(fid));
        });
        var ops = batch.commit();
        /* Rimozione file di Drive in background (best effort). */
        if (window.DriveStore && removedDrive.length) {
          removedDrive.forEach(function (id) { window.DriveStore.deleteFile(id); });
        }
        return ops;
      }).then(function () { return true; }).catch(function () { return false; });
    });
  }

  function createScore(payload) {
    var source = payload || {};
    if (source.size != null && Number(source.size) > MAX_SCORE_BYTES) return Promise.resolve(null);

    var stamp = nowIso();

    function persist(record) {
      var sId = newId("sco");
      return db().collection("scores").doc(sId).set(record).then(function () {
        return stripContent(Object.assign({ id: sId }, record));
      });
    }

    /* Se Drive è configurato, il PDF va in Drive; altrimenti data URL. */
    if (window.DriveStore && window.DriveStore.isConfigured() && source.content) {
      return window.DriveStore.uploadFile(normalizeFileName(source.name), source.content)
        .then(function (file) {
          var record = {
            folderId: source.folderId || null,
            name: normalizeFileName(source.name),
            instruments: Array.isArray(source.instruments) ? source.instruments.slice() : [],
            size: Math.max(0, parseInt(source.size, 10) || 0),
            mime: "application/pdf",
            driveFileId: file ? file.id : null,
            content: file ? null : (source.content || null),
            createdAt: stamp,
            updatedAt: stamp
          };
          return persist(record);
        });
    }

    var record = {
      folderId: source.folderId || null,
      name: normalizeFileName(source.name),
      instruments: Array.isArray(source.instruments) ? source.instruments.slice() : [],
      size: Math.max(0, parseInt(source.size, 10) || 0),
      mime: "application/pdf",
      driveFileId: null,
      content: typeof source.content === "string" && source.content ? source.content : null,
      createdAt: stamp,
      updatedAt: stamp
    };
    return persist(record);
  }

  function renameScore(id, name) {
    var value = normalizeFileName(name);
    if (!value || value === ".pdf") return Promise.resolve(null);

    return db().collection("scores").doc(id).get().then(function (doc) {
      if (!doc.exists) return null;
      var file = out(doc);
      if (file.driveFileId && window.DriveStore) {
        window.DriveStore.renameFile(file.driveFileId, value);
      }
      return doc.ref.update({ name: value, updatedAt: nowIso() }).then(function () {
        return Object.assign({}, file, { name: value, updatedAt: nowIso() });
      });
    });
  }

  function deleteScore(id) {
    return db().collection("scores").doc(id).get().then(function (doc) {
      if (!doc.exists) return false;
      var file = out(doc);
      if (file.driveFileId && window.DriveStore) {
        window.DriveStore.deleteFile(file.driveFileId);
      }
      return doc.ref.delete().then(function () { return true; });
    }).catch(function () { return false; });
  }

  function getScoreContent(id) {
    return db().collection("scores").doc(id).get().then(function (doc) {
      if (!doc.exists) return null;
      var file = out(doc);
      if (file.driveFileId && window.DriveStore) {
        return window.DriveStore.viewUrl(file.driveFileId);
      }
      return file.content || null;
    });
  }

  /* ----------------------------------------------------------
   * Push subscriptions
   * -------------------------------------------------------- */
  function hash(str) {
    var h = 0;
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return h.toString(16);
  }

  /* ----------------------------------------------------------
   * Notifiche via Cloudflare Worker (gratis): registra la
   * sottoscrizione e invia notifiche Web Push.
   * -------------------------------------------------------- */
  function pushWorkerUrl() {
    var c = window.APP_CONFIG && window.APP_CONFIG.push;
    return (c && c.workerUrl) || null;
  }

  function workerPost(path, body) {
    var url = pushWorkerUrl();
    if (!url) return Promise.resolve(null);
    return fetch(url + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    }).then(function (res) {
      return res.json().then(function (j) { return j; }).catch(function () { return {}; });
    }).catch(function () {
      return null;
    });
  }

  function notifyAll(payload, excludeEmail) {
    var exclude = (excludeEmail != null ? String(excludeEmail).toLowerCase() : null) || currentEmail();
    return workerPost("/api/notify", { payload: payload, exclude: exclude || undefined });
  }

  function notifyTo(emails, payload) {
    var to = Array.isArray(emails)
      ? emails.map(function (e) { return String(e).toLowerCase(); })
      : [];
    return workerPost("/api/notify", { payload: payload, to: to });
  }

  function pushPayload(event, isNew) {
    var when = event.date ? (event.date + (event.time ? " " + event.time : "")) : "";
    return {
      title: isNew ? (event.title || "Nuovo evento") : "Evento aggiornato",
      body: (isNew ? "" : "Dati aggiornati: ") + (event.title || "Evento") +
        (when ? " - " + when : "") + (event.location ? " - " + event.location : ""),
      tag: "banda-event",
      data: { url: "./index.html?view=events" }
    };
  }

  function savePushSubscription(subscription) {
    if (!subscription) return Promise.resolve(false);
    var data = typeof subscription.toJSON === "function" ? subscription.toJSON() : subscription;
    if (!data || !data.endpoint) return Promise.resolve(false);

    var email = currentEmail();
    var url = pushWorkerUrl();
    if (url && email) {
      try {
        fetch(url + "/api/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email, subscription: { endpoint: data.endpoint, keys: data.keys || null } })
        }).catch(function () {});
      } catch (e) {}
    }

    var id = hash(data.endpoint);
    return db().collection("push_subscriptions").doc(id).set({
      endpoint: data.endpoint,
      keys: data.keys || null,
      deviceId: getDeviceId(),
      userId: state.currentUserId || null,
      userAgent: (window.navigator && window.navigator.userAgent) || "",
      updatedAt: Date.now()
    }).then(function () { return true; }).catch(function () { return false; });
  }

  function removePushSubscription(endpoint) {
    if (!endpoint) return Promise.resolve(false);
    var id = hash(endpoint);
    return db().collection("push_subscriptions").doc(id).delete()
      .then(function () { return true; }).catch(function () { return false; });
  }

  function getPushSubscriptions() {
    return db().collection("push_subscriptions").get().then(function (snap) {
      return snap.docs.map(out);
    }).catch(function () { return []; });
  }

  /* ----------------------------------------------------------
   * Avvio: assicura che l'SDK sia caricato prima di ogni chiamata.
   * Il wrapper in api.js chiama ready() prima di operare.
   * -------------------------------------------------------- */
  function ready() {
    if (!isConfigured()) return Promise.reject(new Error("Firebase non configurato."));
    return loadSdk().then(function () {
      app();
      return restoreAuth();
    });
  }

  return {
    name: "firebase",
    isConfigured: isConfigured,
    ready: ready,
    isMock: function () { return false; },
    sendLoginLink: sendLoginLink,
    completeLoginLink: completeLoginLink,
    signInWithPassword: signInWithPassword,
    createAuthUser: createAuthUser,
    getAuthUser: getAuthUser,
    isEmailLink: isEmailLink,
    signOut: signOut,
    getUsers: getUsers,
    createUser: createUser,
    updateUser: updateUser,
    deleteUser: deleteUser,
    getEvents: getEvents,
    getEvent: getEvent,
    createEvent: createEvent,
    updateEvent: updateEvent,
    deleteEvent: deleteEvent,
    getExchanges: getExchanges,
    createExchange: createExchange,
    deleteExchange: deleteExchange,
    getMembers: getMembers,
    syncLocalMember: syncLocalMember,
    getPresences: getPresences,
    getPresence: getPresence,
    savePresence: savePresence,
    getAttendanceSummary: getAttendanceSummary,
    getAttendanceOverviews: getAttendanceOverviews,
    getFolders: getFolders,
    getScores: getScores,
    createFolder: createFolder,
    renameFolder: renameFolder,
    deleteFolder: deleteFolder,
    createScore: createScore,
    renameScore: renameScore,
    deleteScore: deleteScore,
    getScoreContent: getScoreContent,
    getDeviceId: getDeviceId,
    savePushSubscription: savePushSubscription,
    removePushSubscription: removePushSubscription,
    getPushSubscriptions: getPushSubscriptions,
    MAX_SCORE_BYTES: MAX_SCORE_BYTES
  };
})();
