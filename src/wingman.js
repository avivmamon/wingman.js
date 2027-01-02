#!/usr/bin/env node
// Wingman: started in a game's folder, it stands between the browser and the game's own dev server. See README.md.
//   node src/wingman.js [http://127.0.0.1:5173/]     (or "url" and "start" in wingman.json beside the game's package.json)
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as plain } from 'node:net';
import { join } from 'node:path';
import { DATA, ROOT, makeBoard, oneLine, readJson, slashes, writeWhole } from './board.js';
import { Refused, makeNotes, takeFile } from './notes.js';
import { makeProxy } from './proxy.js';
import { makeEars } from './ears.js';
import { makeGame } from './game.js';
import { makeUpdates } from './update.js';
import { about, loadPlugin } from './plugin.js';

/** The first free one from 8830 on, so that two games can be played side by side; WINGMAN_PORT is taken as it is. */
async function freePort() {
  if (Number(process.env.WINGMAN_PORT)) return Number(process.env.WINGMAN_PORT);
  for (let port = 8830; port < 8850; port++) if (await new Promise(ok => { const s = plain().once('error', () => ok(false)).listen(port, '127.0.0.1', () => s.close(() => ok(true))) })) return port;
  return 8830;
}
const PORT = await freePort();
const session = join(DATA, 'session.json');
const before = readJson(session, null);
const alive = pid => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } };
if (before?.pid && alive(before.pid)) {
  console.error(`Wingman runs for this game already: http://wingman.localhost:${before.port}/\n"wingman stop" ends it.`);
  process.exit(1);
}

const secret = randomBytes(24).toString('hex');
// the page and the API have a host of their own, so that no code in a game can read the secret; the other two show the games
const seats = { a: `http://127.0.0.1:${PORT}`, b: `http://localhost:${PORT}` };
const HOME = `http://wingman.localhost:${PORT}`, HOST = HOME.slice(7);
const HOSTS = [HOST, ...Object.values(seats).map(s => s.slice(7))];
const STATUS = ['waiting', 'working', 'checking', 'ready', 'in', 'back', 'asked', 'no'];

const wingman = makeBoard();
const { board } = wingman;
let game, plugin;
try { plugin = await loadPlugin(line => wingman.emit(line)); game = makeGame(PORT, plugin) } catch (e) { console.error(e.message); process.exit(1) }
const ears = makeEars(state => { board.ears = state; wingman.change() }, plugin.ears);
const notes = makeNotes(wingman, ears);
const updates = makeUpdates(wingman, seats, game, plugin);
const proxy = makeProxy(game, host => updates.seat(host), updates, Object.values(seats), plugin);
{ // what the page has to know of the game
  const { online, keys } = about();
  board.online = online === true; // others play on in it: nothing stands still while the player writes
  board.carries = plugin.carries === true;
  board.keys = Object.fromEntries(Object.entries(keys ?? {}).filter(([k]) => k === 'F5').map(([k, v]) => [k, oneLine(v, 12)])); // the one key that is free
}
const games = () => plugin.games?.() ?? [{ name: game.name, path: game.path }];

const same = key => typeof key === 'string' && key.length === secret.length && timingSafeEqual(Buffer.from(key), Buffer.from(secret));
const list = v => Array.isArray(v) ? v : [];

function send(res, status, body, type = 'application/json', more = {}) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...more });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}
const no = (status, text) => { throw new Refused(status, text) };

async function body(req) {
  const parts = [];
  let size = 0;
  for await (const d of req) {
    if ((size += d.length) > 1e6) no(413, 'too long');
    parts.push(d);
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') ?? {} } catch { return no(400, 'not JSON') }
}

const OVER = ['in', 'no', 'back']; // nobody works on these any more
const api = {
  note: b => notes.add(b),
  look: () => notes.look(),
  answer(b) {
    const q = board.questions.find(q => q.id === Number(b.question));
    if (!q) no(404, 'no such question');
    q.answer = oneLine(typeof b.choice === 'number' ? q.choices[b.choice] : b.choice);
    if (!q.answer) no(400, 'no choice');
    wingman.emit(`answer to question ${q.id}: "${q.answer}"`);
    wingman.change();
    return {};
  },
  back(b) {
    const t = wingman.task(b.task);
    if (!t) no(404, 'no such task');
    wingman.step(t, { note: 'to be taken back' });
    wingman.emit(`take back task ${t.id}`);
    wingman.change();
    return {};
  },
  /** The owner takes tasks off the list. What is still going on, the chat has to stop. */
  remove(b) {
    const tasks = b.done === true ? board.tasks.filter(t => OVER.includes(t.status)) : [wingman.task(b.task) ?? no(404, 'no such task')];
    for (const t of tasks) {
      if (t.status === 'waiting') wingman.emit(`removed task ${t.id}, not begun: "${oneLine(t.text, 80)}"`);
      else if (!OVER.includes(t.status)) wingman.emit(`stop task ${t.id} (${t.status}${t.who ? ', ' + t.who : ''}): "${oneLine(t.text, 80)}"${t.commits.length ? ' take out ' + t.commits.join(' ') : ''}`);
      if (t.status === 'ready') updates.drop(t.id);
    }
    board.tasks = board.tasks.filter(t => !tasks.includes(t));
    board.questions = board.questions.filter(q => !tasks.some(t => t.id === q.task));
    wingman.change();
    return {};
  },
  first(b) {
    const t = wingman.task(b.task) ?? no(404, 'no such task');
    t.first = Date.now();
    wingman.emit(`do task ${t.id} first: "${oneLine(t.text, 80)}"`);
    wingman.change();
    return {};
  },
  /** A page of the game begins in this seat. */
  opened(b) { const seat = Object.keys(seats).find(s => seats[s] === b.seat); if (seat) updates.opened(seat, String(b.path ?? '')); return {} },
  take: async b => ({ plan: await updates.take(String(b.url ?? '')) }),
  taken(b) { updates.taken(b.ok === true, oneLine(b.error), b); return {} },
  /** What the owner sent for this task. */
  given: b => notes.given((wingman.task(b.task) ?? no(404, 'no such task')).from) || no(404, 'nothing was sent for it'),
  models(b) {
    board.models = list(b.models).map(m => oneLine(m, 30)).filter(Boolean).slice(0, 8);
    wingman.change();
    return {};
  },
  task(b) {
    let t = b.id === undefined ? null : wingman.task(b.id);
    if (b.id !== undefined && !t) no(404, 'no such task');
    if (b.status !== undefined && !STATUS.includes(b.status)) no(400, 'status is one of ' + STATUS.join(', '));
    // the owner's note is on the list already, in their words: this is its real name. More tasks from one note are new ones
    if (!t) { const raw = board.tasks.filter(t => t.raw && (b.from === undefined || t.from === b.from)); t = b.from !== undefined || raw.length === 1 ? raw[0] ?? null : null }
    const what = {};
    if (!t && !oneLine(b.text)) no(400, 'a new task needs a text');
    for (const k of ['text', 'who', 'model', 'note']) if (b[k] !== undefined) what[k] = oneLine(b[k], 1000);
    if (what.text) what.raw = false; else delete what.text;
    if (b.status !== undefined) what.status = b.status;
    if (b.commits !== undefined) what.commits = list(b.commits).map(c => oneLine(c, 80));
    if (Number.isInteger(b.from)) what.from = b.from; // the owner's note it came from
    if (t) wingman.step(t, what); else t = wingman.add(what);
    wingman.change();
    return { id: t.id };
  },
  ask(b) {
    const choices = list(b.choices).map(c => oneLine(c, 200)).filter(Boolean);
    if (!oneLine(b.text) || !choices.length) no(400, 'a question needs a text and choices');
    const q = { id: Math.max(0, ...board.questions.map(q => q.id)) + 1, text: oneLine(b.text, 1000), choices, task: wingman.task(b.task)?.id ?? null, answer: null };
    board.questions.push(q);
    if (q.task) wingman.step(wingman.task(q.task), { status: 'asked' });
    wingman.change();
    return { id: q.id };
  },
  /** A word to the owner, shown over the game for a few seconds. */
  tell(b) {
    if (!oneLine(b.text)) no(400, 'nothing to tell');
    board.news = [...(board.news || []), { id: (board.news?.at(-1)?.id || 0) + 1, text: oneLine(b.text, 300), at: Date.now() }].slice(-5);
    wingman.change();
    return {};
  },
  wait(b) {
    board.waiting = { on: b.on === true, text: oneLine(b.text) };
    wingman.change();
    return {};
  },
  ready(b) {
    const tasks = list(b.tasks).map(Number);
    if (!tasks.length || !tasks.every(id => wingman.task(id))) no(404, 'no such task');
    updates.ready(tasks, b.restart === true);
    return {};
  },
  /** The agent listens. */
  here: () => ({}),
  usage(b) {
    board.usage = { text: oneLine(b.text) };
    wingman.change();
    return {};
  },
  stop() { setTimeout(stop, 100); return {} },
};

// whether an agent is there: it asked for something a moment ago, or it works on a task and is busy with the files
let lastHeard = 0;
function hearing() {
  const quiet = Date.now() - lastHeard, now = quiet < 25000 || quiet < 600000 && board.tasks.some(t => t.status === 'working');
  if (board.listening !== now) { board.listening = now; wingman.change() }
}
function heard() { lastHeard = Date.now(); hearing() }
setInterval(hearing, 3000).unref();

async function handleApi(req, res, url) {
  const name = url.pathname.slice('/wingman/api/'.length), key = name === 'live' ? url.searchParams.get('key') : req.headers['x-wingman'];
  if (req.headers['x-wingman-agent']) heard();
  const origin = req.headers.origin, site = req.headers['sec-fetch-site'];
  if (origin !== undefined && origin !== HOME || site !== undefined && site !== 'same-origin' && site !== 'none') no(403, 'not from here');
  if (!same(key)) no(403, 'no secret');
  if (req.method === 'GET' && name === 'board') return send(res, 200, board);
  if (req.method === 'GET' && name === 'live') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    return wingman.watch(res);
  }
  if (req.method === 'GET' && name === 'sent') {
    const file = notes.file(Number(url.searchParams.get('note')), url.searchParams.get('file') || '') ?? no(404, 'no such file');
    return send(res, 200, readFileSync(file), file.endsWith('.wav') ? 'audio/wav' : file.endsWith('.png') ? 'image/png' : 'image/jpeg');
  }
  if (req.method !== 'POST') no(405, 'POST');
  if (name === 'file') return send(res, 200, await takeFile(req));
  if (!Object.hasOwn(api, name)) no(404, 'no such call');
  send(res, 200, await api[name](await body(req)));
}

const own = join(import.meta.dirname, '../page');
const TYPES = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };

function page(req, res, game) {
  const file = join(own, 'wingman.html');
  let html = existsSync(file) ? readFileSync(file, 'utf8') : '<!doctype html><head><meta charset="utf-8"><title>Wingman</title></head><body>wingman.html is missing</body>';
  for (const [name, value] of [['SECRET', secret], ['GAME', game.name], ['PORT', PORT], ['PATH', game.path]]) html = html.replaceAll(`{{${name}}}`, () => String(value).replace(/[&<"]/g, c => `&#${c.charCodeAt()};`));
  updates.reloaded();
  board.game = game.name;
  wingman.change();
  send(res, 200, html, 'text/html; charset=utf-8', { 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'" });
}

async function handle(req, res) {
  if (!HOSTS.includes(req.headers.host)) return send(res, 403, 'unknown host', 'text/plain');
  if (!req.url.startsWith('/')) return send(res, 400, 'bad address', 'text/plain');
  if (req.headers['x-wingman-through']) return send(res, 508, 'this is a Wingman, not a game', 'text/plain'); // else they ask each other for ever
  const url = new URL(req.url, HOME), path = url.pathname;
  if (req.headers.host !== HOST) {
    const mine = /^\/wingman\/(inside|react|runtime)\.js$/.exec(path);
    if (mine) return send(res, 200, readFileSync(join(own, `${mine[1]}.js`)), TYPES.js);
    if (path === '/wingman/hook.js') return send(res, 200, game.hook ? readFileSync(game.hook) : '', TYPES.js);
    if (path === '/wingman' || path.startsWith('/wingman/')) return send(res, 404, 'not here', 'text/plain');
    return proxy.web(req, res);
  }
  if (path === '/' && games().length < 2) return page(req, res, games()[0]);
  const chosen = plugin.games && games().find(g => path === `/wingman/${encodeURIComponent(g.name)}`);
  if (chosen) return page(req, res, chosen);
  if (path === '/') return send(res, 200, `<!doctype html><meta charset="utf-8"><title>Wingman</title><h1>Wingman</h1><ul>${games().map(g => `<li><a href="/wingman/${encodeURIComponent(g.name)}">${g.name.replace(/[&<"]/g, c => `&#${c.charCodeAt()};`)}</a></li>`).join('')}</ul>`, 'text/html; charset=utf-8');
  if (path.startsWith('/wingman/api/')) return handleApi(req, res, url);
  const file = /^\/wingman\/(?:page\/)?([a-z][a-z0-9-]*)\.(js|css)$/.exec(path);
  if (file && existsSync(join(own, `${file[1]}.${file[2]}`))) return send(res, 200, readFileSync(join(own, `${file[1]}.${file[2]}`)), TYPES[file[2]]);
  send(res, 404, 'not here', 'text/plain');
}

function answer(req, res) {
  handle(req, res).catch(e => {
    if (!(e instanceof Refused)) console.error(e);
    if (res.headersSent) return res.destroy();
    send(res, e.status || 500, { error: e instanceof Refused ? e.message : 'Wingman failed' });
    req.resume();
  });
}

const listening = [];
function listen(host) {
  const server = createServer(answer);
  server.on('upgrade', (req, socket, head) => {
    if (!HOSTS.includes(req.headers.host) || req.headers.host === HOST || !Object.values(seats).includes(req.headers.origin) || !req.url.startsWith('/') || req.url.startsWith('/wingman')) return socket.destroy();
    proxy.upgrade(req, socket, head);
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(PORT, host, () => { listening.push(server); ok() });
  });
}

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  game.stop(); ears.stop();
  if (readJson(session, null)?.pid === process.pid) rmSync(session, { force: true });
  process.exit(typeof code === 'number' ? code : 0);
}
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(s, () => stop());
process.on('exit', () => { game.stop(); ears.stop() });

try {
  await listen('127.0.0.1');
  await listen('::1').catch(() => console.error('not on ::1'));
  writeWhole(session, JSON.stringify({ port: PORT, secret, pid: process.pid, root: slashes(ROOT), game: game.origin }));
  await game.start();
  if (board.game && !games().some(g => g.name === board.game)) board.game = null;
  console.log(`Wingman: ${HOME}/   open it in Chrome and play\n  game   ${game.how}\n  notes  ${slashes(DATA)}`);
} catch (e) {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is taken. Choose another with WINGMAN_PORT.` : e.message);
  stop(1);
}
