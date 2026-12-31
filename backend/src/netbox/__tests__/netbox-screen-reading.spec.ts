import * as assert from 'node:assert/strict';
import { NETBOX_PROVIDER_KEY, NETBOX_PROVIDER_KIND, NetboxConfigService } from '../netbox-config.service';
import { NetboxSyncService } from '../netbox-sync.service';
import { NetboxApiError, type NetboxConnection } from '../netbox.types';

// The lists of the matches are read within one total time. When it passes, the screen says that
// Netbox did not answer in time: the operating systems or the clusters left unread are never told
// as something the token may not read. A longer time set for this Netbox is respected.

const tooLong = async () => { throw new NetboxApiError('reading_too_long', 'too long'); };
const refused = async () => { throw new NetboxApiError('forbidden', 'refused'); };

function reading(lists: Record<string, () => Promise<unknown>>, timeoutSeconds: number | null = null) {
  const config = {
    id: 'cfg-1', tenant_id: 'tenant-1', provider_kind: NETBOX_PROVIDER_KIND, provider_key: NETBOX_PROVIDER_KEY, enabled: true,
    base_url: 'https://netbox.example.com', metadata_json: {}, timeout_seconds: timeoutSeconds,
    credential_ref_json: { kind: 'encrypted', ciphertext: 'stored-token', material_shape: 'api_token' },
  };
  const seen: NetboxConnection[] = [];
  const empty = async (connection: NetboxConnection) => { seen.push(connection); return []; };
  const client = { listRoles: empty, listSites: empty, listPlatforms: empty, listClusters: empty, countVirtualMachines: async () => 0, ...lists };
  const service = new NetboxSyncService(
    {} as any, new NetboxConfigService({ canEncrypt: () => true, decrypt: (value: string) => value } as any), client as any, {} as any, {} as any, {} as any,
  );
  const manager = { getRepository: () => ({ findOne: async () => config }), query: async () => [] } as any;
  // What follows the reading is not this spec's: the lists as they were read are enough.
  return { seen, read: () => (service as any).outsideCall(manager, undefined, (service as any).readMappingLists('tenant-1', (service as any).config.buildConnection(config))) as Promise<any> };
}

async function main() {
  for (const list of ['listPlatforms', 'listClusters']) {
    const { result } = await reading({ [list]: tooLong }).read();
    assert.deepEqual([result.ok, result.error?.errorCode], [false, 'timeout'], list);
    const kept = await reading({ [list]: refused }).read();
    assert.equal(kept.result.ok, true, `${list}: what the token may not read costs that list alone`);
  }
  for (const [seconds, expected] of [[120, 120_000], [30, 60_000], [null, 60_000]] as const) {
    const { seen, read } = reading({}, seconds);
    const startedAt = Date.now();
    await read();
    const given = seen[0].until! - startedAt;
    assert.ok(given >= expected && given < expected + 5_000, `${seconds}: ${given}`);
  }
  console.log('netbox-screen-reading.spec.ts: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
