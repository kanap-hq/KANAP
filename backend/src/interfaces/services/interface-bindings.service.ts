import { assertLegacyStructure } from '../interface-legacy-route';
import { assertDistinctInstances, readDuplicateState } from '../../interface-bindings/interface-duplicates';
import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { lockInterfaceInstances } from '../interface-instance-write';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { InterfaceOwner } from '../interface-owner.entity';
import { InterfaceCompany } from '../interface-company.entity';
import { InterfaceDependency } from '../interface-dependency.entity';
import { InterfaceKeyIdentifier } from '../interface-key-identifier.entity';
import { InterfaceLink } from '../interface-link.entity';
import { InterfaceDataResidency } from '../interface-data-residency.entity';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { Application } from '../../applications/application.entity';
import { AuditService, AuditSourceOptions } from '../../audit/audit.service';
import { assertRestrictionAdds, interfaceBadRequest, interfaceEndApplications, lockInterfaceForRestriction, readInterfaceCompanies } from '../interface-companies';
import { assertWebLinkUrl } from '../../common/web-link-url';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { resolveCatalogCode } from '../../it-ops-settings/catalog-resolve';
import { normalizeBindingLifecycle } from '../../interface-bindings/interface-bindings.service';
import { readEffectiveLegs } from '../interface-usage-read';
import { readKeptInterfaceInstances, type InterfaceInstanceSelection } from '../interface-instance-selection';
import {
  assertInterfaceUsageReader,
  type InterfaceDetailOptions,
  InterfacesBaseService,
  publicLeg,
  ServiceOpts,
} from './interfaces-base.service';
import type { HistoricalListOptions, InterfaceListOptions, TargetListOptions } from './interfaces-list.service';
import { readInterfaceRelations, setInterfaceRelation, type InterfaceRelationsDeps } from '../interface-relations';
import { effectiveConnectionAssetsSql } from '../../connections/effective-connection-assets';
import { readEffectiveRiskOfConnections } from '../../connections/services/connections-base.service';
import {
  databaseOrder, linkUsagesOf, readCrossReadAccess, type StoredConnectionLink,
} from '../../interface-connection-links/connection-link-usages';
import {
  assertRemovalRuns,
  COMPANY_REMOVAL_SOURCE,
  planRestrictionChange,
  runCompanyRemoval,
  type CompanyRemoval,
} from '../../applications/application-company-removal';

/** One row per physical link and usage of an interface, with its connection, as the reader below returns it. */
type InterfaceLinkRow = {
  link_id: string; binding_id: string; owner: 'binding' | 'shared_config'; shared_config_id: string | null; notes: string | null;
  interface_instance_id: string; interface_instance_name: string | null; environment: string;
  source_environment: string | null; target_environment: string | null; binding_status: string; leg_type: string;
  connection_id: string; connection_reference: string; connection_name: string; topology: string; lifecycle: string;
  criticality: string | null; data_class: string | null; contains_pii: boolean; risk_mode: string | null;
  protocol_codes: string[] | null; source_asset_id: string | null; destination_asset_id: string | null;
  source_entity_code: string | null; destination_entity_code: string | null;
  source_server_name: string | null; destination_server_name: string | null;
  source_is_cluster: boolean | null; destination_is_cluster: boolean | null; order_index?: number;
};

export type InterfaceConnectionLinksTarget = Promise<
  Awaited<ReturnType<InterfaceBindingsManagementService['targetConnectionLinks']>> | { items: []; withheld: 'infrastructure' }
>;
export type InterfaceConnectionLinksHistorical = ReturnType<InterfaceBindingsManagementService['historicalConnectionLinks']>;

/**
 * Service for managing interface bindings and related operations.
 */
@Injectable()
export class InterfaceBindingsManagementService extends InterfacesBaseService {
  constructor(
    @InjectRepository(InterfaceEntity) repo: Repository<InterfaceEntity>,
    @InjectRepository(InterfaceLeg) legs: Repository<InterfaceLeg>,
    @InjectRepository(InterfaceMiddlewareApplication) middlewareApps: Repository<InterfaceMiddlewareApplication>,
    @InjectRepository(Application) apps: Repository<Application>,
    @InjectRepository(InterfaceBinding) bindings: Repository<InterfaceBinding>,
    itOpsSettings: ItOpsSettingsService,
    private readonly audit: AuditService,
  ) {
    super(repo, legs, middlewareApps, apps, bindings, itOpsSettings);
  }

  /**
   * List legs for an interface.
   */
  async listLegs(interfaceId: string, opts?: InterfaceDetailOptions) {
    const mg = this.getManager(opts);
    if (opts?.usageReader) {
      await assertInterfaceUsageReader(mg, opts.usageReader);
      interfaceId = await this.resolveInterfaceIdentifier(interfaceId, mg);
    }
    const tenantId = opts?.usageReader?.tenantId ?? await this.resolveTenantId(mg);
    const legs = await readEffectiveLegs(mg, tenantId, [interfaceId]);
    return { items: opts?.usageReader ? legs : legs.map(publicLeg) };
  }

  /**
   * Update legs for an interface.
   */
  async updateLegs(
    interfaceId: string,
    body: any,
    tenantId: string,
    userId: string | null,
    opts?: ServiceOpts & { audit?: AuditSourceOptions; duplicateBatch?: boolean },
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const intfRepo = this.getRepo(mg);
    const legRepo = this.getLegRepo(mg);

    if (!body || typeof body !== 'object' || !Array.isArray(body.items)) {
      throw new BadRequestException('items array is required');
    }

    await this.itOpsSettings.lockSettingsForWrite(tenantId, mg);
    const existingInterface = await intfRepo.findOne({
      where: { tenant_id: tenantId, id: interfaceId }, lock: { mode: 'pessimistic_write' },
    });
    if (!existingInterface) throw new NotFoundException('Interface not found');

    await assertLegacyStructure(mg, tenantId, [interfaceId]);
    const legs = await legRepo.find({ where: { tenant_id: tenantId, interface_id: interfaceId } });
    if (legs.length === 0) {
      return { items: [] };
    }
    const beforeSnapshot = legs.map((leg) => ({
      id: leg.id,
      leg_type: leg.leg_type,
      order_index: leg.order_index,
      trigger_type: leg.trigger_type,
      integration_pattern: leg.integration_pattern,
      data_format: leg.data_format,
      job_name: leg.job_name,
    }));

    const legById = new Map<string, InterfaceLeg>();
    for (const leg of legs) {
      legById.set(leg.id, leg);
    }

    // T24: a leg on a shared definition takes its four properties from it; its own columns stay empty.
    const definitions = legs.some((leg) => leg.shared_leg_id)
      ? new Map((await readEffectiveLegs(mg, tenantId, [interfaceId])).map((leg) => [leg.id, leg])) : null;
    const settings = definitions && await this.itOpsSettings.getSettingsForWrite(tenantId, mg);
    const catalogs = { trigger_type: 'interfaceTriggerTypes', integration_pattern: 'interfacePatterns', data_format: 'interfaceFormats' } as const;

    // Rule P7, the interface being the record: a retired value one of its legs holds stays offered to its legs.
    const toUpdate: InterfaceLeg[] = [];
    for (const item of body.items as any[]) {
      const legId = String(item?.id || '').trim();
      if (!legId) continue;
      const found = legById.get(legId);
      if (!found) continue;
      const next = { ...found };
      const effective = found.shared_leg_id ? definitions?.get(found.id) : undefined;
      if (effective && settings) {
        // A catalog value: the effective one as stored, or one resolving to the same code.
        const resolve = (field: keyof typeof catalogs, value: unknown) => resolveCatalogCode(value, settings[catalogs[field]] || []);
        const changed = (Object.keys(catalogs) as Array<keyof typeof catalogs>).some((field) => item[field] !== undefined
            && String(item[field] ?? '').trim() !== effective[field] && resolve(field, item[field]) !== resolve(field, effective[field]))
          || (item.job_name !== undefined && (String(item.job_name ?? '').trim() || null) !== effective.job_name);
        if (changed) {
          throw interfaceBadRequest('INTERFACE_LEG_SHARED', 'This step uses a shared definition. Change the definition instead.');
        }
        next.updated_at = new Date();
        toUpdate.push(next);
        continue;
      }

      if (item.trigger_type !== undefined) {
        next.trigger_type = await this.normalizeLegEnum(
          item.trigger_type,
          tenantId,
          'interfaceTriggerTypes',
          'trigger_type',
          mg,
          legs.map((leg) => leg.trigger_type),
        );
      }
      if (item.integration_pattern !== undefined) {
        next.integration_pattern = await this.normalizeLegEnum(
          item.integration_pattern,
          tenantId,
          'interfacePatterns',
          'integration_pattern',
          mg,
          legs.map((leg) => leg.integration_pattern),
        );
      }
      if (item.data_format !== undefined) {
        next.data_format = await this.normalizeLegEnum(
          item.data_format,
          tenantId,
          'interfaceFormats',
          'data_format',
          mg,
          legs.map((leg) => leg.data_format),
        );
      }
      if (item.job_name !== undefined) {
        const text = String(item.job_name ?? '').trim();
        next.job_name = text.length === 0 ? null : text;
      }

      next.updated_at = new Date();
      toUpdate.push(next);
    }

    // The effective values, as `listLegs` reads them: a leg on a shared definition gives the definition's.
    const effectiveLegs = async () => ({ items: (await readEffectiveLegs(mg, tenantId, [interfaceId])).map(publicLeg) });
    if (toUpdate.length === 0) {
      return effectiveLegs();
    }

    const prior = opts?.duplicateBatch ? null : await readDuplicateState(mg, tenantId, [interfaceId]);
    await legRepo.save(toUpdate);
    if (prior) await assertDistinctInstances(mg, tenantId, [interfaceId], prior);

    const updatedLegs = await legRepo.find({
      where: { tenant_id: tenantId, interface_id: interfaceId },
      order: { order_index: 'ASC' as any, created_at: 'ASC' as any },
    });
    await this.audit.log(
      {
        table: 'interface_legs',
        recordId: interfaceId,
        action: 'update',
        before: beforeSnapshot,
        after: updatedLegs.map((leg) => ({
          id: leg.id,
          leg_type: leg.leg_type,
          order_index: leg.order_index,
          trigger_type: leg.trigger_type,
          integration_pattern: leg.integration_pattern,
          data_format: leg.data_format,
          job_name: leg.job_name,
        })),
        userId,
        ...(opts?.audit ? { source: opts.audit.source, sourceRef: opts.audit.sourceRef ?? null } : {}),
      },
      { manager: mg },
    );
    return effectiveLegs();
  }

  /**
   * The network links of an interface, read through both owners of a link (its binding or the shared
   * configuration the binding uses). Historical: one row per link and usage, the stored risk values.
   * With a usage reader (server side only): one item per physical link with the usages of this
   * interface (of the selected instances), its effective risk, and nothing about the network without
   * Infrastructure (`withheld`).
   */
  listConnectionLinksForInterface(interfaceId: string, tenantId: string, query: any, opts: TargetListOptions): InterfaceConnectionLinksTarget;
  listConnectionLinksForInterface(interfaceId: string, tenantId: string, query: any, opts?: HistoricalListOptions): InterfaceConnectionLinksHistorical;
  listConnectionLinksForInterface(interfaceId: string, tenantId: string, query: any, opts?: InterfaceListOptions):
    Promise<Awaited<InterfaceConnectionLinksTarget | InterfaceConnectionLinksHistorical>>;
  async listConnectionLinksForInterface(interfaceId: string, tenantId: string, query: any, opts?: InterfaceListOptions) {
    const mg = this.getManager(opts);
    if (!tenantId) throw new BadRequestException('Tenant context is required');
    const reader = opts?.usageReader ?? opts?.historicalReader;
    if (reader) {
      await assertInterfaceUsageReader(mg, reader);
      if (reader.tenantId !== tenantId) throw new BadRequestException('Invalid tenant context');
    }
    await this.ensureInterfaceIn(mg, tenantId, interfaceId);
    if (reader && !(await readCrossReadAccess(mg, reader)).infrastructure) {
      return { items: [], withheld: 'infrastructure' as const };
    }
    if (opts?.usageReader) return this.targetConnectionLinks(interfaceId, opts as TargetListOptions);
    if (opts?.interfaceInstanceSelection) throw new Error('An interface instance selection needs its usage reader.');
    return this.historicalConnectionLinks(interfaceId, tenantId, query, opts);
  }

  private async historicalConnectionLinks(interfaceId: string, tenantId: string, query: any, opts?: ServiceOpts) {
    const mg = opts?.manager ?? this.repo.manager;
    const environment = query?.environment ? this.normalizeEnvironment(query.environment) : null;
    const rows = await this.readInterfaceLinkRows(mg, tenantId, interfaceId, { environment });
    const connections = await this.linkConnections(mg, tenantId, rows);
    const items = rows.map((row) => ({
      id: row.link_id,
      binding_id: row.binding_id,
      environment: row.environment,
      leg_type: row.leg_type,
      binding_status: normalizeBindingLifecycle(row.binding_status),
      connection: connections(row),
    }));
    return { items };
  }

  private async targetConnectionLinks(interfaceId: string, opts: TargetListOptions) {
    const mg = this.getManager(opts);
    const reader = opts.usageReader;
    const rows = await this.readInterfaceLinkRows(mg, reader.tenantId, interfaceId, { selection: opts.interfaceInstanceSelection });
    const connections = await this.linkConnections(mg, reader.tenantId, rows);
    const catalog = await this.itOpsSettings.getClassificationCatalog(reader.tenantId, { manager: mg });
    const risks = await readEffectiveRiskOfConnections(mg, reader.tenantId, rows.map((row) => row.connection_id), catalog);
    const links = new Map<string, ReturnType<typeof targetLink>>();
    function targetLink(row: InterfaceLinkRow) {
      const risk = risks.get(row.connection_id);
      return {
        id: row.link_id, owner: row.owner, shared_config_id: row.shared_config_id, notes: row.notes,
        connection: {
          ...connections(row),
          effective_criticality: risk?.effective_criticality ?? null,
          effective_data_class: risk?.effective_data_class ?? null,
          effective_contains_pii: risk?.effective_contains_pii ?? false,
          classification_incomplete: risk?.classification_incomplete ?? true,
        },
        usages: [] as Array<{
          interface_binding_id: string; interface_instance_id: string; interface_instance_name: string | null;
          environment: string; source_environment: string | null; target_environment: string | null;
          leg_type: string; binding_status: string;
        }>,
        usage_count: 0,
      };
    }
    for (const row of rows) {
      const link = links.get(row.link_id) ?? links.set(row.link_id, targetLink(row)).get(row.link_id)!;
      link.usages.push({
        interface_binding_id: row.binding_id, interface_instance_id: row.interface_instance_id,
        interface_instance_name: row.interface_instance_name, environment: row.environment,
        source_environment: row.source_environment, target_environment: row.target_environment,
        leg_type: row.leg_type, binding_status: normalizeBindingLifecycle(row.binding_status),
      });
      link.usage_count = link.usages.length;
    }
    return { items: [...links.values()], withheld: null };
  }

  private async ensureInterfaceIn(mg: EntityManager, tenantId: string, interfaceId: string) {
    const target = await this.getRepo(mg).findOne({ where: { id: interfaceId, tenant_id: tenantId } as any });
    if (!target) {
      throw new NotFoundException('Interface not found');
    }
  }

  /**
   * The usages of the interface with their links, through both owners of a link: the attachment `environment`
   * (historical filter) or the instances of a `selection`. A link whose binding has no leg in this tenant stays out, as
   * before. The usages, then each table by ids, put together here: joined to the links of the workspace, a planner with
   * stale statistics reads a whole table for each usage.
   */
  private async readInterfaceLinkRows(
    mg: EntityManager, tenantId: string, interfaceId: string,
    by: { environment?: string | null; selection?: InterfaceInstanceSelection },
  ): Promise<InterfaceLinkRow[]> {
    const kept = by.selection ? new Set((await readKeptInterfaceInstances(mg, tenantId, by.selection, [interfaceId])).map((row) => row.id)) : null;
    const bindings: Array<Record<string, any> & { id: string; shared_config_id: string | null }> = (await mg.query(
      `SELECT b.id, b.interface_instance_id, b.environment, b.interface_leg_id, b.shared_config_id, b.status, b.source_instance_id, b.target_instance_id
         FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_id = $2`, [tenantId, interfaceId]))
      .filter((b: Record<string, any>) => (!by.environment || b.environment === by.environment) && (!kept || kept.has(b.interface_instance_id)));
    const byId = async (sql: string, values: unknown[]) => {
      const wanted = [...new Set(values.filter(Boolean))];
      return new Map<string, Record<string, any>>((wanted.length ? await mg.query(sql, [tenantId, wanted]) : [])
        .map((row: Record<string, any>) => [row.id, row]));
    };
    const ids = (values: unknown[]) => [...new Set(values.filter(Boolean))];
    const links: StoredConnectionLink[] = bindings.length ? await mg.query(`SELECT x.id, x.connection_id, x.notes, x.interface_binding_id, x.shared_config_id
        FROM interface_connection_links x WHERE x.tenant_id = $1 AND (x.interface_binding_id = ANY($2::uuid[]) OR x.shared_config_id = ANY($3::uuid[]))`,
    [tenantId, ids(bindings.map((b) => b.id)), ids(bindings.map((b) => b.shared_config_id))]) : [];
    const usages = linkUsagesOf(links, bindings).filter((usage) => usage.binding);
    const used = usages.map(({ binding }) => binding!);
    const legs = await byId('SELECT l.id, l.leg_type, l.order_index FROM interface_legs l WHERE l.tenant_id = $1 AND l.id = ANY($2::uuid[])',
      used.map((b) => b.interface_leg_id));
    const connections = await byId(`SELECT c.id, c.connection_reference, c.name, c.topology, c.lifecycle, c.criticality, c.data_class, c.contains_pii,
        c.risk_mode, c.source_asset_id, c.destination_asset_id, c.source_entity_code, c.destination_entity_code
       FROM connections c WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[])`, usages.map(({ link }) => link.connection_id));
    const instances = await byId('SELECT p.id, p.name FROM interface_instances p WHERE p.tenant_id = $1 AND p.id = ANY($2::uuid[])',
      used.map((b) => b.interface_instance_id));
    const deployments = await byId('SELECT s.id, s.environment FROM app_instances s WHERE s.tenant_id = $1 AND s.id = ANY($2::uuid[])',
      used.flatMap((b) => [b.source_instance_id, b.target_instance_id]));
    const servers = await byId('SELECT a.id, a.name, a.is_cluster FROM assets a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])',
      [...connections.values()].flatMap((c) => [c.source_asset_id, c.destination_asset_id]));
    const protocols = new Map<string, string[]>((connections.size ? await mg.query(
      `SELECT cp.connection_id, array_agg(DISTINCT cp.connection_type_code ORDER BY cp.connection_type_code) AS codes FROM connection_protocols cp
        WHERE cp.tenant_id = $1 AND cp.connection_id = ANY($2::uuid[]) AND cp.connection_type_code IS NOT NULL GROUP BY cp.connection_id`,
      [tenantId, [...connections.keys()]]) : []).map((row: { connection_id: string; codes: string[] }) => [row.connection_id, row.codes]));
    const rows: InterfaceLinkRow[] = usages.flatMap(({ link, owner, shared_config_id, binding }) => {
      const b = binding!;
      const [leg, c] = [legs.get(b.interface_leg_id), connections.get(link.connection_id)];
      if (!leg || !c) return [];
      const p = instances.get(b.interface_instance_id);
      const [src, dst] = [c.source_asset_id ? servers.get(c.source_asset_id) : undefined, c.destination_asset_id ? servers.get(c.destination_asset_id) : undefined];
      return [{
        link_id: link.id, binding_id: b.id, owner, shared_config_id, notes: link.notes, interface_instance_id: b.interface_instance_id,
        interface_instance_name: p?.name ?? null, environment: b.environment,
        source_environment: deployments.get(b.source_instance_id)?.environment ?? null, target_environment: deployments.get(b.target_instance_id)?.environment ?? null,
        binding_status: b.status, leg_type: leg.leg_type,
        connection_id: c.id, connection_reference: c.connection_reference, connection_name: c.name, topology: c.topology, lifecycle: c.lifecycle,
        criticality: c.criticality, data_class: c.data_class, contains_pii: c.contains_pii, risk_mode: c.risk_mode,
        source_asset_id: c.source_asset_id, destination_asset_id: c.destination_asset_id,
        source_entity_code: c.source_entity_code, destination_entity_code: c.destination_entity_code,
        source_server_name: src?.name ?? null, source_is_cluster: src?.is_cluster ?? null,
        destination_server_name: dst?.name ?? null, destination_is_cluster: dst?.is_cluster ?? null,
        protocol_codes: protocols.get(c.id) ?? [], order_index: leg.order_index,
      }];
    });
    const order = await databaseOrder(mg, [['text', rows.map((r) => r.connection_name)], ['text', rows.map((r) => r.connection_reference)],
      ['text', rows.map((r) => r.environment)], ['int', rows.map((r) => r.order_index)], ['uuid', rows.map((r) => r.link_id)],
      ['uuid', rows.map((r) => r.binding_id)]]);
    return order.map((at) => rows[at]);
  }

  /**
   * The historical connection object of each row. Its servers come through the effective definition:
   * its named places (the endpoints, its multi-server list, the equipment of its hops) and the members
   * of the clusters it names, in one query.
   */
  private async linkConnections(mg: EntityManager, tenantId: string, rows: InterfaceLinkRow[]) {
    const settings = await this.itOpsSettings.getSettings(tenantId, { manager: mg });
    const entityLabelMap = new Map(
      (settings.entities || []).map((e: any) => [String(e.code || '').trim().toLowerCase(), e.label || e.code]),
    );
    const connIds = Array.from(new Set(rows.map((r) => r.connection_id))).filter(Boolean);
    const serverIdsByConnection = new Map<string, Set<string>>();
    if (connIds.length > 0) {
      const serverRows: Array<{ connection_id: string; asset_id: string }> = await mg.query(
        `SELECT DISTINCT e.connection_id, e.asset_id
           FROM (${effectiveConnectionAssetsSql({ tenant: '$1', connections: '$2' })}) e
          ORDER BY e.connection_id, e.asset_id`,
        [tenantId, connIds],
      );
      for (const row of serverRows) {
        if (!serverIdsByConnection.has(row.connection_id)) serverIdsByConnection.set(row.connection_id, new Set());
        serverIdsByConnection.get(row.connection_id)!.add(row.asset_id);
      }
    }
    const label = (code: string | null) => code
      ? entityLabelMap.get(String(code).trim().toLowerCase()) || code
      : null;
    return (row: InterfaceLinkRow) => ({
      id: row.connection_id,
      connection_reference: row.connection_reference,
      name: row.connection_name,
      topology: row.topology,
      lifecycle: row.lifecycle,
      criticality: row.criticality,
      data_class: row.data_class,
      contains_pii: !!row.contains_pii,
      risk_mode: (row.risk_mode || 'manual') as 'manual' | 'derived',
      protocol_codes: Array.isArray(row.protocol_codes)
        ? row.protocol_codes.map((c: any) => String(c || '').trim().toLowerCase()).filter(Boolean)
        : [],
      source_server_id: row.source_asset_id,
      destination_server_id: row.destination_asset_id,
      source_asset_id: row.source_asset_id,
      destination_asset_id: row.destination_asset_id,
      source_entity_code: row.source_entity_code ? String(row.source_entity_code).trim().toLowerCase() : null,
      destination_entity_code: row.destination_entity_code ? String(row.destination_entity_code).trim().toLowerCase() : null,
      source_server_name: row.source_server_name,
      destination_server_name: row.destination_server_name,
      source_is_cluster: !!row.source_is_cluster,
      destination_is_cluster: !!row.destination_is_cluster,
      source_entity_label: label(row.source_entity_code),
      destination_entity_label: label(row.destination_entity_code),
      server_ids: Array.from(serverIdsByConnection.get(row.connection_id) ?? []),
    });
  }

  /**
   * List owners for an interface.
   */
  async listOwners(interfaceId: string, opts?: ServiceOpts) {
    const mg = opts?.manager ?? this.repo.manager;
    return mg.getRepository(InterfaceOwner).find({ where: { interface_id: interfaceId } as any });
  }

  /**
   * Bulk replace owners for an interface.
   */
  async bulkReplaceOwners(
    interfaceId: string,
    owners: Array<{ user_id: string; owner_type: 'business' | 'it' }>,
    userId?: string | null,
    opts?: ServiceOpts,
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(InterfaceOwner);
    const existing = await repo.find({ where: { interface_id: interfaceId } as any });
    const beforeState = existing.map((o) => `${o.owner_type}:${o.user_id}`).sort();
    if (existing.length) await repo.delete({ id: In(existing.map((x) => x.id)) as any });
    let afterRows: InterfaceOwner[] = [];
    if (owners && owners.length) {
      const rows = owners.map((o) =>
        repo.create({
          interface_id: interfaceId,
          user_id: o.user_id,
          owner_type: o.owner_type,
        }),
      );
      afterRows = await repo.save(rows);
    }
    const afterState = afterRows.map((o) => `${o.owner_type}:${o.user_id}`).sort();
    if (JSON.stringify(beforeState) !== JSON.stringify(afterState)) {
      await this.audit.log(
        {
          table: 'interface_owners',
          recordId: interfaceId,
          action: 'update',
          before: beforeState,
          after: afterState,
          userId: userId ?? null,
        },
        { manager: mg },
      );
    }
    return this.listOwners(interfaceId, { manager: mg });
  }

  /**
   * The restriction of an interface (`interface-companies.ts`): its links, each with its company's
   * name and whether it breaks rule I2 (`out_of_rule`).
   */
  async listCompanies(interfaceId: string, opts?: ServiceOpts) {
    const mg = opts?.manager ?? this.repo.manager;
    const id = await this.resolveInterfaceIdentifier(interfaceId, mg);
    const intf = await this.getRepo(mg).findOne({ where: { id } });
    if (!intf) throw new NotFoundException('Interface not found');
    const links = await mg.getRepository(InterfaceCompany).find({ where: { interface_id: id, tenant_id: intf.tenant_id } as any });
    const read = (await readInterfaceCompanies(mg, intf.tenant_id, [id])).get(id);
    const byCompany = new Map((read?.restriction ?? []).map((link) => [link.company_id, link]));
    return links.map((link) => ({ ...link, name: byCompany.get(link.company_id)?.name ?? null, out_of_rule: byCompany.get(link.company_id)?.out_of_rule ?? false }));
  }

  /** The restriction asked for: ids, each once, lower case (400 `INTERFACE_COMPANY_INVALID` otherwise). */
  private restrictionIds(companyIds: unknown): string[] {
    const next = Array.from(new Set((Array.isArray(companyIds) ? companyIds : []).map((cid) => String(cid ?? '').trim().toLowerCase()).filter(Boolean)));
    if (next.some((cid) => !isUuid(cid))) throw interfaceBadRequest('INTERFACE_COMPANY_INVALID', 'company_ids must be a list of ids.');
    return next;
  }

  /**
   * What `POST /interfaces/:id/companies/bulk-replace` would take with it for the same list
   * (`POST /interfaces/:id/companies/preview`): the bindings of the interface that the new restriction
   * would leave out of rule I3 (`application-company-removal.ts`), the fingerprint and the blockers,
   * measured on `userId`'s rights. Nothing is written.
   */
  async previewCompanies(interfaceId: string, companyIds: unknown, userId: string | null, opts?: ServiceOpts): Promise<{ removal: CompanyRemoval }> {
    const mg = opts?.manager ?? this.repo.manager;
    const id = await this.resolveInterfaceIdentifier(interfaceId, mg);
    const found = await this.getRepo(mg).findOne({ where: { id } });
    if (!found) throw new NotFoundException('Interface not found');
    return { removal: await planRestrictionChange(mg, found.tenant_id, id, this.restrictionIds(companyIds), userId) };
  }

  /**
   * Replaces the restriction of an interface, by difference (the links kept keep their id and date).
   * Empty, the interface's companies are computed again: an explicit gesture, allowed. A company
   * added must be a company of the source or of the target (rule I2), checked with both applications
   * locked (`lockInterfaceForRestriction`), then the deployments of its bindings, then the interface; a
   * link already out of rule may stay or go. The bindings the new restriction would leave out of rule
   * I3 are the thread of a guided removal: deleted when `removalFingerprint` is the fingerprint of its
   * preview, refused otherwise (`assertRemovalRuns`, codes `INTERFACE_COMPANY_REMOVAL_*`). `audit`: the
   * source of the audit rows when it is not the person on the screen (Kad's card).
   */
  async bulkReplaceCompanies(
    interfaceId: string,
    companyIds: string[],
    userId?: string | null,
    opts?: ServiceOpts & { audit?: AuditSourceOptions; removalFingerprint?: string | null },
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const id = await this.resolveInterfaceIdentifier(interfaceId, mg);
    const tenantId = await this.resolveTenantId(mg);
    await lockInterfaceForRestriction(mg, tenantId, id);
    const intf = await this.getRepo(mg).findOne({ where: { tenant_id: tenantId, id } });
    if (!intf) throw new NotFoundException('Interface not found');
    const next = this.restrictionIds(companyIds);
    const stored: string[] = (await mg.query(
      `SELECT company_id::text AS company_id FROM interface_companies WHERE tenant_id = $1 AND interface_id = $2`,
      [tenantId, id],
    )).map((row: { company_id: string }) => row.company_id);
    const storedSet = new Set(stored);
    const nextSet = new Set(next);
    const added = next.filter((cid) => !storedSet.has(cid));
    const removed = stored.filter((cid) => !nextSet.has(cid));
    await assertRestrictionAdds(mg, tenantId, await interfaceEndApplications(mg, tenantId, id), added);
    let audit = opts?.audit;
    if (added.length > 0 || removed.length > 0 || opts?.removalFingerprint) {
      const parents = await lockInterfaceInstances(mg, tenantId, [id], { checkDuplicates: true, occurrences: true });
      const removal = await planRestrictionChange(mg, tenantId, id, next, userId ?? null);
      if (removal.items.length > 0 || opts?.removalFingerprint) {
        assertRemovalRuns(removal, opts?.removalFingerprint ?? null, 'INTERFACE');
        audit = audit?.source ? audit : { source: COMPANY_REMOVAL_SOURCE, sourceRef: randomUUID() };
        await runCompanyRemoval(mg, tenantId, removal, {
          audit: this.audit,
          userId: userId ?? null,
          source: audit,
          deleteInterfaces: async () => {
            throw new Error('A restriction\'s change deletes no interface.');
          },
        });
        await parents.cleanup(userId, COMPANY_REMOVAL_SOURCE, audit);
      }
    }
    if (removed.length > 0) {
      await mg.query(`DELETE FROM interface_companies WHERE tenant_id = $1 AND interface_id = $2 AND company_id = ANY($3::uuid[])`, [tenantId, id, removed]);
    }
    if (added.length > 0) {
      await mg.query(
        `INSERT INTO interface_companies (tenant_id, interface_id, company_id) SELECT $1, $2, unnest($3::uuid[])`,
        [tenantId, id, added],
      );
    }
    if (added.length > 0 || removed.length > 0) {
      await this.audit.log(
        {
          table: 'interface_companies',
          recordId: id,
          action: 'update',
          before: [...stored].sort(),
          after: [...next].sort(),
          userId: userId ?? null,
          ...(audit ? { source: audit.source, sourceRef: audit.sourceRef ?? null } : {}),
        },
        { manager: mg },
      );
    }
    return this.listCompanies(id, { manager: mg });
  }

  /**
   * List dependencies for an interface.
   */
  async listDependencies(interfaceId: string, opts?: ServiceOpts) {
    const mg = opts?.manager ?? this.repo.manager;
    return mg.getRepository(InterfaceDependency).find({ where: { interface_id: interfaceId } as any });
  }

  /**
   * Bulk replace dependencies for an interface.
   */
  async bulkReplaceDependencies(
    interfaceId: string,
    upstreamIds: string[],
    downstreamIds: string[],
    userId?: string | null,
    opts?: ServiceOpts,
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(InterfaceDependency);
    const existing = await repo.find({ where: { interface_id: interfaceId } as any });
    const beforeState = existing.map((d) => `${d.direction}:${d.related_interface_id}`).sort();
    if (existing.length) await repo.delete({ id: In(existing.map((x) => x.id)) as any });

    const rows: InterfaceDependency[] = [];
    const upstreamClean = Array.from(
      new Set((upstreamIds || []).map((id) => String(id || '').trim()).filter((id) => !!id)),
    );
    const downstreamClean = Array.from(
      new Set((downstreamIds || []).map((id) => String(id || '').trim()).filter((id) => !!id)),
    );

    for (const relatedId of upstreamClean) {
      rows.push(
        repo.create({
          interface_id: interfaceId,
          related_interface_id: relatedId,
          direction: 'upstream',
        }),
      );
    }
    for (const relatedId of downstreamClean) {
      rows.push(
        repo.create({
          interface_id: interfaceId,
          related_interface_id: relatedId,
          direction: 'downstream',
        }),
      );
    }

    let afterRows: InterfaceDependency[] = [];
    if (rows.length) {
      afterRows = await repo.save(rows);
    }

    const afterState = afterRows.map((d) => `${d.direction}:${d.related_interface_id}`).sort();
    if (JSON.stringify(beforeState) !== JSON.stringify(afterState)) {
      await this.audit.log(
        {
          table: 'interface_dependencies',
          recordId: interfaceId,
          action: 'update',
          before: beforeState,
          after: afterState,
          userId: userId ?? null,
        },
        { manager: mg },
      );
    }

    return this.listDependencies(interfaceId, { manager: mg });
  }

  /**
   * List key identifiers for an interface.
   */
  async listKeyIdentifiers(interfaceId: string, opts?: ServiceOpts) {
    const mg = opts?.manager ?? this.repo.manager;
    return mg
      .getRepository(InterfaceKeyIdentifier)
      .find({ where: { interface_id: interfaceId } as any, order: { created_at: 'ASC' as any } });
  }

  /**
   * Bulk replace key identifiers for an interface.
   */
  async bulkReplaceKeyIdentifiers(
    interfaceId: string,
    items: Array<{ source_identifier: string; destination_identifier: string; identifier_notes?: string | null }>,
    userId?: string | null,
    opts?: ServiceOpts,
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(InterfaceKeyIdentifier);
    const existing = await repo.find({ where: { interface_id: interfaceId } as any });
    const beforeState = existing.map((i) => `${i.source_identifier}:${i.destination_identifier}:${i.identifier_notes ?? ''}`).sort();
    if (existing.length) await repo.delete({ id: In(existing.map((x) => x.id)) as any });

    const clean = (items || [])
      .map((item) => ({
        source_identifier: String(item.source_identifier || '').trim(),
        destination_identifier: String(item.destination_identifier || '').trim(),
        identifier_notes:
          item.identifier_notes === undefined || item.identifier_notes === null
            ? null
            : String(item.identifier_notes).trim() || null,
      }))
      .filter((item) => item.source_identifier && item.destination_identifier);

    let afterRows: InterfaceKeyIdentifier[] = [];
    if (clean.length) {
      const rows = clean.map((item) =>
        repo.create({
          interface_id: interfaceId,
          source_identifier: item.source_identifier,
          destination_identifier: item.destination_identifier,
          identifier_notes: item.identifier_notes,
        }),
      );
      afterRows = await repo.save(rows);
    }

    const afterState = afterRows.map((i) => `${i.source_identifier}:${i.destination_identifier}:${i.identifier_notes ?? ''}`).sort();
    if (JSON.stringify(beforeState) !== JSON.stringify(afterState)) {
      await this.audit.log(
        {
          table: 'interface_key_identifiers',
          recordId: interfaceId,
          action: 'update',
          before: beforeState,
          after: afterState,
          userId: userId ?? null,
        },
        { manager: mg },
      );
    }

    return this.listKeyIdentifiers(interfaceId, { manager: mg });
  }

  /**
   * List data residency for an interface.
   */
  async listDataResidency(interfaceId: string, opts?: ServiceOpts) {
    const mg = opts?.manager ?? this.repo.manager;
    return mg.getRepository(InterfaceDataResidency).find({ where: { interface_id: interfaceId } as any });
  }

  /**
   * Bulk replace data residency for an interface.
   */
  async bulkReplaceDataResidency(
    interfaceId: string,
    countryCodes: string[],
    userId?: string | null,
    opts?: ServiceOpts,
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(InterfaceDataResidency);
    const existing = await repo.find({ where: { interface_id: interfaceId } as any });
    const beforeState = existing.map((r) => r.country_iso).sort();
    if (existing.length) await repo.delete({ id: In(existing.map((x) => x.id)) as any });

    const clean = (countryCodes || [])
      .map((c) => String(c || '').trim().toUpperCase())
      .filter((c) => !!c && c.length === 2);
    const unique = Array.from(new Set(clean));

    let afterRows: InterfaceDataResidency[] = [];
    if (unique.length) {
      const rows = unique.map((iso) =>
        repo.create({
          interface_id: interfaceId,
          country_iso: iso,
        }),
      );
      afterRows = await repo.save(rows);
    }

    const afterState = afterRows.map((r) => r.country_iso).sort();
    if (JSON.stringify(beforeState) !== JSON.stringify(afterState)) {
      await this.audit.log(
        {
          table: 'interface_data_residency',
          recordId: interfaceId,
          action: 'update',
          before: beforeState,
          after: afterState,
          userId: userId ?? null,
        },
        { manager: mg },
      );
    }

    return this.listDataResidency(interfaceId, { manager: mg });
  }

  /**
   * List links for an interface.
   */
  async listLinks(interfaceId: string, opts?: ServiceOpts) {
    const mg = opts?.manager ?? this.repo.manager;
    return mg.getRepository(InterfaceLink).find({
      where: { interface_id: interfaceId } as any,
      order: { created_at: 'DESC' as any },
    });
  }

  /**
   * Bulk replace links for an interface.
   */
  async bulkReplaceLinks(
    interfaceId: string,
    links: Array<{ kind?: string; description?: string | null; url: string }>,
    userId?: string | null,
    opts?: ServiceOpts,
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(InterfaceLink);
    const existing = await repo.find({
      where: { interface_id: interfaceId } as any,
      order: { created_at: 'ASC' as any },
    });
    const beforeState = existing.map((item) => ({
      kind: item.kind,
      description: item.description ?? null,
      url: item.url,
    }));

    // Every address is checked before the old links go: a refused one changes nothing.
    const normalized = (links || [])
      .map((item) => ({
        kind: String(item.kind || 'functional').trim() || 'functional',
        description: item.description == null ? null : String(item.description).trim() || null,
        url: assertWebLinkUrl(item.url),
      }))
      .filter((item) => item.url);

    if (existing.length > 0) {
      await repo.delete({ id: In(existing.map((item) => item.id)) as any });
    }

    let saved: InterfaceLink[] = [];
    if (normalized.length > 0) {
      const rows = normalized.map((item) => repo.create({
        interface_id: interfaceId,
        kind: item.kind,
        description: item.description,
        url: item.url,
      }));
      saved = await repo.save(rows);
    }

    const afterState = saved.map((item) => ({
      kind: item.kind,
      description: item.description ?? null,
      url: item.url,
    }));
    if (JSON.stringify(beforeState) !== JSON.stringify(afterState)) {
      await this.audit.log(
        {
          table: 'interface_links',
          recordId: interfaceId,
          action: 'update',
          before: beforeState,
          after: afterState,
          userId: userId ?? null,
        },
        { manager: mg },
      );
    }

    return this.listLinks(interfaceId, { manager: mg });
  }

  /**
   * Create a link for an interface.
   */
  async createLink(
    interfaceId: string,
    body: Partial<InterfaceLink>,
    userId: string | null,
    opts?: ServiceOpts,
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(InterfaceLink);
    const url = assertWebLinkUrl(body.url);
    if (!url) throw new BadRequestException('url is required');
    const kind = String(body.kind || 'functional').trim() || 'functional';
    const entity = repo.create({
      interface_id: interfaceId,
      kind,
      description: body.description ?? null,
      url,
    });
    const saved = await repo.save(entity);
    await this.audit.log(
      { table: 'interface_links', recordId: saved.id, action: 'create', before: null, after: saved, userId },
      { manager: mg },
    );
    return saved;
  }

  /**
   * Update a link for an interface.
   */
  async updateLink(
    interfaceId: string,
    linkId: string,
    body: Partial<InterfaceLink>,
    userId: string | null,
    opts?: ServiceOpts,
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(InterfaceLink);
    const existing = await repo.findOne({ where: { id: linkId, interface_id: interfaceId } });
    if (!existing) throw new NotFoundException('Link not found');
    const before = { ...existing };
    if (body.kind !== undefined) {
      existing.kind = String(body.kind || '').trim() || existing.kind;
    }
    if (body.description !== undefined) {
      existing.description =
        body.description === null || body.description === undefined ? null : String(body.description);
    }
    if (body.url !== undefined) {
      const url = assertWebLinkUrl(body.url);
      if (!url) throw new BadRequestException('url is required');
      existing.url = url;
    }
    const saved = await repo.save(existing);
    await this.audit.log(
      { table: 'interface_links', recordId: saved.id, action: 'update', before, after: saved, userId },
      { manager: mg },
    );
    return saved;
  }

  /**
   * Delete a link for an interface.
   */
  async deleteLink(
    interfaceId: string,
    linkId: string,
    userId: string | null,
    opts?: ServiceOpts,
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(InterfaceLink);
    const existing = await repo.findOne({ where: { id: linkId, interface_id: interfaceId } });
    if (!existing) return { ok: true };
    await repo.delete({ id: linkId } as any);
    await this.audit.log(
      { table: 'interface_links', recordId: linkId, action: 'delete', before: existing, after: null, userId },
      { manager: mg },
    );
    return { ok: true };
  }

  /** The Relations tab: upstream and downstream interfaces (`interface-relations.ts`). */
  relations(ref: string, opts?: ServiceOpts) {
    return readInterfaceRelations(this.relationDeps(opts), ref);
  }

  /** Link or unlink one upstream or downstream interface, under the interface lock. */
  setRelation(kind: string, ref: string, targetId: string, add: boolean, userId: string | null, opts?: ServiceOpts) {
    return setInterfaceRelation(this.relationDeps(opts), kind, ref, targetId, add, userId);
  }

  private relationDeps(opts?: ServiceOpts): InterfaceRelationsDeps {
    const manager = opts?.manager ?? this.repo.manager;
    return { manager, audit: this.audit, resolve: (ref) => this.resolveInterfaceIdentifier(ref, manager) };
  }
}
