// An F1 car at a real circuit. The car lives in track coordinates:
//   s: metres along the centre line, n: metres to the left of it, turn: heading relative to the road.
// Its performance numbers come from tools/circuit.mjs, which fits them to real telemetry.

export const G = 9.81;
export const F1_DT = 1 / 60;          // physics step
export const F1_EVERY = 4;            // physics steps per decision: 15 decisions a second
export const F1_LOCK = 1 / 11;        // tightest possible turn
export const F1_LAG = 0.1;            // seconds for the car to answer the steering
export const F1_OVER = 1.12;          // full steering asks for a little more grip than there is
export const PREVIEW = [8, 20, 35, 55, 80, 110, 145, 185, 235, 300, 380];
export const EDGES = [20, 55, 110, 185];
export const F1_OBS = 12 + PREVIEW.length + EDGES.length * 2;

/** The turn at each point is the bend averaged towards its neighbours (1, 4, 1 sixths). This undoes the averaging, so the road runs exactly through the map. */
const UNDO = Array.from({ length: 10 }, (_, j) => Math.sqrt(3) * (Math.sqrt(3) - 2) ** j);
export function exactBend(k) { const n = k.length; return k.map((v, i) => { let t = v * UNDO[0]; for (let j = 1; j < 10; j++) t += UNDO[j] * (k[(i + j) % n] + k[(i - j + n) % n]); return t; }); }
export function makeCircuit(d) {
  const { n } = d, ds = d.length / n, at = i => ((i % n) + n) % n;
  const c = { n, ds, length: d.length, x: d.x, y: d.y, z: d.z, left: d.left, right: d.right, drs: d.drs, car: d.car, k: new Array(n), up: new Array(n), nx: new Array(n), ny: new Array(n), h: new Array(n) };
  for (let i = 0; i < n; i++) {
    const a = at(i - 1), b = at(i + 1), l = Math.hypot(d.x[b] - d.x[a], d.y[b] - d.y[a]);
    c.nx[i] = -(d.y[b] - d.y[a]) / l; c.ny[i] = (d.x[b] - d.x[a]) / l;
    c.h[i] = Math.atan2(d.y[b] - d.y[a], d.x[b] - d.x[a]);
    c.up[i] = (d.z[at(i + 2)] - d.z[at(i - 2)]) / (4 * ds);
  }
  for (let i = 0; i < n; i++) { // the bend at a point: how far the road turns between the step in and the step out, not averaged any wider
    const a = at(i - 1), b = at(i + 1); let t = Math.atan2(d.y[b] - d.y[i], d.x[b] - d.x[i]) - Math.atan2(d.y[i] - d.y[a], d.x[i] - d.x[a]);
    if (t > Math.PI) t -= 2 * Math.PI; if (t < -Math.PI) t += 2 * Math.PI;
    c.k[i] = t / ds;
  }
  c.k = exactBend(c.k); return c;
}

/** Value of a per-point array at distance s, straight-line between points. */
export function along(c, arr, s) {
  let q = (s / c.ds) % c.n; if (q < 0) q += c.n;
  const i = Math.floor(q), u = q - i;
  return arr[i % c.n] * (1 - u) + arr[(i + 1) % c.n] * u;
}

/** Smooth value between track points (Catmull-Rom), so corners are round. */
export function smoothAt(c, a, s) {
  let q = (s / c.ds) % c.n; if (q < 0) q += c.n;
  const i = Math.floor(q), t = q - i, n = c.n, p0 = a[(i + n - 1) % n], p1 = a[i % n], p2 = a[(i + 1) % n], p3 = a[(i + 2) % n];
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
}
export const newF1 = (s = 0, n = 0, v = 60) => ({ s, n, turn: 0, v, k: 0, steer: 0, pedal: 0, load: 0, off: false, grip: 1, power: 1, aero: 1 }); // grip, power, aero: shares of a perfect car's, see life.js

/** One physics step. steer: -1 right .. 1 left. pedal: -1 brake .. 1 throttle. */
export function stepF1(c, car, steer, pedal, dt = F1_DT) {
  steer = Math.max(-1, Math.min(1, steer)); pedal = Math.max(-1, Math.min(1, pedal));
  const q = c.car, v = car.v, cap = G + q.cL * car.aero * v * v, side = q.mu * car.grip * cap, muX = q.muX * car.grip;
  const most = Math.min(F1_LOCK, side / Math.max(v * v, 1));
  car.k += (steer * F1_OVER * most - car.k) * (1 - Math.exp(-dt / F1_LAG));
  let load = v * v * Math.abs(car.k) / side, scrub = 0;
  if (load > 1) { scrub = 25 * (load - 1); car.k /= load; load = 1; }   // past the limit: it slides wide and slows
  const spare = Math.sqrt(1 - load * load);
  const push = pedal > 0 ? Math.min(pedal * muX * 0.62 * cap * spare, pedal * q.P * car.power / Math.max(v, 5)) : pedal * muX * cap * spare;
  const wing = car.flap !== 0 && c.drs[Math.floor((((car.s / c.ds) % c.n) + c.n) % c.n)] ? q.drs : 1; // in a race the flap (0 or 1) only opens close behind another car
  const a = push - q.cD * (car.drag ?? car.aero) * wing * v * v - G * along(c, c.up, car.s) - 0.15 - scrub;
  car.v = Math.max(3, v + a * dt);
  // Move along the road, reading its bend at the middle of the step: reading it at the start shifts every corner by up to a metre.
  const road = along(c, c.k, car.s), move = car.v * Math.cos(car.turn) / (1 - car.n * road), half = dt / 2;
  const s = car.s + move * half, n = car.n + car.v * Math.sin(car.turn) * half, turn = car.turn + (car.v * car.k - road * move) * half;
  const bend = along(c, c.k, s), go = car.v * Math.cos(turn) / (1 - n * bend);
  car.s += go * dt;
  car.n += car.v * Math.sin(turn) * dt;
  car.turn += (car.v * car.k - bend * go) * dt;
  car.steer = steer; car.pedal = pedal; car.load = load; car.a = a;
  car.off = car.n > along(c, c.left, car.s) || car.n < -along(c, c.right, car.s);
  return car;
}

/** The air behind another car, d metres back and dn metres to one side. tow: less drag; dirty: less downforce. Both from 0 to 1. */
export const wake = (d, dn) => { if (d <= 1 || d >= 95) return [0, 0]; const beside = Math.exp(-((dn / 2.4) ** 2)); return [beside * Math.exp(-d / 45), beside * Math.min(1, 1.5 * Math.exp(-d / 18))]; };
export const TOW = 0.16, DIRTY = 0.3; // the most drag a tow takes away, and the most downforce turbulence does
const bendy = k => Math.sign(k) * Math.sqrt(Math.abs(k) * 20);

/** What the driver knows: its own motion, how the car feels today, the room to each side, and the road ahead. */
export function senseF1(c, car, o) {
  const { v, s, n } = car;
  o[0] = v / 90; o[1] = (along(c, c.left, s) - n) / 10; o[2] = (along(c, c.right, s) + n) / 10;
  o[3] = Math.sin(car.turn) * 5; o[4] = Math.sign(car.k) * car.load; o[5] = car.pedal; o[6] = car.steer;
  o[7] = along(c, c.up, s) * 10; o[8] = car.flap === 0 ? 0 : c.drs[Math.floor((((s / c.ds) % c.n) + c.n) % c.n)];
  let j = 9;
  for (const d of PREVIEW) o[j++] = bendy(along(c, c.k, s + d));
  for (const d of EDGES) { o[j++] = along(c, c.left, s + d) / 10; o[j++] = along(c, c.right, s + d) / 10; }
  o[j++] = (car.grip - 1) * 4; o[j++] = (car.power - 1) * 4; o[j++] = (car.aero - 1) * 4;
  return o;
}

/**
 * Let a trained driver loose: one lap from a rolling start, then a flying lap timed line to line.
 * rows (when recording) are [clock, s, n, v, pedal, steer, turn], sixty a second.
 */
export function flyingLap(c, forward, record = false, laps = 2) {
  const car = newF1(5, 0, 60), o = new Float32Array(F1_OBS), rows = [];
  let act = [0, 0], start = 0, finish = 0, t = 0;
  for (let i = 0; i < 60 * 800; i++) {
    if (i % F1_EVERY === 0) { const a = forward(senseF1(c, car, o)); act = [a[0], a[1]]; }
    if (record) rows.push([t, car.s, car.n, car.v, act[1], act[0], car.turn]);
    const was = car.s; stepF1(c, car, act[0], act[1]); t += F1_DT;
    const crossed = m => t - F1_DT * (car.s - m) / (car.s - was);
    if (was < c.length && car.s >= c.length) start = crossed(c.length);
    if (was < 2 * c.length && car.s >= 2 * c.length) finish = crossed(2 * c.length);
    if (car.off || car.s >= laps * c.length + (record ? 250 : 0)) return { time: finish ? finish - start : 0, start, dist: car.s, off: car.off, rows };
  }
  return { time: 0, start, dist: car.s, off: false, rows };
}
