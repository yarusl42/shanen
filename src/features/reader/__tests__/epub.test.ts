import { strToU8, zipSync, type Zippable } from 'fflate';

import { importEpub, resolvePath } from '../epub';
import { ImportCancelled } from '../model';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const CONTAINER = `<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`;

const page = (body: string, attributes = '') =>
  `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Hidden</title>
  <style>p{color:red}</style></head><body ${attributes}>${body}</body></html>`;

type Options = { chapters: string[]; spine?: number[]; language?: string; files?: Record<string, string | Uint8Array>; drop?: string[] };

function makeEpub({ chapters, spine = chapters.map((_, index) => index), language = 'he', files = {}, drop = [] }: Options) {
  const opf = `<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>ספר &amp; סיפור</dc:title><dc:language>${language}</dc:language></metadata>
    <manifest>${chapters.map((_, index) => `<item id="c${index}" href="text/c%20${index}.xhtml" media-type="application/xhtml+xml"/>`).join('')}
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/></manifest>
    <spine><itemref idref="nav"/>${spine.map((index) => `<itemref idref="c${index}"/>`).join('')}</spine></package>`;
  const all: Record<string, string | Uint8Array> = {
    mimetype: 'application/epub+zip',
    'META-INF/container.xml': CONTAINER,
    'OEBPS/book.opf': opf,
    'OEBPS/nav.xhtml': page('<nav><ol><li><a href="text/c%200.xhtml">Contents</a></li></ol></nav>'),
    ...Object.fromEntries(chapters.map((chapter, index) => [`OEBPS/text/c ${index}.xhtml`, chapter])),
    ...files,
  };
  const zip: Zippable = {};
  for (const [name, data] of Object.entries(all)) {
    if (!drop.includes(name)) zip[name] = typeof data === 'string' ? strToU8(data) : data;
  }
  return zipSync(zip);
}

const importOne = async (body: string, attributes?: string, files?: Options['files']) =>
  importEpub(makeEpub({ chapters: [page(body, attributes)], files }), 'book.epub');

describe('importEpub', () => {
  it('reads the chapters in the order of the spine, with ids that depend on their place', async () => {
    const epub = makeEpub({ chapters: [page('<p>ראשון</p>'), page('<p>שני</p><p>שלישי</p>')], spine: [1, 0] });
    const result = await importEpub(epub, 'x.epub');
    expect(result.title).toBe('ספר & סיפור');
    expect(result.blocks.map(({ id, text, section }) => [id, text, section])).toEqual([
      ['s2b1', 'שני', 2],
      ['s2b2', 'שלישי', 2],
      ['s3b1', 'ראשון', 3],
    ]);
    expect(await importEpub(epub, 'x.epub')).toEqual(result);
  });

  it('keeps headings, lists, quotes, emphasis and direction', async () => {
    const { blocks } = await importOne(
      `<h2>פרק <i>א</i></h2><p dir="ltr">An <b>English</b> line</p>
       <ol start="3"><li>שלוש</li><li><p>ארבע</p></li></ol><ul><li>כוכב</li></ul>
       <blockquote><p>ציטוט</p></blockquote><p>שורה<br/>שנייה</p>`,
      'dir="rtl"'
    );
    expect(blocks.map(({ kind, level, marker, direction, text }) => [kind, level, marker, direction, text])).toEqual([
      ['heading', 2, null, 'rtl', 'פרק א'],
      ['paragraph', null, null, 'ltr', 'An English line'],
      ['list-item', null, '3.', 'rtl', 'שלוש'],
      ['list-item', null, '4.', 'rtl', 'ארבע'],
      ['list-item', null, '•', 'rtl', 'כוכב'],
      ['quote', null, null, 'rtl', 'ציטוט'],
      ['paragraph', null, null, 'rtl', 'שורה\nשנייה'],
    ]);
    expect(blocks[0].styles).toEqual([{ start: 4, end: 5, style: 'italic' }]);
    expect(blocks[1].styles).toEqual([{ start: 3, end: 10, style: 'bold' }]);
  });

  it('keeps the text of links and notes only', async () => {
    const { blocks } = await importOne('<p>ראו <a href="https://example.com">כאן</a><a href="#n"><sup>12</sup></a> &lt;b&gt;</p>');
    expect(blocks[0].text).toBe('ראו כאן¹² <b>');
  });

  it('drops scripts, styles and forms, and says what it left out', async () => {
    const { blocks, warnings } = await importOne(
      `<p>לפני</p><script>alert('x')</script><script src="https://evil.example/x.js"/>
       <form><p>שם</p><input value="v"/></form><video src="v.mp4">וידאו</video><p>אחרי</p>`
    );
    expect(blocks.map(({ text }) => text)).toEqual(['לפני', 'אחרי']);
    expect(warnings).toEqual(['Left out: forms, video.']);
  });

  it('stores pictures from the book and marks the others', async () => {
    const { blocks, assets, warnings } = await importOne(
      `<p>א</p><img src="../img/a.png" alt="מפה"/><img src="../img/a.png"/>
       <img src="https://example.com/b.png" alt="Far"/><svg><image xlink:href="../img/bad.png"/></svg>`,
      '',
      { 'OEBPS/img/a.png': PNG, 'OEBPS/img/bad.png': 'not a picture' }
    );
    expect(blocks.map(({ kind, text, asset }) => [kind, text, asset])).toEqual([
      ['paragraph', 'א', null],
      ['image', 'מפה', 'image1.png'],
      ['image', '', 'image1.png'],
      ['notice', '[Picture: Far]', null],
      ['notice', '[Picture]', null],
    ]);
    expect([...assets]).toEqual([['image1.png', PNG]]);
    expect(warnings).toEqual(['Left out: pictures.']);
  });

  it('reports chapters that are missing', async () => {
    const epub = makeEpub({ chapters: [page('<p>א</p>'), page('<p>ב</p>')], drop: ['OEBPS/text/c 1.xhtml'] });
    expect((await importEpub(epub, 'x.epub')).warnings).toEqual(['1 chapter is missing or unreadable.']);
  });

  const encryption = (algorithm: string, uri: string) =>
    `<encryption xmlns:e="http://www.w3.org/2001/04/xmlenc#"><e:EncryptedData><e:EncryptionMethod Algorithm="${algorithm}"/>
     <e:CipherData><e:CipherReference URI="${uri}"/></e:CipherData></e:EncryptedData></encryption>`;

  it('refuses protected books, but not scrambled fonts', async () => {
    const chapters = [page('<p>א</p>')];
    const drm = { 'META-INF/encryption.xml': encryption('http://www.w3.org/2001/04/xmlenc#aes128-cbc', 'OEBPS/text/c0.xhtml') };
    await expect(importEpub(makeEpub({ chapters, files: drm }), 'x')).rejects.toThrow('DRM');
    await expect(importEpub(makeEpub({ chapters, files: { 'META-INF/rights.xml': '<r/>' } }), 'x')).rejects.toThrow('DRM');
    const fonts = { 'META-INF/encryption.xml': encryption('http://www.idpf.org/2008/embedding', 'OEBPS/f.otf') };
    expect((await importEpub(makeEpub({ chapters, files: fonts }), 'x')).blocks).toHaveLength(1);
  });

  it('refuses unsafe paths, damaged files and other archives', async () => {
    const chapters = [page('<p>א</p>')];
    const good = makeEpub({ chapters });
    await expect(importEpub(makeEpub({ chapters, files: { '../evil.xhtml': 'x' } }), 'x')).rejects.toThrow('unsafe');
    await expect(importEpub(makeEpub({ chapters, files: { '/etc/x': 'x' } }), 'x')).rejects.toThrow('unsafe');
    await expect(importEpub(good.slice(0, good.length / 2), 'x')).rejects.toThrow('damaged');
    await expect(importEpub(strToU8('PK not a zip'), 'x')).rejects.toThrow('damaged');
    await expect(importEpub(zipSync({ 'a.txt': strToU8('a') }), 'x')).rejects.toThrow('not an EPUB');
    await expect(importEpub(makeEpub({ chapters, files: { mimetype: 'application/zip' } }), 'x')).rejects.toThrow('not an EPUB');
    await expect(importEpub(makeEpub({ chapters, drop: ['OEBPS/book.opf'] }), 'x')).rejects.toThrow('damaged');
    await expect(importEpub(makeEpub({ chapters: [page('')] }), 'x')).rejects.toThrow('No text');
  });

  it('refuses books that are too large when unpacked', async () => {
    const epub = makeEpub({ chapters: [page('<p>א</p>')], files: { 'big.bin': new Uint8Array(100_000) } });
    const limits = { files: 100, unpacked: 50_000, text: 50_000 };
    await expect(importEpub(epub, 'x', { limits })).rejects.toThrow('too large');
    await expect(importEpub(epub, 'x', { limits: { ...limits, unpacked: 1e6, files: 3 } })).rejects.toThrow('too large');
    await expect(importEpub(epub, 'x', { limits: { files: 100, unpacked: 1e6, text: 10 } })).rejects.toThrow('too large');
  });

  it('can be cancelled between chapters', async () => {
    const controller = new AbortController();
    const chapters = Array.from({ length: 5 }, () => page('<p>א</p>'));
    const seen: number[] = [];
    const result = importEpub(makeEpub({ chapters }), 'x', {
      signal: controller.signal,
      onProgress(done) {
        seen.push(done);
        if (done === 2) controller.abort();
      },
    });
    await expect(result).rejects.toThrow(ImportCancelled);
    expect(seen).toEqual([0, 1, 2]);
  });
});

describe('resolvePath', () => {
  it.each([
    ['OEBPS/a/b.xhtml', '../c.png', 'OEBPS/c.png'],
    ['OEBPS/b.xhtml', 'x%20y.png#z', 'OEBPS/x y.png'],
    ['b.xhtml', '../x', null],
    ['b.xhtml', '%2e%2e/x', null],
    ['b.xhtml', 'file:///etc/passwd', null],
    ['b.xhtml', '//host/x', null],
    ['b.xhtml', '#only', null],
  ])('%s + %s', (from, href, expected) => expect(resolvePath(from, href)).toBe(expected));
});
