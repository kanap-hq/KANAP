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
 * The version a full number typed in the search field belongs to: `13.2.9` is a number of 13.2, never a
 * version to add beside it. The number says more than the version does (`13.2` names 13.2 itself), and the
 * version that says the most wins (9.1 before 9). Nothing when two versions start alike, or for a service
 * pack whose builds are not known.
 */
export function versionOfNumber<T extends VersionPrefixes>(typed: string, versions: readonly T[]): T | undefined {
  // Java up to 8 also gives its number as `1.8.0_402`: a number of 8.
  const numbers = [typed.trim(), typed.trim().replace(/^1\.([5-8])\.0(?=[._]\d{2})/, '$1.0')]
    .flatMap((text) => /^v?(\d{1,3}(?:\.\d+)+)(?![\d\s])/i.exec(text)?.[1] ?? []).map((text) => text.split('.').map(Number));
  if (numbers.length === 0) return undefined;
  let best: { version: T; length: number } | undefined;
  let tie = false;
  for (const version of versions) {
    const [name, pack = ''] = version.label.trim().split(/\s+/);
    const starts = [...(version.build_prefixes ?? []), ...(/\d/.test(pack) ? [] : [version.cpe_version ?? '', name])]
      .filter((start) => /^\d{1,3}(\.\d+)*$/.test(start))
      .map((start) => start.split('.').map(Number))
      .filter((start) => numbers.some((number) => start.length < number.length && start.every((part, index) => part === number[index])));
    const length = Math.max(0, ...starts.map((start) => start.length));
    if (length === 0) continue;
    if (!best || length > best.length) { best = { version, length }; tie = false; }
    else if (length === best.length) tie = true;
  }
  return tie ? undefined : best?.version;
}

/** Whether an exact number says its version by itself: `2.4.52-1ubuntu4.6` is of `2.4`, while `10.0.20348.2000` does not say `2022`. */
export const saysVersion = (number: string, version: string): boolean => number.toLowerCase().startsWith(version.toLowerCase()) && !/^\d/.test(number.slice(version.length));
