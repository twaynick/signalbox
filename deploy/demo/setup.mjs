// Sets up the SignalBox demo, once (run by setup.sh inside a throwaway Node container).
// 1. Downloads a few Creative Commons films from the Blender Studio's own video site.
// 2. Adds them to the demo's Radarr and Sonarr, which find the files already on disk.
// 3. Creates the SignalBox admin and the shared demo account, and connects Radarr and Sonarr.
// 4. Prints what goes in Roku's Developer Dashboard (test account, deep-link ids).
// Running it again is safe: anything already there is left alone.

import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const PEERTUBE = 'https://video.blender.org';
// Blender Studio open movies (CC BY). `term` is how Radarr finds it; `year` picks the right one.
const FILMS = [
  { term: 'Big Buck Bunny', year: 2008 },
  { term: 'Sintel', year: 2010 },
  { term: 'Tears of Steel', year: 2012 },
  { term: 'Cosmos Laundromat', year: 2015 },
  { term: 'Spring', year: 2019 },
  { term: 'Sprite Fright', year: 2021 },
];
// A short series for the TV side: the Caminandes llama shorts (CC BY), one episode per film.
const SHOW = { term: 'Caminandes', episodes: [
  { n: 1, search: 'Llama Drama' },
  { n: 2, search: 'Gran Dillama' },
  { n: 3, search: 'Llamigos' },
] };
const SKIP = /making|trailer|teaser|behind|breakdown|interview|review|premiere|stream|live|tutorial|timelapse|bonus|deleted|reel|q&a|commentary|animatic|sneak|clip|scene|vfx|test/i;

const env = (k, d = '') => String(process.env[k] || d).trim();
const DEMO_USER = env('DEMO_USER', 'demo');
const DEMO_PASSWORD = env('DEMO_PASSWORD');
const ADMIN_USER = env('ADMIN_USER', 'admin');
const ADMIN_PASSWORD = env('ADMIN_PASSWORD');
const DEMO_URL = env('DEMO_URL');
if (DEMO_PASSWORD.length < 10 || ADMIN_PASSWORD.length < 10) fail('Set DEMO_PASSWORD and ADMIN_PASSWORD in .env (10 characters or more each).');

function fail(msg) { console.error(`\n✗ ${msg}`); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (msg) => console.log(`\n• ${msg}`);
const safe = (s) => String(s).replace(/[<>:"/\\|?*]/g, '').replace(/\s+/g, ' ').trim();

async function getJson(url, opts = {}) {
  const res = await fetch(url, opts);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) throw new Error(`${opts.method || 'GET'} ${url.replace(/apikey=[^&]+/, 'apikey=…')}: ${res.status} ${(data && (data.error || data.message)) || text.slice(0, 200)}`);
  return data;
}

/* ---------- Radarr and Sonarr ---------- */

async function arr(name, base, file) {
  let key = '';
  for (let i = 0; i < 60 && !key; i++) {
    if (existsSync(file)) key = (/<ApiKey>([^<]+)<\/ApiKey>/.exec(readFileSync(file, 'utf8')) || [])[1] || '';
    if (!key) await sleep(2000);
  }
  if (!key) fail(`${name} hasn't written its API key yet (${file}). Is it running? Try again in a minute.`);
  const call = (path, method = 'GET', body) => getJson(`${base}/api/v3${path}`, {
    method, headers: { 'X-Api-Key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
  });
  for (let i = 0; i < 60; i++) {
    try { await call('/system/status'); return { key, call }; } catch { await sleep(2000); }
  }
  fail(`${name} didn't answer at ${base}.`);
}

async function rootFolder(a, path) {
  const roots = await a.call('/rootfolder');
  if (!roots.some((r) => r.path.replace(/\/$/, '') === path)) await a.call('/rootfolder', 'POST', { path });
}

/* ---------- The Blender Studio's video site (PeerTube) ---------- */

async function findVideo(term) {
  const r = await getJson(`${PEERTUBE}/api/v1/search/videos?search=${encodeURIComponent(term)}&count=25`);
  const want = term.toLowerCase();
  const hits = (r.data || []).filter((v) => v.name.toLowerCase().includes(want) && !SKIP.test(v.name) && v.duration > 60);
  hits.sort((a, b) => b.duration - a.duration);
  if (!hits.length) return null;
  const v = await getJson(`${PEERTUBE}/api/v1/videos/${hits[0].uuid}`);
  const files = [...(v.files || []), ...((v.streamingPlaylists || [])[0] || { files: [] }).files]
    .filter((f) => f.fileDownloadUrl && f.resolution && f.resolution.id > 0 && f.resolution.id <= 1080)
    .sort((a, b) => b.resolution.id - a.resolution.id);
  if (!files.length) return null;
  return { name: v.name, url: files[0].fileDownloadUrl, size: files[0].size, res: files[0].resolution.label, licence: v.licence && v.licence.label };
}

async function download(video, to) {
  if (existsSync(to) && statSync(to).size > 0) { console.log(`  already have ${to.replace('/demo/', '')}`); return; }
  mkdirSync(dirname(to), { recursive: true });
  console.log(`  downloading “${video.name}” (${video.res}, ${Math.round((video.size || 0) / 1e6)} MB)…`);
  const res = await fetch(video.url);
  if (!res.ok) throw new Error(`download failed: ${res.status} ${video.url}`);
  const tmp = `${to}.part`;
  try {
    await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
    renameSync(tmp, to);
  } catch (err) {
    try { unlinkSync(tmp); } catch { /* nothing to clean */ }
    throw err;
  }
}

/* ---------- Films ---------- */

async function addFilms(radarr) {
  step('Films (Radarr)');
  await rootFolder(radarr, '/movies');
  const profile = (await radarr.call('/qualityprofile'))[0].id;
  const have = await radarr.call('/movie');
  for (const f of FILMS) {
    try {
      const hits = await radarr.call(`/movie/lookup?term=${encodeURIComponent(f.term)}`);
      const m = hits.find((x) => x.title.toLowerCase() === f.term.toLowerCase() && (!f.year || Math.abs(x.year - f.year) <= 1)) || hits.find((x) => x.title.toLowerCase() === f.term.toLowerCase());
      if (!m) { console.log(`  ${f.term}: Radarr doesn't know it, skipped`); continue; }
      const folder = safe(`${m.title} (${m.year})`);
      const video = await findVideo(f.term);
      if (!video) { console.log(`  ${f.term}: not on ${PEERTUBE}, skipped`); continue; }
      await download(video, `/demo/media/movies/${folder}/${folder}.mp4`);
      const there = have.find((x) => x.tmdbId === m.tmdbId);
      if (there) {
        await radarr.call('/command', 'POST', { name: 'RescanMovie', movieId: there.id });
        console.log(`  ${m.title}: in Radarr already`);
      } else {
        await radarr.call('/movie', 'POST', { ...m, id: undefined, qualityProfileId: profile, path: `/movies/${folder}`, rootFolderPath: '/movies', monitored: false, minimumAvailability: 'released', addOptions: { searchForMovie: false } });
        console.log(`  ${m.title} (${m.year}) added`);
      }
    } catch (err) {
      console.log(`  ${f.term}: ${err.message}`);
    }
  }
}

/* ---------- The series ---------- */

async function addShow(sonarr) {
  step('Series (Sonarr)');
  await rootFolder(sonarr, '/tv');
  const profile = (await sonarr.call('/qualityprofile'))[0].id;
  const hits = await sonarr.call(`/series/lookup?term=${encodeURIComponent(SHOW.term)}`);
  const s = hits.find((x) => x.title.toLowerCase() === SHOW.term.toLowerCase()) || hits[0];
  if (!s) { console.log(`  Sonarr doesn't know ${SHOW.term}, so the demo has films only`); return; }
  const folder = safe(s.title);
  for (const e of SHOW.episodes) {
    try {
      const video = await findVideo(e.search);
      if (!video) { console.log(`  episode ${e.n} (${e.search}): not on ${PEERTUBE}, skipped`); continue; }
      const name = `${folder} - S01E${String(e.n).padStart(2, '0')} - ${safe(e.search)}.mp4`;
      await download(video, `/demo/media/tv/${folder}/Season 01/${name}`);
    } catch (err) {
      console.log(`  episode ${e.n}: ${err.message}`);
    }
  }
  const there = (await sonarr.call('/series')).find((x) => x.tvdbId === s.tvdbId);
  if (there) {
    await sonarr.call('/command', 'POST', { name: 'RescanSeries', seriesId: there.id });
    console.log(`  ${s.title}: in Sonarr already`);
  } else {
    await sonarr.call('/series', 'POST', { ...s, id: undefined, qualityProfileId: profile, path: `/tv/${folder}`, rootFolderPath: '/tv', seasonFolder: true, monitored: false, addOptions: { monitor: 'none', searchForMissingEpisodes: false, searchForCutoffUnmetEpisodes: false } });
    console.log(`  ${s.title} added`);
  }
}

/* ---------- SignalBox ---------- */

const SB = 'http://signalbox:1111';
let cookie = '';
async function sb(path, body) {
  const res = await fetch(SB + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body ? { 'Content-Type': 'application/json', 'X-SignalBox': '1' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`SignalBox ${path}: ${data.error || res.status}`);
  return data;
}

async function setUpSignalBox(radarr, sonarr) {
  step('SignalBox');
  const state = await sb('/api/state');
  if (state.setup) {
    const code = env('SETUP_CODE');
    if (!code) fail('SignalBox wants its setup code, but setup.sh couldn\'t read it from the log. Run: docker compose logs signalbox, then SETUP_CODE=12345678 ./setup.sh');
    await sb('/api/setup', { code, username: ADMIN_USER, password: ADMIN_PASSWORD, displayName: 'Demo admin' });
    console.log(`  admin “${ADMIN_USER}” created`);
  } else {
    await sb('/api/login', { username: ADMIN_USER, password: ADMIN_PASSWORD });
  }
  await sb('/api/settings/services/radarr/save', { url: 'http://radarr:7878', key: radarr.key });
  await sb('/api/settings/services/sonarr/save', { url: 'http://sonarr:8989', key: sonarr.key });
  await sb('/api/settings/playback', { mappings: [{ from: '/movies', to: '/media/movies' }, { from: '/tv', to: '/media/tv' }] });
  console.log('  Radarr, Sonarr and the video folders connected');
  const people = (await sb('/api/people')).people;
  if (!people.some((p) => p.username.toLowerCase() === DEMO_USER.toLowerCase())) {
    await sb('/api/people', { displayName: 'Demo', username: DEMO_USER, password: DEMO_PASSWORD });
    console.log(`  demo account “${DEMO_USER}” created`);
  } else {
    console.log(`  demo account “${DEMO_USER}” already there`);
  }
}

/* ---------- What goes in Roku's dashboard ---------- */

async function report(radarr, sonarr) {
  step('Waiting for Radarr and Sonarr to pick up the files…');
  let movies = [];
  let eps = [];
  let show = null;
  for (let i = 0; i < 45; i++) {
    movies = (await radarr.call('/movie')).filter((m) => m.hasFile);
    show = (await sonarr.call('/series'))[0] || null;
    eps = show ? (await sonarr.call(`/episode?seriesId=${show.id}`)).filter((e) => e.hasFile) : [];
    if (movies.length >= FILMS.length - 1 && (!show || eps.length >= 2)) break;
    await sleep(4000);
  }
  console.log('\n────────────────────────────────────────────────────────────');
  console.log('Roku Developer Dashboard');
  console.log(`  Test Credentials:   username ${DEMO_USER}   password (DEMO_PASSWORD in .env)`);
  console.log(`  Demo address:       ${DEMO_URL || '(set DEMO_URL in .env)'}`);
  console.log('  Deep Linking (contentId / mediaType):');
  for (const m of movies) console.log(`    ${String(m.id).padEnd(6)} movie     ${m.title} (${m.year})`);
  for (const e of eps) console.log(`    ${String(e.id).padEnd(6)} episode   ${show.title} S${String(e.seasonNumber).padStart(2, '0')}E${String(e.episodeNumber).padStart(2, '0')} ${e.title || ''}`);
  if (!movies.length) console.log('    (no films imported yet: give Radarr a minute, then run ./setup.sh again)');
  console.log('────────────────────────────────────────────────────────────');
}

const radarr = await arr('Radarr', 'http://radarr:7878', '/demo/radarr/config.xml');
const sonarr = await arr('Sonarr', 'http://sonarr:8989', '/demo/sonarr/config.xml');
await addFilms(radarr);
await addShow(sonarr);
await setUpSignalBox(radarr, sonarr);
await report(radarr, sonarr);
