// The page "Try it": the interface and the engine are the ones of the package. Only two things are played here: the server that
// runs on your computer, and your coding agent. This file is both. It has no AI: it knows a list of wishes and how to write them.
(() => {
  const SOURCE = fetch(new URL('game.js', document.currentScript.src)).then(r => r.text());
  const ENGINE = import(new URL('ui/hot.js', document.currentScript.src));
  const URL_ = '/game.js', sleep = ms => new Promise(r => setTimeout(r, ms)), clone = v => JSON.parse(JSON.stringify(v));
  const FAST = Number(new URLSearchParams(location.search).get('fast')) || 1; // for the tests of this page

  // ---------- the wishes it knows ----------
  const COLOURS = { gold: '#ffc81f', golden: '#ffc81f', yellow: '#ffe03d', red: '#ff3b3b', pink: '#ff4fc3', purple: '#9b4dff', violet: '#9b4dff', blue: '#3d8bff', turquoise: '#25d0c5', cyan: '#00f0ff', green: '#3ddc84', orange: '#ff8a1f', white: '#ffffff', black: '#07070c', grey: '#8b93a1', gray: '#8b93a1', silver: '#cfd6e0', brown: '#8a5a33' };
  const FACES = { duck: '🦆', cat: '🐱', dog: '🐶', donut: '🍩', doughnut: '🍩', pizza: '🍕', ghost: '👻', pumpkin: '🎃', cheese: '🧀', alien: '👾', ufo: '🛸', unicorn: '🦄', fish: '🐟', shark: '🦈', banana: '🍌', skull: '💀', snowman: '⛄', burger: '🍔', cookie: '🍪', frog: '🐸', chicken: '🐔', monkey: '🐵', bee: '🐝', butterfly: '🦋', dragon: '🐉', tree: '🌳', house: '🏠', robot: '🤖', balloon: '🎈', cake: '🎂', apple: '🍎', watermelon: '🍉', potato: '🥔', rocket: '🚀', cactus: '🌵', whale: '🐋', panda: '🐼', bomb: '💣', cow: '🐮', castle: '🏰' };
  const THINGS = [['SHIP', /\b(ship|player|spaceship|plane|me|my|him|hero)\b/], ['ROCK', /\b(rocks?|asteroids?|enem(y|ies)|meteors?|stones?|comets?|they|them)\b/], ['SHOT', /\b(shots?|bullets?|lasers?|guns?|weapons?|shoot(s|ing)?)\b/], ['POINTS', /\b(points?|numbers?|score)\b/], ['SKY', /\b(sky|space|background|night)\b/]];
  const has = (t, re) => re.test(t), word = (t, list) => Object.keys(list).find(k => new RegExp(`\\b${k}(s|es)?\\b`).test(t));
  const setTo = (name, value) => code => code.replace(new RegExp(`(\\nconst ${name} = )[^\\n]*;`), (m, a) => `${a}${typeof value === 'function' ? value(Number(/= (-?[\d.]+);/.exec(m)?.[1])) : value};`);
  const times = k => v => Math.max(1, Math.round(v * k * 10) / 10);
  const after = (line, more) => code => code.includes(line) ? code.replace(line, () => line + more) : code;
  const before = (line, more) => code => code.includes(line) ? code.replace(line, () => more + line) : code;
  const both = (...f) => code => f.reduce((c, e) => e(c), code);
  let made = 0;

  /** Something new at a place of the picture: { x, y, r } as parts of its width and height. */
  function thing(kind, at) {
    const n = ++made > 1 ? made : '', x = (at?.x ?? 0.5).toFixed(2), y = Math.round((at?.y ?? 0.24) * 600), r = Math.round(Math.max(26, Math.min(130, (at?.r ?? 0.08) * 600)));
    if (kind === 'boss') return both(
      before('\nfunction draw() {', `
const boss${n} = { life: 30, size: ${Math.max(44, r)}, hurt: 0 };

function moveBoss${n}() {
  boss${n}.x = W * ${x} + Math.sin(time / 50) * W * 0.12;
  boss${n}.y = ${y} + Math.sin(time / 31) * 14;
  for (const s of shots) if (boss${n}.life > 0 && Math.hypot(s.x - boss${n}.x, s.y - boss${n}.y) < boss${n}.size) {
    s.y = -99; boss${n}.life -= 1; boss${n}.hurt = 5;
    if (boss${n}.life === 0) { score += 500; for (let i = 0; i < 9; i++) boom(boss${n}.x + i * 12 - 48, boss${n}.y); }
  }
  if (boss${n}.hurt > 0) boss${n}.hurt -= 1;
}

function drawBoss${n}() {
  if (boss${n}.life < 1 || !boss${n}.x) return;
  const { x, y, size } = boss${n};
  face('👾', x, y, size * (boss${n}.hurt ? 1.08 : 1));
  g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(x - size, y - size * 1.4, size * 2, 8);
  g.fillStyle = '#ff3b3b'; g.fillRect(x - size, y - size * 1.4, size * 2 * boss${n}.life / 30, 8);
}
`), after('\n  moveAll();', `\n  moveBoss${n}();`), before('\n  drawShip();\n  drawText();', `\n  drawBoss${n}();`));
    if (kind === 'planet') return after("\n  g.fillStyle = SKY; g.fillRect(0, 0, W, H);", `
  g.fillStyle = '#ff9f5a'; g.beginPath(); g.arc(W * ${x}, ${y}, ${r}, 0, 7); g.fill();
  g.strokeStyle = '#ffe2b8'; g.lineWidth = ${Math.max(5, Math.round(r / 7))}; g.beginPath(); g.ellipse(W * ${x}, ${y}, ${Math.round(r * 1.6)}, ${Math.round(r * 0.36)}, -0.3, 0, 7); g.stroke();`);
    return before('\n  drawShip();\n  drawText();', `\n  face('${kind}', W * ${x}, ${y} + Math.sin(time / 30) * 6, ${r});`);
  }

  const SPECIAL = [
    [/\b(break|crash|dust)\b/, () => ({ edit: after('\n  const r = ROCK_SIZE * rock.size;', '\n  if (time % 4 === 0) dust.push({ x: rock.x, y: rock.y - r, vx: 0, vy: 0.4, life: 0.7, colour: ROCK_COLOUR });'), repair: after('\n  const r = ROCK_SIZE * rock.size;', '\n  if (time % 4 === 0) sparks.push({ x: rock.x, y: rock.y - r, vx: 0, vy: 0.4, life: 0.7, colour: ROCK_COLOUR });') })],
    [/\bneon\b/, () => ({ edit: both(setTo('SKY', "'#07070f'"), setTo('SHIP_COLOUR', "'#00f0ff'"), setTo('ROCK_COLOUR', "'#ff2bd6'"), setTo('SHOT_COLOUR', "'#e8ff3d'"), setTo('BOOM_COLOURS', "['#00f0ff', '#ff2bd6', '#e8ff3d']"), before('\n  drawSky();\n', "\n  g.shadowBlur = 0;"), after('\n  drawSky();', "\n  g.shadowBlur = 18; g.shadowColor = '#ff2bd6';")) })],
    [/\b(more|twice|double|many|lots?)\b.*\bstars?\b/, () => ({ edit: setTo('STARS', times(3)), restart: 'the stars are made once, at the start' })],
    [/\b(fewer|less|no)\b.*\bstars?\b/, () => ({ edit: setTo('STARS', 20), restart: 'the stars are made once, at the start' })],
    [/\bsun ?set\b|\bevening\b/, () => ({ edit: code => code.replace("\n  g.fillStyle = SKY; g.fillRect(0, 0, W, H);", "\n  const sky = g.createLinearGradient(0, 0, 0, H);\n  sky.addColorStop(0, '#2b1a5e'); sky.addColorStop(0.6, '#c2416b'); sky.addColorStop(1, '#ffab4a');\n  g.fillStyle = sky; g.fillRect(0, 0, W, H);") })],
    [/\b(three|triple|3)\b.*\b(shots?|bullets?|guns?|lasers?|shoot)|\b(shots?|shoot|fire)\b.*\b(three|triple|3)\b/, () => ({ edit: code => code.replace("\n  shots.push({ x: ship.x, y: ship.y - SHIP_SIZE, vx: 0 });", "\n  for (const vx of [-2.4, 0, 2.4]) shots.push({ x: ship.x, y: ship.y - SHIP_SIZE, vx });") })],
    [/\b(shield|bubble)\b/, () => ({ edit: both(after("\n  if (blink > 0) return;\n  blink = 110;", '\n  if (shield > 0) { shield -= 1; return; }'), before('\nfunction drawShip() {', '\nlet shield = 3;\n'), after('\n  const { x, y } = ship, s = SHIP_SIZE;', "\n  if (shield > 0) { g.strokeStyle = '#7cf5ff'; g.lineWidth = 1 + shield * 1.5; g.globalAlpha = 0.7; g.beginPath(); g.arc(x, y, s * 1.9, 0, 7); g.stroke(); g.globalAlpha = 1; }")) })],
    [/\b(flame|tail|trail|smoke|rainbow)\b/, () => ({ edit: both(setTo('FLAME', 2.5), after('\n  moveShip();', "\n  sparks.push({ x: ship.x + Math.random() * 14 - 7, y: ship.y + SHIP_SIZE, vx: 0, vy: 5, life: 1, colour: `hsl(${time * 5 % 360} 100% 62%)` });")) })],
    [/\b(explo\w*|fireworks?|boom|sparks|confetti)\b/, () => ({ edit: both(setTo('BOOM_SPARKS', 60), setTo('BOOM_COLOURS', "['#ffc81f', '#ff4fc3', '#3ddc84', '#3d8bff', '#ffffff']")) })],
    [/\bshakes?\b|\bshaking\b/, () => ({ edit: both(after("\n  g.setTransform(canvas.height / H, 0, 0, canvas.height / H, 0, 0);", '\n  const shake = Math.max(0, ...sparks.map(s => s.life)) * 7;\n  g.translate(Math.random() * shake - shake / 2, Math.random() * shake - shake / 2);')) })],
    [/\bboss\b|\bmonster\b/, (t, at) => ({ edit: thing('boss', at) })],
    [/\b(planet|moon|saturn)\b/, (t, at) => ({ edit: thing('planet', at) })],
    [/\b(more|many|lots?)\b.*\b(rocks?|enem\w+|asteroids?)\b/, () => ({ edit: setTo('ROCK_EVERY', 16) })],
    [/\b(fewer|less)\b.*\b(rocks?|enem\w+|asteroids?)\b|\beasier\b/, () => ({ edit: setTo('ROCK_EVERY', 90) })],
    [/\bharder\b/, () => ({ edit: both(setTo('ROCK_EVERY', 24), setTo('ROCK_SPEED', 3.4)) })],
    [/\b(shoot|shots?|fire)\b.*\b(more|faster|quicker)\b|\b(more|faster)\b.*\b(shots|bullets|fire)\b/, () => ({ edit: setTo('SHOT_EVERY', 5) })],
  ];
  /** What a wish says: { edit, restart, repair }, or null when it is not on the list. */
  function understand(text, at) {
    const parts = text.toLowerCase().replace(/[“”"!?.]/g, ' ').split(/,|;|\band\b|\bbut\b/), found = [];
    let what = null;
    for (const p of parts) {
      const named = THINGS.find(([, re]) => has(p, re))?.[0];
      const special = SPECIAL.find(([re]) => has(p, re));
      if (named) what = named;
      if (special) { found.push(special[1](p, at)); continue }
      const f = word(p, FACES), c = word(p, COLOURS), e = [];
      if (f && at && !named) { found.push({ edit: thing(FACES[f], at) }); continue }
      const on = what ?? (f ? 'ROCK' : null);
      if (f && (on === 'SHIP' || on === 'ROCK')) e.push(setTo(`${on}_FACE`, `'${FACES[f]}'`));
      else if (f) e.push(thing(FACES[f], at));
      if (c && on === 'SKY') e.push(setTo('SKY', `'${COLOURS[c]}'`));
      else if (c && on) e.push(setTo(`${on}_COLOUR`, `'${COLOURS[c]}'`));
      const size = has(p, /\b(huge|giant|enormous|gigantic)\b/) ? 2.4 : has(p, /\b(big|bigger|larger|large)\b/) ? 1.7 : has(p, /\b(small|smaller|tiny|little)\b/) ? 0.55 : 0;
      if (size && on && on !== 'SKY') e.push(setTo(`${on}_SIZE`, times(size)));
      const speed = has(p, /\b(fast|faster|quick|quicker)\b/) ? 1.8 : has(p, /\b(slow|slower|slowly)\b/) ? 0.5 : 0;
      if (speed && /^(SHIP|ROCK|SHOT)$/.test(on)) e.push(setTo(`${on}_SPEED`, times(speed)));
      if (e.length) found.push({ edit: both(...e) });
    }
    return found.length ? { edit: both(...found.map(f => f.edit)), repair: found.some(f => f.repair) ? both(...found.map(f => f.repair ?? f.edit)) : null, restart: found.find(f => f.restart)?.restart ?? '' } : null;
  }
  const IDEAS = ['The rocks are donuts', 'Three shots at once', 'A sunset sky', 'A boss at the top', 'A shield around the ship', 'Fireworks when a rock breaks'];

  // ---------- the server: the board, the notes, the updates ----------
  const board = { game: 'Comet Run', branch: '', commit: '', tasks: [], last: 0, news: [], questions: [], update: { state: 'none', kind: null, tasks: [], error: null }, waiting: { on: false, text: '' }, usage: { text: 'Played by a script on this page' }, models: ['Agent'], shipped: [], ears: 'ready', listening: true };
  const files = new Map(), notes = new Map(), live = new Set(), wishes = new Map(); // wishes: task -> { edit, restart, repair }
  let running = '', fresh = new Map(), next = null, applied = [], source = '', nth = 0;
  const change = () => { const data = JSON.stringify(board); for (const l of live) l.onmessage?.({ data }) };
  const task = id => board.tasks.find(t => t.id === Number(id));
  function step(t, what) {
    const { status, note } = t;
    Object.assign(t, what); t.at = Date.now(); t.log ??= [];
    if (t.status !== status || t.note !== note || !t.log.length) t.log.push({ at: t.at, status: t.status, note: t.note !== note && t.note || '' });
    change();
  }
  const tell = text => { board.news = [...board.news, { id: (board.news.at(-1)?.id ?? 0) + 1, text, at: Date.now() }].slice(-5); change() };
  const keep = blob => { const name = `${++nth}.${blob.type.endsWith('wav') ? 'wav' : 'jpg'}`; files.set(name, blob); return name };

  const lines = t => t.split('\n');
  function difference(a, b) {
    const x = lines(a), y = lines(b), n = x.length, m = y.length, best = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1)), out = [];
    for (let i = n; i--;) for (let j = m; j--;) best[i][j] = x[i] === y[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
    for (let i = 0, j = 0; i < n || j < m;) if (i < n && j < m && x[i] === y[j]) { out.push([' ', x[i]]); i++; j++ } else if (j < m && (i === n || best[i][j + 1] > best[i + 1][j])) out.push(['+', y[j++]]); else out.push(['-', x[i++]]);
    return out;
  }
  const report = more => { try { parent.dispatchEvent(new parent.CustomEvent('wingman-try', { detail: more })) } catch { /* shown on its own */ } };

  /** The code with all wishes in it but those taken back; `ids`: what is new. */
  const compose = list => list.reduce((code, id) => wishes.get(id)?.edit(code) ?? code, source);
  async function prepare(t) {
    while (board.update.state === 'taking') await sleep(60);
    const { plan } = await ENGINE, ids = [...new Set([...board.update.tasks, t.id])], waiting = ids.map(task).filter(Boolean);
    const list = [...applied.filter(id => !waiting.some(w => w.id === id)), ...waiting.filter(w => !w.leaving).map(w => w.id)].sort((a, b) => a - b), text = compose(list);
    Object.assign(board.update, { state: 'building', kind: null, tasks: ids, error: null }); change();
    await sleep(500 / FAST);
    const made = (from, to, known) => plan([{ url: URL_, before: from, after: to }], new Map([[URL_, to]]), known);
    const forced = waiting.map(w => !w.leaving && wishes.get(w.id)?.restart).find(Boolean), p = forced ? { ok: false, why: forced } : made(running, text, fresh);
    const undo = p.ok ? made(text, running, p.fresh) : null;
    next = { list, text, kind: p.ok ? 'hot' : 'page', steps: p.steps, undo: undo?.ok ? undo.steps.filter(s => !s.look) : [], fresh: p.fresh };
    for (const w of waiting) if (w.status !== 'ready') step(w, { status: 'ready', note: p.ok ? '' : 'Needs the game to start again: press F9' });
    Object.assign(board.update, { state: 'ready', kind: next.kind, why: p.ok ? '' : p.why.replace(`${URL_}: `, '') }); change();
  }
  function taken(b) {
    const ids = board.update.tasks;
    const none = { state: 'none', kind: null, tasks: [], error: null, why: '' };
    if (b.ok) {
      const was = running, d = difference(was, next.text), plus = d.filter(l => l[0] === '+').length, minus = d.filter(l => l[0] === '-').length, names = [];
      running = next.text; fresh = next.kind === 'page' ? new Map() : next.fresh; applied = next.list;
      for (const id of ids) { const t = task(id); if (!t) continue; names.push(t.text);
        if (t.leaving) { board.shipped = board.shipped.filter(s => s.task !== id); step(t, { status: 'back', note: '' }) }
        else { board.shipped.push({ task: id, at: Date.now(), took: Date.now() - t.born, plus, minus }); step(t, { status: 'in', note: '' }) } }
      Object.assign(board.update, none); change();
      report({ what: names.join(', '), lines: d });
    } else if (b.broke) {
      Object.assign(board.update, none);
      for (const id of ids) { const t = task(id), w = wishes.get(id); if (!t) continue;
        if (!w?.repair) { step(t, { status: 'no', note: 'It broke the game' }); continue }
        step(t, { status: 'working', note: `It failed: ${String(b.broke).replace(/ \(.*/, '')}. Repairing it` });
        wishes.set(id, { edit: w.repair }); queue.push(async () => { await sleep(2600 / FAST); if (task(id)) { step(t, { status: 'checking', note: '' }); await prepare(t) } }); work() }
      change();
    } else { // it did not go into the running game: the game starts again for it
      next.kind = 'page'; Object.assign(board.update, { state: 'ready', kind: 'page', why: String(b.error ?? '') }); change();
    }
  }

  // ---------- the agent: one wish after the other, as a real one does it ----------
  const queue = [];
  let busy = false;
  async function work() {
    if (busy) return;
    busy = true;
    for (;;) {
      const job = queue.shift();
      if (job) { try { await job() } catch (e) { console.error(e) } continue }
      const t = board.tasks.filter(t => t.status === 'waiting').sort((a, b) => (b.first ?? 0) - (a.first ?? 0) || a.id - b.id)[0];
      if (!t) break;
      try { await build(t) } catch (e) { console.error(e); step(t, { status: 'no', note: 'That did not work here' }) }
    }
    busy = false;
  }
  const short = s => { s = s.trim().replace(/[.!]+$/, ''); return s ? s[0].toUpperCase() + s.slice(1, 48) + (s.length > 48 ? '…' : '') : '' };
  async function build(t) {
    const n = notes.get(t.from), there = () => board.tasks.includes(t);
    if (!t.raw) t.raw = true;
    await sleep(700 / FAST); if (!there()) return;
    const at = n.kind === 'picture' ? await marked(n) : null;
    let words = n.text;
    if (!words && n.voice) { words = n.heard = 'Three shots at once, and the ship is gold'; tell(`This page does not listen. Let us say you said: “${words}”`) }
    else if (!words && n.kind === 'video') { words = n.heard = 'The ship leaves a rainbow trail'; tell(`Your agent would get ${n.pictures.length} pictures of that moment. Let us say you meant: “${words}”`) }
    else if (!words && at) words = n.heard = 'A boss here';
    step(t, { status: 'working', text: short(words || 'Your drawing'), raw: false, note: 'Reading game.js' });
    let w = understand(words, at);
    if (!w) {
      const choices = IDEAS.filter(i => !board.tasks.some(o => o.text === i && o.status === 'in')).slice(0, 3);
      if (!choices.length) return step(t, { status: 'no', note: 'No real agent is connected here, and this one does not know that wish' });
      const q = { id: ++board.last + 1000, text: 'This page has no real agent, only a script that does not know that wish. What shall it build instead?', choices, task: t.id, answer: null };
      board.questions.push(q); step(t, { status: 'asked', note: '' });
      await new Promise(done => { gone.set(t.id, done) });
      if (!there()) return;
      w = understand(q.answer, at); step(t, { status: 'working', text: q.answer, note: 'Reading game.js' });
    }
    wishes.set(t.id, w);
    await sleep(1500 / FAST); if (!there()) return;
    step(t, { note: 'Editing game.js' });
    await sleep(2300 / FAST); if (!there()) return;
    if (compose([...applied, t.id]) === compose(applied)) return step(t, { status: 'no', note: 'That is in the game already' });
    step(t, { status: 'checking', note: '' });
    await prepare(t);
    // a change that goes in by itself is in before the next begins
    for (let i = 0; i < 40 && board.update.kind === 'hot' && board.update.state !== 'none'; i++) await sleep(100);
  }
  const gone = new Map(); // task -> ends the waiting for an answer when the task is taken off the list

  /** Where the marks are: the two pictures, with and without them, are compared. */
  async function marked(n) {
    if (n.pictures.length < 2) return null;
    const [a, b] = await Promise.all(n.pictures.slice(0, 2).map(p => createImageBitmap(p.blob))), w = 160, h = Math.round(160 * a.height / a.width);
    const [x, y] = [a, b].map(i => { const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0, w, h); return g.getImageData(0, 0, w, h).data });
    let l = w, r = 0, t = h, d = 0;
    for (let i = 0; i < w * h; i++) if (Math.abs(x[i * 4] - y[i * 4]) + Math.abs(x[i * 4 + 1] - y[i * 4 + 1]) + Math.abs(x[i * 4 + 2] - y[i * 4 + 2]) > 90) { const u = i % w, v = i / w | 0; l = Math.min(l, u); r = Math.max(r, u); t = Math.min(t, v); d = Math.max(d, v) }
    return r < l ? null : { x: (l + r + 1) / 2 / w, y: (t + d + 1) / 2 / h, r: Math.max(0.05, Math.min(r - l, d - t) / 2 / h * 0.8) };
  }

  const OVER = ['in', 'no', 'back'], no = status => { throw Object.assign(new Error('no'), { status }) };
  const api = {
    file: b => ({ file: keep(b) }),
    note(b) {
      const id = notes.size + 1, pictures = (b.pictures ?? []).map((p, i) => ({ file: `p${i + 1}.jpg`, blob: files.get(p.file) })).filter(p => p.blob);
      if (b.kind === 'look') return { id };
      const n = { id, kind: b.kind, text: String(b.text ?? ''), heard: '', voice: b.voice ? 'voice.wav' : null, pictures };
      notes.set(id, n);
      const t = { id: ++board.last, text: n.text || (n.voice ? 'Your voice note' : `Your ${n.kind}`), status: 'waiting', who: '', model: '', note: '', commits: [], born: Date.now(), from: id, raw: true };
      board.tasks.push(t); step(t, {}); work();
      return { id };
    },
    answer(b) { const q = board.questions.find(q => q.id === b.question) ?? no(404); q.answer = b.choice; change(); gone.get(q.task)?.(); return {} },
    back(b) { const t = task(b.task) ?? no(404); t.leaving = true; step(t, { status: 'checking', note: 'Taking it back' }); queue.push(async () => { await sleep(900 / FAST); if (task(t.id)) await prepare(t) }); work(); return {} },
    remove(b) {
      const off = b.done ? board.tasks.filter(t => OVER.includes(t.status)) : [task(b.task) ?? no(404)];
      board.tasks = board.tasks.filter(t => !off.includes(t)); board.questions = board.questions.filter(q => !off.some(t => t.id === q.task));
      for (const t of off) gone.get(t.id)?.();
      const rest = board.update.tasks.filter(id => task(id));
      if (board.update.state === 'ready' && rest.length < board.update.tasks.length) {
        Object.assign(board.update, { state: 'none', kind: null, tasks: [] }); next = null;
        for (const id of rest) queue.push(() => prepare(task(id)));
        if (rest.length) work();
      }
      change(); return {};
    },
    first(b) { const t = task(b.task) ?? no(404); t.first = Date.now(); change(); return {} },
    take() {
      if (board.update.state !== 'ready' || !next) return { plan: null };
      board.update.state = 'taking'; change();
      return { plan: next.kind === 'hot' ? { kind: 'hot', patches: { steps: next.steps, styles: [], undo: next.undo } } : { kind: 'page', seat: location.origin, url: new URL('game.html', location.href).pathname } };
    },
    taken(b) { if (board.update.state === 'taking') taken(b); return {} },
    given(b) { const n = notes.get(task(b.task)?.from) ?? no(404); return { kind: n.kind, text: n.text, heard: n.heard, voice: null, count: n.pictures.length, pictures: n.pictures.slice(0, 8).map(p => p.file) } },
  };

  // ---------- in place of the way to the server ----------
  const real = window.fetch.bind(window), API = '/wingman/api/';
  window.fetch = async (url, o = {}) => {
    if (typeof url !== 'string' || !url.startsWith(API)) return real(url, o);
    const u = new URL(url, location.href), name = u.pathname.slice(API.length);
    if (name === 'sent') { const p = notes.get(Number(u.searchParams.get('note')))?.pictures.find(p => p.file === u.searchParams.get('file')); return p ? new Response(p.blob) : new Response('', { status: 404 }) }
    try { return Response.json(clone(api[name](o.body instanceof Blob ? o.body : JSON.parse(o.body ?? '{}')))) } catch (e) { return new Response('{}', { status: e.status ?? 500 }) }
  };
  window.EventSource = class { static CLOSED = 2; readyState = 1; constructor() { live.add(this); setTimeout(change) } addEventListener() { } close() { live.delete(this) } };
  localStorage.setItem('wingman-auto', 'on'); localStorage.setItem('wingman-voice-call', 'off');

  window.wingmanTry = {
    keep,
    /** The game's code with the engine's hooks, as an address: what runs now, or what is just being loaded. */
    async module() {
      source ||= (await SOURCE).replaceAll('\r\n', '\n'); running ||= source;
      const { serve } = await ENGINE, text = board.update.state === 'taking' && next ? next.text : running;
      return URL.createObjectURL(new Blob([serve(URL_, text), `\n//# sourceURL=${URL_}`], { type: 'text/javascript' }));
    },
    shot: () => new Promise(done => { const c = document.querySelector('#games iframe:not(.behind)')?.contentDocument?.querySelector('canvas'); c ? c.toBlob(done, 'image/jpeg', 0.7) : done(null) }),
    understand, board, code: () => running,
  };
})();
