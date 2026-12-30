// GitHub: your repos, their latest builds and open pull requests, next to the copies of them on the
// server (src/repos.js), where they can be fetched, pulled, committed and pushed.
// Takes the token from signing in with a code (githubsignin.js), or a personal access token. A fine-grained one needs Contents and Actions (read and write) and
// Pull requests (read), plus Workflows (write) to push changes to .github/workflows.

import { links, need, svc } from './catalog.js';
import * as build from './githubbuild.js';
import * as repos from '../repos.js';
import * as work from '../repowork.js';
import * as zipimport from '../zipimport.js';
import * as offline from '../offline.js';
import { num, request, UpstreamError } from '../util.js';
import { base, bearer, cacheSet, safeUrl, str, tested } from './kit.js';

const { remember, clear } = cacheSet();
export const clearCaches = clear;

/** Signed in with a code: that token has no permissions to change, but an organization may keep the app out. */
const signedIn = () => /^gho_/.test((svc('github') || {}).key || '');
const NAME = /^(?!\.{1,2}\/)[\w.-]{1,100}\/(?!\.{1,2}$)[\w.-]{1,100}$/;
const BUILDS_FOR = 10; // how many repos the card asks about builds, to stay far below GitHub's hourly limit

function gh(path, { conn, ...opts } = {}) {
  const s = conn || need('github');
  return request(`${base(s)}${path}`, { service: 'GitHub', timeout: 12000, ...opts, headers: { ...bearer(s.key), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'SignalBox' } });
}

export function test(conn) {
  return tested(async () => {
    const u = await gh('/user', { conn });
    if (!u || !u.login) throw new UpstreamError('That doesn\'t look like GitHub', 400);
    return { version: '', note: `Signed in as ${str(u.login, 40)}` };
  }, { name: 'GitHub', refused: 'GitHub refused that token. It may have expired.' });
}

/** The name and address for commits: GitHub's private address, so a real one never ends up in a public repo. */
const me = remember(3600000, async () => {
  const u = await gh('/user');
  return { name: str(u.name || u.login, 100).replace(/[<>\n]/g, ''), email: `${num(u.id)}+${u.login}@users.noreply.github.com` };
});

const mine = remember(60000, async () => {
  const list = await gh('/user/repos?sort=pushed&per_page=100&affiliation=owner,collaborator,organization_member');
  return (Array.isArray(list) ? list : []).filter((r) => NAME.test(r.full_name)).map((r) => ({
    name: r.full_name, private: !!r.private, archived: !!r.archived, fork: !!r.fork, branch: str(r.default_branch, 100), url: safeUrl(r.html_url),
    pushedAt: Date.parse(r.pushed_at) || 0, open: num(r.open_issues_count), about: str(r.description, 200),
  }));
});

const run = (r) => ({
  id: String(r.id), name: str(r.name, 80), title: str(r.display_title, 160), on: str(r.head_branch, 80), at: Date.parse(r.run_started_at || r.created_at) || 0, url: safeUrl(r.html_url), sha: str(r.head_sha, 40),
  ...build.standing(r), ...(r.status === 'completed' ? {} : { state: 'running' }),
});
let hot = 0; // until when builds may be starting because of something done here
const soon = () => { hot = Date.now() + 180000; clear(); };
const runsNow = remember(8000, async (name) => {
  const r = await gh(`/repos/${name}/actions/runs?per_page=10`);
  return ((r && r.workflow_runs) || []).filter((x) => x.event !== 'pull_request').map(run);
});
const runsThen = remember(120000, (name) => runsNow(name));
/** Two minutes old is fine for the card, unless something is running or was just pushed. */
const runs = async (name) => { if (Date.now() < hot) return runsNow(name); const l = await runsThen(name); return l.some((r) => r.state === 'running') ? runsNow(name) : l; };
const theBuild = remember(4000, (name, id) => build.read(gh, name, id));
/** The newest builds of one repo. A running one says how far it is, which takes a look at its jobs. */
async function newest(name) {
  return Promise.all((await runsNow(name)).slice(0, 5).map(async (r, i) => {
    if (r.state !== 'running' || i > 2) return r;
    const b = await theBuild(name, r.id).catch(() => null);
    return b ? { ...r, state: b.state === 'waiting' ? 'running' : b.state, result: b.result, done: b.jobs.filter((j) => !['running', 'waiting'].includes(j.state)).length, jobs: b.jobs.length } : r;
  }));
}
const known = (name, id) => { if (!NAME.test(String(name)) || !/^\d{1,20}$/.test(String(id))) throw new UpstreamError('Unknown build', 400); };
/** How the newest push went: if it started several builds, the one that needs looking at. */
export function latest(list) {
  if (!list.length) return null;
  const same = list.filter((r) => r.sha === list[0].sha);
  return same.find((r) => r.state === 'failed') || same.find((r) => r.state === 'running') || list[0];
}

export async function card() {
  const [local, hub] = await Promise.all([repos.all(), mine().then((list) => ({ list }), (err) => ({ list: [], error: err.message }))]);
  const known = new Map(hub.list.map((r) => [r.name.toLowerCase(), r]));
  const have = new Set(local.map((r) => r.name.toLowerCase()).filter(Boolean));
  const server = local.map((r) => ({ ...r, hub: known.get(r.name.toLowerCase()) || null }));
  const rest = hub.list.filter((r) => !have.has(r.name.toLowerCase()) && !r.archived);
  const ask = [...server.map((r) => r.hub).filter(Boolean), ...rest].slice(0, BUILDS_FOR);
  const builds = new Map(await Promise.all(ask.map(async (r) => [r.name, latest(await runs(r.name).catch(() => []))])));
  const withBuild = (r) => ({ ...r, build: builds.get(r.name) || null });
  return {
    error: hub.error || '', folder: repos.folder(), clones: repos.clones(), links: links('github'),
    server: server.map((r) => ({ ...r, hub: r.hub ? withBuild(r.hub) : null })), rest: rest.map(withBuild),
  };
}

/** Everything about one repo, for its own window: { dir } on the server, or { name } on GitHub. */
export async function detail({ dir, name }) {
  const local = dir ? await repos.state(String(dir), true) : null;
  const full = local ? local.name : String(name || '');
  if (!full) return { local, hub: null, builds: [], pulls: [] };
  if (!NAME.test(full)) throw new UpstreamError('Unknown repo', 400);
  const [hub, builds, pulls] = await Promise.all([
    mine().then((l) => l.find((r) => r.name.toLowerCase() === full.toLowerCase()) || null, () => null),
    newest(full).catch(() => []),
    gh(`/repos/${full}/pulls?state=open&per_page=10`).then((l) => (Array.isArray(l) ? l : []).map((p) => ({ title: str(p.title, 160), number: num(p.number), by: str(p.user && p.user.login, 40), url: safeUrl(p.html_url) })), () => []),
  ]);
  return { local, hub, builds, pulls };
}

async function rerun(b) {
  const name = String(b.name || '');
  known(name, b.id);
  try {
    await gh(`/repos/${name}/actions/runs/${b.id}/${b.failed ? 'rerun-failed-jobs' : 'rerun'}`, { method: 'POST' });
  } catch (err) {
    if (/answered 403/.test(err.message)) throw new UpstreamError(signedIn() ? 'GitHub said no. Builds older than a month can\'t run again, and an organization may have to let SignalBox in first.' : 'GitHub said no. Give the token Actions: Read and write. Builds older than a month can\'t run again.', 409);
    throw err;
  }
  soon();
  return { message: 'The build is starting again' };
}
async function stop(b) {
  const name = String(b.name || '');
  known(name, b.id);
  try {
    await gh(`/repos/${name}/actions/runs/${b.id}/cancel`, { method: 'POST' });
  } catch (err) {
    if (/answered 409/.test(err.message)) throw new UpstreamError('That build is already done', 409);
    if (/answered 403/.test(err.message)) throw new UpstreamError(signedIn() ? 'GitHub said no. An organization may have to let SignalBox in first.' : 'GitHub said no. Give the token Actions: Read and write.', 409);
    throw err;
  }
  soon();
  return { message: 'Stopping the build' };
}

/** Makes a new repo on GitHub. With { dir } a copy that has no remote yet goes in it, otherwise it's copied to the server. */
async function create(b) {
  const name = String(b.name || '').trim().replace(/\s+/g, '-');
  if (!/^[\w.-]{1,100}$/.test(name) || /^\.{1,2}$/.test(name)) throw new UpstreamError('Use letters, numbers, - and _ for the name', 400);
  if (b.dir) { const s = await repos.state(b.dir); if (s.remote) throw new UpstreamError('This repo already has a place on GitHub', 409); if (s.empty || !s.branch) throw new UpstreamError('Make a first commit before this', 409); }
  let r;
  try {
    r = await gh('/user/repos', { method: 'POST', body: { name, description: str(b.about, 300), private: b.public !== true, auto_init: !b.dir } });
  } catch (err) {
    if (/answered 40[34]/.test(err.message)) throw new UpstreamError(signedIn() ? 'GitHub said no to making a repo' : 'GitHub said no. To make repos, the token needs access to all your repos, and Administration: Read and write.', 409);
    if (/answered 422/.test(err.message)) throw new UpstreamError('GitHub didn\'t take that name. You may already have a repo called that.', 409);
    throw err;
  }
  clear();
  const full = String(r && r.full_name);
  if (!NAME.test(full)) throw new UpstreamError('GitHub sent something unexpected', 502);
  if (!b.dir) { if (!repos.folder().writable) return { message: `Made ${full} on GitHub` }; const c = await clone({ name: full }); return c.running ? c : { message: `Made ${full}, and it's on the server` }; }
  await work.setRemote(b.dir, { url: full });
  const p = await repos.push(b.dir);
  return p.running ? p : { message: `Made ${full} on GitHub and pushed to it` };
}

/** Copies a repo to the server, if SignalBox's own disk has room for it. A folder of your own is yours to look after. */
async function clone(b) {
  const from = String(b.name || '').trim();
  const name = repos.githubName(from) || from;
  if (repos.folder().inData && NAME.test(name)) {
    const r = await gh(`/repos/${name}`).catch(() => null);
    const size = num(r && r.size) * 1024 * 2.5; // GitHub counts the history; the files come on top
    const room = offline.makeRoom(offline.keepFree() + size);
    if (!room.ok) throw new UpstreamError(`Your server's disk doesn't have room for that. It needs about ${offline.gb(size)}, on top of the ${offline.gb(offline.keepFree())} SignalBox keeps free, and has ${offline.gb(room.free)}.`, 507);
  }
  return repos.clone(name);
}

/** What a zip would change, compared with the newest version on GitHub. */
async function zipPlan(b, user) {
  let s = await repos.state(b.dir);
  if (s.remote && s.upstream) {
    await repos.fetch(b.dir);
    s = await repos.state(b.dir);
    if (s.behind && !s.ahead) await repos.pull(b.dir, me);
  }
  return zipimport.plan(user, b.id, b.dir);
}

const DO = {
  fetch: (b) => repos.fetch(b.dir),
  fetchall: () => repos.fetchAll(),
  pull: (b) => repos.pull(b.dir, me),
  push: async (b) => { const r = await repos.push(b.dir); soon(); return r; },
  commit: (b) => repos.commit(b.dir, b.message, b.files, me),
  clone,
  zipplan: zipPlan, zip: (b, user) => zipimport.commit(user, b, me), zipforget: (b, user) => zipimport.forget(user, b.id),
  remove: (b) => repos.remove(b.dir, b.sure === true),
  rerun, stopbuild: stop,
  create,
  tag: async (b) => { const r = await work.tag(b.dir, b, me); soon(); return r; }, pushtag: async (b) => { const r = await work.pushTag(b.dir, b); soon(); return r; }, deltag: (b) => work.deleteTag(b.dir, b),
  switch: (b) => work.switchTo(b.dir, b, me), branch: (b) => work.newBranch(b.dir, b, me), rename: (b) => work.renameBranch(b.dir, b), delbranch: (b) => work.deleteBranch(b.dir, b),
  merge: (b) => work.merge(b.dir, b, me), rebase: (b) => work.rebase(b.dir, b, me), settle: (b) => work.settle(b.dir, b), finish: (b) => work.finish(b.dir, b, me), cancel: (b) => work.cancel(b.dir),
  commitlines: (b) => work.commitLines(b.dir, b, me), undo: (b) => work.undo(b.dir), amend: (b) => work.amend(b.dir, b, me), revert: (b) => work.revert(b.dir, b, me), copyto: (b) => work.copyTo(b.dir, b, me), resetto: (b) => work.resetTo(b.dir, b), rearrange: (b) => work.rearrange(b.dir, b, me),
  aside: (b) => work.aside(b.dir, b, me), bringback: (b) => work.bringBack(b.dir, b), dropaside: (b) => work.dropAside(b.dir, b), ignore: (b) => work.ignore(b.dir, b),
  trypull: (b) => work.tryPull(b.dir, b, me), remote: (b) => work.setRemote(b.dir, b),
};
/** The parts of the repo window that load when they're opened. */
export const look = {
  diff: (q) => work.diff(q.get('dir'), { path: q.get('path'), commit: q.get('commit') }),
  history: (q) => work.history(q.get('dir'), { skip: q.get('skip'), branch: q.get('branch') || '' }),
  losses: (q) => repos.losses(q.get('dir')),
  refs: (q) => work.refs(q.get('dir')),
  builds: async (q) => { known(q.get('name'), 1); return { builds: await newest(q.get('name')) }; },
  build: (q) => { known(q.get('name'), q.get('id')); return theBuild(q.get('name'), q.get('id')).then((b) => ({ ...b, now: Date.now() })); },
  joblog: (q) => { known(q.get('name'), q.get('job')); return build.log(gh, q.get('name'), q.get('job'), base(need('github'))); },
  conflict: (q) => work.conflict(q.get('dir'), q.get('path')),
};
export async function act(body, user) {
  const b = body || {};
  need('github');
  if (!Object.hasOwn(DO, b.what)) throw new UpstreamError('Unknown action', 400);
  return DO[b.what](b, user);
}
