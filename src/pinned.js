// HTTPS to homelab boxes that use their own self-signed certificate (Proxmox does by default).
// The first time an admin connects one, SignalBox reads the certificate it presents and remembers it
// ("trust on first use"). After that, it talks to that address only if it presents that exact
// certificate: anything else is refused before the API token is sent.

import https from 'node:https';
import http from 'node:http';
import tls from 'node:tls';
import net from 'node:net';
import { redact, UpstreamError } from './util.js';

const CERT_ERRORS = /SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER|CERT_UNTRUSTED|ERR_TLS_CERT_ALTNAME_INVALID|CERT_HAS_EXPIRED|HOSTNAME_MISMATCH/;
/** Did fetch() fail only because the certificate isn't one the system trusts? */
export const isCertError = (err) => CERT_ERRORS.test(`${(err && err.cause && err.cause.code) || ''} ${(err && err.code) || ''} ${(err && err.message) || ''}`);

/** The certificate a server presents, read without sending it anything. */
export function peerCertificate(url, timeout = 6000) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const sock = tls.connect({ host: u.hostname, port: Number(u.port) || 443, servername: net.isIP(u.hostname) ? undefined : u.hostname, rejectUnauthorized: false, timeout }, () => {
      const c = sock.getPeerCertificate();
      sock.destroy();
      if (!c || !c.raw) return reject(new UpstreamError('That address didn\'t present a certificate', 400));
      const pem = `-----BEGIN CERTIFICATE-----\n${c.raw.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
      resolve({ pem, fingerprint: c.fingerprint256, subject: (c.subject && c.subject.CN) || '', validTo: c.valid_to });
    });
    sock.on('timeout', () => { sock.destroy(); reject(new UpstreamError('It timed out', 504)); });
    sock.on('error', () => reject(new UpstreamError('It is unreachable', 504)));
  });
}

/** TLS options that trust this one certificate (even though no authority signed it), and only this one. */
export function pinTls(pin) {
  return {
    ca: pin.pem,
    allowPartialTrustChain: true,
    checkServerIdentity: (_host, cert) => (cert.fingerprint256 === pin.fingerprint ? undefined : new Error('certificate changed')),
  };
}

/**
 * A JSON request like util.request(), trusting only the pinned certificate (when there is one).
 * pin: { pem, fingerprint } from peerCertificate().
 */
export function pinnedRequest(url, { method = 'GET', headers = {}, body, timeout = 10000, service = 'Service', pin = null, raw = false } = {}) {
  const u = new URL(url);
  const lib = u.protocol === 'https:' ? https : http;
  const payload = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
  const opts = {
    method, timeout,
    headers: { Accept: 'application/json', ...(payload !== undefined ? { 'Content-Type': typeof body === 'string' ? 'application/x-www-form-urlencoded' : 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}), ...headers },
  };
  if (pin && u.protocol === 'https:') Object.assign(opts, pinTls(pin), { agent: false });
  return new Promise((resolve, reject) => {
    const req = lib.request(u, opts, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (c) => { size += c.length; if (size > 8 * 1024 * 1024) req.destroy(new Error('too big')); else chunks.push(c); });
      res.on('end', () => {
        // raw: a fetch-style Response (for images, plain-text answers, or reading a cookie), whatever the status
        if (raw) return resolve(new Response(res.statusCode === 204 || res.statusCode === 304 ? null : Buffer.concat(chunks), { status: res.statusCode, headers: Object.entries(res.headers).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : [[k, String(v)]])) }));
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode < 200 || res.statusCode >= 300) {
          const hint = res.statusCode === 401 || res.statusCode === 403 ? ' (check its API token)' : '';
          const e = new UpstreamError(`${service} answered ${res.statusCode}${hint}`, res.statusCode === 401 || res.statusCode === 403 || res.statusCode >= 500 ? 502 : res.statusCode, redact(`${method} ${url}: ${text.slice(0, 300)}`));
          // Kept for callers that explain the refusal themselves (Proxmox puts its reason in the status line)
          e.upstream = { status: res.statusCode, reason: String(res.statusMessage || '').slice(0, 300), text: text.slice(0, 2000) };
          return reject(e);
        }
        if (!text) return resolve(null);
        try { resolve(JSON.parse(text)); } catch { reject(new UpstreamError(`${service} sent something that isn't JSON`, 502)); }
      });
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })));
    req.on('error', (err) => {
      if (/certificate changed/.test(err.message) || (pin && isCertError(err))) {
        return reject(new UpstreamError(`${service}'s certificate isn't the one SignalBox trusted when it was connected. If you replaced it, save ${service} again in Settings → Services.`, 502));
      }
      if (!pin && isCertError(err)) return reject(Object.assign(new UpstreamError(`${service}'s certificate isn't trusted`, 400), { certError: true }));
      reject(new UpstreamError(`${service} ${err.code === 'TIMEOUT' ? 'timed out' : 'is unreachable'}`, 504, redact(`${method} ${url}: ${err.message}`)));
    });
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

/**
 * Run a service's test, trusting a self-signed certificate on first use: try it as is, and if it fails
 * only because the certificate isn't trusted, read the certificate, pin it, and try again with it.
 * attempt(pin) does the actual calls. Gives back { result, pin } (pin is null when none was needed).
 */
export async function trustOnFirstUse(conn, attempt, service = 'It') {
  if (conn.pin) return { result: await attempt(conn.pin), pin: null }; // saved: only its pinned certificate will do
  try {
    return { result: await attempt(null), pin: null };
  } catch (err) {
    if (!err.certError || !/^https:/i.test(conn.url)) throw err;
    const pin = await peerCertificate(conn.url).catch(() => { throw new UpstreamError(`${service} is unreachable`, 400); });
    return { result: await attempt(pin), pin };
  }
}

/** The note a test shows when it just trusted a certificate. */
export const pinNote = (pin) => (pin ? `Trusted its certificate (SHA-256 ${pin.fingerprint.slice(0, 23)}…)` : '');
