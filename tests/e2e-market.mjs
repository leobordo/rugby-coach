// E2E market degli esercizi (Google, Drive e market finti; il market usa la stessa logica di market/core.gs).
// - migrazione: un telefono con la v1.9.1 (esempi precaricati, uno modificato dall'utente, Drive collegato) passa alla
//   versione nuova: gli esempi intatti spariscono (e su Drive vanno nel cestino), quello modificato resta;
// - market vuoto → A pubblica (anteprima e regole, accesso Google nel tocco) → B (senza Google) lo vede, cerca, filtra,
//   apre, guarda l'azione, aggiunge alla libreria una sola volta e lo usa in un allenamento;
// - A (non gestore) non vede "Elimina dal market"; il gestore elimina e l'esercizio sparisce;
// - link "Apri in Rugby Coach" di un agente: proposta, seduta creata solo col tocco, una volta sola;
// - offline: messaggio chiaro e nessuna chiamata; nomi con HTML restano testo.
// Uso: node tests/e2e-market.mjs
import { spawn, execSync } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createFakeDrive } from './fake-drive.mjs';
import { createFakeMarket, ADMIN_EMAIL } from './fake-market.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { chromium } = await import('playwright-core');
const SHOTS = path.join(ROOT, 'out', 'screens');
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = Number(process.env.PORT || 8094);
const BASE = `http://localhost:${PORT}/`;
const CHROME = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
const OLD = fs.mkdtempSync(path.join(os.tmpdir(), 'rc191-'));
execSync(`git archive 1c2a08c app | tar -x -C ${OLD}`, { cwd: ROOT }); // v1.9.1: ultima versione con gli esempi
let server = null;
async function serve(dir) {
  if (server) { server.kill(); await new Promise((r) => setTimeout(r, 400)); }
  server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: dir, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 700));
}

const MARKET = 'https://script.google.com/macros/s/TEST-MARKET/exec';
const names = new Map([['anna@example.com', 'Anna'], [ADMIN_EMAIL, 'Leonardo']]);
const fd = createFakeDrive();
for (const [k, v] of names) fd.names.set(k, v);
const fm = createFakeMarket({ names });
const marketCalls = { n: 0 };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
async function driveRoute(route) {
  const req = route.request();
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const r = fd.handle({ method: req.method(), url: req.url(), auth: req.headers().authorization, body: req.postDataBuffer() || Buffer.alloc(0) });
  if (r.text != null) return route.fulfill({ status: r.status, headers: cors, body: r.text });
  return route.fulfill({ status: r.status, headers: { ...cors, 'content-type': 'application/json' }, body: r.json === null ? '' : JSON.stringify(r.json) });
}
async function marketRoute(route) {
  const req = route.request();
  marketCalls.n++;
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 405, headers: {} }); // come Apps Script: niente preflight
  if (req.method() === 'POST') assert.match(req.headers()['content-type'] || '', /^text\/plain/, 'POST senza preflight (text/plain)');
  const res = fm.handle({ method: req.method(), url: req.url(), body: req.postData() });
  return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(res) });
}
const GIS_STUB = `
window.google = window.google || {};
window.__gis = { requests: [] };
google.accounts = { oauth2: {
  initTokenClient(cfg) { return { requestAccessToken(o) { __gis.requests.push({ prompt: (o && o.prompt) ?? null, active: navigator.userActivation ? navigator.userActivation.isActive : null });
    // accesso a Drive: "tok-…"; accesso del market (solo nome ed email): "mkt-…"
    const pre = cfg.scope === 'openid email profile' ? 'mkt-' : 'tok-';
    __gis.requests[__gis.requests.length - 1].scope = cfg.scope;
    // Come Google: senza include_granted_scopes:false il nuovo token comprende anche i permessi già dati (Drive)
    const prev = JSON.parse(localStorage.getItem('__gisGranted') || '[]'); // i permessi dati restano tra un avvio e l'altro
    const merged = cfg.include_granted_scopes === false ? cfg.scope : Array.from(new Set([...cfg.scope.split(' '), ...prev])).join(' ');
    localStorage.setItem('__gisGranted', JSON.stringify(Array.from(new Set([...prev, ...cfg.scope.split(' ')]))));
    __gis.requests[__gis.requests.length - 1].grantedScope = merged;
    setTimeout(() => cfg.callback({ access_token: pre + window.__user + '-' + __gis.requests.length, expires_in: 3599, scope: merged }), 30); } }; },
  hasGrantedAllScopes(resp, s) { return (resp.scope || '').split(' ').includes(s); },
  revoke(t, cb) { cb && cb(); },
} };`;
const CONFIG = `export default { clientId: '999-test.apps.googleusercontent.com', marketUrl: '${MARKET}' };`;
const JARGON = /\b(token|sync\w*|sincronizz\w*|json|oauth|api|upload\w*|scope|popup|http\w*|timeout|tombstone|backup)\b/gi;
const errors = [];
const jargon = [];
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
async function device(label, email, { phone = false } = {}) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 768 }, hasTouch: phone, locale: 'it-IT', serviceWorkers: 'block' });
  await ctx.addInitScript(([u]) => { window.__user = u; }, [email]);
  await ctx.route(BASE + 'config.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: CONFIG }));
  await ctx.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: GIS_STUB }));
  await ctx.route('https://www.googleapis.com/**', driveRoute);
  await ctx.route(MARKET + '**', marketRoute);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push(label + ': ' + m.text()); });
  page.on('pageerror', (e) => errors.push(label + ' pageerror: ' + e.message));
  return page;
}
const ready = (p) => p.waitForFunction(() => window.__rcReady === true, null, { timeout: 20000 });
const settle = (p, ms = 800) => p.waitForTimeout(ms);
async function waitUntil(fn, what, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await fn()) return; await new Promise((r) => setTimeout(r, 300)); }
  throw new Error('tempo scaduto: ' + what);
}
const shot = (p, n) => p.screenshot({ path: path.join(SHOTS, n + '.png') });
const scan = async (p, where) => { const t = await p.evaluate(() => document.body.innerText); for (const m of t.matchAll(JARGON)) jargon.push(`${where}: …${t.slice(Math.max(0, m.index - 30), m.index + 20).replace(/\s+/g, ' ')}…`); };
const idbAll = (p, store) => p.evaluate((s) => new Promise((res) => { const r = indexedDB.open('rugby-coach'); r.onsuccess = () => { const g = r.result.transaction(s).objectStore(s).getAll(); g.onsuccess = () => res(g.result); }; }), store);
async function connect(p) {
  await p.goto(BASE); await ready(p);
  await p.getByRole('button', { name: 'Collega Google Drive' }).first().click();
  await p.getByRole('heading', { name: 'Fatto!' }).waitFor({ timeout: 20000 });
  await p.getByRole('button', { name: 'Inizia' }).click();
  await p.waitForURL(/#\/$/);
}
const small = (p) => p.evaluate(() => { const out = []; for (const el of document.querySelectorAll('main button, main a[href], main input, main select, main summary')) { const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue; if (r.width < 44 || r.height < 44) out.push(`${el.tagName} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 25)}" ${Math.round(r.width)}x${Math.round(r.height)}`); } return out; });
const hscroll = (p) => p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
// esercizio con disegno a 2 fasi (salvato dal modulo dell'app, come farebbe l'editor)
const saveExercise = (p, ex) => p.evaluate(async (x) => {
  const repo = await import('./js/repo.js'); const model = await import('./js/model.js');
  const e = model.newExercise(x); await repo.save(e); return e.id;
}, ex);
const BOARD = { field: { type: 'full', orientation: 'horizontal' }, items: [{ id: 'p1', type: 'player', team: 'a', x: 20, y: 20, label: '1' }, { id: 'p2', type: 'player', team: 'b', x: 40, y: 30, label: '2' }, { id: 'ball', type: 'ball', x: 22, y: 21 }], phases: [{ id: 'f2', pos: { p1: [35, 25], ball: [37, 26] } }] };

let ok = false;
try {
  // ---------------- migrazione dalla v1.9.1 ----------------
  console.log('• v1.9.1 su due dispositivi dello stesso account (A e B), Drive collegato; A modifica un esercizio di esempio');
  await serve(path.join(OLD, 'app'));
  const A = await device('A', 'anna@example.com', { phone: true });
  await connect(A);
  assert.ok((await idbAll(A, 'exercises')).filter((e) => e.example).length >= 10, 'esempi precaricati nella 1.9.1');
  await A.goto(BASE + '#/esercizio/seed-ex-scalpo/modifica'); await ready(A);
  await A.getByLabel('Nome', { exact: true }).fill('Scalpo (mio)'); await settle(A, 1200);
  await waitUntil(() => [...fd.files.values()].some((f) => f.appProperties?.rcId === 'seed-plan-trimestre-1' && !f.trashed), 'piano di esempio su Drive');
  await waitUntil(() => { const f = [...fd.files.values()].find((x) => !x.trashed && x.appProperties?.rcKind === 'exercise' && x.mimeType === 'application/json'); return f && f.content.includes('Scalpo (mio)'); }, 'esercizio modificato da A su Drive');
  const B = await device('B', 'anna@example.com');
  await connect(B);
  await A.close(); // A resta chiuso: non riceve le modifiche di B
  console.log('• B (ancora 1.9.1) modifica il PIANO di esempio e un altro esercizio di esempio');
  await B.goto(BASE + '#/piano/seed-plan-trimestre-1/modifica'); await ready(B);
  await B.getByLabel('Obiettivi educativi').fill('Obiettivi scritti da B'); await settle(B, 1200);
  await B.goto(BASE + '#/esercizio/seed-ex-mastino/modifica'); await ready(B);
  await B.getByLabel('Nome', { exact: true }).fill('Mastino (di B)'); await settle(B, 1200);
  const planJson = () => [...fd.files.values()].find((f) => f.appProperties?.rcId === 'seed-plan-trimestre-1' && f.appProperties?.rcVariant === 'json');
  await waitUntil(() => planJson() && planJson().content.includes('Obiettivi scritti da B'), 'piano di B su Drive');
  await waitUntil(() => { const f = [...fd.files.values()].find((x) => !x.trashed && x.appProperties?.rcKind === 'exercise' && x.mimeType === 'application/json'); return f && f.content.includes('Mastino (di B)'); }, 'esercizio di B su Drive');
  const planFileIds = [...fd.files.values()].filter((f) => f.appProperties?.rcId === 'seed-plan-trimestre-1').map((f) => f.id);
  await B.close();

  console.log('• A si aggiorna alla versione nuova PRIMA di ricevere le modifiche di B: nessun file di B nel cestino');
  await serve(path.join(ROOT, 'app'));
  const A2 = await A.context().newPage();
  A2.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push('A2: ' + m.text()); });
  A2.on('pageerror', (e) => errors.push('A2 pageerror: ' + e.message));
  await A2.goto(BASE + '#/'); await ready(A2);
  // la versione modificata da B è più recente della "eliminazione" degli esempi: torna su A
  await waitUntil(async () => (await idbAll(A2, 'plans')).some((p) => p.id === 'seed-plan-trimestre-1' && p.educationalGoals === 'Obiettivi scritti da B'), 'A riceve il piano modificato da B', 40000);
  await waitUntil(async () => (await idbAll(A2, 'exercises')).some((e) => e.name === 'Mastino (di B)'), 'A riceve l\'esercizio modificato da B', 40000);
  const exA = (await idbAll(A2, 'exercises')).map((e) => e.name).sort();
  assert.deepEqual(exA, ['Mastino (di B)', 'Scalpo (mio)'], 'esempi intatti tolti, quelli modificati (da A e da B) restano');
  await settle(A2, 3000);
  assert.ok(planFileIds.every((id) => !fd.files.get(id).trashed), 'i file del piano di B non sono mai finiti nel cestino');
  assert.ok(planJson().content.includes('Obiettivi scritti da B'));
  await waitUntil(() => { const f = [...fd.files.values()].find((x) => !x.trashed && x.appProperties?.rcKind === 'exercise' && x.mimeType === 'application/json'); return f && JSON.parse(f.content).data.exercises.map((e) => e.name).sort().join() === 'Mastino (di B),Scalpo (mio)'; }, 'libreria su Drive senza gli esempi intatti');
  console.log('• C (telefono nuovo, stesso account): recupera il piano e gli esercizi modificati, nessun esempio intatto');
  const C = await device('C', 'anna@example.com', { phone: true });
  await connect(C);
  await waitUntil(async () => (await idbAll(C, 'plans')).some((p) => p.id === 'seed-plan-trimestre-1' && p.educationalGoals === 'Obiettivi scritti da B'), 'C recupera il piano di B');
  assert.deepEqual((await idbAll(C, 'exercises')).map((e) => e.name).sort(), ['Mastino (di B)', 'Scalpo (mio)']);
  await A2.reload(); await ready(A2);
  assert.deepEqual((await idbAll(A2, 'exercises')).map((e) => e.name).sort(), ['Mastino (di B)', 'Scalpo (mio)'], 'nessun esempio ricreato al riavvio');
  // da qui A è la pagina nuova
  const Apage = A2;

  // ---------------- market vuoto, A pubblica ----------------
  await C.context().close();
  console.log('• market vuoto; A pubblica un esercizio con disegno a 2 fasi (anteprima, regole, accesso nel tocco)');
  await Apage.goto(BASE + '#/libreria'); await ready(Apage);
  await Apage.getByRole('link', { name: '🌍 Market' }).click();
  await Apage.waitForURL(/#\/market$/);
  await Apage.getByText('Ancora nessun esercizio: pubblica il primo!').waitFor({ timeout: 15000 });
  await shot(Apage, '80-telefono-market-vuoto'); await scan(Apage, 'market vuoto');
  await saveExercise(Apage, { name: 'Passaggio a tre', description: 'In cerchio, passaggio all\'indietro.', objectives: 'Sostegno', keywords: ['passaggio', 'sostegno'], categories: ['U8', 'U10'], durationMin: 12, drawing: BOARD });
  await saveExercise(Apage, { name: 'Placcaggio sicuro', categories: ['U12'], durationMin: 8 });
  await saveExercise(Apage, { name: '<img src=x onerror="window.__xss=1">Gioco strano', categories: ['U6'] });
  // il disegno ha bisogno della sua immagine (come dopo "✓ Salva" nell'editor): la crea l'app
  await Apage.evaluate(async () => {
    const repo = await import('./js/repo.js'); const ed = await import('./js/board/editor.js');
    for (const e of await repo.list('exercise')) if (e.drawing) { e.drawing.thumb = await ed.boardThumbnail(e.drawing); await repo.save(e); }
  });
  const publish = async (name) => {
    await Apage.goto(BASE + '#/libreria'); await ready(Apage);
    const card = Apage.locator('.ex-card', { hasText: name });
    await card.getByRole('button', { name: 'Altre azioni' }).click();
    await card.getByRole('button', { name: '🌍 Pubblica nel market' }).click();
    await Apage.locator('dialog.modal').getByText('Sarà visibile a tutti gli allenatori con il tuo nome. Non inserire nomi di bambini.').waitFor();
    if (name === 'Passaggio a tre') await shot(Apage, '81-telefono-pubblica-anteprima');
    await Apage.locator('dialog.modal').getByRole('button', { name: 'Pubblica' }).click();
    await Apage.getByText(/Pubblicato nel market ✓/).waitFor({ timeout: 15000 });
  };
  await publish('Passaggio a tre');
  assert.equal(fm.catalog.length, 1);
  const pub = fm.catalog[0];
  assert.equal(pub.author, 'Anna', 'nome dell\'autore dal profilo Google'); assert.equal(pub.phases, 2);
  assert.ok(pub.thumb && /^data:image\/(webp|jpeg);base64,/.test(pub.thumb) && pub.thumb.length <= 16000, 'miniatura piccola per l\'elenco: ' + (pub.thumb || '').slice(0, 30) + ' ' + (pub.thumb || '').length);
  assert.equal(fm.items.get(pub.id).exercise.drawing.anim, undefined);
  const gis = await Apage.evaluate(() => window.__gis.requests);
  assert.ok(gis.every((r) => r.active), 'accesso Google sempre dentro il tocco');
  assert.ok(gis.some((r) => r.scope === 'openid email profile'), 'per pubblicare si chiede solo nome ed email');
  assert.ok(gis.filter((r) => r.scope === 'openid email profile').every((r) => !/drive/.test(r.grantedScope || '')), 'il token del market non contiene il permesso su Drive');
  await waitUntil(async () => (await idbAll(Apage, 'exercises')).find((e) => e.name === 'Passaggio a tre')?.marketPublished?.id === pub.id, 'esercizio segnato come pubblicato');
  // di nuovo: "Già nel market", ripubblicare solo esplicitamente
  const card = Apage.locator('.ex-card', { hasText: 'Passaggio a tre' });
  await card.locator('.badge.market', { hasText: 'Pubblicato' }).waitFor();
  await card.getByRole('button', { name: 'Altre azioni' }).click();
  await card.getByRole('button', { name: '🌍 Pubblicato nel market' }).click();
  await Apage.locator('dialog.modal').getByText('Già nel market').waitFor();
  await Apage.locator('dialog.modal').getByRole('button', { name: 'Chiudi' }).click();
  assert.equal(fm.catalog.length, 1, 'nessuna seconda pubblicazione per errore');
  await publish('Placcaggio sicuro');
  await publish('Gioco strano');
  assert.equal(fm.catalog.length, 3);
  await Apage.goto(BASE + '#/market/' + pub.id); await ready(Apage);
  await Apage.getByRole('button', { name: '+ Aggiungi alla mia libreria' }).waitFor({ timeout: 15000 });
  await settle(Apage, 1500);
  assert.equal(await Apage.getByRole('button', { name: /Elimina dal market/ }).count(), 0, 'chi non è il gestore non vede Elimina');

  // ---------------- B (telefono, senza Google) sfoglia e aggiunge ----------------
  console.log('• B senza accesso Google: vede, cerca, filtra, apre, guarda l\'azione, aggiunge una sola volta, usa in un allenamento');
  const Bm = await device('Bm', 'bruno@example.com', { phone: true });
  await Bm.goto(BASE + '#/market'); await ready(Bm);
  await Bm.locator('.market-card').nth(2).waitFor({ timeout: 15000 });
  assert.equal(await Bm.locator('.market-card').count(), 3);
  assert.equal(await Bm.evaluate(() => window.__xss), undefined, 'nessuno script dai nomi del market');
  assert.equal(await Bm.locator('.market-card img[src="x"]').count(), 0);
  assert.ok(await Bm.locator('.market-card', { hasText: 'Gioco strano' }).innerText().then((t) => t.includes('<img src=x')), 'il nome resta testo');
  await shot(Bm, '82-telefono-market-elenco'); await scan(Bm, 'market elenco');
  assert.deepEqual(await small(Bm), [], 'pulsanti di almeno 44 px');
  assert.equal(await hscroll(Bm), false);
  // "mi piace": il cuore chiede l'accesso (solo nome ed email) nel tocco; più mi piace = più in alto per tutti
  const names = async (p) => (await p.locator('.market-card strong').allInnerTexts());
  const order0 = await names(Bm);
  const last = order0[order0.length - 1];
  const heart = Bm.locator('.market-card', { hasText: last }).locator('.like-btn');
  assert.equal(await heart.innerText(), '♡ 0');
  await heart.click();
  await waitUntil(async () => (await heart.innerText()) === '♥ 1' && fm.likes.length === 1, 'mi piace messo');
  assert.equal(await heart.getAttribute('aria-pressed'), 'true');
  assert.ok((await Bm.evaluate(() => __gis.requests.at(-1))).scope === 'openid email profile', 'solo nome ed email');
  await Bm.reload(); await ready(Bm);
  await Bm.locator('.market-card').nth(2).waitFor({ timeout: 15000 });
  assert.equal((await names(Bm))[0], last, 'il più apprezzato va in cima');
  assert.equal(await Bm.locator('.market-card', { hasText: last }).locator('.like-btn').innerText(), '♥ 1', 'il cuore resta pieno');
  await Bm.getByLabel('Ordina').selectOption('new');
  await waitUntil(async () => JSON.stringify(await names(Bm)) === JSON.stringify(order0), 'più recenti');
  await Bm.getByLabel('Ordina').selectOption('top');
  await waitUntil(async () => (await names(Bm))[0] === last, 'di nuovo più apprezzati');
  await shot(Bm, '82b-telefono-market-mi-piace');
  assert.deepEqual(await small(Bm), [], 'cuore di almeno 44 px');
  assert.equal(await hscroll(Bm), false);
  // toglierlo dal dettaglio
  await Bm.locator('.market-card', { hasText: last }).locator('a').click();
  const bigHeart = Bm.locator('.market-actions .like-btn');
  await bigHeart.waitFor({ timeout: 15000 });
  assert.equal(await bigHeart.innerText(), '♥ 1');
  await bigHeart.click();
  await waitUntil(async () => (await bigHeart.innerText()) === '♡ 0' && fm.likes.length === 0, 'mi piace tolto');
  await Bm.goto(BASE + '#/market'); await ready(Bm);
  await Bm.locator('.market-card').nth(2).waitFor({ timeout: 15000 });
  await Bm.getByLabel('Categoria').selectOption('U12');
  await waitUntil(async () => (await Bm.locator('.market-card').count()) === 1 && (await Bm.locator('.market-card').innerText()).includes('Placcaggio sicuro'), 'filtro categoria');
  await Bm.getByLabel('Categoria').selectOption('');
  await Bm.getByLabel('Cerca nel market').fill('passaggio');
  await waitUntil(async () => (await Bm.locator('.market-card').count()) === 1 && (await Bm.locator('.market-card').innerText()).includes('Passaggio a tre'), 'ricerca');
  await Bm.locator('.market-card', { hasText: 'Passaggio a tre' }).locator('a').click();
  await Bm.waitForURL(/#\/market\/mx-/);
  await Bm.getByRole('heading', { name: 'Passaggio a tre' }).waitFor({ timeout: 15000 });
  await Bm.getByText('Anna').first().waitFor();
  await Bm.getByRole('button', { name: '▶ Guarda' }).click();
  await Bm.locator('.market-drawing img[src^="data:image/gif"]').waitFor({ timeout: 20000 });
  await shot(Bm, '83-telefono-market-dettaglio'); await scan(Bm, 'market dettaglio');
  await Bm.getByRole('button', { name: '+ Aggiungi alla mia libreria' }).click();
  await Bm.getByText('Già nella tua libreria').waitFor({ timeout: 15000 });
  await Bm.reload(); await ready(Bm);
  await Bm.getByText('Già nella tua libreria').waitFor({ timeout: 15000 });
  const fromMarket = (await idbAll(Bm, 'exercises')).filter((e) => e.market && e.market.id === pub.id);
  assert.equal(fromMarket.length, 1, 'aggiunto una sola volta');
  const copy = fromMarket[0];
  assert.notEqual(copy.id, pub.id); assert.equal(copy.market.author, 'Anna');
  assert.ok(copy.drawing && /^data:image\/png/.test(copy.drawing.thumb) && /^data:image\/gif/.test(copy.drawing.anim), 'miniatura e animazione rigenerate');
  // ripubblicare una copia presa dal market: non modificata → no; modificata → variante con l'originale citato
  const publishB = async () => {
    await Bm.goto(BASE + '#/libreria'); await ready(Bm);
    const card = Bm.locator('.ex-card', { hasText: 'Passaggio a tre' }).first();
    await card.getByRole('button', { name: 'Altre azioni' }).click();
    await card.getByRole('button', { name: '🌍 Pubblica nel market' }).click();
  };
  const before = fm.catalog.length;
  await publishB();
  await Bm.locator('dialog.modal').getByText('È già nel market').waitFor({ timeout: 10000 });
  await Bm.locator('dialog.modal').getByText(/«Passaggio a tre» di Anna/).waitFor();
  await Bm.locator('dialog.modal').getByRole('button', { name: 'Chiudi' }).click();
  assert.equal(fm.catalog.length, before, 'una copia non modificata non viene ripubblicata');
  await Bm.evaluate(async (id) => { const repo = await import('./js/repo.js'); const e = await repo.get('exercise', id); e.description = 'Con una regola nuova: due palloni'; await repo.save(e); }, copy.id);
  await publishB();
  await Bm.locator('dialog.modal').getByText('Pubblica come variante').waitFor({ timeout: 10000 });
  await Bm.locator('dialog.modal').getByRole('button', { name: 'Continua' }).click();
  await Bm.locator('dialog.modal').getByText('Sarà visibile a tutti gli allenatori con il tuo nome. Non inserire nomi di bambini.').waitFor();
  await Bm.locator('dialog.modal').getByRole('button', { name: 'Pubblica' }).click();
  await Bm.getByText(/Pubblicato nel market ✓/).waitFor({ timeout: 15000 });
  const variant = fm.catalog.find((e) => e.basedOn && e.basedOn.id === pub.id);
  assert.ok(variant, 'pubblicata come variante');
  assert.deepEqual({ ...variant.basedOn }, { id: pub.id, name: 'Passaggio a tre', author: 'Anna' }, 'originale citato dal server');
  await Bm.goto(BASE + '#/market'); await ready(Bm);
  await Bm.locator('.market-card', { hasText: 'Variante di «Passaggio a tre» di Anna' }).waitFor({ timeout: 15000 });
  await Bm.goto(BASE + '#/market/' + encodeURIComponent(variant.id)); await ready(Bm);
  await Bm.getByRole('link', { name: '«Passaggio a tre» di Anna' }).waitFor({ timeout: 15000 });
  await Bm.goto(BASE + '#/market/' + encodeURIComponent(pub.id)); await ready(Bm);
  await Bm.getByText('Già nella tua libreria').waitFor({ timeout: 15000 });
  await Bm.getByRole('link', { name: 'Apri' }).click();
  await Bm.getByText('di Anna').waitFor({ timeout: 10000 });
  await Bm.goto(BASE + '#/libreria'); await ready(Bm);
  await Bm.locator('.ex-card', { hasText: 'Passaggio a tre' }).locator('.badge.market', { hasText: 'Dal market' }).waitFor();
  await Bm.goto(BASE + '#/'); await ready(Bm);
  await Bm.getByRole('button', { name: '+ Nuovo allenamento' }).click();
  await Bm.waitForURL(/seduta\//);
  await Bm.getByRole('button', { name: '+ Dalla libreria' }).first().click();
  await Bm.locator('dialog[open] .pick-item', { hasText: 'Passaggio a tre' }).click();
  await waitUntil(async () => (await Bm.getByLabel('Nome esercizio 1').inputValue()) === 'Passaggio a tre', 'esercizio del market usato in un allenamento');

  // ---------------- seduta proposta da un agente: link "Apri in Rugby Coach" ----------------
  console.log('• link di un agente: proposta con autori e minuti, la seduta si crea solo col tocco, una volta sola');
  const tackle = fm.catalog.find((e) => e.name === 'Placcaggio sicuro');
  const imp = `#/importa?data=2026-12-16&cat=U12&luogo=Campo%202&e=${pub.id}:15&e=${tackle.id}:20&e=mx-sparito:10&e=Partita%20a%20tema:25`;
  const exBefore = (await idbAll(Bm, 'exercises')).length;
  await Bm.goto(BASE + imp); await ready(Bm);
  await Bm.getByRole('heading', { name: 'Seduta proposta' }).waitFor({ timeout: 15000 });
  await Bm.locator('.import-list li', { hasText: 'Placcaggio sicuro' }).waitFor({ timeout: 15000 });
  const sessBefore = (await idbAll(Bm, 'sessions')).length; // (l'allenamento di prima si è salvato uscendo)
  const rowsText = await Bm.locator('.import-list li').allInnerTexts();
  assert.equal(rowsText.length, 4);
  assert.ok(rowsText[0].includes('Passaggio a tre') && rowsText[0].includes('di Anna') && rowsText[0].includes('15 min'), rowsText[0]);
  assert.ok(rowsText[2].includes('non trovato'), 'esercizio sparito segnalato');
  assert.ok(rowsText[3].includes('Partita a tema') && rowsText[3].includes('25 min'));
  await Bm.getByText('60 min').waitFor();
  assert.equal(/\bnull\b/.test(await Bm.locator('.import-body').innerText()), false, 'nessun "null" scritto nella pagina');
  assert.equal((await idbAll(Bm, 'sessions')).length, sessBefore, 'niente seduta prima del tocco');
  await shot(Bm, '83b-telefono-seduta-proposta'); await scan(Bm, 'seduta proposta');
  assert.deepEqual(await small(Bm), [], 'pulsanti di almeno 44 px');
  assert.equal(await hscroll(Bm), false);
  await Bm.getByRole('button', { name: 'Crea la seduta' }).click();
  await Bm.waitForURL(/#\/seduta\/[^/]+$/, { timeout: 15000 });
  const created = (await idbAll(Bm, 'sessions')).filter((x) => x.date === '2026-12-16');
  assert.equal(created.length, 1);
  assert.deepEqual(created[0].categories, ['U12']);
  assert.equal(created[0].location, 'Campo 2');
  assert.deepEqual(created[0].planItems.map((x) => [x.name, x.durationMin]), [['Passaggio a tre', 15], ['Placcaggio sicuro', 20], ['Partita a tema', 25]]);
  const exAfter = await idbAll(Bm, 'exercises');
  assert.equal(exAfter.length, exBefore + 1, 'il placcaggio entra in libreria, il passaggio c\'era già');
  assert.equal(exAfter.find((e) => e.market && e.market.id === tackle.id).market.author, tackle.author);
  // stesso link di nuovo: avviso e niente doppioni per sbaglio
  await Bm.goto(BASE + '#/'); await ready(Bm);
  await Bm.goto(BASE + imp); await ready(Bm);
  await Bm.getByText('Hai già creato questa seduta').waitFor({ timeout: 15000 });
  await Bm.getByRole('link', { name: 'Apri' }).click();
  await Bm.waitForURL(new RegExp('#/seduta/' + created[0].id + '$'));
  // esercizio nuovo scritto dall'agente, dentro una seduta e da solo per la libreria
  console.log('• esercizio nuovo dell\'agente: disegno visibile prima, in libreria "Da provare" con miniatura e animazione');
  const NEW = { name: 'Passaggio in corsa 3 contro 1', description: 'Tre attaccanti contro un difensore. Passare prima del contatto.', objectives: 'Passare al libero',
    keywords: ['passaggio'], materials: '4 coni', space: '15×10 m', durationMin: 12, categories: ['U10'],
    drawing: { field: { type: 'grid', length: 15, width: 10 }, items: [
      { id: 'a1', type: 'player', team: 'A', label: '1', x: 1, y: 3 }, { id: 'a2', type: 'player', team: 'A', label: '2', x: 1, y: 6 },
      { id: 'b1', type: 'player', team: 'B', label: '1', x: 9, y: 5 }, { id: 'p1', type: 'ball', x: 1.5, y: 3 },
      { id: 'l1', type: 'line', style: 'run', points: [[1, 3], [6, 3]] }, { id: 'l2', type: 'line', style: 'pass', points: [[6, 3], [6, 6]] }],
    phases: [{ pos: { a1: [6, 3], a2: [6, 6], p1: [6.5, 3] } }, { pos: { a2: [13, 6], p1: [13.5, 6] } }] } };
  const xs = encodeURIComponent(JSON.stringify(NEW));
  await Bm.goto(BASE + `#/importa?data=2026-12-18&cat=U10&e=${tackle.id}:10&e=x1:15&e=Partita:20&x=${xs}`); await ready(Bm);
  await Bm.locator('.import-new').waitFor({ timeout: 15000 });
  assert.ok((await Bm.locator('.import-new').innerText()).includes('Nuovo · da provare'));
  await Bm.locator('.import-new img.market-board').waitFor();
  await Bm.getByText('45 min').waitFor();
  assert.equal(/\bnull\b/.test(await Bm.locator('.import-body').innerText()), false);
  await shot(Bm, '83c-telefono-esercizio-nuovo'); await scan(Bm, 'esercizio nuovo');
  assert.deepEqual(await small(Bm), [], 'pulsanti di almeno 44 px');
  assert.equal(await hscroll(Bm), false);
  await Bm.getByRole('button', { name: 'Crea la seduta' }).click();
  await Bm.waitForURL(/#\/seduta\/[^/]+$/, { timeout: 30000 });
  const mine = (await idbAll(Bm, 'exercises')).filter((e) => e.name === NEW.name);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].agent.toTry, true);
  assert.ok(/^data:image\/png/.test(mine[0].drawing.thumb) && /^data:image\/gif/.test(mine[0].drawing.anim), 'miniatura e animazione preparate dall\'app');
  const s18 = (await idbAll(Bm, 'sessions')).find((x) => x.date === '2026-12-18');
  assert.deepEqual(s18.planItems.map((p) => [p.name, p.durationMin, p.exerciseId === mine[0].id]), [['Placcaggio sicuro', 10, false], [NEW.name, 15, true], ['Partita', 20, false]]);
  await Bm.goto(BASE + '#/libreria'); await ready(Bm);
  await Bm.locator('.ex-card', { hasText: NEW.name }).locator('.badge.agent', { hasText: 'Da provare' }).waitFor({ timeout: 10000 });
  await Bm.goto(BASE + '#/esercizio/' + mine[0].id); await ready(Bm);
  await Bm.getByRole('button', { name: '✓ Provato: funziona' }).click();
  await Bm.getByText('Provato ✓').waitFor();
  await waitUntil(async () => (await idbAll(Bm, 'exercises')).find((e) => e.id === mine[0].id).agent.toTry === false, 'provato');
  // solo libreria
  const solo = encodeURIComponent(JSON.stringify({ ...NEW, name: 'Gioco della coda U6', categories: ['U6'], drawing: undefined }));
  await Bm.goto(BASE + '#/importa?x=' + solo); await ready(Bm);
  await Bm.getByRole('heading', { name: 'Esercizio proposto' }).waitFor({ timeout: 15000 });
  await Bm.getByText('Senza disegno').waitFor();
  await Bm.getByRole('button', { name: 'Aggiungi alla libreria' }).click();
  await Bm.waitForURL(/#\/esercizio\/[^/]+$/, { timeout: 15000 });
  await Bm.getByRole('heading', { name: 'Gioco della coda U6' }).waitFor();
  await Bm.goto(BASE + '#/'); await ready(Bm);
  await Bm.goto(BASE + '#/importa?x=' + solo); await ready(Bm);
  await Bm.getByText('Già nella tua libreria').waitFor({ timeout: 15000 });
  await Bm.goto(BASE + '#/importa?x=rotto'); await ready(Bm);
  await Bm.getByText('L\'esercizio nel link non si legge').waitFor({ timeout: 10000 });
  // link senza esercizi
  await Bm.goto(BASE + '#/importa?data=2026-12-16'); await ready(Bm);
  await Bm.getByText('Questo link non contiene esercizi').waitFor({ timeout: 10000 });

  // ---------------- gestore elimina ----------------
  console.log('• il gestore elimina dal market: sparisce per tutti');
  const L = await device('L', ADMIN_EMAIL);
  await L.goto(BASE + '#/market/' + pub.id); await ready(L);
  await L.getByRole('button', { name: '+ Aggiungi alla mia libreria' }).waitFor({ timeout: 15000 });
  assert.equal(await L.getByRole('button', { name: /Elimina dal market/ }).count(), 0, 'senza accesso al market nessun pulsante del gestore');
  // il gestore accede al market (solo nome ed email, nessun accesso a Drive) da Impostazioni › Avanzate
  await L.goto(BASE + '#/impostazioni'); await ready(L);
  await L.getByText('Avanzate', { exact: true }).click();
  await L.getByRole('button', { name: 'Accedi come gestore del market' }).click();
  await L.getByText('Sei il gestore del market').waitFor({ timeout: 15000 });
  assert.ok((await L.evaluate(() => window.__gis.requests)).every((r) => r.scope === 'openid email profile' && r.active), 'solo nome ed email, dentro il tocco');
  await L.goto(BASE + '#/market/' + pub.id); await ready(L);
  await L.getByRole('button', { name: '🗑 Elimina dal market' }).click();
  await L.locator('dialog.modal').getByRole('button', { name: 'Elimina dal market' }).click();
  await L.waitForURL(/#\/market$/, { timeout: 15000 });
  await waitUntil(async () => (await L.locator('.market-card').count()) === 3, 'elenco aggiornato'); // resta anche la variante: cita un originale non più presente
  assert.equal(fm.catalog.some((x) => x.id === pub.id), false);
  await Bm.goto(BASE + '#/market'); await ready(Bm);
  await waitUntil(async () => (await Bm.locator('.market-card').count()) === 3, 'sparito anche per B');
  assert.ok((await idbAll(Bm, 'exercises')).some((e) => e.market && e.market.id === pub.id), 'chi l\'aveva aggiunto lo tiene');

  // ---------------- offline ----------------
  console.log('• offline: messaggio chiaro, nessuna chiamata al market; torna la rete e l\'elenco si ricarica');
  await Bm.context().setOffline(true);
  const n0 = marketCalls.n;
  await Bm.goto(BASE + '#/libreria'); await ready(Bm);
  await Bm.getByRole('link', { name: '🌍 Market' }).click();
  await Bm.getByText('Sei senza connessione: il market si apre quando torna la rete.').waitFor({ timeout: 10000 });
  assert.equal(marketCalls.n, n0, 'offline: nessuna chiamata');
  await shot(Bm, '84-telefono-market-offline');
  await Bm.getByRole('button', { name: 'Riprova' }).click(); // ancora offline: stesso messaggio, nessuna chiamata
  await Bm.getByText('Sei senza connessione: il market si apre quando torna la rete.').waitFor();
  assert.equal(marketCalls.n, n0, 'offline: nessuna chiamata neanche con "Riprova"');
  await Bm.context().setOffline(false); // torna la rete: l'elenco si ricarica da solo
  await waitUntil(async () => (await Bm.locator('.market-card').count()) === 3, 'di nuovo online');

  // ---------------- PC ----------------
  await L.setViewportSize({ width: 1440, height: 900 });
  await L.goto(BASE + '#/market'); await ready(L);
  await L.locator('.market-card').first().waitFor();
  assert.equal(await hscroll(L), false);
  await shot(L, '85-pc-market'); await scan(L, 'market PC');
  assert.equal(jargon.length, 0, 'gergo: ' + jargon.join(' | '));
  assert.ok(fm.tokensSeen.length > 0 && fm.tokensSeen.every((t) => t.startsWith('mkt-')), 'al market è arrivato solo il token con nome ed email, mai quello di Drive: ' + fm.tokensSeen.join(','));
  assert.ok(await Apage.evaluate(() => !localStorage.getItem('rc.market.token')), 'il token del market non resta oltre la sessione');
  ok = true;
} finally {
  await browser.close();
  if (server) server.kill();
  fs.rmSync(OLD, { recursive: true, force: true });
  console.log('Errori in console:', errors.length ? errors : 'nessuno');
}
if (!ok || errors.length) process.exit(1);
console.log('E2E market OK');
