// Market finto per i test: stessa logica della web app (market/core.gs caricato come in Apps Script + le regole di
// market/Code.gs: list/get pubbliche, publish/delete/me con verifica dell'accesso, solo l'amministratore elimina).
// Accesso: il market accetta SOLO il token del market (permessi "openid email profile", nei Google finti dei test
// "mkt-<email>-<n>"): come userinfo, un token di Drive ("tok-<email>-<n>") viene rifiutato. "mkt-scaduto" è scaduto.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export const ADMIN_EMAIL = 'bordonileonardo@gmail.com';

export function createFakeMarket({ names = new Map(), now = () => Date.now() } = {}) {
  const src = readFileSync(new URL('../market/core.gs', import.meta.url), 'utf8');
  const M = {};
  vm.createContext(M);
  vm.runInContext(src, M);
  const catalog = [];
  const items = new Map();
  const log = [];
  let likes = [];          // [{ id, email, at }] come market/Code.gs (mipiace.json)
  const unlikeLog = [];    // "mi piace" tolti (limite giornaliero)
  const calls = [];
  const tokensSeen = [];
  let seq = 0;

  function who(token) {
    if (typeof token !== 'string' || !token) return { ok: false, error: 'accesso-mancante' };
    if (token === 'mkt-scaduto' || token === 'tok-scaduto') return { ok: false, error: 'accesso-scaduto' };
    tokensSeen.push(token);
    // un token di Drive non ha "openid email": userinfo lo rifiuta
    const m = /^mkt-(.+)-\d+$/.exec(token);
    if (!m) return { ok: false, error: 'accesso-non-valido' };
    const email = m[1].toLowerCase();
    return { ok: true, email, name: names.get(email) || email.split('@')[0] };
  }

  // { method, url, body } -> oggetto JSON della risposta
  function handle({ method, url, body }) {
    const u = new URL(url);
    if (method === 'GET') {
      const p = Object.fromEntries(u.searchParams);
      calls.push({ method, action: p.action || 'list' });
      if (p.action === 'get') {
        if (!p.id || !/^mx-[a-z0-9-]+$/.test(p.id)) return { ok: false, error: 'id-non-valido' };
        const it = items.get(p.id);
        return it ? { ok: true, v: 1, item: JSON.parse(JSON.stringify(it)), likes: M.marketLikeCounts(likes)[p.id] || 0 } : { ok: false, error: 'non-trovato' };
      }
      if (p.action === 'list' || !p.action) {
        const r = M.marketQuery(JSON.parse(JSON.stringify(catalog)), p, M.marketLikeCounts(likes));
        return { ok: true, v: 1, total: r.total, offset: r.offset, items: r.items };
      }
      return { ok: false, error: 'azione-sconosciuta' };
    }
    const raw = String(body || '');
    if (!raw || raw.length > M.MARKET_LIMITS.bodyChars) return { ok: false, error: 'richiesta-troppo-grande' };
    let b;
    try { b = JSON.parse(raw); } catch { return { ok: false, error: 'richiesta-non-valida' }; }
    calls.push({ method, action: b.action });
    const w = who(b.token);
    if (!w.ok) return w;
    const isAdmin = M.marketIsAdmin(w.email, ADMIN_EMAIL);
    if (b.action === 'me') return { ok: true, name: w.name, isAdmin };
    if (b.action === 'publish') {
      const v = M.marketValidateExercise(b.exercise, b.listThumb);
      if (!v.ok) return v;
      const t = now();
      if (M.marketRecentCount(log, w.email, t) >= M.MARKET_LIMITS.publishPerDay) return { ok: false, error: 'troppe-pubblicazioni' };
      const id = M.marketNewId(t + (seq++), Math.random());
      const at = new Date(t + seq).toISOString();
      const basedOn = M.marketBasedOn(catalog, b.basedOn);
      items.set(id, { id, v: 1, author: w.name, publishedAt: at, basedOn, exercise: v.exercise });
      catalog.push(M.marketCatalogEntry(id, v.exercise, w.name, at, v.listThumb, basedOn));
      log.push({ id, email: w.email, name: w.name, at, title: v.exercise.name });
      return { ok: true, id };
    }
    if (b.action === 'like') {
      const t = now();
      const r = M.marketApplyLike(likes, catalog, [...likes, ...unlikeLog], w.email, b.id, b.like, t);
      if (!r.ok) return { ok: false, error: r.error };
      if (r.changed) { likes = r.likesList; if (!b.like) unlikeLog.push({ email: w.email, at: new Date(t).toISOString() }); }
      return { ok: true, liked: r.liked, likes: r.likes };
    }
    if (b.action === 'myLikes') return { ok: true, ids: likes.filter((r) => r.email === w.email).map((r) => r.id) };
    if (b.action === 'delete') {
      if (!isAdmin) return { ok: false, error: 'non-autorizzato' };
      if (!b.id || !/^mx-[a-z0-9-]+$/.test(b.id)) return { ok: false, error: 'id-non-valido' };
      const before = catalog.length;
      for (let i = catalog.length - 1; i >= 0; i--) if (catalog[i].id === b.id) catalog.splice(i, 1);
      items.delete(b.id);
      likes = likes.filter((r) => r.id !== b.id);
      return { ok: true, removed: before - catalog.length };
    }
    return { ok: false, error: 'azione-sconosciuta' };
  }

  // fetch per Node (stesse regole)
  async function fetchFn(url, opts = {}) {
    const res = handle({ method: opts.method || 'GET', url, body: opts.body });
    return new Response(JSON.stringify(res), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  return { catalog, items, log, get likes() { return likes; }, calls, tokensSeen, handle, fetch: fetchFn, core: M };
}
