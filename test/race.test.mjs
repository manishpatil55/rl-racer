import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as F from '../src/f1.js';
import * as Z from '../src/sim.js';
import * as L from '../src/life.js';
import * as R from '../src/race.js';
const d = JSON.parse(readFileSync(new URL('../data/suzuka.json', import.meta.url))), c = F.makeCircuit(d), line = Float32Array.from(d.best), speeds = Float32Array.from(d.bestV), coach = Z.makeCoach(c, line, speeds), tops = R.gearing(Math.max(...speeds));
const random = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647;
/** A stand-in that only holds the throttle, so these tests do not depend on a trained brain. */
const plain = () => [0, 0.3];
const make = (wx, laps, seed, extra = {}) => { const rnd = random(seed), day = L.makeDay(wx, rnd); return R.makeRace({ c, brain: plain, line, coach, day, laps, field: [], me: { name: 'You', tyre: 'medium' }, tops, rnd, ...extra }); };
const run = (race, secs, input = { steer: 0, gas: 1, brake: 0 }, each = () => {}) => { for (let i = 0; i < secs * 60 && !race.over; i++) { race.step(input, 'easy'); each(race, i); } return race; };

test('lights out, two laps, a finish: every lap is timed and the order is settled', () => {
  const race = run(make('clear', 2, 5), 400), k = race.me; assert.ok(race.over && k.done); assert.equal(k.laps.length, 2); assert.ok(k.laps.every(t => t > 85 && t < 130), k.laps.join()); assert.equal(k.place, 1); console.log(`    laps ${k.laps.map(t => t.toFixed(1)).join(', ')} s, strikes ${k.strikes}`);
});
test('a pit stop costs about as much as a real one and fits fresh tyres', () => {
  const go = box => { const race = make('clear', 3, 9); let done = false; run(race, 600, undefined, r => { if (box && !done && r.me.lap === 1 && r.me.p.s > 3000) { r.me.box = true; r.me.want = 'hard'; done = true; } }); return race.me; };
  const a = go(false), b = go(true); assert.equal(b.stops, 1); assert.equal(b.life.tyre, 'hard'); const cost = b.time - b.penalty - a.time + a.penalty; console.log(`    stop costs ${cost.toFixed(1)} s`); assert.ok(cost > 14 && cost < 32, `${cost}`);
});
test('rewinding puts everything back exactly', () => {
  const race = run(make('clear', 2, 3), 30), text = race.save(), s = race.me.p.s, heat = race.me.life.front.core; run(race, 6); assert.ok(race.me.p.s > s + 50); race.load(text); assert.equal(race.me.p.s, s); assert.equal(race.me.life.front.core, heat); assert.equal(race.save(), text);
});
test('nobody is let off: tyres wear, fuel burns and heat builds for the trained cars too', () => {
  const race = make('clear', 1, 7, { field: R.FIELD }); run(race, 25); for (const k of race.cars.filter(q => !q.me)) { assert.ok(k.life.fuel < 9.7, k.name); assert.ok(k.eye > 0); }
});
test('on Easy, holding the throttle is enough to get round every circuit cleanly', () => {
  for (const t of ['suzuka', 'monza', 'spa', 'silverstone', 'interlagos']) { const q = JSON.parse(readFileSync(new URL(`../data/${t}.json`, import.meta.url))), cc = F.makeCircuit(q), co = Z.makeCoach(cc, q.best, q.bestV), rnd = random(5), a = -200;
    const race = R.makeRace({ c: cc, brain: plain, line: q.best, coach: co, day: L.makeDay('clear', rnd), kind: 'solo', laps: 1, field: [], me: { name: 'You', tyre: 'soft' }, tops: R.gearing(Math.max(...q.bestV)), rnd, start: { s: a, n: F.along(cc, co.lineN, a), v: Math.min(F.along(cc, q.bestV, a) * 0.98, F.along(cc, co.safe, a) * 1.03) } });
    run(race, 200); assert.equal(race.me.strikes, 0, t); assert.equal(race.me.laps.length, 1, t); console.log(`    ${t} ${race.me.laps[0].toFixed(1)} s`); }
});
