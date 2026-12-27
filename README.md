# Beat the Lap

An AI taught itself to drive five real Formula 1 circuits. Race it, and the real 2025 pole lap, in your browser.

![A yellow single-seater on the kerb at Suzuka, under the words Beat 1:26.983](docs/img/suzuka.jpg)

Download the repository and open `index.html`. It needs an internet connection the first time, for three.js and the fonts.

## What's in it

- **Beat the lap:** one flying lap against the AI and the real pole lap.
- **Race the AI:** up to five self-taught rivals, with tyre wear, fuel, battery, engine heat, wind, rain, damage and pit stops. They get the same car and the same trouble as you.
- **Win one corner:** pick a corner and fight for it.
- **Watch it learn:** the same driver at four ages, from its first crash to a clean lap.
- **AI against F1:** where its lap would have qualified in 2023, 2024 and 2025.
- **Pit wall:** eleven real races replayed lap by lap, with the result predicted before it happens, then checked.

![The menu: eight ways to play, five circuits, and settings for light, weather, tyres, laps and help](docs/img/menu.jpg)

Suzuka, Monza, Spa-Francorchamps, Silverstone and Interlagos, in daylight, golden hour, dusk or night. Keyboard, gamepad or touch.

## Does it beat the real drivers?

It's too close to call.

| Circuit | AI | 2025 pole | Gap |
|---|---|---|---|
| Suzuka | 1:26.973 | 1:26.983 (Verstappen) | −0.010 s |
| Monza | 1:18.830 | 1:18.792 (Verstappen) | +0.038 s |
| Spa-Francorchamps | 1:40.465 | 1:40.562 (Norris) | −0.097 s |
| Silverstone | 1:24.862 | 1:24.892 (Verstappen) | −0.030 s |
| Interlagos | 1:09.637 | 1:09.511 (Norris) | +0.126 s |

The AI's car is fitted to the real speeds of the pole lap, then held to the best three sectors anyone set that day.
That can only be measured to about 0.2 s a lap, so a smaller gap than that doesn't count as a win, or as a loss.
[How the comparison is kept fair](docs/design-f1.md).

## How it learns

The driver sees 31 numbers: its speed, the room on each side, the bends ahead, and how the car feels. Fifteen times a second it
picks a steering and a pedal position. It earns points for distance and loses them for leaving the road. It never sees a racing line.

Training is PPO, written from scratch in C, followed by an evolution strategy for the last tenths. The network has two hidden
layers of 64. The simulator the game runs, in JavaScript, is the referee for every lap time.

The drivers you race are trained further, in changing grip, wind and heavy rain, with eyesight that can be metres out. So they leave a
margin, and still make mistakes.

`practice.html` is a small version you can watch learning live: draw your own road and a car teaches itself to drive it.

## Build and test

You need Node 22 or later. There is nothing to install.

    node build.mjs          # writes index.html and practice.html
    node --test             # everything

## Train your own driver

This part needs a Mac, for Apple's Accelerate library. Build the trainers once:

    mkdir -p training/bin
    for t in train polish; do clang -Ofast -mcpu=native -DACCELERATE_NEW_LAPACK -framework Accelerate tools/$t.c -o training/bin/$t; done
    cp training/bin/train training/bin/train-race

Then, for one circuit:

    tools/school.sh monza easy && tools/school.sh monza real && tools/school.sh monza tune 60 && tools/school.sh monza race && tools/school.sh monza rain
    node tools/graduate.mjs monza && node tools/verify.mjs monza && node tools/brains.mjs && node build.mjs

`verify.mjs` runs the fairness checks and decides whether the page may call a lap a win.
`node tools/racecheck.mjs monza data/agents/monza-race.f32 rain 3` runs a whole race and reports who left the road.

## Rebuild the data

`tools/fetch.mjs`, `fetch-quali.mjs` and `fetch-race.mjs` download it. Then `circuit.mjs` makes the road, car and real laps, `trim.mjs` takes off
any grip too much, `history.mjs` adds qualifying since 2023 and `races.mjs` makes the pit wall.

## Credits and licences

- Circuits: [TUMFTM racetrack database](https://github.com/TUMFTM/racetrack-database), LGPL-3.0. Resampled and smoothed into `data/<circuit>.json`.
- Laps, telemetry and races: [OpenF1](https://openf1.org), [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Condensed into `data/<circuit>.json` and `data/races.json`,
  which are shared under the same licence. **Non-commercial use only.**
- 3D: [three.js](https://threejs.org) r128, MIT.

This is an unofficial fan project. It is not connected with Formula 1, any team or any driver.
