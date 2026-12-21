#!/usr/bin/env node
// Stands in for yt-dlp in tests and the dev server: "downloads" a YouTube video by copying SB_FAKE_YT_SRC
// to the -o name (with %(ext)s as mp4). Videos whose id starts with "gone" fail the way YouTube does.
import { copyFileSync } from 'node:fs';

const args = process.argv.slice(2);
if (args.includes('--update')) process.exit(0);
const out = args[args.indexOf('-o') + 1];
const url = args[args.length - 1];
const id = new URL(url).searchParams.get('v') || '';
if (id.startsWith('gone')) {
  process.stderr.write(`ERROR: [youtube] ${id}: Video unavailable. This video has been removed by the uploader\n`);
  process.exit(1);
}
setTimeout(() => {
  copyFileSync(process.env.SB_FAKE_YT_SRC, out.replace('%(ext)s', 'mp4'));
}, Number(process.env.SB_FAKE_YT_MS || 300));
