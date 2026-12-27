import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shape, circuitFrom, refine, findCorners, surprise, BOARD } from '../src/sketch.js';
import { makeCircuit } from '../src/f1.js';
import { makeRng } from '../src/core.js';
import { openTrack } from '../src/tracks.js';
const car = JSON.parse(readFileSync(new URL('../data/suzuka.json', import.meta.url))).car, ring = (f, n = 90) => Array.from({ length: n }, (_, i) => f(i / n * 2 * Math.PI));
const bean = ring(a => [880 + 700 * Math.cos(a) * (1 + 0.25 * Math.cos(3 * a)) / 1.25, 550 + 420 * Math.sin(a)]), eight = ring(a => [880 + 760 * Math.sin(a), 550 + 430 * Math.sin(2 * a)], 140);

test('a drawn loop becomes a road an F1 car can get round', () => {
  const s = shape(bean); assert.ok(s.ok, s.reason); const d = circuitFrom(s, car), c = makeCircuit(d); const most = Math.max(...c.k.map(Math.abs));
  assert.ok(most < 1 / 17, `tightest corner ${(1 / most).toFixed(1)} m`); let rough = 0; for (let i = 1; i < c.n; i++) rough = Math.max(rough, Math.abs(c.k[i] - c.k[i - 1])); assert.ok(rough < 0.012, 'the bends change smoothly ' + rough);
  assert.ok(d.ideal > 20 && d.ideal < 150); assert.ok(d.best.every((v, i) => v <= d.left[i] + 1e-6 && v >= -d.right[i] - 1e-6)); assert.ok(findCorners(c).length >= 3); let turn = 0; for (const k of c.k) turn += k * c.ds; assert.ok(Math.abs(Math.abs(turn) - 2 * Math.PI) < 0.05, 'it closes');
});
test('a drawn track opens like a real one, with the perfect lap to chase', () => { const d = circuitFrom(shape(bean), car), t = openTrack('mine', d, null); assert.equal(t.holder.time, d.ideal); assert.ok(Math.abs(t.real.timeAt(t.c.length) - d.ideal) < 1e-6); assert.ok(Math.abs(t.real.at(0).s) < 0.5); assert.equal(t.brain, null); assert.equal(t.rivals.length, 0); });
test('searching longer only makes the perfect lap quicker', () => { const d = circuitFrom(shape(bean), car), was = d.ideal; refine(d, 1); assert.ok(d.ideal < was && d.ideal > was * 0.9); });
test('a figure of eight gets one bridge', () => { const s = shape(eight); assert.ok(s.ok, s.reason); assert.ok(s.bridge && Math.max(...s.z) > 7 && Math.min(...s.z) === 0); });
test('a bad drawing is refused with a reason', () => {
  assert.match(shape([[0, 0], [50, 0], [50, 50], [0, 50]]).reason, /too short/); assert.match(shape(ring(a => [880 + 780 * Math.cos(a), 550 + 18 * Math.sin(a)])).reason, /close together|crumpled|short/); assert.match(shape(ring(a => [880 + 760 * Math.sin(2 * a), 550 + 480 * Math.sin(3 * a)], 260)).reason, /more than once/);
  for (const junk of [null, [], [[1, 2]], [[NaN, 1], [2, 3], [4, 5], [6, 7]]]) assert.equal(shape(junk).ok, false);
});
test('made-up tracks always work', () => { const rnd = makeRng(5); for (let i = 0; i < 12; i++) { const s = shape(surprise(rnd)); assert.ok(s.ok); assert.ok(Math.min(...s.x) > 0 && Math.max(...s.x) < BOARD.w && Math.min(...s.y) > 0 && Math.max(...s.y) < BOARD.h); } });
