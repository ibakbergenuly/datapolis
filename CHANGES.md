# Datapolis v0.31: crash damage and traffic that reacts

23 Dec 2026.

- **Crash damage** (`src/world/damage.ts`): all vehicles dent where they are hit. The nose, tail and flanks fold in, the paint scrapes, a broken corner loses its lamp, and a badly hurt engine smokes and loses up to 30% of its power (never enough to strand you). The bar under the speedometer shows what is left. Repair it at Datapolis Tuning; races start with a repaired car, and a wreck left 150 m behind is repaired.
- **Crashes with momentum** (`src/world/vehicle.ts`): hitting another vehicle shares the momentum by mass, so a car is shoved aside and a bus hardly moves. Off-centre hits spin both. Parked cars dent and set off their alarm.
- **Traffic** (`src/world/traffic.ts`, was in `index.ts`): drivers keep their distance from the car ahead (they used to drive through each other), brake, swerve and honk when you are about to hit them, pull over for your siren, and go round you if you block the lane. A car that is hit hard slides loose, can hit others, waits with its hazard lights on and drives off again.
- **Lights and sound:** brake lights by day and night, hazard lights, other drivers' horns (from their side, fading with distance), glass and metal in a crash, car alarms.

# Datapolis v0.30: city polish 1 (trees, night, wheels, handling)

22 Dec 2026. No new missions: the things you look at and touch all the time are better.

- **Trees** (`src/world/trees.ts`): leafy crowns on branching trunks in three shapes, replacing the smooth blobs. They sway in the wind (more in a storm), and leaves between the camera and the player dissolve, so a tree no longer hides the action.
- **Night** (`src/world/nightlights.ts`): brighter moonlight and a blue fill, real light from the street lamps nearest the player, a real headlight on the car you drive, and head and tail lights on the traffic. Low quality keeps the painted light pools only.
- **Wheels** (`src/world/wheels.ts`): the moulded wheels are cut out of all 15 vehicle models as they load, and real ones roll and steer in their place, including on rivals, police and mission cars.
- **Handling** (`src/world/vehicle.ts`): cars have sideways motion and tyre grip, so they run wide when pushed too hard, slide in a drift (up to about 36 degrees, held on the throttle) and straighten out again. The body moves on springs under braking, cornering, crashes and landings. Top speeds and acceleration are unchanged.
- **Tyre marks** (`src/world/skids.ts`): slides and handbrake stops leave rubber on the road.

# Datapolis v0.29: predictions before results

14 Dec 2026. Rent by the River and The 99% Camera now ask you to predict the result of a real run before showing it. Gradient descent is simulated from the current line and then replayed step by step; locking a rent model tests the same held-out listings after your call; the camera reveals the same test month it asked about. Wrong calls never cost stars, and the case debrief counts the outcomes you called correctly.

# Datapolis v0.28: city emergencies

3 Dec 2026. Every 7 to 10 minutes of free play, when you're not in a mission, job, chase or race, the city has an emergency. Each one changes the world, asks you one data decision, then gives you a timed drive. Pick wrong and you get there with less time. Ignore it and it runs its course without you.

- **Flash-flood warning** (pays D$ 350; `src/world/emergency.ts`):
  - The storm brings rain around you, lightning flashes with thunder that arrives later and softer when the strike is far, greyer fog, dimmer light and slippery roads: weaker brakes, slower steering and easier drifts.
  - The decision: five rain gauges report every 10 minutes. Which drains top 50 cm first? Fit each gauge's trend by least squares and extrapolate. The highest reading right now is never the first to flood; the steepest trend is.
  - Then drive sandbags there.
- **Blackout** (pays D$ 350): night falls and the street lights and windows go dark. The decision: four substations' load over the last half hour. One failed and stayed down, a change point; another only dipped once, an outlier. The explanation covers the idea behind change-point detection (CUSUM). Then drive to the failed substation to reset it.
- **Harbour flood** (pays D$ 400): water rises over the east end of Harbour Road, and cars in it slow down and lose grip. The decision: a day of tide-gauge readings. How high will the next high tide reach? Split the series into a 12.4-hour tide plus a rising surge. Copying the last high tide misses the trend. Then shut the flood gates.
- **Charts:** line labels no longer overlap.

# Datapolis v0.27: story missions, Act 1 "The Leak"

3 Dec 2026. A story to follow. Someone calling themselves Null is selling the city's data. Deputy Director Hale, waiting by the Bureau's doors under a yellow M, sends you after them over three missions. Each mission mixes driving with a data puzzle, and the last one has a twist you can spot early if you read the numbers carefully.

- **Mission 1, "Something's Leaking"** (pays D$ 400): drive to the Data Centre against the clock. The sysadmin shows yesterday's server logins hour by hour, with each hour's 4-week average. Which hour is out of line? Not the busiest one: the answer is 03:00, about 18 standard deviations above its own normal (a Poisson spread of √mean). Then tail the people-carrier that leaves: stay between 14 and 110 m for 70 s. Too close and they spot you; too far and you lose them.
- **Mission 2, "Hot Drive"** (pays D$ 500): drive to the harbour warehouse and grab the drive. Two black SUVs come after you, routed through the street graph. Get back to the Bureau within 2.5 minutes, or shake them off for 12 s. A damage meter fills as you get hit, and the mission fails when it's full.
- **Mission 3, "Null"** (pays D$ 800): three radio receivers heard Null's last upload, and signal strength gives a distance from each. Click where the circles cross. You're scored against the least-squares point, found by Gauss–Newton steps, the same idea behind GPS. Then race to Old Town and box in Null's car. The twist links back to the badge from the login logs in Mission 1.
- **How it plays:**
  - Short cut-scene camera moves.
  - Dialogue one line at a time at the bottom of the screen (click, E or Space for the next line), voiced by the browser's speech synthesiser with a different pitch for each character when sound is on.
  - A mission panel with timers, gap, damage and catch meters, and a yellow GPS line.
  - A failed mission offers "Try again".
  - Jobs, patrols and street events step aside while a mission runs.
- **Engine** (`src/world/missions.ts`): missions are scripts of stages: go to, talk, puzzle, tail, escape, chase. Tail and chase cars wander the street graph without U-turns, and they wait while you find a car.

# Datapolis v0.26: driving thrills

2 Dec 2026. Driving now rewards style.

- **Combos** (`src/world/thrills.ts`): drifts, near-misses and stunt jumps add points to a running chain, with a multiplier up to ×8. The scoring follows the arcade pattern of games like Burnout and Project Gotham Racing.
  - Keep doing stunts before the chain timer runs out (about 3 s) to keep the chain going.
  - Crash and the chain is lost ("Wrecked").
  - Let the timer run out and the chain is banked: you get cash (one D$ per 40 points) and nitro. Your best combo is saved.
  - A big counter in the upper middle of the screen shows the chain, the multiplier and a timer bar.
- **Drifting:** hold Space (handbrake) while steering above about 30 km/h. The tail swings out by a visible slip angle, the car turns faster and loses speed only gently, the rear wheels smoke and the tyres squeal. Points are speed × turn rate for as long as the drift lasts.
- **Near-misses:** pass traffic at speed with less than 1.3 m between the bodies, without touching, for 150 to 600 points depending on how close and how fast. A unit test checks that wide or slow passes don't count.
- **Nitro:** hold Shift (or N; a Nitro button on touch screens). You get twice the acceleration and a 30% higher top speed while the tank lasts, with a blue-orange exhaust flame and a roar. The tank refills slowly, and faster when you bank combos. Its gauge sits under the speedometer.
- **Feel:**
  - Screen shake uses Eiserloh's trauma model (GDC 2016): hits add trauma, and the shake is trauma squared, so small knocks stay small and big crashes rattle.
  - Sparks fly from crashes and a dust puff marks each landing.
  - The field of view widens with speed and more with nitro, and speed lines appear near top speed.
  - All of this is off with reduced motion.

# Datapolis v0.25: a living city (open-world stage 4 of 4)

1 Dec 2026. Things happen on the streets: someone asks for a quick data decision, ramps send you flying, and the car has a radio.

- **Street questions:** every couple of minutes, when you're not on a job, chase or case, someone appears on a nearby pavement with an orange "!" (also on the minimap). Walk up and press E. Each question is generated fresh, the correct answer is worked out with a standard test, and the explanation shows the numbers. A right call pays D$ 80.
  - **Café owner:** which menu board brought more people in, A, B, or can't tell yet? Answered with a two-proportion z-test.
  - **Street magician:** is the coin fair, given k heads in n flips? Answered with an exact binomial test.
  - **Bank clerk:** which cash-machine withdrawal needs a fraud check? Answered with Tukey's fences, Q3 + 1.5 × IQR, and why quartiles beat mean ± 2 SD when one value is extreme.
- **Stunt jumps:** six yellow-and-black ramps on long straights, marked on the minimap until you've done them.
  - Drive up a ramp fast and you fly as a projectile: no grip or steering in the air, and the game goes into slow motion. Bumping traffic and pedestrians is ignored while you're well off the ground.
  - Each landing shows the distance flown and air time, next to the textbook range from the ramp's height: (v cos θ / g)(v sin θ + √((v sin θ)² + 2gh)).
  - The first jump off each ramp pays D$ 150.
- **In-car radio** (`src/world/radio.ts`): press Q while driving to switch between stations. All of it is generated in the browser, so there's nothing to license.
  - **Datapolis FM:** lo-fi beats. A I–vi–IV–V progression of seventh chords at 78 bpm, with swung hats, kick and snare, a bass line, a sparse pentatonic melody, a warm low-pass filter and vinyl crackle.
  - **Signal & Noise:** ambient pads and bells through a feedback delay.
  - **Data News:** headlines built from the live game (where surge pricing is highest, the City Index Fund's day, cases closed, speed cameras), read by the browser's speech synthesiser.
  - The radio stays on your chosen station from car to car and goes quiet when the sound is off.

# Datapolis v0.24: things to buy, and a stock market (open-world stage 3 of 4)

1 Dec 2026. Somewhere to spend what you earn. Four new places in the city, each with a marker on the ground and an icon on the map. Press E (or tap) when you're on the marker.

- **Datapolis Tuning** (on Harbour Road, east of the plaza; drive onto the orange marker):
  - Three engine stages, at D$ 400, 900 and 1,800, raise top speed and acceleration by 7%, 14% and 22% for every car you drive.
  - The menu shows top speed and 0–100 km/h time for the car you're in, worked out from the game's engine model. It explains why a small rise in top speed cuts the 0–100 time so much.
- **Thread & Needle** (on the pavement by Bootstrap Bazaar): six outfits from D$ 150 to 600 for the analyst. They recolour the jacket, shirt and trousers and are saved with your progress.
- **Old Town apartment** (D$ 2,500): your own place. Sleep until 07:00, which also clears your heat and saves the game.
- **Trading floor** (at the Stock Exchange; `src/world/market.ts`): four fictional companies and a City Index Fund. Prices move once per game hour under a one-factor model (Sharpe's single-index model, 1963): each company has its own drift, its own exposure to a shared market shock, and its own noise.
  - The index holds all four equally, so their separate shocks partly cancel and it's less volatile. That's diversification, and a unit test checks it holds over a long run.
  - Buy or sell with a 0.5% fee per trade. Each row shows a 48-hour sparkline, the hourly risk (the standard deviation of returns over the past week), and the hourly return as a mean ± 2 standard errors. The point: a week of data tells you how bumpy a stock is much better than which way it will go.
- **Wallet:** shopping and trading appear in the breakdown.

# Datapolis v0.23: police chases and heat (open-world stage 2 of 4)

1 Dec 2026. This stage adds police chases and a heat meter. There are no weapons: you catch a suspect by boxing them in, and the police catch you by pulling you over.

- **Patrol** (`src/world/pursuit.ts`): get into the police car and press T. Dispatch soon calls about a fraud suspect fleeing the Stock Exchange in a white coupé.
  - The suspect drives the street graph. At each junction they go straight on, left or right with their own hidden odds. There are four suspects, each with different habits.
  - The chase panel learns those odds from the turns you see, using Laplace's rule of succession: it adds one to each count, so a turn you haven't seen yet still gets a chance. The minimap shows an arrow at the next junction pointing to the likeliest turn, so you can cut the corner.
  - Stay within 9 m to box them in. While you're close they have to slow down, and a meter fills.
  - They get away if you fall more than 220 m behind for 8 s, or if 3 minutes pass. A red GPS line leads to them while they're far off, and your siren comes on by itself.
  - The result card compares your estimate with the suspect's real odds. It also scores the model's guesses against simply always guessing "straight on", so you can see when a simple rule beats a noisy model.
  - A catch pays D$ 200, plus D$ 1 for every second under 3 minutes.
- **Heat:** eight speed cameras stand on long straights (yellow boxes on poles, also shown on the minimap).
  - Each camera compares your speed with the traffic it normally sees (about 32 ± 4 km/h). It flags you if you're more than 3 standard deviations above the mean: a z-score, the simplest kind of anomaly detection. You get a flash, a fine and +1 heat (+2 if z is over 8). The notice shows your speed, the traffic's mean and spread, and your z.
  - Heat shows as five lights under your rank and drops one level every 40 s without trouble.
  - At 3 heat a traffic police car comes after you, routed through the street graph; at 5, two come. If one stays within 8 m for about 2 s you're pulled over: a fine of D$ 50 per heat level, and your heat is cleared. Get 90 m away and stay out of reach for 15 s, and your heat drops to 2.
  - Emergency vehicles with the siren on aren't fined, and fines never take you below D$ 0.
- **Computer drivers:** suspects and police reuse the Grand Prix's driving model (cornering speed limits and braking for traffic ahead). Their routes can be swapped while they're moving, and they brake and swing round slowly before doubling back.
- **HUD:** pop-up notices move below the job and chase panels so they don't cover them. Fines show in red in the wallet.

# Datapolis v0.22: money and side jobs (open-world stage 1 of 4)

1 Dec 2026. This is the first step towards an open-world loop like GTA's, without weapons or violence. You earn money, and there are side jobs to earn it with. Each job is a decision with a data idea behind it.

- **Wallet:** cash (D$) is shown in the top-left panel and saved with your progress. You start with D$ 200. Click the cash to see where your money came from and your recent payments. You earn from:
  - Cases: a first solve pays D$ 150 plus twice your score; a replay pays your score.
  - The Grand Prix: D$ 250 / 150 / 100 / 50 by place, plus D$ 100 for a personal best.
  - The Surf Park: D$ 150 / 100 / 60 by medal, or D$ 30 for finishing.
  - Data Cards: D$ 50 each.
  - Side jobs.
  Things to buy come in stage 3.
- **Taxi** (`src/world/jobs.ts`): get in any taxi and press T to go on duty. Three fare offers come in at a time, each showing the trip, the unpaid drive to the pickup, a surge multiplier and the fare.
  - Surge is demand over supply in the pickup's neighbourhood. Offices peak at the 8:00 and 18:00 rush and nightlife areas late at night, on the game's clock.
  - You pick up the passenger at the kerb (a yellow light column) and drop them off (green), following a GPS line on the minimap and the city map.
  - Bumps and lateness cost you the tip.
  - Going off duty shows a shift report: for every ride, the estimated pay per minute of all three offers, whether you took the best one, and what you actually earned.
- **Courier:** stop any vehicle in the orange bay at the parcel depot on Harbour Road (east of Data Docks) and press T. You get five parcels for five addresses against the clock, delivered in any order you choose; there's no GPS here, because planning the order is the job.
  - The results compare your order with the shortest possible one (all 120 orders tried) and with the "nearest stop next" rule, on a map of both routes. This is the travelling salesman problem on real streets.
  - Pay is D$ 35 a parcel plus D$ 2 for every second left.
- **Street graph** (`src/world/roadgraph.ts`): intersections and road ends are nodes, and shortest routes are found with Dijkstra's algorithm. A road stretch counts only if a car-sized ball can roll along it, so routes go round the plaza's sculpture instead of through it. Unit tests check that routes stay on roads, that blocked stretches force a detour, and that the exhaustive search is the true optimum and never worse than nearest-neighbour.
- **Sound:** a cash-register "ka-ching" when you're paid.
- **Fix:** on phones and tablets, the on-screen buttons placed directly on the page (Drive / Get out, Talk, Race and the new job button) couldn't be tapped, because they inherited `pointer-events: none`. They can now.

# Datapolis v0.21: people that move and stand like people

1 Dec 2026. Follow-up to v0.20's shading: how people move and touch the ground. All new code is in `src/world/motion.ts`.

- **Contact shadows:** after Iwanicki, *Lighting Technology of The Last of Us* (SIGGRAPH 2013), which approximates characters with simple shapes that darken the ground under them. Every walker, stander, queuer, citizen and the player gets a soft ellipse of occlusion under the feet, longer along the way they face. There is one instanced draw call for everyone within 70 m. The ellipse fades while you are in the air, and it is slightly darker at night when sun shadows are weak. This means people no longer look as if they float when they stand in shade.
- **Idle life:** after Perlin & Goldberg, *Improv* (SIGGRAPH 1996). Layered smooth noise on the chest, neck and head adds breathing (about 14 breaths a minute), a slow sway of the upper body, and small head drifts at two speeds. It runs on top of every clip at a strength set per clip: full when standing, a little while walking, none when running. Rotations are in the character's own frame, so they work for both rigs (the UE-style crowd and the Mixamo citizens).
- **Gaze:** after Lee, Badler & Badler, *Eyes Alive* (SIGGRAPH 2002). When you are not near, case citizens glance around. Each glance holds for a skewed, roughly exponential time (mostly short, sometimes long), then they look back ahead. Within 14 m they watch you, as before.
- **Turning at the end of the block:** walkers used to reverse on the spot and slide backwards while turning. They now walk where they face and turn at a walking pace (about 2.5 rad/s), stepping round in a small arc towards the kerb.
- **Leaning into turns:** the player leans by tan θ = v·ω / g (the centripetal acceleration over gravity), capped at about 9°. It straightens in the air and in conversations. This is off with reduced motion.
- **Fix:** head turns (and the new idle motion) now apply only on frames where the animation actually updated. Before, distant citizens on reduced-rate animation could add the same head turn twice.

# Datapolis v0.20: more realistic people (shading from the literature)

1 Dec 2026. New lighting models for skin, cloth, hair and eyes on every character: passers-by, the crowd, case citizens and the player. They are injected into three's physically based lighting, so they work with every light, the cascaded shadows and the sky's environment lighting.

- **Skin:** an analytic fit to Penner & Borshukov's *pre-integrated skin shading* (GPU Pro 2, 2011). Light scattered under the skin wraps past the shadow line, red furthest, so the edges of shadows on faces and hands glow warm instead of cutting to grey. In shade, the skin's ambient light is warmed in the same spirit.
- **Cloth:** the "Charlie" sheen distribution (Estevez & Kulla, *Production Friendly Microfacet Sheen BRDF*, 2017) with Neubelt & Pettineo's visibility term (2013). It adds the soft bright rim that woven fabric shows at grazing angles, on tops and trousers.
- **Hair:** Kajiya & Kay's strand model (1989) with Scheuermann's two shifted highlights (GDC 2004): a sharp white highlight and a broader one tinted by the hair colour, stretched across the strands. Hair now reads as hair rather than a painted cap.
- **Eyes:** glossy, so they catch a highlight from the sky and sun.
- **Mixamo characters** (case citizens and the optional player bodies) have no skin mask, so their skin is found per pixel with Chai & Ngan's YCbCr skin-colour map (1999), with soft edges. They then get the same skin and cloth lighting.
- **Crowd variety:** six body and hair types (was four), following McDonnell et al. (*Clone Attack!*, SIGGRAPH 2008; *Eye-catching Crowds*, 2009), who found that people spot cloned crowd members by the head and upper body first.

# Datapolis v0.19: graphics step 1, a physically based sky and long shadows

1 Dec 2026. The first of the research-based graphics upgrades, built on the existing WebGL2 renderer. The game's custom shaders (people's clothing, building windows) are written for WebGL, so moving to WebGPU is a separate step.

- **A physically based sky** (`src/world/atmosphere.ts`), after Hillaire, *A Scalable and Production Ready Sky and Atmosphere Rendering Technique* (EGSR 2020), simplified for WebGL2:
  - A transmittance lookup table (256 × 64) covering air (Rayleigh), haze (Mie) and ozone, computed once.
  - A sky-view lookup table (192 × 108), recomputed only when the sun moves.
  - A sun disc dimmed by the air in front of it.
  - A lift towards white near the horizon, standing in for light that has scattered many times.
  - The result: deep blue skies by day, warm horizons at golden hour, orange-to-blue sunsets, and a dark blue night with stars.
- **Aerial perspective:** distant buildings now fade into the actual colour of the sky behind them (warm towards a low sun, blue away from it) instead of a flat grey fog. It is computed in the final post-processing pass from the depth buffer; Low quality keeps the old fog.
- **Environment lighting from the new sky:** the ambient light and reflections (water, glass) come from a brighter copy of the same sky, so shade and reflections match the time of day.
- **Cascaded shadow maps** (Engel, 2006), using three.js's CSM add-on, on High quality:
  - Shadows now reach about 260 m instead of about 36 m, so distant buildings and trees cast them.
  - Two cascades; the far one draws only large casters (buildings and merged blocks).
  - CSM is attached without breaking the custom shaders: each material's own shader hook runs first, gets its own program cache key, and is restored correctly when quality drops. A bug that left the player without clothes after switching quality was found and fixed this way.
  - Medium and Low keep the single shadow map.
- **Tonemapping:** AgX and Khronos PBR Neutral were compared against ACES on the same scenes. ACES, with the existing colour grade, kept the richest colour, so it stays.
- **The Surf Park sky** fades into haze below the horizon, instead of the brown "ground" colour that a sky normally has down there.
- **Cost on High,** at a busy street: 766 draw calls (was 373) and 1.8M triangles (was 0.9M), mostly from the second shadow cascade. Medium is unchanged (363 calls). Low is unchanged apart from the new sky.

# Datapolis v0.18: five more vehicles, and the vehicle licence on record

30 Nov 2026.

- **Licence:** the game's ten vehicles turned out to come from Mint's free car models (mint.gg), which are CC0 1.0 (public domain): commercial use, modification and redistribution are allowed with no attribution needed, and the designs are generic rather than real brands. `THIRD_PARTY_LICENSES.md` and `assets-src/README.md` now record this. It was the last asset whose terms were not written down.
- **New vehicles from the same set:** a minivan, an estate car, a coupé, a red double-decker bus and a lorry (semi-truck tractor). Each is scaled to real-world size and handles to match: the bus and lorry are heavy and slow.
- **Parked and drivable:** one of each, out in the newer districts. The coupé is in Old Town, the estate car on Observatory Hill, the minivan in Westbrook, the double-decker outside the Riverside Cinema, and the lorry in Harbour Works.
- **More traffic for the bigger city:** 36 vehicles on High (was 28) and 16 on Low (was 14), using all fifteen models.

# Datapolis v0.17: Case DB-0205, Is It a Random Walk?

30 Nov 2026. An eighth case, set at the Stock Exchange in Northgate. It is about time series, autocorrelation and multiple testing.

- **The story:** Hana Sato, Head of Market Surveillance, has a trader who says she can predict one stock from yesterday's move. There is a year of daily data for eight stocks (the names on the ticker). Find out whether any of them is not a random walk, and be sure before accusing anyone.
- **Steps:**
  - **Frame:** test returns, not prices.
  - **Explore:** for each stock, its price chart, a lag plot of today's return against yesterday's, and autocorrelation at lags 1 to 10 against the ±1.96/√n band.
  - **Many tests:** 80 tests at 5% give about 4 false alarms.
  - **Test:** every stock and lag plotted as z = ρ√n, with lines at 5% per test and at the Bonferroni 5% overall (|z| > 3.02). Tick the stocks to refer to surveillance.
  - **Confirm:** variance ratios VR(q) for q = 2 to 20, against the random-walk band (Lo–MacKinlay).
  - **Decide:** with the lag-1 autocorrelation of the stock you refer.
- **The data:** one stock, chosen at random, mean-reverts (AR(1), φ between −0.28 and −0.36). The others are independent returns. Simulated over 300 seeds, the manipulated stock clears the Bonferroni line 98% of the time, while about 3 innocent crossings per case appear at the naive line: that is the trap.
- **The payoff:** the stock you refer shows as SUSPENDED in red on the Exchange's live ticker, and stays suspended in your save. Refer the wrong one and an innocent company is suspended.
- **Concept demo:** five new random walks at the press of a button, all pure coin flips, and most look like trends.
- **The Exchange plaza is a district,** with Hana waiting by the bell-curve sculpture, fast travel, a sign, a notice board and a health bar.
- **Tests:** `test/play.py` plays the case end to end and photographs the suspended ticker.

# Datapolis v0.16: Case DB-0204, The Lost Asteroid

30 Nov 2026. A seventh case, set at the Gauss Observatory on Observatory Hill. It is about least squares and extrapolation.

- **The story:** Dr Leah Brandt's team has found a new asteroid, Datapolis-1, on ten clear nights before it slipped into the Sun's glare. On day 50 it reappears, and the telescope sees only 1.5° of sky. Point it wrong and the asteroid is lost for years, as Ceres was in 1801 until Gauss worked out where to look.
- **Steps:**
  - **Frame:** the job is to fit a trend and then extrapolate.
  - **Field work:** stand at the observatory door and use the telescope (E for one night, or "Record all nights"). The dome swings round for each night, and the asteroid's positions draw a track across the sky.
  - **Fit a straight line:** a least-squares line with its residual plot. The residuals arch, so the line is missing curvature.
  - **Choose a model by forecasting:** fit degree 1, 2, 3 and 5 on the first seven nights, then score each on the last three. In-sample error keeps falling with degree; forecast error does not.
  - **Extrapolate to day 50:** your model's curve through the glare, with a ±2 standard-error band from (XᵀX)⁻¹, the telescope's field of view, and the straight line for comparison.
  - **Decide:** where to point, and how to search.
- **The payoff:** the observatory dome turns to your prediction. In the sky you see the recorded track, your aim, and where Datapolis-1 really is, labelled "Found" or "missed by x°". It stays there after the case is closed.
- **Concept demo:** move a line and watch each residual's square grow or shrink, then solve the normal equations.
- **Observatory Hill is now a district,** with a district sign, a notice board, fast travel, a health bar at the Bureau, and Dr Brandt waiting on the lawn.
- **Tests:** `test/play.py` plays the case end to end, including the telescope field work, and checks that the ten recorded nights match the case data.

# Datapolis v0.15: Old Town and Observatory Hill

30 Nov 2026. The city grows 120 m west, with two new districts on two new north–south avenues (x = −240 and x = −300). Every east–west street now runs through to the new western edge.

- **Old Town**:
  - Heritage stone buildings and terraces.
  - The **Datapolis Library**: a columned stone hall with front steps and a green copper dome on a colonnaded drum.
  - **Old Town Square**: cobbles, benches and trees around the **Clock Tower**. Its four faces keep real time (your computer's clock) and light up at night.
- **Observatory Hill**:
  - Houses around a lawn with the **Gauss Observatory**: a white dome that slowly turns, with its slit and telescope turning with it. (Gauss used least squares to predict where the lost asteroid Ceres would reappear, in 1801.)
- **Signs and maps:** "Now entering" notices, district signs at the new entrances, and map labels for both districts and their landmarks. Cars can drive the new streets, and the quayside walk and railings continue west along the river.

# Datapolis v0.14: the Surf Park

30 Nov 2026. A Counter-Strike-style surf course floats in the sky north of Tech Park. It runs on a faithful port of the Quake/Source movement rules and teaches the maths behind them as you ride. Based on Healey Codes, ["The Math Behind Counter-Strike Surfing"](https://healeycodes.com/the-math-behind-counter-strike-surfing).

- **Getting there:** walk into the glowing portal in Tech Park and press E. To leave, press X or use "Back to the city".
- **The course:** three stages and five ramps, 600 m long, starting 184 m up. It takes about 18 seconds.
  - **First ramp:** drop on to a long ramp, then glide on to a second one in line.
  - **Switch sides:** the ramps sit under your line, so you may land on either face.
  - **Booster:** a trigger_push box launches you on to the big final ramp.
  - Checkpoint rings along the way. If you fall, you respawn at the last one (R); T restarts the run.
- **Movement physics** (`src/world/surfphys.ts`), as in the Source engine at 100 ticks per second, converted from Hammer units to metres:
  - Accelerate on the ground, and AirAccelerate with the 30 u/s cap on the wish speed (sv_airaccelerate 150).
  - Friction and jumping on the ground only. A surface is ground only if its normal has n.y > 0.7.
  - ClipVelocity on every contact: v ← v − n (v · n).
  - sv_maxvelocity 3,500 u/s, clamped per axis, so a diagonal can go faster.
  - Ramps are convex prisms with a sloped nose, so arriving low glances you up on to the face instead of stopping you dead.
- **Assist** (on by default, G to toggle):
  - The camera follows your velocity, and the screen shows the key that presses you into the ramp under you (or the one you are about to land on).
  - While you hold that key, assist turns your aim outwards by up to asin(30 / v). That limits the push so you ride a few metres below the ridge, which is what a surfer does with the mouse.
  - With assist off, you aim with the mouse or the arrow keys, as in the real game.
- **Surf School:** six short lessons appear the first time each rule matters, using your own numbers:
  - wish direction;
  - the 0.7 rule, with this face's n.y;
  - ClipVelocity, with the speed you kept on that landing;
  - switching sides;
  - the booster;
  - the per-axis speed cap, the moment your x speed hits 3,500 while your total keeps climbing.
- **Physics lens** (L): a live top-down view of your velocity, your wish direction and the ramp's normal, with |vx| and |vz| against the cap, and v · wish compared with the 30 u/s budget.
- **Results card:**
  - Your time with a medal (gold under 18 s, silver under 20.5 s, bronze under 25 s), and a speed plot with the 3,500 cap line and your largest axis.
  - Split times against your best.
  - "What the maths did on this run", with four cards built from your run: the 0.7 rule, the speed you kept on landing, the 30 u/s air budget, and the per-axis cap (L∞ against L2).
- **Feel:** rushing wind rises with speed, and the fog thins while you surf. Your character leans into the ramp.
- **Tests:**
  - `test/unit/surf.test.ts` checks that the course can be finished with the taught controls from every checkpoint, even with a 0.7 s reaction time.
  - It also checks that air acceleration caps v · wish but not speed, that the clamp is per axis (√2 × 3,500 on a diagonal), that every ramp face is surfable, and that a landing keeps |v − n (v · n)|.

# Datapolis v0.13: Tech Park, the Stock Exchange and the Arena

30 Nov 2026. The city grows north into a new Tech Park, Northgate gets a real Financial District, and Riverside gets a stadium.

- **Tech Park** (new district north of Northgate):
  - A new east–west avenue at z = −176, and every north–south street runs on to the new northern edge.
  - The **Datapolis AI Lab**: a glass drum with a glowing halo turning above the roof.
  - The **Data Centre**: a long hall with rows of cooling fans on the roof and status lights along the front.
  - The **Startup Hub**: a converted brick warehouse with a sawtooth glass roof.
  - Glass towers and mid-rise offices fill the remaining blocks.
- **The Datapolis Stock Exchange** (Northgate, now named the Financial District):
  - A columned hall with a pediment and front steps, facing the plaza.
  - A live LED ticker across the front. Prices follow a random walk and update every few seconds, with green or red changes.
  - A golden bell-curve sculpture (a normal distribution) on the plaza.
- **Datapolis Arena** (Riverside, east of the cinema):
  - An oval stadium with tiered seats, a striped pitch with markings, and a roof ring.
  - Floodlight towers that light up at night.
- **Signs and maps:**
  - "Now entering Tech Park" notices and name signs at the district entrances.
  - The city map labels Tech Park, the Stock Exchange, the AI Lab and the Arena.
  - The University Quarter's boundary moved east so the Exchange counts as Northgate.

# Datapolis v0.12: Harbour Works, Riverside and real houses

30 Nov 2026. The city grows east past the bay and south across the river, Westbrook gets proper houses, and the river and bay can finally be seen.

- **The water is back.** Since the city first grew, grass covered the river and paving covered the bay, so neither could be seen and you could walk across both. The ground now stops at the quay walls. The bay has walls on all four sides, and the distant skyline buildings no longer stand in the river.
- **Harbour Works** (east, Kenney City Kit Industrial):
  - The old construction gate on the main road has opened. Streets continue east to x = 236, with two new north–south roads.
  - Factories, warehouses, chimneys, tanks and a water tower fill the blocks.
  - The north quay has a container yard (stacks one to three high), two blue ship-to-shore cranes and a container ship moored in the bay.
  - Dumpsters, power lines along the quay road, and wind turbines on the far shore.
- **Two bridges and Riverside** (the new south bank):
  - The roads at Cluster Cove and Westbrook continue over the river on bridges, with parapets, lamps and piers.
  - On the south bank: a promenade with benches, lamps, trees and café tables under umbrellas, and restaurants facing the water.
  - The **Riverside Cinema**, with a lit marquee.
  - The **Riverside Wheel**: 42 m across, turning slowly, its cabins lit at night.
- **Westbrook houses** (Kenney City Kit Suburban): real houses replace the plain code-built terraces. Each faces its street, about half with a garden tree.
- **Signs and maps:** name signs at the entrances to Harbour Works and Riverside, "Now entering" notices, and both on the city map. The map now covers the new land and draws the river at its real width.
- **Kits and code:**
  - `scripts/build-kenney-kits.mjs` builds the Suburban, Industrial and Roads kits into `suburban.glb`, `industrial.glb` and `roadkit.glb` (about 1.1 MB in total, lossless textures).
  - `src/world/kits.ts` places them merged into one mesh per kit per 120 m chunk, so each chunk is one draw call and is culled when off screen.
- **Performance:** at the plaza on High, about 270 draw calls and 830,000 triangles.

# Datapolis v0.11: race against rivals

29 Nov 2026. The Grand Prix is now a race: three computer-controlled rivals start on the grid with you.

- **The field:**

  | Driver | Car | Character |
  | --- | --- | --- |
  | Nadia Volkova | sports car | fast on the straights |
  | Marco Ruiz | police car | steady all round |
  | Sam Okafor | taxi | brave in the corners |

  On an empty road they lap in about 28.6, 30.6 and 32.5 s. Traffic slows them, as it does you, so a clean lap in the sports car wins.
- **How the rivals drive** (`src/world/rivals.ts`):
  - They follow a racing line with rounded corners and brake for each corner, using a speed profile from the line's curvature.
  - They slow down behind traffic, the player and each other, and change lanes to overtake when the other lane is clear.
  - The player bumps into them like traffic. Name tags float above each car.
- **Race position:** the timer shows your position (1st / 4, and so on) all the way round.
- **Results:** the results card opens with the finishing order, times and gaps. Rivals still racing when you cross the line have the rest of their lap simulated. Wins and podiums are counted in your save.
- **Clear route:** the school bus, fire engine, SUV, pickup and saloon that were parked on the lap are now parked on nearby streets.

# Datapolis v0.10: the Datapolis Grand Prix

29 Nov 2026. A street-racing time trial on a lap of the city, in any vehicle you can drive.

- **How to race:**
  1. Get into any car. The red sports car on the street east of Bureau Plaza is the fastest.
  2. Drive onto the chequered grid beside the "Datapolis Grand Prix" arch, by Bayes Bay.
  3. Press **R** (or the Race button on a phone).
- **The run:**
  - After a 3-2-1 countdown, you drive one lap of four streets: past Bayes Bay, Bootstrap Bazaar, Chance Market and Linear Lane, then back to the finish. It is about 440 m, with left turns only.
  - Ten glowing checkpoint gates mark the way: the next is bright and the one after faint. The minimap shows the route and the next checkpoint.
  - Traffic stays on, so this is a street race.
  - At each checkpoint the timer shows your gap to your best lap, green when ahead and red when behind.
  - **R** restarts, and getting out of the car cancels the run.
- **Ghost:** a translucent copy of the car from your best lap replays that lap beside you.
- **Results card:**
  - lap time, vehicle, distance, average and top speed
  - a speed trace through the lap against your best, or against your previous best when you set a new one
  - split times at every checkpoint, with the gain or loss
- **Your laps as data:** after three laps, the card gives your average lap time and its standard deviation, and how far your best lies below your average, in standard deviations. This is a gentle introduction to spread and variation, using your own driving.
- **Saved:** your best lap (with its ghost) and your last 40 lap times are saved and restored on reload.
- **New files:** `src/world/race.ts`; `Garage.teleport` in `vehicle.ts`; the race interface in `app.js`. Debug hooks: `World.raceRouteCheck()` checks every leg is clear of buildings, and `World.raceAutoLap(speed)` drives a scripted lap.

# Datapolis v0.9: field work, new lighting and faster rendering

29 Nov 2026. Two cases now have you gather their data yourself in the city, before the analysis. This release also merges Devin's first three pull requests and the lighting prototype.

## Field work (missions upgrade, step 1)

- **New `field` step type** (`src/world/field.ts`, `renderField` in `app.js`):
  - The case file closes and a yellow beam marks where to go.
  - A field-work panel tracks progress.
  - E (or a Play/Ask button on a phone) does the work.
  - When everything is gathered, the case file reopens on its own.

  The values still come from the case's seeded generator, so the analysis and scoring are unchanged. The player is the one who reveals them.
- **The Claw Machine:** after choosing a prior, you play the machine at the quay arcade yourself, 50 goes, ten at a time.
  - A gold claw dips into a pile of prizes, and each win lifts one out.
  - The Update step then feeds in the plays you recorded, ten at a time.
- **The Ten-Shopper Survey:** before any analysis, you walk the Bazaar and ask ten shoppers, marked with a "?", what they spent.
  - Each answers in their own words.
  - The amounts go into your notebook.
  - The analysis uses exactly those answers.
- **Consequences follow your verdict.** The arcade now reflects your recommendation:
  - "Fair Play Certified" with balloons if the claim stands
  - "Trading Standards review" and an out-of-order notice on the machine if you refer it
  - "Testing continues" if you ask for more plays

  The verdict is saved and restored on reload.
- **Talking during field work:** talking to the case's own citizen reopens the case file, and other citizens wait until the field work is done. At a field-work spot, E does the field work instead of talking.
- **The regression test plays both field steps in the city.** It walks up and presses E, then checks that every recorded value matches the case data.

## Lighting (PR #4)

- **Post-processing, using three's own passes:**
  - High: ambient occlusion at half resolution, rebuilt from scene depth, so the scene still renders once
  - High and Medium: bloom and a time-of-day colour grade
  - Low: unchanged

## Rendering and assets (Devin, PRs #1–#3)

- **Public-clone fixes:** the game and tests run without the Mixamo files.
- **New tools and docs:** a performance script (`test/perf.py`) and an audit (`docs/AUDIT.md`).
- **Culling:** off-screen crowd, vehicles, props and trees are no longer drawn, and quality presets set draw distances. Triangles drawn fell by 50–81% depending on the view.
- **Trees:** street and park trees come from the Kenney Nature Kit.
- **Daylight:** a warmer key light and golden-hour warmth.

## Not yet

- Field work for the other four cases.
- A story arc across the cases.

# Datapolis v0.8: a bigger city

29 Nov 2026. The city is about twice the size: new streets continue the grid west and north, and the original city is unchanged.

- **Westbrook** (west, along the river): a residential borough of terraced houses and small blocks.
- **City Hospital:** white blocks with a ward wing, red crosses, an A&E canopy with sliding doors, and an ambulance outside.
- **Westfield Park:** lawns, crossing paths, a pond, about 40 trees and benches.
- **University Quarter** (north): Datapolis University, a stone hall with a portico and clock tower facing a lawn quad, surrounded by stone halls. A taxi waits outside.
- **Northgate** (north): office towers.
- **Getting around:** the new boroughs have name signs, and a "Now entering" notice appears when you arrive. The city map shows the new streets, the park, the hospital and the neighbourhood names. The west construction gate has gone, because that road now opens onto Westbrook.
- **Busier streets:** more walkers (30 on high quality, up from 18) and more traffic (28 vehicles, up from 18).

## Not yet

- The new neighbourhoods have no cases or Data Cards yet. They are ready for the Life Paths design: homes, the hospital and the university as places to live, work and study.

# Datapolis v0.7: the Bureau office, café terraces and people at work

29 Nov 2026. This release uses the Kenney Furniture Kit (CC0, 140 models) and a set of Mixamo work and meeting animations.

- **Walk into the Bureau.** At the City Data Bureau's sliding door on the plaza, press **E** (or **Enter** on a phone) to step inside. The screen fades, and you are on the analysts' floor:
  - six workstations with screens and keyboards, with four colleagues at work
  - a lounge with a sofa, armchair, rug and lamp
  - a meeting table with chairs
  - a kitchen bar with a coffee machine, fridge and stools
  - shelves, plants and a coat rack
  - the Bureau's board on the back wall

  The room has no ceiling, so the camera looks down from above, as in The Sims. The office has walls, furniture you bump into, and a door back out to the plaza.
- **Café terraces:** three terraces on the plaza lawns, each with two tables, chairs and potted plants. Several people sit at the tables, facing each other.
- **Build:** `scripts/build-furniture.mjs` builds all 140 models into `public/furniture.glb` (0.6 MB), scaled to metres; a wall is 2.8 m and a table 0.7 m. The game re-colours the kit's flat colours to fit the city: navy carpets and skirting, darker oak floors. Every placed piece is merged into one mesh per material, about 15 draw calls for the office and terraces together.
- **People at work:** ten new animations, retargeted onto every character at load:
  - analysts type at their desks; colleagues talk across the meeting table
  - two colleagues chat by the coffee machine
  - people on the plaza talk on the phone; terrace guests chat at their tables
  - case citizens wait on the phone, shake your hand when you start talking, and clap when you solve their case
  - arguing, pointing and the water-cooler idle are loaded too, ready for later scenes

  The crowd shader bakes the new seated and phone clips into its animation textures, now half-float to keep them small.
- **Animation build:** `scripts/dev/fbxanims2glb.py` gathers the FBX animations into one file. `scripts/build-workanims.mjs` then trims each clip to 8 s, drops finger tracks except for typing and clapping, and compresses the result into `public/workanims.glb` (0.5 MB). This file is Mixamo-derived, so it ships inside the game build only and is not committed (see `assets-src/README.md`).
- **Reset:** "Reset all progress" now starts again from the welcome screen and the character picker.

## Not yet

- The office has nothing to do yet. It is ready for the Life Paths design: workplaces, a home, the investor boardroom.
- The office is lit by the sky like the rest of the city, so it is dark at night.

# v0.6: choose your character

29 Nov 2026. A new player now chooses their character before the first shift.

- **Character picker:** eight characters, each with a portrait card, name and profession:
  - Alex, Bureau analyst (the original)
  - Sophie and Sam, students
  - Kate, accountant
  - Dr Morgan, doctor
  - Louise, lawyer
  - Pete, construction worker
  - Mia, office worker

  The choice is saved. You can change it any time from the Journal's settings ("Change character"). Professions are labels for now; the Life Paths design will give them gameplay.
- **Loaded when chosen:** each new character is its own file under `characters/` (0.5–1 MB), so the game downloads only the one you pick.
- **Model sources:**
  - Four new Mixamo models: Kate, Dr Morgan and two students. They were converted and compressed with `scripts/build-citizens.mjs --each public/characters`.
  - Louise, Pete and Mia reuse the case citizens' models. When you play as one of them, that citizen switches to a standard character, so there is never a lookalike, and switches back if you change again.
- **Animation:** every character walks, runs and idles with the animation library, retargeted onto its Mixamo skeleton.
  - Some converted files carry their skeleton twice (clothes bound to one copy, body to the other). Both copies now receive the clip; this fixes sleeves that stayed in a T-pose.
- **Portraits:** rendered from the game itself in the idle pose (`scripts/dev/portraits.py`) and shipped as small WebP images (about 5 KB each).

## Not yet

- Three of the uploaded files (the boss, the SWAT officer and a student) are in an older FBX format (version 6.1) that the converter cannot read. They need downloading again from Mixamo in the current FBX format.
- Three uploads were copies of models already in the game. Louise is the bank citizen's model, Pete is the bike-dock citizen's model, and Sophie appears twice.

# v0.5: new animations, Kenney buildings, realistic case citizens

29 Nov 2026. This release uses the three asset packs supplied for the game. Cases, scoring, saves and driving are unchanged.

## What changed

- **Motion-captured animation for everyone.** The Quaternius Universal Animation Library (CC0) replaces the code-made walk, run, idle and talk cycles:
  - Its skeleton is close to the characters' own (the same 65 bone names, with rest poses up to about 20° apart at the neck). Each clip is retargeted at load by moving every bone away from rest in armature space, so poses carry over without twisting.
  - The player, citizens and crowd now use the library's idle, walk, sprint and talking-idle.
  - The walk and run play at the speed that keeps feet planted (measured with `scripts/dev/measure-gait.mjs`). Footsteps follow the cycle.
  - The baked crowd gains a sitting pose, and people now sit on about a third of the city's benches.
  - Clips for jogging, sitting and talking, and driving are also loaded for later use.
  - `people.glb` grows from 1.7 MB to 1.9 MB.
- **Kenney City Kit buildings** (CC0, 26 models, `public/citykit.glb`, 0.3 MB, built by `scripts/build-city-kit.mjs`):
  - About a third of the plain lots (those without shopfronts) now hold Kenney towers, blocks and wide buildings. Each is fitted to its lot, faces the street and has its own colours.
  - A skyline of Kenney towers and blocks stands beyond the river, past the bay and outside the south and west edges, so the city no longer ends at its last street.
  - Their windows glow at night, with a different share of lit windows per building.
  - Every Kenney building in the city is merged into six meshes (one per material), so the whole kit costs six draw calls.
- **Realistic case citizens.** Three Mixamo characters play three case citizens:
  - the businesswoman is Marta Vell (bank)
  - the site worker in a hi-vis vest is Rafi Lindqvist (bike docks)
  - the young woman in jeans is Priya Okonkwo (bazaar survey)

  How they were built:
  - They were converted from FBX with three.js in a headless browser (`scripts/dev/fbx2glb.py`).
  - Then they were simplified to 20–25k triangles each and their textures were cut to 1024 px WebP (`scripts/build-citizens.mjs`). The original files total 174 MB; `citizens.glb` is 3.3 MB.
  - The animation library is retargeted onto the Mixamo skeleton by bone name.

  The other three citizens keep the Quaternius characters.
- **Fallbacks**: the game still runs if any of the new files is missing:
  - Without `citizens.glb`, every citizen uses the standard characters.
  - Without `citykit.glb`, the city uses only the code-built buildings.
  - Without the animation clips, people use the code-made cycles.

## Not yet

- The Mixamo characters are not in the public repository (see `THIRD_PARTY_LICENSES.md`). `public/citizens.glb` has to be rebuilt from the original FBX files, as described in `assets-src/README.md`.
- The player is not drawn at the wheel while driving, though the driving clip is loaded.
- In the busiest view, draw calls rose from 142 to 186 and triangles from about 1.0M to 1.26M. Mostly that is the three detailed citizens and the skyline. This is fine for a desktop graphics card but should be checked on a cheap laptop.

# v0.4: drivable vehicles

28 Nov 2026. You can now get into any of ten parked vehicles and drive them round the city. Traffic uses the same ten models. Walking, cases, scoring and saves are unchanged.

## What changed

- **Ten vehicles**: saloon, sports car, SUV, taxi, police car, pickup, ambulance, school bus, city bus and fire engine. `scripts/build-vehicles.mjs` scales each model to real-world size, sits it on the ground, simplifies it to about a quarter of its triangles (4–7.5k each) and resizes its textures to WebP. The result is `public/vehicles.glb`, 1.8 MB.
- **Driving**:
  - Walk up to a parked vehicle and press **F** (or **Drive** on touch screens) to get in.
  - Controls: **W/S** or the arrow keys for accelerate and brake or reverse, **A/D** to steer, **Space** for the handbrake, **H** for the horn, **F** to get out.
  - Police cars, ambulances and the fire engine have a siren on **H**: a wailing tone and a red and blue wash on the road.
  - Each vehicle handles differently. Top speeds range from about 50 km/h (buses) to about 97 km/h (sports car), and heavy vehicles accelerate, steer and lean less.
- **Physics**: each vehicle is a Rapier kinematic body with its own character controller. Vehicles slide along walls, climb kerbs and stop at buildings, and the city edge and river walls keep them in. Hitting a wall loses speed in proportion to how square the hit was, with a thump. Traffic is solid. Pedestrians make the car stop dead rather than pass through them.
- **Getting out**: on the driver's side if there is room, otherwise the other side, behind or in front. At speed the vehicle brakes to a stop first.
- **Camera**: a chase camera swings in behind the vehicle unless you have looked around in the last 1.6 seconds. It pulls back further for longer vehicles.
- **Traffic**:
  - It keeps left in a lane that leaves the kerb free for parked vehicles.
  - It steers round parked vehicles and stops for the player and for the vehicle being driven.
  - Its mix is mostly cars, with two buses, a school bus and the odd emergency vehicle.
  - All vehicles of one kind, moving or parked, draw as one instanced mesh, which is 10 draw calls for every vehicle in the city.
- **HUD**:
  - A "Drive the …" prompt appears near a vehicle.
  - While driving, a speedometer in km/h shows the keys for that vehicle.
  - Parked vehicles appear on the minimap.
  - The first time you get in, a one-time hint lists the controls.
- **Sound**: an engine note that climbs through four gears, plus horn, siren, door and crash sounds. All of it is procedural.
- **Night**: headlights throw a pool of light on the road ahead of the vehicle you drive.
- **Fallback**: if `vehicles.glb` cannot load, every kind is drawn with a code-built car body.

## Not yet

- The wheels are part of each model, so they do not turn or steer.
- Traffic does not use the vehicle physics. It runs on rails along its road, and it ignores junctions and the other traffic.

# v0.3: real characters

28 Nov 2026. People are now the Quaternius *Universal Base Characters* (CC0) instead of code-built figures. Gameplay, cases, scoring and saves are unchanged.

## What changed

- **Models**: a man and a woman with faces, eyes, eyebrows and six hairstyles (parted, buzzed, beard, long, buns, short). `scripts/build-people.mjs` packs them into `public/people.glb`: 1.7 MB, with textures resized to WebP and geometry compressed losslessly with meshopt. It also adds 30% simplified copies for distance and crowds.
- **Clothes**: the free pack ships bases in underwear, so the game dresses them in code. Each vertex gets bind-pose coordinates along the arm and leg. Per-person hem lengths turn these into T-shirts or long sleeves, trousers or shorts, and shoes with soles. Hems are decided per pixel, so they are clean. Clothed areas move to a smoothed, draped shell that loosens from chest to hem and widens toward the ankle. There is no extra geometry and one draw call per body.
- **Variety**: 7 skin tones, 8 hair colours, 14 top colours and 8 trouser colours. Citizens keep their case colours, and the player wears a navy jacket over a white shirt with the Bureau badge.
- **Animation**: the existing idle, walk, run, talk and wave clips are retargeted onto the 65-bone rig, with a pose correction that lowers the T-pose arms. Fingers rest in a relaxed curl, and the head-look works in world space.
- **Crowd**: walkers, the bank queue and chatting pairs use a baked-animation crowd. Walk, idle and talk are sampled into float textures (24 frames each), and every person is an instance that reads its own frame. That is 4 draw calls for all 31 people, plus 4 in the shadow pass.
- **Detail levels**: the player and citizens use the full model with eyes up close and swap to the simplified model beyond about 20 m.
- **Fallback**: if the model file cannot load, the game uses the v0.2 code-built characters.
- **Artifact packaging**: the Claude artifact viewer refuses `.glb`, so the build ships the model as `people.glb.js`, a base64 module the loader imports.

## Performance (headless, software renderer)

| View | v0.2 draw calls | v0.3 draw calls | v0.3 triangles |
| --- | --- | --- | --- |
| Widest street view, Chance Market | 153 | 147 | 613k |
| Cluster Cove towards plaza | 134 | 132 | 606k |
| Bank queue close-up | | 73 | 547k |

Triangles rose because the characters are real models: 14k triangles up close, 4–6k in the crowd. Frame rate still needs checking on a real integrated GPU (F3 shows it).

## Checks run

- All six cases play through to the debrief, with no console errors other than blocked web fonts in the sandbox.
- The real models load in the Claude artifact viewer, and the code-built fallback works when the model file is missing.

# Datapolis v0.2: engine rebuild

28 Nov 2026. This release follows option C from the engine decision doc: the content and mission layers are kept, and only the engine layer behind the `World` interface is rebuilt.

## Audit of v0.1 (before)

| Area | v0.1 |
| --- | --- |
| Engine | three.js r128 global script from cdnjs, one 193 KB HTML file, no build step |
| Rendering | Lambert materials, one directional shadow, no tone mapping or environment light |
| Movement | Hand-written push-out from about 400 boxes; no slopes, steps or jumping |
| Camera | Orbit that snapped to the player; ray clamp against walls |
| Characters | Cylinders and spheres with procedural leg swing |
| City | Instanced boxes with one window texture; flat road strips |
| Performance | About 66 draw calls, 19,000 triangles |

## What changed

### Phase 0: foundation

- Vite 8.1.7, TypeScript 5.9.3, three.js 0.186.1 and Rapier 0.20.0, all pinned.
- `engine.js`, `cases.js` and `uikit.js` moved across with only import and export lines added; the case content and scoring are unchanged.
- `scripts/package-artifact.mjs` packages the build as a Claude artifact: `index.html` plus `game.js`.

### Phase 1: movement

- Rapier kinematic character controller (capsule) with step climbing, ground snapping, 45° slope limit and jumping (Space).
- Fixed 60 Hz simulation with interpolated rendering.
- Third-person camera rig with damped follow and sphere-cast collision. It pulls in fast at walls and eases back out.
- City colliders are generated from the same layout data the minimap uses.

### Phase 2: look

- sRGB output, ACES tone mapping, a physical sky with environment lighting regenerated as the sun moves, and stars at night.
- The shadow camera follows the player and snaps to whole shadow texels so edges do not shimmer.
- PBR materials with procedural textures for brick, stucco, office, glass curtain wall, stone, shopfronts, asphalt, paving, roof gravel, roof tiles and water normals. Nothing is downloaded.
- Building archetypes:
  - downtown towers with setbacks
  - mid-rise blocks with shopfronts, awnings and 32 invented shop signs
  - terraces with gable roofs, chimneys and front doors
  - stone civic buildings
- Streets have raised pavements with kerbs, lane and centre markings, zebra crossings and stop lines at every junction, and traffic lights on a cycle.
- Street furniture includes lamps with warm light pools at night, benches, bins, bollards and hydrants, plus trees with three-lobed crowns.
- Landmarks:
  - Bureau HQ glass tower
  - a data sculpture whose bars show each district's health
  - Harbour Savings bank with columns
  - a quay arcade, and a pier with a lighthouse whose beam turns at night
  - a courthouse with a pediment
  - construction gates with tower cranes for the boroughs still to come
- City geometry is merged per material into a 3×3 grid of chunks, so off-screen chunks are culled. Ground layers are merged city-wide.

### Phase 3: people

- Code-built 13-bone skinned humanoids with varied skin tones, hair styles, builds, clothing, skirts and jackets.
- Idle, walk, run, talk and wave clips, crossfaded through `AnimationMixer`.
- Citizens turn and look at you, and wave the first time you approach. They gesture while you are in their case file.
- Pedestrians walk the pavements and step aside for you. Bank customers queue, and pairs chat in the squares.
- Cars drive on the left and stop for you. They are instanced.
- Distant characters animate less often, and only characters within 26 m cast shadows.

### Phase 4: feel

- Talking: press E (or Talk) and the camera moves into an over-the-shoulder conversation shot before the case file opens.
- Case closed: the camera circles the district, confetti flies, a "Case Closed" stamp shows your stars, and the change to the city appears while you watch.
- Navigation: a yellow beam over the next citizen, an objective marker that clamps to the screen edge, and nameplates over nearby citizens.
- Doors open as you approach at Bureau HQ, the bank, the arcade and the courthouse.
- Twelve collectible Data Cards, each a dated moment in the history of statistics. They have a new Journal tab.
- Procedural audio: city hum, birds by day, crickets by night, water near the quay, footsteps, and cues for doors, notifications, collecting and closing a case. There is a mute button and a volume control.
- HUD:
  - restyled with a rank progress bar
  - a heading-up circular minimap showing building footprints, an objective ring and nearby cards
  - a case tracker card and animated notifications
  - a performance overlay (F3)
- Graphics presets: High, Medium and Low.

## Performance (measured headless with a software renderer)

| View | Quality | Draw calls | Triangles | CPU per frame |
| --- | --- | --- | --- | --- |
| Widest street view, Chance Market | High | 153 | 192k | 2.8 ms |
| Cluster Cove towards plaza | High | 134 | 178k | 2.1 ms |
| Bayes Bay quay | High | 83 | 130k | 1.8 ms |
| Same view | Low | 51 | 74k | 1.6 ms |

The worst High view is 3 calls over the 150 target. Medium cuts the crowd to 12 and halves the shadow map, and Low turns shadows off. Frame rate was not measurable here because the tests run on a CPU renderer; it needs checking on a real integrated GPU.

## Checks run

- All six cases play through to the debrief, including talking with E, with no console errors other than blocked web fonts in the sandbox.
- The page boots in the Claude artifact viewer, and Rapier's WebAssembly runs there.
- The phone layout has no horizontal scroll at 390 px.

## Known limits

- Characters are built in code. A Quaternius CC0 GLB can replace `buildBody` without changing the state machine.
- Interiors are lit facades behind opening doors, not walkable rooms.
- The bundle is 3.7 MB, mostly Rapier's embedded WebAssembly.
