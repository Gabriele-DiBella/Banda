# Pianificazione PWA Banda Musicale

## 1. Struttura dei File (Architettura)

Utilizzeremo un'architettura standard per una PWA basata su tecnologie web. La struttura sarà minimale ma scalabile.

```
/banda-pwa-project
├── index.html                 # Punto di ingresso dell'applicazione (Shell)
├── manifest.json              # Configurazione per l'installazione PWA
├── service-worker.js          # Gestione cache, offline e notifiche push
├── /css
│   ├── style.css              # Stili globali (minimal, animazioni)
│   └── components.css         # Stili specifici per componenti (bottoni, card, modali)
├── /js
│   ├── app.js                 # Logica principale dell'applicazione (Routing, Inizializzazione)
│   ├── auth.js                # Gestione onboarding locale, profilo e ruoli (Admin vs Utente)
│   ├── ui.js                  # Funzioni per aggiornare l'interfaccia (loading, animazioni)
│   ├── api.js                 # Chiamate al backend (fetch dati, invio presenze)
│   └── push-notifications.js  # Gestione sottoscrizione e controlli obbligatori
├── /assets
│   ├── /icons                 # Icone per il manifest
│   └── /images                # Eventuali loghi o immagini minime
└── README.md                  # Documentazione del progetto


```

## 2. Flusso delle Azioni (User Flow)

Ecco come gli utenti navigheranno all'interno dell'app.

```
[Avvio App]
    |
    v
<selection-tag>[Check Dati Utente Locali]</selection-tag> ---> (Dati Mancanti) ---> [Schermata di Onboarding (Prima volta)]
    |                                                              |---> Inserimento Nome e Cognome
    |                                                              |---> Selezione Strumenti (Multi-selezione)
    |                                                              +---> Salvataggio (Dati persistenti)
    |                                                                        |
    | (Dati Presenti) <------------------------------------------------------+
    v
[Check Permessi Notifiche]
    |
    +---> (Non Attive) ---> [Schermata Bloccante: Richiesta Notifiche] ---> (Attivazione)
    |                                                                         |
    +---> (Attive) <----------------------------------------------------------+
    |
    v
[Home Page / Dashboard Principale]
    |
    +---> (Tutti gli Utenti)
    |       |
    |       +---> [Profilo Utente]
    |               |---> Modifica Nome/Cognome
    |               +---> Aggiorna Selezione Strumenti
    |
    +---> (Utente Base)
    |       |
    |       +---> [Sezione Eventi]
    |       |       |---> Visualizza Lista Eventi
    |       |       |---> Clicca su Evento ---> [Dettaglio Evento]
    |       |                                     |---> Visualizza Scaletta/Note
    |       |                                     |---> Clicca "Ci Sono" / "Assente"
    |       |                                     +---> Aggiungi Nota Personale
    |       |
    |       +---> [Archivio Spartiti]
    |               |---> Naviga Cartelle
    |               +---> Visualizza/Scarica PDF
    |
    +---> (Utente Admin - Ruolo assegnato lato backend/amministratore)
            |
            +---> (Tutto quello che fa l'Utente Base, PIÙ:)
            |
            +---> [Gestione Eventi]
            |       |---> Crea Nuovo Evento (Data, Ora, Scaletta, Note)
            |       +---> Salva Evento ---> (Invio Automatico Notifica Push a tutti)
            |       +---> Modifica/Elimina Evento
            |
            +---> [Dashboard Presenze]
            |       +---> Visualizza Riepilogo Presenze per Evento
            |
            +---> [Gestione Spartiti]
                    |---> Cartelle: Crea / Rinomina / Elimina
                    +---> File PDF: Carica / Rinomina / Elimina


# FASE: DATABASES

## 1. Scelta della soluzione (gratuita)

| Dato | Soluzione | Note |
|---|---|---|
| Profili, eventi, presenze, richieste di scambio divisa | **Firebase** (Firestore + Authentication) | Piano *Spark* gratuito (1 GiB storage, 10 GB/banda, 50k letture+scritture al giorno) |
| Autenticazione utenti | **Firebase Auth** | Email/password (o Google), free |
| Notifiche push | **Firebase Cloud Messaging (FCM)** | Free; si integra col Service Worker VAPID gia presente |
| File spartiti (PDF) | **Google Drive** (account gratuito, 15 GB) | L'app e solo l'interfaccia: il file risiede in Drive, sul DB sta l'ID di Drive + i tag |

## 2. Architettura dati (Firestore)

Firestore e un database NoSQL a documenti: ideale per il modello flat
(l'utente legge/scrive i propri documenti, le richieste sono condivise
tra i membri).

### Collezioni

- `users`
  - `{ id, firstName, lastName, email, instruments[], uniform[], role }`
- `events`
  - `{ id, title, date, time, location, setlist[], notes, createdAt }`
- `presences`
  - `{ eventId, memberId, status, note, updatedAt }` (documento per coppia)
- `exchange_requests` (divisa)
  - `{ id, ownerId, ownerName, item, haveSize, wantSize, status, createdAt }`
- `exchanges`
  - `{ id, requestA, requestB, status, createdAt, resolvedAt }`
- `scores` (indice degli spartiti)
  - `{ id, folderId, name, size, mime, driveFileId, instruments[], createdAt }`
- `folders`
  - `{ id, name, parentId, instruments[], createdAt }`

## 3. Come si risolve ogni requisito

- **Profili/local members**: sincronizzati tra dispositivo e `users` tramite
  `Firebase Auth`. Il mock locale (`localStorage`) viene progressivamente
  sostituito senza cambiare la firma asincrona di `api.js`.
- **Scambio divisa (match + conferma)**: due richieste sono complementari se
  per lo stesso elemento le taglie volute/possedute coincidono. La conferma
  dello scambio usa una **transazione** che elimina `requestA` e `requestB` e
  registra la riga `exchanges`, evitando "doppio scambio".
- **Presenze ed eventi**: Firestore con regole di sicurezza (RLS) - solo i
  membri autenticati leggono, l'admin scrive eventi.
- **Push**: FCM, endpoint sostituisce le `push-subscriptions` locali.
- **Spartiti**: il *file* vive in Google Drive (quota 15 GB gratis); su
  Firestore restano le **Regole** di tagging/filtro per strumento. L'app si
  autentica su Drive con OAuth (modalita "uso interno", gratuita).

## 4. Regole di sicurezza (Firebase)

- `users`: lettura solo del proprio documento; scrittura del proprio.
- `events`: lettura autenticata; scrittura solo `role == 'admin'`.
- `presences`: lettura autenticata; scrittura del proprio `memberId`.
- `exchange_requests`: lettura da tutti i membri autenticati; scrittura/
  creazione propria; la conferma di scambio richiede `role` autenticato ed
  e gestita lato Cloud Function (transazione).
- `scores`/`folders`: lettura autenticata con filtro tag; scrittura admin.

## 5. Google Drive per gli spartiti

- L'utente/admin carica il PDF -> l'app crea un file in un folder Drive
  dell'account della banda e salva su Firestore `{ driveFileId, tag }`.
- Apertura: `openFile` usa l'ID di Drive e lo restituisce come URL/blob
  (stessa logica del mock, ma il sorgente e Drive e non `localStorage`).
- Quota: 15 GB gratuiti; si resta sotto soglia mantenendo solo i PDF.

## 6. Piano di migrazione

1. Firebase Auth per login/invito.
2. `api.js` -> SDK Firebase: mantenere Promise e stesse funzioni.
3. Seed Firestore con l'anagrafica esistente.
4. Spostare la creazione/eliminazione eventi su Firestore (admin).
5. Spartiti: importare in Drive e collegare `scores` -> driveFileId.
6. Push via FCM; scambio divisa con Cloud Function transazionale.


```