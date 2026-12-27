// Everything the game knows about one circuit: the road, the real pole lap, the trained drivers and the corners.
import { makeCircuit, flyingLap, along, F1_OBS } from './f1.js';
import { Net } from './ppo.js';
import { makeCoach } from './sim.js';

export const DRIVERS = { 1: 'Verstappen', 4: 'Norris', 81: 'Piastri', 16: 'Leclerc', 12: 'Antonelli' };
export const FULL = { 1: 'Max Verstappen', 4: 'Lando Norris', 81: 'Oscar Piastri', 16: 'Charles Leclerc', 12: 'Kimi Antonelli' };
export const clockText = t => { const s = Math.max(0, t), m = Math.floor(s / 60 + 1e-9); return `${m}:${(s - m * 60).toFixed(3).padStart(6, '0')}`; };
export const signed = (t, d = 3) => (t < 0 ? '-' : '+') + Math.abs(t).toFixed(d);
/** Corner names and roughly where they are; each snaps to the tightest point nearby. */
const CORNERS = {
  suzuka: [['Turn 1', 690], ['Turn 2', 860], ['Esses', 1214], ['Dunlop', 1740], ['Degner 1', 2269], ['Degner 2', 2424], ['Hairpin', 2888], ['Spoon', 3918], ['130R', 4942], ['Casio Triangle', 5357]],
  monza: [['Rettifilo', 884], ['Curva Grande', 1303], ['Roggia', 2137], ['Lesmo 1', 2547], ['Lesmo 2', 2832], ['Ascari', 3900], ['Alboreto', 5089]],
  spa: [['La Source', 385], ['Raidillon', 1114], ['Les Combes', 2408], ['Bruxelles', 2987], ['Pouhon', 3866], ['Campus', 4525], ['Stavelot', 4930], ['Blanchimont', 6189], ['Bus Stop', 6728]],
  silverstone: [['Abbey', 375], ['Village', 869], ['The Loop', 1024], ['Brooklands', 1984], ['Luffield', 2158], ['Copse', 3113], ['Becketts', 3997], ['Stowe', 5061], ['Vale', 5491]],
  interlagos: [['Senna S', 364], ['Descida do Lago', 1413], ['Ferradura', 2017], ['Laranjinha', 2311], ['Pinheirinho', 2441], ['Bico de Pato', 2771], ['Mergulho', 3005], ['Junção', 3255]],
};

/** Turns recorded samples [time, distance, offset, speed m/s, pedal -1..1] into something you can ask about at any moment. */
export function makeReplay(c, rows, time) {
  const T = rows.map(r => r[0]), n = T.length, find = t => { let a = 0, b = n - 1; if (t <= T[0]) return 0; if (t >= T[n - 1]) return n - 2; while (b - a > 1) { const m = (a + b) >> 1; T[m] <= t ? a = m : b = m; } return a; };
  const bySpot = new Float64Array(c.n + 1); { let j = 1; for (let i = 0; i <= c.n; i++) { const s = i * c.ds; while (j < n - 1 && rows[j][1] < s) j++; const a = rows[j - 1], b = rows[j], u = Math.max(-1, Math.min(2, (s - a[1]) / (b[1] - a[1] || 1))); bySpot[i] = a[0] + (b[0] - a[0]) * u; } }
  const cr = (k, i, u) => { const p = j => rows[Math.max(0, Math.min(n - 1, j))][k], a = p(i - 1), b = p(i), d = p(i + 1), e = p(i + 2); return 0.5 * (2 * b + (d - a) * u + (2 * a - 5 * b + 4 * d - e) * u * u + (3 * b - a - 3 * d + e) * u * u * u); };
  const raw = t => { const i = find(t), u = Math.max(0, Math.min(1, (t - T[i]) / (T[i + 1] - T[i] || 1))), dt = T[i + 1] - T[i], a = rows[i], b = rows[i + 1]; const h = u * u * (3 - 2 * u); return { s: a[1] + (b[1] - a[1]) * u, n: dt > 0.05 ? cr(2, i, u) : a[2] + (b[2] - a[2]) * u, v: a[3] + (b[3] - a[3]) * u, pedal: a[4] + (b[4] - a[4]) * (dt > 0.05 ? h : u) }; };
  return { time, span: T[n - 1],
    at(t) { const p = raw(t), a = raw(t - 0.12), b = raw(t + 0.12), ds = b.s - a.s || 1, turn = Math.atan2(b.n - a.n, ds), k = along(c, c.k, p.s); p.turn = turn; p.ax = (b.v - a.v) / 0.24; p.ay = p.v * p.v * k; p.steer = Math.max(-0.35, Math.min(0.35, 3.6 * k * 1.15)); p.brake = Math.max(0, -p.pedal); p.gas = Math.max(0, p.pedal); p.drs = c.drs[Math.floor((((p.s / c.ds) % c.n) + c.n) % c.n)]; return p; },
    /** When was it at distance s of its lap? */
    timeAt(s) { const q = Math.max(0, Math.min(c.n - 1e-6, s / c.ds)), i = Math.floor(q); return bySpot[i] + (bySpot[i + 1] - bySpot[i]) * (q - i); } };
}

const unpack = w => { const b = atob(w), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Float32Array(u.buffer); };
export function driverFrom(w) { const net = new Net([F1_OBS, 64, 64, 2]); net.p.set(unpack(w).subarray(0, net.p.length)); return o => net.forward(o); }

/** A trained driver's own flying lap, driven now, in this page. */
export function driveLap(c, brain) { const r = flyingLap(c, brain, true); if (!r.time) return { failed: true, dist: r.dist, rows: r.rows, replay: makeReplay(c, r.rows, 0), time: 0 }; const rows = r.rows.filter(q => q[1] > c.length - 90 && q[1] < 2 * c.length + 240).map(q => [q[0] - r.start, q[1] - c.length, q[2], q[3], q[4]]); return { rows, time: r.time, replay: makeReplay(c, rows, r.time), dist: r.dist }; }

export function openTrack(slug, data, brains) {
  const c = makeCircuit(data), lap = data.laps[0], realRows = lap.rows.map(r => [r[0], r[1], r[2], r[3] / 3.6, r[5] ? -1 : r[4] / 100]), real = makeReplay(c, realRows, lap.time), race = driverFrom((brains.r || brains.q).w), ai = driveLap(c, driverFrom(brains.q.w));
  const N = data.best, V = data.bestV; // the fastest line the road allows: the coach, the painted line and lost cars use it
  const corners = (CORNERS[slug] || []).map(([name, s0]) => { let s = s0, m = 0; for (let d = -30; d <= 30; d += 5) { const k = Math.abs(along(c, c.k, s0 + d)); if (k > m) { m = k; s = s0 + d; } } return { name, s, k: along(c, c.k, s) }; });
  const brakes = []; { let on = -1; for (let i = 0; i < realRows.length; i++) { const r = realRows[i]; if (r[4] < -0.5 && on < 0) on = i; if (on >= 0 && r[4] >= -0.5) { const a = realRows[on]; if (a[3] > 55 && a[3] - r[3] > 22 && r[1] < c.length) { let m = 0; for (let d = -30; d < 90; d += 5) { const k = along(c, c.k, r[1] + d); if (Math.abs(k) > Math.abs(m)) m = k; } brakes.push({ s: r[1] + 5, k: m }); } on = -1; } } }
  return { slug, name: data.name, c, data, real, ai, race, line: N, speeds: V, coach: makeCoach(c, N, V), corners, brakes, holder: { number: lap.driver, name: DRIVERS[lap.driver], full: FULL[lap.driver], time: lap.time }, others: data.laps.slice(1).map(l => ({ name: DRIVERS[l.driver], time: l.time })), top: Math.max(...V), verified: !!brains.verified };
}
