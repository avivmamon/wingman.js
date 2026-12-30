// node site/serve.mjs [port]: shows site/out on this computer, as GitHub Pages would
import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
const OUT = join(import.meta.dirname, 'out'), T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json', '.xml': 'application/xml', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4' };
const port = Number(process.argv[2]) || 9250;
createServer((q, r) => {
  let f = normalize(join(OUT, decodeURIComponent(new URL(q.url, 'http://x').pathname)));
  try {
    if (!f.startsWith(OUT)) throw 0;
    if (statSync(f).isDirectory()) { if (!q.url.split('?')[0].endsWith('/')) { r.writeHead(301, { location: q.url + '/' }); return r.end() } f = join(f, 'index.html') }
    const b = readFileSync(f), m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
    if (m) { const to = Math.min(Number(m[2] || b.length - 1), b.length - 1); r.writeHead(206, { 'content-type': T[extname(f)], 'content-range': `bytes ${m[1]}-${to}/${b.length}`, 'accept-ranges': 'bytes' }); return r.end(b.subarray(Number(m[1]), to + 1)) }
    r.writeHead(200, { 'content-type': T[extname(f)] ?? 'application/octet-stream', 'accept-ranges': 'bytes' }); r.end(b);
  } catch { r.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }); r.end(readFileSync(join(OUT, '404.html'))) }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}/`));
