// Vaultwarden: only "does it answer" and its version, from /api/alive and /api/version.
// Neither needs a sign-in, and SignalBox never touches anything in the vault.

import { need } from './catalog.js';
import { request, UpstreamError } from '../util.js';

export async function test(conn) {
  const s = conn || need('vaultwarden');
  try {
    await request(`${s.url}/api/alive`, { timeout: 6000, service: 'Vaultwarden' });
  } catch (err) {
    if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like Vaultwarden (use the address you open it at)', 400);
    throw err;
  }
  let version = '';
  try { version = String((await request(`${s.url}/api/version`, { timeout: 6000, service: 'Vaultwarden' })) || ''); } catch { /* older versions */ }
  return { version };
}
