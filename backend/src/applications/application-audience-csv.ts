import type { EntityManager } from 'typeorm';
import { escapeCellName, splitUnescaped, unescapeCellName } from '../common/csv/csv-escaped-names';
import { importCell } from '../common/csv/csv-import-cells';
import type { ApplicationAudienceInput } from './services/applications-owners.service';

/**
 * The Companies and Departments columns of the applications file (export and import): the names
 * of an application's companies and of its chosen departments, separated by `;`. A department is
 * written "Department · Company" when the application has more than one company, so that the file
 * names it alone. The whole group is written by a reserved word, the same at the export and the
 * import, in every language: `__ALL__` (as `__CLEAR__` is the older files' `-`). In a name, `\`
 * escapes the next character (`csv-escaped-names.ts`, as the Deployments column): the export writes
 * `\;` and `\\` for those characters of a company's or a department's name, so that any name imports
 * back as it is.
 *
 * The import reads a company by its name (case aside) or its reference (COMP-4), a department by
 * its reference (DEPT-2), "Department · Company", or its name alone when one department of the
 * application's companies carries it. A blank cell keeps what is stored (a new application is used
 * by the whole group); `-` empties the departments and is refused on the companies, an application
 * being used by one company at least; new companies without a Departments cell keep the departments
 * of the companies kept, as the screen does. What the file names is then checked by the writer of
 * the audience (`ApplicationsOwnersService.checkCompaniesAndDepartments`): an unknown, disabled or misplaced
 * value is refused for its row, as every other error of the import.
 */

export const APPLICATION_ALL_COMPANIES_CELL = '__ALL__';
const LIST_SEPARATOR = '; ';
const DEPARTMENT_OF = ' · ';
/** A name as the cell writes it: `\` before `;` and `\`. */
const escapeName = (text: string) => escapeCellName(text, ';');

/** An application's audience as the file writes it. */
export type ApplicationAudienceNames = {
  all_companies: boolean;
  companies: string[];
  departments: Array<{ name: string; company: string }>;
};

/** The audiences of applications by name, for the export (companies sorted, departments by company then name). */
export async function audienceNamesOf(manager: EntityManager, tenantId: string, appIds: string[]): Promise<Map<string, ApplicationAudienceNames>> {
  const out = new Map<string, ApplicationAudienceNames>();
  if (appIds.length === 0) return out;
  const flags: Array<{ id: string; all_companies: boolean }> = await manager.query(
    `SELECT id::text AS id, all_companies FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [tenantId, appIds],
  );
  for (const row of flags) out.set(row.id, { all_companies: row.all_companies === true, companies: [], departments: [] });
  const companies: Array<{ application_id: string; name: string }> = await manager.query(
    `SELECT ac.application_id::text AS application_id, c.name
       FROM application_companies ac
       JOIN companies c ON c.id = ac.company_id AND c.tenant_id = ac.tenant_id
      WHERE ac.tenant_id = $1 AND ac.application_id = ANY($2::uuid[])
      ORDER BY lower(c.name), c.name`,
    [tenantId, appIds],
  );
  for (const row of companies) out.get(row.application_id)?.companies.push(row.name);
  const departments: Array<{ application_id: string; name: string; company: string }> = await manager.query(
    `SELECT ad.application_id::text AS application_id, d.name, c.name AS company
       FROM application_departments ad
       JOIN departments d ON d.id = ad.department_id AND d.tenant_id = ad.tenant_id
       JOIN companies c ON c.id = d.company_id AND c.tenant_id = d.tenant_id
      WHERE ad.tenant_id = $1 AND ad.application_id = ANY($2::uuid[])
      ORDER BY lower(c.name), c.name, lower(d.name), d.name`,
    [tenantId, appIds],
  );
  for (const row of departments) out.get(row.application_id)?.departments.push({ name: row.name, company: row.company });
  return out;
}

/** The Companies cell: the names, or the reserved word of the whole group. */
export function companiesCell(audience: ApplicationAudienceNames | undefined): string {
  if (!audience) return '';
  return audience.all_companies ? APPLICATION_ALL_COMPANIES_CELL : audience.companies.map(escapeName).join(LIST_SEPARATOR);
}

/** The Departments cell: each name, with its company when the application has more than one. */
export function departmentsCell(audience: ApplicationAudienceNames | undefined): string {
  if (!audience) return '';
  const withCompany = audience.companies.length > 1;
  return audience.departments
    .map((row) => (withCompany ? `${escapeName(row.name)}${DEPARTMENT_OF}${escapeName(row.company)}` : escapeName(row.name)))
    .join(LIST_SEPARATOR);
}

type DirectoryCompany = { id: string; name: string; item_number: number | null };
type DirectoryDepartment = { id: string; name: string; company_id: string; item_number: number | null };

/** The tenant's companies and departments, as the import names them. */
export type AudienceDirectory = { companies: DirectoryCompany[]; departments: DirectoryDepartment[] };

export async function loadAudienceDirectory(manager: EntityManager, tenantId: string): Promise<AudienceDirectory> {
  const companies: DirectoryCompany[] = await manager.query(
    `SELECT id::text AS id, name, item_number FROM companies WHERE tenant_id = $1`,
    [tenantId],
  );
  const departments: DirectoryDepartment[] = await manager.query(
    `SELECT id::text AS id, name, company_id::text AS company_id, item_number FROM departments WHERE tenant_id = $1`,
    [tenantId],
  );
  return { companies, departments };
}

/** What an application holds: the whole group flag, its companies and its chosen departments (with their company). */
export type StoredAudience = { all_companies: boolean; companyIds: string[]; departments: Array<{ id: string; company_id: string }> };

export async function loadStoredAudiences(manager: EntityManager, tenantId: string, apps: Array<{ id: string; all_companies?: boolean }>): Promise<Map<string, StoredAudience>> {
  const out = new Map<string, StoredAudience>(apps.map((app) => [String(app.id), { all_companies: app.all_companies === true, companyIds: [], departments: [] }]));
  const ids = [...out.keys()];
  if (ids.length === 0) return out;
  const companies: Array<{ application_id: string; company_id: string }> = await manager.query(
    `SELECT application_id::text AS application_id, company_id::text AS company_id
       FROM application_companies WHERE tenant_id = $1 AND application_id = ANY($2::uuid[])`,
    [tenantId, ids],
  );
  for (const row of companies) out.get(row.application_id)?.companyIds.push(row.company_id);
  const departments: Array<{ application_id: string; id: string; company_id: string }> = await manager.query(
    `SELECT ad.application_id::text AS application_id, d.id::text AS id, d.company_id::text AS company_id
       FROM application_departments ad
       JOIN departments d ON d.id = ad.department_id AND d.tenant_id = ad.tenant_id
      WHERE ad.tenant_id = $1 AND ad.application_id = ANY($2::uuid[])`,
    [tenantId, ids],
  );
  for (const row of departments) out.get(row.application_id)?.departments.push({ id: row.id, company_id: row.company_id });
  return out;
}

/** A value of a cell the import cannot name, coded as the writer's refusals. */
export type AudienceCellError = { column: 'companies' | 'departments'; code: string; message: string; params: Record<string, string> };

/** What a row asks: the writer's body, whether it changes what the application holds (a new one: the whole group), and how many stored values it removes. */
export type AudienceRowInput = { body: ApplicationAudienceInput; changed: boolean; removed: number };

const key = (text: string) => text.trim().toLowerCase();
const refNumber = (text: string, prefix: string) => {
  const match = text.trim().match(new RegExp(`^${prefix}-?0*(\\d{1,9})$`, 'i'));
  return match ? Number(match[1]) : null;
};
/** The values of a cell, cut at the `;` no `\` escapes, the escapes kept (a department's ` · ` is read before they go). */
const tokens = (text: string) => splitUnescaped(text, ';').map((part) => part.trim()).filter(Boolean);
const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join(',') === [...b].sort().join(',');

/** A company of a cell: by its reference (COMP-4), else by its name, case aside. */
export function findCompany(directory: AudienceDirectory, token: string): DirectoryCompany | null {
  const number = refNumber(token, 'COMP');
  if (number !== null) {
    const byRef = directory.companies.find((company) => Number(company.item_number) === number);
    if (byRef) return byRef;
  }
  return directory.companies.find((company) => key(company.name) === key(token)) ?? null;
}

/**
 * The audience a row's Companies and Departments cells give the application (`stored`, null for a
 * new one): null when both cells are blank (or absent), the values it cannot name otherwise.
 */
export function audienceRowInput(
  raw: Record<string, string>,
  directory: AudienceDirectory,
  stored: StoredAudience | null,
): AudienceRowInput | { errors: AudienceCellError[] } | null {
  const companiesCellRead = importCell(raw, 'companies');
  const departmentsCellRead = importCell(raw, 'departments');
  if (companiesCellRead.kind === 'blank' && departmentsCellRead.kind === 'blank') return null;
  const held: StoredAudience = stored ?? { all_companies: true, companyIds: [], departments: [] };
  const errors: AudienceCellError[] = [];

  let allCompanies = held.all_companies;
  let companyIds = held.companyIds;
  // On a new application, `-` reads as a blank cell, as in the other columns.
  if (companiesCellRead.kind === 'clear' && stored) {
    errors.push({
      column: 'companies',
      code: 'APPLICATION_COMPANY_REQUIRED',
      message: `The companies cannot be emptied. Name a company, or write ${APPLICATION_ALL_COMPANIES_CELL} for the whole group.`,
      params: {},
    });
  } else if (companiesCellRead.kind === 'value') {
    const named = tokens(companiesCellRead.text).map((token) => unescapeCellName(token).trim());
    allCompanies = named.some((token) => token.toUpperCase() === APPLICATION_ALL_COMPANIES_CELL);
    companyIds = [];
    for (const token of named) {
      if (token.toUpperCase() === APPLICATION_ALL_COMPANIES_CELL) continue;
      const company = findCompany(directory, token);
      if (!company) errors.push({ column: 'companies', code: 'APPLICATION_COMPANY_NOT_FOUND', message: `No company named "${token}".`, params: { name: token } });
      else if (!companyIds.includes(company.id)) companyIds.push(company.id);
    }
    if (allCompanies) companyIds = [];
  }
  // The companies the departments are read in: every one for the whole group.
  const chosen = new Set(allCompanies ? directory.companies.map((company) => company.id) : companyIds);

  let departmentIds: string[];
  if (departmentsCellRead.kind === 'clear') {
    departmentIds = [];
  } else if (departmentsCellRead.kind === 'blank') {
    // The departments of the companies kept stay, those of the companies removed go with them.
    departmentIds = held.departments.filter((row) => chosen.has(row.company_id)).map((row) => row.id);
  } else {
    departmentIds = [];
    for (const token of tokens(departmentsCellRead.text)) {
      const found = findDepartment(directory, token, chosen);
      if ('error' in found) errors.push(found.error);
      else if (!departmentIds.includes(found.id)) departmentIds.push(found.id);
    }
  }
  if (errors.length > 0) return { errors };

  const heldDepartments = held.departments.map((row) => row.id);
  const changed = allCompanies !== held.all_companies
    || (!allCompanies && !sameSet(companyIds, held.companyIds))
    || !sameSet(departmentIds, heldDepartments);
  const removed = (allCompanies ? 0 : held.companyIds.filter((id) => !companyIds.includes(id)).length)
    + heldDepartments.filter((id) => !departmentIds.includes(id)).length;
  return { body: { all_companies: allCompanies, company_ids: companyIds, department_ids: departmentIds }, changed, removed: stored ? removed : 0 };
}

/**
 * A department of a cell: by its reference, by "Department · Company", or by its name alone, among
 * the application's companies first (a name found only in another company is given to the writer,
 * which refuses it outside the companies).
 */
function findDepartment(directory: AudienceDirectory, token: string, chosen: Set<string>): { id: string } | { error: AudienceCellError } {
  const notFound = (name: string): { error: AudienceCellError } => ({
    error: { column: 'departments', code: 'APPLICATION_DEPARTMENT_NOT_FOUND', message: `No department named "${name}".`, params: { name } },
  });
  const number = refNumber(token, 'DEPT');
  if (number !== null) {
    const byRef = directory.departments.find((department) => Number(department.item_number) === number);
    if (byRef) return { id: byRef.id };
  }
  const at = token.lastIndexOf('·');
  if (at > 0) {
    const name = unescapeCellName(token.slice(0, at)).trim();
    const companyToken = unescapeCellName(token.slice(at + 1)).trim();
    const company = findCompany(directory, companyToken);
    if (!company) {
      return { error: { column: 'departments', code: 'APPLICATION_COMPANY_NOT_FOUND', message: `No company named "${companyToken}".`, params: { name: companyToken } } };
    }
    const found = directory.departments.find((department) => department.company_id === company.id && key(department.name) === key(name));
    return found ? { id: found.id } : notFound(`${name}${DEPARTMENT_OF}${companyToken}`);
  }
  const plain = unescapeCellName(token).trim();
  const named = directory.departments.filter((department) => key(department.name) === key(plain));
  const inChosen = named.filter((department) => chosen.has(department.company_id));
  const candidates = inChosen.length > 0 ? inChosen : named;
  if (candidates.length === 1) return { id: candidates[0].id };
  if (candidates.length === 0) return notFound(plain);
  return {
    error: {
      column: 'departments',
      code: 'APPLICATION_DEPARTMENT_AMBIGUOUS',
      message: `Several departments are named "${plain}": write "${token}${DEPARTMENT_OF}Company", or its reference (DEPT-n).`,
      params: { name: plain },
    },
  };
}
