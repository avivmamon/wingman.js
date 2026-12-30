// The part for React, with a small stand-in for its developer interface, and the times that Vite writes behind addresses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { timeless } from '../src/html.js';

const load = more => { const world = vm.createContext({ __wingman: {}, ...more }); vm.runInContext('globalThis.window = globalThis;' + readFileSync(new URL('../page/react.js', import.meta.url), 'utf8'), world); return world };
function tree() {
  function App() {} function Car() {} function Sky() {}
  const car = { tag: 15, type: Car, memoizedProps: { a: 1 } }, sky = { tag: 0, type: Sky, memoizedProps: {}, sibling: car }, app = { tag: 0, type: App, memoizedProps: { b: 2 }, child: { tag: 5, type: 'div', child: sky } };
  return { root: { current: { child: app } }, app, car, sky };
}

test('changed components are drawn again, and only those', () => {
  const w = load(), hook = w.__REACT_DEVTOOLS_GLOBAL_HOOK__, t = tree();
  let asked = [], find;
  const id = hook.inject({ setRefreshHandler: f => { find = f }, scheduleRefresh: (root, { updatedFamilies }) => asked.push(...updatedFamilies) });
  hook.onCommitFiberRoot(id, t.root);
  w.__wingman.redraw(['/src/App.tsx App']);
  assert.equal(asked.length, 1);
  assert.equal(find(t.app.type), asked[0]);
  assert.notEqual(asked[0].current, t.app.type, 'another one, else React skips it');
  assert.equal(asked[0].current.name, 'App');
  assert.equal(find(t.car.type), undefined);
  t.app.type = asked[0].current; const first = asked[0]; asked = [];
  w.__wingman.redraw(['/src/App.tsx App']);
  assert.equal(asked[0], first, 'the same family the second time');
  assert.notEqual(asked[0].current, t.app.type);
  asked = []; w.__wingman.redraw(['/src/use.ts useSpeed']);
  assert.equal(asked.length, 3, 'a hook: everybody may use it');
  hook.onCommitFiberRoot(id, { ...t.root, current: { child: null } });
  asked = []; w.__wingman.redraw(['/src/x.js other']);
  assert.equal(asked.length, 0);
});

test('real developer tools keep working, and a React built for players is left alone', () => {
  const heard = [], tools = { renderers: new Map(), supportsFiber: true, inject: () => 7, onCommitFiberRoot: id => heard.push(id) };
  const w = load({ __REACT_DEVTOOLS_GLOBAL_HOOK__: tools }), t = tree();
  assert.equal(tools.inject({}), 7);
  tools.onCommitFiberRoot(7, t.root);
  assert.deepEqual(heard, [7]);
  w.__wingman.redraw(['/a.js App']);
});

test('the times behind addresses are no change', () => {
  const t = 't=1798651474138';
  assert.equal(timeless(`<script src="/src/main.tsx?${t}"></script>`), '<script src="/src/main.tsx"></script>');
  assert.equal(timeless(`import a from "/a.vue?vue&${t}&type=style";import b from '/b.js?${t}&v=1'`), `import a from "/a.vue?vue&type=style";import b from '/b.js?v=1'`);
  assert.equal(timeless('go("/save?t=12")'), 'go("/save?t=12")', 'what the game itself writes stays');
});
