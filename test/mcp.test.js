// A client speaks to the MCP server as an agent does: it starts Wingman for a small game, gets a note, and nothing is left running.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

test('the MCP server', { timeout: 30000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'wingman-')), data = join(root, 'data'), port = 20000 + process.pid % 20000;
  const game = createServer((q, a) => a.setHeader('content-type', 'text/html').end('<!doctype html><head></head><body>game</body>'));
  await new Promise(r => game.listen(0, '127.0.0.1', r));
  const child = spawn(process.execPath, [join(import.meta.dirname, '../src/cli.js'), 'mcp'], { cwd: root, env: { ...process.env, WINGMAN_DATA: data, WINGMAN_PORT: String(port), WINGMAN_EARS: 'off' }, stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  let last = 0;
  createInterface({ input: child.stdout }).on('line', l => { const m = JSON.parse(l); waiting.get(m.id)?.(m); waiting.delete(m.id) });
  const ask = (method, params) => new Promise(ok => { waiting.set(++last, ok); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: last, method, params }) + '\n') });
  const use = async (name, args = {}) => (await ask('tools/call', { name, arguments: args })).result;
  try {
    const hello = await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    assert.equal(hello.result.protocolVersion, '2025-06-18');
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    const tools = (await ask('tools/list')).result.tools;
    assert.equal(tools.length, 6);
    assert.ok(tools.every(t => t.title && t.description.length > 60 && t.annotations.openWorldHint === false && Object.values(t.inputSchema.properties).every(p => p.description)));
    assert.match((await ask('prompts/get', { name: 'play' })).result.messages[0].content.text, /wingman_wait/);
    const self = await use('wingman_start', { url: `http://127.0.0.1:${port}/` });
    assert.match(self.content[0].text, /Wingman's own address/, 'else it asks itself for ever');
    assert.equal((await ask('nothing')).error.code, -32601);
    assert.equal((await use('wingman_wait', { seconds: 1 })).isError, true, 'nothing runs yet');
    const started = await use('wingman_start', { url: `http://127.0.0.1:${game.address().port}/` });
    assert.match(started.content[0].text, new RegExp(`wingman\\.localhost:${port}`));
    assert.equal((await use('wingman_start')).isError, undefined, 'a second start finds the first');
    assert.match((await use('wingman_task', { text: 'faster', status: 'working', doing: 'looking' })).content[0].text, /task 1/);
    assert.equal(JSON.parse(readFileSync(join(data, 'board.json'), 'utf8')).tasks[0].note, 'looking');
    const wait = use('wingman_wait', { seconds: 5 });
    appendFileSync(join(data, 'events.jsonl'), '{"n":1,"line":"note 1 text"}\n');
    assert.equal((await wait).content[0].text, 'note 1 text');
    assert.equal((await use('wingman_wait', { seconds: 1 })).content[0].text, 'Nothing happened yet. Call wingman_wait again.', 'a line is given once');
    assert.equal((await use('wingman_note', { note: 7 })).isError, true);
    assert.equal((await use('wingman_update', { tasks: [99] })).isError, true);
    assert.match((await use('wingman_task', { title: 'guessed names', id: '1' })).content[0].text, /task 1/);
    assert.equal((await fetch(`http://127.0.0.1:${port}/`, { headers: { 'x-wingman-through': '1' } })).status, 508);
    const page = await (await fetch(`http://127.0.0.1:${port}/`, { headers: { 'sec-fetch-dest': 'iframe' } })).text(), mine = [...page.matchAll(/src="(\/wingman\/[^"]+)"/g)].map(m => m[1]);
    assert.equal(mine.length, 4);
    for (const src of mine) assert.equal((await fetch(`http://127.0.0.1:${port}${src}`)).status, 200, src);
    assert.match((await use('wingman_say', { text: 'Which?', choices: ['a', 'b'] })).content[0].text, /question 1/);
  } finally {
    const gone = new Promise(r => child.on('exit', r));
    child.stdin.end(); await gone; game.close();
  }
  await new Promise(r => setTimeout(r, 300));
  await assert.rejects(fetch(`http://127.0.0.1:${port}/`), 'Wingman ended with it');
  rmSync(root, { recursive: true, force: true });
});
