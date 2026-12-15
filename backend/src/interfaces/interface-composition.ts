import { HttpException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { InterfaceChangeBlocker } from '../interface-bindings/interface-instance-commands.service';

/**
 * What a change composed of several commands shares (the creation of a series, the load of an interface
 * file): the INTs and deployments its shared resources reach, the versions its fingerprint reads, the
 * refusal of one command, and the savepoint under which it runs.
 */

/** A row of the state a composed change reads under its locks: an INT, one of its legs, instances or bindings, and its version. */
export type InterfaceVersionRow = { id: string; kind: 'interface' | 'leg' | 'instance' | 'binding'; parent: string | null;
  source_application_id: string | null; target_application_id: string | null; updated_at: Date };

/** The INTs that use the definitions or configurations, and the deployments of those configurations (and of every configuration of the definitions). */
export async function readSharingReach(mg: EntityManager, tenantId: string, legIds: readonly string[], configIds: readonly string[]): Promise<{ interface_ids: string[]; deployment_ids: string[] }> {
  const [used] = await mg.query(
    `SELECT ARRAY(SELECT interface_id FROM interface_legs WHERE tenant_id = $1 AND shared_leg_id = ANY($2::uuid[])
                  UNION SELECT interface_id FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id = ANY($3::uuid[]))::text[] AS interface_ids,
            ARRAY(SELECT unnest(ARRAY[source_instance_id, target_instance_id]) FROM interface_shared_configs
                   WHERE tenant_id = $1 AND (id = ANY($3::uuid[]) OR shared_leg_id = ANY($2::uuid[])))::text[] AS deployment_ids`,
    [tenantId, legIds, configIds],
  );
  return used;
}

/** The INTs, legs, instances and bindings of `interfaceIds`, with their versions. */
export function readInterfaceVersions(mg: EntityManager, tenantId: string, interfaceIds: readonly string[]): Promise<InterfaceVersionRow[]> {
  return mg.query(
    `SELECT id, 'interface' AS kind, NULL::uuid AS parent, source_application_id, target_application_id, updated_at
       FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[])
     UNION ALL SELECT id, 'leg', interface_id, NULL, NULL, updated_at FROM interface_legs WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
     UNION ALL SELECT id, 'instance', interface_id, NULL, NULL, updated_at FROM interface_instances WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
     UNION ALL SELECT id, 'binding', interface_id, NULL, NULL, updated_at FROM interface_bindings WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])`,
    [tenantId, interfaceIds],
  );
}

export type InterfaceCommandRefusal = { code?: string; message?: unknown; params?: Record<string, unknown>; blockers?: InterfaceChangeBlocker[] };

/** The answer of a command that refused (400, 404); any other error is thrown again. */
export function commandRefusal(error: unknown): InterfaceCommandRefusal {
  if (!(error instanceof HttpException) || ![400, 404].includes(error.getStatus())) throw error;
  return error.getResponse() as InterfaceCommandRefusal;
}

/** Runs `run` under a savepoint: its writes stay only when `keep` accepts what it returns, and are rolled back on an error. */
export async function underSavepoint<T>(mg: EntityManager, name: string, keep: (value: T) => boolean, run: () => Promise<T>): Promise<T> {
  await mg.query(`SAVEPOINT ${name}`);
  let kept = false;
  try {
    const value = await run();
    kept = keep(value);
    return value;
  } finally {
    await mg.query(kept ? `RELEASE SAVEPOINT ${name}` : `ROLLBACK TO SAVEPOINT ${name}`);
  }
}
