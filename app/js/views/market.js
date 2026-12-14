// Market degli esercizi: esercizi pubblicati dagli allenatori (#/market, #/market/<id>), aggiunta alla propria
// libreria e pubblicazione dei propri esercizi. Lettura senza accesso Google; pubblicare chiede l'accesso (nel tocco).
// Tutto ciò che arriva dal market passa da market.js (ripulito) e si mostra solo con h(): mai innerHTML.
import { h, clear, toast, confirmDialog, modal, debounce } from '../ui.js';
import * as repo from '../repo.js';
import * as sync from '../app-sync.js';
import { CATEGORIES, formatDateIT, sanitizeModules } from '../model.js';
import { parseSessionLink, sessionFromLink, exerciseFromDrill } from '../agent.js';
import { normalizeBoard, phaseCount } from '../board/model.js';
import { renderSVG, exportSize } from '../board/render.js';
import { createMarketClient, MarketError, findImported, toLocalExercise, publishPayload, cleanText, isUnchangedCopy, MARKET_SORTS, MARKET_ID_RE } from '../market.js';
import { pageHeader, viewHref, drawingSrc } from './common.js';

let client = null;
let clientUrl = '';
function market() {
  const url = sync.marketUrl();
  if (!client || clientUrl !== url) {
    client = createMarketClient({ url, fetch: (...a) => window.fetch(...a), isOnline: () => navigator.onLine });
    clientUrl = url;
  }
  return client;
}
export const marketEnabled = () => !!sync.marketUrl();

const dateIT = (iso) => (iso ? formatDateIT(iso.slice(0, 10)) : '');
const errText = (e) => (e instanceof MarketError ? e.message : sync.friendlyError(e));

// ---------- "mi piace" ----------
// Gli esercizi a cui ho messo "mi piace" si ricordano sul dispositivo (impostazione "marketLiked") e, quando c'è già
// l'accesso al market in questa sessione, si riallineano col server (anche quelli messi da un altro dispositivo).
async function likedSet() {
  const v = await repo.getSetting('marketLiked', []);
  return new Set(Array.isArray(v) ? v.filter((id) => MARKET_ID_RE.test(String(id))) : []);
}
async function rememberLike(id, liked) {
  const set = await likedSet();
  if (liked) set.add(id); else set.delete(id);
  await repo.setSetting('marketLiked', [...set]);
}
async function refreshLikedFromServer() {
  const t = sync.currentMarketToken();
  if (!t) return false; // niente finestre di Google solo per questo
  try { await repo.setSetting('marketLiked', await market().myLikes({ token: t })); return true; } catch { return false; }
}

// Cuore con il numero di "mi piace". Il tocco chiede l'accesso a Google SUBITO (dentro il gesto), poi aggiorna.
function likeButton(id, { likes = 0, liked = false, big = false, name = '' } = {}) {
  const st = { likes, liked, busy: false };
  const b = h('button.btn.like-btn' + (big ? '.big' : ''), { type: 'button' });
  const paint = () => {
    b.textContent = (st.liked ? '♥ ' : '♡ ') + st.likes;
    b.classList.toggle('liked', st.liked);
    b.setAttribute('aria-pressed', st.liked ? 'true' : 'false');
    b.setAttribute('aria-label', `${st.liked ? 'Togli mi piace' : 'Mi piace'}${name ? ' a ' + name : ''}: ${st.likes} mi piace`);
    b.title = st.liked ? 'Togli il tuo mi piace' : 'Mi piace';
  };
  b.addEventListener('click', () => {
    if (st.busy) return;
    const tokenP = sync.marketTokenInGesture().catch((e) => ({ error: e })); // subito, dentro il tocco
    const want = !st.liked;
    const before = { ...st };
    st.busy = true; st.liked = want; st.likes = Math.max(0, st.likes + (want ? 1 : -1)); paint();
    (async () => {
      try {
        const token = await tokenP;
        if (!token || token.error) throw (token && token.error) || new MarketError('accesso-mancante');
        const r = await market().like({ token, id, like: want });
        st.liked = r.liked; st.likes = r.likes;
        await rememberLike(id, r.liked);
      } catch (e) {
        st.liked = before.liked; st.likes = before.likes;
        toast(errText(e), 'error', 6000);
      }
      st.busy = false; paint();
    })();
  });
  paint();
  return b;
}

// Linguette in cima a Libreria e Market (il market non affolla la barra di navigazione)
export function libraryTabs(active) {
  if (!marketEnabled()) return null;
  return h('nav.tabs.lib-tabs', { 'aria-label': 'Libreria e market' },
    h('a.tab' + (active === 'lib' ? '.on' : ''), { href: '#/libreria', 'aria-current': active === 'lib' ? 'page' : null }, 'La mia libreria'),
    h('a.tab' + (active === 'market' ? '.on' : ''), { href: '#/market', 'aria-current': active === 'market' ? 'page' : null }, '🌍 Market'));
}

// ---------- elenco ----------
export async function marketView(root, params, query) {
  if (!marketEnabled()) { root.append(h('p.empty', 'Il market non è disponibile in questa versione dell\'app.')); return; }
  sync.preloadMarketAccess();
  const state = { q: (query.get('q') || '').slice(0, 100), cat: CATEGORIES.includes(query.get('cat')) ? query.get('cat') : '', sort: MARKET_SORTS.includes(query.get('ordine')) ? query.get('ordine') : 'top', offset: 0, total: 0, items: [], loading: false, error: null };
  const search = h('input.input', { type: 'search', placeholder: 'Cerca per nome, parola chiave o autore…', 'aria-label': 'Cerca nel market', value: state.q });
  const catSel = h('select.input', { 'aria-label': 'Categoria' }, h('option', { value: '' }, 'Tutte le categorie'), CATEGORIES.map((c) => h('option', { value: c, selected: c === state.cat }, c)));
  const sortSel = h('select.input', { 'aria-label': 'Ordina' },
    h('option', { value: 'top', selected: state.sort === 'top' }, '♥ Più apprezzati'),
    h('option', { value: 'new', selected: state.sort === 'new' }, 'Più recenti'));
  const grid = h('div.ex-grid.market-grid', { 'aria-live': 'polite' });
  const foot = h('div.market-foot');
  root.append(pageHeader('Market degli esercizi', { sub: 'Esercizi pubblicati dagli allenatori: aprili e aggiungili alla tua libreria.' }),
    libraryTabs('market') || '',
    h('div.list-toolbar', h('div.filters', search, catSel, sortSel)), grid, foot);

  let token = 0;
  async function load({ more = false } = {}) {
    const my = ++token;
    state.loading = true; state.error = null;
    if (!more) { state.offset = 0; state.items = []; }
    draw();
    try {
      const res = await market().list({ q: state.q, cat: state.cat, sort: state.sort, offset: more ? state.items.length : 0, limit: 24 });
      if (my !== token) return;
      state.total = res.total;
      state.items = more ? [...state.items, ...res.items.filter((x) => !state.items.some((y) => y.id === x.id))] : res.items;
    } catch (e) {
      if (my !== token) return;
      state.error = e;
    }
    state.loading = false;
    draw();
  }

  async function draw() {
    const mine = await repo.list('exercise');
    const liked = await likedSet();
    clear(grid); clear(foot);
    for (const e of state.items) grid.append(entryCard(e, findImported(mine, e.id), liked.has(e.id)));
    if (state.loading && !state.items.length) grid.append(h('p.empty.market-loading', 'Carico gli esercizi del market…'));
    if (state.error) {
      foot.append(h('div.banner.warn.market-error', h('p', errText(state.error)),
        h('button.btn', { type: 'button', on: { click: () => load({ more: state.items.length > 0 }) } }, 'Riprova')));
      return;
    }
    if (!state.loading && !state.items.length) {
      grid.append(state.q || state.cat
        ? h('p.empty', 'Nessun esercizio con questi filtri.')
        : h('div.empty-state', h('p', 'Ancora nessun esercizio: pubblica il primo!'),
          h('p.hint', 'Nella tua libreria apri un esercizio e scegli "⋯ › Pubblica nel market".')));
    }
    if (state.items.length < state.total) {
      foot.append(h('button.btn.big', { type: 'button', disabled: state.loading, on: { click: () => load({ more: true }) } }, state.loading ? 'Carico…' : 'Mostra altri'));
    }
  }

  const reload = debounce(() => load(), 350);
  search.addEventListener('input', () => { state.q = search.value.trim().slice(0, 100); reload(); });
  catSel.addEventListener('change', () => { state.cat = catSel.value; load(); });
  sortSel.addEventListener('change', () => { state.sort = sortSel.value; load(); });
  refreshLikedFromServer().then((ok) => { if (ok && root.isConnected && !state.loading) draw(); });
  const onOnline = () => { if (state.error && root.isConnected) load(); };
  window.addEventListener('online', onOnline);
  await load();
  return () => window.removeEventListener('online', onOnline);
}

function entryCard(e, imported, liked) {
  return h('article.ex-card.market-card',
    h('a.ex-main', { href: '#/market/' + encodeURIComponent(e.id) },
      e.thumb ? h('img.ex-thumb', { src: e.thumb, alt: 'Disegno ' + e.name, loading: 'lazy' }) : h('div.ex-thumb.none', 'Nessun disegno'),
      h('strong', e.name),
      h('small', [e.categories.join(' '), e.durationMin ? e.durationMin + ' min' : '', e.phases > 1 ? `${e.phases} fasi` : ''].filter(Boolean).join(' · ') || ' '),
      h('small.market-by', ['di ' + e.author, dateIT(e.publishedAt)].filter(Boolean).join(' · ')),
      e.basedOn ? h('small.market-based', `Variante di «${e.basedOn.name}» di ${e.basedOn.author}`) : null),
    h('div.ex-foot', imported ? h('span.badge.market', 'Nella tua libreria') : null,
      likeButton(e.id, { likes: e.likes, liked, name: e.name })));
}

// ---------- dettaglio ----------
let meCache = null; // { token, me } per la sessione: chi sono per il market (serve solo a sapere se sono il gestore)
async function whoAmI() {
  const t = sync.currentMarketToken();
  if (!t) return null; // senza accesso al market in questa sessione nessuna finestra: il pulsante del gestore non compare
  if (meCache && meCache.token === t) return meCache.me;
  try { const me = await market().me({ token: t }); meCache = { token: t, me }; return me; } catch { return null; }
}

function boardImage(board, alt) {
  // disegno già normalizzato: immagine SVG ferma (in un <img> non può eseguire nulla)
  const { width, height } = exportSize(board, 720);
  const src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(renderSVG(board, { pxWidth: 720 }));
  return h('img.market-board', { src, alt, width, height });
}

export async function marketItemView(root, { id }) {
  if (!marketEnabled()) { root.append(h('p.empty', 'Il market non è disponibile in questa versione dell\'app.')); return; }
  sync.preloadMarketAccess();
  const body = h('div.read-body');
  root.append(pageHeader('Esercizio del market', { back: '#/market' }), body);
  const draw = async () => {
    clear(body);
    body.append(h('p.empty.market-loading', 'Carico l\'esercizio…'));
    let item;
    try { item = await market().get(id); } catch (e) {
      clear(body);
      body.append(h('div.banner.warn.market-error', h('p', errText(e)),
        h('div.btn-row', h('button.btn', { type: 'button', on: { click: draw } }, 'Riprova'), h('a.btn', { href: '#/market' }, '← Torna al market'))));
      return;
    }
    const x = item.exercise;
    const board = x.drawing ? normalizeBoard(x.drawing) : null;
    const hasPhases = board && phaseCount(board) > 1;
    clear(root);
    const actions = h('div.page-actions.market-actions');
    const fig = h('figure.read-drawing.market-drawing');
    if (board && board.items.length) {
      fig.append(board.thumb ? h('img', { src: board.thumb, alt: 'Disegno: ' + x.name }) : boardImage(board, 'Disegno: ' + x.name));
      if (hasPhases) {
        const watch = h('button.btn', { type: 'button', on: { click: async () => {
          watch.disabled = true; watch.textContent = 'Preparo l\'animazione…';
          try {
            const { boardAnimation } = await import('../board/editor.js');
            const { bytesToDataUrl } = await import('../board/gif.js');
            const bytes = await boardAnimation(board);
            if (!bytes) throw new Error('animazione');
            clear(fig); fig.append(h('img', { src: bytesToDataUrl(bytes), alt: 'Azione animata: ' + x.name }));
          } catch { toast('Non riesco a preparare l\'animazione su questo dispositivo.', 'info'); watch.disabled = false; watch.textContent = '▶ Guarda'; }
        } } }, '▶ Guarda');
        fig.append(h('figcaption', `${phaseCount(board)} fasi dell'azione `, watch));
      }
    } else fig.append(h('div.ex-thumb.none.read-nodrawing', 'Nessun disegno'));
    const facts = [['Categorie adatte', x.categories.join(' · ')], ['Durata tipica', x.durationMin ? x.durationMin + ' min' : ''], ['Spazio', x.space],
      ['Pubblicato da', item.author], ['Il', dateIT(item.publishedAt)],
      ['Basato su', item.basedOn ? h('a', { href: '#/market/' + encodeURIComponent(item.basedOn.id) }, `«${item.basedOn.name}» di ${item.basedOn.author}`) : '']].filter(([, v]) => v);
    const field = (label, v) => (v && (!Array.isArray(v) || v.length) ? h('div.read-field', h('h4.read-label', label),
      Array.isArray(v) ? h('div.read-chips', v.map((k) => h('span.read-chip', k))) : h('p.read-text', v)) : null);
    root.append(pageHeader(x.name, { back: '#/market', sub: ['di ' + item.author, x.categories.join(' ')].filter(Boolean).join(' — '), actions: [actions] }),
      h('div.read-body', h('div.read-exercise',
        h('div.read-card-text',
          h('dl.read-facts', facts.map(([k, v]) => h('div', h('dt', k), h('dd', v)))),
          field('Descrizione / regole', x.description), field('Obiettivi', x.objectives), field('Parole chiave', x.keywords), field('Materiale', x.materials)),
        fig)));
    const drawActions = async () => {
      clear(actions);
      const existing = findImported(await repo.list('exercise'), item.id);
      actions.append(likeButton(item.id, { likes: item.likes, liked: (await likedSet()).has(item.id), big: true, name: x.name }));
      if (existing) {
        actions.append(h('span.badge.market.big-badge', 'Già nella tua libreria'), h('a.btn.primary.big', { href: viewHref(existing) }, 'Apri'));
      } else {
        const add = h('button.btn.primary.big', { type: 'button', on: { click: async () => {
          add.disabled = true;
          try {
            const local = await addToLibrary(item);
            toast(`"${local.name}" è nella tua libreria.`, 'ok');
          } catch (e) { toast(errText(e), 'error', 6000); }
          drawActions();
        } } }, '+ Aggiungi alla mia libreria');
        actions.append(add);
      }
      const me = await whoAmI();
      if (me && me.isAdmin) {
        actions.append(h('button.btn.danger', { type: 'button', on: { click: async (ev) => {
          const b = ev.currentTarget;
          if (!(await confirmDialog(`Eliminare "${x.name}" dal market? Sparirà per tutti gli allenatori (chi l'ha già aggiunto alla sua libreria lo tiene).`, { okText: 'Elimina dal market', danger: true, title: 'Elimina dal market' }))) return;
          b.disabled = true;
          try {
            // dopo la conferma non si è più dentro il tocco: si usa l'accesso al market già valido in questa sessione
            const token = sync.currentMarketToken();
            if (!token) throw new MarketError('accesso-scaduto');
            await market().remove({ token, id: item.id });
            toast('Eliminato dal market.', 'ok');
            location.hash = '#/market';
          } catch (e) { toast(errText(e), 'error', 6000); b.disabled = false; }
        } } }, '🗑 Elimina dal market'));
      }
    };
    await drawActions();
  };
  await draw();
}

// Copia nella propria libreria (una volta sola per voce del market); miniatura e animazione come per gli altri
export async function addToLibrary(item) {
  const existing = findImported(await repo.list('exercise'), item.id);
  if (existing) return existing;
  const local = toLocalExercise(item);
  await withImages(local);
  await repo.save(local);
  return local;
}

// Miniatura e animazione dell'esercizio (come dopo "✓ Salva" nella Tactic Board); senza disegno: null
async function withImages(ex) {
  if (ex.drawing && ex.drawing.items.length) {
    try {
      const ed = await import('../board/editor.js');
      if (!ex.drawing.thumb) ex.drawing.thumb = await ed.boardThumbnail(ex.drawing);
      if (phaseCount(ex.drawing) > 1) {
        const bytes = await ed.boardAnimation(ex.drawing);
        if (bytes) ex.drawing.anim = (await import('../board/gif.js')).bytesToDataUrl(bytes);
      }
    } catch (e) { console.warn('Immagine dell\'esercizio', e); }
  } else ex.drawing = null;
  return ex;
}

// ---------- seduta proposta da un agente (link "Apri in Rugby Coach": #/importa?data=&cat=&e=<id>:<min>) ----------
// Si mostra la proposta e la scheda si crea solo col tocco dell'allenatore. Lo stesso link non crea due sedute.
const IMPORTS_KEY = 'agentImports';
export async function importView(root, params, query) {
  const link = parseSessionLink(query);
  const lib = link.mode === 'library';
  const n = link.items.length;
  root.append(pageHeader(lib ? (n === 1 ? 'Esercizio proposto' : 'Esercizi proposti') : 'Seduta proposta', { back: lib ? '#/libreria' : '#/',
    sub: lib ? 'Controlla il disegno e le regole, poi tocca "Aggiungi alla libreria".' : 'Controlla gli esercizi, poi tocca "Crea la seduta".' }));
  const body = h('div.read-body.import-body');
  root.append(body);
  if (!n) {
    body.append(h('div.banner.warn', h('p', link.badDrills ? 'L\'esercizio nel link non si legge. Chiedi all\'agente di rifarlo.' : 'Questo link non contiene esercizi. Chiedi all\'agente di rifarlo.'),
      h('a.btn', { href: '#/' }, 'Torna alle schede')));
    return;
  }
  const done = ((await repo.getSetting(IMPORTS_KEY, {})) || {})[link.key];
  const already = done ? await repo.get(lib ? 'exercise' : 'session', done) : null;
  const needsMarket = link.items.some((it) => it.marketId);
  if (needsMarket && !marketEnabled()) {
    body.append(h('p.empty', 'Il market non è disponibile in questa versione dell\'app.'));
    return;
  }
  const draw = async () => {
    clear(body);
    body.append(h('p.empty.market-loading', 'Carico gli esercizi…'));
    let found;
    try {
      found = await Promise.all(link.items.map((it) => (it.marketId
        ? market().get(it.marketId).catch((e) => { if (e instanceof MarketError && e.code === 'non-trovato') return null; throw e; })
        : null)));
    } catch (e) {
      clear(body);
      body.append(h('div.banner.warn.market-error', h('p', errText(e)),
        h('div.btn-row', h('button.btn', { type: 'button', on: { click: draw } }, 'Riprova'), h('a.btn', { href: '#/' }, 'Torna alle schede'))));
      return;
    }
    clear(body);
    const facts = lib ? [] : [['Giorno', formatDateIT(link.date)], ['Categorie', link.categories.join(' · ')], ['Luogo', link.location]].filter(([, v]) => v);
    let total = 0;
    const shown = new Set(); // un esercizio nuovo usato due volte si mostra per intero una volta sola
    const rows = link.items.map((it, i) => {
      const item = found[i];
      if (it.marketId && !item) { return h('li.import-missing', 'Esercizio non trovato nel market: verrà saltato'); }
      const min = it.durationMin ?? (item ? item.exercise.durationMin : null);
      if (min) total += min;
      const d = it.drill !== undefined ? link.drills[it.drill] : null;
      const head = [h('strong', item ? item.exercise.name : it.name),
        item ? h('span.market-by', ' di ' + item.author) : d ? h('span.badge.agent', 'Nuovo · da provare') : h('span.market-by', ' (senza esercizio del market)'),
        min && !lib ? h('span', ` · ${min} min`) : null];
      if (!d || shown.has(it.drill)) return h('li', ...head.filter(Boolean));
      shown.add(it.drill);
      const info = [d.categories.join(' · '), d.durationMin ? d.durationMin + ' min' : '', d.space, d.materials].filter(Boolean).join(' · ');
      return h('li.import-new', ...head.filter(Boolean),
        ...[info ? h('p.hint', info) : null,
          d.drawing ? h('figure.read-drawing.import-drawing', boardImage(d.drawing, 'Disegno: ' + d.name),
            phaseCount(d.drawing) > 1 ? h('figcaption', `${phaseCount(d.drawing)} fasi: l'animazione la prepara l'app`) : null) : h('p.hint', 'Senza disegno: puoi farlo dopo nella Tactic Board.'),
          d.description ? h('p.read-text', d.description) : null,
          d.objectives ? h('p.read-text', h('strong', 'Obiettivi: '), d.objectives) : null,
          d.basedOn ? h('p.hint', 'Variante di un ', h('a', { href: '#/market/' + encodeURIComponent(d.basedOn) }, 'esercizio del market')) : null].filter(Boolean));
    });
    const anyNew = link.items.some((it) => it.drill !== undefined);
    // (append del DOM scriverebbe "null": si tolgono le parti vuote)
    body.append(...[facts.length ? h('dl.read-facts', facts.map(([k, v]) => h('div', h('dt', k), h('dd', v)))) : null,
      h('ol.import-list', rows),
      total && !lib ? h('p', 'Durata totale: ', h('strong', total + ' min')) : null,
      link.skipped ? h('p.hint', `Il link aveva troppi esercizi: ${link.skipped} non sono stati letti.`) : null,
      link.badDrills ? h('p.hint', link.badDrills === 1 ? 'Un esercizio nuovo non si legge e viene saltato.' : `${link.badDrills} esercizi nuovi non si leggono e vengono saltati.`) : null,
      needsMarket ? h('p.hint', 'Gli esercizi del market vanno anche nella tua libreria, con il nome dell\'autore.') : null,
      anyNew ? h('p.hint', 'Gli esercizi nuovi li ha scritti l\'agente: entrano in libreria come "Da provare". Provali in campo prima di pubblicarli.') : null].filter(Boolean));
    const actions = h('div.page-actions.market-actions');
    if (already) actions.append(h('span.badge.market.big-badge', lib ? 'Già nella tua libreria' : 'Hai già creato questa seduta'), h('a.btn.primary.big', { href: viewHref(already) }, 'Apri'));
    if (found.some(Boolean) || link.items.some((it) => !it.marketId)) {
      const label = lib ? (already ? 'Aggiungilo di nuovo' : 'Aggiungi alla libreria') : already ? 'Creala di nuovo' : 'Crea la seduta';
      const create = h(already ? 'button.btn' : 'button.btn.primary.big', { type: 'button', on: { click: async () => {
        sync.renewInGesture(); // accesso a Drive scaduto: si rinnova nel tocco, prima di ogni attesa
        create.disabled = true;
        try {
          const made = new Map(); // esercizio nuovo → copia in libreria (una sola anche se usato due volte)
          const exs = [];
          for (let i = 0; i < link.items.length; i++) {
            const it = link.items[i];
            if (found[i]) { exs.push(await addToLibrary(found[i])); continue; }
            if (it.drill === undefined) { exs.push(null); continue; }
            if (!made.has(it.drill)) {
              const ex = exerciseFromDrill(link.drills[it.drill]);
              await withImages(ex);
              await repo.save(ex);
              made.set(it.drill, ex);
            }
            exs.push(made.get(it.drill));
          }
          let target;
          if (lib) {
            target = [...made.values()][0];
            toast(made.size === 1 ? `"${target.name}" è nella tua libreria.` : `${made.size} esercizi nella tua libreria.`, 'ok');
          } else {
            const prefs = (await repo.getSetting('prefs', {})) || {};
            target = sessionFromLink(link, exs, prefs.defaultModules ? { modules: sanitizeModules(prefs.defaultModules) } : {});
            await repo.save(target);
            toast('Seduta creata ✓', 'ok');
          }
          const map = { ...((await repo.getSetting(IMPORTS_KEY, {})) || {}), [link.key]: target.id };
          await repo.setSetting(IMPORTS_KEY, Object.fromEntries(Object.entries(map).slice(-30)));
          location.replace(lib && made.size > 1 ? '#/libreria' : viewHref(target)); // "indietro" non riporta alla proposta
        } catch (e) { toast(errText(e), 'error', 6000); create.disabled = false; }
      } } }, label);
      actions.append(create);
    }
    actions.append(h('a.btn', { href: lib ? '#/libreria' : '#/' }, 'Annulla'));
    body.append(actions);
  };
  await draw();
}

// ---------- pubblicazione ----------
const RULES = 'Sarà visibile a tutti gli allenatori con il tuo nome. Non inserire nomi di bambini. Pubblica solo esercizi tuoi o che puoi condividere.';

export async function publishExercise(rec, { again = false } = {}) {
  if (!marketEnabled()) return;
  const ex = (await repo.get('exercise', rec.id)) || rec;
  if (ex.marketPublished && ex.marketPublished.id && !again) {
    const v = await modal({ title: 'Già nel market', content: h('div',
      h('p', `Hai pubblicato questo esercizio nel market il ${dateIT(ex.marketPublished.at)}.`),
      h('p.hint', 'Se lo hai cambiato molto puoi pubblicarlo di nuovo: nel market comparirà come un esercizio nuovo (quello di prima resta).')),
    actions: [{ label: 'Chiudi', value: null }, { label: 'Pubblica di nuovo come nuovo', value: 'again' }, { label: 'Apri nel market', value: 'open', primary: true }] });
    if (v === 'open') location.hash = '#/market/' + encodeURIComponent(ex.marketPublished.id);
    if (v === 'again') return publishExercise(ex, { again: true });
    return;
  }
  const payload = publishPayload(ex);
  if (!payload.name) { toast('Dai un nome all\'esercizio prima di pubblicarlo.', 'error'); return; }
  if (!navigator.onLine) { toast('Sei senza connessione: pubblica quando torna la rete.', 'error'); return; }
  // Copia presa dal market: se non è stata modificata non si ripubblica; se è modificata diventa una variante
  let basedOn = null;
  if (ex.market && ex.market.id) {
    let original = null;
    if (!ex.market.key) { try { original = await market().get(ex.market.id); } catch { original = null; } }
    const by = String(ex.market.author || 'un altro allenatore').slice(0, 80);
    const title = String(ex.market.name || (original && original.exercise.name) || payload.name).slice(0, 120);
    if (isUnchangedCopy(ex, original)) {
      const v = await modal({ title: 'È già nel market', content: h('div',
        h('p', `Questo esercizio l'hai preso dal market: è «${title}» di ${by}.`),
        h('p.hint', 'Se lo modifichi (regole, disegno, varianti…) potrai pubblicarlo come tua variante, con il riferimento all\'originale.')),
      actions: [{ label: 'Chiudi', value: null }, { label: 'Apri nel market', value: 'open', primary: true }] });
      if (v === 'open') location.hash = '#/market/' + encodeURIComponent(ex.market.id);
      return;
    }
    const v = await modal({ title: 'Pubblica come variante', content: h('div',
      h('p', `Hai modificato «${title}» di ${by}.`),
      h('p.hint', `Nel market comparirà come tua variante, con la scritta «Variante di «${title}» di ${by}».`)),
    actions: [{ label: 'Annulla', value: null }, { label: 'Continua', value: 'ok', primary: true }] });
    if (v !== 'ok') return;
    basedOn = ex.market.id;
  }
  const thumb = drawingSrc(ex.drawing);
  const preview = h('div.publish-preview',
    thumb ? h('img.ex-thumb', { src: thumb, alt: 'Disegno ' + payload.name }) : h('div.ex-thumb.none', 'Nessun disegno'),
    h('div', h('strong', payload.name),
      h('p.hint', [payload.categories.join(' '), payload.durationMin ? payload.durationMin + ' min' : ''].filter(Boolean).join(' · ') || 'Nessuna categoria'),
      payload.description ? h('p.publish-desc', cleanText(payload.description, 200)) : null));
  // "Pubblica": l'accesso a Google (se scaduto) parte subito, ancora dentro il tocco sul pulsante
  const tokenP = await modal({ title: 'Pubblica nel market', content: h('div', preview, h('p.publish-rules', RULES)),
    actions: [{ label: 'Annulla', value: null }, { label: 'Pubblica', primary: true, value: () => sync.marketTokenInGesture().catch((e) => ({ error: e })) }] });
  if (!tokenP) return;
  toast('Pubblico nel market…', 'info');
  try {
    const token = await tokenP;
    if (!token || token.error) throw (token && token.error) || new MarketError('accesso-mancante');
    let listThumb = null;
    if (payload.drawing) {
      try { listThumb = await (await import('../board/editor.js')).boardListThumb(payload.drawing); } catch { listThumb = null; }
    }
    const { id } = await market().publish({ token, exercise: payload, listThumb, basedOn });
    const cur = await repo.get('exercise', ex.id);
    if (cur) { cur.marketPublished = { id, at: new Date().toISOString() }; await repo.save(cur); }
    toast('Pubblicato nel market ✓ Ora lo vedono tutti gli allenatori.', 'ok', 5000);
    return id;
  } catch (e) {
    toast(errText(e), 'error', 7000);
    return null;
  }
}

// Voce del menu ⋯ di un esercizio della propria libreria
export function publishMenuItem(rec) {
  if (!marketEnabled() || rec.kind !== 'exercise') return null;
  return h('button.btn', { type: 'button', on: { click: () => publishExercise(rec) } },
    rec.marketPublished && rec.marketPublished.id ? '🌍 Pubblicato nel market' : '🌍 Pubblica nel market');
}

// Impostazioni › Avanzate: il gestore accede al market (nome ed email) per vedere "Elimina dal market"
export function marketAdminButton() {
  if (!marketEnabled() || !sync.state.configured) return null;
  sync.preloadMarketAccess();
  const b = h('button.btn', { type: 'button', on: { click: () => {
    const p = sync.marketTokenInGesture(); // subito, dentro il tocco
    b.disabled = true;
    p.then(async (token) => {
      const me = await market().me({ token });
      meCache = { token, me };
      toast(me.isAdmin ? 'Sei il gestore del market: negli esercizi del market trovi "Elimina dal market".' : 'Questo account non gestisce il market.', me.isAdmin ? 'ok' : 'info', 6000);
    }).catch((e) => toast(errText(e), 'error', 6000)).finally(() => { b.disabled = false; });
  } } }, 'Accedi come gestore del market');
  return h('div.adv-group', h('h3', 'Market degli esercizi'), h('p.hint', 'Solo per chi gestisce il market: permette di eliminare gli esercizi pubblicati.'), b);
}
