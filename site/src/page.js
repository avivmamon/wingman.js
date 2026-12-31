// The small things of the first page: copy buttons, films that play only while they are seen, the agent's command.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
for (const b of document.querySelectorAll('[data-copy]')) b.addEventListener('click', async () => {
  const from = document.getElementById(b.dataset.copy);
  try { await navigator.clipboard.writeText(from.textContent); b.textContent = 'Copied' } catch { getSelection().selectAllChildren(from) }
  setTimeout(() => { b.textContent = 'Copy' }, 1600);
});
for (const v of document.querySelectorAll('video[data-loop]')) {
  let wanted = !calm.matches;
  v.controls = false;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'hold';
  const show = () => { b.textContent = v.paused ? 'Play' : 'Pause' };
  v.addEventListener('play', show); v.addEventListener('pause', show); show();
  b.addEventListener('click', () => { wanted = v.paused; wanted ? v.play() : v.pause() });
  v.after(b);
  new IntersectionObserver(([e]) => { if (e.isIntersecting && wanted) v.play().catch(() => {}); else v.pause() }, { threshold: 0.25 }).observe(v);
}
// the pictures of the films come when they are near, and the bar of the browser only after the first click
const near = new IntersectionObserver(all => { for (const e of all) if (e.isIntersecting) { e.target.poster = e.target.dataset.poster; near.unobserve(e.target) } }, { rootMargin: '700px' });
for (const v of document.querySelectorAll('[data-poster]')) near.observe(v);
for (const v of document.querySelectorAll('[data-start]')) {
  const box = document.createElement('div'), b = document.createElement('button');
  box.className = 'film'; b.type = 'button'; b.textContent = v.dataset.start;
  v.controls = false; v.before(box); box.append(v);
  if (v.closest('.grid')) { box.classList.add('halves'); v.closest('article').append(b) } else box.append(b);
  b.addEventListener('click', () => { v.controls = true; box.classList.add('on'); v.play(); v.focus(); b.remove(); v.scrollIntoView({ block: 'nearest' }) });
}
// what happens in the big film, in words of the page. The third is a minute of waiting, shown in two seconds
const CUES = [[0, 'A minute ago this player had no wings'], [3.2, 'Press F2 and the game stands still'], [8.4, '“Give him big golden wings like these, and they flap”'], [10.6, 'Your agent at work, 30 times faster than it was'], [12.6, 'In the game, after one restart']], hero = document.getElementById('hero');
const words = () => {
  const t = hero.currentTime, cue = CUES.findLast(c => t >= c[0])[1], clock = t < 10.6 ? '' : `${Math.min(60, Math.round((t - 10.6) * 30))} s`;
  if (document.getElementById('cue').textContent !== cue) document.getElementById('cue').textContent = cue;
  if (document.getElementById('clock').textContent !== clock) document.getElementById('clock').textContent = clock;
  if (!hero.paused) requestAnimationFrame(words);
};
hero.addEventListener('play', words);
for (const b of document.querySelectorAll('[data-film]')) { b.hidden = false; document.getElementById(b.dataset.film).hidden = true }
for (const b of document.querySelectorAll('[data-film]')) b.addEventListener('click', () => { const v = document.getElementById(b.dataset.film); v.hidden = false; v.scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' }); v.play() });
const line = document.getElementById('cmd2'), adds = 'It adds Wingman to the settings of that agent for this folder', ADDS = { claude: `${adds}, and a skill file.`, cursor: `${adds}, and a skill file.`, vscode: `${adds}.`, gemini: `${adds}.`, codex: 'For Codex it prints one line that you run yourself.' };
for (const r of document.querySelectorAll('[name=agent]')) r.addEventListener('change', () => { line.textContent = line.textContent.replace(/\S+$/, r.value); document.getElementById('adds').textContent = ADDS[r.value] });
// the game and its engine come when somebody is on the way to them
new IntersectionObserver((all, me) => { if (all.some(e => e.isIntersecting)) { me.disconnect(); import(new URL('./live.js', import.meta.url)) } }, { rootMargin: '1200px' }).observe(document.getElementById('try'));
