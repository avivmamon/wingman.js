// From "ready" to the running game. What the page runs is known: it is what the dev server gave out when the page loaded, and
// each change since. So a change is the difference between that and what the dev server gives out now, whatever made it.
import { git, oneLine } from './board.js';
import { plan } from './hot.js';
import { bare, split } from './html.js';

const sleep = ms => new Promise(r => setTimeout(r, ms)), clean = url => url.replace(/[?#].*/, '');

export function makeUpdates(wingman, seats, game, plugin = {}) {
  const { board } = wingman, names = Object.keys(seats);
  const pages = {}; // seat -> { path, files: address -> { url, text }, fresh }
  const maybe = {}; // seat -> path -> the same, for a page that the game itself went to, or opened in a frame of its own: `opened` says which
  let current = names[0], busy = false, next = null, sent = null;
  const on = {}; // seat -> its server, when that is not the one everybody has
  const at = seat => on[seat] ?? game.main ?? game;
  /** What was made ready does not go in. */
  const forget = () => { next?.server?.stop(); if (next) plugin.taken?.(false); next = null; for (const n of names) delete on[n] };
  const mine = () => plugin.games?.().find(g => g.name === board.game) ?? game;
  const queued = new Set();
  const set = u => { Object.assign(board.update, u); wingman.change() };
  const mark = (ids, status) => { for (const id of ids) { const t = wingman.task(id); if (t && t.status !== status) wingman.step(t, { status }) } };
  const fail = error => { set({ state: 'failed', error: String(error).slice(0, 600) }); wingman.emit(`update failed: ${board.update.error}`) };

  /** What the dev server gives out now for all that the page has. */
  async function now(page) {
    const out = new Map();
    if (plugin.read) {
      const got = await plugin.read([...page.files.values()].map(f => f.url));
      for (const [path, f] of page.files) out.set(path, got.get(f.url) ?? f.text);
      return out;
    }
    await Promise.all([...page.files].map(async ([path, { url, css, html }]) => out.set(path, await game.read(at(current), url, css ? 'text/css,*/*' : html ? 'text/html' : undefined))));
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
    // one that did not go in comes along, unless it was given up meanwhile
    const tasks = [...new Set([...board.update.tasks.filter(id => ['checking', 'ready'].includes(wingman.task(id)?.status)), ...queued])];
    queued.clear();
    try {
      const page = pages[current];
      if (!page) throw new Error('the game is not open');
      forget();
      set({ state: 'building', kind: null, tasks, error: null });
      const t0 = Date.now(), more = await plugin.change?.({ game: board.game }) ?? {};
      if (more.refuse) {
        anew = false;
        for (const id of tasks) { const t = wingman.task(id); if (t) wingman.step(t, { status: 'no', note: oneLine(more.refuse, 300) }) }
        set({ state: 'none', kind: null, tasks: [] });
        return wingman.emit(`not put in: tasks ${tasks.join(' ')}: ${oneLine(more.refuse, 400)}. Take it out again, else it is refused with the next one too`);
      }
      sent = more.sent ?? null;
      sent?.catch?.(() => {}); // whoever needs it hears of it
      // the dev server sees a changed file a moment after it is written
      let texts, changed = [];
      for (let i = 0; i < (plugin.read ? 1 : 6) && !changed.length; i++) {
        if (!plugin.read) await sleep(i ? 300 : 120);
        texts = await now(page);
        changed = [...page.files].filter(([path, f]) => texts.get(path) !== f.text).map(([path, f]) => ({ url: path, before: f.text, after: texts.get(path), css: f.css, classic: f.classic, html: f.html }));
      }
      if (more.nothing || !changed.length && !more.reload && !more.server && !anew) {
        plugin.taken?.(true);
        mark(tasks, 'in');
        set({ state: 'none', kind: null, tasks: [] });
        return wingman.emit(`tasks ${tasks.join(' ')}: nothing that the running page uses has changed since the last update. If that one does not show, it changed something that runs only at the start: use restart`);
      }
      const code = f => !f.css && !f.html, scripts = changed.filter(code), all = new Map([...texts].filter(([p]) => code(page.files.get(p)))), classic = new Set([...page.files].filter(([, f]) => f.classic).map(([p]) => p));
      const written = changed.find(c => c.html && bare(c.before) !== bare(c.after));
      const p = anew ? { ok: false, why: 'the agent says so' } : more.reload ? { ok: false, why: more.reload } : written ? { ok: false, why: `what stands in the page ${written.url} has changed` } : plan(scripts, all, page.fresh, classic);
      anew = false;
      const styles = changed.filter(c => c.css).map(c => ({ url: c.url, css: c.after }));
      for (const c of changed.filter(c => c.html)) { const old = split(c.before).styles; split(c.after).styles.forEach((css, i) => { if (css !== old[i]) styles.push({ url: `#style${i}`, css }) }) }
      next = p.ok ? { kind: 'hot', styles, steps: p.steps, undo: back(scripts, all, p.fresh, classic), texts: new Map(changed.map(c => [c.url, c.after])), fresh: p.fresh, made: p.made } : { kind: 'page' };
      next.sent = sent;
      if (more.server) {
        // it is up already when the player gets to it
        next.server = game.plugged(await more.server());
        next.kind = p.ok && plugin.join ? 'line' : 'server';
        if (queued.size) return void (board.update.tasks = tasks); // the next one comes at once and has all of this too
      }
      if (next.kind !== 'hot') await sent;
      next.page = page;
      // loaded anew meanwhile: what it has now is another text
      if (pages[current] !== page) { for (const id of tasks) queued.add(id); return }
      if (plugin.change) console.log(`tasks ${tasks.join(' ')}: ${next.kind}, made ready in ${Date.now() - t0} ms`);
      mark(tasks, 'ready');
      set({ state: 'ready', kind: next.kind, why: p.why ?? '', tasks, error: null, to: git('rev-parse', 'HEAD')?.trim() ?? '' });
      wingman.emit(plugin.carries && next.kind !== 'hot' ? `update goes in by itself: ${next.kind}, tasks ${tasks.join(' ')}${p.why ? `. The page is loaded anew behind the game, because ${p.why}` : ''}`
        : `update ready: ${next.kind}, tasks ${tasks.join(' ')}${p.why ? `. It starts the game again, because ${p.why}` : ''}`);
    } catch (e) {
      board.update.tasks = tasks;
      forget();
      fail(e.message);
    } finally {
      busy = false;
      if (queued.size) prepare();
    }
  }

  return {
    seat: host => names.find(n => seats[n] === 'http://' + host) || current,
    at,
    /** The files of the newest update are where the server gives them out. */
    sent: async () => { try { await sent } catch { /* said already */ } },
    /** A page begins to load in a frame of this seat. `own`: the game asks for it, so it is the next page, or a frame inside the one that is there. */
    framed(seat, path, own) {
      const page = { path, files: new Map(), fresh: new Map() };
      if (own && pages[seat] && pages[seat].path !== path) {
        const all = maybe[seat] ??= new Map();
        all.delete(path); all.set(path, page);
        if (all.size > 4) all.delete(all.keys().next().value);
        return;
      }
      pages[seat] = page; maybe[seat] = null;
      if (board.update.state !== 'taking') current = seat;
    },
    /** The page in Wingman's own frame says where it is: what a page has that the game went to begins anew. */
    opened(seat, path) {
      const page = maybe[seat]?.get(path);
      if (page) { pages[seat] = page; maybe[seat] = null }
    },
    served(seat, url, text, { classic = false, html = false } = {}) {
      const path = (html ? 'page ' : '') + clean(url);
      for (const page of [pages[seat], ...maybe[seat]?.values() ?? []]) if (page && !page.files.has(path)) page.files.set(path, { url, text, classic, html, css: /\.(css|scss|sass|less|styl)$/.test(path) && !/^\s*import /.test(text) });
    },
    ready(tasks, restart) { anew ||= restart === true; for (const id of tasks) queued.add(id); mark(tasks, 'checking'); wingman.change(); prepare() },
    /** The player does not want this one: what holds it is not offered any more. */
    drop(id) {
      queued.delete(id);
      if (board.update.state !== 'ready' || !board.update.tasks.includes(id)) return;
      const rest = board.update.tasks.filter(t => t !== id);
      forget();
      set({ state: 'none', kind: null, tasks: [], error: null });
      mark(rest, 'checking');
      if (rest.length) wingman.emit(`tasks ${rest.join(' ')} were ready together with it: say ready again when it is out`);
    },
    /** Wingman's page was loaded anew: the game with it, so all that was ready is in. */
    reloaded() {
      // the page that took it is gone, or it was not ready yet: nothing of that is in
      if (board.update.state === 'building' || plugin.change && (next?.server || !next) && board.update.state !== 'none') { for (const n of names) delete on[n]; if (board.update.state === 'taking') set({ state: 'ready' }); return }
      if (board.update.state !== 'none') { if (next) plugin.taken?.(true); mark(board.update.tasks, 'in'); next = null; Object.assign(board.update, { state: 'none', kind: null, tasks: [], error: null }) }
    },
    /** `url`: where the player is in the game. */
    async take(url = '') {
      if (board.update.state !== 'ready' || !next) return null;
      if (next.page && next.page !== pages[current]) { for (const id of board.update.tasks) queued.add(id); prepare(); return null }
      set({ state: 'taking' });
      if (next.kind === 'hot') return { kind: 'hot', patches: { steps: next.steps, styles: next.styles, undo: next.undo } };
      try {
        const server = (next.server ?? at(current)).server, go = { server, game: board.game, url };
        if (next.kind === 'line') {
          const to = await plugin.join(go);
          if (to) { on[current] = next.server; return { kind: 'line', patches: { steps: next.steps, styles: next.styles, undo: [] }, to } }
          next.kind = 'server'; set({ kind: 'server' });
        }
        await next.sent;
        const seat = names.find(n => n !== current);
        if (next.server) on[seat] = next.server;
        return { kind: next.kind, seat: seats[seat], url: await plugin.url?.(go) ?? mine().path };
      } catch (e) { forget(); fail(e.message); return null }
    },
    taken(ok, error, { hot, broke, whole, later = [], partly = [] } = {}) {
      const u = board.update;
      if (u.state !== 'taking') return;
      if (ok) {
        if (next.server) { const old = game.main; game.main = next.server; for (const n of names) delete on[n]; old?.stop() }
        plugin.taken?.(true);
        if (/page|server/.test(next.kind)) current = names.find(n => n !== current);
        else {
          const page = next.page; // the player may have gone to another one meanwhile, which has it already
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
        forget();
        mark(tasks, 'working');
        set({ state: 'none', kind: null, tasks: [], error: null, why: '' });
        wingman.emit(`update taken out again: tasks ${tasks.join(' ')}, because the game failed with it: ${oneLine(broke, 400)}`);
      } else if (hot === false || broke) {
        // part of it may be in: only a page loaded anew is sure to be whole
        delete on[current];
        next = { kind: next.server ? 'server' : 'page', server: next.server, sent: next.sent };
        set({ state: 'ready', kind: next.kind, why: error });
        wingman.emit(`it did not go into the running game (${error}): ${plugin.carries ? 'the page is loaded anew behind it' : 'the player can start the game again with F9'}`);
      } else { forget(); fail(error || 'the page could not take it') }
      prepare();
    },
  };
}
