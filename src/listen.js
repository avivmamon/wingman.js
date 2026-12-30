// node src/listen.js [--once] : prints what happened since the last time, then what happens. The agent's ear.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA, cursor, events } from './board.js';
import { call } from './client.js';

const print = text => new Promise(r => process.stdout.write(text, r));
let seen = cursor();
for (let i = 0; ; i++) {
  if (i % 20 === 0) call('here', {}).catch(() => {}); // the player sees that somebody listens
  for (const e of events(seen)) {
    await print(e.line + '\n');
    seen = e.n;
    writeFileSync(join(DATA, 'cursor'), String(seen)); // only after it is out
  }
  if (process.argv.includes('--once')) break;
  await new Promise(r => setTimeout(r, 500));
}
