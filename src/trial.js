// One side of a comparison, in its own thread: one method, one seed, a fixed amount of learning time. lab.js runs two at once.
import { makeCircuit } from './f1.js';
import { testLap } from './live.js';
import { makeLearner, playerOf } from './rivals.js';

export function makeTrial(send, now = () => performance.now()) {
  let l = null, c = null, on = false, spent = 0, secs = 60, next = 0, best = 0, first = 0, row = null;
  /** The same test lap, scored the same way, whatever this side is paid. */
  function test(end) {
    const w = l.plain(), q = testLap(c, playerOf(l.kind, w, l.s.hidden, l.s.blind), l.pace); l.study(q); if (q.time && !first) first = spent; const news = q.time && (!best || q.time < best); if (news) best = q.time;
    send({ type: 'mark', secs: spent, decisions: l.decisions, points: q.points, time: q.time, took: q.took, done: q.done, mistakes: q.offs.length, best, first, news: !!news, crashes: row ? row.crashes : 0, end, brain: { kind: l.kind, w, hidden: l.s.hidden, blind: l.s.blind || null } });
  }
  return {
    get learner() { return l; },
    handle(m) { if (m.type === 'trial') { c = makeCircuit(m.data); l = makeLearner(m.kind, c, m.seed || 1, m.settings || {}); secs = m.secs || 60; spent = next = best = first = 0; on = true; test(false); } if (m.type === 'pause') on = false; },
    turn() {
      if (!on) return -1; const t = now(); let full = false; while (!full && now() - t < 14) full = l.collect(2); if (full) row = l.improve(); spent += Math.min(5, (now() - t) / 1000); // test laps don't count as learning time
      if (spent >= secs) { on = false; test(true); return -1; } if (full && spent >= next) { next = spent + secs / 60; test(false); } return 0;
    } };
}
