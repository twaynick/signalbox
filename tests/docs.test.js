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

test('every service page ends with a Docker Compose file, or says why there is none', () => {
  // Whole operating systems, and Kodi, which runs on the box under the TV
  const NO_COMPOSE = ['proxmox', 'unraid', 'truenas', 'synology', 'opnsense', 'pfsense', 'kodi'];
  for (const c of CATALOG) {
    const md = readFileSync(join(SITE, '..', 'docs', 'services', `${c.id}.md`), 'utf8');
    const parts = md.split('\n## Docker Compose\n');
    assert.equal(parts.length, 2, `${c.id}.md needs one "## Docker Compose" section`);
    assert.doesNotMatch(parts[1], /^## /m, `${c.id}.md: Docker Compose should be the last section`);
    const files = [...parts[1].matchAll(/^```yaml\n([\s\S]*?)^```$/gm)].map((m) => m[1]).filter((y) => /^services:$/m.test(y));
    assert.equal(files.length, NO_COMPOSE.includes(c.id) ? 0 : 1, `${c.id}.md: number of compose files`);
    for (const y of files) {
      assert.match(y, /^ {4}image: \S+/m, `${c.id}: no image`);
      assert.doesNotMatch(y, /\t/, `${c.id}: tabs aren't allowed in YAML`);
      assert.doesNotMatch(y, /\$\{/, `${c.id}: needs a .env file, but the page should work with one paste`);
      const ports = [...y.matchAll(/^ {6}- (\d+:\d+(?:\/udp)?)/gm)].map((m) => m[1]);
      assert.equal(new Set(ports).size, ports.length, `${c.id}: the same port twice`);
      assert.match(parts[1], /\(\/docs\/docker-compose\/\)/, `${c.id}: link the Docker Compose guide`);
    }
  }
});

test('links to a section of a docs page point at a heading that exists', () => {
  const bad = [];
  for (const f of files(DEFAULT_OUT).filter((x) => x.endsWith('.html'))) {
    const html = readFileSync(f, 'utf8');
    for (const [, path, id] of html.matchAll(/href="(\/docs\/[^"#]*)?#([^"]+)"/g)) {
      const target = path ? readFileSync(join(SITE, path, 'index.html'), 'utf8') : html;
      if (!target.includes(`id="${id}"`)) bad.push(`${relative(SITE, f)} → ${path || ''}#${id}`);
    }
  }
  assert.deepEqual(bad, []);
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

test('the front page only uses files that are there, and nothing its CSP blocks', () => {
  const html = readFileSync(join(SITE, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /<script|<style|style="/);
  for (const [, , src] of html.matchAll(/(src|href|content)="(?:https:\/\/signalbox\.site)?(\/[^"#?]*)"/g)) {
    assert.ok(existsSync(src.endsWith('/') ? join(SITE, src, 'index.html') : join(SITE, src)), `the front page points at ${src}`);
  }
  for (const [tag] of html.matchAll(/<img[^>]*>/g)) if (!tag.includes('logo.svg')) assert.match(tag, /width="\d+" height="\d+" alt="[^"]+"/, tag);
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
