// The small things of the first page: copy buttons, films that play only while they are seen, the agent's command.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
for (const b of document.querySelectorAll('[data-copy]')) b.ariaLive = 'polite', b.addEventListener('click', async () => {
  const from = document.getElementById(b.dataset.copy);
  try { await navigator.clipboard.writeText(from.textContent); b.textContent = 'Copied' } catch { getSelection().selectAllChildren(from) }
  setTimeout(() => { b.textContent = 'Copy' }, 1600);
});
for (const v of document.querySelectorAll('video[data-loop]')) {
  let wanted = !calm.matches;
  v.controls = false;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'hold';
  const show = () => { b.textContent = v.paused ? '\u25b6\ufe0e' : '\u275a\u275a'; b.setAttribute('aria-label', v.paused ? 'Play the film' : 'Pause the film') };
  v.addEventListener('play', show); v.addEventListener('pause', show); show();
  b.addEventListener('click', () => { wanted = v.paused; wanted ? v.play() : v.pause() });
  const box = document.createElement('div'); box.className = 'loop'; v.before(box); box.append(v, b);
  new IntersectionObserver(([e]) => { if (e.isIntersecting && wanted) v.play().catch(() => {}); else v.pause() }, { threshold: 0.25 }).observe(v);
}
// the pictures of the films come when they are near, and the bar of the browser only after the first click
const near = new IntersectionObserver(all => { for (const e of all) if (e.isIntersecting) { e.target.poster = e.target.dataset.poster; near.unobserve(e.target) } }, { rootMargin: '700px' });
for (const v of document.querySelectorAll('[data-poster]')) near.observe(v);
for (const v of document.querySelectorAll('[data-start]')) {
  const box = document.createElement('div'), b = document.createElement('button');
  box.className = 'film'; b.type = 'button'; b.textContent = v.dataset.start;
  v.controls = false; v.before(box); box.append(v);
  if (v.closest('.grid')) { box.classList.add('halves'); v.closest('article').append(b) } else box.after(b);
  b.addEventListener('click', () => { v.controls = true; box.classList.add('on'); v.play(); v.focus(); b.remove(); v.scrollIntoView({ block: 'nearest' }) });
}
for (const b of document.querySelectorAll('[data-film]')) { b.hidden = false; document.getElementById(b.dataset.film).hidden = true }
for (const b of document.querySelectorAll('[data-film]')) b.addEventListener('click', () => { const box = document.getElementById(b.dataset.film), v = box.querySelector('video') ?? box; box.hidden = false; v.scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' }); v.play() });
const line = document.getElementById('cmd2'), adds = 'It adds Wingman to the settings of that agent for this folder', ADDS = { claude: `${adds}, and a skill file.`, cursor: `${adds}, and a skill file.`, vscode: `${adds}.`, gemini: `${adds}.`, codex: 'For Codex it prints one line that you run yourself.' };
for (const r of document.querySelectorAll('[name=agent]')) r.addEventListener('change', () => { line.textContent = line.textContent.replace(/\S+$/, r.value); document.getElementById('adds').textContent = ADDS[r.value] });
// the game and its engine come when somebody is on the way to them
new IntersectionObserver((all, me) => { if (all.some(e => e.isIntersecting)) { me.disconnect(); import(new URL('./live.js', import.meta.url)) } }, { rootMargin: '1200px' }).observe(document.getElementById('try'));
