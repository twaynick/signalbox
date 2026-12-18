// Small books for the reader tests: an EPUB with a few traps in it, a CBZ and a PDF, made in memory.

import { deflateRawSync, crc32 } from 'node:zlib';

/** A ZIP from [name, contents, stored?] entries. */
export function makeZip(entries) {
  const locals = [];
  const central = [];
  let off = 0;
  for (const [name, data, stored] of entries) {
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const comp = stored ? raw : deflateRawSync(raw);
    const n = Buffer.from(name);
    const crc = crc32(raw) >>> 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x800, 6); lh.writeUInt16LE(stored ? 0 : 8, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x800, 8); ch.writeUInt16LE(stored ? 0 : 8, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, comp);
    central.push(ch, n);
    off += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

// A 1×1 PNG
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==', 'base64');

export function makeEpub(title = 'The Little Signal') {
  const page = (body) => `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>x</title><style>body{color:red}</style><script>alert(1)</script></head><body>${body}</body></html>`;
  return makeZip([
    ['mimetype', 'application/epub+zip', true],
    ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
    ['OEBPS/content.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title><dc:creator>Ada Lovelace</dc:creator></metadata>
      <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/><item id="pic" href="images/pic.png" media-type="image/png"/><item id="css" href="style.css" media-type="text/css"/></manifest>
      <spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`],
    ['OEBPS/nav.xhtml', page('<nav epub:type="toc"><ol><li><a href="text/ch1.xhtml">Chapter One</a></li><li><a href="text/ch2.xhtml#part2">Chapter Two</a></li></ol></nav>')],
    ['OEBPS/text/ch1.xhtml', page(`<section epub:type="chapter"><h1 class="t" style="color:red">Chapter One</h1>
      <p onclick="alert(1)">It was a dark &amp; stormy night &#8212; the <em>signal</em> came&nbsp;through.</p>
      <p><a href="javascript:alert(1)">bad link</a> <a href="https://example.org/more">outside</a> <a href="ch2.xhtml#part2">next part</a></p>
      <img src="../images/pic.png" alt="A picture" onerror="alert(1)"/>
      <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="../images/pic.png"/><script>alert(2)</script></svg>
      <iframe src="https://evil.example"></iframe><form action="x"><input name="a"/></form>
      <p>Less than: 3 &lt; 4 and a <b>bold <i>move</b></p></section>`)],
    ['OEBPS/text/ch2.xhtml', page('<h2 id="part2">Chapter Two</h2><p>The end.</p>')],
    ['OEBPS/images/pic.png', PNG, true],
    ['OEBPS/style.css', 'body{background:url(https://evil.example/x.png)}'],
  ]);
}

export const makeCbz = () => makeZip([['__MACOSX/._p1.png', 'junk'], ['p10.png', PNG, true], ['p2.png', PNG, true], ['p1.png', PNG, true], ['ComicInfo.xml', '<ComicInfo/>']]);
export const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
