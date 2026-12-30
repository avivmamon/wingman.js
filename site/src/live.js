// The game on this page runs on the engine of wingman.js itself: its code is changed while it plays.
import { plan, serve } from './hot.js';

const URL_ = '/game.js', $ = id => document.getElementById(id);
const source = await (await fetch(new URL('./game.js', import.meta.url))).text();
let now = source, fresh = new Map(), running, busy = false;
const undo = [];

// each wish is what an agent would write: find this, put that in its place
export const WISHES = [
  { id: 'big', text: 'The ball is much bigger', edits: [['const BALL = 9;', 'const BALL = 26;']] },
  { id: 'sparks', text: 'Bricks burst into sparks', edits: [['  score += 10;\n}', "  score += 10;\n  burst(brick);\n}\n\nfunction burst(brick) {\n  for (let i = 0; i < 24; i++)\n    sparks.push({ x: brick.x + Math.random() * brick.w, y: brick.y, vx: Math.random() * 8 - 4, vy: Math.random() * -5, life: 1, colour: COLOURS[brick.row] });\n}"]] },
  { id: 'balls', text: 'Every tenth brick gives a new ball', edits: [['  bricks.splice(bricks.indexOf(brick), 1);\n', '  bricks.splice(bricks.indexOf(brick), 1);\n  if (score % 100 === 0) newBall(brick.x, brick.y + 40);\n']] },
  { id: 'red', text: 'A red evening', edits: [["const SKY = '#0b5d66';", "const SKY = '#7d1d2b';"]] },
];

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
    if (!p.ok) { const why = p.why.replace(`${URL_}: `, ''), message = /does not parse/.test(why) ? `That is not JavaScript: ${why.replace(/.*does not parse: /, '')}` : `This one needs the game to start again: ${why}`; say(message, true); return { ok: false, message } }
    const kept = running.state(), at = performance.now();
    const going = window.__wingman.put(p.steps, 700), took = performance.now() - at;
    let broke = null;
    try { running.step() } catch (e) { broke = e }
    const r = await going;
    if (r.missed.length) { const message = r.missed.join('; '); say(message, true); return { ok: false, message } }
    undo.push(now); fresh = p.fresh; show(now, next); now = next;
    if (broke) { busy = false; await back(); const message = `The game failed with it (${broke.message}), so it came out again.`; say(message, true); return { ok: false, message } }
    const message = `${name}: in after ${took < 1 ? 'less than 1' : Math.round(took)} ms. The score was ${kept.score} and went on.`;
    say(message); $('back').disabled = false; mark();
    return { ok: true, message, notCalledYet: r.later };
  } catch (e) { say(e.message, true); return { ok: false, message: e.message } } finally { busy = false }
}
export async function back() {
  if (!undo.length) return { ok: false, message: 'There is nothing to take back.' };
  const r = await put(undo.at(-1), 'Taken back');
  if (r.ok) { undo.splice(-2); $('back').disabled = !undo.length }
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
function mark() { for (const b of document.querySelectorAll('[data-wish]')) { const w = WISHES.find(w => w.id === b.dataset.wish); b.disabled = has(w) || !w.edits.every(([a]) => now.includes(a)) } }

for (const b of document.querySelectorAll('[data-wish]')) b.addEventListener('click', () => { const w = WISHES.find(w => w.id === b.dataset.wish); put(w.edits.reduce((t, [a, c]) => t.replace(a, () => c), now), w.text) });
$('back').addEventListener('click', back);
$('copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('cmd').textContent); $('copy').textContent = 'Copied' } catch { getSelection().selectAllChildren($('cmd')) } setTimeout(() => { $('copy').textContent = 'Copy' }, 1600) });
$('edit').addEventListener('click', () => {
  const area = $('area'), open = area.hidden;
  area.hidden = !open; $('code').hidden = open; $('edit').textContent = open ? 'Put it into the game' : 'Edit the code yourself';
  if (open) { area.value = now; area.focus(); return }
  if (area.value.replaceAll('\r\n', '\n') !== now) put(area.value.replaceAll('\r\n', '\n'));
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
let last = 0;
(function frame(t) { requestAnimationFrame(frame); if (t - last < 15) return; last = t; if (playing && seen && !document.hidden) try { running.step() } catch (e) { if (undo.length && !busy) back().then(() => say(`The game failed with it (${e.message}), so it came out again.`, true)) } })(0);
running.step();
document.querySelectorAll('#wishes button, #edit').forEach(b => { b.disabled = false });
$('back').disabled = true;
document.documentElement.dataset.live = '1';
