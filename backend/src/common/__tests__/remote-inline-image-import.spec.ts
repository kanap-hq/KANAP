import * as assert from 'node:assert/strict';
import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import { BadRequestException } from '@nestjs/common';
import { RemoteInlineImageImportService } from '../remote-inline-image-import.service';
import { expectCodedRefusal } from './coded-refusal';

// An image sent byte by byte ends at the total time, as a refusal the person can read; so does an
// image cut before its end. Each refusal has a code the screens translate, next to its message.

const TOO_LARGE_BYTES = 20 * 1024 * 1024 + 1;

async function main() {
  const server = http.createServer(async (req, res) => {
    if (req.url === '/gone.png') { res.writeHead(404); res.end(); return; }
    if (req.url === '/empty.png') { res.writeHead(200, { 'content-type': 'image/png' }); res.end(); return; }
    // The size said first, or found while the image is read.
    if (req.url === '/large.png') { res.writeHead(200, { 'content-length': TOO_LARGE_BYTES }); res.write('x'); return; }
    if (req.url === '/large-unsaid.png') { res.writeHead(200); res.end(Buffer.alloc(TOO_LARGE_BYTES)); return; }
    res.writeHead(200, { 'content-type': 'image/png' });
    // Slow and finite: two seconds at most.
    for (let sent = 0; sent < 40 && !res.destroyed; sent += 1) {
      res.write('x');
      if (req.url === '/cut.png') { res.destroy(); return; }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.SSRF_ALLOWED_HOSTS = '127.0.0.1';
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const service = new RemoteInlineImageImportService();
  service.fetchTimeoutMs = 300;
  try {
    const startedAt = Date.now();
    await assert.rejects(() => service.importFromUrl(`${address}/slow.png`), (error: any) => {
      assert.ok(error instanceof BadRequestException, String(error));
      assert.equal(error.message, 'Unable to fetch remote image: the server did not send it in time');
      return true;
    });
    assert.ok(Date.now() - startedAt < 1_500);
    await assert.rejects(() => service.importFromUrl(`${address}/cut.png`), (error: any) => {
      assert.ok(error instanceof BadRequestException, String(error));
      assert.equal((error.getResponse() as { code?: string }).code, 'IMAGE_IMPORT_FAILED');
      return /^Unable to fetch remote image: /.test(error.message);
    });

    const refused = (url: string, code: string, message: string, params?: Record<string, unknown>) =>
      expectCodedRefusal({ status: 400, code, message, params }, () => service.importFromUrl(url));
    await refused(`${address}/slow.png`, 'IMAGE_IMPORT_TIMEOUT', 'Unable to fetch remote image: the server did not send it in time');
    await refused(`${address}/gone.png`, 'IMAGE_IMPORT_STATUS', 'Unable to fetch remote image: HTTP 404', { status: 404 });
    await refused(`${address}/empty.png`, 'IMAGE_IMPORT_EMPTY', 'Remote image is empty');
    await refused('http://10.0.0.1/image.png', 'IMAGE_IMPORT_ADDRESS', 'Private or internal hosts are not allowed.');
    await refused('ftp://exemple.test/image.png', 'IMAGE_IMPORT_ADDRESS', 'Only http:// or https:// URLs are supported.');
    // Time for the whole image, on a slow machine too.
    service.fetchTimeoutMs = 15_000;
    await refused(`${address}/large.png`, 'IMAGE_IMPORT_TOO_LARGE', 'Image size exceeds 20 MB limit');
    await refused(`${address}/large-unsaid.png`, 'IMAGE_IMPORT_TOO_LARGE', 'Image size exceeds 20 MB limit');
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  console.log('remote-inline-image-import.spec.ts: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
