import { readExclusions } from './interface-instance-scope';
import { groupBy, scopedProofs, type Declaration, type LocalLeg, type Proof } from '../interfaces/interface-deliveries';
import { interfaceBadRequest, outsideRefusal } from '../interfaces/interface-companies';
import { keyOf, reaching, readBindingSources, sourceKey } from './interface-delivery-paths';
import { flowEnds, readRuleWorld, type BusinessEnd, type RuleWorld } from './binding-rule';
import type { EntityManager } from 'typeorm';

export type InterfaceInstanceCompanies = {
  excluded_leg_ids?: string[];
  effective_company_ids: string[];
  provisional: boolean;
  out_of_rule: boolean;
  restriction: string[];
  /** By output: `scope_company_ids` are those its applications share, whatever the restrictions and the deployments. */
  delivery_coverage?: Array<{ output_leg_id: string | null; output_binding_id: string | null;
    effective_company_ids: string[]; scope_company_ids: string[]; provisional: boolean }>;
};

/** The stored restriction, including any companies since removed from the interface's scope. */
export function interfaceInstanceRestrictionSql(path: string): string {
  return `ARRAY(SELECT r.company_id FROM interface_instance_companies r
                 WHERE r.tenant_id = ${path}.tenant_id AND r.interface_instance_id = ${path}.id
                 ORDER BY r.company_id)`;
}

/** Resolve each business end of each output occurrence before intersecting companies.
 * The deployment of a relay is never a business end. Several deployments of one end serve what
 * each serves. An application that names no company serves any (I3 does not constrain its deployments either): its end
 * is `quiet`, the other ends decide. An explicit NULL choice is a gap, even when a single input remains. */
export function interfaceInstanceCompaniesSql(tenantSql: string, interfaceIdsSql: string): string {
  return `WITH ends AS MATERIALIZED (
    SELECT e.*, count(*) OVER (PARTITION BY e.instance_id, e.output_id) AS size
      FROM interface_scoped_delivery_ends(${tenantSql}, ${interfaceIdsSql}::uuid[], true) e
     WHERE NOT EXISTS (SELECT 1 FROM interface_instance_exclusions x
       WHERE x.tenant_id = ${tenantSql} AND x.interface_id = e.interface_id AND x.interface_instance_id = e.instance_id
         AND x.interface_leg_id IN (e.output_id, e.leg_id))
  ), bindings AS MATERIALIZED (
    SELECT b.id, b.interface_instance_id, b.interface_leg_id, b.source_instance_id, b.target_instance_id,
           count(*) OVER (PARTITION BY interface_instance_id, interface_leg_id) AS occurrences
      FROM interface_bindings b WHERE b.tenant_id = ${tenantSql} AND b.interface_id = ANY(${interfaceIdsSql}::uuid[])
  ), arrivals AS (
    SELECT DISTINCT interface_instance_id, interface_leg_id, target_instance_id FROM bindings
  ), chosen AS MATERIALIZED (
    SELECT s.output_binding_id, s.upstream_leg_id, array_remove(array_agg(s.upstream_binding_id), NULL) AS ids
      FROM interface_binding_sources s WHERE s.tenant_id = ${tenantSql} AND s.interface_id = ANY(${interfaceIdsSql}::uuid[])
     GROUP BY s.output_binding_id, s.upstream_leg_id
  ), repeated AS (
    SELECT DISTINCT interface_instance_id FROM bindings WHERE occurrences > 1
  ), parents AS MATERIALIZED (
    SELECT p.id AS pid, p.interface_id AS iid, coalesce(pc.ids, '{}') AS restriction, coalesce(ic.ids, '{}') AS limits
      FROM interface_instances p
      LEFT JOIN (SELECT interface_id, array_agg(company_id ORDER BY company_id) AS ids FROM interface_companies
        WHERE tenant_id = ${tenantSql} AND interface_id = ANY(${interfaceIdsSql}::uuid[]) GROUP BY interface_id) ic ON ic.interface_id = p.interface_id
      LEFT JOIN (SELECT interface_instance_id, array_agg(company_id ORDER BY company_id) AS ids FROM interface_instance_companies
        WHERE tenant_id = ${tenantSql} GROUP BY interface_instance_id) pc ON pc.interface_instance_id = p.id
     WHERE p.tenant_id = ${tenantSql} AND p.interface_id = ANY(${interfaceIdsSql}::uuid[])
      AND p.id IN (SELECT interface_instance_id FROM bindings)
  ), resolved AS (
    SELECT p.*, e.*, o.id AS oid, d.id AS deployment,
           p.pid NOT IN (SELECT interface_instance_id FROM repeated) AND s.output_binding_id IS NULL AS implicit,
           coalesce(ac.ids, '{}') AS held, coalesce(dc.ids, '{}') AS served
      FROM parents p JOIN ends e ON e.interface_id = p.iid AND e.instance_id = p.pid
      LEFT JOIN bindings o ON o.interface_instance_id = p.pid AND o.interface_leg_id = e.output_id
      LEFT JOIN chosen s ON s.output_binding_id = o.id AND s.upstream_leg_id = e.leg_id
      LEFT JOIN arrivals n ON n.interface_instance_id = p.pid AND n.interface_leg_id = e.leg_id AND n.target_instance_id = o.source_instance_id
      LEFT JOIN bindings a ON NOT e.destination AND a.interface_instance_id = p.pid AND a.interface_leg_id = e.leg_id
           AND CASE WHEN e.leg_id = e.output_id THEN a.id = o.id
                    WHEN s.output_binding_id IS NOT NULL THEN a.id = ANY(s.ids)
                    ELSE n.target_instance_id IS NULL OR a.target_instance_id = n.target_instance_id END
      LEFT JOIN app_instances d ON d.tenant_id = ${tenantSql} AND d.application_id = e.application_id
           AND d.id = CASE WHEN e.destination THEN o.target_instance_id ELSE a.source_instance_id END
      LEFT JOIN (SELECT application_id, array_agg(company_id) AS ids FROM application_companies
        WHERE tenant_id = ${tenantSql} GROUP BY application_id) ac ON ac.application_id = e.application_id
      LEFT JOIN (SELECT app_instance_id, array_agg(company_id) AS ids FROM app_instance_companies
        WHERE tenant_id = ${tenantSql} GROUP BY app_instance_id) dc ON dc.app_instance_id = d.id
  ), hushed AS (
    SELECT pid, output_id, oid, count(DISTINCT (leg_id, destination)) AS quiet
      FROM resolved WHERE deployment IS NOT NULL AND held = '{}' GROUP BY pid, output_id, oid
  ), candidates AS MATERIALIZED (
    SELECT r.*, greatest(2, size) AS needed, coalesce(h.quiet, 0) AS quiet FROM resolved r
      LEFT JOIN hushed h ON h.pid = r.pid AND h.output_id IS NOT DISTINCT FROM r.output_id AND h.oid IS NOT DISTINCT FROM r.oid
  ), votes AS (
    SELECT pid, output_id, oid, company, needed - quiet AS needed, count(DISTINCT (leg_id, destination)) = needed AS common,
           count(DISTINCT (leg_id, destination)) FILTER (WHERE deployment IS NOT NULL AND (served = '{}' OR company = ANY(served))) AS votes
      FROM candidates CROSS JOIN LATERAL unnest(held) company
     GROUP BY pid, output_id, oid, company, needed, quiet
  ), totals AS (
    SELECT *, bool_or(common) OVER (PARTITION BY pid, output_id, oid) AS overlap FROM votes
  ), scopes AS (
    SELECT pid, output_id, oid,
           array_agg(company) FILTER (WHERE common OR NOT overlap) AS automatic,
           array_agg(company) AS possible,
           array_agg(company) FILTER (WHERE votes > 0) AS any_served,
           array_agg(company) FILTER (WHERE votes = needed) AS all_served
      FROM totals
     GROUP BY pid, output_id, oid
  ), requested AS (
    SELECT c.*, coalesce(s.possible, '{}') AS possible, coalesce(s.any_served, '{}') AS any_served,
           coalesce(s.all_served, '{}') AS all_served, coalesce(nullif(limits,'{}'), s.automatic, '{}') AS scope,
           coalesce(nullif(restriction,'{}'), nullif(limits,'{}'), s.automatic, '{}') AS wanted
      FROM candidates c LEFT JOIN scopes s ON s.pid = c.pid AND s.output_id IS NOT DISTINCT FROM c.output_id
        AND s.oid IS NOT DISTINCT FROM c.oid
  ), deliveries AS (
    SELECT pid, iid, output_id, oid, restriction, limits, simple AND bool_and(implicit) AND size >= 2 AS simple, wanted, scope, possible, any_served, all_served,
           bool_or(deployment IS NULL) OR size < 2 AS missing,
           size >= 2 AND count(DISTINCT (leg_id, destination)) FILTER (WHERE deployment IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(held) x
             WHERE x = ANY(wanted) AND (served = '{}' OR x = ANY(served)))) = nullif(size - quiet, 0) AS represented,
           bool_or(deployment IS NOT NULL AND held && wanted AND served <> '{}'
             AND NOT EXISTS (SELECT 1 FROM unnest(held) x WHERE x = ANY(wanted) AND x = ANY(served))) AS broken
      FROM requested
     GROUP BY pid, iid, output_id, oid, restriction, limits, simple, size, quiet, wanted, scope, possible, any_served, all_served
  ), decisions AS (
    SELECT d.*, simple OR (coalesce(represented, false) AND (limits <> '{}' OR restriction <> '{}')) AS intercompany
      FROM deliveries d
  ), coverage AS (
    SELECT d.*, missing OR (NOT intercompany AND NOT (wanted && all_served)) AS provisional,
           CASE WHEN missing AND simple THEN wanted
                ELSE ARRAY(SELECT x FROM unnest(wanted) x WHERE (limits = '{}' OR x = ANY(limits))
                  AND x = ANY(CASE WHEN wanted && all_served OR NOT intercompany THEN all_served ELSE any_served END)
                  ORDER BY x) END AS effective
      FROM decisions d
  )
  SELECT ${tenantSql}::uuid AS tenant_id, iid AS interface_id, pid AS interface_instance_id, restriction,
         bool_or(provisional) AS provisional,
         bool_or(broken) OR NOT (limits <@ array_agg(x.possible)) OR NOT (restriction <@ array_agg(x.scope)) AS out_of_rule,
         coalesce(array_agg(DISTINCT x.effective ORDER BY x.effective) FILTER (WHERE x.effective IS NOT NULL), '{}') AS effective_company_ids
    FROM coverage LEFT JOIN LATERAL ROWS FROM (unnest(possible), unnest(scope), unnest(effective)) x(possible, scope, effective) ON true
   GROUP BY iid, pid, restriction, limits
   UNION ALL
   SELECT ${tenantSql}::uuid, iid, pid, restriction, false, false, '{}'::uuid[]
     FROM parents p WHERE NOT EXISTS (SELECT 1 FROM ends e WHERE e.instance_id = p.pid)`;
}

const common = (sets: string[][]) => sets[0].filter((id) => sets.every((set) => set.includes(id)));
const heldBy = (world: RuleWorld, ends: BusinessEnd[]) => ends.map((e) => world.applicationCompanies.get(e.application_id ?? '') ?? []);
/** The companies of one delivery: common to its ends, or of any of them. */
const automaticCompanies = (held: string[][]) => {
  const overlap = common(held);
  return overlap.length ? overlap : [...new Set(held.flat())].sort();
};

/**
 * Rule I2 of the instances when legs of the interface leave or change application: a company an instance is restricted to,
 * in rule today, that no delivery it runs would cover is refused. An instance already out of rule stays as it is. `next` is
 * the interface after the change, `left` the bindings and the instances that go with it. The caller holds the locks.
 */
export async function assertInstancesFollowFlow(
  mg: EntityManager, tenantId: string,
  next: { id: string; route: string | null; source_application_id: string | null; target_application_id: string | null;
    legs: LocalLeg[]; declarations: Declaration[]; proofs: Proof[] },
  left: { bindings: ReadonlySet<string>; instances: ReadonlySet<string> },
): Promise<void> {
  const [restricted] = await mg.query(`SELECT 1 FROM interface_instance_companies r
    JOIN interface_instances p ON p.tenant_id = r.tenant_id AND p.id = r.interface_instance_id
    WHERE r.tenant_id = $1 AND p.interface_id = $2 LIMIT 1`, [tenantId, next.id]);
  if (!restricted) return;
  const apps = [...next.legs, next].flatMap((l) => [l.source_application_id, l.target_application_id]).filter((id): id is string => !!id);
  const world = await readRuleWorld(mg, tenantId, [next.id], apps);
  // A restriction of the interface is the scope of its instances, whatever its legs.
  if (world.interfaces.get(next.id)!.restriction.length) return;
  const exclusions = new Map((await readExclusions(mg, tenantId, [next.id])).map((x) => [x.instance_id, x.leg_ids]));
  for (const instance of [...world.interfaceInstances.values()].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!instance.restriction.length || left.instances.has(instance.id)) continue;
    const excluded = exclusions.get(instance.id) ?? [];
    const outside = (ends: BusinessEnd[]) => {
      const run = groupBy(ends.filter((e) => !excluded.includes(e.output_id) && !excluded.includes(e.leg_id ?? '')), (e) => e.output_id);
      const scope = new Set([...run.values()].flatMap((required) => automaticCompanies(heldBy(world, required))));
      return run.size ? instance.restriction.filter((id) => !scope.has(id)) : [];
    };
    const usages = world.bindings.filter((b) => b.interface_instance_id === instance.id && !left.bindings.has(b.id));
    const was = outside(world.instanceEnds?.get(instance.id) ?? world.businessEnds!.get(next.id)!);
    const lost = outside(flowEnds(next, next.legs, next.declarations, [], scopedProofs(next.proofs, next.id, instance.environment, usages, instance.id)).ends)
      .find((id) => !was.includes(id));
    if (!lost) continue;
    const name = world.companyNames.get(lost) ?? '';
    if (!apps.some((id) => world.applicationCompanies.get(id)?.includes(lost))) throw outsideRefusal({ id: lost, name });
    throw interfaceBadRequest('INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE', 'The companies of this flow must be among the companies of its interface.',
      { interface_instance: instance.id, name });
  }
}

/** The same calculation for large reads, one table at a time. Joining all usages
 * to all legs with stale statistics can scan the workspace once per output. */
export async function readInterfaceInstanceCompanies(
  mg: EntityManager, tenantId: string, interfaceIds: string[], options?: { includeEmpty?: boolean; coverage?: boolean },
): Promise<Map<string, InterfaceInstanceCompanies>> {
  if (!interfaceIds.length) return new Map();
  const world = await readRuleWorld(mg, tenantId, interfaceIds);
  const exclusions = new Map((await readExclusions(mg, tenantId, interfaceIds)).map(x => [x.instance_id, x.leg_ids]));
  const choices = groupBy(await readBindingSources(mg, tenantId, interfaceIds), keyOf);
  const bindings = groupBy(world.bindings, (b) => b.interface_instance_id);
  const sorted = (ids: string[]) => [...new Set(ids)].sort();
  const out = new Map<string, InterfaceInstanceCompanies>();
  for (const parent of world.interfaceInstances.values()) {
    const rows = bindings.get(parent.id) ?? [];
    if (!rows.length && !options?.includeEmpty) continue;
    const cells = groupBy(rows, (b) => b.interface_leg_id);
    const limits = world.interfaces.get(parent.interface_id)!.restriction;
    const excluded = exclusions.get(parent.id);
    const ends = (world.instanceEnds?.get(parent.id) ?? world.businessEnds!.get(parent.interface_id)!)
      .filter(e => !excluded?.includes(e.output_id) && !excluded?.includes(e.leg_id ?? ''));
    const restriction = parent.restriction;
    const scope = new Set<string>(), possible = new Set<string>();
    const deliveries: NonNullable<InterfaceInstanceCompanies['delivery_coverage']> = [];
    let broken = false;
    for (const [output, required] of groupBy(ends, (e) => e.output_id)) {
      const held = heldBy(world, required);
      held.flat().forEach((id) => possible.add(id));
      const automatic = limits.length ? limits : automaticCompanies(held);
      automatic.forEach((id) => scope.add(id));
      const wanted = restriction.length ? restriction : automatic;
      const outputs = cells.get(output) ?? [null];
      for (const usage of outputs) {
        let missing = required.length < 2 || !usage;
        let simple = required.length >= 2 && required[0].simple && cells.size === rows.length;
        const quiet = new Set<number>();
        const ofEnds = required.map((e, index) => {
          const inputs = cells.get(e.leg_id ?? '') ?? [];
          const chosen = choices.get(sourceKey(usage?.id ?? '', e.leg_id ?? ''));
          if (chosen) simple = false;
          const sources = e.leg_id === output || e.destination ? [usage]
            : chosen ? inputs.filter((b) => chosen.some((c) => c.upstream_binding_id === b.id))
              : reaching(usage?.source_instance_id, inputs, (b) => b.target_instance_id);
          if (!sources.length) missing = true;
          const relevant = held[index].filter((id) => wanted.includes(id));
          const served = new Set<string>();
          for (const source of sources) {
            const deployment = world.deployments.get((e.destination ? source?.target_instance_id : source?.source_instance_id) ?? '');
            if (!deployment || deployment.application_id !== e.application_id) {
              missing = true;
              continue;
            }
            if (!held[index].length) quiet.add(index);
            const own = relevant.filter((id) => !deployment.companies.length || deployment.companies.some((c) => c.id === id));
            if (relevant.length && !own.length) broken = true;
            own.forEach((id) => served.add(id));
          }
          return relevant.filter((id) => served.has(id));
        });
        // An application that names no company serves any: the other ends decide.
        const covered = quiet.size < required.length ? ofEnds.filter((_, index) => !quiet.has(index)) : ofEnds;
        if (required.length < 2) covered.push([]);
        const shared = common(covered);
        const intercompany = simple || (!!(limits.length || restriction.length) && covered.every((set) => set.length));
        const provisional = missing || (!intercompany && !shared.length);
        const effective = shared.length || !intercompany ? shared : covered.flat();
        deliveries.push({ output_leg_id: output || null, output_binding_id: usage?.id ?? null, provisional,
          scope_company_ids: automaticCompanies(held),
          effective_company_ids: missing && simple ? wanted : sorted(effective.filter((id) => !limits.length || limits.includes(id))) });
      }
    }
    out.set(parent.id, {
      ...(excluded && { excluded_leg_ids: excluded }),
      restriction, effective_company_ids: sorted(deliveries.flatMap((d) => d.effective_company_ids)),
      provisional: deliveries.some((d) => d.provisional),
      out_of_rule: deliveries.length > 0 && (broken || limits.some((id) => !possible.has(id)) || restriction.some((id) => !scope.has(id))),
      ...(options?.includeEmpty || options?.coverage ? { delivery_coverage: deliveries } : {}),
    });
  }
  return out;
}
