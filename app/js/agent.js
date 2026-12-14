// Attivazione una tantum dell'agente Muse (Impostazioni › Agente Muse).
// Il pulsante copia questo messaggio e apre Muse: l'allenatore lo incolla e lo invia una sola volta.
// Da quel momento il suo Muse conosce la procedura e le richieste possono essere frasi normali.
// L'agente non scrive su Drive: consegna la seduta con un link "Apri in Rugby Coach" (#/importa?...),
// che l'app legge qui (parseSessionLink) e trasforma in una scheda solo dopo il tocco dell'allenatore.
import { CATEGORIES, newSession, newPlanItem, newObservation, planItemFromExercise, observationFromPlanItem, syncReviewRows, todayISO } from './model.js';
import { MARKET_ID_RE, cleanText } from './market.js';

export const MUSE_URL = 'https://muse.ai';
export const MUSE_ANDROID_PACKAGE = 'com.facebook.aura';
export const MARKET_ITEM_URL = 'https://leobordo.github.io/rugby-coach/#/market/';
export const IMPORT_URL = 'https://leobordo.github.io/rugby-coach/#/importa';
export const AGENT_GUIDE_URL = 'https://leobordo.github.io/rugby-coach/llms.txt';
export const IMPORT_MAX_ITEMS = 15;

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

Non ti serve accedere al mio Google Drive né ai miei account: leggi solo il market pubblico e mi consegni la seduta con un link. Non chiedermi mai password o codici in chat.

PRIMA DI COMPORRE
- Mi servono categoria, tema, durata e numero di giocatori attesi alla seduta. Se manca il numero di giocatori (o un altro di questi dati), chiedimelo prima di proporre qualsiasi cosa.
- Leggi il market pubblico degli esercizi dell'app, senza bisogno di account. Indirizzo e formato sono spiegati qui: ${AGENT_GUIDE_URL} (se non riesci ad aprirlo, l'indirizzo è marketUrl in app/config.js del repository; in breve: elenco con ?action=list&q=&cat=&thumbs=0, esercizio completo con ?action=get&id=&drawing=0).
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

COME CONSEGNARMI LA SEDUTA
Non scrivere niente da nessuna parte. Sotto la proposta metti un solo link "Apri in Rugby Coach": quando lo tocco, l'app mi mostra la seduta e la crea solo dopo il mio ok, aggiungendo gli esercizi del market alla mia libreria con il nome dell'autore. Il link è fatto così:
${IMPORT_URL}?data=AAAA-MM-GG&cat=U12&e=<id>:<minuti>&e=<id>:<minuti>
- data: giorno della seduta; cat: categorie separate da virgola (U6, U8, U10, U12, U14, U16);
- un parametro e per ogni esercizio, nell'ordine della seduta: id del market (inizia con mx-), due punti, minuti;
- per una parte che non viene dal market (per esempio la partita finale) metti il nome al posto dell'id, per esempio e=Partita%20a%20tema:20;
- codifica gli spazi come %20, al massimo ${IMPORT_MAX_ITEMS} esercizi.
Se cambio qualcosa nella proposta, rifai il link.

I nomi dei giocatori, soprattutto se minori, non ti servono: non chiedermeli e non metterli mai nel link.

Quando hai salvato la skill, confermamelo in breve e dimmi che posso chiederti le prossime sedute con una frase normale, per esempio: "Fammi la seduta U12 di martedì su difesa e salita, 90 minuti, 14 giocatori, usando gli esercizi del market".`;

// ---------- link "Apri in Rugby Coach" (#/importa?...) ----------
// Tutto il contenuto del link è dato NON fidato (lo scrive un agente): si tengono solo date valide, categorie note,
// id del market ben formati, nomi accorciati e minuti tra 1 e 240.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function validDate(v) {
  if (!DATE_RE.test(v)) return null;
  const d = new Date(v + 'T12:00:00Z');
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
}
function parseEntry(raw) {
  const v = cleanText(raw, 200);
  if (!v) return null;
  const i = v.lastIndexOf(':');
  const tail = i >= 0 ? v.slice(i + 1).trim() : '';
  const hasMin = /^\d{1,3}$/.test(tail);
  const head = (hasMin ? v.slice(0, i) : v).trim();
  const min = hasMin ? Number(tail) : null;
  const durationMin = min && min <= 240 ? min : null;
  if (!head) return null;
  const id = head.toLowerCase();
  if (MARKET_ID_RE.test(id)) return { marketId: id, name: '', durationMin };
  return { marketId: null, name: cleanText(head, 120), durationMin };
}

// params: URLSearchParams dell'indirizzo. Ritorna { date, categories, location, items, skipped, key }.
export function parseSessionLink(params, { today = todayISO() } = {}) {
  const get = (k) => (params && typeof params.get === 'function' ? params.get(k) : null) || '';
  const all = params && typeof params.getAll === 'function' ? params.getAll('e') : [];
  const parsed = all.map(parseEntry).filter(Boolean);
  const items = parsed.slice(0, IMPORT_MAX_ITEMS);
  const categories = get('cat').toUpperCase().split(/[\s,;]+/).filter((c, i, a) => CATEGORIES.includes(c) && a.indexOf(c) === i);
  const date = validDate(get('data').trim()) || today;
  const location = cleanText(get('luogo'), 120);
  // impronta del link, per riconoscere una seduta già creata dallo stesso link
  const key = JSON.stringify([date, categories, location, items.map((x) => [x.marketId || x.name, x.durationMin])]);
  return { date, categories, location, items, skipped: parsed.length - items.length, key };
}

// Crea la seduta dal link già letto. exercises[i]: esercizio della libreria per items[i] (null se non c'è):
// gli esercizi del market non trovati si saltano, le parti senza id (es. "Partita") diventano righe col solo nome.
export function sessionFromLink(link, exercises = [], extra = {}) {
  const planItems = [];
  link.items.forEach((it, i) => {
    const ex = exercises[i];
    if (it.marketId && !ex) return;
    const from = ex ? planItemFromExercise(ex) : { name: it.name };
    planItems.push(newPlanItem({ ...from, durationMin: it.durationMin ?? from.durationMin ?? null }));
  });
  const s = newSession({ date: link.date, categories: [...link.categories], location: link.location, ...extra, planItems });
  if (s.modules.includes('observation')) s.observations = s.planItems.filter((p) => p.name).map((p) => newObservation(observationFromPlanItem(p)));
  syncReviewRows(s);
  return s;
}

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
