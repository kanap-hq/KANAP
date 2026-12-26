import { withoutEpoch } from '../vulnerabilities/vulnerability-rules';

/**
 * The version of a package a distribution built (`2.4.58-1ubuntu8.21`, `1:10.11.14-0ubuntu0.24.04.1`,
 * `2.4.37-65.el8_10`): the distribution brings the fixes back to it without changing the publisher's
 * number, so that number (`2.4.58`) says which branch it is, and not which flaws are fixed.
 *
 * An inventory writes the full version on the link. The mark of a distribution tells it from the
 * version of a publisher, which may hold a hyphen too (`14.1-66.59`, `7.1.1-39`): in doubt it is the
 * publisher's. A package whose version bears no mark (`1.22.1-9`) is written with its format in
 * brackets, `1.22.1-9 (deb)` (`packageVersion`).
 */
export const PACKAGE_FORMATS = ['deb', 'rpm', 'apk'] as const;
export type PackageFormat = (typeof PACKAGE_FORMATS)[number];

const FORMAT = /\s*\((deb|rpm|apk)\)$/;
const DEB = /ubuntu|[~+.-]deb\d|~bpo|-\d[\w.~+]*(?:build\d+|\+b\d+)$/i;
const RPM = /-\S*[.+_](?:el|fc|amzn|ol|oe|mga)\d|-1[256]\d{4}\.\d/i;
const APK = /^\d[\w.]*-r\d+$/;

/** The kind of package the version itself shows, or null. */
export function packageFormatOf(version: string | null | undefined): PackageFormat | null {
  const text = String(version ?? '').trim();
  const written = FORMAT.exec(text)?.[1];
  if (written) return written as PackageFormat;
  if (DEB.test(text)) return 'deb';
  if (RPM.test(text)) return 'rpm';
  if (APK.test(text)) return 'apk';
  return withoutEpoch(text) !== text ? 'deb' : null;
}

/** The publisher's number inside a package's version (`2.4.58`, `10.11.14`, `9.6p1`); null for a version no distribution built. */
export function packagedNumber(version: string | null | undefined): string | null {
  if (!packageFormatOf(version)) return null;
  const text = withoutEpoch(String(version).trim().replace(FORMAT, ''));
  const release = text.lastIndexOf('-');
  const upstream = (release > 0 ? text.slice(0, release) : text).replace(/[+~](?:dfsg|ds|repack|really|git|deb|bpo|ubuntu|maria|nmu|\d+(?:ubuntu|build)).*$/i, '').replace(/~.*$/, '');
  return /^\d/.test(upstream) ? upstream : null;
}

/** The version of a package as a link keeps it: as read, with its format when nothing in it says so. */
export function packageVersion(version: string, format: string | null): string {
  return version && format && !packageFormatOf(version) && (PACKAGE_FORMATS as readonly string[]).includes(format) ? `${version} (${format})` : version;
}
