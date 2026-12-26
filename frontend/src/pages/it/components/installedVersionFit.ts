/** The version a link names, as far as an exact number is compared with it. */
export type VersionPrefixes = { label: string; cpe_version?: string | null; build_prefixes?: string[] | null };

/**
 * Whether the number reads as one of another version: `17.2` on version 16, a build of Windows Server
 * 2022 on 2019. Said when it is written, never refused. Both are compared part by part, as far as the
 * shorter goes. Nothing is said when they do not compare: a version named by a year or a word whose
 * builds are not known (`2019`, `R81.20`), a number written without dots (`7300-02`). A service pack is
 * told by its build prefixes alone (`15.6` is not of `15 SP5`), and a Windows build by those of its version.
 * Copy of the server's rule (`backend/src/technologies/installed-version.ts`): change both, one spec runs the two.
 */
export function ofAnotherVersion(installed: string, version: VersionPrefixes): boolean {
  const number = /^(?:\d+:|v)?(\d{1,3}(?:\.\d+)*)(?!\d)/i.exec(installed.trim())?.[1].split('.').map(Number);
  const [name, pack = ''] = version.label.trim().split(/\s+/);
  const builds = version.build_prefixes ?? [];
  const starts = [...builds, ...(builds.length && /^SP\d/i.test(pack) ? [] : [version.cpe_version ?? '', name])]
    .filter((start) => /^\d{1,3}(\.\d+)*$/.test(start))
    .map((start) => start.split('.').map(Number));
  if (!number || starts.length === 0) return false;
  // The version itself, as it is named: `26ai`, whose builds are 23.
  const label = version.label.trim();
  if (installed.trim().toLowerCase().startsWith(label.toLowerCase()) && !/^\d/.test(installed.trim().slice(label.length))) return false;
  if (builds.length === 0 && number[0] === 10 && number[2] >= 10000) return false;
  // Java 8 also gives its number as 1.8.0.
  const readings = number[0] === 1 && number.length > 1 ? [number, number.slice(1)] : [number];
  return !starts.some((start) => readings.some((parts) => start.every((part, index) => index >= parts.length || part === parts[index])));
}
