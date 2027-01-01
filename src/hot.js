// Hot swap. serve() prepares a module so that it can be changed while it runs; plan() compares two versions of the
// changed modules and gives the steps that turn the running one into the new one, or says why only a reload can.
//
// How: every module gets one line that hands out an evaluator for its own scope. Through it a function, a method, a
// constant or a table is replaced where it lives, and new ones are put beside it. Nothing that runs is started again.
import { parse as acorn } from 'acorn';

const parse = (src, classic) => acorn(src, { ecmaVersion: 'latest', sourceType: classic ? 'script' : 'module' });
const isNode = v => v && typeof v.type === 'string';
function walk(node, visit, parent, key) {
  if (visit(node, parent, key) === false) return;
  for (const k in node) {
    const v = node[k];
    if (Array.isArray(v)) { for (const c of v) if (isNode(c)) walk(c, visit, node, k) }
    else if (isNode(v)) walk(v, visit, node, k);
  }
}
const has = (node, test) => { let found = false; walk(node, (n, p, k) => { if (test(n, p, k)) found = true; return !found }); return found };
const isFunction = n => !!n && /^(ArrowFunctionExpression|FunctionExpression|FunctionDeclaration)$/.test(n.type);
const clean = url => url.replace(/[?#].*/, '');
/** The tree as text without places: comments and spaces make no difference. */
const plainly = (k, v) => k === 'start' || k === 'end' || k === 'raw' ? undefined : typeof v === 'bigint' ? `${v}n` : v instanceof RegExp ? String(v) : v;
/** A large function is asked for many times, so what was worked out stays with its node. `drawn`: anew, for a tree that is changed for a moment. */
const once = drawn => { const known = new WeakMap(); return Object.assign(node => { if (!isNode(node)) return drawn(node); let t = known.get(node); if (t === undefined) known.set(node, t = drawn(node)); return t }, { drawn }) };
const shape = once(node => JSON.stringify(node, plainly));
/** A style sheet written in a script: what the page has made of it is found by its text and changed there. */
const isStyle = v => typeof v === 'string' && v.length > 30 && /[\w)\]*-]\s*\{[^{}]*:[^{}]*[;}]/.test(v);
const styleIn = n => n.type === 'Literal' ? n.value : n.type === 'TemplateElement' ? n.value.cooked : null;
const stylesOf = tree => { const out = []; walk(tree, (n, p, k) => { const text = styleIn(n); if (isStyle(text)) out.push({ text, held: p?.type === 'VariableDeclarator' && k === 'init' }) }); return out };
/** The same as `shape`, whatever its style sheets say. */
const blind = once(node => JSON.stringify(node ?? null, (k, v) => { const t = plainly(k, v); return (k === 'cooked' || k === 'value') && isStyle(t) ? '{}' : t }));
/** The names a piece of code reads: not `a.name`, not `{ name: }`. */
function words(node) {
  const out = new Set();
  walk(node, (n, p, k) => {
    if (n.type !== 'Identifier') return;
    if (p?.type === 'MemberExpression' && k === 'property' && !p.computed) return;
    if (/^(Property|MethodDefinition|PropertyDefinition)$/.test(p?.type) && k === 'key' && !p.computed && !p.shorthand) return;
    out.add(n.name);
  });
  return out;
}

/** Notes that a function runs: 1 while the page loads, 2 after that. What ran only while loading may have run once and for all. */
// by its bare name: through globalThis a browser looks it up anew each time, and a page that calls much while it loads took twice as long
const ran = slot => `if(!(${slot}>1))${slot}=typeof __wingman=='undefined'?1:__wingman.now||1;`;
/** What is known of it when something takes its place. */
const wasIn = slot => `typeof ${slot}=='undefined'?0:${slot}`;
const META = '$w_meta';
/** `#name` can only be written inside its class and `import.meta` only in a file, so both become ordinary names. The lines stay. */
function open(src, classic) {
  if (!/#[\w$]|\bimport\.meta\b/.test(src)) return src;
  const edits = [];
  walk(parse(src, classic), (n, p) => {
    if (n.type === 'MetaProperty' && n.meta.name === 'import') edits.push([n.start, n.end, META]);
    if (n.type === 'PrivateIdentifier') edits.push([n.start, n.end, p.type === 'BinaryExpression' ? `"$p_${n.name}"` : `$p_${n.name}`]);
  });
  return edits.sort((a, b) => b[0] - a[0]).reduce((s, [from, to, text]) => s.slice(0, from) + text + s.slice(to), src);
}

// ---- what a scope declares ----
const safe = s => s.replace(/[^\w$]/g, '_');
const slotOf = name => `$w_${name}`, fieldSlot = (c, m) => `$wf_${c}_${safe(m)}`, newSlot = c => `$wk_${c}`;
const methodSlot = (c, m) => `$wm_${c}_${m.static ? 'static_' : ''}${m.kind === 'method' ? '' : m.kind + '_'}${safe(m.key.name ?? String(m.key.value))}`;
const isMethod = m => m.type === 'MethodDefinition' && m.kind !== 'constructor' && !m.computed;
const BACK = '$w_back'; // the table that a function gives back
const memberKey = m => `${m.static ? 'static ' : ''}${m.type === 'PropertyDefinition' ? 'field' : m.kind} ${m.key?.name ?? m.key?.value}`;

/** `Grid.prototype.move`, `window.onload`: a place with a fixed name; null for anything else. */
function placeOf(n) {
  if (n.type === 'Identifier') return n.name;
  if (n.type !== 'MemberExpression' || n.optional || n.computed && n.property.type !== 'Literal' || n.property.type === 'PrivateIdentifier') return null;
  const of = placeOf(n.object);
  return of && `${of}.${n.property.name ?? n.property.value}`;
}
/** The parts of a table with fixed names, also of the tables in it: { at: 'a.b', fn } or { at, value }; null when it cannot be told. */
function parts(obj, at = '') {
  const out = [];
  for (const p of obj.properties) {
    if (p.type !== 'Property' || p.computed || p.key.name === '__proto__') return null;
    const here = `${at}${at && '.'}${p.key.name ?? p.key.value}`;
    if (String(p.key.name ?? p.key.value).includes('.')) return null;
    if (p.kind !== 'init') out.push({ at: `${here} ${p.kind}`, value: p, fixed: true }); // a getter stays as it is
    else if (isFunction(p.value)) out.push({ at: here, fn: p.value, short: p.method });
    else if (p.value.type === 'ObjectExpression' && p.value.properties.length) { const inner = parts(p.value, here); if (!inner) out.push({ at: here, value: p.value }); else out.push(...inner) }
    else out.push({ at: here, value: p.value });
  }
  return new Set(out.map(p => p.at)).size === out.length ? out : null;
}
const inPlace = (name, at) => name.split('.').concat(at ? at.split('.') : []).map((k, i) => i ? `[${JSON.stringify(k)}]` : k).join('');
const partSlot = (name, at) => `$wo_${safe(name)}_${safe(at)}`, placeSlot = name => `$wa_${safe(name)}`;
/** The function that a statement calls at once or hands over, and in which a whole game may stand. */
function around(st) {
  let e = st.type === 'ExpressionStatement' ? st.expression : null;
  if (e?.type === 'UnaryExpression' || e?.type === 'AwaitExpression') e = e.argument;
  if (e?.type === 'AssignmentExpression') return isFunction(e.right) && e.right.body.type === 'BlockStatement' ? e.right : null;
  if (e?.type !== 'CallExpression') return null;
  let c = e.callee;
  if (c.type === 'MemberExpression' && isFunction(c.object)) c = c.object;
  const fn = isFunction(c) ? c : e.arguments.findLast(isFunction);
  return fn?.body.type === 'BlockStatement' && !fn.generator ? fn : null;
}

/** Whether functions are made in it, which may be called later. */
const table = o => o?.type === 'ObjectExpression' && parts(o)?.some(p => p.fn);
const lives = s => [...s.decls.values()].some(d => d.kind !== 'value' || table(d.init)) || s.places.size > 0 || s.around.size > 0 || !!table(s.back?.init);

/** One scope: its declarations by name, its imports, and the rest, which runs once. */
function scopeOf(body, path, node) {
  const s = { path, node, body, decls: new Map(), places: new Map(), imports: new Map(), rest: [], inner: new Map(), around: new Map() };
  for (const st of body) {
    if (st.type === 'ImportDeclaration') {
      for (const i of st.specifiers) s.imports.set(i.local.name, { from: st.source.value, name: i.type === 'ImportNamespaceSpecifier' ? '*' : i.type === 'ImportDefaultSpecifier' ? 'default' : i.imported.name ?? i.imported.value });
      if (!st.specifiers.length) s.rest.push(st);
      continue;
    }
    const exported = st.type.startsWith('Export'), d = exported && st.declaration ? st.declaration : st;
    if ((d.type === 'FunctionDeclaration' || d.type === 'ClassDeclaration') && d.id)
      s.decls.set(d.id.name, { name: d.id.name, kind: d.type === 'ClassDeclaration' ? 'class' : 'function', node: d, fn: d, statement: st, exported: exported && (st.type === 'ExportDefaultDeclaration' ? 'default' : d.id.name) });
    else if (d.type === 'VariableDeclaration' && d.declarations.every(v => v.id.type === 'Identifier'))
      for (const v of d.declarations) {
        // `const game = (() => { ... return { start } })()`: what is in it is a scope of its own
        const make = v.init?.type === 'CallExpression' && isFunction(v.init.callee) && v.init.callee.body.type === 'BlockStatement' && !v.init.callee.generator && v.init.callee;
        const made = make && scopeOf(make.body.body, `${path}${path && '/'}(${s.around.size + 1})`, make.body);
        if (made && lives(made)) s.around.set(v, made);
        s.decls.set(v.id.name, { name: v.id.name, kind: isFunction(v.init) ? 'function' : 'value', word: d.kind, node: v, fn: v.init, init: v.init, statement: st, exported: exported && v.id.name });
      }
    else if (path && st.type === 'ReturnStatement' && st.argument?.type === 'ObjectExpression' && !s.back && parts(st.argument)) s.back = { node: st, init: st.argument };
    else {
      const fn = around(st), inner = fn && scopeOf(fn.body.body, `${path}${path && '/'}(${s.around.size + 1})`, fn.body);
      if (inner && lives(inner)) { s.around.set(st, inner); s.rest.push(st); continue }
      const e = st.type === 'ExpressionStatement' && st.expression.type === 'AssignmentExpression' && st.expression.operator === '=' ? st.expression : null, name = e && e.left.type === 'MemberExpression' && placeOf(e.left);
      if (name && !s.places.has(name) && (isFunction(e.right) || e.right.type === 'ObjectExpression' && parts(e.right))) s.places.set(name, { name, node: st, fn: isFunction(e.right) ? e.right : null, init: e.right });
      else s.rest.push(st);
    }
  }
  // a function that holds functions of its own is a scope too: games are often made of those
  for (const d of s.decls.values()) if (d.kind === 'function' && d.fn.body.type === 'BlockStatement' && !d.fn.generator) {
    const inner = scopeOf(d.fn.body.body, path ? `${path}/${d.name}` : d.name, d.fn.body);
    if (lives(inner)) s.inner.set(d.name, inner);
  }
  return s;
}
/** `./boost.js` counts from the module that says it; a bare name is the page's to find. */
const full = (from, url) => /^\.\.?\//.test(from) ? new URL(from, `http://x${url}`).href.slice(8) : from;
function analyse(src, classic, url = '/') {
  const tree = parse(src, classic), top = scopeOf(tree.body, '', tree);
  for (const i of top.imports.values()) i.from = full(i.from, url);
  return { src, tree, classic, top };
}

/** The last few that were compared: the way back of an update asks for the same two texts, and the next update for one of them. */
const lately = [];
function compared(text, classic, url) {
  let one = lately.find(o => o.text === text && o.url === url && o.classic === classic);
  if (!one) { const a = analyse(open(text, classic), classic, url); one = { text, url, classic, a, edits: hooks(a, url) } } else lately.splice(lately.indexOf(one), 1);
  lately.unshift(one); lately.length = Math.min(lately.length, 12);
  return one;
}

// ---- serve ----
const directives = body => { let i = 0; while (i < body.length && body[i].directive !== undefined) i++; return body[i] };
const simple = fn => { // the names to hand on, or false when a parameter is taken apart
  const names = fn.params.map(p => p.type === 'Identifier' ? p.name : p.type === 'AssignmentPattern' && p.left.type === 'Identifier' ? p.left.name : p.type === 'RestElement' && p.argument.type === 'Identifier' ? `...${p.argument.name}` : null);
  return !names.includes(null) && names.join(',');
};

/** Whether an old arrow function, which hands on only what it knows, can stand for the new one: no more parameters, and the same defaults. */
const fits = (o, n) => o.type !== 'ArrowFunctionExpression' || simple(o) !== false && n.params.length <= o.params.length && n.params.every((p, i) => p.type === 'Identifier' && o.params[i].type === 'Identifier' || shape(p) === shape(o.params[i])) && !o.params.some((p, i) => p.type === 'AssignmentPattern' && !n.params[i]);

/** What is put into a module: { at, gone: how many characters go, text, in: the part it belongs to, own: the function whose hook it is }.
 *  Never a line break, so every line keeps its number. */
function hooks(a, url) {
  const edits = [];
  const add = (at, gone, text, node, more) => edits.push({ at, gone, text, in: [node.start, node.end], nth: edits.length, ...more });
  function arrow(fn, head) {
    if (fn.body.type === 'BlockStatement') return add(directives(fn.body.body)?.start ?? fn.body.end - 1, 0, head, fn.body, { own: fn });
    let at = fn.params.length ? fn.params.at(-1).end : fn.start;
    const mark = /\/\*[^]*?\*\/|\/\/[^\n]*|=>/g;
    mark.lastIndex = at;
    for (let m; (m = mark.exec(a.src));) if (m[0] === '=>') { at = mark.lastIndex; break }
    add(at, 0, `{${head}return(`, { start: at, end: fn.end }, { own: fn });
    add(fn.end, 0, ')}', { start: at, end: fn.end }, { own: fn, last: true });
  }
  function scope(s) {
    const slots = [];
    for (const d of s.decls.values()) {
      if (d.kind === 'function') {
        const slot = slotOf(d.name), isArrow = d.fn.type === 'ArrowFunctionExpression', y = d.fn.generator ? 'yield*' : '';
        slots.push(slot);
        if (isArrow) { const args = simple(d.fn); if (args !== false) arrow(d.fn, `if(typeof ${slot}=='function')return ${slot}(${args});${ran(slot)}`) }
        else add(directives(d.fn.body.body)?.start ?? d.fn.body.end - 1, 0, `${/^[A-Z]/.test(d.name) && !d.fn.generator && !d.fn.async ? `if(new.target)globalThis.__wingman?.born(${JSON.stringify(`${url} ${d.name}`)},this);` : ''}if(typeof ${slot}=='function')return ${y}${slot}.apply(this,arguments);${ran(slot)}`, d.fn.body, { own: d.fn });
      }
      if (d.kind === 'class') cls(d, slots);
      if (d.kind === 'value') table(d.name, d.init, slots);
    }
    for (const p of s.places.values()) if (p.fn) hook(p.fn, placeSlot(p.name), slots); else table(p.name, p.init, slots);
    if (s.back) { add(s.back.init.start, 0, `${BACK}=`, s.back.node); slots.push(BACK); table(BACK, s.back.init, slots) }
    for (const st of s.body) {
      const v = st.declaration ?? st;
      if (v.type === 'VariableDeclaration' && v.kind === 'const' && v.declarations.every(x => x.id.type === 'Identifier')) add(v.start, 5, 'let  ', s.node);
    }
    const first = directives(s.body);
    if (first && (s.decls.size || s.places.size || s.back)) add(first.start, 0, `${!s.path && a.src.includes(META) ? `var ${META}=import.meta;` : ''}${slots.length ? `var ${slots.join(',')};` : ''}globalThis.__wingman?.scope(${JSON.stringify(url)},${JSON.stringify(s.path)},$we=>eval($we));`, s.node, { first: true });
    for (const i of s.inner.values()) scope(i);
    for (const i of s.around.values()) scope(i);
  }
  function hook(fn, slot, slots) {
    if (fn.type === 'ArrowFunctionExpression') { const args = simple(fn); if (args === false) return; arrow(fn, `if(typeof ${slot}=='function')return ${slot}(${args});${ran(slot)}`) }
    else add(directives(fn.body.body)?.start ?? fn.body.end - 1, 0, `if(typeof ${slot}=='function')return ${fn.generator ? 'yield*' : ''}${slot}.apply(this,arguments);${ran(slot)}`, fn.body, { own: fn });
    slots.push(slot);
  }
  function table(name, init, slots) { if (init?.type === 'ObjectExpression') for (const p of parts(init) ?? []) if (p.fn) hook(p.fn, partSlot(name, p.at), slots) }
  function cls(d, slots) {
    const c = d.node, born = `globalThis.__wingman?.born(${JSON.stringify(`${url} ${d.name}`)},this);`, make = c.body.body.find(m => m.kind === 'constructor');
    for (const m of c.body.body) if (m.type === 'PropertyDefinition' && !m.computed && !m.static && m.value?.type === 'ArrowFunctionExpression') {
      const args = simple(m.value), slot = fieldSlot(d.name, m.key.name ?? m.key.value);
      if (args === false) continue;
      slots.push(slot);
      arrow(m.value, `if(typeof ${slot}=='function')return ${slot}.call(this${args && ','}${args});${ran(slot)}`);
    }
    // a new constructor takes over here; one of a class made from another builds the object itself, before `super`
    const slot = newSlot(d.name), over = c.superClass ? a => `if(typeof ${slot}=='function')return ${slot}(${a},new.target);` : a => `if(typeof ${slot}=='function')return void ${slot}.apply(this,${a});`;
    slots.push(slot);
    // an engine may have taken a method at the start and call that one for ever, so the old one hands on too
    for (const m of c.body.body) if (isMethod(m)) {
      const fn = m.value, mine = methodSlot(d.name, m);
      slots.push(mine);
      add(directives(fn.body.body)?.start ?? fn.body.end - 1, 0, `if(typeof ${mine}=='function')return ${fn.generator ? 'yield*' : ''}${mine}.apply(this,arguments);${ran(mine)}`, fn.body, { own: fn });
    }
    if (!make) return add(c.body.start + 1, 0, c.superClass ? `constructor(...$a){${over('$a')}super(...$a);${born}}` : `constructor(...$a){${born}${over('$a')}}`, c.body, { own: c });
    const body = make.value.body;
    if (!c.superClass) {
      add(directives(body.body)?.start ?? body.end - 1, 0, born + over('arguments'), body, { own: make.value });
    } else {
      add(directives(body.body)?.start ?? body.end - 1, 0, over('arguments'), body, { own: make.value });
      const call = body.body.find(s => s.type === 'ExpressionStatement' && s.expression.type === 'CallExpression' && s.expression.callee.type === 'Super');
      if (call) add(call.end, 0, `;${born}`, body, { last: true });
    }
  }
  scope(a.top);
  return edits;
}
/** The source from `from` to `to` with its hooks; `without`: the function that takes the hooked one's place, so its own hook stays out. */
function cut(src, edits, from = 0, to = src.length, without) {
  // from the back. At one place: first what is replaced, then so that a scope's own line stands before the rest, and
  // the hook of the function before that: an old one that hands on opens no scope
  const rank = e => e.own && !e.last ? 2 : e.first ? 1 : 0;
  const mine = edits.filter(e => e.in[0] >= from && e.in[1] <= to && !(without && e.own === without)).sort((x, y) => y.at - x.at || y.gone - x.gone || rank(x) - rank(y) || y.nth - x.nth);
  let out = src.slice(from, to);
  for (const { at, gone, text } of mine) out = out.slice(0, at - from) + text + out.slice(at - from + gone);
  return out;
}

/** The module with its hooks; what cannot be read is given back as it is. */
export function serve(url, code, classic) {
  try { const a = analyse(open(code, classic), classic); return cut(a.src, hooks(a, clean(url))) } catch { return code }
}

// ---- plan ----
const lineOf = (src, at) => src.slice(0, at).split('\n').length;
class No extends Error {}
const no = why => { throw new No(why) };
// what may be worked out a second time: numbers, texts, tables, colours and vectors. Anything else may do something
const PURE = /^(Math\.\w+|Object\.freeze|Number|String|THREE\.MathUtils\.\w+)$/, MADE = /(^|\.)(Color|Vector[234]|Euler|Quaternion|Matrix[34]|Fog|FogExp2|Set|Map)$/;
const pure = (node, src) => !has(node, (n, p) => isFunction(n) ? false : /^(AssignmentExpression|UpdateExpression|AwaitExpression|TaggedTemplateExpression|ImportExpression|ClassExpression)$/.test(n.type)
  || n.type === 'CallExpression' && !PURE.test(src.slice(n.callee.start, n.callee.end)) || n.type === 'NewExpression' && !MADE.test(src.slice(n.callee.start, n.callee.end)));
/** `sky.background = new Color(1)`, `sun.position.set(1, 2, 3)`: a line that only sets something, so it can be run a second time.
 *  What it sets, or null. */
function setter(st, src) {
  const e = st.type === 'ExpressionStatement' ? st.expression : null;
  if (e?.type === 'AssignmentExpression' && e.operator === '=' && e.left.type === 'MemberExpression') return pure(e.right, src) && placeOf(e.left);
  if (e?.type !== 'CallExpression' || e.callee.type !== 'MemberExpression' || !/^(set[A-Z]?\w*|copy|lookAt)$/.test(e.callee.property.name ?? '') || /^set(Item|Attribute|AnimationLoop|PointerCapture)$/.test(e.callee.property.name) || !e.arguments.every(a => a.type !== 'SpreadElement' && pure(a, src) && !has(a, isFunction))) return null;
  return placeOf(e.callee);
}
/** `new MeshStandardMaterial({ color: 1 })`, `new DirectionalLight(1, 2)`: making one does nothing else, so the living one can get what differs. */
const tunable = (o, d, was, src) => [o, d].every(n => n?.type === 'NewExpression') && /(^|\.)\w*(Material|Light)$/.test(src.slice(d.callee.start, d.callee.end))
  && shape(o.callee) === shape(d.callee) && [[o, was], [d, src]].every(([n, s]) => n.arguments.every(a => a.type !== 'SpreadElement' && !has(a, isFunction) && pure(a, s)));
/** `new Mesh(shape, new Material({ ... }))` where only the materials differ: [which, old, new] or null. */
function worn(o, d, was, src) {
  if (![o, d].every(n => n?.type === 'NewExpression') || !/(^|\.)\w*(Mesh|Points|Line|LineSegments|Sprite)$/.test(src.slice(d.callee.start, d.callee.end)) || shape(o.callee) !== shape(d.callee) || o.arguments.length !== d.arguments.length) return null;
  const at = d.arguments.findIndex((a, i) => shape(a) !== shape(o.arguments[i])), [a, b] = [o.arguments[at], d.arguments[at]];
  return tunable(a, b, was, src) && d.arguments.every((x, i) => i === at || shape(x) === shape(o.arguments[i])) ? [a, b] : null;
}
/** A number or a text in a `const`: the game cannot have changed it. */
const fixed = n => /^(Literal|TemplateLiteral|UnaryExpression|BinaryExpression|LogicalExpression|ConditionalExpression)$/.test(n?.type);
/** Everything of a scope that runs more than once, with the code to see whether it does. */
function* units(s, url) {
  const look = (name, slot) => `__wingman.look(${JSON.stringify(`${url} ${name}`)},()=>${slot},$v=>{${slot}=$v});`;
  const table = function* (name, init) { if (init?.type === 'ObjectExpression') for (const p of parts(init) ?? []) if (p.fn) yield { node: p.fn, look: look(`${name}.${p.at}`, partSlot(name, p.at)) } };
  for (const p of s.places.values()) if (p.fn) yield { node: p.fn, look: look(p.name, placeSlot(p.name)) }; else yield* table(p.name, p.init);
  for (const d of s.decls.values()) {
    const id = `${url} ${d.name}`;
    if (d.kind === 'value') yield* table(d.name, d.init);
    if (d.kind === 'function') yield { id: d.name, node: d.fn, look: `__wingman.look(${JSON.stringify(id)},()=>${slotOf(d.name)},$v=>{${slotOf(d.name)}=$v});` };
    if (d.kind === 'class') for (const m of d.node.body.body) {
      const name = m.key?.name ?? m.key?.value, key = JSON.stringify(`${url} ${d.name}.${name}`);
      if (m.type === 'PropertyDefinition' && m.value?.type === 'ArrowFunctionExpression') yield { node: m.value, look: `__wingman.look(${key},()=>${fieldSlot(d.name, name)},$v=>{${fieldSlot(d.name, name)}=$v});` };
      else if (m.type === 'PropertyDefinition' && m.value || m.kind === 'constructor') yield { node: m.value, look: `__wingman.lookNew(${JSON.stringify(`${url} ${d.name}`)});` };
      else if (isMethod(m)) yield { node: m.value, look: `__wingman.look(${key},()=>${methodSlot(d.name, m)},$v=>{${methodSlot(d.name, m)}=$v});` };
    }
  }
}

/** changed: [{ url, before, after }]; all: url -> text of every module of the page; fresh: url -> names that came in while it ran.
 *  { ok: true, steps: [{ url, path, code, imports }], fresh } or { ok: false, why }. */
export function plan(changed, all = new Map(), fresh = new Map(), scripts = new Set()) {
  const steps = [], early = [], known = new Map([...fresh].map(([u, s]) => [u, new Set(s)])), moved = [], made = []; // moved: { url, name } of values with a new value; made: functions whose things were made once, and which
  try {
    const files = changed.map(c => {
      const url = clean(c.url), read = (text, which) => { try { return compared(text, c.classic, url) } catch (e) { return no(`${url}: ${which} does not parse: ${e.message}`) } };
      const { a } = read(c.before, 'the old version'), { a: b, edits } = read(c.after, 'it');
      const old = stylesOf(a.tree), now = stylesOf(b.tree), styled = old.length === now.length;
      // one by one, as they stand in the file
      if (styled) old.forEach((o, i) => { if (o.text !== now[i].text) early.push({ url, path: '', code: `__wingman.sheet(${JSON.stringify(o.text)},${JSON.stringify(now[i].text)},${now[i].held});` }) });
      return { url, a, b, edits, styled };
    });
    // who is imported by another changed one goes first
    const order = [], put = (f, seen = new Set()) => {
      if (order.includes(f) || seen.has(f)) return;
      seen.add(f);
      for (const i of f.b.top.imports.values()) { const g = files.find(g => g.url === clean(i.from)); if (g) put(g, seen) }
      order.push(f);
    };
    for (const f of files) put(f);
    for (const f of order) scopes(f, f.a.top, f.b.top);
    readers(order);
    return { ok: true, steps: [...early, ...steps], fresh: known, made };
  } catch (e) {
    if (e instanceof No) return { ok: false, why: e.message };
    throw e;
  }

  function scopes(f, old, now) {
    const { url, b, edits } = f, like = f.styled ? blind : shape, src = b.src, path = now.path, where = path ? `${url} ${path}` : url;
    const text = (node, from = node.start, without) => cut(src, edits, from, node.end, without);
    const fnText = fn => fn.type === 'FunctionDeclaration' ? `${fn.async ? 'async ' : ''}function${fn.generator ? '*' : ''}${text(fn, fn.id.end, fn)}` : text(fn, fn.start, fn);
    const step = (code, node, more = {}) => {
      if (code.includes(META) && !f.a.src.includes(META)) no(`${where}: import.meta is new in it`);
      // what is new further out is not seen from in here, so it is handed in
      const names = path ? [...known.get(url) ?? []].filter(n => !now.decls.has(n) && node && words(node).has(n)) : [];
      const given = names.map(n => `const ${n}=__wingman.get(${JSON.stringify(url)},${JSON.stringify(n)});`).join('');
      steps.push({ url, path, code: `${'\n'.repeat(Math.max(0, lineOf(src, node?.start ?? 0) - 1))}${given ? `{${given}${code}}` : code}\n//# sourceURL=${url}?wingman`, ...more });
    };
    /** Sets a value only where the game has not given it another one since. That is looked at before anything changes: the old value may be worked out from others. */
    const keep = (at, was, wasSrc, code, node) => {
      const id = JSON.stringify(`${url} ${path ? path + '/' : ''}${at.replace(/\["([^"]*)"\]/g, '.$1').replace(BACK + '.', '')}`);
      early.push({ url, path, code: `__wingman.was(${id},()=>${at},()=>(${wasSrc.slice(was.start, was.end)}));` });
      step(`if(__wingman.still(${id})){${code}}`, node);
    };
    // of a statement with a game inside only what is around it runs once
    const outer = s => { const c = s.around; return n => { const i = c.get(n); if (!i) return like(n); const { body } = i.node; i.node.body = []; const t = like.drawn(n); i.node.body = body; return t } };
    const was = old.rest.map(outer(old)), is = now.rest.map(outer(now));
    const again = was.length === is.length ? now.rest.filter((n, i) => is[i] !== was[i]) : [];
    const sets = again.every(n => { const a = setter(n, src); return a && a === setter(old.rest[now.rest.indexOf(n)], f.a.src) });
    if (was.join() !== is.join() && !(again.length && sets)) no(`${where}: line ${lineOf(src, now.rest.find((n, i) => is[i] !== was[i])?.start ?? 0)} runs once, when the page loads`);
    now.rest.forEach((n, i) => { const inner = now.around.get(n), before = old.around.get(old.rest[i]); if (inner && before) scopes(f, before, inner); else if (inner || before) no(`${where}: line ${lineOf(src, n.start)} runs once, when the page loads`) });

    // ---- new: imports and declarations, in a scope of their own around all that comes later ----
    const imports = [...now.imports].filter(([n, i]) => { const o = old.imports.get(n); if (o && (o.name !== i.name || clean(o.from) !== clean(i.from))) no(`${where}: ${n} now comes from ${i.from}`); return !o });
    const added = [...now.decls.values()].filter(d => !old.decls.has(d.name));
    const places = [...now.places.values()].filter(p => !old.places.has(p.name));
    if (imports.length || added.length || places.length) {
      for (const d of added) if (d.kind === 'value' && d.init && has(d.init, n => n.type === 'AwaitExpression')) no(`${where}: ${d.name} waits for something while the page loads`);
      const slots = added.flatMap(d => d.kind === 'function' ? [slotOf(d.name)] : d.kind === 'class' ? [newSlot(d.name), ...d.node.body.body.filter(m => m.type === 'PropertyDefinition' && m.value?.type === 'ArrowFunctionExpression').map(m => fieldSlot(d.name, m.key.name ?? m.key.value)), ...d.node.body.body.filter(isMethod).map(m => methodSlot(d.name, m))] : tableSlots(d.name, d.init)).concat(places.flatMap(p => p.fn ? [placeSlot(p.name)] : tableSlots(p.name, p.init)));
      const code = (slots.length ? `let ${slots.join(',')};` : '')
        + imports.map(([n, i]) => `const ${n}=__wingman.get(${JSON.stringify(clean(i.from))},${JSON.stringify(i.name)});`).join('')
        + added.sort((x, y) => x.node.start - y.node.start).map(d => d.kind === 'value' || d.node.type === 'VariableDeclarator' ? `let ${text(d.node)};` : text(d.node) + ';').join('\n')
        + places.map(p => `\n${text(p.node)};`).join('')
        + `\n__wingman.scope(${JSON.stringify(url)},${JSON.stringify(path)},$we=>eval($we));`
        + (path ? '' : `__wingman.give(${JSON.stringify(url)},{${[...added.map(d => d.name), ...imports.map(([n]) => n)].map(n => `get ${n}(){return ${n}}`).join(',')}${added.filter(d => d.exported === 'default').map(d => `,get default(){return ${d.name}}`).join('')}});`)
        + (path || !b.classic ? '' : `__wingman.world({${added.map(d => `get ${d.name}(){return ${d.name}},set ${d.name}($v){${d.name}=$v}`).join(',')}});`); // other scripts of the page see it too
      step(code, null, { imports: imports.map(([, i]) => i.from) });
      if (!path) known.set(url, new Set([...known.get(url) ?? [], ...added.map(d => d.name), ...imports.map(([n]) => n)]));
    }

    // ---- changed values ----
    const here = new Set();
    const fnOf = p => p.short ? `(${p.fn.async ? 'async ' : ''}function${p.fn.generator ? '*' : ''}${text(p.fn, p.fn.start, p.fn)})` : `(${text(p.fn, p.fn.start, p.fn)})`;
    /** A table part by part, so that what the game wrote into it stays. False when it has to be taken as a whole. */
    function table(name, was, is, here = new Set()) {
      const a = was?.type === 'ObjectExpression' && parts(was), b = is?.type === 'ObjectExpression' && parts(is);
      if (!a || !b) return false;
      const before = new Map(a.map(p => [p.at, p])), after = new Set(b.map(p => p.at));
      // a part that became a table, or a table that became a part
      if ([...before.keys()].some(k => !after.has(k) && b.some(p => p.at.startsWith(k + '.'))) || [...after].some(k => !before.has(k) && a.some(p => p.at.startsWith(k + '.')))) return false;
      if (a.some(p => p.fixed && !after.has(p.at))) return false;
      const news = b.filter(p => !before.has(p.at) && p.at.includes('.') && !a.some(q => q.at.startsWith(p.at.slice(0, p.at.lastIndexOf('.') + 1))));
      if (news.length) return false;
      const steps = [];
      for (const p of b) {
        const o = before.get(p.at), at = inPlace(name, p.at), id = JSON.stringify(`${url} ${path ? path + '/' : ''}${name === BACK ? '' : name + '.'}${p.at}`), node = p.fn ?? p.value;
        const from = !p.fn && !p.fixed && here.size && [...words(p.value)].some(w => here.has(w)) && pure(p.value, src);
        if (o && shape([o.fn ?? o.value, o.short]) === shape([node, p.short]) && !from) continue;
        if (p.fixed) return false;
        if (p.fn && o?.fn && fits(o.fn, p.fn)) steps.push([`${partSlot(name, p.at)}=__wingman.mark(${id},${fnOf(p)},false,${wasIn(partSlot(name, p.at))});`, node]);
        else if (p.fn) steps.push([`${at}=__wingman.mark(${id},${fnOf(p)},false,${wasIn(partSlot(name, p.at))});`, node]);
        else { if (!pure(p.value, src)) return false; steps.push([`${at}=__wingman.merge(${at},(${text(p.value)}));`, node, o && !o.fn && pure(o.value, f.a.src) ? [at, o.value] : null]) }
      }
      for (const k of before.keys()) if (!after.has(k)) steps.push([`delete ${inPlace(name, k)};`, is]);
      for (const [code, node, kept] of steps) if (kept) keep(kept[0], kept[1], f.a.src, code, node); else step(code, node);
      return steps.length;
    }
    if (!old.back !== !now.back || now.back && shape(old.back.init) !== shape(now.back.init) && !table(BACK, old.back.init, now.back.init)) no(`${where}: what it gives back is made once`);
    for (const p of old.places.values()) if (!now.places.has(p.name)) {
      if (/\.prototype\./.test(p.name)) step(`delete ${inPlace(p.name)};`, null);
      else if (/\.on[a-z]+$/.test(p.name)) step(`${inPlace(p.name)}=null;`, null);
      else no(`${where}: ${p.name} is gone, and was made once`);
    }
    for (const p of now.places.values()) {
      const o = old.places.get(p.name);
      if (!o || shape(o.node) === shape(p.node)) continue;
      const id = JSON.stringify(`${url} ${path ? path + '/' : ''}${p.name}`);
      if (p.fn && o.fn) {
        const held = fits(o.fn, p.fn);
        step(`${held ? placeSlot(p.name) : inPlace(p.name)}=__wingman.mark(${id},${fnOf(p)},false,${wasIn(placeSlot(p.name))});`, p.node);
      } else if (!table(p.name, o.init, p.init)) no(`${where}: ${p.name} is made once, when the page loads`);
    }
    for (const d of now.decls.values()) {
      const o = old.decls.get(d.name);
      if (!o || d.kind !== 'value') continue;
      if (o.kind !== 'value') no(`${where}: ${d.name} was a ${o.kind}`);
      const inside = now.around.get(d.node), before = old.around.get(o.node);
      if (inside && before && outer(old)(o.node) === outer(now)(d.node)) { scopes(f, before, inside); continue }
      // also what is worked out from one that changed
      const from = d.init && [...words(d.init)].some(w => here.has(w));
      if (shape(o.init ?? null) === shape(d.init ?? null) && !(from && pure(d.init, src))) continue;
      const sheet = f.styled && !from && d.init && o.init && blind(o.init) === blind(d.init);
      if (sheet && !pure(d.init, src)) continue; // what was made with it is on the page
      const parted = table(d.name, o.init, d.init, here);
      if (parted) { here.add(d.name); moved.push({ url, name: d.name, path }); continue }
      if (parted === 0) continue; // only its functions read what has changed, and they do so by themselves
      if (tunable(o.init, d.init, f.a.src, src)) { step(`__wingman.tune(${d.name},(${f.a.src.slice(o.init.start, o.init.end)}),(${text(d.init)}));`, d.node); continue }
      const skin = worn(o.init, d.init, f.a.src, src);
      if (skin) { step(`__wingman.tune(${d.name}.material,(${f.a.src.slice(skin[0].start, skin[0].end)}),(${text(skin[1])}));`, d.node); continue }
      if (d.word !== 'const') {
        // only while the game has not given it another value
        if (!d.init || !o.init || !pure(d.init, src) || !pure(o.init, f.a.src)) no(`${where}: ${d.name} is begun with another value`);
        keep(d.name, o.init, f.a.src, `${d.name}=(${text(d.init)});`, d.node);
        moved.push({ url, name: d.name, path });
        continue;
      }
      if (!d.init || !pure(d.init, src)) no(`${where}: ${d.name} is made once, when the page loads`);
      const put = `${d.name}=__wingman.merge(${d.name},(${text(d.init)}));`;
      if (fixed(d.init) || !o.init || !pure(o.init, f.a.src)) step(put, d.node); else keep(d.name, o.init, f.a.src, put, d.node);
      here.add(d.name);
      if (!sheet) moved.push({ url, name: d.name, path });
    }

    for (const n of again) step(`${text(n)};`, n);
    // Vite gives a style sheet out as a script, with one line that puts it on the page
    if (!path) for (const n of now.rest) if (n.type === 'ExpressionStatement' && n.expression.callee?.name === '__vite__updateStyle' && [...here].some(w => words(n).has(w))) step(`${text(n)};`, n);

    // ---- functions and classes ----
    for (const d of now.decls.values()) {
      const o = old.decls.get(d.name);
      if (!o || d.kind === 'value' || shape(o.fn) === shape(d.fn)) continue;
      if (o.kind !== d.kind) no(`${where}: ${d.name} was a ${o.kind}`);
      const id = JSON.stringify(`${url} ${path ? path + '/' : ''}${d.name}`);
      if (d.kind === 'function') {
        const inner = now.inner.get(d.name), before = old.inner.get(d.name);
        let inside = false;
        // what already stands keeps its state and gets the new functions in place, where only those changed
        if (inner && before) { const mark = steps.length; try { scopes(f, before, inner); inside = true } catch (e) { if (!(e instanceof No)) throw e; steps.length = mark; made.push({ id: JSON.parse(id), why: e.message.replace(/^.*?: /, '') }) } }
        // one that is no arrow hands on by itself, and keeps its name, its prototype and what hangs on it
        const stays = o.fn.type !== 'ArrowFunctionExpression' && d.fn.type !== 'ArrowFunctionExpression';
        const set = stays && /^[A-Z]/.test(d.name) ? settled({ value: o.fn }, { value: d.fn }, f.a.src, src, text).set : [];
        step(`{${set.length ? `__wingman.live(${JSON.stringify(`${url} ${d.name}`)},{${set.join(',')}});` : ''}const $f=__wingman.mark(${id},(${fnText(d.fn)}),${inside || like(o.fn) === like(d.fn)},${wasIn(slotOf(d.name))});${stays ? `${slotOf(d.name)}=$f` : `try{${slotOf(d.name)}=$f}catch{}${d.name}=$f`}}`, d.node);
      } else classes(f, o.node, d, step, text, where);
    }
  }

  function tableSlots(name, init) { return init?.type === 'ObjectExpression' ? (parts(init) ?? []).filter(p => p.fn && (p.fn.type !== 'ArrowFunctionExpression' || simple(p.fn) !== false)).map(p => partSlot(name, p.at)) : [] }

  function classes({ url, a, b }, old, d, step, text, where) {
    const c = d.node, name = d.name, id = m => JSON.stringify(`${url} ${name}.${m}`), src = b.src;
    if (shape(old.superClass) !== shape(c.superClass)) no(`${where}: ${name} is made from another class`);
    const before = new Map(old.body.body.map(m => [memberKey(m), m])), fields = [];
    for (const m of c.body.body) {
      const o = before.get(memberKey(m));
      if (o && shape(o) === shape(m)) continue;
      if (m.computed || m.type === 'StaticBlock') no(`${where}: ${name} has a part without a fixed name`);
      const key = m.key.name ?? m.key.value;
      if (m.kind === 'constructor') {
        const { set, only } = settled(o, m, a.src, src, text);
        const made = !c.superClass ? `(function${text(m.value, m.value.start, m.value)})`
          : `(()=>{const $c=class extends (Object.getPrototypeOf(${name})){${c.body.body.filter(f => f.type === 'PropertyDefinition' && !f.static).map(f => text(f) + ';').join('')}constructor${text(m.value, m.value.start, m.value)}};return function($a,$n){return Reflect.construct($c,$a,$n)}})()`;
        step(`{const $n=__wingman.live(${JSON.stringify(`${url} ${name}`)},{${set.join(',')}});${newSlot(name)}=__wingman.mark(${id('constructor')},${made},${only}&&$n>0,__wingman.made(${JSON.stringify(`${url} ${name}`)}))}`, m);
      } else if (m.type === 'MethodDefinition') {
        const fn = m.value, plain = `(${fn.async ? 'async ' : ''}function${fn.generator ? '*' : ''}${text(fn, fn.start, fn)})`;
        // `super` needs a home: an object whose parent is the parent class
        const made = has(fn, n => n.type === 'Super') ? `({__proto__:Object.getPrototypeOf(${name}${m.static ? '' : '.prototype'}),${fn.async ? 'async ' : ''}${fn.generator ? '*' : ''}$m${text(fn, fn.start, fn)}}).$m` : plain;
        step(`{const $f=__wingman.method(${name},${!!m.static},${JSON.stringify(m.kind)},${JSON.stringify(key)},${id(key)},${made},${wasIn(methodSlot(name, m))});try{${methodSlot(name, m)}=$f}catch{}}`, m);
      } else if (m.static) {
        if (!m.value || !pure(m.value, src)) no(`${where}: ${name}.${key} is made once`);
        step(`${name}.${key}=__wingman.merge(${name}.${key},(${text(m.value)}));`, m);
      } else if (m.value?.type === 'ArrowFunctionExpression') {
        const fn = m.value, params = fn.params.length ? src.slice(fn.params[0].start, fn.params.at(-1).end) : '';
        const made = `(${fn.async ? 'async ' : ''}function(${params})${fn.body.type === 'BlockStatement' ? text(fn.body, fn.body.start, fn) : `{return(${text(fn.body, fn.body.start, fn)})}`})`;
        if (o?.value?.type === 'ArrowFunctionExpression' && fits(o.value, fn)) step(`${fieldSlot(name, key)}=__wingman.mark(${id(key)},${made},false,${wasIn(fieldSlot(name, key))});`, m);
        else fields.push(`${JSON.stringify(key)}:[function(){const $t=this,$f=${made};return function(...$a){return $f.apply($t,$a)}},${!!o}]`);
      } else fields.push(`${JSON.stringify(key)}:[function(){return(${m.value ? text(m.value) : 'undefined'})},${!!o},${o?.value && pure(o.value, a.src) ? `function(){return(${a.src.slice(o.value.start, o.value.end)})}` : 'null'}]`);
    }
    const after = new Set(c.body.body.map(memberKey));
    for (const [k, o] of before) if (!after.has(k)) {
      if (o.kind === 'constructor' || o.computed || o.kind === 'get' || o.kind === 'set') no(`${where}: ${name} has lost ${o.key?.name ?? 'a part'}`);
      if (o.type === 'MethodDefinition') step(`delete ${name}${o.static ? '' : '.prototype'}[${JSON.stringify(o.key.name ?? o.key.value)}];`, c);
    }
    if (fields.length) step(`__wingman.fields(${JSON.stringify(`${url} ${name}`)},{${fields.join(',')}});`, c);
  }

  /** What a constructor simply sets, `this.speed = 320`, goes to those that live too. `only`: nothing else in it has changed. */
  function settled(o, m, was, src, text) {
    const sets = (fn, code) => {
      const own = new Set(fn.params.flatMap(p => [...words(p)])), out = new Map();
      walk(fn.body, n => { if (n.type === 'VariableDeclarator') for (const w of words(n.id)) own.add(w) });
      for (const s of fn.body.body) {
        const e = s.type === 'ExpressionStatement' && s.expression;
        if (e && e.type === 'AssignmentExpression' && e.operator === '=' && e.left.type === 'MemberExpression' && !e.left.computed && e.left.object.type === 'ThisExpression')
          out.set(e.left.property.name, out.has(e.left.property.name) || !pure(e.right, code) || [...words(e.right)].some(w => own.has(w)) ? null : { s, value: e.right });
      }
      return out;
    };
    const old = o ? sets(o.value, was) : new Map(), now = sets(m.value, src), set = [], told = new Set();
    for (const [name, n] of now) {
      const b = old.get(name);
      if (!n || b === null || b && shape(b.value) === shape(n.value)) continue;
      set.push(`${JSON.stringify(name)}:[function(){return(${text(n.value)})},${!!b},${b ? `function(){return(${was.slice(b.value.start, b.value.end)})}` : 'null'}]`);
      told.add(n.s); if (b) told.add(b.s);
    }
    const rest = fn => fn && shape([fn.params, fn.body.body.filter(s => !told.has(s))]);
    return { set, only: rest(o?.value) === rest(m.value) };
  }

  /** Whoever reads a changed value is watched: if nobody does within a few seconds, it was read once and shows later. */
  function readers(order) {
    const texts = new Map([...all].map(([u, t]) => [clean(u), t]));
    const parsed = new Map(order.map(f => [f.url, f.b]));
    const of = url => { if (!parsed.has(url)) { try { parsed.set(url, analyse(open(texts.get(url), scripts.has(url)), scripts.has(url), url)) } catch { parsed.set(url, null) } } return parsed.get(url) };
    for (let n = 0; n < moved.length; n++) { // grows while it runs: what is worked out from a value elsewhere
      const { url, name, path } = moved[n], places = [[url, name]];
      if (path) continue;
      if (scripts.has(url)) { for (const [u, t] of texts) if (u !== url && t.includes(name)) places.push([u, name]) }
      else for (const [u, t] of texts) if (u !== url && t.includes(name) && t.includes(url.slice(url.lastIndexOf('/') + 1))) for (const [local, i] of of(u)?.top.imports ?? []) if (clean(i.from) === url && i.name === name) places.push([u, local]);
      for (const [u, local] of places) {
        const a = of(u);
        if (!a) continue;
        const looks = [...units(a.top, u)].filter(x => x.look && words(x.node).has(local)).map(x => `try{${x.look}}catch{}`);
        if (u !== url) for (const d of a.top.decls.values()) if (d.kind === 'value' && d.word === 'const' && d.init && words(d.init).has(local) && pure(d.init, a.src) && !moved.some(m => m.url === u && m.name === d.name)) {
          const list = d.init.type === 'ObjectExpression' && parts(d.init), each = list ? list.filter(p => !p.fn && !p.fixed && words(p.value).has(local)).map(p => [inPlace(d.name, p.at), p.value]) : [[d.name, d.init]];
          if (!each.length) continue;
          for (const [at, v] of each) {
            const id = JSON.stringify(`${u} ${at.replace(/\["([^"]*)"\]/g, '.$1')}`), value = a.src.slice(v.start, v.end), put = `${at}=__wingman.merge(${at},(${value}));`;
            if (!list && fixed(v)) { steps.push({ url: u, path: '', code: put }); continue }
            early.push({ url: u, path: '', code: `__wingman.was(${id},()=>${at},()=>(${value}));` });
            steps.push({ url: u, path: '', code: `if(__wingman.still(${id})){${put}}` });
          }
          moved.push({ url: u, name: d.name, path: '' });
        }
        if (looks.length) steps.push({ url: u, path: '', code: looks.join(''), look: true });
      }
    }
  }
}
