// A module runs with its hooks, is changed while it runs, and keeps what it had.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plan, serve } from '../src/hot.js';
(0, eval)(readFileSync(new URL('../page/runtime.js', import.meta.url), 'utf8'));

let nth = 0;
async function run(source) {
  const url = `/t${++nth}.js`, code = serve(url, source);
  assert.equal(code.split('\n').length, source.split('\n').length, 'every line keeps its number');
  assert.notEqual(code, source);
  const m = await import('data:text/javascript,' + encodeURIComponent(code));
  let text = source, fresh = new Map();
  return { m, url, async swap(next, ms = 60) {
    const p = plan([{ url, before: text, after: next }], new Map([[url, next]]), fresh);
    if (!p.ok) return p;
    const r = await __wingman.put(p.steps, ms);
    assert.deepEqual(r.missed, []);
    text = next; fresh = p.fresh;
    return { ...r, steps: p.steps };
  } };
}
const change = (s, a, b) => { assert.ok(s.includes(a), a); return s.replace(a, () => b) };

const GAME = `
const SPEED = 5, HALF = SPEED / 2;
export const LIMIT = 10;
const TABLE = { a: 1, list: [1, 2], deep: { x: 1 } };
export const held = TABLE;
let score = 0;
export const add = (n, by = 1) => { score += n * by; return score };
export const twice = v => ({ v: v * 2 });
export function half() { return HALF }
export function* steps(n) { for (let i = 0; i < n; i++) yield i }
export async function later(v) { return await v }
class Base { hello() { return 'base' } }
export class Kart extends Base {
  speed = 1; #fuel = 7;
  static made = 3;
  tick = (dt) => this.speed * dt;
  get fuel() { return this.#fuel }
  set fuel(v) { this.#fuel = v }
  hello() { return super.hello() + '!' }
  drive(n) { this.speed += SPEED * n; return this.speed }
}
export class Plain { x = 1; constructor(y) { this.y = y } sum() { return this.x + this.y } }
export function makeWorld(size) {
  let t = 0;
  function step() { t++; return t * size }
  return { step, get t() { return t } };
}
`;
test('runs the same with its hooks', async () => {
  const { m } = await run(GAME);
  const k = new m.Kart();
  assert.equal(m.add(2), 2); assert.deepEqual(m.twice(2), { v: 4 }); assert.equal(m.half(), 2.5);
  assert.deepEqual([...m.steps(3)], [0, 1, 2]); assert.equal(await m.later(4), 4);
  assert.equal(k.drive(1), 6); assert.equal(k.tick(2), 12); assert.equal(k.fuel, 7); assert.equal(k.hello(), 'base!');
  assert.equal(new m.Plain(2).sum(), 3);
});
test('a method, with super and private fields; what lives keeps its state', async () => {
  const { m, swap } = await run(GAME), k = new m.Kart();
  k.drive(2); k.fuel = 3;
  await swap(change(change(GAME, "super.hello() + '!'", "super.hello() + '?'"), 'return this.#fuel }', 'return this.#fuel * 2 }'));
  assert.equal(k.hello(), 'base?'); assert.equal(k.speed, 11); assert.equal(k.fuel, 6);
  k.fuel = 5; assert.equal(k.fuel, 10);
});
test('a constant, what is worked out from it, an exported one, a table in place', async () => {
  const { m, swap } = await run(GAME), k = new m.Kart(), table = m.held;
  await swap(change(change(change(GAME, 'SPEED = 5', 'SPEED = 8'), 'LIMIT = 10', 'LIMIT = 11'), 'deep: { x: 1 }', 'deep: { x: 9, y: 2 }'));
  assert.equal(k.drive(1), 9); assert.equal(m.half(), 4); assert.equal(m.LIMIT, 11);
  assert.equal(m.held, table); assert.deepEqual(table.deep, { x: 9, y: 2 });
});
test('says what was not called, and that a value was read', async t => {
  const { m, swap } = await run(GAME), k = new m.Kart();
  const on = setInterval(() => k.drive(0), 5); t.after(() => clearInterval(on)); // also when it fails: an open timer keeps the run going for ever
  const r = await swap(change(GAME, 'SPEED = 5', 'SPEED = 6'), 200);
  clearInterval(on);
  assert.deepEqual(r.later, [], 'half() was not called, but drive() was');
  const q = await swap(change(change(GAME, 'SPEED = 5', 'SPEED = 6'), 'v * 2', 'v * 3'));
  assert.deepEqual(q.later.length, 1); assert.deepEqual(m.twice(2), { v: 6 });
});
test('arrow functions, also one that somebody else holds, and new parameters', async () => {
  const { m, swap } = await run(GAME), k = new m.Kart(), add = m.add, tick = k.tick;
  add(1);
  await swap(change(change(GAME, 'score += n * by', 'score += n * by * 10'), 'this.speed * dt', 'this.speed * dt + 100'));
  assert.equal(add(1), 11); assert.equal(tick(1), 101);
});
test('new functions, constants, classes and fields, and changes to them later', async () => {
  const { m, swap } = await run(GAME), k = new m.Kart(), p = new m.Plain(1);
  let next = change(change(GAME, 'speed = 1;', 'speed = 1; horn = 4; bag = [];'), 'this.speed += SPEED * n; return this.speed', 'this.bag.push(n); return boost(this.horn) + EXTRA.a')
    + 'const EXTRA = { a: 100 };\nfunction boost(v) { return v * 2 }\nexport class Shell { hot = 1; go() { return this.hot } }\n';
  await swap(next);
  assert.equal(k.drive(3), 108); assert.deepEqual(k.bag, [3]); assert.equal(new m.Kart().horn, 4);
  await swap(next = change(change(next, 'v * 2 }\nexport', 'v * 3 }\nexport'), 'a: 100', 'a: 200'));
  assert.equal(k.drive(1), 212); assert.deepEqual(k.bag, [3, 1], 'what is new was not begun again');
  next = change(next, 'x = 1; constructor(y) { this.y = y }', 'x = 5; z = 2; constructor(y) { this.y = y * 10 }');
  await swap(next);
  assert.equal(p.sum(), 6); assert.equal(p.z, 2); assert.equal(new m.Plain(1).sum(), 15);
});
test('the constructor of a class made from another; what it sets goes to those that live', async () => {
  const src = `class Body { constructor(at) { this.at = at; this.kind = new.target.name } push() { return 1 } }
export class Ship extends Body {
  max; #hull = 9;
  tick = () => this.max;
  constructor(at, name) { super(at); this.max = 200; this.size = 1; this.name = name; this.first = super.push() }
  hull() { return this.#hull }
}
export class Fast extends Ship { constructor(at) { super(at, 'fast'); this.max = 900 } }
export class Rock extends Body { }
`;
  const { m, swap } = await run(src), s = new m.Ship(3, 'a'), hurt = new m.Ship(1, 'b'), f = new m.Fast(2);
  hurt.max = 50;
  let next = change(src, 'this.max = 200;', 'this.max = 320; this.glow = 0.5;');
  let r = await swap(next);
  assert.deepEqual(r.later, [], 'those that live have it');
  assert.equal(s.max, 320); assert.equal(s.glow, 0.5); assert.equal(s.tick(), 320);
  assert.equal(hurt.max, 50, 'one with another value keeps it'); assert.equal(f.max, 900);
  const n = new m.Ship(7, 'c');
  assert.ok(n instanceof m.Ship); assert.equal(n.constructor, m.Ship); assert.equal(n.max, 320); assert.equal(n.at, 7); assert.equal(n.name, 'c'); assert.equal(n.first, 1); assert.equal(n.hull(), 9); assert.equal(n.kind, 'Ship');
  const g = new m.Fast(4); assert.ok(g instanceof m.Fast); assert.equal(g.max, 900); assert.equal(g.glow, 0.5);
  r = await swap(next = change(change(next, 'this.name = name;', "this.name = name + '!';"), 'class Rock extends Body { }', 'class Rock extends Body { constructor(at) { super(at); this.hard = 5 } }'));
  assert.equal(r.later.length, 2, 'the rest shows with the next one');
  assert.equal(s.name, 'a'); assert.equal(new m.Ship(1, 'd').name, 'd!'); assert.equal(new m.Rock(1).hard, 5);
  await swap(change(next, 'this.max = 320', 'this.max = 400')); assert.equal(n.max, 400); assert.equal(new m.Ship(1, 'e').max, 400);
});
test('a method that an engine took at the start, and one that it took later', async t => {
  const src = 'const BY = 1;\nexport class Level { n = 0; update(dt, by = 1) { this.n += dt * by * BY } get twice() { return this.n * 2 } static make() { return new Level() } *all() { yield this.n } }\n';
  const { m, swap } = await run(src), s = new m.Level(), first = s.update, make = m.Level.make;
  let next = change(src, 'this.n += dt * by * BY', 'this.n += dt * by * BY * 10'), on = setInterval(() => first.call(s, 0), 5); t.after(() => clearInterval(on));
  const r = await swap(next, 200);
  assert.deepEqual(r.later, [], 'the held one counts as called');
  first.call(s, 1); assert.equal(s.n, 10); first.call(s, 1, 2); assert.equal(s.n, 30);
  const second = s.update;
  await swap(next = change(next, 'BY * 10', 'BY * 100'), 50); s.n = 0;
  first.call(s, 1); second.call(s, 1); s.update(1); assert.equal(s.n, 300);
  assert.deepEqual((await swap(next = change(next, 'BY = 1', 'BY = 2'), 200)).later, []);
  clearInterval(on);
  await swap(change(change(change(next, 'this.n * 2', 'this.n * 3'), 'return new Level()', 'const l = new Level(); l.n = 5; return l'), 'yield this.n', 'yield this.n; yield 1'), 50);
  s.n = 1; assert.equal(s.twice, 3); assert.equal(make().n, 5); assert.deepEqual([...s.all()], [1, 1]);
});
test('functions inside a function that made something keep their variables', async () => {
  const { m, swap } = await run(GAME), w = m.makeWorld(2), step = w.step;
  step(); step();
  const next = change(GAME, 'return t * size }', 'return t * size + more() }') + 'function more() { return 1000 }\n';
  await swap(next);
  assert.equal(step(), 1006); assert.equal(m.makeWorld(1).step(), 1001);
  await swap(change(next, 'let t = 0;', 'let t = 50;'));
  assert.equal(w.t, 3); assert.equal(m.makeWorld(1).t, 50);
});
test('refuses what runs once', async () => {
  const { swap } = await run(GAME);
  assert.match((await swap(GAME + 'addEventListener("x", add);')).why, /runs once/);
  assert.match((await swap(change(GAME, 'let score = 0', 'let score = add(3)'))).why, /score/);
  assert.match((await swap(change(GAME, 'v * 2', 'v * '))).why, /does not parse/);
});
test('a value that another module reads, and an import that is new', async () => {
  const lib = `/lib${++nth}.js`, user = `/user${nth}.js`;
  const A = 'export const SIZE = 2;\nexport function area() { return SIZE * SIZE }\n', B = `import { SIZE } from '${lib}';\nconst WIDE = SIZE * 10;\nexport function wide() { return WIDE }\n`;
  const at = code => 'data:text/javascript,' + encodeURIComponent(code), a = at(serve(lib, A));
  const m = await import(at(serve(user, B).replace(`'${lib}'`, JSON.stringify(a))));
  const A2 = 'export const SIZE = 3;\nexport function area() { return SIZE * SIZE }\nexport const fresh = () => 77;\n';
  const B2 = B.replace('{ SIZE }', '{ SIZE, fresh }').replace('return WIDE }', 'return WIDE + fresh() }');
  const p = plan([{ url: user, before: B, after: B2 }, { url: lib, before: A, after: A2 }], new Map([[lib, A2], [user, B2]]));
  assert.ok(p.ok, p.why);
  for (const s of p.steps) if (s.imports) s.imports = []; // Node cannot import these addresses; the new name was given by the module itself
  const r = await __wingman.put(p.steps, 60);
  assert.deepEqual(r.missed, []);
  assert.equal(m.wide(), 107);
});

// ---- classic scripts, the way many older and one-page games are written ----
import vm from 'node:vm';
test('a classic script: prototypes, tables of functions, a game in one function, variables', async () => {
  const world = vm.createContext({ performance, setTimeout, console, WeakRef, seen: [] });
  world.globalThis = world;
  vm.runInContext(readFileSync(new URL('../page/runtime.js', import.meta.url), 'utf8'), world);
  const run = code => vm.runInContext(code, world), url = '/game.js';
  let now = `
var speed = 4;
function Grid(size) { this.size = size; this.gap = 2; this.cells = [] }
Grid.prototype.add = function (n) { this.cells.push(n); return this.cells.length };
Grid.make = function (n) { return new Grid(n) };
Grid.prototype.far = { away: function () { return 1 } };
var Game = { score: 0, look: { hue: 1, paint: function () { return 'red' } }, tick(dt) { this.score += dt * speed; return this.score }, end: () => 'over' };
(function () {
  var hits = 0;
  function hit() { hits++; return hits }
  window_hit = hit;
})();
function start() { return speed }
`;
  run(serve(url, now, true));
  let fresh = new Map();
  const swap = async next => {
    const p = plan([{ url, before: now, after: next, classic: true }], new Map([[url, next]]), fresh, new Set([url]));
    if (!p.ok) return p;
    const r = await world.__wingman.put(p.steps, 40);
    assert.equal(r.missed.join(), '');
    now = next; fresh = p.fresh;
    return r;
  };
  run('g = new Grid(4); g.add(1); held = g.add; tick = Game.tick; Game.tick(1); window_hit()');
  assert.equal(run('Game.score'), 4);
  await swap(change(change(now, 'this.cells.push(n);', 'this.cells.push(n, n);'), 'dt * speed', 'dt * speed * 10'));
  assert.equal(run('g.add(5)'), 3); assert.equal(run('held.call(g, 1)'), 5); assert.equal(run('Game.tick(1)'), 44, 'the score stays'); assert.equal(run('tick.call(Game, 1)'), 84);
  await swap(change(change(now, 'this.gap = 2', 'this.gap = 6'), 'hue: 1', 'hue: 2'));
  assert.equal(run('g.gap'), 6); assert.equal(run('new Grid(1).gap'), 6); assert.ok(run('new Grid(1) instanceof Grid && Grid.make(3).add(1) === 2')); assert.equal(run('Game.look.hue'), 2); assert.equal(run('Game.score'), 84);
  await swap(change(change(now, 'hits++;', 'hits += 10;'), "return 'red'", "return 'blue'")); assert.equal(run('window_hit()'), 11); assert.equal(run('Game.look.paint()'), 'blue');
  await swap(change(now, 'speed = 4', 'speed = 5')); assert.equal(run('start()'), 5);
  run('speed = 9');
  const r = await swap(change(now, 'speed = 5', 'speed = 6')); assert.equal(run('speed'), 9); assert.match(r.later.join(), /changed it since/);
  await swap(change(now, 'function start() {', "Grid.prototype.clear = function () { this.cells = []; return bonus() };\nfunction bonus() { return 7 }\nvar extra = { on: true };\nfunction start() {"));
  assert.equal(run('g.clear()'), 7); assert.equal(run('bonus() + (extra.on ? 1 : 0)'), 8);
  await swap(change(now, 'return 7', 'return 8')); assert.equal(run('g.clear()'), 8); assert.equal(run('bonus()'), 8);
  assert.match((await swap(now + 'start();')).why, /runs once/);
});

test('a table with a getter keeps its state too', async () => {
  const src = "function make() { let n = 0; const api = { get size() { return n }, add(by) { n += by; return n } }; return api }\nexport const box = make();\n";
  const { m, swap } = await run(src);
  m.box.add(3);
  await swap(change(src, 'n += by', 'n += by * 10')); assert.equal(m.box.add(1), 13); assert.equal(m.box.size, 13);
});

test('what a function gives back gets new parts, also when it is called where it stands', async () => {
  const src = "function make() { let n = 0; function add(by) { n += by; return n } return { add, peek: () => n } }\nexport const box = make();\nexport const game = (() => { let hp = 5; const hurt = by => { hp -= by; return hp }; return { hurt } })();\nexport const run = () => box.add(1);\n";
  const { m, swap } = await run(src);
  m.box.add(3); m.game.hurt(1);
  let next = change(change(src, 'return { add, peek', 'function pop() { n = 0; return add(7) } return { add, pop, peek'), 'box.add(1)', 'box.pop()');
  await swap(next); assert.equal(m.run(), 7); assert.equal(m.box.peek(), 7);
  next = change(next, 'add(7)', 'add(8)'); await swap(next); assert.equal(m.run(), 8);
  next = change(next, 'peek: () => n', 'peek: () => -n'); await swap(next); assert.equal(m.box.peek(), -8);
  next = change(change(next, 'hp -= by', 'hp -= by * 2'), 'return { hurt }', 'return { hurt, heal() { hp = 9; return hp } }'); await swap(next);
  assert.equal(m.game.hurt(1), 2); assert.equal(m.game.heal(), 9);
});

test('lines that only set something are run again', async () => {
  const src = 'const sun = { at: [0], set(...v) { this.at = v }, hue: 1 };\nexport const read = () => [...sun.at, sun.hue];\nsun.set(1, 2);\nsun.hue = 5;\n';
  const { m, swap } = await run(src);
  assert.deepEqual(m.read(), [1, 2, 5]);
  const next = change(change(src, 'sun.set(1, 2)', 'sun.set(3, 4)'), 'sun.hue = 5', 'sun.hue = 7');
  await swap(next); assert.deepEqual(m.read(), [3, 4, 7]);
  assert.match((await swap(change(next, 'sun.hue = 7', 'sun.size = 7'))).why, /runs once/);
});

test('a material or a lamp made once gets what is different, and keeps the rest', async () => {
  const src = `class Color { constructor(v) { this.v = v } equals(o) { return o.v === this.v } copy(o) { this.v = o.v; return this } }
class BallMaterial { constructor(o) { this.isMaterial = true; this.uuid = Math.random(); this.color = new Color(1); this.glow = 0; for (const k in o) this[k] = k === 'color' ? new Color(o[k]) : o[k] } }
class Mesh { constructor(g, m) { this.g = g; this.material = m } }
class SunLight { constructor(c, power) { this.color = new Color(c); this.power = power; this.shadow = new Color.Shadow() } }
Color.Shadow = class { };
const skin = new BallMaterial({ color: 1 });
let sun = new SunLight(1, 2);
const ball = new Mesh(make(), new BallMaterial({ color: 3 }));
function make() { return {} }
export const all = { skin, sun, ball };
export const read = () => [skin.color.v, skin.glow, skin.map, sun.power, sun.color.v];
skin.map = 'later';
`;
  const { m, swap } = await run(src), { skin, sun } = m.all, { uuid, color } = skin, { shadow } = sun;
  await swap(change(change(change(src, '{ color: 1 }', '{ color: 5, glow: 2 }'), 'new SunLight(1, 2)', 'new SunLight(1, 9)'), '{ color: 3 }', '{ color: 4 }'));
  assert.equal(m.all.ball.material.color.v, 4);
  assert.deepEqual(m.read(), [5, 2, 'later', 9, 1]);
  assert.ok(skin.uuid === uuid && skin.color === color && skin.needsUpdate && sun.shadow === shadow);
});

/** One module before and after: what `use` gives, and what came of it. */
async function turn(a, b, use) {
  const { m, swap } = await run(a);
  const was = use(m, 0), r = await swap(b, 30);
  assert.ok(r.steps, r.why);
  return { was, is: use(m, 1), later: r.later.join(), m, swap };
}

test('what a caller gives more, and new defaults, arrive', async () => {
  const both = (a, b) => [`export function hit(d){return d}\nexport const go=()=>hit(${a})`, `export function hit(d,crit){return crit?d*2:d}\nexport const go=()=>hit(${b})`];
  assert.equal((await turn(...both('5', '5,true'), m => m.go())).is, 10);
  assert.equal((await turn('export function jump(h=10){return h}', 'export function jump(h=25){return h}', m => m.jump())).is, 25);
  assert.equal((await turn('export const T={jump:(h=10)=>h}', 'export const T={jump:(h=25)=>h}', m => m.T.jump())).is, 25);
  assert.equal((await turn('export function n(){return arguments.length}', 'export function n(){return arguments.length+100}', m => m.n(1, 2, 3))).is, 103);
  assert.deepEqual((await turn('export class K{hit(d){return d}}\nexport const held=K.prototype.hit', 'export class K{hit(d,c){return [d,c]}}\nexport const held=K.prototype.hit', m => m.held.call(new m.K(), 1, 2))).is, [1, 2]);
});

test('what the game has changed stays, and the agent hears of it', async () => {
  const play = (m, i) => { if (!i) Object.assign(m.player, { hp: 37, x: 500 }); return { ...m.player } };
  const P = hp => `const HP=${hp};\nexport const player={hp:HP,x:0,name:'a'};\nexport const go=()=>player`;
  let r = await turn(P(100), P(150), play);
  assert.deepEqual(r.is, { hp: 37, x: 500, name: 'a' });
  assert.match(r.later, /player\.hp \(the game has changed it since\)/);
  assert.equal((await turn(P(100), P(150), m => m.player.hp)).is, 150, 'one the game has not touched is new');
  r = await turn('export const bag=[];export const go=()=>bag', 'export const bag=["map"];export const go=()=>bag', (m, i) => { if (!i) m.bag.push('key'); return [...m.bag] });
  assert.deepEqual(r.is, ['key']);
  assert.match(r.later, /bag/);
  r = await turn('export const seen=new Set([1]);export const go=()=>seen', 'export const seen=new Set([1,2]);export const go=()=>seen', m => m.seen.size);
  assert.equal(r.is, 2);
  assert.equal((await turn('const B=5;\nexport let v=B*2;export const g=()=>v', 'const B=7;\nexport let v=B*2;export const g=()=>v', m => m.g())).is, 14);
});

test('a method that is gone is gone, also when a change comes out again', async () => {
  const K = more => `class B{f(){return 'base'}}\nexport class K extends B{${more}g(){return 1}}\nexport const k=new K`;
  const r = await turn(K(''), K("f(){return 'own'} "), m => m.k.f());
  assert.equal(r.is, 'own');
  await r.swap(K(''));
  assert.equal(r.m.k.f(), 'base');
  assert.equal((await turn('export function E(){}\nE.prototype.f=function(){return 1}\nE.prototype.g=function(){}', 'export function E(){}\nE.prototype.g=function(){}', m => typeof new m.E().f)).is, 'undefined');
});

test('imports that count from their module', () => {
  const p = plan([{ url: '/js/main.js', before: 'export function go(){return 1}', after: 'import {b} from "./boost.js";\nexport function go(){return b()}' }]);
  assert.deepEqual(p.steps[0].imports, ['/js/boost.js']);
  const main = 'import {SPEED} from "../config.js";\nexport const HALF=SPEED/2;\nexport const go=()=>HALF', q = plan([{ url: '/config.js', before: 'export const SPEED=5', after: 'export const SPEED=9' }], new Map([['/config.js', 'export const SPEED=9'], ['/js/main.js', main]]));
  assert.ok(q.steps.some(s => s.url === '/js/main.js' && s.code.startsWith('HALF=')));
});

test('a style sheet that Vite gives out as a script is put on the page again', async () => {
  globalThis.sheets = [];
  const css = c => `const __vite__updateStyle=(id,css)=>sheets.push(css);\nconst __vite__id='a'\nconst __vite__css = ${JSON.stringify(c)}\n__vite__updateStyle(__vite__id, __vite__css)`;
  await turn(css('red'), css('blue'), () => 0);
  assert.deepEqual(globalThis.sheets, ['red', 'blue']);
});
test('tells apart what ran only while the page loaded', async () => {
  const src = `const size = 2;\nexport const log = [];\nfunction once() { log.push('once' + size) }\nexport function often() { return 1 }\nexport function never() { return 1 }\nonce(); often();\n`;
  __wingman.now = 1;
  const g = await run(src);
  __wingman.now = 2;
  g.m.often();
  const r = await g.swap(change(change(change(src, "'once' +", "'ONCE' +"), 'often() { return 1', 'often() { return 2'), 'never() { return 1', 'never() { return 2'));
  assert.deepEqual(r.once, [`${g.url} once`]);
  assert.deepEqual(r.later.sort(), [`${g.url} never`, `${g.url} often`, `${g.url} once`]);
  assert.equal(g.m.often(), 2);
  const h = await run(src), v = await h.swap(change(src, 'size = 2', 'size = 3'));
  assert.ok(v.later.includes(`${h.url} once`));
});
test('a style sheet in a script is changed on the page', async () => {
  const page = [];
  globalThis.document = { querySelectorAll: () => page };
  globalThis.sheetOn = text => page.push({ textContent: text });
  try {
    __wingman.now = 1;
    const src = `const CSS = \`#menu { color: red; margin: 0 auto }\n.go { top: 1px; }\`;
sheetOn('body { margin: 0; }' + CSS);
export function makeSign() { sheetOn('#sign { color: blue; width: 20px; padding: 0 }'); const draw = () => 1; return { draw } }
export const sign = makeSign();
export const made = Object.assign({ n: 1 }, { textContent: '.made { color: green; width: 30px; }' });
sheetOn(made.textContent);
`;
    const g = await run(src);
    __wingman.now = 2;
    const r = await g.swap(change(change(change(src, 'top: 1px', 'top: 9px'), 'color: blue', 'color: navy'), 'color: green', 'color: lime'));
    assert.deepEqual([r.ok, r.later, r.once], [true, [], []]);
    const all = page.map(p => p.textContent).join();
    assert.match(all, /top: 9px/); assert.match(all, /navy/); assert.match(all, /lime/); assert.doesNotMatch(all, /1px|blue|green/);
    page.length = 0;
    const h = plan([{ url: g.url, before: src, after: change(src, 'color: blue', 'color: navy') }]);
    assert.deepEqual((await __wingman.put(h.steps, 0)).missed, [`${g.url}: its styles are not on the page`]);
  } finally { delete globalThis.document; delete globalThis.sheetOn }
});
