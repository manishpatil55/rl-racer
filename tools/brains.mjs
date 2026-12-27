// Packs the trained drivers in data/agents/ into data/brains.json, driving every one of them again in the JavaScript simulator,
// which has the last word on lap times. data/agents/about.json says how much practice each had. node tools/brains.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { makeCircuit, flyingLap, F1_OBS } from '../src/f1.js'; import { Net } from '../src/ppo.js';
const at = f => new URL('../data/' + f, import.meta.url), J = f => JSON.parse(readFileSync(at(f))), out = {}, about = J('agents/about.json'), notes = existsSync(at('checked.json')) ? J('checked.json') : {};
const load = f => { const b = readFileSync(at('agents/' + f)), n = new Net([F1_OBS, 64, 64, 2]); n.p.set(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + n.p.length * 4))); return n; }, pack = n => Buffer.from(n.p.buffer, n.p.byteOffset, n.p.length * 4).toString('base64');
for (const [t, a] of Object.entries(about)) {
  const road = J(t + '.json'), c = makeCircuit(road), champ = load(`${t}-quali.f32`), lap = n => flyingLap(c, x => n.forward(x)), r = lap(champ); if (!r.time) throw new Error(t + ': the champion does not finish a lap');
  const race = existsSync(at(`agents/${t}-race.f32`)) ? load(`${t}-race.f32`) : null, note = notes[t], ok = !!note && Math.abs(note.time - r.time) < 5e-4; // a note only counts for the exact lap it was written about
  out[t] = { lap: +r.time.toFixed(3), q: { decisions: a.decisions, laps: a.laps, w: pack(champ) }, r: race ? { w: pack(race) } : null, ages: a.ages.map((g, i) => ({ decisions: g, w: pack(load(`${t}-age${i}.f32`)) })), verified: ok, close: ok && note.close, check: ok ? note.text : '' };
  console.log(t.padEnd(12), r.time.toFixed(3), 'pole', road.laps[0].time, 'perfect', road.ideal, ok ? 'checked' : 'NOT CHECKED', '| race driver', race ? lap(race).time.toFixed(2) : 'none', '| ages', a.ages.map((g, i) => { const q = lap(load(`${t}-age${i}.f32`)); return `${(g / 1e6).toFixed(2)}M ${q.time ? q.time.toFixed(1) + ' s' : q.dist.toFixed(0) + ' m'}`; }).join(', '));
}
writeFileSync(at('brains.json'), JSON.stringify(out)); console.log((JSON.stringify(out).length / 1024).toFixed(0), 'KB');
