// The page "Try it" (site/try): every wish that its script knows has to give code that goes into the running game, and comes out again.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { parse } from 'acorn';
import { plan } from '../src/hot.js';

const read = f => readFileSync(new URL(`../site/try/${f}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n'), game = read('game.js');
const world = { document: { currentScript: { src: 'http://x/try/agent.js' } }, URL, URLSearchParams, location: { search: '', origin: 'http://x', href: 'http://x/try/session.html' }, localStorage: { setItem() { } }, fetch: async () => new Response(game), Response, Blob, console, setTimeout };
world.window = world;
vm.runInNewContext(read('agent.js').replace("import(new URL('ui/hot.js', document.currentScript.src))", 'null'), world);
const { understand } = world.wingmanTry;

const HOT = ['The ship is gold and much bigger', 'The rocks are donuts', 'Make it neon', 'The rocks leave a trail of dust', 'Three shots at once', 'A sunset sky', 'A boss at the top', 'A shield around the ship', 'Fireworks when a rock breaks',
  'The ship leaves a rainbow trail', 'more rocks', 'fewer rocks', 'make it harder', 'shoot faster', 'Shake the screen when a rock breaks', 'a planet in the background', 'a green sky', 'the bullets are pink and huge', 'make me a duck', 'I want slower rocks, and they are small and blue', 'cats!', 'the score numbers are pink and giant'];
test('every wish of the page to try goes in while the game runs, and out again', () => {
  for (const wish of HOT) {
    const w = understand(wish, null);
    assert.ok(w, `not understood: ${wish}`);
    for (const edit of [w.edit, w.repair].filter(Boolean)) {
      const next = edit(game);
      assert.notEqual(next, game, `changes nothing: ${wish}`);
      parse(next, { ecmaVersion: 'latest', sourceType: 'module' });
      const go = plan([{ url: '/game.js', before: game, after: next }], new Map([['/game.js', next]]));
      assert.ok(go.ok, `${wish}: ${go.why}`);
      const back = plan([{ url: '/game.js', before: next, after: game }], new Map([['/game.js', game]]), go.fresh);
      assert.ok(back.ok, `${wish}, taken back: ${back.why}`);
    }
  }
});
test('all of them together, a drawing at its place, a restart, and what is not known', () => {
  const all = HOT.reduce((code, wish) => understand(wish, null).edit(code), game);
  parse(all, { ecmaVersion: 'latest', sourceType: 'module' });
  assert.match(understand('a duck here', { x: 0.25, y: 0.5, r: 0.1 }).edit(game), /face\('🦆', W \* 0\.25, 300/);
  assert.match(understand('boss', { x: 0.75, y: 0.2, r: 0.1 }).edit(game), /W \* 0\.75/);
  assert.ok(understand('Three times as many stars').restart);
  assert.equal(understand('write me a poem'), null);
  assert.ok(understand('the rocks leave a trail of dust').repair);
});
