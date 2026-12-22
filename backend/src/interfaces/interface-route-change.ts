import { assertMiddlewareEligible } from './middleware-eligibility';
import { insertMessageLinks, readMessageLinks } from './interface-messages';
import { fieldLegs, insertFieldReferences, readFieldReferences, type FieldReference } from './interface-mapping-fields';
import { requireNetworkAccess, treatmentAccess } from '../interface-bindings/interface-treatment-reuse';
import { groupBy } from './interface-deliveries';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { type AuditEntry, type AuditSourceOptions, writeAuditLogs } from '../audit/audit.service';
import { touchUpdatedAt } from '../common/updated-at-trigger';
import { bindingsOutOfRule, cloneWorld, readRuleWorld, worldInterfaceCompanies, type RuleWorld } from '../interface-bindings/binding-rule';
import { readConnectionLinks, writeConnectionLinkEffects, type ConnectionLinkRecord } from '../interface-bindings/connection-link-effects';
import {
  assertInterfaceWriter, interfaceNotFound, invalid, notFound, stable,
  type BindingRow, type InterfaceChangeBlocker,
} from '../interface-bindings/interface-instance-commands.service';
import { interfaceInstanceRestrictionSql } from '../interface-bindings/interface-instance-companies';
import { PATH_MESSAGES, checkInterfacePath, refusalKeys, interfaceChangeFingerprint, type PathBinding, type PathDeployment, type PathInterface } from '../interface-bindings/interface-path-rule';
import { checkLegDefinition, sharingBlocker, sharingDefinitionOf, type SharingRefusal } from '../interface-bindings/interface-sharing-rule';
import { readCrossReadAccess } from '../interface-connection-links/connection-link-usages';
import { ItOpsSettingsService, type ItOpsSettings } from '../it-ops-settings/it-ops-settings.service';
import { assertRestrictionFollowsApplications, interfaceBadRequest, lockInterfaceWriteScope } from './interface-companies';
import { lockInterfaceInstances } from './interface-instance-write';
import { InterfaceLeg } from './interface-leg.entity';
import { initializeInterfaceRoutes } from '../common/interface-route-backfill';
import { assertSimpleRoutes } from './interface-legacy-route';
import { readEffectiveLegs, type EffectiveLeg } from './interface-usage-read';
import type { InterfaceEntity } from './interface.entity';
import { ROUTE_TYPES, replaceDefaultLegs, type InterfaceUsageReader, type RouteType } from './services/interfaces-base.service';

/**
 * The change of an interface's route type, source application, target application and declared
 * middleware, as one final state, in the protocol of the interface commands: the author's rights, the
 * locks (tenant settings, applications, deployments, the INT and the INTs that share its legs or
 * configurations, its instances, the shared definitions and configurations, bindings, connections,
 * links, then its targeted mapping rules), the state read again, the effect and its fingerprint.
 * A new route type replaces the legs: the flows, their bindings (private ones and usages of shared
 * configurations) and their private network links go; shared definitions and configurations stay. A
 * mapping rule limited to a removed leg is removed, or moved to the leg of the type the command names
 * (`mapping_rule_legs`); it is never widened to every leg. Without a new route type nothing is removed:
 * a binding or a shared leg the new applications or middleware no longer fit is a blocker.
 * Reached through `InterfaceChangesService` (the interface page and Kad's `change_interface_route`).
 */

export type InterfaceRouteChangeCommand = {
  interface_id: string;
  integration_route_type?: RouteType;
  source_application_id?: string;
  target_application_id?: string;
  middleware_application_ids?: string[];
  /** Mapping rule id → type of the leg of the new route it moves to. */
  mapping_rule_legs?: Record<string, string>;
};
export type InterfaceRouteChangeItem = {
  table: 'interface_instances' | 'interface_bindings' | 'interface_connection_links' | 'interface_mapping_rules' | 'interface_legs';
  id: string;
  /** A binding that used a shared configuration. */
  shared?: boolean;
  /** The type of the leg a moved mapping rule goes to. */
  leg_type?: string;
  fields?: { source: string; target: string; place?: string };
};
export type InterfaceRouteChangePreview = {
  command: InterfaceRouteChangeCommand;
  route_changed: boolean;
  removes: InterfaceRouteChangeItem[];
  /** The mapping rules moved to a leg of the new route. */
  updates: InterfaceRouteChangeItem[];
  /** The connections left without any network link (`manual` again when `derived`): their ids for an Infrastructure reader only. */
  connections_unlinked: { ids: string[] | null; count: number };
  blockers: InterfaceChangeBlocker[];
  requires_confirmation: boolean;
  fingerprint: string;
};
export type InterfaceRouteChangeResult = Pick<InterfaceRouteChangePreview, 'removes' | 'updates'> & { creates: InterfaceRouteChangeItem[] };
export type InterfaceRouteChangeOptions = {
  manager: EntityManager;
  /** Isolated callers only. The key is the rule, the value the new application leg type. */
  mappingPlaces?: ReadonlyMap<string, string>;
};
export type InterfaceRouteChangeApplyOptions = InterfaceRouteChangeOptions & { fingerprint?: string | null; audit?: AuditSourceOptions };

const FIELDS = ['interface_id', 'integration_route_type', 'source_application_id', 'target_application_id', 'middleware_application_ids', 'mapping_rule_legs'];
const CHANGES = ['integration_route_type', 'source_application_id', 'target_application_id', 'middleware_application_ids'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEG_TYPES: Record<RouteType, string[]> = { direct: ['direct'], via_middleware: ['extract', 'transform', 'load'] };
const retry = () => new ConflictException({ code: 'retry', message: 'The interface changed meanwhile. Reload the page.' });
const uuid = (value: unknown, at: string) => {
  if (typeof value !== 'string' || !UUID.test(value)) throw invalid(at);
  return value.toLowerCase();
};

type RouteApplications = Pick<InterfaceRouteChangeCommand, 'source_application_id' | 'target_application_id' | 'middleware_application_ids'>;

/** Check the endpoint ids before locking or reading them. TypeORM omits a null id from a lookup. */
export function normalizeRouteApplications(input: Record<string, unknown>): RouteApplications {
  const out: RouteApplications = {};
  if (Object.hasOwn(input, 'source_application_id')) out.source_application_id = uuid(input.source_application_id, 'source_application_id');
  if (Object.hasOwn(input, 'target_application_id')) out.target_application_id = uuid(input.target_application_id, 'target_application_id');
  if (input.middleware_application_ids !== undefined) {
    if (!Array.isArray(input.middleware_application_ids)) throw invalid('middleware_application_ids');
    out.middleware_application_ids = [...new Set(input.middleware_application_ids.map((id, i) => uuid(id, `middleware_application_ids.${i}`)))].sort();
  }
  return out;
}

/** The command checked field by field: an unknown field or a malformed value is refused (400 `INTERFACE_COMMAND_INVALID`). */
export function normalizeInterfaceRouteChange(raw: unknown): InterfaceRouteChangeCommand {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid('command');
  const input = raw as Record<string, unknown>;
  const unknown = Object.keys(input).find((key) => !FIELDS.includes(key));
  if (unknown) throw invalid(unknown);
  const out: InterfaceRouteChangeCommand = { interface_id: uuid(input.interface_id, 'interface_id') };
  if (input.integration_route_type !== undefined) {
    if (!ROUTE_TYPES.includes(input.integration_route_type as RouteType)) throw invalid('integration_route_type');
    out.integration_route_type = input.integration_route_type as RouteType;
  }
  Object.assign(out, normalizeRouteApplications(input));
  if (input.mapping_rule_legs !== undefined) {
    const legs = input.mapping_rule_legs;
    if (!legs || typeof legs !== 'object' || Array.isArray(legs)) throw invalid('mapping_rule_legs');
    out.mapping_rule_legs = Object.fromEntries(Object.entries(legs).map(([rule, type]) => {
      if (typeof type !== 'string' || !Object.values(LEG_TYPES).flat().includes(type)) throw invalid(`mapping_rule_legs.${rule}`);
      return [uuid(rule, 'mapping_rule_legs'), type];
    }));
  }
  if (!CHANGES.some((key) => key in out)) throw invalid('command');
  return out;
}

type InterfaceRow = InterfaceEntity & { middleware_application_ids: string[] };
type InstanceRow = Record<string, unknown> & { id: string; environment: string; company_ids: string[]; updated_at: Date };
type RuleRow = Record<string, unknown> & { id: string; mapping_set_id: string; updated_at: Date };
type Run = {
  messageLinks: Awaited<ReturnType<typeof readMessageLinks>>;
  tenantId: string; settings: ItOpsSettings; intf: InterfaceRow; next: PathInterface; routeChanged: boolean; middlewareChanged: boolean;
  bindings: BindingRow[]; links: ConnectionLinkRecord[]; dropped: RuleRow[]; moved: Array<[RuleRow, string]>; preview: InterfaceRouteChangePreview;
  /** The INT's mapping rules that apply to every leg, as read under the locks (`id|updated_at`). */
  general: Set<string>; fields: FieldReference[]; assigned: RuleRow[];
};
const ruleVersion = (row: { id: string; updated_at: Date }) => `${row.id}|${new Date(row.updated_at).toISOString()}`;

@Injectable()
export class InterfaceRouteChangeService {
  constructor(private readonly itOpsSettings: ItOpsSettingsService) {}

  /** The ordinary field write holds the interface lock. Only the preview may discard flows or targeted rules. */
  static async needsPreview(
    mg: EntityManager, tenantId: string, intf: InterfaceEntity, body: Record<string, unknown>,
  ): Promise<boolean> {
    const text = (value: unknown) => String(value ?? '').trim().toLowerCase();
    const routeChanged = Object.hasOwn(body, 'integration_route_type') && text(body.integration_route_type) !== intf.integration_route_type;
    const appsChanged = (['source_application_id', 'target_application_id'] as const).some((key) => Object.hasOwn(body, key) && text(body[key]) !== text(intf[key]));
    const middleware = Array.isArray(body.middleware_application_ids) ? [...new Set(body.middleware_application_ids.map(text).filter(Boolean))].sort() : null;
    if (!routeChanged && !appsChanged && !middleware) return false;
    if (routeChanged) {
      // A mapping may acquire a target without locking the interface. Wait for its FK lock before
      // reading the rules in a separate statement, and prevent any new target until the replacement.
      await mg.query('SELECT id FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 ORDER BY id FOR UPDATE', [tenantId, intf.id]);
      const [loss] = await mg.query(
        `SELECT EXISTS (SELECT 1 FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2)
             OR EXISTS (SELECT 1 FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2)
             OR EXISTS (SELECT 1 FROM interface_mapping_fields WHERE tenant_id = $1 AND interface_id = $2)
             OR EXISTS (SELECT 1 FROM interface_mapping_rules WHERE tenant_id = $1 AND interface_id = $2 AND applies_to_leg_id IS NOT NULL) AS affected`,
        [tenantId, intf.id],
      );
      if (loss.affected) return true;
    }
    const [row] = await mg.query(
      `SELECT ARRAY(SELECT application_id FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2 ORDER BY 1)::text[] AS middleware,
              (EXISTS (SELECT 1 FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 AND shared_leg_id IS NOT NULL)
               OR EXISTS (SELECT 1 FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 AND shared_config_id IS NOT NULL)
               OR EXISTS (SELECT 1 FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2 GROUP BY environment HAVING count(*) > 1)
               OR EXISTS (SELECT 1 FROM interface_instance_companies r JOIN interface_instances p ON p.tenant_id = r.tenant_id AND p.id = r.interface_instance_id
                           WHERE r.tenant_id = $1 AND p.interface_id = $2)) AS novel`,
      [tenantId, intf.id],
    );
    if (!routeChanged && !appsChanged && stable([...row.middleware].sort()) === stable(middleware)) return false;
    if (row.novel || routeChanged) return row.novel;
    const bindings: BindingRow[] = await mg.query('SELECT * FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 ORDER BY id', [tenantId, intf.id]);
    if (!bindings.length) return false;
    // An endpoint change keeps the legs. A path it would invalidate needs the same review as the route command.
    const current: PathInterface = {
      id: intf.id, route: intf.integration_route_type, source_application_id: intf.source_application_id,
      target_application_id: intf.target_application_id, middleware_application_ids: row.middleware,
    };
    const next = {
      ...current, source_application_id: text(body.source_application_id ?? current.source_application_id),
      target_application_id: text(body.target_application_id ?? current.target_application_id), middleware_application_ids: middleware ?? row.middleware,
    };
    const legs = await readEffectiveLegs(mg, tenantId, [intf.id]);
    if (this.usageBlockers(current, next, legs, bindings, await this.deployments(mg, tenantId, bindings)).length) return true;
    return appsChanged && companyBlockers(await readRuleWorld(mg, tenantId, [intf.id], [next.source_application_id, next.target_application_id]), next).length > 0;
  }

  /** The effect of `command` on the state under its locks, without any write. */
  async preview(command: unknown, actor: InterfaceUsageReader, opts: InterfaceRouteChangeOptions): Promise<InterfaceRouteChangePreview> {
    return (await this.run(command, actor, opts.manager, opts.mappingPlaces)).preview;
  }

  /**
   * Runs `command` in the caller's transaction. A fingerprint of another state: 409
   * `INTERFACE_CHANGE_PREVIEW_CHANGED`; a blocker: 400 with its code and every blocker; a confirmation
   * due without a fingerprint: 409 `INTERFACE_CHANGE_CONFIRMATION_REQUIRED`. Both 409 carry the new
   * preview and write nothing.
   */
  async apply(command: unknown, actor: InterfaceUsageReader, opts: InterfaceRouteChangeApplyOptions): Promise<InterfaceRouteChangeResult> {
    const run = await this.run(command, actor, opts.manager, opts.mappingPlaces);
    const { preview } = run;
    if (opts.fingerprint && opts.fingerprint !== preview.fingerprint) {
      throw new ConflictException({ code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'The interface changed since the preview. Check it again.', preview });
    }
    if (preview.blockers.length) throw new BadRequestException({ ...preview.blockers[0], blockers: preview.blockers });
    if (!opts.fingerprint && preview.requires_confirmation) {
      throw new ConflictException({ code: 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', message: 'This change needs a confirmation on its preview.', preview });
    }
    const legs = await this.write(opts.manager, run, actor.userId, { ...opts.audit, sourceRef: opts.audit?.sourceRef ?? randomUUID() });
    return { creates: legs.map((leg) => ({ table: 'interface_legs', id: leg.id, leg_type: leg.leg_type })), updates: preview.updates, removes: preview.removes };
  }

  private async run(raw: unknown, actor: InterfaceUsageReader, mg: EntityManager, places?: ReadonlyMap<string, string>): Promise<Run> {
    await assertInterfaceWriter(mg, actor);
    const command = normalizeInterfaceRouteChange(raw);
    const { tenantId } = actor;
    const id = command.interface_id;
    const settings = await this.itOpsSettings.getSettingsForWrite(tenantId, mg);
    // The shared resources the INT uses and the INTs that use them, read before the locks and locked with it.
    const [used] = await mg.query(
      `WITH d AS (SELECT shared_leg_id AS id FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 AND shared_leg_id IS NOT NULL),
            c AS (SELECT shared_config_id AS id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 AND shared_config_id IS NOT NULL)
       SELECT ARRAY(SELECT DISTINCT id FROM d)::text[] AS leg_ids, ARRAY(SELECT DISTINCT id FROM c)::text[] AS config_ids,
              ARRAY(SELECT interface_id FROM interface_legs WHERE tenant_id = $1 AND shared_leg_id IN (SELECT id FROM d)
                    UNION SELECT interface_id FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id IN (SELECT id FROM c))::text[] AS interface_ids`,
      [tenantId, id],
    );
    const interfaceIds = [...new Set([id, ...used.interface_ids as string[]])].sort();
    const named = [command.source_application_id, command.target_application_id, ...command.middleware_application_ids ?? []]
      .filter((app): app is string => !!app);
    if (!await lockInterfaceWriteScope(mg, tenantId, interfaceIds, { applicationIds: named })) throw interfaceNotFound();
    const sharing = { sharedLegIds: used.leg_ids as string[], sharedConfigIds: used.config_ids as string[] };
    const shared = sharing.sharedLegIds.length || sharing.sharedConfigIds.length;
    // The routes of this interface alone are checked below: those that share a leg with it do not change.
    const locks = (await lockInterfaceInstances(mg, tenantId, interfaceIds, { occurrences: true, ...(shared ? { sharing } : {}) })).sharing;

    const network = await treatmentAccess(mg, actor, true);
    const [intf]: InterfaceRow[] = await mg.query(
      `SELECT i.*, ARRAY(SELECT m.application_id FROM interface_middleware_applications m
                          WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id ORDER BY 1)::text[] AS middleware_application_ids
         FROM interfaces i WHERE i.tenant_id = $1 AND i.id = $2`, [tenantId, id],
    );
    if (!intf) throw interfaceNotFound();
    await assertSimpleRoutes(mg, tenantId, [id]);
    const legs = await readEffectiveLegs(mg, tenantId, [id]);
    const instances: InstanceRow[] = await mg.query(
      `SELECT p.*, ${interfaceInstanceRestrictionSql('p')}::text[] AS company_ids
         FROM interface_instances p WHERE p.tenant_id = $1 AND p.interface_id = $2 ORDER BY p.id`, [tenantId, id],
    );
    const bindings: BindingRow[] = await mg.query('SELECT * FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 ORDER BY id', [tenantId, id]);
    // A shared resource attached between the first read and the INT's lock is not locked.
    if (legs.some((leg) => leg.shared_leg_id && !sharing.sharedLegIds.includes(leg.shared_leg_id))
      || bindings.some((row) => row.shared_config_id && !sharing.sharedConfigIds.includes(row.shared_config_id))) throw retry();
    if (named.length) {
      const found: unknown[] = await mg.query('SELECT id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, [...new Set(named)]]);
      if (found.length !== new Set(named).size) throw interfaceBadRequest('INTERFACE_APPLICATION_NOT_FOUND', 'Application not found');
    }

    const current: PathInterface = {
      id, route: intf.integration_route_type, source_application_id: intf.source_application_id,
      target_application_id: intf.target_application_id, middleware_application_ids: intf.middleware_application_ids,
    };
    const next: PathInterface = {
      id, route: command.integration_route_type ?? current.route,
      source_application_id: command.source_application_id ?? current.source_application_id,
      target_application_id: command.target_application_id ?? current.target_application_id,
      middleware_application_ids: command.middleware_application_ids ?? current.middleware_application_ids,
    };
    const routeChanged = next.route !== current.route;
    const appsChanged = next.source_application_id !== current.source_application_id || next.target_application_id !== current.target_application_id;
    const middlewareChanged = stable([...current.middleware_application_ids].sort()) !== stable([...next.middleware_application_ids].sort());
    if (middlewareChanged) await assertMiddlewareEligible(mg, tenantId, next.middleware_application_ids, current.middleware_application_ids);
    if (command.mapping_rule_legs && !routeChanged) throw invalid('mapping_rule_legs');

    const blockers: InterfaceChangeBlocker[] = [];
    if (appsChanged) {
      // Rule I2, as the field write applies it.
      try {
        await assertRestrictionFollowsApplications(mg, tenantId, id, current, next);
      } catch (error) {
        if (!(error instanceof BadRequestException)) throw error;
        const { code, message, params } = error.getResponse() as InterfaceChangeBlocker;
        blockers.push({ code, message, params: params ?? {} });
      }
    }
    const deployments = await InterfaceRouteChangeService.deployments(mg, tenantId, bindings);
    if (!routeChanged) blockers.push(...InterfaceRouteChangeService.usageBlockers(current, next, legs, bindings, deployments));
    if (!routeChanged && appsChanged) blockers.push(...companyBlockers(await readRuleWorld(mg, tenantId, [id], [next.source_application_id, next.target_application_id]
      .filter((app): app is string => !!app)), next));

    let links: ConnectionLinkRecord[] = [];
    let rules: RuleRow[] = [];
    let unlinked: string[] = [];
    let general: RuleRow[] = [];
    let fields: FieldReference[] = [];
    if (routeChanged) {
      links = bindings.length ? await readConnectionLinks(mg, tenantId, { bindingIds: bindings.map((row) => row.id) }) : [];
      requireNetworkAccess(network, links.length > 0);
      unlinked = links.length ? (await mg.query(
        `SELECT c.id FROM connections c WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[]) AND NOT EXISTS (
           SELECT 1 FROM interface_connection_links l WHERE l.tenant_id = $1 AND l.connection_id = c.id AND l.id <> ALL($3::uuid[])) ORDER BY c.id`,
        [tenantId, [...new Set(links.map((link) => link.connection_id))], links.map((link) => link.id)],
      )).map((row: { id: string }) => row.id) : [];
      rules = await mg.query(
        `SELECT * FROM interface_mapping_rules WHERE tenant_id = $1 AND interface_id = $2 AND applies_to_leg_id IS NOT NULL ORDER BY id FOR UPDATE`, [tenantId, id],
      );
      fields = await readFieldReferences(mg, tenantId, [id]);
      if (fields.length) {
        if (!places) throw new ConflictException({ code: 'edit_conflict', message: 'This client cannot replace mapped legs.' });
      }
      general = await mg.query(
        'SELECT * FROM interface_mapping_rules WHERE tenant_id = $1 AND interface_id = $2 AND applies_to_leg_id IS NULL ORDER BY id FOR UPDATE', [tenantId, id],
      );
    }
    const wanted = command.mapping_rule_legs ?? {};
    if (Object.keys(wanted).some((ruleId) => !rules.some((rule) => rule.id === ruleId))) throw notFound('INTERFACE_MAPPING_RULE_NOT_FOUND', 'Mapping rule not found');
    const moved = rules.filter((rule) => wanted[rule.id]).map((rule): [RuleRow, string] => [rule, wanted[rule.id]]);
    const dropped = rules.filter((rule) => !wanted[rule.id]);
    blockers.push(...moved.filter(([, type]) => !LEG_TYPES[next.route as RouteType].includes(type)).map(([rule, type]) => ({
      code: 'INTERFACE_ROUTE_CHANGE_LEG_TYPE_ABSENT', message: 'The new route has no step of this type for this mapping rule.', params: { rule: rule.id, leg_type: type },
    })));

    const removes: InterfaceRouteChangeItem[] = routeChanged ? [
      ...instances.map((row) => ({ table: 'interface_instances' as const, id: row.id })),
      ...bindings.map((row) => ({ table: 'interface_bindings' as const, id: row.id, ...(row.shared_config_id ? { shared: true } : {}) })),
      ...links.map((link) => ({ table: 'interface_connection_links' as const, id: link.id })),
      ...dropped.map((rule) => ({ table: 'interface_mapping_rules' as const, id: rule.id })),
    ] : [];
    const byRule = groupBy(fields, f => f.rule_id);
    const assigned = general.filter(rule => byRule.has(rule.id));
    const ends = next.route === 'direct' ? { source: 'direct', target: 'direct' } : { source: 'extract', target: 'load' };
    const updates: InterfaceRouteChangeItem[] = [...moved, ...assigned.map(rule => [rule, undefined] as const)]
      .map(([rule, type]) => {
        const refs = byRule.get(rule.id);
        // A scope choice is not a choice of where to execute a calculation.
        const place = refs?.some(f => f.side === 'place') ? places?.get(rule.id) : undefined;
        if (refs?.some(f => f.side === 'place') && (!place || !LEG_TYPES[next.route as RouteType].includes(place))) blockers.push({
          code: 'INTERFACE_MAPPING_PLACE_IN_USE', message: 'Reassign the mapping application place first.', params: { rule: rule.id },
        });
        return { table: 'interface_mapping_rules', id: rule.id, ...(type ? { leg_type: type } : {}), ...(refs ? { fields: { ...ends, ...(place ? { place } : {}) } } : {}) };
      });
    // Nothing is said of a connection the author may not read but how many there are.
    const access = unlinked.length ? await readCrossReadAccess(mg, actor) : null;
    const version = (row: { id: string; updated_at: Date }) => ({ id: row.id, updated_at: row.updated_at });
    const messageLinks = await readMessageLinks(mg, tenantId, [id]);
    const preview: InterfaceRouteChangePreview = {
      command, route_changed: routeChanged, removes, updates,
      connections_unlinked: { ids: access?.infrastructure ? unlinked : null, count: unlinked.length },
      blockers,
      requires_confirmation: removes.length > 0 || updates.length > 0,
      fingerprint: interfaceChangeFingerprint({
        tenant_id: tenantId, user_id: actor.userId, operation: `change_route:${stable({ command, fields, assigned, updates, messageLinks })}`,
        usages: [intf, ...legs, ...instances, ...bindings, ...rules].map(version),
        deployments: bindings.flatMap((row) => [row.source_instance_id, row.target_instance_id]).map((ref) => ({ id: ref, environment: deployments.get(ref)?.environment ?? null })),
        company_ids: instances.flatMap((row) => row.company_ids.map((company) => `${row.id}:${company}`)),
        // The connections left without links, as the preview counts them, even for an author who may not read them.
        link_ids: [...links.map((link) => link.id), ...unlinked.map((connection) => `connection:${connection}`)],
        shared: [...locks?.definitions ?? [], ...locks?.configurations ?? []].map(version),
      }),
    };
    return { tenantId, settings, intf, next, routeChanged, middlewareChanged, bindings, links, dropped, moved, preview, fields, assigned, messageLinks, general: new Set(general.map(ruleVersion)) };
  }

  private static async deployments(mg: EntityManager, tenantId: string, bindings: BindingRow[]): Promise<Map<string, PathDeployment>> {
    const ids = [...new Set(bindings.flatMap((row) => [row.source_instance_id, row.target_instance_id]))];
    const rows: PathDeployment[] = ids.length
      ? await mg.query('SELECT id, application_id, environment FROM app_instances WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, ids]) : [];
    return new Map(rows.map((row) => [row.id, row]));
  }

  /**
   * Without a new route type: the refusals the new applications or middleware add, for each flow
   * (`checkInterfacePath`) and each shared leg (`checkLegDefinition`). A refusal already there stays.
   */
  private static usageBlockers(
    current: PathInterface, next: PathInterface, legs: EffectiveLeg[], bindings: BindingRow[], deployments: Map<string, PathDeployment>,
  ): InterfaceChangeBlocker[] {
    const deployment = (ref: string): PathDeployment => deployments.get(ref) ?? { id: ref, application_id: null, environment: null };
    const pathOf = (row: BindingRow): PathBinding => ({
      id: row.id, interface_leg_id: row.interface_leg_id, source: deployment(row.source_instance_id), target: deployment(row.target_instance_id),
    });
    const blockers: InterfaceChangeBlocker[] = [];
    const flows = new Map<string, { environment: string; bindings: PathBinding[] }>();
    for (const row of bindings) {
      // A binding's environment is its instance's (the key to the instance carries both).
      const key = row.interface_instance_id;
      flows.set(key, { environment: row.environment, bindings: [...flows.get(key)?.bindings ?? [], pathOf(row)] });
    }
    for (const flow of flows.values()) {
      const key = refusalKeys(flow);
      const held = new Set(checkInterfacePath({ intf: current, legs, ...flow }).refusals.map(key));
      blockers.push(...checkInterfacePath({ intf: next, legs, ...flow }).refusals.filter((refusal) => !held.has(key(refusal))).map((refusal) => ({
        code: refusal.code, message: PATH_MESSAGES[refusal.code],
        params: { binding: refusal.binding_id, ...(refusal.side ? { side: refusal.side } : {}), ...(refusal.with_binding_id ? { with_binding: refusal.with_binding_id } : {}) },
      })));
    }
    const cells = bindings.map(pathOf);
    const keyOf = (refusal: SharingRefusal) => [refusal.code, refusal.binding_id ?? '', refusal.side ?? ''].join('|');
    for (const leg of legs.filter((row) => row.shared_leg_id)) {
      const check = (owner: PathInterface) => checkLegDefinition({ intf: owner, leg, definition: sharingDefinitionOf(leg), cells }).refusals;
      const held = new Set(check(current).map(keyOf));
      blockers.push(...check(next).filter((refusal) => !held.has(keyOf(refusal))).map((refusal) => {
        const blocker = sharingBlocker(refusal);
        return refusal.binding_id ? blocker : { ...blocker, params: { ...blocker.params, leg: leg.id } };
      }));
    }
    return blockers;
  }

  /** The writes of a checked change and their history, one entry per object, under one `sourceRef`; returns the new legs. */
  private async write(mg: EntityManager, run: Run, userId: string, audit: AuditSourceOptions): Promise<InterfaceLeg[]> {
    const { tenantId, intf, next } = run;
    const entries: AuditEntry[] = [];
    const parent = { table: 'interfaces' as const, id: intf.id };
    const log = (table: string, recordId: string, action: string, before: unknown, after: unknown) => {
      entries.push({ table, recordId, action, before, after, userId, ...audit, parent });
    };
    const [saved] = await mg.query(
      `WITH changed AS (UPDATE interfaces SET integration_route_type = $3, source_application_id = $4, target_application_id = $5
          WHERE tenant_id = $1 AND id = $2 RETURNING *) SELECT * FROM changed`,
      [tenantId, intf.id, next.route, next.source_application_id, next.target_application_id],
    );
    if (run.middlewareChanged) {
      await mg.query('DELETE FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2', [tenantId, intf.id]);
      await mg.query(
        'INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) SELECT $1, $2, unnest($3::uuid[])',
        [tenantId, intf.id, next.middleware_application_ids],
      );
      await touchUpdatedAt(mg, 'interfaces', intf.id);
    }
    const { middleware_application_ids: _middleware, ...before } = intf;
    entries.push({
      table: 'interfaces', recordId: intf.id, action: 'update', before,
      after: run.middlewareChanged ? { ...saved, middleware_applications_changed: true } : saved, userId, ...audit,
    });
    let legs: InterfaceLeg[] = [];
    if (run.routeChanged) {
      // Remove confirmed deletions before the legs. Only deferrable scope keys can move with the route.
      if (run.dropped.length) await mg.query('DELETE FROM interface_mapping_rules WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, run.dropped.map((rule) => rule.id)]);
      const beforeFields = groupBy(run.fields, f => f.rule_id);
      if (run.fields.length) await mg.query('DELETE FROM interface_mapping_fields WHERE tenant_id = $1 AND interface_id = $2', [tenantId, intf.id]);
      if (run.moved.length) await mg.query('SET CONSTRAINTS fk_interface_mapping_rules_leg DEFERRED');
      legs = await replaceDefaultLegs(mg.getRepository(InterfaceLeg), { id: intf.id, tenant_id: tenantId, integration_route_type: next.route as RouteType },
        async () => run.settings);
      const instances: Array<{ id: string }> = await mg.query(
        `WITH removed AS (DELETE FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2 RETURNING *) SELECT * FROM removed ORDER BY id`,
        [tenantId, intf.id],
      );
      const moved: RuleRow[] = run.moved.length ? await mg.query(
        `WITH changed AS (UPDATE interface_mapping_rules r SET applies_to_leg_id = x.leg_id FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, leg_id uuid)
            WHERE r.tenant_id = $1 AND r.id = x.id RETURNING r.*) SELECT * FROM changed ORDER BY id`,
        [tenantId, JSON.stringify(run.moved.map(([rule, type]) => ({ id: rule.id, leg_id: legs.find((leg) => leg.leg_type === type)!.id })))],
      ) : [];
      if (run.moved.length) await mg.query('SET CONSTRAINTS fk_interface_mapping_rules_leg IMMEDIATE');
      const removed = new Set(run.dropped.map(r => r.id));
      const targets = new Map(run.preview.updates.map(item => [item.id, item.fields]));
      const refs = run.fields.filter(f => !removed.has(f.rule_id)).map(f => {
        const type = targets.get(f.rule_id)![f.side]!;
        return { ...f, leg_type: type, leg_id: legs.find(l => l.leg_type === type)!.id };
      });
      await insertFieldReferences(mg, tenantId, refs);
      const output = legs.find(l => l.to_role === 'target');
      if (output) await insertMessageLinks(mg, tenantId, run.messageLinks.filter(l => !l.interface_instance_id)
        .map(l => ({ ...l, output_leg_id: output.id })));
      const afterFields = groupBy(refs, f => f.rule_id);
      const withFields = (row: RuleRow, index: Map<string, FieldReference[]>) => index.has(row.id)
        ? { ...row, field_legs: fieldLegs(index.get(row.id)!) } : row;
      const sets = [...new Set([...run.dropped, ...moved, ...run.assigned].map((rule) => rule.mapping_set_id))];
      if (sets.length) {
        await mg.query('UPDATE interface_mapping_sets SET revision_number = revision_number + 1, updated_at = now() WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
          [tenantId, sets]);
      }
      // A rule that applies to every leg now, but did not under the locks: limited to a removed leg meanwhile, never widened.
      const general: Array<{ id: string; updated_at: Date }> = await mg.query(
        'SELECT id, updated_at FROM interface_mapping_rules WHERE tenant_id = $1 AND interface_id = $2 AND applies_to_leg_id IS NULL', [tenantId, intf.id],
      );
      if (general.some((rule) => !run.general.has(ruleVersion(rule)))) throw retry();
      for (const row of instances) log('interface_instances', row.id, 'delete', { ...row, cause: 'route_changed' }, null);
      for (const row of run.bindings) log('interface_bindings', row.id, 'delete', row, null);
      for (const rule of run.dropped) log('interface_mapping_rules', rule.id, 'delete', withFields(rule, beforeFields), null);
      const held = new Map(run.moved.map(([rule]) => [rule.id, rule]));
      for (const rule of [...moved, ...run.assigned]) log('interface_mapping_rules', rule.id, 'update',
        withFields(held.get(rule.id) ?? rule, beforeFields), withFields(rule, afterFields));
    }
    if (run.routeChanged) await initializeInterfaceRoutes(mg, tenantId, [intf.id]);
    await writeAuditLogs(mg, entries);
    // The removed bindings' private links went with them (cascade): their history and their connections' risk mode.
    if (run.links.length) await writeConnectionLinkEffects(mg, tenantId, { removed: run.links }, userId, audit);
    return legs;
  }
}

/**
 * On the state a new source or target leaves, from one `RuleWorld`: a flow restriction it would leave outside
 * the INT's companies (rule I2), and each side of a binding whose deployment would serve none of them (rule
 * I3), when it did before. No company named: the change reaches flows the author did not open.
 */
function companyBlockers(was: RuleWorld, next: PathInterface): InterfaceChangeBlocker[] {
  const now = cloneWorld(was);
  now.interfaces.set(next.id, { ...was.interfaces.get(next.id)!, source_application_id: next.source_application_id, target_application_id: next.target_application_id });
  const scope = (world: RuleWorld) => new Set(worldInterfaceCompanies(world, world.interfaces.get(next.id)!));
  const [before, after] = [scope(was), scope(now)];
  const blockers: InterfaceChangeBlocker[] = [...was.interfaceInstances.values()].sort((a, b) => (a.id < b.id ? -1 : 1))
    .filter((row) => row.restriction.some((company) => before.has(company) && !after.has(company))).map((row) => ({
      code: 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE', message: 'The companies of this flow must be among the companies of its interface.',
      params: { interface_instance: row.id },
    }));
  const held = new Set([...bindingsOutOfRule(was)].flatMap(([binding, breaks]) => breaks.map((broken) => `${binding}|${broken.side}`)));
  for (const [binding, breaks] of bindingsOutOfRule(now)) {
    // A deployment of another application is the path rule's refusal.
    blockers.push(...breaks.filter((broken) => !held.has(`${binding}|${broken.side}`) && now.deployments.get(broken.deployment_id)?.application_id === broken.application_id)
      .map((broken) => ({
        code: 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE', message: 'A deployment of this binding serves none of the companies of its flow.',
        params: { binding, side: broken.side },
      })));
  }
  return blockers;
}
