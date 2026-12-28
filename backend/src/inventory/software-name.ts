import { packageFormatOf } from '../technologies/package-version';
import { readProductName } from '../vulnerabilities/cve-product-name';
import { boundedText, INVENTORY_LIMITS, SOFTWARE_COMPONENTS, type InventorySoftware, type SoftwareComponent } from './inventory.types';

const PACKAGE_KEY = 'package|';

/** One software as a decision holds it: whatever its version, its architecture and its language. */
export type SoftwareIdentity = {
  /** One text per software of a tenant. A package is known by its name alone: its publisher is often the distribution. */
  key: string;
  publisher: string | null;
  /** The name without its version, its architecture and its language, as the source writes it. */
  name: string;
  /** The distribution's format; null for a program, and for a package its publisher built itself. */
  package_format: string | null;
  component: SoftwareComponent | null;
};

export const isPackage = (software: Pick<SoftwareIdentity, 'key'>): boolean => software.key.startsWith(PACKAGE_KEY);

/** Publishers that are a distribution: what they build is a package, with the format of its versions. */
const DISTRIBUTIONS: Record<string, string> = {
  ubuntu: 'deb', canonical: 'deb', debian: 'deb', 'red hat': 'rpm', redhat: 'rpm', centos: 'rpm', rocky: 'rpm', almalinux: 'rpm',
  fedora: 'rpm', 'oracle america': 'rpm', suse: 'rpm', opensuse: 'rpm', 'amazon linux': 'rpm', 'amazon aws': 'rpm', alpine: 'apk',
};
/** `Red Hat, Inc.`, `SUSE LLC <https://www.suse.com/>`: the distribution its first words name. */
const distributionFormat = (brand: string): string | null =>
  Object.entries(DISTRIBUTIONS).find(([name]) => brand === name || brand.startsWith(`${name} `))?.[1] ?? null;
/** Whether the words of a publisher name a distribution. */
export const isDistribution = (brand: readonly string[]): boolean => distributionFormat(brand.join(' ')) !== null;

/**
 * Who a package says it comes from: from Red Hat or AlmaLinux, from a vendor, from SUSE, or from another distribution
 * (openSUSE is one), which is unknown. One publisher is kept for all the servers that have a package of that name: a distribution that is
 * not the server's own says nothing of its package.
 */
const BUILDERS = ['red_hat', 'vendor', 'suse', 'unknown'] as const;
export function packageBuilder(publisher: string | null): (typeof BUILDERS)[number] {
  if (!publisher) return 'unknown';
  if (/red ?hat|almalinux/i.test(publisher)) return 'red_hat';
  if (/^suse\b/i.test(publisher)) return 'suse';
  return distributionFormat(readProductName({ vendor: publisher, product: 'x' }).brand.join(' ')) ? 'unknown' : 'vendor';
}
/** Of the publishers two servers give a package, the one that says most of it, in the order above: whichever server was read first. */
export const surerPublisher = (kept: string | null, seen: string | null): string | null => (
  BUILDERS.indexOf(packageBuilder(seen)) < BUILDERS.indexOf(packageBuilder(kept)) ? seen : kept);

/**
 * The publisher a screen shows for a package: a vendor's, or none. A distribution's would be that of one of the
 * servers which have a package of that name, whose versions already tell theirs.
 */
export const shownPublisher = (publisher: string | null, packageFormat: string | null): string | null => (
  publisher && packageFormat && distributionFormat(readProductName({ vendor: publisher, product: 'x' }).brand.join(' ')) ? null : publisher);

const PACKAGE_NAME = /^[a-z0-9][a-z0-9+._-]*$/i;

/**
 * An inventory writes the distribution as the publisher of every package of a machine, the ones it did
 * not build included. A distribution marks what it packages (`2.4.58-1ubuntu8.21`, `5.2.21-2`), except
 * the tools it writes itself: a plain number under another name is somebody else's product.
 */
const PLAIN_NUMBER = /^\d+(?:\.\d+)+$/;
const OWN_TOOLS = new RegExp('^(?:adduser|apport|apt|autotools-|base-|build-essential|ca-certificates|cloud-|command-not-found|console-setup|cron-apt|db-util|dbconfig-|deb|default-|dh-|dictionaries-|discover'
  + '|distro-info|doc-base|dpkg|dselect|emacsen-|fake-hwclock|fakeroot|finalrd|firmware|fonts-|friendly-recovery|grub-|hostname|ieee-data|ifupdown|init|installation-report|intel-microcode|java-common|kernel|keyboard-'
  + '|krb5-config|laptop-detect|lib|linux-|locales|logcheck|logtail|lsb|lxd-agent-loader|media-types|mime-support|mysql-common|needrestart|netbase|netplan|os-prober|overlayroot|perl-|popularity-contest'
  + '|postgresql-(?:client-)?common|powermgmt-base|pppconfig|python3?-|reportbug|rubygems-integration|secureboot-db|sensible-utils|sgml-|shim|show-motd|snapd|software-properties|ssl-cert|systemd|task|tpm-udev|tzdata'
  + '|ubuntu|ucf|unattended|unminimize|update-|usb-|usrmerge|vim-|whois|wsl-|x11-|xfonts-|xkb|xml-core)'
  + '|-(?:common|data|dev|doc|keyring)$', 'i');

const LANGUAGES = 'ar|bg|cs|da|de|el|en|es|et|fi|fr|he|hr|hu|it|ja|ko|lt|lv|nb|nl|no|pl|pt|ro|ru|sk|sl|sr|sv|th|tr|uk|zh';
const LANGUAGE_NAMES = 'english|french|german|spanish|italian|dutch|portuguese|multilingual|fran[cç]ais|deutsch|espa[nñ]ol';
/** A word that only says the architecture, the language or the version: `x64`, `64-bit`, `fr`, `en-US`, `128.0`. */
const VARIANT_WORD = new RegExp(`^(?:x64|x86|x86_64|amd64|arm64|aarch64|i[36]86|win32|win64|(?:64|32)-?bits?|bits?|64|32|(?:${LANGUAGES})(?:[-_][a-z]{2,4})?|${LANGUAGE_NAMES}|v?\\d+(?:\\.\\d+)+)$`, 'i');

const compact = (text: string) => text.replace(/\s+/g, ' ').replace(/\s+([,;)])/g, '$1').trim();

/** `Mozilla Thunderbird (x64 fr)` is `Mozilla Thunderbird`, `Java 8 Update 401 (64-bit)` is `Java`, `SQL Server 2019 (64-bit)` keeps its release. */
export function nameWithoutVariant(name: string, version: string | null): string {
  let text = compact(name.replace(/[([]([^()[\]]*)[)\]]/g, (whole, inside: string) => (
    /^(?:remove only|user|per-user)$/i.test(inside.trim()) || inside.split(/[\s,;/]+/).filter(Boolean).every((word) => VARIANT_WORD.test(word)) ? ' ' : whole)));
  text = text.replace(new RegExp(`\\s+-\\s+(?:(?:${LANGUAGES})-[a-z]{2,4}|${LANGUAGE_NAMES})$`, 'i'), '');
  // A dotted number is a version wherever it stands; one glued to a word (`python3.12`) is a part of the name.
  text = compact(text.replace(/(^|\s)(?:version\s+|release\s+|v)?\d+(?:\.\d+)+[\w.+-]*(?=\s|$)/gi, ' '));
  text = text.replace(/\s+(?:x64|x86|amd64|arm64|64-?bits?|32-?bits?)$/i, '').replace(/\s+update\s+\d+$/i, '');
  const major = /^v?(\d+)/i.exec(version ?? '')?.[1];
  if (major) text = text.replace(new RegExp(`\\s+(?:version\\s+|v)?${major}$`, 'i'), '');
  text = text.replace(/(?:\s+version|[\s\-–_,:]+)$/i, '').trim();
  return text || name;
}

/** What a reading says of a software, as Kadratis keeps it. Null without a name. */
export function softwareIdentity(seen: InventorySoftware): SoftwareIdentity | null {
  const name = boundedText(seen.name, INVENTORY_LIMITS.name);
  if (!name) return null;
  let publisher = boundedText(seen.publisher, INVENTORY_LIMITS.publisher);
  const version = softwareVersion(seen);
  const component = SOFTWARE_COMPONENTS.find((value) => value === seen.component) ?? null;
  const brand = readProductName({ vendor: publisher, product: 'x' }).brand.join(' ');
  const given = boundedText(seen.package_format, 20)?.toLowerCase() ?? null;
  const distribution = distributionFormat(brand);
  let format = given && ['deb', 'rpm', 'apk'].includes(given) ? given : PACKAGE_NAME.test(name) ? distribution ?? packageFormatOf(version) : null;
  if (format) {
    if (format === 'deb' && PLAIN_NUMBER.test(version ?? '') && !OWN_TOOLS.test(name)) {
      format = null;
      if (distribution) publisher = null;
    }
    return { key: `${PACKAGE_KEY}${name.toLowerCase()}`, publisher, name, package_format: format, component };
  }
  const short = nameWithoutVariant(name, version);
  return { key: `${brand}|${short.toLowerCase()}`, publisher, name: short, package_format: null, component };
}

/** What a source writes for a version it does not know. */
const NO_VERSION = /^(?:n\/?a|n\.a\.|none|null|nil|unknown|undefined|not (?:available|applicable|specified)|inconnue?|unbekannt|desconocid[ao]|[-?.\s]+)$/i;

/** The version as a link keeps it; null when the source gives none. */
export function softwareVersion(seen: InventorySoftware): string | null {
  const version = boundedText(seen.version, INVENTORY_LIMITS.version);
  // A word before the number is not a part of it: AnyDesk writes `ad 8.0.6`.
  return version && NO_VERSION.test(version) ? null : version?.replace(/^[a-z]+\.?\s+(?=\d+(?:\.\d+)+$)/i, '') ?? null;
}
