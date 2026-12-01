/* =============================================================
 * Banda - js/backend/drive.js
 * Storage dei file (PDF spartiti) su Google Drive.
 *
 * Usa Google Identity Services (GIS) per l'autorizzazione OAuth e
 * la Drive REST API v3 via fetch.
 *
 * Prerequisiti (vedi README):
 *   - Drive API abilitata su Google Cloud;
 *   - un OAuth Client ID web (clientId) e una API key;
 *   - una cartella Drive dedicata e condivisa (rootFolderId).
 *
 * Se non configurato, tutte le funzioni restituiscono null/false:
 * in quel caso il driver Firestore archivia i PDF come data URL
 * (fallback) oppure il mock resta la sorgente.
 * ============================================================= */

window.DriveStore = (function () {
  "use strict";

  var GIS_SRC = "https://accounts.google.com/gsi/client";

  var state = {
    ready: false,
    tokenClient: null,
    accessToken: null,
    loading: null
  };

  function cfg() {
    return (window.APP_CONFIG && window.APP_CONFIG.drive) || {};
  }

  function isConfigured() {
    var d = cfg();
    return !!(d.enabled && d.clientId && d.apiKey && d.rootFolderId);
  }

  /* Carica GIS una sola volta (idempotente). */
  function loadGis() {
    if (state.loading) return state.loading;
    if (window.google && window.google.accounts && window.google.accounts.oauth2) {
      state.loading = Promise.resolve();
      return state.loading;
    }
    if (!isConfigured()) {
      state.loading = Promise.resolve(false);
      return state.loading;
    }

    state.loading = new Promise(function (resolve) {
      var script = document.createElement("script");
      script.src = GIS_SRC;
      script.async = true;
      script.onload = function () { resolve(true); };
      script.onerror = function () { resolve(false); };
      document.head.appendChild(script);
    });
    return state.loading;
  }

  function initTokenClient() {
    if (state.tokenClient) return state.tokenClient;
    var d = cfg();
    state.tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: d.clientId,
      scope: d.scopes.join(" "),
      callback: function (response) {
        state.accessToken = response && response.access_token;
        state.ready = !!state.accessToken;
      }
    });
    return state.tokenClient;
  }

  /* Richiede (o riusa) un token di accesso. userGesture=true quando
     chiamato direttamente dentro un gesto utente (altrimenti il
     browser blocca il popup OAuth). */
  function ensureToken(userGesture) {
    return loadGis().then(function () {
      var d = cfg();
      if (!d.clientId || !window.google) return null;

      var client = initTokenClient();
      return new Promise(function (resolve) {
        if (state.accessToken) return resolve(state.accessToken);

        try {
          client.requestAccessToken({ prompt: userGesture ? "" : "consent" });
        } catch (e) {
          resolve(null);
        }

        /* La chiamata di callback di GIS è asincrona: risolviamo
           appena il token è pronto (poll breve). */
        var guard = 0;
        var timer = window.setInterval(function () {
          guard += 1;
          if (state.accessToken) {
            window.clearInterval(timer);
            resolve(state.accessToken);
          } else if (guard > 60) {
            window.clearInterval(timer);
            resolve(null);
          }
        }, 300);
      });
    });
  }

  function api(path, options, token) {
    return fetch("https://www.googleapis.com/drive/v3" + path, {
      method: options.method || "GET",
      headers: Object.assign(
        { Authorization: "Bearer " + token },
        options.headers || {}
      ),
      body: options.body || undefined
    }).then(function (res) {
      if (!res.ok) throw new Error("Drive API: " + res.status);
      return res.json();
    });
  }

  /* Converti un data URL in ArrayBuffer. */
  function dataUrlToArrayBuffer(dataUrl) {
    return fetch(dataUrl).then(function (res) { return res.arrayBuffer(); });
  }

  /* Carica un file nella cartella di root. Torna { id, webViewLink }. */
  function uploadFile(fileName, dataUrl) {
    var d = cfg();
    return ensureToken(true).then(function (token) {
      if (!token) return null;
      return dataUrlToArrayBuffer(dataUrl).then(function (buf) {
        var metadata = {
          name: fileName,
          parents: [d.rootFolderId],
          mimeType: "application/pdf"
        };
        var boundary = "bnda" + Date.now().toString(36);
        var body = new Blob([
          "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" +
            JSON.stringify(metadata) +
            "\r\n--" + boundary + "\r\nContent-Type: application/pdf\r\nContent-Transfer-Encoding: base64\r\n\r\n",
          dataUrl.split(",")[1],
          "\r\n--" + boundary + "--"
        ]);

        return api("/files?uploadType=multipart&fields=id,name,webViewLink", {
          method: "POST",
          headers: { "Content-Type": "multipart/related; boundary=" + boundary },
          body: body
        }, token).then(function (file) {
          return file || null;
        });
      });
    });
  }

  function deleteFile(id) {
    return ensureToken(true).then(function (token) {
      if (!token) return false;
      return api("/files/" + encodeURIComponent(id), { method: "DELETE" }, token)
        .then(function () { return true; })
        .catch(function () { return false; });
    });
  }

  function renameFile(id, name) {
    return ensureToken(true).then(function (token) {
      if (!token) return false;
      return api("/files/" + encodeURIComponent(id), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name })
      }, token).then(function () { return true; }).catch(function () { return false; });
    });
  }

  /* URL per il viewer e per il download diretto. */
  function viewUrl(id) {
    return "https://drive.google.com/file/d/" + encodeURIComponent(id) + "/view";
  }

  function downloadUrl(id) {
    return "https://drive.google.com/uc?export=download&id=" + encodeURIComponent(id);
  }

  return {
    isConfigured: isConfigured,
    ensureToken: ensureToken,
    uploadFile: uploadFile,
    deleteFile: deleteFile,
    renameFile: renameFile,
    viewUrl: viewUrl,
    downloadUrl: downloadUrl
  };
})();
