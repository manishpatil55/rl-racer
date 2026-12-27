// What the page teaches: ready-made rules, field notes and missions.
// Every note is triggered by something measured in training, never by a timer.

import { RULES, METRE, DECIDE_DT } from './core.js';

const NOTHING = { progress: 0, speed: 0, alive: 0, crash: 0, centre: 0, smooth: 0 };

export const RECIPES = [
  { id: 'racer', name: 'Racer', line: 'Paid for distance, fined for crashing.', rules: { ...RULES } },
  { id: 'speed', name: 'Need for speed', line: 'Paid only for going fast. Nobody mentions the road.', rules: { ...NOTHING, speed: 2, crash: 2 } },
  { id: 'fearless', name: 'Free crashes', line: 'Paid for distance. Crashing costs nothing at all.', rules: { ...NOTHING, progress: 1 } },
  { id: 'hurts', name: 'Every second hurts', line: 'Loses points for every second on the road.', rules: { ...NOTHING, alive: -2 } },
];

export const SLIDERS = [
  { key: 'progress', name: 'Distance', unit: 'points per 10 metres forward', min: 0, max: 3, step: 0.1 },
  { key: 'speed', name: 'Speed', unit: 'points per second at top speed', min: 0, max: 4, step: 0.5 },
  { key: 'alive', name: 'Time on the road', unit: 'points per second', min: -2, max: 2, step: 0.5 },
  { key: 'crash', name: 'Crash fine', unit: 'points lost per crash', min: 0, max: 100, step: 1 },
  { key: 'centre', name: 'Drifting to the edge', unit: 'points lost per second at the edge', min: 0, max: 8, step: 0.5 },
  { key: 'smooth', name: 'Jerky steering', unit: 'points lost per full swing', min: 0, max: 3, step: 0.25 },
];

export const sameRules = (a, b) => Object.keys(RULES).every(k => Math.abs(a[k] - b[k]) < 1e-9);

/** Clean up rules from storage or a pasted car. */
export function readRules(r) {
  const out = { ...RULES };
  for (const s of SLIDERS) if (r && Number.isFinite(r[s.key])) out[s.key] = Math.max(s.min, Math.min(s.max, r[s.key]));
  return out;
}

export const HABITS = { race: 'race round the road', park: 'stay parked', crash: 'crash on purpose' };

/** What is this brain actually doing? Judged from its solo attempt and its last practice round. */
export function habitOf(gen) {
  const { exam, report } = gen;
  if (exam.laps >= 1) return 'race';
  if (!exam.crashed && Math.abs(exam.dist) < 12 * METRE && report.metresPerSec < 4) return 'park';
  if (exam.crashed && exam.dist < 60 * METRE && report.crashes * 25 >= report.choices) return 'crash';
  return null;
}

const num = n => Math.round(n).toLocaleString('en-GB');
const metres = d => num(d / METRE) + ' m';

function why(habit, rules) {
  if (habit === 'race') {
    if (!rules.progress && rules.speed) return 'You never paid it for laps. Staying on the road is simply the only way to keep going fast, so laps came free.';
    if (!rules.crash) return 'Crashing cost nothing, yet it learned to avoid it. A crash ends the run, and with it the chance to earn more.';
    return 'Under your rules, driving well is the best way to earn points, so that is what it became good at.';
  }
  if (habit === 'park') {
    if (rules.progress > 0 || rules.speed > 0) return 'You do pay it to drive, but one crash costs far more than a few metres are worth. While it is still clumsy, standing still is the best deal on offer.';
    return 'Nothing in your rules pays enough for moving, so it doesn\u2019t.';
  }
  return 'Its points only ever go down while it is driving, and a crash ends the run. The quickest way to stop losing is a trip into the grass.';
}

/** Watches training go by and writes a note when something worth explaining happens. */
export class Notebook {
  constructor() { this.told = new Set(); this.clear(); }

  /** New car, new rules or new road: start watching afresh. */
  clear() { this.first = null; this.firstSpread = 0; this.worst = 0; this.bestDist = 0; this.streak = 0; this.habit = null; this.settled = false; this.seen = 0; this.parked = 0; }

  once(key, note) { if (this.told.has(key)) return []; this.told.add(key); return [note]; }

  /** gen = {round, exam, report}; ctx = {rules, guess}. Returns new notes, oldest first. */
  watch(gen, ctx) {
    const { exam, report } = gen, notes = [], lap = exam.laps;
    this.seen++;
    if (!this.first) { this.first = report; this.firstSpread = report.spread[0]; }

    this.worst = Math.max(this.worst, report.crashes);
    if (lap >= 1 && exam.inside > 9) notes.push(...this.once('line', {
      title: 'It found the racing line', word: 'emergent behaviour',
      text: `In bends it now drives ${(exam.inside / METRE).toFixed(1)} metres inside the middle of the road, cutting corners the way racing drivers do. Nobody taught it that. The inside is shorter, and shorter pays more.`,
    }));

    if (gen.round === 1) notes.push(...this.once('round1', {
      title: 'Round 1: pure guesswork', word: 'policy',
      text: `24 cars made ${num(report.decisions)} choices, mostly at random, and crashed ${num(report.crashes)} times. Choices that turned out better than expected were just made a little more likely. That repeats every round, and it is the whole trick.`,
    }));

    if (lap >= 1) notes.push(...this.once('lap', {
      title: `First full lap, in round ${gen.round}`, word: 'trial and error',
      text: `Nobody showed it how. It took ${num(report.decisions)} choices, about ${num(report.decisions * DECIDE_DT / 60)} minutes of driving shared between 24 cars.`,
    }));

    if (this.seen > 1 && report.spread[0] < this.firstSpread * 0.55) notes.push(...this.once('spread', {
      title: 'It is getting sure of itself', word: 'exploration and exploitation',
      text: `Early on it tried wildly different steering to see what would happen. Its random nudges are now ${num((1 - report.spread[0] / this.firstSpread) * 100)}% smaller: less trying things out, more doing what works. Watch the steering hump get narrow.`,
    }));

    if (lap >= 1 && report.straight > 150 && report.bend < report.straight * 0.88) notes.push(...this.once('brake', {
      title: 'It worked out braking', word: 'delayed reward',
      text: `It averages ${num(report.straight * 0.72)} km/h on straights and ${num(report.bend * 0.72)} km/h in bends. Slowing down costs points right now and pays off seconds later, which is the hard part of learning from rewards.`,
    }));

    if (this.worst >= 15 && report.crashes <= this.worst * 0.1) notes.push(...this.once('safe', {
      title: 'Far fewer crashes', word: 'value function',
      text: `${num(this.worst)} crashes in its worst round, ${report.crashes ? num(report.crashes) : 'none'} in this one. It now sees trouble coming. Turn on Hopes and fears to see which parts of the road worry it.`,
    }));

    if (this.bestDist > 300 * METRE && exam.dist < this.bestDist * 0.5) notes.push(...this.once('worse', {
      title: 'It just got worse, and that is normal', word: 'instability',
      text: `It managed ${metres(this.bestDist)} before and only ${metres(exam.dist)} this time. Every round changes the whole brain a little, so a new trick can upset an old one. Drag the time machine back to compare.`,
    }));
    this.bestDist = Math.max(this.bestDist, exam.dist);

    const habit = habitOf(gen);
    if (habit === 'park') this.parked++;
    else if (this.parked >= 5 && !this.settled && exam.dist > 100 * METRE) notes.push(...this.once('nerve', {
      title: 'It found its nerve', word: 'local optimum',
      text: `It sat still for ${num(this.parked)} rounds, because parking was safer than driving badly. A few lucky practice runs showed that driving pays more. Getting stuck on a safe, mediocre habit is one of the oldest problems in the field.`,
    }));
    this.streak = habit && habit === this.habit ? this.streak + 1 : 1;
    this.habit = habit;
    if (!this.settled && habit && this.streak >= 8 && this.seen >= 16) {
      this.settled = true;
      const right = ctx.guess ? ctx.guess === habit : null;
      const opener = right === null ? '' : right ? 'You called it. ' : `You guessed it would ${HABITS[ctx.guess]}. `;
      if (ctx.guess || habit !== 'race' || !sameRules(ctx.rules, RULES)) notes.push({
        title: `This car has learned to ${HABITS[habit]}`, word: habit === 'race' ? 'reward' : 'reward hacking',
        text: opener + why(habit, ctx.rules) + (habit === 'race' ? '' : ' It followed your rules perfectly. They just weren\u2019t the rules you meant.'),
        habit, right,
      });
      else notes.push({ habit, right, silent: true });
    }
    return notes;
  }

  /** How a car did on a road it never practised on. */
  stranger(done, dist) {
    return done
      ? { title: 'A full lap on a road it had never seen', word: 'generalisation', text: 'It never learned this road, or any road. It learned what to do when its sensors look a certain way, and that carries over.' }
      : { title: `New road, crashed after ${metres(Math.max(0, dist))}`, word: 'overfitting', text: 'It got good at the bends it practised, not at bends in general. Practise on a twistier road such as Hairpins, or switch on Driving school, then bring it back here.' };
  }
}

export const MISSIONS = [
  { id: 'lap', name: 'First lap', text: 'Train a car until it gets all the way round on its own.', lesson: 'Trial and error is enough, given enough tries.' },
  { id: 'guess', name: 'Mind reader', text: 'Pick new rules, guess what a new car will learn, and be right.', lesson: 'You are predicting an optimiser, not a person.' },
  { id: 'park', name: 'The car that won\u2019t', text: 'Pay a car for distance, yet have it choose to stay parked. Think about what would scare it.', lesson: 'A big enough fear beats a small enough reward.' },
  { id: 'stranger', name: 'Road trip', text: 'Take a trained car to a road it has never practised on and see it finish a lap.', lesson: 'Varied practice teaches skills, not one route.' },
  { id: 'beat', name: 'Beat the machine', text: 'Win a race against a car that can finish a lap.', lesson: 'Too quick? Drag the time machine back and race its younger self.' },
];
