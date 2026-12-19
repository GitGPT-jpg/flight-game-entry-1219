// Lantern Skies — Sky Courier entry for best-flight-game-20261219-1200
// (Node standard library only, no Bun APIs).
// The game is this directory's game/ folder: plain static files a desktop
// browser loads offline (game/index.html, game/main.js, game/style.css —
// no library and no network request). This program hands it in: it copies
// game/ and screenshots/ from beside this file to $MAKEFUN_OUTPUT_DIR
// (default /output) and writes dossier.json there with the vendored
// make.fun library, under the same caps as the kit starter.
//
// Local check:  mkdir -p /tmp/flight-out && MAKEFUN_OUTPUT_DIR=/tmp/flight-out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's own caps, same values as the kit starter: at most 4
// screenshots of at most 256 KiB each, game/ file/byte/path limits, and
// the dossier text cap.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('Lantern Skies dossier.json written to ' + out);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error('main.ts: no dossier.json written: ' + err.message);
  process.exitCode = 1;
}
