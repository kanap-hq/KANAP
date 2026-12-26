/**
 * The order of two versions of a package, by the rule of its family: `dpkg --compare-versions` for deb,
 * `rpmvercmp` for rpm. Written from the published rules (Debian Policy 5.6.12, rpm's version comparison)
 * and held to the publishers' own test cases. A version the rule cannot read gives `null`, never an order:
 * the caller says "to be confirmed".
 */
export type PackageFamily = 'deb' | 'rpm';

const digit = (code: number) => code >= 48 && code <= 57;
const letter = (code: number) => (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
const sign = (value: number): -1 | 0 | 1 => (value < 0 ? -1 : value > 0 ? 1 : 0);

export type DebVersion = { epoch: number; upstream: string; revision: string };

/** An epoch dpkg accepts holds in an int; past it the version is refused. */
const DEB = /^(?:(\d{1,9}):)?(\d[A-Za-z0-9.+~:-]*)$/;

export function parseDebVersion(text: string | null | undefined): DebVersion | null {
  const match = DEB.exec(String(text ?? '').trim());
  if (!match) return null;
  const [, epoch, rest] = match;
  // A colon without an epoch before it is no version.
  if (epoch === undefined && rest.includes(':')) return null;
  const hyphen = rest.lastIndexOf('-');
  const upstream = hyphen < 0 ? rest : rest.slice(0, hyphen);
  const revision = hyphen < 0 ? '' : rest.slice(hyphen + 1);
  if (!upstream || (hyphen >= 0 && !revision) || revision.includes(':')) return null;
  return { epoch: Number(epoch ?? 0), upstream, revision };
}

/** `~` sorts before the end of the text, the end before a letter, a letter before any other sign. */
function debWeight(code: number): number {
  if (Number.isNaN(code) || digit(code)) return 0;
  if (code === 126) return -1;
  return letter(code) ? code : code + 256;
}

function compareDebPart(left: string, right: string): number {
  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    while ((i < left.length && !digit(left.charCodeAt(i))) || (j < right.length && !digit(right.charCodeAt(j)))) {
      const difference = debWeight(left.charCodeAt(i)) - debWeight(right.charCodeAt(j));
      if (difference !== 0) return difference;
      i += 1;
      j += 1;
    }
    while (left[i] === '0') i += 1;
    while (right[j] === '0') j += 1;
    let first = 0;
    while (digit(left.charCodeAt(i)) && digit(right.charCodeAt(j))) {
      if (first === 0) first = left.charCodeAt(i) - right.charCodeAt(j);
      i += 1;
      j += 1;
    }
    if (digit(left.charCodeAt(i))) return 1;
    if (digit(right.charCodeAt(j))) return -1;
    if (first !== 0) return first;
  }
  return 0;
}

export function compareDebVersions(left: string, right: string): -1 | 0 | 1 | null {
  const a = parseDebVersion(left);
  const b = parseDebVersion(right);
  if (!a || !b) return null;
  return sign(a.epoch - b.epoch || compareDebPart(a.upstream, b.upstream) || compareDebPart(a.revision, b.revision));
}

export type RpmVersion = { epoch: number | null; version: string; release: string };

const RPM = /^(?:(\d{1,9}):)?([A-Za-z0-9._+~^]+)-([A-Za-z0-9._+~^]+)$/;

/** `[epoch:]version-release`. An inventory gives no epoch: it is `null`, unknown, and not 0. */
export function parseRpmVersion(text: string | null | undefined): RpmVersion | null {
  const match = RPM.exec(String(text ?? '').trim());
  return match ? { epoch: match[1] === undefined ? null : Number(match[1]), version: match[2], release: match[3] } : null;
}

/** `rpmvercmp`: runs of digits and runs of letters compared in turn, `~` before everything, `^` after the end alone. */
export function rpmvercmp(left: string, right: string): -1 | 0 | 1 {
  if (left === right) return 0;
  const separator = (code: number) => !digit(code) && !letter(code) && code !== 126 && code !== 94;
  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    while (i < left.length && separator(left.charCodeAt(i))) i += 1;
    while (j < right.length && separator(right.charCodeAt(j))) j += 1;
    const a = left[i];
    const b = right[j];
    if (a === '~' || b === '~') {
      if (a !== '~') return 1;
      if (b !== '~') return -1;
      i += 1;
      j += 1;
      continue;
    }
    if (a === '^' || b === '^') {
      if (a === undefined) return -1;
      if (b === undefined) return 1;
      if (a !== '^') return 1;
      if (b !== '^') return -1;
      i += 1;
      j += 1;
      continue;
    }
    if (a === undefined || b === undefined) break;
    const numeric = digit(left.charCodeAt(i));
    const same = numeric ? digit : letter;
    const start = i;
    const other = j;
    while (i < left.length && same(left.charCodeAt(i))) i += 1;
    while (j < right.length && same(right.charCodeAt(j))) j += 1;
    let one = left.slice(start, i);
    let two = right.slice(other, j);
    // A run of digits is newer than a run of letters.
    if (!two) return numeric ? 1 : -1;
    if (numeric) {
      one = one.replace(/^0+/, '');
      two = two.replace(/^0+/, '');
      if (one.length !== two.length) return one.length > two.length ? 1 : -1;
    }
    if (one !== two) return one > two ? 1 : -1;
  }
  if (i >= left.length && j >= right.length) return 0;
  return i < left.length ? 1 : -1;
}

/** Two full rpm versions. The epoch counts only when both give one. */
export function compareRpmVersions(left: string, right: string): -1 | 0 | 1 | null {
  const a = parseRpmVersion(left);
  const b = parseRpmVersion(right);
  if (!a || !b) return null;
  if (a.epoch !== null && b.epoch !== null && a.epoch !== b.epoch) return a.epoch > b.epoch ? 1 : -1;
  return rpmvercmp(a.version, b.version) || rpmvercmp(a.release, b.release);
}

export function comparePackageVersions(family: PackageFamily, left: string, right: string): -1 | 0 | 1 | null {
  return family === 'deb' ? compareDebVersions(left, right) : compareRpmVersions(left, right);
}
