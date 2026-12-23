// The docs at signalbox.site/docs: site/docs must match what docs/build.js makes from the Markdown,
// every service in the catalog has a page, and every link inside the docs goes somewhere real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, statSync, existsSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { build, render, DEFAULT_OUT, GUIDES } from '../docs/build.js';
import { CATALOG } from '../src/services/catalog.js';

const SITE = join(DEFAULT_OUT, '..');
const files = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));

test('site/docs is up to date (run node docs/build.js after editing docs/)', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'sb-docs-'));
  try {
    build(tmp);
    const made = files(tmp).map((f) => relative(tmp, f)).sort();
    const have = files(DEFAULT_OUT).map((f) => relative(DEFAULT_OUT, f)).sort();
    assert.deepEqual(have, made);
    for (const f of made) assert.equal(readFileSync(join(DEFAULT_OUT, f), 'utf8'), readFileSync(join(tmp, f), 'utf8'), `site/docs/${f} is stale`);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('every service and guide has a page', () => {
  for (const c of CATALOG) assert.ok(existsSync(join(DEFAULT_OUT, 'services', c.id, 'index.html')), `no docs page for ${c.id}`);
  for (const [slug] of GUIDES) assert.ok(existsSync(join(DEFAULT_OUT, slug === 'index' ? '' : slug, 'index.html')), `no guide ${slug}`);
});

test('every service has a colour for the circle around its logo', () => {
  const app = readFileSync(join(SITE, '..', 'public', 'app.js'), 'utf8');
  const map = /const LOGO_COLOR = \{([\s\S]*?)\n\};/.exec(app)[1];
  for (const c of CATALOG) assert.match(map, new RegExp(`\\b${c.id}: '#[0-9a-f]{6}'`), `no LOGO_COLOR for ${c.id} in public/app.js`);
});

test('links inside the docs point at pages that exist', () => {
  const bad = [];
  for (const f of files(DEFAULT_OUT).filter((x) => x.endsWith('.html'))) {
    const html = readFileSync(f, 'utf8');
    for (const [, href] of html.matchAll(/href="(\/[^"#?]*)/g)) {
      const p = join(SITE, href);
      const ok = href.endsWith('/') ? existsSync(join(p, 'index.html')) : existsSync(p);
      if (!ok) bad.push(`${relative(SITE, f)} → ${href}`);
    }
    assert.doesNotMatch(html, /<script|style="/, `${relative(SITE, f)} has inline script or style (blocked by the site's CSP)`);
  }
  assert.deepEqual(bad, []);
});

test('the Markdown renderer escapes HTML and handles the parts the docs use', () => {
  const html = render('# Title\n\nSome **bold**, *it*, `a<b>` and [link](/docs/).\n\n- one\n  - sub\n- two\n\n> Note here\n\n```\n<raw>\n```\n').html;
  assert.match(html, /<b>bold<\/b>/);
  assert.match(html, /<code>a&lt;b&gt;<\/code>/);
  assert.match(html, /<a href="\/docs\/">link<\/a>/);
  assert.match(html, /<ul><li>one<ul><li>sub<\/li><\/ul><\/li><li>two<\/li><\/ul>/);
  assert.match(html, /class="note"/);
  assert.match(html, /&lt;raw&gt;/);
  assert.doesNotMatch(html, /<raw>/);
});

test('the README names this version and every service', () => {
  const root = join(SITE, '..');
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.ok(readme.includes(`**v${version}.**`), `the top of README.md should say v${version}`);
  for (const c of CATALOG) assert.ok(readme.includes(c.name), `README.md doesn't mention ${c.name}`);
});
