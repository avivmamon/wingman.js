# Changelog

## Not released yet

- Installing from GitHub works again: `acorn` was missing after an install, and npm 12 refused the address without `--allow-git=root`
- The picture for a drawing is never black any more. In a game that leaves out pictures on a fast screen it sometimes was
- Words at the edge of a drawing are no longer cut off, and a long line gets smaller
- A second finger or the palm of the hand no longer spoils a line while drawing
- Drawing with the arrow keys goes on where it was after a text
- The page is new and has the drawing mode to try on a live game
- A plug-in for games with more than a dev server: several pages, a server that is built and changed while you play, another computer that writes down what you say
- A game that brings its player over (`save` and `load`) gets updates that need a new page by themselves, loaded behind the game
- `wingman helpers`: several agents at once, each in a git worktree of its own
- A style sheet written in a script changes on the page at once
- The agent is told when something that changed ran only while the page loaded

## 0.1.0

The first version.

- Text, drawing, voice and video notes from inside the running game
- Changes to functions, classes, prototypes, constants, tables, materials, lights and styles go in while the game runs
- React components that changed are drawn again with their state, also in React Three Fiber
- Works with modules, classic scripts and scripts written in the page, with a dev server or without
- MCP server with six tools, a skill, a Claude Code plugin, and `setup` for Claude Code, Cursor, VS Code, Codex and Gemini CLI
