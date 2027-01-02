// Wingman's page: the game in a frame, and over it the panel, the drawing and the texts. See ../HOW.md.
// The functions at the top need no browser and are tested on their own.
import { COLOURS, Sheet } from './draw.js';

export const KEYS = { F1: 'text', F2: 'picture', F3: 'voice', F4: 'video', F8: 'panel', F9: 'update', F6: 'choice', F7: 'choice', F10: 'choice' };
const CHOICE = ['F6', 'F7', 'F10'];
export const seats = port => [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
/** A plan's address, only when it really is one of the two seats; else null. */
export function seatUrl(plan, port) {
  if (!seats(port).includes(plan?.seat) || typeof plan.url !== 'string' || !plan.url.startsWith('/')) return null;
  const u = new URL(plan.url, plan.seat);
  return u.origin === plan.seat && !/^\/wingman(\/|$)/.test(u.pathname) ? u.href : null;
}
export const open = board => (board?.questions || []).filter(q => q.answer === undefined || q.answer === null || q.answer === '');
/** The words on the badge; empty: no badge. */
export function badge(board, loading) {
  const lines = [], asked = open(board).length;
  if (loading) lines.push(loading === 'loaded' ? 'F9  Update now' : 'Loading update');
  else if (board?.update?.state === 'ready') lines.push(board.update.kind === 'page' && !board.carries ? 'F9  Update: starts the game again' : 'F9  Update ready');
  else if (board?.update?.state === 'failed') lines.push('F8  Update failed');
  if (asked) lines.push(asked === 1 ? 'F8  A question' : `F8  ${asked} questions`);
  if (board?.waiting?.on) lines.push('F8  The agent waits');
  return lines.join('\n');
}
const ORDER = ['asked', 'ready', 'checking', 'working', 'waiting', 'back', 'in', 'no'];
export const WORDS = { waiting: 'Waiting', working: 'Working', checking: 'Checking', ready: 'Ready', in: 'In the game', back: 'Taken back', asked: 'Asks you', no: 'Not done' };
/** What needs the owner first, then the newest. */
export const sorted = tasks => [...(tasks || [])].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || (b.first || 0) - (a.first || 0) || Number(b.id) - Number(a.id));
// ---- what stands over the game all the time ----
const STAGES = { waiting: 0, working: 1, asked: 1, checking: 2, ready: 3, in: 4 };
const BUSY = ['asked', 'ready', 'checking', 'working', 'waiting'];
/** How long, in a word: 40 s, 3 min, 2 h. */
export const ago = ms => ms < 60000 ? `${Math.max(0, Math.floor(ms / 1000))} s` : ms < 3600000 ? `${Math.floor(ms / 60000)} min` : `${Math.floor(ms / 3600000)} h`;
/** The rows over the game: all that goes on, at most 6, and the last two that are done. `since(task)`: when its stage began. */
export function jobs(board, now, since = t => t.at) {
  const tasks = sorted(board?.tasks), busy = tasks.filter(t => BUSY.includes(t.status)), done = tasks.filter(t => !BUSY.includes(t.status)).sort((a, b) => b.at - a.at);
  const rows = [...busy.slice(0, 6), ...done.slice(0, 2)].map(t => ({
    id: t.id, status: Object.hasOwn(WORDS, t.status) ? t.status : 'waiting', text: t.text, stage: STAGES[t.status] ?? 0,
    raw: !!t.raw, word: t.raw && t.status === 'waiting' ? 'Your note' : WORDS[t.status] || t.status, time: BUSY.includes(t.status) && since(t) ? ago(now - since(t)) : '',
    who: [t.who || (t.status === 'waiting' ? '' : 'Agent'), t.model].filter(Boolean).join(' · '), note: BUSY.includes(t.status) ? t.note || '' : '',
  }));
  return { rows, more: Math.max(0, busy.length - 6) };
}
/** Who can work here and what each does now: a task without a model is the main chat's, whose model stands first. */
export function crew(board) {
  const names = board?.models || [], first = s => String(s || '').trim().toLowerCase().split(/\s+/)[0], all = names.map((name, i) => ({ name, main: i === 0, does: [] }));
  for (const t of sorted(board?.tasks)) if (['working', 'checking', 'asked'].includes(t.status)) (all.find(m => t.model && first(m.name) === first(t.model)) ?? all[0])?.does.push(t);
  return all;
}
/** What came into the game since midnight: [value, what it is] each. */
export function stats(board, now) {
  const from = new Date(now).setHours(0, 0, 0, 0), day = (board?.shipped || []).filter(s => s.at >= from), took = day.map(s => s.took).filter(t => t > 0).sort((a, b) => a - b), sum = k => day.reduce((n, s) => n + (s[k] || 0), 0);
  const out = [[String(day.length), 'in today']];
  if (took.length) out.push([ago(took[took.length >> 1]), 'typical'], [ago(took[0]), 'fastest']);
  if (sum('plus') + sum('minus')) out.push([`+${sum('plus')} \u2212${sum('minus')}`, 'lines']);
  return out;
}
/** A moment to change the page in: not in a fight, not while the game says no. */
export const calm = s => !s || !s.shooting && !s.busy;
export const hotDone = reply => !!reply && reply.ok === true && !(reply.missed || []).length;

const LONGEST = 60, LOAD = 180000;

function start() {
  const meta = n => document.querySelector(`meta[name="wingman-${n}"]`).content;
  const SECRET = meta('secret'), GAME = meta('game'), PORT = meta('port');
  const $ = id => document.getElementById(id);
  // the times a test makes shorter
  const wait = { load: LOAD, longest: LONGEST, ...window.__wingmanTimes };
  let board = { tasks: [], questions: [], update: { state: 'none' }, waiting: {}, usage: {}, ears: 'off' };
  let current = null, coming = null, mode = null, held = false, panel = false, taking = false, comingReady = false, now = null, serial = 0;
  const asks = new Map(), loads = new Map();
  const records = import('./record.js').then(m => m.makeRecorder({
    secret: SECRET,
    mic: () => localStorage.getItem('wingman-mic') || '',
    on: e => {
      if (e.type === 'mic' && e.loudest < 0.04) toast(`I heard nothing. Microphone: ${e.name || 'unknown'}. Choose another in F8.`, 9000);
      if (e.type === 'nomic') toast('No microphone: pictures only', 4000);
    },
  }));
  records.catch(() => {});

  // ---- the frames ----
  const originOf = frame => new URL(frame.src).origin;
  const send = (frame, t, more = {}) => frame?.contentWindow?.postMessage({ wingman: 1, t, ...more }, originOf(frame));
  /** Sends `t` and waits for the frame's `reply` with the same id; null when none comes in time. */
  function ask(frame, t, more, reply, ms) {
    const id = ++serial;
    return new Promise(done => {
      const end = value => { asks.delete(id); clearTimeout(timer); done(value) };
      const timer = setTimeout(() => end(null), ms);
      asks.set(id, { frame, reply, end });
      send(frame, t, { id, ...more });
    });
  }
  /** `seconds`: how long the clip was that just ended; the course is told in its time, else as "so long ago". At most 40 lines. */
  const state = (seconds = 0, brief = false) => ask(current, 'state?', { brief }, 'state', brief ? 300 : 3000).then(m => {
    const s = m?.state;
    if (!s) return null;
    if (Array.isArray(s.track)) {
      const all = s.track.filter(t => t.ago <= (seconds ? seconds * 1000 + 500 : 10000)), step = Math.ceil(all.length / 40) || 1;
      s.track = all.filter((_, i) => (all.length - 1 - i) % step === 0).map(t => `${seconds ? `at ${Math.max(0, seconds - t.ago / 1000).toFixed(1)} s` : `${(t.ago / 1000).toFixed(1)} s ago`}: ${t.text}`);
    }
    return s;
  });
  /** `settings`: what the page finds in its localStorage from its first script on. */
  function frameFor(url, behind, settings) {
    const f = document.createElement('iframe');
    f.allow = 'autoplay; microphone; fullscreen; gamepad; pointer-lock; clipboard-write; screen-wake-lock';
    f.allowFullscreen = true;
    f.title = 'The game';
    if (behind) f.className = 'behind';
    if (settings) f.name = 'wingman:' + JSON.stringify(settings);
    f.src = url;
    $('games').append(f);
    return f;
  }
  // the game asks, the whole page goes: so what Wingman shows lies over the game there too
  function fullScreen(on) {
    if (!on) return void (document.fullscreenElement && document.exitFullscreen().catch(() => { }));
    // with Escape and Ctrl+W for the page, as the games want it; a browser that refuses keeps its own way
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => navigator.keyboard?.lock?.(['Escape', 'KeyW', 'KeyT', 'KeyN', 'KeyR'])).catch(() => { });
  }
  document.addEventListener('fullscreenchange', () => {
    const on = !!document.fullscreenElement;
    if (!on) navigator.keyboard?.unlock?.();
    for (const f of [current, coming]) if (f) send(f, 'full', { on });
  });
  addEventListener('message', e => {
    const m = e.data;
    if (!m || m.wingman !== 1 || !seats(PORT).includes(e.origin)) return;
    const frame = [current, coming].find(f => f && e.source === f.contentWindow);
    if (!frame || e.origin !== originOf(frame)) return;
    if (m.t === 'hello') api('opened', { seat: e.origin, path: String(m.path ?? '') }).catch(() => { });
    if (m.t === 'hello') send(frame, 'full', { on: !!document.fullscreenElement });
    if (m.t === 'full' && frame === current) return void fullScreen(!!m.on);
    const asked = asks.get(m.id);
    if (asked && asked.frame === frame && asked.reply === m.t) return asked.end(m);
    if (frame === coming) {
      if (m.t === 'ready') loads.get(frame)?.(null);
      // a picture or a sound that is missing does not stop a new version, a broken script does
      if (m.t === 'error' && !/^could not load (?!\S+\.js)/.test(m.text)) loads.get(frame)?.(String(m.text || 'error').slice(0, 500));
      return;
    }
    if (m.t === 'mouse' && m.on) $('go').hidden = true;
    if (m.t === 'key' && Object.hasOwn(KEYS, m.code)) { $('go').hidden = true; press(m.code) }
    if ((m.t === 'hello' || m.t === 'ready') && held) send(current, 'hold', { on: true, pause: !board.online });
  });
  const toGame = () => { current.focus(); current.contentWindow?.focus() };
  /** The game gets no keys and no mouse while the owner draws, writes or reads the panel; the match goes on. */
  function hold() {
    const on = !!mode || panel;
    if (on !== held) { held = on; send(current, 'hold', { on, pause: !board.online }) }
  }

  // ---- Wingman ----
  async function api(path, body, type) {
    const headers = { 'x-wingman': SECRET, 'content-type': type || 'application/json' };
    const r = await fetch('/wingman/api/' + path, { method: 'POST', headers, body: type ? body : JSON.stringify(body) });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.json();
  }
  const upload = async blob => (await api('file', blob, blob.type)).file;
  const jpeg = canvas => new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(new Error('no picture')), 'image/jpeg', 0.9));

  let toastTimer = 0;
  function toast(text, ms = 2200) {
    $('toast').textContent = text; $('toast').hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true }, ms);
  }

  // ---- the board ----
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  };
  const button = (text, run, cls) => {
    const b = el('button', cls, text);
    b.type = 'button';
    b.onclick = async () => {
      b.disabled = true;
      try { await run() } catch { toast('That did not work'); b.disabled = false }
    };
    return b;
  };
  function card(cls, ...children) { const c = el('div', 'card ' + cls); c.append(...children); return c }
  const LABELS = { F1: 'Text', F2: 'Draw', F3: 'Voice', F4: 'Video', F8: 'Tasks', F9: 'Update' };
  // since when a task is at its stage: the board says only when it last changed at all
  const stages = new Map();
  const since = t => {
    const s = stages.get(t.id);
    if (s?.status === t.status) return s.at;
    stages.set(t.id, { status: t.status, at: t.at });
    return t.at;
  };
  let shooting = false;
  function hud() {
    $('hud').hidden = panel || shooting;
    $('own-keys').replaceChildren(...Object.entries(board.keys ?? {}).flatMap(([k, text]) => [el('kbd', '', k), ` ${text.toLowerCase()} `])); // the game's own
    if ($('hud').hidden) return;
    const ready = board.update?.state === 'ready' && !coming, ask = open(board).length || board.waiting?.on;
    $('keys').replaceChildren(...Object.entries({ ...LABELS, ...board.keys }).sort(([a], [b]) => a.slice(1) - b.slice(1)).map(([k, text]) => {
      const e = el('span', k === 'F9' && ready || k === 'F8' && ask ? 'now' : '');
      e.append(el('b', '', k), text);
      return e;
    }));
    $('stats').replaceChildren(...stats(board, Date.now()).map(([n, what]) => { const e = el('span'), b = el('b');
      // lines that came are green, lines that went are red
      n.split(/(?= \u2212)/).forEach(part => b.append(/^ ?[+\u2212]/.test(part) ? el('u', part[0] === '+' ? 'plus' : 'minus', part) : part));
      e.append(b, what); return e;
    }));
    // a line for each model at work; the free ones share the last
    const team = crew(board), free = team.filter(m => !m.does.length), line = (cls, name, text, more) => { const e = el('div', cls); e.append(el('i'), el('b', '', name), el('span', '', text)); if (more) e.append(el('em', '', more)); return e };
    $('crew').replaceChildren(...team.filter(m => m.does.length).map(m => line(m.does[0].status, m.name, `${WORDS[m.does[0].status]}: ${m.does[0].text}`, m.does.length > 1 ? `+${m.does.length - 1}` : '')),
      ...(free.length ? [board.listening ? line('free', free.map(m => m.name).join(', '), 'listens') : line('gone', 'No agent listens', 'say "start wingman" to yours')] : []));
    // the oldest question first, its choices on keys: the mouse belongs to the game
    $('asks').replaceChildren(...open(board).slice(0, 1).map(q => {
      const e = el('div', 'ask'), row = el('div'), choices = q.choices || [];
      choices.slice(0, CHOICE.length).forEach((c, i) => { const s = el('span'); s.append(el('b', '', CHOICE[i]), c); row.append(s) });
      if (choices.length > CHOICE.length) row.append(el('span', '', 'F8 for more'));
      e.append(el('p', '', q.text), row);
      return e;
    }));
    const { rows, more } = jobs(board, Date.now(), since), list = rows.map(r => {
      // one line: the stage as four sectors, what and how far, who, since when
      const bar = el('i'), what = el('span', r.raw ? 'raw' : '', r.text), e = el('div', 'job ' + r.status);
      for (let n = 1; n <= 4; n++) bar.append(el('u', n <= r.stage ? 'on' : ''));
      what.append(el('small', '', r.note || (r.status === 'in' ? '' : r.word)));
      e.append(bar, what, el('em', '', r.who), el('b', '', r.time || (r.status === 'in' ? 'In' : '')));
      return e;
    });
    if (board.update?.state === 'building') list.unshift(el('div', 'job line', 'Building the update'));
    if (more) list.push(el('div', 'job line', `${more} more in F8`));
    $('helpers').replaceChildren(...list);
  }
  setInterval(() => { if ((board.tasks || []).some(t => BUSY.includes(t.status))) hud() }, 5000);
  function render() {
    hud();
    const words = badge(board, coming && (comingReady ? 'loaded' : true));
    $('badge-open').textContent = words;
    $('badge').hidden = panel || !words;
    $('load').hidden = !coming;
    $('badge').classList.toggle('loading', !!coming);
    if (!panel) return;
    const ears = { ready: 'Voice on', loading: 'Voice loading', off: 'Voice off' };
    $('ears').textContent = ears[board.ears] || ears.off;
    $('ears').className = 'chip' + (board.ears === 'ready' ? ' on' : '');
    $('usage').textContent = board.usage?.text || '';
    const all = board.tasks || [], done = all.filter(t => !BUSY.includes(t.status)).length;
    $('count').textContent = `${all.length - done} open, ${done} done`;
    $('clear').hidden = !done;
    const list = [], u = board.update || {};
    if (board.waiting?.on) list.push(card('waits', el('p', '', 'The agent waits in the app'), el('small', '', board.waiting.text)));
    for (const q of open(board)) {
      const row = el('div', 'row');
      for (const c of q.choices || []) row.append(button(c, () => api('answer', { question: q.id, choice: c })));
      list.push(card('call question', el('p', '', q.text), row));
    }
    if (coming) list.push(card('', el('p', '', 'Loading the update. Play on.')));
    else if (u.state === 'ready') list.push(card('call update', el('p', '', u.kind === 'page' && !board.carries ? 'Update ready. It starts the game again.' : 'Update ready'), u.why ? el('small', '', u.why) : '', button('Take it  (F9)', take)));
    else if (u.state === 'building') list.push(card('', el('p', '', 'Building an update')));
    else if (u.state === 'failed') list.push(card('', el('p', '', 'Update failed'), el('small', '', u.error)));
    for (const t of sorted(board.tasks)) {
      const top = el('div', 'row');
      top.append(el('span', 'chip ' + (ORDER.includes(t.status) ? t.status : ''), WORDS[t.status] || t.status), el('span', 'who', [t.who, t.model].filter(Boolean).join(' · ')));
      const name = el('button', 'name' + (t.raw ? ' raw' : ''), t.text), c = card('task', name, top), does = top;
      name.type = 'button'; name.setAttribute('aria-expanded', String(opened === t.id)); name.onclick = () => { opened = opened === t.id ? null : t.id; render(); $('board').querySelector(`[data-id="${t.id}"] .name`)?.focus() }; // stage, helper and buttons on one line
      c.dataset.id = t.id;
      if (t.note) c.append(el('small', '', t.note));
      if (t.status === 'waiting') does.append(button('Do first', () => api('first', { task: t.id })));
      if (t.status === 'in') does.append(button('Take back', () => api('back', { task: t.id })));
      if (['working', 'checking', 'asked', 'ready'].includes(t.status)) does.append(sure === t.id
        ? button('Really stop?', () => { sure = null; return api('remove', { task: t.id }) }, 'stop')
        : button('Stop', () => { sure = t.id; setTimeout(() => { if (sure === t.id) { sure = null; render() } }, 4000); render() }));
      else does.append(button('Remove', () => api('remove', { task: t.id })));
      if (opened === t.id) c.append(details(t));
      list.push(c);
    }
    if (!list.length) list.push(card('', el('p', '', 'Nothing yet. Press F1 to write or F2 to draw.')));
    $('board').replaceChildren(...list);
  }
  // ---- a task that is open in the panel: what the owner sent for it, and what happened since ----
  let opened = null;
  const givens = new Map(); // note -> its element, made once: a recording goes on playing while the board changes
  async function sent(note, name) {
    const r = await fetch(`/wingman/api/sent?note=${note}&file=${encodeURIComponent(name)}`, { headers: { 'x-wingman': SECRET } });
    if (!r.ok) throw new Error('no file');
    return URL.createObjectURL(await r.blob());
  }
  function given(t) {
    if (givens.has(t.from)) return givens.get(t.from);
    const box = el('div', 'given');
    givens.set(t.from, box);
    api('given', { task: t.id }).then(async n => {
      const words = [n.text, n.heard].filter(Boolean).join('\n');
      box.append(el('p', '', words || (n.voice ? 'No words were heard' : 'No words, only the picture')));
      const row = el('div', 'shots');
      if (n.pictures.length) box.append(row);
      if (n.voice) { const a = el('audio'); a.controls = true; a.preload = 'none'; box.append(a); sent(t.from, n.voice).then(u => { a.src = u }, () => a.remove()) }
      for (const p of n.pictures) {
        const src = await sent(t.from, p).catch(() => null), b = el('button'), i = el('img');
        if (!src) continue;
        b.type = 'button'; b.title = 'Larger'; i.alt = 'Your picture'; i.src = src; b.append(i); row.append(b);
        b.onclick = () => { $('big').firstElementChild.src = src; $('big').hidden = false };
      }
      if (n.count > n.pictures.length) box.append(el('small', '', `${n.pictures.length} of ${n.count} pictures`));
    }).catch(() => { givens.delete(t.from); box.replaceChildren(el('small', '', 'What you sent is not there any more')) });
    return box;
  }
  $('big').onclick = () => { $('big').hidden = true };
  addEventListener('keydown', e => { if (e.code === 'Escape' && !$('big').hidden) { $('big').hidden = true; e.stopImmediatePropagation(); e.preventDefault() } }, true);
  function details(t) {
    const box = el('div', 'more');
    if (t.from) box.append(el('h2', '', 'You sent'), given(t));
    const log = el('ol');
    for (const s of t.log || []) { const e = el('li', s.status); e.append(el('time', '', new Date(s.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })), el('span', '', s.note || WORDS[s.status] || s.status)); log.append(e) }
    box.append(el('h2', '', 'Progress'), log);
    if (t.commits?.length) box.append(el('small', '', `${t.commits.length === 1 ? 'Change' : 'Changes'} ${t.commits.join(' ')}`));
    return box;
  }
  /** The microphones, once Chrome tells their names: it does after the first recording. */
  async function mics() {
    const all = (await navigator.mediaDevices?.enumerateDevices().catch(() => []) || []).filter(d => d.kind === 'audioinput' && d.label && d.deviceId !== 'communications');
    $('mics').hidden = !all.length;
    $('mic').replaceChildren(...all.map(d => { const o = el('option', '', d.label); o.value = d.deviceId; return o }));
    $('mic').value = localStorage.getItem('wingman-mic') || 'default';
  }
  $('mic').onchange = () => localStorage.setItem('wingman-mic', $('mic').value);
  // only F8 and its button open it; `sure`: the task whose Stop was pressed once
  let sure = null, askedAt = 0;
  function showPanel(on) {
    panel = on;
    $('panel').hidden = !on; $('big').hidden = true;
    hold(); render();
    if (on) mics();
    if (on) { window.focus(); $('close').focus() } else toGame();
  }
  const live = new EventSource('/wingman/api/live?key=' + encodeURIComponent(SECRET));
  let told = null, asked = 0, noticeTimer = 0;
  function notice(text) {
    $('notice-text').textContent = text; $('notice').hidden = false;
    clearTimeout(noticeTimer); noticeTimer = setTimeout(() => { $('notice').hidden = true }, wait.notice || 8000);
  }
  live.onmessage = e => {
    board = JSON.parse(e.data);
    // only what is new: a page loaded again does not tell it all once more
    const last = board.news?.at(-1);
    if (last && told !== null && last.id > told) notice(last.text);
    told = last?.id ?? 0;
    // a question that has only just come to the top is not answered by a key meant for the one before
    const q = open(board)[0]?.id ?? 0;
    if (q !== asked) { asked = q; askedAt = performance.now() }
    render();
    byItself();
  };
  // the chat asks what the owner sees right now: it speaks with them by voice
  live.addEventListener('look', e => look(JSON.parse(e.data).id));
  live.onerror = () => { if (live.readyState === EventSource.CLOSED) toast('Wingman is gone. Reload the page.', 600000) };

  // ---- picture and text ----
  let note = null;
  const sheet = new Sheet($('canvas'), (x, y, done) => {
    const box = $('mark');
    box.hidden = false; box.value = '';
    box.style.left = Math.min(x, innerWidth - 300) + 'px'; box.style.top = y + 'px';
    box.style.color = sheet.colour;
    box.done = done;
    setTimeout(() => box.focus());
  });
  function markDone(keep) {
    const box = $('mark');
    if (box.hidden) return;
    box.hidden = true;
    if (keep) box.done(box.value);
    $('words').focus();
  }
  function choose() {
    for (const b of document.querySelectorAll('#tools [data-tool]')) b.classList.toggle('on', b.dataset.tool === sheet.tool);
    for (const b of document.querySelectorAll('#tools [data-colour]')) b.classList.toggle('on', COLOURS[b.dataset.colour] === sheet.colour);
  }
  choose();
  $('tools').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tool) sheet.tool = b.dataset.tool;
    if (b.dataset.colour) sheet.colour = COLOURS[b.dataset.colour];
    if (b.id === 'undo') sheet.undo();
    choose();
  });
  // the buttons never take the typing away
  $('tools').addEventListener('mousedown', e => e.preventDefault());
  $('mark').addEventListener('blur', () => markDone(true));

  /** The picture of the game: of the tab, and when that may not be recorded, the game's own canvas. */
  async function picture(ask) {
    // our own strip is not in the owner's picture: away with it, and two pictures later it is gone from the screen too
    shooting = true; hud();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    try { return await (await records).still({ ask }) } catch { return await framePicture() } finally { shooting = false; hud() }
  }
  async function framePicture() {
    const m = await ask(current, 'picture?', {}, 'picture', 4000);
    if (!m || typeof m.url !== 'string' || !m.url.startsWith('data:image/')) return null;
    const img = new Image();
    img.src = m.url;
    try { await img.decode() } catch { return null }
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    return c;
  }
  function writing(hint = 'What should change? Type, or F3 to talk') {
    $('line').hidden = false;
    $('words').value = ''; $('words').placeholder = hint; $('send').disabled = false;
    talkShows(); $('words').focus();
  }
  async function openNote(kind) {
    mode = kind;
    $('go').hidden = true; $('toast').hidden = true;
    hold();
    const mine = note = { kind, base: null, state: null };
    const [base, seen] = await Promise.all([kind === 'picture' ? picture(true) : null, state()]);
    if (note !== mine) return;
    mine.base = base; mine.state = seen;
    if (kind === 'picture' && !base) { toast('No picture, text only'); mine.kind = mode = 'text' }
    window.focus();
    if (mine.kind === 'picture') { sheet.show(base); $('draw').hidden = false }
    $('line').hidden = false;
    writing();
  }
  // ---- talking instead of typing: once to start, once more to stop, Enter sends; one may draw and type meanwhile ----
  function talkShows() {
    const t = note?.talk;
    $('talk').className = t ? 'on' : note?.voice || note?.kind === 'video' ? 'done' : '';
    $('talk').textContent = t ? `Stop  ${t.seconds}` : note?.kind === 'video' ? `Video, ${note.seconds} s` : note?.voice ? 'Voice is in' : 'Talk';
  }
  async function talk() {
    const mine = note;
    if (!mine || $('line').hidden || $('send').disabled) return;
    if (mine.talk) return hushed(mine);
    if (mine.kind === 'video' || rec) return;
    await mine.saving;
    if (note !== mine || mine.talk) return;
    mine.voice = null; // talking again: the new words instead of the old
    const t = mine.talk = { seconds: 0 };
    talkShows();
    t.started = records.then(r => r.voice.start()).then(() => {
      if (mine.talk !== t) return;
      t.timer = setInterval(() => { t.seconds++; if (t.seconds >= wait.longest) hushed(mine); if (note === mine) talkShows() }, 1000);
    });
    try { await t.started } catch {
      if (mine.talk === t) mine.talk = null;
      if (note === mine) { talkShows(); toast('The microphone did not start') }
    }
  }
  /** Ends the talking and keeps what was said with the note. */
  async function hushed(mine) {
    const t = mine.talk;
    if (!t) return mine.saving;
    mine.talk = null;
    return mine.saving = (async () => {
      try { await t.started } catch { return }
      clearInterval(t.timer);
      try { mine.voice = (await (await records).voice.stop()).file } catch { toast('The voice was not kept') }
      if (note === mine) talkShows();
    })();
  }
  $('talk').onclick = talk;

  function closeNote() {
    if (note) hushed(note); // the microphone never stays on
    note = null; mode = null;
    $('draw').hidden = $('line').hidden = $('mark').hidden = true;
    sheet.clear();
    hold(); toGame();
  }
  async function sendNote() {
    const mine = note;
    if (!mine || $('line').hidden || $('send').disabled) return;
    markDone(true);
    const text = $('words').value.trim();
    const pictures = [];
    if (mine.kind === 'text' && !text && !mine.talk && !mine.voice) return;
    $('send').disabled = true;
    try {
      const spoke = !!mine.talk;
      await hushed(mine);
      if (note !== mine) return;
      if (spoke && !mine.voice && !text) { $('send').disabled = false; return } // it said why; nothing to send yet
      const canvases = [];
      if (mine.clips) pictures.push(...mine.clips);
      if (mine.kind === 'picture') {
        if (sheet.marks.length) canvases.push(sheet.canvas);
        canvases.push(mine.base);
      }
      for (const c of canvases) pictures.push({ file: await upload(await jpeg(c)) });
      await api('note', { kind: mine.kind, text, pictures, state: mine.state, ...mine.voice && { voice: mine.voice } });
    } catch {
      $('send').disabled = false;
      return toast('Could not send. Try again.');
    }
    if (note === mine) closeNote();
    toast('Sent');
  }
  $('line').addEventListener('submit', e => { e.preventDefault(); sendNote() });
  $('cancel').onclick = closeNote;

  // ---- voice call: the owner talks to the chat in the app, Wingman keeps the last seconds ----
  const CALL = 'wingman-voice-call';
  let call = localStorage.getItem(CALL) === 'on', shared = false;
  /** Asks Chrome for the tab. Only ever from a key or a click of the owner, never from an event of the wingman. */
  async function share() {
    shared = true;
    if (!await (await records).ready()) toast('The tab is not shared');
  }
  function setCall(on) {
    call = on;
    localStorage.setItem(CALL, on ? 'on' : 'off');
    records.then(r => r.keep(on));
    if (on) share();
  }
  $('call').checked = call;
  $('call').onchange = () => setCall($('call').checked);
  if (call) records.then(r => r.keep(true));

  async function look(id) {
    try {
      // last() never asks; it gives nothing when the tab is not being kept
      const [kept, seen] = await Promise.all([records.then(r => r.last(8, 6)).catch(() => []), state()]);
      const pictures = [...kept];
      if (!pictures.length) {
        const canvas = await framePicture();
        if (canvas) pictures.push({ file: await upload(await jpeg(canvas)) });
      }
      await api('note', { kind: 'look', look: id, pictures, state: seen });
    } catch { toast('The agent could not look') }
  }

  // ---- voice and video ----
  let rec = null;
  async function record(kind) {
    if (rec) return stop();
    const mine = rec = { kind, seconds: 0, started: false, stopWanted: false };
    try { await (await records)[kind].start() } catch {
      rec = null;
      return toast(kind === 'voice' ? 'The microphone did not start' : 'The recording did not start');
    }
    mine.started = true; mine.began = performance.now();
    if (mine.stopWanted) return stop();
    $('rec').hidden = false; $('rec-time').textContent = '0';
    mine.timer = setInterval(() => {
      $('rec-time').textContent = String(++mine.seconds);
      if (mine.seconds >= wait.longest) stop();
    }, 1000);
  }
  async function stop() {
    const mine = rec;
    if (!mine) return;
    if (!mine.started) { mine.stopWanted = true; return }
    rec = null;
    clearInterval(mine.timer);
    $('rec').hidden = true;
    // nothing goes to the chat by itself: the box opens with the recording, Enter sends it, Escape throws it away
    const begun = note;
    if (!begun) { if (panel) { panel = false; $('panel').hidden = true; render() } mode = mine.kind; $('go').hidden = true; hold() }
    try {
      const [got, seen] = await Promise.all([(await records)[mine.kind].stop(), state((performance.now() - mine.began) / 1000)]);
      // record.js has uploaded them already
      const has = { voice: (mine.kind === 'voice' ? got.file : got.voice) || null, clips: got.pictures || [] };
      if (begun && note === begun) { Object.assign(begun, has); return talkShows() } // a picture or a text was begun meanwhile: it goes with that
      if (begun) return;
      note = { kind: mine.kind, base: null, state: seen, seconds: mine.seconds, ...has };
      window.focus();
      writing('Enter sends it, Escape throws it away. Add words if you like');
    } catch {
      if (!begun) { mode = null; hold(); toGame() }
      toast('The recording did not work');
    }
  }

  // ---- taking an update ----
  // By themselves: as soon as they are ready, a loaded one at a calm moment. Without the switch: on F9.
  const AUTO = 'wingman-auto';
  $('auto').checked = localStorage.getItem(AUTO) !== 'off';
  $('auto').onchange = () => { localStorage.setItem(AUTO, $('auto').checked ? 'on' : 'off'); byItself() };
  // a page that is not looked at makes no pictures, so a game in it never gets ready
  function byItself() { if ($('auto').checked && !document.hidden && (board.carries || board.update?.kind === 'hot')) take() }
  /** Until it is a good moment; F9 is one. `light`: over in the blink of an eye, so it may come while the player writes. */
  async function calmly(light) {
    let go = !board.carries || !$('auto').checked;
    now = () => { go = true };
    while (!go) {
      const s = await state(0, true);
      if (light ? !s?.shooting : !mode && !panel && !rec && !document.hidden && calm(s)) break;
      await new Promise(r => setTimeout(r, 200));
    }
    now = null;
  }
  document.addEventListener('visibilitychange', byItself);
  async function take() {
    if (now) return now();
    if (taking || board.update?.state !== 'ready') return;
    taking = true;
    const what = (board.tasks || []).filter(t => board.update.tasks?.includes(t.id)).map(t => t.text).join(', ').slice(0, 120);
    try {
      const url = (await state(0, true))?.url; // which match: the practice range is one of its own
      let { plan, ...plain } = await api('take', { url });
      plan ||= plain;
      if (!plan?.kind) return; // it is made anew, or Wingman has said already what went wrong
      if (plan.kind === 'hot') {
        // the game stands still while one writes: then nothing would be called, and nobody could tell whether it shows
        while (!board.online && (mode || panel)) await new Promise(r => setTimeout(r, 200));
        const reply = await ask(current, 'swap', { patches: plan.patches }, 'swapped', 10000);
        // what ran only while the page loaded will not run again: a page that brings the player over is loaded anew for it
        if (hotDone(reply) && !(board.carries && reply.once?.length)) {
          await api('taken', { ok: true, later: reply.later, called: reply.called, partly: reply.partly });
          return toast(`${what ? `In: ${what}` : 'Updated'}${reply.later?.length ? ' (shows when it is next used)' : ''}`, 3500);
        }
        if (reply?.broke) {
          await api('taken', { ok: false, broke: reply.broke, whole: !reply.missed?.length, error: reply.broke });
          return toast('That one broke the game, so it is out again. Play on.', 4000);
        }
        // nothing is loaded anew by itself: the round goes on with what is in it
        await api('taken', { ok: false, hot: false, error: !reply ? 'the game did not answer' : reply.missed.join(', ') || `${reply.once.join(', ')} ran only while the page loaded` });
        return board.carries || toast('This one needs the game to start again: F9', 5000);
      }
      if (plan.kind === 'line') {
        await calmly(true);
        const r = await ask(current, 'join', { to: plan.to, patches: plan.patches }, 'joined', 20000);
        if (r?.ok && !r.once?.length) { await api('taken', { ok: true, later: r.later, called: r.called, partly: r.partly }); return toast(what ? `In: ${what}` : 'Updated', 3500) }
        return void await api('taken', { ok: false, hot: false, error: r ? r.why || `${(r.once ?? []).join(', ')} ran only while the page loaded` : 'the game did not answer' });
      }
      await reload(plan, what);
    } catch { toast('The update did not work') } finally { taking = false; now = null; render(); byItself() }
  }
  /** The new version loads behind the one being played, then takes over its seat in the match. */
  async function reload(plan, what) {
    const url = seatUrl(plan, PORT);
    if (!url) {
      await api('taken', { ok: false, error: 'bad plan' });
      return toast('The update did not load');
    }
    coming = frameFor(url, true, (await ask(current, 'settings?', {}, 'settings', 1000))?.local);
    render();
    $('load').classList.remove('on'); void $('load').offsetWidth; $('load').classList.add('on');
    let timer;
    const failed = await new Promise(done => {
      loads.set(coming, done);
      timer = setTimeout(() => done('not ready in time'), wait.load);
    });
    clearTimeout(timer); loads.delete(coming);
    if (failed) {
      coming.remove(); coming = null; comingReady = false;
      await api('taken', { ok: false, error: failed });
      return toast('The update did not load. Play on.', 4000);
    }
    comingReady = true; render();
    await calmly();
    const seat = (await ask(current, 'leave', {}, 'seat', 3000))?.seat;
    const sat = seat ? await ask(coming, 'sit', { seat }, 'sat', 35000) : null;
    const old = current;
    const keys = (await ask(old, 'keys?', {}, 'keys', 200))?.keys;
    current = coming; coming = null; comingReady = false;
    current.className = '';
    old.remove();
    if (held) send(current, 'hold', { on: true, pause: !board.online });
    if (!mode && !panel) {
      toGame();
      send(current, 'on', { keys });
      // Chrome gives a new page the mouse only after a key or a click. Who plays presses one at once; only who does not is told.
      const mine = current;
      if (seat?.saved?.playing) setTimeout(async () => { if (current === mine && !mode && !panel && !(await state(0, true))?.mouse) $('go').hidden = false }, wait.go || 1500);
    }
    if (!sat?.ok) toast('Updated, but your place was lost', 4000);
    else toast(what ? `In: ${what}` : 'Updated', 3500);
    await api('taken', { ok: true });
  }

  // ---- keys: from the game and from the page itself ----
  function press(code) {
    const what = KEYS[code];
    if (Object.hasOwn(board.keys ?? {}, code)) {
      if (!mode) ask(current, 'game key', { code }, 'game key', 1000).then(m => toast(m?.said || 'Nothing happened'));
      return;
    }
    // after a reload the switch is still on, but Chrome needs a key before it shares the tab again
    if (call && !shared) share();
    if (what === 'voice' && mode && !rec) return void talk();
    if (what === 'voice' || what === 'video') return record(what);
    if (mode) return;
    if (what === 'choice') {
      const q = open(board)[0], c = q?.choices?.[CHOICE.indexOf(code)];
      if (c === undefined || performance.now() - askedAt < 700) return;
      askedAt = Infinity; // once
      api('answer', { question: q.id, choice: c }).then(() => toast(`You chose: ${c}`), () => { askedAt = 0; toast('That did not work') });
      return;
    }
    if (what === 'picture' || what === 'text') {
      if (panel) { panel = false; $('panel').hidden = true; render() }
      openNote(what);
    } else if (what === 'panel') showPanel(!panel);
    else if (what === 'update') take();
  }
  addEventListener('keydown', e => {
    if ((Object.hasOwn(KEYS, e.code) || Object.hasOwn(board.keys ?? {}, e.code)) && !(e.code === 'F5' && (e.ctrlKey || e.shiftKey))) {
      e.preventDefault();
      if (!e.repeat) press(e.code);
    } else if (e.code === 'Escape') {
      e.preventDefault();
      if (!$('mark').hidden) markDone(false);
      else if (mode) closeNote();
      else if (panel) showPanel(false);
    } else if (e.target === $('mark') && e.key === 'Enter') {
      e.preventDefault(); markDone(true);
    } else if (mode && $('mark').hidden && (e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
      e.preventDefault(); sheet.undo();
    } else if (mode && e.key === 'Enter' && !e.isComposing && e.target !== $('cancel')) {
      e.preventDefault(); sendNote();
    }
  });
  $('badge-open').onclick = () => showPanel(true);
  $('clear').onclick = () => api('remove', { done: true }).catch(() => toast('That did not work'));
  $('close').onclick = () => showPanel(false);

  current = frameFor(seats(PORT)[0] + meta('path'), false);
  current.addEventListener('load', toGame, { once: true });
  document.title = 'Wingman: ' + GAME;
}

if (typeof document !== 'undefined') start();
