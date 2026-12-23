// Writes tiny Blu-ray subtitle files (.sup) for the tests, because ffmpeg can read those but not make them.

const seg = (type, body, at) => {
  const b = Buffer.alloc(13);
  b.write('PG', 0, 'latin1');
  b.writeUInt32BE(Math.round(at * 90000), 2);
  b[10] = type;
  b.writeUInt16BE(body.length, 11);
  return Buffer.concat([b, body]);
};
const u16 = (...n) => { const b = Buffer.alloc(n.length * 2); n.forEach((x, i) => b.writeUInt16BE(x, i * 2)); return b; };

function rle(px, w, h) {
  const out = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w;) {
      const c = px[y * w + x];
      let n = 1;
      while (x + n < w && px[y * w + x + n] === c && n < 16383) n++;
      if (c && n < 3) for (let i = 0; i < n; i++) out.push(c);
      else { const f = (c ? 0x80 : 0) | (n > 63 ? 0x40 | (n >> 8) : n); out.push(0, f); if (n > 63) out.push(n & 255); if (c) out.push(c); }
      x += n;
    }
    out.push(0, 0);
  }
  return Buffer.from(out);
}

/** cues: [{ s, e, x, y, w, h, px (0 = see-through, 1 = white, 2 = black), again? }]; canvas: the disc picture's size.
 *  again: send the same picture once more partway, the way discs do so players can jump in. */
export function sup(cues, { w: W = 1920, h: H = 1080 } = {}) {
  const out = [];
  let n = 0;
  const screen = (at, state, objs) => seg(0x16, Buffer.concat([u16(W, H), Buffer.from([0x10]), u16(n++), Buffer.from([state, 0, 0, objs.length]), ...objs.map((o) => Buffer.concat([u16(0), Buffer.from([0, 0]), u16(o.x, o.y)]))]), at);
  for (const c of cues) {
    const set = (at, state) => {
      out.push(screen(at, state, [c]), seg(0x17, Buffer.concat([Buffer.from([1, 0]), u16(c.x, c.y, c.w, c.h)]), at));
      out.push(seg(0x14, Buffer.from([0, 0, 0, 16, 128, 128, 0, 1, 235, 128, 128, 255, 2, 16, 128, 128, 255]), at));
      const data = rle(c.px, c.w, c.h);
      const parts = [data.subarray(0, 60000)];
      for (let i = 60000; i < data.length; i += 60000) parts.push(data.subarray(i, i + 60000));
      parts.forEach((p, i) => {
        const flag = (i === 0 ? 0x80 : 0) | (i === parts.length - 1 ? 0x40 : 0);
        const len = data.length + 4;
        const head = i === 0 ? Buffer.concat([Buffer.from([len >> 16, (len >> 8) & 255, len & 255]), u16(c.w, c.h)]) : Buffer.alloc(0);
        out.push(seg(0x15, Buffer.concat([u16(0), Buffer.from([0, flag]), head, p]), at));
      });
      out.push(seg(0x80, Buffer.alloc(0), at));
    };
    set(c.s, 0x80);
    if (c.again) set((c.s + c.e) / 2, 0x40);
    out.push(screen(c.e, 0, []), seg(0x17, Buffer.concat([Buffer.from([1, 0]), u16(c.x, c.y, c.w, c.h)]), c.e), seg(0x80, Buffer.alloc(0), c.e));
  }
  return Buffer.concat(out);
}

/** A white box with a black edge and a see-through border around it */
export function box(w, h) {
  const px = new Uint8Array(w * h);
  for (let y = 4; y < h - 4; y++) for (let x = 4; x < w - 4; x++) px[y * w + x] = y < 10 || y >= h - 10 || x < 10 || x >= w - 10 ? 2 : 1;
  return px;
}
