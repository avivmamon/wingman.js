// Around the game of the page "Try it": the keys to click, the wishes that type themselves, and the lines that changed.
const frame = document.getElementById('session'), sleep = ms => new Promise(r => setTimeout(r, ms)), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const inside = () => frame.contentWindow, find = id => inside().document.getElementById(id);
const key = code => { const w = inside(); w.focus(); w.dispatchEvent(new w.KeyboardEvent('keydown', { code, key: code, bubbles: true, cancelable: true })) };
const until = async (test, ms = 5000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) { try { if (test()) return true } catch { /* it still loads */ } } return false };
for (const b of document.querySelectorAll('[data-key]')) b.addEventListener('click', () => key(b.dataset.key));
addEventListener('keydown', e => { if (/^F([12346789]|10)$/.test(e.code) && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); if (!e.repeat) key(e.code) } });

// on a small screen the interface is shown smaller, as a whole: it is made for the window of a computer
const box = frame.parentElement, LEAST = 620;
const fit = () => { const k = Math.min(1, box.clientWidth / LEAST); frame.style.width = `${100 / k}%`; frame.style.height = `${100 / k}%`; frame.style.transform = k < 1 ? `scale(${k})` : '' };
new ResizeObserver(fit).observe(box); fit();

let busy = false;
async function type(text) {
  const words = find('words');
  words.focus();
  for (let i = 1; i <= text.length; i++) { words.value = text.slice(0, i); if (!calm) await sleep(28) }
  await sleep(350); find('send').click();
}
async function circle() {
  const w = inside(), c = find('canvas'), r = c.getBoundingClientRect(), [x0, y0, x1, y1] = [r.width * 0.56, r.height * 0.14, r.width * 0.78, r.height * 0.46];
  c.setPointerCapture = () => { }; // this finger is not a real one
  w.document.querySelector('#tools [data-tool="circle"]').click();
  const at = (kind, x, y) => c.dispatchEvent(new w.PointerEvent(kind, { pointerId: 77, button: 0, clientX: r.left + x, clientY: r.top + y, bubbles: true, cancelable: true }));
  at('pointerdown', x0, y0);
  for (let i = 1; i <= 24; i++) { at('pointermove', x0 + (x1 - x0) * i / 24, y0 + (y1 - y0) * i / 24); if (!calm) await sleep(22) }
  at('pointerup', x1, y1); delete c.setPointerCapture;
  await sleep(250);
}
for (const b of document.querySelectorAll('#ideas button')) b.addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  try {
    if (!await until(() => find('hud') && !find('hud').hidden || !find('line').hidden || !find('panel').hidden, 8000)) return;
    if (!find('line').hidden) find('cancel').click();
    if (!find('panel').hidden) find('close').click();
    if (box.getBoundingClientRect().top < 0 || box.getBoundingClientRect().bottom > innerHeight) box.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
    key(b.dataset.draw ? 'F2' : 'F1');
    if (!await until(() => !find('line').hidden && !find('send').disabled)) return;
    await sleep(200);
    if (b.dataset.draw) await circle();
    await type(b.dataset.draw ?? b.dataset.say);
  } finally { busy = false }
});

addEventListener('wingman-try', e => {
  const { what, lines } = e.detail, out = document.getElementById('diff-lines'), near = new Set();
  lines.forEach(([k], i) => { if (k !== ' ') for (let j = i - 1; j <= i + 1; j++) near.add(j) });
  out.replaceChildren();
  let last = -1;
  lines.forEach(([k, text], i) => {
    if (!near.has(i)) return;
    if (last >= 0 && i > last + 1) out.append('\u22ef\n');
    const s = document.createElement('span'); s.className = k === '+' ? 'plus' : k === '-' ? 'minus' : ''; s.textContent = `${k} ${text}\n`; out.append(s); last = i;
  });
  document.getElementById('diff-what').textContent = `game.js, for: ${what}`;
  document.getElementById('diff').hidden = false;
});
