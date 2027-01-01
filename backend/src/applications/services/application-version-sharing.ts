import { lockCopyOwners } from '../../interfaces/interface-copy';
import { interfacesAtApplication, readBusinessSides, readEndColumns, type Header } from '../../interfaces/interface-business';
import type { EntityManager } from 'typeorm';
import { languageOf, type CsvLanguage } from '../../common/csv-sheet';
import { foldKey, foldedNameSql } from '../../common/name-matching';
import { applicationConflict } from '../application-rules';

/** What the name of a copied interface ends with, in the language of the person who creates the version. */
const SUFFIXES: Record<CsvLanguage, { version: string; via: string }> = {
  en: { version: 'new version', via: 'via' }, fr: { version: 'nouvelle version', via: 'via' },
  de: { version: 'neue Version', via: 'über' }, es: { version: 'nueva versión', via: 'vía' },
};

export async function lockVersionSharing(mg: EntityManager, tenantId: string, ids: string[], sourceId: string) {
  await lockCopyOwners(mg, tenantId, ids);
  // Recheck the wizard's selection before cloning even the application and its documents.
  // Losing a route must not turn a version into an independent duplicate.
  const selected = await versionInterfaces(mg, tenantId, sourceId, ids);
  if (selected.length !== new Set(ids.map((id) => String(id).toLowerCase())).size) {
    throw applicationConflict('retry', 'An interface is no longer on this application. Reload the page.');
  }
}

/**
 * The interfaces of the application `app` (among `ids` when given), by name, each with the role the application plays.
 * One table at a time by ids: joined, a planner with stale statistics reads the legs of the workspace for each interface.
 */
export async function versionInterfaces(mg: EntityManager, tenant: string, app: string, ids?: string[]) {
  const read = async (sql: string, param: unknown) => (await mg.query<Array<{ id: string }>>(sql, [tenant, param])).map((row) => row.id);
  const relayed = new Set([
    ...await read('SELECT m.interface_id AS id FROM interface_middleware_applications m WHERE m.tenant_id = $1 AND m.application_id = $2', app),
    ...await read('SELECT l.interface_id AS id FROM interface_legs l WHERE l.tenant_id = $1 AND $2::uuid IN (l.from_relay_id, l.to_relay_id)', app),
  ]);
  const run = await read('SELECT c.interface_id AS id FROM interface_binding_jobs c WHERE c.tenant_id = $1 AND c.job_id = ANY($2::uuid[])',
    await read('SELECT j.id FROM interface_jobs j WHERE j.tenant_id = $1 AND j.runner_instance_id = ANY($2::uuid[])',
      await read('SELECT d.id FROM app_instances d WHERE d.tenant_id = $1 AND d.application_id = $2', app)));
  const found = [...new Set([...await read(interfacesAtApplication, app), ...relayed, ...run])];
  const rows = await mg.query<Array<Header & { id: string; name: string; interface_reference: string | null; interface_id: string | null; lifecycle: string }>>(
    `SELECT i.id, i.name, i.interface_reference, i.interface_id, i.lifecycle, i.source_application_id, i.target_application_id, i.integration_route_type
       FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[]) AND ($3::uuid[] IS NULL OR i.id = ANY($3::uuid[])) ORDER BY i.name, i.id`,
    [tenant, found, ids ?? null]);
  const sides = await readBusinessSides(mg, tenant, rows);
  const ends = await readEndColumns(mg, tenant, sides);
  const key = app.toLowerCase();
  return rows.map(({ id, name, interface_reference, interface_id, lifecycle }) => {
    const [source, target] = [sides.get(id)!.sources.includes(key), sides.get(id)!.targets.includes(key)];
    return { id, name, interface_reference, interface_id, lifecycle, source_app_name: ends.get(id)!.source_application_name.text,
      target_app_name: ends.get(id)!.target_application_name.text,
      app_role: source && target ? 'both' : source ? 'source' : target ? 'target' : relayed.has(id) ? 'via_middleware' : 'runner' };
  });
}

/** Reserve the names used as natural keys on import, including earlier copies of this selection. */
function reserve(values: string[]) {
  const taken = new Set(values.map(foldKey));
  return (base: string) => {
    let name = base;
    for (let i = 2; taken.has(foldKey(name)); i++) name = `${base} (${i})`;
    taken.add(foldKey(name));
    return name;
  };
}

export async function versionNames(mg: EntityManager, tenantId: string, targetName: string, userId: string | null) {
  // The names already taken are read in every language: each person's copies end in their own.
  const suffixes = Object.values(SUFFIXES).flatMap(({ version, via }) => [`(${version})`, `(${via} ${targetName})`]);
  const used: { name: string; interface_id: string | null }[] = await mg.query(
    `SELECT name, interface_id FROM interfaces WHERE tenant_id = $1 AND EXISTS (SELECT 1 FROM unnest($2::text[]) AS s(suffix)
       WHERE strpos(${foldedNameSql('name')}, s.suffix) > 0 OR strpos(${foldedNameSql('interface_id')}, s.suffix) > 0)`, [tenantId, suffixes.map(foldKey)],
  );
  const { version, via } = SUFFIXES[await languageOf(mg, tenantId, userId, undefined)];
  return {
    versionSuffix: `(${version})`,
    viaSuffix: `(${via} ${targetName})`,
    name: reserve(used.map((row) => row.name)),
    code: reserve(used.flatMap((row) => row.interface_id ? [row.interface_id] : [])),
  };
}
