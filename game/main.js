'use strict';
/* Lantern Skies — Sky Courier
   An original dusk-valley flight game: pilot a little lantern biplane through
   glowing delivery rings, dodge balloons and peaks, mind fuel and hull.
   Pure Canvas 2D pseudo-3D, WebAudio synth sound, no assets, no network. */

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
let W = 1280, H = 720, DPR = 1;

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize); resize();

// ---------- deterministic RNG (seeded for screenshots) ----------
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
let seed = (parseInt(params.get('seed') || '7', 10) >>> 0) || 7;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function hash(n) { let x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- audio (synthesised, created on first gesture) ----------
let AC = null, engineOsc = null, engineGain = null, muted = false;
function initAudio() {
  if (AC || SHOT) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 72;
    const filt = AC.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 420;
    engineGain = AC.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(filt).connect(engineGain).connect(AC.destination);
    engineOsc.start();
  } catch (e) { AC = null; }
}
function tone(freq, dur, type, vol, slideTo) {
  if (!AC || muted) return;
  const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime;
  o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol || 0.12, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  ring(combo) { tone(660 + combo * 60, 0.28, 'sine', 0.16); tone(990 + combo * 60, 0.4, 'sine', 0.1); },
  miss() { tone(220, 0.25, 'triangle', 0.1, 150); },
  hit() { tone(90, 0.35, 'square', 0.18, 45); },
  drop() { tone(880, 0.5, 'sine', 0.08, 320); },
  win() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.5, 'triangle', 0.14), i * 140)); },
  level() { [440, 587, 880].forEach((f, i) => setTimeout(() => tone(f, 0.35, 'triangle', 0.12), i * 110)); },
};

// ---------- game state ----------
const RING_GAP = 240, RINGS_PER_LEVEL = 8, LEVELS = 3;
let state = 'title'; // title | play | pause | win | crash
let plane, rings, balloons, particles, floaters, clouds, stars;
let score, combo, bestCombo, ringsHit, level, levelRings, fuel, hull, time, shake, flash, msg, msgT, dropCd, dropped;
let best = 0;
try { best = parseInt(localStorage.getItem('lantern-skies-best') || '0', 10) || 0; } catch (e) {}

function makeRing(i, z) {
  const shrink = Math.max(0, (level - 1)) * 4;
  return {
    id: i, z,
    x: (rnd() * 2 - 1) * 42,
    y: 62 + rnd() * 118,
    r: 30 - shrink - rnd() * 4,
    passed: false, hit: false,
  };
}
function makeBalloon(z) {
  return { z, x: (rnd() * 2 - 1) * 58, y: 55 + rnd() * 135, r: 13, hue: Math.floor(rnd() * 360), bob: rnd() * 6.28, done: false };
}
function reset() {
  seed = SHOT ? ((parseInt(params.get('seed') || '7', 10) >>> 0) || 7) : ((Math.random() * 1e9) >>> 0);
  plane = { x: 0, alt: 46, z: 0, vx: 0, vy: 0, bank: 0, pitch: 0, speed: 62, heading: 42 };
  rings = []; balloons = []; particles = []; floaters = []; dropped = [];
  for (let i = 0; i < 14; i++) rings.push(makeRing(i, 420 + i * RING_GAP));
  for (let i = 0; i < 9; i++) balloons.push(makeBalloon(700 + i * 430 + rnd() * 200));
  clouds = Array.from({ length: 26 }, () => ({ x: rnd(), y: rnd() * 0.34, s: 0.5 + rnd() * 1.3, drift: 0.002 + rnd() * 0.006 }));
  stars = Array.from({ length: 90 }, () => ({ x: rnd(), y: rnd() * 0.4, r: rnd() * 1.6 + 0.4, tw: rnd() * 6.28 }));
  score = 0; combo = 0; bestCombo = 0; ringsHit = 0; level = 1; levelRings = 0;
  fuel = 100; hull = 100; time = 0; shake = 0; flash = 0; msg = ''; msgT = 0; dropCd = 0;
}
reset();

// ---------- input ----------
const keys = {};
let mouse = { x: 0.5, y: 0.5, active: false, down: false };
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true; initAudio();
  if (e.code === 'KeyM') { muted = !muted; showMsg(muted ? 'Sound off' : 'Sound on'); }
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (state === 'play') state = 'pause'; else if (state === 'pause') state = 'play';
  }
  if (e.code === 'Enter' || e.code === 'Space') {
    if (state === 'title' || state === 'win' || state === 'crash') startGame();
  }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
canvas.addEventListener('pointermove', (e) => {
  mouse.x = e.clientX / W; mouse.y = e.clientY / H; mouse.active = true;
});
canvas.addEventListener('pointerdown', (e) => {
  initAudio(); mouse.down = true;
  mouse.x = e.clientX / W; mouse.y = e.clientY / H; mouse.active = true;
  if (state === 'title' || state === 'win' || state === 'crash') startGame();
});
window.addEventListener('pointerup', () => { mouse.down = false; });

function startGame() {
  reset(); state = 'play';
  showMsg('Take off! Thread the glowing rings');
  statusEl.textContent = 'Flight started. Thread the glowing rings.';
}
function showMsg(t) { msg = t; msgT = 2.6; }
function addFloater(text, x, y, color) { floaters.push({ text, x, y, color: color || '#ffe9a8', t: 0 }); }

// ---------- simulation ----------
function nextRing() { return rings.find((r) => !r.passed) || null; }

function update(dt) {
  time += dt;
  if (msgT > 0) msgT -= dt;
  shake = Math.max(0, shake - dt * 26);
  flash = Math.max(0, flash - dt * 2.2);
  for (const c of clouds) { c.x -= c.drift * dt * (state === 'play' ? plane.speed / 60 : 0.4); if (c.x < -0.25) c.x = 1.25; }
  updateParticles(dt);
  if (state !== 'play') { if (engineGain) engineGain.gain.value *= 0.9; return; }

  // steering: keyboard axes, mouse position steers when moved
  let ax = 0, ay = 0;
  if (keys.ArrowLeft || keys.KeyA) ax -= 1;
  if (keys.ArrowRight || keys.KeyD) ax += 1;
  if (keys.ArrowUp || keys.KeyW) ay += 1;
  if (keys.ArrowDown || keys.KeyS) ay -= 1;
  if (ax === 0 && mouse.active) ax = clamp((mouse.x - 0.5) * 2.6, -1, 1);
  if (ay === 0 && mouse.active) ay = clamp((0.52 - mouse.y) * 2.6, -1, 1);
  if (Math.abs(ax) < 0.06) ax = 0;
  if (Math.abs(ay) < 0.06) ay = 0;

  const boost = keys.ShiftLeft || keys.ShiftRight || mouse.down;
  const targetSpeed = 58 + level * 7 + (boost ? 34 : 0);
  plane.speed = lerp(plane.speed, targetSpeed, dt * 1.6);
  plane.vx = lerp(plane.vx, ax * 46, dt * 3.2);
  plane.vy = lerp(plane.vy, ay * 44, dt * 3.2);
  plane.x += plane.vx * dt;
  plane.alt += plane.vy * dt;
  plane.z += plane.speed * dt;
  plane.bank = lerp(plane.bank, ax * 0.62, dt * 5);
  plane.pitch = lerp(plane.pitch, -ay * 0.16, dt * 5);
  plane.heading = (42 + plane.x * 0.55 + 360) % 360;

  // valley walls & ground / ceiling
  if (plane.x < -78 || plane.x > 78) {
    plane.x = clamp(plane.x, -78, 78);
    if (Math.abs(plane.vx) > 26) damage(9, 'Clipped the valley wall!');
    plane.vx *= -0.35;
  }
  if (plane.alt > 235) { plane.alt = 235; plane.vy = Math.min(plane.vy, 0); }
  if (plane.alt < 16) {
    if (plane.z < 260) { plane.alt = Math.max(plane.alt, 16); } // still over the runway
    else { crash('You touched down in the river meadows.'); return; }
  }

  fuel -= dt * (boost ? 2.5 : 1.45);
  if (fuel <= 0) { fuel = 0; crash('Out of fuel — the lanterns went dark.'); return; }
  dropCd = Math.max(0, dropCd - dt);
  if (keys.Space && dropCd === 0) dropLantern();

  // rings
  for (const r of rings) {
    if (!r.passed && plane.z >= r.z) {
      r.passed = true;
      const d = Math.hypot(plane.x - r.x, plane.alt - r.y);
      if (d <= r.r) {
        r.hit = true; ringsHit++; levelRings++; combo++;
        bestCombo = Math.max(bestCombo, combo);
        const centre = d < r.r * 0.38;
        const pts = (centre ? 150 : 100) + (combo - 1) * 25;
        score += pts; fuel = Math.min(100, fuel + 7);
        addFloater((centre ? 'CENTRE +' : '+') + pts, W / 2, H * 0.34, centre ? '#fff3b0' : '#ffd166');
        burst(W / 2, H * 0.46, centre ? 42 : 26);
        sfx.ring(combo);
        if (levelRings >= RINGS_PER_LEVEL) advanceLevel();
      } else {
        combo = 0; sfx.miss();
        addFloater('MISSED', W / 2, H * 0.34, '#ff9e9e');
        showMsg('Ring missed — combo reset');
      }
    }
  }
  // keep the course stocked ahead
  const lastZ = rings.length ? rings[rings.length - 1].z : plane.z;
  if (lastZ - plane.z < 3400) rings.push(makeRing(rings.length, lastZ + RING_GAP));
  rings = rings.filter((r) => r.z > plane.z - 120);

  // balloons
  for (const b of balloons) {
    b.bob += dt;
    if (!b.done && Math.abs(plane.z - b.z) < 14) {
      b.done = true;
      if (Math.hypot(plane.x - b.x, plane.alt - (b.y + Math.sin(b.bob) * 4)) < b.r + 9) {
        damage(16, 'Balloon collision!'); burst(W / 2, H * 0.48, 30, '#ff8fa3');
      } else if (Math.hypot(plane.x - b.x, plane.alt - b.y) < 34) {
        score += 30; addFloater('CLOSE! +30', W / 2, H * 0.4, '#b8f1ff');
      }
    }
  }
  if (balloons.length && balloons[balloons.length - 1].z - plane.z < 3800)
    balloons.push(makeBalloon(balloons[balloons.length - 1].z + 380 + rnd() * 260));
  balloons = balloons.filter((b) => b.z > plane.z - 150);

  // exhaust / wingtip trail
  if (Math.random() < 0.85) {
    particles.push({ x: W / 2 + (Math.random() - 0.5) * 26, y: H * 0.62 + 16, vx: -plane.vx * 1.4 + (Math.random() - 0.5) * 14, vy: 46 + Math.random() * 30, t: 0, life: 0.7, r: 3 + Math.random() * 5, color: 'rgba(255,214,165,', glow: true });
  }
  if (engineOsc && !muted) {
    engineOsc.frequency.value = 58 + plane.speed * 0.75;
    engineGain.gain.value = lerp(engineGain.gain.value, 0.035, dt * 3);
  } else if (engineGain) engineGain.gain.value = 0;
}

function dropLantern() {
  dropCd = 1.1; sfx.drop();
  dropped.push({ x: plane.x, alt: plane.alt - 6, z: plane.z + 30, vy: 0 });
  // a well-timed drop over the next ring's village scores a bonus
  const r = nextRing();
  if (r && Math.abs(r.z - plane.z) < 320 && Math.abs(plane.x - r.x) < 26) {
    score += 60; addFloater('LANTERN DELIVERED +60', W / 2, H * 0.58, '#ffe9a8');
  } else addFloater('lantern away…', W / 2, H * 0.58, '#cfd8ff');
}
function damage(amount, why) {
  hull -= amount; shake = 9; flash = 0.55; sfx.hit(); showMsg(why);
  if (hull <= 0) { hull = 0; crash('The little biplane could take no more.'); }
}
function advanceLevel() {
  if (level >= LEVELS) { win(); return; }
  level++; levelRings = 0; fuel = Math.min(100, fuel + 38); hull = Math.min(100, hull + 22);
  sfx.level(); showMsg('Level ' + level + ' — rings shrink, valley narrows in spirit!');
  addFloater('LEVEL ' + level, W / 2, H * 0.28, '#b8f1ff');
}
function finish() {
  if (score > best) { best = score; try { localStorage.setItem('lantern-skies-best', String(best)); } catch (e) {} }
}
function win() { state = 'win'; finish(); sfx.win(); statusEl.textContent = 'You delivered every lantern. Score ' + score; }
function crash(why) {
  if (state !== 'play') return;
  state = 'crash'; crashReason = why; shake = 14; flash = 0.8; finish(); sfx.hit();
  statusEl.textContent = 'Crashed. ' + why + ' Score ' + score;
}
let crashReason = '';

function burst(x, y, n, color) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 40 + Math.random() * 190;
    particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, t: 0, life: 0.6 + Math.random() * 0.6, r: 2 + Math.random() * 3.4, color: color ? hexA(color) : 'rgba(255,209,102,', glow: true });
  }
}
function hexA(hex) {
  const n = parseInt(hex.slice(1), 16);
  return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',';
}
function updateParticles(dt) {
  for (const p of particles) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.glow ? 26 : 0) * dt; }
  particles = particles.filter((p) => p.t < p.life);
  for (const f of floaters) { f.t += dt; f.y -= dt * 42; }
  floaters = floaters.filter((f) => f.t < 1.5);
  for (const d of dropped) { d.vy += 55 * dt; d.alt -= d.vy * dt; }
  dropped = dropped.filter((d) => d.alt > 4);
}

// ---------- projection ----------
const horizonY = () => H * 0.46 - plane.pitch * H * 0.5;
function project(x, y, z) {
  const dz = Math.max(1, z - plane.z);
  const s = 460 / (dz + 24);
  return {
    x: W / 2 + (x - plane.x) * s * 2.35,
    y: horizonY() - (y - plane.alt) * s * 2.35,
    s, dz,
  };
}

// ---------- drawing ----------
function draw() {
  ctx.save();
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  drawSky(); drawMountains(); drawGround(); drawObjects(); drawDropped(); drawPlane(); drawParticles();
  ctx.restore();
  if (flash > 0) { ctx.fillStyle = 'rgba(255,90,80,' + (flash * 0.35) + ')'; ctx.fillRect(0, 0, W, H); }
  drawHUD();
  if (state === 'title') drawTitle();
  else if (state === 'pause') drawOverlay('PAUSED', ['P or Esc to resume', 'M sound · Shift boost · Space drop lantern']);
  else if (state === 'win') drawEnd(true);
  else if (state === 'crash') drawEnd(false);
  drawFloaters();
}

function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, horizonY() + 4);
  g.addColorStop(0, '#241a4d'); g.addColorStop(0.45, '#5b2a63');
  g.addColorStop(0.78, '#c94f5e'); g.addColorStop(1, '#f6a45c');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, horizonY() + 4);
  // stars up high
  for (const st of stars) {
    ctx.globalAlpha = 0.35 + 0.4 * Math.abs(Math.sin(time * 0.8 + st.tw));
    ctx.fillStyle = '#fff6dd';
    ctx.beginPath(); ctx.arc(st.x * W, st.y * H, st.r, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // low sun with glow, offset by lateral position for parallax
  const sunX = W * 0.68 - plane.x * 1.6, sunY = horizonY() - H * 0.075, sunR = H * 0.062;
  const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, sunR * 5.2);
  glow.addColorStop(0, 'rgba(255,214,140,0.85)'); glow.addColorStop(0.35, 'rgba(255,150,90,0.32)'); glow.addColorStop(1, 'rgba(255,140,90,0)');
  ctx.fillStyle = glow; ctx.fillRect(sunX - sunR * 5.2, sunY - sunR * 5.2, sunR * 10.4, sunR * 10.4);
  ctx.fillStyle = '#ffd98c'; ctx.beginPath(); ctx.arc(sunX, sunY, sunR, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#fff0c2'; ctx.beginPath(); ctx.arc(sunX, sunY, sunR * 0.72, 0, 6.29); ctx.fill();
  // clouds
  for (const c of clouds) {
    const cx = c.x * W - plane.x * 2.2 * c.s, cy = c.y * H + 18, s = c.s * H * 0.045;
    ctx.fillStyle = 'rgba(88,52,96,0.55)';
    blob(cx, cy + s * 0.28, s * 2.5, s * 0.62);
    ctx.fillStyle = 'rgba(255,170,140,0.5)';
    blob(cx - s * 0.3, cy, s * 2.1, s * 0.55);
    ctx.fillStyle = 'rgba(255,205,170,0.55)';
    blob(cx - s * 0.7, cy - s * 0.3, s * 1.25, s * 0.42);
  }
}
function blob(x, y, w, h) {
  ctx.beginPath(); ctx.ellipse(x, y, w / 2, h / 2, 0, 0, 6.29); ctx.fill();
}

function ridge(baseY, amp, step, seedOff, color, par) {
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(-40, baseY + 4);
  const off = -plane.x * par - (plane.z * par * 0.12) % step;
  for (let x = -40; x <= W + step; x += step) {
    const i = Math.round((x - off) / step);
    const peak = baseY - amp * (0.35 + hash(i * 3.7 + seedOff) * 0.85);
    ctx.lineTo(x + off + step * 0.5, peak);
    ctx.lineTo(x + off + step, baseY - amp * hash(i * 9.1 + seedOff) * 0.3);
  }
  ctx.lineTo(W + 40, baseY + 4); ctx.closePath(); ctx.fill();
}
function drawMountains() {
  const hy = horizonY();
  ridge(hy, H * 0.30, 150, 11, '#4a2b5e', 0.7);
  // snow caps on the far ridge
  ctx.fillStyle = 'rgba(255,226,200,0.75)';
  ridge(hy - H * 0.205, H * 0.075, 150, 11, 'rgba(255,226,200,0.0)', 0.7);
  ridge(hy, H * 0.20, 118, 47, '#38204c', 1.5);
  ridge(hy + 2, H * 0.115, 92, 83, '#2a183d', 2.8);
}

function drawGround() {
  const hy = horizonY();
  const g = ctx.createLinearGradient(0, hy, 0, H);
  g.addColorStop(0, '#7a4a52'); g.addColorStop(0.18, '#5d5a3c'); g.addColorStop(0.55, '#3f6136'); g.addColorStop(1, '#274a2c');
  ctx.fillStyle = g; ctx.fillRect(0, hy, W, H - hy);
  // field bands scrolling toward the viewer
  const rows = 26;
  for (let i = rows - 1; i >= 0; i--) {
    const t0 = i / rows, t1 = (i + 1) / rows;
    const y0 = hy + (H - hy) * Math.pow(t0, 2.15);
    const y1 = hy + (H - hy) * Math.pow(t1, 2.15);
    const depth = 30 / Math.max(0.035, t0 + 0.035);
    const seg = Math.floor((plane.z + depth) / 120);
    if (seg % 2 === 0) { ctx.fillStyle = 'rgba(214,164,84,0.13)'; ctx.fillRect(0, y0, W, y1 - y0 + 1); }
    // river: a shining ribbon winding down the valley
    const riverC = Math.sin((plane.z + depth) * 0.0035) * 34;
    const rx = W / 2 + (riverC - plane.x) * (0.35 + t0 * 7.5);
    const rw = 2 + t0 * t0 * W * 0.052;
    ctx.fillStyle = 'rgba(255,178,120,0.42)';
    ctx.beginPath();
    const riverC1 = Math.sin((plane.z + 30 / Math.max(0.035, t1 + 0.035)) * 0.0035) * 34;
    const rx1 = W / 2 + (riverC1 - plane.x) * (0.35 + t1 * 7.5);
    const rw1 = 2 + t1 * t1 * W * 0.052;
    ctx.moveTo(rx - rw, y0); ctx.lineTo(rx + rw, y0); ctx.lineTo(rx1 + rw1, y1); ctx.lineTo(rx1 - rw1, y1);
    ctx.closePath(); ctx.fill();
  }
  // converging field lines
  ctx.strokeStyle = 'rgba(20,40,24,0.35)'; ctx.lineWidth = 2;
  for (let i = -8; i <= 8; i++) {
    ctx.beginPath();
    ctx.moveTo(W / 2 + (i * 26 - plane.x) * 0.32, hy);
    ctx.lineTo(W / 2 + (i * 26 - plane.x) * 9.5, H);
    ctx.stroke();
  }
  drawRunway(hy);
  drawGroundProps();
}
function drawRunway(hy) {
  // the home strip behind / below at take-off, and its lantern edge lights
  if (plane.z > 900) return;
  const fade = clamp(1 - plane.z / 900, 0, 1);
  ctx.save(); ctx.globalAlpha = fade;
  const near = project(0, 0, plane.z + 40), far = project(0, 0, plane.z + 620);
  const nw = 150 * near.s, fw = 150 * far.s;
  ctx.fillStyle = '#4b3a44';
  ctx.beginPath();
  ctx.moveTo(near.x - nw, H + 10); ctx.lineTo(near.x + nw, H + 10);
  ctx.lineTo(far.x + fw, far.y); ctx.lineTo(far.x - fw, far.y);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,200,0.9)'; ctx.lineWidth = 3;
  ctx.setLineDash([26, 30]); ctx.lineDashOffset = (plane.z * 2.2) % 56;
  ctx.beginPath(); ctx.moveTo(near.x, H + 10); ctx.lineTo(far.x, far.y); ctx.stroke();
  ctx.setLineDash([]);
  for (let i = 0; i < 9; i++) {
    const p = project(0, 0, plane.z + 60 + i * 70);
    for (const side of [-1, 1]) {
      const lx = p.x + side * 150 * p.s;
      ctx.fillStyle = '#ffca7a';
      ctx.shadowColor = '#ffb35c'; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.arc(lx, p.y, Math.max(2, 7 * p.s), 0, 6.29); ctx.fill();
    }
  }
  ctx.shadowBlur = 0; ctx.restore();
}
function drawGroundProps() {
  // trees, cottages and village lanterns placed by world-grid hashing
  const cell = 90, startRow = Math.floor(plane.z / cell);
  const items = [];
  for (let row = startRow; row < startRow + 26; row++) {
    for (let col = -5; col <= 5; col++) {
      const h = hash(row * 31.7 + col * 17.3);
      if (h < 0.42) continue;
      const wx = col * 30 + (hash(row + col * 7) - 0.5) * 22;
      const wz = row * cell + hash(col * 3 + row) * 60;
      if (wz <= plane.z + 12) continue;
      items.push({ wx, wz, h });
    }
  }
  items.sort((a, b) => b.wz - a.wz);
  for (const it of items) {
    const p = project(it.wx, 0, it.wz);
    if (p.x < -90 || p.x > W + 90 || p.y < horizonY() - 4) continue;
    const s = p.s;
    if (it.h > 0.86) { // cottage with lit windows
      const w = 46 * s, hgt = 30 * s;
      ctx.fillStyle = '#5a3b47'; ctx.fillRect(p.x - w / 2, p.y - hgt, w, hgt);
      ctx.fillStyle = '#3c2733';
      ctx.beginPath(); ctx.moveTo(p.x - w * 0.62, p.y - hgt); ctx.lineTo(p.x, p.y - hgt * 1.75); ctx.lineTo(p.x + w * 0.62, p.y - hgt); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd98c'; ctx.shadowColor = '#ffb35c'; ctx.shadowBlur = 10 * s + 2;
      ctx.fillRect(p.x - w * 0.28, p.y - hgt * 0.62, w * 0.18, hgt * 0.3);
      ctx.fillRect(p.x + w * 0.12, p.y - hgt * 0.62, w * 0.18, hgt * 0.3);
      ctx.shadowBlur = 0;
    } else { // pine tree
      const hgt = (44 + it.h * 40) * s, w = hgt * 0.42;
      ctx.fillStyle = '#4a3226'; ctx.fillRect(p.x - 2.4 * s, p.y - hgt * 0.22, 4.8 * s, hgt * 0.22);
      ctx.fillStyle = it.h > 0.65 ? '#1f4a34' : '#26573a';
      for (let k = 0; k < 3; k++) {
        const ty = p.y - hgt * (0.18 + k * 0.27), tw = w * (1 - k * 0.26);
        ctx.beginPath(); ctx.moveTo(p.x - tw / 2, ty); ctx.lineTo(p.x, ty - hgt * 0.42); ctx.lineTo(p.x + tw / 2, ty); ctx.closePath(); ctx.fill();
      }
    }
  }
}

function drawObjects() {
  const objs = [];
  for (const r of rings) if (r.z - plane.z > 55 && r.z - plane.z < 3400) objs.push({ kind: 'ring', z: r.z, r });
  for (const b of balloons) if (b.z - plane.z > 45 && b.z - plane.z < 3400) objs.push({ kind: 'balloon', z: b.z, b });
  objs.sort((a, b) => b.z - a.z);
  for (const o of objs) (o.kind === 'ring' ? drawRing(o.r) : drawBalloon(o.b));
}
function drawRing(r) {
  const p = project(r.x, r.y, r.z);
  const rad = Math.max(3, r.r * p.s * 2.35);
  const isNext = nextRing() === r;
  const pulse = 1 + Math.sin(time * 4 + r.id) * 0.03;
  ctx.save();
  ctx.globalAlpha = clamp(1.25 - p.dz / 3000, 0.25, 1);
  // soft halo
  const halo = ctx.createRadialGradient(p.x, p.y, rad * 0.55, p.x, p.y, rad * 1.55);
  halo.addColorStop(0, 'rgba(255,190,90,0)');
  halo.addColorStop(0.72, isNext ? 'rgba(255,190,90,0.34)' : 'rgba(255,170,110,0.16)');
  halo.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = halo;
  ctx.beginPath(); ctx.arc(p.x, p.y, rad * 1.55 * pulse, 0, 6.29); ctx.fill();
  // ring body: warm gold, brighter for the target ring
  ctx.lineWidth = Math.max(2, rad * 0.11);
  ctx.strokeStyle = r.hit ? '#9fe8b0' : (isNext ? '#ffd166' : 'rgba(255,183,120,0.85)');
  ctx.shadowColor = '#ffab4a'; ctx.shadowBlur = isNext ? 26 : 12;
  ctx.beginPath(); ctx.arc(p.x, p.y, rad * pulse, 0, 6.29); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.lineWidth = Math.max(1, rad * 0.035);
  ctx.strokeStyle = 'rgba(255,246,220,0.95)';
  ctx.beginPath(); ctx.arc(p.x, p.y, rad * pulse, 0, 6.29); ctx.stroke();
  // lanterns strung around the rim
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + time * 0.25;
    const lx = p.x + Math.cos(a) * rad * pulse, ly = p.y + Math.sin(a) * rad * pulse;
    const lr = Math.max(1.6, rad * 0.075);
    ctx.fillStyle = i % 2 ? '#ff9e6e' : '#ffe29a';
    ctx.shadowColor = '#ffb35c'; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.ellipse(lx, ly, lr * 0.8, lr * 1.15, 0, 0, 6.29); ctx.fill();
  }
  ctx.shadowBlur = 0;
  if (isNext && rad > 16) {
    ctx.fillStyle = 'rgba(255,240,210,0.95)';
    ctx.font = '700 ' + Math.max(12, rad * 0.24) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(Math.round(p.dz) + ' m', p.x, p.y - rad - 12);
  }
  ctx.restore();
}
function drawBalloon(b) {
  const p = project(b.x, b.y + Math.sin(b.bob) * 4, b.z);
  const rad = Math.max(3, b.r * p.s * 2.35);
  ctx.save();
  ctx.globalAlpha = clamp(1.2 - p.dz / 3200, 0.3, 1);
  for (let i = -2; i <= 2; i++) {
    ctx.fillStyle = 'hsl(' + ((b.hue + i * 36) % 360) + ',72%,' + (58 - Math.abs(i) * 7) + '%)';
    ctx.beginPath();
    ctx.ellipse(p.x + i * rad * 0.34, p.y, rad * 0.36, rad * 1.08, 0, 0, 6.29);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(40,24,40,0.7)'; ctx.lineWidth = Math.max(1, rad * 0.04);
  ctx.beginPath();
  ctx.moveTo(p.x - rad * 0.5, p.y + rad * 0.85); ctx.lineTo(p.x - rad * 0.28, p.y + rad * 1.5);
  ctx.moveTo(p.x + rad * 0.5, p.y + rad * 0.85); ctx.lineTo(p.x + rad * 0.28, p.y + rad * 1.5);
  ctx.stroke();
  ctx.fillStyle = '#6e4a2f';
  ctx.fillRect(p.x - rad * 0.32, p.y + rad * 1.5, rad * 0.64, rad * 0.5);
  ctx.fillStyle = '#ffd98c'; ctx.shadowColor = '#ffb35c'; ctx.shadowBlur = 10;
  ctx.beginPath(); ctx.arc(p.x, p.y + rad * 1.32, Math.max(1.5, rad * 0.13), 0, 6.29); ctx.fill();
  ctx.restore();
}
function drawDropped() {
  for (const d of dropped) {
    const p = project(d.x, d.alt, d.z);
    ctx.fillStyle = '#ffe29a'; ctx.shadowColor = '#ffb35c'; ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, 7, 10, 0, 0, 6.29); ctx.fill();
    ctx.shadowBlur = 0;
  }
}
function drawParticles() {
  for (const p of particles) {
    const a = 1 - p.t / p.life;
    ctx.fillStyle = p.color + (a * 0.75) + ')';
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1.6 - a * 0.6), 0, 6.29); ctx.fill();
  }
}

// the little biplane, seen from just behind and above
function drawPlane() {
  const cx = W / 2, cy = H * 0.62 + Math.sin(time * 2.1) * 4;
  const s = clamp(H / 720, 0.62, 1.25);
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(plane.bank); ctx.scale(s, s * (1 + plane.pitch * 0.5));
  // soft shadow-glow of lantern light under the wings
  const gl = ctx.createRadialGradient(0, 6, 6, 0, 6, 190);
  gl.addColorStop(0, 'rgba(255,190,110,0.30)'); gl.addColorStop(1, 'rgba(255,190,110,0)');
  ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(0, 6, 190, 0, 6.29); ctx.fill();

  const wing = (y, half, thick, colA, colB) => {
    const g = ctx.createLinearGradient(-half, y, half, y);
    g.addColorStop(0, colB); g.addColorStop(0.5, colA); g.addColorStop(1, colB);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-half, y + thick * 0.4);
    ctx.quadraticCurveTo(-half * 0.55, y - thick, 0, y - thick * 0.55);
    ctx.quadraticCurveTo(half * 0.55, y - thick, half, y + thick * 0.4);
    ctx.quadraticCurveTo(half * 0.6, y + thick, 0, y + thick * 0.8);
    ctx.quadraticCurveTo(-half * 0.6, y + thick, -half, y + thick * 0.4);
    ctx.closePath(); ctx.fill();
    // rib stripes
    ctx.strokeStyle = 'rgba(90,40,50,0.35)'; ctx.lineWidth = 2;
    for (let i = -6; i <= 6; i++) {
      if (!i) continue;
      ctx.beginPath(); ctx.moveTo(i * half / 7, y - thick * 0.62); ctx.lineTo(i * half / 7, y + thick * 0.72); ctx.stroke();
    }
    // cream tips
    ctx.fillStyle = '#f7e3bd';
    ctx.beginPath(); ctx.ellipse(-half + 12, y + thick * 0.15, 15, thick * 0.62, 0, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.ellipse(half - 12, y + thick * 0.15, 15, thick * 0.62, 0, 0, 6.29); ctx.fill();
  };
  // lower wing, struts, upper wing
  wing(26, 138, 15, '#c94f5e', '#8e3350');
  ctx.strokeStyle = '#5a3a34'; ctx.lineWidth = 4;
  for (const sx of [-96, -52, 52, 96]) { ctx.beginPath(); ctx.moveTo(sx, 22); ctx.lineTo(sx * 1.06, -26); ctx.stroke(); }
  wing(-34, 158, 16, '#e0685f', '#9c3a52');
  // roundels
  for (const sx of [-112, 112]) {
    ctx.fillStyle = '#f7e3bd'; ctx.beginPath(); ctx.arc(sx, -36, 13, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#ffb35c'; ctx.beginPath(); ctx.arc(sx, -36, 8, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#c94f5e'; ctx.beginPath(); ctx.arc(sx, -36, 3.6, 0, 6.29); ctx.fill();
  }
  // fuselage tapering toward the viewer (tail nearest)
  const fg = ctx.createLinearGradient(0, -52, 0, 78);
  fg.addColorStop(0, '#a03d55'); fg.addColorStop(0.55, '#c94f5e'); fg.addColorStop(1, '#7e2f47');
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.moveTo(0, -56);
  ctx.quadraticCurveTo(21, -40, 19, 6);
  ctx.quadraticCurveTo(17, 46, 9, 72);
  ctx.quadraticCurveTo(0, 80, -9, 72);
  ctx.quadraticCurveTo(-17, 46, -19, 6);
  ctx.quadraticCurveTo(-21, -40, 0, -56);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,220,180,0.5)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, -50); ctx.lineTo(0, 66); ctx.stroke();
  // cockpit + pilot + streaming scarf
  ctx.fillStyle = '#33222e'; ctx.beginPath(); ctx.ellipse(0, -18, 13, 19, 0, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#f2c49b'; ctx.beginPath(); ctx.arc(0, -24, 8.5, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#6e4a2f'; ctx.beginPath(); ctx.arc(0, -28, 8.8, Math.PI, 6.29); ctx.fill();
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(4, -18);
  ctx.quadraticCurveTo(20 + Math.sin(time * 7) * 5, -2, 13 + Math.sin(time * 7 + 1.4) * 8, 22);
  ctx.stroke();
  // tail feathers
  ctx.fillStyle = '#e0685f';
  ctx.beginPath(); ctx.moveTo(0, 44); ctx.lineTo(-52, 74); ctx.quadraticCurveTo(0, 64, 52, 74); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f7e3bd';
  ctx.beginPath(); ctx.moveTo(0, 40); ctx.quadraticCurveTo(7, 58, 4, 78); ctx.lineTo(-4, 78); ctx.quadraticCurveTo(-7, 58, 0, 40); ctx.fill();
  // hanging delivery lanterns, swinging gently
  for (const sx of [-128, -64, 64, 128]) {
    const sway = Math.sin(time * 2.6 + sx) * 5 - plane.bank * 26;
    ctx.strokeStyle = 'rgba(60,36,40,0.85)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(sx, -26); ctx.lineTo(sx + sway, 2); ctx.stroke();
    ctx.fillStyle = '#ffe29a'; ctx.shadowColor = '#ffb35c'; ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.ellipse(sx + sway, 12, 7.5, 10.5, 0, 0, 6.29); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#c94f5e'; ctx.fillRect(sx + sway - 4, -1, 8, 3.4);
  }
  ctx.restore();
}

// ---------- HUD ----------
function panel(x, y, w, h, r) {
  ctx.fillStyle = 'rgba(24,16,40,0.58)';
  ctx.strokeStyle = 'rgba(255,205,150,0.35)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r || 12); ctx.fill(); ctx.stroke();
}
function gauge(cx, cy, rad, frac, label, value, color) {
  ctx.save();
  ctx.fillStyle = 'rgba(20,14,36,0.72)';
  ctx.strokeStyle = 'rgba(255,205,150,0.55)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, rad, 0, 6.29); ctx.fill(); ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    ctx.strokeStyle = 'rgba(255,240,210,0.8)'; ctx.lineWidth = i % 5 === 0 ? 2.4 : 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * rad * 0.8, cy + Math.sin(a) * rad * 0.8);
    ctx.lineTo(cx + Math.cos(a) * rad * 0.93, cy + Math.sin(a) * rad * 0.93);
    ctx.stroke();
  }
  const na = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = color; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.shadowColor = color; ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(na) * rad * 0.74, cy + Math.sin(na) * rad * 0.74); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffe9c4'; ctx.beginPath(); ctx.arc(cx, cy, 4.4, 0, 6.29); ctx.fill();
  ctx.fillStyle = 'rgba(255,233,196,0.92)'; ctx.textAlign = 'center';
  ctx.font = '700 13px system-ui, sans-serif'; ctx.fillText(value, cx, cy + rad * 0.52);
  ctx.font = '600 9.5px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,233,196,0.65)';
  ctx.fillText(label, cx, cy + rad * 0.52 + 13);
  ctx.restore();
}
function bar(x, y, w, frac, color, label) {
  ctx.fillStyle = 'rgba(255,240,210,0.85)'; ctx.font = '700 10.5px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(label, x, y - 4);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.roundRect(x, y, w, 9, 4.5); ctx.fill();
  ctx.fillStyle = color;
  if (frac > 0.01) { ctx.beginPath(); ctx.roundRect(x, y, w * clamp(frac, 0, 1), 9, 4.5); ctx.fill(); }
}
function drawHUD() {
  const altFt = Math.round(plane.alt * 9);
  const spdKt = Math.round(plane.speed * 1.55);
  const hdg = Math.round(plane.heading);
  // compass tape, top centre
  const cw = Math.min(430, W * 0.44), cx0 = W / 2 - cw / 2;
  panel(cx0, 14, cw, 44, 12);
  ctx.save(); ctx.beginPath(); ctx.roundRect(cx0, 14, cw, 44, 12); ctx.clip();
  ctx.textAlign = 'center';
  for (let d = -60; d <= 60; d += 15) {
    const deg = ((hdg + d) % 360 + 360) % 360;
    const x = W / 2 + d * (cw / 130);
    const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    ctx.fillStyle = names[deg] ? '#ffd166' : 'rgba(255,240,210,0.75)';
    ctx.font = (names[deg] ? '800 15px' : '600 11px') + ' system-ui, sans-serif';
    ctx.fillText(names[deg] || String(deg).padStart(3, '0'), x, 42);
    ctx.fillRect(x - 1, 16, 2, 7);
  }
  ctx.restore();
  ctx.fillStyle = '#ff8fa3';
  ctx.beginPath(); ctx.moveTo(W / 2 - 7, 60); ctx.lineTo(W / 2 + 7, 60); ctx.lineTo(W / 2, 70); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff3d6'; ctx.font = '800 13px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('HDG ' + String(hdg).padStart(3, '0') + '°', W / 2, 88);

  // score block, top left
  panel(16, 14, 212, 96, 14);
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,233,196,0.7)'; ctx.font = '700 11px system-ui, sans-serif';
  ctx.fillText('SCORE', 32, 38);
  ctx.fillStyle = '#fff3d6'; ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillText(String(score), 32, 70);
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillStyle = combo > 1 ? '#ffd166' : 'rgba(255,233,196,0.75)';
  ctx.fillText('COMBO ×' + Math.max(1, combo) + '   BEST ' + Math.max(best, score), 32, 94);

  // level / rings, top right
  panel(W - 228, 14, 212, 96, 14);
  ctx.fillStyle = 'rgba(255,233,196,0.7)'; ctx.font = '700 11px system-ui, sans-serif';
  ctx.fillText('LEVEL ' + level + ' / ' + LEVELS, W - 212, 38);
  for (let i = 0; i < RINGS_PER_LEVEL; i++) {
    const x = W - 200 + i * 23, y = 58;
    ctx.strokeStyle = i < levelRings ? '#9fe8b0' : 'rgba(255,209,102,0.8)';
    ctx.lineWidth = 3; ctx.shadowColor = '#ffab4a'; ctx.shadowBlur = i < levelRings ? 8 : 0;
    ctx.beginPath(); ctx.arc(x, y, 8, 0, 6.29); ctx.stroke(); ctx.shadowBlur = 0;
  }
  const r = nextRing();
  ctx.fillStyle = '#fff3d6'; ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillText(r ? 'NEXT RING  ' + Math.max(0, Math.round(r.z - plane.z)) + ' m' : 'NEXT RING  —', W - 212, 94);

  // gauges bottom-left, bars bottom-right
  const gr = clamp(H * 0.085, 44, 66);
  gauge(24 + gr, H - 24 - gr, gr, plane.alt / 240, 'ALTITUDE', altFt + ' ft', '#ffd166');
  gauge(40 + gr * 3, H - 24 - gr, gr, plane.speed / 130, 'AIRSPEED', spdKt + ' kt', '#8fe3ff');
  panel(W - 248, H - 122, 232, 106, 14);
  bar(W - 228, H - 88, 192, fuel / 100, fuel < 25 ? '#ff8fa3' : '#ffb35c', 'FUEL');
  bar(W - 228, H - 52, 192, hull / 100, hull < 30 ? '#ff8fa3' : '#9fe8b0', 'HULL');
  ctx.fillStyle = 'rgba(255,233,196,0.75)'; ctx.font = '600 11px system-ui, sans-serif';
  ctx.fillText(muted ? 'M sound off' : 'P pause · M mute · Shift boost', W - 228, H - 26);

  // next-ring direction arrow near screen centre
  if (state === 'play' && r) {
    const dx = r.x - plane.x, dy = r.y - plane.alt;
    if (Math.hypot(dx, dy) > 12) {
      const a = Math.atan2(-dy, dx);
      const axp = W / 2 + Math.cos(a) * 118, ayp = H * 0.5 + Math.sin(a) * 92;
      ctx.save(); ctx.translate(axp, ayp); ctx.rotate(a);
      ctx.fillStyle = 'rgba(255,209,102,0.9)'; ctx.shadowColor = '#ffab4a'; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.moveTo(15, 0); ctx.lineTo(-9, -8); ctx.lineTo(-4, 0); ctx.lineTo(-9, 8); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  if (msgT > 0 && msg) {
    ctx.globalAlpha = clamp(msgT, 0, 1);
    ctx.fillStyle = '#fff3d6'; ctx.font = '800 21px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(60,20,60,0.8)'; ctx.shadowBlur = 10;
    ctx.fillText(msg, W / 2, H * 0.19);
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }
  if (fuel < 25 && state === 'play') {
    ctx.fillStyle = 'rgba(255,120,130,' + (0.6 + 0.4 * Math.sin(time * 6)) + ')';
    ctx.font = '800 16px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('LOW FUEL — thread rings to refuel', W / 2, H * 0.24);
  }
}
function drawFloaters() {
  ctx.textAlign = 'center';
  for (const f of floaters) {
    ctx.globalAlpha = 1 - f.t / 1.5;
    ctx.fillStyle = f.color; ctx.font = '800 27px system-ui, sans-serif';
    ctx.shadowColor = 'rgba(60,20,60,0.85)'; ctx.shadowBlur = 10;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.shadowBlur = 0; ctx.globalAlpha = 1;
}
function drawOverlay(title, lines) {
  ctx.fillStyle = 'rgba(18,10,34,0.55)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff3d6'; ctx.font = '800 54px Georgia, serif';
  ctx.fillText(title, W / 2, H * 0.42);
  ctx.font = '600 19px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,240,210,0.92)';
  lines.forEach((l, i) => ctx.fillText(l, W / 2, H * 0.42 + 44 + i * 30));
}
function drawTitle() {
  ctx.fillStyle = 'rgba(18,10,34,0.34)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd166'; ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillText('T H E   D U S K   D E L I V E R Y   R O U T E', W / 2, H * 0.155);
  ctx.shadowColor = 'rgba(255,140,80,0.65)'; ctx.shadowBlur = 34;
  ctx.fillStyle = '#fff3d6'; ctx.font = '800 ' + clamp(W * 0.072, 44, 96) + 'px Georgia, serif';
  ctx.fillText('Lantern Skies', W / 2, H * 0.27);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffe9c4'; ctx.font = 'italic 600 24px Georgia, serif';
  ctx.fillText('— Sky Courier —', W / 2, H * 0.27 + 42);
  ctx.font = '600 17.5px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,240,210,0.95)';
  const lines = [
    'Thread the glowing rings to deliver lanterns down the valley.',
    'Steer:  ← → ↑ ↓  or  WASD  or mouse      Boost: Shift / hold mouse',
    'Space: drop a lantern (bonus near the next ring)      P pause · M mute',
    'Dodge balloons and valley walls. Rings refuel you. 3 levels to win.',
  ];
  lines.forEach((l, i) => ctx.fillText(l, W / 2, H * 0.76 + i * 27));
  const pulse = 0.75 + 0.25 * Math.sin(time * 3.4);
  ctx.globalAlpha = pulse;
  ctx.fillStyle = '#ffd166'; ctx.font = '800 23px system-ui, sans-serif';
  ctx.fillText('Press Enter or click to take off', W / 2, H * 0.76 + lines.length * 27 + 16);
  ctx.globalAlpha = 1;
  if (best > 0) {
    ctx.fillStyle = 'rgba(255,240,210,0.8)'; ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText('Best score: ' + best, W / 2, H * 0.76 + lines.length * 27 + 46);
  }
}
function drawEnd(won) {
  ctx.fillStyle = won ? 'rgba(24,26,44,0.42)' : 'rgba(34,12,26,0.55)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.shadowColor = won ? 'rgba(255,190,90,0.7)' : 'rgba(255,90,90,0.5)'; ctx.shadowBlur = 28;
  ctx.fillStyle = '#fff3d6'; ctx.font = '800 ' + clamp(W * 0.055, 38, 74) + 'px Georgia, serif';
  ctx.fillText(won ? 'Every Lantern Delivered!' : 'Down in the Valley', W / 2, H * 0.3);
  ctx.shadowBlur = 0;
  ctx.font = '600 19px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,240,210,0.95)';
  ctx.fillText(won ? 'You threaded the whole dusk route and landed by lantern-light.' : crashReason, W / 2, H * 0.3 + 42);
  const stats = [
    'Score  ' + score + '        Best  ' + Math.max(best, score),
    'Rings threaded  ' + ringsHit + '        Best combo  ×' + Math.max(1, bestCombo) + '        Level reached  ' + level,
  ];
  ctx.font = '700 21px system-ui, sans-serif'; ctx.fillStyle = '#ffd166';
  stats.forEach((l, i) => ctx.fillText(l, W / 2, H * 0.52 + i * 36));
  const pulse = 0.75 + 0.25 * Math.sin(time * 3.4);
  ctx.globalAlpha = pulse;
  ctx.fillStyle = '#fff3d6'; ctx.font = '800 22px system-ui, sans-serif';
  ctx.fillText('Press Enter or click to fly again', W / 2, H * 0.52 + 112);
  ctx.globalAlpha = 1;
}

// ---------- screenshot staging (?shot=title|flight|ring|end&seed=7) ----------
function stageShot() {
  reset();
  time = 2.4;
  if (SHOT === 'title') {
    state = 'title'; plane.alt = 118; plane.z = 1500; plane.x = -6; plane.bank = -0.14; plane.speed = 84;
    rings[0].z = plane.z + 520; rings[0].x = 8; rings[0].y = 128;
    score = 0;
  } else if (SHOT === 'ring') {
    state = 'play'; plane.alt = 124; plane.z = 2600; plane.x = 4; plane.bank = 0.2; plane.speed = 96;
    rings[0].z = plane.z + 300; rings[0].x = 10; rings[0].y = 132; rings[0].r = 30;
    rings[1].z = plane.z + 620; rings[1].x = -18; rings[1].y = 104;
    score = 1250; combo = 4; level = 2; levelRings = 5; ringsHit = 13; fuel = 72; hull = 84;
    burst(W / 2 - 60, H * 0.44, 20);
  } else if (SHOT === 'end') {
    state = 'win'; plane.alt = 96; plane.z = 5200; plane.x = 0; plane.bank = 0.08; plane.speed = 70;
    rings[0].z = plane.z + 560; rings[0].x = -6; rings[0].y = 112;
    score = 3425; best = Math.max(best, 3425); combo = 6; bestCombo = 9; level = 3; levelRings = 8; ringsHit = 24; fuel = 41; hull = 76;
  } else { // flight (cover)
    state = 'play'; plane.alt = 122; plane.z = 1800; plane.x = -4; plane.bank = 0.24; plane.speed = 92;
    rings[0].z = plane.z + 400; rings[0].x = 6; rings[0].y = 130; rings[0].r = 30;
    rings[1].z = plane.z + 760; rings[1].x = -22; rings[1].y = 98;
    balloons[0].z = plane.z + 880; balloons[0].x = 44; balloons[0].y = 150;
    score = 850; combo = 3; level = 1; levelRings = 5; ringsHit = 5; fuel = 81; hull = 92;
    showMsg('Thread the glowing rings');
  }
  // lay the rest of the course out ahead of the staged plane
  rings.forEach((r, i) => { if (i > 0) r.z = rings[0].z + i * RING_GAP; r.passed = false; r.hit = false; });
  balloons.forEach((b, i) => { b.z = plane.z + 980 + i * 460; });
  // a few trail particles so the still frame feels alive
  for (let i = 0; i < 22; i++)
    particles.push({ x: W / 2 + (hash(i * 3) - 0.5) * 90, y: H * 0.64 + hash(i * 7) * 90, vx: 0, vy: 0, t: hash(i) * 0.5, life: 0.9, r: 3 + hash(i * 11) * 5, color: 'rgba(255,214,165,', glow: true });
  draw();
}

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}
if (SHOT) {
  stageShot();
  // keep repainting the staged frame so a late resize cannot blank it
  const shotFrame = () => { draw(); requestAnimationFrame(shotFrame); };
  requestAnimationFrame(shotFrame);
} else {
  requestAnimationFrame(frame);
}
