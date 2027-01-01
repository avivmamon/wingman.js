<div align="center">

<img src="site/media/logo.png" alt="wingman.js" width="420">

### Vibe code your browser game while you play it

A development tool for browser games. You play and say what should change.<br>Your coding agent edits your code, and you keep playing.

**[Try it in your browser](https://avivmamon.github.io/wingman.js/try/)** · [Web page](https://avivmamon.github.io/wingman.js) · [Documentation](https://avivmamon.github.io/wingman.js/docs/) · [For agents](https://avivmamon.github.io/wingman.js/agents/)

<a href="https://avivmamon.github.io/wingman.js"><img src="site/media/hero.webp" alt="The real window: the game 2048 with the list of wingman.js in its corner. A wish is typed in the line at the bottom, make it a dark neon theme, the list shows the agent at work, and the running game turns dark and neon" width="100%"></a>

<sub>The real window, with nothing added: 2048, an MIT-licensed game, and wingman.js over it. Claude Sonnet needed 16 seconds in this run and 28 in the one below. The wait is cut short here.</sub>

</div>

## Development without the stops

| The usual way | With wingman.js |
|---|---|
| See something in the game, switch to the chat, describe it, wait, reload, walk back to the same place | See something in the game, press a key, say it, keep playing |

- **Your own files.** Every wish ends as a normal change in your source code. Read the diff, commit it or throw it away.
- **Your own agent.** Claude Code, Cursor, VS Code, Codex, Gemini CLI, or any other with MCP.
- **Nothing to ship.** It runs beside your dev server and adds nothing to your game. Your players never see it.

## What you see

Your game fills the window. wingman.js adds a small list in the corner, and everything else comes only when you press its key. These are pictures from real sessions.

**<kbd>F2</kbd> Draw on the game.** The tools are at the top, your wish goes in the line at the bottom.

<img src="site/media/tools.webp" alt="The drawing mode over a standing 3D game. At the top the bar Pen, Circle, Arrow, Text, three colours and Undo. A crown, a red circle and an arrow are drawn on the player. At the bottom the line with the wish and the buttons Talk, Send and X" width="100%">

<table>
<tr>
<td width="50%" valign="top"><img src="site/media/asks.webp" alt="The list in the corner of the game: how many changes are in today, what the agent is doing, the keys F1 to F9, a question with three answers, and three wishes with their state" width="100%"><br><b>The list in the corner</b><br>What your agent does right now, the keys, and how far each wish is. When the agent has a question, you answer with one key.</td>
<td width="50%" valign="top"><img src="site/media/list.webp" alt="The open list at the side of the game: wishes that are ready, in work, waiting and in the game, with the buttons Stop, Do first, Take back and Remove" width="100%"><br><b><kbd>F8</kbd> All your wishes</b><br>Send as many as you like. Put one first, stop one, or take one back out of the game.</td>
</tr>
</table>

## Start

You need Node 22 or newer, Chrome, and a browser game in a folder. In that folder:

```
npx --allow-git=root github:avivmamon/wingman.js setup
```

It comes straight from this repository and is not on npm yet, so the first start takes a little longer.

Then tell your agent **"start wingman"**, open the address it gives you, and play. Press <kbd>F1</kbd> and type a wish.

It finds your game by itself: the `dev` script in `package.json`, or a plain `index.html`. No plugin in your game, no account, no key.

<details>
<summary><b>Claude Code, Cursor, VS Code, Codex, Gemini CLI, and others</b></summary>

<br>

| Agent | In your game's folder |
|---|---|
| Claude Code | `npx --allow-git=root github:avivmamon/wingman.js setup claude`, or as a plugin: `/plugin marketplace add avivmamon/wingman.js` and `/plugin install wingman@wingman-js` |
| Cursor | `npx --allow-git=root github:avivmamon/wingman.js setup cursor` |
| VS Code | `npx --allow-git=root github:avivmamon/wingman.js setup vscode` |
| Codex | `npx --allow-git=root github:avivmamon/wingman.js setup codex` prints the one line to run |
| Gemini CLI | `npx --allow-git=root github:avivmamon/wingman.js setup gemini` |
| Any other with MCP | A stdio server: command `npx`, arguments `-y --allow-git=root github:avivmamon/wingman.js mcp`. Give the agent [the skill](skills/wingman/SKILL.md) |

</details>

## Draw what you mean

| You draw | 1 min 43 s later |
|---|---|
| ![A pen sketch of two wings on the back of the player](site/media/draw1.webp) | ![The player with big golden feathered wings](site/media/wings1.webp) |
| "Give him big golden feather wings like these, and they flap" | Built by Claude Sonnet, in after F9, because the wings are made when the game starts |

## Tried on games other people wrote

No change to their code beforehand, no config. An agent that had never seen the game answered each wish. The seconds run from sending the wish to the change being in the running game.

<!-- games: site/build.mjs writes this from site/games.json -->
<table>
<tr>
<td width="50%" valign="top"><a href="https://github.com/gabrielecirulli/2048"><img src="site/media/2048.webp" alt="2048 changing while it is played" width="100%"></a><br><b><a href="https://github.com/gabrielecirulli/2048">2048</a></b> <sub>MIT, 13.5k stars</sub><br><sub>Plain JavaScript from 2014: old-style scripts, no build.</sub><br><br>“When tiles merge, throw confetti in the colour of the tile” <b>15 s</b><br>“Make it a dark neon theme, tiles glow” <b>28 s</b></td>
<td width="50%" valign="top"><a href="https://github.com/mrdoob/three.js/blob/dev/examples/games_fps.html"><img src="site/media/fps.webp" alt="three.js shooter example changing while it is played" width="100%"></a><br><b><a href="https://github.com/mrdoob/three.js/blob/dev/examples/games_fps.html">three.js shooter example</a></b> <sub>MIT, 123k stars</sub><br><sub>An example of three.js itself: one HTML file with all of the code in it.</sub><br><br>“The balls are glowing lava with dark cracks, and they bounce much higher” <b>16 s</b><br>“Make it night, with purple light and fog” <b>9 s</b></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="https://github.com/pshenok/server-survival"><img src="site/media/survival.webp" alt="Server Survival changing while it is played" width="100%"></a><br><b><a href="https://github.com/pshenok/server-survival">Server Survival</a></b> <sub>MIT, 6.5k stars</sub><br><sub>A tower defense about cloud servers in three.js, 34,000 lines.</sub><br><br>“Requests fly like comets, with a long bright fire tail” <b>45 s</b></td>
<td width="50%" valign="top"><a href="https://github.com/pmndrs/racing-game"><img src="site/media/racing.webp" alt="racing-game changing while it is played" width="100%"></a><br><b><a href="https://github.com/pmndrs/racing-game">racing-game</a></b> <sub>MIT, 2.2k stars</sub><br><sub>React Three Fiber with physics, TypeScript and Vite.</sub><br><br>“The car is hot pink, and the sky is a glowing purple sunset” <b>18 s</b> and one restart</td>
</tr>
</table>
<!-- /games -->

<sub>All of these games are MIT licensed and belong to their authors. Measured with Claude Sonnet on one Windows computer. Shown are wishes that went in while the game ran. Not all did: in the racing game a new car colour needed a restart, a new sky put the car back at the start, and pink clouds came out white. Your agent, your game and the size of the wish decide the time: most of it is the agent thinking.</sub>

## How it works

```mermaid
flowchart LR
  P(["You, playing"]) -- "F1: a wish, with a picture<br>and the game's state" --> W["wingman.js"]
  W -- "note" --> A["Your agent"]
  A -- "edits your files" --> S[("Your source")]
  S -- "only what changed" --> W
  W -- "swapped in while it runs" --> P
```

wingman.js stands between Chrome and your game's dev server. It adds small hooks to your code on its way to the browser, never to your files. When a file changes, it compares the two versions and puts in just the functions, classes, constants and styles that differ. Everything else stays: score, position, enemies, open doors.

If the game fails with a change, the change comes out again, the round goes on, and the agent hears why.

| Key | |
|---|---|
| <kbd>F1</kbd> | Type a wish |
| <kbd>F2</kbd> | Draw on the game: pen, circle, arrow and text |
| <kbd>F3</kbd> | Say it (a recording, or text when you [set up a speech model](https://avivmamon.github.io/wingman.js/docs/#voice)) |
| <kbd>F4</kbd> | Record a few seconds |
| <kbd>F8</kbd> | All tasks, also to take one back |
| <kbd>F9</kbd> | Take a change that needs the game to start again |

### What goes in while the game runs

| Goes in | Needs F9 |
|---|---|
| Functions, methods, prototypes, also those an engine holds | Code that runs once: building a map, loading a model |
| Constants, tables, and what is worked out from them | The page's own HTML |
| Plain values in constructors, also for objects that exist | A value the game itself has changed since |
| Materials and lights, styles | A new or removed React hook in a component |
| React components, with their state (also React Three Fiber) | |
| New functions, classes and imports | |

ES modules, classic scripts and code inside an HTML page all work, as do TypeScript and JSX through your dev server. Wingman says which line needs F9, and tells the agent when a change is in but cannot show yet.

## For agents

Six MCP tools, and three calls for a usual wish:

```
wingman_wait                      → note 3, task 3: "enemies die with a big red flash" + picture + state
  … edit the files …
wingman_task   { task: 3, … }     → the player sees that you work on it
wingman_update { tasks: [3] }     → update taken: tasks 3, hot
```

The note comes whole, with its pictures. The update answers what came of it, in words that say what to do next. [The skill](skills/wingman/SKILL.md) has the loop, and [llms.txt](https://avivmamon.github.io/wingman.js/llms.txt) has everything. The [web page](https://avivmamon.github.io/wingman.js) has WebMCP tools for the setup steps and the documentation.

## A game can say more

Nothing is needed, but a game that wants to can add to each note and keep its state over F9:

```js
window.wingmanGame = {
  state: () => ({ lap: 2, speed: 71 }),   // goes into every note
  save:  () => ({ lap: 2 }),              // kept over F9 ...
  load:  data => { /* … */ },             // ... and given back
};
```

`"hook"` in `wingman.json` names a script of yours that is loaded before the game's own, for when this has no place in the game itself. All it can say stands at the top of [page/inside.js](page/inside.js).

### A game with a server of its own

For most games there is nothing to set up. A bigger one can bring a plug-in: `"plugin": "wingman-plugin.mjs"` in `wingman.json`, a module in the game's folder.

```js
export default ({ root, emit }) => ({
  games: () => [{ name: 'race', path: '/race/' }, { name: 'arena', path: '/arena/' }],
  start: () => startServer(),                       // { port, stop() } on this computer
  change: () => serverChanged() && { server: () => buildAndStart() },
  join: ({ server }) => ({ port: server.port }),    // the page goes over to the new server and stays as it is
});
```

With it Wingman lists several games, builds and starts a new game server beside the old one, and moves the player over, either under the same page or with a page that loads behind the game. It can also have another computer of yours write down what is said. Everything a plug-in may have is described at the top of [src/plugin.js](src/plugin.js).

`wingman helpers bays 3` gives several agents a git worktree each; `take 2` brings in what one of them has committed, and refuses what does not parse or conflicts.

## Safe by design, and only for development

- It listens on `127.0.0.1` only, and takes only a game on the same computer.
- It sends nothing to us. There is no account and no statistics. Your agent sees the notes, under your own plan with its maker.
- Notes and pictures go to `.wingman-<folder>` beside your game, never into it.
- It puts new code into a running page. That is its job, so **never put it on a server or behind a tunnel**. More in [SECURITY.md](SECURITY.md).

## Where it stops

- JavaScript and TypeScript games in the browser. No Unity, Unreal, Godot or WebAssembly.
- What was built once keeps its old look until it is built again.
- Only the page changes. A game server is not touched, unless a plug-in of yours does it.
- Version 0.1. Played on Windows with Chrome so far. On Mac and Linux the tests pass; nobody has played there yet.

## Contributing

A game that does not work yet is the best thing you can bring. See [CONTRIBUTING.md](CONTRIBUTING.md), and [AGENTS.md](AGENTS.md) for where things are.

## Licence

[Apache-2.0](LICENSE). Use it, change it, sell it. Whoever passes it on keeps the licence, the copyright notice and the [NOTICE](NOTICE). Games you make with it owe nothing. If it helped, a line such as "Made with [wingman.js](https://avivmamon.github.io/wingman.js)" makes us happy.
