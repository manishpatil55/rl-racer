# RL Racer: design

The first version of this project, now `practice.html`.

## Intent

Draw a race track, watch a car teach itself to drive it, then race it. Someone who has never
heard of reinforcement learning should come away understanding trial and error, rewards,
exploration, value and generalisation, because they saw each one happen.

## Goals

- **Draw** any loop with a mouse or finger; it becomes a road.
- **Watch it learn** live. Attempts from the start line stay on the road as faint trails.
- **See what it's thinking**: distance sensors, steering and pedal intentions, score over time.
- **Play with rewards** using sliders and ready-made recipes, including ones that go wrong.
- **Race it** with the arrow keys, on this road or one it has never seen.
- **Save** a trained car and load it later.

Extras that help you see what it is learning:

- **Missions**: a few challenges, each teaching one idea, ticked off by what really happens.
- **Time machine**: every brain is kept; drag along the chart to watch an earlier one drive.
- **Hopes and fears map**: the road coloured by the car's own value estimate.
- **Field notes**: short explanations triggered by measured events in training.

## Rules

- The learning is real and live. No pre-recorded progress, no scripted car.
- Notes and mission ticks come from measurements, never timers.
- Visible improvement within a few minutes on an M2 MacBook.
- The car sees only its sensors and its own motion, never the map. That is what lets it try new roads.
- You and the AI drive the same car with the same physics.

## Non-goals

Realistic car simulation, multiplayer, accounts, a server, learning from pixels.

## Anti-goals

A dashboard that is technically correct but dull; walls of theory; faked learning.

## Approaches considered

1. **One web page, PPO written from scratch in JavaScript (picked).** Nothing to install, shareable
   as a link, and the algorithm is readable in one file. Costs: we write our own gradients, so they
   need checking against numerical ones.
2. Python with PyTorch and a game window. Standard tools, but a large install, tight on 8 GB, and
   hard to share.
3. Neuro-evolution in the browser. Simplest to write and fun to watch, but there is no reward signal
   per step, no value function and no policy gradient, so it teaches much less about RL.

## How it is built

- `src/core.js`: track geometry, car physics, sensors, rewards. Shared by everything.
- `src/ppo.js`: networks, Adam, PPO, evaluation. No browser code.
- `src/worker.js`: runs training off the main thread.
- `src/ui.js`, `src/page.html`, `src/style.css`: the page.
- `build.mjs`: joins them into one `index.html` that opens by double-clicking.
- `test/`: Node's built-in test runner, no dependencies.
