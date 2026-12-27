#!/bin/sh
# How a driver is made. Everything, logs included, stays in training/<slug>/. Usage: tools/school.sh <slug> <step> [size]
#   easy   from nothing, in a car with 15% too much grip, so mistakes cost less
#   real   the same brain in the real car
#   adapt  a short refresher after the car was measured again
#   tune   whole laps with tiny random changes to the brain, leaning towards the quicker ones (size = seconds)
#   race   the race driver: grip, power and wind that change while it drives, and eyes that misjudge distance by metres
#   rain   a refresher for the race driver in wind and on soaked roads
cd "$(dirname "$0")/.." || exit 1; export VECLIB_MAXIMUM_THREADS=1; T=training/$1; B=training/bin; mkdir -p $T/easy $T/real $T/adapt $T/race
node tools/export.mjs $1 $T/road.txt > /dev/null || exit 1; run() { "$@" || echo "FAILED: $*"; }
case $2 in
  easy) node tools/export.mjs $1 $T/easy.txt 1.15 > /dev/null; run $B/train $T/easy.txt $T/easy 5 ${3:-2600} 5e-4 1.5e-5 0.99 0 10 > $T/1-easy.log; cp $T/easy/best.f32 $T/now.f32;;
  real) CURIOUS=0.4 run $B/train $T/road.txt $T/real 31 ${3:-1800} 5e-4 1.5e-5 0.99 0 10 $T/now.f32 > $T/2-real.log; cp $T/real/best.f32 $T/now.f32;;
  adapt) CURIOUS=0.1 run $B/train $T/road.txt $T/adapt 41 ${3:-400} 2e-4 2e-5 0.99 0 10 $T/now.f32 > $T/3-adapt-$(date +%H%M%S).log; cp $T/adapt/best.f32 $T/now.f32;;
  tune) run $B/polish $T/road.txt $T/now.f32 $T/tuned.f32 ${4:-7} ${3:-60} ${5:-0.004} ${6:-0.0013} > $T/4-tune-$(date +%H%M%S).log && cp $T/tuned.f32 $T/now.f32; tail -1 $T/$(ls -t $T | grep 4-tune | head -1);;
  race) CURIOUS=0.15 run $B/train-race $T/road.txt $T/race 6 ${3:-1500} 2e-4 1.5e-5 0.99 0 -14 $T/now.f32 > $T/5-race.log;;
  rain) mkdir -p $T/wet; SOAKED=1 CURIOUS=0.13 run $B/train-race $T/road.txt $T/wet 36 ${3:-520} 1.7e-4 1.5e-5 0.99 0 -14 $T/race/last.f32 > $T/7-wet.log && cp $T/wet/last.f32 $T/race/last.f32;;
esac
