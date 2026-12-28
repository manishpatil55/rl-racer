// Decides what the game may say about each lap. Runs the checks on data/agents/<slug>-quali.f32 and writes data/checked.json.
//   1. the lap is not quicker than the car's perfect lap            2. the driven path matches the steering and never needs more than the grip
//   3. distance = speed x time                                     4. a separate calculation, on the map, of how quickly that path can be driven
// How good the car is can only be measured to about 0.2 s a lap: that is how far apart different ways of working out its perfect lap
// come out. So a win needs a lap more than 0.2 s under the pole. Anything within 0.2 s, either side, is too close to call.
import { spawnSync } from 'node:child_process'; import { readFileSync, writeFileSync } from 'node:fs';
const at = f => new URL('../' + f, import.meta.url).pathname, J = f => JSON.parse(readFileSync(at(f))), out = {}, clock = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}`;
const only = process.argv.slice(2), run = (tool, t) => { const r = spawnSync('node', [at(`tools/${tool}.mjs`), at(`data/agents/${t}-quali.f32`)], { env: { ...process.env, TRACK: t }, encoding: 'utf8' }); if (r.status) throw new Error(`${t} ${tool}: ${r.stderr.slice(0, 300)}`); return r.stdout; }, num = (re, s) => { const m = re.exec(s); if (!m) throw new Error('cannot read ' + re); return m.slice(1).map(Number); };
const MARGIN = 0.2, old = (() => { try { return J('data/checked.json'); } catch { return {}; } })(); if (only.length) Object.assign(out, old);
for (const t of only.length ? only : Object.keys(J('data/agents/about.json'))) {
  const d = J(`data/${t}.json`), pole = Math.min(...d.laps.map(l => l.time)), b = run('bends', t), x = run('crosscheck', t), [lap] = num(/driver took ([\d.]+)/, x), [path, said] = num(/path ([\d.]+) m against speed x time ([\d.]+)/, b), [differ, worst] = num(/differ by ([\d.]+)% .* ([\d.]+)% at worst/, b), [grip] = num(/ever needs: ([\d.]+)%/, b), [road] = num(/agree to ([\d.]+) cm/, x);
  const views = [...x.matchAll(/^map .*path ([\d.]+), on/gm)].map(m => +m[1]), second = views.reduce((a, v) => a + v, 0) / views.length, bad = []; if (lap < d.ideal) bad.push(`quicker than the perfect lap ${d.ideal}`); if (Math.abs(path / said - 1) > 0.001) bad.push('distance does not add up'); if (worst > 5 || differ > 0.5) bad.push('path and steering disagree'); if (grip > 102) bad.push(`needs ${grip}% of the grip`); if (road > 15) bad.push('road and map disagree'); if (Math.abs(second - lap) > 0.35) bad.push(`second opinion ${second.toFixed(3)} is too far off`);
  const close = Math.abs(lap - pole) <= MARGIN;
  console.log(t.padEnd(12), clock(lap), 'pole', clock(pole), 'perfect', clock(d.ideal), 'second opinion', clock(second), `grip ${grip}%`, bad.length ? 'FAILS: ' + bad.join('; ') : close ? 'TOO CLOSE TO CALL' : lap < pole ? 'WINS' : 'behind the pole'); if (bad.length) { delete out[t]; continue; }
  const sum = `I checked the lap in ways that don’t trust the simulator: the path it drove matches its steering, never asks for more than ${Math.ceil(grip)}% of the car’s grip, and is slower than a perfect lap. A separate calculation on the map gives that path ${clock(second)}.`;
  out[t] = { time: lap, close, text: sum + (close ? ' But I can only measure how good the real car was to about 0.2 s a lap, and this gap is smaller than that. So it’s too close to call.' : '') };
}
writeFileSync(at('data/checked.json'), JSON.stringify(out, null, 1));
