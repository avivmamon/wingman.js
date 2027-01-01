// Where Wingman keeps its things, the board, and the events for the chat.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

// the game's folder: the one it is started in
export const ROOT = resolve(process.env.WINGMAN_ROOT || '.');
// beside the game, so that nothing of it gets into the game's repository
// A helper's worktree lies in it, and speaks to the same Wingman.
const above = /^(.*)[\\/]bays[\\/]\d+$/.exec(ROOT)?.[1];
export const DATA = resolve(process.env.WINGMAN_DATA || (above && existsSync(join(above, 'board.json')) ? above : join(ROOT, '..', `.wingman-${basename(ROOT)}`)));
export const slashes = p => p.replaceAll('\\', '/');
export const oneLine = (s, most = 500) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, most);

export function readJson(file, other) { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return other } }
/** The same for a file that a person writes: a mistake in it is said, not passed over. */
export function readOwn(file, other) {
  let text;
  try { text = readFileSync(file, 'utf8') } catch { return other }
  try { return JSON.parse(text.replace(/^\uFEFF/, '')) } catch (e) { throw new Error(`${file} is not plain JSON: ${e.message}`) }
}
export function writeWhole(file, text) {
  writeFileSync(file + '.new', text);
  try { renameSync(file + '.new', file) } catch { writeFileSync(file, text) } // a reader may hold the old one
}
/** The events after number `after`; a line that is still being written is left for later. */
export function events(after = 0) {
  let text = '';
  try { text = readFileSync(join(DATA, 'events.jsonl'), 'utf8') } catch { return [] }
  return text.split('\n').slice(0, -1).flatMap(l => { try { const e = JSON.parse(l); return e.n > after ? [e] : [] } catch { return [] } });
}
export const cursor = () => { try { return Number(readFileSync(join(DATA, 'cursor'), 'utf8')) || 0 } catch { return 0 } };

export function git(...a) { try { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return null } }

export function makeBoard() {
  mkdirSync(DATA, { recursive: true });
  try { writeFileSync(join(DATA, '.gitignore'), '*\n', { flag: 'wx' }) } catch { /* it has one */ } // the folder above may be a repository
  const file = join(DATA, 'board.json'), old = readJson(file, {});
  const board = {
    game: old.game || null,
    branch: oneLine(git('rev-parse', '--abbrev-ref', 'HEAD')),
    commit: oneLine(git('rev-parse', 'HEAD')),
    tasks: old.tasks || [],
    last: old.last || 0,
    news: old.news || [],
    questions: old.questions || [],
    update: { state: 'none', kind: null, tasks: [], from: null, to: null, error: null },
    waiting: { on: false, text: '' },
    usage: old.usage || { text: '' },
    models: old.models || ['Agent'], // who can work here, the main chat's own first
    shipped: old.shipped || [], // what came into the game: { task, at, took, plus, minus }; stays when the task is taken off the list
    ears: 'off',
  };
  const watchers = new Set();
  let last = Math.max(cursor(), events().at(-1)?.n || 0);
  const change = () => {
    const text = JSON.stringify(board);
    writeWhole(file, text);
    for (const res of watchers) res.write(`data: ${text}\n\n`);
  };
  setInterval(() => { for (const res of watchers) res.write(':\n\n') }, 20000).unref();
  change();
  /** Changes a task and keeps what happened, for the owner to read: `what` has text, status, note, who, model, commits. */
  function step(t, what) {
    const now = Date.now(), { status, note } = t;
    Object.assign(t, what);
    t.at = now;
    t.log ||= [];
    if (t.status !== status || t.note !== note || !t.log.length) t.log = [...t.log, { at: now, status: t.status, note: t.note !== note && t.note || '' }].slice(-40);
    if (t.status === 'in' && status !== 'in') {
      let plus = 0, minus = 0;
      for (const c of t.commits) if (/^[0-9a-f]{6,40}$/.test(c)) { const s = git('show', '--shortstat', '--format=', '--no-renames', c) || ''; plus += Number(/(\d+) insertion/.exec(s)?.[1] || 0); minus += Number(/(\d+) deletion/.exec(s)?.[1] || 0) }
      board.shipped = [...board.shipped.filter(s => s.task !== t.id), { task: t.id, at: now, took: now - (t.born || now), plus, minus }].slice(-500);
    } else if (status === 'in' && t.status !== 'in') board.shipped = board.shipped.filter(s => s.task !== t.id);
  }
  function add(what) {
    board.last = Math.max(board.last || 0, ...board.tasks.map(t => t.id)) + 1; // a removed one's number is not used again
    const t = { id: board.last, text: '', status: 'waiting', who: '', model: '', note: '', commits: [], born: Date.now() };
    board.tasks.push(t);
    step(t, what);
    return t;
  }
  return {
    board, change, step, add,
    emit(line) { appendFileSync(join(DATA, 'events.jsonl'), JSON.stringify({ n: ++last, at: Date.now(), line: oneLine(line, 1000) }) + '\n') },
    /** A named server-sent event to the page; false when none is open. */
    send(name, data) {
      for (const res of watchers) res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
      return watchers.size > 0;
    },
    watch(res) {
      watchers.add(res);
      res.on('close', () => watchers.delete(res));
      res.write(`data: ${JSON.stringify(board)}\n\n`);
    },
    task: id => board.tasks.find(t => t.id === Number(id)),
  };
}
