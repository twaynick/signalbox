// Scrutiny: every drive's SMART health, temperature, age and size, from its web app's /api/summary.
// No key: Scrutiny's API has no sign-in of its own.

import { need } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

function call(path, { conn, timeout = 10000 } = {}) {
  const s = conn || need('scrutiny');
  return request(`${s.url}${path}`, { timeout, service: 'Scrutiny' });
}

export async function test(conn) {
  let r;
  try {
    r = await call('/api/summary', { conn, timeout: 8000 });
  } catch (err) {
    if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like Scrutiny (use the address of its web app, usually port 8080)', 400);
    throw err;
  }
  if (!r || !r.data || typeof r.data.summary !== 'object') throw new UpstreamError('That doesn\'t look like Scrutiny', 400);
  return { version: '', note: `${Object.keys(r.data.summary || {}).length} drives` };
}

// device_status is a bit set: 1 = the drive's own SMART check failed, 2 = Scrutiny's thresholds failed
const STATUS = (n) => (n & 1 ? 'failed' : n & 2 ? 'warn' : 'passed');

export const overview = remember(60000, async () => {
  const r = await call('/api/summary');
  const drives = Object.values((r && r.data && r.data.summary) || {}).filter((x) => x && x.device && !x.device.archived).map((x) => {
    const d = x.device;
    const smart = x.smart || {};
    return {
      id: String(d.wwn || d.scrutiny_uuid || d.device_name || ''),
      name: d.friendly_name || d.label || d.device_name || d.serial_number || 'Drive',
      device: d.device_name ? `/dev/${String(d.device_name).replace(/^\/dev\//, '')}` : '',
      model: d.model_name || '',
      host: d.host_id || '',
      bytes: num(d.capacity),
      protocol: d.device_protocol || '',
      status: STATUS(num(d.device_status)),
      temp: smart.temp ? num(smart.temp) : null,
      hours: smart.power_on_hours ? num(smart.power_on_hours) : null,
      seen: smart.collector_date ? Date.parse(smart.collector_date) || null : null,
    };
  });
  const order = { failed: 0, warn: 1, passed: 2 };
  drives.sort((a, b) => order[a.status] - order[b.status] || a.host.localeCompare(b.host) || a.name.localeCompare(b.name));
  return {
    drives,
    failed: drives.filter((d) => d.status === 'failed').length,
    warn: drives.filter((d) => d.status === 'warn').length,
    hottest: drives.reduce((m, d) => (d.temp != null && d.temp > m ? d.temp : m), 0) || null,
  };
});
