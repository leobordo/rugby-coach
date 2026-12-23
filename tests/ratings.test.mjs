// "Com'è andata?" e "Chiedi a Muse": voti sugli esercizi e richiesta scritta senza dati dei bambini.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { newSession, newPlanItem, newPlan, newExercise, newPlayer, newObservation, duplicateRecord, normalizeRecord, RATINGS, ratingOf, setRating, canRate, sessionToRate, mergeRatings, syncReviewRows } from '../app/js/model.js';
import { buildAskMessage, recentSessions, currentPlan, ASK_SESSIONS, AGENT_GUIDE_URL, MUSE_ACTIVATION_MESSAGE } from '../app/js/agent.js';

const TODAY = '2026-12-23';
const session = (date, names, extra = {}) => newSession({ date, categories: ['U12'], planItems: names.map((name) => newPlanItem({ name, durationMin: 15 })), ...extra });

test('voto: si mette, si cambia, si toglie; valori sconosciuti ignorati', () => {
  const p = newPlanItem({ name: 'Gioco' });
  assert.equal('rating' in p, false, 'senza voto il campo non c\'è');
  setRating(p, 'good'); assert.equal(ratingOf(p).icon, '👍');
  setRating(p, 'bad'); assert.equal(ratingOf(p).label, 'Non ha funzionato');
  setRating(p, null); assert.equal('rating' in p, false);
  setRating(p, 'boh'); assert.equal('rating' in p, false);
  assert.equal(ratingOf({ rating: '<b>' }), null);
  assert.equal(RATINGS.length, 3);
});

test('voto: resta nella scheda riletta, non nella copia', () => {
  const s = session('2026-12-22', ['A', 'B']); setRating(s.planItems[0], 'ok');
  assert.equal(normalizeRecord(JSON.parse(JSON.stringify(s))).planItems[0].rating, 'ok');
  assert.ok(duplicateRecord(s).planItems.every((p) => !('rating' in p)));
  assert.equal(s.planItems[0].rating, 'ok', 'l\'originale non cambia');
});

test('si votano solo le sedute di oggi o passate; l\'invito è per l\'ultima della settimana senza voti', () => {
  assert.equal(canRate(session(TODAY, ['A']), TODAY), true);
  assert.equal(canRate(session('2026-12-24', ['A']), TODAY), false);
  assert.equal(canRate(session('', ['A']), TODAY), false);
  const a = session('2026-12-18', ['A']); const b = session('2026-12-21', ['B']);
  const old = session('2026-12-10', ['C']); const next = session('2026-12-28', ['D']); const empty = session('2026-12-22', []);
  assert.equal(sessionToRate([a, old, next, b, empty], TODAY), b);
  setRating(b.planItems[0], 'bad');
  assert.equal(sessionToRate([a, old, next, b, empty], TODAY), a);
  assert.equal(sessionToRate([old, next, empty], TODAY), null);
});

test('due allenatori votano insieme: i voti si uniscono; se cambia altro resta il conflitto', () => {
  const base = session('2026-12-22', ['A', 'B', 'C']);
  const x = JSON.parse(JSON.stringify(base)); const y = JSON.parse(JSON.stringify(base));
  x.updatedBy = { email: 'a@x.it', name: 'Anna' }; y.updatedBy = { email: 'b@x.it', name: 'Bruno' }; y.updatedAt = '2026-12-23T10:00:00Z';
  setRating(x.planItems[0], 'good'); setRating(x.planItems[2], 'ok');
  setRating(y.planItems[1], 'bad'); setRating(y.planItems[2], 'good');
  const m = mergeRatings(y, x);
  assert.deepEqual(m.planItems.map((p) => p.rating), ['good', 'bad', 'good'], 'sullo stesso esercizio vale il più recente');
  assert.equal(x.planItems[1].rating, undefined);
  x.location = 'Campo B';
  assert.equal(mergeRatings(y, x), null);
});

test('richiesta: ultime 5 sedute della categoria, voti, id del market e obiettivi', () => {
  const ex = newExercise({ name: 'Due contro uno', market: { id: 'mx-abc123', author: 'Anna' } });
  const days = ['2026-12-01', '2026-12-03', '2026-12-08', '2026-12-10', '2026-12-15', '2026-12-17'].map((d, i) => session(d, ['Gioco ' + i]));
  days[5].planItems[0].exerciseId = ex.id; setRating(days[5].planItems[0], 'good'); setRating(days[4].planItems[0], 'bad');
  const all = [...days, session('2026-12-30', ['Futura']), session('2026-12-20', ['Altra'], { categories: ['U8'] })];
  assert.equal(recentSessions(all, 'U12', TODAY).length, ASK_SESSIONS);
  const plans = [newPlan({ category: 'U12', season: '2026/27', term: 1, didacticGoals: 'Vecchi' }), newPlan({ category: 'U12', season: '2026/27', term: 2, didacticGoals: 'Sostegno\nvicino' }), newPlan({ category: 'U8', season: '2027/28', didacticGoals: 'Riservato' })];
  assert.equal(currentPlan(plans, 'U12').term, 2);
  const t = buildAskMessage({ category: 'U12', theme: 'difesa\ne salita', minutes: 90, players: 14, sessions: all, plans, exercises: [ex], today: TODAY });
  for (const part of ['Categoria: U12', 'Tema: difesa e salita', 'Durata: 90 minuti', 'Giocatori attesi: 14', 'Gioco 5 (15 min, mx-abc123): 👍 bene', 'Gioco 4 (15 min): 👎 non ha funzionato', 'Gioco 1 (15 min): senza voto', 'Didattici: Sostegno vicino', AGENT_GUIDE_URL]) assert.ok(t.includes(part), part);
  for (const no of ['Gioco 0', 'Futura', 'Altra', 'Vecchi', 'Riservato']) assert.ok(!t.includes(no), no);
  assert.ok(t.indexOf('Gioco 5') < t.indexOf('Gioco 4'), 'dalla più recente');
});

test('richiesta: campi vuoti e nessuna seduta', () => {
  const t = buildAskMessage({ category: 'U10', today: TODAY });
  assert.ok(t.includes('Tema: chiedimelo') && t.includes('Durata: chiedimela') && t.includes('Giocatori attesi: chiedimelo'));
  assert.ok(!t.includes('ULTIME SEDUTE') && !t.includes('OBIETTIVI'));
});

test('richiesta: nessun dato di rosa, note, osservazioni, bilancio, luogo e allenatori', () => {
  const KID = 'Tommasino';
  const player = newPlayer({ name: KID });
  const s = session('2026-12-22', ['Gioco'], { location: KID, updatedBy: { name: KID, email: KID + '@x.it' }, createdBy: { name: KID } });
  Object.assign(s.planItems[0], { description: KID, toObserve: KID, objectives: KID, materialsSpace: KID, keywords: [KID] });
  s.observations = [newObservation({ name: KID, positive: KID, negative: KID, improvements: KID })];
  syncReviewRows(s);
  Object.assign(s.review.perExercise[0], { overall: KID, individual: KID });
  s.review.errorsCauses[0].note = KID; s.review.observer = KID; s.review.trainer = KID;
  const plan = newPlan({ category: 'U12', title: KID, didacticGoals: 'Sostegno', sessions: [{ id: 'x', notes: KID, blocks: [] }] });
  const t = buildAskMessage({ category: 'U12', sessions: [s], plans: [plan], exercises: [], players: 10, player, today: TODAY });
  assert.ok(t.includes('Gioco (15 min)') && t.includes('Sostegno'));
  assert.ok(!t.includes(KID));
});

test('guida e messaggio: voti, regole U14 e U16', () => {
  const guide = fs.readFileSync(new URL('../app/llms.txt', import.meta.url), 'utf8');
  assert.match(guide, /\| U14 maschile \| 13/);
  assert.match(guide, /U16 maschile[\s\S]*1,5 metri[\s\S]*chiedi all'allenatore/);
  assert.ok(guide.includes('Richiesta con le ultime sedute'));
  assert.ok(MUSE_ACTIVATION_MESSAGE.includes('LE MIE ULTIME SEDUTE'));
});
