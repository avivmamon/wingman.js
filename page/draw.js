// The drawing over a still of the game: marks, undo, and the finished picture.
// Nothing here needs a browser until a Sheet is made, so the sums can be tested alone.
export const COLOURS = { yellow: '#ffe03d', red: '#ff3b3b', white: '#ffffff' };
export const TOOLS = ['pen', 'circle', 'arrow', 'text'];

/** Line width and text height that look the same on a small and a large picture. */
export const sizes = w => ({ line: Math.max(4, Math.round(w / 260)), font: Math.max(26, Math.round(w / 40)) });

/** Where a point of the window lands in the picture, which is shown whole and centred in `box`. */
export function toPicture(x, y, box, w, h) {
  const k = Math.min(box.width / w, box.height / h), left = box.left + (box.width - w * k) / 2, top = box.top + (box.height - h * k) / 2;
  const clamp = (v, max) => Math.min(max, Math.max(0, v));
  return [clamp((x - left) / k, w), clamp((y - top) / k, h)];
}

/** The two back corners of an arrow's head, the point of which is at `to`. */
export function head(from, to, size) {
  const a = Math.atan2(to[1] - from[1], to[0] - from[0]);
  return [-0.45, 0.45].map(d => [to[0] - size * Math.cos(a + d), to[1] - size * Math.sin(a + d)]);
}

/** A mark worth keeping: a click without a drag makes no circle and no arrow. */
export function real(m) {
  if (m.tool === 'text') return !!m.text.trim();
  if (m.tool === 'pen') return m.points.length > 0;
  const [a, b] = [m.points[0], m.points[m.points.length - 1]];
  return Math.hypot(b[0] - a[0], b[1] - a[1]) > 6;
}

export function paintMark(g, m, width) {
  const { line, font: big } = sizes(width), a = m.points[0], b = m.points[m.points.length - 1];
  g.lineCap = g.lineJoin = 'round';
  if (m.tool === 'text') {
    const face = '"Lilita One", "Arial Black", sans-serif', high = g.canvas.height;
    g.font = `${big}px ${face}`; g.textBaseline = 'middle';
    const font = Math.min(big, Math.floor(big * (width - big / 2) / g.measureText(m.text).width)); // a long line gets smaller
    g.font = `${font}px ${face}`;
    const x = Math.max(font / 4, Math.min(a[0], width - g.measureText(m.text).width - font / 4)); // words at the edge move in
    const y = Math.max(font * 0.7, Math.min(a[1], high - font * 0.7));
    g.strokeStyle = '#0b1230'; g.lineWidth = font / 5; g.strokeText(m.text, x, y);
    g.fillStyle = m.colour; g.fillText(m.text, x, y);
    return;
  }
  const path = new Path2D();
  if (m.tool === 'circle') path.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2, 0, 0, Math.PI * 2);
  else if (m.tool === 'arrow') {
    const [l, r] = head(a, b, line * 5);
    path.moveTo(...a); path.lineTo(...b); path.moveTo(...l); path.lineTo(...b); path.lineTo(...r);
  } else {
    path.moveTo(...a); for (const p of m.points) path.lineTo(...p);
    if (m.points.length === 1) path.lineTo(a[0] + 0.1, a[1]);
  }
  // a dark edge first, so that every colour shows on every ground
  g.strokeStyle = '#0b1230'; g.lineWidth = line * 1.8; g.stroke(path);
  g.strokeStyle = m.colour; g.lineWidth = line; g.stroke(path);
}

export const paint = (g, base, marks) => { g.drawImage(base, 0, 0); for (const m of marks) paintMark(g, m, base.width) };

/** The canvas the owner draws on. `askText(clientX, clientY, done)` asks for the words of a text mark. */
export class Sheet {
  constructor(canvas, askText) {
    this.canvas = canvas; this.askText = askText; this.base = null; this.marks = []; this.now = null; this.cross = null;
    this.tool = 'pen'; this.colour = COLOURS.yellow;
    canvas.addEventListener('pointerdown', e => this.down(e));
    canvas.addEventListener('pointermove', e => this.move(e));
    for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, e => { if (e.pointerId === this.finger) this.up() });
    // without a mouse: the arrow keys move a cross, Space starts a mark and ends it
    canvas.addEventListener('keydown', e => this.key(e));
    canvas.addEventListener('blur', () => { if (this.cross) { this.up(); this.last = this.cross; this.cross = null; this.paint() } });
  }
  show(base) {
    this.base = base; this.marks = []; this.now = null; this.last = null;
    this.canvas.width = base.width; this.canvas.height = base.height;
    this.paint();
  }
  clear() { this.base = null; this.marks = []; this.now = null; this.canvas.width = this.canvas.height = 1 }
  at(e) { return toPicture(e.clientX, e.clientY, this.canvas.getBoundingClientRect(), this.base.width, this.base.height) }
  down(e) {
    if (!this.base || e.button !== 0 || this.now) return; // a second finger or the palm draws nothing
    e.preventDefault();
    const p = this.at(e), m = { tool: this.tool, colour: this.colour, points: [p], text: '' };
    if (this.tool === 'text') return this.askText(e.clientX, e.clientY, text => this.add({ ...m, text }));
    this.finger = e.pointerId; this.canvas.setPointerCapture(e.pointerId);
    this.now = m;
  }
  move(e) {
    if (!this.now || e.pointerId !== this.finger) return;
    if (this.now.tool === 'pen') this.now.points.push(this.at(e)); else this.now.points[1] = this.at(e);
    this.paint();
  }
  key(e) {
    const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? [0, 0], go = !!(x || y);
    if (!this.base || !go && e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    const { width: w, height: h } = this.base, step = w / (e.shiftKey ? 16 : 64);
    this.cross ??= this.last ?? [w / 2, h / 2]; // where it was before the words of a text were typed
    if (go) {
      this.cross = [Math.min(w, Math.max(0, this.cross[0] + x * step)), Math.min(h, Math.max(0, this.cross[1] + y * step))];
      if (this.now?.tool === 'pen') this.now.points.push(this.cross); else if (this.now) this.now.points[1] = this.cross;
    } else if (this.now) return this.up();
    else {
      const m = { tool: this.tool, colour: this.colour, points: [this.cross], text: '' }, box = this.canvas.getBoundingClientRect();
      if (this.tool === 'text') return this.askText(box.left + this.cross[0] / w * box.width, box.top + this.cross[1] / h * box.height, text => this.add({ ...m, text }));
      this.now = m;
    }
    this.paint();
  }
  up() { if (!this.now) return; const m = this.now; this.now = null; this.add(m) }
  add(m) { if (this.base && real(m)) this.marks.push(m); this.paint() }
  undo() { this.marks.pop(); this.paint() }
  paint() {
    if (!this.base) return;
    const g = this.canvas.getContext('2d');
    paint(g, this.base, this.now ? [...this.marks, this.now] : this.marks);
    if (!this.cross) return;
    const [x, y] = this.cross, r = this.base.width / 40, path = new Path2D(`M${x - r} ${y}H${x + r}M${x} ${y - r}V${y + r}`);
    for (const [colour, wide] of [['#0b1230', 6], ['#ffffff', 2]]) { g.strokeStyle = colour; g.lineWidth = wide; g.stroke(path) }
  }
}
