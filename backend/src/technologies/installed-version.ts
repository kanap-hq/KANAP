import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { packagedNumber } from './package-version';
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

/**
 * Whether the number is one of this version's: it starts with a build prefix of the version when it
 * has some (`15.0` for SQL Server 2019, `15.5` for SP5 of 15), else with its CPE version or the first
 * word of its label. The version of a package counts by its publisher's number (`package-version.ts`).
 */
export function installedVersionFits(installed: string, version: VersionPrefixes): boolean {
  const number = (packagedNumber(installed) ?? installed).trim().toLowerCase();
  const prefixes = version.build_prefixes?.length
    ? version.build_prefixes
    : [version.cpe_version ?? '', version.label.trim().split(/\s+/)[0]];
  return prefixes.some((prefix) => continues(number, prefix));
}

/**
 * The number a link keeps when its version becomes `versionId`: the stored one while it is a number
 * of that version, else none. A link whose version becomes unknown keeps none.
 */
export async function installedVersionKept(
  mg: EntityManager,
  tenantId: string,
  installed: string | null,
  versionId: string | null,
): Promise<string | null> {
  if (!installed || !versionId) return null;
  const [version]: VersionPrefixes[] = await mg.query(
    `SELECT label, cpe_version, build_prefixes FROM technology_versions WHERE tenant_id = $1 AND id = $2`,
    [tenantId, versionId],
  );
  return version && installedVersionFits(installed, version) ? installed : null;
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
