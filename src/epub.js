// EPUB books for the reader: the chapter list from the package file, the table of contents, and each
// chapter turned into plain, safe HTML. Only a short list of tags survives (paragraphs, headings,
// lists, emphasis, tables, images, links) and almost no attributes, so nothing in a book can run
// code, load things from elsewhere or restyle the app. Pictures are served from the book itself.

import { posix } from 'node:path';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…', copy: '©', reg: '®', trade: '™', shy: '\u00ad', thinsp: '\u2009', ensp: '\u2002', emsp: '\u2003', bull: '•', middot: '·', deg: '°', eacute: 'é', egrave: 'è', aacute: 'á', agrave: 'à', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä', szlig: 'ß', times: '×', laquo: '«', raquo: '»', sect: '§', para: '¶', dagger: '†' };
export const decode = (t) => String(t).replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e) => {
  if (e[0] === '#') {
    const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
  }
  return ENT[e.toLowerCase()] ?? m;
});
export const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const attr = (attrs, name) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs);
  return m ? decode(m[2] ?? m[3] ?? m[4] ?? '') : null;
};
const textOf = (html) => decode(String(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Where a link in `from` points, as a path inside the book (or null if it leaves the book). */
export function resolve(from, href) {
  if (!href || /^[a-z][\w+.-]*:/i.test(href) || href.startsWith('//')) return null;
  let path;
  try { path = decodeURIComponent(href.split('#')[0]); } catch { path = href.split('#')[0]; }
  const out = posix.normalize(posix.join(posix.dirname(from), path)).replace(/^(\.\.\/)+/, '').replace(/^\.?\//, '');
  return out === '.' ? '' : out;
}

/** The package: title, the chapters in reading order, and the table of contents. */
export function parseBook(zip) {
  const container = zip.get('META-INF/container.xml');
  if (!container) throw new Error('That EPUB has no container.xml');
  const opfPath = attr((/<rootfile\b([^>]*)>/i.exec(container.toString('utf8')) || [])[1] || '', 'full-path');
  const opfBuf = opfPath && zip.get(opfPath);
  if (!opfBuf) throw new Error('That EPUB has no package file');
  const opf = opfBuf.toString('utf8');
  const items = new Map();
  for (const [, a] of opf.matchAll(/<(?:opf:)?item\b([^>]*)>/gi)) {
    const id = attr(a, 'id');
    const href = attr(a, 'href');
    if (id && href) items.set(id, { href: resolve(opfPath, href), type: (attr(a, 'media-type') || '').toLowerCase(), props: attr(a, 'properties') || '' });
  }
  const spine = [];
  for (const [, a] of opf.matchAll(/<(?:opf:)?itemref\b([^>]*)>/gi)) {
    const it = items.get(attr(a, 'idref'));
    if (it && /html|xml/.test(it.type) && zip.entries.has(it.href)) spine.push(it.href);
  }
  if (!spine.length) throw new Error('That EPUB has no chapters');
  const title = textOf((/<dc:title\b[^>]*>([\s\S]*?)<\/dc:title>/i.exec(opf) || [])[1] || '') || 'Untitled';
  const author = textOf((/<dc:creator\b[^>]*>([\s\S]*?)<\/dc:creator>/i.exec(opf) || [])[1] || '');
  // Table of contents: the EPUB 3 nav document, or the EPUB 2 NCX
  const toc = [];
  const at = (path) => spine.indexOf(path);
  const nav = [...items.values()].find((x) => /\bnav\b/.test(x.props));
  const navBuf = nav && zip.get(nav.href);
  if (navBuf) {
    const s = navBuf.toString('utf8');
    const block = (/<nav\b[^>]*epub:type\s*=\s*["']toc["'][^>]*>([\s\S]*?)<\/nav>/i.exec(s) || /<nav\b[^>]*>([\s\S]*?)<\/nav>/i.exec(s) || [])[1] || '';
    for (const [, a, label] of block.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
      const ch = at(resolve(nav.href, attr(a, 'href') || ''));
      const t = textOf(label);
      if (ch >= 0 && t) toc.push({ title: t.slice(0, 120), ch });
    }
  }
  if (!toc.length) {
    const ncx = [...items.values()].find((x) => x.type === 'application/x-dtbncx+xml');
    const ncxBuf = ncx && zip.get(ncx.href);
    if (ncxBuf) {
      for (const [, label, src] of ncxBuf.toString('utf8').matchAll(/<navLabel>\s*<text>([\s\S]*?)<\/text>[\s\S]*?<content\b[^>]*src\s*=\s*["']([^"']*)["']/gi)) {
        const ch = at(resolve(ncx.href, decode(src)));
        const t = textOf(label);
        if (ch >= 0 && t) toc.push({ title: t.slice(0, 120), ch });
      }
    }
  }
  return { title: title.slice(0, 200), author: author.slice(0, 120), spine, toc: toc.slice(0, 500) };
}

// What a chapter may keep. Tags on the left become the tag on the right.
const KEEP = {
  p: 'p', div: 'div', section: 'div', article: 'div', aside: 'div', header: 'div', footer: 'div', main: 'div', nav: 'div', center: 'div', body: null,
  h1: 'h1', h2: 'h2', h3: 'h3', h4: 'h4', h5: 'h5', h6: 'h6', blockquote: 'blockquote', pre: 'pre', code: 'code', hr: 'hr', br: 'br',
  ul: 'ul', ol: 'ol', li: 'li', dl: 'dl', dt: 'dt', dd: 'dd', figure: 'figure', figcaption: 'figcaption',
  em: 'em', i: 'i', strong: 'strong', b: 'b', u: 'u', s: 's', del: 'del', ins: 'ins', sup: 'sup', sub: 'sub', small: 'small', big: 'span', mark: 'mark', cite: 'cite', q: 'q', abbr: 'abbr', dfn: 'dfn', kbd: 'kbd', var: 'var', samp: 'samp', span: 'span', font: 'span', a: 'a', img: 'img', image: 'img',
  table: 'table', thead: 'thead', tbody: 'tbody', tfoot: 'tfoot', tr: 'tr', td: 'td', th: 'th', caption: 'caption',
  ruby: 'ruby', rt: 'rt', rp: 'rp',
};
const VOID = new Set(['br', 'hr', 'img']);
// Thrown away with everything inside them
const DROP = new Set(['script', 'style', 'head', 'title', 'iframe', 'object', 'embed', 'template', 'noscript', 'math', 'form', 'button', 'select', 'textarea', 'audio', 'video', 'canvas', 'link', 'meta', 'base']);
const safeId = (v) => (v && /^[\w.:-]{1,80}$/.test(v) ? `bk-${v.replace(/[.:]/g, '_')}` : null);

/**
 * One chapter as safe HTML.
 * @param {string} xhtml the chapter file
 * @param {string} path its path inside the book
 * @param {{ res: (path) => string, chapterOf: (path) => number }} map how to point pictures and links back at SignalBox
 */
export function cleanChapter(xhtml, path, map) {
  let s = String(xhtml);
  const bodyAt = s.search(/<body\b/i);
  if (bodyAt >= 0) s = s.slice(bodyAt);
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<\?[\s\S]*?\?>/g, '');
  const out = [];
  const open = [];
  let drop = null; // the tag whose content is being skipped
  let svgDepth = 0;
  const re = /<\/?([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)|</g;
  let m;
  while ((m = re.exec(s))) {
    if (m[4] !== undefined || m[0] === '<') {
      if (!drop) out.push(esc(decode(m[0] === '<' ? '<' : m[4])));
      continue;
    }
    const closing = m[0][1] === '/';
    const name = m[1].toLowerCase().split(':').pop();
    const self = !!m[3];
    if (drop) {
      if (closing && name === drop) drop = null;
      continue;
    }
    if (DROP.has(name)) {
      if (!closing && !self) drop = name;
      continue;
    }
    // Inside an <svg>, only its <image> (a cover picture, usually) is kept
    if (name === 'svg') {
      if (!closing && !self) svgDepth++;
      else if (closing && svgDepth) svgDepth--;
      continue;
    }
    if (svgDepth && name !== 'image') continue;
    const tag = KEEP[name];
    if (!tag) continue;
    if (closing) {
      const i = open.lastIndexOf(tag);
      if (i < 0) continue;
      while (open.length > i) out.push(`</${open.pop()}>`);
      continue;
    }
    const a = m[2] || '';
    const parts = [];
    const id = safeId(attr(a, 'id'));
    if (id) parts.push(`id="${id}"`);
    if (tag === 'img') {
      const src = resolve(path, attr(a, 'src') || attr(a, 'xlink:href') || attr(a, 'href') || '');
      if (!src) continue;
      const alt = attr(a, 'alt') || '';
      out.push(`<img src="${esc(map.res(src))}" alt="${esc(alt.slice(0, 200))}" loading="lazy"${id ? ` ${parts[0]}` : ''}>`);
      continue;
    }
    if (tag === 'a') {
      const href = attr(a, 'href') || '';
      if (/^https?:\/\//i.test(href)) parts.push(`href="${esc(href)}" target="_blank" rel="noopener noreferrer"`);
      else if (href && !/^[a-z][\w+.-]*:/i.test(href)) {
        const frag = href.includes('#') ? safeId(href.split('#')[1]) : null;
        const target = href.startsWith('#') ? path : resolve(path, href);
        const ch = target === null ? -1 : map.chapterOf(target);
        if (ch >= 0) parts.push(`href="#" data-ch="${ch}"${frag ? ` data-at="${frag}"` : ''}`);
      }
    }
    if ((tag === 'td' || tag === 'th') && /^\d{1,2}$/.test(attr(a, 'colspan') || '')) parts.push(`colspan="${attr(a, 'colspan')}"`);
    if (tag === 'ol' && /^\d{1,6}$/.test(attr(a, 'start') || '')) parts.push(`start="${attr(a, 'start')}"`);
    out.push(`<${tag}${parts.length ? ` ${parts.join(' ')}` : ''}>`);
    if (VOID.has(tag)) continue;
    if (self) { out.push(`</${tag}>`); continue; }
    open.push(tag);
    if (open.length > 200) break; // something is very wrong with this file
  }
  while (open.length) out.push(`</${open.pop()}>`);
  return out.join('').replace(/(<br>\s*){3,}/g, '<br><br>');
}

export const IMAGE_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.bmp': 'image/bmp' };
