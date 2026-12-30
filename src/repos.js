// Git repos in a folder on the server (/repos in the container): what state each one is in, and
// fetch, pull, commit, push and clone. The work is done by the git program itself.
//
// - Only folders found directly in /repos, or one level deeper, can be used, and only by admins.
// - The GitHub token is handed to git through its environment, for github.com only. It's never in a
//   command line, in a repo's settings, or in anything sent to the browser.
// - Nothing here can throw work away: a pull never overwrites changed files, a push is never forced.
// - Hooks don't run, so a repo can't start programs inside SignalBox.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { accessSync, constants, existsSync, lstatSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { configDir } from './store.js';
import { UpstreamError } from './util.js';
import { svc } from './services/catalog.js';

const GIT = process.env.SB_GIT || 'git';
// A folder of your own, if there is one. Otherwise the copies go in SignalBox's data folder, so there's nothing to set up.
const OWN = process.env.SB_REPOS_MOUNT || '/repos'; // the tests use another one
export const inData = () => !process.env.SB_REPOS_DIR && !isDir(OWN);
export const root = () => process.env.SB_REPOS_DIR || (isDir(OWN) ? OWN : join(configDir, 'repos'));
export const host = () => (process.env.SB_GITHUB_GIT || 'https://github.com').replace(/\/+$/, ''); // the tests use a pretend one
export const NETWORK_MS = 15 * 60000;
const ANSWER_MS = Number(process.env.SB_GIT_ANSWER_MS) || 20000; // a job longer than this goes on in the background
const REFETCH_MS = 15 * 60000;
const MAX_FILES = 300;
const MAX_REPOS = 60;

/* ---------- running git ---------- */

function environment(withToken) {
  const conf = [
    ['safe.directory', '*'], // the folder usually belongs to somebody else than SignalBox's own user
    ['core.hooksPath', '/dev/null'], ['core.fsmonitor', 'false'], ['core.quotePath', 'false'],
    ['protocol.ext.allow', 'never'], ['credential.helper', ''], ['gc.autoDetach', 'false'],
    ['http.lowSpeedLimit', '1000'], ['http.lowSpeedTime', '60'],
    ['commit.gpgSign', 'false'], ['submodule.recurse', 'false'],
    // There are no SSH keys in here, so GitHub's SSH addresses go over https with the token
    [`url.${host()}/.insteadOf`, 'git@github.com:'], [`url.${host()}/.insteadOf`, 'ssh://git@github.com/'],
  ];
  const s = withToken ? svc('github') : null; // only what talks to GitHub gets it, not what touches the files
  if (s && s.key) conf.push([`http.${host()}/.extraHeader`, `Authorization: Basic ${Buffer.from(`x-access-token:${s.key}`).toString('base64')}`]);
  const env = {
    PATH: process.env.PATH, HOME: '/nonexistent', LC_ALL: 'C', TZ: process.env.TZ || 'UTC',
    GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: 'false', GIT_SSH_COMMAND: 'false', GIT_EDITOR: 'true', GIT_PAGER: 'cat',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_LITERAL_PATHSPECS: '1', GIT_CONFIG_COUNT: String(conf.length),
  };
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy', 'SSL_CERT_FILE']) if (process.env[k]) env[k] = process.env[k];
  conf.forEach(([k, v], i) => { env[`GIT_CONFIG_KEY_${i}`] = k; env[`GIT_CONFIG_VALUE_${i}`] = v; });
  return env;
}

export class GitError extends Error {
  constructor(text) { super('git failed'); this.text = text; }
}

export function git(cwd, args, { timeout = 20000, input = null, net = false, env = {} } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(GIT, args, { cwd, env: { ...environment(net), ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [];
    let size = 0;
    let err = '';
    let late = false;
    const t = setTimeout(() => { late = true; p.kill('SIGTERM'); }, timeout);
    p.on('error', (e) => { clearTimeout(t); reject(new UpstreamError(e.code === 'ENOENT' ? 'Git isn\'t installed where SignalBox runs' : 'Git didn\'t start', 500)); });
    p.stdout.on('data', (d) => { size += d.length; if (size < 16 * 1024 * 1024) out.push(d); });
    p.stderr.on('data', (d) => { err = (err + d).slice(-8000); });
    p.stdin.on('error', () => {});
    p.stdin.end(input || '');
    p.on('close', (code) => {
      clearTimeout(t);
      const text = Buffer.concat(out).toString('utf8');
      if (late) reject(new UpstreamError('Git took too long, so SignalBox stopped it', 504));
      else if (code === 0) resolve(text);
      else reject(new GitError(`${err}\n${text}`));
    });
  });
}
export const maybe = (p, otherwise = '') => p.then((v) => v.trim(), () => otherwise);

/** What git said, as a sentence that says what to do. */
export function plain(err) {
  if (!(err instanceof GitError)) return err;
  const t = err.text;
  const say = (m, status = 409) => new UpstreamError(m, status);
  if (/without `?workflows?`? (scope|permission)/i.test(t)) return say('GitHub didn\'t take it because a file in .github/workflows changed. Give the token Workflows: Read and write.');
  if (/protected branch|GH006|GH013|repository rule violations/i.test(t)) return say('GitHub didn\'t take it: this branch or tag is protected');
  if (/push protection|GH009/i.test(t)) return say('GitHub didn\'t take it because it looks like there\'s a password or key in one of the commits');
  if (/file size limit|GH001/i.test(t)) return say('GitHub didn\'t take it: a file is over 100 MB');
  if (/non-fast-forward|fetch first|\[rejected\]/i.test(t)) return say('GitHub has commits this copy doesn\'t have yet. Pull first.');
  if (/would be overwritten/i.test(t)) return say('Some files with changes of yours would be overwritten. Commit them first, or put them aside.');
  if (/index\.lock|cannot lock ref|unable to create .*\.lock/i.test(t) && /exist/i.test(t)) return say('Another Git program is busy in this folder. Try again in a moment.');
  if (/error: 403|permission to .* denied|write access .* not granted/i.test(t)) return say('GitHub said no. Give the token Contents: Read and write for this repo.');
  if (/repository .*not found|error: 404/i.test(t)) return say('GitHub can\'t find that repo, or the token isn\'t allowed to see it');
  if (/authentication failed|could not read (username|password)|terminal prompts disabled|error: 401/i.test(t)) return say('The token wasn\'t accepted for this repo');
  if (/could not resolve host|failed to connect|connection (timed out|refused)|low speed|early eof|hung up/i.test(t)) return say('The connection to GitHub failed. Try again in a moment.', 504);
  if (/already exists/i.test(t) && /tag|branch/i.test(t)) return say('There\'s already one with that name');
  if (/is not fully merged/i.test(t)) return say('That branch has commits that are nowhere else');
  if (/nothing to commit|nothing added to commit|previous cherry-pick is now empty/i.test(t)) return say('There\'s nothing new in that');
  if (/no space left/i.test(t)) return say('The server\'s disk is full', 507);
  if (/permission denied|read-only file system|insufficient permission/i.test(t)) return say(`SignalBox can't write in that folder. On the server, make user 10001 its owner.`);
  if (/could not read from remote repository|unable to fork|cannot run/i.test(t)) return say('SignalBox can only reach this repo\'s remote over https');
  const line = t.split('\n').map((l) => l.trim()).find((l) => /^(fatal|error):/i.test(l)) || '';
  return say(line ? `Git says: ${line.replace(/^(fatal|error):\s*/i, '').replace(/\/\/[^/\s@]+@/g, '//').slice(0, 200)}` : 'Git couldn\'t do that');
}

/* ---------- finding repos ---------- */

const isDir = (p) => { try { return lstatSync(p).isDirectory(); } catch { return false; } };
const canWrite = (p) => { try { accessSync(p, constants.W_OK); return true; } catch { return false; } };
const names = (p) => { try { return readdirSync(p).filter((n) => !n.startsWith('.') && isDir(join(p, n))).sort((a, b) => a.localeCompare(b)); } catch { return []; } };

/** Every repo in the folder, as a path relative to it. */
export function list() {
  const found = [];
  for (const a of names(root())) {
    if (isDir(join(root(), a, '.git'))) { found.push(a); continue; }
    for (const b of names(join(root(), a))) if (isDir(join(root(), a, b, '.git'))) found.push(`${a}/${b}`);
  }
  return found.slice(0, MAX_REPOS);
}
export function folder() {
  const own = inData();
  if (own) try { mkdirSync(root(), { recursive: true, mode: 0o700 }); } catch { /* it says so below */ }
  return { there: isDir(root()), writable: canWrite(root()), inData: own };
}
/** Copies that were cut short by a restart, and half-deleted ones */
async function sweep() {
  if (jobs.size) return;
  let left = [];
  try { left = readdirSync(root()).filter((n) => /^\.signalbox-[0-9a-f]{12}$/.test(n)); } catch { /* no folder */ }
  for (const n of left) await rm(join(root(), n), { recursive: true, force: true }).catch(() => {});
}

export function pathOf(dir) {
  if (!list().includes(String(dir))) throw new UpstreamError('That repo isn\'t on the server any more', 404);
  return join(root(), dir);
}

/** "owner/name" when a remote is on GitHub. */
export function githubName(url) {
  const m = /^(?:https?:\/\/(?:[^/@]*@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url);
  if (m) return m[1];
  const own = `${host()}/`;
  return url.startsWith(own) ? url.slice(own.length).replace(/(\.git)?\/?$/, '') : '';
}

/* ---------- state ---------- */

/** The answer of `git status --porcelain=v2 --branch -z`. */
export function parseStatus(text) {
  const s = { branch: '', upstream: '', ahead: 0, behind: 0, known: false, empty: false, files: [] };
  for (const line of text.split('\0')) {
    if (line.startsWith('# branch.oid')) s.empty = line.endsWith('(initial)');
    else if (line.startsWith('# branch.head ')) s.branch = line.slice(14) === '(detached)' ? '' : line.slice(14);
    else if (line.startsWith('# branch.upstream ')) s.upstream = line.slice(18);
    else if (line.startsWith('# branch.ab ')) { const m = /\+(\d+) -(\d+)/.exec(line); if (m) { s.ahead = Number(m[1]); s.behind = Number(m[2]); s.known = true; } }
    else if (line.startsWith('? ')) s.files.push({ path: line.slice(2), kind: 'new' });
    else if (/^[1u] /.test(line)) {
      const parts = line.split(' ');
      const path = parts.slice(line[0] === '1' ? 8 : 10).join(' ');
      s.files.push({ path, kind: line[0] === 'u' ? 'conflict' : parts[1].includes('D') ? 'deleted' : parts[1][0] === 'A' ? 'new' : 'changed' });
    }
  }
  return s;
}
// Files that often hold passwords or keys: the page leaves them unticked
const SECRET = /(^|\/)(\.env(\.(?!example$|sample$|template$)[^/]*)?|id_(rsa|dsa|ecdsa|ed25519)|\.netrc|\.npmrc|\.pgpass|credentials(\.json)?|secrets?\.(ya?ml|json|env|txt)|[^/]*\.(pem|key|pfx|p12|kdbx|env))$/i;
export const looksSecret = (p) => SECRET.test(p);

const jobs = new Map(); // dir -> what git is doing there, for the page
const quiet = new Map(); // dir -> a fetch SignalBox started by itself. Anything you press waits for it.
const failed = new Map(); // dir -> what went wrong after the page stopped waiting
const fetchTried = new Map(); // dir -> when a fetch by itself was last tried

export const status = (cwd) => git(cwd, ['--no-optional-locks', 'status', '--porcelain=v2', '--branch', '-z', '--no-renames', '--untracked-files=all']).then(parseStatus);
/** What git is in the middle of, if it stopped for you: merge, rebase, cherry-pick or revert. */
export function midway(cwd) {
  const has = (f) => existsSync(join(cwd, '.git', f));
  return has('rebase-merge') || has('rebase-apply') ? 'rebase' : has('MERGE_HEAD') ? 'merge' : has('CHERRY_PICK_HEAD') ? 'cherry-pick' : has('REVERT_HEAD') ? 'revert' : '';
}
export async function remoteOf(cwd, branch) {
  const r = branch ? await maybe(git(cwd, ['config', '--get', `branch.${branch}.remote`])) : '';
  if (r && r !== '.') return r;
  const all = (await maybe(git(cwd, ['remote']))).split('\n').filter(Boolean);
  return all.includes('origin') ? 'origin' : all[0] || '';
}
const parseLog = (t) => t.split('\0').map((r) => r.replace(/^\n/, '')).filter(Boolean).map((r) => { const [id, at, by, title] = r.split('\x1f'); return { id, at: Number(at) * 1000, by: by.slice(0, 80), title: (title || '').slice(0, 200) }; });
const log = (cwd, ...args) => maybe(git(cwd, ['log', '-z', '--format=%h%x1f%ct%x1f%an%x1f%s', ...args, '--'])).then(parseLog);

/** One repo as the page shows it. `full` adds the changed files and the commits waiting each way. */
export async function state(dir, full = false) {
  const cwd = pathOf(dir);
  const job = jobs.get(dir);
  const base = { dir, busy: job || '', error: failed.get(dir) || '' };
  let s;
  try { s = await status(cwd); } catch (err) { return { ...base, broken: true, name: '', error: plain(err).message }; }
  const remote = await remoteOf(cwd, s.branch);
  const [url, last] = await Promise.all([remote ? maybe(git(cwd, ['remote', 'get-url', '--', remote])) : '', s.empty ? [] : log(cwd, '-1')]);
  let fetchedAt = 0;
  try { fetchedAt = statSync(join(cwd, '.git', 'FETCH_HEAD')).mtimeMs; } catch { /* never fetched */ }
  const out = {
    ...base, name: githubName(url), remote: !!remote, branch: s.branch, upstream: s.known ? s.upstream : '', ahead: s.ahead, behind: s.behind, empty: s.empty,
    changed: s.files.length, conflicts: s.files.filter((f) => f.kind === 'conflict').length, midway: midway(cwd), writable: canWrite(cwd) && canWrite(join(cwd, '.git')), last: last[0] || null, fetchedAt,
  };
  if (!full) return out;
  // A branch that isn't on GitHub yet: every commit no branch there has
  const [outgoing, incoming, here] = await Promise.all([s.empty || (s.known && !s.ahead) ? [] : s.known ? log(cwd, '-20', '@{u}..HEAD') : log(cwd, '-20', 'HEAD', '--not', '--remotes'),
    s.behind ? log(cwd, '-20', 'HEAD..@{u}') : [], s.known || s.empty ? '' : maybe(git(cwd, ['rev-list', '--count', 'HEAD', '--not', '--remotes']))]);
  return { ...out, files: s.files.slice(0, MAX_FILES).map((f) => ({ ...f, secret: looksSecret(f.path) })), outgoing, incoming, waiting: s.known ? s.ahead : Number(here) || 0 };
}

/** Every repo on the server. Ones that haven't asked GitHub for a while do that now, for the next time the page looks. */
export async function all() {
  const dirs = list();
  const out = [];
  for (let i = 0; i < dirs.length; i += 6) out.push(...await Promise.all(dirs.slice(i, i + 6).map((d) => state(d).catch(() => null))));
  const repos = out.filter(Boolean);
  const stale = repos.filter((r) => r.name && r.writable && !r.busy && Date.now() - Math.max(r.fetchedAt, fetchTried.get(r.dir) || 0) > REFETCH_MS);
  for (const r of stale) fetchTried.set(r.dir, Date.now());
  if (stale.length) (async () => { for (const r of stale) await quietFetch(r.dir); })();
  return repos;
}
async function quietFetch(dir) {
  if (jobs.has(dir) || quiet.has(dir)) return;
  const p = (async () => { try { await fetchNow(pathOf(dir)); } catch { /* the Fetch button says why */ } })();
  quiet.set(dir, p);
  await p;
  quiet.delete(dir);
}

/* ---------- doing things ---------- */

async function lock(dir, what, fn) {
  jobs.set(dir, what);
  try { await quiet.get(dir); return await fn(); } catch (err) { throw plain(err); } finally { jobs.delete(dir); }
}

/** Runs a job. A quick one answers with its result; a slow one goes on by itself and the page shows how it ends. */
export async function run(dir, what, fn) {
  if (jobs.has(dir)) throw new UpstreamError(`Git is still busy with ${dir}. Try again in a moment.`, 409);
  failed.delete(dir);
  let waiting = true;
  const job = lock(dir, what, fn);
  job.catch((err) => { if (!waiting) failed.set(dir, err.message); });
  let t;
  const slow = new Promise((r) => { t = setTimeout(() => { waiting = false; r({ running: true, message: `${what}… this one takes a while, so it goes on by itself` }); }, ANSWER_MS); });
  try { return await Promise.race([job.then((m) => (typeof m === 'string' ? { message: m } : { ...m, message: m.text })), slow]); } finally { clearTimeout(t); }
}

export async function fetchNow(cwd) {
  const s = await status(cwd);
  const remote = await remoteOf(cwd, s.branch);
  if (!remote) throw new UpstreamError('This repo has no remote to fetch from', 409);
  await git(cwd, ['fetch', '--prune', '--no-recurse-submodules', '--end-of-options', remote], { timeout: NETWORK_MS, net: true });
  return status(cwd);
}
export const commits = (n) => `${n} commit${n === 1 ? '' : 's'}`;
export const ready = (cwd) => { if (midway(cwd)) throw new UpstreamError('This repo is in the middle of something. Open it, and finish or cancel that first.', 409); };

export const fetch = (dir) => { const cwd = pathOf(dir); return run(dir, 'Fetching', async () => {
  const s = await fetchNow(cwd);
  if (!s.known) return 'Fetched';
  return s.behind ? `${commits(s.behind)} to pull` : 'Nothing new on GitHub';
}); };

export async function fetchAll() {
  const dirs = list();
  const errors = [];
  await Promise.all(dirs.map((d) => fetch(d).catch((err) => errors.push(`${d}: ${err.message}`))));
  if (errors.length) throw new UpstreamError(errors.slice(0, 3).join(' · '), 409);
  return { message: `Fetched ${dirs.length} repo${dirs.length === 1 ? '' : 's'}` };
}

export const pull = (dir, me) => { const cwd = pathOf(dir); return run(dir, 'Pulling', async () => {
  ready(cwd);
  const s = await fetchNow(cwd);
  if (!s.branch) throw new UpstreamError('This copy isn\'t on a branch, so there\'s nothing to pull into', 409);
  if (!s.known) throw new UpstreamError(`${s.branch} isn't on GitHub yet, so there's nothing to pull`, 409);
  if (!s.behind) return 'Already up to date';
  if (!s.ahead) { await git(cwd, ['merge', '--ff-only', '@{u}'], { timeout: 120000 }); return `Pulled ${commits(s.behind)}`; }
  // Both sides have new commits: put the server's own ones on top of GitHub's. They were never pushed, so nobody else has them.
  if (s.files.some((f) => f.kind !== 'new')) throw new UpstreamError('There are new commits on both sides, and changed files here. Commit those first, then pull.', 409);
  if (Number(await git(cwd, ['rev-list', '--count', '--merges', '@{u}..HEAD']))) throw new UpstreamError('There are new commits on both sides, and a merge among yours. Open the repo and use Merge instead.', 409);
  const who = await identity(cwd, me);
  try {
    await git(cwd, [...who, 'rebase', '@{u}'], { timeout: 120000 });
  } catch (err) {
    if (!midway(cwd)) throw err;
    await git(cwd, ['rebase', '--abort']);
    throw new UpstreamError('The same lines changed here and on GitHub, so nothing was pulled. Open the repo and use Merge to pick what to keep.', 409);
  }
  return `Pulled ${commits(s.behind)} and put your ${s.ahead === 1 ? 'commit' : `${s.ahead} commits`} on top`;
}); };

export const push = (dir) => { const cwd = pathOf(dir); return run(dir, 'Pushing', async () => {
  ready(cwd);
  const s = await status(cwd);
  if (!s.branch) throw new UpstreamError('This copy isn\'t on a branch, so there\'s nothing to push', 409);
  if (s.empty) throw new UpstreamError('There are no commits to push yet', 409);
  if (s.known && !s.ahead) return 'Nothing to push';
  const remote = await remoteOf(cwd, s.branch);
  if (!remote) throw new UpstreamError('This repo has no remote to push to', 409);
  // The branch it follows can have another name on GitHub
  const target = s.known ? (await maybe(git(cwd, ['config', '--get', `branch.${s.branch}.merge`]))) || `refs/heads/${s.branch}` : `refs/heads/${s.branch}`;
  await git(cwd, ['push', '--no-recurse-submodules', ...(s.known ? [] : ['--set-upstream']), '--end-of-options', remote, `refs/heads/${s.branch}:${target}`], { timeout: NETWORK_MS, net: true });
  return s.known ? `Pushed ${commits(s.ahead)}` : `Pushed ${s.branch} to GitHub`;
}); };

/** Whose name goes on a commit: the repo's own setting, or the GitHub account the token belongs to. */
export async function identity(cwd, me) {
  const [name, email] = await Promise.all([maybe(git(cwd, ['config', '--get', 'user.name'])), maybe(git(cwd, ['config', '--get', 'user.email']))]);
  const m = name && email ? null : await me();
  return ['-c', `user.name=${name || m.name}`, '-c', `user.email=${email || m.email}`];
}

export const commit = (dir, message, paths, me) => { const cwd = pathOf(dir); return run(dir, 'Committing', async () => {
  const text = String(message || '').trim().slice(0, 5000);
  if (!text) throw new UpstreamError('Write a short message about what changed', 400);
  if (!Array.isArray(paths) || !paths.length) throw new UpstreamError('Pick at least one file', 400);
  ready(cwd);
  const s = await status(cwd);
  if (!s.branch) throw new UpstreamError('This copy isn\'t on a branch, so a commit would get lost', 409);
  if (s.files.some((f) => f.kind === 'conflict')) throw new UpstreamError('Some files changed on both sides. Settle those first.', 409);
  const there = new Set(s.files.map((f) => f.path));
  if (paths.some((p) => typeof p !== 'string' || !there.has(p))) throw new UpstreamError('The files changed in the meantime. Look at the list again.', 409);
  const input = paths.join('\0');
  // `commit --only` takes tracked files as they are now, and leaves out whatever else was staged. New ones have to be added first.
  const fresh = s.files.filter((f) => f.kind === 'new' && paths.includes(f.path)).map((f) => f.path).join('\0');
  const who = await identity(cwd, me);
  if (fresh) await git(cwd, ['add', '--pathspec-from-file=-', '--pathspec-file-nul'], { input: fresh });
  await git(cwd, [...who, 'commit', '--quiet', '--only', '-m', text, '--pathspec-from-file=-', '--pathspec-file-nul'], { input });
  return `Committed ${paths.length} file${paths.length === 1 ? '' : 's'}`;
}); };

export function clone(from) {
  const name = githubName(String(from || '').trim()) || String(from || '').trim();
  if (!/^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(name) || /(^|\/)\.{1,2}($|\/)/.test(name)) throw new UpstreamError('Unknown repo', 400);
  const dir = name.split('/')[1].replace(/^\.+/, '');
  if (!folder().there) throw new UpstreamError('SignalBox can\'t find its repos folder', 409);
  if (!dir || existsSync(join(root(), dir))) throw new UpstreamError(`There's already a folder called ${dir} on the server`, 409);
  const swept = sweep();
  return run(dir, 'Copying', async () => {
    await swept;
    // Cloned under another name first, so half a copy never looks like a repo
    const tmp = join(root(), `.signalbox-${randomBytes(6).toString('hex')}`);
    try {
      await git(root(), ['clone', '--quiet', '--no-recurse-submodules', '--', `${host()}/${name}.git`, tmp], { timeout: NETWORK_MS, net: true });
      await rename(tmp, join(root(), dir));
      fetchTried.set(dir, Date.now()); // it's as new as can be
    } catch (err) {
      await rm(tmp, { recursive: true, force: true }).catch(() => {});
      throw err;
    }
    return `${dir} is on the server now`;
  });
}
/** What would be gone for good with this copy: what isn't on GitHub. */
export async function losses(dir) {
  const cwd = pathOf(dir);
  const n = async (args) => Number(await maybe(git(cwd, args))) || 0;
  const lines = async (args) => (await maybe(git(cwd, args))).split('\n').filter(Boolean).length;
  const [s, ahead, aside, ignored] = await Promise.all([status(cwd), n(['rev-list', '--count', '--branches', 'HEAD', '--not', '--remotes']).then(async (x) => x || n(['rev-list', '--count', '--branches', '--not', '--remotes'])),
    lines(['stash', 'list', '--format=%H']), lines(['ls-files', '--others', '--ignored', '--exclude-standard', '--directory'])]);
  return { changed: s.files.length, commits: ahead, aside, ignored };
}
/** Deletes the copy on the server. What's on GitHub stays there. */
export function remove(dir, sure) { const cwd = pathOf(dir); return run(dir, 'Removing', async () => {
  const l = await losses(dir);
  if (!sure && Object.values(l).some(Boolean)) throw new UpstreamError('This copy has things that aren\'t on GitHub. Tick the box if they can go.', 409);
  const tmp = join(root(), `.signalbox-${randomBytes(6).toString('hex')}`);
  await rename(cwd, tmp).catch(() => { throw new UpstreamError('SignalBox can\'t delete that folder. On the server, make user 10001 its owner.', 409); });
  await rm(tmp, { recursive: true, force: true }).catch(() => {});
  return `${dir} is off the server`;
}); }

/** Clones that aren't a repo yet, and ones that failed after the page stopped waiting. */
export function clones() {
  const have = new Set(list());
  return [...new Set([...jobs.keys(), ...failed.keys()])].filter((d) => !have.has(d)).map((d) => ({ dir: d, busy: jobs.has(d), error: failed.get(d) || '' }));
}
