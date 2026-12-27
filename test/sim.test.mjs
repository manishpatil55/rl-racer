import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as F from '../src/f1.js';
import * as S from '../src/sim.js';
const data = JSON.parse(readFileSync(new URL('../data/suzuka.json', import.meta.url))), real = F.makeCircuit(data), TOPS = [27, 37, 47, 57, 66, 75, 84, 93];
// A wide, flat, dead straight road for measuring the car on its own.
const flat = (() => { const n = 4000, z = new Array(n).fill(0); return { n, ds: 5, length: 20000, x: z.map((_, i) => i * 5), y: z, z, k: z, up: z, h: z, left: z.map(() => 900), right: z.map(() => 900), drs: z, car: real.car }; })();
const cap = v => F.G + real.car.cL * v * v;
const hold = (v, steer, secs = 1.6) => { // steady turn at constant speed; returns sideways g / what the agent's car can do
  const q = S.newSim(flat, 3000, 0, v); let best = 0;
  for (let i = 0; i < secs * 60; i++) { S.stepSim(flat, q, { steer: steer * Math.min(1, i / 20), gas: Math.max(0, Math.min(1, 0.3 + (v - q.v) * 0.4)), brake: 0 }, S.HELP.normal, TOPS); if (i > secs * 36) best += q.v * q.yaw / (secs * 24); }
  return { share: best / (real.car.mu * cap(q.v)), q };
};

test('cornering limit matches the car the agent drives', () => {
  for (const v of [25, 45, 65, 80]) { const { share } = hold(v, 1); assert.ok(share > 0.93 && share < 1.03, `${v} m/s: ${share.toFixed(3)}`); }
});
test('steering is proportional: half the key gives about half the turn', () => {
  for (const v of [30, 60, 85]) { const { share } = hold(v, 0.5); assert.ok(share > 0.42 && share < 0.58, `${v} m/s: ${share.toFixed(3)}`); }
});
test('braking and acceleration match the car the agent drives', () => {
  const q = S.newSim(flat, 3000, 0, 85), t = F.newF1(0, 0, 85); let a = 0, b = 0;
  while (q.v > 25) { S.stepSim(flat, q, { steer: 0, gas: 0, brake: 1 }, S.HELP.normal, TOPS); a++; }
  while (t.v > 25) { F.stepF1(flat, t, 0, -1); b++; }
  assert.ok(Math.abs(a / b - 1) < 0.08, `brakes: ${a / 60}s against ${b / 60}s`);
  const p = S.newSim(flat, 100, 0, 15), u = F.newF1(0, 0, 15); let c = 0, d = 0;
  while (p.v < 80 && c < 1500) { S.stepSim(flat, p, { steer: 0, gas: 1, brake: 0 }, S.HELP.normal, TOPS); c++; }
  while (u.v < 80 && d < 1500) { F.stepF1(flat, u, 0, 1); d++; }
  assert.ok(Math.abs(c / d - 1) < 0.08, `pull: ${c / 60}s against ${d / 60}s`);
});
test('without help the brakes lock and the throttle spins the wheels', () => {
  const q = S.newSim(flat, 3000, 0, 30); for (let i = 0; i < 25; i++) S.stepSim(flat, q, { steer: 0, gas: 0, brake: 1 }, S.HELP.pro, TOPS); assert.ok(q.spin[0] < 1, `front wheels turning at ${q.spin[0]}`);
  const p = S.newSim(flat, 3000, 0, 12); for (let i = 0; i < 20; i++) S.stepSim(flat, p, { steer: 0, gas: 1, brake: 0 }, S.HELP.pro, TOPS); assert.ok(p.slide[2] > 1.5, `rear slip ${p.slide[2]}`);
});
test('letting go of the steering settles the car', () => {
  for (const v of [30, 60, 88]) { const { q } = hold(v, 1, 1); for (let i = 0; i < 45; i++) S.stepSim(flat, q, { steer: 0, gas: 0.3, brake: 0 }, S.HELP.normal, TOPS); assert.ok(Math.abs(q.yaw) < 0.03 && Math.abs(q.vy) < 0.8, `${v}: yaw ${q.yaw} slip ${q.vy}`); }
});
test('nothing blows up, whatever the driver does', () => {
  const rnd = (s => () => (s = s * 16807 % 2147483647) / 2147483647)(5);
  for (const help of Object.values(S.HELP)) { const q = S.newSim(real, 500, 0, 60); let i = { steer: 0, gas: 1, brake: 0 };
    for (let f = 0; f < 60 * 60; f++) { if (f % 20 === 0) i = { steer: rnd() * 2 - 1, gas: rnd(), brake: rnd() < 0.3 ? rnd() : 0 }; S.stepSim(real, q, i, help, TOPS); for (const k of ['x', 'y', 'vx', 'vy', 'yaw', 's', 'n']) assert.ok(Number.isFinite(q[k]), k + ' at frame ' + f); assert.ok(q.v < 110 && Math.abs(q.yaw) < 12, `v ${q.v} yaw ${q.yaw}`); assert.ok(q.n < F.along(real, real.left, q.s) + S.RUNOFF && q.n > -F.along(real, real.right, q.s) - S.RUNOFF); } }
});
test('a beginner on Easy who only holds the throttle gets round', () => {
  const N = data.best, V = data.bestV; // the fastest line the road allows, from tools/circuit.mjs
  const coach = S.makeCoach(real, N, V), q = S.newSim(real, 10, N[2], 60); let t = 0, off = 0, hits = 0;
  while (q.s < real.length && t < 60 * 200) { const b = coach.brake(q); S.stepSim(real, q, { steer: coach.steer(q), gas: b > 0 ? 0 : 1, brake: b }, S.HELP.easy, TOPS); t++; if (q.off) off++; if (q.hit) hits++; }
  console.log(`    hands-off lap ${(t / 60).toFixed(1)} s, ${(off / 60).toFixed(1)} s past the line, ${hits} wall hits`);
  assert.ok(t < 60 * 110, 'too slow or never finished, reached ' + q.s.toFixed(0)); assert.equal(hits, 0);
});
test('wear and tear is felt: worn fronts push wide, tired cars are slower, hot brakes stop later', () => {
  const turn = life => { const q = S.newSim(flat, 3000, 0, 60); let g = 0; for (let i = 0; i < 100; i++) { S.stepSim(flat, q, { steer: Math.min(1, i / 20), gas: 0.5, brake: 0 }, S.HELP.normal, TOPS, 1 / 60, life); if (i > 60) g += q.v * q.yaw; } return g; };
  const ok = S.PERFECT; assert.ok(turn({ ...ok, gripF: 0.8 }) < turn(ok) * 0.88); assert.ok(turn({ ...ok, gripF: 0.6, gripR: 0.6 }) < turn(ok) * 0.72);
  const pull = life => { const q = S.newSim(flat, 100, 0, 40); for (let i = 0; i < 300; i++) S.stepSim(flat, q, { steer: 0, gas: 1, brake: 0 }, S.HELP.normal, TOPS, 1 / 60, life); return q.v; }; assert.ok(pull({ ...ok, power: 0.8 }) < pull(ok) - 3);
  const stop = life => { const q = S.newSim(flat, 100, 0, 80); let i = 0; while (q.v > 20 && i++ < 900) S.stepSim(flat, q, { steer: 0, gas: 0, brake: 1 }, S.HELP.normal, TOPS, 1 / 60, life); return i; }; assert.ok(stop({ ...ok, brakes: 0.5 }) > stop(ok) * 1.05);
});
