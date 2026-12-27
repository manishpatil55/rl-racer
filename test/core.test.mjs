import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/core.js';

const oval = (rx = 450, ry = 250) => Array.from({ length: 80 }, (_, i) => {
  const a = i / 80 * Math.PI * 2;
  return [600 + Math.cos(a) * rx, 375 + Math.sin(a) * ry];
});
const road = pts => { const r = C.makeTrack(pts); assert.ok(r.ok, r.reason); return r.track; };

test('a drawn loop becomes an evenly spaced road', () => {
  const t = road(oval());
  assert.ok(t.length > 1800 && t.length < 2400, String(t.length));
  for (let i = 0; i < t.n; i++) {
    const j = (i + 1) % t.n;
    assert.ok(Math.abs(Math.hypot(t.x[j] - t.x[i], t.y[j] - t.y[i]) - t.ds) < t.ds * 0.15);
  }
});

test('dots, scribbles and junk are refused with a reason', () => {
  for (const bad of [[], [[5, 5]], [[500, 300], [510, 300], [505, 310]], [[NaN, 1], [2, 3], [4, 5]], null]) {
    const r = C.makeTrack(bad);
    assert.equal(r.ok, false);
    assert.ok(r.reason.length > 20);
  }
});

test('a road running alongside itself is refused, a crossing is allowed', () => {
  const squashed = [[100, 340], [600, 340], [1100, 340], [1100, 400], [600, 400], [100, 400]];
  assert.equal(C.makeTrack(C.roundOff(squashed)).ok, false);
  assert.ok(C.makeTrack(C.roundOff(C.ROADS['Figure eight'])).ok);
});

test('every ready-made and random road is drivable', () => {
  for (const [name, pts] of Object.entries(C.ROADS)) {
    const r = C.makeTrack(C.roundOff(pts));
    assert.ok(r.ok, name + ': ' + r.reason);
    const worst = Math.max(...r.track.k.map(Math.abs));
    assert.ok(1 / worst > C.HALF_ROAD * 1.2, name + ' has a corner tighter than the road');
  }
  const rng = C.makeRng(3);
  for (let i = 0; i < 20; i++) assert.ok(C.surpriseRoad(rng).length > 1500);
});

// A simple hand-written driver, used only to exercise the world.
function drive(t, car, seconds, pace = 150) {
  for (let i = 0; i < seconds / C.PHYS_DT && !car.crashed; i++) {
    const a = (car.at + 5) % t.n;
    let e = Math.atan2(t.y[a] - car.y, t.x[a] - car.x) - car.h;
    e = Math.atan2(Math.sin(e), Math.cos(e));
    C.stepCar(t, car, e * 3, car.v < pace ? 1 : -0.3);
  }
}

test('one lap adds one road length of distance, also through a crossing', () => {
  for (const t of [road(oval()), road(C.roundOff(C.ROADS['Figure eight']))]) {
    const car = C.newCar(t);
    let laps = 0;
    for (let s = 0; s < 60 && car.dist < t.length; s++) drive(t, car, 0.5);
    assert.equal(car.crashed, false);
    assert.ok(car.dist >= t.length);
    const gap = Math.hypot(car.x - t.x[0], car.y - t.y[0]);
    assert.ok(gap < 150, 'should be back near the start line, is ' + gap);
  }
});

test('driving the wrong way counts backwards', () => {
  const t = road(oval()), car = C.newCar(t, 0, 0, Math.PI);
  for (let i = 0; i < 20; i++) C.stepCar(t, car, 0, 1);
  assert.ok(car.dist < 0);
});

test('leaving the road is a crash and a crashed car stays put', () => {
  const t = road(oval()), car = C.newCar(t, 0, 0, Math.PI / 2);
  for (let i = 0; i < 60; i++) C.stepCar(t, car, 0, 1);
  assert.equal(car.crashed, true);
  const { x, y } = car;
  C.stepCar(t, car, 1, 1);
  assert.deepEqual([car.x, car.y], [x, y]);
});

test('a faster car turns wider', () => {
  const t = road(oval());
  const yaw = v => { const c = C.newCar(t, 0, 0, 0, v); c.steer = 1; C.stepCar(t, c, 1, 0); return c.v / Math.abs(c.yaw); };
  assert.ok(yaw(280) > yaw(140) * 1.5);
});

test('sensors stay in range and match on both sides in the middle of a straight', () => {
  const t = road(C.roundOff([[150, 150], [600, 150], [1050, 150], [1050, 600], [600, 600], [150, 600]]));
  const o = C.sense(t, C.newCar(t), new Float32Array(C.OBS_SIZE));
  for (const v of o) assert.ok(v >= -1 && v <= 1);
  assert.ok(Math.abs(o[0] - o[8]) < 0.03);
  assert.ok(Math.abs(o[0] * C.SENSOR_RANGE - C.HALF_ROAD) < 3);
});

test('points follow the rules', () => {
  const none = { progress: 0, speed: 0, alive: 0, crash: 0, centre: 0, smooth: 0 };
  const car = { lat: C.HALF_ROAD, v: C.TOP_SPEED, crashed: false };
  assert.equal(C.points({ ...none, progress: 1 }, car, 50, 0, 1), 1);
  assert.equal(C.points({ ...none, speed: 2 }, car, 0, 0, 1), 2);
  assert.equal(C.points({ ...none, centre: 3 }, car, 0, 0, 1), -3);
  assert.equal(C.points({ ...none, crash: 5 }, { ...car, crashed: true }, 0, 0, 1), -5);
});

test('a saved road comes back the same, and junk does not', () => {
  const t = road(C.roundOff(C.ROADS.Snake)), back = C.unpackRoad(JSON.parse(JSON.stringify(C.packRoad(t))));
  assert.equal(back.id, t.id);
  assert.ok(Math.abs(back.length - t.length) < 1);
  for (let i = 0; i < t.n; i++) assert.ok(Math.hypot(back.x[i] - t.x[i], back.y[i] - t.y[i]) < 0.02);
  for (const bad of [null, {}, { x: [1], y: [2] }, { x: Array(50).fill('a'), y: Array(50).fill(1) }]) assert.equal(C.unpackRoad(bad), null);
});

test('the side of a car and the direction of a bend share a sign, so "inside" means inside', () => {
  const t = road(oval()), i = t.k.reduce((b, v, j) => Math.abs(v) > Math.abs(t.k[b]) ? j : b, 0);
  const car = C.newCar(t, i, 15 * Math.sign(t.k[i]));
  assert.ok(car.lat * Math.sign(t.k[i]) > 10);
  assert.ok(Math.hypot(car.x - 600, car.y - 375) < Math.hypot(t.x[i] - 600, t.y[i] - 375), 'should be nearer the centre of the oval');
});
