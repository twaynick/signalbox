// A small WebSocket (RFC 6455) implementation, both ends, with no dependencies.
// SignalBox uses it for one thing: relaying a terminal between the browser and Proxmox.
// Server side: accept(req, socket) after an HTTP upgrade. Client side: connect(url, headers, tlsOptions).
// Both return the same small connection object: send(data), close(), and on('message'|'close').

import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import net from 'node:net';
import tls from 'node:tls';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MESSAGE = 1024 * 1024; // a terminal never needs more than this in one message

/** One WebSocket frame. Clients must mask what they send; servers must not. */
export function encodeFrame(opcode, payload, mask) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload || '');
  const len = data.length;
  const head = [0x80 | opcode];
  const maskBit = mask ? 0x80 : 0;
  if (len < 126) head.push(maskBit | len);
  else if (len < 65536) head.push(maskBit | 126, len >> 8, len & 255);
  else {
    head.push(maskBit | 127);
    const b = Buffer.alloc(8);
    b.writeBigUInt64BE(BigInt(len));
    head.push(...b);
  }
  if (!mask) return Buffer.concat([Buffer.from(head), data]);
  const key = randomBytes(4);
  const out = Buffer.alloc(len);
  for (let i = 0; i < len; i++) out[i] = data[i] ^ key[i & 3];
  return Buffer.concat([Buffer.from(head), key, out]);
}

/** Wraps a socket that has finished the HTTP handshake. `isClient` decides masking both ways. */
export class Connection extends EventEmitter {
  constructor(socket, isClient, head = Buffer.alloc(0), max = MAX_MESSAGE) {
    super();
    this.socket = socket;
    this.isClient = isClient;
    this.max = max;
    this.buf = Buffer.alloc(0);
    this.parts = [];
    this.partOp = 0;
    this.closed = false;
    socket.setNoDelay?.(true);
    // Hold everything until the caller has had a chance to listen (whatever came with the handshake too)
    socket.pause();
    socket.on('data', (d) => this.#feed(d));
    socket.on('close', () => this.#end(1006, 'connection lost'));
    socket.on('error', () => this.#end(1006, 'connection error'));
    setImmediate(() => {
      if (head && head.length) this.#feed(head);
      socket.resume();
    });
  }

  send(data) {
    if (this.closed) return;
    const binary = typeof data !== 'string';
    this.socket.write(encodeFrame(binary ? 2 : 1, binary ? Buffer.from(data) : Buffer.from(data, 'utf8'), this.isClient));
  }

  /** Keeps proxies from dropping a quiet connection. */
  ping() {
    if (!this.closed) this.socket.write(encodeFrame(9, Buffer.alloc(0), this.isClient));
  }

  close(code = 1000, reason = '') {
    if (this.closed) return;
    const b = Buffer.alloc(2 + Buffer.byteLength(reason));
    b.writeUInt16BE(code, 0);
    b.write(reason, 2);
    try { this.socket.write(encodeFrame(8, b, this.isClient)); } catch { /* already gone */ }
    this.#end(code, reason);
    setTimeout(() => this.socket.destroy(), 1000).unref();
  }

  #end(code, reason) {
    if (this.closed) return;
    this.closed = true;
    this.emit('close', code, reason);
  }

  #fail(why) {
    this.close(1002, why);
    this.socket.destroy();
  }

  #feed(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      if (b0 & 0x70) return this.#fail('reserved bits set');
      if (masked === this.isClient) return this.#fail(this.isClient ? 'server frames must not be masked' : 'client frames must be masked');
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) {
        if (this.buf.length < 10) return;
        const big = this.buf.readBigUInt64BE(2);
        if (big > BigInt(this.max)) return this.#fail('message too big');
        len = Number(big); off = 10;
      }
      if (len > this.max) return this.#fail('message too big');
      const need = off + (masked ? 4 : 0) + len;
      if (this.buf.length < need) return;
      let payload = this.buf.subarray(off + (masked ? 4 : 0), need);
      if (masked) {
        const key = this.buf.subarray(off, off + 4);
        const out = Buffer.alloc(len);
        for (let i = 0; i < len; i++) out[i] = payload[i] ^ key[i & 3];
        payload = out;
      } else payload = Buffer.from(payload);
      this.buf = this.buf.subarray(need);
      if (opcode >= 8) { // control frames: never fragmented, at most 125 bytes
        if (!fin || len > 125) return this.#fail('bad control frame');
        if (opcode === 8) { this.close(payload.length >= 2 ? payload.readUInt16BE(0) : 1000); continue; }
        if (opcode === 9) { this.socket.write(encodeFrame(10, payload, this.isClient)); continue; }
        if (opcode === 10) continue;
        return this.#fail('unknown control frame');
      }
      if (opcode === 0) {
        if (!this.partOp) return this.#fail('continuation without a start');
      } else {
        if (this.partOp) return this.#fail('new message before the last one ended');
        if (opcode !== 1 && opcode !== 2) return this.#fail('unknown opcode');
        this.partOp = opcode;
        this.parts = [];
        this.partLen = 0;
      }
      this.parts.push(payload);
      this.partLen += payload.length;
      if (this.partLen > this.max) return this.#fail('message too big');
      if (fin) {
        const msg = Buffer.concat(this.parts);
        const op = this.partOp;
        this.partOp = 0;
        this.parts = [];
        this.emit('message', op === 1 ? msg.toString('utf8') : msg, op === 2);
      }
    }
  }
}

/** Server side: answer an HTTP upgrade request. Returns the connection, or null if it wasn't a valid one. */
export function accept(req, socket, head, protocol = null) {
  const key = req.headers['sec-websocket-key'];
  if (req.method !== 'GET' || !/websocket/i.test(req.headers.upgrade || '') || !key || req.headers['sec-websocket-version'] !== '13') {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    return null;
  }
  const acceptKey = createHash('sha1').update(key + GUID).digest('base64');
  const offered = String(req.headers['sec-websocket-protocol'] || '').split(',').map((s) => s.trim());
  socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${acceptKey}`,
    ...(protocol && offered.includes(protocol) ? [`Sec-WebSocket-Protocol: ${protocol}`] : []), '', ''].join('\r\n'));
  return new Connection(socket, false, head);
}

/** Refuse an upgrade with a status line. */
export function refuse(socket, status, text) {
  socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/** Client side: open a WebSocket. tlsOptions go to tls.connect (for a pinned certificate). */
export function connect(url, { headers = {}, protocol = null, tlsOptions = {}, timeout = 10000, max = MAX_MESSAGE } = {}) {
  const u = new URL(url);
  const secure = u.protocol === 'wss:' || u.protocol === 'https:';
  const port = Number(u.port) || (secure ? 443 : 80);
  const key = randomBytes(16).toString('base64');
  return new Promise((resolve, reject) => {
    const socket = secure
      ? tls.connect({ host: u.hostname, port, servername: net.isIP(u.hostname) ? undefined : u.hostname, ...tlsOptions })
      : net.connect({ host: u.hostname, port });
    const timer = setTimeout(() => { socket.destroy(); reject(new Error('timed out')); }, timeout);
    const fail = (err) => { clearTimeout(timer); socket.destroy(); reject(err); };
    socket.once('error', fail);
    socket.once(secure ? 'secureConnect' : 'connect', () => {
      socket.write([`GET ${u.pathname}${u.search} HTTP/1.1`, `Host: ${u.host}`, 'Upgrade: websocket', 'Connection: Upgrade',
        `Sec-WebSocket-Key: ${key}`, 'Sec-WebSocket-Version: 13', ...(protocol ? [`Sec-WebSocket-Protocol: ${protocol}`] : []),
        ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`), '', ''].join('\r\n'));
    });
    let resp = Buffer.alloc(0);
    const onData = (d) => {
      resp = Buffer.concat([resp, d]);
      const end = resp.indexOf('\r\n\r\n');
      if (end < 0) { if (resp.length > 16384) fail(new Error('bad handshake')); return; }
      socket.off('data', onData);
      const lines = resp.subarray(0, end).toString('latin1').split('\r\n');
      const status = Number((/^HTTP\/1\.1 (\d{3})/.exec(lines[0]) || [])[1]);
      const hdr = Object.fromEntries(lines.slice(1).map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()]; }));
      if (status !== 101) return fail(Object.assign(new Error(`answered ${status || 'something odd'}`), { status, statusText: lines[0] }));
      if (hdr['sec-websocket-accept'] !== createHash('sha1').update(key + GUID).digest('base64')) return fail(new Error('bad handshake'));
      clearTimeout(timer);
      socket.off('error', fail);
      resolve(new Connection(socket, true, resp.subarray(end + 4), max));
    };
    socket.on('data', onData);
  });
}
