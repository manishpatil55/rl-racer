// Teach a driver without the game, and write everything down.
//   node tools/practise.mjs suzuka --seed 1 --choices 4 --out runs/suzuka-1
// choices: how much practice, in millions. The folder gets log.jsonl (every round, test, exam, journal line and crash), driver.json (the best version) and summary.json.
import { readFileSync, mkdirSync, createWriteStream, writeFileSync } from 'node:fs';
import { makeTrainer } from '../src/learn.js';
import { openTrack } from '../src/tracks.js';
import { checkpoint, freeze } from '../src/drivers.js';
import { describe } from '../src/judge.js';
import { shape, circuitFrom, surprise, refine } from '../src/sketch.js';
import { makeRng } from '../src/core.js';
import { clockText, spell } from '../src/words.js';

const args = process.argv.slice(2), name = args[0] || 'suzuka', opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; }, seed = +opt('seed', 1), most = +opt('choices', 4) * 1e6, out = opt('out', ''), quiet = args.includes('--quiet');
const read = n => JSON.parse(readFileSync(new URL(`../data/${n}.json`, import.meta.url))), data = /^drawn/.test(name) ? { ...refine(circuitFrom(shape(surprise(makeRng(+name.slice(5) || 1)))), read('suzuka').car, 4), name } : read(name), t = openTrack(name, data, null);
let file = null; if (out) { mkdirSync(out, { recursive: true }); file = createWriteStream(`${out}/log.jsonl`); } // the stream writes in the background, so keeping notes doesn't slow the learning
const tidy = (k, v) => typeof v === 'number' && !Number.isInteger(v) ? +v.toPrecision(6) : v && v.buffer ? undefined : v;
const T = makeTrainer(() => {}, undefined, e => { if (file) file.write(JSON.stringify(e, tidy) + '\n'); if (e.type === 'journal' && !quiet) console.log(`${spell(e.spent).padStart(12)}  round ${String(e.round).padStart(5)}  ${e.text}`); });
const settings = opt('settings', '') ? JSON.parse(opt('settings', '')) : {}, t0 = performance.now(); T.handle({ type: 'start', data, corners: t.corners, seed, settings, target: t.holder.time, cut: t.mine ? 0 : t.holder.time * 1.07, ladder: t.mine ? [] : data.grid.map((g, i) => [i + 1, g[0], g[1]]), pace: 'flat' });
while (T.learner.decisions < most) if (T.turn() < 0) { if (T.judge.m.done && !args.includes('--on')) break; T.handle({ type: 'go' }); }
const s = T.state, l = T.learner, took = (performance.now() - t0) / 1000, sum = { track: name, seed, choices: l.decisions, rounds: l.round, runs: T.recorder.runs, crashes: s.crashes, seconds: +took.toFixed(1), best: s.best ? +s.best.time.toFixed(3) : null, target: t.holder.time, offPole: s.best ? +((s.best.time / t.holder.time - 1) * 100).toFixed(2) : null, first: s.first ? s.first.decisions : null, converged: T.judge.m.done, checks: T.judge.verdict.checks, versions: s.ages.map(a => ({ round: a.round, why: a.why, time: a.time, mistakes: a.mistakes })), settings: l.s };
if (out) { writeFileSync(`${out}/summary.json`, JSON.stringify(sum, null, 1)); const v = s.best ? { ...s.best, round: l.round, run: T.recorder.runs, why: 'best lap', mistakes: 0 } : s.ages[s.ages.length - 1]; writeFileSync(`${out}/driver.json`, freeze(checkpoint({ track: name, seed, settings: l.s, version: v }))); await new Promise(r => file.end(r)); }
if (quiet) console.log(JSON.stringify({ ...sum, checks: undefined, versions: undefined, settings: undefined })); else { console.log(`\n${sum.runs.toLocaleString('en')} tries, ${sum.crashes.toLocaleString('en')} crashes, ${(sum.choices / 1e6).toFixed(1)} million choices in ${spell(took)}. Best lap ${s.best ? `${clockText(s.best.time)}, ${sum.offPole}% off ${t.mine ? 'perfect' : 'pole'}` : 'none yet'}.`); console.log('Most common mistakes now:'); for (const g of T.recorder.worst()) { const d = describe(g, T.recorder.zones); console.log(`  ${d.where}, ${d.what}: ${d.share} of mistakes, ${d.now} of tries (was ${d.was}, ${g.trend})`); } for (const k of sum.checks) console.log(`  ${k.ok ? 'yes' : 'no '}  ${k.name}: ${k.value} (needs ${k.need})`); }
