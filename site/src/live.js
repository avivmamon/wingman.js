// The game on this page runs on the engine of wingman.js itself: its code is changed while it plays.
import { plan, serve } from './hot.js';
import { COLOURS, Sheet } from './draw.js'; // the same that draws in a real session

const URL_ = '/game.js', $ = id => document.getElementById(id);
const source = await (await fetch(new URL('./game.js', import.meta.url))).text();
$('source').addEventListener('toggle', () => { const n = $('code').querySelector('.new'); if (n) $('code').scrollTop = n.offsetTop - 60 }); // to what is new in it
let now = source, fresh = new Map(), running, busy = false;
const undo = [], names = []; // the code before each change, and what the change is called

// each wish is what an agent would write: find this, put that in its place
export const WISHES = [
  { id: 'big', text: 'The ball is much bigger', edits: [['const BALL = 9;', 'const BALL = 26;']] },
  { id: 'sparks', text: 'Bricks burst into sparks', edits: [['  score += 10;\n}', "  score += 10;\n  burst(brick);\n}\n\nfunction burst(brick) {\n  for (let i = 0; i < 24; i++)\n    sparks.push({ x: brick.x + Math.random() * brick.w, y: brick.y, vx: Math.random() * 8 - 4, vy: Math.random() * -5, life: 1, colour: COLOURS[brick.row] });\n}"]] },
  { id: 'balls', text: 'Every tenth brick gives a new ball', edits: [['  bricks.splice(bricks.indexOf(brick), 1);\n', '  bricks.splice(bricks.indexOf(brick), 1);\n  if (score % 100 === 0) newBall(brick.x, brick.y + 40);\n']] },
  { id: 'red', text: 'A red evening', edits: [["const SKY = '#0b5d66';", "const SKY = '#7d1d2b';"]] },
  { id: 'crash', text: 'A change that crashes', edits: [['  movePaddle();\n', '  movePaddle();\n  player.jump(); // there is no player\n']] },
];

const tick = () => new Promise(r => setTimeout(r, 40)); // one change after the other
const lines = t => t.split('\n');
function show(before, after) {
  const old = new Set(lines(before)), pre = $('code');
  let first = null;
  pre.replaceChildren(...lines(after).map(l => {
    const e = document.createElement('span');
    e.textContent = l + '\n';
    if (before !== after && l.trim() && !old.has(l)) { e.className = 'new'; first ??= e }
    return e;
  }));
  if (first) pre.scrollTop = Math.max(0, first.offsetTop - pre.clientHeight / 2);
}
const say = (text, bad) => { const e = $('said'); e.textContent = text; e.classList.toggle('bad', !!bad) };

/** Puts a new version of the whole code into the running game. */
export async function put(next, name = 'Your change') {
  if (busy) return { ok: false, message: 'Another change is on its way in. Try again in a second.' };
  if (next === now) return { ok: false, message: 'That changes nothing.' };
  busy = true;
  try {
    const p = plan([{ url: URL_, before: now, after: next }], new Map([[URL_, next]]), fresh);
    if (!p.ok) { const why = p.why.replace(`${URL_}: `, ''), message = /does not parse/.test(why) ? `That is not JavaScript: ${why.replace(/.*does not parse: /, '').replace(/ ?\((\d+):\d+\)/, ' in line $1')}` : `This one only counts when the game starts again. In your own game that is F9; the game on this page has no restart.`; say(message, true); return { ok: false, message } }
    const kept = running.state();
    const going = window.__wingman.put(p.steps, 700);
    let broke = null;
    try { running.step() } catch (e) { broke = e }
    const r = await going;
    if (r.missed.length) { const why = r.missed.join('; ').replaceAll(`${URL_}: `, ''), message = /module specifier/.test(why) ? 'The code of this small game cannot import anything. In your own game it can.' : why; say(message, true); return { ok: false, message } }
    undo.push(now); names.push(name); fresh = p.fresh; show(now, next); now = next;
    if (broke) { busy = false; out = [name]; fell = performance.now(); await back(); const message = `The game failed with it (${broke.message}), so it came out again.`; say(message, true); return { ok: false, message } }
    const own = r.later.filter(l => l.includes('has changed it since')).map(l => l.split(' ')[1]);
    if (own.length) { const message = `It is in the code, but the game has given ${own.join(', ')} another value since the start and keeps that one. It shows when the game starts again.`; say(message); $('back').disabled = false; mark(); return { ok: true, message } }
    const message = `${name}: it is in, and the score of ${kept.score} went on.`;
    say(message); $('back').disabled = false; mark(); running.step();
    return { ok: true, message, notCalledYet: r.later };
  } catch (e) { const message = /module specifier/.test(e.message) ? 'The code of this small game cannot import anything. In your own game it can.' : e.message; say(message, true); return { ok: false, message } } finally { busy = false; mark() }
}
export async function back() {
  if (!undo.length) return { ok: false, message: 'There is nothing to take back.' };
  const r = await put(undo.at(-1), 'Taken back');
  if (r.ok) { undo.splice(-2); names.splice(-2); $('back').disabled = !undo.length }
  return r;
}
export const code = () => now;
export const state = () => ({ ...running.state(), changes: undo.length });
export function edited(find, replace) {
  const n = now.split(find).length - 1;
  if (!find || n !== 1) return { error: n ? `"find" is in the code ${n} times. Take more of the line so that it fits once.` : '"find" is not in the code. Read it first with read_game_code.' };
  return { text: now.replace(find, () => replace) };
}
const has = w => w.edits.every(([, b]) => now.includes(b));
let editing = false, from = '', draft = null, mine = null; // from: the code when the editor was opened
function mark() { for (const b of document.querySelectorAll('[data-wish]')) { const w = WISHES.find(w => w.id === b.dataset.wish); b.disabled = editing || has(w) || !w.edits.every(([a]) => now.includes(a)) } }

for (const b of document.querySelectorAll('[data-wish]')) b.addEventListener('click', async () => { const w = WISHES.find(w => w.id === b.dataset.wish), mine = document.activeElement === b; b.disabled = true; if (busy) say(`Next: ${w.text}`); while (busy) await tick(); if (has(w)) return; if (innerWidth < 1100) $('game').scrollIntoView({ block: 'nearest', behavior: still.matches ? 'auto' : 'smooth' }); await put(w.edits.reduce((t, [a, c]) => t.replace(a, () => c), now), w.text); if (mine && document.activeElement === document.body) (b.disabled ? $('back') : b).focus({ preventScroll: true }) });
$('back').addEventListener('click', async () => { if (editing) return edit(false); while (busy) await tick(); await back(); if ($('back').disabled) $('edit').focus({ preventScroll: true }) });
/** Opens or closes the editor. The other changes wait as long as it is open. */
function edit(open) {
  editing = open; $('pen').disabled = open;
  if (open && drawing) close();
  $('area').hidden = !open; $('code').hidden = open;
  $('edit').textContent = open ? 'Put it into the game' : 'Edit the code yourself';
  $('back').textContent = open ? 'Leave it' : 'Take back';
  $('back').disabled = !open && !undo.length; mark();
  if (open) $('source').open = true;
  if (open) { from = now; $('area').value = draft ?? now; draft = null; $('area').focus() } else $('edit').focus({ preventScroll: true });
}
$('edit').addEventListener('click', async () => {
  if (!editing) { while (busy) await tick(); return edit(true) }
  while (busy) await tick();
  const next = $('area').value.replaceAll('\r\n', '\n');
  if (from !== now) { from = now; say('The game was changed while you wrote. Press once more to put your code in place of it.', true); return }
  if (next === now || (await put(next)).ok) { mine = next; return edit(false) }
  $('area').focus(); // with a mistake in it, it stays open, at the line of the mistake
  const n = +(/^That is not JavaScript.* in line (\d+)/.exec($('said').textContent)?.[1] ?? 0), lines = next.split('\n');
  if (n && n <= lines.length) { const at = lines.slice(0, n - 1).join('\n').length + (n > 1); $('area').setSelectionRange(at, at + lines[n - 1].length); $('area').scrollTop = Math.max(0, (n - 3) * parseFloat(getComputedStyle($('area')).lineHeight)) }
});

const blob = URL.createObjectURL(new Blob([serve(URL_, source)], { type: 'text/javascript' }));
running = await import(blob);
show(source, source);
const still = matchMedia('(prefers-reduced-motion: reduce)');
let playing = !still.matches, seen = true;
$('pause').textContent = playing ? 'Pause' : 'Play';
$('pause').addEventListener('click', () => { playing = !playing; $('pause').textContent = playing ? 'Pause' : 'Play' });
const watch = new IntersectionObserver(([e]) => { seen = e.isIntersecting });
watch.observe($('game'));
let last = 0, fell = -1e4, out = []; // when it last failed, and what came out for it
(function frame(t) { requestAnimationFrame(frame); if (t - last < 15) return; last = t; if (playing && !drawing && seen && !document.hidden) try { running.step() } catch (e) { if (undo.length && !busy) { const name = names.at(-1); if (t - fell > 1500) out = []; fell = t; back().then(() => { out.push(name); if (name === 'Your change' && mine) { draft = mine; mine = null } say(`The game failed (${e.message}). Out again: ${out.join(', and ')}.${draft ? ' Open the editor and your code is still there.' : ''}`, true) }) } } })(0);
running.step();
document.querySelectorAll('#wishes button, #edit').forEach(b => { b.disabled = false });
$('back').disabled = true;
document.documentElement.dataset.live = '1';

// ---- drawing on the game ----
const added = m => { const n = sheet.marks.length; Sheet.prototype.add.call(sheet, m); if ((sheet.cross || m.tool === 'text' && after === 'sheet') && sheet.marks.length > n) say(`${m.tool === 'pen' ? 'Line' : m.tool[0].toUpperCase() + m.tool.slice(1)} added. Tab goes to your wish.`) };
let drawing = false, asked = null, after = 'words', unsent = null; // unsent: what was drawn and written when the drawing was left without Send
const sheet = new Sheet($('sheet'), (x, y, done) => {
  if (asked) written(true); // a click elsewhere keeps the words before
  const box = $('sheet').getBoundingClientRect(), i = $('mark');
  after = document.activeElement === $('sheet') && sheet.cross ? 'sheet' : 'words';
  asked = done; i.hidden = false; i.value = '';
  i.style.left = `${Math.min(x - box.left, box.width - 150)}px`; i.style.top = `${y - box.top - 22}px`;
  setTimeout(() => i.focus());
});
sheet.add = added;
const written = keep => { const done = asked, text = $('mark').value; asked = null; $('mark').hidden = true; if (keep) done?.(text) };
$('mark').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); written(true); $(after).focus() } else if (e.key === 'Escape') { e.stopPropagation(); written(false); $(after).focus() } });
$('mark').addEventListener('blur', () => asked && written(true));

function open(byKey) {
  if (drawing || editing) return;
  drawing = true;
  const still = document.createElement('canvas');
  still.width = $('game').clientWidth < 600 ? 640 : 1280; still.height = still.width * 5 / 8; // on a phone words in a big picture would be tiny
  still.getContext('2d').drawImage($('game'), 0, 0, still.width, still.height);
  $('hint').hidden = true;
  for (const id of ['sheet', 'tools', 'line']) $(id).hidden = false;
  document.querySelector('.under').hidden = true;
  sheet.show(still); $('words').value = unsent?.words ?? '';
  if (unsent) { sheet.marks = unsent.marks.map(m => ({ ...m, points: m.points.map(([x, y]) => [x * still.width / unsent.width, y * still.width / unsent.width]) })); sheet.paint(); unsent = null } $('words').placeholder = 'A boss here';
  document.querySelector('.screen').scrollIntoView({ block: 'nearest' }); // with Send in view
  if ($('said').classList.contains('bad') || /^Not sent/.test($('said').textContent)) say('');
  if (byKey) say('The arrow keys move the cross, Space starts a mark and ends it, Tab goes to your wish.')
  if (byKey) $('sheet').focus({ preventScroll: true });
  else if (matchMedia('(pointer: fine)').matches) $('words').focus({ preventScroll: true }); // on a phone the keyboard would cover the game
}
function close(sent) {
  if (!drawing) return;
  if (asked) written(false);
  if (!sent && (sheet.marks.length || $('words').value.trim())) { unsent = { marks: sheet.marks, words: $('words').value, width: sheet.base.width }; say('Not sent. Open the drawing again and it is still there.'); $('said').scrollIntoView({ block: 'nearest' }) }
  if (/^Draw something/.test($('said').textContent)) say('');
  drawing = false;
  for (const id of ['sheet', 'tools', 'line']) $(id).hidden = true;
  document.querySelector('.under').hidden = false;
  $('pen').focus({ preventScroll: true });
}
const press = (all, one) => all.forEach(b => b.setAttribute('aria-pressed', b === one));
const tools = [...document.querySelectorAll('[data-tool]')], colours = [...document.querySelectorAll('[data-colour]')];
for (const b of tools) b.addEventListener('click', () => { sheet.tool = b.dataset.tool; press(tools, b) });
for (const b of colours) b.addEventListener('click', () => { sheet.colour = COLOURS[b.dataset.colour]; press(colours, b) });
$('unmark').addEventListener('click', () => sheet.undo());
for (const [id, kind] of [['sheet', 'pointerup'], ['words', 'input']]) $(id).addEventListener(kind, () => { if (/^Draw something/.test($('said').textContent)) { say(''); $('words').placeholder = 'A boss here' } });
$('pen').addEventListener('click', e => open(!e.detail)); // no detail: pressed with a key
$('hint').addEventListener('click', e => open(!e.detail)); $('hint').hidden = false;
$('cancel').addEventListener('click', () => close());
let told = null;
/** What the player has drawn and written last, for an agent that reads this page. */
export const note = () => told ?? { note: null, message: 'The player has sent nothing yet. They press "Draw on it" under the game, draw, write a wish and press Send.' };
/** There is no agent on this page, so what comes is always the same boss, in the place that was drawn. */
let bosses = 0;
async function boss(marks) {
  while (busy) await tick();
  // where: the last circle, or the tip of the last arrow, or all marks together
  const ring = marks.findLast(m => m.tool === 'circle'), arrow = marks.findLast(m => m.tool === 'arrow');
  const at = ring ? ring.points : arrow ? [arrow.points.at(-1)] : marks.flatMap(m => m.points), xs = at.map(p => p[0]), ys = at.map(p => p[1]), mid = (a, or) => a.length ? (Math.min(...a) + Math.max(...a)) / 2 : or, wide = a => a.length ? Math.max(...a) - Math.min(...a) : 0;
  const r = Math.round(Math.max(26, Math.min(80, Math.max(wide(xs), wide(ys)) / 2))), x = Math.round(Math.max(r, Math.min(640 - r, mid(xs, 320)))), y = Math.round(Math.max(r + 10, Math.min(345 - r, mid(ys, 230))));
  const line = `const BOSS = { name: 'boss ${++bosses}', x: ${x}, y: ${y}, r: ${r}, lives: 8 };`;
  let next = now.replace(/const BOSS = .*;/, line);
  if (next === now) next = BOSS.reduce((t, [a, c]) => t.replace(a, () => c.replace('BOSS_LINE', line)), now);
  const ok = next.includes(line) && (await put(next, marks.length ? 'A boss where you drew' : 'A boss')).ok;
  $('note-why').textContent = ok ? `No agent is on this page, so ${marks.length ? 'a ready-made boss comes to the place you drew' : 'you get a ready-made boss whatever you write'}. In your own game your agent builds what you asked for.` : 'No agent is on this page. In your own game your agent builds what you asked for.';
}
const BOSS = [
  ["const COLOURS", "BOSS_LINE\nconst hits = {};\nconst COLOURS"],
  ["  [...balls].forEach(moveBall);\n", "  [...balls].forEach(moveBall);\n  balls.forEach(hitBoss);\n"],
  ["  balls.forEach(drawBall);\n", "  drawBoss();\n  balls.forEach(drawBall);\n"],
  ["function movePaddle() {", `const livesOf = boss => boss.lives - (hits[boss.name] ?? 0);

function hitBoss(ball) {
  const x = ball.x - BOSS.x, y = ball.y - BOSS.y, far = Math.hypot(x, y) || 1;
  if (livesOf(BOSS) < 1 || far > BOSS.r + BALL) return;
  hits[BOSS.name] = (hits[BOSS.name] ?? 0) + 1; score += 50;
  const a = Math.atan2(y, x) + (Math.random() - 0.5) * 0.6;
  ball.vx = Math.cos(a); ball.vy = Math.sin(a) || 0.3;
  if (Math.abs(ball.vy) < 0.3) ball.vy = ball.vy < 0 ? -0.3 : 0.3;
  ball.x = BOSS.x + x / far * (BOSS.r + BALL + 1); ball.y = BOSS.y + y / far * (BOSS.r + BALL + 1);
}

function drawBoss() {
  const { x, y, r } = BOSS, lives = livesOf(BOSS);
  if (lives < 1) return;
  const shape = (colour, ...points) => { g.fillStyle = colour; g.beginPath(); points.forEach(([a, b]) => g.lineTo(x + a * r, y + b * r)); g.fill() };
  shape('#ffc81f', [-0.85, -0.4], [-1, -1.3], [-0.3, -0.9]); shape('#ffc81f', [0.85, -0.4], [1, -1.3], [0.3, -0.9]);
  g.fillStyle = '#e23c17'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  shape('#ffffff', [-0.65, -0.35], [-0.1, -0.05], [-0.55, 0.15]); shape('#ffffff', [0.65, -0.35], [0.1, -0.05], [0.55, 0.15]);
  shape('#17130a', [-0.55, 0.35], [0.55, 0.35], [0.4, 0.65], [-0.4, 0.65]);
  shape('#ffffff', [-0.4, 0.35], [-0.2, 0.35], [-0.3, 0.55]); shape('#ffffff', [0.4, 0.35], [0.2, 0.35], [0.3, 0.55]);
  g.fillStyle = '#17130a'; g.fillRect(x - r, y + r + 6, r * 2, 6);
  g.fillStyle = '#ffffff'; g.fillRect(x - r, y + r + 6, r * 2 * lives / BOSS.lives, 6);
}

function movePaddle() {`],
];
$('line').addEventListener('submit', e => {
  e.preventDefault();
  if (asked) written(true);
  const k = 640 / sheet.base.width, drawn = sheet.marks.map(m => ({ ...m, points: m.points.map(p => p.map(v => v * k)) })); // in the game's own measure
  const words = $('words').value.trim(), marks = drawn.map(m => ({ tool: m.tool, colour: Object.keys(COLOURS).find(c => COLOURS[c] === m.colour), ...m.text && { text: m.text }, from: m.points[0].map(Math.round), to: m.points.at(-1).map(Math.round) }));
  if (!words && !marks.length) { $('words').placeholder = 'Draw or write first'; say('Draw something or write a wish first.'); $('words').focus(); return }
  sheet.cross = null; sheet.paint();
  const state = running.state();
  told = { note: words, marks, state, picture: [640, 400] };
  $('note-pic').src = $('sheet').toDataURL('image/jpeg', 0.9);
  $('note-text').textContent = `note 1, task 1: ${words ? `"${words}"` : '(no words)'}\n[picture with ${marks.length} mark${marks.length === 1 ? '' : 's'}]\nstate: ${JSON.stringify(state)}`;
  $('note').hidden = false;
  close(true);
  boss(drawn).then(() => { $('see').hidden = false });
  $('game').scrollIntoView({ block: 'nearest', behavior: still.matches ? 'auto' : 'smooth' }); // the boss first
});
let near = false;
new IntersectionObserver(([e]) => { near = e.isIntersecting }, { threshold: 0.5 }).observe($('game'));
addEventListener('keydown', e => {
  if (e.code === 'F2' && near) { e.preventDefault(); open() } else if (e.code === 'Escape' && drawing) close();
  else if (drawing && (e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !$('words').value) { e.preventDefault(); sheet.undo() }
});
$('pen').disabled = editing;
$('area').addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); if ($('area').value === from) edit(false); else $('edit').focus() } }); // what was typed is kept
