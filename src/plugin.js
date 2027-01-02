// A game with more than a dev server: several pages, a server of its own that is built, helpers, another computer that hears.
// "plugin" in wingman.json names a module in the game's folder. Its default export gets { root, data, oneLine, emit } and gives back
// an object, or a promise of one. Everything in it may be left out, and then Wingman does it as ever:
//
//   games()             [{ name, path }]: the pages that can be played. More than one: Wingman's first page lists them
//   start()             the game's server, a { port, host, stop() } on this computer. Wingman asks for `port` anew each time, so it may change
//   stop()              Wingman ends
//   read(urls)          a Map: address -> text, as the new version has it. What is missing in it counts as unchanged. Without this
//                       Wingman asks the server, which has to have the saved files then
//   serve(path, text)   the last word on a script before it gets its hooks and goes to the page. Its lines have to stay where they
//                       are; what is compared for an update is the text without it
//   change({ game })    called for each update, before anything else: { nothing, refuse, reload, server, sent }
//       nothing: true   none of it matters to the game
//       refuse: 'why'   it cannot go into this game: its tasks are not done, and say so. What is compared next time still has it
//       reload: 'why'   the page has to be loaded anew, whatever can be changed while it runs
//       server()        builds and starts a new server beside the old one, and gives it back. The page goes over to it: through `join` of
//                       the page (see inside.js) where there is one, else by being loaded anew. The old one is stopped then
//       sent            a promise: the files are where the server gives them out. A page is loaded only after that
//   join({ server, game, url })   what the page is told to go over to a new server, which it reaches under its own address from then on;
//                       null: it has to be loaded anew
//   url({ server, game, url })    the address to load, when that is not the game's own; `url`: where the player is now
//   redirect(url)       another address in place of this one, or nothing
//   taken(ok)           the update is in, or it is not
//   carries: true       the page brings the player over (`save` and `load` in inside.js): then an update that needs a new page loads
//                       behind the game and goes in by itself
//   ears                who writes down what is said, see ears.js
//   helpers             { refuse({ path, size }), check(files, root) }: a reason not to take it from a helper, see helpers.js
import { existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DATA, ROOT, oneLine, readOwn } from './board.js';

export const about = () => readOwn(join(ROOT, 'wingman.json'), {});

/** The game's plug-in; {} when it has none. Only a file in the game's own folder. */
export async function loadPlugin(emit = () => {}) {
  const name = about().plugin;
  if (!name) return {};
  const file = resolve(ROOT, String(name));
  if (!file.startsWith(ROOT + sep) || !existsSync(file)) throw new Error(`The plug-in "${name}" of wingman.json is not in ${ROOT}`);
  const { default: make } = await import(pathToFileURL(file));
  if (typeof make !== 'function') throw new Error(`${file} has to export a function as its default`);
  return await make({ root: ROOT, data: DATA, oneLine, emit }) ?? {};
}
