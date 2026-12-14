// Test della web app del market (market/Code.gs) con servizi Apps Script simulati.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function fakeServices(users) {
  let seq = 0;
  const mkFile = (name, content) => ({
    id: 'f' + (++seq), name, content, trashed: false,
    getBlob() { return { getDataAsString: () => this.content }; },
    setContent(c) { this.content = c; }, setTrashed(t) { this.trashed = t; }, isTrashed() { return this.trashed; },
    getId() { return this.id; }, getUrl() { return 'https://drive/' + this.id; }, getName() { return this.name; },
  });
  const iter = (arr) => { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; };
  const mkFolder = (name) => {
    const f = mkFile(name, null);
    f.files = []; f.folders = [];
    f.getFilesByName = (n) => iter(f.files.filter((x) => x.name === n && !x.trashed));
    f.getFoldersByName = (n) => iter(f.folders.filter((x) => x.name === n && !x.trashed));
    f.createFile = (n, c) => { const x = mkFile(n, c); f.files.push(x); return x; };
    f.createFolder = (n) => { const x = mkFolder(n); f.folders.push(x); return x; };
    return f;
  };
  const all = {};
  const props = {};
  const cache = {};
  return {
    all,
    cache,
    CacheService: { getScriptCache: () => ({ get: (k) => (k in cache ? cache[k] : null), put: (k, v) => { cache[k] = v; } }) },
    DriveApp: {
      createFolder: (n) => { const f = mkFolder(n); all[f.id] = f; return f; },
      getFolderById: (id) => { if (!all[id]) throw new Error('no'); return all[id]; },
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    UrlFetchApp: {
      fetch(url, opts) {
        const tok = url.includes('tokeninfo') ? decodeURIComponent((url.split('access_token=')[1] || '')) : String((opts.headers || {}).Authorization || '').replace('Bearer ', '');
        const u = users[tok];
        let status = 200; let body;
        if (url.includes('tokeninfo')) body = u ? { azp: '613972924268-728rj0ug6s50d6a5ursccrs16ug6fa6b.apps.googleusercontent.com', expires_in: '900' } : (status = 400, { error: 'invalid_token' });
        else body = u ? { email: u.email, email_verified: true, name: u.name } : (status = 401, {});
        return { getResponseCode: () => status, getContentText: () => JSON.stringify(body) };
      },
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ text: s, setMimeType() { return this; } }) },
    console: { log() {}, error() {} },
  };
}

function load(users) {
  const ctx = fakeServices(users);
  vm.createContext(ctx);
  for (const f of ['core.gs', 'Code.gs']) vm.runInContext(readFileSync(new URL('../market/' + f, import.meta.url), 'utf8'), ctx);
  const get = (p) => JSON.parse(ctx.doGet({ parameter: p }).text);
  const post = (b) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(b) } }).text);
  return { ctx, get, post };
}

const USERS = { tokA: { email: 'anna@gmail.com', name: 'Anna Rossi' }, tokL: { email: 'bordonileonardo@gmail.com', name: 'Leonardo Bordoni' } };
const EX = { name: 'Gioco della coda', categories: ['U6'], keywords: ['riscaldamento'], drawing: { items: [{ type: 'ball', x: 1, y: 2 }], thumb: 'data:image/png;base64,AAAA' } };

test('pubblica, elenca e scarica un esercizio', () => {
  const { get, post } = load(USERS);
  assert.deepEqual(get({ action: 'list' }), { ok: true, v: 1, total: 0, offset: 0, items: [] });
  const r = post({ action: 'publish', token: 'tokA', exercise: EX });
  assert.equal(r.ok, true);
  const list = get({ action: 'list', q: 'coda' });
  assert.equal(list.total, 1);
  assert.equal(list.items[0].author, 'Anna Rossi');
  assert.equal(list.items[0].thumb, EX.drawing.thumb);
  assert.equal(JSON.stringify(list).includes('anna@gmail.com'), false, 'l\'email non è mai pubblica');
  const one = get({ action: 'get', id: r.id });
  assert.equal(one.item.exercise.drawing.items.length, 1);
  assert.equal(get({ action: 'get', id: 'mx-nope' }).error, 'non-trovato');
  assert.equal(get({ action: 'get', id: '../x' }).error, 'id-non-valido');
});

test('senza accesso valido non si pubblica; richieste rotte gestite', () => {
  const { post, ctx } = load(USERS);
  assert.equal(post({ action: 'publish', token: 'falso', exercise: EX }).ok, false);
  assert.equal(post({ action: 'publish', token: 'tokA', exercise: { name: '' } }).error, 'nome-mancante');
  assert.equal(JSON.parse(ctx.doPost({ postData: { contents: '{rotto' } }).text).error, 'richiesta-non-valida');
  assert.equal(JSON.parse(ctx.doPost({}).text).error, 'richiesta-troppo-grande');
});

test('solo l\'amministratore elimina', () => {
  const { get, post } = load(USERS);
  const { id } = post({ action: 'publish', token: 'tokA', exercise: EX });
  assert.equal(post({ action: 'delete', token: 'tokA', id }).error, 'non-autorizzato');
  assert.deepEqual(post({ action: 'me', token: 'tokA' }), { ok: true, name: 'Anna Rossi', isAdmin: false });
  assert.deepEqual(post({ action: 'me', token: 'tokL' }), { ok: true, name: 'Leonardo Bordoni', isAdmin: true });
  assert.equal(post({ action: 'delete', token: 'tokL', id }).ok, true);
  assert.equal(get({ action: 'list' }).total, 0);
  assert.equal(get({ action: 'get', id }).error, 'non-trovato');
});

test('limite di pubblicazioni giornaliere', () => {
  const { post } = load(USERS);
  for (let i = 0; i < 30; i++) assert.equal(post({ action: 'publish', token: 'tokA', exercise: { name: 'E' + i } }).ok, true);
  assert.equal(post({ action: 'publish', token: 'tokA', exercise: { name: 'troppo' } }).error, 'troppe-pubblicazioni');
  assert.equal(post({ action: 'publish', token: 'tokL', exercise: { name: 'altro utente' } }).ok, true);
});

test('catalogo rovinato: si ferma con un errore invece di cancellare l\'elenco', () => {
  const { get, post, ctx } = load(USERS);
  post({ action: 'publish', token: 'tokA', exercise: EX });
  post({ action: 'publish', token: 'tokA', exercise: { name: 'Secondo' } });
  const root = Object.values(ctx.all)[0];
  const cat = root.files.find((f) => f.name === 'catalogo.json');
  const good = cat.content;
  cat.content = '{rotto';
  assert.equal(get({ action: 'list' }).error, 'errore-server');
  assert.equal(post({ action: 'publish', token: 'tokA', exercise: { name: 'Terzo' } }).error, 'errore-server');
  assert.equal(cat.content, '{rotto', 'il file rovinato non viene sovrascritto');
  cat.content = good;
  assert.equal(get({ action: 'list' }).total, 2);
});

test('variante: il riferimento all\'originale lo decide il server', () => {
  const { get, post } = load(USERS);
  const orig = post({ action: 'publish', token: 'tokA', exercise: EX });
  const v = post({ action: 'publish', token: 'tokL', exercise: { ...EX, name: 'Gioco della coda – variante' }, basedOn: orig.id });
  const entry = get({ action: 'list', q: 'variante' }).items[0];
  assert.deepEqual(entry.basedOn, { id: orig.id, name: 'Gioco della coda', author: 'Anna Rossi' });
  assert.deepEqual(get({ action: 'get', id: v.id }).item.basedOn, entry.basedOn);
  const fake = post({ action: 'publish', token: 'tokL', exercise: { name: 'Altro' }, basedOn: 'mx-inventato' });
  assert.equal(get({ action: 'get', id: fake.id }).item.basedOn, null, 'un originale inesistente non viene citato');
  const plain = post({ action: 'publish', token: 'tokL', exercise: { name: 'Mio' } });
  assert.equal(get({ action: 'get', id: plain.id }).item.basedOn, null);
});

test('mi piace: numeri pubblici, email private, ordine e pulizia quando il gestore elimina', () => {
  const { get, post, ctx } = load({ ...USERS, tokB: { email: 'bruno@gmail.com', name: 'Bruno' } });
  const a = post({ action: 'publish', token: 'tokA', exercise: { ...EX, name: 'Primo' } }).id;
  const b = post({ action: 'publish', token: 'tokA', exercise: { ...EX, name: 'Secondo' } }).id;
  assert.equal(post({ action: 'like', token: 'falso', id: a, like: true }).ok, false, 'serve l\'accesso');
  assert.deepEqual(post({ action: 'like', token: 'tokB', id: a, like: true }), { ok: true, liked: true, likes: 1 });
  assert.deepEqual(post({ action: 'like', token: 'tokB', id: a, like: true }), { ok: true, liked: true, likes: 1 });
  assert.deepEqual(post({ action: 'like', token: 'tokL', id: a, like: true }), { ok: true, liked: true, likes: 2 });
  assert.equal(post({ action: 'like', token: 'tokB', id: 'mx-nope', like: true }).error, 'non-trovato');
  const list = get({ action: 'list' });
  assert.deepEqual(list.items.map((e) => [e.id, e.likes]), [[a, 2], [b, 0]]);
  assert.equal(get({ action: 'get', id: a }).likes, 2);
  assert.equal(JSON.stringify(list).includes('bruno@gmail.com'), false);
  assert.deepEqual(post({ action: 'myLikes', token: 'tokB' }), { ok: true, ids: [a] });
  assert.deepEqual(post({ action: 'like', token: 'tokB', id: a, like: false }), { ok: true, liked: false, likes: 1 });
  assert.deepEqual(post({ action: 'myLikes', token: 'tokB' }), { ok: true, ids: [] });
  assert.equal(post({ action: 'delete', token: 'tokL', id: a }).ok, true);
  const likesFile = Object.values(ctx.all)[0].files.find((f) => f.name === 'mipiace.json');
  assert.deepEqual(JSON.parse(likesFile.content), [], 'i mi piace dell\'esercizio eliminato spariscono');
});

test('versione leggera per gli agenti: senza immagini né disegno, elenco in cache rinnovata a ogni scrittura', () => {
  const { get, post, ctx } = load({ ...USERS, tokB: { email: 'bruno@gmail.com', name: 'Bruno' } });
  const a = post({ action: 'publish', token: 'tokA', exercise: { ...EX, name: 'Primo' } }).id;
  const light = get({ action: 'list', thumbs: '0' });
  assert.equal(light.total, 1);
  assert.equal('thumb' in light.items[0], false);
  assert.equal(light.items[0].name, 'Primo');
  assert.equal(get({ action: 'list' }).items[0].thumb, EX.drawing.thumb, 'l\'app riceve ancora le miniature');
  const cat = Object.values(ctx.all)[0].files.find((f) => f.name === 'catalogo.json');
  assert.equal(JSON.parse(cat.content)[0].thumb, EX.drawing.thumb, 'il catalogo salvato non cambia');
  // seconda lettura uguale: dalla cache (anche se il file cambiasse sotto)
  const keys = Object.keys(ctx.cache).filter((k) => k.startsWith('l|'));
  assert.equal(keys.length, 1);
  assert.deepEqual(get({ action: 'list', thumbs: '0' }), light);
  // un "mi piace", una pubblicazione o un'eliminazione rinnovano l'elenco
  post({ action: 'like', token: 'tokB', id: a, like: true });
  assert.equal(get({ action: 'list', thumbs: '0' }).items[0].likes, 1);
  const b = post({ action: 'publish', token: 'tokA', exercise: { ...EX, name: 'Secondo' } }).id;
  assert.equal(get({ action: 'list', thumbs: '0' }).total, 2);
  post({ action: 'delete', token: 'tokL', id: b });
  assert.equal(get({ action: 'list', thumbs: '0' }).total, 1);
  // ricerca lunghissima: niente cache ma risposta giusta
  assert.equal(get({ action: 'list', thumbs: '0', q: 'x'.repeat(400) }).total, 0);
  // esercizio senza disegno
  const one = get({ action: 'get', id: a, drawing: '0' });
  assert.equal(one.ok, true);
  assert.equal('drawing' in one.item.exercise, false);
  assert.equal(one.item.exercise.name, 'Primo');
  assert.equal(one.likes, 1);
  assert.equal(get({ action: 'get', id: a }).item.exercise.drawing.items.length, 1);
});
