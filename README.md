# Skyharbor Courier

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/shieui/best-flight-game-20261219-1200/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/shieui/best-flight-game-20261219-1200/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

A sunset delivery flight game for the desktop browser. You fly the SKY-7
"Parcel" for the Skyharbor post: take off from Skyharbor Field, thread every
glowing delivery gate over a hand-drawn archipelago in order, mind your fuel
and hull, then land back on the runway for your grade.

Everything is original and generated in code — the perspective terrain
renderer, the aircraft, the instruments and the WebAudio engine/wind/chime
sounds. There are no images, no libraries and no network requests; the game
is plain static files under `game/`.

## How to play

- **Enter** or click **Take Off** to start; **1** / **2** choose the route
  (Harbour Dawn, 8 gates; Storm Archipelago, 12 tighter gates with gusting
  crosswind and less fuel).
- Throttle up with **W**, rotate with **↑** at about 120 km/h, and follow the
  amber beacon and compass diamond to each gate. Centred gates score more.
- After the last gate, return to Skyharbor Field, ease the throttle back,
  flare, touch down gently and roll to a stop. Score rewards gate accuracy,
  a soft landing, fuel left, hull intact and a fast route.
- Flying too slowly stalls the wing; hard arrivals bend the hull; boost
  burns fuel fast. Run out of fuel and you glide home — or ditch.

## Controls

| Key | Action |
| --- | --- |
| ↑ / ↓ | pitch (climb / descend) |
| ← / → | bank and turn |
| W / S | throttle up / down |
| A / D | rudder |
| Shift or Space | boost |
| C | brake / airbrake |
| Mouse drag | steer |
| P | pause |
| M | mute |
| R | restart route |

The lit instrument panel shows airspeed, altitude, attitude, climb rate,
throttle, fuel, hull and heading; the compass tape and minimap track the
next gate.

## Run it

```sh
node serve.ts
```

Then open the printed address (http://localhost:8080) in a desktop browser.
Any static file server pointed at `game/` works just as well.

Screenshot scenes are built in for reproducible captures:
`?shot=cover`, `?shot=ring`, `?shot=landing`, `?shot=title`, `?shot=end`
(see `shots.json`).

## Layout

- `game/index.html` — page shell
- `game/src/config.js` — courses, palette, helpers
- `game/src/world.js` — archipelago heightfield, town, scatter, clouds
- `game/src/physics.js` — flight model: lift, stall, fuel, landings
- `game/src/render.js` — perspective renderer: terrain, rings, aircraft
- `game/src/hud.js` — instruments, compass, minimap, screens
- `game/src/audio.js` — synthesised engine, wind and chimes
- `game/src/input.js` — keyboard and mouse steering
- `game/src/main.js` — game state, gates, scoring, main loop
- `main.ts` — make.fun hand-in: copies `game/` + `screenshots/` and writes
  `dossier.json` with the vendored library

MIT licensed — see `LICENSE`.
