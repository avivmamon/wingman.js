#!/usr/bin/env node
// wingman: one command. Without a word, or with the game's address, it starts; the other words are the agent's.
import { readFileSync } from 'node:fs';

const what = process.argv[2];
const HELP = `wingman.js: play your browser game, say what is wrong, and your coding agent changes it while it runs.

In the game's folder:
  npx --allow-git=root github:avivmamon/wingman.js setup [claude|cursor|vscode|codex|gemini]   tell your agent about it, once. Then say "start wingman" to the agent
  npx --allow-git=root github:avivmamon/wingman.js [http://127.0.0.1:5173/]                    start it by hand, then open the address it prints in Chrome

For the agent:
  wingman mcp                       the MCP server, over stdio
  wingman listen [--once]           what happens: notes, answers, updates
  wingman task add "text"           a task on the player's list
  wingman task 4 working            how far it is: waiting, working, checking, back, no
  wingman ready 4                   the change is saved: put it into the running game
  wingman restart 4                 the same, but the game has to start again for it
  wingman ask "question" "a" "b"    a question to the player
  wingman tell "text"               a notice over the game
  wingman look                      what the player sees now
  wingman helpers bays 3            a git worktree for each helper; then start, status, clash, take, back, end
  wingman board | stop`;
const WORDS = ['task', 'ready', 'restart', 'ask', 'tell', 'wait', 'usage', 'models', 'look', 'board', 'stop'];

if (Number(process.versions.node.split('.')[0]) < 22) { console.error(`wingman.js needs Node 22 or newer; this is ${process.version}.`); process.exit(1) }
if (what === 'help' || what === '--help' || what === '-h') console.log(HELP);
else if (what === '--version' || what === '-v') console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
else if (what === undefined || what === 'start' || /^https?:/.test(what)) await import('./wingman.js');
else if (what === 'mcp') await import('./mcp.js');
else if (what === 'setup') await import('./setup.js');
else if (what === 'listen') await import('./listen.js');
else if (what === 'helpers') { process.argv.splice(2, 1); await import('./helpers.js') }
else if (WORDS.includes(what)) await import('./say.js');
else { console.error(`There is no "${what}".\n\n${HELP}`); process.exit(1) }
