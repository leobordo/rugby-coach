/**
 * Rugby Coach – Market degli esercizi: logica pura (senza servizi Google).
 * Le funzioni qui sono globali (Apps Script) e vengono testate anche con Node (tests/market.test.mjs).
 */

var MARKET_API_VERSION = 1;
var MARKET_CATEGORIES = ['U6', 'U8', 'U10', 'U12', 'U14', 'U16'];
var MARKET_LIMITS = {
  name: 120, description: 4000, objectives: 2000, keyword: 40, keywords: 20,
  materials: 500, space: 200, durationMax: 240,
  drawingChars: 400000,    // disegno vettoriale + miniatura, senza GIF
  listThumbChars: 16000,   // miniatura piccola mostrata nell'elenco (~12 KB)
  bodyChars: 600000,       // richiesta completa
  publishPerDay: 30,       // pubblicazioni per allenatore ogni 24 ore
  likesPerDay: 300,        // "mi piace" (messi o tolti) per allenatore ogni 24 ore
  pageMax: 48,
};
var MARKET_THUMB_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

function marketText(v, max) {
  if (v === null || v === undefined) return '';
  var s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  return s.length > max ? s.slice(0, max) : s;
}

function marketThumb(v, max) {
  return typeof v === 'string' && v.length <= max && MARKET_THUMB_RE.test(v) ? v : null;
}

/**
 * Controlla e ripulisce un esercizio inviato dall'app.
 * Ritorna { ok: true, exercise, listThumb } oppure { ok: false, error }.
 */
function marketValidateExercise(input, listThumbInput) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'esercizio-non-valido' };
  var name = marketText(input.name, MARKET_LIMITS.name);
  if (!name) return { ok: false, error: 'nome-mancante' };

  var keywords = Array.isArray(input.keywords) ? input.keywords : [];
  keywords = keywords.map(function (k) { return marketText(k, MARKET_LIMITS.keyword); })
    .filter(function (k) { return k; }).slice(0, MARKET_LIMITS.keywords);

  var categories = Array.isArray(input.categories) ? input.categories : [];
  categories = categories.filter(function (c, i, a) {
    return MARKET_CATEGORIES.indexOf(c) >= 0 && a.indexOf(c) === i;
  });

  var duration = null;
  if (input.durationMin !== null && input.durationMin !== undefined && input.durationMin !== '') {
    var n = Number(input.durationMin);
    if (isFinite(n) && n >= 0 && n <= MARKET_LIMITS.durationMax) duration = Math.round(n);
  }

  var drawing = null;
  if (input.drawing && typeof input.drawing === 'object' && !Array.isArray(input.drawing)) {
    var d = JSON.parse(JSON.stringify(input.drawing));
    delete d.anim; // la GIF dell'azione la rigenera l'app
    if (d.thumb !== undefined && !marketThumb(d.thumb, MARKET_LIMITS.drawingChars)) d.thumb = null;
    if (JSON.stringify(d).length > MARKET_LIMITS.drawingChars) return { ok: false, error: 'disegno-troppo-grande' };
    if (!Array.isArray(d.items)) return { ok: false, error: 'disegno-non-valido' };
    drawing = d;
  }

  var listThumb = marketThumb(listThumbInput, MARKET_LIMITS.listThumbChars);
  if (!listThumb && drawing && drawing.thumb) listThumb = marketThumb(drawing.thumb, MARKET_LIMITS.listThumbChars);

  return {
    ok: true,
    listThumb: listThumb,
    exercise: {
      name: name,
      description: marketText(input.description, MARKET_LIMITS.description),
      objectives: marketText(input.objectives, MARKET_LIMITS.objectives),
      keywords: keywords,
      materials: marketText(input.materials, MARKET_LIMITS.materials),
      space: marketText(input.space, MARKET_LIMITS.space),
      durationMin: duration,
      categories: categories,
      drawing: drawing,
    },
  };
}

/** Voce del catalogo (quello che serve all'elenco, senza il disegno completo). */
function marketCatalogEntry(id, exercise, author, publishedAt, listThumb, basedOn) {
  return {
    id: id,
    name: exercise.name,
    objectives: exercise.objectives.slice(0, 300),
    description: exercise.description.slice(0, 300),
    keywords: exercise.keywords,
    categories: exercise.categories,
    materials: exercise.materials.slice(0, 200),
    durationMin: exercise.durationMin,
    hasDrawing: !!exercise.drawing,
    phases: exercise.drawing && Array.isArray(exercise.drawing.phases) ? exercise.drawing.phases.length + 1 : (exercise.drawing ? 1 : 0),
    author: author,
    publishedAt: publishedAt,
    thumb: listThumb || null,
    basedOn: basedOn || null,
  };
}

/**
 * Esercizio da cui deriva una variante: lo decide il server leggendo il catalogo
 * (titolo e autore dell'originale non arrivano mai dall'app). null se l'originale non c'è.
 */
function marketBasedOn(catalog, id) {
  if (!id || typeof id !== 'string' || !/^mx-[a-z0-9-]+$/.test(id)) return null;
  for (var i = 0; i < (catalog || []).length; i++) {
    var e = catalog[i];
    if (e && e.id === id) return { id: e.id, name: e.name, author: e.author };
  }
  return null;
}

function marketNorm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * Filtra e pagina il catalogo. params: q, cat, offset, limit, sort.
 * sort "top" (predefinito): più "mi piace" prima, a pari merito più recenti; sort "new": più recenti prima.
 * counts: { id: numero di "mi piace" } (marketLikeCounts); ogni voce restituita ha il suo "likes".
 */
function marketQuery(entries, params, counts) {
  params = params || {};
  counts = counts || {};
  var q = marketNorm(params.q).trim();
  var words = q ? q.split(/\s+/) : [];
  var cat = MARKET_CATEGORIES.indexOf(params.cat) >= 0 ? params.cat : '';
  var list = entries.filter(function (e) {
    if (cat && e.categories.indexOf(cat) < 0) return false;
    if (!words.length) return true;
    var hay = marketNorm([e.name, e.objectives, e.description, e.keywords.join(' '), e.materials, e.author].join(' '));
    return words.every(function (w) { return hay.indexOf(w) >= 0; });
  });
  list = list.map(function (e) {
    var copy = {};
    for (var k in e) if (Object.prototype.hasOwnProperty.call(e, k)) copy[k] = e[k];
    copy.likes = counts[e.id] || 0;
    return copy;
  });
  var byNew = params.sort === 'new';
  list.sort(function (a, b) {
    if (!byNew && a.likes !== b.likes) return b.likes - a.likes;
    return a.publishedAt < b.publishedAt ? 1 : a.publishedAt > b.publishedAt ? -1 : 0;
  });
  var offset = Math.max(0, Math.floor(Number(params.offset) || 0));
  var limit = Math.min(MARKET_LIMITS.pageMax, Math.max(1, Math.floor(Number(params.limit) || 24)));
  return { total: list.length, offset: offset, items: list.slice(offset, offset + limit) };
}

/**
 * Versione leggera per gli agenti (?thumbs=0 nell'elenco, ?drawing=0 nell'esercizio): senza immagini né disegno,
 * che a un agente non servono e pesano molto. Restituisce copie: il catalogo non si tocca.
 */
function marketWithoutThumbs(items) {
  return (items || []).map(function (e) {
    var copy = {};
    for (var k in e) if (Object.prototype.hasOwnProperty.call(e, k) && k !== 'thumb') copy[k] = e[k];
    return copy;
  });
}
function marketWithoutDrawing(item) {
  var copy = {};
  for (var k in item) if (Object.prototype.hasOwnProperty.call(item, k)) copy[k] = item[k];
  var ex = {};
  for (var j in item.exercise || {}) if (Object.prototype.hasOwnProperty.call(item.exercise, j) && j !== 'drawing') ex[j] = item.exercise[j];
  copy.exercise = ex;
  return copy;
}

/**
 * Chiave della cache per un elenco leggero (?thumbs=0): cambia a ogni scrittura (gen) e con i filtri.
 * null se la ricerca è troppo lunga per una chiave (si risponde senza cache).
 */
function marketListCacheKey(gen, params) {
  params = params || {};
  var key = ['l', gen, marketNorm(params.q).trim(), params.cat || '', params.offset || '', params.limit || '', params.sort || ''].join('|');
  return key.length <= 240 ? key : null;
}

/**
 * Verifica il token Google dell'allenatore.
 * fetchJson(url, headers) -> { status, body } è iniettato (UrlFetchApp in produzione, finto nei test).
 * Ritorna { ok: true, email, name } oppure { ok: false, error }.
 */
function marketVerifyToken(token, clientId, fetchJson) {
  if (!token || typeof token !== 'string' || token.length > 4096) return { ok: false, error: 'accesso-mancante' };
  var info = fetchJson('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(token), null);
  if (!info || info.status !== 200 || !info.body) return { ok: false, error: 'accesso-scaduto' };
  var aud = info.body.azp || info.body.aud;
  if (aud !== clientId) return { ok: false, error: 'accesso-non-valido' };
  if (Number(info.body.expires_in) <= 0) return { ok: false, error: 'accesso-scaduto' };
  // Il market accetta solo l'accesso "nome ed email": un token con permessi su Drive viene rifiutato.
  if (/auth\/drive/.test(String(info.body.scope || ''))) return { ok: false, error: 'accesso-troppo-ampio' };
  // Il token del market ha solo i permessi "openid email profile": nome ed email arrivano da userinfo.
  var me = fetchJson('https://openidconnect.googleapis.com/v1/userinfo', { Authorization: 'Bearer ' + token });
  if (!me || me.status !== 200 || !me.body || !me.body.email) return { ok: false, error: 'accesso-non-valido' };
  if (me.body.email_verified === false || me.body.email_verified === 'false') return { ok: false, error: 'accesso-non-valido' };
  var email = String(me.body.email).toLowerCase();
  var name = marketText(me.body.name, 80) || 'Allenatore';
  return { ok: true, email: email, name: name };
}

function marketIsAdmin(email, adminEmail) {
  return !!email && String(email).toLowerCase() === String(adminEmail).toLowerCase();
}

/** Conta le pubblicazioni dell'ultimo giorno per un'email (log: [{email, at}]). */
function marketRecentCount(log, email, nowMs) {
  var since = nowMs - 24 * 3600 * 1000;
  return (log || []).filter(function (r) { return r.email === email && Date.parse(r.at) >= since; }).length;
}

function marketNewId(nowMs, rand) {
  return 'mx-' + nowMs.toString(36) + '-' + Math.floor(rand * 1e9).toString(36);
}

// ---------- "mi piace" ----------
// likes: [{ id, email, at }] (file privato: le email non escono mai). Un "mi piace" per allenatore e per esercizio.

/** { id: numero di "mi piace" } */
function marketLikeCounts(likes) {
  var out = {};
  (likes || []).forEach(function (r) { if (r && r.id) out[r.id] = (out[r.id] || 0) + 1; });
  return out;
}

/**
 * Mette (like true) o toglie (like false) il "mi piace" di email sull'esercizio id. Idempotente: rimettere un
 * "mi piace" già messo non cambia nulla. catalog serve a verificare che l'esercizio esista; log: [{ email, at }]
 * delle azioni recenti per il limite giornaliero.
 * Ritorna { ok, changed, liked, likes, likesList } oppure { ok: false, error }.
 */
function marketApplyLike(likes, catalog, log, email, id, like, nowMs) {
  if (!id || typeof id !== 'string' || !/^mx-[a-z0-9-]+$/.test(id)) return { ok: false, error: 'id-non-valido' };
  if (typeof like !== 'boolean') return { ok: false, error: 'richiesta-non-valida' };
  var exists = (catalog || []).some(function (e) { return e && e.id === id; });
  if (!exists) return { ok: false, error: 'non-trovato' };
  likes = (likes || []).slice();
  var idx = -1;
  for (var i = 0; i < likes.length; i++) if (likes[i].id === id && likes[i].email === email) { idx = i; break; }
  var has = idx >= 0;
  var changed = has !== like;
  if (changed && marketRecentCount(log, email, nowMs) >= MARKET_LIMITS.likesPerDay) return { ok: false, error: 'troppi-mi-piace' };
  if (changed && like) likes.push({ id: id, email: email, at: new Date(nowMs).toISOString() });
  if (changed && !like) likes.splice(idx, 1);
  return { ok: true, changed: changed, liked: like, likes: marketLikeCounts(likes)[id] || 0, likesList: likes };
}
