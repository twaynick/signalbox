// Builds the docs at signalbox.site/docs from the Markdown files in this folder.
//   node docs/build.js            writes site/docs/
//   node docs/build.js <out-dir>  writes somewhere else (the tests use this to check site/docs is current)
//
// Guides are docs/*.md (the order is GUIDES below). Each service has docs/services/<id>.md; its page
// also gets a box built from src/services/catalog.js (what SignalBox shows, what you need, the port),
// so the setup hints in the app and the docs never disagree.
// Only a small part of Markdown is understood: headings, paragraphs, lists, code blocks, "> " notes,
// **bold**, *italic*, `code` and [links](…). No dependencies.

import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG } from '../src/services/catalog.js';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_OUT = join(HERE, '..', 'site', 'docs');
let OUT = DEFAULT_OUT;
const REPO = 'https://github.com/twaynick/signalbox/blob/main/docs';

// [slug, title in the menu]; the first is the docs home
export const GUIDES = [
  ['index', 'Overview'],
  ['install', 'Install'],
  ['first-setup', 'First setup'],
  ['people-and-requests', 'People and requests'],
  ['two-factor', 'Two-factor sign-in'],
  ['notifications', 'Notifications'],
  ['video-playback', 'Video playback'],
  ['categories', 'Categories'],
  ['collections-and-playlists', 'Collections and playlists'],
  ['watch-together', 'Watch together'],
  ['photos', 'Photos'],
  ['roku', 'Roku app'],
  ['other-tvs', 'Android TV and other TVs'],
  ['remote-access', 'Remote access'],
  ['updates-and-backups', 'Updates and backups'],
  ['docker-compose', 'Docker Compose'],
  ['settings-reference', 'Settings reference'],
  ['troubleshooting', 'Troubleshooting'],
];
const CATEGORIES = ['Library', 'Downloads', 'Watch', 'Books', 'Music', 'Requests', 'Photos', 'Files', 'Network', 'Monitoring', 'Servers', 'Home', 'Security', 'Everyday'];
const SIGN_IN = { key: 'API key or token', login: 'Username and password', none: 'Nothing (no key)' };

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(text) {
  const codes = [];
  let s = String(text).replace(/`([^`]+)`/g, (_m, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, t, href) => {
    const ext = /^https?:/.test(href);
    return `<a href="${href}"${ext ? ' rel="noopener"' : ''}>${t}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>');
  return s.replace(/\u0000(\d+)\u0000/g, (_m, i) => `<code>${esc(codes[Number(i)])}</code>`);
}

/** Markdown (the small part above) to HTML. Returns { title, html, summary }. */
export function render(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let title = '';
  let summary = '';
  let i = 0;
  const isBlock = (l) => /^(#{1,3} |```|> |- |\d+\. )/.test(l) || !l.trim();
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = /^(#{1,3}) (.*)$/.exec(l))) {
      const n = m[1].length;
      if (n === 1 && !title) title = m[2].trim();
      else {
        const id = m[2].toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        out.push(`<h${n} id="${id}">${inline(m[2])}</h${n}>`);
      }
      i++;
      continue;
    }
    if (l.startsWith('```')) {
      const lang = l.slice(3).trim();
      const body = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++]);
      i++;
      out.push(`<pre${lang ? ` data-lang="${esc(lang)}"` : ''}><code>${esc(body.join('\n'))}</code></pre>`);
      continue;
    }
    if (l.startsWith('> ')) {
      const body = [];
      while (i < lines.length && lines[i].startsWith('> ')) body.push(lines[i++].slice(2));
      out.push(`<div class="note">${inline(body.join(' '))}</div>`);
      continue;
    }
    if ((m = /^(- |\d+\. )/.exec(l))) {
      const ordered = m[1] !== '- ';
      const items = [];
      while (i < lines.length && (ordered ? /^\d+\. /.test(lines[i]) : lines[i].startsWith('- '))) {
        let item = lines[i].replace(/^(- |\d+\. )/, '');
        const sub = [];
        i++;
        // Continuation lines and nested "  - " bullets, both indented
        while (i < lines.length && /^ {2,}\S/.test(lines[i])) {
          if (/^ {2,}- /.test(lines[i])) sub.push(lines[i].replace(/^ +- /, ''));
          else if (sub.length) sub[sub.length - 1] += ` ${lines[i].trim()}`;
          else item += ` ${lines[i].trim()}`;
          i++;
        }
        items.push(`<li>${inline(item)}${sub.length ? `<ul>${sub.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>` : ''}</li>`);
      }
      out.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`);
      continue;
    }
    const para = [];
    while (i < lines.length && !isBlock(lines[i])) para.push(lines[i++].trim());
    const text = para.join(' ');
    if (!summary) summary = text.replace(/[*`]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').slice(0, 155);
    out.push(`<p>${inline(text)}</p>`);
  }
  return { title, html: out.join('\n'), summary };
}

const urlOf = (slug) => (slug === 'index' ? '/docs/' : `/docs/${slug}/`);
const serviceUrl = (id) => `/docs/services/${id}/`;

function nav(current) {
  const guides = GUIDES.map(([slug, t]) => `<li><a href="${urlOf(slug)}"${current === slug ? ' aria-current="page"' : ''}>${esc(t)}</a></li>`).join('');
  const groups = CATEGORIES.map((cat) => {
    const list = CATALOG.filter((c) => c.category === cat);
    if (!list.length) return '';
    return `<li class="cat">${esc(cat)}<ul>${list.map((c) => `<li><a href="${serviceUrl(c.id)}"${current === `services/${c.id}` ? ' aria-current="page"' : ''}>${esc(c.name)}</a></li>`).join('')}</ul></li>`;
  }).join('');
  const inner = `<p class="lbl">Guides</p><ul>${guides}</ul>
<p class="lbl"><a href="/docs/services/">Services</a></p><ul class="svc-nav">${groups}</ul>`;
  // A sidebar on wide screens, a closed "Contents" menu on phones
  return `<nav class="docs-nav" aria-label="Docs">
<div class="docs-side">${inner}</div>
<details class="docs-menu"><summary>Contents</summary>${inner}</details>
</nav>`;
}

function page({ slug, title, summary, body, source }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · SignalBox docs</title>
<meta name="description" content="${esc(summary || title)}">
<link rel="icon" href="/logo.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/site.css">
</head>
<body class="docs">
<header>
  <a class="brand" href="/"><img src="/logo.svg" width="30" height="30" alt=""><span>SIGNAL<b>BOX</b></span></a>
  <nav><a href="/">Home</a><a href="/docs/" aria-current="page">Docs</a><a href="https://github.com/twaynick/signalbox">GitHub</a></nav>
</header>
<div class="docs-wrap">
${nav(slug)}
<main>
<article>
<h1>${esc(title)}</h1>
${body}
</article>
<p class="edit"><a href="${REPO}/${source}">Edit this page on GitHub</a></p>
</main>
</div>
<footer><span>SignalBox is free, open-source software (AGPL-3.0).</span><a href="/privacy/">Privacy policy</a><a href="/terms/">Terms of use</a><a href="https://github.com/twaynick/signalbox/issues">Report a problem</a></footer>
</body>
</html>
`;
}

function write(rel, html) {
  const file = join(OUT, rel, 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
}

// Every service page ends with a Docker Compose section. A few services are whole systems with no compose file.
const composeLink = (html) => {
  const section = html.split('<h2 id="docker-compose">')[1] || '';
  return section.includes('data-lang="yaml"') ? '<a href="#docker-compose">Run it with Docker Compose</a>' : '<a href="#docker-compose">How to get it</a>';
};

export function build(out = DEFAULT_OUT) {
  OUT = out;
  if (existsSync(OUT)) rmSync(OUT, { recursive: true });
  for (const [slug] of GUIDES) {
    const md = readFileSync(join(HERE, `${slug}.md`), 'utf8');
    const r = render(md);
    write(slug === 'index' ? '' : slug, page({ slug, title: r.title, summary: r.summary, body: r.html, source: `${slug}.md` }));
  }
  // One page per service: the facts from the catalog, then its own guide
  for (const c of CATALOG) {
    const file = join(HERE, 'services', `${c.id}.md`);
    if (!existsSync(file)) throw new Error(`docs/services/${c.id}.md is missing`);
    const r = render(readFileSync(file, 'utf8'));
    const facts = `<div class="card facts">
<p class="lbl">// ${esc(c.category)}</p>
<dl>
<dt>What SignalBox shows</dt><dd>${esc(c.does)}</dd>
<dt>What you need</dt><dd>${esc(c.where)}</dd>
<dt>Usual port</dt><dd><code>${esc(c.port)}</code></dd>
<dt>Signs in with</dt><dd>${esc(c.optionalKey || c.optionalLogin ? `${SIGN_IN[c.auth]} (only if it asks for one)` : c.userLabel ? `${c.userLabel} and password` : SIGN_IN[c.auth])}</dd>
<dt>Where in SignalBox</dt><dd>Settings → Services → ${esc(c.category)} → ${esc(c.name)}</dd>
<dt>Don't have it yet?</dt><dd>${composeLink(r.html)}</dd>
</dl>
</div>`;
    write(`services/${c.id}`, page({ slug: `services/${c.id}`, title: r.title || c.name, summary: r.summary || c.does, body: facts + r.html, source: `services/${c.id}.md` }));
  }
  // The services index, grouped like Settings
  const groups = CATEGORIES.map((cat) => {
    const list = CATALOG.filter((c) => c.category === cat);
    if (!list.length) return '';
    return `<h2 id="${cat.toLowerCase()}">${esc(cat)}</h2><ul class="svc-list">${list.map((c) => `<li><a href="${serviceUrl(c.id)}"><b>${esc(c.name)}</b></a><span>${esc(c.does)}</span></li>`).join('')}</ul>`;
  }).join('\n');
  write('services', page({ slug: 'services', title: 'Services', summary: 'Every service SignalBox connects to, and how to set each one up.', body: `<p>Every service SignalBox connects to. Each page says what SignalBox shows from it, what you need, and how to set it up. In SignalBox they're under <b>Settings → Services</b>, where each one is tested before it's saved.</p>\n${groups}`, source: 'build.js' }));
  return OUT;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  console.log(`Docs written to ${build(process.argv[2] || DEFAULT_OUT)}`);
}
