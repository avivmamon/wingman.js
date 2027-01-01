// What hot.js puts into the served modules calls this. A classic script, in the game's page before its own.
(() => {
  if (globalThis.__wingman) return;
  const scopes = new Map(), given = new Map(), classes = new Map(), hit = new Set(), held = new WeakMap(), kept = new Map(), KEPT = 64;
  const clock = performance.now.bind(performance);
  let now = null, wanted = null; // the scope that is being changed; the names of what has to be called
  const plain = v => v && typeof v === 'object' && (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
  const kind = id => { if (!classes.has(id)) classes.set(id, { live: [], fields: {}, sweep: 256 }); return classes.get(id) };
  const all = v => v instanceof Set || v instanceof Map ? [...v].flat() : null;
  /** Whether two values are alike: numbers and texts, tables part by part, colours and vectors by what they say. */
  const same = (a, b) => {
    if (a === b || a !== a && b !== b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (plain(a) && plain(b)) { const k = Object.keys(a); return Array.isArray(a) === Array.isArray(b) && k.length === Object.keys(b).length && k.every(n => n in b && (typeof a[n] === 'function' && typeof b[n] === 'function' || same(a[n], b[n]))) }
    if (a.constructor !== b.constructor) return false;
    if (all(a)) return a.size === b.size && same(all(a), all(b));
    if (typeof a.equals === 'function') return !!a.equals(b);
    return Object.keys(a).length > 0 && same({ ...a }, { ...b });
  };

  /** The new value in the old one's place where others may hold it: a table keeps its identity, a colour or a vector too. */
  function merge(old, next) {
    if (plain(old) && plain(next) && Array.isArray(old) === Array.isArray(next) && !Object.isFrozen(old)) {
      if (Array.isArray(old)) old.length = next.length;
      else for (const k of Object.keys(old)) if (!(k in next)) delete old[k];
      for (const k of Object.keys(next)) old[k] = merge(old[k], next[k]);
      return old;
    }
    if (old && next && typeof old === 'object' && old.constructor === next.constructor && typeof old.copy === 'function') { old.copy(next); return old }
    return next;
  }
  function wrap(id, fn) { return function (...a) { hit.add(id); return fn.apply(this, a) } }

  const w = globalThis.__wingman = {
    now: 1, // 2 once the game can be played, see `ran` in hot.js
    /** A scope hands out its evaluator. While it is being changed, the new one takes the old one's place. */
    scope(url, path, evaluate) {
      const key = `${url}|${path}`;
      if (now?.key === key) { now.list[now.i] = evaluate; return }
      if (!scopes.has(key)) scopes.set(key, []);
      const list = scopes.get(key);
      list.push(evaluate);
      if (list.length > KEPT) { list.shift(); list.lost = true }
    },
    born(id, o) {
      const k = kind(id);
      hit.add(`new ${id}`); k.ran = w.now;
      k.live.push(new WeakRef(o));
      if (k.live.length > k.sweep) { k.live = k.live.filter(r => r.deref()); k.sweep = Math.max(256, k.live.length * 2) }
      for (const [name, [make]] of Object.entries(k.fields)) o[name] = make.call(o);
    },
    /** New or changed fields: for all that are made from now on, and for those that live where they have none, or still the old value. */
    fields(id, fields) {
      const k = kind(id);
      for (const r of k.live) {
        const o = r.deref();
        if (o) for (const [name, [make, changed, old]] of Object.entries(fields)) if (!changed ? !(name in o) : old && same(o[name], old.call(o))) o[name] = make.call(o);
      }
      Object.assign(k.fields, fields);
    },
    /** What a classic script has new is there for every script of the page. */
    world(names) { for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(names))) if (!(k in globalThis)) Object.defineProperty(globalThis, k, d) },
    /** Whether a value is still the one it began with, asked before anything changes; if not, the game's stays, and the new one shows when it starts again. */
    was(id, get, old) { let s = false; try { s = same(get(), old()) } catch { /* then it is another */ } kept.set(`${now.i} ${id}`, s) },
    still(id) { const s = kept.get(`${now.i} ${id}`) !== false; if (!s) wanted?.set(`${id} (the game has changed it since)`, () => false); return s },
    /** A style sheet that a script has put on the page. `held`: it stands in a value, and may not be on the page yet. */
    sheet(from, to, held) {
      let found = false;
      for (const el of globalThis.document?.querySelectorAll('style') ?? []) if (el.textContent.includes(from)) { el.textContent = el.textContent.replace(from, () => to); found = true }
      if (!found && !held) throw new Error('its styles are not on the page');
    },
    /** A material or a lamp that lives gets what is different between how it was made and how it is made now; what the game did to it stays. */
    tune(live, old, next) {
      for (const k of Object.keys(next)) {
        const a = old[k], b = next[k];
        if (k === 'uuid' || same(a, b) || typeof b?.equals === 'function' && a && b.equals(a)) continue;
        if (a && b && typeof b === 'object' && !plain(b) && !b.isTexture && typeof b.equals !== 'function') continue; // a part of its own, such as a lamp's shadow
        live[k] = merge(live[k], b);
      }
      if (live.isMaterial) live.needsUpdate = true;
      old.dispose?.(); next.dispose?.();
    },
    /** The same for what a constructor sets, only for those that live. How many got it. */
    live(id, fields) {
      let n = 0;
      for (const r of kind(id).live) {
        const o = r.deref();
        if (o) for (const [name, [make, changed, old]] of Object.entries(fields)) if (!changed ? o[name] === undefined : same(o[name], old.call(o))) { o[name] = make.call(o); n++ }
      }
      return n;
    },
    /** `was`: when the old one ran last, 1 only while the page loaded. */
    mark(id, fn, quiet, was) { hit.delete(id); if (!quiet) { wanted?.set(id, () => hit.has(id)); if (was === 1) wanted?.once.add(id) } return wrap(id, fn) },
    made: id => kind(id).ran,
    method(cls, isStatic, what, name, id, fn, was) {
      const home = isStatic ? cls : cls.prototype, old = Object.getOwnPropertyDescriptor(home, name);
      // whoever holds one that came in while it ran gets the newest through it
      if (!held.has(home)) held.set(home, new Map());
      const mine = held.get(home), key = `${what} ${name}`, now = w.mark(id, fn, false, was);
      if (!mine.has(key)) { const cell = { now }; cell.f = function (...a) { return cell.now.apply(this, a) }; mine.set(key, cell) }
      const cell = mine.get(key), f = cell.f;
      cell.now = now;
      if (what === 'method') Object.defineProperty(home, name, { value: f, writable: true, configurable: true });
      else Object.defineProperty(home, name, { get: old?.get, set: old?.set, configurable: true, [what]: f });
      return f;
    },
    // ---- whether something is called that reads a changed value ----
    look(id, get, set) {
      if (typeof get() === 'function') { hit.delete(id); wanted.set(id, () => hit.has(id)) } else { if (get() === 1) wanted.once.add(id); set(0); wanted.set(id, () => get() > 0) }
      wanted.readers.add(id);
    },
    lookNew(id) { const n = `new ${id}`; if (kind(id).ran === 1) wanted.once.add(n); hit.delete(n); wanted.set(n, () => hit.has(n)); wanted.readers.add(n) },
    merge, give(url, names) { given.set(url, Object.defineProperties(given.get(url) ?? {}, Object.getOwnPropertyDescriptors(names))) },
    get(url, name) {
      const more = given.get(url), m = modules.get(url);
      if (more && name in more) return more[name];
      if (name === '*') return m;
      if (!m || !(name in m)) throw new Error(`${url} has no ${name}`);
      return m[name];
    },
  };
  const modules = new Map(), clean = u => u.replace(/[?#].*/, '');

  /** Puts the steps in. { ok, missed: what went wrong, later: what was not called within `ms`, so shows when it is,
   *  once: what ran only while the page loaded and not since, and most likely never will } */
  async function put(steps, ms = 2500, stop = () => false) {
    const missed = [];
    try { for (const s of steps) for (const from of s.imports ?? []) if (!modules.has(clean(from))) modules.set(clean(from), await import(from)) }
    catch (e) { return { ok: false, missed: [e.message], later: [], called: [], partly: [], once: [] } }
    const mine = wanted = Object.assign(new Map(), { readers: new Set(), once: new Set() });
    // all in one go: between two pictures, so none is drawn with half of it
    for (const s of steps) {
      const key = `${s.url}|${s.path}`, list = scopes.get(key);
      if (!list?.length || list.lost) { if (!s.look) missed.push(`${s.url} ${s.path}: ${list ? 'too many of it' : 'has not run yet'}`); continue }
      for (let i = 0; i < list.length; i++) {
        now = { key, list, i };
        try { list[i](s.code) } catch (e) { if (!s.look) { missed.push(`${s.url}: ${e.message}`); break } }
      }
    }
    now = wanted = null;
    kept.clear();
    try { w.redraw?.([...mine.keys()]) } catch { /* it is drawn when the game does it */ }
    const left = () => [...mine].filter(([, called]) => !called()).map(([id]) => id);
    for (const end = clock() + ms; clock() < end && left().length && !stop();) await new Promise(r => setTimeout(r, 50));
    const later = left(), readers = [...mine.readers];
    // of those that read a value one that was called is enough
    const read = !readers.length || readers.some(r => !later.includes(r));
    return { ok: !missed.length, missed, later: later.filter(id => !mine.readers.has(id) || !read), called: [...mine.keys()].filter(id => !later.includes(id)),
      partly: read && readers.length ? readers.filter(r => later.includes(r)) : [], once: later.filter(id => mine.once.has(id)) }; // these have the old value still, while others have the new one
  }
  w.put = put;
})();
