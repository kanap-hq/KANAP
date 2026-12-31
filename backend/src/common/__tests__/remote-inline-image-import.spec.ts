import * as assert from 'node:assert/strict';
import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import { BadRequestException } from '@nestjs/common';
import { RemoteInlineImageImportService } from '../remote-inline-image-import.service';

// An image sent byte by byte ends at the total time, as a refusal the person can read; so does an
// image cut before its end.

async function main() {
  const server = http.createServer(async (req, res) => {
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
      return /^Unable to fetch remote image: /.test(error.message);
    });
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
