import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as F from '../src/f1.js';
import * as L from '../src/life.js';
const d = JSON.parse(readFileSync(new URL('../data/suzuka.json', import.meta.url))), c = F.makeCircuit(d), rows = d.laps[0].rows.filter(r => r[0] >= 0 && r[0] <= d.laps[0].time);
/** One lap exactly as the real pole lap was driven, speeds and pedals from telemetry. */
function lap(l, day) { let j = 1, grip = 0, n = 0, disc = 0, engine = 0; for (let t = 0; t < d.laps[0].time; t += 1 / 30) { while (j < rows.length - 1 && rows[j][0] < t) j++; const a = rows[j - 1], b = rows[j], u = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0] || 1))), v = (a[3] + (b[3] - a[3]) * u) / 3.6, s = a[1] + (b[1] - a[1]) * u, ay = Math.max(-52, Math.min(52, v * v * F.along(c, c.k, s))), load = Math.min(1, Math.abs(ay) / (c.car.mu * (9.81 + c.car.cL * v * v)));
  L.stepDay(day, 1 / 30); L.stepLife(l, day, { v, ax: (b[3] - a[3]) / 3.6 / (b[0] - a[0] || 1), ay, slideF: Math.max(load, b[5] * 0.9), slideR: Math.max(load * 0.95, b[5] * 0.8), gas: b[4] / 100, brake: b[5], heading: F.along(c, c.h, s) }, 1 / 30); grip += l.grip; n++; disc = Math.max(disc, l.discs[0]); engine = Math.max(engine, l.engine); } return { grip: grip / n, disc, engine }; }
const steady = () => L.makeDay('clear', () => 0.5);

test('a real lap warms the tyres into their window, works the brakes and wears softs faster than hards', () => {
  const run = (kind, laps) => { const l = L.makeLife(kind, { fuel: 40, warm: 0.4 }), day = steady(), out = []; for (let i = 0; i < laps; i++) out.push(lap(l, day)); return { l, out }; };
  const { l, out } = run('medium', 5), r = out[4]; console.log(`    core ${l.front.core.toFixed(0)}/${l.rear.core.toFixed(0)} C, grip by lap ${out.map(o => o.grip.toFixed(3)).join(' ')}, discs to ${r.disc.toFixed(0)} C, engine to ${r.engine.toFixed(0)} C, wear ${l.rear.wear.toFixed(2)}, pulse ${l.pulse.toFixed(0)}`);
  assert.ok(l.front.core > 92 && l.front.core < 120); assert.ok(r.grip > 0.95 && r.grip < 1.02); assert.ok(r.disc > 600 && r.disc < 1150); assert.ok(r.engine > 100 && r.engine < 126); assert.ok(l.pulse > 130 && l.pulse < 195);
  const soft = run('soft', 9), hard = run('hard', 9); assert.ok(soft.l.rear.wear > hard.l.rear.wear * 1.7); assert.ok(soft.out[1].grip > hard.out[1].grip); assert.ok(soft.out[8].grip < soft.out[1].grip - 0.015);
});
test('rain: slicks are hopeless in the wet, inters win when damp, wets win in standing water', () => {
  const g = (k, W) => L.TYRES[k].grip * L.wetGrip(k, W); assert.ok(g('medium', 0) > g('inter', 0)); assert.ok(g('inter', .35) > g('medium', .35) && g('inter', .35) > g('wet', .35)); assert.ok(g('wet', .95) > g('inter', .95)); assert.ok(g('medium', .7) < .5);
});
test('weather: rain on the way arrives and soaks the road, and the engineer warns first', () => {
  const d = L.makeDay('changeable', () => 0.3), l = L.makeLife('medium'); const said = []; for (let i = 0; i < 260 * 30; i++) { L.stepDay(d, 1 / 30); L.stepLife(l, d, { v: 55, ax: 0, ay: 15, slideF: .5, slideR: .5, gas: .6, brake: 0, heading: 0 }, 1 / 30); const r = L.radio(l, d); if (r) said.push(r); } assert.ok(d.wet > 0.3); assert.ok(said.some(s => /expected/.test(s)) && said.some(s => /intermediates/.test(s))); assert.ok(l.grip < 0.75);
});
test('trouble: hiding in dirty air cooks the engine, a wall breaks the wing, headwind adds downforce', () => {
  const run = (dirty, kind) => { const l = L.makeLife('medium'), d = L.makeDay(kind, () => .5); for (let i = 0; i < 90 * 30; i++) L.stepLife(l, d, { v: 60, ax: 3, ay: 10, slideF: .4, slideR: .5, gas: .7, brake: 0, heading: 0, dirty }, 1 / 30); return l; };
  assert.ok(run(1, 'hot').engine > 130 && run(1, 'hot').power < run(0, 'clear').power * 0.97); assert.ok(run(0, 'clear').engine < 122);
  const l = L.makeLife('medium'); L.stepLife(l, steady(), { v: 40, ax: 0, ay: 0, slideF: 0, slideR: 0, gas: 0, brake: 0, heading: 0, hit: 15 }, 1 / 60); assert.ok(l.wing > 0.2 && l.aero < 1.1);
  const d = L.makeDay('windy', () => .5), into = L.makeLife(), away = L.makeLife(), u = { v: 60, ax: 0, ay: 0, slideF: 0, slideR: 0, gas: 1, brake: 0 }; L.stepLife(into, d, { ...u, heading: d.from }, .02); L.stepLife(away, d, { ...u, heading: d.from + Math.PI }, .02); assert.ok(into.aero > away.aero * 1.3);
});
