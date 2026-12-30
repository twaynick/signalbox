// Everything else a Git app does with the copies on the server: tags, branches, merging, history,
// committing only some lines, putting aside, undoing. Against real git repos.
// Run: node --test tests/gitwork.test.js

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git, startGithub, TOKEN } from './mock-github.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-gw-'));
const REPOS = process.env.SB_REPOS_DIR = mkdtempSync(join(tmpdir(), 'sb-work-'));

let hub, gh, work, repos;
const AT = join(REPOS, 'homelab');
const g = (...a) => git(AT, ...a);
const bare = (...a) => git(join(hub.root, 'tanner/homelab.git'), ...a);
const put = (name, text) => writeFileSync(join(AT, name), text);
const read = (name) => readFileSync(join(AT, name), 'utf8');
const act = (what, x = {}) => gh.act({ what, dir: 'homelab', ...x });
const state = () => repos.state('homelab', true);
const refs = () => work.refs('homelab');
const log = async (x) => (await work.history('homelab', x)).commits;
const save = async (name, text, message) => { put(name, text); await act('commit', { message, files: [name] }); return g('rev-parse', 'HEAD'); };
const refused = (p, re) => assert.rejects(p, (err) => { assert.match(err.message, re); assert.ok(err.status >= 400 && err.status < 500, String(err.status)); return true; });

before(async () => {
  hub = await startGithub();
  process.env.SB_GITHUB_GIT = hub.git;
  const store = await import('../src/store.js');
  store.load();
  store.get().services.github = { url: hub.api, key: TOKEN, enabled: true };
  gh = await import('../src/services/github.js');
  work = await import('../src/repowork.js');
  repos = await import('../src/repos.js');
  await act('clone', { name: 'https://github.com/tanner/homelab' });
});
after(() => hub.stop());
// Each test starts from a main branch that's the same as GitHub's, with nothing lying around
beforeEach(async () => {
  assert.equal((await state()).midway, '', 'the test before this left something unfinished');
  g('reset', '-q', '--hard'); g('clean', '-qfd'); g('switch', '-q', 'main'); g('fetch', '-q', join(hub.root, 'tanner/homelab.git'), '+refs/heads/main:refs/remotes/origin/main'); g('reset', '-q', '--hard', 'origin/main'); g('stash', 'clear');
});

test('tags: make, push and delete, and off GitHub only when asked', async () => {
  assert.match((await act('tag', { name: 'v1.0.0', message: 'First\nrelease' })).message, /only on the server/);
  assert.equal(g('cat-file', '-t', 'v1.0.0'), 'tag');
  let t = (await refs()).tags[0];
  assert.deepEqual([t.name, t.pushed, t.title], ['v1.0.0', false, 'First release']);
  await act('pushtag', { name: 'v1.0.0' });
  assert.match(bare('tag', '-l'), /v1\.0\.0/);
  t = (await refs()).tags[0];
  assert.equal(t.pushed, true);
  await refused(act('deltag', { name: 'v1.0.0' }), /is on GitHub too/);
  await refused(act('tag', { name: 'v1.0.0' }), /already one/);
  await act('tag', { name: 'v1.1.0', push: true });
  assert.match(bare('tag', '-l'), /v1\.1\.0/);
  assert.match((await act('deltag', { name: 'v1.1.0', hub: true })).message, /on GitHub too/);
  assert.doesNotMatch(bare('tag', '-l'), /v1\.1\.0/);
  assert.doesNotMatch(g('tag', '-l'), /v1\.1\.0/);
  await act('tag', { name: 'oops' });
  assert.match((await act('deltag', { name: 'oops' })).message, /Deleted/);
  for (const name of ['', '-d', 'a b', 'a..b', 'x^{}', '--force', 'HEAD', '@{u}']) await refused(act('tag', { name }), /name/);
  const old = (await log()).at(-1);
  await act('tag', { name: 'start', commit: old.id });
  assert.ok((await log()).at(-1).tags.includes('start'));
  await save('t.txt', '1', 'Not pushed');
  await refused(act('tag', { name: 'v2', push: true }), /Push it first/);
  assert.equal((await refs()).tags.some((x) => x.name === 'v2'), false);
});

test('branches: make, switch, rename, delete, and changes come along or stay', async () => {
  put('README.md', 'half done\n');
  await act('branch', { name: 'feature/one' });
  assert.deepEqual([(await state()).branch, read('README.md')], ['feature/one', 'half done\n'], 'changes come along');
  const back = await act('switch', { name: 'main', aside: true });
  assert.match(back.message, /put aside/);
  assert.notEqual(read('README.md'), 'half done\n');
  const [left] = (await refs()).aside;
  assert.equal(left.title, 'Left on feature/one');
  await act('bringback', { id: left.id });
  assert.equal(read('README.md'), 'half done\n');
  assert.equal((await refs()).aside.length, 0);
  g('checkout', '-q', 'README.md');
  await act('switch', { name: 'feature/one' });
  await save('one.txt', '1', 'One');
  assert.deepEqual([(await state()).outgoing.map((c) => c.title), (await state()).waiting], [['One'], 1], 'a new branch shows what a push would send');
  await refused(act('delbranch', { name: 'feature/one' }), /on that branch/);
  await act('push');
  await act('rename', { name: 'feature/one', to: 'one' });
  assert.equal((await state()).upstream, '');
  await act('push');
  assert.match(bare('branch'), /\bone\b/);
  // Deleting says what would be lost, and needs that number back
  await save('two.txt', '2', 'Two');
  await act('switch', { name: 'main' });
  const b = (await refs()).local.find((x) => x.name === 'one');
  assert.deepEqual([b.only, b.ahead, b.upstream], [1, 1, true]);
  await refused(act('delbranch', { name: 'one' }), /1 commit that is nowhere else/);
  await act('delbranch', { name: 'one', lose: 1 });
  let r = await refs();
  assert.deepEqual([r.local.map((x) => x.name), r.away.map((x) => x.name).sort(), r.main], [['main'], ['feature/one', 'one'], 'main']);
  await act('switch', { name: 'one' });
  assert.equal((await state()).upstream, 'origin/one', 'a branch from GitHub is followed');
  await act('switch', { name: 'main' });
  await act('delbranch', { name: 'one' });
  await refused(act('delbranch', { name: 'main' }), /on that branch/);
  await act('delbranch', { name: 'feature/one' });
  assert.ok(!bare('branch').includes('feature/one'));
  for (const name of ['-f', '--orphan', 'a b', '../x', 'main']) await assert.rejects(act('branch', { name }));
  r = await refs();
  assert.deepEqual(r.away.map((x) => x.name), ['one']);
});

test('switching when a file would be overwritten changes nothing', async () => {
  await act('branch', { name: 'other' });
  await save('README.md', 'other\n', 'Other');
  await act('switch', { name: 'main' });
  put('README.md', 'mine\n');
  await refused(act('switch', { name: 'other' }), /put them aside/);
  assert.deepEqual([(await state()).branch, read('README.md')], ['main', 'mine\n']);
  g('checkout', '-q', 'README.md');
  await act('delbranch', { name: 'other', lose: 1 });
});

test('merging: plain, as one commit, and settling a file that changed on both sides', async () => {
  await act('branch', { name: 'topic' });
  await save('a.txt', 'a\n', 'A');
  await save('b.txt', 'b\n', 'B');
  await act('switch', { name: 'main' });
  await act('merge', { name: 'topic', squash: true });
  assert.deepEqual([(await log())[0].title, (await state()).ahead], ['Merge topic as one commit', 1]);
  await act('undo');
  g('reset', '-q', '--hard'); g('clean', '-qfd');
  assert.match((await act('merge', { name: 'topic' })).message, /Merged topic into main/);
  assert.match((await act('merge', { name: 'topic' })).message, /already has everything/);
  g('reset', '-q', '--hard', 'origin/main');
  // Both sides
  await act('switch', { name: 'topic' });
  await save('README.md', 'topic\n', 'Topic readme');
  await save('gone.txt', '1\n', 'G');
  await act('switch', { name: 'main' });
  await save('README.md', 'main\n', 'Main readme');
  await refused(act('merge', { name: 'topic', squash: true }), /normal way/);
  assert.equal((await state()).changed, 0, 'and a failed one leaves nothing');
  assert.match((await act('merge', { name: 'topic' })).message, /1 file changed on both sides/);
  let s = await state();
  assert.deepEqual([s.midway, s.conflicts], ['merge', 1]);
  await refused(act('commit', { message: 'x', files: ['README.md'] }), /finish or cancel/);
  await refused(act('finish'), /Settle every file/);
  assert.match((await work.conflict('homelab', 'README.md')).text, /<<<<<<< HEAD\nmain\n=======\ntopic\n>>>>>>>/);
  await refused(act('settle', { path: 'README.md', text: '<<<<<<< HEAD\n' }), /marks/);
  await refused(act('settle', { path: '../../etc/passwd', text: 'x' }), /settled already/);
  await act('cancel');
  s = await state();
  assert.deepEqual([s.midway, read('README.md')], ['', 'main\n']);
  await act('merge', { name: 'topic' });
  await act('settle', { path: 'README.md', keep: 'theirs' });
  assert.equal(read('README.md'), 'topic\n');
  assert.equal((await act('finish')).message, 'Merged');
  assert.equal((await log())[0].merge, true);
  g('reset', '-q', '--hard', 'HEAD~1');
  await act('merge', { name: 'topic' });
  await act('settle', { path: 'README.md', text: 'both\n' });
  await act('finish');
  assert.deepEqual([read('README.md'), (await state()).changed], ['both\n', 0]);
  g('branch', '-D', 'topic');
});

test('a file one side deleted can be kept or left out', async () => {
  await act('branch', { name: 'del' });
  rmSync(join(AT, 'README.md'));
  await act('commit', { message: 'Delete it', files: ['README.md'] });
  await act('switch', { name: 'main' });
  await save('README.md', 'still here\n', 'Change it');
  await act('merge', { name: 'del' });
  await act('settle', { path: 'README.md', keep: 'theirs' });
  assert.ok(!existsSync(join(AT, 'README.md')));
  await act('cancel');
  await act('merge', { name: 'del' });
  await act('settle', { path: 'README.md', keep: 'mine' });
  await act('finish');
  assert.equal(read('README.md'), 'still here\n');
  g('branch', '-D', 'del');
});

test('rebasing puts your commits on top, and "mine" is still yours', async () => {
  await act('branch', { name: 'work' });
  await save('README.md', 'work\n', 'Work');
  await act('switch', { name: 'main' });
  await save('README.md', 'main\n', 'Main');
  await act('switch', { name: 'work' });
  assert.match((await act('rebase', { name: 'main' })).message, /changed on both sides/);
  await act('settle', { path: 'README.md', keep: 'mine' });
  assert.equal(read('README.md'), 'work\n');
  assert.equal((await act('finish')).message, 'All done');
  assert.deepEqual((await log()).slice(0, 2).map((c) => c.title), ['Work', 'Main']);
  await act('push');
  await act('switch', { name: 'main' });
  await save('x.txt', 'x', 'X');
  await act('switch', { name: 'work' });
  await refused(act('rebase', { name: 'main' }), /already on GitHub/);
  await act('switch', { name: 'main' });
  g('branch', '-D', 'work');
});

test('both sides changed on GitHub: Merge brings it in', async () => {
  git(join(hub.work, 'homelab'), 'pull', '-q', 'origin', 'main');
  hub.commit('tanner/homelab', { 'README.md': 'computer\n' }, 'Computer');
  await save('README.md', 'server\n', 'Server');
  await refused(act('pull'), /Open the repo and use Merge/);
  assert.match((await act('merge')).message, /changed on both sides/);
  await act('settle', { path: 'README.md', keep: 'mine' });
  await act('finish');
  assert.match((await act('push')).message, /Pushed 2 commits/);
});

test('committing only some lines leaves the rest', async () => {
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);
  await save('list.txt', `${lines.join('\n')}\n`, 'List');
  await save('whole.txt', 'a\n', 'Whole');
  lines[2] = 'TWO'; lines[5] = 'FIVE'; lines[25] = 'TWENTY-FIVE'; lines.push('added');
  put('list.txt', `${lines.join('\n')}\n`);
  put('whole.txt', 'b\n');
  put('other.txt', 'not this\n');
  const d = await work.diff('homelab', { path: 'list.txt' });
  assert.deepEqual([d.hunks.length, d.lines, d.pick], [2, 7, true]);
  const nums = d.hunks.flatMap((h) => h.lines).filter((l) => ['line 2', 'TWO', 'added'].includes(l.s)).map((l) => l.n);
  await refused(act('commitlines', { message: 'x', parts: [{ path: 'list.txt', id: 'stale', lines: nums }] }), /changed in the meantime/);
  assert.match((await act('commitlines', { message: 'Some of it', files: ['whole.txt'], parts: [{ path: 'list.txt', id: d.id, lines: nums }] })).message, /2 files/);
  const inCommit = g('show', 'HEAD:list.txt').split('\n');
  assert.deepEqual([inCommit[2], inCommit[5], inCommit[25], inCommit.at(-1)], ['TWO', 'line 5', 'line 25', 'added']);
  assert.equal(g('show', 'HEAD:whole.txt'), 'b');
  assert.equal(read('list.txt'), `${lines.join('\n')}\n`, 'the file itself didn\'t change');
  assert.deepEqual((await state()).files.map((f) => [f.path, f.kind]), [['list.txt', 'changed'], ['other.txt', 'new']]);
  assert.equal((await work.diff('homelab', { path: 'list.txt' })).lines, 4);
  assert.ok(!existsSync(join(AT, '.git', 'signalbox-index')));
  // Not for new files, or ones without a last line break
  const fresh = await work.diff('homelab', { path: 'other.txt' });
  assert.deepEqual([fresh.pick, fresh.hunks[0].lines[0].s], [false, 'not this']);
  put('whole.txt', 'no break');
  assert.equal((await work.diff('homelab', { path: 'whole.txt' })).pick, false);
  put('whole.txt', Buffer.from([98, 10, 0xe9, 10]));
  assert.equal((await work.diff('homelab', { path: 'whole.txt' })).pick, false, 'old encodings would get damaged');
  await assert.rejects(work.diff('homelab', { path: '../../../etc/passwd' }));
});

test('history: a commit\'s files and changes', async () => {
  const id = await save('README.md', 'new\n', 'Say hello');
  const [c] = await log();
  assert.deepEqual([c.id, c.title, c.here, c.first], [id, 'Say hello', true, false]);
  assert.equal((await log()).at(-1).here, false);
  const d = await work.diff('homelab', { commit: id });
  assert.deepEqual(d.files, [{ path: 'README.md', kind: 'changed' }]);
  assert.ok((await work.diff('homelab', { commit: id, path: 'README.md' })).hunks[0].lines.some((l) => l.t === '+' && l.s === 'new'));
  const first = (await log()).at(-1);
  assert.equal((await work.diff('homelab', { commit: first.id })).files.every((f) => f.kind === 'new'), true);
  for (const commit of ['--output=/tmp/x', 'HEAD', 'zz', 'deadbeefdeadbeef']) await assert.rejects(work.diff('homelab', { commit }));
  await assert.rejects(work.history('homelab', { branch: '--all' }));
});

test('undo, amend, revert, and never on a commit that\'s on GitHub', async () => {
  await refused(act('undo'), /already on GitHub/);
  await refused(act('amend', { message: 'x' }), /already on GitHub/);
  await save('u.txt', 'u\n', 'Undo me');
  const r = await act('undo');
  assert.deepEqual([r.commitMessage, read('u.txt'), (await state()).ahead], ['Undo me', 'u\n', 0]);
  await act('commit', { message: 'Again', files: ['u.txt'] });
  put('v.txt', 'v\n');
  put('w.txt', 'w\n');
  await act('amend', { message: 'Better', files: ['v.txt'] });
  assert.equal(g('show', '--name-only', '--format=%s', 'HEAD').replace(/\n+/g, ' '), 'Better u.txt v.txt');
  assert.deepEqual((await state()).files.map((f) => f.path), ['w.txt']);
  await act('revert', { commit: g('rev-parse', 'HEAD') });
  assert.ok(!existsSync(join(AT, 'u.txt')));
  assert.match((await log())[0].title, /^Revert "Better"/);
});

test('copying a commit to another branch', async () => {
  await act('branch', { name: 'fix' });
  const id = await save('fix.txt', 'fix\n', 'Fix');
  await act('switch', { name: 'main' });
  await act('switch', { name: 'fix' });
  await act('copyto', { commit: id, name: 'main' });
  assert.deepEqual([(await state()).branch, read('fix.txt')], ['main', 'fix\n']);
  await act('switch', { name: 'fix' });
  assert.match((await act('copyto', { commit: id, name: 'main' })).message, /already here/);
  assert.equal((await state()).midway, '');
  g('branch', '-D', 'fix');
});

test('moving and joining commits, and going back', async () => {
  const a = await save('1.txt', '1\n', 'One');
  await save('2.txt', '2\n', 'Two');
  await save('3.txt', '3\n', 'Three');
  const top = async (n) => (await log()).slice(0, n).map((c) => c.title);
  await act('rearrange', { commit: a, how: 'later' });
  assert.deepEqual(await top(3), ['Three', 'One', 'Two']);
  assert.equal((await state()).upstream, 'origin/main', 'the branch still follows GitHub');
  const ids = (await log()).map((c) => c.id);
  await act('rearrange', { commit: ids[0], how: 'join', message: 'One and three' });
  assert.deepEqual(await top(2), ['One and three', 'Two']);
  assert.ok(existsSync(join(AT, '3.txt')) && existsSync(join(AT, '1.txt')));
  await refused(act('rearrange', { commit: (await log())[1].id, how: 'earlier' }), /no other commit/);
  await refused(act('rearrange', { commit: (await log()).at(-1).id, how: 'later' }), /already on GitHub/);
  // The same line: refused, and put back exactly
  await save('1.txt', 'x\n', 'X');
  const y = await save('1.txt', 'y\n', 'Y');
  await refused(act('rearrange', { commit: y, how: 'earlier' }), /Nothing was changed/);
  assert.deepEqual([g('rev-parse', 'HEAD'), (await state()).branch, (await state()).changed], [y, 'main', 0]);
  await act('resetto', { commit: (await log())[2].id });
  assert.deepEqual([(await top(1))[0], read('1.txt')], ['One and three', 'y\n']);
  await refused(act('resetto', { commit: (await log()).at(-1).id }), /GitHub/);
});

test('discard and put aside: both can come back', async () => {
  put('README.md', 'oops\n');
  put('new.txt', 'n\n');
  put('stay.txt', 's\n');
  await act('aside', { files: ['README.md', 'new.txt'], discard: true });
  assert.ok(!existsSync(join(AT, 'new.txt')));
  assert.deepEqual((await state()).files.map((f) => f.path), ['stay.txt']);
  let [x] = (await refs()).aside;
  assert.match(x.title, /^Discarded: README\.md, new\.txt/);
  await act('bringback', { id: x.id });
  assert.deepEqual([read('README.md'), read('new.txt')], ['oops\n', 'n\n']);
  await act('aside', { files: ['new.txt'], message: 'For later' });
  assert.equal(read('README.md'), 'oops\n');
  [x] = (await refs()).aside;
  assert.equal(x.title, 'For later');
  put('new.txt', 'in the way\n');
  await refused(act('bringback', { id: x.id }), /in the way/);
  assert.equal(read('new.txt'), 'in the way\n');
  await act('dropaside', { id: x.id });
  assert.equal((await refs()).aside.length, 0);
  // Clashing with newer changes keeps both
  put('README.md', 'one\n');
  await act('aside', { files: ['README.md'] });
  await save('README.md', 'two\n', 'Two');
  [x] = (await refs()).aside;
  assert.match((await act('bringback', { id: x.id })).message, /clashes/);
  assert.equal((await state()).conflicts, 1);
  await act('settle', { path: 'README.md', keep: 'mine' });
  assert.deepEqual([read('README.md'), (await state()).conflicts, (await refs()).aside.length], ['two\n', 0, 1]);
});

test('ignoring a file', async () => {
  put('odd [name]*.log', 'x');
  put('.gitignore', '*.tmp');
  await act('ignore', { path: 'odd [name]*.log' });
  assert.equal(read('.gitignore'), '*.tmp\n/odd \\[name\\]\\*.log\n');
  assert.deepEqual((await state()).files.map((f) => f.path), ['.gitignore']);
  put('README.md', 'x');
  await refused(act('ignore', { path: 'README.md' }), /already keeps track/);
});

test('looking at an older version, and a pull request', async () => {
  const old = (await log()).at(-1).id;
  await act('switch', { commit: old });
  assert.equal((await state()).branch, '');
  await refused(act('pull'), /isn't on a branch/);
  await act('switch', { name: 'main' });
  bare('update-ref', 'refs/pull/12/head', bare('rev-parse', 'main'));
  await act('trypull', { number: 12 });
  assert.equal((await state()).branch, 'pull-request-12');
  assert.match((await act('trypull', { number: 12 })).message, /newest/);
  await refused(act('trypull', { number: '1/head:main' }), /Unknown/);
});

test('new repos, and pointing a copy at another one', async () => {
  await refused(act('create', { dir: undefined, name: 'homelab' }), /already have/);
  await gh.act({ what: 'create', name: 'my notes', about: 'Notes' });
  assert.deepEqual([hub.state.created.name, hub.state.created.private, existsSync(join(REPOS, 'my-notes', '.git'))], ['my-notes', true, true]);
  const lone = join(REPOS, 'lone');
  git(REPOS, 'init', '-q', '-b', 'main', 'lone');
  await refused(gh.act({ what: 'create', dir: 'lone', name: 'lone' }), /first commit/);
  writeFileSync(join(lone, 'x'), 'x');
  await gh.act({ what: 'commit', dir: 'lone', message: 'First', files: ['x'] });
  await gh.act({ what: 'create', dir: 'lone', name: 'lone' });
  assert.equal(git(join(hub.root, 'tanner/lone.git'), 'log', '-1', '--format=%s', 'main'), 'First');
  await refused(gh.act({ what: 'remote', dir: 'lone', url: 'https://evil.example/x/y' }), /repo on GitHub/);
  await gh.act({ what: 'remote', dir: 'lone', url: 'tanner/dotfiles' });
  assert.equal((await repos.state('lone')).name, 'tanner/dotfiles');
});
