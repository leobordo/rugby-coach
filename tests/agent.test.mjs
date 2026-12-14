// Attivazione una tantum dell'agente Muse: messaggio completo e copia con ripiego.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MUSE_URL, MUSE_ACTIVATION_MESSAGE, MARKET_ITEM_URL, IMPORT_URL, AGENT_GUIDE_URL, copyText, museOpenUrl, parseSessionLink, sessionFromLink, parseDrill, exerciseFromDrill } from '../app/js/agent.js';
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

const DRILL = {
  name: 'Passaggio in corsa 3 contro 1', description: 'Regole…', objectives: 'Passare al libero', keywords: ['passaggio', 'sovrannumero'],
  materials: '4 coni', space: '15×10 m', durationMin: 12, categories: ['u10', 'U12', 'U99'], basedOn: 'MX-abc',
  drawing: {
    field: { type: 'grid', length: 15, width: 10 }, thumb: 'data:image/png;base64,AAAA', anim: 'data:image/gif;base64,AAAA',
    items: [{ id: 'a1', type: 'player', team: 'A', label: '1', x: 1, y: 3 }, { id: 'p1', type: 'ball', x: 1.5, y: 3 },
      { id: 'l1', type: 'line', style: 'pass', points: [[1, 3], [6, 3]] }, { id: 'zz', type: 'missile', x: 1, y: 1 }],
    phases: [{ pos: { a1: [6, 3], p1: [6.5, 3], nessuno: [0, 0] } }],
  },
};

test('esercizio nuovo dell\'agente: ripulito come i dati del market, disegno della Tactic Board', () => {
  const d = parseDrill(JSON.stringify(DRILL));
  assert.equal(d.name, DRILL.name);
  assert.deepEqual(d.categories, ['U10', 'U12']);
  assert.equal(d.basedOn, 'mx-abc');
  assert.equal(d.durationMin, 12);
  assert.deepEqual(d.drawing.items.map((i) => i.type), ['player', 'ball', 'line'], 'tipi sconosciuti tolti');
  assert.equal(d.drawing.thumb, null, 'la miniatura la rifà l\'app');
  assert.equal('anim' in d.drawing, false);
  assert.deepEqual(d.drawing.phases[0].pos, { a1: [6, 3], p1: [6.5, 3] });
  // stringhe al posto delle liste, durata fuori misura, disegno vuoto
  const d2 = parseDrill(JSON.stringify({ name: ' Gioco ', keywords: 'a, b', categories: 'U6 U8', durationMin: 999, drawing: { items: [] } }));
  assert.deepEqual([d2.name, d2.keywords, d2.categories, d2.durationMin, d2.drawing], ['Gioco', ['a', 'b'], ['U6', 'U8'], null, null]);
  // non utilizzabili
  for (const bad of ['', 'non json', '[]', '{"name":""}', JSON.stringify({ name: 'x'.repeat(10), description: 'y'.repeat(40000) })]) assert.equal(parseDrill(bad), null, bad.slice(0, 20));
  assert.equal(parseDrill(JSON.stringify({ name: 'a'.repeat(500) })).name.length, 120);
  // in libreria: "da provare", con l'originale
  const ex = exerciseFromDrill(d, { now: '2026-12-14T10:00:00.000Z' });
  assert.equal(ex.kind, 'exercise');
  assert.deepEqual(ex.agent, { toTry: true, basedOn: 'mx-abc', at: '2026-12-14T10:00:00.000Z' });
  assert.equal('basedOn' in ex, false);
  assert.notEqual(ex.drawing, d.drawing, 'copia del disegno');
});

test('link con esercizi nuovi: richiamati con x1, x2 nella seduta oppure solo per la libreria', () => {
  const x = encodeURIComponent(JSON.stringify(DRILL));
  const y = encodeURIComponent(JSON.stringify({ name: 'Partitella a tema', durationMin: 20 }));
  const l = parseSessionLink(new URLSearchParams(`data=2026-12-16&cat=U10&e=mx-a:10&e=x1:15&e=x3:5&e=x2&e=x1:5&x=${x}&x=${y}`));
  assert.equal(l.mode, 'session');
  assert.deepEqual(l.items.map((i) => [i.marketId, i.drill, i.name, i.durationMin]), [
    ['mx-a', undefined, '', 10], [null, 0, DRILL.name, 15], [null, 1, 'Partitella a tema', 20], [null, 0, DRILL.name, 5]]);
  // la seduta usa la stessa copia in libreria per x1 usato due volte
  const exA = { id: 'loc-a', name: 'A', durationMin: 10, keywords: [] };
  const exX = { id: 'loc-x', name: DRILL.name, durationMin: 12, keywords: [] };
  const exY = { id: 'loc-y', name: 'Partitella a tema', durationMin: 20, keywords: [] };
  const s = sessionFromLink(l, [exA, exX, exY, exX]);
  assert.deepEqual(s.planItems.map((p) => [p.exerciseId, p.durationMin]), [['loc-a', 10], ['loc-x', 15], ['loc-y', 20], ['loc-x', 5]]);
  assert.equal(sessionFromLink(l, [exA, null, exY, null]).planItems.length, 2, 'esercizi nuovi non salvati: saltati');
  // senza "e": gli esercizi nuovi in ordine; senza "data": solo libreria
  const lib = parseSessionLink(new URLSearchParams(`x=${x}&x=rotto&x=${y}`));
  assert.equal(lib.mode, 'library');
  assert.equal(lib.badDrills, 1);
  assert.deepEqual(lib.items.map((i) => i.drill), [0, 2]);
  assert.equal(parseSessionLink(new URLSearchParams(`data=2026-12-16&x=${x}`)).mode, 'session');
  assert.equal(parseSessionLink(new URLSearchParams('x=rotto')).items.length, 0);
  // al massimo 5 esercizi nuovi
  const six = new URLSearchParams(Array.from({ length: 6 }, () => 'x=' + y).join('&'));
  const l6 = parseSessionLink(six);
  assert.equal(l6.items.length, 5);
  assert.equal(l6.badDrills, 1);
  // impronta diversa se cambia l'esercizio nuovo
  assert.notEqual(parseSessionLink(new URLSearchParams(`x=${x}`)).key, parseSessionLink(new URLSearchParams(`x=${y}`)).key);
});

test('guida per agenti: l\'esempio di esercizio nuovo si legge', () => {
  const guide = fs.readFileSync(new URL('../app/llms.txt', import.meta.url), 'utf8');
  const json = /```\n(\{\n  "name"[\s\S]*?\n\})\n```/.exec(guide)[1].replace('"basedOn": "mx-…",\n  ', '');
  const d = parseDrill(json);
  assert.ok(d, 'esempio valido');
  assert.equal(d.drawing.items.length, 7);
  assert.equal(d.drawing.phases.length, 2);
  assert.ok(guide.includes('e=x1:<minuti>'));
  assert.ok(MUSE_ACTIVATION_MESSAGE.includes('ESERCIZI NUOVI') && MUSE_ACTIVATION_MESSAGE.includes('Da provare'));
  assert.ok(MUSE_ACTIVATION_MESSAGE.includes('prima prova una variante'));
});
