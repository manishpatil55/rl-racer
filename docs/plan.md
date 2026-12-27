# RL Racer implementation plan

**Goal:** one web page where you draw a road, watch a car learn it with PPO, and race it.

**Architecture:** pure simulation and learning code with no browser dependencies, tested in Node; a
worker that trains; a page that draws and explains. `build.mjs` joins everything into `index.html`.

**Tech stack:** plain JavaScript, Canvas 2D, Web Worker, `node --test`. No packages.

**Spec:** [design.md](design.md)

## Global constraints

- The car observes only its 9 distance sensors, speed and steering. Never map position.
- You and the AI use the same `stepCar`.
- Notes and missions fire from measurements only.
- Works opened from disk and as a hosted page; storage failures must not break it.
- Usable at 400 px wide; keyboard focus visible; reduced motion respected.

## Review focus

- A scribble, dot or tiny loop: explain what to change, keep the old road.
- A road that runs alongside itself: refuse with a reason. A clean crossing (figure eight): allowed.
- Extreme reward settings (all zero, all max): training never produces NaN.
- Changing rewards or road mid-training: the car keeps its brain and becomes curious again.
- A damaged or foreign saved car: refuse it, keep the current one.

## Tasks

### 1. World: `src/core.js`, `test/core.test.mjs`
- `makeTrack(points) -> {ok, track?, reason?}`; `track = {n, ds, length, x, y, tx, ty, k, field}`
- `newCar(track, i, lat, dh, v)`, `stepCar(track, car, steer, pedal, dt)`; crash sets `car.crashed`
- `sense(track, car, out)` fills 11 numbers in [-1, 1]
- `rewardFor(rules, before, after)`
- Tests: loop accepted, dot and overlap refused, figure eight accepted, one lap adds exactly
  `length` of progress, driving backwards is negative, leaving the road crashes, sensors symmetric
  on a straight, faster car turns wider.

### 2. Learner: `src/ppo.js`, `test/ppo.test.mjs`
- `Net(sizes, rng)` with `forward`, `backward`; `Learner(track, rules, seed)` with `collect(n)`,
  `improve()`, `setRules`, `setTrack`, `save()`, `load(data)`; `exam(track, net, rules)`
- Tests: gradients match numerical ones; save/load round-trips; bad data refused; extreme rules
  stay finite; a car completes a lap on a fresh road within a fixed step budget.

### 3. Tuning: `tools/train.mjs`
- Measure time to first lap over several seeds and roads. Try every reward recipe and record what
  the car really does. Recipe text may only claim behaviour seen here.

### 4. Page: `src/worker.js`, `src/ui.js`, `src/page.html`, `src/style.css`, `build.mjs`
- Draw, ready-made roads, start/pause, learning speed, swarm, exam trails, sensors, intentions,
  points and distance charts with time machine, hopes and fears map.

### 5. Play: missions, field notes, race, garage
- Race: two laps, lights, crash puts you back on the road after a second, touch buttons on phones.

### 6. Check in a real browser
- Full run at desktop and 400 px, console clean, race playable, saved car survives a reload.
