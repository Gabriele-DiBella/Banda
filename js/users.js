/* =============================================================
 * Banda - js/users.js
 * Amministrazione > Utenti (solo admin).
 * Elenco dell'anagrafica presa dal database, indicazione di chi non
 * ha ancora completato il primo accesso, modifica dei dati e
 * aggiunta di nuovi utenti.
 * ============================================================= */

window.Users = (function () {
  "use strict";

  var el = {};
  var state = {
    list: [],
    editingId: null,
    loaded: false
  };

  function init() {
    cacheDom();
    bind();
  }

  function cacheDom() {
    el.list = UI.byId("users-list");
    el.empty = UI.byId("users-empty");
    el.addBtn = UI.byId("btn-add-user");
    el.count = UI.byId("users-count");
    el.modal = UI.byId("user-modal");
    el.form = UI.byId("user-form");
    el.title = UI.byId("user-modal-title");
    el.text = UI.byId("user-modal-text");
    el.first = UI.byId("user-first");
    el.last = UI.byId("user-last");
    el.email = UI.byId("user-email");
    el.password = UI.byId("user-password");
    el.role = UI.byId("user-role");
    el.saveBtn = UI.byId("user-form-save");
    el.firstLoginNote = UI.byId("user-first-login-note");
    el.backdrop = el.modal ? el.modal.querySelector(".modal__backdrop") : null;
  }

  function bind() {
    if (el.addBtn) {
      el.addBtn.addEventListener("click", function () {
        openEditor(null);
      });
    }

    if (el.form) {
      el.form.addEventListener("submit", submit);
    }

    if (el.modal) {
      function close() {
        el.modal.hidden = true;
      }
      if (el.backdrop) el.backdrop.addEventListener("click", close);
      el.modal.addEventListener("keydown", function (e) {
        if (e.key === "Escape") close();
      });
    }
  }

  /* ----------------------------------------------------------
   * Dati
   * -------------------------------------------------------- */
  function onViewEnter() {
    return load({ showLoader: true });
  }

  function load(options) {
    var opts = options || {};
    if (opts.showLoader) UI.showLoader("Caricamento utenti");

    return API.getUsers()
      .then(function (list) {
        state.list = list || [];
        state.loaded = true;
        if (opts.showLoader) UI.hideLoader();
        render();
        return state.list;
      })
      .catch(function () {
        if (opts.showLoader) UI.hideLoader();
        UI.toast("Impossibile caricare gli utenti.", "error");
        return [];
      });
  }

  function refresh() {
    if (state.loaded) load({});
  }

  /* ----------------------------------------------------------
   * Rendering
   * -------------------------------------------------------- */
  function initials(firstName, lastName) {
    var a = (firstName || "").charAt(0);
    var b = (lastName || "").charAt(0);
    return ((a + b).toUpperCase()) || "--";
  }

  function render() {
    var rows = state.list;

    if (el.count) el.count.textContent = String(rows.length);
    if (el.empty) el.empty.hidden = rows.length > 0;

    if (!el.list) return;
    UI.clear(el.list);

    rows.forEach(function (user) {
      el.list.appendChild(buildRow(user));
    });
  }

  function buildRow(user) {
    var me = window.Auth && window.Auth.getUserId ? window.Auth.getUserId() : null;

    var row = UI.create("div", "user-row");

    var avatar = UI.create("span", "avatar user-row__avatar", initials(user.firstName, user.lastName));
    row.appendChild(avatar);

    var body = UI.create("div", "user-row__body");
    var name = UI.create("p", "user-row__name", (user.firstName + " " + user.lastName).trim() || "—");
    body.appendChild(name);

    var meta = UI.create("p", "user-row__meta", user.email || "");
    if (user.role === "admin" || user.role === "superAdmin") {
      meta.appendChild(UI.create("span", "user-row__role",
        user.role === "superAdmin" ? "Super Admin" : "Amministratore"));
    }
    body.appendChild(meta);

    if (!user.firstLoginDone) {
      var wait = UI.create("span", "user-row__wait", "Primo accesso non effettuato");
      body.appendChild(wait);
    }
    row.appendChild(body);

    var actions = UI.create("div", "user-row__actions");
    var edit = UI.create("button", "btn btn--ghost btn--sm", "Modifica");
    edit.type = "button";
    edit.addEventListener("click", function () {
      openEditor(user);
    });
    actions.appendChild(edit);

    if (me !== user.id) {
      var del = UI.create("button", "btn btn--danger btn--sm", "Rimuovi");
      del.type = "button";
      del.addEventListener("click", function () {
        confirmDelete(user);
      });
      actions.appendChild(del);
    }

    row.appendChild(actions);
    return row;
  }

  /* ----------------------------------------------------------
   * Editor (aggiungi / modifica)
   * -------------------------------------------------------- */
  function openEditor(user) {
    if (!el.modal) return;

    var editing = !!user;
    state.editingId = editing ? user.id : null;

    if (el.title) el.title.textContent = editing ? "Modifica utente" : "Nuovo utente";
    if (el.text) {
      el.text.textContent = editing
        ? "Aggiorna i dati di questo membro."
        : "I dati di accesso (Nome, Cognome, Email) sono pre-salvati dall'amministratore.";
    }
    if (el.firstLoginNote) {
      el.firstLoginNote.hidden = !editing;
    }

    if (el.first) el.first.value = editing ? (user.firstName || "") : "";
    if (el.last) el.last.value = editing ? (user.lastName || "") : "";
    if (el.email) el.email.value = editing ? (user.email || "") : "";
    if (el.password) el.password.value = "";
    if (el.role) el.role.value = editing
      ? (user.role === "superAdmin" ? "superAdmin" : user.role === "admin" ? "admin" : "user")
      : "user";

    ["user-first", "user-last", "user-email", "user-password"].forEach(function (id) {
      UI.clearFieldError(id);
    });

    el.modal.hidden = false;
    if (el.first) el.first.focus();
  }

  function submit(event) {
    if (event) event.preventDefault();

    var firstName = String((el.first && el.first.value) || "").trim();
    var lastName = String((el.last && el.last.value) || "").trim();
    var email = String((el.email && el.email.value) || "").trim().toLowerCase();
    var role = el.role ? el.role.value : "user";

    /* Solo un Super Admin puo assegnare/gestire il ruolo superAdmin.
       Gli admin normali restano limitati a "admin" al massimo. */
    var canSuper = window.Auth && typeof window.Auth.isSuperAdmin === "function"
      ? window.Auth.isSuperAdmin()
      : false;
    if (role === "superAdmin" && !canSuper) role = "admin";

    var ok = true;
    if (firstName.length < 2) {
      UI.setFieldError("user-first", "Inserisci il nome (almeno 2 caratteri).");
      ok = false;
    } else {
      UI.clearFieldError("user-first");
    }
    if (lastName.length < 2) {
      UI.setFieldError("user-last", "Inserisci il cognome (almeno 2 caratteri).");
      ok = false;
    } else {
      UI.clearFieldError("user-last");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      UI.setFieldError("user-email", "Inserisci un'email valida.");
      ok = false;
    } else {
      UI.clearFieldError("user-email");
    }
    if (!ok) return;

    var saveBtn = el.saveBtn;
    UI.setButtonLoading(saveBtn, true);

    function done(okResult, msg, err) {
      UI.setButtonLoading(saveBtn, false);
      if (!okResult) {
        UI.setFieldError("user-email", err || "Non è stato possibile salvare. Email già in uso?");
        return;
      }
      el.modal.hidden = true;
      UI.toast(msg, "success");
      load({});
    }

    var password = String((el.password && el.password.value) || "");

    /* In modifica, se è stata assegnata una password crea/aggiorna l'account
       Firebase Auth. In creazione, createUser se ne occupa già via payload.password. */
    var ensureAuth = (state.editingId && password)
      ? API.createAuthUser(email, password).then(function () { return true; })
      : Promise.resolve(true);

    ensureAuth.then(function () {
      if (state.editingId) {
        return API.updateUser(state.editingId, { firstName: firstName, lastName: lastName, email: email, role: role })
          .then(function (u) { done(!!u, "Utente aggiornato."); })
          .catch(function () { done(false, "", "Aggiornamento non riuscito."); });
      }
      return API.createUser({ firstName: firstName, lastName: lastName, email: email, role: role, password: password })
        .then(function (u) { done(!!u, "Utente aggiunto."); })
        .catch(function () { done(false, "", "Creazione non riuscita."); });
    });
  }

  function confirmDelete(user) {
    UI.confirm({
      title: "Rimuovere l'utente?",
      text: '"' + (user.firstName + " " + user.lastName).trim() +
        "\" verrà rimosso dall'anagrafica. L'operazione non è reversibile.",
      confirmLabel: "Rimuovi",
      cancelLabel: "Annulla",
      danger: true
    }).then(function (confirmed) {
      if (!confirmed) return;

      UI.showLoader("Rimozione");
      API.deleteUser(user.id)
        .then(function (removed) {
          UI.hideLoader();
          if (!removed) {
            UI.toast("Rimozione non riuscita.", "error");
            return;
          }
          UI.toast("Utente rimosso.", "info");
          load({});
        })
        .catch(function () {
          UI.hideLoader();
          UI.toast("Rimozione non riuscita.", "error");
        });
    });
  }

  /* ----------------------------------------------------------
   * API pubblica
   * -------------------------------------------------------- */
  return {
    init: init,
    onViewEnter: onViewEnter,
    refresh: refresh
  };
})();
