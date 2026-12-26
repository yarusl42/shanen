import { zipSync } from 'fflate';

import { detectTarget, isForeignFile, fromFileParam, toFileParam } from '../detect';

const bytes = (text: string) => new TextEncoder().encode(text);

it('sends every file to its screen, whatever it is called', () => {
  const book = zipSync({ mimetype: [bytes('application/epub+zip'), { level: 0 }], 'a.opf': bytes('x') });
  const backup = zipSync({ 'manifest.json': bytes('{}') });
  expect(detectTarget(book, 'file')).toBe('/reader-import');
  expect(detectTarget(backup, 'a.epub')).toBe('/reader-import');
  expect(detectTarget(backup, 'backup.zip')).toBe('/backup');
  expect(detectTarget(bytes('\uFEFF{\n "format": "x"'), 'msf:42')).toBe('/import');
  expect(detectTarget(bytes('{"a":1}'), 'a.JSON')).toBe('/import');
  expect(detectTarget(bytes('{not json}'), 'notes.txt')).toBe('/reader-import');
  expect(detectTarget(bytes('%PDF-1.7'), 'a')).toBe('/reader-import');
  expect(detectTarget(bytes(''), '')).toBe('/reader-import');
});

it('only opens files of other apps', () => {
  expect(isForeignFile('content://com.android.providers.downloads.documents/document/msf%3A42')).toBe(true);
  for (const uri of [undefined, '', 'file:///data/user/0/x', 'https://a.org/a.pdf', 'content://com.anonymous.learningapp.FileSystemFileProvider/x', 'content://0@com.anonymous.learningapp.x/y', 'content:///x']) {
    expect(isForeignFile(uri)).toBe(false);
  }
});

describe('the address of a file in a route', () => {
  const uri = 'content://com.android.providers/document/msf%3A20/a~b%20%D7%A9%25.md?x=1&y=2';

  it('stays exact however often the router decodes it', () => {
    let param = toFileParam(uri);
    for (let i = 0; i < 4; i++) param = decodeURIComponent(param);
    expect(fromFileParam(param)).toBe(uri);
  });

  it('refuses anything but a file of another app', () => {
    expect(fromFileParam(undefined)).toBeUndefined();
    expect(fromFileParam('~zz')).toBeUndefined();
    expect(fromFileParam(toFileParam('file:///data/x'))).toBeUndefined();
  });
});
