// In place of page/record.js on the page "Try it": nothing is recorded there. No microphone, no picture of the tab.
// A drawing gets the game's own picture, a video a few of those.
export function makeRecorder() {
  const { keep, shot } = window.wingmanTry;
  let began = 0, timer = 0, pictures = [];
  return {
    still: async () => { throw new Error('the picture of the game is enough') },
    voice: { start: async () => { }, stop: async () => ({ file: keep(new Blob([], { type: 'audio/wav' })) }) },
    video: {
      async start() { began = performance.now(); pictures = []; const take = async () => { const b = await shot(); if (b) pictures.push({ file: keep(b), at: performance.now() - began }) }; take(); timer = setInterval(take, 700) },
      async stop() { clearInterval(timer); const end = performance.now() - began; return { voice: null, pictures: pictures.map(p => ({ file: p.file, t: (p.at - end) / 1000 })) } },
    },
    ready: async () => false, keep() { }, last: async () => [],
  };
}
