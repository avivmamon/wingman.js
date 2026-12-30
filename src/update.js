// From "ready" to the running game. What the page runs is known: it is what the dev server gave out when the page loaded, and
// each change since. So a change is the difference between that and what the dev server gives out now, whatever made it.
import { git, oneLine } from './board.js';
import { plan } from './hot.js';
import { bare, split } from './html.js';

const sleep = ms => new Promise(r => setTimeout(r, ms)), clean = url => url.replace(/[?#].*/, '');

export function makeUpdates(wingman, seats, game) {
  const { board } = wingman, names = Object.keys(seats);
  const pages = {}; // seat -> { files: address -> { url, text }, fresh }
  let current = names[0], busy = false, next = null;
  const queued = new Set();
  const set = u => { Object.assign(board.update, u); wingman.change() };
  const mark = (ids, status) => { for (const id of ids) { const t = wingman.task(id); if (t && t.status !== status) wingman.step(t, { status }) } };
  const fail = error => { set({ state: 'failed', error: String(error).slice(0, 600) }); wingman.emit(`update failed: ${board.update.error}`) };

  /** What the dev server gives out now for all that the page has. */
  async function now(page) {
    const out = new Map();
    await Promise.all([...page.files].map(async ([path, { url, css, html }]) => out.set(path, await game.read(url, css ? 'text/css,*/*' : html ? 'text/html' : undefined))));
    return out;
  }

  /** The way back, for a change that makes the game fail. */
  function back(scripts, all, fresh, classic) {
    const p = plan(scripts.map(c => ({ url: c.url, before: c.after, after: c.before, classic: c.classic })), all, fresh, classic);
    return p.ok ? p.steps.filter(s => !s.look) : [];
  }

  let anew = false; // the agent wants the game started again for this one
  async function prepare() {
    if (busy || !queued.size || board.update.state === 'taking') return;
    busy = true;
    const tasks = [...new Set([...board.update.tasks, ...queued])];
    queued.clear();
    try {
      const page = pages[current];
      if (!page) throw new Error('the game is not open');
      set({ state: 'building', kind: null, tasks, error: null });
      // the dev server sees a changed file a moment after it is written
      let texts, changed = [];
      for (let i = 0; i < 6 && !changed.length; i++) {
        await sleep(i ? 300 : 120);
        texts = await now(page);
        changed = [...page.files].filter(([path, f]) => texts.get(path) !== f.text).map(([path, f]) => ({ url: path, before: f.text, after: texts.get(path), css: f.css, classic: f.classic, html: f.html }));
      }
      if (!changed.length) {
        mark(tasks, 'in');
        set({ state: 'none', kind: null, tasks: [] });
        return wingman.emit(`tasks ${tasks.join(' ')}: nothing that the running page uses has changed since the last update. If that one does not show, it changed something that runs only at the start: use restart`);
      }
      const code = f => !f.css && !f.html, scripts = changed.filter(code), all = new Map([...texts].filter(([p]) => code(page.files.get(p)))), classic = new Set([...page.files].filter(([, f]) => f.classic).map(([p]) => p));
      const written = changed.find(c => c.html && bare(c.before) !== bare(c.after));
      const p = anew ? { ok: false, why: 'the agent says so' } : written ? { ok: false, why: `what stands in the page ${written.url} has changed` } : plan(scripts, all, page.fresh, classic);
      anew = false;
      const styles = changed.filter(c => c.css).map(c => ({ url: c.url, css: c.after }));
      for (const c of changed.filter(c => c.html)) { const old = split(c.before).styles; split(c.after).styles.forEach((css, i) => { if (css !== old[i]) styles.push({ url: `#style${i}`, css }) }) }
      next = p.ok ? { kind: 'hot', styles, steps: p.steps, undo: back(scripts, all, p.fresh, classic), texts: new Map(changed.map(c => [c.url, c.after])), fresh: p.fresh, made: p.made } : { kind: 'page' };
      mark(tasks, 'ready');
      set({ state: 'ready', kind: next.kind, why: p.why ?? '', tasks, error: null, to: git('rev-parse', 'HEAD')?.trim() ?? '' });
      wingman.emit(`update ready: ${next.kind}, tasks ${tasks.join(' ')}${p.why ? `. It starts the game again, because ${p.why}` : ''}`);
    } catch (e) {
      board.update.tasks = tasks;
      fail(e.message);
    } finally {
      busy = false;
      if (queued.size) prepare();
    }
  }

  return {
    seat: host => names.find(n => seats[n] === 'http://' + host) || current,
    /** A page begins to load in this seat. */
    loaded(seat) { pages[seat] = { files: new Map(), fresh: new Map() }; if (board.update.state !== 'taking') current = seat },
    served(seat, url, text, { classic = false, html = false } = {}) {
      const page = pages[seat], path = (html ? 'page ' : '') + clean(url);
      if (page && !page.files.has(path)) page.files.set(path, { url, text, classic, html, css: /\.(css|scss|sass|less|styl)$/.test(path) && !/^\s*import /.test(text) });
    },
    ready(tasks, restart) { anew ||= restart === true; for (const id of tasks) queued.add(id); mark(tasks, 'checking'); wingman.change(); prepare() },
    /** The player does not want this one: what holds it is not offered any more. */
    drop(id) {
      queued.delete(id);
      if (board.update.state !== 'ready' || !board.update.tasks.includes(id)) return;
      const rest = board.update.tasks.filter(t => t !== id);
      next = null;
      set({ state: 'none', kind: null, tasks: [], error: null });
      mark(rest, 'checking');
      if (rest.length) wingman.emit(`tasks ${rest.join(' ')} were ready together with it: say ready again when it is out`);
    },
    /** Wingman's page was loaded anew: the game with it, so all that was ready is in. */
    reloaded() { if (board.update.state !== 'none') { mark(board.update.tasks, 'in'); next = null; Object.assign(board.update, { state: 'none', kind: null, tasks: [], error: null }) } },
    take() {
      if (board.update.state !== 'ready' || !next) return null;
      set({ state: 'taking' });
      if (next.kind === 'hot') return { kind: 'hot', patches: { steps: next.steps, styles: next.styles, undo: next.undo } };
      return { kind: 'page', seat: seats[names.find(n => n !== current)], url: game.path };
    },
    taken(ok, error, { hot, broke, whole, later = [], partly = [] } = {}) {
      const u = board.update;
      if (u.state !== 'taking') return;
      if (ok) {
        if (next.kind === 'page') current = names.find(n => n !== current);
        else {
          const page = pages[current];
          for (const [path, text] of next.texts) page.files.get(path).text = text;
          page.fresh = next.fresh;
        }
        board.commit = u.to;
        const once = (next.made ?? []).filter(m => Array.isArray(later) && later.includes(m.id)), rest = Array.isArray(later) ? later.filter(l => !once.some(m => m.id === l)) : [];
        const show = (once.length ? `; the player does not see all of it: ${once.map(m => `${m.id} has not run again (${m.why})`).join(', ')}. If it runs only at the start, change the thing that exists from a function that runs again, or call the update once more with restart` : '')
          + (rest.length ? `; not called yet, so it shows when it is: ${rest.join(', ')}` : '');
        const half = Array.isArray(partly) && partly.length ? `; careful, the new value is not read again by ${partly.join(', ')}` : '';
        mark(u.tasks, 'in');
        const tasks = u.tasks.join(' ');
        set({ state: 'none', kind: null, tasks: [], error: null, why: '' });
        wingman.emit(`update taken: tasks ${tasks}, ${next.kind}${show}${half}`);
        next = null;
      } else if (broke && whole) {
        // out again, so the page has what it had: the next `ready` is compared with that
        pages[current].fresh = next.fresh;
        const tasks = u.tasks;
        next = null;
        mark(tasks, 'working');
        set({ state: 'none', kind: null, tasks: [], error: null, why: '' });
        wingman.emit(`update taken out again: tasks ${tasks.join(' ')}, because the game failed with it: ${oneLine(broke, 400)}`);
      } else if (hot === false || broke) {
        // part of it may be in: only a page loaded anew is sure to be whole
        next = { kind: 'page' };
        set({ state: 'ready', kind: 'page', why: error });
        wingman.emit(`it did not go into the running game (${error}): the player can start the game again with F9`);
      } else fail(error || 'the page could not take it');
      prepare();
    },
  };
}
