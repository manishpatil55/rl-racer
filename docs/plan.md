# Plan: smoother, more real, deeper learning, real racing

What each phase was for, where it lives, and what was left out.

| Phase | Done | Files |
|---|---|---|
| A. Performance | Three pictures, frame limit, frame meter, small cloud target, quicker resolution control | `render.js`, `meter.js`, `world.js`, `game.js` |
| B. Handling | Manual gears, brake balance, DRS light and rules (one second, not on lap one, not in the wet) | `sim.js`, `race.js`, `game.js` |
| C. Feel and look | Fender flares and skirts, trim colours, visible wing flaps on every car | `car3d.js`, `game.js` |
| D. Deeper learning | Seven methods, live reward sliders, senses test, what changed between versions, best laps | `rivals.js`, `trial.js`, `senses.js`, `judge.js`, `records.js`, `lab.js` |
| E. Characters | One brain with four traits, four lessons, counted races, characters in your own race | `school.js`, `academy.js`, `league.js`, `paddock.js`, `race.js` |
| F. Joining up | Every earlier lab tool kept and checked on real and drawn tracks | `lab.js`, `student.js` |

Tyre slip, combined grip, weight transfer, lock-ups, tyre heat and wear, downforce, dirty air, tow, differential, chase camera, motion blur and engine sound were already there.

## Where the frame time went

Apple M2, 1600 by 900, six cars at Suzuka, before the changes. Physics took 0.1 ms and all game code 1.2 ms, so the graphics came first.

| Cost | Time | What was done |
|---|---|---|
| Pixels with 4x smoothing | about 5.5 ms | Fewer pixels in Performance and Balanced |
| Blur, glow and finishing | 2 to 3 ms | No motion blur in Performance |
| Clouds | 1.9 ms | Drawn small, then stretched |
| Grass | 1 to 1.9 ms | Less detail in the lighter pictures |
| Slow resolution control | long stutters | Steps down after about ten slow frames |

## Left out, and why

- **SAC, DDPG, A3C, model-based learning, population training, learning to learn.** Each is a big addition that a few minutes in a browser could not show fairly.
- **Racing against its own older selves at school.** The four characters already give it different rivals.
- **Learned gears and energy use.** The car changes gear for the driver. More choices would slow learning for little to see.
- **Heat shimmer, depth of field, more shadow layers.** They cost frame time and add little at speed.
- **Car classes, safety car, blue flags, launch control.** Nice, but they teach nothing about learning.

If something has to go, cut in this order: 4x smoothing, motion blur, cloud detail, tree detail, reflections. Never the charts.
