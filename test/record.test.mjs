import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeCircuit } from '../src/f1.js';
import { makeRng } from '../src/core.js';
import { LiveLearner, crashCost } from '../src/live.js';
import { Recorder, Ring, Series, zonesOf, zoneAt, causeOf, trendOf, smooth, steady, percentile, CASES, K } from '../src/record.js';
import { shape, circuitFrom, surprise, findCorners } from '../src/sketch.js';
import { clockText, signed, spell, ruling } from '../src/words.js';
const suzuka = JSON.parse(readFileSync(new URL('../data/suzuka.json', import.meta.url))), drawn = circuitFrom(shape(surprise(makeRng(3))), suzuka.car), c = makeCircuit(drawn), corners = findCorners(c);
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`), rounds = (l, n) => { const out = []; for (let i = 0; i < n; i++) { while (!l.collect(8)); out.push(l.improve()); } return out; };

test('times and spans read the way people write them', () => { assert.equal(clockText(86.983), '1:26.983'); assert.equal(clockText(9.5), '0:09.500'); assert.equal(signed(-0.5, 1), '-0.5'); assert.equal(spell(42), '42 s'); assert.equal(spell(185), '3 min 05 s'); assert.equal(spell(5400), '1.5 hours'); });
test('a crash it saw coming is blamed on the choices before, not praised', () => { assert.match(ruling({ worth: 80, better: -30 }), /expected 80 more points and ended up 30 short of that, so it does this less/); assert.match(ruling({ worth: 80, better: 5 }), /above that, so it does this more/); assert.match(ruling({ worth: -36, better: 18 }, true), /expected to lose 36 points and ended up 18 better than that\. The blame goes to the red choices/); assert.match(ruling({ worth: -36, better: -4 }, true), /worse than that, so it does this less/); assert.match(ruling({ worth: 1, better: 2 }), /1 more point and/); });
test('averages: the judging one looks back only, the drawing one runs through the middle', () => {
  const line = Array.from({ length: 60 }, (_, i) => i); near(steady(line, 4)[30], 30, 1e-6); assert.ok(smooth(line, 4)[30] < 27, 'a trailing average lags a rising line'); const gap = [NaN, NaN, 5, NaN, 7]; assert.ok(Number.isNaN(steady(gap, 1)[0])); assert.ok(steady(gap, 1)[3] > 5 && steady(gap, 1)[3] < 7); near(percentile([1, 2, 3, 4], 0.5), 2.5);
});
test('a ring keeps the newest values, and comes back from a save', () => { const r = new Ring(4); for (const v of [1, 2, 3, 4, 5]) r.push(v); assert.equal(r.length, 4); near(r.mean(), 3.5); const k = new Ring(4); k.unpack(r.pack()); near(k.mean(), 3.5); k.push(9); assert.equal(k.length, 4); });
test('a chart never outgrows its limit, and keeps the extremes when it joins neighbours', () => {
  const s = new Series(['a'], 20); for (let i = 0; i < 500; i++) s.push(i, { a: i === 77 ? 100 : 1 }); const v = s.view(); assert.ok(v.x.length <= 21); assert.equal(Math.max(...v.a.hi), 100, 'the spike is still there'); assert.ok(Math.max(...v.a.mean) < 100); const t = new Series(['a'], 20).unpack(s.pack()); assert.deepEqual(t.view().a.mean, v.a.mean);
});
test('corners own the road around them, once each, across the start line too', () => { const z = zonesOf([{ name: 'A', s: 60 }, { name: 'B', s: 900 }], 2000); assert.equal(zoneAt(z, 2000, 60), 0); assert.equal(zoneAt(z, 2000, 1990), 0, 'the way into A starts before the line'); assert.equal(zoneAt(z, 2000, 900), 1); assert.equal(zoneAt(z, 2000, 2900), 1); assert.equal(zoneAt(z, 2000, 1500), -1); });
test('each crash gets a cause that fits what happened', () => { assert.equal(causeOf({ n: -8, v: 70, safe: 50, bend: 0.02 }), 'fast'); assert.equal(causeOf({ n: -8, v: 40, safe: 50, bend: 0.02 }), 'wide'); assert.equal(causeOf({ n: 8, v: 40, safe: 50, bend: 0.02 }), 'cut'); assert.equal(causeOf({ n: 8, v: 40, safe: 90, bend: 0 }), 'drift'); });
test('trends compare lately with before', () => { assert.equal(trendOf({}, 5), 'new'); assert.equal(trendOf({ rate: 0.01, was: 0.2, peak: 0.6 }, 40), 'fixed'); assert.equal(trendOf({ rate: 0.1, was: 0.3, peak: 0.6 }, 40), 'shrinking'); assert.equal(trendOf({ rate: 0.3, was: 0.1, peak: 0.6 }, 40), 'growing'); assert.equal(trendOf({ rate: 0.2, was: 0.2, peak: 0.6 }, 40), 'stuck'); });

test('writing everything down does not change what is learned', () => {
  const bare = new LiveLearner(c, 7), rec = new Recorder(c, corners), kept = new LiveLearner(c, 7, {}, false, rec), a = rounds(bare, 5), b = rounds(kept, 5); assert.deepEqual(Array.from(kept.brain()), Array.from(bare.brain())); assert.deepEqual(a.map(r => r.moved), b.map(r => r.moved)); assert.notDeepEqual(Array.from(new LiveLearner(c, 8).brain()), Array.from(new LiveLearner(c, 7).brain()), 'another seed is another driver');
});
test('every crash is written down with where, when, why and what the critic thought', () => {
  const events = [], rec = new Recorder(c, corners, { log: e => events.push(e) }), l = new LiveLearner(c, 5, {}, false, rec), done = rounds(l, 8), crashes = done.reduce((t, r) => t + r.crashes, 0), off = events.filter(e => e.type === 'failure');
  assert.ok(crashes > 200); assert.equal(off.length, crashes); assert.equal(rec.total.reduce((a, b) => a + b, 0), crashes); assert.equal(rec.kinds.off, crashes);
  for (const f of off) { assert.ok(f.s >= 0 && f.s < c.length && Math.abs(f.n) > 3 && f.v >= 0 && f.round >= 1 && f.round <= 8 && f.run >= 1); assert.ok(Number.isFinite(f.worth ?? f.value) && Number.isFinite(f.better ?? f.advantage), 'the critic’s guess and the ruling are there'); near(f.cost, crashCost(f.v, 10), 1e-6); }
  assert.equal(events.filter(e => e.type === 'round').length, 8);
  rec.wipe(); assert.equal(rec.mark.reduce((a, b) => a + b, 0), 0); assert.equal(rec.total.reduce((a, b) => a + b, 0), crashes, 'wiping only clears the marked map');
});
test('the points on the chart add up to the points it was paid', () => {
  const rec = new Recorder(c, corners), l = new LiveLearner(c, 5, {}, false, rec); for (let i = 0; i < 4; i++) { while (!l.collect(8)); const paid = l.rew.reduce((a, b) => a + b, 0) / rec.unit, secs = l.rew.length / 15; l.improve(); near(rec.last.practice * secs, paid, Math.abs(paid) * 1e-3 + 1); near(rec.last.metres + rec.last.flat + rec.last.fast, rec.last.practice, 1e-6); }
});
test('it keeps the choices before a crash, in order, ending at the crash', () => {
  const rec = new Recorder(c, corners), l = new LiveLearner(c, 5, {}, false, rec); rounds(l, 8); const cases = rec.groups.flatMap(g => g.cases); assert.ok(cases.length > 5); assert.ok(rec.groups.every(g => g.cases.length <= CASES));
  for (const k of cases) { assert.ok(k.steps.length >= 8 && k.steps.length <= K); assert.ok(k.steps.every((s, i, a) => !i || Math.abs(s.car.s - a[i - 1].car.s) < 12), 'one drive, no jumps'); const end = k.steps[k.steps.length - 1]; assert.ok(end.earned < 0, 'the last choice was fined'); near(end.better, end.earned - end.worth, 0.01 + Math.abs(end.worth) * 1e-4); }
});
test('groups and corners add up, and what is sent to the screen stays small', () => {
  const rec = new Recorder(c, corners), l = new LiveLearner(c, 5, {}, false, rec); rounds(l, 14); const w = rec.worst(), v = rec.view(); assert.ok(w.length && w.length <= 6); assert.ok(w.every((g, i) => !i || g.share <= w[i - 1].share + 1e-9 || w[i - 1].trend !== 'fixed')); assert.ok(w.reduce((t, g) => t + g.share, 0) <= 1.0001); assert.ok(v.corners.length === corners.length && v.corners.every(k => k.rate >= 0 && k.rate <= 1)); near(v.from.reduce((a, b) => a + b, 0), 1, 1e-6);
  const size = JSON.stringify(v, (k, a) => ArrayBuffer.isView(a) ? 'x'.repeat(a.byteLength) : a).length; assert.ok(size < 400000, `${size} bytes`);
});
test('carrying on from a save does not make the crash chart jump', () => {
  const rec = new Recorder(c, corners), few = { cars: 32 }, l = new LiveLearner(c, 5, few, false, rec); rounds(l, 40); const before = rec.last.crash, k = new Recorder(c, corners).unpack(structuredClone(rec.pack())), m = new LiveLearner(c, 5, few, false, k); m.adopt(l.pack()); m.decisions = l.decisions; m.round = l.round; rounds(m, 1); assert.ok(before < 0.98); assert.ok(Math.abs(k.last.crash - before) < 0.25, `${before} became ${k.last.crash}`); assert.ok(k.runs > rec.runs);
});
