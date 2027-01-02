// Runs in the game's page, before its own scripts, when that page is a frame of Wingman. A classic script; anywhere else it
// does nothing. It needs nothing from the game: a three.js game tells its scene and camera by itself. What else a game wants
// to say it puts on window.wingmanGame, all of it optional:
//   state()           anything for the notes; look(): the same, in place of what is found in a three.js scene
//   ready()           whether it can be played now
//   save()            what brings the player over to a page that is loaded anew; load(data, { mouse }): takes it there, may be a promise,
//                     throws when the place is lost. mouse(): the game believes that it has the mouse, until the next key gets it
//   leave()           this page is about to go: the other one has the player from now on
//   busy()            true while it is no moment to change the page, such as while dead
//   hold(on)          the player writes, or is back. Only asked in a game that goes on meanwhile ("online" in wingman.json)
//   join(to, put)     goes over to another server under this page: { ok, why }. put() puts in what has changed in the scripts, at once
//   settings()        what of its sessionStorage the next page needs from its first script on, as a table
//   key(code)         a key of the game's own in Wingman ("keys" in wingman.json) was pressed; gives back what is shown to the player
(() => {
  const WINGMAN = `http://wingman.localhost:${location.port}`;
  if (window.parent === window || location.ancestorOrigins?.[0] !== WINGMAN || window.__wingmanInside) return;
  window.__wingmanInside = true;
  const post = (t, more) => window.parent.postMessage({ wingman: 1, t, ...more }, WINGMAN);
  const sleep = ms => new Promise(r => setTimeout(r, ms)), safe = f => { try { return f() } catch { } };
  const clock = performance.now.bind(performance); // the real one: the game's stands still while the player writes

  // ---------- while this page loads behind the one being played, it leaves the graphics card to that one ----------
  let behind = window.name.startsWith('wingman:'), loaded = false;
  const GL = window.WebGL2RenderingContext?.prototype;
  if (behind && GL) {
    const seen = new WeakSet(), using = new WeakMap(), back = [];
    let draws = 0;
    const rest = (gl, ms = 7) => { draws = 0; gl.finish(); for (const end = clock() + ms; clock() < end;); };
    const wrap = (name, after) => { const f = GL[name]; GL[name] = function (...a) { const out = f.apply(this, a); if (behind) after(this, a); return out }; back.push(() => { GL[name] = f }) };
    wrap('useProgram', (gl, [p]) => { using.set(gl, p) });
    for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) wrap(n, gl => {
      const p = using.get(gl);
      if (p && !seen.has(p)) { seen.add(p); rest(gl) } else if (++draws > 150) rest(gl, 2);
    });
    const size = a => { for (const x of a) { if (x?.byteLength) return x.byteLength; if (x?.width && x.height) return x.width * x.height * 4 } return 0 };
    for (const n of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'compressedTexSubImage2D', 'bufferData']) wrap(n, (gl, a) => { if (size(a) > 5e5) rest(gl, 4) });
    wrap('generateMipmap', gl => rest(gl, 4));
    // loaded, its menu is seen by nobody: ten pictures a second are enough
    const draw = window.requestAnimationFrame, drop = window.cancelAnimationFrame, later = new Map();
    let nth = 0;
    window.requestAnimationFrame = f => {
      if (!behind || !loaded) return draw.call(window, f);
      const id = -++nth; // the browser's own numbers are above 0
      later.set(id, setTimeout(() => { later.delete(id); draw.call(window, f) }, 100));
      return id;
    };
    window.cancelAnimationFrame = id => { if (later.has(id)) { clearTimeout(later.get(id)); later.delete(id) } else drop.call(window, id) };
  }

  // a game asks for its next picture at the end of this one. When a change makes it fail before that, nobody asks any more:
  // the loop that broke is known here, and goes on when the change is out again
  const stopped = new Set();
  {
    const ask = window.requestAnimationFrame, run = new Map();
    window.requestAnimationFrame = f => {
      if (typeof f !== 'function') return ask.call(window, f);
      if (!run.has(f)) {
        if (run.size > 200) run.clear(); // one made anew for each picture
        run.set(f, t => { let done = asked = false; try { f(t); done = true } finally { if (!done && !asked) stopped.add(f) } }); // not caught, so that the error keeps its line
      }
      asked = true;
      return ask.call(window, run.get(f));
    };
    let asked = false;
  }

  // the settings from the other seat, which has a localStorage of its own: games read them while they load
  if (window.name.startsWith('wingman:')) {
    try { for (const [k, v] of Object.entries(JSON.parse(window.name.slice('wingman:'.length)))) k.startsWith('session:') ? sessionStorage.setItem(k.slice(8), v) : localStorage.setItem(k, v) } catch { /* the game's own defaults */ }
    window.name = ''; // once: loaded again by itself, the page keeps what it has
  }

  // ---------- the game stands still while the player writes or draws ----------
  // No picture is asked for and no time goes by, so a game needs to know nothing of it.
  const draw = window.requestAnimationFrame.bind(window), undraw = window.cancelAnimationFrame.bind(window), kept = new Map();
  let held = false, paused = false, began = 0, lost = 0, nth = 0, still = null, beats = 0, fps = 0;
  performance.now = () => (paused ? began : clock()) - lost;
  window.requestAnimationFrame = f => {
    if (paused) { kept.set(-++nth - 1e9, f); return -nth - 1e9 }
    return draw(at => { if (paused) kept.set(-++nth - 1e9, f); else f(at - lost) });
  };
  window.cancelAnimationFrame = id => kept.delete(id) || undraw(id);
  function pause() {
    // after the picture that is asked for already: that one is copied, for the drawing buffer is not kept
    still = new Promise(done => shoot(url => { done(url); if (held && !paused) { began = clock(); paused = true } }));
  }
  function goOn() {
    still = null;
    if (!paused) return;
    lost += clock() - began; paused = false;
    const all = [...kept.values()]; kept.clear();
    for (const f of all) window.requestAnimationFrame(f);
  }
  const beat = () => { beats++; draw(beat) };
  draw(beat);
  let counted = 0, since = clock();
  setInterval(() => { const now = clock(); fps = Math.round((beats - counted) * 1000 / (now - since)); counted = beats; since = now }, 1000);

  // ---------- a change into the running page ----------
  function style({ url, css }) {
    const at = u => new URL(u, location.href).pathname;
    let el = document.querySelector(`style[data-wingman="${CSS.escape(url)}"]`);
    if (!el) {
      const link = [...document.querySelectorAll('link[rel=stylesheet]')].find(l => at(l.href) === url);
      if (!link) return false;
      el = document.createElement('style'); el.dataset.wingman = url; link.replaceWith(el);
    }
    // addresses in a sheet are counted from the sheet, not from the page
    el.textContent = css.replace(/url\(\s*(['"]?)(?!data:|#|[a-z]+:|\/)([^'")]+)\1\s*\)/gi, (_, q, rel) => `url("${new URL(rel, url[0] === '#' ? location.href : location.origin + url).href}")`);
    return true;
  }

  let thrown = 0;
  const mine = () => window.wingmanGame ?? {};
  async function swap(id, patches) { post('swapped', { id, ...await put(patches) }) }
  async function put({ steps = [], styles = [], undo = [] }) {
    const before = thrown;
    stopped.clear();
    const missed = styles.filter(s => !style(s)).map(s => `${s.url} is not on the page`);
    const r = steps.length ? await window.__wingman.put(steps, 2500, () => thrown > before) : { missed: [], later: [], called: [], partly: [], once: [] };
    if (steps.length) await sleep(400); // what it does wrong it mostly does in the next pictures
    if (thrown > before) {
      // the game fails with it: out again, and the round goes on as it was
      const broke = errors.at(-1), back = await window.__wingman.put(undo, 0);
      for (const f of stopped) window.requestAnimationFrame(f);
      stopped.clear();
      return { ok: false, broke, missed: back.missed };
    }
    missed.push(...r.missed);
    return { ok: !missed.length, missed, later: r.later, called: r.called, partly: r.partly, once: r.once };
  }
  /** Another server under the same page. */
  async function join(id, { to, patches = {} }) {
    let swapped;
    try {
      const r = await mine().join(to, () => { swapped = put(patches) });
      if (!r?.ok) return post('joined', { id, ok: false, why: r?.why ?? 'the game did not say why' });
      const s = await (swapped ?? put(patches));
      if (held) hold(true, pausing);
      post('joined', { ...r, id, ...s, why: [...s.missed, ...s.broke ? [s.broke] : []].join(', ') });
    } catch (e) { post('joined', { id, ok: false, why: e?.message ?? String(e) }) }
  }

  // ---------- errors ----------
  const errors = [];
  const error = text => {
    text = String(text).slice(0, 500);
    if (!/^could not load /.test(text)) thrown++;
    errors.push(text); if (errors.length > 10) errors.shift();
    post('error', { text });
  };
  addEventListener('error', e => {
    if (e.message) error(`${e.message} (${e.filename?.replace(location.origin, '').replace(/\?.*/, '')}:${e.lineno})`);
    else if (e.target?.src || e.target?.href) error(`could not load ${e.target.src || e.target.href}`);
  }, true);
  addEventListener('unhandledrejection', e => error(`unhandled: ${e.reason?.stack || e.reason}`));
  const consoleError = console.error.bind(console);
  console.error = (...a) => { consoleError(...a); error(a.map(v => v?.stack || v).join(' ')) };

  // ---------- keys and mouse ----------
  const log = [], down = new Map(), buttons = new Set();
  let ours = false, eatLock = false, relock = false, shot = -1e9, left = false, pausing = true;
  // what is down on the keyboard whoever listens: a new version goes on with it
  const pressed = new Map();
  const note = (code, isDown) => {
    const now = clock();
    log.push({ at: now, code, down: isDown });
    while (log.length && now - log[0].at > 10000) log.shift();
  };
  const stop = e => { e.preventDefault(); e.stopImmediatePropagation() };
  const OURS = /^F([1-9]|10)$/;
  for (const type of ['keydown', 'keyup']) addEventListener(type, e => {
    if (ours) return;
    const isDown = type === 'keydown';
    if (isDown) pressed.set(e.code, e.key); else pressed.delete(e.code);
    if (isDown && e.code === 'Escape') relock = false;
    else if (isDown && relock && !held) mouseBack(); // Chrome gives the mouse after a key too, not only after a click
    if (OURS.test(e.code) && !(e.code === 'F5' && (e.ctrlKey || e.shiftKey))) { stop(e); if (isDown && !e.repeat) post('key', { code: e.code }); return }
    if (held) return stop(e);
    if (e.repeat) return;
    if (isDown) down.set(e.code, e.key); else down.delete(e.code);
    note(e.code, isDown);
  }, true);
  for (const type of ['mousedown', 'mouseup', 'mousemove', 'pointerdown', 'pointerup', 'pointermove', 'wheel', 'click', 'dblclick', 'contextmenu'])
    addEventListener(type, e => {
      if (ours) return;
      if (held) return stop(e);
      if (type === 'mousedown') {
        shot = clock();
        buttons.add(e.button); note(`Mouse${e.button}`, true);
        // the mouse was taken away for holding: the first click gives it back
        if (relock) mouseBack();
      } else if (type === 'mouseup') { shot = clock(); buttons.delete(e.button); note(`Mouse${e.button}`, false) }
    }, { capture: true, passive: false });
  // the game does not hear that the mouse was taken for holding, so no menu opens
  addEventListener('pointerlockchange', e => { if ((eatLock || left) && !document.pointerLockElement) { eatLock = false; e.stopImmediatePropagation() } }, true);
  // with the mouse the game is played: Wingman's "press any key" goes
  addEventListener('pointerlockchange', () => { if (!held && !left) post('mouse', { on: !!document.pointerLockElement }) }, true);
  // in a frame Wingman leaves and reloads at will: no "leave the page?"
  addEventListener('beforeunload', e => e.stopImmediatePropagation(), true);

  // Wingman takes the typing away, not the player: the game is not to stop for that. If they really went away, it hears it a moment later
  addEventListener('blur', e => {
    if (ours || e.target !== window) return;
    e.stopImmediatePropagation();
    setTimeout(() => { if (!held && !document.hasFocus()) { release(); ours = true; window.dispatchEvent(new Event('blur')); ours = false } }, 150);
  }, true);

  // ---------- full screen ----------
  // the game's frame alone would cover Wingman: the whole page goes into full screen instead, and the game believes it is its own
  let full = false;
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => full ? document.documentElement : null });
  const fullAsk = on => new Promise((done, no) => {
    if (full === on) return done();
    const end = () => { clearTimeout(timer); document.removeEventListener('fullscreenchange', end); full === on ? done() : no(new TypeError('no full screen')) };
    const timer = setTimeout(end, 1500);
    document.addEventListener('fullscreenchange', end);
    post('full', { on });
  });
  Element.prototype.requestFullscreen = () => fullAsk(true);
  document.exitFullscreen = () => fullAsk(false);
  function fullIs(on) {
    if (full === on) return;
    full = on;
    document.dispatchEvent(new Event('fullscreenchange'));
  }

  /** The mouse for the game again. Chrome may want a key or a click first: then the next one asks again. */
  async function mouseBack() {
    const c = canvas();
    if (!c || document.pointerLockElement) { relock = false; return }
    try { await c.requestPointerLock({ unadjustedMovement: true }) } catch (e) {
      if (e.name === 'NotSupportedError') try { await c.requestPointerLock() } catch { /* the next key */ }
    }
    if (document.pointerLockElement) relock = false;
  }
  /** Keys that were down in the version before, and still are. */
  function keysOn(keys) {
    for (const [code, key] of keys) {
      if (down.has(code) || OURS.test(code) || code === 'Escape') continue;
      ours = true;
      (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true }));
      ours = false;
      down.set(code, key); pressed.set(code, key);
    }
  }

  /** Lets go of every key and button, as far as the game knows. */
  function release() {
    ours = true;
    for (const [code, key] of down) window.dispatchEvent(new KeyboardEvent('keyup', { code, key, bubbles: true }));
    for (const button of buttons) window.dispatchEvent(new MouseEvent('mouseup', { button, bubbles: true }));
    ours = false;
    down.clear(); buttons.clear();
  }

  /** `pause`: whether the game stands still meanwhile. */
  function hold(on, pause_ = true) {
    const was = held;
    if (on && !was) {
      release();
      if (document.pointerLockElement) { eatLock = relock = true; document.exitPointerLock() }
    }
    held = on;
    pausing = pause_;
    if (on && !was && pausing) pause();
    if (!on && was) { goOn(); if (relock) mouseBack() }
    // said again each time: a page that has only just loaded may not have been able to do it the first time
    if (!pausing && (on || was)) safe(() => mine().hold?.(on));
  }

  // ---------- what a three.js game says by itself ----------
  const scenes = new Set();
  let renderer = null, seen = null; // seen: { scene, camera } of the last picture
  const tools = window.__THREE_DEVTOOLS__ ??= new EventTarget();
  tools.addEventListener('observe', ({ detail: d }) => {
    if (d?.isScene) scenes.add(new WeakRef(d));
    if (d?.isWebGLRenderer || d?.isRenderer) queueMicrotask(() => {
      renderer = d;
      const render = d.render;
      d.render = function (scene, camera, ...a) { if (scene?.isScene && camera?.isPerspectiveCamera) seen = { scene, camera }; return render.call(this, scene, camera, ...a) };
    });
  });
  const r2 = v => Math.round(v * 100) / 100;
  const shown = o => { for (; o; o = o.parent) if (!o.visible) return false; return true };
  /** A thing in words that can be found in the code: its names up to the scene, what it is made of, where it is. */
  function thing(o, h) {
    const names = [], m = Array.isArray(o.material) ? o.material[h.face?.materialIndex ?? 0] : o.material;
    for (let p = o; p && !p.isScene; p = p.parent) names.unshift(p.name || p.type);
    return { what: names.join(' > '), geometry: o.geometry?.name || o.geometry?.type, material: m && `${m.name || m.type}${m.color ? ' #' + m.color.getHexString() : ''}`, metres: r2(h.distance), at: h.point.toArray().map(r2),
      ...h.instanceId !== undefined && { number: h.instanceId }, ...Object.keys(o.userData ?? {}).length && { data: safe(() => JSON.stringify(o.userData).slice(0, 200)) } };
  }
  let three = null;
  async function look() {
    if (mine().look) return mine().look();
    if (!seen) return {};
    const { scene, camera } = seen, e = camera.matrixWorld.elements, out = { camera: { at: [e[12], e[13], e[14]].map(r2), looks: [-e[8], -e[9], -e[10]].map(r2), fov: r2(camera.fov) } };
    const url = performance.getEntriesByType('resource').map(r => r.name).find(n => /\/three(\.module|\.webgpu)?(\.min)?\.js/.test(n));
    three ??= url && await import(url).catch(() => null);
    if (three?.Raycaster) {
      const ray = new three.Raycaster(), found = [];
      ray.setFromCamera(new three.Vector2(0, 0), camera);
      scene.traverse(o => { if (o.isMesh && shown(o)) safe(() => o.raycast(ray, found)) });
      out.aims = found.filter(h => h.distance > camera.near).sort((a, b) => a.distance - b.distance).filter((h, i, l) => l.findIndex(x => x.object === h.object) === i).slice(0, 4).map(h => thing(h.object, h));
    }
    return out;
  }

  const canvas = () => [...document.querySelectorAll('canvas')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  const words = () => safe(() => document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 500));
  async function state(brief) {
    const now = clock(), info = renderer?.info?.render;
    return {
      url: location.pathname + location.search,
      // what the game says itself goes before what is found here
      ...!brief && { screen: words(), ...info && { drawing: { calls: info.calls, triangles: info.triangles } }, game: safe(() => mine().state?.()), ...await look().catch(() => ({})) },
      errors: [...errors], keys: log.filter(k => now - k.at <= 10000).map(k => ({ t: Math.round(now - k.at), code: k.code, down: k.down })), // t: how many ms ago
      fps, size: [innerWidth, innerHeight], mouse: !!document.pointerLockElement, playing: beats > 10, shooting: buttons.size > 0 || now - shot < 1500, busy: !!safe(() => mine().busy?.()),
    };
  }

  // ---------- the game begins again in the other seat ----------
  const all = store => { const o = {}; try { for (let i = 0; i < store.length; i++) o[store.key(i)] = store.getItem(store.key(i)) } catch { } return o };
  const contexts = [];
  if (window.AudioContext) window.AudioContext = class extends window.AudioContext { constructor(o) { super(o); contexts.push(this) } };
  function leave(id) {
    const seat = { session: all(sessionStorage), local: all(localStorage), saved: safe(() => mine().save?.()) };
    left = true;
    release();
    safe(() => mine().leave?.());
    for (const c of contexts) c.close().catch(() => { });
    if (document.pointerLockElement) document.exitPointerLock();
    post('seat', { id, seat: safe(() => structuredClone(seat)) ?? { ...seat, saved: null } });
  }
  async function until(test, ms) {
    for (const end = clock() + ms; clock() < end; await sleep(100)) if (safe(test)) return true;
    return false;
  }
  const usable = () => mine().ready ? mine().ready() : !!canvas() && beats > 10;
  /** No click has happened in this page, so Chrome gives it no mouse: the game is told once that it has it, so that its menu closes. */
  function mouse() {
    const c = canvas();
    if (!c || document.pointerLockElement) return;
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => c });
    document.dispatchEvent(new Event('pointerlockchange'));
    delete document.pointerLockElement;
    relock = true;
  }
  async function sit(id, seat) {
    behind = false;
    for (const [k, v] of Object.entries(seat.session ?? {})) sessionStorage.setItem(k, v);
    for (const [k, v] of Object.entries(seat.local ?? {})) localStorage.setItem(k, v);
    try { if (seat.saved && mine().load) await mine().load(seat.saved, { mouse }); post('sat', { id, ok: true }) }
    catch (e) { error(`load: ${e.message}`); post('sat', { id, ok: false }) }
  }

  function copy() {
    const c = canvas();
    if (!c?.width) return '';
    const to = document.createElement('canvas');
    to.width = c.width; to.height = c.height;
    to.getContext('2d').drawImage(c, 0, 0);
    return to;
  }
  /** Nothing in it: a game that leaves out some pictures of a fast screen has an empty buffer in those. */
  function empty(from) {
    const to = document.createElement('canvas'), g = to.getContext('2d');
    to.width = to.height = 16;
    g.drawImage(from, 0, 0, 16, 16);
    return g.getImageData(0, 0, 16, 16).data.every((v, i) => i % 4 === 3 || v === 0);
  }
  /** The next picture that shows something, or after 20 a black one: then the game is black. */
  function shoot(done, tries = 20) {
    draw(() => { const c = copy(); if (c && tries && empty(c)) return shoot(done, tries - 1); done(c ? c.toDataURL('image/jpeg', 0.9) : '') });
  }
  const picture = async id => post('picture', { id, url: await (still ?? new Promise(shoot)) });

  addEventListener('message', e => {
    const m = e.data;
    if (e.source !== window.parent || e.origin !== WINGMAN || m?.wingman !== 1) return;
    e.stopImmediatePropagation(); // not the game's
    if (m.t === 'state?') state(m.brief).then(s => post('state', { id: m.id, state: s }));
    else if (m.t === 'hold') hold(!!m.on, m.pause !== false);
    else if (m.t === 'full') fullIs(!!m.on);
    else if (m.t === 'swap') swap(m.id, m.patches ?? {});
    else if (m.t === 'join') join(m.id, m);
    else if (m.t === 'game key') post('game key', { id: m.id, said: String(safe(() => mine().key?.(m.code)) ?? '').slice(0, 200) });
    else if (m.t === 'settings?') post('settings', { id: m.id, local: { ...all(localStorage), ...Object.fromEntries(Object.entries(safe(() => mine().settings?.()) ?? {}).map(([k, v]) => ['session:' + k, v])) } });
    else if (m.t === 'leave') leave(m.id);
    else if (m.t === 'sit') sit(m.id, m.seat ?? {});
    else if (m.t === 'picture?') picture(m.id);
    else if (m.t === 'keys?') post('keys', { id: m.id, keys: [...pressed] });
    else if (m.t === 'on') { keysOn(m.keys ?? []); if (relock) mouseBack() }
  });

  post('hello', { path: location.pathname });
  until(usable, 180000).then(ok => { if (ok) { loaded = true; window.__wingman.now = 2; post('ready') } });
})();
