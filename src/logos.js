// Service logos (Radarr, Plex, …) from the dashboard-icons project, which most homelab
// dashboards use. SignalBox downloads each one once, keeps it in the config volume, and
// serves it from its own address, so browsers never contact the icon site themselves.
// SB_LOGOS=off turns this off (the two-letter tiles stay). Logos remain their owners' trademarks.

import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from './store.js';
import { byId } from './services/catalog.js';

const DEFAULT_SOURCE = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png';
const MAX_BYTES = 512 * 1024;
const RETRY_AFTER = 60 * 60 * 1000; // after a failed download, wait an hour before asking again
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const memory = new Map(); // id → Buffer
const failedAt = new Map(); // id → time of the last failed download
const inflight = new Map(); // id → Promise

export const enabled = () => !/^(0|off|false|no)$/i.test(process.env.SB_LOGOS || '');
const source = () => (process.env.SB_LOGO_SOURCE || DEFAULT_SOURCE).replace(/\/+$/, '');
const dir = () => join(configDir, 'logos');
const isPng = (buf) => buf.length > PNG.length && buf.subarray(0, PNG.length).equals(PNG);

/** The PNG for a catalog service, or null if logos are off or it can't be had right now. */
export async function get(id) {
  if (!enabled() || !byId(id)) return null;
  if (memory.has(id)) return memory.get(id);
  const file = join(dir(), `${id}.png`);
  try {
    const buf = readFileSync(file);
    if (isPng(buf)) { memory.set(id, buf); return buf; }
  } catch { /* not downloaded yet */ }
  if (Date.now() - (failedAt.get(id) || 0) < RETRY_AFTER) return null;
  if (!inflight.has(id)) inflight.set(id, download(id, file).finally(() => inflight.delete(id)));
  return inflight.get(id);
}

async function download(id, file) {
  try {
    const res = await fetch(`${source()}/${byId(id).logo || id}.png`, { signal: AbortSignal.timeout(10000), redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES || !isPng(buf)) throw new Error('not a PNG');
    try {
      mkdirSync(dir(), { recursive: true });
      writeFileSync(`${file}.tmp`, buf, { mode: 0o644 });
      renameSync(`${file}.tmp`, file);
    } catch { /* still serve it from memory */ }
    memory.set(id, buf);
    return buf;
  } catch (err) {
    failedAt.set(id, Date.now());
    console.warn(`[signalbox] Couldn't download the ${byId(id).name} logo (${err.message}). Showing letters instead; trying again in an hour.`);
    return null;
  }
}
