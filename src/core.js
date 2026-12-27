// The world: roads, cars, sensors and the points a car earns.
// Nothing in here knows about learning or about the browser.

export const WORLD_W = 1200, WORLD_H = 750;
export const HALF_ROAD = 34;          // centre of the road to its edge
export const METRE = 5;               // world units per metre
export const PHYS_DT = 1 / 30;        // one physics step, in seconds
export const DECIDE_EVERY = 2;        // physics steps per decision, so 15 decisions a second
export const DECIDE_DT = PHYS_DT * DECIDE_EVERY;

export const CAR = {
  length: 24, width: 12,
  accel: 270, brake: 480, drag: 0.8,  // top speed settles near accel / drag
  minTurn: 36,                        // tightest turning circle, at walking pace
  grip: 620,                          // sideways grip: the faster you go, the wider you turn
  steerRate: 7,                       // how quickly the wheels follow the driver
};
export const TOP_SPEED = CAR.accel / CAR.drag;

export const SENSOR_ANGLES = [-90, -60, -35, -15, 0, 15, 35, 60, 90].map(d => d * Math.PI / 180);
export const SENSOR_RANGE = 240;
export const OBS_SIZE = SENSOR_ANGLES.length + 2;

export function makeRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return next;
}

// ---------------------------------------------------------------- roads

function loopLength(p) {
  let sum = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    sum += Math.hypot(q[0] - p[i][0], q[1] - p[i][1]);
  }
  return sum;
}

function resample(p, count) {
  const step = loopLength(p) / count, out = [];
  let i = 0, walked = 0;
  for (let k = 0; k < count; k++) {
    const want = k * step;
    for (;;) {
      const a = p[i % p.length], b = p[(i + 1) % p.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (walked + len >= want || i >= p.length - 1) {
        const t = len > 0 ? Math.min(1, (want - walked) / len) : 0;
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        break;
      }
      walked += len; i++;
    }
  }
  return out;
}

// Radius of the circle through three neighbours; the sign of 1/r says left or right.
function curvature(a, b, c) {
  const abx = b[0] - a[0], aby = b[1] - a[1], bcx = c[0] - b[0], bcy = c[1] - b[1];
  const cross = abx * bcy - aby * bcx;
  const den = Math.hypot(abx, aby) * Math.hypot(bcx, bcy) * Math.hypot(c[0] - a[0], c[1] - a[1]);
  return den > 1e-9 ? 2 * cross / den : 0;
}

const SPACING = 12;

/** Turn a rough loop of [x, y] points into a drivable road, or say why it can't be one. */
export function makeTrack(points) {
  const no = reason => ({ ok: false, reason });
  let p = (points || []).filter((q, i, all) => Number.isFinite(q[0]) && Number.isFinite(q[1]) &&
    (i === 0 || Math.hypot(q[0] - all[i - 1][0], q[1] - all[i - 1][1]) > 0.5)).map(q => [q[0], q[1]]);
  if (p.length < 3 || loopLength(p) < 900) return no('That loop is too small to race on. Draw one that fills more of the grass.');

  const margin = HALF_ROAD + 14;
  const clampAll = () => { for (const q of p) {
    q[0] = Math.max(margin, Math.min(WORLD_W - margin, q[0]));
    q[1] = Math.max(margin, Math.min(WORLD_H - margin, q[1]));
  } };
  const relax = (near) => {
    const n = p.length;
    p = p.map((q, i) => {
      if (near && !near[i]) return q;
      const a = p[(i + n - 1) % n], b = p[(i + 1) % n];
      return [q[0] * 0.5 + (a[0] + b[0]) * 0.25, q[1] * 0.5 + (a[1] + b[1]) * 0.25];
    });
  };
  const even = () => { p = resample(p, Math.max(40, Math.round(loopLength(p) / SPACING))); };

  clampAll(); even();
  for (let i = 0; i < 14; i++) relax();
  clampAll(); even();

  // Ease any corner that is tighter than the road is wide, and leave the rest as drawn.
  const tightest = 1 / (HALF_ROAD * 1.45);
  for (let round = 0; round < 400; round++) {
    const n = p.length, near = new Uint8Array(n);
    let tight = false;
    for (let i = 0; i < n; i++) {
      if (Math.abs(curvature(p[(i + n - 2) % n], p[i], p[(i + 2) % n])) > tightest) {
        tight = true;
        for (let j = -5; j <= 5; j++) near[(i + j + n) % n] = 1;
      }
    }
    if (!tight) break;
    for (let i = 0; i < 4; i++) relax(near);
    even();
    if (loopLength(p) < 800) return no('That loop is too small or too crumpled to race on. Try a bigger, rounder one.');
  }
  even();

  const n = p.length, length = loopLength(p), ds = length / n;
  if (length < 800) return no('That loop is too small to race on. Draw one that fills more of the grass.');

  // Start on the straightest stretch.
  const bend = p.map((_, i) => Math.abs(curvature(p[(i + n - 2) % n], p[i], p[(i + 2) % n])));
  let best = 0, bestSum = Infinity;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let j = -4; j <= 14; j++) sum += bend[(i + j + n) % n];
    if (sum < bestSum - 1e-9) { bestSum = sum; best = i; }
  }
  p = p.map((_, i) => p[(i + best) % n]);

  const t = assemble(p);

  // Two stretches may cross like a figure eight, but not run side by side.
  const apart = Math.ceil(HALF_ROAD * 3.6 / ds);
  for (let i = 0; i < n; i++) for (let j = i + apart; j < n; j++) {
    if (n - (j - i) < apart) continue;
    if (Math.hypot(t.x[i] - t.x[j], t.y[i] - t.y[j]) > HALF_ROAD * 2.05) continue;
    if (Math.abs(t.tx[i] * t.tx[j] + t.ty[i] * t.ty[j]) > 0.8)
      return no('Two stretches of road run into each other. Leave more grass between them, or cross them at a clear angle.');
  }

  t.field = roadField(t);
  return { ok: true, track: t };
}

// Directions, bends and an id for an evenly spaced centre line.
function assemble(p) {
  const n = p.length, length = loopLength(p);
  const t = { id: `${n}-${Math.round(length)}`, n, ds: length / n, length, x: new Float32Array(n), y: new Float32Array(n), tx: new Float32Array(n), ty: new Float32Array(n), k: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    t.x[i] = p[i][0]; t.y[i] = p[i][1];
    t.tx[i] = (b[0] - a[0]) / len; t.ty[i] = (b[1] - a[1]) / len;
    t.k[i] = curvature(p[(i + n - 2) % n], p[i], p[(i + 2) % n]);
  }
  return t;
}

/** A road as plain data for saving, and back again without smoothing it a second time. */
export const packRoad = t => ({ id: t.id, x: Array.from(t.x, v => +v.toFixed(2)), y: Array.from(t.y, v => +v.toFixed(2)) });
export function unpackRoad(d) {
  const good = v => Array.isArray(v) && v.length >= 40 && v.length < 2000 && v.every(Number.isFinite);
  if (!d || !good(d.x) || !good(d.y) || d.x.length !== d.y.length) return null;
  const t = assemble(d.x.map((x, i) => [x, d.y[i]]));
  t.id = String(d.id);
  t.field = roadField(t);
  return t;
}

// A grid holding "how far is this spot from the edge of the road", so sensors are quick.
const CELL = 5;
function roadField(t) {
  const w = Math.ceil(WORLD_W / CELL) + 1, h = Math.ceil(WORLD_H / CELL) + 1;
  const d2 = new Float32Array(w * h).fill(1e9);
  const reach = HALF_ROAD + 40;
  for (let i = 0; i < t.n; i++) {
    const j = (i + 1) % t.n, ax = t.x[i], ay = t.y[i], bx = t.x[j] - ax, by = t.y[j] - ay, bb = bx * bx + by * by || 1;
    const x0 = Math.max(0, Math.floor((ax - reach) / CELL)), x1 = Math.min(w - 1, Math.ceil((ax + reach) / CELL));
    const y0 = Math.max(0, Math.floor((ay - reach) / CELL)), y1 = Math.min(h - 1, Math.ceil((ay + reach) / CELL));
    for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
      const px = gx * CELL - ax, py = gy * CELL - ay;
      const u = Math.max(0, Math.min(1, (px * bx + py * by) / bb));
      const ex = px - bx * u, ey = py - by * u, q = ex * ex + ey * ey, at = gy * w + gx;
      if (q < d2[at]) d2[at] = q;
    }
  }
  const v = new Float32Array(w * h);
  for (let i = 0; i < v.length; i++) v[i] = HALF_ROAD - Math.min(reach, Math.sqrt(d2[i]));
  return { w, h, v };
}

/** Distance from (x, y) to the road edge: positive on the road, negative on the grass. */
export function roadDepth(track, x, y) {
  const { w, h, v } = track.field;
  const fx = x / CELL, fy = y / CELL;
  if (!(fx >= 0 && fy >= 0 && fx < w - 1 && fy < h - 1)) return -40;
  const ix = fx | 0, iy = fy | 0, u = fx - ix, q = fy - iy, at = iy * w + ix;
  return (v[at] * (1 - u) + v[at + 1] * u) * (1 - q) + (v[at + w] * (1 - u) + v[at + w + 1] * u) * q;
}

// ---------------------------------------------------------------- cars

export function newCar(track, i = 0, lat = 0, turn = 0, v = 0) {
  const car = { x: 0, y: 0, h: 0, v: 0, steer: 0, pedal: 0, yaw: 0, slide: 0, at: 0, along: 0, lat: 0, dist: 0, crashed: false };
  return placeCar(track, car, i, lat, turn, v);
}

export function placeCar(track, car, i, lat = 0, turn = 0, v = 0) {
  car.x = track.x[i] - track.ty[i] * lat;
  car.y = track.y[i] + track.tx[i] * lat;
  car.h = Math.atan2(track.ty[i], track.tx[i]) + turn;
  car.v = v; car.steer = 0; car.pedal = 0; car.yaw = 0; car.slide = 0;
  car.at = i; car.dist = 0; car.crashed = false;
  locate(track, car);
  return car;
}

// Where along its own stretch of road is the car? Only looks nearby, so crossings don't confuse it.
function locate(track, car) {
  const { n, ds, x, y } = track;
  let best = car.at, bestD = Infinity, bestU = 0;
  for (let o = -5; o <= 5; o++) {
    const i = (car.at + o + n) % n, j = (i + 1) % n;
    const bx = x[j] - x[i], by = y[j] - y[i], px = car.x - x[i], py = car.y - y[i];
    const u = Math.max(0, Math.min(1, (px * bx + py * by) / (bx * bx + by * by || 1)));
    const ex = px - bx * u, ey = py - by * u, d = ex * ex + ey * ey;
    if (d < bestD) { bestD = d; best = i; bestU = u; }
  }
  const j = (best + 1) % n;
  const side = (x[j] - x[best]) * (car.y - y[best]) - (y[j] - y[best]) * (car.x - x[best]);
  car.at = best;
  car.along = (best + bestU) * ds;
  car.lat = Math.sqrt(bestD) * Math.sign(side);
}

/** Advance one car by dt. steer: -1 left .. 1 right. pedal: -1 brake .. 1 full throttle. */
export function stepCar(track, car, steer, pedal, dt = PHYS_DT) {
  if (car.crashed) return car;
  steer = Math.max(-1, Math.min(1, steer)); pedal = Math.max(-1, Math.min(1, pedal));
  const ds = steer - car.steer, most = CAR.steerRate * dt;
  car.steer += Math.max(-most, Math.min(most, ds));
  car.pedal = pedal;
  car.v += (pedal > 0 ? pedal * CAR.accel : pedal * CAR.brake) * dt - car.v * CAR.drag * dt;
  if (car.v < 0) car.v = 0;
  const wants = Math.abs(car.steer) * car.v / CAR.minTurn, holds = CAR.grip / Math.max(car.v, 1);
  car.slide = wants > holds && car.v > 90 ? Math.min(1, (wants - holds) / holds) : 0;
  car.yaw = Math.sign(car.steer) * Math.min(wants, holds);
  car.h += car.yaw * dt;
  car.x += Math.cos(car.h) * car.v * dt;
  car.y += Math.sin(car.h) * car.v * dt;
  const was = car.along;
  locate(track, car);
  let moved = car.along - was;
  if (moved > track.length / 2) moved -= track.length;
  if (moved < -track.length / 2) moved += track.length;
  car.dist += moved;
  if (Math.abs(car.lat) > HALF_ROAD - CAR.width / 2) car.crashed = true;
  return car;
}

/** Everything the car knows: nine distances, its speed and its steering. No map. */
export function sense(track, car, out) {
  for (let i = 0; i < SENSOR_ANGLES.length; i++) {
    out[i] = castRay(track, car.x, car.y, car.h + SENSOR_ANGLES[i]) / SENSOR_RANGE;
  }
  out[SENSOR_ANGLES.length] = car.v / TOP_SPEED;
  out[SENSOR_ANGLES.length + 1] = car.steer;
  return out;
}

export function castRay(track, x, y, angle) {
  const cx = Math.cos(angle), cy = Math.sin(angle);
  let d = 0;
  while (d < SENSOR_RANGE) {
    const gap = roadDepth(track, x + cx * d, y + cy * d);
    if (gap < 0.6) return d;
    d += Math.max(1.2, gap * 0.95);
  }
  return SENSOR_RANGE;
}

// ---------------------------------------------------------------- points

/** What the car is paid for. Each is in points; the comment says per what. */
export const RULES = {
  progress: 1,   // per 10 metres forward along the road
  speed: 0,      // per second at full speed, wherever it is pointing
  alive: 0,      // per second without crashing
  crash: 5,      // lost per crash
  centre: 0,     // lost per second at the very edge of the road
  smooth: 0.5,   // lost per full swing of the steering wheel
};

export function points(rules, car, moved, swing, dt) {
  const edge = car.lat / HALF_ROAD;
  return rules.progress * moved / (10 * METRE)
    + rules.speed * dt * car.v / TOP_SPEED
    + rules.alive * dt * (car.crashed ? 0 : 1)
    - rules.centre * dt * edge * edge
    - rules.smooth * Math.abs(swing) / 2
    - (car.crashed ? rules.crash : 0);
}

// ---------------------------------------------------------------- ready-made roads

export const ROADS = {
  Bean: [[250, 200], [450, 120], [700, 180], [900, 130], [1070, 260], [1040, 500], [860, 620], [660, 520], [480, 480], [300, 610], [140, 500], [140, 320]],
  Hairpins: [[140, 130], [560, 110], [1020, 120], [1090, 210], [1010, 300], [620, 300], [540, 380], [640, 450], [1000, 450], [1090, 540], [1000, 640], [540, 640], [220, 640], [120, 540], [240, 420], [230, 320], [110, 230]],
  'Figure eight': [[230, 160], [420, 170], [600, 370], [790, 580], [980, 600], [1100, 470], [1090, 280], [960, 150], [780, 180], [600, 370], [420, 580], [230, 600], [110, 480], [110, 280]],
  Snake: [[130, 160], [280, 110], [380, 220], [470, 360], [600, 330], [650, 190], [780, 110], [900, 200], [950, 330], [1080, 380], [1090, 560], [940, 640], [780, 560], [640, 500], [500, 600], [330, 640], [150, 590], [110, 380]],
};

/** A random road that is guaranteed to be drivable. */
export function surpriseRoad(rng) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const count = 9 + Math.floor(rng() * 6), turn = rng() * 7, pts = [];
    for (let i = 0; i < count; i++) {
      const a = turn + (i + rng() * 0.5) / count * Math.PI * 2, r = 0.42 + rng() * 0.58;
      pts.push([WORLD_W / 2 + Math.cos(a) * r * 540, WORLD_H / 2 + Math.sin(a) * r * 320]);
    }
    const made = makeTrack(roundOff(pts));
    if (made.ok && made.track.length > 1800) return made.track;
  }
  return makeTrack(roundOff(ROADS.Bean)).track;
}

/** Smooth curve through a handful of corner points. */
export function roundOff(p) {
  const out = [], n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], d = p[(i + 2) % n];
    for (let s = 0; s < 12; s++) {
      const t = s / 12, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map(k => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3)));
    }
  }
  return out;
}
