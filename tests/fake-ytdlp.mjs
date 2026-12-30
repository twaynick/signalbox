#!/usr/bin/env node
// Stands in for yt-dlp in tests and the dev server: "downloads" a YouTube video by copying SB_FAKE_YT_SRC
// to the -o name (with %(ext)s as mp4). Videos whose id starts with "gone" fail the way YouTube does.
import { appendFileSync, copyFileSync, existsSync, readFileSync } from 'node:fs';

const args = process.argv.slice(2);
if (process.env.SB_FAKE_YT_ARGS) appendFileSync(process.env.SB_FAKE_YT_ARGS, `${JSON.stringify(args)}\n`);
if (args.includes('--update')) process.exit(0);
if (args.includes('--version')) { process.stdout.write('2026.12.12\n'); process.exit(0); }
// A search: SB_FAKE_YT_SEARCH is a JSON file with the results, best first
if (/^ytsearch\d+:/.test(args[args.length - 1])) {
  const f = process.env.SB_FAKE_YT_SEARCH;
  if (f && existsSync(f)) for (const v of JSON.parse(readFileSync(f, 'utf8'))) process.stdout.write(`${JSON.stringify(v)}\n`);
  process.exit(0);
}
const out = args[args.indexOf('-o') + 1];
const url = args[args.length - 1];
const id = new URL(url).searchParams.get('v') || '';
if (id.startsWith('gone')) {
  process.stderr.write(`ERROR: [youtube] ${id}: Video unavailable. This video has been removed by the uploader\n`);
  process.exit(1);
}
if (id.startsWith('bot')) {
  process.stderr.write(`WARNING: [youtube] ${id}: something\nERROR: [youtube] ${id}: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies for the authentication. See  https://github.com/yt-dlp/yt-dlp/wiki/FAQ  for how to manually pass cookies\n`);
  process.exit(1);
}
// Like yt-dlp: a --ffmpeg-location that isn't there means no ffmpeg, so video + audio can't be joined
const loc = args.includes('--ffmpeg-location') ? args[args.indexOf('--ffmpeg-location') + 1] : null;
if (loc && !existsSync(loc)) {
  process.stderr.write(`WARNING: ffmpeg-location ${loc} does not exist! Continuing without ffmpeg.\nERROR: You have requested merging of multiple formats but ffmpeg is not installed. Aborting due to --abort-on-error\n`);
  process.exit(1);
}
setTimeout(() => {
  copyFileSync(process.env.SB_FAKE_YT_SRC, out.replace('%(ext)s', 'mp4'));
  if (args.includes('--print')) process.stdout.write('137+140 1080p\n');
}, Number(process.env.SB_FAKE_YT_MS || 300));
