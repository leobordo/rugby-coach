// Client del market (app/js/market.js) contro il market finto (stessa logica di market/core.gs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarketClient, MarketError, marketErrorMessage, cleanEntry, cleanItem, toLocalExercise, findImported, publishPayload, safeListThumb, contentKey, isUnchangedCopy, cleanBasedOn } from '../app/js/market.js';
import { newExercise } from '../app/js/model.js';
import { createFakeMarket, ADMIN_EMAIL } from './fake-market.mjs';

const URL_ = 'https://script.google.com/macros/s/TEST/exec';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const board = (extra = {}) => ({ field: {}, items: [{ id: 'p1', type: 'player', team: 'a', x: 10, y: 10, label: '1' }, { id: 'b', type: 'ball', x: 12, y: 12 }], thumb: PNG, ...extra });

function setup(opts = {}) {
  const fm = createFakeMarket({ names: new Map([['anna@example.com', 'Anna Rossi'], [ADMIN_EMAIL, 'Leonardo']]) });
  const client = createMarketClient({ url: URL_, fetch: opts.fetch || fm.fetch, isOnline: opts.isOnline || (() => true), timeoutMs: opts.timeoutMs || 2000 });
  return { fm, client };
}

test('market: pubblica, elenca (ricerca, categoria, paginazione), apre, "chi sono", elimina solo il gestore', async () => {
  const { fm, client } = setup();
  assert.deepEqual((await client.list()).items, [], 'market vuoto');
  const ex = newExercise({ name: 'Passaggio a tre', description: 'In cerchio', categories: ['U8', 'U10'], keywords: ['passaggio'], durationMin: 12, drawing: board({ anim: 'data:image/gif;base64,R0lGOD' }) });
  const { id } = await client.publish({ token: 'mkt-anna@example.com-1', exercise: publishPayload(ex), listThumb: PNG });
  assert.match(id, /^mx-/);
  assert.equal(fm.items.get(id).exercise.drawing.anim, undefined, 'la GIF non viene inviata');
  await client.publish({ token: 'mkt-anna@example.com-2', exercise: publishPayload(newExercise({ name: 'Placcaggio sicuro', categories: ['U12'] })) });
  const all = await client.list();
  assert.equal(all.total, 2);
  assert.deepEqual(all.items.map((x) => x.name), ['Placcaggio sicuro', 'Passaggio a tre'], 'più recenti prima');
  assert.equal(all.items[1].author, 'Anna Rossi', 'nome dell\'autore deciso dal server');
  assert.equal(all.items[1].thumb, PNG);
  assert.deepEqual((await client.list({ q: 'PASSAGGIO' })).items.map((x) => x.id), [id]);
  assert.deepEqual((await client.list({ cat: 'U12' })).items.map((x) => x.name), ['Placcaggio sicuro']);
  const page = await client.list({ offset: 1, limit: 1 });
  assert.equal(page.items.length, 1); assert.equal(page.total, 2);
  const item = await client.get(id);
  assert.equal(item.exercise.name, 'Passaggio a tre');
  assert.deepEqual(item.exercise.categories, ['U8', 'U10']);
  assert.equal(item.exercise.drawing.items.length, 2);
  assert.deepEqual(await client.me({ token: 'mkt-anna@example.com-3' }), { name: 'Anna Rossi', isAdmin: false });
  assert.deepEqual(await client.me({ token: `mkt-${ADMIN_EMAIL}-1` }), { name: 'Leonardo', isAdmin: true });
  await assert.rejects(client.remove({ token: 'mkt-anna@example.com-4', id }), (e) => e instanceof MarketError && e.code === 'non-autorizzato');
  await client.remove({ token: `mkt-${ADMIN_EMAIL}-2`, id });
  assert.equal((await client.list()).total, 1);
  await assert.rejects(client.get(id), (e) => e.code === 'non-trovato' && /non è più nel market/.test(e.message));
});

test('market: errori in italiano semplice; offline e timeout senza chiamate inutili', async () => {
  const { client } = setup();
  // il token di Drive (accesso ai file dell'app) non vale per il market: serve quello con solo nome ed email
  await assert.rejects(client.publish({ token: 'tok-anna@example.com-1', exercise: { name: 'x' } }), (e) => e.code === 'accesso-non-valido');
  await assert.rejects(client.me({ token: 'tok-anna@example.com-1' }), (e) => e.code === 'accesso-non-valido');
  await assert.rejects(client.publish({ token: 'mkt-scaduto', exercise: { name: 'x' } }), (e) => e.code === 'accesso-scaduto' && e.message === 'L\'accesso a Google è scaduto: tocca di nuovo.');
  await assert.rejects(client.publish({ token: 'mkt-anna@example.com-1', exercise: { name: '' } }), (e) => e.code === 'nome-mancante');
  const big = { name: 'x', drawing: { items: [], pad: 'x'.repeat(410000) } };
  await assert.rejects(client.publish({ token: 'mkt-anna@example.com-1', exercise: big }), (e) => /troppo grande/.test(e.message));
  assert.match(marketErrorMessage('troppe-pubblicazioni'), /riprova domani/);
  assert.match(marketErrorMessage('qualcosa-di-nuovo'), /problema/, 'codice sconosciuto: messaggio generico');
  let called = 0;
  const off = setup({ isOnline: () => false, fetch: async () => { called++; return new Response('{}'); } });
  await assert.rejects(off.client.list(), (e) => e.code === 'offline');
  assert.equal(called, 0, 'offline: nessuna chiamata');
  const slow = setup({ timeoutMs: 50, fetch: () => new Promise(() => {}) });
  await assert.rejects(slow.client.list(), (e) => e.code === 'timeout');
  const broken = setup({ fetch: async () => new Response('<html>errore</html>') });
  await assert.rejects(broken.client.list(), (e) => e.code === 'risposta-non-valida');
  const down = setup({ fetch: async () => { throw new TypeError('Failed to fetch'); } });
  await assert.rejects(down.client.get('mx-1'), (e) => e.code === 'rete');
  await assert.rejects(setup().client.get('../../x'), (e) => e.code === 'id-non-valido');
  const none = createMarketClient({ url: '', fetch: async () => new Response('{}') });
  await assert.rejects(none.list(), (e) => e.code === 'non-configurato');
});

test('market: tutto ciò che arriva è ripulito (XSS, miniature, categorie, disegno)', () => {
  const evil = '<img src=x onerror="window.__xss=1">';
  assert.equal(cleanEntry({ id: 'javascript:alert(1)', name: 'x' }), null, 'id non valido scartato');
  const e = cleanEntry({ id: 'mx-abc', name: evil + 'Gioco', categories: ['U8', 'U99', 'U8'], author: evil, thumb: 'data:image/svg+xml;base64,PHN2Zz4=', durationMin: 9999, publishedAt: 'ieri' });
  assert.equal(e.name, evil + 'Gioco', 'resta testo (mostrato con textContent)');
  assert.deepEqual(e.categories, ['U8']);
  assert.equal(e.thumb, null, 'solo png/jpeg/webp');
  assert.equal(e.durationMin, null);
  assert.equal(e.publishedAt, null);
  assert.equal(safeListThumb('data:image/jpeg;base64,' + 'A'.repeat(16100)), null, 'oltre 16 000 caratteri: rifiutata come fa il server');
  assert.equal(safeListThumb('data:image/webp;base64,UklGRg=='), 'data:image/webp;base64,UklGRg==');
  assert.equal(safeListThumb('data:image/png;base64,' + 'A'.repeat(50000)), null, 'troppo grande');
  const it = cleanItem({ id: 'mx-1', author: 'Marco', exercise: { name: 'Mastino', drawing: {
    items: [{ id: 'p', type: 'player', x: 1, y: 1, color: 'red;background:url(x)', label: '<b>1</b>' }, { type: 'script' }],
    thumb: 'javascript:alert(1)', anim: 'data:image/gif;base64,R0lGOD', phases: [{ id: 'f', pos: { p: [2, 2], fantasma: [1, 1] } }] } } });
  const d = it.exercise.drawing;
  assert.equal(d.thumb, null);
  assert.equal(d.anim, undefined, 'la GIF si rigenera qui');
  assert.equal(d.items.length, 1, 'elementi sconosciuti scartati');
  assert.match(d.items[0].color || '#000000', /^#[0-9a-f]{3,8}$/i, 'colore sanificato');
  assert.deepEqual(Object.keys(d.phases[0].pos), ['p'], 'fasi solo su pedine esistenti');
});

test('market: copia nella propria libreria (nuovo id, "dal market", nessun doppione)', () => {
  const item = { id: 'mx-77', author: 'Marco', publishedAt: '2026-11-20T10:00:00.000Z', exercise: { name: 'Mastino', categories: ['U8'], keywords: ['contatto'], durationMin: 10, drawing: board() } };
  const local = toLocalExercise(item, { now: '2026-11-29T08:00:00.000Z' });
  assert.equal(local.kind, 'exercise');
  assert.notEqual(local.id, 'mx-77');
  assert.equal(local.example, false);
  const { key, ...meta } = local.market;
  assert.deepEqual(meta, { id: 'mx-77', author: 'Marco', name: 'Mastino', publishedAt: '2026-11-20T10:00:00.000Z', addedAt: '2026-11-29T08:00:00.000Z' });
  assert.equal(key, contentKey(local), 'impronta salvata all\'importazione');
  assert.equal(local.groupId, undefined, 'personale');
  assert.equal(local.drawing.items.length, 2);
  assert.equal(findImported([newExercise({ name: 'altro' }), local], 'mx-77'), local);
  assert.equal(findImported([local], 'mx-78'), null);
  assert.throws(() => toLocalExercise({ id: 'mx-1', exercise: { name: '' } }), MarketError);
  // pubblicando non si mandano gruppo, autore locale, id o la GIF
  const p = publishPayload({ ...local, groupId: 'g_abc', createdBy: { email: 'a@b.it' }, drawing: board({ anim: 'data:image/gif;base64,R0lGOD' }) });
  assert.deepEqual(Object.keys(p).sort(), ['categories', 'description', 'drawing', 'durationMin', 'keywords', 'materials', 'name', 'objectives', 'space']);
  assert.equal(p.drawing.anim, undefined);
  assert.equal(publishPayload(newExercise({ name: 'senza disegno' })).drawing, null);
});

test('market: copia non modificata vs variante (impronta del contenuto)', async () => {
  const item = { id: 'mx-77', author: 'Marco', publishedAt: '2026-11-20T10:00:00.000Z', exercise: { name: 'Mastino', categories: ['U8', 'U6'], keywords: ['contatto'], durationMin: 10, drawing: board() } };
  const local = toLocalExercise(item);
  assert.equal(isUnchangedCopy(local), true, 'appena aggiunta = uguale');
  // miniatura e GIF rigenerate o categorie in altro ordine non contano come modifiche
  assert.equal(isUnchangedCopy({ ...local, categories: ['U6', 'U8'], drawing: { ...local.drawing, thumb: null, anim: 'data:image/gif;base64,R0lG' } }), true);
  assert.equal(isUnchangedCopy({ ...local, description: 'Con una regola nuova' }), false);
  const moved = JSON.parse(JSON.stringify(local)); moved.drawing.items[0].x += 5;
  assert.equal(isUnchangedCopy(moved), false, 'anche spostare una pedina è una modifica');
  // copia vecchia senza impronta: si confronta con l'originale scaricato
  const old = { ...local, market: { id: 'mx-77', author: 'Marco' } };
  assert.equal(isUnchangedCopy(old, cleanItem(item)), true);
  assert.equal(isUnchangedCopy({ ...old, name: 'Mastino 2' }, cleanItem(item)), false);
  assert.equal(isUnchangedCopy(old, null), false, 'senza impronta né originale si tratta come variante');
  assert.equal(isUnchangedCopy(newExercise({ name: 'mio' })), false, 'un esercizio mio non è una copia');
  // "variante di": arriva dal server ed è ripulita
  assert.deepEqual(cleanBasedOn({ id: 'mx-1', name: '<b>X</b>', author: 'A' }), { id: 'mx-1', name: '<b>X</b>', author: 'A' });
  assert.equal(cleanBasedOn({ id: '../x', name: 'X' }), null);
  assert.equal(cleanEntry({ id: 'mx-9', name: 'V', basedOn: { id: 'javascript:1', name: 'x' } }).basedOn, null);
  // il client invia basedOn solo se è un id valido e il server cita l'originale vero
  const { fm, client } = setup();
  const tok = 'mkt-anna@example.com-1';
  const orig = await client.publish({ token: tok, exercise: publishPayload(local) });
  const vari = await client.publish({ token: 'mkt-' + ADMIN_EMAIL + '-1', exercise: { ...publishPayload(local), name: 'Mastino a due' }, basedOn: orig.id });
  assert.deepEqual((await client.get(vari.id)).basedOn, { id: orig.id, name: 'Mastino', author: 'Anna Rossi' });
  const bad = await client.publish({ token: tok, exercise: { name: 'Z' }, basedOn: 'non-valido' });
  assert.equal((await client.get(bad.id)).basedOn, null);
});

test('market: mi piace (cuore), conteggio ripulito, ordine predefinito per mi piace', async () => {
  const { fm, client } = setup();
  const { id: a } = await client.publish({ token: 'mkt-anna@example.com-1', exercise: publishPayload(newExercise({ name: 'Primo' })) });
  const { id: b } = await client.publish({ token: 'mkt-anna@example.com-2', exercise: publishPayload(newExercise({ name: 'Secondo' })) });
  assert.deepEqual((await client.list()).items.map((x) => [x.name, x.likes]), [['Secondo', 0], ['Primo', 0]]);
  assert.deepEqual(await client.like({ token: 'mkt-bruno@example.com-1', id: a, like: true }), { liked: true, likes: 1 });
  assert.deepEqual((await client.list()).items.map((x) => x.name), ['Primo', 'Secondo'], 'più mi piace prima');
  assert.deepEqual((await client.list({ sort: 'new' })).items.map((x) => x.name), ['Secondo', 'Primo']);
  assert.equal((await client.get(a)).likes, 1);
  assert.deepEqual(await client.myLikes({ token: 'mkt-bruno@example.com-2' }), [a]);
  assert.deepEqual(await client.like({ token: 'mkt-bruno@example.com-3', id: a, like: false }), { liked: false, likes: 0 });
  await assert.rejects(client.like({ token: 'mkt-bruno@example.com-4', id: 'x', like: true }), (e) => e.code === 'id-non-valido');
  await assert.rejects(client.like({ token: 'mkt-scaduto', id: b, like: true }), (e) => e.code === 'accesso-scaduto');
  assert.equal(fm.likes.length, 0);
  assert.equal(cleanEntry({ id: 'mx-1', name: 'X', likes: '-5' }).likes, 0);
  assert.equal(cleanEntry({ id: 'mx-1', name: 'X', likes: 'tanti' }).likes, 0);
  assert.equal(cleanEntry({ id: 'mx-1', name: 'X', likes: 7.9 }).likes, 7);
  assert.match(marketErrorMessage('troppi-mi-piace'), /mi piace/);
});
