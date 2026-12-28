// The racing school: one brain, several characters, and the rules they race by.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as F from '../src/f1.js';
import * as Z from '../src/sim.js';
import * as L from '../src/life.js';
import * as R from '../src/race.js';
import { LiveLearner, driver } from '../src/live.js';
import { School, PROFILES, PRICES, pricesOf, racer, senseRace, R_OBS, TRAITS, TERMS } from '../src/school.js';
import { Heat, League, stint, POINTS } from '../src/league.js';
import { makeSchool } from '../src/academy.js';

const d = JSON.parse(readFileSync(new URL('../data/monza.json', import.meta.url))), c = F.makeCircuit(d), solo = new LiveLearner(c, 1), random = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647; while (solo.decisions < 3e5) { solo.collect(); solo.improve(); }
const mild = { risk: 0.5, respect: 0.5, hunger: 0.5, care: 0.5 }, plain = () => [0, 0.3];
test('a character is a set of prices: bolder means cheaper crashes, politer means dearer touches', () => { const p = k => pricesOf({ ...mild, ...k }); assert.ok(p({ risk: 1 }).crash < p({ risk: 0 }).crash / 3); assert.ok(p({ respect: 1 }).touch > p({ respect: 0 }).touch); assert.ok(p({ hunger: 1 }).place > p({ hunger: 0 }).place); assert.equal(p({ care: 0 }).tyres, 0); assert.equal(pricesOf({ ...mild, risk: 0 }).crash, PRICES.risk[0]); for (const k of Object.values(PROFILES)) assert.deepEqual(Object.keys(k.traits), TRAITS); });
test('on its first day at school it drives exactly as it did alone', () => { const s = new School(c, 2).enrol(solo.pack()), a = driver(solo.brain(), 48), b = racer(s.brain(), 48), car = F.newF1(900, 1, 60), o = new Float32Array(R_OBS), one = Array.from(a(F.senseF1(c, car, new Float32Array(F.F1_OBS)))), two = Array.from(b(senseRace(c, [car, F.newF1(930, 0, 50)], 0, PROFILES.aggressive.traits, o))); one.forEach((v, i) => assert.ok(Math.abs(v - two[i]) < 1e-4)); });
test('school runs, names every reason it was paid, and changes the driver', () => { const s = new School(c, 2).enrol(solo.pack()), was = Array.from(s.brain()); let r; for (let i = 0; i < 6; i++) { s.collect(); r = s.improve().school; } assert.equal(r.terms.length, TERMS.length); assert.ok(r.terms[0] > 0 && r.terms.slice(1, 3).every(v => v <= 0) && r.terms.every(Number.isFinite)); assert.notDeepEqual(Array.from(s.brain()), was); });
test('a school that is saved carries on where it stopped', () => { let t = 0; const a = makeSchool(() => {}, () => t += 3); a.handle({ type: 'school', data: d, seed: 1, solo: solo.pack(), settings: { hidden: 48 } }); while (a.learner.round < 4) a.turn(); const k = structuredClone(a.pack()), b = makeSchool(() => {}, () => t += 3); b.handle({ type: 'school', data: d, seed: 1, from: k, settings: { hidden: 48 } }); assert.deepEqual(Array.from(b.learner.brain()), Array.from(a.learner.brain())); assert.equal(b.learner.decisions, a.learner.decisions); });
test('races count points, places and mistakes, and give the same result twice', () => {
  const s = new School(c, 2).enrol(solo.pack()), brain = racer(s.brain(), 48), go = () => { const g = new League(c, brain, PROFILES, { laps: 1, seed: 3 }); while (g.races < 4) g.work(50); return g.table(); }, a = go(); assert.deepEqual(a, go()); assert.equal(a.length, 4); const total = a.reduce((t, k) => t + k.points * k.starts, 0) / 4; assert.ok(total <= POINTS.reduce((x, y) => x + y) && total > 0, `${total}`); const q = stint(c, brain, mild, { cars: 3, laps: 1 }); assert.ok(q.pace > 70 && q.pace < 260);
  const h = new Heat(c, brain, [{ who: 'a', traits: mild }, { who: 'b', traits: mild }], { laps: 1, alone: true, seed: 1 }); for (let i = 0; i < 600; i++) h.tick(); assert.ok(h.cars.every(k => k.stat.touches === 0), 'cars pass through each other when each drives alone');
});
const grid = (wx, laps, seed) => { const line = Float32Array.from(d.best), speeds = Float32Array.from(d.bestV), rnd = random(seed), brain = racer(new School(c, 2).enrol(solo.pack()).brain(), 48), field = Object.entries(PROFILES).map(([, p], i) => ({ ...R.FIELD[i], name: p.name, tyre: wx === 'rain' ? 'wet' : 'medium', racer: brain, traits: p.traits })); return R.makeRace({ c, brain: plain, line, coach: Z.makeCoach(c, line, speeds), day: L.makeDay(wx, rnd), laps, field, me: { name: 'You', tyre: 'medium' }, tops: R.gearing(Math.max(...speeds)), rnd }); };
test('DRS stays shut on the first lap, opens after it only near another car, and never in the wet', () => {
  const race = grid('clear', 3, 5), count = r => { let open = 0, far = 0; for (const k of r.cars) if (k.p.flap === 1) { open++; if (!r.cars.some(q => { const gap = ((q.p.s - k.p.s) % c.length + c.length) % c.length; return q !== k && gap > 0 && gap < Math.max(12, k.p.v) + 3; })) far++; } return [open, far]; }, go = n => { let a = 0, b = 0; for (let i = 0; i < n * 60; i++) { race.step({ steer: 0, gas: 1, brake: 0 }, 'easy'); const [x, y] = count(race); a += x; b += y; } return [a, b]; };
  assert.equal(go(12)[0], 0, 'shut on lap one, though the pack is close together'); for (const k of race.cars) k.lap = 2; const [open, far] = go(3); assert.ok(open > 0, 'open once a lap is done'); assert.equal(far, 0); assert.ok(race.drs);
  const wet = grid('rain', 3, 5); let any = 0; for (const k of wet.cars) k.lap = 2; for (let i = 0; i < 60 * 15; i++) { wet.step({ steer: 0, gas: 1, brake: 0 }, 'easy'); any += count(wet)[0]; } assert.equal(any, 0);
});
