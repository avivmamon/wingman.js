// A small server for a game that is only a folder with an index.html: no build, no dev server. For this computer only.
import { createReadStream, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, sep } from 'node:path';

const TYPES = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', map: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm', wasm: 'application/wasm', gltf: 'model/gltf+json', glb: 'model/gltf-binary', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', txt: 'text/plain; charset=utf-8', xml: 'text/xml' };

/** Gives out what is in the folder, never what begins with a dot, and nothing a link leads out to. */
export function serveFolder(folder, port = 0) {
  const root = realpathSync(folder);
  const server = createServer((req, res) => {
    const no = (status, text) => res.writeHead(status, { 'content-type': 'text/plain' }).end(text);
    if (!/^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(req.headers.host ?? '')) return no(403, 'unknown host');
    if (req.method !== 'GET' && req.method !== 'HEAD') return no(405, 'only GET');
    let file, about;
    try {
      const path = decodeURIComponent(req.url.split(/[?#]/)[0]);
      if (path.includes('\0') || path.includes('\\') || path.split('/').some(p => p.startsWith('.'))) return no(404, 'not here');
      file = realpathSync(join(root, path));
      if (file !== root && !file.startsWith(root + sep)) return no(404, 'not here');
      about = statSync(file);
      if (about.isDirectory()) {
        if (!path.endsWith('/')) return res.writeHead(302, { location: `${path.replace(/^\/+/, '/')}/` }).end();
        file = join(file, 'index.html'); about = statSync(file);
      }
    } catch { return no(404, 'not here') }
    const head = { 'content-type': TYPES[extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'accept-ranges': 'bytes' };
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    let from = 0, to = about.size - 1, status = 200;
    if (range && Number(range[1]) < about.size) {
      from = Number(range[1]); if (range[2]) to = Math.min(to, Number(range[2]));
      status = 206; head['content-range'] = `bytes ${from}-${to}/${about.size}`;
    }
    head['content-length'] = Math.max(0, to - from + 1);
    res.writeHead(status, head);
    if (req.method === 'HEAD' || !about.size) return res.end();
    createReadStream(file, { start: from, end: to }).on('error', () => res.destroy()).pipe(res);
  });
  return new Promise((ok, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', () => ok(server)) });
}
