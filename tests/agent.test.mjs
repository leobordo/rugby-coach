// Attivazione una tantum dell'agente Muse: messaggio completo e copia con ripiego.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MUSE_URL, MUSE_ACTIVATION_MESSAGE, copyText } from '../app/js/agent.js';

test('agente Muse: il messaggio di attivazione contiene procedura, collegamenti e regole di sicurezza', () => {
  assert.equal(MUSE_URL, 'https://muse.ai');
  for (const part of [
    'salvala come skill personale',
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
    'Fammi la seduta U12 di martedì su difesa e salita, 90 minuti',
  ]) assert.ok(MUSE_ACTIVATION_MESSAGE.includes(part), `manca: ${part}`);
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
