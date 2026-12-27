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

test('a car that has never driven learns a full lap', { timeout: 120000 }, () => {
  const l = new Learner(bean, C.RULES, 7);
  assert.ok(exam(bean, l.actor, l.rules).laps < 1, 'should not already know how');
  const rounds = learn(l, 120, r => r.laps >= 1);
  assert.ok(rounds > 0, 'never finished a lap');
});
