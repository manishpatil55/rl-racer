# Beat the Lap

Pick a real Formula 1 circuit, or draw your own. Put a driver on it that knows nothing, watch it teach itself to drive with reinforcement
learning, then race it. It all happens live, in your browser.

![A yellow single-seater coming out of a corner at Suzuka at golden hour, under the words Beat 1:26.983](docs/img/suzuka.jpg)

Download the repository and open `index.html`. It needs an internet connection the first time, for three.js and the fonts.

## What happens

1. **Pick a track.** Suzuka, Monza, Spa-Francorchamps, Silverstone or Interlagos, with the real 2025 qualifying times. Or draw one.
2. **Teach a driver.** Its brain starts as 3,986 random numbers. 128 copies practise at once, crash, collect points and improve. You see every
   try, crash, test lap and lap time as it happens.
3. **See where it stands.** Its best lap goes into the real qualifying order. To count as qualified it has to be within 107% of pole, like the real rule.
4. **Race it, or watch every age of it race itself.** Races have tyre wear, fuel, battery, engine heat, wind, rain, damage and pit stops, and
   your driver gets the same car and the same trouble as you.

![A driver learning Suzuka: practice cars and crashes on the map, the four steps of a training round, and the real 2025 qualifying times beside it](docs/img/training.jpg)

No trained driver comes with the game. Every one you meet learned on your computer, and it's kept in your browser so you can carry on later.

![On the grid at Monza, at night in heavy rain: the view from the cockpit under five red lights](docs/img/rain.jpg)

There is more on the menu: one flying lap against the real pole lap, a duel for a single corner, three years of real qualifying, and a pit wall that
replays eleven real races lap by lap and predicts the result before it happens. Keyboard, gamepad or touch.

## How it learns

The method is PPO, proximal policy optimisation, written from scratch. One round of it takes about a tenth of a second at full speed:

1. **Drive.** 128 cars make 8,192 choices, each nudged at random. That's the exploring.
2. **Score.** A second network, the critic, guesses how many points should follow each moment. A choice that earned more than the guess was a good one.
3. **Adjust.** Good choices become likelier and bad ones rarer, but no round may move the driver far. That's the "proximal" part.
4. **Test.** One lap with nothing random, against the clock. Wherever it slips gets extra practice in the next round.

The driver sees 31 numbers, fifteen times a second: its speed, the room on each side, the bends ahead and how the car feels. It picks a steering and a
pedal position. It earns a point for each metre and pays a fine for leaving the road that grows with speed. Nobody shows it a racing line, a braking
point or a real lap. The coach's setting changes only the size of the fine: careful, balanced or daredevil.

The training runs in its own thread, and the neural network sums run in a small WebAssembly program that the page writes for itself.

## Is the comparison fair?

The car is fitted to the real speeds of the pole lap, then held to the best three sectors anyone set that day. That can only be measured to about 0.2 s
a lap, so a smaller gap than that counts as neither a win nor a loss. The track limits are stricter than F1's.
[The rules, and what is simplified](docs/design-f1.md).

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

`src/live.js` is the learner, `src/fast.js` its WebAssembly, `src/learn.js` the training loop, and `src/lab.js` the screen you watch it on.
`src/f1.js` is the car every driver learns in.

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
