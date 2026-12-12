// Test della logica pura del market (market/core.gs), caricata in un contesto isolato come in Apps Script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../market/core.gs', import.meta.url), 'utf8');
const M = {};
vm.createContext(M);
vm.runInContext(src, M);

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const CLIENT = 'client-123.apps.googleusercontent.com';

test('validazione: nome obbligatorio e campi ripuliti', () => {
  assert.equal(M.marketValidateExercise(null).ok, false);
  assert.equal(M.marketValidateExercise({ name: '   ' }).error, 'nome-mancante');
  const r = M.marketValidateExercise({
    name: '  Passaggio a 3 \u0007', description: 'x'.repeat(5000), keywords: ['velocità', '', 'x'.repeat(60), 7],
    categories: ['U8', 'U8', 'U99', 'U10'], durationMin: '12.4', materials: 'coni', extra: 'ignorato',
  });
  assert.equal(r.ok, true);
  assert.equal(r.exercise.name, 'Passaggio a 3');
  assert.equal(r.exercise.description.length, 4000);
  assert.deepEqual(r.exercise.keywords, ['velocità', 'x'.repeat(40), '7']);
  assert.deepEqual(r.exercise.categories, ['U8', 'U10']);
  assert.equal(r.exercise.durationMin, 12);
  assert.equal('extra' in r.exercise, false);
});

test('validazione: durata fuori limite e disegno', () => {
  assert.equal(M.marketValidateExercise({ name: 'a', durationMin: 999 }).exercise.durationMin, null);
  assert.equal(M.marketValidateExercise({ name: 'a', drawing: { items: 'no' } }).error, 'disegno-non-valido');
  const big = { items: [], pad: 'x'.repeat(M.MARKET_LIMITS.drawingChars) };
  assert.equal(M.marketValidateExercise({ name: 'a', drawing: big }).error, 'disegno-troppo-grande');
  const r = M.marketValidateExercise({ name: 'a', drawing: { items: [], phases: [{}, {}], anim: 'data:image/gif;base64,AAAA', thumb: PNG } });
  assert.equal(r.ok, true);
  assert.equal('anim' in r.exercise.drawing, false, 'la GIF non viene salvata');
  assert.equal(r.listThumb, PNG, 'miniatura presa dal disegno se manca quella piccola');
  const bad = M.marketValidateExercise({ name: 'a', drawing: { items: [], thumb: 'javascript:alert(1)' } }, '<img src=x onerror=1>');
  assert.equal(bad.exercise.drawing.thumb, null);
  assert.equal(bad.listThumb, null);
});

test('catalogo: ricerca senza accenti, filtro categoria, più recenti prima, paginazione', () => {
  const ex = (name, cats, kw = []) => M.marketValidateExercise({ name, categories: cats, keywords: kw }).exercise;
  const list = [
    M.marketCatalogEntry('mx-1', ex('Gioco della coda', ['U6']), 'Anna', '2026-11-01T10:00:00.000Z', null),
    M.marketCatalogEntry('mx-2', ex('Passaggi in velocità', ['U8', 'U10'], ['passaggio']), 'Marco', '2026-11-03T10:00:00.000Z', PNG),
    M.marketCatalogEntry('mx-3', ex('Placcaggio sicuro', ['U10']), 'Anna', '2026-11-02T10:00:00.000Z', null),
  ];
  assert.deepEqual(M.marketQuery(list, {}).items.map((e) => e.id), ['mx-2', 'mx-3', 'mx-1']);
  assert.deepEqual(M.marketQuery(list, { q: 'VELOCITA' }).items.map((e) => e.id), ['mx-2']);
  assert.deepEqual(M.marketQuery(list, { q: 'anna' }).items.map((e) => e.id), ['mx-3', 'mx-1']);
  assert.deepEqual(M.marketQuery(list, { cat: 'U10' }).items.map((e) => e.id), ['mx-2', 'mx-3']);
  assert.deepEqual(M.marketQuery(list, { cat: 'XX' }).total, 3);
  const page = M.marketQuery(list, { offset: 1, limit: 1 });
  assert.equal(page.total, 3);
  assert.deepEqual(page.items.map((e) => e.id), ['mx-3']);
  assert.equal(M.marketQuery(list, { limit: 9999 }).items.length, 3);
});

test('verifica del token: client giusto, email e nome da Drive', () => {
  const calls = [];
  const ok = (url, headers) => {
    calls.push([url, headers]);
    if (url.includes('tokeninfo')) return { status: 200, body: { azp: CLIENT, expires_in: '1200' } };
    return { status: 200, body: { email: 'Leo@Example.com', email_verified: true, name: 'Leo B' } };
  };
  assert.deepEqual(JSON.parse(JSON.stringify(M.marketVerifyToken('tok', CLIENT, ok))), { ok: true, email: 'leo@example.com', name: 'Leo B' });
  assert.match(calls[1][0], /openidconnect\.googleapis\.com\/v1\/userinfo/);
  assert.equal(calls[1][1].Authorization, 'Bearer tok');
  const noName = (url) => (url.includes('tokeninfo') ? { status: 200, body: { azp: CLIENT, expires_in: '60' } } : { status: 200, body: { email: 'mario.rossi@x.it', email_verified: true } });
  assert.equal(M.marketVerifyToken('tok', CLIENT, noName).name, 'Allenatore', 'senza nome non si mostra una parte dell\'email');
  const unverified = (url) => (url.includes('tokeninfo') ? { status: 200, body: { azp: CLIENT, expires_in: '60' } } : { status: 200, body: { email: 'x@x.it', email_verified: false } });
  assert.equal(M.marketVerifyToken('tok', CLIENT, unverified).error, 'accesso-non-valido');
  const withDrive = (url) => (url.includes('tokeninfo') ? { status: 200, body: { azp: CLIENT, expires_in: '60', scope: 'openid email https://www.googleapis.com/auth/drive.file' } } : { status: 200, body: { email: 'x@x.it', email_verified: true } });
  assert.equal(M.marketVerifyToken('tok', CLIENT, withDrive).error, 'accesso-troppo-ampio', 'un token con permessi su Drive viene rifiutato');
  const other = () => ({ status: 200, body: { azp: 'altro', expires_in: '100' } });
  assert.equal(M.marketVerifyToken('tok', CLIENT, other).error, 'accesso-non-valido');
  const expired = () => ({ status: 400, body: { error: 'invalid_token' } });
  assert.equal(M.marketVerifyToken('tok', CLIENT, expired).error, 'accesso-scaduto');
  assert.equal(M.marketVerifyToken('', CLIENT, ok).error, 'accesso-mancante');
});

test('amministratore e limite giornaliero', () => {
  assert.equal(M.marketIsAdmin('BordoniLeonardo@gmail.com', 'bordonileonardo@gmail.com'), true);
  assert.equal(M.marketIsAdmin('altro@gmail.com', 'bordonileonardo@gmail.com'), false);
  const now = Date.parse('2026-11-29T12:00:00Z');
  const log = [
    { email: 'a@x', at: '2026-11-29T08:00:00Z' }, { email: 'a@x', at: '2026-11-27T08:00:00Z' }, { email: 'b@x', at: '2026-11-29T09:00:00Z' },
  ];
  assert.equal(M.marketRecentCount(log, 'a@x', now), 1);
  assert.match(M.marketNewId(now, 0.5), /^mx-[a-z0-9]+-[a-z0-9]+$/);
});

test('mi piace: uno per allenatore, idempotente, si toglie; ordine "più apprezzati" e "più recenti"', () => {
  const ex = (name) => M.marketValidateExercise({ name, categories: ['U8'] }).exercise;
  const catalog = [
    M.marketCatalogEntry('mx-1', ex('Vecchio'), 'Anna', '2026-11-01T10:00:00.000Z', null),
    M.marketCatalogEntry('mx-2', ex('Nuovo'), 'Marco', '2026-11-03T10:00:00.000Z', null),
    M.marketCatalogEntry('mx-3', ex('Medio'), 'Anna', '2026-11-02T10:00:00.000Z', null),
  ];
  const now = Date.parse('2026-12-01T10:00:00.000Z');
  let likes = [];
  const like = (email, id, v) => { const r = M.marketApplyLike(likes, catalog, likes, email, id, v, now); if (r.ok) likes = r.likesList; return r; };
  assert.equal(like('a@x.it', 'mx-1', true).likes, 1);
  assert.equal(like('a@x.it', 'mx-1', true).changed, false, 'rimetterlo non conta due volte');
  assert.equal(like('b@x.it', 'mx-1', true).likes, 2);
  assert.equal(like('b@x.it', 'mx-3', true).likes, 1);
  assert.equal(like('c@x.it', 'mx-3', false).changed, false, 'togliere un mi piace mai messo non cambia nulla');
  assert.equal(like('a@x.it', 'mx-nope', true).error, 'non-trovato');
  assert.equal(like('a@x.it', '../x', true).error, 'id-non-valido');
  assert.equal(like('a@x.it', 'mx-1', 'si').error, 'richiesta-non-valida');
  const counts = M.marketLikeCounts(likes);
  assert.deepEqual({ ...counts }, { 'mx-1': 2, 'mx-3': 1 });
  const top = M.marketQuery(catalog, {}, counts).items;
  assert.deepEqual(top.map((e) => e.id), ['mx-1', 'mx-3', 'mx-2'], 'predefinito: più mi piace prima');
  assert.deepEqual(top.map((e) => e.likes), [2, 1, 0]);
  assert.deepEqual(M.marketQuery(catalog, { sort: 'new' }, counts).items.map((e) => e.id), ['mx-2', 'mx-3', 'mx-1']);
  assert.equal(catalog[0].likes, undefined, 'il catalogo salvato non cambia');
  assert.equal(like('b@x.it', 'mx-1', false).likes, 1);
  assert.equal(JSON.stringify(M.marketQuery(catalog, {}, M.marketLikeCounts(likes))).includes('@'), false, 'nessuna email nell\'elenco');
});

test('mi piace: limite giornaliero', () => {
  const catalog = [M.marketCatalogEntry('mx-1', M.marketValidateExercise({ name: 'X' }).exercise, 'Anna', '2026-11-01T10:00:00.000Z', null)];
  const now = Date.parse('2026-12-01T10:00:00.000Z');
  const log = Array.from({ length: M.MARKET_LIMITS.likesPerDay }, () => ({ email: 'a@x.it', at: new Date(now - 1000).toISOString() }));
  assert.equal(M.marketApplyLike([], catalog, log, 'a@x.it', 'mx-1', true, now).error, 'troppi-mi-piace');
  assert.equal(M.marketApplyLike([], catalog, log, 'b@x.it', 'mx-1', true, now).ok, true);
});
