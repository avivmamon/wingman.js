// The game: where it answers, and how it gets there when it does not. In this order: the address that was given; wingman.json;
// the "dev" command of package.json, which says its own address; and last a plain folder with an index.html, served from here.
// A plug-in may bring a server of its own (plugin.js).
//   wingman.json: { "url": "http://127.0.0.1:5173/", "start": "npm run dev", "hook": "wingman-hook.js", "name": "My game" }
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { ROOT, readJson } from './board.js';
import { about as read } from './plugin.js';
import { serveFolder } from './files.js';

const NEAR = ['127.0.0.1', 'localhost', '[::1]'];
const COLOURS = /\x1b\[[0-9;]*m/g;

export function makeGame(own, plugin = {}, given = process.argv.slice(2).find(a => /^https?:/.test(a))) {
  const about = read(), scripts = readJson(join(ROOT, 'package.json'), {}).scripts ?? {};
  let child = null, files = null, said = '';
  const game = { name: String(about.name || basename(ROOT)).slice(0, 60), hook: about.hook ? resolve(ROOT, about.hook) : null, start, stop, how: '', path: '/' };

  function at(address) {
    const url = new URL(address);
    // the page shows whatever answers there, so it is only ever this computer
    if (url.protocol !== 'http:' || !NEAR.includes(url.hostname)) throw new Error(`${address} is not on this computer: Wingman takes http://127.0.0.1 or http://localhost only`);
    if (Number(url.port) === own) throw new Error(`${address} is Wingman's own address. Give the one of the game's dev server, or leave it out.`);
    Object.assign(game, { path: url.pathname + url.search, host: url.hostname === '[::1]' ? '::1' : url.hostname, port: Number(url.port) || 80, origin: url.origin });
    return url;
  }
  const up = url => fetch(url, { signal: AbortSignal.timeout(20000) }).then(() => true, () => false);
  if (given || about.url) at(given || about.url);

  function run(command) {
    child = spawn(command, { cwd: ROOT, shell: true, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32', env: { ...process.env, BROWSER: 'none' } });
    const hear = d => { said = (said + d).slice(-20000) };
    child.stdout.on('data', hear); child.stderr.on('data', hear);
    const mine = child;
    child.on('exit', () => { if (child === mine) child = null });
  }
  const last = () => said.replace(COLOURS, '').trim().split('\n').slice(-12).join('\n');

  /** The plug-in's server: what is said of it is asked anew each time, for it may have moved. */
  function plugged(server) {
    const host = server.host ?? '127.0.0.1';
    if (!['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error(`The plug-in's server at ${host} is not on this computer`);
    return { host, get port() { return server.port }, get origin() { return `http://${host === '::1' ? '[::1]' : host}:${server.port}` }, server, stop: () => server.stop?.() };
  }
  game.plugged = plugged;

  async function start() {
    if (plugin.start) { game.main = plugged(await plugin.start()); game.how = `its own server at ${game.main.origin}`; return }
    const known = given || about.url;
    if (known && await up(known)) { game.how = `the game at ${known}`; return }
    const command = about.start || !known && scripts.dev && 'npm run dev';
    if (!command) {
      if (known) throw new Error(`Nothing answers at ${known}.\nStart the game's dev server first, or leave the address out: Wingman then starts "npm run dev" or serves the folder itself.`);
      if (!existsSync(join(ROOT, 'index.html'))) throw new Error(`There is no game in ${ROOT}: no "dev" script in package.json and no index.html.\nGo to the game's folder, or give the address of its dev server: wingman http://127.0.0.1:5173/`);
      files = await serveFolder(ROOT);
      at(`http://127.0.0.1:${files.address().port}/`);
      game.how = 'the files of this folder';
      return;
    }
    if (command.startsWith('npm ') && !existsSync(join(ROOT, 'node_modules')) && Object.keys(readJson(join(ROOT, 'package.json'), {}).dependencies ?? readJson(join(ROOT, 'package.json'), {}).devDependencies ?? {}).length) throw new Error('The game\'s packages are not installed yet: run "npm install" in its folder first.');
    run(command);
    for (let i = 0; i < 300; i++) {
      // a dev server says where it is; it may have taken another port than the usual one
      const url = known || /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+[^\s"'<>)]*/.exec(said.replace(COLOURS, ''))?.[0];
      if (url && await up(url)) { at(url); game.how = `"${command}" at ${url}`; return }
      if (!child) throw new Error(`"${command}" ended before the game answered:\n${last()}`);
      await new Promise(r => setTimeout(r, 200));
    }
    throw new Error(`"${command}" runs, but no game answered${known ? ` at ${known}` : ' and it did not say its address'} within a minute:\n${last()}`);
  }
  function stop() {
    try { game.main?.stop(); plugin.stop?.() } catch (e) { console.error(e.message) }
    files?.close(); files = null;
    if (!child?.pid) return;
    // a shell started it: on Windows the server under it would stay
    if (process.platform === 'win32') try { execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' }) } catch { /* gone already */ }
    else try { process.kill(-child.pid) } catch { /* gone already */ }
    child = null;
  }
  return game;
}
