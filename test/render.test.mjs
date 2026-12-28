// The parts of the picture that can be checked without a screen: keeping frames on time, and measuring them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Governor, LEVELS } from '../src/render.js';
import { Times, Pacer } from '../src/meter.js';

const run = (g, ms, n, goal = 16.7) => { let changed = 0; for (let i = 0; i < n; i++) if (g.look(ms, goal)) changed++; return changed; };

test('late frames shrink the picture within half a second', () => { const g = new Governor(); assert.equal(run(g, 33, 30), 1); assert.ok(g.scale < 1); });
test('a single hiccup changes nothing', () => { const g = new Governor(); run(g, 16.7, 100); g.look(90, 16.7); run(g, 16.7, 100); assert.equal(g.scale, 1); });
test('the picture grows back only after a long clean run', () => { const g = new Governor(); run(g, 33, 30); assert.equal(run(g, 16.7, 500), 0); assert.equal(run(g, 16.7, 300), 1); assert.equal(g.scale, 1); });
test('if growing made frames late, it waits twice as long to try again', () => { const g = new Governor(); run(g, 33, 30); run(g, 16.7, 640); assert.equal(g.scale, 1); const was = g.wait; run(g, 33, 60); assert.ok(g.scale < 1); assert.equal(g.wait, was * 2); });
test('it says so when even the smallest picture is too slow', () => { const g = new Governor(); run(g, 40, 400); assert.ok(g.sunk > 1); assert.equal(g.scale, 0.55); });
test('waking up from sleep is not a slow frame', () => { const g = new Governor(); for (let i = 0; i < 60; i++) g.look(1000, 16.7); assert.equal(g.scale, 1); });
test('lighter settings never draw more than heavier ones', () => { const [a, b, c] = ['performance', 'balanced', 'cinematic'].map(k => LEVELS[k]); for (const k of ['px', 'blur', 'shafts', 'fringe', 'shadow', 'grass']) assert.ok(a[k] <= b[k] && b[k] <= c[k], k); });

test('frame times: rate, middle and slowest', () => { const t = new Times(100); for (let i = 0; i < 300; i++) t.add(i % 50 === 0 ? 50 : 10); const q = t.read(); assert.equal(q.mid, 10); assert.equal(q.slow, 50); assert.ok(Math.abs(q.fps - 1000 / 10.8) < 0.5); assert.ok(Math.abs(q.late - 0.02) < 1e-6); });
test('a 120 Hz screen held to 60 draws every other frame, evenly', () => { const p = new Pacer(), drawn = []; for (let i = 0; i < 240; i++) { const t = 1000 + i * 1000 / 120; if (p.ready(t, 60)) drawn.push(t); } assert.ok(Math.abs(drawn.length - 120) <= 1); for (let i = 1; i < drawn.length; i++) assert.ok(Math.abs(drawn[i] - drawn[i - 1] - 1000 / 60) < 1); });
test('no limit means every frame, and a pause is not paid back in a burst', () => { const p = new Pacer(); assert.ok(p.ready(5, 0)); p.ready(1000, 60); assert.ok(p.ready(9000, 60)); assert.ok(!p.ready(9004, 60)); });
