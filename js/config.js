/* =============================================================
 * Banda - config.js
 * Configurazione dell'app. La sorgente dati viene scelta qui:
 *
 *   backend = "auto" | "mock" | "firebase"
 *     - "auto": usa Firebase se le credenziali sono compilate,
 *               altrimenti scende al mock locale (nessuna setup).
 *     - "mock": nessuna configurazione richiesta (localStorage).
 *     - "firebase": obbligatorio compilare APP_CONFIG.firebase.
 *
 *   Drive (archivio spartiti su Google Drive):
 *     Quando APP_CONFIG.drive.enabled === true e le credenziali sono
 *     compilate, i PDF vengono caricati in Google Drive invece che
 *     nel mock. Necessita di un Client OAuth web + chiave API.
 *
 *   debug:
 *     Attivato automaticamente su localhost/127.0.0.1 o con ?debug=1.
 *     In debug resta il vecchio flusso d'invito, il selettore ruolo
 *     manuale e i dati dimostrativi. In produzione si usa il login
 *     (Nome / Cognome / Email) gestito dagli amministratori.
 * ============================================================= */

window.APP_CONFIG = (function () {
  "use strict";

  function has(param) {
    try {
      return new URLSearchParams(window.location.search).get(param) === "1";
    } catch (e) {
      return false;
    }
  }

  function debugEnv() {
    var host = window.location && window.location.hostname;
    if (!host) return true; /* apertura come file: tratta come sviluppo */
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.indexOf(".local") !== -1
    );
  }

  return {
    /* Sorgente dati: "auto" | "mock" | "firebase" */
    backend: "auto",

    /* Debug: forzabile con APP_CONFIG.debug = true sotto. */
    debug: debugEnv() || has("debug"),

    /* ----- Firebase (storage dei dati) -----
       Compila questi campi con le credenziali del tuo progetto
       Firebase (Console > Impostazioni progetto > Configurazione SDK).
       Con backend "auto" la presenza di apiKey+projectId abilita
       Firebase automaticamente. */
    firebase: {
      apiKey: "AIzaSyAf2JXdZT2D-O6Q5SWpW2lnRCxx231RvJs",
      authDomain: "banda-rozzano.firebaseapp.com",
      projectId: "banda-rozzano",
      storageBucket: "banda-rozzano.firebasestorage.app",
      messagingSenderId: "703088341410",
      appId: "1:703088341410:web:8c0ffaaf2406fcfdaac2fb",
      /* Id di misura (Analytics, opzionale). */
      measureId: "G-NHL1GZDJ0V",
      /* Regione delle Cloud Functions (es. "us-central1"). */
      functionsRegion: "us-central1"
    },

    /* ----- Google Drive (storage dei file PDF) -----
       Per usarlo: 1) abilitare Drive API su Google Cloud,
       2) creare un OAuth Client ID web e compilare clientId,
       3) creare una cartella Drive dedicata e condividerla,
       4) copiarne l'id in rootFolderId. */
    drive: {
      enabled: true,
      clientId: "703088341410-ko60ovkfsqaba2thikdur4l194tdeo9e.apps.googleusercontent.com",
      apiKey: "AIzaSyAQONqFXaIzyM2TNDVMgc5YULIuE4ao_5I",
      rootFolderId: "1_oXec9wVIMseXa1m_zOe0UHdrt3Q9ADB",
      /* Scope minimi richiesti */
      scopes: ["https://www.googleapis.com/auth/drive.file"]
    },

    /* ----- Notifiche push (Cloudflare Worker gratuito) -----
       Invia le notifiche Web Push registrando le sottoscrizioni in
       Cloudflare KV e richiamando il Worker (/subscribe, /notify).
       Sostituisce le Cloud Functions (che richiedevano il piano a
       pagamento Blaze). */
    push: {
      workerUrl: "https://banda-push.bandarozzano.workers.dev"
    }
  };
})();
