// Voice to text: a hear.py that keeps the model loaded, on this computer. Without it a voice stays a recording.
// Nothing is fetched here: README.md says how to put Python and a model there.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { constants, setPriority } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { DATA } from './board.js';

export const HEAR = join(dirname(fileURLToPath(import.meta.url)), 'hear.py'), OFF = process.env.WINGMAN_EARS === 'off';

/** What starts it on this computer: Python and model in DATA. */
export function pc() {
  const home = process.env.WINGMAN_EARS || DATA;
  const python = join(home, process.platform === 'win32' ? 'python/Scripts/python.exe' : 'python/bin/python'), model = join(home, 'models/turbo');
  return !OFF && existsSync(python) && ['model.bin', 'weights.safetensors'].some(f => existsSync(join(model, f))) ? [python, [HEAR, model]] : null;
}

/** One running hear.py. `changed()` is called when it is ready and when it has ended. */
function engine([command, args], longest, changed) {
  const waiting = new Map(), e = { state: 'loading' };
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  let last = 0;
  const end = () => { if (e.state === 'off') return; e.state = 'off'; for (const done of waiting.values()) done(null); changed() };
  child.on('error', end); child.on('exit', end); child.stdin.on('error', () => { });
  try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* it has ended already */ }
  createInterface({ input: child.stdout }).on('line', line => {
    let m; try { m = JSON.parse(line) } catch { return }
    if (m.ready) { if (e.state === 'loading') { e.state = 'ready'; changed() } return }
    if (m.error) console.error(`hear.py: ${m.error}`);
    waiting.get(m.id)?.(typeof m.text === 'string' ? m.text : null);
  });
  e.hear = wav => e.state === 'off' ? Promise.resolve(null) : new Promise(ok => {
    const id = ++last, timer = setTimeout(() => { done(null); child.kill() }, longest), done = text => { clearTimeout(timer); waiting.delete(id); ok(text) };
    waiting.set(id, done);
    child.stdin.write(JSON.stringify({ id, wav: wav.toString('base64') }) + '\n');
  });
  e.stop = () => { child.kill() };
  return e;
}

/** `on(state)`: 'loading', 'ready' or 'off'. `places`: who writes it down, { start: [command, arguments], longest: ms }, the best one first.
 *  The next one is only started while those before it do not answer, and ends when one of them is back. */
export function makeEars(on, places = [{ start: pc(), longest: 90000 }]) {
  places = OFF ? [] : places.filter(p => p?.start);
  const all = places.map(() => null);
  let over = false, was = 'off';
  const alive = e => !!e && e.state !== 'off', begin = i => { all[i] = engine(places[i].start, places[i].longest ?? 90000, changed) };
  function changed() {
    if (over) return;
    const ready = all.findIndex(e => e?.state === 'ready');
    if (ready >= 0) all.forEach((e, i) => { if (i > ready && e) { all[i] = null; e.stop() } });
    else if (!all.some(alive) && all.includes(null)) begin(all.indexOf(null));
    const now = ready >= 0 ? 'ready' : all.some(alive) ? 'loading' : 'off';
    if (now !== was) on(was = now);
  }
  changed();
  return {
    /** What is said in a .wav; '' when nothing is, null when it could not be told. */
    async hear(path) {
      const wav = await readFile(path), away = [];
      let text = null;
      for (let i = 0; i < places.length && text === null && !over; i++) {
        // the last one is waited for; the others are asked again for the next recording
        if (!alive(all[i])) { if (i < places.length - 1) { away.push(i); continue } begin(i) }
        text = await all[i].hear(wav);
        if (!alive(all[i])) away.push(i);
      }
      if (!over) { for (const i of away) if (!alive(all[i]) && i < places.length - 1) begin(i); changed() }
      return text;
    },
    stop() { over = true; for (const e of all) e?.stop() },
  };
}
