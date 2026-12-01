/* ==============================================================
 * Banda - push-config.js
 * Configurazione push condivisa tra pagina e Service Worker.
 * ---------------------------------------------------------------
 * La chiave privata VAPID corrispondente NON va mai inclusa nel
 * repository: verrà caricata sul backend (web-push) quando si
 * attiverà l'invio reale. Se si rigenera la coppia, basta
 * sostituire qui la chiave pubblica (le iscrizioni locali mock
 * non ne risentono).
 * ============================================================ */
self.PUSH_CONFIG = {
  /* Chiave pubblica VAPID (base64url, punto non compresso 0x04||X||Y). */
  vapidPublicKey:
    "BKn_L9GBdYSXIwMKgAC5-MTIcGEMuvB3Nd6RKDn47X8N-r1duaiF4t9aKiq3hjmjmlNkFzZ7e_PwAojCzmHWafs"
};
