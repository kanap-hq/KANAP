import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { assertLegacyStructure } from '../interfaces/interface-legacy-route';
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
  'from_role', 'to_role', 'from_relay', 'to_relay', 'historical',
  'upstream_leg', 'upstream_usage', 'source_deployment_id', 'target_deployment_id',
] as const;
export const EXTENDED_HEADERS = [...INTERFACE_FILE_HEADERS, ...EXTRA_HEADERS];

export const incompatibleFile = () => new ConflictException({
  code: 'INTERFACE_FILE_INCOMPATIBLE',
  message: 'This file cannot describe the selected interfaces. Export them again with a compatible client.',
});

/** The columns a usage row had while a flow held its technical values itself. */
const FORMER_HEADERS = new Set(['env_job_name', 'env_notes', 'source_endpoint', 'target_endpoint', 'integration_tool', 'produced_format', 'result_name']);
/** A file exported before the jobs had their own rows: reading only what is left of it would lose its values. */
export function assertCurrentFile(ignored: readonly string[]) {
  if (ignored.some(header => FORMER_HEADERS.has(header.trim().toLowerCase()))) throw new BadRequestException({
    code: 'INTERFACE_FILE_OLD_FORMAT', message: 'This file was exported by an earlier version, before jobs had their own rows. Export the interfaces again.',
  });
}

export async function assertLegacyFile(mg: EntityManager, tenant: string, ids: string[]) {
  try {
    await assertLegacyStructure(mg, tenant, ids);
  } catch (error) {
    if (error instanceof ConflictException) throw incompatibleFile();
    throw error;
  }
}
