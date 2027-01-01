// wingman helpers ... : several agents at once. Each works in a git worktree of its own (a "bay"), and the main one takes what they
// have committed onto the branch that is played. A game without git has none.
//   helpers bays 3 | start 2 "what" | status | clash 2 [path...] | take 2 [--any] | back <commit>... | end
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { DATA, ROOT } from './board.js';
import { loadPlugin } from './plugin.js';

const MB = 1024 ** 2;

class Refused extends Error {}
const refuse = text => { throw new Refused(text) };
const say = text => console.log(text);
const short = id => id.slice(0, 8);
const few = (list, max = 6) => list.slice(0, max).join(', ') + (list.length > max ? `, +${list.length - max} more` : '');
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const env = { ...process.env };
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[k];

function gitIn(dir, ...args) {
  try {
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * MB }).trimEnd();
  } catch (e) {
    const why = `${e.stderr || e.stdout || e.message}`.trim().split('\n').slice(0, 3).join(' / ');
    throw Object.assign(new Error(`git ${args[0]}: ${why}`), { git: true });
  }
}
const git = (...args) => gitIn(ROOT, ...args);
const gitOk = (dir, ...args) => { try { gitIn(dir, ...args); return true } catch { return false } };
const lines = text => text.split('\n').filter(Boolean);

// ---- the lock: two of these commands at once would step on each other

const alive = pid => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } };
const sleep = ms => new Promise(done => setTimeout(done, ms));
const age = file => { try { return Date.now() - statSync(file).mtimeMs } catch { return 0 } };

// who holds the lock now, or null (no lock, or one of dead processes only)
function holder(file) {
  let text;
  try { text = readFileSync(file, 'utf8') } catch { return null }
  const [first, who = ''] = text.split('\n');
  const pids = first.split(' ').map(Number).filter(n => n > 0);
  if (!pids.length) return age(file) < 5000 ? { pid: 0, who } : null;   // just being written
  return pids.some(alive) ? { pid: pids[0], who } : null;
}

// Remove a dead lock. The folder beside it makes sure only one waiter does so at a time.
function breakStale(file) {
  const guard = file + '.break';
  try { mkdirSync(guard) } catch { if (age(guard) > 10000) rmSync(guard, { recursive: true, force: true }); return }
  try { if (existsSync(file) && !holder(file)) rmSync(file, { force: true }) } finally { rmSync(guard, { recursive: true, force: true }) }
}

// Run fn while holding the lock.
async function withLock(fn, { who, file, onWait }) {
  mkdirSync(resolve(file, '..'), { recursive: true });
  let told = false;
  for (;;) {
    try { writeFileSync(file, `${process.pid}\n${who}\n`, { flag: 'wx' }); break }
    catch (e) { if (e.code !== 'EEXIST' && e.code !== 'EPERM') throw e }
    const held = holder(file);
    if (!held) { breakStale(file); await sleep(20); continue }
    if (!told) { told = true; onWait?.(held) }
    await sleep(250);
  }
  try { return await fn() }
  finally { try { if (readFileSync(file, 'utf8').startsWith(`${process.pid}`)) rmSync(file, { force: true }) } catch {} }
}

// ---- the played branch, its bays and what is remembered

function played() {
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  if (branch === 'HEAD') refuse('the played worktree is on no branch');
  if (branch.startsWith('wingman/')) refuse(`this is a bay (${branch}): run this in the played worktree`);
  return { branch, session: branch.split('/').pop() };
}

const stateFile = join(DATA, 'helpers.json');
const readState = () => { try { return JSON.parse(readFileSync(stateFile, 'utf8')) } catch { return {} } };
function remembered(session) {
  const all = readState();
  const mine = all[session] ?? { taken: {}, tasks: {} };
  const save = () => { mkdirSync(DATA, { recursive: true }); all[session] = mine; writeFileSync(stateFile + '.tmp', JSON.stringify(all, null, 1)); renameSync(stateFile + '.tmp', stateFile) };
  return { ...mine, save };
}

const branchOf = (session, n) => `wingman/${session}-bay-${n}`;
const bayDir = n => join(DATA, 'bays', String(n));
const same = (a, b) => { const real = p => { try { return realpathSync.native(p) } catch { return resolve(p) } }; const [x, y] = [real(a), real(b)]; return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y };

function worktrees() {
  return git('worktree', 'list', '--porcelain').split(/\n\n+/).map(block => ({
    path: /^worktree (.*)$/m.exec(block)?.[1],
    branch: /^branch refs\/heads\/(.*)$/m.exec(block)?.[1],
  }));
}

// this session's bays: { n, branch, dir, there }
function bays(session) {
  const prefix = `wingman/${session}-bay-`;
  const trees = worktrees();
  return lines(git('for-each-ref', '--format=%(refname:short)', 'refs/heads/wingman/'))
    .filter(b => b.startsWith(prefix) && /^\d+$/.test(b.slice(prefix.length)))
    .map(branch => {
      const n = Number(branch.slice(prefix.length)), dir = bayDir(n);
      const tree = trees.find(t => t.branch === branch);
      return { n, branch, dir, tree: tree?.path, there: !!tree && same(tree.path, dir) && existsSync(join(dir, '.git')) };
    })
    .sort((a, b) => a.n - b.n);
}

function bay(session, text) {
  const n = Number(text);
  const found = bays(session).find(b => b.n === n && b.there);
  if (!found) refuse(`no bay ${text ?? '?'} here: make it with "bays ${Number.isInteger(n) && n > 0 ? n : 1}"`);
  return found;
}

// uncommitted files of a worktree
function dirty(dir) {
  const parts = gitIn(dir, 'status', '--porcelain', '-z', '--untracked-files=all').split('\0').filter(Boolean);
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    files.push(parts[i].replace(/^.{0,2} /, ''));
    if (/^[RC]/.test(parts[i])) files.push(parts[++i]);
  }
  return files;
}

// the bay's commits that the played branch does not have, oldest first
function pending(branch, taken) {
  const ids = lines(git('rev-list', '--reverse', '--topo-order', `HEAD..${branch}`));
  if (!ids.length) return [];
  const there = new Set(lines(git('cherry', 'HEAD', branch)).filter(l => l.startsWith('-')).map(l => l.slice(2)));
  return ids.filter(id => !taken[id] && !there.has(id) && !emptyMerge(id));
}
const parents = id => git('rev-list', '--parents', '-n', '1', id).split(' ').slice(1);
// a merge that changed nothing by hand (a helper bringing its bay up to date)
const emptyMerge = id => parents(id).length > 1 && !git('diff-tree', '--cc', '--no-commit-id', '--name-only', '-r', id);

const subject = id => git('log', '-1', '--format=%s', id);
const filesOf = id => git('diff-tree', '-r', '--root', '--no-commit-id', '--name-only', '--no-renames', '-z', id).split('\0').filter(Boolean);
const changed = (b, taken, commits = pending(b.branch, taken), loose = dirty(b.dir)) => [...new Set([...commits.flatMap(filesOf), ...loose])];

// why a bay has work that must not be lost, or ''
function work(b, taken) {
  const why = [];
  const files = dirty(b.dir), commits = pending(b.branch, taken);
  if (files.length) why.push(`${count(files.length, 'uncommitted file')} (${few(files, 4)})`);
  if (commits.length) why.push(`${count(commits.length, 'commit')} not taken (${few(commits.map(id => `${short(id)} ${subject(id)}`), 3)})`);
  if (gitIn(b.dir, 'rev-parse', '--abbrev-ref', 'HEAD') !== b.branch) why.push('another branch or commit checked out');
  return why.join('; ');
}

// ---- bays

function makeBays(wanted) {
  const n = Number(wanted);
  if (!Number.isInteger(n) || n < 1 || n > 8) refuse('how many bays? 1 to 8');
  const { session } = played();
  const known = bays(session), made = [];
  const memory = remembered(session);
  mkdirSync(join(DATA, 'bays'), { recursive: true });
  for (let i = 1; i <= n; i++) {
    const branch = branchOf(session, i), dir = bayDir(i), old = known.find(b => b.n === i);
    if (old?.there) continue;
    if (old?.tree && !same(old.tree, dir)) refuse(`branch ${branch} is checked out elsewhere: ${old.tree}`);
    if (old?.tree) git('worktree', 'remove', '--force', old.tree);   // its folder is gone, only the entry is left
    if (existsSync(dir) && readdirSync(dir).length) refuse(`${dir} is in use (another session's bay?): not touched`);
    // a branch left over keeps its commits; one without any starts from the played commit
    if (old && pending(branch, memory.taken).length) git('worktree', 'add', '--quiet', dir, branch);
    else git('worktree', 'add', '--quiet', '-B', branch, dir, 'HEAD');
    made.push(i);
  }
  say(`bays 1-${n} ready at ${short(git('rev-parse', 'HEAD'))} (${made.length ? `made ${made.join(', ')}` : 'all were there'}) in ${join(DATA, 'bays')}`);
}

function start(number, what) {
  const { session } = played();
  const b = bay(session, number);
  if (!what) refuse('start needs a few words about the task');
  const memory = remembered(session);
  const why = work(b, memory.taken);
  if (why) refuse(`bay ${b.n} not started, it has ${why}`);
  gitIn(b.dir, 'reset', '--quiet', '--keep', git('rev-parse', 'HEAD'));
  memory.tasks[b.n] = what;
  memory.save();
  say(`bay ${b.n} at ${short(git('rev-parse', 'HEAD'))} for "${what}": ${b.dir}`);
}

function status() {
  const { session } = played();
  const { taken, tasks } = remembered(session);
  const all = bays(session);
  if (!all.length) return say('no bays');
  for (const b of all) {
    if (!b.there) { say(`bay ${b.n}: folder missing (branch ${b.branch}, ${count(pending(b.branch, taken).length, 'commit')} not taken)`); continue }
    const commits = pending(b.branch, taken), loose = dirty(b.dir), files = changed(b, taken, commits, loose);
    const busy = commits.length || loose.length || tasks[b.n];
    say(`bay ${b.n}: ${busy ? 'busy' : 'free'}${tasks[b.n] ? ` "${tasks[b.n]}"` : ''}${commits.length ? `, not taken: ${few(commits.map(id => `${short(id)} ${subject(id)}`), 3)}` : ''}`);
    if (files.length) say(`  ${count(files.length, 'file')} changed: ${few(files)}${loose.length ? `; uncommitted: ${few(loose, 4)}` : ''}`);
  }
}

function clash(number, paths) {
  const { session } = played();
  const b = bay(session, number);
  const { taken } = remembered(session);
  const tidy = p => {
    if (isAbsolute(p)) { const inBay = relative(b.dir, p); p = inBay.startsWith('..') || isAbsolute(inBay) ? relative(ROOT, p) : inBay }
    return p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
  };
  const mine = paths.length ? paths.map(tidy) : changed(b, taken);
  const touches = (x, y) => x === y || x.startsWith(y + '/') || y.startsWith(x + '/');
  let found = 0;
  for (const other of bays(session).filter(o => o.n !== b.n && o.there)) {
    const both = changed(other, taken).filter(f => mine.some(m => touches(f, m)));
    if (both.length) { found++; say(`clash with bay ${other.n}: ${few(both)}`) }
  }
  if (!found) return say(`no clash for bay ${b.n} (${count(mine.length, 'path')})`);
  process.exitCode = 1;
}

// ---- take and back

// what may not come onto the played branch
function forbidden(id, any) {
  if (parents(id).length > 1) return `${short(id)} is a merge: the helper should make plain commits`;
  const parts = git('diff-tree', '-r', '--no-commit-id', '--no-renames', '-z', id).split('\0').filter(Boolean);
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [, mode, , blob] = parts[i].split(' '), path = parts[i + 1];
    const size = /^0+$/.test(blob) || mode === '160000' ? 0 : Number(git('cat-file', '-s', blob));
    if (size > MB) return `${short(id)} adds a file over 1 MB: ${path}`;
    const no = rules.refuse?.({ path, size, any });
    if (no) return `${short(id)}: ${no}`;
  }
  return '';
}

// '' when the text parses as this kind of file; else why not. A .js may be a module or a plain script.
function syntax(file, text) {
  let why = '';
  for (const type of file.endsWith('.mjs') ? ['module'] : file.endsWith('.cjs') ? ['commonjs'] : ['module', 'commonjs']) {
    try {
      execFileSync(process.execPath, [`--input-type=${type}`, '--check'], { input: text, stdio: ['pipe', 'pipe', 'pipe'], encoding: 'utf8' });
      return '';
    } catch (e) {
      const out = `${e.stderr}`.split('\n');
      why ||= `${out.find(l => /Error/.test(l)) ?? 'syntax error'} ${out[0].match(/:\d+$/)?.[0] ?? ''}`.trim();
    }
  }
  return why;
}

// a file that did not parse before the take either (a snippet for the console) is no reason to refuse it
const parsedBefore = (before, file) => {
  let old;
  try { old = git('show', `${before}:${file}`) } catch { return true }
  return !syntax(file, old);
};

async function checks(files, before) {
  for (const f of files.filter(f => /\.[cm]?js$/.test(f) && existsSync(join(ROOT, f)))) {
    const bad = syntax(f, readFileSync(join(ROOT, f), 'utf8'));
    if (bad && parsedBefore(before, f)) return { why: `syntax check failed, ${f}: ${bad}`, files: [f] };
  }
  const why = await rules.check?.(files, ROOT);
  if (why) return { why, files };
  return null;
}

async function take(number, any) {
  const { session } = played();
  const b = bay(session, number);
  const memory = remembered(session);
  const loose = dirty(ROOT);
  if (loose.length) refuse(`not taken: the played worktree has uncommitted files: ${few(loose)}`);
  const commits = pending(b.branch, memory.taken);
  if (!commits.length) refuse(`bay ${b.n} has no new commits${dirty(b.dir).length ? ' (only uncommitted files)' : ''}`);
  for (const id of commits) { const bad = forbidden(id, any); if (bad) refuse(`not taken: ${bad}`) }

  const before = git('rev-parse', 'HEAD'), made = [], done = {};
  const putBack = () => {
    gitOk(ROOT, 'cherry-pick', '--abort');
    const since = lines(git('rev-list', `${before}..HEAD`));
    if (since.some(id => !made.includes(id))) return say(`somebody else committed meanwhile: ${since.map(short).join(' ')} left as it is, look by hand`);
    git('reset', '--quiet', '--keep', before);
  };
  try {
    for (const id of commits) {
      try { git('cherry-pick', id) }
      catch (e) {
        const files = lines(git('diff', '--name-only', '--diff-filter=U'));
        // nothing left of it: the played branch has the change already
        if (!files.length && gitOk(ROOT, 'rev-parse', '-q', '--verify', 'CHERRY_PICK_HEAD') && gitOk(ROOT, 'diff', '--cached', '--quiet')) { git('cherry-pick', '--skip'); done[id] = git('rev-parse', 'HEAD'); continue }
        putBack();
        refuse(files.length ? `not taken: ${short(id)} conflicts in ${few(files)}; the played branch is as before` : `not taken: ${e.message}; the played branch is as before`);
      }
      made.push(git('rev-parse', 'HEAD'));
      done[id] = made.at(-1);
    }
    const bad = await checks([...new Set(commits.flatMap(filesOf))], before);
    if (bad) { putBack(); refuse(`not taken: ${bad.why}\nfiles: ${few(bad.files)}; the played branch is as before`) }
  } catch (e) {
    if (!(e instanceof Refused)) putBack();
    throw e;
  }
  Object.assign(memory.taken, done);
  delete memory.tasks[b.n];
  memory.save();
  const left = dirty(b.dir);
  say(`taken from bay ${b.n}: ${made.length ? made.map(short).join(' ') : 'nothing new (the played branch had it)'}`);
  if (left.length) say(`bay ${b.n} still has uncommitted files: ${few(left, 4)}`);
}

function back(names) {
  played();
  if (!names.length) refuse('which commits?');
  const loose = dirty(ROOT);
  if (loose.length) refuse(`not taken back: the played worktree has uncommitted files: ${few(loose)}`);
  const ids = [...new Set(names.flatMap(n => n.split(',')).filter(Boolean).map(n => {
    let id;
    try { id = git('rev-parse', '--verify', '--quiet', `${n}^{commit}`) } catch { refuse(`no commit ${n}`) }
    if (!gitOk(ROOT, 'merge-base', '--is-ancestor', id, 'HEAD')) refuse(`${n} is not on the played branch`);
    return id;
  }))];
  const order = lines(git('rev-list', '--topo-order', 'HEAD'));
  ids.sort((a, b) => order.indexOf(a) - order.indexOf(b));   // newest first
  const before = git('rev-parse', 'HEAD'), made = [];
  for (const id of ids) {
    try { git('revert', '--no-edit', id); made.push(git('rev-parse', 'HEAD')) }
    catch (e) {
      const files = lines(git('diff', '--name-only', '--diff-filter=U'));
      gitOk(ROOT, 'revert', '--abort');
      if (lines(git('rev-list', `${before}..HEAD`)).every(c => made.includes(c))) git('reset', '--quiet', '--keep', before);
      refuse(files.length ? `not taken back: ${short(id)} conflicts in ${few(files)}; nothing changed` : `not taken back: ${e.message}; nothing changed`);
    }
  }
  const subjects = ids.map(subject);
  const authors = [...new Set(ids.flatMap(id => lines(git('log', '-1', '--format=%B', id)).filter(l => /^Co-Authored-By:/i.test(l))))];
  const title = `Takes back "${subjects[0]}"${ids.length > 1 ? ` and ${ids.length - 1} more` : ''}`;
  const body = [ids.length > 1 ? subjects.map(s => `- ${s}`).join('\n') : '', `Reverts ${ids.map(short).join(' ')}.`, authors.join('\n')].filter(Boolean);
  // one commit for all of them
  git('reset', '--quiet', '--soft', before);
  git('commit', '--quiet', '--allow-empty', ...[title, ...body].flatMap(t => ['-m', t]));
  say(`taken back ${ids.map(short).join(' ')} in ${short(git('rev-parse', 'HEAD'))}`);
}

// ---- the end

function end() {
  const { session } = played();
  const memory = remembered(session);
  const removed = [], kept = [];
  for (const b of bays(session)) {
    try {
      if (b.tree && !same(b.tree, b.dir)) { kept.push(`bay ${b.n}: checked out elsewhere (${b.tree})`); continue }
      const why = b.there ? work(b, memory.taken) : pending(b.branch, memory.taken).length ? 'commits not taken' : '';
      if (why) { kept.push(`bay ${b.n}: ${why}`); continue }
      if (b.there) git('worktree', 'remove', b.dir);
      else if (b.tree) git('worktree', 'remove', '--force', b.tree);
      git('branch', '--quiet', '-D', b.branch);
      delete memory.tasks[b.n];
      removed.push(b.n);
    } catch (e) { kept.push(`bay ${b.n}: ${e.message}`) }
  }
  // what was taken from branches that are gone need not be remembered
  if (!kept.length) for (const id of Object.keys(memory.taken)) delete memory.taken[id];
  memory.save();
  say(removed.length ? `removed bays ${removed.join(', ')}` : 'no bay removed');
  for (const k of kept) say(`kept ${k}`);
  if (kept.length) process.exitCode = 1;
}

const USAGE = 'wingman helpers bays <n> | start <n> "what" | status | clash <n> [path...] | take <n> [--any] | back <commit>... | end';

let rules = {}; // what this game says to what a helper brings: { refuse, check } of its plug-in

async function main([command, ...args]) {
  const alone = fn => withLock(fn, { who: command, file: join(DATA, 'helpers.lock'), onWait: h => say(`waiting for "${h.who}" to finish`) });
  if (command === 'bays') await alone(() => makeBays(args[0]));
  else if (command === 'start') await alone(() => start(args[0], args.slice(1).join(' ')));
  else if (command === 'status') status();
  else if (command === 'clash') clash(args[0], args.slice(1));
  else if (command === 'take') { rules = (await loadPlugin()).helpers ?? {}; await alone(() => take(args.find(a => a !== '--any'), args.includes('--any'))) }
  else if (command === 'back') await alone(() => back(args));
  else if (command === 'end') await alone(end);
  else { say(USAGE); process.exitCode = 2 }
}

try { await main(process.argv.slice(2)) }
catch (e) { say(e instanceof Refused ? e.message : `failed: ${e.message}`); process.exitCode = 1 }
