import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import type { AuditEntry, AuditService, AuditSourceOptions } from '../audit/audit.service';
import { languageOf } from '../common/csv-sheet';
import { numberFromInventory } from '../common/link-provenance';
import { cveNameIdentity } from '../vulnerabilities/cve-affected-rules';
import { kindAnd, softwareReference } from './software-kind';
import { addedCpeProducts, type TechnologyCpeEvents } from './technology-cpe-events';
import { FINDING_NOTE_MAX, mergedNotes, NOTES_MAX, notesKept, OTHER_EXACT_VERSION } from './technology-links.service';
import type { TechnologyRow } from './technology-rows';

/**
 * A technology or a utility (`from`) that is the software an application follows already (`into`): the two rows become
 * one, `into`. It takes the versions, the servers, the decisions and the published names it lacks, and what the import
 * remembers goes on naming the same servers. `planMerge` works everything out, for the preview and for the write alike;
 * `mergeSoftware` writes it, then `takeRecord` gives `into` the address of the record, whose row goes.
 */

type SoftwareRow = TechnologyRow & { former_reference: string | null };

type VersionRow = {
  id: string; technology_id: string; label: string; cpe_version: string | null; build_prefixes: string[] | null; standard_support_end: string | null;
  extended_support_end: string | null; notes: string | null; catalog_key: string | null; vulnerability_alerts: boolean | null;
};
type LinkRow = {
  id: string; technology_id: string; asset_id: string; technology_version_id: string | null; installed_version: string | null; notes: string | null;
  source: string; source_ref: string | null;
};
type FindingRow = {
  id: string; technology_id: string; technology_version_id: string | null; cve_id: string; state: string; note: string | null; matching: boolean;
  state_changed_by: string | null; state_changed_at: Date | null;
};

/** What becomes of a vulnerability row of `from`: it goes to `into`, takes the place of its row, only adds its note there, or goes with the record. */
type FindingOutcome = 'moves' | 'replaces' | 'notes' | 'goes';

export type MergePlan = {
  /** The versions of `from`: `into` names the one the software has already, null when it takes this one, as `id`. */
  versions: Array<{ from: VersionRow; into: VersionRow | null; id: string }>;
  /** One link per server and version, on the servers of `from`: the one kept, and those it stands for. */
  links: Array<{ keep: LinkRow; gone: LinkRow[]; version: string | null; number: string | null; notes: string | null }>;
  findings: Array<{ from: FindingRow; into: FindingRow | null; version: string | null; outcome: FindingOutcome; note: string | null }>;
  /** What the software then has, and what of it comes from `from`. */
  kept: { versions: number; servers: number; vulnerabilities: number };
  added: { versions: number; servers: number };
  /** The decisions of `from` that give way to another one of the application. */
  decisionsLost: number;
  /** Two notes that no longer fit in one, by the server or the vulnerability they are on. */
  tooLong: string[];
};

export type MergeContext = { manager: EntityManager; tenantId: string; userId: string | null; audit: Pick<AuditService, 'log' | 'logMany'>; source?: AuditSourceOptions; cpeEvents?: TechnologyCpeEvents };

const labelKey = (label: string) => label.trim().toLowerCase();

/** Which of two links says the most: written by an inventory, by NetBox, its number read by one, then one with a number. */
const surety = (link: LinkRow): number =>
  (link.source === 'agent' ? 0 : link.source === 'netbox' ? 2 : numberFromInventory(link) ? 4 : 6) + (link.installed_version ? 0 : 1);

/** `lock`: to write it, so that nothing of what was read changes meanwhile. */
export async function planMerge(from: Pick<SoftwareRow, 'id'>, into: Pick<SoftwareRow, 'id'>, { manager: mg, tenantId, userId }: Pick<MergeContext, 'manager' | 'tenantId' | 'userId'>, lock = false): Promise<MergePlan> {
  const both = [tenantId, [from.id, into.id]];
  const holding = (of: string) => (lock ? ` FOR UPDATE${of}` : '');
  const ofFrom = ({ technology_id }: { technology_id: string }) => technology_id === from.id;

  const versionRows: VersionRow[] = await mg.query(
    `SELECT id, technology_id, label, cpe_version, build_prefixes, to_char(standard_support_end, 'YYYY-MM-DD') AS standard_support_end,
            to_char(extended_support_end, 'YYYY-MM-DD') AS extended_support_end, notes, catalog_key, vulnerability_alerts
       FROM technology_versions WHERE tenant_id = $1 AND technology_id = ANY($2::uuid[]) ORDER BY id${holding('')}`, both);
  const held = versionRows.filter((row) => !ofFrom(row));
  const versions = versionRows.filter(ofFrom).map((row) => {
    // One release of the catalog is one version, whatever a person renamed it.
    const same = held.find((other) => labelKey(other.label) === labelKey(row.label)) ?? held.find((other) => !!row.catalog_key && other.catalog_key === row.catalog_key) ?? null;
    return { from: row, into: same, id: same?.id ?? randomUUID() };
  });
  const becomes = new Map(versions.map((version) => [version.from.id, version.id]));
  const versionOf = ({ technology_version_id: id }: { technology_version_id: string | null }) => (id ? becomes.get(id) ?? id : null);

  const linkRows: Array<LinkRow & { server: string }> = await mg.query(
    `SELECT l.id, l.technology_id, l.asset_id, l.technology_version_id, l.installed_version, l.notes, l.source, l.source_ref, s.name AS server
       FROM asset_technologies l JOIN assets s ON s.tenant_id = l.tenant_id AND s.id = l.asset_id
      WHERE l.tenant_id = $1 AND l.technology_id = ANY($2::uuid[]) ORDER BY l.created_at, l.id${holding(' OF l')}`, both);
  const said = OTHER_EXACT_VERSION[await languageOf(mg, tenantId, userId, undefined)];
  const tooLong: string[] = [];
  const links: MergePlan['links'] = [];
  const servers = new Set(linkRows.map(({ asset_id }) => asset_id));
  const heldServers = new Set(linkRows.filter((row) => !ofFrom(row)).map(({ asset_id }) => asset_id));
  for (const server of new Set(linkRows.filter(ofFrom).map(({ asset_id }) => asset_id))) {
    // The surest first, the application's own before the other of the same worth.
    const rows = linkRows.filter(({ asset_id }) => asset_id === server).sort((a, b) => surety(a) - surety(b) || Number(ofFrom(a)) - Number(ofFrom(b)));
    const groups = new Map<string | null, typeof rows>();
    for (const row of rows) groups.set(versionOf(row), [...(groups.get(versionOf(row)) ?? []), row]);
    // A link that says no version is the one beside it that says one.
    const silent = groups.get(null);
    if (silent && groups.size > 1 && silent.every(({ installed_version }) => !installed_version)) {
      groups.delete(null);
      groups.set(Array.from(groups.keys())[0], [...Array.from(groups.values())[0], ...silent]);
    }
    for (const [version, [keep, ...gone]] of groups) {
      let one = { notes: keep.notes, installed_version: keep.installed_version };
      for (const other of gone) one = { notes: notesKept(one, other, said), installed_version: one.installed_version ?? other.installed_version };
      if ((one.notes?.length ?? 0) > NOTES_MAX) tooLong.push(keep.server);
      links.push({ keep, gone, version, number: one.installed_version, notes: one.notes });
    }
  }

  // Locked in the matching's order, as a change of state locks them.
  const findingRows: FindingRow[] = await mg.query(
    `SELECT id, technology_id, technology_version_id, cve_id, state, note, matching, state_changed_by, state_changed_at
       FROM technology_vulnerabilities WHERE tenant_id = $1 AND technology_id = ANY($2::uuid[]) ORDER BY technology_version_id NULLS LAST, cve_id${holding('')}`, both);
  const findingKey = (row: FindingRow) => `${versionOf(row) ?? ''}|${row.cve_id}`;
  const own = new Map(findingRows.filter((row) => !ofFrom(row)).map((row) => [findingKey(row), row]));
  let decisionsLost = 0;
  const findings = findingRows.filter(ofFrom).map((row): MergePlan['findings'][number] => {
    const other = own.get(findingKey(row)) ?? null;
    const of = { from: row, into: other, version: versionOf(row) };
    if (!other) return { ...of, outcome: 'moves', note: row.note };
    const decided = row.state !== 'to_review';
    // The decision of the application stands, with its own note.
    if (other.state !== 'to_review') {
      if (decided && (row.state !== other.state || (row.note?.trim() && !other.note?.includes(row.note.trim())))) decisionsLost += 1;
      return { ...of, outcome: 'goes', note: null };
    }
    const note = mergedNotes(other.note, row.note);
    if ((note?.length ?? 0) > FINDING_NOTE_MAX) tooLong.push(row.cve_id);
    return { ...of, outcome: decided ? 'replaces' : note === (other.note?.trim() || null) ? 'goes' : 'notes', note };
  });
  const open = new Set<string>();
  const taken = new Set(findings.filter(({ outcome }) => outcome === 'replaces').map(({ into: row }) => row!.id));
  for (const row of [...Array.from(own.values()).filter(({ id }) => !taken.has(id)), ...findings.filter(({ outcome }) => outcome === 'moves' || outcome === 'replaces').map(({ from: row }) => row)]) {
    if (row.state === 'to_review' && row.matching) open.add(row.cve_id);
  }

  const newVersions = versions.filter((version) => !version.into).length;
  return {
    versions, links, findings, decisionsLost, tooLong: Array.from(new Set(tooLong)),
    kept: { versions: held.length + newVersions, servers: servers.size, vulnerabilities: open.size },
    added: { versions: newVersions, servers: servers.size - heldServers.size },
  };
}

/** Writes the plan. The caller holds both rows, and the matching of both (`lockTechnologyMatching`). Returns whether the software is the entry of the catalog the record was. */
export async function mergeSoftware(plan: MergePlan, from: SoftwareRow, into: SoftwareRow, applicationId: string, ctx: MergeContext): Promise<boolean> {
  const { manager: mg, tenantId, userId, audit, source } = ctx;
  const log = (entries: AuditEntry[]) => audit.logMany(entries.map((entry) => ({ userId, ...source, ...entry })), { manager: mg });

  // Its entry of the catalog, unless the software of another application has it: then neither row nor versions name it.
  const [{ free }]: Array<{ free: boolean }> = await mg.query(
    `SELECT NOT EXISTS (SELECT 1 FROM technologies t WHERE t.tenant_id = $1${kindAnd('t', ['application'])} AND t.id <> $2 AND t.catalog_key = $3::text) AS free`, [tenantId, into.id, from.catalog_key]);
  const catalogued = !!from.catalog_key && (into.catalog_key === from.catalog_key || (!into.catalog_key && free));

  // ---- The versions: those it lacks, and what the ones it has do not say.
  const added = plan.versions.filter((version) => !version.into);
  if (added.length > 0) {
    await mg.query(
      `INSERT INTO technology_versions (id, tenant_id, technology_id, label, cpe_version, build_prefixes, standard_support_end, extended_support_end, notes, catalog_key, vulnerability_alerts)
       SELECT w.id, $1::uuid, $2::uuid, v.label, v.cpe_version, v.build_prefixes, v.standard_support_end, v.extended_support_end, v.notes, CASE WHEN $5::boolean THEN v.catalog_key END, v.vulnerability_alerts
         FROM unnest($3::uuid[], $4::uuid[]) AS w(id, former) JOIN technology_versions v ON v.tenant_id = $1 AND v.id = w.former`,
      [tenantId, into.id, added.map(({ id }) => id), added.map(({ from: row }) => row.id), catalogued]);
    await log(added.map(({ id, from: row }) => ({ table: 'technology_versions', recordId: into.id, action: 'create', before: null, after: { ...row, id, technology_id: into.id, ...(catalogued ? {} : { catalog_key: null }) } })));
  }
  for (const { from: row, into: own } of plan.versions) {
    if (!own) continue;
    const undated = !own.standard_support_end && !own.extended_support_end;
    const filled: VersionRow = {
      ...own, cpe_version: own.cpe_version ?? row.cpe_version, build_prefixes: own.build_prefixes?.length ? own.build_prefixes : row.build_prefixes, notes: own.notes ?? row.notes,
      ...(undated ? { standard_support_end: row.standard_support_end, extended_support_end: row.extended_support_end } : {}), catalog_key: own.catalog_key ?? (catalogued ? row.catalog_key : null),
    };
    if (JSON.stringify(filled) === JSON.stringify(own)) continue;
    await mg.query(
      `UPDATE technology_versions SET cpe_version = $3, build_prefixes = $4::text[], standard_support_end = $5::date, extended_support_end = $6::date, notes = $7, catalog_key = $8, updated_at = now()
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, own.id, filled.cpe_version, filled.build_prefixes ?? [], filled.standard_support_end, filled.extended_support_end, filled.notes, filled.catalog_key]);
    await log([{ table: 'technology_versions', recordId: into.id, action: 'update', before: own, after: filled }]);
  }

  // ---- The servers. The import finds the link kept where it had written the other one, so it writes none again.
  const gone = plan.links.flatMap(({ keep, gone: others }) => others.map((link) => ({ link, keep: keep.id })));
  if (gone.length > 0) {
    const pairs = [gone.map(({ link }) => link.id), gone.map(({ keep }) => keep)];
    await mg.query(
      `UPDATE inventory_installations i SET link_id = CASE WHEN i.link_id = w.gone THEN w.keep ELSE i.link_id END,
              applied_to = CASE WHEN i.applied_to = 'link:' || w.gone THEN 'link:' || w.keep ELSE i.applied_to END
         FROM unnest($2::uuid[], $3::uuid[]) AS w(gone, keep) WHERE i.tenant_id = $1 AND (i.link_id = w.gone OR i.applied_to = 'link:' || w.gone)`, [tenantId, ...pairs]);
    await mg.query(`DELETE FROM asset_technologies WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, pairs[0]]);
  }
  const written = plan.links.filter(({ keep, version, number, notes }) => keep.technology_id !== into.id || keep.technology_version_id !== version || keep.installed_version !== number || keep.notes !== notes);
  await mg.query(
    `UPDATE asset_technologies l SET technology_id = $2, technology_version_id = w.version, installed_version = w.number, notes = w.notes, updated_at = now()
       FROM unnest($3::uuid[], $4::uuid[], $5::text[], $6::text[]) AS w(id, version, number, notes) WHERE l.tenant_id = $1 AND l.id = w.id`,
    [tenantId, into.id, written.map(({ keep }) => keep.id), written.map(({ version }) => version), written.map(({ number }) => number), written.map(({ notes }) => notes)]);
  await log(written.map(({ keep, version, number, notes }): AuditEntry => {
    const own = keep.technology_id === into.id;
    return { table: 'asset_technologies', recordId: into.id, action: own ? 'update' : 'create', before: own ? keep : null, after: { ...keep, technology_id: into.id, technology_version_id: version, installed_version: number, notes } };
  }));

  // ---- What the application said of the record: the version it named, when nothing else says one.
  const lines: Array<{ technology_version_id: string | null; installed_version: string | null }> = await mg.query(
    `WITH d AS (DELETE FROM application_technologies WHERE tenant_id = $1 AND application_id = $2 AND technology_id = $3 RETURNING technology_version_id, installed_version, created_at)
     SELECT technology_version_id, installed_version FROM d ORDER BY (technology_version_id IS NULL AND installed_version IS NULL), created_at`, [tenantId, applicationId, from.id]);
  const line = lines[0];
  if (line && (line.technology_version_id || line.installed_version)) {
    await mg.query(
      `UPDATE application_technologies d SET technology_version_id = $4, installed_version = $5, updated_at = now()
        WHERE d.tenant_id = $1 AND d.application_id = $2 AND d.technology_id = $3 AND d.technology_version_id IS NULL AND d.installed_version IS NULL
          AND NOT EXISTS (SELECT 1 FROM asset_technologies l WHERE l.tenant_id = $1 AND l.technology_id = $3 AND (l.technology_version_id IS NOT NULL OR l.installed_version IS NOT NULL))`,
      [tenantId, applicationId, into.id, plan.versions.find(({ from: row }) => row.id === line.technology_version_id)?.id ?? null, line.installed_version]);
  }

  // ---- The vulnerabilities. A row goes as it is, detection date and numbers judged included: nothing is found again as
  // new, and the matching goes on reopening a decision for a number it was not taken on.
  const replaced = plan.findings.filter(({ outcome }) => outcome === 'replaces');
  if (replaced.length > 0) await mg.query(`DELETE FROM technology_vulnerabilities WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, replaced.map(({ into: row }) => row!.id)]);
  const carried = plan.findings.filter(({ outcome }) => outcome === 'moves' || outcome === 'replaces');
  if (carried.length > 0) {
    await mg.query(
      `UPDATE technology_vulnerabilities v SET technology_id = $2, technology_version_id = w.version, note = w.note
         FROM unnest($3::uuid[], $4::uuid[], $5::text[]) AS w(id, version, note) WHERE v.tenant_id = $1 AND v.id = w.id`,
      [tenantId, into.id, carried.map(({ from: row }) => row.id), carried.map(({ version }) => version), carried.map(({ note }) => note)]);
  }
  const noted = plan.findings.filter(({ outcome }) => outcome === 'notes');
  if (noted.length > 0) {
    await mg.query(`UPDATE technology_vulnerabilities v SET note = w.note FROM unnest($2::uuid[], $3::text[]) AS w(id, note) WHERE v.tenant_id = $1 AND v.id = w.id`,
      [tenantId, noted.map(({ into: row }) => row!.id), noted.map(({ note }) => note)]);
  }
  // What the matching found alone is its own to say again; what a person decided or noted is in the history.
  await log(plan.findings.flatMap(({ from: row, into: other, version, outcome, note }): AuditEntry[] => {
    if (outcome === 'goes' || (row.state === 'to_review' && !row.note)) return [];
    const kept = outcome === 'notes' ? other! : row;
    return [{ table: 'technology_vulnerabilities', recordId: kept.id, action: other ? 'update' : 'create', before: other, after: { ...kept, technology_id: into.id, technology_version_id: version, note } }];
  }));

  // ---- What deals with the end of support of a version goes on naming it.
  await mg.query(
    `INSERT INTO end_of_support_actions (tenant_id, project_id, request_id, task_id, technology_version_id)
     SELECT $1::uuid, a.project_id, a.request_id, a.task_id, w.id FROM unnest($2::uuid[], $3::uuid[]) AS w(id, former)
       JOIN end_of_support_actions a ON a.tenant_id = $1 AND a.technology_version_id = w.former
     ON CONFLICT DO NOTHING`, [tenantId, plan.versions.map(({ id }) => id), plan.versions.map(({ from: row }) => row.id)]);
  return catalogued;
}

/** What only the record said, which the software keeps for the day it has one again. */
const RECORD_FIELDS = ['family', 'hosting_type', 'lifecycle', 'admin_zone', 'description', 'notes', 'support_notes', 'replaced_by_id',
  'cyber_criticality', 'recovery_wave', 'rto_minutes', 'rpo_minutes'] as const;

/** Whether the software takes the address of the record: one former address each, the first one stays. */
export const takesAddress = (into: Pick<SoftwareRow, 'former_reference'>): boolean => !into.former_reference;

/** The row of the record goes, everything it held being elsewhere. The software takes the published names and the entry of the catalog it lacks, and its address when it has none. */
export async function takeRecord(from: SoftwareRow, into: SoftwareRow, catalogued: boolean, ctx: MergeContext): Promise<void> {
  const { manager: mg, tenantId, userId, audit, source, cpeEvents } = ctx;
  const [state]: Array<{ catalog_state: unknown }> = await mg.query(`SELECT catalog_state FROM technologies WHERE tenant_id = $1${kindAnd(null, [from.kind])} AND id = $2`, [tenantId, from.id]);
  await mg.query(`DELETE FROM technologies WHERE tenant_id = $1${kindAnd(null, [from.kind])} AND id = $2`, [tenantId, from.id]);
  const reference = softwareReference(from.kind, from.item_number);
  await audit.log({ table: 'technologies', recordId: from.id, action: 'delete', before: { ...from, reference }, after: null, userId, ...source }, { manager: mg });

  const known = new Set((into.cpe_products ?? []).map((product) => product.toLowerCase()));
  const names = new Set((into.cve_names ?? []).map(cveNameIdentity));
  const values: Record<string, unknown> = {
    cpe_products: [...(into.cpe_products ?? []), ...(from.cpe_products ?? []).filter((product) => !known.has(product.toLowerCase()))],
    cve_names: [...(into.cve_names ?? []), ...(from.cve_names ?? []).filter((name) => !names.has(cveNameIdentity(name)))],
    editor: into.editor ?? from.editor,
    ...(catalogued && !into.catalog_key ? { catalog_key: from.catalog_key, catalog_state: JSON.stringify(state?.catalog_state ?? null) } : {}),
    // Its number too: `TEC-43` is read by its number (`readSoftware`).
    ...(takesAddress(into) ? { ...Object.fromEntries(RECORD_FIELDS.map((key) => [key, from[key] ?? into[key]])), item_number: from.item_number, former_reference: from.former_reference ?? reference } : {}),
  };
  const columns = Object.keys(values);
  const json = ['cve_names', 'catalog_state'];
  await mg.query(
    `UPDATE technologies SET ${columns.map((column, i) => `${column} = $${i + 3}${json.includes(column) ? '::jsonb' : ''}`).join(', ')} WHERE tenant_id = $1${kindAnd(null, ['application'])} AND id = $2`,
    [tenantId, into.id, ...columns.map((key) => (key === 'cve_names' ? JSON.stringify(values[key]) : values[key]))]);
  const { catalog_state: _state, ...said } = values;
  const after = { ...into, ...said } as SoftwareRow;
  await audit.log({ table: 'technologies', recordId: into.id, action: 'update', before: into, after, userId, ...source }, { manager: mg });
  await cpeEvents?.emit({ manager: mg, tenantId, technologyId: into.id, products: addedCpeProducts(into.cpe_products, after.cpe_products) });
}
