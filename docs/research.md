# What the research says

Collected 25 December 2026. "Est." marks an estimate, not a sourced fact.

## Car (2025)
Minimum 800 kg with driver; 3.6 m wheelbase; 44.6 to 46.1% weight on the front; downforce area about 5.3 m2 and drag area 1.65 m2 (est.);
DRS cuts drag by about 20%; 120 kW electric motor, 4 MJ a lap (33 s at full power). Speeds at 12,000 rpm by gear: 110, 137, 167, 195, 229, 263, 301, 338 km/h.
Real lap targets at Suzuka: 1.0 g acceleration at 200 km/h, about 2.9 g sideways at 105 km/h, 4.6 to 5.1 at 203, 5.5 at 250.

## Tyres (model constants are estimates, tried on a synthetic lap only)
Per tyre or axle: surface Ts, core Tc, wear w; P = slip power in W, v in m/s, Fz in N, W = wetness.
    dTs = (0.6 P H - 110 (Ts-Tc) - (15+1.2v)(Ts-Tair) - (0.9+4W) v (Ts-Ttrack)) / 1500
    dTc = (0.008 Fz v H + 110 (Ts-Tc) - 10 (Tc-Tair)) / 11000
    dw  = 0.85 P (1 + hot^2) / (L * 905000),  hot = max(0, Ts-To-20)/25     (scale P so a race lap averages 10 kW)
    x = 0.35 Ts + 0.65 Tc - To;  fT = (1 - 0.30 x^2/(x^2+2025)) (1 - 0.10 clamp((Ts-To-25)/40))
    fw = max(0.55, 1 - 0.045 w - 0.12 c^2),  c = max(0, w-0.85)/0.15
Best temperature To, grip, life L in laps: C1 105/.982/40, C2 104/.991/34, C3 103/1/28, C4 101/1.008/20, C5 98/1.015/15, inter 70/.80/30, wet 58/.66/30.
Slick to inter crossover is about 112% of a dry lap, inter to wet about 118%. Slicks leave 70 C blankets, inters 60 C, wets none.
Slick in wet: max(0.3, 1 - 0.78W - 1.5 max(0, W-0.25)^2); inter 1 - 0.45W; wet 1 - 0.15W.
Nominations 2025 (hard/medium/soft): Suzuka C1/C2/C3, Monza C3/C4/C5, Spa C1/C3/C4, Silverstone and Interlagos C2/C3/C4.

## Traffic, rules, people
2025 cars lose 35% downforce 10 m behind another and 20% at 20 m: loss = 0.61 e^(-d/18), at most 40%. A tow is worth 10 to 15 km/h.
Track limits in a race: strikes 1 to 3 are warnings, strike 4 and after cost 5 s. Pit limit 80 km/h. Lights hold 0.2 to 3 s; reactions average 0.2 s.
Heart rate about 180 bpm; cockpit 36 to 66 C. Neck load about 32 kg at 5 g.

## Race strategy
lap = base + compound + slope*age + fuel*laps_left + cold + dirty + noise. Fuel about 0.055 s a lap; cold out-lap +1.0 s; dirty air 0.35 s a lap within 1.2 s.
Pit loss at Suzuka 22.4 to 23.5 s green, about 17.5 under VSC, 16 under a safety car. SC 1.4% a lap, VSC 0.56% a lap, retirement 0.2% a driver-lap (2% on lap 1).
Pass if the projected gain beats 1.26 - 0.035 x speed difference (km/h). Best one-stop lap: (c2 - c1 + k2 N)/(k1 + k2).
Traps in OpenF1: stints.lap_end gives away the future; a lap is known only at date_start + lap_duration; never use a race's own slopes as its priors.
Baselines over 93 races: win Brier per driver .0293 and log loss 1.44 from grid position alone. Pole won all four Suzuka races 2023 to 2026.
Races: Suzuka 2023 = 9173, 2024 = 9496 (most strategy variety), 2025 = 10006. Live data needs OpenF1's paid plan (9.90 euro a month); it becomes free 30 minutes after a session.

## Feel
Camera: chase 6.5 m behind, 1.7 m high, 48 degree vertical view, horizon at 40 to 45% from the top. Spring the car-local offsets, never world position.
Wider view and dense roadside objects raise the sense of speed; motion blur doesn't, it only hides strobing. No shake above 15 Hz, none with reduced motion.
Keys mean "share of the front tyres' best slip", ramped 0 to 1 in about 0.17 s, and steering backs off when the rear slides.
Fun first: short corner duels with instant restarts, a ladder of real lap times, markers where younger AIs crashed, one prompt instead of a menu.
