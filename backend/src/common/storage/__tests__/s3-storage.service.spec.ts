import * as assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { S3StorageService } from '../s3-storage.service';

type EnvSnapshot = Record<string, string | undefined>;

function snapshotEnv(keys: string[]): EnvSnapshot {
  return keys.reduce<EnvSnapshot>((acc, key) => {
    acc[key] = process.env[key];
    return acc;
  }, {});
}

function restoreEnv(snapshot: EnvSnapshot) {
  for (const [key, value] of Object.entries(snapshot)) {
    if (value === undefined) {
      delete process.env[key];
      continue;
    }
    process.env[key] = value;
  }
}

async function testPutObjectBuffersReadableBodiesBeforeSseFallbackRetry() {
  const envSnapshot = snapshotEnv([
    'S3_ENDPOINT',
    'S3_REGION',
    'S3_FORCE_PATH_STYLE',
    'S3_BUCKET',
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
  ]);

  process.env.S3_ENDPOINT = 'https://example.invalid';
  process.env.S3_REGION = 'test-region';
  process.env.S3_FORCE_PATH_STYLE = 'false';
  process.env.S3_BUCKET = 'test-bucket';
  process.env.AWS_ACCESS_KEY_ID = 'test-key';
  process.env.AWS_SECRET_ACCESS_KEY = 'test-secret';

  try {
    const service = new S3StorageService();
    const seenInputs: any[] = [];

    (service as any).client = {
      send: async (command: any) => {
        const input = command.input;
        seenInputs.push(input);

        if (seenInputs.length === 1) {
          assert.equal(Buffer.isBuffer(input.Body), true);
          assert.equal(input.ServerSideEncryption, 'AES256');
          throw {
            name: 'NotImplemented',
            message: 'explicit SSE header rejected',
            $metadata: { httpStatusCode: 501 },
          };
        }

        if (input.Body instanceof Readable) {
          throw {
            name: 'Error',
            message: 'Unable to calculate hash for flowing readable stream',
          };
        }

        assert.equal(input.ServerSideEncryption, undefined);
        assert.equal(Buffer.isBuffer(input.Body), true);
        assert.equal(input.ContentLength, Buffer.byteLength('hello world'));
        assert.equal(input.Body.toString('utf8'), 'hello world');
        return {};
      },
    };

    await service.putObject({
      key: 'files/test.txt',
      body: Readable.from([Buffer.from('hello world', 'utf8')]),
      contentType: 'text/plain',
      sse: 'AES256',
    });

    assert.equal(seenInputs.length, 2);
  } finally {
    restoreEnv(envSnapshot);
  }
}

/** A service on an in-memory bucket. */
function onMemoryBucket() {
  const envSnapshot = snapshotEnv(['S3_ENDPOINT', 'S3_BUCKET']);
  process.env.S3_ENDPOINT = 'https://example.invalid';
  process.env.S3_BUCKET = 'test-bucket';
  const service = new S3StorageService();
  restoreEnv(envSnapshot);
  const objects = new Map<string, Buffer>();
  let calls = 0;
  (service as any).client = {
    send: async (command: any) => {
      calls += 1;
      const { Key, Body } = command.input;
      switch (command.constructor.name) {
        case 'PutObjectCommand': objects.set(Key, Body); return {};
        case 'DeleteObjectCommand': objects.delete(Key); return {};
        case 'HeadObjectCommand':
        case 'GetObjectCommand': {
          const body = objects.get(Key);
          if (!body) throw { name: 'NoSuchKey', message: 'missing', $metadata: { httpStatusCode: 404 } };
          return { Body: Readable.from([body]), ContentLength: body.length };
        }
        default: throw new Error(command.constructor.name);
      }
    },
  };
  return { service, objects, calls: () => calls };
}

/** A key is a plain path under the bucket: no relative segment, no leading slash. */
async function testKeysOutOfTheirFolderAreRefused() {
  const { service, calls } = onMemoryBucket();
  const refused = ['', '/files/t/a.txt', 'files/t/../b.txt', '../b.txt', 'files/t/..', 'files/./a.txt', 'files/t/.'];
  for (const key of refused) {
    await assert.rejects(() => service.putObject({ key, body: Buffer.from('x') }), /Invalid storage key/, `put ${key}`);
    await assert.rejects(() => service.getObjectStream(key), /Invalid storage key/, `get ${key}`);
    await assert.rejects(() => service.headObject(key), /Invalid storage key/, `head ${key}`);
    await assert.rejects(() => service.deleteObject(key), /Invalid storage key/, `delete ${key}`);
  }
  // A new object is never named with a backslash or a control character either.
  for (const key of ['files/t/a\\b.txt', 'files/t/a\u0013b.txt', 'files/t/a\u007fb.txt']) {
    await assert.rejects(() => service.putObject({ key, body: Buffer.from('x') }), /Invalid storage key/, `put ${JSON.stringify(key)}`);
  }
  assert.equal(calls(), 0, 'nothing reaches the bucket');
}

/**
 * Files stored while their key held the person's file name stay readable and deletable. Some of
 * these keys hold a control character or a backslash: the name of an image imported from an address
 * lost the high byte of its characters (an en dash, U+2013, became U+0013).
 */
async function testKeysHoldingAFileNameStayUsable() {
  const { service, objects } = onMemoryBucket();
  const id = '3f0c2a52-6a0e-4a53-9d0c-0f7f1f3c9b11';
  const names = ['Résumé été.pdf', '日本語の資料.pdf', 'plan 🧾.png', 'a..b...txt', '..hidden.txt', 'Q1 (v2) #3 100%.xlsx', 'Map \u0013 2024.png', 'a\\b.png'];
  for (const name of names) {
    const key = `files/t/applications/a/${id}_${name}`;
    objects.set(key, Buffer.from(name));
    const { stream } = await service.getObjectStream(key);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    assert.equal(Buffer.concat(chunks).toString(), name, `read ${JSON.stringify(name)}`);
    assert.equal((await service.headObject(key))?.contentLength, Buffer.byteLength(name));
    await service.deleteObject(key);
    assert.equal(objects.has(key), false, `deleted ${JSON.stringify(name)}`);
  }
}

async function run() {
  await testPutObjectBuffersReadableBodiesBeforeSseFallbackRetry();
  await testKeysOutOfTheirFolderAreRefused();
  await testKeysHoldingAFileNameStayUsable();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
