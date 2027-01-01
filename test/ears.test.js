// Who writes a voice down: the first place that answers, with stand-ins. No model, no net.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.WINGMAN_DATA = mkdtempSync(join(tmpdir(), 'ears-test-'));
const { makeEars, pc } = await import('../src/ears.js');
const box = process.env.WINGMAN_DATA, wav = join(box, 'a.wav'), sleep = ms => new Promise(r => setTimeout(r, ms));
writeFileSync(wav, 'RIFF of a kind');
/** A hear.py that says its name; `extra` runs first, `on` for each recording. */
const fake = (name, extra = '', on = '') => [process.execPath, ['-e', `const say = m => console.log(JSON.stringify(m)); ${extra}
  say({ ready: true }); require('readline').createInterface({ input: process.stdin }).on('line', l => { const m = JSON.parse(l); ${on} say({ id: m.id, text: '${name} ' + Buffer.from(m.wav, 'base64') }) }).on('close', () => process.exit())`]];
const longest = { far: 1500, near: 5000 };
const check = (name, start, run) => test(name, { timeout: 20000 }, async () => {
  const states = [], ears = makeEars(s => states.push(s), ['far', 'near'].filter(k => start[k]).map(k => ({ start: start[k], longest: longest[k] })));
  try { await run(ears, states) } finally { ears.stop() }
});
const until = async f => { for (let i = 0; i < 80 && !f(); i++) await sleep(50); assert.ok(f()) };

check('the other computer when it is there, and nothing starts here', { far: fake('far'), near: fake('near', `require('fs').writeFileSync(${JSON.stringify(join(box, 'near-ran'))}, '')`) }, async (ears, states) => {
  await until(() => states.at(-1) === 'ready');
  assert.equal(await ears.hear(wav), 'far RIFF of a kind');
  assert.throws(() => rmSync(join(box, 'near-ran')));
});
check('no other computer: this computer', { far: [process.execPath, ['-e', 'process.exit(255)']], near: fake('near') }, async (ears, states) => {
  await until(() => states.at(-1) === 'ready');
  assert.equal(await ears.hear(wav), 'near RIFF of a kind');
});
check('the other computer goes away in the middle: the same recording is heard here', { far: fake('far', '', 'process.exit(1);'), near: fake('near') }, async (ears, states) => {
  await until(() => states.at(-1) === 'ready');
  assert.equal(await ears.hear(wav), 'near RIFF of a kind');
});
check('the other computer says nothing: not waited for long', { far: fake('far', '', 'return;'), near: fake('near') }, async (ears, states) => {
  await until(() => states.at(-1) === 'ready');
  assert.equal(await ears.hear(wav), 'near RIFF of a kind');
});
const back = join(box, 'awake');
check('the other computer comes back: it is asked again', { far: fake('far', `if (!require('fs').existsSync(${JSON.stringify(back)})) process.exit(1);`), near: fake('near') }, async (ears, states) => {
  await until(() => states.at(-1) === 'ready');
  writeFileSync(back, '');
  assert.equal(await ears.hear(wav), 'near RIFF of a kind');
  let text; await until(() => true); for (let i = 0; i < 40 && !text?.startsWith('far'); i++) { await sleep(50); text = await ears.hear(wav) }
  assert.equal(text, 'far RIFF of a kind');
});
check('one place alone is asked again after it has ended', { near: fake('near', '', 'setTimeout(() => process.exit(1), 30);') }, async ears => {
  assert.equal(await ears.hear(wav), 'near RIFF of a kind'); await sleep(200);
  assert.equal(await ears.hear(wav), 'near RIFF of a kind');
});
check('neither: off, and no text', { far: null, near: null }, async (ears, states) => {
  assert.equal(await ears.hear(wav), null);
  assert.deepEqual(states, []);
});
test('a model is found on Windows, Linux and a Mac, and nothing starts without one', () => {
  const python = join(box, 'python', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'), model = join(box, 'models/turbo');
  mkdirSync(join(python, '..'), { recursive: true }); mkdirSync(model, { recursive: true }); writeFileSync(python, '');
  assert.equal(pc(), null);
  for (const f of ['model.bin', 'weights.safetensors']) { writeFileSync(join(model, f), ''); assert.equal(pc()[0], python); rmSync(join(model, f)) }
});
after(() => rmSync(box, { recursive: true, force: true }));
