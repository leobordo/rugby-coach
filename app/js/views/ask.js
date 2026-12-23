// "Chiedi a Muse" (#/chiedi): pochi campi, la richiesta si scrive da sola con le ultime sedute e i loro voti.
// L'app non invia niente: l'allenatore rilegge il testo, lo copia e lo incolla nel suo assistente.
import { h, toast, field, textInput, numberInput } from '../ui.js';
import * as repo from '../repo.js';
import * as sync from '../app-sync.js';
import { visibleCategories, sessionCategories, todayISO } from '../model.js';
import { buildAskMessage, recentSessions, copyText, museOpenUrl } from '../agent.js';
import { pageHeader, myCategories, matchScope } from './common.js';

export async function askView(root) {
  // stesso filtro per gruppo dell'elenco degli allenamenti: due squadre diverse non si mescolano
  let scope = ((await repo.getSetting('prefs', {})) || {}).scopeFilter || 'all';
  if (scope !== 'all' && scope !== 'personal' && !sync.groupById(scope)) scope = 'all';
  const inScope = async (kind) => (await repo.list(kind)).filter((r) => matchScope(r, scope));
  const [sessions, plans, exercises] = [await inScope('session'), await inScope('plan'), await repo.list('exercise')];

  const today = todayISO();
  const cats = visibleCategories(myCategories());
  const last = sessions.filter((s) => s.date && s.date <= today && !s.example).sort((a, b) => b.date.localeCompare(a.date))
    .flatMap((s) => sessionCategories(s)).find((c) => cats.includes(c));
  const ask = { category: last || cats[0], theme: '', minutes: 90, players: null };
  let edited = false; // testo corretto a mano: i campi non lo riscrivono più da soli

  const catSel = h('select.input', cats.map((c) => h('option', { value: c, selected: c === ask.category }, c)));
  const text = h('textarea.input.ask-text', { rows: 14, 'aria-label': 'Richiesta per Muse' });
  const info = h('p.hint', { role: 'status', 'aria-live': 'polite' });
  const again = h('div.ask-again', { hidden: true }, h('p.hint', 'Hai corretto il testo: i campi qui sopra non lo cambiano più.'),
    h('button.btn', { type: 'button', on: { click: () => { edited = false; write(); } } }, 'Riscrivi dai campi'));
  function write() {
    if (edited) return;
    again.hidden = true;
    text.value = buildAskMessage({ ...ask, sessions, plans, exercises, today });
    const n = recentSessions(sessions, ask.category, today).length;
    info.textContent = n ? `Ho messo ${n === 1 ? 'l\'ultima seduta' : `le ultime ${n} sedute`} ${ask.category} con i tuoi voti.`
      : `Non ci sono ancora sedute ${ask.category} fatte: la richiesta parte senza.`;
  }
  text.addEventListener('input', () => { edited = true; again.hidden = false; });
  catSel.addEventListener('change', () => { ask.category = catSel.value; write(); });

  const museUrl = museOpenUrl();
  const status = h('p.hint', { role: 'status', 'aria-live': 'polite' });
  const btn = h('button.btn.primary.big', { type: 'button', on: { click: async () => {
    // Copia e apertura partono entrambe dentro il tocco: così il telefono non blocca la nuova pagina.
    const copying = copyText(text.value);
    const opened = window.open(museUrl, '_blank');
    if (opened) opened.opener = null;
    if (await copying) {
      status.textContent = opened ? 'Richiesta copiata: incollala in Muse e inviala.' : 'Richiesta copiata. Tocca “Apri Muse”, incollala e inviala.';
      toast('Richiesta copiata: incollala in Muse.', 'ok', 6000);
    } else {
      status.textContent = 'Non sono riuscito a copiare. Copia il testo dal riquadro, poi tocca “Apri Muse” e incollalo.';
      text.focus(); text.select();
    }
  } } }, '✨ Copia e apri Muse');

  root.append(pageHeader('Chiedi a Muse', { sub: 'La richiesta si scrive da sola: tu la controlli e la incolli.', back: '#/' }),
    h('section.card.ask-card',
      h('div.ask-fields',
        field('Categoria', catSel),
        field('Tema', textInput(ask, 'theme', write, { placeholder: 'es. difesa e salita' }), { cls: 'ask-theme' }),
        field('Minuti', numberInput(ask, 'minutes', write, { min: 1, max: 240 })),
        field('Giocatori attesi', numberInput(ask, 'players', write, { min: 1, max: 99, placeholder: 'es. 14' }))),
      info),
    h('section.card.ask-card',
      h('h2', 'Controlla la richiesta'),
      h('p.hint', 'Rosa, note e osservazioni non ci sono. Se in un obiettivo o nel nome di un esercizio hai scritto il nome di un bambino, toglilo qui.'),
      text, again,
      h('div.btn-row', btn, h('a.btn.big', { href: museUrl, target: '_blank', rel: 'noopener' }, 'Apri Muse')),
      status,
      h('p.hint', 'Funziona anche con altri assistenti: incolla lo stesso testo.')));
  write();
}
