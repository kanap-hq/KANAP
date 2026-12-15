import { deploymentEntry, parseDeploymentEntry } from '../applications/application-deployments-csv';
import { escapeCellName, splitUnescaped, unescapeCellName } from '../common/csv/csv-escaped-names';
import { parseReferenceNumber } from '../common/parse-item-number';
import { ENVIRONMENTS, type EnvironmentValue } from '../interfaces/services/interfaces-base.service';

/**
 * How a cell of the interface file names a record of the workspace. An interface is `INT-n` (or its
 * business code, by hand), an application `APP-n` (or its exact name), a company `COMP-n` (or its name),
 * a connection `CONN-n` only. A deployment is its application's `APP-n`, a space, then the notation of
 * the applications file (`environment[/name][:Company 1|Company 2]`): `APP-9 prod/East:Armor SA|Brittany`.
 * A list cell separates its values with `|`. Reading a cell only reads its text: the import resolves it.
 */

const PREFIXES = { interface: 'INT', application: 'APP', company: 'COMP', connection: 'CONN' } as const;
export type InterfaceFileRecordKind = keyof typeof PREFIXES;

/** A designation read back: a business reference by its number, or a text (a name, a business code). */
export type InterfaceFileDesignation = { number: number } | { text: string };

const LIST_SEPARATOR = '|';

/** A reference cell read back; null when blank, or for a connection anything else than `CONN-n`. */
export function readDesignation(kind: InterfaceFileRecordKind, cell: string | null | undefined): InterfaceFileDesignation | null {
  const text = String(cell ?? '').trim();
  if (!text) return null;
  const number = parseReferenceNumber(text, PREFIXES[kind], { prefixRequired: true });
  if (number !== null) return { number };
  return kind === 'connection' ? null : { text };
}

/** The values of a list cell (`APP-7|APP-8`): references, or names with `\|` and `\\` escaped. */
export function writeDesignationList(values: readonly string[]): string {
  return values.map((value) => escapeCellName(value, LIST_SEPARATOR)).join(LIST_SEPARATOR);
}

/** A list cell read back, value by value; null for a blank value or one the kind cannot read. */
export function readDesignationList(kind: InterfaceFileRecordKind, cell: string | null | undefined): Array<InterfaceFileDesignation | null> {
  const text = String(cell ?? '').trim();
  if (!text) return [];
  return splitUnescaped(text, LIST_SEPARATOR).map((value) => readDesignation(kind, unescapeCellName(value)));
}

/** A company of a deployment as the file writes it: its name, or its `COMP-n` when another company of the workspace has that name or the name reads as a reference. */
export type DeploymentCompanyCell = { name: string; item_number: number; homonym: boolean };

/** A deployment as the file writes it (`APP-4 prod`, `APP-9 prod/East:Armor SA|COMP-12`). */
export function writeDeploymentDesignation(
  applicationReference: string, environment: string, name: string | null, companies: readonly DeploymentCompanyCell[],
): string {
  const named = companies.map((company) => ({
    item_number: company.item_number,
    name: company.homonym || parseReferenceNumber(company.name, PREFIXES.company, { prefixRequired: true }) !== null
      ? `${PREFIXES.company}-${company.item_number}` : company.name,
  }));
  return `${applicationReference} ${deploymentEntry(environment, name, named)}`;
}

export type DeploymentDesignationRead = {
  application: number;
  environment: EnvironmentValue;
  name: string | null;
  companies: InterfaceFileDesignation[];
};

/** A deployment cell read back; null when it is not `APP-n` and a known environment, then the notation. */
export function readDeploymentDesignation(cell: string | null | undefined): DeploymentDesignationRead | null {
  const match = /^(\S+)\s+([\s\S]+)$/.exec(String(cell ?? '').trim());
  const application = match ? parseReferenceNumber(match[1], PREFIXES.application, { prefixRequired: true }) : null;
  const entry = match && application !== null ? parseDeploymentEntry(match[2]) : null;
  const environment = ENVIRONMENTS.find((code) => code === entry?.environment);
  if (application === null || !entry || !environment) return null;
  return { application, environment, name: entry.name, companies: entry.companies.map((token) => readDesignation('company', token)!) };
}
