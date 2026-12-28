# Beat the Lap

Watch a driver teach itself to race. It starts as random numbers on a real Formula 1 circuit, or one you draw, crashes thousands of times, and
learns from it with reinforcement learning. You see every mistake and what it changed. Then you race it. It all happens live, in your browser.

![Learning Suzuka: a pack of cars coloured by reward, what the driver is thinking, its most common mistakes, and whether it has finished](docs/img/lab.jpg)

Download the repository and open `index.html`. It needs an internet connection the first time, for three.js and the fonts.

## What happens

1. **Pick a track, or draw one.** Suzuka, Monza, Spa-Francorchamps, Silverstone or Interlagos, with the real 2025 qualifying times.
2. **Watch it learn.** Its brain starts as 3,986 random numbers. 128 copies practise at once, and nobody shows it a racing line, a braking point or a lap.
3. **See where it stands.** Its best lap goes into the real qualifying order. To count as qualified it has to be within 107% of pole, like the real rule.
4. **Send it to race school.** It learns to pass, defend and leave room, as four characters with different things to lose.
5. **Race it, or beat it yourself.** Races have tyre wear, fuel, battery, engine heat, wind, rain, damage and pit stops, and your driver gets the same
   car and the same trouble as you.

No trained driver comes with the game. Every one you meet learned on your computer, and it's kept in your browser so you can carry on later.

## The learning lab

| To see | Look at |
|---|---|
| What it does right now | **The pack**: 24 cars set off with the newest brain, green for more points than the rest, red for fewer. **One driver**: it crashes, the blame spreads back over the choices before, and eight copies try the corner again |
| Why it did that | How likely each steering and pedal position is, five other choices tried in a copy of the game, the points it expects, and what the real pole lap did at the same spot |
| What goes wrong | Crashes grouped by corner and cause, each marked shrinking, growing or stuck. Press one to replay a real crash, choice by choice. The road can show crashes, danger or expected points |
| Whether it's getting better | Practice and test laps on separate charts, the reward split into its parts, and the numbers inside the method, with warnings when one looks wrong |
| How it has changed | Up to 16 saved versions. Race two of them, put them all in one corner, or watch the driving line take shape |
| Whether it's finished | Three checks: no quicker for a while, passes the exam, settled down |

![One crash at Suzuka's hairpin, choice by choice: red choices went worse than expected, green ones better](docs/img/crash.jpg)

Run it in real time, 8 times as fast or flat out. Pause it, go one round at a time, freeze the picture, or press a corner to drill it. Left alone, the same seed
always gives the same driver. A report with every chart can be saved as one page, and the driver as a small file.

You can also change what it's paid while it learns, take its senses away one at a time, and put two learning methods side by side on the same track.

## Compare methods

| Method | Family | Moves |
|---|---|---|
| PPO | Actor and critic, small safe steps | Any angle |
| A2C, REINFORCE | Actor and critic, and actor alone | Any angle |
| DQN, Double DQN, Dueling DQN | Values, with a memory of old choices | 28 fixed moves |
| TD3 | Actor and two critics, with a memory | Any angle |

Pick two methods, or one method with two settings, and both start from nothing with the same car, points and learning time. The curves can be read by time or by
choices made, which can give different winners. In test runs of 30 to 40 seconds PPO was quickest every time. On the real circuits the others
were 20 seconds or more behind, or had no clean lap yet. On a short drawn track TD3 came within 2.1 seconds, with fewer than half as many choices. That is one run each, and one run can be luck.

The main lab stays on PPO. Its danger map, blame and crash replays read PPO's critic, and most of the others have nothing like it to show.

## Race school

![Race school: four characters racing at Suzuka, their sliders, and a table of counted races](docs/img/school.jpg)

One brain plays every character. Four numbers go in with its senses, and each one is a price:

| Trait | What it sets |
|---|---|
| Risk | A crash costs from 7 seconds of driving down to 1.6 |
| Respect | A touch costs from 0.15 seconds up to 2.5 |
| Hunger | A place is worth from nothing up to 1.6 seconds |
| Tyre care | Hard cornering costs up to half of the metres it earns |

Careful, Aggressive, Winner and Tyre whisperer are four settings of those sliders, and you can move them. It practises in four lessons, from passing one slow car to eight cars from
the grid. Then the page counts races and fills in points, laps, mistakes, passes, places held, touches and penalties for each.

What came out, in 32 races each on Monza and twice on Suzuka after about a minute of school:

- **Aggressive was 4 to 7% quicker a lap than Careful** and touched other cars two to three times as often. At Monza it also went off six times as often and
  didn't finish 20% of its races. In one of the Suzuka runs nobody went off much, Aggressive included.
- **Winner didn't always win.** In those three runs Careful or Tyre whisperer scored most. In a fourth, in the browser, Winner did. In short races the car
  that stays on the road collects points.
- **Risk isn't a perfect dial.** On one saved driver, turning it up made laps 1.9 seconds quicker and also cut mistakes, which is the wrong way round. The page says so when it happens.

There is more on the menu: one flying lap against the real pole lap, a duel for a single corner, three years of real qualifying, and a pit wall that
replays eleven real races lap by lap and predicts the result before it happens. Keyboard, gamepad or touch.

![On the grid at Monza, at night in heavy rain: the view from the cockpit under five red lights](docs/img/rain.jpg)

## How it learns

The method is PPO, proximal policy optimisation, written from scratch. One round of it takes about a tenth of a second at full speed:

1. **Drive.** 128 cars make 8,192 choices, each nudged at random. That's the exploring.
2. **Score.** A second network, the critic, guesses how many points should follow each moment. A choice that earned more than the guess was a good one.
3. **Adjust.** Good choices become likelier and bad ones rarer, but no round may move the driver far. That's the "proximal" part.
4. **Test.** One lap with nothing random, against the clock.

The driver sees 31 numbers, fifteen times a second: its speed, the room on each side, the bends ahead and how the car feels. It picks a steering and a
pedal position. It earns a point for each metre and pays a fine for leaving the road that grows with speed. The coach's setting changes only the size of
the fine: careful, balanced or daredevil.

**Its mistakes decide what it practises.** A share of the cars start just before the places where it crashes or slips most, and that share moves as the
mistakes do. In eight trials each way, on four circuits with two seeds, all eight drivers that practised like this had a clean lap within 2 million choices, against six without.

## What to expect

| Track, seed 1 | Best lap | Off the pole | Crashes on the way | Practice |
|---|---|---|---|---|
| Interlagos | 1:13.555 | 5.8% | 8,558 | 4 min 44 s |
| Spa-Francorchamps | 1:47.479 | 6.9% | 11,032 | 4 min 39 s |
| Suzuka | 1:33.967 | 8.0%, outside the 107% | 8,773 | 5 min 45 s |

Each stopped by itself, on the three checks. Times are from one computer and yours will differ.

- **"Converged enough" is a rule of thumb.** It means no real gain for 4 million choices, not the best possible. Interlagos practised on for another
  8.5 million choices and found 0.13 s.
- **Learning isn't smooth.** The first rounds look like chaos, and fixing one corner can break another. The journal says so when it happens.
- **It keeps no diary of mistakes.** PPO learns from each round and then throws it away. What stays is the changed network and where practice starts. The saved
  crashes are there for you, not for it.
- **"What if" is a short look ahead.** The other choices are played for three seconds in the same simulator, so they are estimates.

## Train without the page

    node tools/practise.mjs interlagos --seed 1 --choices 8 --out runs/interlagos

This runs the same learner in a terminal for up to 8 million choices. It saves a log with one line per event, the driver, and the report.

## Is the comparison fair?

The car is fitted to the real speeds of the pole lap, then held to the best three sectors anyone set that day. That can only be measured to about 0.2 s
a lap, so a smaller gap than that counts as neither a win nor a loss. The track limits are stricter than F1's.
[The rules, and what is simplified](docs/design-f1.md).

## Speed and picture

**Picture, sound and car** on the menu has three pictures. F opens a frame meter.

| | Performance | Balanced | Cinematic |
|---|---|---|---|
| Time to draw a frame, best and middle | 3.4 and 3.8 ms | 5.3 and 7.4 ms | 9.4 and 11.1 ms |

Six cars at Suzuka in a 1600 by 900 window on an Apple M2. Other programs can double that. Automatic starts at Balanced and steps down if the computer can't keep up. Frames can be
held to 60 or 120 a second, physics always runs at 60 steps a second, and learning runs in its own thread and never waits for the picture.

Your car can have wide fender flares or open wheels, automatic or manual gears (E and Q), and a brake balance you move with [ and ].

## How the picture is made

| Technique | Where |
|---|---|
| Batching, frustum culling | Scenery is joined into a few large pieces, cut into tiles so whatever is behind you is skipped |
| Level of detail, imposters | Near trees are full 3D, far ones are flat pictures taken of them. Cars have two versions |
| Light baking | Sun shadows and floodlight pools are worked out once when a track loads |
| Trim sheet, mesh quantization | One picture holds the materials of every building, and positions are stored in small whole numbers |
| Object pooling | Cars and the cockpit are reused from race to race, so memory stays flat |
| Procedural generation, audio synthesis | Every tree, stand, car, texture and engine note is made by code. There are no model, image or sound files |
| Motion blur | Follows the camera and each car, and grows with speed. Fast wheels smear |
| Tree shaking | `build.mjs` leaves out code that nothing on the page can reach |

Occlusion culling was measured and left out: removing exactly the pieces that can't be seen saved 0.3 ms a frame at best.

## Build and test

You need Node 22 or later. There is nothing to install.

    node build.mjs          # writes index.html
    node --test             # everything

| File | What it does |
|---|---|
| `src/live.js`, `src/fast.js` | The learner, and the WebAssembly that makes it quick |
| `src/learn.js` | The training loop, in its own thread |
| `src/record.js` | Writes down every crash, reward and choice. It costs about 1% and never changes what is learned |
| `src/judge.js` | Stages, the exam, the three checks and the warnings |
| `src/student.js`, `src/stage.js` | The cars you watch: the pack, one driver, races between versions, crash replays |
| `src/lab.js`, `src/charts.js`, `src/report.js` | The lab screen, its charts and the report |
| `src/rivals.js`, `src/trial.js`, `src/senses.js` | The other methods, the side-by-side runs, and taking senses away |
| `src/school.js`, `src/academy.js`, `src/league.js`, `src/paddock.js` | Race school: the learner, its thread, the counted races and the screen |
| `src/race.js`, `src/sim.js`, `src/life.js` | A race, the car you drive, and tyres, fuel, heat and weather |
| `src/render.js`, `src/meter.js` | The three pictures and the frame meter |
| `src/f1.js` | The car every driver learns in |

## Rebuild the data

`tools/fetch.mjs`, `fetch-quali.mjs` and `fetch-race.mjs` download it. Then `circuit.mjs` makes the road, car and real laps, `trim.mjs` takes off
any grip too much, `history.mjs` adds qualifying since 2023 and `races.mjs` makes the pit wall.

`tools/train.c` and `tools/school.sh` are a separate, much longer trainer for a Mac, used to check that the cars are fair. Nothing it makes is in the game.

## Credits and licences

- Circuits: [TUMFTM racetrack database](https://github.com/TUMFTM/racetrack-database), LGPL-3.0. Resampled and smoothed into `data/<circuit>.json`.
- Laps, telemetry and races: [OpenF1](https://openf1.org), [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Condensed into `data/<circuit>.json` and `data/races.json`,
  which are shared under the same licence. **Non-commercial use only.**
- 3D: [three.js](https://threejs.org) r128, MIT.

This is an unofficial fan project. It is not connected with Formula 1, any team or any driver.
