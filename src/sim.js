// The car you drive: four tyres, weight transfer, downforce, wheelspin, lock-ups and slides.
// Its limits (grip, downforce, drag, power) are the ones fitted to telemetry in f1.js, so you
// get no faster a car than the agent does. Here you also have to balance it.
import { along, smoothAt, G } from './f1.js';

export const SIM_DT = 1 / 480;
export const BODY = {
  mass: 810,                 // kg: 2025 minimum with driver, plus qualifying fuel
  front: 1.96, rear: 1.64,   // m from the centre of mass to each axle (3.6 m wheelbase)
  height: 0.28,              // m, centre of mass
  half: 0.8,                 // m, half the track width
  spin: 1150,                // kg m^2, resistance to turning
  radius: 0.36,              // m, wheel
  wheel: [1.1, 1.1, 1.9, 1.9], // kg m^2, wheels; the rears carry the driveline
  aero: 0.445,               // share of downforce on the front axle
  roll: 0.55,                // share of the sideways weight transfer taken by the front
  lock: 0.38,                // rad, most the front wheels can turn
};
const SLIP = 0.1, ANGLE = [0.115, 0.115, 0.102, 0.102]; // slip ratio and slip angle (rad) where each tyre grips best
const C = 1.42, B = Math.tan(Math.PI / 2 / C), LOADS = 0.06; // how grip falls away past the peak, and with uneven load
const MUY = 1.055, MUX = 0.99, WIDE = [1, 1, 1.1, 1.1];       // tyre against whole-car grip (rears are 100 mm wider), set by test/sim.test.mjs

/** Share of peak grip at r times the best slip: climbs to 1 at r = 1, then falls off gently. */
const grip = r => Math.sin(C * Math.atan(B * r));
const slipFor = y => Math.tan(Math.asin(Math.min(1, y)) / C) / B;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export const SURFACES = {
  road: { grip: 1, drag: 0 }, kerb: { grip: 0.94, drag: 0.15 }, grass: { grip: 0.42, drag: 2.6 }, gravel: { grip: 0.5, drag: 9 },
};
export const HELP = { // how much the car looks after you
  easy: { abs: true, tc: true, stable: 1, steer: 0.75, brake: 1 },
  normal: { abs: true, tc: true, stable: 0.55, steer: 0, brake: 0 },
  pro: { abs: false, tc: false, stable: 0, steer: 0, brake: 0 },
};

/** Centre-line position, direction and normal at distance s. */
export function road(c, s) {
  const x = smoothAt(c, c.x, s), y = smoothAt(c, c.y, s), tx = smoothAt(c, c.x, s + 0.5) - smoothAt(c, c.x, s - 0.5), ty = smoothAt(c, c.y, s + 0.5) - smoothAt(c, c.y, s - 0.5), l = Math.hypot(tx, ty) || 1;
  return { x, y, tx: tx / l, ty: ty / l };
}
/** Track position of a world point, starting from a nearby guess. */
export function locate(c, x, y, s) {
  let n = 0, r;
  for (let i = 0; i < 3; i++) { r = road(c, s); const dx = x - r.x, dy = y - r.y; n = -dx * r.ty + dy * r.tx; s += clamp((dx * r.tx + dy * r.ty) / Math.max(0.3, 1 - n * along(c, c.k, s)), -12, 12); }
  return { s, n, head: Math.atan2(r.ty, r.tx) };
}
/** What is under a point n metres left of the middle at s? The kerb, run-off and barrier match the 3D world. */
export function surfaceAt(c, s, n) {
  const L = along(c, c.left, s), R = along(c, c.right, s), past = n > L ? n - L : n < -R ? -R - n : 0;
  if (past === 0) return 'road';
  const k = bendNear(c, s), kerbed = Math.abs(k) > 1 / 330;
  if (kerbed && past < 1.25) return 'kerb';
  return Math.abs(k) > 1 / 150 && Math.sign(n) === -Math.sign(k) ? 'gravel' : 'grass';
}
export function bendNear(c, s) { let m = 0; for (let d = -15; d <= 15; d += 5) { const k = along(c, c.k, s + d); if (Math.abs(k) > Math.abs(m)) m = k; } return m; }
export const RUNOFF = 12; // metres from the white line to the barrier

export function newSim(c, s, n, v) {
  const r = road(c, s), x = r.x - r.ty * n, y = r.y + r.tx * n;
  return { x, y, head: Math.atan2(r.ty, r.tx), vx: v, vy: 0, yaw: 0, spin: [0, 0, 0, 0].map(() => v / BODY.radius), lagY: [0, 0, 0, 0], ax: 0, ay: 0, fx: 0, fy: 0, wheelAngle: 0,
    s, n, turn: 0, v, load: [0, 0, 0, 0], slide: [0, 0, 0, 0], on: ['road', 'road', 'road', 'road'], gear: 1, rpm: 0.5, cut: 0, off: false, hit: 0, drs: false, steer: 0, gas: 0, brake: 0, abs: false, tc: false };
}

/**
 * Move the car. input: steer -1 right .. 1 left, gas 0..1, brake 0..1. tops: road speed (m/s) at full revs per gear.
 * Steering asks for a share of the front tyres' best grip, measured from where the car is really going, so
 * letting go of the keys straightens the car and catches small slides, as a driver's hands would.
 */
export const PERFECT = { gripF: 1, gripR: 1, power: 1, aero: 1, drag: 1, brakes: 1 }; // a car with nothing wrong with it; life.js supplies real ones
export function stepSim(c, q, input, help, tops, dt = 1 / 60, life = PERFECT) {
  const car = c.car, m = BODY.mass, L = BODY.front + BODY.rear, steps = Math.max(1, Math.round(dt / SIM_DT)), h = dt / steps;
  const px = [BODY.front, BODY.front, -BODY.rear, -BODY.rear], py = [BODY.half, -BODY.half, BODY.half, -BODY.half];
  const bias = input.bias ?? 0.58; // the share of the braking done by the front wheels
  q.hit = 0; q.abs = q.tc = false;
  // Slow-changing things once per frame.
  const at = locate(c, q.x, q.y, q.s), cosT = Math.cos(q.head - at.head), sinT = Math.sin(q.head - at.head);
  for (let i = 0; i < 4; i++) q.on[i] = surfaceAt(c, at.s + px[i] * cosT - py[i] * sinT, at.n + px[i] * sinT + py[i] * cosT);
  const up = along(c, c.up, at.s), cell = Math.floor((((at.s / c.ds) % c.n) + c.n) % c.n);
  q.drs = !!c.drs[cell] && q.flap !== 0 && input.gas > 0.5 && input.brake < 0.05;
  const steer = clamp(input.steer, -1, 1), gas = clamp(input.gas, 0, 1), brake = clamp(input.brake, 0, 1);
  // Gears: automatic unless the driver is shifting.
  const wheelV = Math.max(0, (q.spin[2] + q.spin[3]) / 2 * BODY.radius);
  if (q.cut > 0) q.cut -= dt;
  else if (!input.manual) { const road = Math.max(q.vx, 0); if (q.gear < 8 && wheelV > tops[q.gear - 1] * 0.985 && road > tops[q.gear - 1] * 0.8) { q.gear++; q.cut = 0.03; } else if (q.gear > 1 && road < tops[q.gear - 2] * (brake > 0 ? 0.9 : 0.8)) { q.gear--; q.cut = 0.03; } }
  else if (input.shift) { const g = clamp(q.gear + input.shift, 1, 8); if (input.shift > 0 || wheelV < tops[g - 1] * 1.03) { if (g !== q.gear) q.cut = 0.03; q.gear = g; } }
  q.rpm = clamp(wheelV / tops[q.gear - 1], 0.33, 1.02);

  for (let step = 0; step < steps; step++) {
    const v = Math.hypot(q.vx, q.vy), dn = car.cL * life.aero * q.vx * q.vx, W = m * G, D = m * dn;
    // Weight moves with a short delay, the way springs and dampers let it.
    const ease = 1 - Math.exp(-h / 0.05); q.fx += (q.ax - q.fx) * ease; q.fy += (q.ay - q.fy) * ease;
    const F = W * BODY.rear / L + D * BODY.aero - m * q.fx * BODY.height / L, Rr = W * BODY.front / L + D * (1 - BODY.aero) + m * q.fx * BODY.height / L, side = m * q.fy * BODY.height / (2 * BODY.half);
    q.load[0] = Math.max(0, F / 2 - side * BODY.roll); q.load[1] = Math.max(0, F / 2 + side * BODY.roll); q.load[2] = Math.max(0, Rr / 2 - side * (1 - BODY.roll)); q.load[3] = Math.max(0, Rr / 2 + side * (1 - BODY.roll));
    const mean = (q.load[0] + q.load[1] + q.load[2] + q.load[3]) / 4 || 1;
    // Steering: aim the front tyres for the share of grip asked for.
    const going = Math.atan2(q.vy + BODY.front * q.yaw, Math.max(q.vx, 4)), over = help.stable ? 1 : 1.25;
    const aimAt = clamp(going + Math.sign(steer) * slipFor(Math.abs(steer)) * ANGLE[0] * (Math.abs(steer) > 0.98 ? over : 1), -BODY.lock, BODY.lock), rate = 9 * h;
    q.wheelAngle += clamp(aimAt - q.wheelAngle, -rate, rate);
    const cs = Math.cos(q.wheelAngle), sn = Math.sin(q.wheelAngle);
    // Engine and brakes, as torque at the wheels.
    const w = Math.max(5, wheelV), pull = q.cut > 0 ? 0 : gas * (m + 46) * car.P * life.power * (q.rpm > 1.01 ? 0 : clamp(q.rpm / 0.8, 0.35, 1)) / w * BODY.radius;
    const coast = (1 - gas) * m * 0.9 * q.rpm * BODY.radius, most = m * 6.6 * G * BODY.radius * brake * life.brakes;
    let X = 0, Y = 0, M = 0;
    for (let i = 0; i < 4; i++) {
      const ux = q.vx - q.yaw * py[i], uy = q.vy + q.yaw * px[i], f = i < 2, wx = f ? ux * cs + uy * sn : ux, wy = f ? uy * cs - ux * sn : uy, den = Math.max(Math.abs(wx), 3);
      q.lagY[i] += (wy / den - q.lagY[i]) * (1 - Math.exp(-h * Math.max(v, 4) / 0.3)); // a tyre needs a little rolling before it bites
      const ground = SURFACES[q.on[i]], N = q.load[i], feel = f ? life.gripF : life.gripR, uneven = 1 - LOADS * (N / mean - 1), my = car.mu * MUY * WIDE[i] * uneven * ground.grip * feel, mx = car.muX * MUX * WIDE[i] * uneven * ground.grip * feel;
      const slipY = q.lagY[i] / ANGLE[i], slipX = (q.spin[i] * BODY.radius - wx) / den / SLIP, r = Math.hypot(slipX, slipY) || 1e-6, g = grip(r) / r;
      const left = Math.sqrt(Math.max(0.03, 1 - Math.min(1, Math.abs(slipY)) ** 2)), room = BODY.radius * mx * N * left;
      let stop = most * (f ? bias : 1 - bias) / 2, go = 0;
      if (help.abs && stop > room * 0.97) { stop = room * 0.97; if (brake > 0) q.abs = true; }
      if (!f) { go = pull / 2; if (help.tc && go > room * 0.98) { go = room * 0.98; q.tc = true; } go += (q.spin[5 - i] - q.spin[i]) * 90 - (go > 0 ? 0 : coast / 2); }
      // Wheel speed, solved so that stiff tyres can't make it blow up.
      const S = mx * N * g / SLIP / den, I = BODY.wheel[i], T = go - Math.sign(q.spin[i] || 1) * stop, was = q.spin[i];
      let now = (was + h / I * (T + BODY.radius * S * wx)) / (1 + h / I * BODY.radius * BODY.radius * S);
      if (stop > 0 && now * was <= 0 && Math.abs(go) < stop) now = 0;
      q.spin[i] = clamp(now, -30, 340);
      const fx = clamp(S * (now * BODY.radius - wx), -mx * N, mx * N), fy = -my * N * g * slipY, bx = f ? fx * cs - fy * sn : fx, by = f ? fx * sn + fy * cs : fy;
      const drag = ground.drag * m / 4 / (v + 2);
      X += bx - ux * drag; Y += by - uy * drag; M += px[i] * by - py[i] * bx; q.slide[i] = r;
    }
    const wing = q.drs ? car.drs : 1; X -= m * (car.cD * life.drag * wing * v * q.vx + 0.15 * q.vx / (v + 1) + G * up * cosT); Y += m * G * up * sinT;
    // Stability help leans on the car's turning when it strays from what the steering asked for.
    if (help.stable) { const cap = car.mu * Math.min(life.gripF, life.gripR) * (G + dn), want = clamp(steer * cap / Math.max(v, 8), -1.6, 1.6), stray = q.yaw - want, ok = 0.06 + 0.1 * (1 - help.stable), extra = Math.sign(stray) * Math.max(0, Math.abs(stray) - ok); M -= BODY.spin * extra * 14 * help.stable * clamp(v / 15, 0, 1); }
    q.ax = X / m; q.ay = Y / m;
    q.vx += (q.ax + q.yaw * q.vy) * h; q.vy += (q.ay - q.yaw * q.vx) * h; q.yaw += M / BODY.spin * h;
    q.head += q.yaw * h; const ch = Math.cos(q.head), sh = Math.sin(q.head); q.x += (q.vx * ch - q.vy * sh) * h; q.y += (q.vx * sh + q.vy * ch) * h;
  }
  settle(c, q, at.s);
  q.steer = steer; q.gas = gas; q.brake = brake;
  return q;
}

/** Work out where on the circuit the car now is, and keep it inside the barriers. */
function settle(c, q, guess) {
  let p = locate(c, q.x, q.y, guess + q.vx / 60);
  const lap = c.length, L = along(c, c.left, p.s) + RUNOFF - 1.2, R = -along(c, c.right, p.s) - RUNOFF + 1.2;
  if (p.n > L || p.n < R) {
    const r = road(c, p.s), n = p.n > L ? L : R, out = Math.sign(p.n), ch = Math.cos(q.head), sh = Math.sin(q.head);
    let wx = q.vx * ch - q.vy * sh, wy = q.vx * sh + q.vy * ch; const a = wx * r.tx + wy * r.ty, b = -wx * r.ty + wy * r.tx; // along and into the wall
    if (b * out > 0) { q.hit = Math.abs(b); const na = a * (1 - Math.min(0.5, q.hit * 0.03)), nb = -b * 0.25; wx = na * r.tx - nb * r.ty; wy = na * r.ty + nb * r.tx; q.vx = wx * ch + wy * sh; q.vy = -wx * sh + wy * ch; q.yaw *= 0.4; let e = q.head - p.head; e = Math.atan2(Math.sin(e), Math.cos(e)); q.yaw -= e * 1.5; }
    q.x = r.x - r.ty * n; q.y = r.y + r.tx * n; p.n = n;
  }
  while (p.s < q.s - lap / 2) p.s += lap; while (p.s > q.s + lap / 2) p.s -= lap;
  q.s = p.s; q.n = p.n; q.turn = Math.atan2(Math.sin(q.head - p.head), Math.cos(q.head - p.head)); q.v = Math.hypot(q.vx, q.vy);
  q.off = q.n > along(c, c.left, q.s) || q.n < -along(c, c.right, q.s);
}

/** Coaching taken from a reference lap: speeds you can brake down to in time, and steering towards its line. */
export function makeCoach(c, lineN, lineV, share = 0.90) {
  const safe = lineV.map(v => v * share), q = c.car, keep = 1.3; lineN = lineN.map((n, i) => clamp(n, -Math.max(0, c.right[i] - keep), Math.max(0, c.left[i] - keep))); // the perfect line touches the white line; a learner's shouldn't
  for (let j = 2 * c.n; j > 0; j--) { const i = j % c.n, p = (i + c.n - 1) % c.n, v = safe[i]; safe[p] = Math.min(safe[p] < 1 ? 99 : Math.max(safe[p], 0), Math.sqrt(v * v + 2 * 0.72 * q.muX * (G + q.cL * v * v) * c.ds)); }
  // The same speeds for less grip. Fast corners lose most: slower means less downforce, which means less grip again.
  const at = i => (i % c.n + c.n) % c.n, P = lineN.map((n, i) => { const w = road(c, i * c.ds); return [w.x - w.ty * n, w.y + w.tx * n]; }), span = Math.max(2, Math.round(12 / c.ds));
  const bend = P.map((b, i) => { const a = P[at(i - span)], d = P[at(i + span)], ux = b[0] - a[0], uy = b[1] - a[1], wx = d[0] - b[0], wy = d[1] - b[1]; return 2 * Math.abs(ux * wy - uy * wx) / (Math.hypot(ux, uy) * Math.hypot(wx, wy) * Math.hypot(d[0] - a[0], d[1] - a[1])); });
  const top = (k, g) => { const left = k - q.mu * g * q.cL; return left > 1e-6 ? Math.min(100, Math.sqrt(q.mu * g * G / left)) : 100; }, STEP = 0.05, slower = [];
  for (let l = 5; l <= 20; l++) { const g = l * STEP; if (l === 20) { slower[l] = safe; break; } const v = safe.map((s, i) => Math.min(s, top(bend[i], g) * share * 0.97)); for (let j = 2 * c.n; j > 0; j--) { const i = j % c.n, p = at(i - 1); v[p] = Math.min(v[p], Math.sqrt(v[i] ** 2 + 2 * 0.72 * q.muX * g * (G + q.cL * v[i] ** 2) * c.ds)); } slower[l] = v; }
  const pace = (s, feel) => { const x = clamp(feel, 0.25, 1) / STEP, l = Math.min(19, Math.floor(x + 1e-9)), low = along(c, slower[l], s), high = along(c, slower[l + 1], s); return (low + (high - low) * clamp(x - l, 0, 1)) * Math.max(1, feel) ** 0.8; };
  return {
    safe, lineN, pace,
    /** Steering share (-1..1) that heads for the line a little way ahead. */
    steer(car) {
      const d = 6 + car.v * 0.32, s = car.s + d, r = road(c, s), n = along(c, lineN, s), dx = r.x - r.ty * n - car.x, dy = r.y + r.tx * n - car.y, a = car.head + Math.atan2(car.vy, Math.max(car.vx, 3)), e = Math.atan2(dy, dx) - a, miss = Math.atan2(Math.sin(e), Math.cos(e));
      return clamp(2 * Math.sin(miss) / Math.hypot(dx, dy) * car.v * car.v / (q.mu * (G + q.cL * car.v * car.v)), -1, 1);
    },
    /** Brake pedal needed right now, 0..1. */
    brake(car, feel = 1) { const s = car.s + car.v * 0.09, r = road(c, car.s), wide = Math.abs(-(car.x - r.x) * r.ty + (car.y - r.y) * r.tx - along(c, lineN, car.s)), grey = clamp((feel - 0.72) / 0.13, 0, 1), want = (pace(s, feel) * (1 - grey) + along(c, safe, s) * feel ** 0.8 * grey) * (1 - clamp((wide - 1) * 0.04, 0, 0.12)); return clamp((car.v - want) / 3.5, 0, 1); },
  };
}
