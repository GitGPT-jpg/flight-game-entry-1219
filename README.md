# Lantern Skies — Sky Courier

[![make.fun bounty](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/GitGPT-jpg/flight-game-entry-1219/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/GitGPT-jpg/flight-game-entry-1219/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)

An original dusk-valley flight game. Pilot a little lantern-strung biplane
down a river valley at sunset, threading glowing delivery rings, dodging
hot-air balloons and valley walls, and minding your fuel and hull across
three levels. Pure Canvas 2D pseudo-3D with synthesised WebAudio sound —
no assets, no libraries, no network requests.

![Lantern Skies in flight](screenshots/1-flight.jpg)

## How to play

Open `game/index.html` in a desktop browser (or serve the folder statically).

- **Steer:** Arrow keys / WASD, or move the mouse
- **Boost:** Shift, or hold the mouse button
- **Drop a lantern:** Space (bonus points near the next ring's village)
- **Pause:** P or Esc · **Mute:** M · **Start / restart:** Enter or click

Thread rings for points and fuel — centre hits and combos score more.
Eight rings clear a level; rings shrink and the pace rises each level.
Clear all three levels to deliver every lantern. Run out of fuel, break
the hull on balloons and walls, or touch down in the meadows and the
flight ends. Your best score is kept in `localStorage`.

The HUD shows a compass tape with heading, altitude and airspeed gauges,
fuel and hull bars, score/combo, level progress, and the distance and
direction to the next ring.

## Screenshots

Deterministic captures are staged with `?shot=flight|title|ring|end&seed=7`
(see `shots.json`); the first screenshot is the cover.

## Entry layout

- `main.ts` — copies `game/` and `screenshots/` to `$MAKEFUN_OUTPUT_DIR`
  (default `/output`) and writes `dossier.json` via `vendor/makefun-game.ts`
- `game/` — the static game (`index.html`, `main.js`, `style.css`)
- `screenshots/` — 4 JPEG captures, cover first

## License

MIT — see `LICENSE`.
