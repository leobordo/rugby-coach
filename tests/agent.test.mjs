// Attivazione una tantum dell'agente Muse: messaggio completo e copia con ripiego.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MUSE_URL, MUSE_ACTIVATION_MESSAGE, MARKET_ITEM_URL, IMPORT_URL, AGENT_GUIDE_URL, copyText, museOpenUrl, parseSessionLink, sessionFromLink } from '../app/js/agent.js';
import fs from 'node:fs';

test('agente Muse: il messaggio di attivazione contiene procedura, collegamenti e regole di sicurezza', () => {
  assert.equal(MUSE_URL, 'https://muse.ai');
  for (const part of [
    'salvala come skill personale, una volta per tutte',
    'market pubblico degli esercizi',
    'parole chiave, categoria, durata, obiettivi',
    "cita sempre l'autore di ogni esercizio",
    'prima di scrivere qualsiasi cosa',
    'Non ti serve accedere al mio Google Drive',
    'Non chiedermi mai password',
    'Apri in Rugby Coach',
    'crea solo dopo il mio ok',
    IMPORT_URL + '?data=AAAA-MM-GG&cat=U12&e=<id>:<minuti>',
    AGENT_GUIDE_URL,
    'thumbs=0',
    'non metterli mai nel link',
    'https://github.com/leobordo/rugby-coach',
    'https://leobordo.github.io/rugby-coach/',
    'Fammi la seduta U12 di martedì su difesa e salita, 90 minuti, 14 giocatori',
  ]) assert.ok(MUSE_ACTIVATION_MESSAGE.includes(part), `manca: ${part}`);
});

test('agente Muse: progressione, numero di giocatori ed esercizi riconoscibili', () => {
  for (const part of [
    'numero di giocatori attesi',
    'Se manca il numero di giocatori',
    'chiedimelo prima di proporre',
    'almeno un esercizio di manualità o passaggi',
    'due o tre esercizi sul tema specifico',
    'esercizio finale globale vicino alla partita, oppure la partita direttamente',
    'cosa cambia rispetto a quello prima',
    'una riga che lo fa riconoscere',
    MARKET_ITEM_URL + '<id dell\'esercizio>',
  ]) assert.ok(MUSE_ACTIVATION_MESSAGE.includes(part), `manca: ${part}`);
  assert.equal(MARKET_ITEM_URL, 'https://leobordo.github.io/rugby-coach/#/market/');
  // l'ordine della progressione è quello giusto
  const i1 = MUSE_ACTIVATION_MESSAGE.indexOf('manualità o passaggi');
  const i2 = MUSE_ACTIVATION_MESSAGE.indexOf('tema specifico');
  const i3 = MUSE_ACTIVATION_MESSAGE.indexOf('finale globale');
  assert.ok(i1 < i2 && i2 < i3);
});

test('agente Muse: su Android apre l\'app Muse, altrove il sito', () => {
  const android = museOpenUrl('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36');
  assert.match(android, /^intent:\/\/muse\.ai\/#Intent;scheme=https;package=com\.facebook\.aura;/);
  assert.ok(android.includes('S.browser_fallback_url=' + encodeURIComponent(MUSE_URL)));
  assert.ok(android.endsWith(';end'));
  assert.equal(museOpenUrl('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1'), MUSE_URL);
  assert.equal(museOpenUrl('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131'), MUSE_URL);
  assert.equal(museOpenUrl(''), MUSE_URL);
});

test('agente Muse: copia negli appunti quando disponibile', async () => {
  let copied = '';
  const nav = { clipboard: { writeText: async (text) => { copied = text; } } };
  assert.equal(await copyText('messaggio', nav, null), true);
  assert.equal(copied, 'messaggio');
});

test('agente Muse: ripiego con area di testo se la copia moderna non è disponibile', async () => {
  const made = [];
  const doc = {
    body: { appendChild: (el) => made.push(el) },
    createElement: () => ({
      value: '', style: {}, removed: false,
      setAttribute() {}, focus() {}, select() {}, setSelectionRange() {},
      remove() { this.removed = true; },
    }),
    execCommand: (command) => command === 'copy',
  };
  assert.equal(await copyText('messaggio', {}, doc), true);
  assert.equal(made[0].value, 'messaggio');
  assert.equal(made[0].removed, true);
});

test('agente Muse: copia impossibile segnalata senza eccezioni', async () => {
  const nav = { clipboard: { writeText: async () => { throw new Error('negata'); } } };
  assert.equal(await copyText('messaggio', nav, null), false);
  assert.equal(await copyText('messaggio', {}, null), false);
});

test('agente: il messaggio non chiede più di scrivere su Drive', () => {
  for (const part of ['copia di backup', 'ricontrolla la versione dei file su Drive', 'collegarlo con lo stesso account']) {
    assert.ok(!MUSE_ACTIVATION_MESSAGE.includes(part), `non deve esserci: ${part}`);
  }
});

test('link "Apri in Rugby Coach": lettura del link come dato non fidato', () => {
  const q = new URLSearchParams('data=2026-12-16&cat=u12, U10,XX,U12&luogo=Campo%202&e=mx-abc-1:15&e=MX-Def:20&e=Partita%20a%20tema:20&e=Gioco:libero&e=mx-x:999&e=&e=:10');
  const l = parseSessionLink(q, { today: '2026-01-01' });
  assert.equal(l.date, '2026-12-16');
  assert.deepEqual(l.categories, ['U12', 'U10']);
  assert.equal(l.location, 'Campo 2');
  assert.deepEqual(l.items, [
    { marketId: 'mx-abc-1', name: '', durationMin: 15 },
    { marketId: 'mx-def', name: '', durationMin: 20 },
    { marketId: null, name: 'Partita a tema', durationMin: 20 },
    { marketId: null, name: 'Gioco:libero', durationMin: null },
    { marketId: 'mx-x', name: '', durationMin: null },
  ]);
  assert.equal(l.skipped, 0);
  // data non valida o assente: oggi
  assert.equal(parseSessionLink(new URLSearchParams('data=2026-02-30&e=a:5'), { today: '2026-01-01' }).date, '2026-01-01');
  assert.equal(parseSessionLink(new URLSearchParams('e=a'), { today: '2026-01-01' }).date, '2026-01-01');
  // al massimo 15 esercizi, nomi accorciati, link vuoto
  const many = new URLSearchParams(Array.from({ length: 20 }, (_, i) => 'e=mx-e' + i + ':5').join('&'));
  const lm = parseSessionLink(many);
  assert.equal(lm.items.length, 15);
  assert.equal(lm.skipped, 5);
  assert.equal(parseSessionLink(new URLSearchParams('e=' + 'x'.repeat(300))).items[0].name.length, 120);
  assert.deepEqual(parseSessionLink(new URLSearchParams('')).items, []);
  assert.deepEqual(parseSessionLink(null).items, []);
  // stesso contenuto = stessa impronta; contenuto diverso = impronta diversa
  assert.equal(parseSessionLink(q).key, parseSessionLink(new URLSearchParams(q.toString())).key);
  assert.notEqual(parseSessionLink(q).key, parseSessionLink(new URLSearchParams('e=mx-abc-1:15')).key);
});

test('link "Apri in Rugby Coach": la seduta usa gli esercizi della libreria e salta quelli mancanti', () => {
  const l = parseSessionLink(new URLSearchParams('data=2026-12-16&cat=U12&e=mx-a:15&e=mx-gone:10&e=mx-b&e=Partita:20'));
  const exA = { id: 'loc-a', name: 'Passaggi a triangolo', durationMin: 10, description: 'd', materials: 'coni', space: '15×20 m', objectives: 'o', keywords: ['passaggio'], drawing: null };
  const exB = { id: 'loc-b', name: 'Difesa a scivolamento', durationMin: 25, description: '', materials: '', space: '', objectives: '', keywords: [], drawing: null };
  const s = sessionFromLink(l, [exA, null, exB, null]);
  assert.equal(s.kind, 'session');
  assert.equal(s.date, '2026-12-16');
  assert.deepEqual(s.categories, ['U12']);
  assert.deepEqual(s.planItems.map((p) => [p.name, p.durationMin, p.exerciseId]), [
    ['Passaggi a triangolo', 15, 'loc-a'], // minuti del link
    ['Difesa a scivolamento', 25, 'loc-b'], // minuti dell'esercizio
    ['Partita', 20, null],
  ]);
  assert.equal(s.planItems[0].materialsSpace, 'coni\nSpazio: 15×20 m');
  assert.equal(s.review.perExercise.length, 3);
  const withObs = sessionFromLink(l, [exA, null, exB, null], { modules: ['program', 'observation'] });
  assert.equal(withObs.observations.length, 3);
});

test('guida per agenti (llms.txt): indirizzo del market e link coerenti con l\'app', () => {
  const guide = fs.readFileSync(new URL('../app/llms.txt', import.meta.url), 'utf8');
  const config = fs.readFileSync(new URL('../app/config.js', import.meta.url), 'utf8');
  const marketUrl = /marketUrl:\s*'([^']+)'/.exec(config)[1];
  assert.ok(guide.includes(marketUrl), 'la guida deve avere l\'indirizzo attuale del market');
  assert.ok(guide.includes(IMPORT_URL + '?data=AAAA-MM-GG'));
  assert.ok(guide.includes(MARKET_ITEM_URL + '<id>'));
  const example = /\n(https:\/\/leobordo\.github\.io\/rugby-coach\/#\/importa\?data=2026[^\s]+)/.exec(guide)[1];
  const l = parseSessionLink(new URLSearchParams(example.split('?')[1]));
  assert.equal(l.items.length, 4);
  assert.deepEqual(l.items[3], { marketId: null, name: 'Partita a tema', durationMin: 20 });
});
