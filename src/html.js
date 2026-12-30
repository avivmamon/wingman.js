// A page may have its scripts and styles written in itself. Its scripts are given out as files, so that they get their hooks.
const PART = /<!--[^]*?-->|<(script|style)\b([^>]*)>([^]*?)<\/\1\s*>/gi;
const attr = (attrs, name) => new RegExp(`(?:^|\\s)${name}\\s*(?:=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+)))?(?=\\s|$)`, 'i').exec(attrs)?.slice(1).find(v => v !== undefined);
const runs = (attrs, code) => !/(?:^|\s)src\s*=/i.test(attrs) && /^(|module|(text|application)\/javascript)$/i.test(attr(attrs, 'type') ?? '') && code.trim().length > 40
  && !/document\.(write|currentScript)|\/@react-refresh|\/@vite\//.test(code);

/** { scripts: [{ code, classic }], styles: [text], rest: the page without them }; `put(kind, i, attrs, code)` gives what stands in a part's place. */
export function split(html, put = () => null) {
  const scripts = [], styles = [];
  const out = html.replace(PART, (whole, kind, attrs, code) => {
    if (!kind) return whole;
    if (kind.toLowerCase() === 'style') { styles.push(code); return put('style', styles.length - 1, attrs, code) ?? whole }
    if (!runs(attrs, code)) return whole;
    scripts.push({ code, classic: !/^module$/i.test(attr(attrs, 'type') ?? '') });
    return put('script', scripts.length - 1, attrs, code) ?? whole;
  });
  return { scripts, styles, out };
}
/** Vite writes the time of the last change behind the addresses of what it gives out. That is no change, and would load a module twice. */
export const timeless = text => text.replace(/([?&])t=\d{13}(&|(?=["'`\s>]))/g, (_, first, more) => more ? first : '');
/** Only what is neither script nor style: when that changes, the page has to be loaded anew. */
export const bare = html => split(html, kind => `<${kind}>`).out;

const NAME = /\/wingman-inline-(\d+)\.js\?of=([^&]+)$/;
/** The address of a page's own script: beside the page, so that what it imports is found from there. */
export const inlineUrl = (page, i) => `${page.replace(/[?#].*/, '').replace(/[^/]*$/, '')}wingman-inline-${i}.js?of=${encodeURIComponent(page)}`;
export function inlineOf(url) {
  const m = NAME.exec(url);
  try { const page = m && decodeURIComponent(m[2]); return page?.startsWith('/') && !page.startsWith('//') ? { page, i: Number(m[1]) } : null } catch { return null }
}
export function outside(html, page) {
  return split(html, (kind, i, attrs) => {
    if (kind === 'style') return null;
    return `<script${attrs.replace(/\s(defer|async)(?=\s|$)/gi, '')} src="${inlineUrl(page, i)}"></script>`;
  }).out.replace(/<!--[^]*?-->|<style\b/gi, (() => { let n = 0; return m => m.startsWith('<!') ? m : `${m} data-wingman="#style${n++}"` })());
}
