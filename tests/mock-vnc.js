// The screen of the pretend VM: a small VNC server (RFB 3.8, password sign-in, uncompressed picture) that draws
// colored bars and keeps every key and click it gets in state.vnc.
//
// SB_MOCK_VNC=host:port:password passes it on to a real one instead, for trying the viewer with an actual QEMU:
//   qemu-system-x86_64 -display none -object secret,id=p,data=secret12 -vnc 127.0.0.1:99,password-secret=p
//   SB_MOCK_VNC=127.0.0.1:5999:secret12 node tests/dev.js
import { createCipheriv, randomBytes } from 'node:crypto';
import net from 'node:net';

const W = 640;
const H = 400;
const flip = (b) => { let r = 0; for (let i = 0; i < 8; i++) if (b & (1 << i)) r |= 128 >> i; return r; };
export const REAL = /^(.+):(\d+):(.+)$/.exec(process.env.SB_MOCK_VNC || '');

export function pretendScreen(c, password, state) {
  if (REAL) {
    const s = net.connect(Number(REAL[2]), REAL[1]);
    s.on('data', (d) => c.send(d));
    s.on('close', () => c.close(1000));
    s.on('error', () => c.close(1000));
    c.on('message', (d) => s.write(d));
    c.on('close', () => s.destroy());
    return;
  }
  const got = (state.vnc = { keys: [], clicks: [], open: true });
  const key = Buffer.alloc(8);
  Buffer.from(password, 'latin1').copy(key, 0, 0, 8);
  const k = Buffer.from(key.map(flip));
  const des = createCipheriv('des-ede3-ecb', Buffer.concat([k, k, k]), null).setAutoPadding(false);
  const challenge = randomBytes(16);
  const want = des.update(challenge);
  let buf = Buffer.alloc(0);
  let step = 'version';
  let shift = [16, 8, 0];
  const picture = () => {
    const px = Buffer.alloc(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const rgb = [[20, 90, 200], [220, 60, 60], [40, 170, 90], [240, 200, 60]][Math.floor(x / 160)];
        px.writeUInt32LE(rgb.reduce((n, v, i) => (n | (v << shift[i])) >>> 0, 0), (y * W + x) * 4);
      }
    }
    const head = Buffer.alloc(16); // one rectangle, uncompressed
    head.writeUInt16BE(1, 2); head.writeUInt16BE(W, 8); head.writeUInt16BE(H, 10);
    c.send(head);
    for (let y = 0; y < H; y += 100) c.send(px.subarray(y * W * 4, (y + 100) * W * 4)); // in pieces, like through a proxy
  };
  const take = (n) => { if (buf.length < n) return null; const x = buf.subarray(0, n); buf = buf.subarray(n); return x; };
  const steps = {
    version() { if (!take(12)) return false; c.send(Buffer.from([1, 2])); step = 'type'; return true; },
    type() { if (!take(1)) return false; c.send(challenge); step = 'answer'; return true; },
    answer() {
      const a = take(16);
      if (!a) return false;
      if (!a.equals(want)) { c.send(Buffer.from([0, 0, 0, 1, 0, 0, 0, 2, 110, 111])); c.close(1000); return false; }
      c.send(Buffer.from([0, 0, 0, 0])); step = 'init'; return true;
    },
    init() {
      if (!take(1)) return false;
      const s = Buffer.alloc(28);
      s.writeUInt16BE(W, 0); s.writeUInt16BE(H, 2);
      s.set([32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0], 4);
      s.writeUInt32BE(4, 20); s.write('QEMU', 24);
      c.send(s); step = 'on'; return true;
    },
    on() {
      if (!buf.length || (buf[0] === 2 && buf.length < 4)) return false;
      const size = { 0: 20, 2: buf[0] === 2 ? 4 + 4 * buf.readUInt16BE(2) : 0, 3: 10, 4: 8, 5: 6 }[buf[0]];
      if (!size) { c.close(1002); return false; }
      const m = take(size);
      if (!m) return false;
      if (m[0] === 0) shift = [m[14], m[15], m[16]];
      if (m[0] === 3 && !m[1]) picture();
      if (m[0] === 4) got.keys.push(`${m[1] ? '+' : '-'}${m.readUInt32BE(4).toString(16)}`);
      if (m[0] === 5 && m[1]) got.clicks.push([m[1], m.readUInt16BE(2), m.readUInt16BE(4)]);
      return true;
    },
  };
  c.on('close', () => { got.open = false; });
  c.on('message', (d) => { buf = Buffer.concat([buf, d]); while (steps[step]()); });
  c.send(Buffer.from('RFB 003.008\n'));
}
