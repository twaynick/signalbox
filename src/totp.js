// The 6-digit codes authenticator apps show (TOTP, RFC 6238: SHA-1, a new code every 30 seconds).

import { createHmac, randomBytes } from 'node:crypto';
import { safeEqual } from './util.js';

export const STEP_SECONDS = 30;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { bits -= 5; out += ALPHABET[(value >>> bits) & 31]; }
    value &= (1 << bits) - 1;
  }
  return bits ? out + ALPHABET[(value << (5 - bits)) & 31] : out;
}

function unbase32(s) {
  let bits = 0, value = 0;
  const out = [];
  for (const c of s) {
    value = (value << 5) | ALPHABET.indexOf(c); bits += 5;
    if (bits >= 8) { bits -= 8; out.push((value >>> bits) & 255); }
    value &= (1 << bits) - 1;
  }
  return Buffer.from(out);
}

export const newSecret = () => base32(randomBytes(20));

export function codeAt(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', unbase32(secret)).update(msg).digest();
  const at = mac[19] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1e6).padStart(6, '0');
}

/** Which 30-second step this code belongs to (now, or one either side for clocks that are a little off), or null. */
export function matchStep(secret, code, now = Date.now()) {
  const at = Math.floor(now / 1000 / STEP_SECONDS);
  for (const step of [at, at - 1, at + 1]) if (safeEqual(codeAt(secret, step), String(code))) return step;
  return null;
}

/** What the QR code holds: authenticator apps read the account and the secret from it. */
export const otpauth = (username, secret) => `otpauth://totp/SignalBox:${encodeURIComponent(username)}?secret=${secret}&issuer=SignalBox&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;
