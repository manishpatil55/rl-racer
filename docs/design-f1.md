# Beat the Lap (design)

Watch a reinforcement learning driver teach itself a real F1 circuit, see it learn from its mistakes, then race it. The learning is the
main thing; the racing is the reward for watching.

## The idea

Max Verstappen's 2025 Suzuka pole, 1:26.983, was the fastest lap of the circuit at the time, and the
2026 pole was slower. An agent that knows nothing starts at the same circuit, in a car with the same
performance, and tries to beat it. You watch it learn, compare its telemetry with his, and race both.

## No trained driver comes with the game

The first version shipped drivers trained for hours on a Mac. They were quick, but a visitor had only our word that anything had
learned. Now every driver starts from random numbers on the visitor's own computer, on any circuit or on a track they draw, and
everything that happens is shown: tries, crashes, points, test laps, time spent. `src/live.js` learns, `src/fast.js` makes it quick enough
to watch, `src/lab.js` shows it.

The price is speed. After a minute a driver laps cleanly but is around ten seconds off pole. In three full runs it stopped improving 5.8, 6.9 and 8.0% off, the
last outside the 107% limit, and the page says so. The long trainer
(`tools/train.c`, `tools/school.sh`) stays as a check on the cars: its best laps came out within 0.13 s of pole on all five circuits, so the
cars can do the real times and no more.

## The learning lab: what is measured, and what is only a rule of thumb

Everything on the screen comes from the numbers the learner itself used. `src/record.js` sits beside the learner and copies them out; a test
checks that the driver it produces is identical with and without it.

- **Points.** One per metre, less a fine for leaving the road. The charts split what it was paid into metres, the flat part of the fine and the part that
  grows with speed, and a test checks that they add up to the total.
- **Blame.** The bars in a crash replay are the advantages PPO learned from: what followed a choice, less what the critic expected. In about a third
  of crashes the last choice scores above zero, because the critic had already written the car off. The page says the blame lies earlier.
- **Causes.** Too fast, not turning enough, turning in too much, drifting off. Simple rules on speed, side and bend sort them. They are labels for people; the
  learner never sees them.
- **Practice from mistakes.** Extra starts go to places where test laps slip and practice crashes. That is the only memory of mistakes besides the
  network. PPO keeps no replay store, and the page does not pretend it does.
- **Exam.** Every twelfth round, five laps with the brain frozen: one in the car it knows, and four in a car with a little less grip, power or downforce.
- **Finished.** All three at once: under 0.2% quicker over 4 million choices, at least four of five exam laps clean three times running, and each round changing the
  driver very little. It says "converged enough", never "optimal". At Interlagos, twice as much practice found another 0.13 s.
- **Not a like-for-like race.** The page compares percentages off the pole and says a simulated car is not a real one.

Tried and left out: starting from a notebook of saved crashes, averaging three learners, mirrored tracks, a faster-settling step size and bigger batches. None
learned quicker.

## The rules, fixed before training (do not loosen them to get a win)

1. **Same car.** Grip, downforce, drag, DRS and power are fitted to the real speeds of the pole lap. Then grip
   is trimmed until a perfect lap, on the quickest line the road allows, equals the best three sectors anyone
   set in that qualifying session. (Tightened three times. The first version trimmed on Verstappen's recorded line,
   whose samples are metres out, and gave the car far too much grip: the agent did 1:20.9. The second averaged
   each bend over 20 m, which made sharp corners too gentle. The third still softened bends between map points
   by up to 4%, and a driver that looked 0.09 s quicker than the pole was partly living off that.) If an agent ever goes under the perfect lap, the
   car is wrong and has to be measured again.
2. **Track limits stricter than F1's.** The middle of the car may never cross the white line. (F1 lets
   the whole car out as long as one wheel touches the line.)
3. **Flying lap.** Timed line to line on the second lap, so it has to set up its own exit from the chicane.
4. **No peeking.** The agent never sees his line, speed or inputs. Its reward is distance covered.
5. **The JavaScript simulator is the referee.** Training may use a faster copy; the time that counts comes
   from the same code that runs in the page.
6. If it doesn't beat him, the page says so.
7. **Checks before any claim.** `node tools/verify.mjs` decides: the lap must not be under the perfect lap,
   the driven path must match its steering and never need more than the grip, distance must equal speed times time,
   and the road must match the map. A separate calculation of the same path must land near the lap time.
8. **0.2 s is the smallest gap that means anything.** Different ways of working out a car's perfect lap differ by up
   to about 0.2 s, so that is how well the cars are measured. Within 0.2 s of the pole, either side, the page says
   "too close to call". `tools/trim.mjs` takes grip off a car whenever it finds a quicker perfect lap than the
   calibration did; it never adds any.
   A note counts only for the exact lap time it was written about.

## Known simplifications (shown in the page)

- The agent's car follows one grip limit with a 0.1 s delay in the steering. No suspension, kerb or lock-up effects.
  The player's car is a full four-wheel model with the same limits.
- Qualifying is run on a perfectly steady day. Races are not: tyres, fuel, battery, engine heat, brakes, wind, dirty
  air, rain, damage and imperfect eyesight apply to every car, trained drivers included (`src/life.js`, `src/race.js`).
- Drivers practise mostly in the dry. With about three minutes of practice they race cleanly in the dry (Spa: three cars, three laps, two
  trips off the road, against 19 after 50 seconds), but heavy rain still sends them off often. The race menu says so.
- Circuits, laps, results and stops are real. Rates of tyre wear, heating, damage and rain grip are estimates.
- It is a fair fight inside this model, not proof that software would beat a driver in a real car.

## What is in the game

Teach a driver in the learning lab, race it, race its younger selves, beat the real pole lap, win one corner, three years of real qualifying
with your drivers placed in it, and the pit wall (eleven real Grands Prix replayed and forecast lap by lap), on five circuits. All
but the last two also work on a track you draw.

## The pit wall

A Kalman filter per driver learns pace and tyre wear from finished laps, then a thousand simulated races give the chances.
It was built and corrected on the three Suzuka races, then frozen and tried on eight unseen ones: 1.59 places out
per car against 1.70 for the running order, closer in six of eight, better winner odds in five of eight. Its stop
timing is worse than the base rate. `test/strategy.test.mjs` hides the future and checks that nothing changes.

## Data and licences

Tracks: TUMFTM racetrack-database (LGPL-3.0). Telemetry, qualifying and race data: OpenF1 (CC BY-NC-SA 4.0, non-commercial).
Unofficial fan project; no team logos or liveries.
