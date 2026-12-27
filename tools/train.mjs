// Train one car without a browser and report what it really does.
// node tools/train.mjs <road> <seed> <rounds> '<rules json>' [name]
import * as C from '../src/core.js';
import { Learner, exam, SETTINGS } from '../src/ppo.js';

const [roadName = 'Bean', seed = '1', rounds = '60', rulesText = '{}', name = ''] = process.argv.slice(2);
const track = roadName === 'random' ? C.surpriseRoad(C.makeRng(+seed + 100)) : C.makeTrack(C.roundOff(C.ROADS[roadName])).track;
const rules = { ...C.RULES, ...JSON.parse(rulesText) };
const l = new Learner(track, rules, +seed, { ...SETTINGS, ...JSON.parse(process.env.SET || '{}') });
const began = Date.now(), log = [];
let firstLap = 0, firstLapAt = 0, best = Infinity, r, rep;
for (let i = 1; i <= +rounds; i++) {
  if (process.env.SCHOOL) l.changeRoad(C.surpriseRoad(C.makeRng(+seed * 1000 + i)));
  while (!l.collect(32));
  rep = l.improve();
  r = exam(track, l.actor, rules);
  if (r.laps >= 1 && !firstLap) { firstLap = i; firstLapAt = (Date.now() - began) / 1000; }
  if (r.lapTime) best = Math.min(best, r.lapTime);
  if (i === 1 || i % Math.ceil(+rounds / 6) === 0) log.push(`${i}:${(r.dist / 5).toFixed(0)}m${r.crashed ? 'x' : ''}`);
}
const secs = (Date.now() - began) / 1000;
let strange = 0;
for (let i = 0; i < 10; i++) if (exam(C.surpriseRoad(C.makeRng(900 + i)), l.actor, rules).laps >= 1) strange++;
console.log([`${name || roadName} s${seed}`, `lap@${firstLap || '-'} (${firstLapAt.toFixed(1)}s)`, `best ${best === Infinity ? '-' : best.toFixed(1) + 's'}`,
  `end ${(r.dist / 5).toFixed(0)}m ${r.crashed ? 'CRASH' : 'ok'} ${r.laps.toFixed(2)} laps top ${(r.top * 0.72).toFixed(0)}km/h`,
  `pts/s ${rep.pointsPerSec.toFixed(2)} m/s ${rep.metresPerSec.toFixed(1)} crashes ${rep.crashes}`,
  `straight ${rep.straight.toFixed(0)} bend ${rep.bend.toFixed(0)}`, `spread ${rep.spread.map(v => v.toFixed(2))}`,
  `unseen ${strange}/10`, `${(process.cpuUsage().user / 1000 / +rounds).toFixed(0)}ms cpu/round`, log.join(' ')].join(' | '));
