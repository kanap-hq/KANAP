import * as assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import * as http from 'node:http';
import multer = require('multer');
import { contentDisposition } from '../content-disposition';
import { fixMulterFilename } from '../upload';

// The name of an uploaded file, as multer gives it and as the app keeps it:
// - a browser sends the bytes of the UTF-8 name, multer reads them one character per byte: the name
//   is decoded back, accents, other scripts and emoji included;
// - a name that already holds its real characters (a `filename*` parameter, an image imported from
//   an address) is kept as it is;
// - the name is one file name: its last segment, without separator nor control character.

/** The name as multer hands it over: one character per byte. */
const asMulter = (name: string) => Buffer.from(name, 'utf8').toString('latin1');

const NAMES = [
  'report.pdf',
  'Résumé été.pdf',
  'Straße – Übersicht (v2).docx',
  "L’offre d'été.txt",
  '日本語の資料.pdf',
  'Договор №5.pdf',
  'العقد.pdf',
  'plan 🧾👩‍💻.png',
];

function testNames() {
  for (const name of NAMES) {
    assert.equal(fixMulterFilename(asMulter(name)), name, `decoded: ${name}`);
    assert.equal(fixMulterFilename(name), name, `kept: ${name}`);
  }
  assert.equal(fixMulterFilename(undefined), '');
  assert.equal(fixMulterFilename(''), '');
}

function testOneSegment() {
  assert.equal(fixMulterFilename('folder/report.pdf'), 'report.pdf');
  assert.equal(fixMulterFilename('C:\\folder\\report.pdf'), 'report.pdf');
  assert.equal(fixMulterFilename('re\u0000po\u001frt\u007f.pdf'), 'report.pdf');
  // Characters whose low byte is a separator stay the characters they are.
  assert.equal(fixMulterFilename('a\u012fb\u015cc.pdf'), 'a\u012fb\u015cc.pdf');
}

/** The name of `header` once a real multipart request has gone through multer. */
async function throughMulter(header: Buffer): Promise<string> {
  const upload = multer({ storage: multer.memoryStorage() }).single('file');
  const server = http.createServer((req, res) => {
    upload(req as any, res as any, (err: unknown) => {
      res.end(JSON.stringify(err ? { error: String(err) } : { name: (req as any).file?.originalname }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const body = Buffer.concat([
      Buffer.from('--b\r\nContent-Disposition: form-data; name="file"; '), header,
      Buffer.from('\r\nContent-Type: text/plain\r\n\r\nnote\r\n--b--\r\n'),
    ]);
    const response = await fetch(`http://127.0.0.1:${port}/`, { method: 'POST', body, headers: { 'content-type': 'multipart/form-data; boundary=b' } });
    const parsed = await response.json() as { name?: string; error?: string };
    assert.equal(parsed.error, undefined);
    return parsed.name ?? '';
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

/** The value of a `filename*` parameter (RFC 5987): these four are escaped too. */
const extValue = (name: string) => encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);

/** From the request to the download header: the person finds the name they gave. */
async function testThroughARequest() {
  for (const name of NAMES) {
    const sent = [Buffer.from(`filename="${name}"`), Buffer.from(`filename*=utf-8''${extValue(name)}`)];
    for (const header of sent) {
      const kept = fixMulterFilename(await throughMulter(header));
      assert.equal(kept, name, `${header.toString().slice(0, 10)}: ${name}`);
      const disposition = contentDisposition(kept);
      const encoded = /filename\*=UTF-8''(.+)$/.exec(disposition)?.[1];
      assert.equal(encoded ? decodeURIComponent(encoded) : /filename="(.+)"$/.exec(disposition)?.[1], name, `downloaded: ${name}`);
    }
  }
}

async function run() {
  testNames();
  testOneSegment();
  await testThroughARequest();
  console.log('upload-filename.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
