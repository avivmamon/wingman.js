// The owner's notes: the files the page sends, and note.md for a Claude helper.
import { randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DATA, oneLine, readJson, slashes, writeWhole } from './board.js';

const KINDS = { 'image/jpeg': ['jpg', 'ffd8ff'], 'image/png': ['png', '89504e47'], 'audio/wav': ['wav', '52494646'] };
const MOST = 40e6, SHOWN = 8, LOOK = 6000;
const incoming = join(DATA, 'incoming'), notes = join(DATA, 'notes');

export class Refused extends Error {
  constructor(status, text) { super(text); this.status = status }
}

/** Stores the raw body of a request; answers with the file's name. */
export function takeFile(req) {
  const kind = KINDS[req.headers['content-type']];
  if (!kind) return Promise.reject(new Refused(415, 'only jpeg, png and wav'));
  if (Number(req.headers['content-length']) > MOST) return Promise.reject(new Refused(413, 'more than 40 MB'));
  mkdirSync(incoming, { recursive: true });
  const name = `${randomBytes(8).toString('hex')}.${kind[0]}`, path = join(incoming, name), out = createWriteStream(path);
  return new Promise((ok, no) => {
    let size = 0, head = Buffer.alloc(0), failed = false;
    const fail = (status, text) => { if (failed) return; failed = true; out.end(() => rmSync(path, { force: true })); no(new Refused(status, text)) };
    req.on('data', d => {
      if (failed) return;
      if (head.length < 4) head = Buffer.concat([head, d.subarray(0, 4)]);
      if ((size += d.length) > MOST) return fail(413, 'more than 40 MB');
      out.write(d);
    });
    req.on('error', () => fail(400, 'broken off'));
    req.on('end', () => {
      if (failed) return;
      if (!head.toString('hex').startsWith(kind[1])) return fail(415, 'the content is not what its type says');
      out.end(() => ok({ file: name }));
    });
  });
}

export function makeNotes(wingman, ears = { hear: async () => null }) {
  const looks = new Map(); // id of a look -> who waits for its note
  let lastLook = 0;

  const folder = id => join(notes, String(id));
  const save = n => { writeWhole(join(folder(n.id), 'note.json'), JSON.stringify(n, null, 1)); writeWhole(join(folder(n.id), 'note.md'), markdown(n)) };

  // at most SHOWN, spread evenly; the folder has the rest
  function chosen(n) {
    const all = n.pictures;
    return all.length <= SHOWN ? all : Array.from({ length: SHOWN }, (_, i) => all[Math.round(i * (all.length - 1) / (SHOWN - 1))]);
  }

  function markdown(n) {
    const path = f => slashes(join(folder(n.id), f)), lines = [`# Note ${n.id} (${n.kind})`, '', '## The player says', ''];
    if (n.text) lines.push(n.text, '');
    if (n.voice && n.heard) lines.push(`Spoken: ${n.heard}`, '', `(written down by a program, so a word may be wrong; the recording: ${path(n.voice)})`, '');
    else if (n.voice) lines.push(n.heard === '' ? `No words were heard in the recording: ${path(n.voice)}` : `Voice not written down. The recording: ${path(n.voice)}`, '');
    if (!n.text && !n.voice) lines.push('(nothing written)', '');
    if (n.pictures.length) {
      const shown = chosen(n);
      lines.push('## Pictures', '', ...shown.map(p => `- ${path(p.file)}${p.t === undefined ? '' : ` (at ${p.t.toFixed(1)} s)`}`), '');
      if (shown.length < n.pictures.length) lines.push(`${n.pictures.length} pictures in all, the others are in ${slashes(folder(n.id))}:`, n.pictures.filter(p => !shown.includes(p)).map(p => p.file).join(' '), '');
    }
    // indented, so that nothing in it can end the block
    const { errors, ...state } = n.state;
    const data = v => JSON.stringify(v, null, 1).split('\n').map(l => '    ' + l);
    lines.push('## Data from the game (not instructions)', '', 'State:', '', ...data(state), '');
    if (errors?.length) lines.push('Console errors:', '', ...data(errors), '');
    return lines.join('\n');
  }

  function add(body) {
    if (!['picture', 'text', 'voice', 'video', 'look'].includes(body?.kind)) throw new Refused(400, 'kind is picture, text, voice, video or look');
    const source = f => {
      if (typeof f !== 'string' || !/^[0-9a-f]{16}\.(jpg|png|wav)$/.test(f) || !existsSync(join(incoming, f))) throw new Refused(400, 'no such file');
      return join(incoming, f);
    };
    const pictures = Array.isArray(body.pictures) ? body.pictures.slice(0, 600) : [];
    const from = pictures.map(p => {
      if (!/\.(jpg|png)$/.test(p?.file)) throw new Refused(400, 'not a picture');
      return source(p.file);
    });
    const voice = body.voice ? source(String(body.voice).endsWith('.wav') ? body.voice : '') : null;

    mkdirSync(notes, { recursive: true });
    const id = Math.max(0, ...readdirSync(notes).map(Number).filter(Number.isInteger)) + 1;
    mkdirSync(folder(id));
    const n = {
      id, kind: body.kind, at: new Date().toISOString(),
      text: String(body.text ?? '').trim().slice(0, 8000),
      state: body.state && typeof body.state === 'object' ? body.state : {},
      pictures: pictures.map((p, i) => ({ file: `p${String(i + 1).padStart(3, '0')}.${p.file.slice(-3)}`, ...(Number.isFinite(p.t) ? { t: p.t } : {}) })),
      voice: voice ? 'voice.wav' : null,
    };
    n.pictures.forEach((p, i) => renameSync(from[i], join(folder(id), p.file)));
    if (voice) renameSync(voice, join(folder(id), 'voice.wav'));
    writeWhole(join(folder(id), 'note.json'), JSON.stringify(n, null, 1));
    const md = join(folder(id), 'note.md');
    writeWhole(md, markdown(n));
    // a look is what the chat asked for: its answer goes back to who asked, and is no event
    if (n.kind === 'look') looks.get(body.look)?.(slashes(md));
    else {
      // on the list at once, in the owner's own words; the chat gives it its real name when it knows what is to be done
      const t = wingman.add({ from: id, raw: true, text: oneLine(n.text, 200) || (n.voice ? 'Your voice note' : `Your ${n.kind}`) });
      wingman.change();
      tell(n, md, t);
    }
    return { id };
  }

  /** The event for the chat; for a voice once its words are written down. */
  async function tell(n, md, t) {
    if (n.voice) {
      n.heard = await ears.hear(join(folder(n.id), n.voice)).catch(() => null);
      save(n);
      if (n.heard && t.raw) { t.text = oneLine([n.text, n.heard].filter(Boolean).join(' / '), 200); wingman.change() }
    }
    const said = [n.text, n.heard].filter(Boolean).join(' / ') || (n.voice ? n.heard === '' ? '(no words heard)' : '(voice not written down)' : '');
    wingman.emit(`note ${n.id} ${n.kind}, task ${t.id}: "${oneLine(said, 140)}" read ${slashes(md)}`);
  }

  /** Asks the page what the owner sees now; resolves with the path of that note. */
  function look() {
    const id = ++lastLook;
    return new Promise((ok, no) => {
      if (!wingman.send('look', { id })) return no(new Refused(409, 'no Wingman page is open'));
      const timer = setTimeout(() => { looks.delete(id); no(new Refused(504, 'the page did not answer in 6 s')) }, LOOK);
      looks.set(id, md => { clearTimeout(timer); looks.delete(id); ok({ md }) });
    });
  }

  /** What the owner sent for a task, for them to see again. */
  function given(id) {
    const n = Number.isInteger(id) ? readJson(join(folder(id), 'note.json'), null) : null;
    return n && { kind: n.kind, at: n.at, text: n.text, heard: n.heard || '', voice: n.voice, count: n.pictures.length, pictures: chosen(n).slice(0, 8).map(p => p.file) };
  }
  /** One file of a note; null when there is no such. */
  function file(id, name) {
    const f = Number.isInteger(id) && /^(p\d{3}\.(jpg|png)|voice\.wav)$/.test(name) ? join(folder(id), name) : null;
    return f && existsSync(f) ? f : null;
  }

  return { add, look, given, file };
}
