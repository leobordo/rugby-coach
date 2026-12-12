// Market degli esercizi: client della web app (market/Code.gs). Modulo puro: fetch, timeout e stato della rete sono
// iniettati (test in Node con un fetch finto).
//
// Tutto quello che arriva dal market è dato NON fidato (testi, autore, miniature, disegni): qui viene ripulito
// (testi accorciati, categorie note, miniature solo data URL png/jpeg/webp, disegno normalizzato) e le pagine lo
// mostrano solo con h()/textContent.
import { CATEGORIES, newExercise, nowISO } from './model.js';
import { normalizeBoard, prunePhases } from './board/model.js';

export const MARKET_ID_RE = /^mx-[a-z0-9-]{1,60}$/;
const THUMB_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
export const LIST_THUMB_MAX_CHARS = 16000; // come il server (listThumbChars, ~12 KB)
const LIMITS = { name: 120, description: 4000, objectives: 2000, keyword: 40, keywords: 20, materials: 500, space: 200, author: 80, durationMax: 240 };

// Messaggi in italiano semplice per i codici di errore del server e del client
const MESSAGES = {
  offline: 'Sei senza connessione: il market si apre quando torna la rete.',
  timeout: 'Il market non risponde. Riprova tra poco.',
  rete: 'Non riesco a raggiungere il market. Riprova tra poco.',
  'risposta-non-valida': 'Il market ha risposto in modo strano. Riprova tra poco.',
  'non-configurato': 'Il market non è disponibile in questa versione dell\'app.',
  'nome-mancante': 'Dai un nome all\'esercizio prima di pubblicarlo.',
  'esercizio-non-valido': 'Questo esercizio non si può pubblicare.',
  'disegno-troppo-grande': 'Il disegno è troppo grande per il market: prova a togliere qualche fase o qualche elemento.',
  'disegno-non-valido': 'Il disegno di questo esercizio non si può pubblicare.',
  'troppe-pubblicazioni': 'Hai già pubblicato molti esercizi oggi: riprova domani.',
  'occupato-riprova': 'Il market è occupato in questo momento: riprova tra qualche secondo.',
  'troppi-mi-piace': 'Hai messo tanti "mi piace" oggi: riprova domani.',
  'non-autorizzato': 'Solo il gestore del market può eliminare gli esercizi.',
  'id-non-valido': 'Esercizio non trovato nel market.',
  'non-trovato': 'Questo esercizio non è più nel market.',
  'accesso-mancante': 'Serve l\'accesso a Google: tocca di nuovo.',
  'accesso-scaduto': 'L\'accesso a Google è scaduto: tocca di nuovo.',
  'accesso-non-valido': 'Non riesco a verificare il tuo account Google: riprova.',
  'accesso-troppo-ampio': 'Non riesco a verificare il tuo account Google: riprova.',
  'richiesta-troppo-grande': 'L\'esercizio è troppo grande per il market: prova a semplificare il disegno.',
  'richiesta-non-valida': 'Il market non ha capito la richiesta. Riprova.',
  'azione-sconosciuta': 'Il market non ha capito la richiesta. Riprova.',
  'errore-server': 'Il market ha avuto un problema. Riprova tra poco.',
};
export function marketErrorMessage(code) { return MESSAGES[code] || MESSAGES['errore-server']; }

export class MarketError extends Error {
  constructor(code) { super(marketErrorMessage(code)); this.name = 'MarketError'; this.code = code; }
}

// ---------- pulizia dei dati in arrivo ----------
export function cleanText(v, max) {
  if (v === null || v === undefined) return '';
  const s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  return s.length > max ? s.slice(0, max) : s;
}
export function safeListThumb(v) { return typeof v === 'string' && v.length <= LIST_THUMB_MAX_CHARS && THUMB_RE.test(v) ? v : null; }
const cleanCats = (list) => (Array.isArray(list) ? list.filter((c, i, a) => CATEGORIES.includes(c) && a.indexOf(c) === i) : []);
const cleanKeywords = (list) => (Array.isArray(list) ? list.map((k) => cleanText(k, LIMITS.keyword)).filter(Boolean).slice(0, LIMITS.keywords) : []);
function cleanDuration(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= LIMITS.durationMax ? Math.round(n) : null;
}
const cleanCount = (v) => Math.max(0, Math.min(1e6, Math.floor(Number(v) || 0)));
const cleanDate = (v) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : null);

// Esercizio da cui deriva una variante (deciso dal server): { id, name, author } ripulito, o null
export function cleanBasedOn(b) {
  if (!b || typeof b !== 'object' || !MARKET_ID_RE.test(String(b.id || ''))) return null;
  const name = cleanText(b.name, LIMITS.name);
  if (!name) return null;
  return { id: b.id, name, author: cleanText(b.author, LIMITS.author) || 'Un allenatore' };
}

// Voce dell'elenco (card): solo i campi che servono, ripuliti. null se non valida.
export function cleanEntry(e) {
  if (!e || typeof e !== 'object' || !MARKET_ID_RE.test(String(e.id || ''))) return null;
  const name = cleanText(e.name, LIMITS.name);
  if (!name) return null;
  return {
    id: e.id, name,
    objectives: cleanText(e.objectives, 300), description: cleanText(e.description, 300),
    keywords: cleanKeywords(e.keywords), categories: cleanCats(e.categories), materials: cleanText(e.materials, 200),
    durationMin: cleanDuration(e.durationMin),
    hasDrawing: !!e.hasDrawing, phases: Math.max(0, Math.min(20, Math.floor(Number(e.phases) || 0))),
    author: cleanText(e.author, LIMITS.author) || 'Un allenatore',
    publishedAt: cleanDate(e.publishedAt),
    thumb: safeListThumb(e.thumb),
    basedOn: cleanBasedOn(e.basedOn),
    likes: cleanCount(e.likes),
  };
}

export const MARKET_SORTS = ['top', 'new']; // più "mi piace" prima (predefinito) / più recenti prima

// Esercizio completo (dettaglio): { id, author, publishedAt, exercise } ripulito. null se non valido.
export function cleanItem(item) {
  if (!item || typeof item !== 'object' || !MARKET_ID_RE.test(String(item.id || ''))) return null;
  const x = item.exercise && typeof item.exercise === 'object' ? item.exercise : null;
  if (!x) return null;
  const name = cleanText(x.name, LIMITS.name);
  if (!name) return null;
  let drawing = null;
  if (x.drawing && typeof x.drawing === 'object' && !Array.isArray(x.drawing)) {
    drawing = normalizeBoard(x.drawing); // sanifica pedine, colori, testi, fasi; tiene solo miniature png
    delete drawing.anim;                 // la GIF dell'azione si rigenera qui
  }
  return {
    id: item.id,
    author: cleanText(item.author, LIMITS.author) || 'Un allenatore',
    publishedAt: cleanDate(item.publishedAt),
    basedOn: cleanBasedOn(item.basedOn),
    exercise: {
      name,
      description: cleanText(x.description, LIMITS.description),
      objectives: cleanText(x.objectives, LIMITS.objectives),
      keywords: cleanKeywords(x.keywords),
      materials: cleanText(x.materials, LIMITS.materials),
      space: cleanText(x.space, LIMITS.space),
      durationMin: cleanDuration(x.durationMin),
      categories: cleanCats(x.categories),
      drawing,
    },
  };
}

// Impronta del contenuto di un esercizio (testi, categorie, disegno; senza miniature né GIF).
// Serve a capire se una copia presa dal market è stata modificata prima di ripubblicarla.
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
export function contentKey(ex) {
  const p = publishPayload(ex);
  const d = p.drawing ? { ...p.drawing } : null;
  if (d) { delete d.thumb; delete d.anim; }
  return stable({ ...p, categories: [...p.categories].sort(), drawing: d });
}

// Copia locale per la propria libreria: nuovo id, "Dal market · di <autore>", riferimento all'id del market
export function toLocalExercise(item, { now = nowISO() } = {}) {
  const c = cleanItem(item);
  if (!c) throw new MarketError('risposta-non-valida');
  const x = c.exercise;
  const ex = newExercise({
    name: x.name, description: x.description, objectives: x.objectives, keywords: x.keywords,
    materials: x.materials, space: x.space, durationMin: x.durationMin, categories: x.categories,
    drawing: x.drawing, createdAt: now, updatedAt: now,
    market: { id: c.id, author: c.author, name: x.name, publishedAt: c.publishedAt, addedAt: now },
  });
  ex.market.key = contentKey(ex); // per riconoscere se poi viene modificata
  return ex;
}

// Una copia presa dal market è uguale all'originale? (true = non modificata).
// original: esercizio del market già ripulito (cleanItem), usato se la copia non ha l'impronta salvata.
export function isUnchangedCopy(ex, original) {
  if (!ex || !ex.market || !ex.market.id) return false;
  const now = contentKey(ex);
  if (ex.market.key) return now === ex.market.key;
  if (original) return now === contentKey({ ...original.exercise });
  return false;
}

// Esercizio già aggiunto dalla stessa voce del market (per non farne doppioni)
export function findImported(exercises, marketId) {
  return (exercises || []).find((e) => e && e.market && e.market.id === marketId) || null;
}

// Cosa si invia pubblicando: solo i campi dell'esercizio (niente gruppo, autore locale, id, GIF)
export function publishPayload(ex) {
  let drawing = null;
  if (ex.drawing && Array.isArray(ex.drawing.items) && ex.drawing.items.length) {
    drawing = prunePhases(normalizeBoard(JSON.parse(JSON.stringify(ex.drawing))));
    delete drawing.anim;
  }
  return {
    name: cleanText(ex.name, LIMITS.name),
    description: cleanText(ex.description, LIMITS.description),
    objectives: cleanText(ex.objectives, LIMITS.objectives),
    keywords: cleanKeywords(ex.keywords),
    materials: cleanText(ex.materials, LIMITS.materials),
    space: cleanText(ex.space, LIMITS.space),
    durationMin: cleanDuration(ex.durationMin),
    categories: cleanCats(ex.categories),
    drawing,
  };
}

// ---------- richieste ----------
export function createMarketClient({ url, fetch: fetchFn, timeoutMs = 15000, isOnline = () => true } = {}) {
  async function call(method, params) {
    if (!url) throw new MarketError('non-configurato');
    if (!isOnline()) throw new MarketError('offline');
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    let timer = null;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => { if (ctrl) ctrl.abort(); reject(new MarketError('timeout')); }, timeoutMs); });
    try {
      let req;
      if (method === 'GET') {
        const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]));
        req = fetchFn(url + (url.includes('?') ? '&' : '?') + qs.toString(), { method: 'GET', signal: ctrl ? ctrl.signal : undefined, redirect: 'follow' });
      } else {
        // text/plain: niente preflight CORS (Apps Script non risponde alle OPTIONS)
        req = fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(params), signal: ctrl ? ctrl.signal : undefined, redirect: 'follow' });
      }
      let res;
      try { res = await Promise.race([req, timeout]); } catch (e) { if (e instanceof MarketError) throw e; throw new MarketError('rete'); }
      let body;
      try { body = await Promise.race([res.json(), timeout]); } catch (e) { if (e instanceof MarketError) throw e; throw new MarketError('risposta-non-valida'); }
      if (!body || typeof body !== 'object') throw new MarketError('risposta-non-valida');
      if (!body.ok) throw new MarketError(typeof body.error === 'string' ? body.error : 'errore-server');
      return body;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async list({ q = '', cat = '', offset = 0, limit = 24, sort = 'top' } = {}) {
      const b = await call('GET', { action: 'list', q: cleanText(q, 100), cat: CATEGORIES.includes(cat) ? cat : '', offset: Math.max(0, offset | 0), limit, sort: MARKET_SORTS.includes(sort) ? sort : 'top' });
      const items = (Array.isArray(b.items) ? b.items : []).map(cleanEntry).filter(Boolean);
      return { total: Math.max(0, Number(b.total) || 0), offset: Math.max(0, Number(b.offset) || 0), items };
    },
    async get(id) {
      if (!MARKET_ID_RE.test(String(id || ''))) throw new MarketError('id-non-valido');
      const b = await call('GET', { action: 'get', id });
      const item = cleanItem(b.item);
      if (!item) throw new MarketError('risposta-non-valida');
      item.likes = cleanCount(b.likes);
      return item;
    },
    // Mette (like true) o toglie (like false) il "mi piace": { liked, likes }
    async like({ token, id, like }) {
      if (!MARKET_ID_RE.test(String(id || ''))) throw new MarketError('id-non-valido');
      const b = await call('POST', { action: 'like', token, id, like: like === true });
      return { liked: b.liked === true, likes: cleanCount(b.likes) };
    },
    // Esercizi a cui ho messo "mi piace" (anche da altri dispositivi)
    async myLikes({ token }) {
      const b = await call('POST', { action: 'myLikes', token });
      return (Array.isArray(b.ids) ? b.ids : []).filter((id) => MARKET_ID_RE.test(String(id))).slice(0, 5000);
    },
    async publish({ token, exercise, listThumb, basedOn = null }) {
      const b = await call('POST', { action: 'publish', token, exercise, listThumb: safeListThumb(listThumb), basedOn: MARKET_ID_RE.test(String(basedOn || '')) ? basedOn : undefined });
      if (!MARKET_ID_RE.test(String(b.id || ''))) throw new MarketError('risposta-non-valida');
      return { id: b.id };
    },
    async remove({ token, id }) {
      if (!MARKET_ID_RE.test(String(id || ''))) throw new MarketError('id-non-valido');
      await call('POST', { action: 'delete', token, id });
      return true;
    },
    async me({ token }) {
      const b = await call('POST', { action: 'me', token });
      return { name: cleanText(b.name, LIMITS.author), isAdmin: b.isAdmin === true };
    },
  };
}
