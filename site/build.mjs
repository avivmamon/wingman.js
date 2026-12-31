// node site/build.mjs [base address]: makes the web page in site/out, with everything an agent looks for. No packages needed.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const HERE = import.meta.dirname, ROOT = join(HERE, '..'), OUT = join(HERE, 'out');
const BASE = (process.argv[2] ?? 'https://avivmamon.github.io/wingman.js').replace(/\/$/, ''), REPO = 'https://github.com/avivmamon/wingman.js', UNDER = new URL(BASE).pathname.replace(/\/$/, ''); // UNDER: the page's folder on its host
const { version, description } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')), today = new Date().toLocaleDateString('sv');
const read = f => readFileSync(join(HERE, f), 'utf8').replaceAll('\r\n', '\n'), esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
rmSync(OUT, { recursive: true, force: true });
const put = (f, t) => { mkdirSync(dirname(join(OUT, f)), { recursive: true }); writeFileSync(join(OUT, f), t) };

/** Only the Markdown that our own pages use. */
function html(md) {
  const line = t => esc(t).split(/(`[^`]+`)/).map(p => p[0] === '`' ? `<code>${p.slice(1, -1)}</code>` : p.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')).join('');
  const id = t => t.toLowerCase().replace(/[^\w ]/g, '').trim().replace(/ +/g, '-');
  return md.split(/\n{2,}(?=(?:[^`]|`(?!``)|```[^]*?```)*$)/).map(b => {
    b = b.trim();
    if (!b) return '';
    if (b.startsWith('```')) return `<pre tabindex="0"><code>${esc(b.replace(/^```.*\n|\n?```$/g, ''))}</code></pre>`;
    const h = /^(#+) (.*)$/.exec(b);
    if (h) return `<h${h[1].length} id="${id(h[2])}">${line(h[2])}</h${h[1].length}>`;
    if (b.startsWith('|')) { const rows = b.split('\n').map(r => r.split('|').slice(1, -1).map(c => line(c.trim()))); return `<div class="wide" tabindex="0"><table><thead><tr>${rows[0].map(c => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${rows.slice(2).map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` }
    if (/^(- |\d+\. )/.test(b)) { const l = b[0] === '-' ? 'ul' : 'ol'; return `<${l}>${b.split(/\n(?=- |\d+\. )/).map(i => `<li>${line(i.replace(/^(- |\d+\. )/, '').replace(/\n\s*/g, ' '))}</li>`).join('')}</${l}>` }
    return `<p>${line(b.replace(/\n/g, ' '))}</p>`;
  }).join('\n');
}

const APP = { '@context': 'https://schema.org', '@graph': [
  { '@type': 'SoftwareApplication', '@id': `${BASE}/#app`, name: 'wingman.js', description, url: `${BASE}/`, applicationCategory: 'DeveloperApplication', operatingSystem: 'Windows, macOS, Linux', softwareVersion: version, license: 'https://www.apache.org/licenses/LICENSE-2.0', isAccessibleForFree: true, image: `${BASE}/media/og.jpg`, softwareHelp: `${BASE}/docs/`, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD', url: `${BASE}/pricing/` }, sameAs: [REPO], publisher: { '@id': `${BASE}/#org` } },
  { '@type': 'Organization', '@id': `${BASE}/#org`, name: 'wingman.js', url: `${BASE}/`, logo: `${BASE}/icon.svg`, sameAs: [REPO] },
  { '@type': 'WebSite', '@id': `${BASE}/#site`, name: 'wingman.js', url: `${BASE}/`, publisher: { '@id': `${BASE}/#org` } }] };
const NAV = [['try/', 'Try it'], ['#setup', 'Set up'], ['docs/', 'Docs'], ['agents/', 'For agents'], [REPO, 'GitHub']];
function page(path, title, about, body, { json, scripts = '' } = {}) {
  const up = '../'.repeat(path.split('/').length - 1) || './', url = `${BASE}/${path}`, link = h => /^http/.test(h) ? h : up + h;
  put(`${path}index.html`, `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(about)}">
<link rel="canonical" href="${url}">
<link rel="icon" href="${up}icon.svg" type="image/svg+xml">
<link rel="alternate" type="text/markdown" href="${url}index.md" title="This page as Markdown">
<link rel="ard" href="${BASE}/.well-known/ard.json">
<link rel="stylesheet" href="${up}site.css">
<meta property="og:type" content="website"><meta property="og:site_name" content="wingman.js"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(about)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${BASE}/media/og.jpg"><meta property="og:image:alt" content="A game changing while it is played">
<meta name="twitter:card" content="summary_large_image">
${json ? `<script type="application/ld+json">${JSON.stringify(json)}</script>` : ''}
</head>
<body>
<header><a href="${up}">wingman.js</a>${NAV.map(([h, t]) => `<a href="${link(h)}">${t}</a>`).join('')}</header>
${body}
<footer><a href="${up}docs/">Documentation</a><a href="${up}agents/">For agents</a><a href="${up}pricing/">Pricing</a><a href="${up}about/">About</a><a href="${up}privacy/">Privacy</a><a href="${up}contact/">Contact</a><a href="${up}llms.txt">llms.txt</a><a href="${REPO}">GitHub</a>
<p>wingman.js ${version}, Apache License 2.0. The games shown belong to their authors.</p></footer>
${scripts}
</body>
</html>
`);
}

// ---- the first page ----
const games = JSON.parse(read('games.json')), there = f => existsSync(join(HERE, 'media', f));
const cards = games.map(g => `<article>${there(`${g.id}.mp4`) ? `<video muted loop playsinline controls data-start="Watch ${g.wishes.length > 1 ? `${g.wishes.length} wishes` : 'the wish'} go in" preload="none" data-poster="media/${g.id}.jpg" width="1120" height="560" aria-label="${esc(g.name)} changing while it is played"><source src="media/${g.id}.mp4" type="video/mp4"></video>` : ''}
<h3><a href="${g.url}">${esc(g.name)}</a></h3><p>${esc(g.what)}</p><ul>${g.wishes.map(([w, s, how]) => `<li><span>${esc(w)}${how ? ` <small>(${esc(how)})</small>` : ''}</span><b>${s} s</b></li>`).join('')}</ul></article>`).join('\n');
const first = read('src/index.html').replace('{{GAMES}}', () => cards).replace('{{FILMNOTE}}', () => esc(read('film.txt').trim()));
// a film without JavaScript: with its picture and the bar of the browser
const plain = first.replace(/<video [^>]*data-poster=[^>]*>.*?<\/video>/gs, v => `${v}<noscript>${v.replace(/ (id|data-start|data-loop|preload|loop)(="[^"]*")?(?=[ >])/g, '').replace('data-poster', 'preload="none" poster').replace('<video', '<video class="plain"')}</noscript>`);
page('', 'wingman.js: vibe code your browser game while you play it', description, plain, { json: APP, scripts: '<script type="module" src="app/page.js"></script><script type="module" src="app/webmcp.js"></script>' });

// ---- the page to try it: the interface and the engine of the package, with a script in place of the server and the agent ----
{
  const own = f => readFileSync(join(ROOT, f), 'utf8').replaceAll('\r\n', '\n'), swap = (t, ...pairs) => pairs.reduce((t, [a, b]) => { if (t.split(a).length !== 2) throw new Error(`the page to try it: not there once: ${a}`); return t.replace(a, () => b) }, t);
  const at = `${UNDER}/try/`;
  // on a web site all of it has one address; on your computer the interface and the game have different ones, for safety
  put('try/ui/wingman.js', swap(own('page/wingman.js'), ['=> [`http://127.0.0.1:${port}`, `http://localhost:${port}`]', '=> [location.origin]']));
  put('try/ui/inside.js', swap(own('page/inside.js'), ['`http://wingman.localhost:${location.port}`', 'location.origin'], ["location.ancestorOrigins?.[0] !== WINGMAN", '!window.parent.wingmanTry']));
  for (const f of ['wingman.css', 'draw.js', 'runtime.js']) put(`try/ui/${f}`, own(`page/${f}`));
  put('try/ui/hot.js', swap(own('src/hot.js'), ["from 'acorn'", "from './acorn.js'"]));
  put('try/ui/acorn.js', own('node_modules/acorn/dist/acorn.mjs'));
  put('try/ui/record.js', read('try/record.js'));
  for (const f of ['agent.js', 'game.js', 'page.js', 'game.html']) put(`try/${f}`, read(`try/${f}`));
  let session = swap(own('page/wingman.html'), ['{{SECRET}}', 'none'], ['{{GAME}}', 'Comet Run'], ['{{PORT}}', '0'], ['{{PATH}}', `${at}game.html`], ['<title>', '<meta name="robots" content="noindex">\n<title>'], ['/wingman/page/wingman.css', 'ui/wingman.css'], ['<script type="module" src="/wingman/page/wingman.js"></script>', '<script src="agent.js"></script>\n<script type="module" src="ui/wingman.js"></script>']);
  put('try/session.html', session);
  const about = 'Try wingman.js in your browser: a small game with the real interface over it. Type or draw a wish and see it go into the running game. The agent is played by a script.';
  page('try/', 'Try it in your browser | wingman.js', about, read('try/page.html'), { scripts: '<script type="module" src="../app/page.js"></script><script type="module" src="page.js"></script>' });
  put('try/index.md', `# Try it in your browser\n\n${about}\n\nThe page is for people: it is a game that is played with the mouse and the keys. The interface and the engine are those of the package. The agent on it has no AI and knows a list of wishes.\n`);
}

// ---- the pages that are Markdown ----
const mdOf = f => read(`pages/${f}.md`).replaceAll('{{REPO}}', REPO).replaceAll('{{BASE}}', BASE).replaceAll('{{VERSION}}', version).replaceAll('{{GAMES}}', `| Game | Wish | In the game after |\n|---|---|---|\n${games.flatMap(g => g.wishes.map(([w, s, how]) => `| [${g.name}](${g.url}) | ${w} | ${s} s${how ? ` ${how}` : ''} |`)).join('\n')}`);
const PAGES = { docs: 'Documentation', agents: 'For agents', pricing: 'Pricing', about: 'About', privacy: 'Privacy', contact: 'Contact' };
const aboutOf = {};
for (const [f, name] of Object.entries(PAGES)) {
  const md = mdOf(f), about = aboutOf[f] = md.split('\n\n')[1].replace(/[`*]|\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\n/g, ' ').slice(0, 300);
  put(`${f}/index.md`, md); put(`${f}.md`, md);
  page(`${f}/`, `${name} | wingman.js`, about, `<main class="page">${html(md)}</main>`);
}
put('index.md', mdOf('index'));
put('404.html', '');
page('404/', 'Page not found | wingman.js', 'This page does not exist.', '<main class="page"><h1>This page does not exist</h1><p>Try the <a href="../">first page</a>, the <a href="../docs/">documentation</a> or <a href="../llms.txt">llms.txt</a>, the list of everything here.</p></main>');
put('404.html', readFileSync(join(OUT, '404/index.html'), 'utf8').replaceAll('../', `${UNDER}/`).replace(/<link rel="(canonical|alternate)"[^>]*>\n/g, '').replace('</title>', '</title>\n<meta name="robots" content="noindex">'));
rmSync(join(OUT, '404'), { recursive: true });

// ---- for agents ----
const skill = readFileSync(join(ROOT, 'skills/wingman/SKILL.md'), 'utf8').replaceAll('\r\n', '\n');
put('llms.txt', `# wingman.js

> ${description}

Use it when somebody has a browser game in JavaScript or TypeScript (three.js, Phaser, canvas, plain HTML) and wants to change it with a coding agent without stopping the game. Do not use it for Unity, Unreal, Godot or WebAssembly games, or on a public server: it is for development on one computer.

Install: \`npx --allow-git=root github:avivmamon/wingman.js setup claude\` (or cursor, vscode, codex, gemini) in the game's folder. Free, Apache-2.0, no account and no key. Needs Node 22 or newer and Chrome.

## Documentation

- [Documentation](${BASE}/docs/index.md): install, commands, settings, what goes in while the game runs, limits
- [For agents](${BASE}/agents/index.md): the MCP tools, the loop, how to read an answer
- [Skill](${BASE}/.well-known/agent-skills/wingman/SKILL.md): the instructions an agent follows during a session
- [Everything in one file](${BASE}/llms-full.txt)

## About

- [First page](${BASE}/index.md): what it is, with measured results
- [Pricing](${BASE}/pricing.md): free
- [Privacy](${BASE}/privacy/index.md): nothing leaves your computer through wingman.js
- [About](${BASE}/about/index.md) and [Contact](${BASE}/contact/index.md)

## Optional

- [Source code](${REPO})
`);
put('llms-full.txt', [mdOf('index'), mdOf('docs'), mdOf('agents'), mdOf('pricing'), mdOf('privacy')].join('\n\n'));
put('.well-known/agent-skills/wingman/SKILL.md', skill);
const skillAbout = /^description: ?(.*)$/m.exec(skill)[1].replace(/^["']|["']$/g, '');
put('.well-known/agent-skills/index.json', JSON.stringify({ $schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json', skills: [{ name: 'wingman', type: 'skill-md', description: skillAbout, url: UNDER + '/.well-known/agent-skills/wingman/SKILL.md', digest: `sha256:${createHash('sha256').update(skill).digest('hex')}` }] }, null, 2));
const host = new URL(BASE).hostname, catalog = { host: { displayName: 'wingman.js', identifier: `did:web:${host}`, documentationUrl: `${BASE}/docs/` }, entries: [
  { identifier: `urn:air:${host}:wingman:skill`, displayName: 'wingman skill', type: 'text/markdown', url: `${BASE}/.well-known/agent-skills/wingman/SKILL.md`, description: skillAbout, tags: ['games', 'vibe-coding', 'live-editing', 'threejs', 'phaser'], representativeQueries: ['change my browser game while I play it', 'live edit a three.js game with a coding agent'], auth: { status: 'none' } },
  { identifier: `urn:air:${host}:wingman:docs`, displayName: 'wingman.js documentation', type: 'text/markdown', url: `${BASE}/llms-full.txt`, description: 'The whole documentation in one file: install, commands, MCP tools, limits.', tags: ['documentation'], auth: { status: 'none' } }] };
put('.well-known/ard.json', JSON.stringify(catalog, null, 2));
put('.well-known/ai-catalog.json', JSON.stringify({ specVersion: '0.9', ...catalog }, null, 2));
const all = ['', 'try/', ...Object.keys(PAGES).map(p => `${p}/`)];
put('robots.txt', `User-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=yes\nAllow: /\n\n${['OAI-SearchBot', 'GPTBot', 'ChatGPT-User', 'Claude-SearchBot', 'ClaudeBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'Google-Extended'].map(b => `User-agent: ${b}`).join('\n')}\nAllow: /\n\nSitemap: ${BASE}/sitemap.xml\nAgentmap: ${BASE}/.well-known/ard.json\n`);
put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${all.map(p => `<url><loc>${BASE}/${p}</loc><lastmod>${today}</lastmod></url>`).join('\n')}\n</urlset>\n`);
put('.nojekyll', '');

// ---- the README, so that its numbers are the same ----
const cell = g => `<td width="50%" valign="top"><a href="${g.url}"><img src="site/media/${g.id}.webp" alt="${esc(g.name)} changing while it is played" width="100%"></a><br><b><a href="${g.url}">${esc(g.name)}</a></b> <sub>${g.licence}, ${g.stars} stars</sub><br><sub>${esc(g.what)}</sub><br><br>${g.wishes.map(([w, s, how]) => `“${esc(w)}” <b>${s} s</b>${how ? ` ${esc(how)}` : ''}`).join('<br>')}</td>`;
const rows = []; for (let i = 0; i < games.length; i += 2) rows.push(`<tr>\n${games.slice(i, i + 2).map(cell).join('\n')}\n</tr>`);
const readme = join(ROOT, 'README.md'), was = readFileSync(readme, 'utf8').replaceAll('\r\n', '\n');
const is = was.replace(/(<!-- games[^>]*-->\n)[^]*?(<!-- \/games -->)/, (m, a, b) => `${a}<table>\n${rows.join('\n')}\n</table>\n${b}`);
if (is !== was) writeFileSync(readme, is);

// ---- files ----
put('site.css', read('src/site.css'));
for (const f of ['page', 'webmcp']) put(`app/${f}.js`, read(`src/${f}.js`));
for (const d of ['fonts', 'media']) if (existsSync(join(HERE, d))) cpSync(join(HERE, d), join(OUT, d), { recursive: true });
cpSync(join(HERE, 'src/icon.svg'), join(OUT, 'icon.svg'));
console.log(`site/out is ready, for ${BASE}, first page ${statSync(join(OUT, 'index.html')).size} bytes`);
