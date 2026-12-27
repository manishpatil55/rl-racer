import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/core.js';
import { Learner, exam } from '../src/ppo.js';

const bean = C.makeTrack(C.roundOff(C.ROADS.Bean)).track;

const learn = (l, rounds, stop) => {
  for (let i = 0; i < rounds; i++) {
    while (!l.collect(16));
    l.improve();
    const r = exam(l.track, l.actor, l.rules);
    if (stop && stop(r)) return i + 1;
  }
  return -1;
};

test('extreme rules never break the learner', { timeout: 120000 }, () => {
  const all = v => Object.fromEntries(Object.keys(C.RULES).map(k => [k, v]));
  for (const rules of [all(0), all(100), { ...all(0), crash: 100 }]) {
    const l = new Learner(bean, rules, 2);
    learn(l, 4);
    for (const v of l.actor.p) assert.ok(Number.isFinite(v));
    for (const v of l.critic.p) assert.ok(Number.isFinite(v));
    for (const v of l.spread) assert.ok(Number.isFinite(v));
  }
});
