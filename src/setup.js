// wingman setup [claude | cursor | vscode | codex | gemini]: tells a coding agent about Wingman, in the game's own folder. Without a name:
// those that are in use here, else Claude Code. What a file has already stays.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT } from './board.js';

const RUN = { command: 'npx', args: ['-y', '--allow-git=root', 'github:avivmamon/wingman.js', 'mcp'] };
const WIN = process.platform === 'win32' ? { command: 'cmd', args: ['/c', 'npx', '-y', '--allow-git=root', 'github:avivmamon/wingman.js', 'mcp'] } : RUN;
const AGENTS = {
  claude: { name: 'Claude Code', seen: ['.claude', 'CLAUDE.md', '.mcp.json'], file: '.mcp.json', key: 'mcpServers', skill: '.claude/skills/wingman/SKILL.md', next: 'Start Claude Code in this folder, allow the "wingman" server, and say: start wingman' },
  cursor: { name: 'Cursor', seen: ['.cursor'], file: '.cursor/mcp.json', key: 'mcpServers', skill: '.cursor/skills/wingman/SKILL.md', next: 'In Cursor turn on the "wingman" server (Settings, MCP), and say: start wingman' },
  vscode: { name: 'VS Code', seen: ['.vscode'], file: '.vscode/mcp.json', key: 'servers', more: { type: 'stdio' }, next: 'In VS Code start the "wingman" server from .vscode/mcp.json, and say in agent mode: start wingman' },
  gemini: { name: 'Gemini CLI', seen: ['.gemini', 'GEMINI.md'], file: '.gemini/settings.json', key: 'mcpServers', next: 'Start gemini in this folder, and say: start wingman' },
  codex: { name: 'Codex', seen: ['.codex'], says: 'Codex keeps its servers in your home folder. Run this once:\n  codex mcp add wingman -- npx -y --allow-git=root github:avivmamon/wingman.js mcp\nThen start codex in this folder, and say: start wingman' },
};

const wanted = process.argv[3], names = Object.keys(AGENTS);
if (wanted && !names.includes(wanted)) { console.error(`I know ${names.join(', ')}. For any other agent: an MCP server over stdio, started in the game's folder with "npx -y --allow-git=root github:avivmamon/wingman.js mcp".`); process.exit(1) }
const here = names.filter(n => AGENTS[n].seen.some(f => existsSync(join(ROOT, f)))), chosen = wanted ? [wanted] : here.length ? here : ['claude'];
let failed = false;
for (const n of chosen) {
  const a = AGENTS[n];
  console.log(`${a.name}`);
  if (a.says) { console.log(a.says); continue }
  const file = join(ROOT, a.file);
  let all = {};
  if (existsSync(file)) try { all = JSON.parse(readFileSync(file, 'utf8')); if (!all || typeof all !== 'object' || Array.isArray(all) || all[a.key] && (typeof all[a.key] !== 'object' || Array.isArray(all[a.key]))) throw 0 } catch { console.error(`  ${a.file} is not plain JSON, so I leave it. Add this to "${a.key}" yourself:\n  "wingman": ${JSON.stringify({ ...a.more, ...WIN })}`); failed = true; continue }
  if (all[a.key]?.wingman) console.log(`  ${a.file} has it already`);
  else {
    all[a.key] = { ...all[a.key], wingman: { ...a.more, ...WIN } };
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(all, null, 2) + '\n');
    console.log(`  wrote ${a.file}`);
  }
  if (a.skill) {
    const to = join(ROOT, a.skill);
    const from = new URL('../skills/wingman/SKILL.md', import.meta.url), plain = f => readFileSync(f, 'utf8').replaceAll('\r\n', '\n');
    if (existsSync(to) && plain(to) !== plain(from)) console.log(`  ${a.skill} is there and differs, so I leave it. Delete it and run this again for the one of this version`);
    else { mkdirSync(dirname(to), { recursive: true }); copyFileSync(from, to); console.log(`  wrote ${a.skill}`) }
  }
  console.log(`  ${a.next}`);
}
if (failed) process.exit(1);
