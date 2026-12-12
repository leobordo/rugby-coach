// Attivazione una tantum dell'agente Muse: messaggio completo e copia con ripiego.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MUSE_URL, MUSE_ACTIVATION_MESSAGE, MARKET_ITEM_URL, copyText, museOpenUrl } from '../app/js/agent.js';

test('agente Muse: il messaggio di attivazione contiene procedura, collegamenti e regole di sicurezza', () => {
  assert.equal(MUSE_URL, 'https://muse.ai');
  for (const part of [
    'salvala come skill personale, una volta per tutte',
    'stesso account Google che uso in Rugby Coach',
    'market pubblico degli esercizi',
    'parole chiave, categoria, durata, obiettivi',
    "cita sempre l'autore di ogni esercizio",
    'prima di scrivere qualsiasi cosa',
    'solo dopo il mio ok esplicito',
    'copia di backup',
    'senza modificare o cancellare',
    'ricontrolla la versione dei file su Drive',
    'dopo il salvataggio rileggi i file',
    'fermati e chiedimi conferma',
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
