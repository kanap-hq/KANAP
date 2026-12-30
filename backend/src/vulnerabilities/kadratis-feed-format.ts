/**
 * The Kadratis advisories feed, format 1 (lot V5b of 26.12.5): how the file is checked and how an
 * entry reads against an installed version. Written from the feed's public contract, `FORMAT.md` of
 * `kanap-hq/kadratis-advisories`. Pure: no database, no network.
 *
 * The worst mistake is a real vulnerability ruled out: whatever cannot be read, compared or dated
 * answers `to_confirm`.
 */
import { createPublicKey, verify } from 'node:crypto';
import { inAnotherScale } from './installer-number';
import { compareLastNumber, compareSegments, type MatchVersion } from './vulnerability-rules';

/** One entry: the first fixed release of each branch of a product, as its vendor announces them. */
export type VendorFix = {
  cve_id: string;
  /** The product's key in the technology catalog. */
  product: string;
  /** Ascending when every one is dotted numbers. One in the vendor's own numbering (`15SU5`) is compared with its like alone (`fixByLastNumber`). */
  fixed: string[];
  /** From this branch on, the feed cannot tell whether the fix is there. */
  uncertain_from: string | null;
  /** `confirmed`; any other value reads as "to confirm". */
  status: string;
  method: string;
  added_at: string;
  source_url: string;
  /** The vendor's passage, copied as written: plain text, never interpreted. */
  quote: string;
};

export type KadratisFeed = { generatedAt: string; fixes: VendorFix[] };

/** A file read whole that failed a check: nothing of it is written, the data held stays. */
export class FeedRefused extends Error {}
/** The signature is not of these bytes. Ordinary for a few minutes, while a host still serves the previous one. */
export class FeedSignatureRefused extends FeedRefused {}

const CVE = /^CVE-\d{4}-\d{4,}$/;
const PRODUCT = /^[a-z0-9][a-z0-9-]*$/;
const VERSION = /^\d{1,9}(\.\d{1,9}){0,5}$/;
/**
 * A version in its vendor's own numbering: `15SU5`, `X15.5.20`, `3.3 Patch 12`, `9.4(5a)`. Forty plain
 * characters at most, with a digit and another sign than digits and dots, which are the form above.
 */
const VENDOR_VERSION = /^(?=.*\d)(?=.*[^\d.])[A-Za-z0-9](?:[A-Za-z0-9 ._()+-]{0,38}[A-Za-z0-9)])?$/;
const STATUS = /^[a-z_]{1,40}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const SIGNATURE = /^[A-Za-z0-9+/]{86}==$/;
const MAX_FIXED = 50;
const MAX_QUOTE = 500;
const MAX_METHOD = 100;
const MAX_URL = 2000;
/** A file dated later than this ahead of the clock would refuse every true one after it. */
const MAX_AHEAD_MS = 24 * 60 * 60 * 1000;

/** Refuses the bytes no key of `keys` (PEM) signed. To call before anything is inflated or parsed. */
export function assertSigned(bytes: Buffer, signatureText: string, keys: readonly string[]): void {
  const text = signatureText.trim();
  const signature = SIGNATURE.test(text) ? Buffer.from(text, 'base64') : null;
  if (!signature || !keys.some((key) => verify(null, bytes, createPublicKey(key), signature))) {
    throw new FeedSignatureRefused('The signature does not match the file: refused');
  }
}

/** The document, every entry checked. One malformed entry refuses the whole file. */
export function parseFeed(text: string): KadratisFeed {
  let document: any;
  try {
    document = JSON.parse(text);
  } catch {
    throw new FeedRefused('The file is not JSON: refused');
  }
  if (document?.format !== 1) throw new FeedRefused(`Format ${JSON.stringify(document?.format)?.slice(0, 40)} is not read by this version: refused`);
  if (!isInstant(document.generated_at)) throw new FeedRefused('The file has no date (generated_at): refused');
  if (Date.parse(document.generated_at) > Date.now() + MAX_AHEAD_MS) throw new FeedRefused(`The file is dated in the future (${document.generated_at}): refused`);
  if (!Array.isArray(document.fixes)) throw new FeedRefused('The file has no list of fixes: refused');
  const seen = new Set<string>();
  const fixes = document.fixes.map((raw: any, index: number) => {
    const fault = faultOf(raw);
    const key = `${raw?.product} ${raw?.cve}`;
    if (fault || seen.has(key)) {
      const named = CVE.test(raw?.cve) && PRODUCT.test(raw?.product) ? `${raw.cve} (${String(raw.product).slice(0, 60)})` : `number ${index + 1}`;
      throw new FeedRefused(`Entry ${named} is malformed (${fault ?? 'listed twice'}): file refused`);
    }
    seen.add(key);
    return {
      cve_id: raw.cve,
      product: raw.product,
      fixed: raw.fixed,
      uncertain_from: raw.uncertain_from ?? null,
      status: raw.status,
      method: raw.method,
      added_at: raw.added_at,
      source_url: raw.source_url,
      quote: raw.quote,
    } satisfies VendorFix;
  });
  return { generatedAt: document.generated_at, fixes };
}

const matches = (value: unknown, pattern: RegExp): value is string => typeof value === 'string' && pattern.test(value);
const numbersOf = (version: string): number[] => version.split('.').map(Number);
const isVersion = (value: unknown): value is string => matches(value, VERSION) || matches(value, VENDOR_VERSION);

/** Whether a version is in its vendor's own numbering, and not dotted numbers. */
export const isVendorNumber = (version: string | null | undefined): boolean => VENDOR_VERSION.test(version?.trim() ?? '');

/**
 * Whether every version of an entry is dotted numbers, the ones this format orders by branch. With one
 * that is not, only `fixByLastNumber` concludes: `15SU5` read as a number would rule out every installed
 * version. To ask before any `numbersOf`.
 */
export function isComparable(entry: { fixed: readonly string[]; uncertain_from?: string | null }): boolean {
  return [...entry.fixed, ...(entry.uncertain_from == null ? [] : [entry.uncertain_from])].every((version) => VERSION.test(version));
}

/** The name of the first field that breaks the contract, or null. */
function faultOf(raw: any): string | null {
  if (!raw || typeof raw !== 'object') return 'entry';
  if (!matches(raw.cve, CVE)) return 'cve';
  if (!matches(raw.product, PRODUCT)) return 'product';
  const { fixed } = raw;
  if (!Array.isArray(fixed) || fixed.length === 0 || fixed.length > MAX_FIXED || !fixed.every(isVersion)) return 'fixed';
  if (new Set(fixed).size !== fixed.length) return 'fixed';
  if (isComparable({ fixed }) && fixed.some((version, i) => i > 0 && compareSegments(numbersOf(fixed[i - 1]), numbersOf(version)) >= 0)) return 'fixed';
  if (raw.uncertain_from !== undefined) {
    if (!isVersion(raw.uncertain_from)) return 'uncertain_from';
    if (isComparable({ fixed, uncertain_from: raw.uncertain_from }) && !isNewer(numbersOf(raw.uncertain_from), numbersOf(fixed[fixed.length - 1]))) return 'uncertain_from';
  }
  if (!matches(raw.status, STATUS)) return 'status';
  if ([raw.method, raw.source_url, raw.quote].some((text) => typeof text === 'string' && text.includes('\0'))) return 'a null character';
  if (typeof raw.method !== 'string' || raw.method.length > MAX_METHOD) return 'method';
  if (!isInstant(raw.added_at)) return 'added_at';
  if (!isHttps(raw.source_url)) return 'source_url';
  if (typeof raw.quote !== 'string' || Array.from(raw.quote).length > MAX_QUOTE || /[\n\r]/.test(raw.quote)) return 'quote';
  return null;
}

function isHttps(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > MAX_URL || !/^https:\/\/\S+$/.test(value) || !URL.canParse(value)) return false;
  // An address with a user or a password in it is no page to send anyone to.
  const { username, password } = new URL(value);
  return !username && !password;
}

const isInstant = (value: unknown): value is string => matches(value, INSTANT) && dayOf(value) !== null;

/**
 * The UTC day of a date: a day (`2026-12-25`), or an instant with `Z` or an offset. Null for
 * anything else: an incomplete date, an instant without an offset, a day that does not exist.
 */
export function dayOf(value: string | null | undefined): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(value ?? '');
  if (!match) return null;
  // `2026-02-31` parses in JavaScript, as another day.
  const written = new Date(`${match[1]}T00:00:00Z`);
  if (Number.isNaN(written.getTime()) || written.toISOString().slice(0, 10) !== match[1]) return null;
  if (!match[2]) return match[1];
  const at = new Date(value!);
  return Number.isNaN(at.getTime()) ? null : at.toISOString().slice(0, 10);
}

export type FixVerdict = 'affected' | 'fixed' | 'not_concerned' | 'to_confirm';

/** The installed version, its branch (the version key of the catalog) and the day that branch came out. */
export type InstalledVersion = {
  installed: string | null;
  branch: string | null;
  branchReleased: string | null;
  /** What `fixByLastNumber` compares (`writtenVersion`); absent, `installed`. */
  written?: string | null;
};

/**
 * The version as somebody wrote it: the exact number, else the label when it is in the vendor's own
 * numbering, which the version given for the NVD may hide (`15SU4`, read as 15.0).
 */
export function writtenVersion({ installed, label, cpe_version }: MatchVersion): string | null {
  return installed?.trim() || (isVendorNumber(label) ? label!.trim() : cpe_version?.trim() || label?.trim()) || null;
}

/** `v13.2.9-rc.1` → [13, 2, 9] and `-rc.1`. Null without a number at the start, past six numbers or nine digits, or with an epoch. */
function readInstalled(raw: string | null): { numbers: number[]; suffix: string } | null {
  const match = /^v?(\d+(?:\.\d+)*)([\s\S]*)$/i.exec((raw ?? '').trim());
  if (!match || !VERSION.test(match[1]) || match[2].startsWith(':')) return null;
  return { numbers: numbersOf(match[1]), suffix: match[2] };
}

/** `13.2.9` belongs to `13.2`, and to neither `13.20` nor `13.2.9.1`. */
const belongs = (version: number[], branch: number[]) => version.length >= branch.length && branch.every((n, i) => version[i] === n);
/** A branch is newer than a version when it is past as many leading numbers of it as its key has. */
const isNewer = (branch: number[], version: number[]) => compareSegments(branch, version.slice(0, branch.length)) > 0;

/** The branch of `keys` (the catalog's) an installed version belongs to, the most precise one; null when there is none. */
export function branchOf(installed: string | null, keys: readonly string[]): string | null {
  const own = readInstalled(installed);
  if (!own) return null;
  return keys.filter((key) => VERSION.test(key) && belongs(own.numbers, numbersOf(key)))
    .reduce<string | null>((best, key) => (best == null || numbersOf(key).length > numbersOf(best).length ? key : best), null);
}

/** The fix the entry names in a branch: the later one when two fall in it. None for an entry that cannot be compared. */
export function fixInBranch(fixed: readonly string[], branch: string | null): string | null {
  if (!branch || !VERSION.test(branch) || !isComparable({ fixed })) return null;
  const key = numbersOf(branch);
  return fixed.filter((version) => belongs(numbersOf(version), key))
    .reduce<string | null>((last, version) => (last == null || compareSegments(numbersOf(version), numbersOf(last)) > 0 ? version : last), null);
}

const isReadable = (branch: string | null): branch is string => !!branch && VERSION.test(branch);

/**
 * The fix that decides on a version by its last number alone, and how the version stands to it
 * (`compareLastNumber`): the later one when two do, null when none does, which leaves the version to
 * confirm. It serves the vendor's own numbering, and the dotted numbers of a version whose branch the
 * catalog does not say, or writes in another form (`9.24(x)`): the numbers before the last one are then
 * the branch. What follows a `+` is a build of the same release, as in a branch.
 */
export function fixByLastNumber(
  { fixed, uncertain_from }: { fixed: readonly string[]; uncertain_from?: string | null }, { installed, branch, written = installed }: InstalledVersion,
): { fix: string; order: number } | null {
  if (!written) return null;
  const release = written.replace(/\+[\s\S]*$/, '');
  // From `uncertain_from` on, the robot does not know: a later number that begins alike may lack the fix.
  if (uncertain_from && [written, release].some((text) => (compareLastNumber(text, uncertain_from) ?? -1) >= 0)) return null;
  return fixed.reduce<{ fix: string; order: number } | null>((last, fix) => {
    const dotted = VERSION.test(fix);
    if (dotted && isReadable(branch)) return last;
    const order = compareLastNumber(dotted ? release : written, fix);
    return order != null && (!last || (compareLastNumber(fix, last.fix) ?? 0) > 0) ? { fix, order } : last;
  }, null);
}

/** The fix an entry shows for a version: the one of its branch, or the one its last number is compared with. */
export function fixFor(entry: Pick<VendorFix, 'fixed' | 'uncertain_from'>, version: InstalledVersion): string | null {
  return readsBranches(entry, version) ? fixInBranch(entry.fixed, version.branch) : fixByLastNumber(entry, version)?.fix ?? null;
}

/** Whether an entry and a version are read branch by branch, as the contract's table does; else by the last number. */
export const readsBranches = (entry: { fixed: readonly string[]; uncertain_from?: string | null }, version: Pick<InstalledVersion, 'branch'>): boolean =>
  isComparable(entry) && isReadable(version.branch);

/**
 * Where a version's branch stands when the entry names no fix in it: newer than every fix
 * (`newer`), else the first fix above the version (`above`), which is then older than that fix.
 * Neither when the entry has a fix in the branch, or when the branch or the entry cannot be read.
 * The catalog keeps the recent branches: a dotted version of none of them is newer when it is past the
 * last fix by more than its last number. `15` and `14SU3` name no branch: they stay to confirm.
 */
export function branchWithoutFix(entry: Pick<VendorFix, 'fixed'> & Partial<Pick<VendorFix, 'uncertain_from'>>, version: InstalledVersion): { newer: boolean; above: string | null } {
  const own = readInstalled(version.installed);
  const none = { newer: false, above: null };
  if (!isComparable(entry) || !own) return none;
  const last = numbersOf(entry.fixed[entry.fixed.length - 1]);
  const dotted = own.numbers.length > 1 && /^(?:[-+]|$)/.test(own.suffix);
  const branch = isReadable(version.branch) ? numbersOf(version.branch) : version.branch == null && dotted ? own.numbers.slice(0, Math.max(1, last.length - 1)) : null;
  if (!branch || !belongs(own.numbers, branch)) return none;
  if (fixInBranch(entry.fixed, branch.join('.'))) return none;
  if (isNewer(branch, last)) return { newer: true, above: null };
  return { newer: false, above: entry.fixed.find((fix) => compareSegments(numbersOf(fix), own.numbers) > 0) ?? null };
}

/** The verdict of an entry on an installed version: the first line of the contract's table that matches. */
export function fixVerdict(
  entry: Pick<VendorFix, 'fixed' | 'uncertain_from' | 'status'>,
  version: InstalledVersion,
  generatedAt: string,
): { verdict: FixVerdict; fixedVersion: string | null } {
  const toConfirm = { verdict: 'to_confirm', fixedVersion: null } as const;
  // 1. Not reviewed.
  if (entry.status !== 'confirmed') return toConfirm;
  // Without branches to read: affected below the fix, fixed from it, and to confirm unless the order is certain.
  if (!readsBranches(entry, version)) {
    const decided = fixByLastNumber(entry, version);
    return decided ? { verdict: decided.order < 0 ? 'affected' : 'fixed', fixedVersion: decided.fix } : toConfirm;
  }
  // 1. Unreadable, or read in a branch it is not of.
  const own = readInstalled(version.installed);
  if (!own || !version.branch) return toConfirm;
  const branch = numbersOf(version.branch);
  if (!belongs(own.numbers, branch)) return toConfirm;
  const fix = fixInBranch(entry.fixed, version.branch);
  if (fix) {
    const order = compareSegments(own.numbers, numbersOf(fix));
    if (order > 0 && inAnotherScale(own.numbers, numbersOf(fix))) return toConfirm;
    if (order < 0) return { verdict: 'affected', fixedVersion: fix }; // 2.
    if (order === 0 && own.suffix !== '' && !own.suffix.startsWith('+')) return toConfirm; // 3. A pre-release of the fix.
    return { verdict: 'fixed', fixedVersion: fix }; // 4.
  }
  // 5. The robot saw this branch, or an older one, open without knowing whether the fix is there.
  if (entry.uncertain_from && compareSegments(branch, numbersOf(entry.uncertain_from).slice(0, branch.length)) >= 0) return toConfirm;
  // 6. Newer than every fix, and already out the day before the file was written.
  const released = dayOf(version.branchReleased);
  const written = dayOf(generatedAt);
  if (isNewer(branch, numbersOf(entry.fixed[entry.fixed.length - 1])) && released && written && released < written) {
    return { verdict: 'not_concerned', fixedVersion: null };
  }
  return toConfirm; // 7. Older, between two listed branches, too recent, or without a known date.
}
