/* =============================================================
 * Banda - pickers.js
 * Selettori customizzati allineati all'estetica dell'app:
 *  - calendario per la data (formato dd/mm/yyyy)
 *  - selettore dell'ora (formato 24h)
 * Usati nella creazione/modifica di un evento.
 * Dipendenze: format.js, ui.js.
 * ============================================================= */

window.Pickers = (function () {
  "use strict";

  var WEEKDAYS = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];

  var dateState = { onSelect: null, view: null, selected: "" };
  var timeState = { onSelect: null, hour: 19, minute: 0 };

  function pad2(n) {
    return n < 10 ? "0" + n : "" + n;
  }

  function dateModal() {
    return UI.byId("datepicker-modal");
  }

  function timeModal() {
    return UI.byId("timepicker-modal");
  }

  /* ----------------------------------------------------------
   * Calendario (data)
   * -------------------------------------------------------- */
  function openDate(onSelect, isoValue) {
    dateState.onSelect = onSelect;
    dateState.selected = isoValue || "";

    var now = new Date();
    var parts = Format.parseDateParts(isoValue);
    dateState.view = parts
      ? new Date(parts.y, parts.m, 1)
      : new Date(now.getFullYear(), now.getMonth(), 1);

    renderDate();
    var modal = dateModal();
    if (modal) modal.hidden = false;
  }

  function closeDate() {
    var modal = dateModal();
    if (modal) modal.hidden = true;
    dateState.onSelect = null;
  }

  function finishDate(iso) {
    var callback = dateState.onSelect;
    closeDate();
    if (callback) callback(iso);
  }

  function renderDate() {
    var wrap = UI.byId("datepicker-render");
    if (!wrap) return;
    UI.clear(wrap);

    var view = dateState.view;
    var year = view.getFullYear();
    var month = view.getMonth();

    /* Intestazione: navigazione + titolo mese/anno */
    var head = UI.create("div", "picker-cal__head");
    var prev = UI.create("button", "picker-cal__nav", "‹");
    prev.type = "button";
    prev.dataset.nav = "prev";
    prev.setAttribute("aria-label", "Mese precedente");
    head.appendChild(prev);

    head.appendChild(
      UI.create("strong", "picker-cal__title", Format.MONTHS_FULL[month] + " " + year)
    );

    var next = UI.create("button", "picker-cal__nav", "›");
    next.type = "button";
    next.dataset.nav = "next";
    next.setAttribute("aria-label", "Mese successivo");
    head.appendChild(next);

    wrap.appendChild(head);

    /* Intestazione giorni della settimana */
    var week = UI.create("div", "picker-cal__week");
    WEEKDAYS.forEach(function (label) {
      week.appendChild(UI.create("span", "picker-cal__weekday", label));
    });
    wrap.appendChild(week);

    /* Griglia giorni */
    var grid = UI.create("div", "picker-cal__grid");
    var first = new Date(year, month, 1);
    var leading = (first.getDay() + 6) % 7; /* la settimana parte da lunedi */
    var days = new Date(year, month + 1, 0).getDate();

    var today = new Date();
    today.setHours(0, 0, 0, 0);

    for (var i = 0; i < leading; i++) {
      grid.appendChild(UI.create("span", "picker-cal__cell picker-cal__cell--blank", ""));
    }

    for (var d = 1; d <= days; d++) {
      var iso = year + "-" + pad2(month + 1) + "-" + pad2(d);
      var cls = "picker-cal__cell";
      if (iso === dateState.selected) cls += " picker-cal__cell--selected";
      if (new Date(year, month, d).getTime() === today.getTime()) {
        cls += " picker-cal__cell--today";
      }

      var cell = UI.create("button", cls, String(d));
      cell.type = "button";
      cell.dataset.date = iso;
      grid.appendChild(cell);
    }

    wrap.appendChild(grid);

    /* Azioni */
    var actions = UI.create("div", "picker-cal__actions");
    var cancel = UI.create("button", "btn btn--ghost", "Annulla");
    cancel.type = "button";
    cancel.dataset.calAction = "cancel";
    actions.appendChild(cancel);

    if (dateState.selected) {
      var clear = UI.create("button", "btn btn--ghost", "Cancella data");
      clear.type = "button";
      clear.dataset.calAction = "clear";
      actions.appendChild(clear);
    }

    wrap.appendChild(actions);
  }

  function bindDate() {
    var render = UI.byId("datepicker-render");
    var modal = dateModal();

    if (render) {
      render.addEventListener("click", function (event) {
        var node = event.target;
        if (!node || !node.dataset) return;

        if (node.dataset.date) {
          dateState.selected = node.dataset.date;
          finishDate(dateState.selected);
          return;
        }

        if (node.dataset.nav) {
          var delta = node.dataset.nav === "next" ? 1 : -1;
          dateState.view = new Date(
            dateState.view.getFullYear(),
            dateState.view.getMonth() + delta,
            1
          );
          renderDate();
          return;
        }

        if (node.dataset.calAction) {
          if (node.dataset.calAction === "clear") finishDate("");
          else closeDate();
        }
      });
    }

    if (modal) {
      var backdrop = modal.querySelector(".modal__backdrop");
      if (backdrop) backdrop.addEventListener("click", closeDate);
    }
  }

  /* ----------------------------------------------------------
   * Selettore ora (24h)
   * -------------------------------------------------------- */
  function openTime(onSelect, value) {
    timeState.onSelect = onSelect;

    var match = /^(\d{1,2}):(\d{2})$/.exec(value || "");
    if (match) {
      timeState.hour = parseInt(match[1], 10);
      timeState.minute = parseInt(match[2], 10);
    } else {
      timeState.hour = 19;
      timeState.minute = 0;
    }

    renderTime();
    var modal = timeModal();
    if (modal) modal.hidden = false;
  }

  function closeTime() {
    var modal = timeModal();
    if (modal) modal.hidden = true;
    timeState.onSelect = null;
  }

  function finishTime(value) {
    var callback = timeState.onSelect;
    closeTime();
    if (callback) callback(value);
  }

  function renderTime() {
    var wrap = UI.byId("timepicker-render");
    if (!wrap) return;
    UI.clear(wrap);

    var body = UI.create("div", "picker-time__body");

    /* Colonne: Ore (00-23) */
    var hoursCol = UI.create("div", "picker-time__col");
    hoursCol.appendChild(UI.create("p", "picker-time__label", "Ora"));
    var hoursList = UI.create("div", "picker-time__list");
    for (var h = 0; h < 24; h++) {
      hoursList.appendChild(
        timeItem(h, "hour", h === timeState.hour)
      );
    }
    hoursCol.appendChild(hoursList);
    body.appendChild(hoursCol);

    /* Colonne: Minuti (00-59 a passi di 5) */
    var minutesCol = UI.create("div", "picker-time__col");
    minutesCol.appendChild(UI.create("p", "picker-time__label", "Minuti"));
    var minutesList = UI.create("div", "picker-time__list");
    for (var m = 0; m < 60; m += 5) {
      minutesList.appendChild(
        timeItem(m, "minute", m === timeState.minute)
      );
    }
    minutesCol.appendChild(minutesList);
    body.appendChild(minutesCol);

    wrap.appendChild(body);

    /* Anteprima dell'orario selezionato */
    wrap.appendChild(
      UI.create("p", "picker-time__preview",
        pad2(timeState.hour) + ":" + pad2(timeState.minute))
    );

    /* Azioni */
    var actions = UI.create("div", "picker-cal__actions");
    var cancel = UI.create("button", "btn btn--ghost", "Annulla");
    cancel.type = "button";
    cancel.dataset.timeAction = "cancel";
    actions.appendChild(cancel);

    var ok = UI.create("button", "btn btn--primary", "OK");
    ok.type = "button";
    ok.dataset.timeAction = "ok";
    actions.appendChild(ok);

    wrap.appendChild(actions);
  }

  function timeItem(value, type, selected) {
    var item = UI.create(
      "button",
      "picker-time__item" + (selected ? " is-selected" : ""),
      pad2(value)
    );
    item.type = "button";
    item.dataset.type = type;
    item.dataset.val = String(value);
    return item;
  }

  function bindTime() {
    var render = UI.byId("timepicker-render");
    var modal = timeModal();

    if (render) {
      render.addEventListener("click", function (event) {
        var node = event.target;
        if (!node || !node.dataset) return;

        if (node.dataset.type) {
          if (node.dataset.type === "hour") {
            timeState.hour = parseInt(node.dataset.val, 10);
          } else {
            timeState.minute = parseInt(node.dataset.val, 10);
          }
          renderTime();
          return;
        }

        if (node.dataset.timeAction) {
          if (node.dataset.timeAction === "ok") {
            finishTime(pad2(timeState.hour) + ":" + pad2(timeState.minute));
          } else {
            closeTime();
          }
        }
      });
    }

    if (modal) {
      var backdrop = modal.querySelector(".modal__backdrop");
      if (backdrop) backdrop.addEventListener("click", closeTime);
    }
  }

  /* ----------------------------------------------------------
   * Inizializzazione
   * -------------------------------------------------------- */
  function init() {
    bindDate();
    bindTime();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  return {
    init: init,
    openDate: openDate,
    openTime: openTime
  };
})();
