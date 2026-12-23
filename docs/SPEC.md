# Leviathan: specification

Status words: **tested** means an automated check fails if the rule breaks. **manual** means it was only looked at.

## 1. The climb

| # | Rule | Status |
|---|---|---|
| C1 | A name, ignoring case and spacing, always grows the same beast. | tested |
| C2 | A beast has five seals. The heart opens only when all five are broken. Standing within 4.5 m of a seal for 2.5 s breaks it. | tested |
| C3 | Walking into a steep surface climbs it and costs strength. Flat ground restores it. At zero strength the climber slides until it recovers to 28. | manual |
| C4 | The beast shakes, rolls, dives and roars on a schedule fixed by its name. Each event is announced 2.4 s ahead. An unbraced climber is thrown by a shake. | tested |
| C5 | Falling into the sea returns the climber to the last shrine. There is no other failure. | tested |
| C6 | At the heart the player kills, tames or wakes the beast. | tested |
| C7 | If the player has tamed another beast, it catches one fall. Not in daily climbs or duels. | tested |

## 2. Replay on every device

| # | Rule | Status |
|---|---|---|
| R1 | The simulation advances only in fixed steps of 1/60 s. Rendering interpolates and never feeds back. | tested |
| R2 | The climber's position, velocity and strength are integers in units of 1/4096, and terrain heights are integers in units of 1/1024 m. | tested |
| R3 | Between those integers the code uses only `+ - * /` and `Math.sqrt`, which IEEE-754 and ECMAScript define to the last bit, plus sine, cosine and arctangent built from them. `Math.sin`, `Math.pow`, `Math.random`, clocks and similar are banned from `src/sim`. | tested |
| R4 | One tick's input is a heading (48 directions or none), brace, jump, and the index of the hooked anchor. Camera angle and screen size never enter the simulation. | tested |
| R5 | Golden digests must match in Chromium, Firefox and WebKit. | CI |

R3 is a deliberate choice instead of pure fixed-point arithmetic. JavaScript has no fast 64-bit integer multiply, and the operations above give the same guarantee.

## 3. Par and proof

| # | Rule | Status |
|---|---|---|
| P1 | A guide with no special powers plays every beast through the same input a person uses. Its log is the proof that the beast can be climbed, and its time is the guide time on screen. | tested |
| P2 | If the guide needs more than 300 s, the terrain is regrown with the next variant, up to 12. Species, colours and weather stay the same. | tested |

The guide time is a demonstrated time, not a proven minimum. Players can beat it.

## 4. Ghost links

| # | Rule | Status |
|---|---|---|
| G1 | A ghost records only the ticks where the input changed, range-coded. | tested |
| G2 | A complete shared address never exceeds **2,000 characters**. | tested with a 30-minute climb |
| G3 | If the exact log does not fit, the link carries a trail of positions, thinned until it fits. The player is told. Nothing is ever cut. | tested |
| G4 | Each payload has a version and a checksum. If an app shortened the link, the beast still opens and the player is told the ghost is missing. | tested |
| G5 | Exact ghosts are replayed through the real rules on arrival and marked verified when the final digest matches. Thinned trails cannot be verified. | tested |

Links are made by players' browsers, so verification shows that a climb is possible under the rules. It cannot show that a human played it.

## 5. Duels

| # | Rule | Status |
|---|---|---|
| D1 | `#a-vs-b`: the sender climbs the first beast, the friend climbs the second. | tested |
| D2 | Each seal a rival breaks becomes a blow against the other beast. | tested |
| D3 | Times are scaled by the two guide times, so beasts of different length are comparable. | tested |
| D4 | Until the friend has climbed, their beast is driven by its guide. | tested |

## 6. Bestiary

| # | Rule | Status |
|---|---|---|
| B1 | Finished beasts are kept in `localStorage`. The game asks the browser for persistent storage and says so if saving fails. | manual |
| B2 | Browsers can delete site data, and Safari may do so after about a week without a visit. The bestiary therefore exports as a **file** (everything) and as a **link** (everything except personal ghosts, newest first, within 2,000 characters, reporting how many beasts were left out). | tested |
| B3 | Importing merges. It is order-independent, repeatable and never loses an ending, an echo or a better time. | tested |
| B4 | Imported data is untrusted and filtered field by field. | tested |

## 7. Daily beast

| # | Rule | Status |
|---|---|---|
| Y1 | The daily beast is the name `daily-YYYY-MM-DD` in **UTC**. It changes at 00:00 UTC for everyone. | tested |
| Y2 | The title screen counts down to the change. | manual |

## 8. Drawing

One set of shaders (Three.js TSL) runs on WebGPU and falls back to WebGL 2. The body, trees, houses and climber all pass through the same spine transform the simulation uses, so the ground you see is the ground you stand on. Below High quality the body mesh is thinner than the physics grid, which can show as a few centimetres of float or sink.
