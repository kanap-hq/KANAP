import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { packagedNumber } from './package-version';
import { withoutEpoch } from '../vulnerabilities/vulnerability-rules';
import { optionalText, UUID_RE } from './technology-rows';

/**
 * The exact number of a link (`installed_version` of `asset_technologies` and
 * `application_technologies`): the version of the link is a branch (`13.2`), the number says what is
 * installed (`13.2.9`), the level a fix is decided at. One rule for every writer: the screens, the
 * files, Kad and an inventory.
 */
export const INSTALLED_VERSION_MAX = 100;

/** The number a body or a cell gives: null when blank, 400 when too long. */
export function installedVersionOf(value: unknown): string | null {
  const text = optionalText(value, 'Exact version', INSTALLED_VERSION_MAX);
  return text ? text.replace(/\s+/g, ' ') : null;
}

/** The exact number of a server's operating system, on a server that has none: nothing to number. */
export function installedVersionNeedsSystem(): BadRequestException {
  return new BadRequestException('The exact version of the operating system needs an operating system.');
}

export type VersionPrefixes = { label: string; cpe_version: string | null; build_prefixes: string[] | null };

/** `number` is `prefix`, or goes on from it at a boundary: `13.2.9` from `13.2`, never `13.20`. */
function continues(number: string, prefix: string): boolean {
  const start = prefix.trim().toLowerCase();
  return start !== '' && number.startsWith(start) && !/^[0-9]/.test(number.slice(start.length));
}

/** Java up to 8 also gives its number as `1.8.0_402` (`1.8.0.402.b06` in a package): `8.0_402`, its release first. */
export const javaReleaseFirst = (number: string): string => number.replace(/^1\.([5-8])\.0(?=[._]\d{2})/, '$1.0');

/**
 * Whether the number is one of this version's: it starts with a build prefix of the version when it
 * has some (`15.0` for SQL Server 2019, `15.5` for SP5 of 15), else with its CPE version or the first
 * word of its label. The version of a package counts by its publisher's number (`package-version.ts`).
 */
export function installedVersionFits(installed: string, version: VersionPrefixes): boolean {
  const number = (packagedNumber(installed) ?? withoutEpoch(installed)).trim().toLowerCase();
  const prefixes = version.build_prefixes?.length
    ? version.build_prefixes
    : [version.cpe_version ?? '', version.label.trim().split(/\s+/)[0]];
  return prefixes.some((prefix) => continues(number, prefix) || continues(javaReleaseFirst(number), prefix));
}

/**
 * Whether the number reads as one of another version: `17.2` on version 16, a build of Windows Server
 * 2022 on 2019. Said when it is written, never refused. Both are compared part by part, as far as the
 * shorter goes. Nothing is said when they do not compare: a version named by a year or a word whose
 * builds are not known (`2019`, `R81.20`), a number written without dots (`7300-02`). A service pack is
 * told by its build prefixes alone (`15.6` is not of `15 SP5`), and a Windows build by those of its version.
 * The screens' version picker holds a copy (`installedVersionFit.ts`): change both, one spec runs the two.
 */
export function ofAnotherVersion(installed: string, version: VersionPrefixes): boolean {
  const number = /^(?:\d+:|v)?(\d{1,3}(?:\.\d+)*)(?!\d)/i.exec(installed.trim())?.[1].split('.').map(Number);
  const [name, pack = ''] = version.label.trim().split(/\s+/);
  const builds = version.build_prefixes ?? [];
  const starts = [...builds, ...(builds.length && /^SP\d/i.test(pack) ? [] : [version.cpe_version ?? '', name])]
    .filter((start) => /^\d{1,3}(\.\d+)*$/.test(start))
    .map((start) => start.split('.').map(Number));
  // A build of Windows without its release (`20348.6019`): the third number of the version's own builds.
  const build = /^(\d{5})\.\d+$/.exec(installed.trim())?.[1];
  const known = starts.filter((start) => start.length === 3 && start[2] >= 10000);
  if (build && known.length > 0) return !known.some((start) => start[2] === Number(build));
  if (!number || starts.length === 0) return false;
  // The version itself, as it is named: `26ai`, whose builds are 23.
  const label = version.label.trim();
  if (installed.trim().toLowerCase().startsWith(label.toLowerCase()) && !/^\d/.test(installed.trim().slice(label.length))) return false;
  if (builds.length === 0 && number[0] === 10 && number[2] >= 10000) return false;
  // Java 8 also gives its number as 1.8.0.
  const readings = number[0] === 1 && number.length > 1 ? [number, number.slice(1)] : [number];
  return !starts.some((start) => readings.some((parts) => start.every((part, index) => index >= parts.length || part === parts[index])));
}

/**
 * Whether a link keeps its number when it takes `version`: from another version, when the number is one
 * of the new one; from "version unknown", unless it is one of another version.
 */
export function installedVersionFollows(installed: string, fromUnknown: boolean, version: VersionPrefixes): boolean {
  return installedVersionFits(installed, version) || (fromUnknown && !ofAnotherVersion(installed, version));
}

/**
 * The number a link keeps when its version becomes `versionId` (`installedVersionFollows`). A link whose
 * version becomes unknown keeps none.
 */
export async function installedVersionKept(
  mg: EntityManager,
  tenantId: string,
  installed: string | null,
  versionId: string | null,
  fromUnknown: boolean,
): Promise<string | null> {
  if (!installed || !versionId) return null;
  const [version]: VersionPrefixes[] = await mg.query(
    `SELECT label, cpe_version, build_prefixes FROM technology_versions WHERE tenant_id = $1 AND id = $2`,
    [tenantId, versionId],
  );
  return version && installedVersionFollows(installed, fromUnknown, version) ? installed : null;
}

/**
 * The labels the history entry of a link carries, before and after, when its version changes (null: an
 * unknown version); nothing when it stays. The record history names both versions from them.
 */
export async function versionChangeLabels(
  mg: Pick<EntityManager, 'query'>,
  tenantId: string,
  before: string | null,
  after: string | null,
): Promise<Array<{ version_label?: string | null }>> {
  if (before === after) return [{}, {}];
  const rows: Array<{ id: string; label: string }> = await mg.query(
    `SELECT id, label FROM technology_versions WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [tenantId, [before, after].filter((id) => id !== null)],
  );
  return [before, after].map((id) => ({ version_label: rows.find((row) => row.id === id)?.label ?? null }));
}

/** The exact number of each asset's operating system, in one query; an asset without one is absent. */
export async function operatingSystemNumbersOf(
  mg: Pick<EntityManager, 'query'>,
  tenantId: string,
  assetIds: readonly string[],
): Promise<Map<string, string>> {
  const ids = Array.from(new Set(assetIds.filter((id) => UUID_RE.test(id))));
  if (ids.length === 0) return new Map();
  const rows: Array<{ asset_id: string; installed_version: string }> = await mg.query(
    `SELECT asset_id, installed_version FROM asset_technologies
      WHERE tenant_id = $1 AND is_operating_system AND installed_version IS NOT NULL AND asset_id = ANY($2::uuid[])`,
    [tenantId, ids],
  );
  return new Map(rows.map((row) => [row.asset_id, row.installed_version]));
}
