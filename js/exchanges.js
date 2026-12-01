/* =============================================================
 * Banda - exchanges.js
 * Sezione Divisa: richieste di scambio di taglie della divisa.
 * Ogni utente pubblica una richiesta (elemento, taglia posseduta,
 * taglia desiderata). Da qui si gestisce la creazione/rimozione
 * delle proprie richieste, si vedono tutte le richieste della
 * banda e si trova chi condivide un abbinamento compatibile.
 * Il match (una coppia complementare) viene confermato nella Home.
 * Mock: le richieste "degli altri" sono seminate con membri demo.
 * ============================================================= */

window.Exchanges = (function () {
  "use strict";

  var state = {
    list: [],
    loaded: false,
    element: null,
    have: null,
    want: null
  };

  var el = {};
  var onDataChanged = null;

  /* ----------------------------------------------------------
   * Inizializzazione
   * -------------------------------------------------------- */
  function init(options) {
    var opts = options || {};
    onDataChanged = typeof opts.onDataChanged === "function" ? opts.onDataChanged : null;

    cacheDom();
    bind();
    syncElementOptions();
  }

  function cacheDom() {
    el.itemRoot = UI.byId("exch-item-root");
    el.have = UI.byId("exch-have");
    el.want = UI.byId("exch-want");
    el.noUniform = UI.byId("exch-no-uniform");
    el.formWrap = UI.byId("exchange-form");
    el.submit = UI.byId("exch-submit");
    el.error = UI.byId("exch-error");
    el.mineList = UI.byId("exch-mine-list");
    el.mineEmpty = UI.byId("exch-mine-empty");
    el.allList = UI.byId("exch-all-list");
    el.allEmpty = UI.byId("exch-all-empty");
    el.homePanel = UI.byId("home-exchanges-panel");
    el.homeBadge = UI.byId("home-exchanges-badge");
    el.homeList = UI.byId("home-exchanges");
    el.homeEmpty = UI.byId("home-exchanges-empty");
  }

  /* Elementi della divisa posseduti dall'utente nel proprio profilo. */
  function ownedUniformItems() {
    var user = Auth.getUser();
    return (user && user.uniform) || [];
  }

  /* Costruisce (o aggiorna) il dropdown dell'elemento usando SOLO gli
     elementi posseduti dall'utente. Se non ne possiede nessuno, il
     modulo viene nascosto e mostrato un avviso. */
  function syncElementOptions() {
    var owned = ownedUniformItems();
    var opts = Auth.UNIFORM_ITEMS
      .filter(function (item) {
        return owned.indexOf(item.id) !== -1;
      })
      .map(function (item) {
        return { value: item.id, label: item.label };
      });

    var key = opts.map(function (o) {
      return o.value;
    }).join(",");

    if (key === state.elementKey) return;
    state.elementKey = key;

    if (opts.length === 0) {
      state.element = null;
      if (el.itemRoot) el.itemRoot.innerHTML = "";
    } else {
      state.element = UI.buildDropdown(el.itemRoot, opts, null);
    }

    if (el.noUniform) el.noUniform.hidden = opts.length > 0;
    if (el.formWrap) el.formWrap.hidden = opts.length === 0;

    if (el.have) el.have.value = "";
    if (el.want) el.want.value = "";
    setError("");
  }

  function bind() {
    if (el.submit) {
      el.submit.addEventListener("click", submitRequest);
    }
  }

  /* ----------------------------------------------------------
   * Dati
   * -------------------------------------------------------- */
  function load(options) {
    var opts = options || {};
    if (opts.showLoader) UI.showLoader("Caricamento scambi");

    return API.getExchanges()
      .then(function (list) {
        state.list = list || [];
        state.loaded = true;
        if (opts.showLoader) UI.hideLoader();
        /* Un errore nel rendering dei dati non deve far comparire il
           toast di carico fallito (le richieste sono gia disponibili). */
        try {
          render();
        } catch (err) {
          console.error("[Exchanges] Errore di rendering:", err);
        }
        return state.list;
      })
      .catch(function () {
        if (opts.showLoader) UI.hideLoader();
        UI.toast("Impossibile caricare gli scambi.", "error");
        return [];
      });
  }

  function onViewEnter() {
    return load({});
  }

  function refresh() {
    if (state.loaded) render();
  }

  function all() {
    return state.list;
  }

  function mine() {
    var uid = Auth.getUserId();
    return state.list.filter(function (req) {
      return req.ownerId === uid;
    });
  }

  function others() {
    var uid = Auth.getUserId();
    return state.list.filter(function (req) {
      return req.ownerId !== uid;
    });
  }

  /* Normalizza una taglia libera (puo essere una lettera, un numero,
     anche "L/XL"): confronti case-insensitive e ignorando spazi. */
  function normSize(size) {
    return String(size || "").trim().toUpperCase();
  }

  /* Una richiesta altrui e compatibile se, per lo stesso elemento,
     scambia la taglia che io desidero con quella che io possiedo. */
  function isMatch(mineReq, otherReq) {
    return (
      otherReq.item === mineReq.item &&
      normSize(otherReq.haveSize) === normSize(mineReq.wantSize) &&
      normSize(otherReq.wantSize) === normSize(mineReq.haveSize)
    );
  }

  /* Coppie complementari tra le richieste attive dell'utente e quelle
     degli altri membri. */
  function myMatches() {
    var uid = Auth.getUserId();
    var myList = state.list.filter(function (req) {
      return req.ownerId === uid;
    });
    var matches = [];

    myList.forEach(function (mineReq) {
      state.list.forEach(function (otherReq) {
        if (otherReq.ownerId === uid) return;
        if (isMatch(mineReq, otherReq)) {
          matches.push({ mine: mineReq, other: otherReq });
        }
      });
    });

    return matches;
  }

  /* ----------------------------------------------------------
   * Rendering
   * -------------------------------------------------------- */
  function render() {
    syncElementOptions();
    renderMine();
    renderAll();
    renderHome();
  }

  function sizeBadge(label) {
    return UI.create("span", "size-badge", label);
  }

  function renderMine() {
    if (!el.mineList) return;

    UI.clear(el.mineList);
    var myList = mine();

    if (el.mineEmpty) el.mineEmpty.hidden = myList.length > 0;

    myList.forEach(function (req) {
      var card = UI.create("div", "request-card request-card--mine");
      card.appendChild(
        UI.create("p", "request-card__item", Auth.uniformLabel(req.item) || req.item)
      );

      var sizes = UI.create("div", "request-card__sizes");
      sizes.appendChild(sizeBadge(req.haveSize));
      sizes.appendChild(UI.create("span", "request-card__arrow", "→"));
      sizes.appendChild(sizeBadge(req.wantSize));
      card.appendChild(sizes);

      var actions = UI.create("div", "request-card__actions");
      var remove = UI.create("button", "btn btn--ghost btn--sm", "Rimuovi");
      remove.type = "button";
      remove.addEventListener("click", function () {
        confirmRemove(req);
      });
      actions.appendChild(remove);
      card.appendChild(actions);

      el.mineList.appendChild(card);
    });
  }

  function renderAll() {
    if (!el.allList) return;

    UI.clear(el.allList);
    var uid = Auth.getUserId();
    var myList = state.list.filter(function (req) {
      return req.ownerId === uid;
    });

    if (el.allEmpty) el.allEmpty.hidden = state.list.length > 0;

    state.list.forEach(function (req) {
      var card = UI.create("div", "request-card");
      if (req.ownerId === uid) card.classList.add("request-card--mine");

      var head = UI.create("div", "request-card__head");
      head.appendChild(UI.create("span", "request-card__owner", req.ownerName || "Membro"));
      if (req.ownerId === uid) {
        head.appendChild(UI.create("span", "request-card__tag", "Tua"));
      } else {
        var hasMatch = myList.some(function (m) {
          return isMatch(m, req);
        });
        if (hasMatch) head.appendChild(UI.create("span", "match-badge", "Match"));
      }
      card.appendChild(head);

      card.appendChild(
        UI.create("p", "request-card__item", Auth.uniformLabel(req.item) || req.item)
      );

      var sizes = UI.create("div", "request-card__sizes");
      sizes.appendChild(sizeBadge(req.haveSize));
      sizes.appendChild(UI.create("span", "request-card__arrow", "→"));
      sizes.appendChild(sizeBadge(req.wantSize));
      card.appendChild(sizes);

      el.allList.appendChild(card);
    });
  }

  /* ----------------------------------------------------------
   * Home: match con le richieste attive
   * -------------------------------------------------------- */
  function renderHome() {
    if (!el.homePanel) return;

    var matches = myMatches();

    el.homePanel.hidden = matches.length === 0;
    if (matches.length === 0) return;

    if (el.homeBadge) el.homeBadge.textContent = String(matches.length);
    if (el.homeEmpty) el.homeEmpty.hidden = true;

    UI.clear(el.homeList);

    matches.forEach(function (pair) {
      var card = UI.create("div", "match-card");
      var text = UI.create("div", "match-card__text");

      text.appendChild(
        UI.create("p", "match-card__title",
          Auth.uniformLabel(pair.mine.item) || pair.mine.item)
      );
      text.appendChild(
        UI.create("p", "match-card__meta",
          "Hai " + pair.mine.haveSize + ", cerchi " + pair.mine.wantSize)
      );
      text.appendChild(
        UI.create("p", "match-card__other",
          pair.other.ownerName + " ha " + pair.other.haveSize + ", cerca " +
          pair.other.wantSize)
      );

      card.appendChild(text);

      var confirmBtn = UI.create("button", "btn btn--primary btn--sm", "Conferma scambio");
      confirmBtn.type = "button";
      confirmBtn.addEventListener("click", function () {
        confirmMatch(pair.mine, pair.other);
      });
      card.appendChild(confirmBtn);

      el.homeList.appendChild(card);
    });
  }

  /* ----------------------------------------------------------
   * Azioni
   * -------------------------------------------------------- */
  function setError(text) {
    if (!el.error) return;
    if (!text) {
      el.error.textContent = "";
      el.error.classList.remove("is-visible");
      return;
    }
    el.error.textContent = text;
    el.error.classList.add("is-visible");
  }

  function submitRequest() {
    setError("");

    var item = state.element && state.element.getValue();
    var have = (el.have && el.have.value ? el.have.value : "").trim();
    var want = (el.want && el.want.value ? el.want.value : "").trim();

    if (!item) {
      setError("Seleziona l'elemento della divisa da scambiare.");
      return;
    }
    if (!have || !want) {
      setError("Indica sia la tua taglia sia quella desiderata.");
      return;
    }
    if (normSize(have) === normSize(want)) {
      setError("La taglia desiderata deve essere diversa da quella che hai.");
      return;
    }

    var user = Auth.getUser();
    UI.setButtonLoading(el.submit, true);

    var payload = {
      ownerId: user.id,
      ownerName: Format.fullName(user) || "Membro",
      item: item,
      itemLabel: Auth.uniformLabel(item),
      haveSize: have,
      wantSize: want
    };

    var matchesBefore = myMatches().length;

    API.createExchange(payload)
      .then(function () {
        UI.setButtonLoading(el.submit, false);
        UI.toast("Richiesta di scambio pubblicata.", "success");
        return load({});
      })
      .then(function () {
        /* Se la nuova richiesta crea un abbinamento, avvisa l'utente. */
        var matches = myMatches();
        if (matches.length > matchesBefore && matches.length > 0 && window.PushManager) {
          var pair = matches[matches.length - 1] || matches[0];
          PushManager.showLocalNotification({
            title: "Match divisa!",
            body: "Qualcuno cerca il tuo " +
              (Auth.uniformLabel(pair.mine.item) || pair.mine.item) +
              " (" + pair.mine.haveSize + ").",
            tag: "exchange-match",
            data: { url: "./index.html?view=exchange" }
          });
        }
      })
      .catch(function () {
        UI.setButtonLoading(el.submit, false);
        UI.toast("Pubblicazione non riuscita.", "error");
      });
  }

  function confirmRemove(req) {
    UI.confirm({
      title: "Rimuovere la richiesta?",
      text: "La richiesta di scambio di " +
        (Auth.uniformLabel(req.item) || req.item) +
        " verrà rimossa definitivamente.",
      confirmLabel: "Rimuovi",
      cancelLabel: "Annulla",
      danger: true
    }).then(function (confirmed) {
      if (!confirmed) return;
      UI.showLoader("Rimozione");

      API.deleteExchange(req.id)
        .then(function () {
          UI.hideLoader();
          return load({});
        })
        .catch(function () {
          UI.hideLoader();
          UI.toast("Rimozione non riuscita.", "error");
        });
    });
  }

  /* Conferma dello scambio avvenuto: vengono eliminate sia la mia
     richiesta sia quella dell'altro utente abbinato. */
  function confirmMatch(mineReq, otherReq) {
    UI.confirm({
      title: "Confermi lo scambio?",
      text: "Confermi di aver scambiato il tuo " +
        (Auth.uniformLabel(mineReq.item) || mineReq.item) +
        " " + mineReq.haveSize + " con quello di " + otherReq.ownerName +
        " (" + otherReq.haveSize + ")? Entrambe le richieste verranno chiuse.",
      confirmLabel: "Conferma scambio",
      cancelLabel: "Annulla"
    }).then(function (confirmed) {
      if (!confirmed) return;
      UI.showLoader("Conferma scambio");

      Promise.all([API.deleteExchange(mineReq.id), API.deleteExchange(otherReq.id)])
        .then(function () {
          UI.hideLoader();
          UI.toast("Scambio confermato. Richieste chiuse.", "success");
          return load({});
        })
        .catch(function () {
          UI.hideLoader();
          UI.toast("Operazione non riuscita.", "error");
        });
    });
  }

  /* ----------------------------------------------------------
   * API pubblica
   * -------------------------------------------------------- */
  return {
    init: init,
    onViewEnter: onViewEnter,
    refresh: refresh,
    load: load,
    all: all,
    mine: mine,
    myMatches: myMatches
  };
})();
