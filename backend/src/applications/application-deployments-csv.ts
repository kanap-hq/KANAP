import type { CsvLanguage } from '../common/csv-sheet';
import { assetEnvironmentLabel } from '../assets/asset-environments';
import type { EntityManager } from 'typeorm';
import { importCell } from '../common/csv/csv-import-cells';
import { findCompany, type AudienceDirectory } from './application-audience-csv';
import { DEPLOYMENT_NAME_MAX } from '../app-instances/app-instances.service';
import { escapeCellName, indexUnescaped, splitUnescaped, unescapeCellName as unescapeName } from '../common/csv/csv-escaped-names';

/**
 * The Deployments column of the applications file (export and import). Each deployment is written
 * `environment[/name][:Company 1|Company 2]`, the deployments separated by `;`:
 * `prod:Armor SA; prod:Bretagne SAS; prod/Group; qa`. The environment is its code (prod, pre_prod,
 * qa, test, dev, sandbox); `/` brings the deployment's name, `:` its companies, separated by `|`. A
 * deployment without companies is shared: it serves every company of the application. A company is
 * read by its name (case aside) or its reference (COMP-4). In a name, `\` escapes the next character:
 * the export writes `\;`, `\:`, `\/`, `\|` and `\\` for those characters of a deployment's or a
 * company's name, so that any name imports back as it is.
 *
 * The import never deletes a deployment the cell leaves out. Each entry names a deployment of the
 * application by its environment, name and companies: when one has exactly those, nothing changes.
 * Otherwise an entry with companies gives them to the one deployment of that environment and name
 * that no other entry names; with none, it creates a deployment; with several such deployments, or
 * several entries for them, the row is refused as ambiguous. An entry without companies is a shared
 * deployment: it creates one, and never makes shared a deployment that names companies (the row is
 * refused, `APPLICATION_DEPLOYMENT_NOT_SHARED`). The writes go through `AppInstancesService`, after
 * the application and its companies are written.
 */

const ENVIRONMENTS = ['prod', 'pre_prod', 'qa', 'test', 'dev', 'sandbox'] as const;
const LIST_SEPARATOR = '; ';
const NAME_MARK = '/';
const COMPANIES_MARK = ':';
const COMPANY_SEPARATOR = '|';

/** A name as the cell writes it (`csv-escaped-names.ts`): `\` before each reserved character (`\ ; : / |`). */
const escapeName = (text: string) => escapeCellName(text, ';:/|');

/** A deployment as the file reads it: its environment, name and companies (ids). */
type StoredDeployment = { id: string; environment: string; name: string | null; companyIds: string[] };

/** What the load writes for a row: deployments created, and deployments whose companies change. */
export type DeploymentWrite =
  | { kind: 'create'; environment: string; name: string | null; companyIds: string[] }
  | { kind: 'update'; id: string; companyIds: string[] };

/** A value of the cell the import refuses, coded for the screen (`errors:<code>`). */
export type DeploymentCellError = { column: 'deployments'; code: string; message: string; params: Record<string, string> };

const nameKey = (name: string | null) => (name ?? '').trim().toLowerCase();
const setKey = (ids: readonly string[]) => [...ids].sort().join(',');
const rank = (environment: string) => {
  const at = (ENVIRONMENTS as readonly string[]).indexOf(environment);
  return at < 0 ? ENVIRONMENTS.length : at;
};

/** The Deployments cell of each application, for the export: production first, then by name and companies. */
export async function deploymentCellsOf(manager: EntityManager, tenantId: string, appIds: string[], readingLanguage?: CsvLanguage): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (appIds.length === 0) return out;
  const rows: Array<{ application_id: string; environment: string; name: string | null; companies: Array<{ name: string; item_number: number | null }> | null }> = await manager.query(
    `SELECT d.application_id::text AS application_id, d.environment, d.name,
            (SELECT jsonb_agg(jsonb_build_object('name', c.name, 'item_number', c.item_number) ORDER BY lower(c.name), c.id)
               FROM app_instance_companies l
               JOIN companies c ON c.tenant_id = l.tenant_id AND c.id = l.company_id
              WHERE l.tenant_id = d.tenant_id AND l.app_instance_id = d.id) AS companies
       FROM app_instances d
      WHERE d.tenant_id = $1 AND d.application_id = ANY($2::uuid[])`,
    [tenantId, appIds],
  );
  const byApp = new Map<string, string[]>();
  const entries = rows.map((row) => ({ ...row, text: deploymentEntry(row.environment, row.name, row.companies ?? [], readingLanguage) }));
  entries.sort((a, b) => rank(a.environment) - rank(b.environment) || a.text.localeCompare(b.text, undefined, { sensitivity: 'base' }));
  for (const entry of entries) byApp.set(entry.application_id, [...(byApp.get(entry.application_id) ?? []), entry.text]);
  for (const [appId, texts] of byApp) out.set(appId, texts.join(LIST_SEPARATOR));
  return out;
}

/** One deployment as the cell writes it: `environment[/name][:Company 1|Company 2]`, or its label in `readingLanguage`. */
export function deploymentEntry(environment: string, name: string | null, companies: Array<{ name: string; item_number: number | null }>, readingLanguage?: CsvLanguage): string {
  if (readingLanguage) {
    const label = assetEnvironmentLabel(environment, readingLanguage);
    const title = name?.trim() ? `${label} (${name.trim()})` : label;
    return companies.length ? `${title} · ${companies.map((company) => company.name).join(', ')}` : title;
  }
  const head = name?.trim() ? `${environment}${NAME_MARK}${escapeName(name.trim())}` : environment;
  return companies.length > 0 ? `${head}${COMPANIES_MARK}${companies.map((company) => escapeName(company.name)).join(COMPANY_SEPARATOR)}` : head;
}

/** The deployments of applications, with their companies, keyed by application. */
export async function loadStoredDeployments(manager: EntityManager, tenantId: string, appIds: string[]): Promise<Map<string, StoredDeployment[]>> {
  const out = new Map<string, StoredDeployment[]>(appIds.map((id) => [id, []]));
  if (appIds.length === 0) return out;
  const rows: Array<{ id: string; application_id: string; environment: string; name: string | null; company_ids: string[] | null }> = await manager.query(
    `SELECT d.id::text AS id, d.application_id::text AS application_id, d.environment, d.name,
            (SELECT array_agg(l.company_id::text) FROM app_instance_companies l
              WHERE l.tenant_id = d.tenant_id AND l.app_instance_id = d.id) AS company_ids
       FROM app_instances d
      WHERE d.tenant_id = $1 AND d.application_id = ANY($2::uuid[])
      ORDER BY d.created_at, d.id`,
    [tenantId, appIds],
  );
  for (const row of rows) {
    out.get(row.application_id)?.push({ id: row.id, environment: row.environment, name: row.name, companyIds: row.company_ids ?? [] });
  }
  return out;
}

type Entry = { text: string; environment: string; name: string | null; companyIds: string[] };

/**
 * One entry of the cell read back (`deploymentEntry` without a reading language): its environment as
 * written (lower case, `pre prod` read `pre_prod`), its name and its company tokens, unescaped. Null when
 * the text is not an entry. The environment is not checked against the catalog.
 */
export function parseDeploymentEntry(text: string): { environment: string; name: string | null; companies: string[] } | null {
  const at = indexUnescaped(text, COMPANIES_MARK);
  const head = at < 0 ? text : text.slice(0, at);
  const slash = indexUnescaped(head, NAME_MARK);
  const environment = (slash < 0 ? head : head.slice(0, slash)).trim().toLowerCase().replace(/[\s-]+/g, '_');
  const name = slash < 0 ? null : unescapeName(head.slice(slash + 1)).trim();
  const companies = at < 0 ? [] : splitUnescaped(text.slice(at + 1), COMPANY_SEPARATOR).map((token) => unescapeName(token).trim());
  if (!environment || name === '' || (at >= 0 && (companies.length === 0 || companies.some((token) => !token)))) return null;
  return { environment, name, companies };
}

const cellError = (code: string, message: string, params: Record<string, string>): DeploymentCellError =>
  ({ column: 'deployments', code, message, params });

/**
 * What a row's Deployments cell asks of the application (`stored`: its deployments, empty for a new
 * one; `companyIds`: its companies once the row is written): null for a blank cell, the errors of
 * the values it cannot read, else the writes (none when it changes nothing). `-` is refused by the
 * caller: the import deletes no deployment.
 */
export function deploymentRowPlan(
  raw: Record<string, string>,
  directory: AudienceDirectory,
  stored: readonly StoredDeployment[],
  companyIds: readonly string[],
): { writes: DeploymentWrite[] } | { errors: DeploymentCellError[] } | null {
  const cell = importCell(raw, 'deployments');
  if (cell.kind !== 'value') return null;
  const errors: DeploymentCellError[] = [];
  const ofApplication = new Set(companyIds);
  const entries: Entry[] = [];
  for (const text of splitUnescaped(cell.text, LIST_SEPARATOR.trim()).map((part) => part.trim()).filter(Boolean)) {
    const read = parseDeploymentEntry(text);
    if (!read) {
      errors.push(cellError('APPLICATION_DEPLOYMENTS_CELL_INVALID', `"${text}" is not a deployment. Write environment/name:Company 1|Company 2.`, { value: text }));
      continue;
    }
    const { environment, name, companies: tokens } = read;
    if (name && [...name].length > DEPLOYMENT_NAME_MAX) {
      errors.push(cellError('deployment_name_too_long', `A deployment's name holds at most ${DEPLOYMENT_NAME_MAX} characters.`, { max: String(DEPLOYMENT_NAME_MAX) }));
      continue;
    }
    if (!(ENVIRONMENTS as readonly string[]).includes(environment)) {
      errors.push(cellError('APPLICATION_DEPLOYMENT_ENVIRONMENT_INVALID', `Unknown environment "${environment}". Use prod, pre_prod, qa, test, dev or sandbox.`, { value: environment }));
      continue;
    }
    const ids: string[] = [];
    for (const token of tokens) {
      const company = findCompany(directory, token);
      if (!company) {
        errors.push(cellError('APPLICATION_DEPLOYMENT_COMPANY_NOT_FOUND', `No company named "${token}".`, { name: token }));
      } else if (!ofApplication.has(company.id)) {
        errors.push(cellError('APPLICATION_DEPLOYMENT_COMPANY_OUTSIDE', `"${company.name}" is not a company of the application. Add it in Companies first.`, { name: company.name }));
      } else if (!ids.includes(company.id)) ids.push(company.id);
    }
    const entry = { text, environment, name, companyIds: ids };
    if (entries.some((other) => sameKey(other, entry))) {
      errors.push(cellError('APPLICATION_DEPLOYMENTS_CELL_INVALID', `"${text}" is written twice.`, { value: text }));
      continue;
    }
    entries.push(entry);
  }
  if (errors.length > 0) return { errors };

  const exact = new Map<Entry, StoredDeployment>();
  for (const entry of entries) {
    const found = stored.find((deployment) => sameKey(deployment, entry));
    if (found) exact.set(entry, found);
  }
  const named = new Set([...exact.values()].map((deployment) => deployment.id));
  const writes: DeploymentWrite[] = [];
  for (const entry of entries) {
    if (exact.has(entry)) continue;
    const sameSlot = (other: { environment: string; name: string | null }) => other.environment === entry.environment && nameKey(other.name) === nameKey(entry.name);
    const candidates = stored.filter((deployment) => sameSlot(deployment) && !named.has(deployment.id));
    // An entry without companies is a shared deployment: it never takes the place of one that names companies.
    if (entry.companyIds.length === 0 && candidates.length > 0) {
      errors.push(cellError(
        'APPLICATION_DEPLOYMENT_NOT_SHARED',
        `"${entry.text}" names no company, and the deployment it would change serves named companies. Write its companies, or write that deployment too to add a shared one beside it.`,
        { value: entry.text },
      ));
      continue;
    }
    const rivals = entries.filter((other) => other !== entry && !exact.has(other) && sameSlot(other));
    if (candidates.length > 1 || (candidates.length === 1 && rivals.length > 0)) {
      errors.push(cellError(
        'APPLICATION_DEPLOYMENT_AMBIGUOUS',
        `"${entry.text}" could change several deployments. Write each deployment of the application with its companies, or give them names.`,
        { value: entry.text },
      ));
      continue;
    }
    if (candidates.length === 1) {
      const [target] = candidates;
      writes.push({ kind: 'update', id: target.id, companyIds: entry.companyIds });
    } else {
      writes.push({ kind: 'create', environment: entry.environment, name: entry.name, companyIds: entry.companyIds });
    }
  }
  return errors.length > 0 ? { errors } : { writes };
}

function sameKey(a: { environment: string; name: string | null; companyIds: readonly string[] }, b: { environment: string; name: string | null; companyIds: readonly string[] }): boolean {
  return a.environment === b.environment && nameKey(a.name) === nameKey(b.name) && setKey(a.companyIds) === setKey(b.companyIds);
}
