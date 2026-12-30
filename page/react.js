// React calls a component when its state changes, so a new one would wait for that. This asks for those that changed to be drawn again,
// with their state. It listens where React tells its developer tools what it draws. A classic script, after runtime.js and before the game's own.
(() => {
  const safe = f => { try { return f() } catch { } };
  const renderers = new Map(), roots = new Map();
  {
    const hook = window.__REACT_DEVTOOLS_GLOBAL_HOOK__ ??= { renderers: new Map(), supportsFiber: true, checkDCE() {}, inject(r) { const id = this.renderers.size + 1; this.renderers.set(id, r); return id }, onCommitFiberRoot() {}, onCommitFiberUnmount() {}, onScheduleFiberRoot() {} };
    const { inject, onCommitFiberRoot } = hook;
    safe(() => {
      hook.inject = function (r) { const id = inject.apply(this, arguments); renderers.set(id, r); return id };
      hook.onCommitFiberRoot = function (id, root) { if (root.current?.child) roots.set(root, id); else roots.delete(root); return onCommitFiberRoot.apply(this, arguments) };
    });
  }
  // the way React's own Fast Refresh goes: a component belongs to a family, and is drawn anew when the family has a newer one.
  // The function is the same one, which hands on to the new code; so the newer one is only another face of it
  const families = new WeakMap();
  const family = f => { let y = families.get(f); if (!y) families.set(f, y = { base: f, current: f }); return y };
  if (window.__wingman) window.__wingman.redraw = ids => {
    const names = new Set(ids.map(id => id.replace(/^new /, '').split(' ')[1])), all = [...names].some(n => /^use[A-Z]/.test(n)); // a hook: whoever uses it
    const anew = new Set(), classes = [], drawn = [];
    for (const [root, id] of roots) {
      const r = renderers.get(id);
      if (!r?.scheduleRefresh || !r.setRefreshHandler) continue; // built for players, not for work on it
      drawn.push([r, root]);
      for (const todo = [root.current]; todo.length;) {
        const f = todo.pop(), t = f.type, own = t && (t.type?.render ?? t.render ?? t.type ?? t);
        if (f.sibling) todo.push(f.sibling);
        if (f.child) todo.push(f.child);
        if (typeof own !== 'function' || !(all || names.has(own.name))) continue;
        if (f.stateNode?.forceUpdate) classes.push(f.stateNode); else anew.add(family(own));
      }
    }
    for (const y of anew) families.set(y.current = new Proxy(y.base, {}), y);
    for (const [r, root] of anew.size ? drawn : []) { r.setRefreshHandler(f => families.get(f)); r.scheduleRefresh(root, { updatedFamilies: anew, staleFamilies: new Set() }) }
    for (const c of classes) c.forceUpdate();
  };
})();
