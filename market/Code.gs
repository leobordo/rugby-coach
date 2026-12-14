/**
 * Rugby Coach – Market degli esercizi: web app Google Apps Script.
 * Esegue come il proprietario (Leonardo Bordoni) e salva tutto nel suo Drive:
 *   Rugby Coach Market (non modificare)/
 *     catalogo.json          elenco pubblico (metadati + miniature piccole)
 *     registro.json          chi ha pubblicato cosa e quando (privato, mai esposto)
 *     mipiace.json           chi ha messo "mi piace" a cosa (privato, mai esposto; fuori si vedono solo i numeri)
 *     esercizi/<id>.json     esercizio completo
 *
 * API (JSON):
 *   GET  ?action=list&q=&cat=&offset=&limit=&sort=top|new&thumbs=0? -> { ok, total, offset, items } (items[].likes)
 *   GET  ?action=get&id=&drawing=0?             -> { ok, item, likes }
 *   thumbs=0 / drawing=0: versione leggera per gli agenti, senza immagini né disegno (l'elenco leggero resta in
 *   cache 10 minuti; ogni pubblicazione, eliminazione o "mi piace" la rinnova).
 *   POST {"action":"publish","token","exercise","listThumb","basedOn"?} -> { ok, id }
 *   POST {"action":"delete","token","id"}       -> { ok }   (solo amministratore)
 *   POST {"action":"me","token"}                -> { ok, name, isAdmin }
 *   POST {"action":"like","token","id","like":true|false} -> { ok, liked, likes }
 *   POST {"action":"myLikes","token"}           -> { ok, ids }   (esercizi a cui ho messo "mi piace")
 * Le POST usano Content-Type text/plain per evitare il preflight CORS.
 */

var CLIENT_ID = '613972924268-728rj0ug6s50d6a5ursccrs16ug6fa6b.apps.googleusercontent.com';
var ADMIN_EMAIL = 'bordonileonardo@gmail.com';
var ROOT_NAME = 'Rugby Coach Market (non modificare)';

function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    if (p.action === 'get') {
      var got = getItem_(p.id);
      if (got.ok && p.drawing === '0') got.item = marketWithoutDrawing(got.item);
      return marketJson_(got);
    }
    if (p.action === 'list' || !p.action) {
      var light = p.thumbs === '0';
      var key = light ? marketListCacheKey(cacheGen_(), p) : null;
      var hit = key ? CacheService.getScriptCache().get(key) : null;
      if (hit) return ContentService.createTextOutput(hit).setMimeType(ContentService.MimeType.JSON);
      var res = marketQuery(readJson_(catalogFile_(), []), p, marketLikeCounts(readJson_(likesFile_(), [])));
      var text = JSON.stringify({ ok: true, v: MARKET_API_VERSION, total: res.total, offset: res.offset, items: light ? marketWithoutThumbs(res.items) : res.items });
      if (key && text.length < 90000) { try { CacheService.getScriptCache().put(key, text, 600); } catch (err) { /* senza cache */ } }
      return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
    }
    return marketJson_({ ok: false, error: 'azione-sconosciuta' });
  } catch (err) {
    console.error(err);
    return marketJson_({ ok: false, error: 'errore-server' });
  }
}

function doPost(e) {
  var raw = e && e.postData && e.postData.contents;
  if (!raw || raw.length > MARKET_LIMITS.bodyChars) return marketJson_({ ok: false, error: 'richiesta-troppo-grande' });
  var body;
  try { body = JSON.parse(raw); } catch (err) { return marketJson_({ ok: false, error: 'richiesta-non-valida' }); }
  try {
    var who = marketVerifyToken(body.token, CLIENT_ID, fetchJson_);
    if (!who.ok) return marketJson_(who);
    if (body.action === 'me') return marketJson_({ ok: true, name: who.name, isAdmin: marketIsAdmin(who.email, ADMIN_EMAIL) });
    if (body.action === 'publish') return marketJson_(publish_(who, body.exercise, body.listThumb, body.basedOn));
    if (body.action === 'delete') return marketJson_(remove_(who, body.id));
    if (body.action === 'like') return marketJson_(like_(who, body.id, body.like));
    if (body.action === 'myLikes') return marketJson_(myLikes_(who));
    return marketJson_({ ok: false, error: 'azione-sconosciuta' });
  } catch (err) {
    console.error(err);
    return marketJson_({ ok: false, error: 'errore-server' });
  }
}

function publish_(who, exercise, listThumb, basedOnId) {
  var v = marketValidateExercise(exercise, listThumb);
  if (!v.ok) return v;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'occupato-riprova' };
  try {
    var now = Date.now();
    var log = readJson_(registryFile_(), []);
    if (marketRecentCount(log, who.email, now) >= MARKET_LIMITS.publishPerDay) return { ok: false, error: 'troppe-pubblicazioni' };
    var catalog = readJson_(catalogFile_(), []);
    var basedOn = marketBasedOn(catalog, basedOnId);
    var id = marketNewId(now, Math.random());
    var at = new Date(now).toISOString();
    var item = { id: id, v: MARKET_API_VERSION, author: who.name, publishedAt: at, basedOn: basedOn, exercise: v.exercise };
    itemsFolder_().createFile(id + '.json', JSON.stringify(item), 'application/json');
    catalog.push(marketCatalogEntry(id, v.exercise, who.name, at, v.listThumb, basedOn));
    writeJson_(catalogFile_(), catalog);
    log.push({ id: id, email: who.email, name: who.name, at: at, title: v.exercise.name });
    writeJson_(registryFile_(), log);
    newCacheGen_();
    return { ok: true, id: id };
  } finally {
    lock.releaseLock();
  }
}

function remove_(who, id) {
  if (!marketIsAdmin(who.email, ADMIN_EMAIL)) return { ok: false, error: 'non-autorizzato' };
  if (!id || typeof id !== 'string' || !/^mx-[a-z0-9-]+$/.test(id)) return { ok: false, error: 'id-non-valido' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'occupato-riprova' };
  try {
    var catalog = readJson_(catalogFile_(), []);
    var next = catalog.filter(function (x) { return x.id !== id; });
    var files = itemsFolder_().getFilesByName(id + '.json');
    while (files.hasNext()) files.next().setTrashed(true);
    writeJson_(catalogFile_(), next);
    var likesFile = likesFile_();
    var likes = readJson_(likesFile, []);
    var keptLikes = likes.filter(function (r) { return r.id !== id; });
    if (keptLikes.length !== likes.length) writeJson_(likesFile, keptLikes);
    var log = readJson_(registryFile_(), []);
    log.forEach(function (r) { if (r.id === id) r.deletedAt = new Date().toISOString(); });
    writeJson_(registryFile_(), log);
    newCacheGen_();
    return { ok: true, removed: catalog.length - next.length };
  } finally {
    lock.releaseLock();
  }
}

function getItem_(id) {
  if (!id || !/^mx-[a-z0-9-]+$/.test(id)) return { ok: false, error: 'id-non-valido' };
  var files = itemsFolder_().getFilesByName(id + '.json');
  if (!files.hasNext()) return { ok: false, error: 'non-trovato' };
  var likes = marketLikeCounts(readJson_(likesFile_(), []))[id] || 0;
  return { ok: true, v: MARKET_API_VERSION, item: JSON.parse(files.next().getBlob().getDataAsString()), likes: likes };
}

function like_(who, id, like) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'occupato-riprova' };
  try {
    var now = Date.now();
    var file = likesFile_();
    var all = readJson_(file, []);
    var res = marketApplyLike(all, readJson_(catalogFile_(), []), all.concat(likesLog_()), who.email, id, like, now);
    if (!res.ok) return res;
    if (res.changed) {
      writeJson_(file, res.likesList);
      if (!like) likesLogPush_(who.email, now); // anche togliere conta per il limite giornaliero
      newCacheGen_();
    }
    return { ok: true, liked: res.liked, likes: res.likes };
  } finally {
    lock.releaseLock();
  }
}

function myLikes_(who) {
  var ids = readJson_(likesFile_(), []).filter(function (r) { return r.email === who.email; }).map(function (r) { return r.id; });
  return { ok: true, ids: ids };
}

// "Mi piace" tolti nelle ultime 24 ore (per il limite giornaliero): proprietà dello script, ripulita a ogni scrittura
function likesLog_() {
  var raw = PropertiesService.getScriptProperties().getProperty('likesLog');
  try { var v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v : []; } catch (err) { return []; }
}
function likesLogPush_(email, nowMs) {
  var since = nowMs - 24 * 3600 * 1000;
  var log = likesLog_().filter(function (r) { return Date.parse(r.at) >= since; });
  log.push({ email: email, at: new Date(nowMs).toISOString() });
  PropertiesService.getScriptProperties().setProperty('likesLog', JSON.stringify(log.slice(-2000)));
}

// ---------- cache degli elenchi leggeri (agenti) ----------
// Una "generazione" nella cache: cambiarla rende vecchi tutti gli elenchi salvati, che poi scadono da soli.
function cacheGen_() {
  var c = CacheService.getScriptCache();
  var g = c.get('gen');
  if (!g) { g = newGenValue_(); c.put('gen', g, 21600); }
  return g;
}
function newCacheGen_() {
  try { CacheService.getScriptCache().put('gen', newGenValue_(), 21600); } catch (err) { /* scade da sola */ }
}
function newGenValue_() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

// ---------- Drive ----------

function rootFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('rootId');
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (err) { /* ricrea */ } }
  var folder = DriveApp.createFolder(ROOT_NAME);
  props.setProperty('rootId', folder.getId());
  return folder;
}

function childFile_(name, init) {
  var root = rootFolder_();
  var it = root.getFilesByName(name);
  if (it.hasNext()) return it.next();
  return root.createFile(name, JSON.stringify(init), 'application/json');
}

function catalogFile_() { return childFile_('catalogo.json', []); }
function registryFile_() { return childFile_('registro.json', []); }
function likesFile_() { return childFile_('mipiace.json', []); }

function itemsFolder_() {
  var root = rootFolder_();
  var it = root.getFoldersByName('esercizi');
  return it.hasNext() ? it.next() : root.createFolder('esercizi');
}

// Se un file è rovinato non si riparte da vuoto (si perderebbe il catalogo): si ferma con un errore.
function readJson_(file, fallback) {
  var text = file.getBlob().getDataAsString();
  if (!text || !text.trim()) return fallback;
  var data;
  try { data = JSON.parse(text); } catch (err) { throw new Error('File rovinato: ' + file.getName()); }
  if (!Array.isArray(data)) throw new Error('File rovinato: ' + file.getName());
  return data;
}

function writeJson_(file, data) { file.setContent(JSON.stringify(data)); }

// ---------- utilità ----------

function fetchJson_(url, headers) {
  var res = UrlFetchApp.fetch(url, { headers: headers || {}, muteHttpExceptions: true });
  var body = null;
  try { body = JSON.parse(res.getContentText()); } catch (err) { body = null; }
  return { status: res.getResponseCode(), body: body };
}

function marketJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Da eseguire una volta dall'editor: crea le cartelle e chiede le autorizzazioni. */
function setup() {
  catalogFile_(); registryFile_(); likesFile_(); itemsFolder_();
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo', { muteHttpExceptions: true });
  console.log('Pronto. Cartella: ' + rootFolder_().getUrl());
}
