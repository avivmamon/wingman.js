// node site/check.mjs: looks at site/out the way an agent does: does everything it is told about exist, and is it readable without JavaScript?
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const OUT = join(import.meta.dirname, 'out'), read = f => readFileSync(join(OUT, f), 'utf8'), bad = [];
const ok = (yes, what) => { if (!yes) bad.push(what) };
const BASE = /<link rel="canonical" href="([^"]+?)\/"/.exec(read('index.html'))[1];
const UNDER = new URL(BASE).pathname.replace(/\/$/, ''), under = p => p.startsWith(UNDER + '/') ? p.slice(UNDER.length) : `/not-ours${p}`; // the page may lie in a folder of its host
const there = path => { const f = join(OUT, decodeURIComponent(path.split(/[?#]/)[0])); return existsSync(f) && (statSync(f).isFile() || existsSync(join(f, 'index.html'))) };
const plain = h => h.replace(/<(script|style)[^]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const local = (from, href) => href.startsWith(BASE) ? href.slice(BASE.length) || '/' : /^(https?:|mailto:|data:)/.test(href) ? null : under(new URL(href, `http://x${UNDER}/${from}`).pathname);

const pages = readdirSync(OUT, { recursive: true }).map(f => f.replaceAll('\\', '/')).filter(f => f.endsWith('.html') && !/^try\/(session|game)\.html$/.test(f)); // those two are shown inside of another
for (const f of pages) {
  const h = read(f);
  for (const [, href] of h.matchAll(/(?:href|src|poster)="([^"]+)"/g)) { const p = local(f, href); if (p) ok(there(p), `${f}: ${href} does not exist`) }
  for (const [, id] of h.matchAll(/href="#([^"]+)"/g)) ok(h.includes(`id="${id}"`), `${f}: no #${id}`);
  ok(/<html lang="en">/.test(h) && /<main/.test(h) && (h.match(/<h1/g) ?? []).length === 1, `${f}: lang, main or one h1`);
  ok(plain(h).length > (f === '404.html' ? 100 : 500), `${f}: too little text without JavaScript`);
  if (f !== '404.html') { for (const m of ['rel="canonical"', 'og:image', 'og:type', 'name="description"', 'type="text/markdown"']) ok(h.includes(m), `${f}: no ${m}`); ok(/content="[^"]{50,320}"/.test(/<meta name="description"[^>]*>/.exec(h)[0]), `${f}: the description's length`) }
}
for (const f of ['llms.txt', 'llms-full.txt', 'index.md', 'docs.md', 'pricing.md', 'robots.txt', 'sitemap.xml']) ok(existsSync(join(OUT, f)), `${f} is missing`);
const llms = read('llms.txt');
ok(llms.startsWith('# ') && llms.length < 30000 && /use it when/i.test(llms), 'llms.txt: heading, length, when to use it');
for (const f of ['llms.txt', 'llms-full.txt', ...readdirSync(OUT, { recursive: true }).map(String).filter(f => f.endsWith('.md')).map(f => f.replaceAll('\\', '/'))])
  for (const [, href] of read(f).matchAll(/\]\(([^)\s]+)\)/g)) { const p = local(f, href); if (p) ok(there(p), `${f}: ${href} does not exist`) }
for (const [, u] of read('sitemap.xml').matchAll(/<loc>([^<]+)/g)) ok(there(u.slice(BASE.length)), `sitemap: ${u}`);
const skills = JSON.parse(read('.well-known/agent-skills/index.json')).skills;
for (const s of skills) ok(s.digest === `sha256:${createHash('sha256').update(read(under(s.url))).digest('hex')}` && s.name && s.description, `skill ${s.name}: digest`);
for (const c of ['ard', 'ai-catalog']) for (const e of JSON.parse(read(`.well-known/${c}.json`)).entries) ok(/^urn:air:[^:]+:/.test(e.identifier) && e.type && there(e.url.slice(BASE.length)), `${c}: ${e.identifier}`);
const ld = JSON.parse(/<script type="application\/ld\+json">([^]*?)<\/script>/.exec(read('index.html'))[1])['@graph'];
ok(ld.some(x => x['@type'] === 'SoftwareApplication' && x.offers.price === '0' && x.sameAs.length), 'JSON-LD');
console.log(bad.length ? bad.join('\n') : `all fine: ${pages.length} pages`);
process.exitCode = bad.length ? 1 : 0;
