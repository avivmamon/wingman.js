// Records for Wingman's page: a still of the tab, the microphone as a WAV, a video as JPEG pictures,
// and, when switched on, the last few seconds of the tab.
// The same file is also the pictures' worker and the microphone's audio worklet.
//
// makeRecorder({ secret, on }) -> { still(), voice: { start, stop }, video: { start, stop }, ready(), keep(on), last(seconds, count) }
//   on({ type: 'limit', what: 'video'|'voice', result, error }): a recording reached its limit and stopped by itself
//   on({ type: 'mic', name, loudest }): after each recording, which microphone it was and its loudest moment, 0 to 1
//   on({ type: 'nomic', what: 'video', error }): the video runs without a microphone
// The first still(), video.start() or ready() has to follow a click or key press: Chrome asks only then.
// keep() does not ask: it keeps pictures whenever the tab's stream is open.

const FPS = 15, KEEP_FPS = 2, IDLE_FPS = 1;
const RATE = 16000;
const EVERY = 200, KEEP_EVERY = 500, KEEP_FOR = 10_000, LONGEST = 1456, QUALITY = 0.7;
const VIDEO_MAX = 60_000, VOICE_MAX = 600_000;

const clock = () => performance.timeOrigin + performance.now(); // the same in the page and in a worker

async function upload(url, secret, blob) {
  const r = await fetch(url, { method: 'POST', headers: { 'x-wingman': secret, 'content-type': blob.type }, body: blob });
  if (!r.ok) throw new Error(`upload failed: ${r.status}`);
  return (await r.json()).file;
}

export function makeRecorder({ secret, on = () => {}, mic = () => '' }) {
  const api = new URL('/wingman/api/file', location.origin).href;
  let screen = null, asking = null, refused = null, awake = 0, keeping = false, ring = null;

  // without a size Chrome gives 1280 x 720 at most
  const full = () => ({ width: Math.round(innerWidth * devicePixelRatio), height: Math.round(innerHeight * devicePixelRatio) });

  // the tab's stream: asked for once, kept open, and slowed down while nobody reads it
  function tab() {
    if (screen) return Promise.resolve(screen);
    if (refused) return Promise.reject(refused);
    asking ??= navigator.mediaDevices.getDisplayMedia({ preferCurrentTab: true, video: { frameRate: FPS, ...full() }, audio: false }).then(async stream => {
      const track = stream.getVideoTracks()[0];
      // a tab only, never a window or the screen: notes must not show what else is open
      if (track.getSettings().displaySurface !== 'browser') { track.stop(); throw new DOMException('only the tab may be shared', 'NotAllowedError') }
      track.addEventListener('ended', () => { if (screen === track) { screen = null; remember() } }); // "Stop sharing"
      screen = track;
      remember();
      await rate();
      return track;
    }).catch(e => { if (e.name === 'NotAllowedError') refused = e; throw e }).finally(() => { asking = null });
    return asking;
  }
  const rate = () => screen?.applyConstraints({ ...full(), frameRate: awake ? FPS : ring ? KEEP_FPS : IDLE_FPS }).catch(() => {});

  // a worker that reads the tab's pictures
  function watcher(track, message) {
    const worker = new Worker(import.meta.url, { type: 'module' });
    const { readable } = new MediaStreamTrackProcessor({ track });
    worker.postMessage({ ...message, readable }, [readable]);
    return worker;
  }

  // starts or ends the ring of the last seconds, as `keeping` and the stream say
  function remember() {
    if (ring && (!keeping || ring.track !== screen)) { ring.worker.terminate(); ring.waiting.forEach(ok => ok([])); ring = null }
    if (keeping && screen && !ring) {
      const waiting = [], worker = watcher(screen, { wingman: 'ring' });
      worker.onmessage = e => waiting.shift()?.(e.data);
      ring = { track: screen, worker, waiting };
    }
  }

  function keep(yes) {
    keeping = !!yes;
    remember();
    rate();
  }

  // the pictures of the last seconds, uploaded, oldest first; `t` is in seconds before now
  async function last(seconds = 8, count = 6) {
    if (!ring) return [];
    const now = clock();
    const all = await new Promise(ok => { ring.waiting.push(ok); ring.worker.postMessage({ wingman: 'last' }) });
    const fresh = all.filter(p => p.at >= now - seconds * 1000);
    // evenly spread, the newest one always among them
    const n = Math.min(count, fresh.length);
    const picked = Array.from({ length: n }, (_, i) => fresh[fresh.length - 1 - (n > 1 ? Math.round(i * (fresh.length - 1) / (n - 1)) : 0)]).reverse();
    return Promise.all(picked.map(async p => ({ file: await upload(api, secret, p.blob), t: Math.min(0, Math.round(p.at - now) / 1000) })));
  }

  async function still({ ask = true } = {}) {
    if (!ask && !screen) throw new Error('the tab is not shared');
    const track = await tab();
    awake++;
    let reader;
    try {
      await rate();
      // a new reader gets only pictures made from now on; Chrome sends one even if nothing moves
      reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
      let timer;
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('no picture of the tab')), 3000) });
      const { value: frame } = await Promise.race([reader.read(), late]).finally(() => clearTimeout(timer));
      if (!frame) throw new Error('the tab is no longer shared');
      const canvas = document.createElement('canvas');
      canvas.width = frame.displayWidth; canvas.height = frame.displayHeight;
      canvas.getContext('2d').drawImage(frame, 0, 0);
      frame.close();
      return canvas;
    } finally {
      reader?.cancel().catch(() => {});
      awake--;
      rate();
    }
  }

  // the microphone, into 16-bit samples; open only while recording
  async function listen() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...mic() && { deviceId: { ideal: mic() } } } });
    const name = stream.getAudioTracks()[0]?.label || '';
    let context;
    try {
      context = new AudioContext({ sampleRate: RATE });
      await context.audioWorklet.addModule(import.meta.url);
      const node = new AudioWorkletNode(context, 'wingman-mic', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
      const parts = [];
      let done;
      const flushed = new Promise(ok => { done = ok });
      node.port.onmessage = e => e.data ? parts.push(e.data) : done();
      context.createMediaStreamSource(stream).connect(node);
      context.resume().catch(() => {});
      return {
        async stop() {
          node.port.postMessage('stop');
          await Promise.race([flushed, new Promise(ok => setTimeout(ok, 500))]);
          stream.getTracks().forEach(t => t.stop());
          context.close().catch(() => {});
          let loudest = 0;
          for (const p of parts) for (const v of new Int16Array(p.buffer ?? p)) if (Math.abs(v) > loudest) loudest = Math.abs(v);
          on({ type: 'mic', name, loudest: loudest / 32768 });
          return upload(api, secret, wav(parts));
        },
      };
    } catch (e) {
      stream.getTracks().forEach(t => t.stop());
      context?.close().catch(() => {});
      throw e;
    }
  }

  // start and stop of one kind of recording, with its time limit
  function session(what, limit, begin) {
    let running = null, timer, ended = null;
    async function end() {
      const now = running;
      running = null;
      clearTimeout(timer);
      return (await now).stop();
    }
    return {
      async start() {
        if (running) throw new Error(`${what} is already recording`);
        ended = null;
        const now = running = begin();
        try { await now } catch (e) { if (running === now) running = null; throw e }
        if (running !== now) return; // stopped while it was still starting
        timer = setTimeout(() => {
          ended = end();
          ended.then(result => on({ type: 'limit', what, result }), error => on({ type: 'limit', what, error }));
        }, limit);
      },
      // after the limit, stop() gives what was recorded up to it
      stop() {
        if (running) return end();
        if (ended) { const e = ended; ended = null; return e }
        return Promise.reject(new Error(`${what} is not recording`));
      },
    };
  }

  const voice = session('voice', VOICE_MAX, async () => {
    const mic = await listen();
    return { stop: async () => ({ file: await mic.stop() }) };
  });

  const video = session('video', VIDEO_MAX, async () => {
    const track = await tab(); // first, while the click still counts
    let mic = null;
    try { mic = await listen() } catch (error) { on({ type: 'nomic', what: 'video', error }) }
    awake++;
    let worker;
    const over = () => { worker?.terminate(); awake--; rate() };
    try {
      await rate();
      worker = watcher(track, { wingman: 'video', api, secret });
      const answer = new Promise((ok, no) => {
        worker.onmessage = e => ok(e.data);
        worker.onerror = e => no(new Error(e.message || 'the video worker failed'));
      });
      answer.catch(() => {});
      return {
        async stop() {
          worker.postMessage({ wingman: 'stop' });
          const sound = mic?.stop();
          sound?.catch(() => {});
          try {
            const { pictures, error } = await answer;
            if (!pictures.length && error) throw new Error(error);
            return { voice: await sound, pictures };
          } finally {
            over();
          }
        },
      };
    } catch (e) {
      mic?.stop().catch(() => {});
      over();
      throw e;
    }
  });

  // asks for the tab now, also after a "no" -> whether it may be recorded
  async function ready() {
    refused = null;
    try { await tab(); return true } catch { return false }
  }

  return { still, voice, video, ready, keep, last };
}

function wav(parts) {
  const n = parts.reduce((sum, p) => sum + p.length, 0);
  const head = new DataView(new ArrayBuffer(44));
  const text = (at, s) => [...s].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); head.setUint32(4, 36 + n * 2, true); text(8, 'WAVEfmt ');
  head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true);
  head.setUint32(24, RATE, true); head.setUint32(28, RATE * 2, true);
  head.setUint16(32, 2, true); head.setUint16(34, 16, true);
  text(36, 'data'); head.setUint32(40, n * 2, true);
  return new Blob([head, ...parts], { type: 'audio/wav' });
}

// --- in a worker: holds the newest picture of the tab and makes a JPEG of it on a steady beat ---
if (typeof WorkerGlobalScope === 'function' && globalThis instanceof WorkerGlobalScope) {
  // take(blob, at) gets each JPEG -> { stop(), error() }
  function film(readable, every, take) {
    const reader = readable.getReader(), canvas = new OffscreenCanvas(1, 1), g = canvas.getContext('2d');
    let newest = null, made = null, blob = null, busy = null, error = '', over = false;

    async function shoot() {
      if (!newest || busy || over) return;
      const at = clock();
      try {
        if (newest !== made) { // a still screen is not encoded again
          const frame = made = newest;
          const w = frame.displayWidth, h = frame.displayHeight, k = Math.min(1, LONGEST / Math.max(w, h));
          canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
          g.drawImage(frame, 0, 0, canvas.width, canvas.height);
          busy = canvas.convertToBlob({ type: 'image/jpeg', quality: QUALITY });
          blob = await busy;
        }
        take(blob, at);
      } catch (e) { error = e.message }
      busy = null;
    }

    (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const first = !newest;
        newest?.close();
        newest = value;
        if (first) shoot();
      }
    })().catch(e => { error = e.message });
    const timer = setInterval(shoot, every);

    return {
      error: () => error,
      async stop() {
        over = true;
        clearInterval(timer);
        reader.cancel().catch(() => {});
        await busy?.catch(() => {});
        await new Promise(ok => setTimeout(ok)); // so that the last picture is taken
        newest?.close();
      },
    };
  }

  let stop = null, kept = [];
  self.onmessage = ({ data }) => {
    if (data.wingman === 'ring') {
      film(data.readable, KEEP_EVERY, (blob, at) => {
        kept.push({ blob, at });
        kept = kept.filter(p => p.at >= at - KEEP_FOR);
      });
    } else if (data.wingman === 'last') {
      self.postMessage(kept);
    } else if (data.wingman === 'video') {
      const began = clock(), uploads = [], pictures = [];
      let failed = '';
      const camera = film(data.readable, EVERY, (blob, at) => {
        const t = Math.round(at - began) / 1000;
        uploads.push(upload(data.api, data.secret, blob).then(file => pictures.push({ file, t }), e => { failed = e.message }));
      });
      stop = async () => {
        await camera.stop();
        await Promise.all(uploads);
        pictures.sort((a, b) => a.t - b.t);
        self.postMessage({ pictures, error: failed || camera.error() });
      };
    } else if (data.wingman === 'stop') stop?.();
  };
}

// --- in the audio worklet: the microphone's samples as 16-bit numbers, in pieces ---
if (typeof registerProcessor === 'function') {
  registerProcessor('wingman-mic', class extends AudioWorkletProcessor {
    constructor() {
      super();
      this.piece = new Int16Array(4096);
      this.at = 0;
      this.on = true;
      this.port.onmessage = () => { this.send(); this.port.postMessage(null); this.on = false };
    }
    send() {
      if (this.at) this.port.postMessage(this.piece.slice(0, this.at));
      this.at = 0;
    }
    process([input]) {
      for (const s of input[0] ?? []) {
        this.piece[this.at++] = Math.max(-1, Math.min(1, s)) * 32767;
        if (this.at === this.piece.length) this.send();
      }
      return this.on;
    }
  });
}
