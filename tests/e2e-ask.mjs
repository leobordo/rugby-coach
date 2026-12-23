// E2E "Com'è andata?" e "Chiedi a Muse" su un telefono da 360 px (senza Google):
// invito in elenco → voto messo, cambiato e tolto → "Da provare" confermato dal 👍 → richiesta con i voti, corretta e copiata.
// Uso: node tests/e2e-ask.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { chromium } = await import('playwright-core');
const SHOTS = path.join(ROOT, 'out', 'screens');
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = Number(process.env.PORT || 8097);
const BASE = `http://localhost:${PORT}/`;
const CHROME = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: path.join(ROOT, 'app'), stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const errors = [];
let ok = false;
try {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'it-IT', serviceWorkers: 'block' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await ctx.route('https://muse.ai/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'Muse' }));
  await ctx.route('https://accounts.google.com/**', (r) => r.abort());
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const go = async (hash) => { await p.goto('about:blank'); await p.goto(BASE + hash); await p.waitForFunction(() => window.__rcReady === true); };
  const noOverflow = async (where) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), where + ': la pagina scorre di lato');
  const bigEnough = async (sel) => { for (const b of await p.locator(sel).all()) { const r = await b.boundingBox(); if (!r) continue; assert.ok(r.height >= 44 && r.width >= 44, sel + ' troppo piccolo'); } };
  const stored = (kind, id) => p.evaluate(async ([k, i]) => (await import('./js/repo.js')).get(k, i), [kind, id]);

  await go('#/impostazioni');
  const ids = await p.evaluate(async () => {
    const repo = await import('./js/repo.js'); const m = await import('./js/model.js');
    await repo.setSetting('meta', { ...((await repo.getSetting('meta', {})) || {}), onboarded: true });
    const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return m.todayISO(d); };
    const ex = m.newExercise({ name: 'Porta stretta', agent: { toTry: true, basedOn: null } }); await repo.save(ex);
    const mk = async (n, names) => {
      const s = m.newSession({ date: day(n), categories: ['U12'], planItems: names.map((name) => m.newPlanItem({ name, durationMin: 15 })) });
      s.planItems[0].toObserve = 'Guardare Tommasino'; if (n === -1) s.planItems[1].exerciseId = ex.id;
      await repo.save(s); return s.id;
    };
    await repo.save(m.newPlan({ category: 'U12', didacticGoals: 'Sostegno vicino' }));
    return { ex: ex.id, last: await mk(-1, ['Due contro uno', 'Porta stretta', 'Partita a tema']), old: await mk(-20, ['Rubabandiera']), next: await mk(3, ['Futuro']) };
  });

  await go('#/');
  assert.equal(await p.locator('.rate-link').count(), 1, 'un solo invito');
  await noOverflow('elenco'); await bigEnough('.rate-link, .ask-link');
  await p.screenshot({ path: path.join(SHOTS, '90-telefono-invito-voto.png') });
  await p.locator('.rate-link').click();
  await p.waitForURL(new RegExp('#/seduta/' + ids.last));
  await p.locator('.rate-row').first().waitFor(); // l'indirizzo cambia prima che la pagina sia disegnata
  assert.equal(await p.locator('.rate-row').count(), 3);
  await noOverflow('voti'); await bigEnough('.rate-btn');
  const row = (i) => p.locator('.rate-row').nth(i);
  const vote = async (i, name, value) => {
    await row(i).getByRole('button', { name }).click();
    await p.waitForFunction(async ([id, k, v]) => ((await (await import('./js/repo.js')).get('session', id)).planItems[k].rating || null) === v, [ids.last, i, value]);
  };
  await vote(0, 'Bene', 'good');
  await vote(0, 'Non ha funzionato', 'bad');
  await vote(2, 'Così così', 'ok');
  await vote(2, 'Così così', null);
  await vote(2, 'Così così', 'ok');
  await vote(1, 'Bene', 'good');
  await p.waitForFunction(async (id) => (await (await import('./js/repo.js')).get('exercise', id)).agent.toTry === false, ids.ex);
  assert.equal(await row(0).locator('[aria-pressed="true"]').innerText().then((t) => /Non ha funzionato/.test(t)), true);
  await row(0).scrollIntoViewIfNeeded();
  await p.screenshot({ path: path.join(SHOTS, '91-telefono-voti.png') });
  await p.reload(); await p.waitForFunction(() => window.__rcReady === true);
  await p.locator('.rate-row').first().waitFor();
  assert.equal(await p.locator('.rate-btn[aria-pressed="true"]').count(), 3, 'i voti restano');
  await go('#/seduta/' + ids.next); await p.locator('.read-card').first().waitFor();
  assert.equal(await p.locator('.rate-row').count(), 0, 'una seduta futura non si vota');

  await go('#/');
  assert.equal(await p.locator('.rate-link').count(), 0, 'votata: niente più invito');
  await p.getByRole('link', { name: 'Chiedi a Muse' }).click();
  await p.getByLabel('Tema').fill('difesa');
  await p.getByLabel('Giocatori attesi').fill('9');
  const text = p.locator('.ask-text');
  let v = await text.inputValue();
  for (const part of ['Categoria: U12', 'Tema: difesa', 'Durata: 90 minuti', 'Giocatori attesi: 9', 'Due contro uno (15 min): 👎', 'Porta stretta (15 min): 👍', 'Rubabandiera', 'Sostegno vicino']) assert.ok(v.includes(part), part);
  assert.ok(!/Tommasino|Futuro/.test(v));
  await noOverflow('chiedi a Muse'); await bigEnough('.ask-card .btn, .ask-card .input');
  await p.screenshot({ path: path.join(SHOTS, '92-telefono-chiedi-a-muse.png'), fullPage: true });
  await text.fill(v + '\nSolo mezzo campo.');
  await p.getByLabel('Tema').fill('passaggi');
  assert.ok((await text.inputValue()).endsWith('Solo mezzo campo.'), 'il testo corretto a mano non si perde');
  const [pop] = await Promise.all([p.waitForEvent('popup'), p.getByRole('button', { name: 'Copia e apri Muse' }).click()]);
  await pop.close();
  await p.getByText('Richiesta copiata').first().waitFor();
  await p.bringToFront();
  assert.ok((await p.evaluate(() => navigator.clipboard.readText())).endsWith('Solo mezzo campo.'));
  await p.getByRole('button', { name: 'Riscrivi dai campi' }).click();
  v = await text.inputValue();
  assert.ok(v.includes('Tema: passaggi') && !v.includes('mezzo campo'));
  ok = true;
} finally {
  await browser.close(); server.kill();
  console.log('Errori in console:', errors.length ? errors : 'nessuno');
}
if (!ok || errors.length) process.exit(1);
console.log('E2E voti e "Chiedi a Muse" OK');
