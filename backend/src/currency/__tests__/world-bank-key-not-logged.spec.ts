import * as assert from 'node:assert/strict';
import * as net from 'net';
import { loggableUrl, WorldBankClient } from '../world-bank-client';

/**
 * The spot rate key (FX_SPOT_API_KEY) travels in the query of the address (`apikey=`). A request
 * that fails on the network logs the address it called: the key is masked there, and no other line
 * of a failed spot read names it.
 */

const KEY = 'spot-key-4d1c9e7b';
const ENV_KEYS = ['FX_SPOT_BASE_URL', 'FX_SPOT_API_KEY', 'WB_RETRY_DELAY_MS'] as const;

/** An address on which nothing listens: the connection is refused at once. */
async function refusedOrigin(): Promise<string> {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no port');
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  return `http://127.0.0.1:${address.port}`;
}

function testTheAddressShown() {
  assert.equal(loggableUrl(new URL(`https://rates.example/v6/latest/EUR?apikey=${KEY}`)), 'https://rates.example/v6/latest/EUR?apikey=***');
  assert.equal(loggableUrl(new URL(`https://rates.example/x?ApiKey=${KEY}&base=EUR`)), 'https://rates.example/x?ApiKey=***&base=EUR');
  assert.equal(loggableUrl(new URL('https://api.worldbank.org/v2/country?format=json')), 'https://api.worldbank.org/v2/country?format=json');
}

async function testNetworkFailure() {
  const snapshot = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));
  const origin = await refusedOrigin();
  process.env.FX_SPOT_BASE_URL = `${origin}/v6/latest`;
  process.env.FX_SPOT_API_KEY = KEY;
  process.env.WB_RETRY_DELAY_MS = '1';
  const lines: string[] = [];
  try {
    const client = new WorldBankClient();
    const capture = (message: unknown) => { lines.push(String(message)); };
    (client as any).logger = { warn: capture, log: capture, debug: capture, error: capture, verbose: capture, fatal: capture };
    assert.equal(await client.fetchSpotRate('EUR'), null, 'no rate');
    assert.ok(lines.some((line) => line.includes(`${origin}/v6/latest/EUR?apikey=***`)), `the address is logged, its key masked: ${lines.join(' | ')}`);
    assert.doesNotMatch(lines.join('\n'), new RegExp(KEY), 'the key reaches no log line');
  } finally {
    for (const key of ENV_KEYS) {
      const value = snapshot.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function run() {
  testTheAddressShown();
  await testNetworkFailure();
  console.log('world-bank-key-not-logged.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
