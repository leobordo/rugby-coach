// Attivazione una tantum dell'agente Muse (Impostazioni › Agente Muse).
// Il pulsante copia questo messaggio e apre Muse: l'allenatore lo incolla e lo invia una sola volta.
// Da quel momento il suo Muse conosce la procedura e le richieste possono essere frasi normali.
// L'agente non scrive su Drive: consegna la seduta con un link "Apri in Rugby Coach" (#/importa?...),
// che l'app legge qui (parseSessionLink) e trasforma in una scheda solo dopo il tocco dell'allenatore.
import { CATEGORIES, newSession, newPlanItem, newObservation, newExercise, planItemFromExercise, observationFromPlanItem, syncReviewRows, todayISO, nowISO, formatDateIT, sessionCategories, ratingOf, toInt } from './model.js';
import { MARKET_ID_RE, cleanText } from './market.js';
import { normalizeBoard, prunePhases } from './board/model.js';

export const MUSE_URL = 'https://muse.ai';
export const MUSE_ANDROID_PACKAGE = 'com.facebook.aura';
export const MARKET_ITEM_URL = 'https://leobordo.github.io/rugby-coach/#/market/';
export const IMPORT_URL = 'https://leobordo.github.io/rugby-coach/#/importa';
export const AGENT_GUIDE_URL = 'https://leobordo.github.io/rugby-coach/llms.txt';
export const IMPORT_MAX_ITEMS = 15;
export const IMPORT_MAX_DRILLS = 5; // esercizi nuovi (parametro x) in un link
export const DRILL_MAX_CHARS = 30000; // testo di un esercizio nuovo, disegno compreso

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

LE MIE ULTIME SEDUTE
Quando la richiesta arriva dal pulsante "Chiedi a Muse" dell'app contiene le ultime sedute con un voto per esercizio (bene, così così, non ha funzionato). Usali: riprendi ciò che è andato bene con un passo in più, cambia ciò che non ha funzionato, non ripetere la stessa seduta.

PROGRESSIONE OBBLIGATORIA
La seduta segue sempre questo ordine:
1. almeno un esercizio di manualità o passaggi (si può saltare solo se il tema della seduta è proprio manualità o passaggi);
2. due o tre esercizi sul tema specifico, dal più semplice al più difficile (meno spazio, più giocatori, più opposizione, più decisioni);
3. un esercizio finale globale vicino alla partita, oppure la partita direttamente.
Per ogni esercizio dopo il primo scrivi in mezza riga cosa cambia rispetto a quello prima. La somma dei minuti deve corrispondere alla durata chiesta. Se nel market manca un passaggio della progressione, non riempirlo con un esercizio qualsiasi: prima prova una variante di un esercizio del market (spazio, numeri o una regola cambiati, citando l'originale); solo se non c'è niente di vicino creane uno nuovo, dicendomi chiaramente che è nuovo.

ESERCIZI NUOVI
Segui la sezione 3 della guida (${AGENT_GUIDE_URL}): imita lo stile degli esercizi più apprezzati del market per quella categoria, rispetta le regole della categoria riassunte nella guida (se io te ne do di diverse valgono le mie), controlla sicurezza, spazio per il numero di giocatori, niente file lunghe di attesa e un obiettivo chiaro. Scrivilo nel formato dell'app, con il disegno in metri (giocatori, coni, frecce di corsa e passaggio, fasi): la miniatura e l'animazione le prepara l'app. Va in libreria come "Da provare". Se ti chiedo solo un esercizio, senza seduta, dammi il link ${IMPORT_URL}?x=<esercizio>.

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
- per un esercizio nuovo aggiungi x=<esercizio codificato> e richiamalo con e=x1:<minuti> (x2 per il secondo, e così via);
- codifica gli spazi come %20, al massimo ${IMPORT_MAX_ITEMS} esercizi;
- codifica anche le parentesi tonde come %28 e %29 (encodeURIComponent le lascia così e in chat tagliano il link a metà), oppure evita le parentesi nei testi; tieni ogni esercizio nuovo sotto circa 2.500 caratteri codificati.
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
// Esercizio nuovo scritto dall'agente (parametro x, JSON): stessi campi e limiti del market, disegno nel formato
// della Tactic Board ripulito da normalizeBoard (miniatura e animazione le rifà l'app). null se non è utilizzabile.
const DRILL_LIMITS = { name: 120, description: 4000, objectives: 2000, keyword: 40, keywords: 20, materials: 500, space: 200 };
export function parseDrill(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > DRILL_MAX_CHARS) return null;
  let o;
  try { o = JSON.parse(raw); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const name = cleanText(o.name, DRILL_LIMITS.name);
  if (!name) return null;
  const kw = Array.isArray(o.keywords) ? o.keywords : typeof o.keywords === 'string' ? o.keywords.split(',') : [];
  const cats = (Array.isArray(o.categories) ? o.categories : typeof o.categories === 'string' ? o.categories.split(/[\s,;]+/) : [])
    .map((c) => String(c).toUpperCase()).filter((c, i, a) => CATEGORIES.includes(c) && a.indexOf(c) === i);
  const dur = Number(o.durationMin);
  let drawing = null;
  if (o.drawing && typeof o.drawing === 'object' && !Array.isArray(o.drawing)) {
    const d = prunePhases(normalizeBoard({ ...o.drawing, thumb: null, anim: null }));
    delete d.anim;
    if (d.items.length) drawing = d;
  }
  const basedOn = typeof o.basedOn === 'string' && MARKET_ID_RE.test(o.basedOn.toLowerCase()) ? o.basedOn.toLowerCase() : null;
  return {
    name,
    description: cleanText(o.description, DRILL_LIMITS.description),
    objectives: cleanText(o.objectives, DRILL_LIMITS.objectives),
    keywords: kw.map((k) => cleanText(k, DRILL_LIMITS.keyword)).filter(Boolean).slice(0, DRILL_LIMITS.keywords),
    materials: cleanText(o.materials, DRILL_LIMITS.materials),
    space: cleanText(o.space, DRILL_LIMITS.space),
    durationMin: Number.isInteger(dur) && dur >= 1 && dur <= 240 ? dur : null,
    categories: cats,
    drawing,
    basedOn,
  };
}

// Esercizio della libreria da un esercizio nuovo dell'agente: segnato "da provare" finché l'allenatore non lo conferma
export function exerciseFromDrill(drill, { now = nowISO() } = {}) {
  const { basedOn, drawing, ...fields } = drill;
  return newExercise({ ...fields, drawing: drawing ? JSON.parse(JSON.stringify(drawing)) : null, createdAt: now, updatedAt: now,
    agent: { toTry: true, basedOn: basedOn || null, at: now } });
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
  const nx = /^x([1-9])$/.exec(id);
  if (nx) return { marketId: null, drill: Number(nx[1]) - 1, name: '', durationMin };
  if (MARKET_ID_RE.test(id)) return { marketId: id, name: '', durationMin };
  return { marketId: null, name: cleanText(head, 120), durationMin };
}

// params: URLSearchParams dell'indirizzo. Ritorna { mode, date, categories, location, items, drills, skipped, badDrills, key }.
// mode 'library': solo esercizi nuovi, senza seduta (niente "e" e niente "data"): si aggiungono alla libreria.
export function parseSessionLink(params, { today = todayISO() } = {}) {
  const has = (k) => !!(params && typeof params.has === 'function' && params.has(k));
  const get = (k) => (params && typeof params.get === 'function' ? params.get(k) : null) || '';
  const all = params && typeof params.getAll === 'function' ? params.getAll('e') : [];
  const rawDrills = params && typeof params.getAll === 'function' ? params.getAll('x') : [];
  const drills = rawDrills.slice(0, IMPORT_MAX_DRILLS).map(parseDrill);
  const badDrills = drills.filter((d) => !d).length + Math.max(0, rawDrills.length - IMPORT_MAX_DRILLS);
  let parsed = all.map(parseEntry).filter(Boolean)
    .filter((it) => it.drill === undefined || drills[it.drill]) // riferimento a un esercizio nuovo che manca o non va
    .map((it) => (it.drill === undefined ? it : { ...it, name: drills[it.drill].name, durationMin: it.durationMin ?? drills[it.drill].durationMin }));
  const libraryOnly = !all.length && !has('data');
  if (!all.length) parsed = drills.map((d, i) => (d ? { marketId: null, drill: i, name: d.name, durationMin: d.durationMin } : null)).filter(Boolean);
  const items = parsed.slice(0, IMPORT_MAX_ITEMS);
  const categories = get('cat').toUpperCase().split(/[\s,;]+/).filter((c, i, a) => CATEGORIES.includes(c) && a.indexOf(c) === i);
  const date = validDate(get('data').trim()) || today;
  const location = cleanText(get('luogo'), 120);
  // impronta del link, per riconoscere una seduta (o un esercizio) già creata dallo stesso link
  const key = JSON.stringify([libraryOnly ? 'libreria' : date, categories, location, items.map((x) => [x.marketId || x.name, x.durationMin]),
    drills.map((d) => (d ? [d.name, d.description.length, d.drawing ? d.drawing.items.length : 0] : null))]);
  return { mode: libraryOnly && items.length ? 'library' : 'session', date, categories, location, items, drills,
    skipped: parsed.length - items.length, badDrills, key };
}

// Crea la seduta dal link già letto. exercises[i]: esercizio della libreria per items[i] (null se non c'è):
// gli esercizi del market (o nuovi) non trovati si saltano, le parti senza id (es. "Partita") diventano righe col solo nome.
export function sessionFromLink(link, exercises = [], extra = {}) {
  const planItems = [];
  link.items.forEach((it, i) => {
    const ex = exercises[i];
    if ((it.marketId || it.drill !== undefined) && !ex) return;
    const from = ex ? planItemFromExercise(ex) : { name: it.name };
    planItems.push(newPlanItem({ ...from, durationMin: it.durationMin ?? from.durationMin ?? null }));
  });
  const s = newSession({ date: link.date, categories: [...link.categories], location: link.location, ...extra, planItems });
  if (s.modules.includes('observation')) s.observations = s.planItems.filter((p) => p.name).map((p) => newObservation(observationFromPlanItem(p)));
  syncReviewRows(s);
  return s;
}

// ---------- "Chiedi a Muse" (#/chiedi): richiesta già scritta, con le ultime sedute e i loro voti ----------
// Entrano SOLO data, nome degli esercizi, minuti, voti e obiettivi del piano. Mai rosa, note, osservazioni, bilancio,
// luogo o avversari: lì possono esserci nomi di bambini. L'allenatore rilegge e corregge il testo prima di copiarlo.
export const ASK_SESSIONS = 5;
export const ASK_GOALS_MAX = 600;
const oneLine = (v, max) => cleanText(v, 4000).replace(/\s+/g, ' ').trim().slice(0, max);

// Le ultime sedute fatte di una categoria, dalla più recente
export function recentSessions(sessions, category, today = todayISO()) {
  return (sessions || [])
    .filter((s) => s.date && s.date <= today && !s.example && !s.conflict && sessionCategories(s).includes(category))
    .filter((s) => (s.planItems || []).some((p) => oneLine(p.name, 120)))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .slice(0, ASK_SESSIONS);
}
// Il piano più recente della categoria con almeno un obiettivo scritto
export function currentPlan(plans, category) {
  return (plans || [])
    .filter((p) => p.category === category && !p.example && !p.conflict && (oneLine(p.educationalGoals, 1) || oneLine(p.didacticGoals, 1)))
    .sort((a, b) => String(b.season || '').localeCompare(String(a.season || '')) || Number(b.term) - Number(a.term)
      || (b.updatedAt || '').localeCompare(a.updatedAt || ''))[0] || null;
}

export function buildAskMessage({ category, theme = '', minutes = null, players = null, sessions = [], plans = [], exercises = [], today = todayISO() }) {
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const marketId = (p) => {
    const ex = byId.get(p.exerciseId);
    const id = ex && ((ex.market && ex.market.id) || (ex.marketPublished && ex.marketPublished.id));
    return MARKET_ID_RE.test(String(id || '')) ? id : '';
  };
  const itemText = (p) => {
    const r = ratingOf(p);
    const extra = [toInt(p.durationMin) ? toInt(p.durationMin) + ' min' : '', marketId(p)].filter(Boolean).join(', ');
    return `  - ${oneLine(p.name, 120)}${extra ? ` (${extra})` : ''}: ${r ? `${r.icon} ${r.label.toLowerCase()}` : 'senza voto'}`;
  };
  const recent = recentSessions(sessions, category, today);
  const plan = currentPlan(plans, category);
  const goals = plan ? [['Educativi', plan.educationalGoals], ['Didattici', plan.didacticGoals]]
    .map(([k, v]) => [k, oneLine(v, ASK_GOALS_MAX)]).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`) : [];
  const out = ['Preparami una seduta di rugby per Rugby Coach.', '',
    `Categoria: ${category}`,
    `Tema: ${oneLine(theme, 200) || (recent.length || goals.length ? 'proponilo tu, in base a quello che trovi qui sotto' : 'chiedimelo')}`,
    `Durata: ${toInt(minutes) ? toInt(minutes) + ' minuti' : 'chiedimela'}`,
    `Giocatori attesi: ${toInt(players) || 'chiedimelo'}`];
  if (recent.length) {
    out.push('', 'LE ULTIME SEDUTE (dalla più recente, con il mio voto)');
    for (const s of recent) out.push(`${formatDateIT(s.date)}`, ...s.planItems.filter((p) => oneLine(p.name, 120)).map(itemText));
    out.push('', 'COME USARLE', '- Riprendi ciò che è andato bene con un passo in più (meno spazio, più opposizione, più decisioni).',
      '- Cambia o sostituisci ciò che non ha funzionato, e dimmi in mezza riga che cosa hai cambiato.',
      '- Non ripetere la stessa seduta. Gli esercizi senza voto non sono né buoni né cattivi.');
  }
  if (goals.length) out.push('', 'OBIETTIVI DEL PIANO', ...goals);
  out.push('', `Segui la procedura Rugby Coach Agent, se la conosci già. Altrimenti leggi la guida: ${AGENT_GUIDE_URL}`,
    'Usa gli esercizi del market citando gli autori. Mostrami prima la proposta e poi un solo link "Apri in Rugby Coach". Non chiedermi nomi di giocatori.');
  return out.join('\n');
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
