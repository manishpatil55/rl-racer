// Moves finished drivers from training/ into data/agents/ and writes down honestly how much practice each had, read from the
// training logs. node tools/graduate.mjs [slug ...]
import { readFileSync, writeFileSync, readdirSync, copyFileSync, existsSync } from 'node:fs';
const root = new URL('../', import.meta.url).pathname, ROUND = 24576, J = f => JSON.parse(readFileSync(root + f)), about = existsSync(root + 'data/agents/about.json') ? J('data/agents/about.json') : {}, before = J('training/earlier.json');
const slugs = process.argv.slice(2).length ? process.argv.slice(2) : ['suzuka', 'monza', 'spa', 'silverstone', 'interlagos'];
for (const t of slugs) { const dir = root + `training/${t}/`, to = k => root + `data/agents/${t}-${k}.f32`; if (!existsSync(dir + 'now.f32')) { console.log(t, 'nothing yet'); continue; }
  let decisions = before.decisions[t], laps = before.laps[t]; for (const f of readdirSync(dir).filter(f => /^[1-4]-.*\.log$/.test(f))) { const text = readFileSync(dir + f, 'utf8'), tuned = /after (\d+) laps/.exec(text), rounds = [...text.matchAll(/^round +(\d+) +[\d.]+M/gm)].pop(); if (tuned) laps += +tuned[1]; else if (rounds) decisions += +rounds[1] * ROUND; }
  copyFileSync(dir + 'now.f32', to('quali')); if (existsSync(dir + 'race/last.f32')) copyFileSync(dir + 'race/last.f32', to('race')); let ages = about[t] && about[t].ages;
  if (!ages) { const saved = d => readdirSync(dir + d).map(f => +(/^r(\d+)\.f32$/.exec(f) || [])[1]).filter(Boolean), near = (d, v) => saved(d).reduce((b, x) => Math.abs(x - v) < Math.abs(b - v) ? x : b); ages = [['easy', 1, 0], ['easy', 12, 0], ['easy', 60, 0], ['real', 27, 2600]].map(([d, want, base], i) => { const r = near(d, want); copyFileSync(dir + `${d}/r${r}.f32`, to('age' + i)); return (base + r) * ROUND; }); }
  about[t] = { decisions, laps, ages }; console.log(t, JSON.stringify(about[t])); }
writeFileSync(root + 'data/agents/about.json', JSON.stringify(about, null, 1));
