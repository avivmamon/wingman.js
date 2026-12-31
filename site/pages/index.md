# wingman.js: vibe code your browser game while you play it

wingman.js is a development tool for browser games. It sits between your game and your coding agent: you play and say what should be different, the agent edits your code, and the round goes on with the change in it. You do not leave the game to develop it. Free and open source, Apache-2.0.

```
npx --allow-git=root github:avivmamon/wingman.js setup
```

Run it in your game's folder, then tell your agent: start wingman. It works with Claude Code, Cursor, VS Code, Codex and Gemini CLI, and with any agent that speaks MCP.

## When to use it

Use it for a browser game in JavaScript or TypeScript that runs from a folder on your computer: three.js, Phaser, canvas or plain HTML. Do not use it for Unity, Unreal, Godot or WebAssembly games, nor on a server that others can reach.

## What happens when you press F1

1. You say it in the game: typed, drawn on the picture, spoken or recorded.
2. Your agent gets your words, the picture, what the game was doing, the last keys and errors.
3. It edits your own files. No account, no key, no server of ours.
4. The change goes into the running game. Functions, classes, constants and styles are swapped where they live, and score, position and enemies stay.
5. If the game breaks, the change comes out again by itself and the agent hears why.

## Tried on games other people wrote

No plugin, no config and no change to the game's code. An agent that had never seen the game answered each wish. The seconds run from sending the wish to the change being in the game.

{{GAMES}}
