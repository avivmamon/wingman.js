// WebMCP: what an agent in the browser can do on this page. Chrome has it on document.modelContext (a trial since Chrome 149);
// the newest draft calls it window.toolManager. Without either nothing happens.
const api = document.modelContext, draft = window.toolManager;
if (api?.registerTool || draft?.registerTool) {
  const { WISHES, back, code, edited, note, put, state } = await import('./live.js');
  const docs = async () => (await fetch(new URL('../llms-full.txt', import.meta.url))).text();
  const tools = [
    { name: 'get_setup_steps', title: 'How to set up wingman.js', read: true, description: 'Gives the exact commands to add wingman.js to a browser game for one coding agent, so that the agent can change the game while somebody plays it.',
      properties: { agent: { type: 'string', enum: ['claude', 'cursor', 'vscode', 'codex', 'gemini', 'other'], description: 'The coding agent the person uses.' } }, required: ['agent'],
      run: ({ agent }) => ({ needs: 'Node 22 or newer, Chrome, and a browser game in a folder on this computer', steps: agent === 'other' ? ["Add an MCP server over stdio, started in the game's folder: npx -y github:avivmamon/wingman.js mcp", 'Say to the agent: start wingman'] : [`In the game's folder run: npx github:avivmamon/wingman.js setup ${agent}`, 'Start the agent in that folder and allow the "wingman" server', 'Say to the agent: start wingman', 'Open the address it gives in Chrome, play, and press F1 for a wish'] }) },
    { name: 'search_docs', title: 'Search the documentation', read: true, description: 'Searches the documentation of wingman.js and gives the sections that fit best: commands, limits, safety, how a change goes in.',
      properties: { query: { type: 'string', description: 'A few words, such as "phaser constructor" or "is it safe".' } }, required: ['query'],
      run: async ({ query }) => { const words = String(query).toLowerCase().split(/\W+/).filter(w => w.length > 2); return { sections: (await docs()).split(/\n(?=## )/).map(s => ({ s, n: words.reduce((n, w) => n + s.toLowerCase().split(w).length - 1, 0) })).filter(x => x.n).sort((a, b) => b.n - a.n).slice(0, 3).map(x => x.s.slice(0, 2500)) } } },
    { name: 'get_game_state', title: 'State of the game on this page', read: true, description: 'Gives the score, the balls and the bricks of the small brick game that runs on this page, and how many changes are in it.', properties: {}, run: () => state() },
    { name: 'read_game_code', title: 'Read the code of the game', read: true, description: 'Gives the JavaScript of the brick game as it runs now. Read it before change_game_code.', properties: {}, run: () => ({ code: code() }) },
    { name: 'change_game_code', title: 'Change the running game', read: false, description: 'Replaces one piece of the brick game\'s code while the game runs, without starting it again: a try of what wingman.js does. It changes only this page in this browser.',
      properties: { find: { type: 'string', description: 'The exact piece of code to replace. It has to be there once.' }, replace: { type: 'string', description: 'The code that comes in its place.' } }, required: ['find', 'replace'],
      run: async ({ find, replace }) => { const e = edited(String(find), String(replace)); return e.error ? { ok: false, message: e.error } : put(e.text, 'A change by your agent') } },
    { name: 'read_player_note', title: 'Read what the player drew', read: true, description: 'Gives the last wish the person drew and wrote on the brick game: their words, each mark with its place in a picture of 640 x 400, and the state of the game. Answer it with change_game_code.', properties: {}, run: () => note() },
    { name: 'undo_game_change', title: 'Take back the last change', read: false, description: 'Takes the last change of the brick game\'s code out again while the game runs.', properties: {}, run: () => back() },
  ];
  for (const { name, title, read, description, properties, required, run } of tools) {
    const inputSchema = { type: 'object', properties, ...required && { required }, additionalProperties: false };
    const execute = async input => { try { return await run(input ?? {}) } catch (e) { return { ok: false, message: e.message } } };
    if (api?.registerTool) await api.registerTool({ name, title, description, inputSchema, annotations: { readOnlyHint: read }, execute });
    else await draft.registerTool({ name, naturalLanguageProperties: { title, description, inputSchema, outputSchema: { type: 'object' }, annotations: { effectHint: read ? 'none' : 'modifies' } }, execute });
  }
  window.wishes = WISHES.map(w => w.text);
}
