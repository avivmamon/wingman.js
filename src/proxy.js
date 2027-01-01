// Everything that is not Wingman's own goes to the game's dev server. Its scripts get their hooks on the way.
import { createHash } from 'node:crypto';
import { request } from 'node:http';
import { connect } from 'node:net';
import { serve } from './hot.js';
import { inlineOf, outside, split, timeless } from './html.js';

const INSIDE = '<script src="/wingman/runtime.js"></script><script src="/wingman/react.js"></script><script src="/wingman/hook.js"></script><script src="/wingman/inside.js"></script>';
export const inject = html => /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + INSIDE) : INSIDE + html;
/** The game's own scripts, not the libraries it uses and not the dev server's. */
export const own = path => !/^\/(@|node_modules\/)|\/node_modules\//.test(path);

// Vite's own hot reload would load the page anew under the player. This stands in its place and only keeps the style sheets
const CLIENT = `const sheets = new Map();
export function updateStyle(id, css) { let s = sheets.get(id); if (!s) { s = document.createElement('style'); s.setAttribute('type', 'text/css'); s.setAttribute('data-vite-dev-id', id); document.head.append(s); sheets.set(id, s) } s.textContent = css }
export function removeStyle(id) { sheets.get(id)?.remove(); sheets.delete(id) }
export function injectQuery(url) { return url }
export function createHotContext() { const no = () => {}; return { data: {}, accept: no, acceptExports: no, dispose: no, prune: no, decline: no, invalidate: no, on: no, off: no, send: no } }
export class ErrorOverlay extends HTMLElement {}
`;

export function makeProxy(game, seatOf, updates, seats, plugin = {}) {
  const opened = new Map(); // seat -> the page in it; a frame that the game opens in itself is another one
  const made = new Map(); // text as the dev server gave it -> with hooks; reading all of a game anew takes seconds

  const kept = new Map(); // address -> an answer that holds for ever, as its server says: the next page that loads gets it from here

  function hooked(path, text, classic) {
    const old = made.get(path);
    if (old?.text === text && old.classic === classic) return old.out;
    const out = serve(path, plugin.serve?.(path, text) ?? text, classic);
    made.set(path, { text, out, classic });
    return out;
  }
  /** What this server gives out for this address now; also for a script that stands in a page. */
  game.read = async function read(server, url, accept) {
    const inline = inlineOf(url);
    if (inline) return split(await read(server, inline.page, 'text/html')).scripts[inline.i]?.code ?? '';
    const r = await fetch(server.origin + url, { headers: accept ? { accept } : {}, signal: AbortSignal.timeout(20000) }), text = await r.text();
    if (!r.ok) throw new Error(`${url.replace(/[?#].*/, '')}: ${/"message":"((?:[^"\\]|\\.)*)"/.exec(text)?.[1]?.replace(/\\n[^]*/, '') ?? r.status}`);
    return timeless(text);
  };
  async function inline(req, res, seat, at) {
    const part = split(await game.read(updates.at(seat), at.page, 'text/html')).scripts[at.i];
    if (!part) return res.writeHead(404).end();
    updates.served(seat, req.url, part.code, { classic: part.classic });
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' }).end(hooked(req.url, part.code, part.classic));
  }

  async function web(req, res) {
    const to = req.method === 'GET' && plugin.redirect?.(req.url);
    if (to) return res.writeHead(302, { location: to, 'cache-control': 'no-store' }).end();
    if (req.headers['sec-fetch-dest'] === 'iframe') await updates.sent();
    const path = req.url.split('?')[0], seat = seatOf(req.headers.host), server = updates.at(seat), headers = { ...req.headers, host: `${server.host}:${server.port}`, 'x-wingman-through': '1' };
    if (!server.port) return res.writeHead(502, { 'content-type': 'text/plain' }).end('no game server');
    if (path === '/@vite/client') return res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }).end(CLIENT);
    const at = inlineOf(req.url);
    if (at) return inline(req, res, seat, at).catch(e => res.writeHead(502, { 'content-type': 'text/plain' }).end(e.message));
    // a script of the page, not one that is read as text or runs in a worker; a classic one is asked for without CORS
    const dest = req.headers['sec-fetch-dest'], script = dest === undefined || dest === 'script', classic = dest === 'script' && req.headers['sec-fetch-mode'] === 'no-cors';
    delete headers['accept-encoding'];
    const same = req.method === 'GET' && script && kept.get(req.url);
    if (same) {
      updates.served(seat, req.url, same.text, { classic: same.classic });
      if (req.headers['if-none-match'] === same.out.etag) return res.writeHead(304, { etag: same.out.etag, 'cache-control': 'no-cache' }).end();
      return res.writeHead(200, same.out).end(same.bytes);
    }
    // the game's own page is let through under the dev server's name; what another web site asks keeps its own
    if (seats.includes(headers.origin)) headers.origin = server.origin;
    if (own(path)) { delete headers['if-none-match']; delete headers['if-modified-since'] }
    const up = request({ host: server.host, port: server.port, path: req.url, method: req.method, headers }, from => {
      const type = from.headers['content-type'] || '', out = { ...from.headers };
      const html = type.startsWith('text/html'), js = script && /^(text|application)\/(x-)?javascript/.test(type), css = type.startsWith('text/css');
      if (from.statusCode !== 200 || req.method !== 'GET' || !(html || (js || css) && own(path))) {
        res.writeHead(from.statusCode, out);
        return from.pipe(res);
      }
      const parts = [];
      from.on('data', d => parts.push(d));
      from.on('error', () => res.destroy());
      from.on('end', () => {
        let text = timeless(Buffer.concat(parts).toString('utf8'));
        const plain = text;
        if (html && req.headers['sec-fetch-dest'] === 'iframe') { if (req.headers['sec-fetch-site'] !== 'same-origin' || !opened.has(seat) || opened.get(seat) === path) { opened.set(seat, path); updates.loaded(seat) } updates.served(seat, req.url, text, { html: true }); text = inject(outside(text, req.url)) }
        if (js || css) updates.served(seat, req.url, text, { classic });
        if (js) text = hooked(path, text, classic);
        const bytes = Buffer.from(text);
        // the address holds the hash of the text: Chrome may keep it, and what it made of it, when it asks whether it still is the one
        const forEver = js && /\bimmutable\b/.test(from.headers['cache-control'] ?? '') && own(path);
        for (const k of ['transfer-encoding', 'etag', 'last-modified']) delete out[k];
        Object.assign(out, { 'content-length': bytes.length, 'cache-control': forEver ? 'no-cache' : 'no-store' });
        if (forEver) { out.etag = `"wingman-${createHash('sha1').update(bytes).digest('hex')}"`; kept.set(req.url, { text: plain, bytes, out: { ...out }, classic }) }
        res.writeHead(200, out);
        res.end(bytes);
      });
    });
    up.on('error', () => res.headersSent ? res.destroy() : res.writeHead(502, { 'content-type': 'text/plain' }).end('the game\'s dev server does not answer'));
    res.on('close', () => up.destroy());
    req.pipe(up);
  }

  /** A game's own web sockets; those of the dev server's hot reload are not called, see CLIENT. */
  function upgrade(req, socket, head) {
    const server = updates.at(seatOf(req.headers.host)), up = connect(server.port, server.host, () => {
      let text = `${req.method} ${req.url} HTTP/1.1\r\n`;
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i].toLowerCase();
        text += `${req.rawHeaders[i]}: ${k === 'host' ? `${server.host}:${server.port}` : k === 'origin' ? server.origin : req.rawHeaders[i + 1]}\r\n`;
      }
      up.write(text + '\r\n'); up.write(head);
      socket.pipe(up).pipe(socket);
    });
    up.on('error', () => socket.destroy());
    socket.on('error', () => up.destroy());
    socket.on('close', () => up.destroy());
    up.on('close', () => socket.destroy());
  }

  return { web, upgrade };
}
