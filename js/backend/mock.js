/* =============================================================
 * Banda - js/backend/mock.js
 * Driver di accesso ai dati basato su localStorage.
 * Mantiene la stessa interfaccia asincrona (Promise) degli altri
 * driver: sostituendo la sorgente (es. Firebase) le viste non
 * devono cambiare. Contiene anche l'anagrafica utenti necessaria
 * alla pagina Amministrazione > Utenti.
 * ============================================================= */

window.backendMock = (function () {
  "use strict";

  /* Endpoint/flag del futuro backend: per il mock è sempre falso. */
  var BASE_URL = "";
  var USE_MOCK = true;

  var MOCK_DELAY = 420;
  var WRITE_DELAY = 300;

  var STORAGE = {
    events: "banda.events",
    presences: "banda.presences",
    members: "banda.members",
    demo: "banda.demoMode",
    folders: "banda.folders",
    scores: "banda.scores",
    exchanges: "banda.exchanges",
    pushSubscriptions: "banda.pushSubscriptions",
    deviceId: "banda.deviceId",
    users: "banda.users"
  };

  /* Anagrafica dimostrativa: usata dal riepilogo presenze finchè il
     backend reale non fornisce i membri della banda. */
  var DEMO_MEMBERS = [
    { firstName: "Giulia", lastName: "Bianchi", instruments: ["Clarinetto", "Sax contralto"] },
    { firstName: "Marco", lastName: "Ferrari", instruments: ["Tromba"] },
    { firstName: "Sara", lastName: "Conti", instruments: ["Flauto", "Ottavino"] },
    { firstName: "Luca", lastName: "Moretti", instruments: ["Trombone"] },
    { firstName: "Elena", lastName: "Ricci", instruments: ["Percussioni"] },
    { firstName: "Paolo", lastName: "Greco", instruments: ["Tuba"] },
    { firstName: "Chiara", lastName: "Marino", instruments: ["Corno"] },
    { firstName: "Davide", lastName: "Bruno", instruments: ["Sax tenore"] }
  ];

  function delay(value, ms) {
    return new Promise(function (resolve) {
      window.setTimeout(function () {
        resolve(value);
      }, ms == null ? MOCK_DELAY : ms);
    });
  }

  function readRaw(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function writeRaw(key, value) {
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch (err) {
      return false;
    }
  }

  function readCollection(key) {
    var raw = readRaw(key);
    if (!raw) return [];
    try {
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      return [];
    }
  }

  function readMap(key) {
    var raw = readRaw(key);
    if (!raw) return {};
    try {
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (err) {
      return {};
    }
  }

  function newId(prefix) {
    return prefix + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  /* ----------------------------------------------------------
   * Anagrafica utenti (pagina Amministrazione > Utenti)
   * Ogni utente: { id, firstName, lastName, email, instruments[],
   *   uniform[], role, firstLoginDone, createdAt, updatedAt }
   * -------------------------------------------------------- */
  function getUsers() {
    return delay(null, MOCK_DELAY).then(function () {
      var list = readCollection(STORAGE.users);
      return list.sort(function (a, b) {
        return (a.lastName || "").localeCompare(b.lastName || "");
      });
    });
  }

  function createUser(payload) {
    return delay(null, WRITE_DELAY).then(function () {
      var source = payload || {};
      var email = String(source.email || "").trim().toLowerCase();
      if (!email) return null;

      var list = readCollection(STORAGE.users);
      if (list.some(function (u) { return u.email === email; })) return null;

      var stamp = new Date().toISOString();
      var user = {
        id: newId("usr"),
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
      list.push(user);
      writeRaw(STORAGE.users, JSON.stringify(list));
      return user;
    });
  }

  function updateUser(id, payload) {
    return delay(null, WRITE_DELAY).then(function () {
      var list = readCollection(STORAGE.users);
      var updated = null;

      list.forEach(function (user) {
        if (user.id === id) {
          if (payload && payload.email) {
            user.email = String(payload.email).trim().toLowerCase();
          }
          if (payload && payload.firstName != null) user.firstName = String(payload.firstName).trim();
          if (payload && payload.lastName != null) user.lastName = String(payload.lastName).trim();
          if (payload && Array.isArray(payload.instruments)) user.instruments = payload.instruments.slice();
          if (payload && Array.isArray(payload.uniform)) user.uniform = payload.uniform.slice();
          if (payload && (payload.role === "admin" || payload.role === "user")) {
            user.role = payload.role;
          }
          if (payload && typeof payload.firstLoginDone === "boolean") {
            user.firstLoginDone = payload.firstLoginDone;
          }
          user.updatedAt = new Date().toISOString();
          updated = user;
        }
      });

      if (updated) writeRaw(STORAGE.users, JSON.stringify(list));
      return updated;
    });
  }

  function deleteUser(id) {
    return delay(null, WRITE_DELAY).then(function () {
      var list = readCollection(STORAGE.users);
      var next = list.filter(function (u) { return u.id !== id; });
      if (next.length === list.length) return false;
      writeRaw(STORAGE.users, JSON.stringify(next));
      return true;
    });
  }

  /* Login: cerca l'utente per email e verifica nome/cognome.
     Nel mock non c'è reale sicurezza: serve a far provare il flusso.
     Con una password il confronto avviene lato backend. */
  function authenticate(credentials) {
    return delay(null, MOCK_DELAY).then(function () {
      var email = String((credentials && credentials.email) || "").trim().toLowerCase();
      if (!email) return null;

      var list = readCollection(STORAGE.users);
      var match = null;

      list.forEach(function (user) {
        if (match) return;
        if (user.email !== email) return;

        if (credentials && credentials.firstName) {
          if (user.firstName.toLowerCase() !== String(credentials.firstName).trim().toLowerCase()) return;
        }
        if (credentials && credentials.lastName) {
          if (user.lastName.toLowerCase() !== String(credentials.lastName).trim().toLowerCase()) return;
        }
        match = user;
      });

      return match || null;
    });
  }

  /* ----------------------------------------------------------
   * Membri della banda (roster, per presenze)
   * -------------------------------------------------------- */
  function isDemoMode() {
    return readRaw(STORAGE.demo) !== "false";
  }

  function ensureDemoMembers() {
    if (!isDemoMode()) return;

    var members = readCollection(STORAGE.members);
    var hasDemo = members.some(function (member) { return member.demo; });
    if (hasDemo) return;

    DEMO_MEMBERS.forEach(function (member, index) {
      members.push({
        id: "demo_" + (index + 1),
        firstName: member.firstName,
        lastName: member.lastName,
        instruments: member.instruments.slice(),
        role: "user",
        demo: true
      });
    });

    writeRaw(STORAGE.members, JSON.stringify(members));
  }

  function removeDemoMembers() {
    var members = readCollection(STORAGE.members).filter(function (member) {
      return !member.demo;
    });
    writeRaw(STORAGE.members, JSON.stringify(members));
  }

  function setDemoMode(on) {
    var enabled = on !== false;
    writeRaw(STORAGE.demo, enabled ? "true" : "false");
    if (enabled) ensureDemoMembers();
    else removeDemoMembers();
    return enabled;
  }

  /* Registra (o aggiorna) il membro corrispondente al profilo locale. */
  function syncLocalMember(profile) {
    if (!profile || !profile.id) return Promise.resolve(null);

    var members = readCollection(STORAGE.members);
    var found = null;

    members.forEach(function (member) {
      if (member.id === profile.id) found = member;
    });

    var next = {
      id: profile.id,
      firstName: profile.firstName || "",
      lastName: profile.lastName || "",
      instruments: profile.instruments || [],
      role: (profile.role === "admin" || profile.role === "superAdmin") ? profile.role : "user",
      local: true
    };

    if (found) Object.assign(found, next);
    else members.push(next);

    writeRaw(STORAGE.members, JSON.stringify(members));
    return Promise.resolve(next);
  }

  function getMembers() {
    return delay(null, MOCK_DELAY).then(function () {
      ensureDemoMembers();

      var members = readCollection(STORAGE.members);
      return members.sort(function (a, b) {
        if (a.local && !b.local) return -1;
        if (b.local && !a.local) return 1;
        return (a.lastName || "").localeCompare(b.lastName || "");
      });
    });
  }

  function demoStatus(eventId, memberId) {
    var source = String(eventId) + "|" + String(memberId);
    var hash = 0;

    for (var i = 0; i < source.length; i++) {
      hash = (hash * 31 + source.charCodeAt(i)) % 100003;
    }

    var bucket = hash % 10;
    if (bucket < 6) return "yes";
    if (bucket < 8) return "no";
    return null;
  }

  function request(path, options) {
    if (USE_MOCK) {
      return Promise.reject(new Error("Backend non ancora collegato (mock attivo)."));
    }
    var opts = options || {};
    return fetch(BASE_URL + path, {
      method: opts.method || "GET",
      headers: Object.assign({ "Content-Type": "application/json" }, opts.headers || {}),
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      if (!res.ok) throw new Error("Richiesta fallita: " + res.status);
      return res.json();
    });
  }

  /* ----------------------------------------------------------
   * Scambi di divisa
   * -------------------------------------------------------- */
  var DEMO_EXCHANGES = [
    { ownerId: "demo_1", ownerName: "Giulia Bianchi", item: "hat", haveSize: "M", wantSize: "L" },
    { ownerId: "demo_2", ownerName: "Marco Ferrari", item: "hat", haveSize: "L", wantSize: "M" },
    { ownerId: "demo_3", ownerName: "Sara Conti", item: "jacket", haveSize: "S", wantSize: "M" },
    { ownerId: "demo_4", ownerName: "Luca Moretti", item: "jacket", haveSize: "M", wantSize: "S" },
    { ownerId: "demo_5", ownerName: "Elena Ricci", item: "shirt_winter", haveSize: "L", wantSize: "XL" },
    { ownerId: "demo_6", ownerName: "Paolo Greco", item: "shirt_winter", haveSize: "XL", wantSize: "L" },
    { ownerId: "demo_7", ownerName: "Chiara Marino", item: "pants", haveSize: "S", wantSize: "L" },
    { ownerId: "demo_8", ownerName: "Davide Bruno", item: "pants", haveSize: "L", wantSize: "S" }
  ];

  var EXCHANGE_SEEDED = "banda.exchangesSeeded";

  function ensureDemoExchanges() {
    if (readRaw(EXCHANGE_SEEDED) === "1") return;

    var list = readCollection(STORAGE.exchanges);
    var stamp = new Date().toISOString();

    DEMO_EXCHANGES.forEach(function (req, index) {
      list.push({
        id: "demo_xchg_" + (index + 1),
        ownerId: req.ownerId,
        ownerName: req.ownerName,
        item: req.item,
        itemLabel: req.itemLabel || "",
        haveSize: req.haveSize,
        wantSize: req.wantSize,
        createdAt: stamp
      });
    });

    writeRaw(STORAGE.exchanges, JSON.stringify(list));
    writeRaw(EXCHANGE_SEEDED, "1");
  }

  function getExchanges() {
    return delay(null, MOCK_DELAY).then(function () {
      /* Gli scambi demo vengono seminati solo in modalita debug. */
      var cfg = window.APP_CONFIG || {};
      if (cfg.debug !== false) ensureDemoExchanges();

      var list = readCollection(STORAGE.exchanges);
      return list.sort(function (a, b) {
        return String(a.createdAt).localeCompare(String(b.createdAt));
      });
    });
  }

  function createExchange(payload) {
    return delay(null, WRITE_DELAY).then(function () {
      var list = readCollection(STORAGE.exchanges);
      var request = {
        id: newId("xchg"),
        ownerId: payload.ownerId || "",
        ownerName: String(payload.ownerName || ""),
        item: payload.item || "",
        itemLabel: String(payload.itemLabel || ""),
        haveSize: String(payload.haveSize || ""),
        wantSize: String(payload.wantSize || ""),
        createdAt: new Date().toISOString()
      };
      list.push(request);
      writeRaw(STORAGE.exchanges, JSON.stringify(list));
      return request;
    });
  }

  function deleteExchange(id) {
    return delay(null, WRITE_DELAY).then(function () {
      var list = readCollection(STORAGE.exchanges);
      var next = list.filter(function (req) { return req.id !== id; });
      writeRaw(STORAGE.exchanges, JSON.stringify(next));
      return next.length !== list.length;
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

  function sortEvents(list) {
    return list.slice().sort(function (a, b) {
      return eventTimestamp(a) - eventTimestamp(b);
    });
  }

  function normalizeEvent(payload, existing) {
    var source = payload || {};
    var base = existing || {};

    function pick(value, fallback) {
      return value != null ? value : fallback;
    }

    return {
      id: base.id || source.id || newId("evt"),
      title: String(pick(source.title, base.title) || "").trim(),
      date: String(pick(source.date, base.date) || ""),
      time: String(pick(source.time, base.time) || ""),
      location: String(pick(source.location, base.location) || "").trim(),
      setlist: String(pick(source.setlist, base.setlist) || ""),
      notes: String(pick(source.notes, base.notes) || ""),
      createdAt: base.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  function getEvents() {
    return delay(null, MOCK_DELAY).then(function () {
      return sortEvents(readCollection(STORAGE.events));
    });
  }

  function getEvent(id) {
    return getEvents().then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === id) return list[i];
      }
      return null;
    });
  }

  function createEvent(payload) {
    return delay(null, WRITE_DELAY).then(function () {
      var list = readCollection(STORAGE.events);
      var event = normalizeEvent(payload, null);
      list.push(event);
      writeRaw(STORAGE.events, JSON.stringify(list));
      return event;
    });
  }

  function updateEvent(id, payload) {
    return delay(null, WRITE_DELAY).then(function () {
      var list = readCollection(STORAGE.events);
      var updated = null;

      for (var i = 0; i < list.length; i++) {
        if (list[i].id === id) {
          updated = normalizeEvent(payload, list[i]);
          list[i] = updated;
        }
      }

      if (updated) writeRaw(STORAGE.events, JSON.stringify(list));
      return updated;
    });
  }

  function deleteEvent(id) {
    return delay(null, WRITE_DELAY).then(function () {
      var list = readCollection(STORAGE.events);
      var next = list.filter(function (item) { return item.id !== id; });

      writeRaw(STORAGE.events, JSON.stringify(next));

      var presences = readMap(STORAGE.presences);
      if (presences[id]) {
        delete presences[id];
        writeRaw(STORAGE.presences, JSON.stringify(presences));
      }

      return next.length !== list.length;
    });
  }

  /* ----------------------------------------------------------
   * Presenze
   * -------------------------------------------------------- */
  function normalizePresences(map, members) {
    var localMember = null;
    members.forEach(function (member) {
      if (member.local) localMember = member;
    });

    var changed = false;

    Object.keys(map).forEach(function (eventId) {
      var entry = map[eventId];

      if (entry && (entry.status !== undefined || entry.note !== undefined)) {
        var key = (localMember && localMember.id) || "local";
        var migrated = {};
        migrated[key] = {
          status: entry.status != null ? entry.status : null,
          note: entry.note || "",
          updatedAt: entry.updatedAt || new Date().toISOString()
        };
        map[eventId] = migrated;
        changed = true;
      }
    });

    if (changed) writeRaw(STORAGE.presences, JSON.stringify(map));
    return map;
  }

  function getPresences() {
    return delay(null, MOCK_DELAY).then(function () {
      return normalizePresences(readMap(STORAGE.presences), readCollection(STORAGE.members));
    });
  }

  function getPresence(eventId, memberId) {
    return getPresences().then(function (map) {
      var forEvent = map[eventId] || {};
      return forEvent[memberId] || null;
    });
  }

  function savePresence(eventId, memberId, payload) {
    return delay(null, 220).then(function () {
      var map = readMap(STORAGE.presences);
      var forEvent = map[eventId] || {};
      var current = forEvent[memberId] || {};
      var source = payload || {};

      forEvent[memberId] = {
        status: source.status != null ? source.status : current.status || null,
        note: source.note != null ? source.note : current.note || "",
        updatedAt: new Date().toISOString()
      };

      map[eventId] = forEvent;
      writeRaw(STORAGE.presences, JSON.stringify(map));
      return forEvent[memberId];
    });
  }

  /* ----------------------------------------------------------
   * Riepilogo presenze
   * -------------------------------------------------------- */
  function buildSummary(eventId, presences, members) {
    var forEvent = presences[eventId] || {};
    var present = [];
    var absent = [];
    var pending = [];

    members.forEach(function (member) {
      var record = forEvent[member.id] || null;
      var status = record ? record.status : null;

      if (!status && member.demo) status = demoStatus(eventId, member.id);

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
   * In produzione i PDF vivono su Google Drive: il mock li tiene
   * come data URL, la sorgente reale su Drive.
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
    return delay(null, MOCK_DELAY).then(function () {
      var folders = readCollection(STORAGE.folders);
      var scores = readCollection(STORAGE.scores);
      var subCount = {};
      var fileCount = {};

      folders.forEach(function (folder) {
        var parent = folder.parentId || "";
        subCount[parent] = (subCount[parent] || 0) + 1;
      });

      scores.forEach(function (file) {
        var parent = file.folderId || "";
        fileCount[parent] = (fileCount[parent] || 0) + 1;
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
  }

  function getScores(folderId) {
    return delay(null, MOCK_DELAY).then(function () {
      var id = folderId || null;
      var files = readCollection(STORAGE.scores).filter(function (file) {
        return (file.folderId || null) === id;
      });

      files.sort(byName);
      return { folderId: id, files: files.map(stripContent) };
    });
  }

  function createFolder(payload) {
    return delay(null, WRITE_DELAY).then(function () {
      var source = payload || {};
      var name = normalizeFolderName(source.name);
      if (!name) return null;

      var stamp = new Date().toISOString();
      var folder = {
        id: newId("fld"),
        name: name,
        parentId: source.parentId || null,
        instruments: Array.isArray(source.instruments) ? source.instruments.slice() : [],
        createdAt: stamp,
        updatedAt: stamp
      };

      var list = readCollection(STORAGE.folders);
      list.push(folder);
      return writeRaw(STORAGE.folders, JSON.stringify(list)) ? folder : null;
    });
  }

  function renameFolder(id, name) {
    return delay(null, WRITE_DELAY).then(function () {
      var value = normalizeFolderName(name);
      if (!value) return null;

      var list = readCollection(STORAGE.folders);
      var updated = null;

      list.forEach(function (folder) {
        if (folder.id === id) {
          folder.name = value;
          folder.updatedAt = new Date().toISOString();
          updated = folder;
        }
      });

      if (!updated) return null;
      return writeRaw(STORAGE.folders, JSON.stringify(list)) ? updated : null;
    });
  }

  function deleteFolder(id) {
    return delay(null, WRITE_DELAY).then(function () {
      var folders = readCollection(STORAGE.folders);
      var doomed = {};

      (function collect(current) {
        doomed[current] = true;
        folders.forEach(function (folder) {
          if ((folder.parentId || null) === current) collect(folder.id);
        });
      })(id);

      var nextFolders = folders.filter(function (folder) {
        return !doomed[folder.id];
      });

      if (nextFolders.length === folders.length) return false;

      var scores = readCollection(STORAGE.scores).filter(function (file) {
        return !doomed[file.folderId || ""];
      });

      writeRaw(STORAGE.scores, JSON.stringify(scores));
      writeRaw(STORAGE.folders, JSON.stringify(nextFolders));
      return true;
    });
  }

  function createScore(payload) {
    return delay(null, WRITE_DELAY).then(function () {
      var source = payload || {};
      if (source.size != null && Number(source.size) > MAX_SCORE_BYTES) return null;

      var stamp = new Date().toISOString();
      var record = {
        id: newId("sco"),
        folderId: source.folderId || null,
        name: normalizeFileName(source.name),
        instruments: Array.isArray(source.instruments) ? source.instruments.slice() : [],
        size: Math.max(0, parseInt(source.size, 10) || 0),
        mime: "application/pdf",
        content: typeof source.content === "string" && source.content ? source.content : null,
        createdAt: stamp,
        updatedAt: stamp
      };

      var list = readCollection(STORAGE.scores);
      list.push(record);
      return writeRaw(STORAGE.scores, JSON.stringify(list)) ? stripContent(record) : null;
    });
  }

  function renameScore(id, name) {
    return delay(null, WRITE_DELAY).then(function () {
      var value = normalizeFileName(name);
      if (!value || value === ".pdf") return null;

      var list = readCollection(STORAGE.scores);
      var updated = null;

      list.forEach(function (file) {
        if (file.id === id) {
          file.name = value;
          file.updatedAt = new Date().toISOString();
          updated = file;
        }
      });

      if (!updated) return null;
      return writeRaw(STORAGE.scores, JSON.stringify(list)) ? stripContent(updated) : null;
    });
  }

  function deleteScore(id) {
    return delay(null, WRITE_DELAY).then(function () {
      var list = readCollection(STORAGE.scores);
      var next = list.filter(function (file) { return file.id !== id; });

      if (next.length === list.length) return false;
      writeRaw(STORAGE.scores, JSON.stringify(next));
      return true;
    });
  }

  function getScoreContent(id) {
    return delay(null, 160).then(function () {
      var list = readCollection(STORAGE.scores);

      for (var i = 0; i < list.length; i++) {
        if (list[i].id === id) return list[i].content || null;
      }
      return null;
    });
  }

  /* ----------------------------------------------------------
   * Push: sottoscrizioni per dispositivo
   * -------------------------------------------------------- */
  function getDeviceId() {
    var id = readRaw(STORAGE.deviceId);
    if (!id) {
      id = newId("dev");
      writeRaw(STORAGE.deviceId, id);
    }
    return id;
  }

  function savePushSubscription(subscription) {
    if (!subscription) return delay(false, 160);

    var data =
      typeof subscription.toJSON === "function" ? subscription.toJSON() : subscription;

    if (!data || !data.endpoint) return delay(false, 160);

    var list = readCollection(STORAGE.pushSubscriptions).filter(function (item) {
      return item.endpoint !== data.endpoint;
    });

    list.push({
      endpoint: data.endpoint,
      expirationTime: data.expirationTime || null,
      keys: data.keys || null,
      deviceId: getDeviceId(),
      userAgent: (window.navigator && window.navigator.userAgent) || "",
      updatedAt: Date.now()
    });

    writeRaw(STORAGE.pushSubscriptions, JSON.stringify(list));
    return delay(true, 160);
  }

  function removePushSubscription(endpoint) {
    if (!endpoint) return delay(false, 160);

    var list = readCollection(STORAGE.pushSubscriptions).filter(function (item) {
      return item.endpoint !== endpoint;
    });

    writeRaw(STORAGE.pushSubscriptions, JSON.stringify(list));
    return delay(true, 160);
  }

  function getPushSubscriptions() {
    return delay(readCollection(STORAGE.pushSubscriptions), 120);
  }

  /* API pubblica del driver */
  return {
    name: "mock",
    BASE_URL: BASE_URL,
    isMock: function () { return USE_MOCK; },
    request: request,
    authenticate: authenticate,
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
    isDemoMode: isDemoMode,
    setDemoMode: setDemoMode,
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
