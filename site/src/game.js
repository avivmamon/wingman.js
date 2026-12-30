const BALL = 9;
const SPEED = 5;
const PADDLE = 120;
const SKY = '#0b5d66';
const COLOURS = ['#ff5a36', '#ffc81f', '#f7f3e8', '#62d2c3'];

const canvas = document.querySelector('#game'), g = canvas.getContext('2d');
const W = 640, H = 400;
g.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
const paddle = { x: W / 2, to: null };
const balls = [], bricks = [], sparks = [];
let score = 0;

function newBall(x, y) {
  const a = Math.random() - 0.5;
  balls.push({ x, y, vx: Math.sin(a), vy: -Math.cos(a) });
}

function newWall() {
  for (let row = 0; row < 4; row++)
    for (let col = 0; col < 10; col++)
      bricks.push({ x: 8 + col * 62.6, y: 36 + row * 24, w: 59, h: 20, row });
}

function hitBrick(brick) {
  bricks.splice(bricks.indexOf(brick), 1);
  score += 10;
}

function moveBall(ball) {
  ball.x += ball.vx * SPEED;
  ball.y += ball.vy * SPEED;
  if (ball.x < BALL || ball.x > W - BALL) { ball.vx *= -1; ball.x = Math.max(BALL, Math.min(W - BALL, ball.x)); }
  if (ball.y < BALL) { ball.vy = Math.abs(ball.vy); ball.y = BALL; }
  const off = (ball.x - paddle.x) / (PADDLE / 2);
  if (ball.vy > 0 && ball.y > H - 26 - BALL && ball.y < H - 8 && Math.abs(off) < 1.1) {
    const a = off * 1.05;
    ball.vx = Math.sin(a); ball.vy = -Math.cos(a);
  }
  const brick = bricks.find(b => ball.x > b.x - BALL && ball.x < b.x + b.w + BALL && ball.y > b.y - BALL && ball.y < b.y + b.h + BALL);
  if (brick) { ball.vy *= -1; hitBrick(brick); }
}

function movePaddle() {
  // nobody plays: it plays by itself
  const low = balls.reduce((a, b) => (b.vy > 0 && b.y > a.y ? b : a), balls[0]);
  const to = paddle.to ?? low.x + Math.sin(score) * PADDLE * 0.3;
  paddle.x += Math.max(-13, Math.min(13, to - paddle.x));
  paddle.x = Math.max(PADDLE / 2, Math.min(W - PADDLE / 2, paddle.x));
}

function drawBall(ball) {
  ball.way = [...(ball.way ?? []), [ball.x, ball.y]].slice(-14);
  g.fillStyle = '#ffffff';
  ball.way.forEach(([x, y], i) => { g.globalAlpha = i / 45; g.beginPath(); g.arc(x, y, BALL * (0.4 + i / 24), 0, 7); g.fill(); });
  g.globalAlpha = 1;
  g.beginPath(); g.arc(ball.x, ball.y, BALL, 0, 7); g.fill();
}

function drawSparks() {
  for (const s of sparks) {
    s.x += s.vx; s.y += s.vy; s.vy += 0.25; s.life -= 0.02;
    g.fillStyle = s.colour; g.fillRect(s.x, s.y, 7 * s.life, 7 * s.life);
  }
  while (sparks[0]?.life <= 0) sparks.shift();
}

function box(x, y, w, h, colour) {
  g.fillStyle = colour; g.beginPath(); g.roundRect(x, y, w, h, 5); g.fill();
  g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x + 5, y + 2, w - 10, 3);
  g.fillStyle = 'rgba(0,0,0,.22)'; g.beginPath(); g.roundRect(x, y + h - 5, w, 5, [0, 0, 5, 5]); g.fill();
}

function drawSky() {
  g.fillStyle = SKY; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,200,31,.16)'; for (const r of [150, 110, 70]) { g.beginPath(); g.arc(455, 300, r, 0, 7); g.fill(); }
  for (const [shade, high, wide, at] of [[0.16, 95, 90, 0], [0.24, 55, 64, 40]]) {
    g.fillStyle = `rgba(0,0,0,${shade})`; g.beginPath(); g.moveTo(0, H);
    for (let x = -at, i = 0; x < W + wide; x += wide, i++) g.lineTo(x, H - high * (i % 2 ? 0.45 : 1 + (i % 3) * 0.25));
    g.lineTo(W, H); g.fill();
  }
}

function draw() {
  drawSky();
  for (const b of bricks) box(b.x, b.y, b.w, b.h, COLOURS[b.row]);
  box(paddle.x - PADDLE / 2, H - 24, PADDLE, 13, '#ffffff');
  balls.forEach(drawBall);
  drawSparks();
  g.fillStyle = '#ffffff'; g.font = '800 18px Archivo, sans-serif'; g.fillText(`${score}`, 10, 24);
}

function tick() {
  movePaddle();
  [...balls].forEach(moveBall);
  for (let i = balls.length; i--;) if (balls[i].y > H + 40) balls.splice(i, 1);
  if (!balls.length) newBall(paddle.x, H - 60);
  if (!bricks.length) newWall();
  draw();
}

canvas.addEventListener('pointermove', e => { paddle.to = e.offsetX * W / canvas.clientWidth; });
canvas.addEventListener('pointerleave', () => { paddle.to = null; });
export const state = () => ({ score, balls: balls.length, bricks: bricks.length });
export const step = () => tick();
newWall();
newBall(W / 2, H - 60);
