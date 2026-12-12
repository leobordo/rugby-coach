// Attivazione una tantum dell'agente Muse (Impostazioni › Agente Muse).
// Il pulsante copia questo messaggio e apre Muse: l'allenatore lo incolla e lo invia una sola volta.
// Da quel momento il suo Muse conosce la procedura e le richieste possono essere frasi normali.

export const MUSE_URL = 'https://muse.ai';
export const MUSE_ANDROID_PACKAGE = 'com.facebook.aura';
export const MARKET_ITEM_URL = 'https://leobordo.github.io/rugby-coach/#/market/';

// Indirizzo da aprire: su Android l'app Muse direttamente (se non è installata, il sito);
// altrove il sito, che sul telefono apre l'app quando è installata.
export function museOpenUrl(userAgent = (globalThis.navigator && globalThis.navigator.userAgent) || '') {
  if (/Android/i.test(userAgent)) {
    return `intent://muse.ai/#Intent;scheme=https;package=${MUSE_ANDROID_PACKAGE};S.browser_fallback_url=${encodeURIComponent(MUSE_URL)};end`;
  }
  return MUSE_URL;
}

export const MUSE_ACTIVATION_MESSAGE = `Impara la procedura Rugby Coach Agent e salvala come skill personale, una volta per tutte: d'ora in poi, ogni volta che ti chiedo una seduta di rugby o di Rugby Coach, seguila senza che io debba ripetere queste istruzioni.

App Rugby Coach: https://leobordo.github.io/rugby-coach/
Codice e documentazione: https://github.com/leobordo/rugby-coach

Prima di tutto, se Google Drive non è collegato al mio Muse, guidami a collegarlo con lo stesso account Google che uso in Rugby Coach. Non chiedermi mai password o codici in chat.

PRIMA DI COMPORRE
- Mi servono categoria, tema, durata e numero di giocatori attesi alla seduta. Se manca il numero di giocatori (o un altro di questi dati), chiedimelo prima di proporre qualsiasi cosa.
- Leggi il market pubblico degli esercizi dell'app, senza bisogno del mio account per la sola lettura (l'indirizzo è marketUrl in app/config.js; elenco con ?action=list&q=&cat=, esercizio completo con ?action=get&id=).
- A parità di adeguatezza preferisci gli esercizi con più "mi piace" (campo likes nell'elenco del market: gli allenatori li hanno apprezzati).
- Scegli gli esercizi in base a parole chiave, categoria, durata, obiettivi, materiali, spazio e numero di giocatori: scarta quelli che non funzionano con i giocatori attesi, oppure indica come adattarli (per esempio due gruppi in parallelo).

PROGRESSIONE OBBLIGATORIA
La seduta segue sempre questo ordine:
1. almeno un esercizio di manualità o passaggi (si può saltare solo se il tema della seduta è proprio manualità o passaggi);
2. due o tre esercizi sul tema specifico, dal più semplice al più difficile (meno spazio, più giocatori, più opposizione, più decisioni);
3. un esercizio finale globale vicino alla partita, oppure la partita direttamente.
Per ogni esercizio dopo il primo scrivi in mezza riga cosa cambia rispetto a quello prima. La somma dei minuti deve corrispondere alla durata chiesta. Se nel market manca un passaggio della progressione, dimmelo e proponi un'alternativa invece di riempire con un esercizio qualsiasi.

COME MOSTRARMI LA PROPOSTA
Mostrami la proposta completa prima di scrivere qualsiasi cosa. Per ogni esercizio, in modo che lo riconosca subito:
- nome e autore (cita sempre l'autore di ogni esercizio scelto);
- una riga che lo fa riconoscere: formato e spazio (per esempio "3 contro 2 in 15×20 m") e il materiale;
- minuti e il motivo della scelta in poche parole;
- il link per aprirlo nell'app con disegno e animazione: ${MARKET_ITEM_URL}<id dell'esercizio>
Niente descrizioni lunghe: i dettagli si vedono dal link.
Salva su Google Drive solo dopo il mio ok esplicito.

Per salvare in modo compatibile con Rugby Coach:
- studia prima il modello dati e le regole di sincronizzazione esistenti nel repository, in particolare docs/ARCHITETTURA.md, app/js/model.js, app/js/market.js, app/js/groups.js e app/js/app-sync.js;
- scarica le versioni più recenti dei file interessati e fai una copia di backup prima di aggiornarli;
- aggiungi la nuova seduta e gli eventuali esercizi del market senza modificare o cancellare sedute, esercizi, rosa, eliminazioni registrate o altri dati esistenti;
- conserva riferimenti e credito agli autori degli esercizi del market;
- ricontrolla la versione dei file su Drive subito prima di aggiornarli e unisci di nuovo i dati se sono cambiati nel frattempo, senza sovrascrivere modifiche più recenti;
- dopo il salvataggio rileggi i file e verifica che la seduta sia presente e leggibile;
- se qualcosa è ambiguo, manca un dato importante o c'è un conflitto, fermati e chiedimi conferma invece di scrivere.

I nomi dei giocatori, soprattutto se minori, devono restare nel mio Drive o nel gruppo degli allenatori: non condividerli fuori e non usarli se non servono alla richiesta.

Quando hai salvato la skill, confermamelo in breve e dimmi che posso chiederti le prossime sedute con una frase normale, per esempio: "Fammi la seduta U12 di martedì su difesa e salita, 90 minuti, 14 giocatori, usando gli esercizi del market".`;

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
