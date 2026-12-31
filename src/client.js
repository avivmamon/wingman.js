// Speaks to the Wingman that runs for this folder.
import { request } from 'node:http';
import { join } from 'node:path';
import { DATA, readJson } from './board.js';

export const running = () => {
  const s = readJson(join(DATA, 'session.json'), null);
  if (!s?.pid) return null;
  try { process.kill(s.pid, 0); return s } catch (e) { return e.code === 'EPERM' ? s : null }
};
export const address = s => `http://wingman.localhost:${s.port}/`;

// 127.0.0.1 with Wingman's host name: Node does not always resolve wingman.localhost, and fetch does not let the Host be set
export function call(name, body) {
  const session = running();
  if (!session) return Promise.reject(new Error('No Wingman runs for this folder. Start it with: npx --allow-git=root github:avivmamon/wingman.js'));
  return new Promise((ok, no) => {
    const headers = { host: `wingman.localhost:${session.port}`, 'x-wingman': session.secret, 'x-wingman-agent': '1' };
    const r = request({ host: '127.0.0.1', port: session.port, path: '/wingman/api/' + name, method: body ? 'POST' : 'GET', headers, agent: false }, res => {
      const parts = [];
      res.on('data', d => parts.push(d));
      res.on('end', () => {
        let out;
        try { out = JSON.parse(Buffer.concat(parts)) } catch { return no(new Error('Wingman answered something odd')) }
        if (res.statusCode === 200) ok(out); else no(new Error(out.error));
      });
    });
    r.on('error', () => no(new Error('Wingman does not answer')));
    r.end(body && JSON.stringify(body));
  });
}
