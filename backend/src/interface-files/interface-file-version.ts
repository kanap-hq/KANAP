import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { assertLegacyStructure, assertLegacyTreatments } from '../interfaces/interface-legacy-route';
import { interfaceQueryInvalid } from '../interfaces/interface-read-query';
import { INTERFACE_FILE_HEADERS } from './interface-file-columns';

// The default contract remains the original table. Only a client that recognises
// both shapes can ask the API to pick the smallest lossless one.
export function fileVersion(value: unknown) {
  if (value === undefined || value === '1') return '1';
  if (value === 'auto' || value === '2') return value;
  throw interfaceQueryInvalid('file_version', 'Unknown interface file version.');
}

export const EXTRA_HEADERS = [
  'file_version', 'row_count', 'interface_key', 'leg', 'usage', 'position', 'flow_label',
  'from_role', 'to_role', 'from_relay', 'to_relay', 'sources_confirmed', 'historical',
  'upstream_leg', 'upstream_usage', 'source_deployment_id', 'target_deployment_id',
  'produced_format', 'result_name', 'job_runner_instance_id', 'job_runner_label',
] as const;
export const EXTENDED_HEADERS = [...INTERFACE_FILE_HEADERS, ...EXTRA_HEADERS];

export const incompatibleFile = () => new ConflictException({
  code: 'INTERFACE_FILE_INCOMPATIBLE',
  message: 'This file cannot describe the selected interfaces. Export them again with a compatible client.',
});

export async function assertLegacyFile(mg: EntityManager, tenant: string, ids: string[], configs: string[]) {
  try {
    await assertLegacyStructure(mg, tenant, ids);
    await assertLegacyTreatments(mg, tenant, ids, configs);
  } catch (error) {
    if (error instanceof ConflictException) throw incompatibleFile();
    throw error;
  }
  // An old configuration row expresses a single status for all its usages,
  // even when a filter hides one of them or the file names only the owner.
  const [different] = await mg.query(`
    SELECT 1 FROM interface_bindings b
      JOIN interface_shared_configs c ON c.tenant_id = b.tenant_id AND c.id = b.shared_config_id
     WHERE b.tenant_id = $1 AND (b.interface_id = ANY($2::uuid[]) OR c.id = ANY($3::uuid[]))
       AND b.status IS DISTINCT FROM c.status LIMIT 1`, [tenant, ids, configs]);
  if (different) throw incompatibleFile();
}
