# Documentation

wingman.js is a development tool. Here is how to add it to a browser game, what goes in while the game runs, and what does not.

## Install

You need [Node](https://nodejs.org) 22 or newer, Chrome, and a browser game in a folder on your computer. In that folder:

```
npx --allow-git=root github:avivmamon/wingman.js setup claude
```

Put `cursor`, `vscode`, `codex` or `gemini` in place of `claude`. Without a name it takes the agent it finds. It adds one entry to that agent's MCP settings for this folder and copies the skill beside it. Nothing else is changed.

Then start your agent in the folder, allow the server, and say **start wingman**. It gives you an address. Open it in Chrome and play.

## Playing

| Key | What it does |
|---|---|
| F1 | Type a wish |
| F2 | Draw on the game: pen, circle, arrow and text, in three colours |
| F3 | Say it |
| F4 | Record a few seconds |
| F8 | The list of tasks, also to take one back |
| F9 | Take an update that needs the game to start again |

The game stands still while you write or draw. Your agent gets the picture twice, with your drawing and without it. A change goes in by itself as soon as it is ready.

## How it finds your game

In this order:

1. The address you give it: `npx --allow-git=root github:avivmamon/wingman.js http://127.0.0.1:5173/`
2. A `wingman.json` in the folder
3. The `dev` script in `package.json`, which it starts, and whose address it reads
4. A plain `index.html`, which it serves itself

`wingman.json` is optional:

```
{ "url": "http://127.0.0.1:5173/", "start": "npm run dev", "hook": "wingman-hook.js", "name": "My game" }
```

`start` is run in a shell, so read it before you start Wingman in somebody else's folder.

## What goes in while the game runs

- Functions, methods, arrow functions and prototypes, also those that an engine took hold of at the start
- Constants, tables and settings, and what is worked out from them
- Plain values that a constructor sets, also in objects that exist already
- Materials and lights that are made once: they get what is different and keep the rest
- React components, also those of React Three Fiber: they are drawn again and keep their state. A component with a new or a removed hook needs the game to start again. A component that makes other components each time it draws loses what those held, as with any React update
- New functions, classes, constants and imports
- Styles, in files and in the page
- Modules, classic scripts and scripts written in the page. TypeScript and JSX through your dev server

## What needs the game to start again

- Code that runs once when the page loads, such as building a map or loading a model
- A change to the page's own HTML
- A value the game has changed by itself since it began

Wingman says which line it is, and the player presses F9 when it suits them. A game can keep its state over that with `save` and `load`, below.

## What a game can tell by itself

Nothing is needed. More goes into each note when the game, or a hook file named in `wingman.json`, says it:

```
window.wingmanGame = {
  state: () => ({ lap: 2, speed: 71 }),   // goes into every note
  ready: () => true,                      // the game can be played now
  save: () => ({ lap: 2 }),               // kept over F9
  load: data => { },                      // and given back
};
```

## Commands

```
npx --allow-git=root github:avivmamon/wingman.js                      start it by hand
npx --allow-git=root github:avivmamon/wingman.js setup [agent]        tell your agent about it
npx --allow-git=root github:avivmamon/wingman.js listen               what happens: notes, answers, updates
npx --allow-git=root github:avivmamon/wingman.js task add "text"      a task on the player's list
npx --allow-git=root github:avivmamon/wingman.js ready 4              the change is saved: put it into the running game
npx --allow-git=root github:avivmamon/wingman.js restart 4            the same, but the game has to start again for it
npx --allow-git=root github:avivmamon/wingman.js look                 what the player sees now
npx --allow-git=root github:avivmamon/wingman.js stop
```

## Settings

- `WINGMAN_PORT`: the port to use. Without it, the first free one from 8830
- `WINGMAN_DATA`: where notes and pictures go. Without it, `.wingman-<folder>` beside your game's folder, never in it
- `WINGMAN_EARS`: the folder with the speech model, or `off`

## Voice

A voice note stays a recording until you set up a speech model. In `.wingman-<folder>`, put `python/`, a virtual environment with what `src/hear.py` imports, and `models/turbo/`, the model. Nothing is fetched for you, and the recording stays on your computer.

## Safety

It is for development on one computer. It listens on 127.0.0.1, takes only a game on the same computer and refuses other host names. It runs new code in the page by design, so never put it on a server or behind a tunnel.

## Limits

- Browser games in JavaScript or TypeScript only. No WebAssembly, no workers
- What was built once keeps its old look until it is built again
- Only the page changes. A game server is not touched
- Played on Windows with Chrome so far. On Mac and Linux the tests pass; nobody has played there yet
