// Several agents at once: their worktrees, tried in a repository that is thrown away.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const CLI = join(import.meta.dirname, '../src/cli.js'), box = mkdtempSync(join(tmpdir(), 'wingman-helpers-'));
const repo = join(box, 'repo'), data = join(box, 'data'), bay = n => join(data, 'bays', String(n));
const env = { ...process.env, WINGMAN_DATA: data };
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[k];

const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (dir, file, text) => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), text) };
const commit = (dir, files, subject) => { for (const [f, t] of Object.entries(files)) write(dir, f, t); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', `${subject}\n\nCo-Authored-By: Test <t@t>`) };
const read = (dir, file) => readFileSync(join(dir, file), 'utf8');
const head = () => git(repo, 'rev-parse', 'HEAD');

const check = (what, ok, more = '') => assert.ok(ok, `${what}\n${more}`);
function helpers(...args) {
  const r = spawnSync(process.execPath, [CLI, 'helpers', ...args], { cwd: repo, env, encoding: 'utf8', timeout: 90000 });
  return { code: r.status, out: r.stdout + r.stderr };
}
function expect(what, args, code, ...patterns) {
  const r = helpers(...args);
  check(what, r.code === code && patterns.every(p => p.test(r.out)), `  helpers ${args.join(' ')} -> ${r.code}\n${r.out}`);
  return r;
}
// a take that must fail leaves the played branch as it was
function refused(what, number, ...patterns) {
  const before = head();
  expect(what, ['take', String(number)], 1, ...patterns);
  check(`${what}: played branch as before`, head() === before && git(repo, 'status', '--porcelain') === '', git(repo, 'status'));
}
const fresh = number => { git(bay(number), 'reset', '-q', '--hard', head()); git(bay(number), 'clean', '-qfd') };   // the throwaway repository only

test('helpers', { timeout: 120000 }, () => { try {
  mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'claude/test');
  for (const [k, v] of [['user.name', 'Test'], ['user.email', 't@t'], ['core.autocrlf', 'false'], ['commit.gpgsign', 'false']]) git(repo, 'config', k, v);
  commit(repo, {
    '.gitignore': 'target/\n',
    'games/g/a.js': 'export const a = 1;\n', 'games/g/b.js': 'export const b = 1;\n', 'wingman.json': '{ "plugin": "wm.mjs" }',
    'wm.mjs': `import { readFileSync } from 'node:fs';
export default ({ root }) => ({ helpers: {
  refuse: ({ path, any }) => path.endsWith('.wasm') ? path + ' is built, not written' : !any && !path.startsWith('games/') ? path + ' is outside of games' : '',
  check: files => files.includes('games/g/a.js') && readFileSync(root + '/games/g/a.js', 'utf8').includes('NOWHERE') ? 'a.js has no NOWHERE' : '',
} })`,
  }, 'the start');

  expect('no command', [], 2, /bays <n>/);
  expect('status before', ['status'], 0, /no bays/);
  expect('bays', ['bays', '3'], 0, /made 1, 2, 3/);
  check('bay branch', git(bay(2), 'rev-parse', '--abbrev-ref', 'HEAD') === 'wingman/test-bay-2');
  expect('bays again', ['bays', '3'], 0, /all were there/);
  expect('status free', ['status'], 0, /bay 1: free/, /bay 3: free/);

  // a task, its commits, take and back
  expect('start', ['start', '1', 'make a two'], 0, /bay 1 at/);
  expect('started bay is busy', ['status'], 0, /bay 1: busy "make a two"/);
  write(bay(1), 'games/g/a.js', 'export const a = 2;\n');
  expect('start on uncommitted work', ['start', '1', 'other'], 1, /uncommitted file/, /a\.js/);
  expect('take with only uncommitted', ['take', '1'], 1, /no new commits/);
  commit(bay(1), {}, 'a is two');
  commit(bay(1), { 'games/g/new.js': 'export const c = 3;\n' }, 'there is a c');
  expect('busy bay status', ['status'], 0, /bay 1: busy.*a is two/, /2 files changed/);
  expect('start on commits not taken', ['start', '1', 'other'], 1, /2 commits not taken/, /a is two/);
  expect('end keeps work', ['end'], 1, /removed bays 2, 3/, /kept bay 1: 2 commits not taken/);
  check('bay 1 still there', existsSync(bay(1)) && !existsSync(bay(2)));
  expect('bays made again', ['bays', '3'], 0, /made 2, 3/);

  // clash
  write(bay(2), 'games/g/a.js', 'export const a = 5;\n');
  expect('clash by own files', ['clash', '2'], 1, /clash with bay 1: games\/g\/a\.js/);
  expect('clash by path', ['clash', '3', 'games/g'], 1, /bay 1/, /bay 2/);
  expect('no clash', ['clash', '3', 'games/g/b.js'], 0, /no clash/);
  fresh(2);

  write(repo, 'stray.txt', 'x');
  expect('take with unclean played', ['take', '1'], 1, /uncommitted/, /stray\.txt/);
  rmSync(join(repo, 'stray.txt'));
  const start = head();
  expect('take', ['take', '1'], 0, /taken from bay 1: [0-9a-f]{8} [0-9a-f]{8}/);
  check('take brought both, in order', git(repo, 'log', '--format=%s', `${start}..HEAD`) === 'there is a c\na is two' && read(repo, 'games/g/a.js').includes('2'));
  expect('free after take', ['status'], 0, /bay 1: free/);
  expect('nothing left to take', ['take', '1'], 1, /no new commits/);

  const two = git(repo, 'rev-parse', 'HEAD~1'), c = head();
  expect('back', ['back', two, c], 0, /taken back/);
  check('back is one commit', git(repo, 'rev-list', '--count', `${c}..HEAD`) === '1' && read(repo, 'games/g/a.js').includes('1') && !existsSync(join(repo, 'games/g/new.js')));
  check('back says what', /Takes back "there is a c" and 1 more/.test(git(repo, 'log', '-1', '--format=%B')) && /Co-Authored-By: Test/.test(git(repo, 'log', '-1', '--format=%B')));
  check('taken stays taken', helpers('status').out.includes('bay 1: free'));

  // back that conflicts
  commit(repo, { 'games/g/b.js': 'export const b = 2;\n' }, 'b is two');
  const older = head();
  commit(repo, { 'games/g/b.js': 'export const b = 3;\n' }, 'b is three');
  let before = head();
  expect('back conflicts', ['back', older], 1, /conflicts in games\/g\/b\.js/);
  check('back conflict changes nothing', head() === before && git(repo, 'status', '--porcelain') === '');

  // cherry-pick conflict: the first commit goes in, the second does not, both must be undone
  fresh(2);
  commit(bay(2), { 'games/g/new2.js': 'export const d = 1;\n' }, 'a d');
  commit(bay(2), { 'games/g/a.js': 'export const a = 7;\n' }, 'a is seven');
  commit(repo, { 'games/g/a.js': 'export const a = 8;\n' }, 'a is eight');
  refused('conflict', 2, /conflicts in games\/g\/a\.js/, /as before/);

  // failing checks
  fresh(2);
  commit(bay(2), { 'games/g/a.js': 'export const a = (;\n' }, 'broken');
  refused('syntax check', 2, /syntax check failed/, /games\/g\/a\.js/);
  fresh(2);
  commit(bay(2), { 'games/g/a.js': 'export const a = "NOWHERE";\n' }, 'bad import');
  refused('imports check', 2, /a\.js has no NOWHERE/);
  // what may not come in
  fresh(2);
  commit(bay(2), { 'games/g/x.wasm': 'x' }, 'wasm');
  refused('wasm commit', 2, /wasm/);
  fresh(2);
  commit(bay(2), { 'games/g/big.bin': 'x'.repeat(1100000) }, 'big');
  refused('big file', 2, /over 1 MB/);
  fresh(2);
  commit(bay(2), { 'notes.txt': 'x' }, 'outside');
  refused('outside path', 2, /outside of games/);
  expect('outside path with --any', ['take', '2', '--any'], 0, /taken from bay 2/);

  // two commands at once: the second waits, and a lock of a process that is gone holds nobody
  const dead = spawnSync(process.execPath, ['-e', '']).pid;
  write(data, 'helpers.lock', `${dead}\ntake\n`);
  expect('stale lock', ['bays', '3'], 0, /all were there/);
  check('lock is gone', !existsSync(join(data, 'helpers.lock')));

  // end
  fresh(1); fresh(2);
  write(bay(3), 'games/g/loose.js', '1\n');
  expect('end with a loose file', ['end'], 1, /removed bays 1, 2/, /kept bay 3: 1 uncommitted file/);
  rmSync(join(bay(3), 'games/g/loose.js'));
  expect('end', ['end'], 0, /removed bays 3/);
  check('nothing left', git(repo, 'worktree', 'list').split('\n').length === 1 && git(repo, 'branch', '--list', 'wingman/*') === '');
} finally {
  rmSync(box, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
} });
