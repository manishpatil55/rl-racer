// The racing school's own thread, and the one that runs its races for the record. learn.js starts whichever is asked for.
import { makeCircuit } from './f1.js';
import { School, SCHOOL, LESSONS, TERMS, TRACE, racer } from './school.js';
import { League, stint } from './league.js';
import { Series } from './record.js';

/** Teaches one driver to race in every character. send(message, buffers): what the screen hears. */
export function makeSchool(send, now = () => performance.now()) {
  let l = null, on = false, spent = 0, last = 0, seen = 0, mind = 0, saved = 0, chart = null, sum = null, runs = 0;
  const pack = () => ({ pack: l.pack(), soft: l.soft && l.soft.slice(), w: l.brain().slice(), hidden: l.s.hidden, decisions: l.decisions, round: l.round, grown: l.grown, lesson: l.lesson, since: l.since, spent, seed: l.seed, chart: chart.pack() }), save = () => { saved = now(); send({ type: 'save', school: pack() }); };
  const brain = force => { const t = now(); if (!force && t - mind < 400) return; mind = t; const w = l.brain().slice(); send({ type: 'brain', w, hidden: l.s.hidden, decisions: l.decisions }, [w.buffer]); };
  const report = (force, up = false) => { const t = now(); if (!force && t - seen < 450) return; seen = t; send({ type: 'school', lesson: l.lesson, since: l.since, up, decisions: l.decisions, round: l.round, spent, on, chart: chart.view(), rate: l.decisions / Math.max(1, spent) }); };
  return {
    get learner() { return l; }, pack,
    handle(m) {
      if (m.type === 'school') {
        const f = m.from; l = new School(makeCircuit(m.data), m.seed || 1, m.settings || {}); chart = new Series(TRACE); if (f) { l.adopt(f.pack); l.soft = f.soft || null; l.decisions = f.decisions; l.round = f.round; l.grown = f.grown; l.goTo(f.lesson, f.since); chart.unpack(f.chart); spent = f.spent; } else { l.enrol(m.solo); spent = 0; } sum = null; runs = 0;
        on = true; last = saved = now(); brain(true); report(true);
      }
      if (!l) return; if (m.type === 'pause') { on = false; save(); report(true); } if (m.type === 'go') { on = true; last = now(); }
    },
    turn() {
      if (!on || !l) return -1; const t = now(); spent += Math.min(5, (t - last) / 1000); last = t; let full = false; while (!full && now() - t < 14) full = l.collect(4); if (!full) return 0;
      const q = l.improve().school, row = { offs: q.offs, touches: q.touches, passes: q.passes, bold: q.bold[1], shy: q.shy[1] }; TERMS.forEach((k, i) => { row[`pay-${k}`] = q.terms[i]; }); sum = sum || Object.fromEntries(TRACE.map(k => [k, 0])); for (const k of TRACE) sum[k] += row[k]; if (++runs === 5) { for (const k of TRACE) sum[k] /= runs; chart.push(l.decisions, sum); sum = null; runs = 0; }
      brain(false); report(q.up, q.up); if (now() - saved > 6000) save(); if (l.lesson === LESSONS.length - 1 && l.since >= SCHOOL.enough && !l.rang) { l.rang = true; on = false; save(); brain(true); report(true); send({ type: 'done' }); return -1; } return 0;
    } };
}
/** Races the characters against each other and drives each one alone, over and over, with learning switched off. */
export function makeLeague(send, now = () => performance.now()) {
  let g = null, todo = [], most = 0, sweep = [], shown = 0;
  return {
    handle(m) {
      if (m.type === 'stop') { g = null; return; } if (m.type !== 'league') return; const c = makeCircuit(m.data), brain = racer(m.w, m.hidden), p = m.profiles; g = new League(c, brain, p, { laps: m.laps || 2, seed: m.seed || 1 }); most = m.races || 48; sweep = [];
      todo = [...Object.keys(p).map(id => () => { g.solo[id] = stint(c, brain, p[id].traits, { cars: 10, laps: 2 }); }), ...[0, 0.25, 0.5, 0.75, 1].map(risk => () => { sweep.push({ risk, ...stint(c, brain, { ...m.sweep, risk }, { cars: 10, laps: 2, seed: 31 }) }); })];
    },
    turn() {
      if (!g) return -1; if (todo.length) { todo.shift()(); send({ type: 'table', table: g.table(), races: 0, of: most, sweep }); return 0; }
      const done = g.work(24); if (done && (now() - shown > 200 || g.races >= most)) { shown = now(); send({ type: 'table', table: g.table(), races: g.races, of: most, sweep }); } if (g.races >= most) { send({ type: 'measured', table: g.table(), races: g.races, sweep }); g = null; return -1; } return 0;
    } };
}
