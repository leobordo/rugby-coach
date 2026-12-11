// Attivazione una tantum dell'agente Muse (Impostazioni › Agente Muse).
// Il pulsante copia questo messaggio e apre Muse: l'allenatore lo incolla e lo invia una sola volta.
// Da quel momento il suo Muse conosce la procedura e le richieste possono essere frasi normali.

export const MUSE_URL = 'https://muse.ai';

export const MUSE_ACTIVATION_MESSAGE = `Impara la procedura Rugby Coach Agent e salvala come skill personale, così in futuro potrò chiederti le sedute in linguaggio naturale senza ripetere queste istruzioni.

App Rugby Coach: https://leobordo.github.io/rugby-coach/
Codice e documentazione: https://github.com/leobordo/rugby-coach

Prima di tutto, se Google Drive non è collegato al mio Muse, guidami a collegarlo con lo stesso account Google che uso in Rugby Coach. Non chiedermi mai password o codici in chat.

Quando ti chiedo una seduta Rugby Coach:
- leggi il market pubblico degli esercizi dell'app, senza bisogno del mio account per la sola lettura;
- componi la seduta usando esercizi autorati dagli allenatori, scelti in base a parole chiave, categoria, durata, obiettivi, materiali, spazio e progressione didattica;
- cita sempre l'autore di ogni esercizio scelto;
- mostrami la proposta completa prima di scrivere qualsiasi cosa: ordine degli esercizi, autore, minuti, parole chiave e motivo della scelta;
- salva su Google Drive solo dopo il mio ok esplicito.

Per salvare in modo compatibile con Rugby Coach:
- studia prima il modello dati e le regole di sincronizzazione esistenti nel repository, in particolare docs/ARCHITETTURA.md, app/js/model.js, app/js/market.js, app/js/groups.js e app/js/app-sync.js;
- scarica le versioni più recenti dei file interessati e fai una copia di backup prima di aggiornarli;
- aggiungi la nuova seduta e gli eventuali esercizi del market senza modificare o cancellare sedute, esercizi, rosa, eliminazioni registrate o altri dati esistenti;
- conserva riferimenti e credito agli autori degli esercizi del market;
- ricontrolla la versione dei file su Drive subito prima di aggiornarli e unisci di nuovo i dati se sono cambiati nel frattempo, senza sovrascrivere modifiche più recenti;
- dopo il salvataggio rileggi i file e verifica che la seduta sia presente e leggibile;
- se qualcosa è ambiguo, manca un dato importante o c'è un conflitto, fermati e chiedimi conferma invece di scrivere.

I nomi dei giocatori, soprattutto se minori, devono restare nel mio Drive o nel gruppo degli allenatori: non condividerli fuori e non usarli se non servono alla richiesta.

Quando hai salvato la procedura, confermamelo in breve e dimmi che posso chiederti le prossime sedute con una frase normale, per esempio: "Fammi la seduta U12 di martedì su difesa e salita, 90 minuti, usando gli esercizi del market".`;

// Copia negli appunti. Ritorna true solo se la copia è riuscita davvero.
// navigator/document sono iniettabili per i test; in app sono quelli del browser.
export async function copyText(text, nav = globalThis.navigator, doc = globalThis.document) {
  try {
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      await nav.clipboard.writeText(text);
      return true;
    }
  } catch { /* si prova la copia classica qui sotto */ }
  if (!doc || !doc.body || typeof doc.createElement !== 'function' || typeof doc.execCommand !== 'function') return false;
  const area = doc.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  doc.body.appendChild(area);
  try {
    area.focus();
    area.select();
    if (typeof area.setSelectionRange === 'function') area.setSelectionRange(0, text.length);
    return doc.execCommand('copy') === true;
  } catch {
    return false;
  } finally {
    area.remove();
  }
}
