# TODO — Stato della messa in produzione

> **Stato aggiornato (2026-12-02):** l'app è in produzione **gratuita** e funzionante.
> Stack: GitHub Pages (hosting) + Firebase Auth (email+password) + Firestore + Google
> Drive (file) + Cloudflare Worker/KV (notifiche push gratuite).
> L'autenticazione è stata pivotata dall'originale flow *magic link / Cloud Functions*
> a **email + password** (niente Cloud Functions, quindi niente piano a pagamento).
> L'autorizzazione a Firestore è ancorata a **`request.auth.uid`** tramite la collection
> `security_roles/{uid}` (affidabile) invece di `request.auth.token.email`.

## Legenda
- ☐ = da fare
- 🟡 = in corso / parziale
- ✅ = fatto

---

## 1. Backend — Firebase (dati)

- [ ] ☐ **Compilare `js/config.js`** con i valori pubblici del progetto Firebase
  (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`).
  Con `backend: "auto"` l'app attiva Firebase appena `apiKey` + `projectId` sono valorizzati.
- [ ] ☐ **Caricare `firestore.rules`** nella console Firebase (Firestore → Regole) e **pubblicare**.
  ⚠️ Le regole richiedono che il login avvenga tramite **Cloud Function + custom token**
  (già implementato), altrimenti `request.auth` resta null e tutto viene bloccato.
- [ ] 🟡 **Creare il primo utente admin**: prima si accede con il flusso debug/invito
  oppure popolando a mano la collection `users` con un documento
  `{ role: "admin", firstLoginDone: true, ... }`. Solo un admin può poi gestire la pagina "Utenti".

## 2. Cloud Functions (login sicuro + push)

- [x] ✅ Migrato da `functions.config()` a **variabili d'ambiente `params`**
  (niente più deprecation/warning).
- [ ] ☐ **Portare il codice aggiornato in Cloud Shell** (`git pull` del repo).
- [ ] ☐ **Creare `functions/.env`** con `VAPID_PUBLIC`, `VAPID_PRIVATE`, `VAPID_SUBJECT`
  (vedi `functions/.env.example`). Il file è in `.gitignore`.
- [ ] ☐ **Installare dipendenze e deploy**:
  ```bash
  cd functions && npm install
  firebase use --add   # seleziona il progetto
  firebase deploy --only functions
  ```
  → espone `login` (HTTPS) + trigger push (`onEventWrite`, `onExchangeCreate`).
- [ ] ☐ Verificare che la Cloud Function `login` risponda 200 (test da browser/postman).

## 3. Google Drive (file spartiti)

- [ ] ☐ **Abilitare la Drive API** su Google Cloud (API e servizi).
- [ ] ☐ **Creare OAuth Client ID (tipo "Web")** e una **API key** → metterli in `js/config.js` (`drive.clientId`, `drive.apiKey`).
- [ ] ☐ **Creare/condividere una cartella "Banda - Spartiti"** e copiare il suo `rootFolderId`
  in `js/config.js` (`drive.rootFolderId`).
- [ ] ☐ Testare un upload PDF: al primo caricamento scatta il consenso OAuth (un clic).

## 4. Hosting

- [x] ✅ Parere: **GitHub Pages** è valida e gratis (HTTPS automatico, percorso relativo OK su sottopath).
  Alternativa consigliata se vuoi il meglio gratis: **Cloudflare Pages** / Netlify.
- [ ] ☐ Abilitare **GitHub Pages** sul repo (pubblico) → branch + `/docs` o `gh-pages`.
- [ ] ☐ Verificare che l'app si apra su `https://<user>.github.io/<repo>/` e che
  Service Worker / installazione funzionino (Serve HTTPS: ✅ su GitHub Pages).

## 5. Dati iniziali

- [ ] ☐ Popolare l'**anagrafica utenti** (admin crea i membri: Nome, Cognome, Email, Ruolo).
- [ ] ☐ (Facoltativo) Migrare eventuali dati del mock: eventi/presenze/spartiti sono in
  `localStorage`; con Firebase i dati vivono nel DB e vanno re-inseriti o importati.

## 6. Verifiche funzionali (test di Go-Live)

- [ ] ☐ **Login produzione**: dati non ancora pre-caricati → schermata login; dati presenti
  nella collection → accesso.
- [ ] ☐ **Primo accesso**: dopo il login compaiono solo Strumenti + Divisa (no identità) e al
  salvataggio su Firestore si imposta `firstLoginDone: true`.
- [ ] ☐ **Eventi**: pubblica/modifica/elimina da admin → la notifica push arriva sugli altri
  dispositivi (`onEventWrite`).
- [ ] ☐ **Presenze**: un membro risponde → compare nel riepilogo admin.
- [ ] ☐ **Divisa**: una richiesta che crea un match notifica l'altro membro (`onExchangeCreate`).
- [ ] ☐ **Spartiti**: upload/aperura/download PDF da Drive.
- [ ] ☐ **Notifiche**: permessi + iscrizione push (VAPID) e click che apre l'app.
- [ ] ☐ **Installazione**: da Chrome/Edge il tasto "Installa" funziona; su iOS le istruzioni "Aggiungi a Home".
- [ ] ☐ **Multi-dispositivo/omonimi**: due utenti con lo stesso nome restano distinti (identificatore = email/id utente).

## 7. Migliorie/note note (non bloccanti)

- [ ] ☐ **Hardening sicurezza**: il login Nome/Cognome/Email è un riconoscimento d'identità.
  Per massima sicurezza valutare: blocco tentativi/rate-limit sulla `login`, o passare
  progressivamente a **Firebase Auth** (es. magic link) mantenendo `users` legato a `uid`.
- [ ] ☐ **Indici Firestore**: se `query` composite (email + campi) generano errori, aggiungere
  `firestore.indexes.json` e fare `firebase deploy --only firestore:indexes`.
- [ ] ☐ **Push VAPID**: già configurata via `params`; se si rigenera la coppia aggiornare
  SIA `js/push-config.js` SIA `functions/.env`.
- [ ] ☐ **Dati dimostrativi in produzione**: in non-debug il mock non semina demo, ma assicurarsi
  di non lasciare membri `demo` nel DB Firestore.
- [ ] ☐ **Offline/PWA**: la cache del Service Worker è `banda-v9`; aggiornare la versione a ogni
  release di `js/*.js` per evitare cache stantia.
- [ ] ☐ **Docs**: aggiornare `README.md` se cambiano le scelte di hosting/credenziali.

---

## Ripartizione immediata

| Compito | Chi |
|---|---|
| Chiavi VAPID nel `.env` + deploy functions | tu (Cloud Shell) |
| Compilare `js/config.js` (Firebase + Drive) | tu mi passi i valori, io li inserisco |
| Caricare `firestore.rules` + creare admin | tu (Console Firebase) |
| Hosting GitHub Pages | tu |
| Verifiche test di Go-Live | insieme |
