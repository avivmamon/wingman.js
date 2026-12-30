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

const HEAR = join(dirname(fileURLToPath(import.meta.url)), 'hear.py'), OFF = process.env.WINGMAN_EARS === 'off';

/** What starts it on this computer: Python and model in DATA. */
function pc() {
  const home = process.env.WINGMAN_EARS || DATA;
  const python = join(home, process.platform === 'win32' ? 'python/Scripts/python.exe' : 'python/bin/python'), model = join(home, 'models/turbo');
  return !OFF && existsSync(python) && existsSync(join(model, 'model.bin')) ? [python, [HEAR, model]] : null;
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

/** `on(state)`: 'loading', 'ready' or 'off'. */
export function makeEars(on, start = pc(), longest = 90000) {
  let e = null;
  const begin = () => { e = start && engine(start, longest, () => on(e.state)); if (e) on('loading') };
  begin();
  return {
    /** What is said in a .wav; '' when nothing is, null when it could not be told. */
    async hear(path) {
      if (start && e.state === 'off') begin();
      return e ? e.hear(await readFile(path)) : null;
    },
    stop() { e?.stop() },
  };
}
