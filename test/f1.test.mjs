import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as F from '../src/f1.js';
const data = JSON.parse(readFileSync(new URL('../data/suzuka.json', import.meta.url)));
const c = F.makeCircuit(data);

test('the circuit is Suzuka: right length, closed, and it crosses over itself', () => {
  assert.ok(Math.abs(c.length - 5807) < 10);
  let turn = 0; for (let i = 0; i < c.n; i++) turn += c.k[i] * c.ds;
  assert.ok(Math.abs(turn) < 0.1, 'a figure of eight turns by zero overall, got ' + turn);
  assert.ok(Math.max(...c.z) - Math.min(...c.z) > 35);
});

test('coasting at the edge of physics: top speed, braking and cornering are F1-like', () => {
  const flat = { ...c, k: c.k.map(() => 0), up: c.up.map(() => 0), left: c.left.map(() => 1e9), right: c.right.map(() => 1e9), drs: c.drs.map(() => 0) };
  const car = F.newF1(0, 0, 60); for (let i = 0; i < 60 * 40; i++) F.stepF1(flat, car, 0, 1);
  assert.ok(car.v * 3.6 > 290 && car.v * 3.6 < 335, 'top speed ' + car.v * 3.6);
  const from = car.s; while (car.v > 80 / 3.6) F.stepF1(flat, car, 0, -1);
  assert.ok(car.s - from > 70 && car.s - from < 150, 'braking distance ' + (car.s - from));
  const bend = F.newF1(0, 0, 80); for (let i = 0; i < 30; i++) F.stepF1(flat, bend, 1, 0.5);
  const g = bend.v ** 2 * bend.k / F.G; assert.ok(g > 4 && g < 9, 'cornering ' + g);
});

test('full steering plus full brakes cannot exceed the grip available', () => {
  const car = F.newF1(1500, 0, 75);
  for (let i = 0; i < 40; i++) { F.stepF1(c, car, 1, -1); assert.ok(car.load <= 1); const cap = c.car.mu * (F.G + c.car.cL * 85 ** 2); assert.ok(car.v ** 2 * Math.abs(car.k) <= cap); }
});

test('track limits: the middle of the car may not cross the white line', () => {
  const car = F.newF1(200, 0, 60); let i = 0;
  while (!car.off && i++ < 600) F.stepF1(c, car, 0.6, 0);
  assert.ok(car.off && car.n > 5);
});

test('the reference laps match their official times and cover one lap', () => {
  for (const [d, time] of [[1, 86.983], [4, 86.995], [81, 87.027]]) {
    const lap = data.laps.find(l => l.driver === d), rows = lap.rows.filter(r => r[0] >= 0 && r[0] <= lap.time);
    assert.equal(lap.time, time);
    assert.ok(Math.abs(lap.sectors.reduce((a, b) => a + b) - time) < 0.0015);
    assert.ok(Math.abs(rows.at(-1)[1] - c.length) < 60);
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i][1] > rows[i - 1][1], 'never goes backwards');
  }
});

test('a flying lap is timed line to line, the same with and without recording', () => {
  // A stand-in driver that follows the middle of the road at a steady 17 m/s.
  const drive = o => {
    const bend = o[9] * Math.abs(o[9]) / 20, angle = o[3] / 5, right = (o[1] - o[2]) * 5;
    return [(bend - 0.12 * angle + 0.004 * right) / 0.085, o[0] * 90 < 17 ? 0.6 : -0.1];
  };
  const plain = F.flyingLap(c, drive), kept = F.flyingLap(c, drive, true);
  assert.ok(Math.abs(plain.time - c.length / 17) < 12, `lap ${plain.time}, stopped at ${plain.dist}`);
  assert.equal(plain.time, kept.time);
  assert.ok(kept.rows.length > plain.time * 60);
});
test('the road the cars drive runs through the map, on every circuit', () => {
  for (const t of ['suzuka', 'monza', 'spa', 'silverstone', 'interlagos']) { const c = F.makeCircuit(JSON.parse(readFileSync(new URL(`../data/${t}.json`, import.meta.url)))), X = [0], Y = [0]; let x = 0, y = 0, h = 0, worst = 0;
    for (let i = 0; i < c.n * 50; i++) { const s = i * c.ds / 50, k = F.along(c, c.k, s + c.ds / 100), g = h + k * c.ds / 100; x += Math.cos(g) * c.ds / 50; y += Math.sin(g) * c.ds / 50; h += k * c.ds / 50; if ((i + 1) % 50 === 0) { X.push(x); Y.push(y); } }
    for (let i = 0; i + 20 < c.n; i += 4) worst = Math.max(worst, Math.abs(Math.hypot(X[i + 20] - X[i], Y[i + 20] - Y[i]) - Math.hypot(c.x[i + 20] - c.x[i], c.y[i + 20] - c.y[i]))); assert.ok(worst < 0.15, `${t}: ${(worst * 100).toFixed(1)} cm apart over 100 m`); }
});
