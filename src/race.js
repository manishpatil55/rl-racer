// Runs an event: you, the trained drivers and everything that happens between you. No graphics in here, so it can be tested.
import { along, senseF1, stepF1, newF1, F1_OBS, F1_EVERY, F1_LOCK, F1_OVER, G } from './f1.js';
import { senseRace, R_OBS } from './school.js';
import { HOUSE } from './league.js';
import { stepSim, newSim, road, surfaceAt, SURFACES, HELP } from './sim.js';
import { makeLife, stepLife, stepDay, wearIt, fitTyres, radio, rainTyre, TYRES } from './life.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v, DT = 1 / 60;
export const PIT = { from: -300, stop: -70, to: 210, speed: 80 / 3.6, off: 7 }; // metres from the line; 80 km/h limit; metres right of the white line
/** The trained drivers. eye: how far (m) they misjudge where they are; push: how hard they lean on the tyres. */
export const FIELD = [
  { name: 'Gamma', note: 'thinks far ahead', colour: 0xffb300, eye: 0.8, tyre: 'medium' }, { name: 'Lambda', note: 'smooth, kind to tyres', colour: 0x0f9d74, eye: 1.0, tyre: 'hard' },
  { name: 'Delta', note: 'learns from every error', colour: 0x7a3fd0, eye: 1.3, tyre: 'medium' }, { name: 'Theta', note: 'all weights, no fear', colour: 0x18a0c8, eye: 1.6, tyre: 'soft' }, { name: 'Epsilon', note: 'still likes to explore', colour: 0xe8622a, eye: 2.4, tyre: 'soft' },
];
/** Highest road speed in each gear, stretched to the circuit's top speed. */
export const gearing = top => [27, 37, 47, 57, 66, 75, 84, 93].map(v => v * Math.max(1, top / 90));

export function makeRace({ c, brain, line, coach, day, kind = 'race', laps = 3, field = [], me = null, tops, rnd = Math.random, start = null, end = null, wearRate = 1 }) {
  const N01 = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(6.2832 * rnd()), race = { kind, laps, day, t: 0, clock: 0, state: 'grid', cars: [], lights: 0, over: false, events: [] }, solo = kind !== 'race';
  const say = (type, data = {}) => race.events.push({ type, ...data });
  const add = (o, i) => { const s = start ? start.s : solo ? -260 : -9 - i * 8.5, n = start ? start.n : solo ? along(c, line, s) : i & 1 ? -2.6 : 2.6, v = start ? start.v : solo ? 62 : 0;
    const life = makeLife(o.tyre, { fuel: solo ? 6 : 8 + laps * 1.7, warm: solo ? 0.93 : 0.35, rate: solo ? 1 : wearRate, quali: solo, luck: solo ? 1 : rnd() }), k = { ...o, i, life, lap: 0, laps: [], lapStart: 0, time: 0, best: 0, done: false, place: i + 1, gap: 0, strikes: 0, wasOut: false, penalty: 0, pit: null, box: false, stops: 0, react: 0.2 + 0.04 * N01() + (o.me ? 0 : 0), err: 0, errV: 0, lost: false, tow: 0, dirty: 0, pull: 0, hit: 0, act: [0, 0], bumps: 0, out: false, touched: {}, harmed: null, obs: new Float32Array(o.racer ? R_OBS : F1_OBS), ax: 0, ay: 0, tick: i };
    k.p = o.me ? newSim(c, s, n, Math.max(v, 0.01)) : newF1(s, n, v); if (o.me) k.p.s = s; return k; };
  const order = [...field]; if (me) order.splice(solo ? 0 : Math.min(field.length, me.grid ?? field.length), 0, { ...me, me: true }); order.forEach((o, i) => race.cars.push(add(o, i))); race.me = race.cars.find(k => k.me) || null;
  let bodies = race.cars.map(k => k.p); /** The wing flap may only open within a second of the car ahead, once the leader has done a lap, and never on a wet road. */
  const air = () => { const dry = day.wet < 0.15, may = dry && race.cars.some(k => k.lap > 1); if (may !== !!race.drs) { race.drs = may; if (me && race.state !== 'grid') say('radio', { text: may ? 'DRS is on. Get within a second of the car ahead.' : 'The road is too wet. DRS is off.' }); } for (const p of bodies) { if (p.away) continue; p.flap = 0; if (!may) continue; for (const q of bodies) if (q !== p && !q.away) { const d = ((q.s - p.s) % c.length + c.length) % c.length; if (d > 0 && d < Math.max(12, p.v)) { p.flap = 1; break; } } } };
  if (solo) race.state = 'go'; else race.hold = 4.6 + rnd() * 2;

  /** Penalties for driving into people, the same for everybody: five seconds for every third touch, ten for pushing somebody off. */
  function blame(by, to, rush) {
    if (by.touched[to.i] > race.clock - 1) { by.touched[to.i] = race.clock; return; } by.touched[to.i] = race.clock; to.harmed = { by, t: race.clock }; if (rush < 1.5) return; // brushing past is racing
    if (++by.bumps % HOUSE.bumps === 0 && !by.done) { by.penalty += HOUSE.bump; say('bump', { car: by }); }
  }
  function drive(k, dt) { // a trained driver
    const p = k.p, L = along(c, c.left, p.s), R = -along(c, c.right, p.s), out = p.n > L - 0.2 || p.n < R + 0.2; if (out && p.v > 4) { if (!k.lost && k.harmed && race.clock - k.harmed.t < 1.5 && !k.harmed.by.done) { k.harmed.by.penalty += HOUSE.push; say('pushed', { car: k.harmed.by, on: k }); k.harmed = null; } k.lost = true; } else if (k.lost && p.n < L - 1.4 && p.n > R + 1.4 && Math.abs(p.turn) < 0.12) k.lost = false;
    if (k.tick++ % F1_EVERY === 0) {
      const eye = k.eye * (1 + 0.8 * k.dirty + 0.6 * k.life.tired + (race.day.rain > 0.3 ? 0.4 : 0)); k.errV += (-k.errV * 0.9 - k.err * 0.5) / 15 + N01() * eye * 0.24; k.err = clamp(k.err + k.errV / 15, -3 * eye, 3 * eye);
      const see = { ...p, s: p.s + k.err, n: p.n - k.pull }, a = k.racer ? k.racer(senseRace(c, bodies, k.i, k.traits, k.obs, { s: k.err, n: 0 })) : (k.brain || brain)(senseF1(c, see, k.obs)); k.act = [clamp(a[0], -1, 1), clamp(a[1], -1, 1)];
      if (k.lost) { const d = 9 + p.v * 0.45, aim = clamp(p.n * 0.25, -2, 2), turn = Math.atan2(aim - p.n, d) - p.turn, w = 2 * Math.sin(turn) / d + along(c, c.k, p.s + d * 0.4), most = Math.min(F1_LOCK, c.car.mu * p.grip * (G + c.car.cL * p.v * p.v) / Math.max(p.v * p.v, 1)), want = Math.min(0.75 * coach.pace(p.s + p.v * 0.4, k.life.grip), 45 * k.life.grip); k.act = [clamp(w / most / F1_OVER, -1, 1), clamp((want - p.v) * 0.25, -1, 0.8)]; }
      if (k.follow && !k.racer) k.act[1] = Math.min(k.act[1], k.follow);
    }
    wearIt(p, k.life); p.drag = k.life.drag; const land = SURFACES[surfaceAt(c, p.s, p.n)]; p.grip *= land.grip; const was = p.v; if (p.v < 45) k.act[0] = k.act[0]; stepF1(c, p, k.act[0], k.act[1], dt); if (was < 3.01 && k.act[1] <= 0) p.v = 0.01; p.v = Math.max(0.01, p.v - (land.drag * p.v / (p.v + 2)) * dt);
    k.hit = 0; const wl = L + 10.8, wr = R - 10.8; if (p.n > wl || p.n < wr) { p.n = clamp(p.n, wr, wl); k.hit = Math.abs(p.v * Math.sin(p.turn)); p.turn *= -0.2; p.v *= 1 - Math.min(0.5, k.hit * 0.03); if (k.hit > 15 && !solo && !k.done) { k.out = true; say('out', { car: k }); } }
    k.ax = (p.v - was) / dt; k.ay = p.v * p.v * p.k; k.x = null; const spare = p.load; k.slide = [spare * 0.95, Math.min(1.1, spare * 0.92 + Math.max(0, k.act[1]) * (p.v < 45 ? 0.3 : 0))];
    stepLife(k.life, race.day, { v: p.v, ax: k.ax, ay: k.ay, slideF: k.slide[0], slideR: k.slide[1], gas: Math.max(0, k.act[1]), brake: Math.max(0, -k.act[1]), heading: along(c, c.h, p.s) + p.turn, tow: k.tow, dirty: k.dirty, hit: k.hit }, dt);
  }
  function steerMe(k, input, help, dt) { // you
    const p = k.p, line2 = coach, sm = { ...input }; const feel0 = Math.min(1.02, Math.min(k.life.gripF, k.life.gripR)); if (help.steer) { const g = clamp(line2.steer(p) / feel0, -1, 1), mine = Math.abs(input.steer); sm.steer = clamp(input.steer * (1 - 0.35 * help.steer) + g * (1 - 0.6 * mine), -1, 1); }
    const feel = feel0 * Math.min(1, 0.6 + 0.4 * k.life.brakes); if (help.brake) { const b = line2.brake(p, feel); if (b > 0.02) { sm.gas = 0; sm.brake = Math.max(sm.brake, b); } }
    if (help.brake) { const lead = race.cars.find(o => o !== k && !o.pit && o.p.s > p.s && o.p.s - p.s < 6 + p.v * 0.8 && Math.abs(o.p.n - p.n) < 2.3 && race.cars.every(z => z === k || z === o || z.pit || z.p.s <= p.s || z.p.s >= o.p.s || Math.abs(z.p.n - p.n) >= 2.3)); // and it sees the car in front
      if (lead) { const room = Math.max(0.1, lead.p.s - p.s - 6.5), rush = p.v - lead.p.v; if (rush > 0) { const need = rush * rush / (2 * room) / 28; if (need > 0.35) { sm.gas = 0; sm.brake = Math.max(sm.brake, clamp(need, 0, 1)); } } else if (room < 1.5) sm.gas = Math.min(sm.gas, 0.4); } }
    const v0x = p.ax; stepSim(c, p, sm, help, tops, dt, k.life); k.hit = p.hit; k.ax = p.ax; k.ay = p.ay; const lock = help.abs ? false : p.spin[0] < 2 && p.v > 10 && sm.brake > 0.3;
    stepLife(k.life, race.day, { v: p.v, ax: p.ax, ay: p.ay, slideF: Math.max(p.slide[0], p.slide[1]), slideR: Math.max(p.slide[2], p.slide[3]), gas: sm.gas, brake: sm.brake, heading: p.head, boost: input.boost, tow: k.tow, dirty: k.dirty, hit: p.hit, locked: lock }, dt); if (p.hit > 3) say('hit', { by: p.hit }); k.shown = sm; if (lock) say('lock');
    const w = p.on.every(q => q !== 'road') && p.n * Math.sign(p.n) > 0 && (p.n > along(c, c.left, p.s) + 0.95 || p.n < -along(c, c.right, p.s) - 0.95); if (w && !k.wasOut) { k.wasOut = true; k.dirtyLap = true; k.strikes++; if (!solo && k.strikes >= 4) { k.penalty += 5; say('penalty', { strikes: k.strikes }); } else say('strike', { strikes: k.strikes }); } if (!w && Math.abs(p.n) < along(c, c.left, p.s)) k.wasOut = false;
  }
  function inPits(k, dt) { // drives itself at the limit, stops, leaves on fresh tyres
    const q = k.pit, L = c.length, x = k.p.s - q.base, target = -along(c, c.right, k.p.s) - PIT.off; let v = k.p.v; const goal = q.wait > 0 && x >= PIT.stop - 0.5 ? 0 : x < PIT.stop && q.wait > 0 ? Math.min(PIT.speed, Math.sqrt(2 * 9 * Math.max(0, PIT.stop - x)) + 0.3) : PIT.speed; v += clamp(goal - v, -38 * dt, 9 * dt); if (x >= PIT.stop - 0.5 && q.wait > 0) { v = 0; q.wait -= dt; if (!q.done) { q.done = true; say('stop', { car: k, secs: q.wait + dt }); } if (q.wait <= 0) { fitTyres(k.life, q.tyre); k.life.wing = 0; k.tyre = q.tyre; k.stops++; say('released', { car: k }); } }
    const blend = clamp(Math.min((x - PIT.from) / 70, (PIT.to - x) / 70), 0, 1), e = blend * blend * (3 - 2 * blend), base = clamp(q.n0, -4, 4), n = base * (1 - e) + target * e, s = k.p.s + v * dt; if (k.me) { const r = road(c, s), was = k.p.n; const z = newSim(c, s, n, Math.max(v, 0.01)); z.s = s; Object.assign(k.p, z); k.p.head += Math.atan2(n - was, Math.max(0.05, v * dt)) * 0.8; k.p.turn = 0; } else Object.assign(k.p, { s, n, v: Math.max(v, 0.01), turn: 0, k: 0, off: false });
    k.ax = 0; k.ay = 0; k.hit = 0; stepLife(k.life, race.day, { v, ax: 0, ay: 0, slideF: 0, slideR: 0, gas: v > 1 ? 0.2 : 0.05, brake: 0, heading: 0 }, dt); if (x > PIT.to) { k.pit = null; k.lost = false; }
  }
  /** A wreck: it stops where it is, and the others race on. */
  function wreck(k, dt) { const p = k.p; p.v = Math.max(0.01, p.v - 16 * dt); p.s += p.v * dt; p.turn += p.v * 0.02 * dt; p.pedal = 0; k.ax = k.ay = k.hit = 0; }
  const phase = s => { const L = c.length; let x = s % L; if (x < 0) x += L; return x > L / 2 ? x - L : x; };
  function bestTyre(k) { return rainTyre(race.day) || (TYRES[k.tyre].best > 80 && k.life.rear.wear < 0.5 ? k.tyre : 'medium'); }

  race.step = (input, helpName = 'normal', dt = DT) => {
    race.t += dt; stepDay(race.day, dt); if (race.over && solo) return;
    if (race.state === 'grid') { race.lights = Math.min(5, Math.floor(race.t / 0.8)); if (race.t > race.hold) { race.state = 'go'; race.lights = 0; race.went = race.t; say('go'); } else { const k = race.me; if (k && input.gas > 0.2 && race.lights === 5) { k.jump = (k.jump || 0) + dt; } return; } }
    race.clock += dt; const cars = race.cars; if (!solo) { bodies = cars.map(k => { k.p.away = !!(k.pit || k.out); return k.p; }); air(); } else if (day.wet >= 0.15) cars[0].p.flap = 0;
    for (const k of cars) { // air, room and neighbours
      k.tow = k.dirty = 0; k.follow = 0; let pull = 0; k.near = 99; for (const o of cars) { if (o === k || o.pit || k.pit || o.out || k.out) continue; const d = o.p.s - k.p.s, dn = o.p.n - k.p.n; if (d > 1 && d < 95) { const beside = Math.exp(-((dn / 2.4) ** 2)); k.tow = Math.max(k.tow, beside * Math.exp(-d / 45)); k.dirty = Math.max(k.dirty, beside * Math.min(1, 1.5 * Math.exp(-d / 18))); }
        if (d > 0 && d < 60) k.near = Math.min(k.near, d); if (!k.me && d > 0 && d < 9 + k.p.v * 0.35 && Math.abs(dn) < 2.6) { const side = o.p.n > 0 ? -1 : 1, room = side > 0 ? along(c, c.left, k.p.s) - o.p.n : along(c, c.right, k.p.s) + o.p.n; if (room > 2.6) pull = side * Math.min(2, room - 1.6); const close = k.p.v - o.p.v; if (d < 6.2 + Math.max(0, close) * 0.55 && Math.abs(dn) < 1.9) k.follow = close > 0.5 ? -clamp(close / 8, 0.15, 1) : 0.25; } }
      if (k.pull !== undefined && !k.me) k.pull += clamp(pull - k.pull, -2.2 * dt, 2.2 * dt); }
    const help = typeof helpName === 'string' ? HELP[helpName] : helpName;
    for (const k of cars) {
      if (race.state === 'go' && !solo && race.clock < k.react && !k.me) continue; const was = k.p.s, x0 = phase(was);
      if (!solo && !k.pit && !k.done && x0 < PIT.from && phase(was + k.p.v * dt) >= PIT.from && k.lap >= 1 && k.lap < laps + (k.me ? 1 : 0)) { if (!k.me) { const want = bestTyre(k), wrong = (TYRES[k.tyre].best > 80) !== (TYRES[want].best > 80); k.box = (wrong && laps - k.lap >= 1 && (race.day.wet > 0.12 || race.day.rain > 0.3 || race.day.wet < 0.08 && race.day.rain < 0.05 || rnd() < 0.5)) || k.life.rear.wear > 0.97 || (k.life.wing > 0.5 && laps - k.lap >= 2); k.want = want; }
        if (k.box) { const slow = rnd(); k.pit = { base: Math.round((was - PIT.from) / c.length) * c.length, n0: k.p.n, wait: slow < 0.85 ? 2.1 + rnd() * 0.7 : slow < 0.97 ? 3.2 + rnd() * 2 : 7 + rnd() * 6, tyre: k.want || bestTyre(k) }; k.box = false; say('pit', { car: k }); } }
      if (k.pit) inPits(k, dt); else if (k.me && !k.done) steerMe(k, input, help, dt); else if (k.me) steerMe(k, { steer: coach.steer(k.p), gas: k.p.v < 45 ? 0.4 : 0, brake: coach.brake(k.p) }, HELP.easy, dt); else { if (k.done) k.follow = k.p.v > 50 ? -0.2 : 0.3; if (k.out) wreck(k, dt); else drive(k, dt); }
      const L = c.length, now = k.p.s, at = m => race.clock - dt * clamp((now - m) / Math.max(1e-6, now - was), 0, 1);
      if (end !== null) { if (was < end && now >= end && !k.done) { k.done = true; k.time = at(end); if (k.me) { race.over = true; say('finish', { car: k }); } } continue; }
      const line = k.lap * L; if (was < line && now >= line) { const t = at(line); if (k.lap > 0) { const lt = t - k.lapStart; k.laps.push(lt); if (!k.best || lt < k.best) k.best = lt; say('lap', { car: k, time: lt, clean: !k.dirtyLap }); } k.lapStart = t; k.lap++; k.dirtyLap = false; if (solo && k.lap === 1 && k.me) say('start'); if (k.lap > laps && !k.done) { k.done = true; k.time = t + k.penalty; say('finish', { car: k }); if (solo && k.me) race.over = true; } }
    }
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) { const a = cars[i], b = cars[j]; if (a.pit || b.pit || a.out || b.out || a.spectre || b.spectre) continue; const d = b.p.s - a.p.s, dn = b.p.n - a.p.n; if (Math.abs(d) > 5.3 || Math.abs(dn) > 1.95) continue; // contact
      const deep = 1.95 - Math.abs(dn), sgn = Math.sign(dn) || 1, front = d > 0 ? b : a, back = d > 0 ? a : b, rush = back.p.v - front.p.v; if (Math.abs(d) > 4 && Math.abs(dn) < 1.5) { if (rush > 0) { blame(back, front, rush); const m = (back.p.v + front.p.v) / 2; if (back.me) { back.p.vx *= Math.max(0.5, m * 0.98 / Math.max(back.p.v, 1)); back.p.v = m * 0.98; } else back.p.v = m * 0.98; if (front.me) { front.p.vx += rush * 0.3; } else front.p.v = m; if (rush > 5) back.life.wing = Math.min(1, back.life.wing + rush * 0.02); if (a.me || b.me) say('touch', { by: rush }); } }
      else { const nudge = (k, by) => { if (k.me) { const r = road(c, k.p.s); k.p.x += -r.ty * by; k.p.y += r.tx * by; k.p.vy += by * 4; } else k.p.n += by; }; const va = a.p.v * Math.sin(a.p.turn) * sgn, vb = -b.p.v * Math.sin(b.p.turn) * sgn; if (va >= vb) blame(a, b, va + vb); else blame(b, a, va + vb); nudge(a, -sgn * deep * 0.12); nudge(b, sgn * deep * 0.12); if ((a.me || b.me) && deep > 0.35) say('touch', { by: 3 }); } }
    const rank = [...cars].sort((a, b) => (a.out - b.out) || (b.done - a.done) || (a.done ? a.time - b.time : b.p.s - a.p.s)); rank.forEach((k, i) => { k.place = i + 1; k.gap = i ? (rank[0].done && k.done ? k.time - rank[0].time : (rank[0].p.s - k.p.s) / Math.max(20, k.p.v)) : 0; }); race.rank = rank;
    if (race.me && !race.me.pit && !race.me.done) { const m = radio(race.me.life, race.day); if (m) say('radio', { text: m }); }
    if (!solo && race.me && race.me.done && !race.over) { race.after = (race.after || 0) + dt; if (race.after > 3 || cars.every(k => k.done || k.out)) race.over = true; } else if (!race.me && cars.every(k => k.done || k.out)) race.over = true;
  };
  const KEEP = ['p', 'life', 'lap', 'laps', 'lapStart', 'time', 'best', 'done', 'strikes', 'wasOut', 'penalty', 'pit', 'box', 'stops', 'err', 'errV', 'lost', 'pull', 'act', 'dirtyLap', 'tyre', 'tick', 'bumps', 'out'];
  race.save = () => JSON.stringify({ t: race.t, clock: race.clock, day: { ...race.day, rnd: 0 }, cars: race.cars.map(k => Object.fromEntries(KEEP.map(q => [q, k[q]]))) });
  race.load = text => { const d = JSON.parse(text), r = race.day.rnd; race.t = d.t; race.clock = d.clock; Object.assign(race.day, d.day); race.day.rnd = r; if (race.day.arrives === null) race.day.arrives = 1e9; d.cars.forEach((k, i) => { for (const q of KEEP) if (!(q in k)) delete race.cars[i][q]; Object.assign(race.cars[i], k); }); race.over = false; race.rewound = true; };
  return race;
}
