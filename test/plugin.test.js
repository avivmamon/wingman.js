// A game that brings its own server, files and pages: the same Wingman, from a saved file to the plan that the page gets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CLI = join(import.meta.dirname, '../src/cli.js'), sleep = ms => new Promise(r => setTimeout(r, ms));
// every server says which one it is; `slow` holds back the files of an update
const PLUGIN = `
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
let n = 0, last, root, had;
const text = f => readFileSync(join(root, f), 'utf8');
function server() {
  const me = ++n, files = { '/a/main.js': text('main.js'), '/a/look.css': text('look.css') };
  const s = createServer((q, a) => {
    const path = q.url.split('?')[0];
    if (path === '/who') return a.end('server ' + me + ' ' + q.headers.host + ' ' + q.headers.origin);
    if (path === '/a/' || path === '/b/') return a.setHeader('content-type', 'text/html').end('<!doctype html><head></head><script type="module" src="/a/main.js?v=1"></script>');
    if (!files[path]) return a.writeHead(404).end();
    a.setHeader('content-type', path.endsWith('.js') ? 'text/javascript' : 'text/css');
    if (q.url.includes('v=')) a.setHeader('cache-control', 'public, max-age=31536000, immutable');
    a.end(files[path]);
  });
  return new Promise(ok => s.listen(0, '127.0.0.1', () => ok({ port: s.address().port, me, stop() { s.closeAllConnections(); s.close(); console.log('stopped ' + me) } })));
}
export default about => {
  root = about.root;
  had = text('server.txt');
  return {
    carries: true,
    games: () => [{ name: 'one', path: '/a/' }, { name: 'two & more', path: '/b/' }],
    start: server,
    read: urls => new Map(urls.filter(u => /\\.\\w+(\\?|$)/.test(u) && existsSync(join(root, u.split('?')[0].slice(3)))).map(u => [u, text(u.split('?')[0].slice(3))])),
    change({ game }) {
      const now = text('server.txt');
      if (now === 'broken') throw new Error('the server does not build');
      if (now === 'not here') return { refuse: 'the server\\nis not ours' };
      return { server: now !== had && server, reload: existsSync(join(root, 'reload')) && 'a picture is new', sent: new Promise(r => setTimeout(r, 300)) };
    },
    serve: (path, text) => path.endsWith('main.js') ? text + '/* served */' : undefined,
    join: ({ server, url }) => url.includes('nojoin') ? null : { port: server.port },
    url: ({ game, url }) => '/a/?from=' + encodeURIComponent(url),
    redirect: url => url === '/old' ? '/a/' : null,
    taken(ok) { if (ok) had = text('server.txt'); console.log('taken ' + ok) },
  };
};`;

async function playing(files, run, config = { plugin: 'wm.mjs', online: true, keys: { F5: 'Restore', F1: 'mine', KeyW: 'no' } }) {
  const box = mkdtempSync(join(tmpdir(), 'wingman-')), root = join(box, 'game'), data = join(box, 'data');
  mkdirSync(root);
  const put = (f, t) => writeFileSync(join(root, f), t);
  put('wingman.json', JSON.stringify(config));
  for (const [f, t] of Object.entries(files)) put(f, t);
  const port = 21000 + Math.floor(Math.random() * 20000), home = `wingman.localhost:${port}`, seats = [`127.0.0.1:${port}`, `localhost:${port}`];
  const child = spawn(process.execPath, [CLI], { cwd: root, env: { ...process.env, WINGMAN_DATA: data, WINGMAN_PORT: String(port), WINGMAN_EARS: 'off' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let said = '', secret;
  child.stdout.on('data', d => { said += d }); child.stderr.on('data', d => { said += d });
  const over = new Promise(r => child.once('exit', r));
  const ask = (host, path, { method = 'GET', headers = {}, body } = {}) => new Promise((ok, no) => {
    const r = request({ agent: false, host: '127.0.0.1', port, path, method, headers: { host, ...host === home && secret ? { 'x-wingman': secret } : {}, ...headers } }, res => { let t = ''; res.on('data', d => { t += d }); res.on('end', () => ok({ status: res.statusCode, text: t, headers: res.headers })) });
    r.on('error', no); r.end(body && JSON.stringify(body));
  });
  const api = async (name, body) => JSON.parse((await ask(home, `/wingman/api/${name}`, body ? { method: 'POST', body } : {})).text);
  const lines = () => { try { return readFileSync(join(data, 'events.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l).line) } catch { return [] } };
  const until = async (what, f) => { for (let i = 0; i < 100; i++) { const v = await f(); if (v) return v; await sleep(50) } throw new Error(`waited in vain for ${what}\n${said}\n${lines().join('\n')}`) };
  const state = s => until(s, async () => { const b = await api('board'); return b.update.state === s && b });
  /** The frame loads the game in this seat. */
  const load = async (host, path = '/a/') => { const r = await ask(host, path, { headers: { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'cross-site' } }); await ask(host, '/a/main.js?v=1', { headers: { 'sec-fetch-dest': 'script', 'sec-fetch-mode': 'cors' } }); await ask(host, '/a/look.css'); return r };
  try {
    await Promise.race([until('the start', () => /^Wingman: /m.test(said)), over.then(() => { throw new Error(said) })]);
    secret = JSON.parse(readFileSync(join(data, 'session.json'))).secret;
    await run({ ask, api, home, seats, put, state, load, lines, until, said: () => said, port });
  } finally { child.kill(); await over; rmSync(box, { recursive: true, force: true, maxRetries: 5 }) }
}
const GAME = { 'wm.mjs': PLUGIN, 'server.txt': 'one', 'main.js': 'export const speed = 1;\nexport function go() { return speed }\n', 'look.css': 'a { color: red }' };

test('several pages, and what the page is told of the game', { timeout: 30000 }, () => playing(GAME, async ({ ask, api, home, seats, load }) => {
  const list = (await ask(home, '/')).text;
  assert.match(list, /href="\/wingman\/one"/); assert.match(list, /two &#38; more/);
  assert.match((await ask(home, '/wingman/one')).text, /content="\/a\/"/);
  assert.match((await ask(home, '/wingman/two%20%26%20more')).text, /content="\/b\/"/);
  assert.equal((await ask(home, '/wingman/three')).status, 404);
  for (const s of seats) assert.equal((await ask(s, '/wingman/one')).status, 404, 'a game sees nothing of it');
  const board = await api('board');
  assert.deepEqual([board.online, board.carries, board.keys], [true, true, { F5: 'Restore' }], 'only a key that is free');
  assert.equal((await ask(seats[0], '/old')).headers.location, '/a/');
  const first = await ask(seats[0], '/a/main.js?v=1', { headers: { 'sec-fetch-dest': 'script' } });
  assert.match(first.text, /__wingman/); assert.match(first.text, /served/);
  assert.ok(first.headers.etag);
  assert.equal((await ask(seats[1], '/a/main.js?v=1', { headers: { 'sec-fetch-dest': 'script', 'if-none-match': first.headers.etag } })).status, 304);
}));

test('a change in the page, a new server under it, and a page that is loaded anew', { timeout: 60000 }, () => playing(GAME, async ({ ask, api, home, seats, put, state, load, lines, until, said }) => {
  await ask(home, '/wingman/one'); await load(seats[0]);
  const { id } = await api('task', { text: 'faster' });
  const go = async () => { await api('ready', { tasks: [id] }); return state('ready') }, take = async (url = '/a/') => (await api('take', { url })).plan;

  put('main.js', GAME['main.js'].replace('speed = 1', 'speed = 2'));
  assert.equal((await go()).update.kind, 'hot');
  const hot = await take();
  assert.equal(hot.kind, 'hot'); assert.match(hot.patches.steps.map(s => s.code).join(), /speed=.*2/);
  await api('taken', { ok: true });
  assert.match((await ask(seats[0], '/who')).text, /^server 1 127/);

  // the server alone: the page stays and goes over
  put('server.txt', 'two');
  assert.equal((await go()).update.kind, 'line');
  const line = await take();
  assert.equal(line.kind, 'line'); assert.ok(line.to.port);
  assert.match((await ask(seats[0], '/who')).text, /^server 2/, 'the page that goes over asks the new one');
  assert.match((await ask(seats[1], '/who')).text, /^server 1/);
  await api('taken', { ok: true });
  for (const s of seats) assert.match((await ask(s, '/who')).text, /^server 2/);
  await until('the old one to end', () => said().includes('stopped 1'));

  // the page could not go over: it is loaded anew, on the server that stands there already
  put('server.txt', 'three');
  await go(); await take(); await api('taken', { ok: false, hot: false, error: 'no line' });
  assert.equal((await state('ready')).update.kind, 'server');
  const anew = await take('/a/?match=1');
  assert.deepEqual([anew.kind, anew.seat, anew.url], ['server', 'http://' + seats[1], '/a/?from=' + encodeURIComponent('/a/?match=1')]);
  assert.match((await ask(seats[1], '/who')).text, /^server 3/); assert.match((await ask(seats[0], '/who')).text, /^server 2/);
  await load(seats[1]); await api('taken', { ok: true });
  assert.match((await ask(seats[0], '/who')).text, /^server 3/);

  // one that does not load: the game goes on as it was
  put('server.txt', 'four'); await go(); assert.equal((await take('nojoin')).kind, 'server');
  await api('taken', { ok: false, error: 'not ready in time' });
  assert.equal((await state('failed')).update.error, 'not ready in time');
  for (const s of seats) assert.match((await ask(s, '/who')).text, /^server 3/);
  await until('the new one to end', () => said().includes('stopped 4'));
  put('server.txt', 'broken'); await api('ready', { tasks: [id] });
  await until('the reason', async () => (await api('board')).update.error === 'the server does not build');

  // what cannot be changed while it runs; the page is loaded only when the files are there
  put('server.txt', 'three'); put('reload', '');
  const t = Date.now();
  assert.equal((await go()).update.kind, 'page'); assert.ok(Date.now() - t >= 250);
  assert.match(lines().at(-1), /^update goes in by itself: page, tasks 1\. The page is loaded anew behind the game, because a picture is new$/);
}));

test('what is refused, or was given up, is never said to be in', { timeout: 30000 }, () => playing(GAME, async ({ ask, api, home, seats, put, state, load, lines, until }) => {
  await ask(home, '/wingman/one'); await load(seats[0]);
  const add = async text => (await api('task', { text })).id, of = async id => (await api('board')).tasks.find(t => t.id === id);
  const first = await add('another server'); put('server.txt', 'not here'); await api('ready', { tasks: [first] });
  await until('the answer', async () => (await of(first)).status === 'no');
  assert.equal((await of(first)).note, 'the server is not ours'); assert.deepEqual([(await api('board')).update.state, (await api('board')).update.tasks], ['none', []]);
  assert.match(lines().at(-1), /^not put in: tasks 1: the server is not ours\./);

  // one that failed and that the agent gave up does not come in with the next
  const second = await add('a broken one'); put('server.txt', 'broken'); await api('ready', { tasks: [second] }); await state('failed'); await api('task', { id: second, status: 'no' });
  const third = await add('faster'); put('server.txt', 'one'); put('main.js', GAME['main.js'].replace('speed = 1', 'speed = 2')); await api('ready', { tasks: [third] });
  assert.deepEqual((await state('ready')).update.tasks, [third]);
  await api('take', { url: '/a/' }); await api('taken', { ok: true });
  assert.deepEqual([(await of(first)).status, (await of(second)).status, (await of(third)).status], ['no', 'no', 'in']);

  // one that failed and is tried again with the next one does
  const fourth = await add('the server'), fifth = await add('slower'); put('server.txt', 'broken'); await api('ready', { tasks: [fourth] }); await state('failed');
  put('server.txt', 'one'); put('main.js', GAME['main.js']); await api('ready', { tasks: [fifth] });
  assert.deepEqual((await state('ready')).update.tasks, [fourth, fifth]);
}));

test('a page that the game goes to begins anew, a frame inside it does not', { timeout: 30000 }, () => playing(GAME, async ({ ask, api, home, seats, put, state, load }) => {
  await ask(home, '/wingman/one'); await load(seats[0]);
  const { id } = await api('task', { text: 'a new name' }), other = { headers: { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'same-origin' } };
  const ship = async text => { put('main.js', text); await api('ready', { tasks: [id] }); await state('ready'); const { plan } = await api('take', { url: '/a/' }); await api('taken', { ok: true }); return plan.patches.steps.map(s => s.code).join('\n') };
  const script = () => ask(seats[0], '/a/main.js?v=2', { headers: { 'sec-fetch-dest': 'script', 'sec-fetch-mode': 'cors' } });
  const one = GAME['main.js'].replace('speed }', 'speed + more() }') + 'function more() { return 1 }\n', two = one.replace('return 1', 'return 2'), three = one.replace('return 1', 'return 3');
  await ship(one); // `more` came into the running page: there it is changed in another way than in one that was loaded with it
  await ask(seats[0], '/b/', other); await script();
  assert.equal((await api('opened', { seat: 'http://' + seats[1], path: '/b/' })).error, undefined);
  const inside = await ship(two);
  await ask(seats[0], '/b/', other); await script(); await api('opened', { seat: 'http://' + seats[0], path: '/b/' });
  const anew = await ship(three);
  assert.match(inside, /return 2/); assert.match(anew, /return 3/); assert.notEqual(inside.replaceAll('return 2', 'return 3'), anew, 'the new page knows it from its start');
}));

test('a plug-in is a file of the game, and its server is on this computer', { timeout: 30000 }, async () => {
  await assert.rejects(playing(GAME, () => {}, { plugin: '../else.mjs' }), /is not in/);
  await assert.rejects(playing({ ...GAME, 'wm.mjs': "export default () => ({ start: () => ({ host: '10.0.0.1', port: 80 }) })" }, () => {}), /not on this computer/);
});
