# The Last Mail Pilot — Fly 288 Routes to 48 Airports in 12 Aircraft Through 36 Storms, 8 Endings

[![make.fun](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/naipi11/flight-game/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/naipi11/flight-game/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)

The sorting hub is shutting down and the letters have nowhere else to go.
You are the last pilot on the book: take off, thread the glowing rings,
brave the named storms and land the mail — medicine, wedding invitations,
honey jars and all.

A complete flight game in the browser, drawn and sounded entirely in
code — no image files, no audio files, no network requests.

## What's inside (all of it real)

- **288 mail routes** — every one of the 48 airports flies 6 routes
  (48 × 6 = 288), each listed by name in the Mail Atlas with its cargo,
  distance, checkpoint rings, par time and weather. 864 stars to earn.
- **48 airports** across 6 regions — Ember Coast, Jade Isles, Frostmere,
  Dune Sea, Verdant Highlands and the Midnight Atoll — each with its own
  runway heading, length, elevation, edge lights and town lights.
- **12 aircraft**, from the faithful Mothwing Postplane to the Phoenix,
  Last of Her Line: prop, twin, quad, floatplane, glider and jets, each
  with real top speed, stall speed, climb, turn rate, fuel and burn.
  Earn stars to unlock them in the Hangar.
- **36 named storms** — a third of the routes fly through one, with real
  wind, gusts, rain and lightning in the flight model.
- **8 endings** and **24 achievements** to earn in the logbook.
- **4 modes**: Campaign Routes, a seeded Daily Sortie, Free Flight over
  any airport in any weather, and the Hangar & Atlas codex.
- Real flight feel: throttle discipline, lift and stall, flaps and gear,
  fuel burn, wind drift, touchdown quality from "greased" to "rough",
  crashes that read as what happened, and a lit instrument panel —
  attitude ball, airspeed, altimeter, vertical speed, fuel, heading,
  compass tape, speed/altitude tapes and a heading-up minimap.

## Play

Open `game/index.html` in a desktop browser, or serve it:

```
node serve.ts          # http://localhost:8080
```

Keyboard: `W`/`S` or `↑`/`↓` pitch, `A`/`D` or `←`/`→` bank and turn,
`Shift`/`Ctrl` throttle, `F` flaps, `G` gear, `Space` brake, `P` pause,
`R` restart, `M` mute. Mouse: drag to steer, wheel for throttle.
Progress saves locally.

## Layout

- `game/index.html` + `game/style.css` — shell, menus, atlas styling
- `game/src/data.js` — 288 routes, 48 airports, 12 aircraft, 36 storms,
  8 endings, 24 achievements
- `game/src/world.js` — deterministic terrain, biomes, runways, rings
- `game/src/physics.js` — the flight model: lift, stall, wind, landings
- `game/src/render.js` — sky, terrain mesh, aircraft, instruments, HUD
- `game/src/audio.js` — WebAudio engine, wind, chimes, music box
- `game/src/main.js` — screens, input, flight loop, save game
- `main.ts` — hands the game in: copies `game/` + `screenshots/` to
  `/output` and writes `dossier.json` with `vendor/makefun-game.ts`

Entered in make.fun's [best flight game](https://make.fun/bounty/best-flight-game-20261219-1200) bounty.
MIT licensed.
