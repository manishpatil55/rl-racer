// What does a blank car really learn under each recipe, and which field notes fire?
// node tools/recipes.mjs <recipe id or rules json> <seed> [road] [rounds]
import * as C from '../src/core.js';
import { Learner, exam } from '../src/ppo.js';
import { Notebook, RECIPES, habitOf } from '../src/lessons.js';
const [id, seed = '1', road = 'Snake', rounds = '45'] = process.argv.slice(2);
const rules = id[0] === '{' ? { ...C.RULES, ...JSON.parse(id) } : RECIPES.find(r => r.id === id).rules;
const l = new Learner(C.makeTrack(C.roundOff(C.ROADS[road])).track, rules, +seed), book = new Notebook(), out = [];
let trace = '';
for (let i = 1; i <= +rounds; i++) {
  while (!l.collect(64));
  const report = l.improve(), gen = { round: i, report, exam: exam(l.track, l.actor, rules) };
  trace += ({ race: 'R', park: 'P', crash: 'X' })[habitOf(gen)] || '.';
  for (const n of book.watch(gen, { rules })) out.push(`   ${i}: ${n.title || '(settled quietly: ' + n.habit + ')'}`);
}
console.log(`${id} seed ${seed}: ${trace}\n${out.join('\n')}`);
