// Is it getting better, is something wrong, and is it finished? Plain rules over the numbers record.js keeps, so each one can be tested on its own.
// They are rules of thumb with thresholds picked by hand. "Converged" here means it has stopped finding time, not that nobody could go quicker.
import { smooth, SAID } from './record.js';
import { clockText } from './words.js';

/** Every threshold in one place. Change them here, or pass your own to new Judge(...). */
export const RULES = {
  solvedFrom: 0.2, solvedTo: 0.03, solvedTests: 4, back: 0.15,   // a corner is solved when its crash rate falls from above 20% to under 3% and four test laps in a row get through; it is back above 15%
  everySeconds: 5, everyFine: 1,                                 // lap times worth a line: every 5 s, then every second once it is quick enough to race
  crawl: 75, crawlRounds: 3,                                     // km/h under which practice counts as crawling
  patience: 1.5e6, share: 0.25, gain: 0.002,                     // converged: no gain of 0.2% in the last 1.5 million choices, or the last quarter of all practice if that is longer
  exams: 3, pass: 0.8, still: 0.02,                              // ...while the last three exams were at least 4 laps out of 5 clean, and rounds change the driver by less than this (KL)
  klMost: 0.06, valueJump: 4, numb: 0.12,                        // warnings: one round moved it too far; the critic's error jumped; it has almost stopped trying things
};
export const STAGES = ['Random numbers', 'Staying on the road', 'Learning the corners', 'Linking a whole lap', 'Finding time', 'Quick enough to race', 'Converged enough'];
/** Which stage a driver is at, from its test laps alone. */
export function stageOf({ round, mistakes, firstMistakes, best, cut, done, crawling }) { if (done) return 6; if (best) return cut && best <= cut ? 5 : 4; if (!round) return 0; if (crawling) return 1; if (mistakes <= 3) return 3; return mistakes < firstMistakes * 0.6 ? 2 : 1; }

const last = (a, n) => a.slice(Math.max(0, a.length - n)), avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0, pct = v => `${Math.round(v * 100)}%`, millions = v => v >= 1e6 ? `${(v / 1e6).toFixed(1)} million` : `${Math.round(v / 1e3)},000`;

/** Has it stopped improving? Returns the answer and the evidence, so nobody has to take it on trust. bests: [[choices, time]…] each time the best lap improved. */
export function converged({ decisions, bests, exams, kls }, rules = RULES) {
  const need = Math.max(rules.patience, decisions * rules.share), from = decisions - need, now = bests.length ? bests[bests.length - 1][1] : 0; let then = 0; for (const [d, t] of bests) if (d <= from) then = t; const gain = then ? (then - now) / then : 1, recent = last(exams, rules.exams), kl = avg(last(kls, 20));
  const checks = [
    { name: 'No quicker for a while', ok: !!then && gain < rules.gain, value: !now ? 'no clean lap yet' : then ? `${(gain * 100).toFixed(2)}% quicker over the last ${millions(need)} choices` : `too soon: needs ${millions(need)} choices after a clean lap`, need: `under ${rules.gain * 100}%` },
    { name: 'Passes the exam', ok: recent.length >= rules.exams && recent.every(e => e.clean / e.of >= rules.pass), value: recent.length ? recent.map(e => `${e.clean}/${e.of}`).join(', ') : 'none sat', need: `${Math.ceil(rules.pass * 5)} of 5 laps clean, ${rules.exams} times running` },
    { name: 'Settled down', ok: kls.length >= 20 && kl < rules.still, value: kls.length ? `each round changes it by ${kl.toFixed(4)}` : 'no rounds yet', need: `under ${rules.still}` },
  ]; return { done: checks.every(k => k.ok), checks };
}
/** Practice going up while test laps stand still: it is getting better at practising, not at driving. */
export function illusion(practice, test) { const n = Math.min(practice.length, test.length); if (n < 24) return false; const p = smooth(last(practice, 24), 5), t = smooth(last(test, 24), 5), a = p[7], b = p[23], c = t[7], d = t[23]; return b - a > 0.06 * Math.abs(a) && d - c < 0.005 * Math.abs(c); }
/** Four warning lights. Each says what it watches and whether to worry. */
export function guards({ round, updates, kmh, crash, best, start, practice, test }, rules = RULES) {
  const u = updates[updates.length - 1]; if (!u) return []; const past = last(updates, 30).slice(0, -3).map(k => k.value).sort((a, b) => a - b), usual = past.length > 8 ? past[Math.floor(past.length / 2)] : Infinity, recent = avg(last(updates, 3).map(k => k.value)), nudge = Math.max(...u.spread) / start;
  const list = [
    ['step', 'Step size', u.moved > rules.klMost, 'Each round changes it a little.', 'The last round changed the driver a lot at once. Big steps can wreck what it knows.'],
    ['critic', 'The critic', recent > usual * rules.valueJump && u.explained < 0.5, 'Its guesses are holding up.', 'The critic’s guesses are suddenly far worse, so good and bad choices get mixed up.'],
    ['nudges', 'Curiosity', !best && nudge < rules.numb, best ? 'Smaller nudges as it settles, as planned.' : 'Still trying new things.', 'It has almost stopped trying new things and still can’t finish a lap.'],
    ['loophole', 'Loopholes', !best && round > rules.crawlRounds && kmh < rules.crawl && crash < 0.6, 'It earns its points by driving.', 'It has found that crawling rarely crashes. That’s a loophole in the pay, not driving.'],
    ['real', 'Real progress', illusion(practice, test), 'Test laps back up what practice says.', 'Practice looks better but test laps don’t. Trust the test laps.'],
  ]; return list.map(([id, name, bad, fine, text]) => ({ id, name, ok: !bad, text: bad ? text : fine }));
}

/** Watches one driver from its first round and writes the journal. */
export class Judge {
  /** ladder: [[place, name, time]…] of real laps, quickest first; cut: the slowest time allowed to race, 0 if there is none. */
  constructor({ zones, length, target, cut = 0, ladder = [], start = 0.5, rules = {} }, saved = null) {
    this.zones = zones; this.L = length; this.target = target; this.cut = cut; this.ladder = ladder; this.start = start; this.rules = { ...RULES, ...rules }; this.updates = []; this.practice = []; this.test = []; this.clean = zones.map(() => 0); this.last = 0; this.verdict = { done: false, checks: [] }; this.guards = []; this.stage = 0;
    this.m = { log: [], bests: [], exams: [], kls: [], reach: 0, past: 0, solved: zones.map(() => 0), peak: zones.map(() => 0), firstMistakes: 0, said: {}, done: false, ...(saved || {}) };
  }
  write(at, kind, text) { const e = { ...at, kind, text }; this.m.log.push(e); if (this.m.log.length > 160) this.m.log.splice(1, 1); this.fresh = (this.fresh || []); this.fresh.push(e); if (this.tell) this.tell(e); return e; }
  once(id, at, kind, text) { if (this.m.said[id]) return; this.m.said[id] = 1; this.write(at, kind, text); }
  /** at: { round, run, decisions, spent }. test: the test lap just driven. corners: crash rates from the recorder. update: what the last round reported. exam: only when one was just sat. */
  look(at, { test, corners = [], update = null, exam = null, practice = null, crash = 1, crashes = 0 }) {
    const { m, rules, zones } = this, say = (kind, text) => this.write(at, kind, text), mistakes = test.offs.length; if (!at.round) { m.firstMistakes = Math.max(1, mistakes); this.once('zero', at, 'start', `Before any practice: ${mistakes} mistakes in one test lap. These are random numbers driving.`); }
    if (update) { this.updates.push(update); if (this.updates.length > 40) this.updates.shift(); m.kls.push(update.moved); if (m.kls.length > 40) m.kls.shift(); this.practice.push(practice); this.test.push(test.points); if (this.test.length > 40) { this.test.shift(); this.practice.shift(); } } if (exam) { m.exams.push(exam); if (m.exams.length > 40) m.exams.shift(); }
    const reach = mistakes ? test.offs[0] : this.L; if (reach > m.reach) { m.reach = reach; let k = m.past; while (k < zones.length && zones[k].to < reach) k++; if (k > m.past) { const names = zones.slice(m.past, k).map(z => z.name); if (!m.bests.length && !test.time) say('further', names.length > 1 ? `Got as far as ${zones[k] ? zones[k].name : 'the last straight'} without a mistake for the first time.` : `Got through ${names[0]} for the first time.`); m.past = k; } }
    zones.forEach((z, i) => { const ok = !test.offs.some(s => s >= z.from && s < z.to || s - this.L >= z.from || s + this.L < z.to); this.clean[i] = ok ? this.clean[i] + 1 : 0; const r = corners[i] ? corners[i].rate : 0; if (at.round < 8 || !corners[i] || corners[i].seen < 1) return; m.peak[i] = Math.max(m.peak[i], r); if (!m.solved[i] && m.peak[i] > rules.solvedFrom && r < rules.solvedTo && this.clean[i] >= rules.solvedTests) { m.solved[i] = 1; say('solved', `Stopped crashing at ${z.name}. At worst it was ${pct(m.peak[i])} of tries, now ${r < 0.01 ? 'under 1%' : pct(r)}${corners[i].total > 1 ? `, after ${corners[i].total.toLocaleString('en')} crashes there` : ''}.`); } else if (m.solved[i] && r > rules.back && this.clean[i] === 0) { m.solved[i] = 0; m.peak[i] = r; say('back', `Crashing at ${z.name} again: ${pct(r)} of tries. Learning one corner can cost it another.`); } });
    if (test.time) { const b = m.bests, had = b.length ? b[b.length - 1][1] : 0; if (!had || test.time < had) {
      b.push([at.decisions, test.time]); if (b.length > 200) b.splice(1, 1); if (!had) say('clean', `First clean lap: ${clockText(test.time)}, after ${crashes.toLocaleString('en')} crashes.`); const legal = this.cut && test.time <= this.cut && !(had && had <= this.cut); if (legal) say('quick', `Quick enough to race: ${clockText(test.time)} is inside 107% of pole.`);
      const place = t => this.ladder.filter(k => k[2] <= t).length, p = place(test.time); if (this.ladder.length && p < this.ladder.length && (!had || p < place(had))) say('beat', this.cut ? `Quicker than ${this.ladder[p][1]}’s real lap, in this game’s car. That would be P${p + 1}.` : `${this.ladder[p][1]} of a perfect lap.`);
      else if (had && !legal) { const step = this.cut && test.time <= this.cut ? rules.everyFine : rules.everySeconds, mark = Math.ceil(test.time / step); if (Math.ceil(had / step) > mark) say('time', `Under ${clockText(mark * step).replace('.000', '')}.`); } } }
    this.guards = guards({ round: at.round, updates: this.updates, kmh: update ? update.kmh : 99, crash, best: m.bests.length > 0, start: this.start, practice: this.practice, test: this.test }, rules); for (const g of this.guards) { const k = `warn-${g.id}`; if (!g.ok && !m.said[k]) { m.said[k] = 1; say('warn', g.text); } if (g.ok && m.said[k] && g.id !== 'loophole') m.said[k] = 0; if (g.ok && m.said[k] === 1 && g.id === 'loophole') { m.said[k] = 2; say('good', 'It has stopped crawling. Driving faster turned out to pay better.'); } }
    this.verdict = converged({ decisions: at.decisions, bests: m.bests, exams: m.exams, kls: m.kls }, rules); if (this.verdict.done && !m.done) { m.done = true; say('done', `Converged enough at ${clockText(m.bests[m.bests.length - 1][1])}. That’s its best so far, not the best possible.`); } else if (!this.verdict.done && m.done && !this.verdict.checks[0].ok) { m.done = false; say('good', 'Found more time after all, so it isn’t finished yet.'); }
    this.stage = stageOf({ round: at.round, mistakes, firstMistakes: m.firstMistakes || mistakes, best: m.bests.length ? m.bests[m.bests.length - 1][1] : 0, cut: this.cut, done: m.done, crawling: !!update && update.kmh < rules.crawl }); return this;
  }
  /** New lines since the last time anyone asked. */
  news() { const f = this.fresh || []; this.fresh = []; return f; }
}
/** One group of mistakes as a sentence. */
export function describe(g, zones) { const where = g.zone < 0 ? 'On the straights' : zones[g.zone].name; return { where, what: SAID[g.cause], share: pct(g.share), now: pct(Math.min(1, g.rate)), was: pct(Math.min(1, g.was)) }; }
/** What changed between two versions, corner by corner, read from their test laps. Seconds: below zero, b is quicker there. A mistake counts five, as in the test lap itself. */
export function changes(a, b, zones, L) {
  const n = a.path.n.length, step = L / n, at = s => ((Math.round(s / step) % n) + n) % n, part = (k, z) => { let t = 0, low = 1e9; for (let s = z.from; s < z.to; s += step) { const v = k.path.v[at(s)]; t += step / Math.max(4, v); low = Math.min(low, v); } const off = Array.from(k.offs).filter(s => [s - L, s, s + L].some(q => q >= z.from && q < z.to)).length; return { t: t + 5 * off, low, off }; };
  return zones.map((z, i) => { const p = part(a, z), q = part(b, z); return { i, name: z.name, secs: q.t - p.t, kmh: (q.low - p.low) * 3.6, was: p.off, now: q.off }; });
}
/** The same in words: "off there before, now clean" or "slowest point 14 km/h quicker". */
export const changeText = k => k.was && !k.now ? 'went off there, now clean' : !k.was && k.now ? 'was clean, now goes off' : k.was && k.now ? 'still goes off' : Math.abs(k.kmh) < 3 ? 'same slowest speed' : `${Math.abs(Math.round(k.kmh))} km/h ${k.kmh > 0 ? 'quicker' : 'slower'} at its slowest`;
