// The agent's mouth: wingman <what>
//   task add "text" [--note N] [--who bay-1] [--model sonnet]
//   task 4 [working] [--text "its real name"] [--note-text "..."] [--commits a,b] [--who bay-1] [--model sonnet]
//   ask "question" "choice 1" "choice 2" [--task 4]
//   tell "text"   (a notice over the game)
//   wait on "text" | wait off
//   ready 4 5
//   restart 4   (ready, but the game has to start again for it: the player presses F9)
//   usage "5 hours: 40 %"
//   models "Main" "Helper" ...   (who can work here, the main chat's own first)
//   look        (prints the note.md of what the owner sees now)
//   board | stop
import { call as send } from './client.js';

const end = text => { console.error(text); process.exit(1) };
const options = {}, words = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith('--')) options[argv[i].slice(2)] = argv[++i] ?? end(`${argv[i - 1]} needs a value`);
  else words.push(argv[i]);
}
const call = (name, body) => send(name, body).catch(e => end(e.message));

const [what, ...rest] = words;
if (what === 'task') {
  const add = rest[0] === 'add';
  const task = add ? { text: rest[1] } : { id: Number(rest[0]), status: rest[1], text: options.text };
  for (const k of ['who', 'model']) if (options[k] !== undefined) task[k] = options[k];
  if (options.note !== undefined) task.from = Number(options.note);
  if (options['note-text'] !== undefined) task.note = options['note-text'];
  if (options.commits !== undefined) task.commits = options.commits.split(',');
  console.log(`task ${(await call('task', task)).id}`);
} else if (what === 'ask') {
  console.log(`question ${(await call('ask', { text: rest[0], choices: rest.slice(1), task: options.task && Number(options.task) })).id}`);
} else if (what === 'tell') {
  await call('tell', { text: rest.join(' ') });
} else if (what === 'wait' && (rest[0] === 'on' || rest[0] === 'off')) {
  await call('wait', { on: rest[0] === 'on', text: rest[1] || '' });
} else if (what === 'ready') {
  await call('ready', { tasks: rest.map(Number) });
} else if (what === 'restart') {
  await call('ready', { tasks: rest.map(Number), restart: true });
} else if (what === 'usage') {
  await call('usage', { text: rest.join(' ') });
} else if (what === 'models') {
  await call('models', { models: rest });
} else if (what === 'look') {
  console.log((await call('look', {})).md);
} else if (what === 'board') {
  console.log(JSON.stringify(await call('board'), null, 1));
} else if (what === 'stop') {
  await call('stop', {});
} else end('task, ready, restart, ask, tell, wait, usage, models, look, board or stop');
