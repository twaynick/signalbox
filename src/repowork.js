// The rest of what a Git app does with the repos on the server (see repos.js): history, what changed
// line by line, tags, branches, merging and settling conflicts, putting changes aside, undoing.
//
// The rule from repos.js holds here too: nothing throws work away. Discarded changes are put aside,
// where they can come back from. Commits that are already on GitHub are never rewritten. Anything
// that rewrites the others works next to the branch, and the branch moves only once all of it worked.

import { createHash } from 'node:crypto';
import { copyFile, lstat, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { UpstreamError } from './util.js';
import { commits, fetchNow, git, GitError, githubName, host, identity, maybe, midway, NETWORK_MS, pathOf, plain, ready, remoteOf, run, status } from './repos.js';

const MAX_LINES = 3000;
const PAGE = 30;
const no = (text, status_ = 409) => new UpstreamError(text, status_);
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/* ---------- checking what comes in ---------- */

const sha = (v) => { if (!/^[0-9a-f]{7,64}$/.test(String(v))) throw no('Unknown commit', 400); return String(v); };
async function refName(cwd, v, kind) {
  const name = String(v || '').trim().slice(0, 200);
  if (!name) throw no(`Give the ${kind} a name`, 400);
  // Git's own rules for names; a leading dash would read as an option
  const fine = !name.startsWith('-') && name !== 'HEAD' && await git(cwd, ['check-ref-format', `refs/heads/${name}`]).then(() => true, () => false);
  if (!fine) throw no(`Git doesn't allow that name. Leave out spaces and signs like ~ ^ : ? * [`, 400);
  return name;
}
const exists = (cwd, ref) => git(cwd, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]).then((t) => t.trim(), () => '');
async function commitOf(cwd, v) {
  const id = await exists(cwd, sha(v));
  if (!id) throw no('That commit isn\'t here any more', 404);
  return id;
}
async function clean(cwd, why) {
  const s = await status(cwd);
  if (s.files.some((f) => f.kind !== 'new')) throw no(`${why} Commit your changes first, or put them aside.`);
  return s;
}
/** Is this commit only on the server? Those may still be changed; the others have been shared. */
const onlyHere = async (cwd, id) => !(await git(cwd, ['branch', '--remotes', '--contains', id])).trim();
const parents = async (cwd, id) => (await git(cwd, ['rev-list', '--parents', '-n', '1', id])).trim().split(' ').slice(1);

/* ---------- looking ---------- */

const DIFF = ['--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--unified=3'];

/** A unified diff of one file, as hunks of lines. Each added or removed line has a number, for committing only some. */
export function parseDiff(text) {
  const out = { hunks: [], binary: /^Binary files .* differ$/m.test(text), cut: false, pick: true, id: createHash('sha256').update(text).digest('hex').slice(0, 16) };
  let hunk = null;
  let n = 0;
  let total = 0;
  for (const line of text.split('\n')) {
    if (line.startsWith('@@')) { const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line); hunk = { head: line, old: Number(m[1]), now: Number(m[2]), title: m[3].trim().slice(0, 120), lines: [] }; out.hunks.push(hunk); continue; }
    if (!hunk || !line) continue;
    if (line[0] === '\\') { hunk.lines.push({ t: '\\', s: 'No line break at the end' }); out.pick = false; continue; }
    if (total++ >= MAX_LINES) { out.cut = true; out.pick = false; break; }
    hunk.lines.push(line[0] === ' ' ? { t: ' ', s: line.slice(1) } : { t: line[0], s: line.slice(1), n: n++ });
  }
  out.lines = n;
  if (text.includes('\uFFFD') || out.binary) out.pick = false; // not plain UTF-8: only as a whole
  return out;
}
/** The same diff with only the picked lines: other additions are left out, other removals stay as they are. */
export function pickLines(diff, picked) {
  const want = new Set(picked);
  const body = diff.hunks.map((h) => {
    const lines = h.lines.flatMap((l) => (l.t === ' ' || want.has(l.n) ? [`${l.t}${l.s}`] : l.t === '-' ? [` ${l.s}`] : []));
    return lines.some((l) => l[0] !== ' ') ? [h.head, ...lines].join('\n') : '';
  }).filter(Boolean);
  return `${body.join('\n')}\n`;
}

async function fileDiff(cwd, path) {
  const s = await status(cwd);
  const f = s.files.find((x) => x.path === path);
  if (!f) throw no('That file has no changes any more', 404);
  const tracked = !s.empty && await git(cwd, ['cat-file', '-e', `HEAD:${path}`]).then(() => true, () => false);
  if (tracked) return { file: f, text: await git(cwd, ['--no-optional-locks', 'diff', ...DIFF, 'HEAD', '--', path]) };
  // A new file: everything in it is an addition. (diff --no-index says 1 for "they differ")
  const st = await lstat(join(cwd, path));
  if (!st.isFile()) return { file: f, text: '' };
  if (st.size > 1024 * 1024) return { file: f, text: '', big: true };
  const text = await git(cwd, ['diff', ...DIFF, '--no-index', '--', '/dev/null', path]).catch((err) => { if (err instanceof GitError) return err.text.replace(/^[^]*?(?=diff --git)/, ''); throw err; });
  return { file: f, text, whole: true };
}
/** What changed in one file on the server, or in one commit: all its files, or one of them. */
export async function diff(dir, { path, commit }) {
  const cwd = pathOf(dir);
  try {
    if (!commit) {
      const d = await fileDiff(cwd, String(path || ''));
      const p = parseDiff(d.text);
      return { path, kind: d.file.kind, ...p, big: !!d.big, pick: p.pick && !d.whole && d.file.kind === 'changed' };
    }
    const id = await commitOf(cwd, commit);
    // A merge is shown as what it brought into the branch
    const from = (await parents(cwd, id))[0] || '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
    if (path) return { path, ...parseDiff(await git(cwd, ['diff', ...DIFF, from, id, '--', String(path)])), pick: false };
    const [info, files] = await Promise.all([git(cwd, ['show', '-s', '--format=%H%x00%an%x00%ct%x00%B', id]), git(cwd, ['diff', '--no-renames', '--no-ext-diff', '--name-status', '-z', from, id])]);
    const [full, by, at, message] = info.split('\0');
    const f = files.split('\0');
    const list = [];
    for (let i = 0; i + 1 < f.length; i += 2) list.push({ path: f[i + 1], kind: { A: 'new', D: 'deleted' }[f[i][0]] || 'changed' });
    return { id: full, by, at: Number(at) * 1000, message: message.trim().slice(0, 5000), files: list.slice(0, 300), more: Math.max(0, list.length - 300) };
  } catch (err) { throw plain(err); }
}

/** Commits, newest first, with their tags, and which are only on the server. */
export async function history(dir, { skip = 0, branch = '' } = {}) {
  const cwd = pathOf(dir);
  try {
    const s = await status(cwd);
    if (s.empty) return { commits: [], more: false };
    const ref = branch ? `refs/${await branchRef(cwd, branch)}` : 'HEAD';
    const at = Math.max(0, Math.min(100000, Number(skip) || 0));
    const [text, here] = await Promise.all([
      git(cwd, ['log', '-z', '--decorate=full', '--format=%H%x1f%ct%x1f%an%x1f%P%x1f%D%x1f%s', `--skip=${at}`, `-${PAGE + 1}`, '--end-of-options', ref, '--']),
      git(cwd, ['rev-list', '--max-count=500', ref, '--not', '--remotes']),
    ]);
    const mine = new Set(here.trim().split('\n'));
    const list = text.split('\0').filter(Boolean).map((l) => {
      const [id, ct, by, p, refs, title] = l.replace(/^\n/, '').split('\x1f');
      return { id, at: Number(ct) * 1000, by: by.slice(0, 80), title: (title || '').slice(0, 200), merge: p.includes(' '), first: !p, here: mine.has(id), tags: refs.split(', ').filter((r) => r.startsWith('tag: ')).map((r) => r.slice(15)) };
    });
    return { commits: list.slice(0, PAGE), more: list.length > PAGE };
  } catch (err) { throw plain(err); }
}

/** heads/x for a branch on the server, remotes/origin/x for one that's only on GitHub. */
async function branchRef(cwd, name) {
  const n = await refName(cwd, name, 'branch');
  if (await exists(cwd, `refs/heads/${n}`)) return `heads/${n}`;
  const remote = await remoteOf(cwd, '');
  if (remote && await exists(cwd, `refs/remotes/${remote}/${n}`)) return `remotes/${remote}/${n}`;
  throw no(`There's no branch called ${n}`, 404);
}

const hubTags = new Map(); // dir -> { at, names } as GitHub has them
async function tagsOnHub(dir, cwd, remote) {
  const had = hubTags.get(dir);
  if (had && Date.now() - had.at < 60000) return had.names;
  const t = await git(cwd, ['ls-remote', '--tags', '--refs', '--end-of-options', remote], { net: true, timeout: 15000 });
  const names = new Set(t.split('\n').map((l) => l.split('\trefs/tags/')[1]).filter(Boolean));
  hubTags.set(dir, { at: Date.now(), names });
  return names;
}

/** Branches, tags and what's been put aside. */
export async function refs(dir) {
  const cwd = pathOf(dir);
  try {
    const s = await status(cwd);
    const remote = await remoteOf(cwd, s.branch);
    const f = '%(refname)%1f%(objectname)%1f%(committerdate:unix)%1f%(upstream)%1f%(upstream:track,nobracket)%1f%(contents:subject)%1f%(symref)';
    const [b, t, st, base] = await Promise.all([
      git(cwd, ['for-each-ref', '--sort=-committerdate', '--count=300', `--format=${f}`, 'refs/heads', ...(remote ? [`refs/remotes/${remote}`] : [])]),
      git(cwd, ['for-each-ref', '--sort=-creatordate', '--count=100', '--format=%(refname:strip=2)%1f%(creatordate:unix)%1f%(objectname)%1f%(*objectname)%1f%(contents:subject)', 'refs/tags']),
      s.empty ? '' : git(cwd, ['stash', 'list', '--format=%H%x1f%ct%x1f%gs']),
      remote ? maybe(git(cwd, ['symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`])) : '',
    ]);
    const rows = b.split('\n').filter(Boolean).map((l) => l.split('\x1f'));
    const local = rows.filter((r) => r[0].startsWith('refs/heads/')).map(([ref, , at, up, track, title]) => {
      const name = ref.slice(11);
      return { name, current: name === s.branch, at: Number(at) * 1000, title: title.slice(0, 200), upstream: !!up && track !== 'gone', gone: track === 'gone', ahead: Number((/ahead (\d+)/.exec(track) || [])[1] || 0), behind: Number((/behind (\d+)/.exec(track) || [])[1] || 0) };
    });
    // How many commits would go with a branch if it were deleted
    await Promise.all(local.slice(0, 50).map(async (x) => { if (!x.current) x.only = Number(await maybe(git(cwd, ['rev-list', '--count', `refs/heads/${x.name}`, '--not', `--exclude=${x.name}`, '--branches', '--remotes', '--tags']), '0')); }));
    const have = new Set(local.map((x) => x.name));
    const lead = `refs/remotes/${remote}/`;
    const away = rows.filter((r) => remote && r[0].startsWith(lead) && !r[6] && !have.has(r[0].slice(lead.length))).map((r) => ({ name: r[0].slice(lead.length), at: Number(r[2]) * 1000, title: r[5].slice(0, 200) }));
    const tags = t.split('\n').filter(Boolean).map((l) => { const [name, at, o, peeled, title] = l.split('\x1f'); return { name, at: Number(at) * 1000, commit: (peeled || o).slice(0, 10), title: title.slice(0, 200) }; });
    let hub = null;
    if (tags.length && remote) hub = await tagsOnHub(dir, cwd, remote).catch(() => null);
    for (const x of tags) x.pushed = hub ? hub.has(x.name) : null;
    const aside = st.split('\n').filter(Boolean).map((l) => { const [id, at, title] = l.split('\x1f'); return { id, at: Number(at) * 1000, title: title.replace(/^(WIP on|On) [^:]*: /, '').slice(0, 200) }; });
    return { branch: s.branch, main: base ? base.slice(remote.length + 1) : '', remote: remote ? await maybe(git(cwd, ['config', '--get', `remote.${remote}.url`])).then((u) => u.replace(/\/\/[^/\s@]+@/, '//')) : '', local, away, tags, aside };
  } catch (err) { throw plain(err); }
}

/** A file that changed on both sides, with the marks git put in it, for settling it by hand. */
export async function conflict(dir, path) {
  const cwd = pathOf(dir);
  const s = await status(cwd).catch((err) => { throw plain(err); });
  if (!s.files.some((f) => f.path === path && f.kind === 'conflict')) throw no('That one is settled already', 404);
  const at = join(cwd, path);
  const st = await lstat(at).catch(() => null);
  if (!st || !st.isFile() || st.size > 100 * 1024) return { path, text: null };
  const buf = await readFile(at);
  const text = buf.toString('utf8');
  return { path, text: Buffer.from(text).equals(buf) && !text.includes('\0') ? text : null };
}

/* ---------- tags ---------- */

export const tag = (dir, b, me) => { const cwd = pathOf(dir); return run(dir, 'Tagging', async () => {
  const name = await refName(cwd, b.name, 'tag');
  const id = b.commit ? await commitOf(cwd, b.commit) : await exists(cwd, 'HEAD');
  if (!id) throw no('There\'s no commit to tag yet');
  if (b.push && await onlyHere(cwd, id)) throw no('That commit isn\'t on GitHub yet. Push it first, then tag it.');
  await git(cwd, [...await identity(cwd, me), 'tag', '--annotate', '-m', String(b.message || '').trim().slice(0, 5000) || name, '--end-of-options', name, id]);
  if (!b.push) return `Made the tag ${name}. It's only on the server until you push it.`;
  try { await sendTag(dir, cwd, name); } catch (err) { throw no(`The tag is made, but not on GitHub: ${plain(err).message}`); }
  return `Made the tag ${name} and pushed it`;
}); };
async function sendTag(dir, cwd, name) {
  const remote = await remoteOf(cwd, '');
  if (!remote) throw no('This repo has no remote to push to');
  await git(cwd, ['push', '--no-recurse-submodules', '--end-of-options', remote, `refs/tags/${name}:refs/tags/${name}`], { net: true, timeout: NETWORK_MS });
  hubTags.delete(dir);
}
const aTag = async (cwd, v) => { const name = await refName(cwd, v, 'tag'); if (!await exists(cwd, `refs/tags/${name}`)) throw no('That tag isn\'t here any more', 404); return name; };
export const pushTag = (dir, b) => { const cwd = pathOf(dir); return run(dir, 'Pushing', async () => {
  const name = await aTag(cwd, b.name);
  if (await onlyHere(cwd, await exists(cwd, `refs/tags/${name}`))) throw no('The commit it\'s on isn\'t on GitHub yet. Push that first.');
  await sendTag(dir, cwd, name);
  return `Pushed the tag ${name}`;
}); };
export const deleteTag = (dir, b) => { const cwd = pathOf(dir); return run(dir, 'Deleting the tag', async () => {
  const name = await aTag(cwd, b.name);
  const remote = await remoteOf(cwd, '');
  hubTags.delete(dir);
  if (remote && (await tagsOnHub(dir, cwd, remote)).has(name)) {
    // Off GitHub first: if that doesn't work, it's still in both places
    if (b.hub !== true) throw no('That tag is on GitHub too. Look at the list again.');
    await git(cwd, ['push', '--no-recurse-submodules', '--delete', '--end-of-options', remote, `refs/tags/${name}`], { net: true, timeout: NETWORK_MS });
    hubTags.delete(dir);
    await git(cwd, ['tag', '--delete', '--end-of-options', name]);
    return `Deleted the tag ${name}, on GitHub too`;
  }
  await git(cwd, ['tag', '--delete', '--end-of-options', name]);
  return `Deleted the tag ${name}`;
}); };

/* ---------- branches ---------- */

const putAside = async (cwd, me, message, paths = null) => git(cwd, [...await identity(cwd, me), 'stash', 'push', '--quiet', '--include-untracked', '-m', message, ...(paths ? ['--pathspec-from-file=-', '--pathspec-file-nul'] : [])], { input: paths ? paths.join('\0') : null });

/** Switches, first putting changes aside when asked. If the switch doesn't work out, they come straight back. */
async function go(cwd, me, b, args) {
  const s = await status(cwd);
  if (s.files.some((f) => f.kind === 'conflict')) throw no('Some files changed on both sides. Settle those first.');
  const aside = b.aside && s.files.length > 0;
  if (aside) await putAside(cwd, me, `Left on ${s.branch || 'an older version'}`);
  try { await git(cwd, ['switch', '--quiet', ...args], { timeout: 120000 }); } catch (err) {
    if (aside) await git(cwd, ['stash', 'pop', '--quiet', '--index']);
    throw err;
  }
  return aside ? '. Your changes are put aside, under Changes.' : '';
}
export const switchTo = (dir, b, me) => { const cwd = pathOf(dir); return run(dir, 'Switching', async () => {
  ready(cwd);
  if (b.commit) { const id = await commitOf(cwd, b.commit); return `This is how it was at ${id.slice(0, 7)}${await go(cwd, me, b, ['--detach', id])}`; }
  const ref = await branchRef(cwd, b.name);
  const name = String(b.name).trim();
  return `On ${name} now${await go(cwd, me, b, ref.startsWith('heads/') ? ['--no-guess', '--end-of-options', name] : ['--track', '-c', name, `refs/${ref}`])}`;
}); };
export const newBranch = (dir, b, me) => { const cwd = pathOf(dir); return run(dir, 'Making a branch', async () => {
  ready(cwd);
  const name = await refName(cwd, b.name, 'branch');
  if (await exists(cwd, `refs/heads/${name}`)) throw no('There\'s already a branch with that name');
  const from = b.commit ? await commitOf(cwd, b.commit) : b.from ? await exists(cwd, `refs/${await branchRef(cwd, b.from)}`) : 'HEAD';
  return `Made ${name}, and you're on it now${await go(cwd, me, b, ['--no-track', '-c', name, from])}`;
}); };
export const renameBranch = (dir, b) => { const cwd = pathOf(dir); return run(dir, 'Renaming', async () => {
  ready(cwd);
  const ref = await branchRef(cwd, b.name);
  if (!ref.startsWith('heads/')) throw no('That branch is only on GitHub');
  const to = await refName(cwd, b.to, 'branch');
  const shared = !!(await maybe(git(cwd, ['rev-parse', '--symbolic-full-name', `${ref.slice(6)}@{u}`])));
  await git(cwd, ['branch', '--move', '--end-of-options', ref.slice(6), to]);
  // It would otherwise keep pushing to the old name
  if (shared) await git(cwd, ['branch', '--unset-upstream', '--end-of-options', to]);
  return `It's called ${to} now${shared ? '. GitHub still has the old name until you push this one.' : ''}`;
}); };
export const deleteBranch = (dir, b) => { const cwd = pathOf(dir); return run(dir, 'Deleting the branch', async () => {
  const s = await status(cwd);
  const ref = await branchRef(cwd, b.name);
  const name = String(b.name).trim();
  if (ref.startsWith('heads/')) {
    if (name === s.branch) throw no('You\'re on that branch. Switch to another one first.');
    const only = Number(await git(cwd, ['rev-list', '--count', `refs/${ref}`, '--not', `--exclude=${name}`, '--branches', '--remotes', '--tags']));
    if (only && Number(b.lose) !== only) throw no(`${name} has ${commits(only)} that ${only === 1 ? 'is' : 'are'} nowhere else`);
    await git(cwd, ['branch', '--delete', '--force', '--end-of-options', name]);
    return `Deleted ${name} from the server`;
  }
  const remote = await remoteOf(cwd, '');
  const main = await maybe(git(cwd, ['symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`]));
  if (main === `${remote}/${name}`) throw no('That\'s the repo\'s main branch');
  // Only if it's still where this copy last saw it, so nobody's newer commits go with it
  await git(cwd, ['push', '--no-recurse-submodules', `--force-with-lease=refs/heads/${name}:${await exists(cwd, `refs/${ref}`)}`, '--end-of-options', remote, `:refs/heads/${name}`], { net: true, timeout: NETWORK_MS });
  return `Deleted ${name} from GitHub`;
}); };

/* ---------- merging, and settling conflicts ---------- */

/** Runs something that may stop halfway for you. Then it isn't an error: the page shows what to settle. */
async function mayStop(cwd, args, done, opts = {}) {
  try { await git(cwd, args, { timeout: 120000, ...opts }); } catch (err) {
    if (!midway(cwd)) throw err;
    const n = (await status(cwd)).files.filter((f) => f.kind === 'conflict').length;
    if (n) return `${count(n, 'file')} changed on both sides. Pick what to keep under Changes.`;
    if (err instanceof GitError && /empty/i.test(err.text) && midway(cwd) === 'cherry-pick') { await git(cwd, ['cherry-pick', '--abort']); return 'That commit\'s changes are already here'; }
    throw err;
  }
  return done;
}
export const merge = (dir, b, me) => { const cwd = pathOf(dir); return run(dir, 'Merging', async () => {
  ready(cwd);
  const s = await clean(cwd, 'A merge needs a clean start.');
  if (!s.branch) throw no('This copy isn\'t on a branch');
  let from = '@{u}';
  let name = 'GitHub\'s version';
  if (b.name) { from = `refs/${await branchRef(cwd, b.name)}`; name = String(b.name).trim(); if (name === s.branch) throw no('That\'s the branch you\'re on'); } else if (!s.known) throw no('This branch isn\'t on GitHub yet');
  const n = Number(await git(cwd, ['rev-list', '--count', from, '--not', 'HEAD']));
  if (!n) return `${s.branch} already has everything from ${name}`;
  const who = await identity(cwd, me);
  if (b.squash) {
    try { await git(cwd, [...who, 'merge', '--squash', from], { timeout: 120000 }); } catch (err) {
      await git(cwd, ['reset', '--merge']);
      if (err instanceof GitError && /conflict/i.test(err.text)) throw no('The same lines changed on both branches, so it can\'t go in as one commit. Merge it the normal way.');
      throw err;
    }
    if (await git(cwd, ['diff', '--cached', '--quiet']).then(() => true, () => false)) return `${s.branch} already has everything from ${name}`;
    await git(cwd, [...who, 'commit', '--quiet', '-m', `Merge ${name} as one commit`]);
    return `Added ${name} to ${s.branch} as one commit`;
  }
  return mayStop(cwd, [...who, 'merge', '--no-edit', '-m', b.name ? `Merge ${name} into ${s.branch}` : `Merge GitHub's ${s.branch}`, from], `Merged ${name} into ${s.branch}`);
}); };
export const rebase = (dir, b, me) => { const cwd = pathOf(dir); return run(dir, 'Rebasing', async () => {
  ready(cwd);
  const s = await clean(cwd, 'A rebase needs a clean start.');
  if (!s.branch) throw no('This copy isn\'t on a branch');
  const onto = `refs/${await branchRef(cwd, b.name)}`;
  const list = (await git(cwd, ['rev-list', '--parents', 'HEAD', '--not', onto])).trim().split('\n').filter(Boolean).map((l) => l.split(' '));
  if (list.some((l) => l.length > 2)) throw no('There\'s a merge among those commits. Merge the branch instead.');
  const mine = new Set((await git(cwd, ['rev-list', 'HEAD', '--not', '--remotes'])).trim().split('\n'));
  if (list.some((l) => !mine.has(l[0]))) throw no('Some of this branch\'s commits are already on GitHub, and a rebase would change them. Merge instead.');
  return mayStop(cwd, [...await identity(cwd, me), 'rebase', onto], `${s.branch} now starts from the newest ${String(b.name).trim()}`);
}); };

/** Settles one file: keep one side, or save what you typed. In a rebase git calls your side "theirs". */
export const settle = (dir, b) => { const cwd = pathOf(dir); return run(dir, 'Saving', async () => {
  const path = String(b.path || '');
  const s = await status(cwd);
  if (!s.files.some((f) => f.path === path && f.kind === 'conflict')) throw no('That one is settled already', 404);
  if (typeof b.text === 'string') {
    if (/^(<{7}|>{7})( |$)/m.test(b.text)) throw no('The marks like <<<<<<< are still in there. Take them out, with the lines you don\'t want.', 400);
    const st = await lstat(join(cwd, path)).catch(() => null);
    if (!st || !st.isFile()) throw no('Pick one side for this file');
    await writeFile(join(cwd, path), b.text);
    await git(cwd, ['add', '--', path]);
    return 'Settled';
  }
  if (!['mine', 'theirs'].includes(b.keep)) throw no('Pick a side', 400);
  const swap = midway(cwd) === 'rebase';
  const side = (b.keep === 'mine') !== swap ? 'ours' : 'theirs';
  const there = await git(cwd, ['ls-files', '--unmerged', '-z', '--', path]).then((t) => t.split('\0').some((l) => l.split('\t')[0].endsWith(side === 'ours' ? ' 2' : ' 3')));
  if (there) { await git(cwd, ['checkout', `--${side}`, '--', path]); await git(cwd, ['add', '--', path]); } else await git(cwd, ['rm', '--quiet', '--force', '--', path]); // that side had deleted it
  return 'Settled';
}); };
export const finish = (dir, _b, me) => { const cwd = pathOf(dir); return run(dir, 'Finishing', async () => {
  const op = midway(cwd);
  if (!op) throw no('There\'s nothing to finish');
  if ((await status(cwd)).files.some((f) => f.kind === 'conflict')) throw no('Settle every file first');
  const who = await identity(cwd, me);
  if (op === 'merge') { await git(cwd, [...who, 'commit', '--quiet', '--no-edit', '--cleanup=strip']); return 'Merged'; }
  // Everything kept as it was: that step has nothing left to add
  const nothing = await git(cwd, ['diff', '--cached', '--quiet', 'HEAD']).then(() => true, () => false);
  return mayStop(cwd, [...who, op, nothing ? '--skip' : '--continue'], 'All done');
}); };
export const cancel = (dir) => { const cwd = pathOf(dir); return run(dir, 'Cancelling', async () => {
  const op = midway(cwd);
  if (!op) throw no('There\'s nothing to cancel');
  await git(cwd, [op, '--abort']);
  return 'Everything is back to how it was';
}); };

/* ---------- commits ---------- */

/** Commits some lines of some files. The commit is put together in a copy of git's index, next to the real one. */
export const commitLines = (dir, b, me) => { const cwd = pathOf(dir); return run(dir, 'Committing', async () => {
  const text = String(b.message || '').trim().slice(0, 5000);
  if (!text) throw no('Write a short message about what changed', 400);
  ready(cwd);
  const s = await status(cwd);
  if (!s.branch) throw no('This copy isn\'t on a branch, so a commit would get lost');
  if (s.files.some((f) => f.kind === 'conflict')) throw no('Some files changed on both sides. Settle those first.');
  const parts = Array.isArray(b.parts) ? b.parts : [];
  const files = Array.isArray(b.files) ? b.files : [];
  const there = new Set(s.files.map((f) => f.path));
  const all = [...files, ...parts.map((p) => p && p.path)];
  if (!parts.length || all.some((p) => typeof p !== 'string' || !there.has(p)) || new Set(all).size !== all.length) throw no('The files changed in the meantime. Look at the list again.');
  const index = join(cwd, '.git', 'signalbox-index');
  const env = { GIT_INDEX_FILE: index };
  try {
    await copyFile(join(cwd, '.git', 'index'), index);
    await git(cwd, ['read-tree', 'HEAD'], { env });
    if (files.length) await git(cwd, ['add', '--all', '--pathspec-from-file=-', '--pathspec-file-nul'], { env, input: files.join('\0') });
    for (const p of parts) {
      const d = await fileDiff(cwd, p.path);
      const parsed = parseDiff(d.text);
      const lines = Array.isArray(p.lines) ? p.lines.filter((n) => Number.isInteger(n) && n >= 0 && n < parsed.lines) : [];
      if (parsed.id !== p.id) throw no(`${p.path} changed in the meantime. Look at it again.`);
      if (!parsed.pick || d.whole || !lines.length) throw no(`${p.path} can only be committed as a whole`);
      const head = d.text.slice(0, d.text.indexOf('\n@@') + 1);
      await git(cwd, ['apply', '--cached', '--recount', '--whitespace=nowarn', '-'], { env, input: head + pickLines(parsed, lines) });
    }
    await git(cwd, [...await identity(cwd, me), 'commit', '--quiet', '-m', text], { env });
  } finally { await rm(index, { force: true }); await rm(`${index}.lock`, { force: true }); }
  // The real index still has these files as they were before the commit
  await git(cwd, ['reset', '--quiet', '--pathspec-from-file=-', '--pathspec-file-nul'], { input: all.join('\0') });
  return `Committed parts of ${count(all.length, 'file')}`;
}); };

async function lastOne(cwd, what) {
  ready(cwd);
  const s = await status(cwd);
  if (s.empty || !s.branch) throw no('There\'s no commit to change');
  const id = await exists(cwd, 'HEAD');
  if (!await onlyHere(cwd, id)) throw no(`Your last commit is already on GitHub, so it can't be ${what}. Revert it instead.`);
  if (s.files.some((f) => f.kind === 'conflict')) throw no('Some files changed on both sides. Settle those first.');
  return { s, up: await parents(cwd, id) };
}
export const undo = (dir) => { const cwd = pathOf(dir); return run(dir, 'Undoing', async () => {
  const { up } = await lastOne(cwd, 'undone');
  if (up.length !== 1) throw no(up.length ? 'Your last commit is a merge, and those can\'t be undone here' : 'That\'s the first commit, so there\'s nothing before it');
  const message = (await git(cwd, ['log', '-1', '--format=%B'])).trim();
  await git(cwd, ['reset', '--soft', up[0]]);
  return { text: 'Undone. Its changes are back under Changes.', commitMessage: message };
}); };
export const amend = (dir, b, me) => { const cwd = pathOf(dir); return run(dir, 'Changing the commit', async () => {
  const text = String(b.message || '').trim().slice(0, 5000);
  if (!text) throw no('Write a short message about what changed', 400);
  const { s } = await lastOne(cwd, 'changed');
  const files = Array.isArray(b.files) ? b.files : [];
  if (files.some((p) => !s.files.some((f) => f.path === p))) throw no('The files changed in the meantime. Look at the list again.');
  const input = files.join('\0');
  const fresh = s.files.filter((f) => f.kind === 'new' && files.includes(f.path)).map((f) => f.path).join('\0');
  if (fresh) await git(cwd, ['add', '--pathspec-from-file=-', '--pathspec-file-nul'], { input: fresh });
  await git(cwd, [...await identity(cwd, me), 'commit', '--quiet', '--amend', '--only', '-m', text, ...(files.length ? ['--pathspec-from-file=-', '--pathspec-file-nul'] : [])], { input });
  return files.length ? `Added ${count(files.length, 'file')} to your last commit` : 'Changed your last commit\'s message';
}); };
export const revert = (dir, b, me) => { const cwd = pathOf(dir); return run(dir, 'Reverting', async () => {
  ready(cwd);
  const s = await clean(cwd, 'A revert needs a clean start.');
  if (!s.branch) throw no('This copy isn\'t on a branch');
  const id = await commitOf(cwd, b.commit);
  const many = (await parents(cwd, id)).length > 1;
  return mayStop(cwd, [...await identity(cwd, me), 'revert', '--no-edit', ...(many ? ['--mainline', '1'] : []), id], 'Made a new commit that takes those changes out again');
}); };
export const copyTo = (dir, b, me) => { const cwd = pathOf(dir); return run(dir, 'Copying the commit', async () => {
  ready(cwd);
  const s = await clean(cwd, 'Copying a commit needs a clean start.');
  const id = await commitOf(cwd, b.commit);
  const ref = await branchRef(cwd, b.name);
  const name = String(b.name).trim();
  if (name === s.branch) throw no('That\'s the branch you\'re on');
  const many = (await parents(cwd, id)).length > 1;
  const who = await identity(cwd, me);
  await go(cwd, me, {}, ref.startsWith('heads/') ? ['--no-guess', '--end-of-options', name] : ['--track', '-c', name, `refs/${ref}`]);
  return mayStop(cwd, [...who, 'cherry-pick', ...(many ? ['--mainline', '1'] : []), id], `Copied it to ${name}, and you're on that branch now`);
}); };
/** Goes back to an earlier commit of the ones that aren't on GitHub. What came after it goes back under Changes. */
export const resetTo = (dir, b) => { const cwd = pathOf(dir); return run(dir, 'Going back', async () => {
  const { s } = await lastOne(cwd, 'undone');
  const id = await commitOf(cwd, b.commit);
  const between = (await git(cwd, ['rev-list', `${id}..HEAD`])).trim().split('\n').filter(Boolean);
  const mine = new Set((await git(cwd, ['rev-list', 'HEAD', '--not', '--remotes'])).trim().split('\n'));
  if (!between.length || !await git(cwd, ['merge-base', '--is-ancestor', id, 'HEAD']).then(() => true, () => false)) throw no(`That commit isn't an earlier one on ${s.branch}`);
  if (between.some((x) => !mine.has(x))) throw no('Some commits after that one are already on GitHub. Revert them instead.');
  await git(cwd, ['reset', '--quiet', '--mixed', id]);
  return `Went back. The changes of ${commits(between.length)} are under Changes.`;
}); };

/** Moves a commit one place, or joins it with the one before it. Only for commits that aren't on GitHub. */
export const rearrange = (dir, b, me) => { const cwd = pathOf(dir); return run(dir, 'Rearranging', async () => {
  ready(cwd);
  const s = await clean(cwd, 'This needs a clean start.');
  if (!s.branch) throw no('This copy isn\'t on a branch');
  const id = await commitOf(cwd, b.commit);
  // Oldest first, and only the row of single-parent commits at the end
  const list = (await git(cwd, ['rev-list', '--reverse', '--topo-order', '--parents', 'HEAD', '--not', '--remotes'])).trim().split('\n').filter(Boolean).map((l) => l.split(' '));
  const at = list.findIndex((l) => l[0] === id);
  if (at < 0) throw no('That commit is already on GitHub, so it stays as it is');
  const other = b.how === 'later' ? at + 1 : at - 1;
  if (!['later', 'earlier', 'join'].includes(b.how)) throw no('Unknown action', 400);
  if (other < 0 || other >= list.length) throw no('There\'s no other commit there that\'s only on the server');
  const from = Math.min(at, other);
  if (list.slice(from).some((l) => l.length !== 2)) throw no('There\'s a merge among those commits, so their order stays');
  const order = list.slice(from).map((l) => l[0]);
  if (b.how !== 'join') order.splice(0, 2, order[1], order[0]);
  const who = await identity(cwd, me);
  const was = await exists(cwd, 'HEAD');
  try {
    await git(cwd, ['switch', '--quiet', '--detach', list[from][1]], { timeout: 120000 });
    for (const [i, c] of order.entries()) {
      if (b.how === 'join' && i === 1) {
        const [first, second] = await Promise.all(order.slice(0, 2).map((x) => git(cwd, ['log', '-1', '--format=%B', x])));
        await git(cwd, [...who, 'cherry-pick', '--no-commit', c]);
        await git(cwd, [...who, 'commit', '--quiet', '--amend', '-m', String(b.message || '').trim().slice(0, 5000) || `${first.trim()}\n\n${second.trim()}`]);
      } else await git(cwd, [...who, 'cherry-pick', '--allow-empty', c]);
    }
    if (await exists(cwd, `refs/heads/${s.branch}`) !== was) throw no('The branch changed in the meantime');
    await git(cwd, ['switch', '--quiet', '--force-create', s.branch, 'HEAD']);
  } catch (err) {
    // The branch itself was never touched
    await git(cwd, ['cherry-pick', '--abort']).catch(() => {});
    await git(cwd, ['reset', '--quiet', '--merge']).catch(() => {});
    await git(cwd, ['switch', '--quiet', '--end-of-options', s.branch]);
    if (err instanceof GitError && /conflict/i.test(err.text)) throw no('Those commits change the same lines, so they can\'t be swapped. Nothing was changed.');
    throw err;
  }
  return b.how === 'join' ? 'Joined the two commits into one' : 'Moved it';
}); };

/* ---------- changes ---------- */

async function some(cwd, paths) {
  const s = await status(cwd);
  if (s.empty) throw no('Make a first commit before this');
  if (s.files.some((f) => f.kind === 'conflict')) throw no('Some files changed on both sides. Settle those first.');
  if (!Array.isArray(paths) || !paths.length) throw no('Pick at least one file', 400);
  if (paths.some((p) => !s.files.some((f) => f.path === p))) throw no('The files changed in the meantime. Look at the list again.');
  return paths;
}
export const aside = (dir, b, me) => { const cwd = pathOf(dir); return run(dir, 'Putting aside', async () => {
  ready(cwd);
  const paths = await some(cwd, b.files);
  await putAside(cwd, me, b.discard ? `Discarded: ${paths.slice(0, 3).join(', ')}${paths.length > 3 ? ` and ${paths.length - 3} more` : ''}` : String(b.message || '').trim().replace(/\s+/g, ' ').slice(0, 200) || count(paths.length, 'file'), paths);
  return b.discard ? 'Discarded. You can still get it back under Put aside.' : `Put ${count(paths.length, 'file')} aside`;
}); };
async function stashNo(cwd, v) {
  const id = sha(v);
  const n = (await git(cwd, ['stash', 'list', '--format=%H'])).trim().split('\n').indexOf(id);
  if (n < 0) throw no('That isn\'t there any more', 404);
  return `stash@{${n}}`;
}
export const bringBack = (dir, b) => { const cwd = pathOf(dir); return run(dir, 'Bringing back', async () => {
  ready(cwd);
  const ref = await stashNo(cwd, b.id);
  if ((await status(cwd)).files.some((f) => f.kind === 'conflict')) throw no('Some files changed on both sides. Settle those first.');
  try { await git(cwd, ['stash', 'pop', '--quiet', ref], { timeout: 120000 }); } catch (err) {
    // Newer versions of Git don't say why with --quiet, so look at the files instead
    if ((await status(cwd)).files.some((f) => f.kind === 'conflict')) return 'Some of it clashes with newer changes. Pick what to keep under Changes. It also stays under Put aside.';
    if (err instanceof GitError && /already exists, no checkout/i.test(err.text)) throw no('A new file with the same name is in the way. Commit or put that aside first.');
    throw err;
  }
  return 'Your changes are back';
}); };
export const dropAside = (dir, b) => { const cwd = pathOf(dir); return run(dir, 'Deleting', async () => {
  await git(cwd, ['stash', 'drop', '--quiet', await stashNo(cwd, b.id)]);
  return 'Deleted for good';
}); };
export const ignore = (dir, b) => { const cwd = pathOf(dir); return run(dir, 'Ignoring', async () => {
  const path = String(b.path || '');
  const f = (await status(cwd)).files.find((x) => x.path === path);
  if (!f || f.kind !== 'new') throw no('Git already keeps track of that file, so ignoring it does nothing');
  if (/[\n\r]/.test(path)) throw no('That name can\'t go in .gitignore');
  const at = join(cwd, '.gitignore');
  const st = await lstat(at).catch(() => null);
  if (st && !st.isFile()) throw no('.gitignore isn\'t a normal file here');
  const was = st ? await readFile(at) : Buffer.alloc(0);
  const line = `/${path.replace(/[\\*?[\]]/g, '\\$&').replace(/ +$/, (m) => '\\ '.repeat(m.length))}`;
  await writeFile(at, Buffer.concat([was, Buffer.from(`${was.length && was[was.length - 1] !== 10 ? '\n' : ''}${line}\n`)]));
  return `Git ignores ${path} from now on`;
}); };

/* ---------- pull requests and remotes ---------- */

export const tryPull = (dir, b, me) => { const cwd = pathOf(dir); return run(dir, 'Getting the pull request', async () => {
  ready(cwd);
  if (!/^\d{1,8}$/.test(String(b.number))) throw no('Unknown pull request', 400);
  const remote = await remoteOf(cwd, '');
  if (!remote) throw no('This repo has no remote');
  const name = `pull-request-${b.number}`;
  await git(cwd, ['fetch', '--no-recurse-submodules', '--no-tags', '--end-of-options', remote, `refs/pull/${b.number}/head`], { net: true, timeout: NETWORK_MS });
  const id = await exists(cwd, 'FETCH_HEAD');
  const had = await exists(cwd, `refs/heads/${name}`);
  if (!had) return `On ${name} now${await go(cwd, me, b, ['--no-track', '-c', name, id])}`;
  const more = await go(cwd, me, b, ['--no-guess', name]);
  await git(cwd, ['merge', '--ff-only', id], { timeout: 120000 }).catch(() => { throw no(`${name} has other commits than the pull request. Delete that branch and try again.`); });
  return `On the newest ${name} now${more}`;
}); };
/** Points the copy at another repo on GitHub, or a new one. */
export const setRemote = (dir, b) => { const cwd = pathOf(dir); return run(dir, 'Saving', async () => {
  const url = String(b.url || '').trim();
  const name = githubName(url) || (/^[\w.-]+\/[\w.-]+$/.test(url) ? url : '');
  if (!name) throw no('Enter a repo on GitHub, like owner/name', 400);
  const remote = await remoteOf(cwd, '');
  await git(cwd, remote ? ['remote', 'set-url', '--end-of-options', remote, `${host()}/${name}.git`] : ['remote', 'add', 'origin', `${host()}/${name}.git`]);
  hubTags.delete(dir);
  await fetchNow(cwd);
  return `Connected to ${name}`;
}); };
