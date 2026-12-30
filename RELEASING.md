# Releasing

Each step makes something public, so each one is for the owner to start.

1. **GitHub**: push `main` to `avivmamon/wingman.js`. The tests run by themselves on Windows, Mac and Linux, and the web page is built and put online (`.github/workflows/`). Commit with a GitHub `noreply` address, never a private one.
2. **npm**, not done yet: take `"private": true` out of `package.json`, look at `npm pack --dry-run`, then `npm publish`. npm shows the e-mail address of the account that publishes: use one that may be seen. Only then may `github:avivmamon/wingman.js` in the commands become `wingman.js`: before that the name on npm could belong to anybody.
3. **MCP Registry**: `server.json` is ready for `mcp-publisher publish`, after npm.

The page lies under `/wingman.js/`. Agents that look for `robots.txt`, `llms.txt` and `.well-known` at the root of a host do not find them there; that needs a domain of its own.

Before each release: `npm test`, raise the version in `package.json`, `server.json` and `.claude-plugin/plugin.json`, and write it into `CHANGELOG.md`.
