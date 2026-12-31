/**
 * How VMware numbers ESXi and vCenter Server from 7.0 on. An update has a number and a letter (`8.0 U3f`), and
 * 8.0.3 is any 8.0 Update 3. ESXi is known by its build too: `8.0.3-24784735`, where CVE.org writes
 * `ESXi80U3f-24784735` and, for 9.x, `ESXi-9.0.2.0100-25595025`. Two update branches of one release receive
 * the same fix, each at its own level. Pure, like `sql-server-updates.ts`.
 */
import type { ParsedAffectedVersion } from './cve-record';
import type { WrittenBlock, WrittenVersion } from './cve-written-bounds';
import type { MatchCriterion } from './vulnerability-rules';

/** The products whose updates VMware numbers this way, as the NVD names them. */
export const VMWARE_UPDATE_PRODUCTS: ReadonlySet<string> = new Set(['o:vmware:esxi', 'o:vmware:vsphere_esxi', 'a:vmware:vcenter_server']);

/**
 * `VMware ESXi, 8.0.3, 24022510`, `8.0.3 build-24022510` and 8.0.3 beside its build as one number, `8.0.3-24022510`.
 * The build tells the fourth number of 9.x. Before 7.0 no published fix is read by its build: it is left out.
 */
export function withEsxiBuild(number: string, build: string | null = null): string {
  const read = /^(?:vmware[\s,]+)?(?:esxi[\s,]+)?((?:[7-9]|\d\d)\.\d+\.\d+)(?:\.\d{1,4})?(?:[\s.,(-]+(?:build[\s-]*)?(\d{7,9})\)?)?$/i.exec(number.trim());
  return read && (read[2] ?? build) ? `${read[1]}-${read[2] ?? build}` : number;
}

/** `ESXi80U3f-24784735` and `ESXi-9.0.2.0100-25595025` as numbers that compare; `named` keeps the level a person writes. */
export function esxiEnd(version: WrittenVersion, others: readonly ParsedAffectedVersion[]): WrittenVersion {
  const read = /^esxi(?:(\d)(\d)(?:u(\d+))?([a-z]*)|-(\d+(?:\.\d+){2,3}))-(\d{7,9})$/i.exec(version.lessThan ?? '');
  if (!read) return version;
  const [, major, minor, update = '0', letters, number, build] = read;
  // `0` up to `ESXi80U2sb` beside `7.0` up to `ESXi70U3p` (CVE-2024-22252): each end speaks of its own release.
  const release = number?.split('.').slice(0, 2).join('.') ?? `${major}.${minor}`;
  const alone = !others.some((other) => /[1-9]/.test(other.version ?? ''));
  return { ...version, version: version.version === '0' && !alone ? release : version.version, versionType: 'custom', lessThan: `${number ?? `${major}.${minor}.${update}`}-${build}`, ...(number ? {} : { named: `${release} U${update}${letters}` }) };
}

/** `9.1.x.x` names the release 9.1. */
export const vmwareStart = (version: WrittenVersion): WrittenVersion => (
  /^\d+\.\d+(?:\.x){2,}$/i.test(version.version ?? '') ? { ...version, version: version.version!.replace(/(?:\.x)+$/i, '') } : version);

type Level = { release: string; update: number; /** The numbers it is written with, null for `8.0 U3f`. */ numbers: number | null; build: number | null };

/** The release and the update a version says: 8.0 and 3 for `8.0.3`, `8.0.3-24784735` and `8.0 U3f`. Null before 7.0, where 6.7 Update 3 is still 6.7.0, and for `8.0` alone. */
function updateOf(text: string | null): Level | null {
  const read = /^v?((\d+)\.\d+)(?:\.(\d+)(\.\d+)?(?:-(\d{7,9}))?|[\s_-]*u(?:pdate)?[\s_]*(\d+)[a-z]*)$/i.exec(text?.trim() ?? '');
  if (!read || Number(read[2]) < 7) return null;
  return { release: read[1], update: Number(read[3] ?? read[6]), numbers: read[3] ? (read[4] ? 4 : 3) : null, build: read[5] ? Number(read[5]) : null };
}

/**
 * A block of ESXi or vCenter Server as it speaks to one version, null when nothing changes. The version whose
 * update has a fix of its own is compared with that one alone: 8.0 U2 is fixed in U2e, whatever the number of
 * the fix in U3. The others of its release are before the fix or after it by their update. A fix whose build is
 * later than that of the host proves nothing, even in an earlier update: to confirm.
 */
export function vmwareLines(version: string, block: WrittenBlock): { version: string; block: WrittenBlock } | null {
  const esxi = /\besxi?\b/.test(block.product_key);
  const own = esxi || /\bvcenter\b/.test(block.product_key) ? updateOf(version) : null;
  if (!own) return null;
  const endOf = (item: WrittenVersion) => {
    const end = item.status === 'affected' && !item.unread && item.changes.length === 0 ? updateOf(item.lessThan) : null;
    return end?.release === own.release ? end : null;
  };
  const ends = block.versions.flatMap((item) => endOf(item) ?? []);
  if (ends.length === 0) return null;
  const itsOwn = ends.some(({ update }) => update === own.update);
  const versions = block.versions.flatMap((item): WrittenVersion[] => {
    const end = endOf(item);
    if (!end) return [item];
    if (itsOwn && end.update !== own.update) return [];
    if (end.build == null) return [item];
    if (end.update < own.update && own.build != null && own.build < end.build) return [{ ...item, unread: true }];
    // Compared by what the version says: its level, its four numbers, else its build.
    // A fix of security alone (`U2sb`) has no place among the letters; U3 comes after it all the same.
    if (own.numbers == null) return [item.named ? { ...item, lessThan: end.update < own.update ? item.named.replace(/[a-z]{2,}$/i, '') : item.named } : item];
    // Another update is told by the numbers; the fourth one of 9.x (`9.0.2.0200-25953133`) is kept, as VMware names the fix.
    if (own.numbers === 3 && end.numbers === 4 && end.update !== own.update) return [item];
    const number = item.lessThan!.split('-')[0];
    return [{ ...item, lessThan: own.numbers === 4 && own.build == null ? number : `${own.release}.${end.update}-${end.build}` }];
  });
  const said = own.build != null && esxi ? `${own.release}.${own.update}-${own.build}`
    // The letter of 8.0.3 is not known: it matters only when Update 3 has a fix.
    : !esxi && own.numbers != null && !itsOwn && ends.every(({ numbers }) => numbers == null) ? `${own.release} U${own.update}` : version;
  // It names the release of the version: what it leaves out is out, whatever its default.
  return { version: said, block: { ...block, versions, namedOnly: null } };
}

/**
 * What a criterion of the NVD says of a version, beside its numbers. `other`: it names a later update (`8.0:update_2`
 * for 8.0 U1e). `past`: it names an earlier one, or ends at the fourth number of 9.x (`9.0.2.0100`), which 9.0.2
 * and its build do not tell: another source decides. Null when the numbers do (`numberOfUpdate` for 8.0.3).
 */
export function updateNamed(version: string, criterion: Pick<MatchCriterion, 'version_exact' | 'version_end'>, update: string): 'other' | 'past' | null {
  const own = updateOf(version);
  const end = own?.numbers === 3 ? updateOf(criterion.version_end) : null;
  if (end) return end.numbers === 4 && end.release === own!.release && end.update === own!.update ? 'past' : null;
  const named = /^(?:update_?(\d+)[a-z]?|[a-z])$/.exec(update);
  if (!own || own.numbers != null || !named || criterion.version_exact?.replace(/^(\d+\.\d+)\.0$/, '$1') !== own.release) return null;
  const order = Number(named[1] ?? 0) - own.update;
  return order === 0 ? null : order > 0 ? 'other' : 'past';
}

/**
 * Whether `number` is a level of what `installed` says without its last part: `8.0 U3k` for 8.0, for 8.0.3 and for
 * an earlier update, `8.0.3-24784735` for 8.0.3.
 */
export function reachesUpdate(number: string, installed: string): boolean {
  const [level, own] = [updateOf(number), updateOf(installed)];
  if (!level) return false;
  if (!own) return level.numbers == null && level.release === installed.trim();
  if (own.numbers == null || own.build != null || level.release !== own.release) return false;
  return level.numbers == null ? level.update >= own.update : level.build != null && level.update === own.update && level.numbers === own.numbers;
}
