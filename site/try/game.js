// Comet Run: the small game of the page "Try it". It knows nothing of wingman.js.
const SKY = '#131c40';
const STARS = 120;
const SHIP_COLOUR = '#ff6b4a';
const SHIP_SIZE = 26;
const SHIP_SPEED = 9;
const SHIP_FACE = '';
const FLAME = 1;
const ROCK_COLOUR = '#a08bb0';
const ROCK_SIZE = 36;
const ROCK_SPEED = 2.2;
const ROCK_EVERY = 36;
const ROCK_FACE = '';
const SHOT_COLOUR = '#7cf5ff';
const SHOT_SIZE = 4;
const SHOT_SPEED = 11;
const SHOT_EVERY = 13;
const POINTS_COLOUR = '#ffffff';
const POINTS_SIZE = 17;
const BOOM_SPARKS = 12;
const BOOM_COLOURS = ['#ffc81f', '#ff7a45'];

const canvas = document.querySelector('canvas'), g = canvas.getContext('2d');
const H = 600;
let W = 900, score = 0, lives = 3, time = 0, blink = 0;
const ship = { x: 450, y: H - 80, to: null, last: -999 };
const keys = new Set(), stars = [], rocks = [], shots = [], sparks = [], points = [];

for (let i = 0; i < STARS; i++) stars.push({ x: Math.random(), y: Math.random() * H, far: 0.2 + Math.random() * 0.8 });

function fit() {
  const sharp = Math.min(2, devicePixelRatio);
  canvas.width = innerWidth * sharp; canvas.height = innerHeight * sharp;
  W = H * innerWidth / innerHeight;
}

function newRock() {
  rocks.push({ x: 30 + Math.random() * (W - 60), y: -50, size: 0.7 + Math.random() * 0.7, turn: Math.random() * 6, spin: Math.random() * 0.04 - 0.02, drift: Math.random() * 0.8 - 0.4 });
}

function fire() {
  shots.push({ x: ship.x, y: ship.y - SHIP_SIZE, vx: 0 });
}

function boom(x, y) {
  for (let i = 0; i < BOOM_SPARKS; i++) {
    const a = Math.random() * 7, v = 1 + Math.random() * 4;
    sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, colour: BOOM_COLOURS[i % BOOM_COLOURS.length] });
  }
}

function hitRock(rock) {
  rocks.splice(rocks.indexOf(rock), 1);
  score += 10;
  points.push({ x: rock.x, y: rock.y, life: 1, text: '+10' });
  boom(rock.x, rock.y);
}

function hitShip() {
  if (blink > 0) return;
  blink = 110;
  lives -= 1;
  boom(ship.x, ship.y);
  if (lives < 1) { lives = 3; score = 0; }
}

function moveShip() {
  const left = keys.has('ArrowLeft') || keys.has('KeyA'), right = keys.has('ArrowRight') || keys.has('KeyD');
  if (left || right) { ship.to = null; ship.x += (right - left) * SHIP_SPEED; ship.last = time; }
  else if (time - ship.last > 240) ship.to = autopilot();
  if (ship.to !== null) ship.x += Math.max(-SHIP_SPEED, Math.min(SHIP_SPEED, ship.to - ship.x));
  ship.x = Math.max(SHIP_SIZE, Math.min(W - SHIP_SIZE, ship.x));
}

/** Nobody plays: it goes under the lowest rock that is not too near. */
function autopilot() {
  const low = rocks.filter(r => r.y < H - 200).sort((a, b) => b.y - a.y)[0];
  const near = rocks.find(r => r.y > H - 230 && r.y < H && Math.abs(r.x - ship.x) < 70);
  if (near) return ship.x + (near.x > ship.x ? -120 : 120);
  return low ? low.x : W / 2;
}

function moveAll() {
  if (time % ROCK_EVERY === 0) newRock();
  if (time % SHOT_EVERY === 0) fire();
  for (const s of stars) { s.y += s.far * 1.6; if (s.y > H) s.y = 0; }
  for (const s of shots) { s.x += s.vx; s.y -= SHOT_SPEED; }
  for (const r of rocks) { r.y += ROCK_SPEED * (1.6 - r.size * 0.5); r.x += r.drift; r.turn += r.spin; }
  for (const s of sparks) { s.x += s.vx; s.y += s.vy; s.life -= 0.025; }
  for (const p of points) { p.y -= 0.9; p.life -= 0.018; }
  for (const rock of [...rocks]) {
    const wide = ROCK_SIZE * rock.size;
    const shot = shots.find(s => Math.hypot(s.x - rock.x, s.y - rock.y) < wide + SHOT_SIZE);
    if (shot) { shots.splice(shots.indexOf(shot), 1); hitRock(rock); }
    else if (Math.hypot(ship.x - rock.x, ship.y - rock.y) < wide + SHIP_SIZE * 0.6) { rocks.splice(rocks.indexOf(rock), 1); hitShip(); }
    else if (rock.y > H + 70) rocks.splice(rocks.indexOf(rock), 1);
  }
  while (shots[0]?.y < -20) shots.shift();
  while (sparks[0]?.life <= 0) sparks.shift();
  while (points[0]?.life <= 0) points.shift();
  if (blink > 0) blink -= 1;
}

function face(text, x, y, size, turn = 0) {
  g.save(); g.translate(x, y); g.rotate(turn);
  g.font = `${size * 2}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(text, 0, 0);
  g.restore();
}

function drawSky() {
  g.fillStyle = SKY; g.fillRect(0, 0, W, H);
  g.fillStyle = '#ffffff';
  for (const s of stars) { g.globalAlpha = s.far; g.fillRect(s.x * W, s.y, s.far * 3, s.far * 3); }
  g.globalAlpha = 1;
}

function drawRock(rock) {
  const r = ROCK_SIZE * rock.size;
  if (ROCK_FACE) return face(ROCK_FACE, rock.x, rock.y, r, rock.turn);
  g.save(); g.translate(rock.x, rock.y); g.rotate(rock.turn);
  g.fillStyle = ROCK_COLOUR; g.beginPath();
  for (let i = 0; i < 9; i++) g.lineTo(Math.cos(i * 0.7) * r * (i % 2 ? 1 : 0.84), Math.sin(i * 0.7) * r * (i % 3 ? 1 : 0.88));
  g.closePath(); g.fill();
  g.fillStyle = 'rgba(0,0,0,.2)';
  for (const [x, y, s] of [[-0.3, -0.2, 0.24], [0.35, 0.25, 0.18], [-0.1, 0.48, 0.13]]) { g.beginPath(); g.arc(x * r, y * r, s * r, 0, 7); g.fill(); }
  g.restore();
}

function drawShip() {
  if (blink % 14 > 7) return;
  const { x, y } = ship, s = SHIP_SIZE;
  g.fillStyle = '#ff7a45'; g.beginPath(); g.moveTo(x - s * 0.35, y + s * 0.6); g.lineTo(x, y + s * (0.9 + FLAME * (0.5 + Math.random() * 0.4))); g.lineTo(x + s * 0.35, y + s * 0.6); g.fill();
  if (SHIP_FACE) return face(SHIP_FACE, x, y, s * 1.1);
  g.fillStyle = SHIP_COLOUR; g.beginPath(); g.moveTo(x, y - s * 1.2); g.lineTo(x + s * 0.9, y + s * 0.8); g.lineTo(x, y + s * 0.45); g.lineTo(x - s * 0.9, y + s * 0.8); g.fill();
  g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.ellipse(x, y - s * 0.2, s * 0.18, s * 0.36, 0, 0, 7); g.fill();
}

function drawText() {
  g.textAlign = 'right'; g.textBaseline = 'alphabetic'; g.fillStyle = '#ffffff';
  g.font = '800 34px system-ui, sans-serif'; g.fillText(score, W - 22, 46);
  g.font = '600 16px system-ui, sans-serif'; g.fillText('♥'.repeat(lives), W - 22, 70);
  g.textAlign = 'center';
  for (const p of points) { g.globalAlpha = Math.max(0, p.life); g.fillStyle = POINTS_COLOUR; g.font = `800 ${POINTS_SIZE}px system-ui, sans-serif`; g.fillText(p.text, p.x, p.y); }
  g.globalAlpha = 1;
}

function draw() {
  g.setTransform(canvas.height / H, 0, 0, canvas.height / H, 0, 0);
  drawSky();
  g.fillStyle = SHOT_COLOUR;
  for (const s of shots) { g.beginPath(); g.ellipse(s.x, s.y, SHOT_SIZE, SHOT_SIZE * 2.6, 0, 0, 7); g.fill(); }
  for (const r of rocks) drawRock(r);
  for (const s of sparks) { g.globalAlpha = Math.max(0, s.life); g.fillStyle = s.colour; g.fillRect(s.x - 3, s.y - 3, 6, 6); }
  g.globalAlpha = 1;
  drawShip();
  drawText();
}

function step() {
  time += 1;
  moveShip();
  moveAll();
}

let before = performance.now(), behind = 0;
function loop() {
  const now = performance.now();
  behind = Math.min(100, behind + now - before); before = now;
  for (; behind >= 16; behind -= 16) step();
  draw();
  requestAnimationFrame(loop);
}

addEventListener('resize', fit);
addEventListener('keydown', e => { if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); keys.add(e.code); });
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('pointermove', e => { ship.to = e.clientX / innerWidth * W; ship.last = time; });
window.wingmanGame = { state: () => ({ score, lives, rocks: rocks.length }), save: () => ({ score, lives, x: ship.x, rocks }), load: d => { score = d.score; lives = d.lives; ship.x = d.x; rocks.push(...d.rocks); } };
fit();
loop();
