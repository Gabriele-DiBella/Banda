/* =============================================================
 * Banda - api.js
 * Livello di accesso ai dati (facade). Sceglie in automatico il
 * driver attivo e rimanda a lui tutte le operazioni asincrone,
 * mantenendo la stessa interfaccia per le viste.
 *
 * Driver disponibili (js/backend/):
 *   - mock      : localStorage, nessuna configurazione (default);
 *   - firebase  : Firestore (dati) + Google Drive (file),
 *                 attivo quando APP_CONFIG è compilato.
 *
 * Scelta: APP_CONFIG.backend = "auto" | "mock" | "firebase".
 * Con "auto", Firebase vince se c'è una configurazione valida.
 * ============================================================= */

window.API = (function () {
  "use strict";

  var METHODS = [
    "sendLoginLink",
    "completeLoginLink",
    "signInWithPassword",
    "createAuthUser",
    "getAuthUser",
    "isEmailLink",
    "signOut",
    "getUsers",
    "createUser",
    "updateUser",
    "deleteUser",
    "getEvents",
    "getEvent",
    "createEvent",
    "updateEvent",
    "deleteEvent",
    "getExchanges",
    "createExchange",
    "deleteExchange",
    "getMembers",
    "syncLocalMember",
    "isDemoMode",
    "setDemoMode",
    "getPresences",
    "getPresence",
    "savePresence",
    "getAttendanceSummary",
    "getAttendanceOverviews",
    "getFolders",
    "getScores",
    "createFolder",
    "renameFolder",
    "deleteFolder",
    "createScore",
    "renameScore",
    "deleteScore",
    "getScoreContent",
    "getDeviceId",
    "savePushSubscription",
    "removePushSubscription",
    "getPushSubscriptions"
  ];

  function config() {
    return window.APP_CONFIG || {};
  }

  function firebaseConfigured() {
    var c = (window.APP_CONFIG && window.APP_CONFIG.firebase) || {};
    return !!(c.apiKey && c.projectId);
  }

  /* Nome del driver attivo. */
  function driverName() {
    var b = config().backend || "auto";

    if (b === "mock") return "mock";
    if (b === "firebase") return firebaseConfigured() ? "firebase" : "mock";
    /* auto */
    return firebaseConfigured() ? "firebase" : "mock";
  }

  function driver() {
    return driverName() === "firebase" ? window.backendFirestore : window.backendMock;
  }

  /* Timeout: evita di restare bloccati sullo splash se l'SDK Firebase
     o il ripristino della sessione non completano (rete lenta/bloccata).
     Passato il limite, si prosegue e il gate di accesso decide cosa mostrare. */
  function withTimeout(promise, ms) {
    return Promise.race([
      promise,
      new Promise(function (_, reject) {
        setTimeout(function () { reject(new Error("timeout")); }, ms || 12000);
      })
    ]);
  }

  function ensureReady() {
    var d = driver();
    if (d && typeof d.ready === "function") {
      return withTimeout(d.ready(), 10000);
    }
    return Promise.resolve();
  }

  /* Fallback per i metodi presenti solo sul driver mock. */
  function fallbackValue(method) {
    if (method === "isDemoMode") return false;
    if (method === "setDemoMode") return false;
    return null;
  }

  var api = {
    driverName: driverName,
    isMock: function () { return driverName() === "mock"; },
    backendType: function () { return driverName(); },
    MAX_SCORE_BYTES: 1048576
  };

  METHODS.forEach(function (method) {
    api[method] = function () {
      var args = arguments;
      return ensureReady().then(function () {
        var d = driver();
        if (typeof d[method] === "function") {
          return d[method].apply(d, args);
        }
        return fallbackValue(method);
      });
    };
  });

  return api;
})();
