// One GitHub build (a workflow run): its jobs and steps, and what a job wrote in its log.
// `gh` is the GitHub request function from github.js.

import { num, UpstreamError } from '../util.js';
import { safeUrl, str } from './kit.js';

const LOG_LINES = 250;
const LOG_KEEP = 2 * 1024 * 1024; // a log can be huge, and what went wrong is near the end
const LOG_MAX = 200 * 1024 * 1024;
const FAILED = ['failure', 'timed_out', 'startup_failure'];
const WORDS = { success: 'passed', failure: 'failed', timed_out: 'took too long', startup_failure: 'couldn\'t start', in_progress: 'running', queued: 'waiting to start', pending: 'waiting to start', requested: 'waiting to start', waiting: 'waiting for approval', action_required: 'waiting for approval' };

/** GitHub's status and conclusion as a state and a word. */
export function standing(x) {
  const how = x.status === 'completed' ? x.conclusion : x.status;
  return {
    state: x.status !== 'completed' ? x.status === 'in_progress' ? 'running' : 'waiting' : x.conclusion === 'success' ? 'ok' : FAILED.includes(x.conclusion) ? 'failed' : 'other',
    result: WORDS[how] || str(how, 30).replace(/_/g, ' '),
  };
}
const when = (v) => Date.parse(v) || 0;
const span = (x) => ({ from: ['in_progress', 'completed'].includes(x.status) ? when(x.started_at) : 0, to: x.status === 'completed' ? when(x.completed_at) : 0 });

export async function read(gh, name, id) {
  const at = `/repos/${name}/actions/runs/${id}`;
  const [r, j] = await Promise.all([gh(at), gh(`${at}/jobs?per_page=100`)]);
  if (!r || !r.id) throw new UpstreamError('GitHub sent something unexpected', 502);
  const done = r.status === 'completed';
  const files = done ? await gh(`${at}/artifacts?per_page=30`).then((a) => (a && a.artifacts) || [], () => []) : [];
  const jobs = ((j && j.jobs) || []).map((x) => ({
    id: String(x.id), name: str(x.name, 120), ...standing(x), ...span(x), url: safeUrl(x.html_url),
    steps: (x.steps || []).slice(0, 200).map((s) => ({ name: str(s.name, 160), ...standing(s), ...span(s) })),
  }));
  let how = standing(r);
  // Between two jobs GitHub calls the whole build "queued", also when it has been going for minutes
  if (how.state === 'waiting' && r.status !== 'waiting' && jobs.some((x) => x.state !== 'waiting')) how = { state: 'running', result: 'running' };
  const from = when(r.run_started_at || r.created_at);
  return {
    id: String(r.id), repo: name, name: str(r.name, 80), number: num(r.run_number), attempt: num(r.run_attempt), title: str(r.display_title, 160), on: str(r.head_branch, 80), ...how,
    by: str((r.triggering_actor || r.actor || {}).login, 40), event: str(r.event, 40), sha: str(r.head_sha, 40), message: str(((r.head_commit || {}).message || '').split('\n')[0], 200), url: safeUrl(r.html_url),
    from, to: done ? Math.max(0, ...jobs.map((x) => x.to)) || when(r.updated_at) : 0,
    jobs, files: files.map((f) => ({ name: str(f.name, 120), size: num(f.size_in_bytes), gone: !!f.expired })),
  };
}

/** The end of a text that may be far too long to keep. */
async function tail(res) {
  let parts = [];
  let size = 0;
  let seen = 0;
  for await (const c of res.body) {
    parts.push(c);
    size += c.length;
    seen += c.length;
    if (seen > LOG_MAX) throw new UpstreamError('That log is too big to read here', 413);
    if (size > LOG_KEEP * 2) { parts = [Buffer.concat(parts).subarray(-LOG_KEEP)]; size = LOG_KEEP; }
  }
  return Buffer.concat(parts).toString('utf8');
}

const LINE = /^\ufeff?(\d{4}-\d\d-\d\dT[\d:.]+Z) ?(.*)$/;
/** Cuts out what's worth reading: the step that failed up to its last error, or else the end of the log. */
export function cut(text, steps = []) {
  let lines = [];
  for (const raw of text.split(/\r?\n/)) {
    const m = LINE.exec(raw);
    const last = lines.at(-1);
    // eslint-disable-next-line no-control-regex
    const t = (m ? m[2] : raw).replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/^.*\r(?=.)/, '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
    if (m || last) lines.push({ at: m ? Date.parse(m[1]) : last.at, t });
  }
  while (lines.length && !lines.at(-1).t) lines.pop();
  const bad = steps.find((s) => FAILED.includes(s.conclusion));
  if (bad) {
    const from = when(bad.started_at);
    const to = when(bad.completed_at) + 1000; // GitHub's times for steps are whole seconds
    const its = lines.filter((l) => l.at >= from && l.at < to);
    const end = its.findLastIndex((l) => l.t.startsWith('##[error]'));
    if (its.length) lines = end < 0 ? its : its.slice(0, end + 1);
  }
  const shown = lines.filter((l) => !l.t.startsWith('##[endgroup]')).map((l) => l.t.replace(/^##\[error\]/, 'Error: ').replace(/^##\[warning\]/, 'Warning: ').replace(/^##\[(group|command|debug|notice)\]/, '').slice(0, 2000));
  return { step: bad ? str(bad.name, 160) : '', lines: shown.slice(-LOG_LINES), more: shown.length > LOG_LINES };
}

export async function log(gh, name, id, base) {
  const job = await gh(`/repos/${name}/actions/jobs/${id}`);
  if (!job || job.status !== 'completed') throw new UpstreamError('GitHub only gives out the log once the job is done', 409);
  const r = await gh(`/repos/${name}/actions/jobs/${id}/logs`, { raw: true });
  await r.body?.cancel();
  if (r.status === 404 || r.status === 410) throw new UpstreamError('GitHub doesn\'t have the log of that job any more', 404);
  if (r.status === 403) throw new UpstreamError('GitHub said no. The token needs Actions: Read.', 409);
  // GitHub keeps logs somewhere else, and answers with a link that works for a minute. The token doesn't go there.
  let to = null;
  try { to = new URL(r.headers.get('location')); } catch { /* below */ }
  if (r.status < 300 || r.status > 399 || !to || (to.protocol !== 'https:' && to.origin !== new URL(base).origin)) throw new UpstreamError('GitHub didn\'t give out the log', 502);
  let res;
  try { res = await fetch(to, { redirect: 'error', signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'SignalBox' } }); } catch { throw new UpstreamError('SignalBox couldn\'t get the log from GitHub', 504); }
  if (!res.ok || !res.body) throw new UpstreamError('GitHub didn\'t give out the log', 502);
  let text;
  try { text = await tail(res); } catch (err) { throw err instanceof UpstreamError ? err : new UpstreamError('The log from GitHub broke off halfway', 504); }
  return cut(text, job.steps || []);
}
