// A pretend GitHub: the bit of its API that SignalBox uses, and real git repos over http (git's own
// http-backend), which only let you in with the right token.

import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const TOKEN = 'github_pat_test';
export const SIGNED_IN = 'gho_test'; // what signing in with a code gives
const ME = ['-c', 'user.name=Tanner', '-c', 'user.email=t@example.com', '-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false'];
export const git = (cwd, ...args) => execFileSync('git', [...ME, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const iso = (minsAgo) => new Date(Date.now() - minsAgo * 60000).toISOString();

export async function startGithub() {
  const root = mkdtempSync(join(tmpdir(), 'sb-hub-'));
  const work = mkdtempSync(join(tmpdir(), 'sb-pc-')); // "your computer"
  const state = { reruns: [], requests: 0, live: null, stopped: [], logAuth: [], failing: true, readOnly: false, device: '', extra: {}, big: 0, tokenSeen: [] };
  /** Commits files on "your computer" and pushes them to the pretend GitHub. */
  const commit = (repo, files, message) => {
    const at = join(work, repo.split('/')[1]);
    for (const [name, text] of Object.entries(files)) { mkdirSync(dirname(join(at, name)), { recursive: true }); writeFileSync(join(at, name), text); }
    git(at, 'add', '-A');
    git(at, 'commit', '-qm', message);
    git(at, 'push', '-q', 'origin', 'main');
  };
  for (const repo of ['tanner/homelab', 'tanner/signalbox', 'tanner/dotfiles']) {
    git(root, 'init', '-q', '--bare', `${repo}.git`);
    git(join(root, `${repo}.git`), 'config', 'http.receivepack', 'true');
    git(work, 'init', '-q', repo.split('/')[1]);
    git(join(work, repo.split('/')[1]), 'remote', 'add', 'origin', join(root, `${repo}.git`));
    commit(repo, { 'README.md': `# ${repo}\n`, 'compose/caddy.yml': 'services: {}\n' }, 'First version');
  }
  const send = (res, code, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
  const repo = (name, x = {}) => ({ full_name: name, private: false, archived: false, fork: false, default_branch: 'main', html_url: `https://github.com/${name}`, pushed_at: iso(30), open_issues_count: 0, description: '', ...x });
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    if (p.startsWith('/git/login/')) {
      let body = '';
      req.on('data', (d) => { body += d; });
      req.on('end', () => {
        if (p.endsWith('/login/ok')) { state.device = 'ok'; return send(res, 200, {}); } // somebody typed the code in
        if (p.endsWith('/login/state')) { Object.assign(state, JSON.parse(body)); return send(res, 200, { stopped: state.stopped, reruns: state.reruns }); } // for the browser tests
        const f = Object.fromEntries(new URLSearchParams(body));
        state.asked = f;
        if (f.client_id !== 'test-client') return send(res, 404, { error: 'Not Found' });
        if (p.endsWith('/device/code')) { state.device = 'authorization_pending'; return send(res, 200, { device_code: 'd'.repeat(40), user_code: 'WDJB-MJHT', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 1 }); }
        if (state.device !== 'ok') return send(res, 200, { error: state.device, ...(state.device === 'slow_down' ? { interval: 2 } : {}) });
        return send(res, 200, { access_token: SIGNED_IN, token_type: 'bearer', scope: 'repo,workflow', ...state.extra });
      });
      return undefined;
    }
    if (p.startsWith('/git/')) {
      const want = [TOKEN, SIGNED_IN].map((t) => `Basic ${Buffer.from(`x-access-token:${t}`).toString('base64')}`);
      if (!want.includes(req.headers.authorization)) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="GitHub"' }); return res.end(); }
      if (state.readOnly && /receive-pack/.test(req.url)) { res.writeHead(403); return res.end('Write access to repository not granted.'); }
      const cgi = spawn('git', ['http-backend'], { env: { PATH: process.env.PATH, GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: p.slice(4), QUERY_STRING: url.search.slice(1), REQUEST_METHOD: req.method, CONTENT_TYPE: req.headers['content-type'] || '', HTTP_CONTENT_ENCODING: req.headers['content-encoding'] || '', REMOTE_USER: 'tanner', GIT_PROTOCOL: req.headers['git-protocol'] || '' } });
      req.pipe(cgi.stdin);
      cgi.stdin.on('error', () => {});
      const out = [];
      cgi.stdout.on('data', (d) => out.push(d));
      cgi.on('close', () => {
        const all = Buffer.concat(out);
        const cut = all.indexOf('\r\n\r\n');
        const head = Object.fromEntries(all.subarray(0, cut).toString().split('\r\n').map((l) => { const i = l.indexOf(':'); return [l.slice(0, i), l.slice(i + 1).trim()]; }));
        res.writeHead(Number((head.Status || '200').slice(0, 3)), head);
        res.end(all.subarray(cut + 4));
      });
      return undefined;
    }
    if (p.startsWith('/blob/')) { // where GitHub keeps logs: not a place for the token
      state.logAuth.push(req.headers.authorization || '');
      const l = (s, t) => `${new Date(Date.parse('2026-12-30T00:20:00Z') + s * 1000).toISOString().replace('Z', '1234Z')} ${t}`;
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(`\ufeff${[l(0, 'Current runner version'), l(1, '##[error]not this one'), l(3, '##[group]Run npm test'), l(3, '\u001b[36;1mnpm test\u001b[0m'), l(3, '##[endgroup]'), ...Array.from({ length: state.logLines || 3 }, (_, i) => l(10, `ok ${i + 1} - fine`)), l(50, 'not ok 24 - a conflict is <b>noticed</b>'), l(59, '##[error]Process completed with exit code 1.'), l(63, 'Post job cleanup.')].join('\r\n')}\r\n`);
    }
    state.requests++;
    if (![TOKEN, SIGNED_IN].some((t) => req.headers.authorization === `Bearer ${t}`)) return send(res, 401, { message: 'Bad credentials' });
    if (p === '/user') return send(res, 200, { login: 'tanner', id: 42, name: 'Tanner' });
    if (p === '/user/repos' && req.method === 'GET') return send(res, 200, [repo('tanner/signalbox', { open_issues_count: 2, description: 'A home for your homelab' }), repo('tanner/homelab', { private: true, pushed_at: iso(200) }), repo('tanner/dotfiles', { pushed_at: iso(9000) }), repo('tanner/old', { archived: true })]);
    if (p === '/repos/tanner/signalbox/actions/runs') {
      const one = (id, name, conclusion, x = {}) => ({ id, name, display_title: 'v0.116.0', head_branch: 'v0.116.0', head_sha: 'a'.repeat(40), event: 'push', status: 'completed', conclusion, run_started_at: iso(12), html_url: `https://github.com/tanner/signalbox/actions/runs/${id}`, ...x });
      if (state.live) return send(res, 200, { workflow_runs: [one(4, 'Release image', state.live.conclusion || null, { ...state.live, display_title: 'v0.121.0', head_branch: 'v0.121.0', head_sha: 'c'.repeat(40) }), one(2, 'Release image', 'failure')] });
      return send(res, 200, { workflow_runs: [one(9, 'Check', 'failure', { event: 'pull_request' }), one(3, 'Tests', 'success'), one(2, 'Release image', state.failing ? 'failure' : 'success'), one(1, 'Release image', 'success', { head_sha: 'b'.repeat(40), display_title: 'v0.115.0', run_started_at: iso(2000) })] });
    }
    if (p === '/user/repos' && req.method === 'POST') {
      let body = '';
      req.on('data', (d) => { body += d; });
      req.on('end', () => {
        const b = JSON.parse(body);
        if (b.name === 'homelab') return send(res, 422, { message: 'name already exists' });
        git(root, 'init', '-q', '--bare', `tanner/${b.name}.git`);
        git(join(root, `tanner/${b.name}.git`), 'config', 'http.receivepack', 'true');
        state.created = b;
        return send(res, 201, { full_name: `tanner/${b.name}` });
      });
      return undefined;
    }
    // One build. state.live = { status, conclusion } is build 4, with its jobs in state.jobs; the others are done.
    const b = /^\/repos\/tanner\/signalbox\/actions\/runs\/(\d+)(\/jobs|\/artifacts|\/cancel)?$/.exec(p);
    if (b) {
      const id = Number(b[1]);
      const live = id === 4;
      if (id > 4 || (live && !state.live)) return send(res, 404, {});
      if (b[2] === '/cancel') { if (state.readOnly) return send(res, 403, {}); if (!live || state.live.status === 'completed') return send(res, 409, {}); state.stopped.push(id); state.live = { status: 'completed', conclusion: 'cancelled' }; for (const j of state.jobs) if (j.status !== 'completed') Object.assign(j, { status: 'completed', conclusion: 'cancelled', completed_at: iso(0) }); return send(res, 202, {}); }
      if (b[2] === '/artifacts') return send(res, 200, { artifacts: id === 3 ? [{ name: 'signalbox-roku', size_in_bytes: 1204974, expired: false }] : [] });
      const failed = id === 2 && state.failing;
      const step = (name, conclusion, from, to) => ({ name, status: 'completed', conclusion, started_at: iso(from), completed_at: iso(to) });
      if (b[2] === '/jobs') return send(res, 200, { jobs: live ? state.jobs : [
        { id: id * 100 + 1, name: 'test', status: 'completed', conclusion: failed ? 'failure' : 'success', started_at: iso(11.9), completed_at: iso(9.9), html_url: `https://github.com/tanner/signalbox/actions/runs/${id}/job/1`, steps: [step('Set up job', 'success', 11.9, 11.8), step('Run npm test', failed ? 'failure' : 'success', 11.8, 10), step('Complete job', 'success', 10, 9.9)] },
        { id: id * 100 + 2, name: 'image', status: 'completed', conclusion: failed ? 'skipped' : 'success', started_at: iso(9.8), completed_at: iso(8), steps: [] }] });
      return send(res, 200, { id, name: 'Release image', run_number: 70 + id, run_attempt: 1, display_title: live ? 'v0.121.0' : 'v0.116.0', head_branch: live ? 'v0.121.0' : 'v0.116.0', event: 'push', triggering_actor: { login: 'tanner' }, head_sha: '1c57d27'.padEnd(40, '0'), head_commit: { message: 'Version 0.121.0\n\nMore' }, run_started_at: iso(live ? 3 : 12), updated_at: iso(8), html_url: `https://github.com/tanner/signalbox/actions/runs/${id}`, ...(live ? state.live : { status: 'completed', conclusion: failed ? 'failure' : 'success' }) });
    }
    const job = /^\/repos\/tanner\/signalbox\/actions\/jobs\/(\d+)(\/logs)?$/.exec(p);
    if (job) {
      if (job[2]) { res.writeHead(302, { Location: state.logAt || `${base}/blob/${job[1]}` }); return res.end(); }
      const t = (s) => new Date(Date.parse('2026-12-30T00:20:00Z') + s * 1000).toISOString();
      if (job[1] === '401') return send(res, 200, { id: 401, status: 'in_progress', conclusion: null, steps: [] });
      return send(res, 200, { id: Number(job[1]), status: 'completed', conclusion: job[1] === '201' ? 'failure' : 'success', steps: [{ name: 'Set up job', status: 'completed', conclusion: 'success', started_at: t(0), completed_at: t(2) }, { name: 'Run npm test', status: 'completed', conclusion: job[1] === '201' ? 'failure' : 'success', started_at: t(3), completed_at: t(60) }] });
    }
    if (/\/actions\/runs$/.test(p)) return send(res, 200, { workflow_runs: [] });
    if (p === '/repos/tanner/signalbox/pulls') return send(res, 200, [{ title: 'Fix a typo', number: 12, user: { login: 'mom' }, html_url: 'https://github.com/tanner/signalbox/pull/12' }]);
    if (/\/pulls$/.test(p)) return send(res, 200, []);
    if (/^\/repos\/tanner\/[\w.-]+$/.test(p)) return send(res, 200, repo(p.slice(7), { size: state.big || 12 }));
    const again = /^\/repos\/([\w.-]+\/[\w.-]+)\/actions\/runs\/(\d+)\/(rerun|rerun-failed-jobs)$/.exec(p);
    if (again && req.method === 'POST') { if (state.readOnly) return send(res, 403, {}); state.reruns.push(again.slice(1)); return send(res, 201, {}); }
    return send(res, 404, { message: 'Not Found' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { api: base, git: `${base}/git`, root, work, state, commit, stop: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
