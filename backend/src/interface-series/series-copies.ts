import { readCopyFlows } from '../interfaces/interface-copy-for-company';
import { readExclusions } from '../interface-bindings/interface-instance-scope';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { EntityManager } from 'typeorm';
import { UUID_RE } from '../common/relations/relation-target';
import { invalid, stable } from '../interface-bindings/interface-instance-commands.service';
import { requireLinkScope } from '../interface-bindings/interface-treatment-reuse';
import { copyChanged, copyVersions, lockCopyOwners } from '../interfaces/interface-copy';
import { lockInterfaceWriteScope } from '../interfaces/interface-companies';
import { underSavepoint } from '../interfaces/interface-composition';
import { readEffectiveLegs, readInterfacePaths } from '../interfaces/interface-usage-read';
import type { InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import type { InterfacesService } from '../interfaces/services/interfaces.service';
import type { InterfaceSeriesPreview, InterfaceSeriesRowOutcome } from './interface-series.service';

const id = z.string().regex(UUID_RE).toLowerCase();
export const seriesCopies = z.strictObject({
  operation: z.literal('create_interface_series'), interface_id: id, model_leg_id: id, side: z.enum(['sources','targets']),
  rows: z.array(z.strictObject({
    application_id: id, name: z.string().trim().min(1), deployments: z.array(z.strictObject({ from: id, to: id })),
  })).min(1).max(50),
});
export type SeriesCopies = z.infer<typeof seriesCopies>;

/** Only the isolated editor can request a series of full copies. A different application replaces
 * one business end, never every leg with the same role. All other deliveries remain intact. */
export async function repeatCopies(
  mg: EntityManager, actor: InterfaceUsageReader, service: InterfacesService, command: SeriesCopies,
  keep: (p: InterfaceSeriesPreview) => boolean, sourceRef = randomUUID() as string,
) {
  const { tenantId: tenant, userId } = actor;
  const ids = [command.interface_id];
  const apps = command.rows.map(r => r.application_id);
  const deployments = command.rows.flatMap(r => r.deployments.map(d => d.to));
  if (new Set(apps).size !== apps.length) throw invalid('rows');
  await lockInterfaceWriteScope(mg, tenant, ids, { applicationIds: apps, deploymentIds: deployments, copyShared: true });
  await lockCopyOwners(mg, tenant, ids);
  await requireLinkScope(mg, actor, ids, 'interface_id');
  const legs = await readEffectiveLegs(mg, tenant, ids, true);
  const leg = legs.find(l => l.id === command.model_leg_id);
  const source = command.side === 'sources';
  const from = source ? leg?.source_application_id : leg?.target_application_id;
  if (!leg || !from || apps.includes(from) || (source ? leg.from_role !== 'source' : leg.to_role !== 'target')) {
    throw invalid('model_leg_id');
  }
  const paths = await readInterfacePaths(mg, tenant, ids);
  const flows = await readCopyFlows(mg, tenant, ids);
  if (flows.length > 10 || flows.length * apps.length > 100) throw invalid('instances');
  const required = new Set(paths.flatMap(p => p.usages.filter(u => u.interface_leg_id === leg.id)
    .map(u => source ? u.source_instance_id : u.target_instance_id)));
  const targets = await mg.query<{ id: string; application_id: string }[]>(`SELECT id, application_id, updated_at::text FROM app_instances
    WHERE tenant_id=$1 AND id=ANY($2::uuid[]) ORDER BY id`, [tenant, deployments]);
  const offered = new Map(targets.map(d => [d.id,d.application_id]));
  const names = await mg.query('SELECT id,name FROM applications WHERE tenant_id=$1 AND id=ANY($2::uuid[]) ORDER BY id',[tenant,apps]);
  if (names.length !== apps.length) throw invalid('application_id');
  const version = (await copyVersions(mg,tenant,ids)).get(command.interface_id);
  const fingerprint = createHash('sha256').update(stable({ tenant, userId, command, names, targets, version })).digest('hex');
  return underSavepoint(mg, 'repeat_interfaces', ({ preview }) => keep(preview), async () => {
    const created: Array<{ id: string; interface_reference: string }> = [];
    for (const row of command.rows) {
      const pairs = new Map(row.deployments.map(d => [d.from,d.to]));
      if (pairs.size !== required.size || pairs.size !== row.deployments.length || row.deployments.some(d =>
        !required.has(d.from) || offered.get(d.to) !== row.application_id)) throw invalid('deployments');
      created.push(await service.duplicate(command.interface_id, tenant, userId, {
        manager: mg, usageReader: actor, copyBindings: true,
        series: { name: row.name, sourceRef, change: { leg: leg.id, side: command.side, from, to: row.application_id, deployments: pairs } },
      }));
    }
    const createdIds = created.map(r => r.id);
    const copies = await readInterfacePaths(mg, tenant, createdIds);
    const byId = new Map(copies.map(c => [c.id, c]));
    const all = await readCopyFlows(mg, tenant, createdIds);
    const skipped = await readExclusions(mg, tenant, createdIds);
    const labels = new Map((await readEffectiveLegs(mg, tenant, createdIds, true)).map(l => [l.id, l.flow_label || l.leg_type]));
    const exclusions = new Map(skipped.map(r => [r.instance_id, r.leg_ids.map(id => labels.get(id)!)]));
    if (copies.some(p => p.out_of_rule)) throw copyChanged();
    const rows = (hidden: boolean): InterfaceSeriesRowOutcome[] => created.map((item, row) => {
      const own = (value: string) => hidden ? null : value;
      const instances = all.filter(p => p.interface_id === item.id);
      return {
        row, interface: { id: own(item.id), interface_reference: own(item.interface_reference), created: true },
        shared_leg_change: null, not_copied: [], to_complete: [],
        instances: instances.map(p => ({
          id: own(p.id), environment: p.environment, name: p.name, created: true, signals: byId.get(p.id)?.anomalies ?? [],
          excluded: exclusions.get(p.id) ?? [],
          bindings: (byId.get(p.id)?.usages ?? []).map(b => ({
            treatment: b.result_name || b.env_job_name,
            leg_type: b.leg_type, shared_config_id: b.shared_config_id && own(b.shared_config_id), shared: !!b.shared_config_id,
            source_application_name: b.source_application_name, target_application_name: b.target_application_name,
            source_environment: b.source_environment, target_environment: b.target_environment,
            outside_interface_instance_environment: b.outside_interface_instance_environment, cross_environment: b.cross_environment,
          })),
        })),
      };
    });
    const preview: InterfaceSeriesPreview = { command, rows: rows(true), shared_leg: null, requires_confirmation: true, blockers: [], fingerprint };
    return { preview, result: { shared_leg_id: null, rows: rows(false) } };
  });
}
