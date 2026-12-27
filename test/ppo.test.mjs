import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/core.js';
import { Net, Learner, exam, readCar } from '../src/ppo.js';

const bean = C.makeTrack(C.roundOff(C.ROADS.Bean)).track;

test('network gradients match numerical ones', () => {
  const rng = C.makeRng(1), net = new Net([4, 6, 5, 2], rng, 1);
  const x = Float32Array.from([0.3, -0.7, 0.2, 0.9]), want = [0.4, -0.2];
  const loss = () => { const o = net.forward(x); return 0.5 * ((o[0] - want[0]) ** 2 + (o[1] - want[1]) ** 2); };
  const o = net.forward(x);
  net.g.fill(0);
  net.backward([o[0] - want[0], o[1] - want[1]]);
  for (let i = 0; i < net.p.length; i++) {
    const keep = net.p[i], e = 1e-2;
    net.p[i] = keep + e; const up = loss();
    net.p[i] = keep - e; const down = loss();
    net.p[i] = keep;
    assert.ok(Math.abs((up - down) / (2 * e) - net.g[i]) < 2e-3, `weight ${i}`);
  }
});

test('policy gradient matches a numerical one', () => {
  // One sample, unclipped: d(-ratio * adv)/d(params) at the current policy.
  const l = new Learner(bean, C.RULES, 5);
  const obs = C.sense(bean, C.newCar(bean, 3, 5, 0.1, 120), new Float32Array(C.OBS_SIZE));
  const act = [0.3, -0.4], adv = 1.7, old = l.logProb(l.actor.forward(obs), act);
  const loss = () => -Math.exp(l.logProb(l.actor.forward(obs), act) - old) * adv;
  l.actor.g.fill(0); l.gSpread.fill(0);
  l.policyGrad(obs, act, old, adv, 1, 0);
  for (const i of [0, 40, 400, l.actor.p.length - 1, l.actor.p.length - 3]) {
    const keep = l.actor.p[i], e = 1e-2;
    l.actor.p[i] = keep + e; const up = loss();
    l.actor.p[i] = keep - e; const down = loss();
    l.actor.p[i] = keep;
    assert.ok(Math.abs((up - down) / (2 * e) - l.actor.g[i]) < 0.02, `weight ${i}`);
  }
  for (const k of [0, 1]) {
    const keep = l.spread[k], e = 1e-2;
    l.spread[k] = keep + e; const up = loss();
    l.spread[k] = keep - e; const down = loss();
    l.spread[k] = keep;
    assert.ok(Math.abs((up - down) / (2 * e) - l.gSpread[k]) < 0.02, `spread ${k}`);
  }
});

const learn = (l, rounds, stop) => {
  for (let i = 0; i < rounds; i++) {
    while (!l.collect(16));
    l.improve();
    const r = exam(l.track, l.actor, l.rules);
    if (stop && stop(r)) return i + 1;
  }
  return -1;
};

test('new rules or a new road keep the brain but bring back curiosity', () => {
  const l = new Learner(bean, C.RULES, 2);
  l.spread.fill(-2);
  const before = Float32Array.from(l.actor.p);
  l.setRules({ ...C.RULES, speed: 3 });
  assert.deepEqual(l.actor.p, before);
  assert.ok(l.spread[0] > -1.2);
  l.setTrack(C.makeTrack(C.roundOff(C.ROADS.Snake)).track);
  assert.deepEqual(l.actor.p, before);
  assert.equal(l.collect(4), false);
});

test('a saved car drives the same after loading, and damaged ones are refused', () => {
  const l = new Learner(bean, C.RULES, 9);
  learn(l, 2);
  const text = JSON.stringify(l.save()), back = readCar(JSON.parse(text));
  assert.ok(back);
  const m = new Learner(bean, C.RULES, 1);
  m.load(back);
  const a = exam(bean, l.actor, l.rules), b = exam(bean, m.actor, l.rules);
  assert.ok(Math.abs(a.dist - b.dist) < 1);
  for (const bad of [null, {}, 'x', { actor: [1, 2] }, { ...JSON.parse(text), actor: JSON.parse(text).actor.map(() => null) }])
    assert.equal(readCar(bad), null);
});
