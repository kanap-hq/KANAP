#!/usr/bin/env node
// Builds backend/src/technologies/catalog/technologies.catalog.json, the starting catalog of
// technologies Kadratis ships (plan planning/cartographie-technologies.md, lot S): common products by
// family, with their editor, CPE product identifiers, major versions and end-of-support dates.
//
// Source: the open API of endoflife.date (https://endoflife.date/docs/api/v1/), whose data is
// published under the MIT license (Copyright 2020 endoflife.date contributors; the notice is in
// backend/src/technologies/catalog/LICENSE-endoflife-date.txt). The products kept are listed below
// (PRODUCTS). A product endoflife.date does not cover is maintained by Kadratis: one file per product
// in backend/src/technologies/catalog/curated/ (`slug: null, curated: true`, the key is the file
// name). Each version keeps the support dates read from the vendor, the page they came from and
// the day they were checked. Those files are Kadratis data. A product with `slug` null and no curated
// file is written from this list only, with no versions.
// Operating systems are in this catalog since lot T3. Their version labels are rewritten
// (`versionLabel`) so they match the former IT settings catalog (`2012 R2`, `22.04 LTS`,
// `12 (Bookworm)`, `15 SP5`). endoflife.date names a SUSE service pack `15.5`: the label stored
// is `15 SP5`, which is what the shipped operating-system codes resolve to. Amazon Linux keeps
// `2` and `2023` and drops the `AMI` prefix (`AMI 2018.03` → `2018.03`). AIX technology levels
// collapse to the release an administrator writes (`7.3 TL4` → `7.3`). IBM i and Alpine already
// use those labels (`7.5`, `3.22`). Solaris 11.4 does too; the first Solaris 11 release is named
// `11`, stored `11.0`, so that one-segment label does not cover 11.4. An operating system
// keeps every release whose support ended in 2010 or later (`OS_SUPPORT_ENDED_SINCE`), however
// many; `keepRelease` leaves out the cycles an IT department does not run (the Windows Server
// semi-annual and annual channels, the Ubuntu interim releases). The living catalog
// (catalog-releases.ts) applies the same rules (`OS_RELEASE_RULES` there).
// `security_tracker` is the page where the distributor tracks vulnerabilities of an operating
// system. It is copied into the shipped file. Windows Server, CentOS, AIX, IBM i and Solaris
// have none: their CVE are published under product identifiers, or the distributor no longer
// has a tracker page. Nothing in the application reads the field yet.
//
// Usage: node scripts/technologies/build-catalog.mjs [--out <file>] [--today YYYY-MM-DD]
//        node scripts/technologies/build-catalog.mjs --refresh-cpe-versions [--out <file>]
//        (recomputes `cpe_version` in the existing file with `cpeVersionOf`, adds the `cpe`
//        identifiers of PRODUCTS to `cpe_products`, copies their `cve_names`, their
//        `hosting_type` and their `kind`, without the network)
//        node scripts/technologies/build-catalog.mjs --check-cpe [--nvd [--only k1,k2] [--latest]
//                                                     [--report <file>]]
//        (checks the CPE identifiers of the file against PRODUCTS: syntax, and an entry without
//        any must say why in `noCpe`; checks `cve_names` the same way a technology does (shape,
//        lengths, duplicates) and that the file carries the names of PRODUCTS; that each
//        entry has its four descriptions in technologies.descriptions.json; and that each file in
//        curated/ matches a `curated: true` product (required fields, ISO dates, date order,
//        unique labels, checked_on, no_planned_end); offline by default.
//        With --nvd, asks the CPE dictionary of the NVD whether each `part:vendor:product` exists
//        and how many CVE name it, --latest
//        adds the newest CVE. Set NVD_API_KEY to send it as the `apiKey` header: one request every
//        0.7 s with the key, every 6.5 s without. The key is never logged.)
//        node scripts/technologies/build-catalog.mjs --nvd-count <a:vendor:product,...> [--latest]
//        (the same NVD counts for identifiers not in the catalog yet, before adding them)
//        node scripts/technologies/build-catalog.mjs --nvd-search <keywords | cpe:2.3:...>
//        (the `part:vendor:product` identifiers of the CPE dictionary whose titles hold these
//        words, or that match a CPE pattern such as `cpe:2.3:*:*:nginx` (any part and vendor),
//        with their number of CPE names: how a missing identifier or a second name is found)
// Reproducible: the same answers from the API give the same file (sorted keys, no timestamp
// besides `source.retrieved_on`, the day passed with --today or the current day).

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_OUT = resolve(ROOT, 'backend/src/technologies/catalog/technologies.catalog.json');
/**
 * The short descriptions of the entries in en, fr, de and es, written by hand: a file of their own
 * that this script reads (--check-cpe) and never writes, so a rebuild keeps them.
 */
const DESCRIPTIONS = resolve(ROOT, 'backend/src/technologies/catalog/technologies.descriptions.json');
const API = 'https://endoflife.date/api/v1/products';

/**
 * Versions kept per product: the newest released ones, this many, and past them every version still
 * maintained (Java 17, 11 and 8, MySQL 8.4). Twin of `MAX_VERSIONS` in catalog-releases.ts.
 */
const MAX_VERSIONS = 8;
/** Versions whose last support ended more than this many years ago are left out. */
const ENDED_YEARS_KEPT = 4;
/**
 * Operating systems (family `operating_system`) in place of the two rules above: every version
 * whose last support (standard, extended or end of life) ends on this day or later, however many.
 * Servers run old systems long after their support ended (Windows Server 2003, SLES 11), and
 * Kadratis must name them to flag them. Twin of `OS_SUPPORT_ENDED_SINCE` in catalog-releases.ts.
 */
const OS_SUPPORT_ENDED_SINCE = '2010-01-01';

/**
 * SQL Server since 2024: the NVD files each release under a product of its own
 * (`sql_server_2022`, bounded in build numbers), where the CVE before named `sql_server:2022`. The
 * versions keep their year: the matching applies a product named for a release to the versions
 * whose label starts with that year (`productRelease` in backend/src/vulnerabilities/vulnerability-rules.ts).
 */
/**
 * The OpenJDK builds (Temurin, Corretto, Microsoft): the NVD files the Java SE CVE, fixed in every
 * OpenJDK build of the same quarterly update, under Oracle's products (`oracle:jdk`, with `jre`
 * on the same CVE), and named `oracle:openjdk` until January 2024.
 */
const OPENJDK_CPE = ['a:oracle:jdk', 'a:oracle:openjdk'];

/**
 * The products kept, by family (codes of `DEFAULT_TECHNOLOGY_FAMILIES`). `key`: the catalog key
 * stored on an adopted technology (`technologies.catalog_key`). `cpe`: identifiers added to the
 * ones endoflife.date publishes (`part:vendor:product`).
 * `cve_names`: optional names the publisher writes in CVE.org, copied onto an adopted technology
 * and kept by the sync the same way as `cpe`. Each item is `{ vendor, product, version? }`: the
 * vendor and the product as published (1 to 200 characters), and a version of at most 50
 * characters when the name carries one. The texts are stored as the publisher writes them.
 * `curated: true` with `slug: null`: the versions come from
 * `backend/src/technologies/catalog/curated/<key>.json`, in the file's order. The product
 * `source_url` is the file's `lifecycle_url`, and `source_updated` is copied as published (null
 * when the page states none). A version keeps `source_url`, `checked_on` and `no_planned_end`.
 * `note`, `source_terms`, `aliases` and `date_precision` stay in the source file. `build_prefixes`
 * receives a numeric alias only (`7.3` on the label `7.3 LTS`): the same role as a release name
 * that differs from its label, a build an observed version can start with.
 * `splitInto`: the entries that took the place of one that joined several products. It is offered to
 * nobody any more and still serves the technologies that follow it (`split_into` in the file).
 * `mode`: `subscribed` for a service.
 * `kind`: `utility` for an everyday tool: adopted as a utility unless another type is asked for.
 * `hosting_type`: a code of the default hosting types (`on_prem`, `colocation`, `public_cloud`,
 * `private_cloud`, `saas`) when `mode` says too little (a managed cloud service is `public_cloud`,
 * where `subscribed` alone gives `saas`); the adoption writes it in place of the one of `mode`.
 * `cpeVersion`: `label` (the label, lower case, is the NVD version), `escaped-parens`
 * (`9.16(4)` → `9.16\(4\)`) or `strip-x` (`4.36.x` → `4.36`). `cpeVersions`: `[pattern, version]`
 * for labels without a usable number (see `cpeVersionOf`).
 * `cpeExclude`: identifiers published by endoflife.date that the NVD does not use for this product.
 * `noCpe`: why an entry has no identifier (checked by --check-cpe); it drops any published one. Every identifier kept was
 * checked against the NVD with --check-cpe --nvd (lot C3, 2026-10-17; the operating systems, lot V3,
 * 2026-10-20; the entries still without one, lot V5, 2026-10-20): CVE name it. A name the dictionary
 * does not list yet is kept when CVE use it (`a:microsoft:entra_provisioning_service`).
 * `versionLabel(release)`: the label stored, when cleanLabel would not match the names Kadratis
 * already shows. `keepRelease(release)`: false for a release cycle the catalog leaves out.
 * Both are twins of `OS_RELEASE_RULES` in catalog-releases.ts.
 * `security_tracker`: the distributor's vulnerability page for an operating system, copied into
 * the shipped file. Absent when the entry has none.
 */
// SLES: the NVD files the major in the version and the service pack in the update component
// (`linux_enterprise_server:15:sp5`), under five names over the years (SUSE, then Novell and the
// openSUSE project for SLES 10 to 12). `o:suse:suse_linux` and `o:novell:suse_linux` are left out:
// they also name the former SUSE Linux desktop releases (9.0, 10.1), which would meet SLES 10 and 11. The matching compares the major and, when a criterion names
// a service pack, that service pack (`SERVICE_PACK_PRODUCTS` in vulnerability-rules.ts).
// `o:suse:sles`, the identifier endoflife.date publishes, names no CVE.
const SLES_CPE = ['o:suse:linux_enterprise_server', 'o:suse:suse_linux_enterprise_server', 'o:novell:suse_linux_enterprise_server', 'o:opensuse_project:suse_linux_enterprise_server', 'o:opensuse:suse_linux_enterprise_server'];

/**
 * "Windows Server 2019 (LTSC)" → "2019"; "Windows Server 2012 R2 (LTSC)" → "2012 R2"; the service
 * pack goes: "Windows Server 2008 R2 SP1 (LTSC)" → "2008 R2", "Windows Server 2003 SP2" → "2003"
 * (the newest service pack comes first and takes the label; the older ones share it and are left out).
 */
function windowsServerLabel(release) {
  const cleaned = cleanLabel(release.label, release.name);
  return cleaned.replace(/^Windows Server\s+/i, '').replace(/\s+SP\d+$/i, '') || cleaned;
}

/**
 * The build every number of a release starts with, by label (`builds` of an entry): the prefix of its
 * version, which tells an exact number of 2019 (`10.0.17763.5329`) from one of 2022.
 */
const WINDOWS_SERVER_BUILDS = {
  2025: '10.0.26100', 2022: '10.0.20348', 2019: '10.0.17763', 2016: '10.0.14393', '2012 R2': '6.3', 2012: '6.2',
  '2008 R2': '6.1', 2008: '6.0', 2003: '5.2', 2000: '5.0',
};

/** The long-term releases only: the semi-annual (`1809-sac`) and annual (`23h2-ac`) channels are left out. */
function windowsServerRelease(release) {
  return !/-(sac|ac)$/i.test(String(release.name));
}

/** The LTS releases only: endoflife.date marks them `isLts`. */
function ubuntuRelease(release) {
  return release.isLts === true;
}

/** "22.04 'Jammy Jellyfish' (LTS)" → "22.04 LTS". */
function ubuntuLabel(release) {
  return `${release.name} LTS`;
}

/** "12 (Bookworm)" stays, parentheses included: cleanLabel would leave "12". */
function debianLabel(release) {
  const raw = String(release.label ?? '').replace(/\s+/g, ' ').trim();
  return raw || String(release.name);
}

/** endoflife.date names a service pack "15.5": "15 SP5", "11.4" → "11 SP4"; "15.0" → "15", "12.0" → "12". */
function slesLabel(release) {
  const match = /^(\d+)\.(\d+)$/.exec(String(release.name));
  if (match) return match[2] === '0' ? match[1] : `${match[1]} SP${Number(match[2])}`;
  return cleanLabel(release.label, release.name);
}

/** "2" and "2023" stay. "AMI 2018.03" → "2018.03". */
function amazonLinuxLabel(release) {
  return cleanLabel(release.label, release.name).replace(/^AMI\s+/i, '');
}

/** "7.3 TL4" (name `7.3.4`) → "7.3". The version key is that label, so the next technology level updates it. */
function aixLabel(release) {
  const match = /^(\d+\.\d+)\.\d+$/.exec(String(release.name));
  if (match) return match[1];
  return cleanLabel(release.label, release.name);
}

/**
 * "11.4" stays. The first Solaris 11 release is named "11": a one-segment label would cover every
 * 11.x criterion, including 11.4. Stored "11.0".
 */
function solarisLabel(release) {
  const cleaned = cleanLabel(release.label, release.name);
  return cleaned === '11' ? '11.0' : cleaned;
}

/** The numbered releases only: the `stable/15` branches (named `15`) are left out. */
function freebsdRelease(release) {
  return /^\d+\.\d+$/.test(String(release.name));
}

/** "releng/15.2" (name `15.2`) → "15.2". */
function freebsdLabel(release) {
  return String(release.name);
}

/** "66" (name `0.66`) → "0.66", the number the CVE use. */
function metabaseLabel(release) {
  return String(release.name);
}

const ACRONIS_PANELS = 'Verified on 2026-12-29: the NVD files the cPanel, Plesk and DirectAdmin modules under one product (a:acronis:acronis_backup), and each has its own version numbers. The CVE.org name tells them apart.';

const PRODUCTS = [
  // Operating systems (lot T3). CPE identifiers checked at the NVD (lot V3). Windows Server is one
  // product per long-term release from 2003 (the build is not `cpe_version`: the year rule matches the
  // release). The others keep the version `cpeVersionOf` already derives. SLES: see SLES_CPE.
  // RHEL, Debian, Oracle Linux, AlmaLinux, Rocky Linux, CentOS and SLES are matched on the major, Ubuntu
  // on YY.MM, AIX, IBM i and Solaris on the two-segment branch (`VERSION_PRECISION` in
  // vulnerability-rules.ts, `matchSegments` in catalog-releases.ts): a version typed 9.4, 22.04.3 LTS,
  // 7.3.2 or 11.4.2 still meets the branch the NVD publishes (9.0, 22.04, 7.3.0, 11.4).
  // Rocky Linux: endoflife.date publishes `o:rocky:rocky`, which the NVD does not use.
  // October 2026: RHEL 4 to 7 also come as the Server, Workstation and Desktop editions (about 1 900 CVE
  // each); the support channels (EUS, AUS, TUS, ELS, RHUI, supplementary) are left out. Windows Server
  // also comes as `o:microsoft:windows_server` with the release as version (`2022`, 302 CVE).
  // RHEL 8 and 9 AppStream CVE carry only `a:redhat:enterprise_linux`. The matching compares that
  // form on the major, as it does for `o:` (`VERSION_PRECISION`).
  { key: 'windows-server', slug: 'windows-server', name: 'Windows Server', editor: 'Microsoft', family: 'operating_system', cpe: ['o:microsoft:windows_server_2003', 'o:microsoft:windows_server_2008', 'o:microsoft:windows_server_2012', 'o:microsoft:windows_server_2016', 'o:microsoft:windows_server_2019', 'o:microsoft:windows_server_2022', 'o:microsoft:windows_server_2025', 'o:microsoft:windows_server'], versionLabel: windowsServerLabel, keepRelease: windowsServerRelease, builds: WINDOWS_SERVER_BUILDS },
  { key: 'ubuntu', slug: 'ubuntu', name: 'Ubuntu', editor: 'Canonical', family: 'operating_system', cpe: ['o:canonical:ubuntu_linux'], security_tracker: 'https://ubuntu.com/security/cves', versionLabel: ubuntuLabel, keepRelease: ubuntuRelease },
  { key: 'rhel', slug: 'rhel', name: 'Red Hat Enterprise Linux', editor: 'Red Hat', family: 'operating_system', cpe: ['a:redhat:enterprise_linux', 'o:redhat:enterprise_linux', 'o:redhat:enterprise_linux_desktop', 'o:redhat:enterprise_linux_server', 'o:redhat:enterprise_linux_workstation'], security_tracker: 'https://access.redhat.com/security/security-updates/cve' },
  { key: 'debian', slug: 'debian', name: 'Debian', editor: 'Debian', family: 'operating_system', cpe: ['o:debian:debian_linux'], security_tracker: 'https://security-tracker.debian.org/tracker/', versionLabel: debianLabel },
  { key: 'sles', slug: 'sles', name: 'SUSE Linux Enterprise Server', editor: 'SUSE', family: 'operating_system', cpe: SLES_CPE, cpeExclude: ['o:suse:sles'], security_tracker: 'https://www.suse.com/security/cve/', versionLabel: slesLabel },
  { key: 'rocky-linux', slug: 'rocky-linux', name: 'Rocky Linux', editor: 'Rocky Enterprise Software Foundation', family: 'operating_system', cpe: ['o:resf:rocky_linux'], cpeExclude: ['o:rocky:rocky'], security_tracker: 'https://errata.rockylinux.org/' },
  { key: 'almalinux', slug: 'almalinux', name: 'AlmaLinux', editor: 'AlmaLinux OS Foundation', family: 'operating_system', cpe: ['o:almalinux:almalinux'], security_tracker: 'https://errata.almalinux.org/' },
  { key: 'oracle-linux', slug: 'oracle-linux', name: 'Oracle Linux', editor: 'Oracle', family: 'operating_system', cpe: ['o:oracle:linux'], security_tracker: 'https://linux.oracle.com/security/' },
  // CentOS has no vendor vulnerability page left (centos.org/security is gone).
  { key: 'centos', slug: 'centos', name: 'CentOS', editor: 'The CentOS Project', family: 'operating_system', cpe: ['o:centos:centos'] },
  // endoflife.date, October 2026. Amazon Linux: endoflife.date also publishes `o:amazon:linux`, which names no CVE.
  // Solaris 10 stays in the catalog (extended support through 2027), so the Sun identifier is kept with it.
  { key: 'amazon-linux', slug: 'amazon-linux', name: 'Amazon Linux', editor: 'Amazon Web Services', family: 'operating_system', cpe: ['o:amazon:amazon_linux'], cpeExclude: ['o:amazon:linux'], security_tracker: 'https://alas.aws.amazon.com/', versionLabel: amazonLinuxLabel },
  { key: 'alpine-linux', slug: 'alpine-linux', name: 'Alpine Linux', editor: 'Alpine', family: 'operating_system', cpe: ['o:alpinelinux:alpine_linux'], security_tracker: 'https://security.alpinelinux.org/' },
  // AIX, IBM i and Solaris publish their CVE under the product identifiers. No distributor tracker page.
  { key: 'ibm-aix', slug: 'ibm-aix', name: 'IBM AIX', editor: 'IBM', family: 'operating_system', cpe: ['o:ibm:aix'], versionLabel: aixLabel },
  { key: 'ibm-i', slug: 'ibm-i', name: 'IBM i', editor: 'IBM', family: 'operating_system', cpe: ['o:ibm:i', 'a:ibm:i'] },
  { key: 'oracle-solaris', slug: 'oracle-solaris', name: 'Oracle Solaris', editor: 'Oracle', family: 'operating_system', cpe: ['o:oracle:solaris', 'a:oracle:solaris', 'o:sun:solaris'], versionLabel: solarisLabel },
  // Databases
  { key: 'mssqlserver', slug: 'mssqlserver', name: 'Microsoft SQL Server', editor: 'Microsoft', family: 'database', cpe: ['a:microsoft:sql_server_2016', 'a:microsoft:sql_server_2017', 'a:microsoft:sql_server_2019', 'a:microsoft:sql_server_2022', 'a:microsoft:sql_server_2025'] },
  { key: 'oracle-database', slug: 'oracle-database', name: 'Oracle Database', editor: 'Oracle', family: 'database', cpe: ['a:oracle:database', 'a:oracle:database_server'], cpeVersion: 'label' },
  { key: 'postgresql', slug: 'postgresql', name: 'PostgreSQL', editor: 'PostgreSQL Global Development Group', family: 'database' },
  { key: 'mysql', slug: 'mysql', name: 'MySQL', editor: 'Oracle', family: 'database', cpe: ['a:mysql:mysql'] },
  { key: 'mariadb', slug: 'mariadb', name: 'MariaDB', editor: 'MariaDB Foundation', family: 'database' },
  { key: 'mongodb', slug: 'mongodb', name: 'MongoDB', editor: 'MongoDB', family: 'database', cpeExclude: ['a:mongodb-org-server:mongodb-org-server'] },
  { key: 'redis', slug: 'redis', name: 'Redis', editor: 'Redis', family: 'database', cpe: ['a:redislabs:redis'] },
  { key: 'valkey', slug: 'valkey', name: 'Valkey', editor: 'Linux Foundation', family: 'database' },
  { key: 'ibm-db2', slug: 'ibm-db2', name: 'IBM Db2', editor: 'IBM', family: 'database' },
  { key: 'elasticsearch', slug: 'elasticsearch', name: 'Elasticsearch', editor: 'Elastic', family: 'database' },
  { key: 'opensearch', slug: 'opensearch', name: 'OpenSearch', editor: 'OpenSearch Project', family: 'database', cpe: ['a:amazon:opensearch_security'] },
  { key: 'apache-cassandra', slug: 'apache-cassandra', name: 'Apache Cassandra', editor: 'Apache Software Foundation', family: 'database' },
  { key: 'influxdb', slug: 'influxdb', name: 'InfluxDB', editor: 'InfluxData', family: 'database' },
  { key: 'couchbase-server', slug: 'couchbase-server', name: 'Couchbase Server', editor: 'Couchbase', family: 'database' },
  { key: 'neo4j', slug: 'neo4j', name: 'Neo4j', editor: 'Neo4j', family: 'database' },
  { key: 'clickhouse', slug: 'clickhouse', name: 'ClickHouse', editor: 'ClickHouse', family: 'database', cpe: ['a:clickhouse:clickhouse'] },
  { key: 'memcached', slug: 'memcached', name: 'Memcached', editor: 'Memcached', family: 'database' },
  // Managed services: `subscribed` alone would be SaaS. They run in the public cloud.
  // RDS for MariaDB and Aurora MySQL each name one CVE (CVE-2026-3494). Kept.
  { key: 'amazon-rds-postgresql', slug: 'amazon-rds-postgresql', name: 'Amazon RDS for PostgreSQL', editor: 'AWS', family: 'database', mode: 'subscribed', hosting_type: 'public_cloud', noCpe: 'Verified on 2026-10-20: the NVD names no CVE under an Amazon RDS for PostgreSQL product. a:amazon:relational_database_service holds one CVE, CVE-2026-3494, with a MariaDB version (10.11.15) and no PostgreSQL entry.' },
  { key: 'amazon-rds-mysql', slug: 'amazon-rds-mysql', name: 'Amazon RDS for MySQL', editor: 'AWS', family: 'database', mode: 'subscribed', hosting_type: 'public_cloud', noCpe: 'Verified on 2026-10-20: the NVD names no CVE under an Amazon RDS for MySQL product. a:amazon:relational_database_service is the RDS for MariaDB entry (CVE-2026-3494, MariaDB 10.11.15).' },
  { key: 'amazon-rds-mariadb', slug: 'amazon-rds-mariadb', name: 'Amazon RDS for MariaDB', editor: 'AWS', family: 'database', mode: 'subscribed', hosting_type: 'public_cloud', cpe: ['a:amazon:relational_database_service'] },
  { key: 'amazon-aurora-postgresql', slug: 'amazon-aurora-postgresql', name: 'Amazon Aurora PostgreSQL', editor: 'AWS', family: 'database', mode: 'subscribed', hosting_type: 'public_cloud', noCpe: 'Verified on 2026-10-20: the NVD names no CVE under an Amazon Aurora PostgreSQL product. a:amazon:aurora_postgresql does not exist.' },
  { key: 'amazon-aurora-mysql', slug: 'amazon-aurora-mysql', name: 'Amazon Aurora MySQL', editor: 'AWS', family: 'database', mode: 'subscribed', hosting_type: 'public_cloud', cpe: ['a:amazon:aurora_mysql'] },
  { key: 'azure-database-for-postgresql', slug: 'azure-database-for-postgresql', name: 'Azure Database for PostgreSQL', editor: 'Microsoft', family: 'database', mode: 'subscribed', hosting_type: 'public_cloud', cpe: ['a:microsoft:azure_database_for_postgresql_flexible_server'] },
  { key: 'azure-database-for-mysql', slug: 'azure-database-for-mysql', name: 'Azure Database for MySQL', editor: 'Microsoft', family: 'database', mode: 'subscribed', hosting_type: 'public_cloud', noCpe: 'Verified on 2026-10-20: the NVD names no CVE under an Azure Database for MySQL product. a:microsoft:azure_database_for_mysql and a:microsoft:azure_database_for_mysql_flexible_server do not exist.' },
  { key: 'amazon-elasticache-redis', slug: 'amazon-elasticache-redis', name: 'Amazon ElastiCache (Redis OSS / Valkey)', editor: 'AWS', family: 'database', mode: 'subscribed', hosting_type: 'public_cloud', noCpe: 'Verified on 2026-10-20: the NVD names no CVE under an Amazon ElastiCache product. a:amazon:elasticache does not exist.' },
  { key: 'amazon-documentdb', slug: 'amazon-documentdb', name: 'Amazon DocumentDB', editor: 'AWS', family: 'database', mode: 'subscribed', hosting_type: 'public_cloud', noCpe: 'Verified on 2026-10-20: the NVD names no CVE under an Amazon DocumentDB product. a:amazon:documentdb does not exist; the only dictionary entry is a:amazon:documentdb_mcp_server, a client tool.' },
  { key: 'amazon-opensearch', slug: 'amazon-opensearch', name: 'Amazon OpenSearch Service', editor: 'AWS', family: 'database', mode: 'subscribed', hosting_type: 'public_cloud', noCpe: 'Verified on 2026-10-20: the NVD names no CVE under an Amazon OpenSearch Service product. a:amazon:opensearch_service does not exist, and a:amazon:opensearch (11 CVE) is the family of OpenSearch client libraries.' },
  { key: 'apache-spark', slug: 'apache-spark', name: 'Apache Spark', editor: 'ASF', family: 'database', cpe: ['a:apache:spark'] },
  { key: 'solr', slug: 'solr', name: 'Apache Solr', editor: 'ASF', family: 'database', cpe: ['a:apache:solr'] },
  // Application servers
  { key: 'tomcat', slug: 'tomcat', name: 'Apache Tomcat', editor: 'Apache Software Foundation', family: 'application_server' },
  { key: 'eclipse-jetty', slug: 'eclipse-jetty', name: 'Eclipse Jetty', editor: 'Eclipse Foundation', family: 'application_server', cpe: ['a:mortbay:jetty'] },
  { key: 'redhat-jboss-eap', slug: 'redhat-jboss-eap', name: 'Red Hat JBoss EAP', editor: 'Red Hat', family: 'application_server', cpe: ['a:redhat:jboss_enterprise_application_platform'] },
  { key: 'wordpress', slug: 'wordpress', name: 'WordPress', editor: 'WordPress', family: 'application_server', cpe: ['a:wordpress:wordpress'] },
  { key: 'drupal', slug: 'drupal', name: 'Drupal', editor: 'Drupal', family: 'application_server', cpe: ['a:drupal:drupal'] },
  // Web servers and proxies
  { key: 'apache-http-server', slug: 'apache-http-server', name: 'Apache HTTP Server', editor: 'Apache Software Foundation', family: 'web_server' },
  // The NVD files the nginx CVE under `f5:nginx` since F5 took it over; `nginx:nginx` keeps two of
  // 2009 and `igor_sysoev:nginx` none, so neither is added.
  { key: 'nginx', slug: 'nginx', name: 'NGINX', editor: 'F5', family: 'web_server' },
  { key: 'haproxy', slug: 'haproxy', name: 'HAProxy', editor: 'HAProxy Technologies', family: 'web_server' },
  { key: 'traefik', slug: 'traefik', name: 'Traefik', editor: 'Traefik Labs', family: 'web_server', cpe: ['a:containous:traefik'] },
  { key: 'caddy', slug: 'caddy', name: 'Caddy', editor: 'Caddy', family: 'web_server', cpe: ['a:caddy_project:caddy'] },
  { key: 'squid', slug: 'squid', name: 'Squid', editor: 'Squid Cache', family: 'web_server' },
  { key: 'envoy', slug: 'envoy', name: 'Envoy', editor: 'CNCF', family: 'web_server', cpe: ['a:envoyproxy:envoy'] },
  // Hypervisors and virtualisation management
  // ESXi is an operating system for the NVD (`o:vmware:esxi`; `a:vmware:esxi` holds CVE of 2011 at
  // the latest, and `o:vmware:esx` the former ESX, 4.1 and before). ESXi and vCenter Server share the
  // numbers of their releases and never those of their updates: one entry each. `vsphere` joined them:
  // it keeps both identifiers for the workspaces that follow it.
  { key: 'esxi', slug: 'esxi', name: 'VMware ESXi', editor: 'Broadcom', family: 'hypervisor' },
  { key: 'vcenter', slug: 'vcenter', name: 'VMware vCenter Server', editor: 'Broadcom', family: 'hypervisor' },
  { key: 'vsphere', slug: 'vcenter', name: 'VMware vSphere', editor: 'Broadcom', family: 'hypervisor', cpe: ['o:vmware:esxi'], splitInto: ['esxi', 'vcenter'] },
  { key: 'nutanix-prism', slug: 'nutanix-prism', name: 'Nutanix Prism', editor: 'Nutanix', family: 'hypervisor', noCpe: 'Verified on 2026-10-20: a:nutanix:prism is in the CPE dictionary and names no CVE. CVE-2026-84731 (Prism Element) has no CPE criterion.' },
  { key: 'ovirt', slug: 'ovirt', name: 'oVirt', editor: 'oVirt', family: 'hypervisor', cpe: ['a:ovirt:ovirt', 'a:ovirt:ovirt-engine', 'a:redhat:ovirt-engine'] },
  { key: 'citrix-vad', slug: 'citrix-vad', name: 'Citrix Virtual Apps and Desktops', editor: 'Citrix', family: 'hypervisor', cpe: ['a:citrix:virtual_apps_and_desktops'] },
  { key: 'proxmox-ve', slug: 'proxmox-ve', name: 'Proxmox VE', editor: 'Proxmox', family: 'hypervisor', cpe: ['a:proxmox:virtual_environment'] },
  { key: 'xcp-ng', slug: 'xcp-ng', name: 'XCP-ng', editor: 'Vates', family: 'hypervisor', noCpe: 'Verified on 2026-10-20: the NVD has no XCP-ng product (a:vates:xcp-ng, o:vates:xcp-ng and a:xcp-ng:xcp-ng do not exist). a:xen:xen names 7 CVE, the newest CVE-2014-5148, and does not follow the XCP-ng versions.' },
  { key: 'nutanix-aos', slug: 'nutanix-aos', name: 'Nutanix AOS', editor: 'Nutanix', family: 'hypervisor', noCpe: 'Verified on 2026-10-20: o:nutanix:aos is in the CPE dictionary (one name, no version) and names no CVE. a:nutanix:aos does not exist. o:nutanix:ahv names 16 CVE, the newest CVE-2021-1087 (2021-04-29), and is the hypervisor, not AOS.' },
  // Horizon 8 is a calendar version at endoflife.date (`8.2606`). The NVD stops at 7.13 (CVE-2022-22964): the identifiers are kept, and those 8.x versions do not meet the old numbers.
  { key: 'horizon', slug: 'horizon', name: 'Omnissa Horizon', editor: 'Omnissa', family: 'hypervisor', cpe: ['a:vmware:horizon', 'a:vmware:horizon_view'] },
  { key: 'vmware-cloud-foundation', slug: 'vmware-cloud-foundation', name: 'VMware Cloud Foundation', editor: 'Broadcom', family: 'hypervisor', cpe: ['a:vmware:cloud_foundation', 'o:vmware:cloud_foundation'] },
  // Containers
  { key: 'kubernetes', slug: 'kubernetes', name: 'Kubernetes', editor: 'Cloud Native Computing Foundation', family: 'container' },
  { key: 'docker-engine', slug: 'docker-engine', name: 'Docker Engine', editor: 'Docker', family: 'container', cpe: ['a:docker:docker', 'a:mobyproject:moby'] },
  { key: 'containerd', slug: 'containerd', name: 'containerd', editor: 'Cloud Native Computing Foundation', family: 'container' },
  { key: 'podman', slug: 'podman', name: 'Podman', editor: 'Red Hat', family: 'container' },
  { key: 'red-hat-openshift', slug: 'red-hat-openshift', name: 'Red Hat OpenShift', editor: 'Red Hat', family: 'container', cpe: ['a:redhat:openshift_container_platform', 'o:redhat:openshift'] },
  { key: 'rancher', slug: 'rancher', name: 'Rancher', editor: 'SUSE', family: 'container', cpe: ['a:rancher:rancher'] },
  { key: 'harbor', slug: 'harbor', name: 'Harbor', editor: 'Cloud Native Computing Foundation', family: 'container' },
  { key: 'istio', slug: 'istio', name: 'Istio', editor: 'CNCF', family: 'container', cpe: ['a:istio:istio'] },
  { key: 'amazon-eks', slug: 'amazon-eks', name: 'Amazon EKS', editor: 'Amazon Web Services', family: 'container', mode: 'subscribed', hosting_type: 'public_cloud', noCpe: 'Verified on 2026-10-20: the NVD names no CVE under an Amazon EKS product. a:amazon:eks and a:amazon:elastic_kubernetes_service do not exist, and CVE-2026-86831 (the EKS Network Policy Agent) has no CPE criterion.' },
  // 11 CVE on 2026-10-20, the newest CVE-2026-50516. The version is `-` (the whole service), except two platform dates.
  { key: 'azure-kubernetes-service', slug: 'azure-kubernetes-service', name: 'Azure Kubernetes Service', editor: 'Microsoft', family: 'container', mode: 'subscribed', hosting_type: 'public_cloud', cpe: ['a:microsoft:azure_kubernetes_service'] },
  { key: 'google-kubernetes-engine', slug: 'google-kubernetes-engine', name: 'Google Kubernetes Engine', editor: 'Google', family: 'container', mode: 'subscribed', hosting_type: 'public_cloud', noCpe: 'Verified on 2026-10-20: a:google:kubernetes_engine holds CVE-2019-5736 (runc, every version) and CVE-2019-10365 (the Jenkins plugin, up to 0.6.2). a:google:gke does not exist.' },
  // Directory and identity
  { key: 'active-directory', slug: null, name: 'Active Directory', editor: 'Microsoft', family: 'directory', noCpe: 'Verified on 2026-10-20: its CVE are filed under Windows Server, which carries its identifiers. a:microsoft:active_directory names one vulnerable criterion, CVE-2013-1282; the two 2022 matches are an IBM plug-in. a:microsoft:active_directory_domain_services does not exist.' },
  // entra_id (14 CVE, CVE-2026-83941), the former azure_active_directory (6 CVE, CVE-2026-50481) and the
  // provisioning service (2 CVE, CVE-2026-59115). The version is `-`.
  { key: 'entra-id', slug: null, name: 'Microsoft Entra ID', editor: 'Microsoft', family: 'directory', mode: 'subscribed', cpe: ['a:microsoft:azure_active_directory', 'a:microsoft:entra_id', 'a:microsoft:entra_provisioning_service'] },
  { key: 'keycloak', slug: 'keycloak', name: 'Keycloak', editor: 'Red Hat', family: 'directory' },
  { key: 'samba', slug: 'samba', name: 'Samba', editor: 'Samba Team', family: 'directory', cpe: ['a:samba:samba'] },
  { key: 'authentik', slug: 'authentik', name: 'authentik', editor: 'Authentik Security', family: 'directory' },
  // Messaging
  { key: 'msexchange', slug: 'msexchange', name: 'Microsoft Exchange Server', editor: 'Microsoft', family: 'messaging', cpe: ['a:microsoft:exchange_server_subscription_edition'], cpeVersions: [[/^subscription edition\b/i, '15.2']] },
  { key: 'rabbitmq', slug: 'rabbitmq', name: 'RabbitMQ', editor: 'Broadcom', family: 'messaging', cpe: ['a:broadcom:rabbitmq_server'] },
  { key: 'apache-kafka', slug: 'apache-kafka', name: 'Apache Kafka', editor: 'Apache Software Foundation', family: 'messaging' },
  { key: 'apache-activemq', slug: 'apache-activemq', name: 'Apache ActiveMQ', editor: 'Apache Software Foundation', family: 'messaging' },
  { key: 'apache-artemis', slug: 'apache-artemis', name: 'Apache ActiveMQ Artemis', editor: 'Apache Software Foundation', family: 'messaging', cpe: ['a:apache:artemis'] },
  { key: 'ibm-mq', slug: 'ibm-mq', name: 'IBM MQ', editor: 'IBM', family: 'messaging', cpe: ['a:ibm:websphere_mq'] },
  { key: 'postfix', slug: 'postfix', name: 'Postfix', editor: 'Postfix', family: 'messaging' },
  { key: 'dovecot', slug: 'dovecot', name: 'Dovecot', editor: 'Open-Xchange', family: 'messaging', cpe: ['a:open-xchange:dovecot'] },
  { key: 'amazon-msk', slug: 'amazon-msk', name: 'Amazon MSK', editor: 'AWS', family: 'messaging', mode: 'subscribed', hosting_type: 'public_cloud', noCpe: 'Verified on 2026-10-20: the NVD names no CVE under an Amazon MSK product. a:amazon:msk and a:amazon:managed_streaming_for_apache_kafka do not exist.' },
  { key: 'exim', slug: 'exim', name: 'Exim', editor: 'Exim', family: 'messaging', cpe: ['a:exim:exim'] },
  { key: 'proxmox-mail-gateway', slug: 'proxmox-mail-gateway', name: 'Proxmox Mail Gateway', editor: 'Proxmox', family: 'messaging', cpe: ['a:proxmox:proxmox_mail_gateway'] },
  // Integration
  { key: 'mulesoft-runtime', slug: 'mulesoft-runtime', name: 'MuleSoft Mule runtime', editor: 'Salesforce', family: 'integration', cpe: ['a:mulesoft:mule_runtime', 'a:salesforce:mule'] },
  { key: 'apache-nifi', slug: 'apache-nifi', name: 'Apache NiFi', editor: 'Apache Software Foundation', family: 'integration' },
  { key: 'kong-gateway', slug: 'kong-gateway', name: 'Kong Gateway', editor: 'Kong', family: 'integration' },
  { key: 'apache-apisix', slug: 'apache-apisix', name: 'Apache APISIX', editor: 'Apache Software Foundation', family: 'integration' },
  { key: 'apache-airflow', slug: 'apache-airflow', name: 'Apache Airflow', editor: 'ASF', family: 'integration', cpe: ['a:apache:airflow'] },
  { key: 'zookeeper', slug: 'zookeeper', name: 'Apache ZooKeeper', editor: 'ASF', family: 'integration', cpe: ['a:apache:zookeeper'] },
  // Backup
  { key: 'veeam-backup-and-replication', slug: 'veeam-backup-and-replication', name: 'Veeam Backup & Replication', editor: 'Veeam', family: 'backup', cpe: ['a:veeam:veeam_backup_\\&_replication'] },
  { key: 'veeam-backup-for-microsoft-365', slug: 'veeam-backup-for-microsoft-365', name: 'Veeam Backup for Microsoft 365', editor: 'Veeam', family: 'backup', noCpe: 'Verified on 2026-10-20: the NVD names no CVE under a Veeam Backup for Microsoft 365 product. a:veeam:backup_for_microsoft_365 and a:veeam:backup_for_microsoft_office_365 do not exist.' },
  { key: 'commvault', slug: 'commvault', name: 'Commvault', editor: 'Commvault', family: 'backup' },
  { key: 'proxmox-backup-server', slug: 'proxmox-backup-server', name: 'Proxmox Backup Server', editor: 'Proxmox', family: 'backup', cpe: ['a:proxmox:backup_server'] },
  { key: 'vmware-srm', slug: 'vmware-srm', name: 'VMware Live Site Recovery', editor: 'Broadcom', family: 'backup', noCpe: 'Verified on 2026-10-20: the NVD names no CVE under a VMware Site Recovery Manager product. a:vmware:site_recovery_manager and a:vmware:srm do not exist, and no keyword search of the CPE dictionary finds the product.' },
  { key: 'zerto', slug: 'zerto', name: 'Zerto', editor: 'HPE', family: 'backup', noCpe: 'Verified on 2026-10-20: the NVD names no CVE under a Zerto product. a:zerto:zerto_virtual_manager and a:hpe:zerto do not exist, and the CPE dictionary holds no Zerto entry.' },
  // No public lifecycle table (October 2026). The user types the versions.
  { key: 'rubrik-cdm', slug: null, name: 'Rubrik CDM', editor: 'Rubrik', family: 'backup', cpe: ['a:rubrik:cdm', 'a:rubrik:cloud_data_management'] },
  { key: 'cohesity-dataprotect', slug: null, name: 'Cohesity DataProtect', editor: 'Cohesity', family: 'backup', cpe: ['a:cohesity:cohesity_dataplatform', 'a:cohesity:dataplatform'] },
  // Monitoring
  { key: 'zabbix', slug: 'zabbix', name: 'Zabbix', editor: 'Zabbix', family: 'monitoring', cpe: ['a:zabbix:zabbix_server'] },
  { key: 'grafana', slug: 'grafana', name: 'Grafana', editor: 'Grafana Labs', family: 'monitoring' },
  { key: 'prometheus', slug: 'prometheus', name: 'Prometheus', editor: 'Cloud Native Computing Foundation', family: 'monitoring' },
  { key: 'checkmk', slug: 'checkmk', name: 'Checkmk', editor: 'Checkmk', family: 'monitoring', cpe: ['a:checkmk:checkmk', 'a:tribe29:checkmk'] },
  { key: 'centreon', slug: 'centreon', name: 'Centreon', editor: 'Centreon', family: 'monitoring', cpe: ['a:centreon:centreon_web', 'a:merethis:centreon'] },
  { key: 'icinga', slug: 'icinga', name: 'Icinga', editor: 'Icinga', family: 'monitoring' },
  { key: 'splunk', slug: 'splunk', name: 'Splunk Enterprise', editor: 'Splunk', family: 'monitoring' },
  { key: 'graylog', slug: 'graylog', name: 'Graylog', editor: 'Graylog', family: 'monitoring' },
  { key: 'veeam-one', slug: 'veeam-one', name: 'Veeam ONE', editor: 'Veeam', family: 'monitoring', cpe: ['a:veeam:one', 'h:veeam:one'] },
  { key: 'kibana', slug: 'kibana', name: 'Kibana', editor: 'Elastic', family: 'monitoring', cpe: ['a:elastic:kibana'] },
  { key: 'logstash', slug: 'logstash', name: 'Logstash', editor: 'Elastic', family: 'monitoring', cpe: ['a:elastic:logstash'] },
  { key: 'grafana-loki', slug: 'grafana-loki', name: 'Grafana Loki', editor: 'Grafana Labs', family: 'monitoring', cpe: ['a:grafana:loki'] },
  // No public lifecycle table (October 2026). The user types the versions.
  { key: 'prtg', slug: null, name: 'PRTG Network Monitor', editor: 'Paessler', family: 'monitoring', cpe: ['a:paessler:prtg_network_monitor'] },
  // Runtimes and frameworks
  { key: 'dotnet', slug: 'dotnet', name: '.NET', editor: 'Microsoft', family: 'runtime', cpe: ['a:microsoft:.net_core'] },
  { key: 'dotnetfx', slug: 'dotnetfx', name: '.NET Framework', editor: 'Microsoft', family: 'runtime', cpe: ['a:microsoft:.net_framework'] },
  { key: 'nodejs', slug: 'nodejs', name: 'Node.js', editor: 'OpenJS Foundation', family: 'runtime', cpe: ['a:joyent:node.js'] },
  { key: 'python', slug: 'python', name: 'Python', editor: 'Python Software Foundation', family: 'runtime' },
  { key: 'php', slug: 'php', name: 'PHP', editor: 'The PHP Group', family: 'runtime' },
  // October 2026: older spellings the NVD still files CVE under (Sun JDK and JRE: 395 and 426 CVE;
  // Joyent Node.js 2; OpenShift 2 as an operating system 8; Satellite 3; Veeam ONE as hardware 2).
  { key: 'oracle-jdk', slug: 'oracle-jdk', name: 'Oracle JDK', editor: 'Oracle', family: 'runtime', cpe: ['a:sun:jdk', 'a:sun:jre'] },
  { key: 'eclipse-temurin', slug: 'eclipse-temurin', name: 'Eclipse Temurin', editor: 'Eclipse Foundation', family: 'runtime', cpe: OPENJDK_CPE },
  { key: 'amazon-corretto', slug: 'amazon-corretto', name: 'Amazon Corretto', editor: 'Amazon Web Services', family: 'runtime', cpe: OPENJDK_CPE },
  { key: 'microsoft-build-of-openjdk', slug: 'microsoft-build-of-openjdk', name: 'Microsoft Build of OpenJDK', editor: 'Microsoft', family: 'runtime', cpe: OPENJDK_CPE },
  // The OpenJDK builds follow Temurin: Oracle's identifiers, plus the vendor's own name when the NVD has one.
  { key: 'azul-zulu', slug: 'azul-zulu', name: 'Azul Zulu', editor: 'Azul', family: 'runtime', cpe: ['a:azul:zulu', ...OPENJDK_CPE] },
  { key: 'bellsoft-liberica', slug: 'bellsoft-liberica', name: 'BellSoft Liberica JDK', editor: 'BellSoft', family: 'runtime', cpe: OPENJDK_CPE },
  { key: 'ibm-semeru-runtime', slug: 'ibm-semeru-runtime', name: 'IBM Semeru Runtime', editor: 'IBM', family: 'runtime', cpe: ['a:ibm:semeru_runtime', ...OPENJDK_CPE] },
  // Red Hat files its own build under these two identifiers, besides the Oracle ones the other builds share.
  { key: 'redhat-build-of-openjdk', slug: 'redhat-build-of-openjdk', name: 'Red Hat build of OpenJDK', editor: 'Red Hat', family: 'runtime', cpe: ['a:redhat:openjdk', 'a:redhat:openjdk_els', ...OPENJDK_CPE] },
  { key: 'spring-boot', slug: 'spring-boot', name: 'Spring Boot', editor: 'Broadcom', family: 'runtime', cpe: ['a:vmware:spring_boot'] },
  // Three successive publisher names. The Pivotal and SpringSource ones cover the versions up to 5.x.
  { key: 'spring-framework', slug: 'spring-framework', name: 'Spring Framework', editor: 'Broadcom', family: 'runtime', cpe: ['a:vmware:spring_framework', 'a:pivotal_software:spring_framework', 'a:springsource:spring_framework'] },
  { key: 'log4j', slug: 'log4j', name: 'Apache Log4j', editor: 'ASF', family: 'runtime', cpe: ['a:apache:log4j'] },
  { key: 'apache-struts', slug: 'apache-struts', name: 'Apache Struts', editor: 'ASF', family: 'runtime', cpe: ['a:apache:struts'] },
  { key: 'go', slug: 'go', name: 'Go', editor: 'Google', family: 'runtime' },
  { key: 'ruby', slug: 'ruby', name: 'Ruby', editor: 'Ruby', family: 'runtime' },
  { key: 'powershell', slug: 'powershell', name: 'PowerShell', editor: 'Microsoft', family: 'runtime', cpe: ['a:microsoft:powershell_core'] },
  // Storage
  { key: 'ceph', slug: 'ceph', name: 'Ceph', editor: 'Ceph Foundation', family: 'storage', cpe: ['a:ceph:ceph', 'a:linuxfoundation:ceph', 'a:redhat:ceph'] },
  { key: 'nutanix-files', slug: 'nutanix-files', name: 'Nutanix Files', editor: 'Nutanix', family: 'storage', noCpe: 'Verified on 2026-10-20: a:nutanix:files_storage is in the CPE dictionary and names no CVE. a:nutanix:files does not exist.' },
  { key: 'netapp-ontap', slug: 'netapp-ontap', name: 'NetApp ONTAP', editor: 'NetApp', family: 'storage', cpe: ['a:netapp:ontap', 'a:netapp:clustered_data_ontap', 'o:netapp:clustered_data_ontap'] },
  // The NVD only names TrueNAS CORE up to 13.0 (`truenas_firmware`, 3 CVE, newest CVE-2024-11946). The catalog follows 24.x and 25.x. Kept: the identifier names CVE.
  { key: 'truenas', slug: 'truenas', name: 'TrueNAS', editor: 'iXsystems', family: 'storage', cpe: ['o:ixsystems:truenas_firmware'] },
  // No public lifecycle table (October 2026). The user types the versions. The Purity identifier keeps the escaped slash the NVD writes.
  { key: 'pure-purity-fa', slug: null, name: 'Pure Storage Purity//FA', editor: 'Pure Storage', family: 'storage', cpe: ['a:purestorage:purity\\/\\/fa', 'a:purestorage:purity'] },
  { key: 'hpe-alletra-nimble', slug: null, name: 'HPE Alletra 5000/6000 (NimbleOS)', editor: 'HPE', family: 'storage', cpe: ['o:hpe:nimbleos'] },
  // Network and security
  { key: 'hashicorp-vault', slug: 'hashicorp-vault', name: 'HashiCorp Vault', editor: 'HashiCorp', family: 'network_security' },
  { key: 'bind-9', slug: 'bind-9', name: 'BIND 9', editor: 'ISC', family: 'network', cpe: ['a:isc:bind'] },
  { key: 'opnsense', slug: 'opnsense', name: 'OPNsense', editor: 'Deciso', family: 'network_security' },
  { key: 'panos', slug: 'panos', name: 'Palo Alto PAN-OS', editor: 'Palo Alto Networks', family: 'network_security', cpe: ['o:paloaltonetworks:pan-os'] },
  { key: 'fortios', slug: 'fortios', name: 'FortiOS', editor: 'Fortinet', family: 'network_security', cpe: ['o:fortinet:fortios'] },
  { key: 'pangp', slug: 'pangp', name: 'Palo Alto GlobalProtect', editor: 'Palo Alto Networks', family: 'network_security', cpe: ['a:paloaltonetworks:globalprotect'] },
  { key: 'sns-firmware', slug: 'sns-firmware', name: 'Stormshield Network Security', editor: 'Stormshield', family: 'network_security', cpe: ['a:stormshield:stormshield_network_security', 'a:stormshield:network_security'] },
  // The community-edition label `7.9.103-ce` is the NVD version `7.9.103`. `traps` is the name before Cortex XDR.
  { key: 'cortex-xdr', slug: 'cortex-xdr', name: 'Cortex XDR agent', editor: 'Palo Alto Networks', family: 'network_security', cpe: ['a:paloaltonetworks:cortex_xdr_agent', 'a:paloaltonetworks:traps'], cpeVersions: [[/^7\.9\.103-ce$/i, '7.9.103']] },
  // BIG-IP keeps the modules that share one TMOS version: LTM, APM, ASM, Advanced WAF, AFM and DNS (`big-ip_dns` is the older DNS name, 14 CVE).
  { key: 'cisco-ios-xe', slug: 'cisco-ios-xe', name: 'Cisco IOS XE', editor: 'Cisco', family: 'network', cpe: ['o:cisco:ios_xe', 'a:cisco:ios_xe'] },
  { key: 'routeros', slug: 'routeros', name: 'MikroTik RouterOS', editor: 'MikroTik', family: 'network', cpe: ['o:mikrotik:routeros'] },
  { key: 'big-ip', slug: 'big-ip', name: 'F5 BIG-IP', editor: 'F5', family: 'network', cpe: ['a:f5:big-ip_local_traffic_manager', 'a:f5:big-ip_access_policy_manager', 'a:f5:big-ip_application_security_manager', 'a:f5:big-ip_advanced_web_application_firewall', 'a:f5:big-ip_advanced_firewall_manager', 'a:f5:big-ip_domain_name_system', 'a:f5:big-ip_dns'] },
  // No public lifecycle table (October 2026). The user types the versions.
  { key: 'aruba-aos-cx', slug: null, name: 'HPE Aruba Networking AOS-CX', editor: 'HPE', family: 'network', cpe: ['o:hpe:arubaos-cx'] },
  // Administration
  { key: 'ansible-automation-platform', slug: 'red-hat-ansible-automation-platform', name: 'Red Hat Ansible Automation Platform', editor: 'Red Hat', family: 'administration' },
  { key: 'puppet', slug: 'puppet', name: 'Puppet', editor: 'Perforce', family: 'administration', cpe: ['a:puppetlabs:puppet'] },
  { key: 'redhat-satellite', slug: 'redhat-satellite', name: 'Red Hat Satellite', editor: 'Red Hat', family: 'administration', cpe: ['a:redhat:satellite', 'o:redhat:satellite'] },
  { key: 'jenkins', slug: 'jenkins', name: 'Jenkins', editor: 'Jenkins', family: 'administration', cpe: ['a:cloudbees:jenkins'] },
  { key: 'gitlab', slug: 'gitlab', name: 'GitLab', editor: 'GitLab', family: 'administration', cpe: ['a:gitlab:gitlab'] },
  { key: 'jira-software', slug: 'jira-software', name: 'Jira Software', editor: 'Atlassian', family: 'administration', cpe: ['a:atlassian:jira', 'a:atlassian:jira_server', 'a:atlassian:jira_data_center', 'a:atlassian:jira_software_data_center'] },
  { key: 'jira-service-management', slug: 'jira-service-management', name: 'Jira Service Management', editor: 'Atlassian', family: 'administration', cpe: ['a:atlassian:jira_service_desk', 'a:atlassian:jira_service_management'] },
  { key: 'confluence', slug: 'confluence', name: 'Confluence', editor: 'Atlassian', family: 'administration', cpe: ['a:atlassian:confluence', 'a:atlassian:confluence_server', 'a:atlassian:confluence_data_center'] },
  { key: 'bitbucket', slug: 'bitbucket', name: 'Bitbucket', editor: 'Atlassian', family: 'administration', cpe: ['a:atlassian:bitbucket', 'a:atlassian:bitbucket_server', 'a:atlassian:bitbucket_data_center'] },
  // The NVD also files the Jenkins plug-in under `a:jfrog:artifactory`. Kept: the identifier names the product's CVE.
  { key: 'artifactory', slug: 'artifactory', name: 'JFrog Artifactory', editor: 'JFrog', family: 'administration', cpe: ['a:jfrog:artifactory'] },
  { key: 'nexus', slug: 'nexus', name: 'Sonatype Nexus Repository', editor: 'Sonatype', family: 'administration', cpe: ['a:sonatype:nexus_repository_manager'] },
  // SonarQube Server: the NVD stops at 10.x (10.6, CVE-2024-47911). The catalog follows the calendar versions (`2026.5`). The identifier is kept; those versions do not meet the old numbers.
  { key: 'sonarqube-server', slug: 'sonarqube-server', name: 'SonarQube Server', editor: 'SonarSource', family: 'administration', cpe: ['a:sonarsource:sonarqube'] },
  { key: 'terraform', slug: 'terraform', name: 'Terraform', editor: 'HashiCorp (IBM)', family: 'administration', cpe: ['a:hashicorp:terraform'] },
  { key: 'consul', slug: 'consul', name: 'HashiCorp Consul', editor: 'HashiCorp (IBM)', family: 'administration', cpe: ['a:hashicorp:consul'] },
  { key: 'chef-infra-server', slug: 'chef-infra-server', name: 'Chef Infra Server', editor: 'Progress', family: 'administration', cpe: ['a:progress:chef_infra_server'] },
  { key: 'salt', slug: 'salt', name: 'Salt', editor: 'Broadcom', family: 'administration', cpe: ['a:saltstack:salt'] },
  // ansible-core 2.12 to 2.21 does not match the NVD numbering: `ansible_engine` stops at 3.5, `ansible` at 2.10 and earlier.
  { key: 'ansible-core', slug: 'ansible-core', name: 'Ansible (core)', editor: 'Red Hat', family: 'administration', noCpe: 'Verified on 2026-10-20: a:redhat:ansible_engine (up to 3.5) and a:redhat:ansible (2.10 and earlier) do not follow the ansible-core 2.x versions the catalog keeps (2.12 to 2.21). a:redhat:ansible_core does not exist. a:ansible:ansible, which endoflife.date publishes, names one CVE from 2016 and no CPE name.' },
  { key: 'azure-devops-server', slug: 'azure-devops-server', name: 'Azure DevOps Server', editor: 'Microsoft', family: 'administration', cpe: ['o:microsoft:azure_devops_server'] },
  // SharePoint: the NVD still files 2019 and the build numbers `16.0.*` (newest CVE-2026-108452). Subscription Edition is `sharepoint_server` with version `-`, so a version cannot be matched. The identifiers are kept.
  { key: 'sharepoint', slug: 'sharepoint', name: 'SharePoint Server', editor: 'Microsoft', family: 'other', cpe: ['a:microsoft:sharepoint_server', 'a:microsoft:sharepoint_enterprise_server'] },
  // Maintained by Kadratis (backend/src/technologies/catalog/curated/). Identifiers checked against
  // the NVD on 2026-10-20 (planning/catalogue-enrichi/cpe.md, group B). `security` in those notes
  // is the family `network_security`. No entry excludes an identifier or goes without one.
  { key: 'check-point-gaia', slug: null, curated: true, name: 'Check Point Gaia (Quantum)', editor: 'Check Point', family: 'network_security', cpe: ['o:checkpoint:gaia_os', 'o:checkpoint:gaia', 'a:checkpoint:quantum_security_management', 'o:checkpoint:quantum_security_gateway_firmware', 'a:checkpoint:security_gateway'], cpeVersion: 'label' },
  { key: 'cisco-asa', slug: null, curated: true, name: 'Cisco Secure Firewall ASA', editor: 'Cisco', family: 'network_security', cpe: ['o:cisco:adaptive_security_appliance_software', 'a:cisco:adaptive_security_appliance_software'], cpeVersion: 'escaped-parens' },
  { key: 'cisco-ftd', slug: null, curated: true, name: 'Cisco Secure Firewall Threat Defense', editor: 'Cisco', family: 'network_security', cpe: ['a:cisco:secure_firewall_threat_defense', 'a:cisco:firepower_threat_defense', 'o:cisco:firepower_threat_defense'] },
  { key: 'sophos-firewall', slug: null, curated: true, name: 'Sophos Firewall (SFOS)', editor: 'Sophos', family: 'network_security', cpe: ['o:sophos:firewall_firmware', 'o:sophos:xg_firewall_firmware', 'o:sophos:sfos', 'a:sophos:firewall'] },
  { key: 'ivanti-connect-secure', slug: null, curated: true, name: 'Ivanti Connect Secure', editor: 'Ivanti', family: 'network_security', cpe: ['a:ivanti:connect_secure', 'a:pulsesecure:pulse_connect_secure'], cpeVersion: 'strip-x', cpeVersions: [[/^9\.1R\d+$/i, '9.1']] },
  { key: 'cisco-nx-os', slug: null, curated: true, name: 'Cisco NX-OS', editor: 'Cisco', family: 'network', cpe: ['o:cisco:nx-os', 'a:cisco:nx-os'], cpeVersion: 'escaped-parens' },
  { key: 'juniper-junos', slug: null, curated: true, name: 'Juniper Junos OS', editor: 'HPE Juniper Networking', family: 'network', cpe: ['o:juniper:junos', 'o:juniper:junos_os_evolved'] },
  { key: 'arista-eos', slug: null, curated: true, name: 'Arista EOS', editor: 'Arista Networks', family: 'network', cpe: ['o:arista:eos'], cpeVersion: 'strip-x' },
  { key: 'netscaler-adc', slug: null, curated: true, name: 'NetScaler ADC', editor: 'Cloud Software Group', family: 'network', cpe: ['a:citrix:netscaler_application_delivery_controller', 'a:citrix:netscaler_gateway', 'o:citrix:netscaler_application_delivery_controller_firmware', 'o:citrix:netscaler_gateway_firmware', 'a:citrix:application_delivery_controller', 'a:citrix:gateway', 'a:citrix:netscaler'] },
  { key: 'dell-powerstore', slug: null, curated: true, name: 'Dell PowerStore OS', editor: 'Dell Technologies', family: 'storage', cpe: ['o:dell:powerstoreos', 'o:dell:emc_powerstore_firmware'] },
  { key: 'dell-powerscale', slug: null, curated: true, name: 'Dell PowerScale OneFS', editor: 'Dell Technologies', family: 'storage', cpe: ['o:dell:powerscale_onefs', 'a:dell:powerscale_onefs', 'o:dell:emc_powerscale_onefs', 'o:emc:isilon_onefs', 'a:dell:emc_isilon_onefs'] },
  { key: 'dell-unity', slug: null, curated: true, name: 'Dell Unity OE', editor: 'Dell Technologies', family: 'storage', cpe: ['a:dell:unity_operating_environment', 'a:dell:emc_unity_operating_environment', 'a:dell:unity_xt_operating_environment', 'a:dell:emc_unity_xt_operating_environment', 'a:dell:unityvsa_operating_environment', 'a:dell:emc_unityvsa_operating_environment'] },
  { key: 'synology-dsm', slug: null, curated: true, name: 'Synology DSM', editor: 'Synology', family: 'storage', cpe: ['o:synology:diskstation_manager', 'a:synology:diskstation_manager'] },
  { key: 'veritas-netbackup', slug: null, curated: true, name: 'NetBackup', editor: 'Cohesity', family: 'backup', cpe: ['a:veritas:netbackup'] },
  { key: 'dell-data-domain', slug: null, curated: true, name: 'Dell PowerProtect DD (DD OS)', editor: 'Dell Technologies', family: 'backup', cpe: ['o:dell:data_domain_operating_system', 'o:dell:emc_data_domain_os', 'o:emc:data_domain_os'] },
  { key: 'oracle-weblogic', slug: null, curated: true, name: 'Oracle WebLogic Server', editor: 'Oracle', family: 'application_server', cpe: ['a:oracle:weblogic_server'], cpeVersion: 'strip-x' },
  { key: 'ibm-websphere', slug: null, curated: true, name: 'IBM WebSphere Application Server', editor: 'IBM', family: 'application_server', cpe: ['a:ibm:websphere_application_server'], cpeVersion: 'strip-x' },
  // December 2026: the products of endoflife.date an IT department runs on its servers. Left out:
  // devices and their systems, workstation software (browsers, office suites, desktop systems, media
  // players), front-end and application frameworks, build and package tools, desktop or hobby Linux
  // distributions, AI model lists, standards, and add-ons that follow another entry. AWS Lambda too: two
  // runtimes share a label once cleaned ("Java 17", "Java 17 (AL2023)") and end on different days.
  { key: 'freebsd', slug: 'freebsd', name: 'FreeBSD', editor: 'The FreeBSD Project', family: 'operating_system', security_tracker: 'https://www.freebsd.org/security/advisories/', versionLabel: freebsdLabel, keepRelease: freebsdRelease },
  { key: 'openbsd', slug: 'openbsd', name: 'OpenBSD', editor: 'The OpenBSD Project', family: 'operating_system', security_tracker: 'https://www.openbsd.org/errata.html' },
  { key: 'centos-stream', slug: 'centos-stream', name: 'CentOS Stream', editor: 'The CentOS Project', family: 'operating_system' },
  { key: 'opensuse', slug: 'opensuse', name: 'openSUSE Leap', editor: 'openSUSE Project', family: 'operating_system', security_tracker: 'https://www.suse.com/security/cve/' },
  { key: 'photon', slug: 'photon', name: 'VMware Photon OS', editor: 'Broadcom', family: 'operating_system', security_tracker: 'https://github.com/vmware/photon/wiki/Security-Advisories' },
  { key: 'suse-linux-micro', slug: 'suse-linux-micro', name: 'SUSE Linux Micro', editor: 'SUSE', family: 'operating_system', security_tracker: 'https://www.suse.com/security/cve/' },
  { key: 'apache-couchdb', slug: 'apache-couchdb', name: 'Apache CouchDB', editor: 'Apache Software Foundation', family: 'database' },
  { key: 'apache-hadoop', slug: 'apache-hadoop', name: 'Apache Hadoop', editor: 'Apache Software Foundation', family: 'database', cpeExclude: ['a:cloudera:hadoop'] },
  { key: 'hbase', slug: 'hbase', name: 'Apache HBase', editor: 'Apache Software Foundation', family: 'database' },
  { key: 'arangodb', slug: 'arangodb', name: 'ArangoDB', editor: 'ArangoDB', family: 'database' },
  { key: 'cockroachdb', slug: 'cockroachdb', name: 'CockroachDB', editor: 'Cockroach Labs', family: 'database', noCpe: 'Verified on 2026-12-26: the CPE dictionary of the NVD holds no CockroachDB entry.' },
  { key: 'etcd', slug: 'etcd', name: 'etcd', editor: 'Cloud Native Computing Foundation', family: 'database', cpe: ['a:etcd:etcd', 'a:redhat:etcd'] },
  { key: 'foundationdb', slug: 'foundationdb', name: 'FoundationDB', editor: 'Apple', family: 'database', noCpe: 'Verified on 2026-12-26: the CPE dictionary of the NVD holds no FoundationDB entry.' },
  { key: 'tarantool', slug: 'tarantool', name: 'Tarantool', editor: 'Tarantool', family: 'database' },
  { key: 'vitess', slug: 'vitess', name: 'Vitess', editor: 'Cloud Native Computing Foundation', family: 'database' },
  { key: 'apache-flink', slug: 'apache-flink', name: 'Apache Flink', editor: 'Apache Software Foundation', family: 'database' },
  { key: 'amazon-elasticsearch', slug: 'amazon-elasticsearch', name: 'Amazon Elasticsearch Service', editor: 'AWS', family: 'database', mode: 'subscribed', hosting_type: 'public_cloud', noCpe: 'Verified on 2026-12-26: a:amazon:elasticsearch_service does not exist and the NVD names no CVE under this service.' },
  { key: 'amazon-neptune', slug: 'amazon-neptune', name: 'Amazon Neptune', editor: 'AWS', family: 'database', mode: 'subscribed', hosting_type: 'public_cloud', noCpe: 'Verified on 2026-12-26: a:amazon:neptune does not exist and the CPE dictionary holds no Neptune entry.' },
  { key: 'coldfusion', slug: 'coldfusion', name: 'Adobe ColdFusion', editor: 'Adobe', family: 'application_server' },
  { key: 'craft-cms', slug: 'craft-cms', name: 'Craft CMS', editor: 'Pixel & Tonic', family: 'application_server' },
  { key: 'joomla', slug: 'joomla', name: 'Joomla!', editor: 'Open Source Matters', family: 'application_server' },
  { key: 'typo3', slug: 'typo3', name: 'TYPO3', editor: 'TYPO3 Association', family: 'application_server' },
  { key: 'umbraco', slug: 'umbraco', name: 'Umbraco CMS', editor: 'Umbraco', family: 'application_server' },
  { key: 'concrete-cms', slug: 'concrete-cms', name: 'Concrete CMS', editor: 'PortlandLabs', family: 'application_server', cpe: ['a:concrete5:concrete5'] },
  { key: 'contao', slug: 'contao', name: 'Contao', editor: 'Contao Association', family: 'application_server' },
  { key: 'plone', slug: 'plone', name: 'Plone', editor: 'Plone Foundation', family: 'application_server' },
  { key: 'magento', slug: 'magento', name: 'Adobe Commerce (Magento)', editor: 'Adobe', family: 'application_server', cpe: ['a:adobe:commerce', 'a:adobe:magento', 'a:adobe:magento_open_source'] },
  { key: 'shopware', slug: 'shopware', name: 'Shopware', editor: 'shopware AG', family: 'application_server' },
  { key: 'akeneo-pim', slug: 'akeneo-pim', name: 'Akeneo PIM', editor: 'Akeneo', family: 'application_server' },
  { key: 'mautic', slug: 'mautic', name: 'Mautic', editor: 'Mautic', family: 'application_server', cpe: ['a:acquia:mautic', 'a:mautic:mautic'] },
  { key: 'matomo', slug: 'matomo', name: 'Matomo', editor: 'InnoCraft', family: 'application_server' },
  { key: 'geoserver', slug: 'geoserver', name: 'GeoServer', editor: 'OSGeo', family: 'application_server', cpe: ['a:osgeo:geoserver', 'a:geoserver:geoserver'] },
  { key: 'filemaker', slug: 'filemaker', name: 'Claris FileMaker Server', editor: 'Claris', family: 'application_server', cpe: ['a:claris:filemaker_server', 'a:filemaker:filemaker_server'], cpeVersions: [[/^2023$/, '20'], [/^2024$/, '21'], [/^2025$/, '22'], [/^2026$/, '26']] },
  { key: 'varnish', slug: 'varnish', name: 'Varnish Cache', editor: 'Varnish Software', family: 'web_server' },
  { key: 'proftpd', slug: 'proftpd', name: 'ProFTPD', editor: 'ProFTPD Project', family: 'web_server' },
  { key: 'virtualbox', slug: 'virtualbox', name: 'Oracle VirtualBox', editor: 'Oracle', family: 'hypervisor', cpe: ['a:oracle:vm_virtualbox'] },
  { key: 'proxmox-datacenter-manager', slug: 'proxmox-datacenter-manager', name: 'Proxmox Datacenter Manager', editor: 'Proxmox', family: 'hypervisor', noCpe: 'Verified on 2026-12-26: the CPE dictionary of the NVD holds no Proxmox Datacenter Manager entry.' },
  { key: 'argo-cd', slug: 'argo-cd', name: 'Argo CD', editor: 'Cloud Native Computing Foundation', family: 'container', cpe: ['a:argoproj:argo_cd', 'a:linuxfoundation:argo-cd'] },
  { key: 'argo-workflows', slug: 'argo-workflows', name: 'Argo Workflows', editor: 'Cloud Native Computing Foundation', family: 'container', cpe: ['a:argoproj:argo_workflows'] },
  { key: 'flux', slug: 'flux', name: 'Flux', editor: 'Cloud Native Computing Foundation', family: 'container' },
  { key: 'calico', slug: 'calico', name: 'Calico', editor: 'Tigera', family: 'container', cpe: ['a:tigera:calico'] },
  { key: 'cilium', slug: 'cilium', name: 'Cilium', editor: 'Cloud Native Computing Foundation', family: 'container' },
  { key: 'contour', slug: 'contour', name: 'Contour', editor: 'Cloud Native Computing Foundation', family: 'container' },
  { key: 'cert-manager', slug: 'cert-manager', name: 'cert-manager', editor: 'Cloud Native Computing Foundation', family: 'container', cpe: ['a:cert-manager:cert-manager'] },
  { key: 'gatekeeper', slug: 'gatekeeper', name: 'OPA Gatekeeper', editor: 'Cloud Native Computing Foundation', family: 'container' },
  { key: 'kyverno', slug: 'kyverno', name: 'Kyverno', editor: 'Cloud Native Computing Foundation', family: 'container', cpe: ['a:kyverno:kyverno', 'a:nirmata:kyverno'] },
  { key: 'keda', slug: 'keda', name: 'KEDA', editor: 'Cloud Native Computing Foundation', family: 'container', noCpe: 'Verified on 2026-12-26: the CPE dictionary of the NVD holds no KEDA entry. The CVE are followed by the CVE.org name.' },
  { key: 'knative', slug: 'knative', name: 'Knative', editor: 'Cloud Native Computing Foundation', family: 'container', cpe: ['a:knative:serving'] },
  { key: 'dapr', slug: 'dapr', name: 'Dapr', editor: 'Cloud Native Computing Foundation', family: 'container', cpe: ['a:linuxfoundation:dapr'] },
  { key: 'longhorn', slug: 'longhorn', name: 'Longhorn', editor: 'Cloud Native Computing Foundation', family: 'container' },
  { key: 'metallb', slug: 'metallb', name: 'MetalLB', editor: 'Cloud Native Computing Foundation', family: 'container', noCpe: 'Verified on 2026-12-26: the CPE dictionary of the NVD holds no MetalLB entry.' },
  { key: 'nomad', slug: 'nomad', name: 'HashiCorp Nomad', editor: 'HashiCorp (IBM)', family: 'container' },
  { key: 'ldap-account-manager', slug: 'ldap-account-manager', name: 'LDAP Account Manager', editor: 'LDAP Account Manager', family: 'directory' },
  { key: 'amazon-mq-activemq', slug: 'amazon-mq-activemq', name: 'Amazon MQ for ActiveMQ', editor: 'AWS', family: 'messaging', mode: 'subscribed', hosting_type: 'public_cloud', noCpe: 'Verified on 2026-12-26: a:amazon:mq does not exist and the CPE dictionary holds no Amazon MQ entry.' },
  { key: 'amazon-mq-rabbitmq', slug: 'amazon-mq-rabbitmq', name: 'Amazon MQ for RabbitMQ', editor: 'AWS', family: 'messaging', mode: 'subscribed', hosting_type: 'public_cloud', noCpe: 'Verified on 2026-12-26: a:amazon:mq does not exist and the CPE dictionary holds no Amazon MQ entry.' },
  { key: 'roundcube', slug: 'roundcube', name: 'Roundcube Webmail', editor: 'Roundcube', family: 'messaging' },
  { key: 'mattermost', slug: 'mattermost', name: 'Mattermost', editor: 'Mattermost', family: 'messaging' },
  { key: 'rocket-chat', slug: 'rocket-chat', name: 'Rocket.Chat', editor: 'Rocket.Chat', family: 'messaging' },
  { key: 'apache-pulsar', slug: 'apache-pulsar', name: 'Apache Pulsar', editor: 'Apache Software Foundation', family: 'messaging' },
  { key: 'bigbluebutton', slug: 'bigbluebutton', name: 'BigBlueButton', editor: 'BigBlueButton', family: 'messaging' },
  { key: 'amazon-glue', slug: 'amazon-glue', name: 'AWS Glue', editor: 'AWS', family: 'integration', mode: 'subscribed', hosting_type: 'public_cloud', noCpe: 'Verified on 2026-12-26: a:amazon:glue does not exist and the NVD names no CVE under this service.' },
  { key: 'apache-hop', slug: 'apache-hop', name: 'Apache Hop', editor: 'Apache Software Foundation', family: 'integration', noCpe: 'Verified on 2026-12-26: the CPE dictionary of the NVD holds no Apache Hop entry. The CVE are followed by the CVE.org name.' },
  { key: 'netbackup-appliance-os', slug: 'netbackup-appliance-os', name: 'NetBackup Appliance', editor: 'Cohesity', family: 'backup', cpe: ['a:veritas:netbackup_appliance', 'o:veritas:netbackup_appliance_firmware'] },
  { key: 'beats', slug: 'beats', name: 'Elastic Beats', editor: 'Elastic', family: 'monitoring', cpe: ['a:elastic:filebeat', 'a:elastic:metricbeat'] },
  { key: 'telegraf', slug: 'telegraf', name: 'Telegraf', editor: 'InfluxData', family: 'monitoring', cpe: ['a:influxdata:telegraf'] },
  { key: 'fluent-bit', slug: 'fluent-bit', name: 'Fluent Bit', editor: 'Cloud Native Computing Foundation', family: 'monitoring', cpe: ['a:treasuredata:fluent_bit'] },
  { key: 'jaeger', slug: 'jaeger', name: 'Jaeger', editor: 'Cloud Native Computing Foundation', family: 'monitoring' },
  { key: 'icinga-web', slug: 'icinga-web', name: 'Icinga Web', editor: 'Icinga', family: 'monitoring' },
  { key: 'oracle-apex', slug: 'oracle-apex', name: 'Oracle APEX', editor: 'Oracle', family: 'runtime', cpe: ['a:oracle:apex', 'a:oracle:application_express'] },
  { key: 'openssl', slug: 'openssl', name: 'OpenSSL', editor: 'OpenSSL Foundation', family: 'runtime' },
  { key: 'perl', slug: 'perl', name: 'Perl', editor: 'The Perl Foundation', family: 'runtime' },
  { key: 'erlang', slug: 'erlang', name: 'Erlang/OTP', editor: 'Ericsson', family: 'runtime' },
  { key: 'rust', slug: 'rust', name: 'Rust', editor: 'Rust Foundation', family: 'runtime' },
  { key: 'scala', slug: 'scala', name: 'Scala', editor: 'Scala Center', family: 'runtime' },
  { key: 'apache-groovy', slug: 'apache-groovy', name: 'Apache Groovy', editor: 'Apache Software Foundation', family: 'runtime' },
  { key: 'oracle-graalvm', slug: 'oracle-graalvm', name: 'Oracle GraalVM', editor: 'Oracle', family: 'runtime', cpe: ['a:oracle:graalvm_for_jdk'], cpeExclude: ['a:oracle:graalvm'] },
  { key: 'graalvm-ce', slug: 'graalvm-ce', name: 'GraalVM Community Edition', editor: 'Oracle', family: 'runtime', noCpe: 'Verified on 2026-12-26: a:oracle:graalvm numbers the former GraalVM Enterprise Edition (21.3, 22.3), which would match the Java versions 21 and 22 of this entry by mistake.', cpeExclude: ['a:oracle:graalvm'] },
  { key: 'openjdk-builds-from-oracle', slug: 'openjdk-builds-from-oracle', name: 'OpenJDK builds from Oracle', editor: 'Oracle', family: 'runtime', cpe: ['a:oracle:jdk', 'a:oracle:openjdk'] },
  { key: 'sapmachine', slug: 'sapmachine', name: 'SapMachine', editor: 'SAP', family: 'runtime', cpe: ['a:oracle:jdk', 'a:oracle:openjdk'] },
  { key: 'visual-cobol', slug: 'visual-cobol', name: 'Visual COBOL', editor: 'Rocket Software', family: 'runtime', cpe: ['a:microfocus:visual_cobol'] },
  { key: 'windows-powershell', slug: 'windows-powershell', name: 'Windows PowerShell', editor: 'Microsoft', family: 'runtime', noCpe: 'Verified on 2026-12-26: a:microsoft:powershell is PowerShell 7, another product. Windows PowerShell 5.1 is fixed by the Windows updates.', cpeExclude: ['a:microsoft:powershell'] },
  { key: 'openzfs', slug: 'openzfs', name: 'OpenZFS', editor: 'OpenZFS', family: 'storage' },
  { key: 'nextcloud', slug: 'nextcloud', name: 'Nextcloud Server', editor: 'Nextcloud', family: 'storage' },
  { key: 'openvpn', slug: 'openvpn', name: 'OpenVPN', editor: 'OpenVPN', family: 'network', cpe: ['a:openvpn:openvpn'] },
  { key: 'isc-dhcp', slug: 'isc-dhcp', name: 'ISC DHCP', editor: 'ISC', family: 'network', cpe: ['a:isc:dhcp'] },
  { key: 'sns-smc', slug: 'sns-smc', name: 'Stormshield Management Center', editor: 'Stormshield', family: 'network_security', cpe: ['a:stormshield:stormshield_management_center'] },
  { key: 'clamav', slug: 'clamav', name: 'ClamAV', editor: 'Cisco', family: 'network_security' },
  { key: 'openbao', slug: 'openbao', name: 'OpenBao', editor: 'Linux Foundation', family: 'network_security', cpe: ['a:openbao:openbao'] },
  { key: 'boundary', slug: 'boundary', name: 'HashiCorp Boundary', editor: 'HashiCorp (IBM)', family: 'network_security' },
  { key: 'teleport', slug: 'teleport', name: 'Teleport', editor: 'Teleport', family: 'network_security' },
  { key: 'dependency-track', slug: 'dependency-track', name: 'Dependency-Track', editor: 'OWASP', family: 'network_security' },
  { key: 'jfrog-xray', slug: 'jfrog-xray', name: 'JFrog Xray', editor: 'JFrog', family: 'network_security', noCpe: 'Verified on 2026-12-26: Artifactory is the only JFrog product of the CPE dictionary of the NVD.' },
  { key: 'ansible', slug: 'ansible', name: 'Ansible (community package)', editor: 'Red Hat', family: 'administration', noCpe: 'Verified on 2026-12-26: a:redhat:ansible numbers ansible-core (2.x). The community package has its own numbers (15), so no version would ever match. Follow Ansible (core) for the vulnerabilities.', cpeExclude: ['a:redhat:ansible'] },
  { key: 'bamboo', slug: 'bamboo', name: 'Bamboo', editor: 'Atlassian', family: 'administration', cpe: ['a:atlassian:bamboo_data_center'] },
  { key: 'cfengine', slug: 'cfengine', name: 'CFEngine', editor: 'Northern.tech', family: 'administration' },
  { key: 'chef-infra-client', slug: 'chef-infra-client', name: 'Chef Infra Client', editor: 'Progress', family: 'administration' },
  { key: 'controlm', slug: 'controlm', name: 'Control-M', editor: 'BMC', family: 'administration', cpe: ['a:bmc:control-m\\/server', 'a:bmc:control-m\\/agent'] },
  { key: 'foreman', slug: 'foreman', name: 'Foreman', editor: 'The Foreman Project', family: 'administration' },
  { key: 'suse-manager', slug: 'suse-manager', name: 'SUSE Multi-Linux Manager', editor: 'SUSE', family: 'administration', cpe: ['a:suse:manager_server', 'a:suse:manager'] },
  { key: 'opentofu', slug: 'opentofu', name: 'OpenTofu', editor: 'Linux Foundation', family: 'administration', noCpe: 'Verified on 2026-12-26: the CPE dictionary of the NVD holds no OpenTofu entry. The CVE are followed by the CVE.org name.' },
  { key: 'gerrit', slug: 'gerrit', name: 'Gerrit', editor: 'Google', family: 'administration' },
  { key: 'gitlab-runner', slug: 'gitlab-runner', name: 'GitLab Runner', editor: 'GitLab', family: 'administration' },
  { key: 'forgejo', slug: 'forgejo', name: 'Forgejo', editor: 'Codeberg e.V.', family: 'administration' },
  { key: 'apache-subversion', slug: 'apache-subversion', name: 'Apache Subversion', editor: 'Apache Software Foundation', family: 'administration', cpe: ['a:apache:subversion'] },
  { key: 'sourcegraph', slug: 'sourcegraph', name: 'Sourcegraph', editor: 'Sourcegraph', family: 'administration' },
  { key: 'sonarqube-community', slug: 'sonarqube-community', name: 'SonarQube Community Build', editor: 'SonarSource', family: 'administration', noCpe: 'Verified on 2026-12-26: a:sonarsource:sonarqube numbers SonarQube Server (2025.1), above every Community Build number (26.12), so its ranges would match by mistake.', cpeExclude: ['a:sonarsource:sonarqube'] },
  { key: 'youtrack', slug: 'youtrack', name: 'YouTrack', editor: 'JetBrains', family: 'administration', cpe: ['a:jetbrains:youtrack'] },
  { key: 'redmine', slug: 'redmine', name: 'Redmine', editor: 'Redmine', family: 'administration' },
  { key: 'otobo', slug: 'otobo', name: 'OTOBO', editor: 'Rother OSS', family: 'administration', noCpe: 'Verified on 2026-12-26: the CPE dictionary of the NVD holds no OTOBO entry.' },
  { key: 'plesk', slug: 'plesk', name: 'Plesk', editor: 'WebPros', family: 'administration' },
  { key: 'phpmyadmin', slug: 'phpmyadmin', name: 'phpMyAdmin', editor: 'phpMyAdmin', family: 'administration' },
  { key: 'pgadmin', slug: 'pgadmin', name: 'pgAdmin', editor: 'pgAdmin Development Team', family: 'administration' },
  { key: 'metabase', slug: 'metabase', name: 'Metabase', editor: 'Metabase', family: 'other', versionLabel: metabaseLabel },
  { key: 'looker', slug: 'looker', name: 'Looker', editor: 'Google', family: 'other' },
  { key: 'mediawiki', slug: 'mediawiki', name: 'MediaWiki', editor: 'Wikimedia Foundation', family: 'other' },
  { key: 'moodle', slug: 'moodle', name: 'Moodle', editor: 'Moodle', family: 'other' },
  { key: 'discourse', slug: 'discourse', name: 'Discourse', editor: 'Civilized Discourse Construction Kit', family: 'other' },
  // December 2026: products of the CISA KEV catalog that were missing, found with
  // scripts/technologies/kev-coverage.mjs. No date: their lifecycle has not been read at the vendor.
  // The user types the versions. To give one its dates, see the technology-catalog-curation skill.
  { key: 'apache-hugegraph', slug: null, name: 'Apache HugeGraph', editor: 'Apache Software Foundation', family: 'database', cpe: ['a:apache:hugegraph'] },
  { key: 'langflow', slug: null, name: 'Langflow', editor: 'Langflow', family: 'application_server', cpe: ['a:langflow:langflow'] },
  { key: 'delmia-apriso', slug: null, name: 'DELMIA Apriso', editor: 'Dassault Systèmes', family: 'application_server', cpe: ['a:3ds:delmia_apriso'] },
  { key: 'apache-ofbiz', slug: null, name: 'Apache OFBiz', editor: 'Apache Software Foundation', family: 'application_server', cpe: ['a:apache:ofbiz'] },
  { key: 'kentico-xperience', slug: null, name: 'Kentico Xperience', editor: 'Kentico', family: 'application_server', cpe: ['a:kentico:xperience', 'a:kentico:kentico'] },
  { key: 'liferay', slug: null, name: 'Liferay Portal and DXP', editor: 'Liferay', family: 'application_server', cpe: ['a:liferay:liferay_portal', 'a:liferay:digital_experience_platform'] },
  { key: 'veracore', slug: null, name: 'VeraCore', editor: 'Advantive', family: 'application_server', cpe: ['a:advantive:veracore'] },
  { key: 'oracle-agile-plm', slug: null, name: 'Oracle Agile PLM', editor: 'Oracle', family: 'application_server', cpe: ['a:oracle:agile_product_lifecycle_management', 'a:oracle:agile_plm'] },
  { key: 'oracle-e-business-suite', slug: null, name: 'Oracle E-Business Suite', editor: 'Oracle', family: 'application_server', cpe: ['a:oracle:e-business_suite', 'a:oracle:concurrent_processing', 'a:oracle:configurator'] },
  { key: 'peoplesoft-peopletools', slug: null, name: 'PeopleSoft PeopleTools', editor: 'Oracle', family: 'application_server', cpe: ['a:oracle:peoplesoft_enterprise_peopletools'] },
  { key: 'sap-netweaver', slug: null, name: 'SAP NetWeaver', editor: 'SAP', family: 'application_server', cpe: ['a:sap:netweaver', 'a:sap:netweaver_application_server_java', 'a:sap:netweaver_application_server_abap', 'a:sap:netweaver_enterprise_portal'] },
  { key: 'sap-commerce-cloud', slug: null, name: 'SAP Commerce Cloud', editor: 'SAP', family: 'application_server', cpe: ['a:sap:commerce_cloud'] },
  { key: 'ptc-windchill', slug: null, name: 'PTC Windchill', editor: 'PTC', family: 'application_server', cpe: ['a:ptc:windchill_pdmlink'] },
  { key: 'cityworks', slug: null, name: 'Trimble Cityworks', editor: 'Trimble', family: 'application_server', cpe: ['a:trimble:cityworks'] },
  { key: 'redcap', slug: null, name: 'REDCap', editor: 'Vanderbilt University', family: 'application_server', cpe: ['a:vanderbilt:redcap'] },
  { key: 'mlflow', slug: null, name: 'MLflow', editor: 'Linux Foundation', family: 'application_server', cpe: ['a:lfprojects:mlflow'] },
  { key: 'sitecore', slug: null, name: 'Sitecore Experience Platform', editor: 'Sitecore', family: 'application_server', cpe: ['a:sitecore:experience_platform', 'a:sitecore:experience_manager', 'a:sitecore:cms'] },
  { key: 'movable-type', slug: null, name: 'Movable Type', editor: 'Six Apart', family: 'application_server', cpe: ['a:sixapart:movable_type'] },
  { key: 'adobe-experience-manager', slug: null, name: 'Adobe Experience Manager', editor: 'Adobe', family: 'application_server', cpe: ['a:adobe:experience_manager', 'a:adobe:experience_manager_forms'] },
  { key: 'magicinfo', slug: null, name: 'Samsung MagicINFO Server', editor: 'Samsung', family: 'application_server', cpe: ['a:samsung:magicinfo_9_server'] },
  { key: 'oracle-http-server', slug: null, name: 'Oracle HTTP Server', editor: 'Oracle', family: 'web_server', cpe: ['a:oracle:http_server'] },
  { key: 'xen-orchestra', slug: null, name: 'Xen Orchestra', editor: 'Vates', family: 'hypervisor', cpe: ['a:xen-orchestra:xen_orchestra', 'a:xen-orchestra:xen_orchestra_server'] },
  { key: 'pingam', slug: null, name: 'PingAM (ForgeRock Access Management)', editor: 'Ping Identity', family: 'directory', cpe: ['a:pingidentity:pingam', 'a:forgerock:access_management'] },
  { key: 'oracle-identity-manager', slug: null, name: 'Oracle Identity Manager', editor: 'Oracle', family: 'directory', cpe: ['a:oracle:identity_manager'] },
  { key: 'mitel-micollab', slug: null, name: 'Mitel MiCollab', editor: 'Mitel', family: 'messaging', cpe: ['a:mitel:micollab'] },
  { key: 'zimbra', slug: null, name: 'Zimbra Collaboration', editor: 'Synacor', family: 'messaging', cpe: ['a:synacor:zimbra_collaboration_suite', 'a:zimbra:collaboration', 'a:zimbra:zimbra'] },
  { key: 'cisco-cucm', slug: null, name: 'Cisco Unified Communications Manager', editor: 'Cisco', family: 'messaging', cpe: ['a:cisco:unified_communications_manager'] },
  { key: 'cisco-expressway', slug: null, name: 'Cisco Expressway', editor: 'Cisco', family: 'messaging', cpe: ['a:cisco:expressway', 'a:cisco:telepresence_video_communication_server'] },
  { key: 'cisco-broadworks', slug: null, name: 'Cisco BroadWorks', editor: 'Cisco', family: 'messaging', cpe: ['a:cisco:broadworks_application_delivery_platform', 'a:cisco:broadworks_application_server', 'a:cisco:broadworks_profile_server', 'a:cisco:broadworks_xtended_services_platform'] },
  { key: 'smartermail', slug: null, name: 'SmarterMail', editor: 'SmarterTools', family: 'messaging', cpe: ['a:smartertools:smartermail'] },
  { key: 'mdaemon', slug: null, name: 'MDaemon Email Server', editor: 'MDaemon Technologies', family: 'messaging', cpe: ['a:mdaemon:mdaemon', 'a:altn:mdaemon'] },
  { key: 'freepbx', slug: null, name: 'FreePBX', editor: 'Sangoma', family: 'messaging', cpe: ['a:sangoma:freepbx', 'a:sangoma:filestore'] },
  { key: 'switchvox', slug: null, name: 'Sangoma Switchvox', editor: 'Sangoma', family: 'messaging', cpe: ['a:sangoma:switchvox'] },
  { key: 'freeswitch', slug: null, name: 'FreeSWITCH', editor: 'SignalWire', family: 'messaging', cpe: ['a:freeswitch:freeswitch'] },
  { key: 'trueconf-server', slug: null, name: 'TrueConf Server', editor: 'TrueConf', family: 'messaging', cpe: ['a:trueconf:trueconf_server'] },
  { key: 'litellm', slug: null, name: 'LiteLLM', editor: 'BerriAI', family: 'integration', cpe: ['a:litellm:litellm'] },
  { key: 'serv-u', slug: null, name: 'SolarWinds Serv-U', editor: 'SolarWinds', family: 'integration', cpe: ['a:solarwinds:serv-u'] },
  { key: 'crushftp', slug: null, name: 'CrushFTP', editor: 'CrushFTP', family: 'integration', cpe: ['a:crushftp:crushftp'] },
  { key: 'cleo-harmony', slug: null, name: 'Cleo Harmony, VLTrader and LexiCom', editor: 'Cleo', family: 'integration', cpe: ['a:cleo:harmony', 'a:cleo:vltrader', 'a:cleo:lexicom'] },
  { key: 'goanywhere-mft', slug: null, name: 'GoAnywhere MFT', editor: 'Fortra', family: 'integration', cpe: ['a:fortra:goanywhere_managed_file_transfer'] },
  { key: 'ibm-aspera-faspex', slug: null, name: 'IBM Aspera Faspex', editor: 'IBM', family: 'integration', cpe: ['a:ibm:aspera_faspex'] },
  { key: 'wing-ftp-server', slug: null, name: 'Wing FTP Server', editor: 'Wing FTP Software', family: 'integration', cpe: ['a:wftpserver:wing_ftp_server'] },
  { key: 'azure-api-management', slug: null, name: 'Azure API Management', editor: 'Microsoft', family: 'integration', mode: 'subscribed', hosting_type: 'public_cloud', cpe: ['a:microsoft:azure_api_management'] },
  { key: 'wso2-api-manager', slug: null, name: 'WSO2 API Manager', editor: 'WSO2', family: 'integration', cpe: ['a:wso2:api_manager'] },
  { key: 'mirth-connect', slug: null, name: 'Mirth Connect', editor: 'NextGen Healthcare', family: 'integration', cpe: ['a:nextgen:mirth_connect'] },
  { key: 'n8n', slug: null, name: 'n8n', editor: 'n8n', family: 'integration', cpe: ['a:n8n:n8n'] },
  { key: 'kestra', slug: null, name: 'Kestra', editor: 'Kestra', family: 'integration', cpe: ['a:kestra:kestra'] },
  { key: 'ahsaycbs', slug: null, name: 'AhsayCBS', editor: 'Ahsay', family: 'backup', cpe: ['a:ahsay:cloud_backup_suite'] },
  { key: 'nakivo-backup', slug: null, name: 'NAKIVO Backup & Replication', editor: 'NAKIVO', family: 'backup', cpe: ['a:nakivo:backup_\\&_replication_director'] },
  { key: 'veeam-service-provider-console', slug: null, name: 'Veeam Service Provider Console', editor: 'Veeam', family: 'backup', cpe: ['a:veeam:veeam_service_provider_console'] },
  { key: 'dell-recoverpoint-vm', slug: null, name: 'Dell RecoverPoint for Virtual Machines', editor: 'Dell Technologies', family: 'backup', cpe: ['a:dell:recoverpoint_for_virtual_machines'] },
  { key: 'whatsup-gold', slug: null, name: 'WhatsUp Gold', editor: 'Progress', family: 'monitoring', cpe: ['a:progress:whatsup_gold'] },
  { key: 'sciencelogic-sl1', slug: null, name: 'ScienceLogic SL1', editor: 'ScienceLogic', family: 'monitoring', cpe: ['a:sciencelogic:sl1'] },
  { key: 'gladinet-centrestack', slug: null, name: 'Gladinet CentreStack', editor: 'Gladinet', family: 'storage', cpe: ['a:gladinet:centrestack'] },
  { key: 'gladinet-triofox', slug: null, name: 'Gladinet Triofox', editor: 'Gladinet', family: 'storage', cpe: ['a:gladinet:triofox'] },
  { key: 'rejetto-hfs', slug: null, name: 'Rejetto HTTP File Server', editor: 'Rejetto', family: 'storage', cpe: ['a:rejetto:http_file_server'] },
  { key: 'proself', slug: null, name: 'Proself', editor: 'North Grid', family: 'storage', cpe: ['a:northgrid:proself'] },
  { key: 'owncloud', slug: null, name: 'ownCloud Server', editor: 'Kiteworks', family: 'storage', cpe: ['a:owncloud:owncloud_server', 'a:owncloud:owncloud'] },
  { key: 'brocade-fabric-os', slug: null, name: 'Brocade Fabric OS', editor: 'Broadcom', family: 'storage', cpe: ['o:broadcom:fabric_operating_system'] },
  { key: 'acronis-cyber-infrastructure', slug: null, name: 'Acronis Cyber Infrastructure', editor: 'Acronis', family: 'storage', cpe: ['a:acronis:cyber_infrastructure'] },
  { key: 'quantum-catdv', slug: null, name: 'Quantum CatDV', editor: 'Quantum', family: 'storage', cpe: ['a:quantum:catdv_server'] },
  { key: 'cisco-catalyst-sd-wan', slug: null, name: 'Cisco Catalyst SD-WAN Manager', editor: 'Cisco', family: 'network', cpe: ['a:cisco:catalyst_sd-wan_manager', 'a:cisco:sd-wan_vmanage', 'a:cisco:sd-wan_vsmart_controller', 'a:cisco:sd-wan_vbond_orchestrator'] },
  { key: 'ivanti-vtm', slug: null, name: 'Ivanti Virtual Traffic Manager', editor: 'Ivanti', family: 'network', cpe: ['a:ivanti:virtual_traffic_manager'] },
  { key: 'cisco-ios', slug: null, name: 'Cisco IOS', editor: 'Cisco', family: 'network', cpe: ['o:cisco:ios'] },
  { key: 'velocloud-orchestrator', slug: null, name: 'VeloCloud Orchestrator', editor: 'Arista Networks', family: 'network', cpe: ['a:arista:velocloud_orchestrator'] },
  { key: 'unifi-os', slug: null, name: 'UniFi OS Server', editor: 'Ubiquiti', family: 'network', cpe: ['a:ui:unifi_os_server'] },
  { key: 'draytek-vigorconnect', slug: null, name: 'DrayTek VigorConnect', editor: 'DrayTek', family: 'network', cpe: ['a:draytek:vigorconnect'] },
  { key: 'loadmaster', slug: null, name: 'Progress Kemp LoadMaster', editor: 'Progress', family: 'network', cpe: ['o:progress:loadmaster', 'a:progress:loadmaster'] },
  { key: 'juniper-session-smart', slug: null, name: 'Juniper Session Smart Router and Conductor', editor: 'HPE Juniper Networking', family: 'network', cpe: ['o:juniper:session_smart_router', 'o:juniper:session_smart_conductor'] },
  { key: 'versa-director', slug: null, name: 'Versa Director', editor: 'Versa Networks', family: 'network', cpe: ['a:versa-networks:versa_director'] },
  { key: 'versa-concerto', slug: null, name: 'Versa Concerto', editor: 'Versa Networks', family: 'network', cpe: ['a:versa-networks:concerto'] },
  { key: 'aviatrix-controller', slug: null, name: 'Aviatrix Controller', editor: 'Aviatrix', family: 'network', cpe: ['a:aviatrix:controller'] },
  { key: 'ivanti-csa', slug: null, name: 'Ivanti Cloud Services Appliance', editor: 'Ivanti', family: 'network_security', cpe: ['a:ivanti:endpoint_manager_cloud_services_appliance', 'a:ivanti:cloud_services_appliance'] },
  { key: 'ivanti-sentry', slug: null, name: 'Ivanti Sentry', editor: 'Ivanti', family: 'network_security', cpe: ['a:ivanti:standalone_sentry', 'a:mobileiron:sentry'] },
  { key: 'sonicwall-sma1000', slug: null, name: 'SonicWall SMA 1000', editor: 'SonicWall', family: 'network_security', cpe: ['a:sonicwall:sma8200v', 'o:sonicwall:sma6200_firmware', 'o:sonicwall:sma6210_firmware', 'o:sonicwall:sma7200_firmware', 'o:sonicwall:sma7210_firmware'] },
  { key: 'sonicwall-sma100', slug: null, name: 'SonicWall SMA 100', editor: 'SonicWall', family: 'network_security', cpe: ['a:sonicwall:sma_500v', 'o:sonicwall:sma_500v_firmware', 'o:sonicwall:sma_200_firmware', 'o:sonicwall:sma_210_firmware', 'o:sonicwall:sma_400_firmware', 'o:sonicwall:sma_410_firmware'] },
  { key: 'sonicos', slug: null, name: 'SonicWall SonicOS', editor: 'SonicWall', family: 'network_security', cpe: ['o:sonicwall:sonicos'] },
  { key: 'beyondtrust-pra', slug: null, name: 'BeyondTrust Privileged Remote Access', editor: 'BeyondTrust', family: 'network_security', cpe: ['a:beyondtrust:privileged_remote_access'] },
  { key: 'fortiweb', slug: null, name: 'FortiWeb', editor: 'Fortinet', family: 'network_security', cpe: ['a:fortinet:fortiweb'] },
  { key: 'fortimanager', slug: null, name: 'FortiManager', editor: 'Fortinet', family: 'network_security', cpe: ['a:fortinet:fortimanager'] },
  { key: 'fortianalyzer', slug: null, name: 'FortiAnalyzer', editor: 'Fortinet', family: 'network_security', cpe: ['a:fortinet:fortianalyzer'] },
  { key: 'fortiproxy', slug: null, name: 'FortiProxy', editor: 'Fortinet', family: 'network_security', cpe: ['a:fortinet:fortiproxy'] },
  { key: 'fortimail', slug: null, name: 'FortiMail', editor: 'Fortinet', family: 'network_security', cpe: ['a:fortinet:fortimail'] },
  { key: 'fortisandbox', slug: null, name: 'FortiSandbox', editor: 'Fortinet', family: 'network_security', cpe: ['a:fortinet:fortisandbox'] },
  { key: 'forticlient-ems', slug: null, name: 'FortiClient EMS', editor: 'Fortinet', family: 'network_security', cpe: ['a:fortinet:forticlient_enterprise_management_server', 'a:fortinet:forticlientems'] },
  { key: 'cisco-asyncos', slug: null, name: 'Cisco Secure Email Gateway (AsyncOS)', editor: 'Cisco', family: 'network_security', cpe: ['o:cisco:asyncos'] },
  { key: 'cisco-ise', slug: null, name: 'Cisco Identity Services Engine', editor: 'Cisco', family: 'network_security', cpe: ['a:cisco:identity_services_engine'] },
  { key: 'cisco-fmc', slug: null, name: 'Cisco Secure Firewall Management Center', editor: 'Cisco', family: 'network_security', cpe: ['a:cisco:secure_firewall_management_center', 'a:cisco:firepower_management_center'] },
  { key: 'palo-alto-expedition', slug: null, name: 'Palo Alto Networks Expedition', editor: 'Palo Alto Networks', family: 'network_security', cpe: ['a:paloaltonetworks:expedition'] },
  { key: 'barracuda-esg', slug: null, name: 'Barracuda Email Security Gateway', editor: 'Barracuda Networks', family: 'network_security', cpe: ['o:barracuda:email_security_gateway_300_firmware', 'o:barracuda:email_security_gateway_400_firmware', 'o:barracuda:email_security_gateway_600_firmware', 'o:barracuda:email_security_gateway_800_firmware', 'o:barracuda:email_security_gateway_900_firmware'] },
  { key: 'libraesva-esg', slug: null, name: 'Libraesva Email Security Gateway', editor: 'Libraesva', family: 'network_security', cpe: ['a:libraesva:email_security_gateway'] },
  { key: 'microsoft-defender', slug: null, name: 'Microsoft Defender Antivirus', editor: 'Microsoft', family: 'network_security', cpe: ['a:microsoft:defender_antimalware_platform', 'a:microsoft:malware_protection_engine'] },
  { key: 'trend-micro-apex-one', slug: null, name: 'Trend Micro Apex One', editor: 'Trend Micro', family: 'network_security', cpe: ['a:trendmicro:apex_one'] },
  { key: 'wazuh', slug: null, name: 'Wazuh', editor: 'Wazuh', family: 'network_security', cpe: ['a:wazuh:wazuh'] },
  { key: 'openssh', slug: null, name: 'OpenSSH', editor: 'OpenBSD Project', family: 'network_security', cpe: ['a:openbsd:openssh'] },
  { key: 'arrayos-ag', slug: null, name: 'Array Networks AG (ArrayOS)', editor: 'Array Networks', family: 'network_security', cpe: ['o:arraynetworks:arrayos_ag'] },
  { key: 'watchguard-fireware', slug: null, name: 'WatchGuard Fireware OS', editor: 'WatchGuard', family: 'network_security', cpe: ['o:watchguard:fireware'] },
  { key: 'zyxel-zld', slug: null, name: 'Zyxel ZLD (ATP, USG FLEX, VPN)', editor: 'Zyxel', family: 'network_security', cpe: ['o:zyxel:atp100_firmware', 'o:zyxel:atp100w_firmware', 'o:zyxel:atp200_firmware', 'o:zyxel:atp500_firmware', 'o:zyxel:atp700_firmware', 'o:zyxel:atp800_firmware', 'o:zyxel:usg20-vpn_firmware', 'o:zyxel:usg_20w-vpn_firmware', 'o:zyxel:usg_flex_100_firmware', 'o:zyxel:usg_flex_100w_firmware', 'o:zyxel:usg_flex_200_firmware', 'o:zyxel:usg_flex_500_firmware', 'o:zyxel:usg_flex_50_firmware', 'o:zyxel:usg_flex_50w_firmware', 'o:zyxel:usg_flex_700_firmware', 'o:zyxel:vpn1000_firmware', 'o:zyxel:vpn100_firmware', 'o:zyxel:vpn300_firmware', 'o:zyxel:vpn50_firmware'] },
  { key: 'ivanti-epmm', slug: null, name: 'Ivanti Endpoint Manager Mobile', editor: 'Ivanti', family: 'administration', cpe: ['a:ivanti:endpoint_manager_mobile', 'a:mobileiron:core'] },
  { key: 'ivanti-epm', slug: null, name: 'Ivanti Endpoint Manager', editor: 'Ivanti', family: 'administration', cpe: ['a:ivanti:endpoint_manager'] },
  { key: 'n-able-n-central', slug: null, name: 'N-able N-central', editor: 'N-able', family: 'administration', cpe: ['a:n-able:n-central'] },
  { key: 'solarwinds-web-help-desk', slug: null, name: 'SolarWinds Web Help Desk', editor: 'SolarWinds', family: 'administration', cpe: ['a:solarwinds:web_help_desk'] },
  { key: 'beyondtrust-remote-support', slug: null, name: 'BeyondTrust Remote Support', editor: 'BeyondTrust', family: 'administration', cpe: ['a:beyondtrust:remote_support'] },
  { key: 'screenconnect', slug: null, name: 'ConnectWise ScreenConnect', editor: 'ConnectWise', family: 'administration', cpe: ['a:connectwise:screenconnect'] },
  { key: 'simplehelp', slug: null, name: 'SimpleHelp', editor: 'SimpleHelp', family: 'administration', cpe: ['a:simple-help:simplehelp'] },
  { key: 'teamcity', slug: null, name: 'TeamCity', editor: 'JetBrains', family: 'administration', cpe: ['a:jetbrains:teamcity'] },
  { key: 'papercut', slug: null, name: 'PaperCut NG/MF', editor: 'PaperCut', family: 'administration', cpe: ['a:papercut:papercut_ng', 'a:papercut:papercut_mf'] },
  { key: 'servicenow', slug: null, name: 'ServiceNow', editor: 'ServiceNow', family: 'administration', mode: 'subscribed', cpe: ['a:servicenow:servicenow'] },
  { key: 'cyberpanel', slug: null, name: 'CyberPanel', editor: 'CyberPersons', family: 'administration', cpe: ['a:cyberpanel:cyberpanel'] },
  { key: 'cpanel', slug: null, name: 'cPanel & WHM', editor: 'WebPros', family: 'administration', cpe: ['a:cpanel:cpanel', 'a:cpanel:whm'] },
  { key: 'hpe-oneview', slug: null, name: 'HPE OneView', editor: 'HPE', family: 'administration', cpe: ['a:hpe:oneview'] },
  { key: 'microsoft-configuration-manager', slug: null, name: 'Microsoft Configuration Manager', editor: 'Microsoft', family: 'administration', cpe: ['a:microsoft:configuration_manager_2403', 'a:microsoft:configuration_manager_2409', 'a:microsoft:configuration_manager_2503'] },
  { key: 'gitea', slug: null, name: 'Gitea', editor: 'Gitea', family: 'administration', cpe: ['a:gitea:gitea'] },
  { key: 'gogs', slug: null, name: 'Gogs', editor: 'Gogs', family: 'administration', cpe: ['a:gogs:gogs'] },
  { key: 'lanscope-endpoint-manager', slug: null, name: 'LANSCOPE Endpoint Manager', editor: 'MOTEX', family: 'administration', cpe: ['a:motex:lanscope_endpoint_manager'] },
  { key: 'workspace-one-uem', slug: null, name: 'Omnissa Workspace ONE UEM', editor: 'Omnissa', family: 'administration', cpe: ['a:vmware:workspace_one_uem_console'] },
  { key: 'kace-sma', slug: null, name: 'Quest KACE Systems Management Appliance', editor: 'Quest', family: 'administration', cpe: ['a:quest:kace_systems_management_appliance'] },
  { key: 'sysaid', slug: null, name: 'SysAid', editor: 'SysAid', family: 'administration', cpe: ['a:sysaid:sysaid'] },
  { key: 'zammad', slug: null, name: 'Zammad', editor: 'Zammad', family: 'administration', cpe: ['a:zammad:zammad'] },
  { key: 'pentaho', slug: null, name: 'Pentaho Business Analytics Server', editor: 'Hitachi Vantara', family: 'other', cpe: ['a:hitachi:vantara_pentaho_business_analytics_server'] },
  { key: 'qlik-sense', slug: null, name: 'Qlik Sense Enterprise', editor: 'Qlik', family: 'other', cpe: ['a:qlik:qlik_sense'] },
  { key: 'apache-superset', slug: null, name: 'Apache Superset', editor: 'Apache Software Foundation', family: 'other', cpe: ['a:apache:superset'] },
  { key: 'telerik-report-server', slug: null, name: 'Telerik Report Server', editor: 'Progress', family: 'other', cpe: ['a:telerik:report_server_2024', 'a:progress:telerik_report_server'] },
  { key: 'onlyoffice-docs', slug: null, name: 'ONLYOFFICE Docs', editor: 'Ascensio System', family: 'other', cpe: ['a:onlyoffice:document_server', 'a:onlyoffice:onlyoffice'] },
  { key: 'xwiki', slug: null, name: 'XWiki', editor: 'XWiki', family: 'other', cpe: ['a:xwiki:xwiki'] },
  // December 2026, the rest of the KEV catalog: server software, rare as some of it is. A module whose
  // vendor numbers it apart from its sibling is an entry of its own (Acronis, LiteSpeed, Collabora).
  { key: 'acronis-backup-cpanel', slug: null, name: 'Acronis Backup plugin for cPanel & WHM', editor: 'Acronis', family: 'backup', noCpe: ACRONIS_PANELS },
  { key: 'acronis-backup-plesk', slug: null, name: 'Acronis Backup extension for Plesk', editor: 'Acronis', family: 'backup', noCpe: ACRONIS_PANELS },
  { key: 'acronis-backup-directadmin', slug: null, name: 'Acronis Backup plugin for DirectAdmin', editor: 'Acronis', family: 'backup', noCpe: ACRONIS_PANELS },
  { key: 'citrix-session-recording', slug: null, name: 'Citrix Session Recording', editor: 'Citrix', family: 'administration', cpe: ['a:citrix:session_recording'] },
  { key: 'litespeed-cpanel-plugin', slug: null, name: 'LiteSpeed plugin for cPanel', editor: 'LiteSpeed Technologies', family: 'administration', cpe: ['a:litespeedtech:litespeed_cpanel_plugin'] },
  { key: 'litespeed-whm-plugin', slug: null, name: 'LiteSpeed plugin for WHM', editor: 'LiteSpeed Technologies', family: 'administration', cpe: ['a:litespeedtech:litespeed_whm_plugin'] },
  { key: 'scadabr', slug: null, name: 'ScadaBR', editor: 'ScadaBR', family: 'monitoring', cpe: ['a:scadabr:scadabr'] },
  { key: 'usaherds', slug: null, name: 'USAHERDS', editor: 'Acclaim Systems', family: 'other', cpe: ['a:acclaimsystems:usaherds'] },
  { key: 'apache-axis', slug: null, name: 'Apache Axis', editor: 'Apache Software Foundation', family: 'integration', cpe: ['a:apache:axis'] },
  { key: 'apache-roller', slug: null, name: 'Apache Roller', editor: 'Apache Software Foundation', family: 'application_server', cpe: ['a:apache:roller'] },
  { key: 'balbooa-forms', slug: null, name: 'Balbooa Forms for Joomla', editor: 'Balbooa', family: 'application_server', cpe: ['a:balbooa:forms'] },
  { key: 'cisco-smart-license-utility', slug: null, name: 'Cisco Smart License Utility', editor: 'Cisco', family: 'administration', cpe: ['a:cisco:smart_license_utility'] },
  { key: 'collabora-online', slug: null, name: 'Collabora Online', editor: 'Collabora', family: 'other', cpe: ['a:collabora:online', 'a:collaboraoffice:online'] },
  { key: 'collabora-code-server', slug: null, name: 'Collabora Online built-in CODE Server', editor: 'Collabora', family: 'other', cpe: ['a:collabora:collabora_online_-_built-in_code_server'] },
  { key: 'control-web-panel', slug: null, name: 'Control Web Panel (CentOS Web Panel)', editor: 'Control Web Panel', family: 'administration', cpe: ['a:control-webpanel:webpanel', 'a:centos-webpanel:centos_web_panel'] },
  { key: 'siteguard', slug: null, name: 'SiteGuard Server Edition', editor: 'EG Secure Solutions', family: 'network_security', cpe: ['a:e-guardian:siteguard'] },
  { key: 'f5-ai-guardrails', slug: null, name: 'F5 AI Guardrails and AI Red Team', editor: 'F5', family: 'network_security', cpe: ['a:f5:ai_guardrails', 'a:f5:ai_red_team'] },
  { key: 'gpustack', slug: null, name: 'GPUStack', editor: 'GPUStack', family: 'application_server', cpe: ['a:gpustack:gpustack'] },
  { key: 'icagenda', slug: null, name: 'iCagenda for Joomla', editor: 'iCagenda', family: 'application_server', cpe: ['a:joomlic:icagenda'] },
  { key: 'page-builder-ck', slug: null, name: 'Page Builder CK for Joomla', editor: 'JoomlaCK', family: 'application_server', cpe: ['a:joomlack:page_builder_ck'] },
  { key: 'sp-page-builder', slug: null, name: 'SP Page Builder for Joomla', editor: 'JoomShaper', family: 'application_server', cpe: ['a:ollyo:sp_page_builder'] },
  { key: 'mrlg', slug: null, name: 'Multi-Router Looking Glass (MRLG)', editor: 'MRLG', family: 'network', cpe: ['a:multi-router_looking_glass_project:multi-router_looking_glass'] },
  { key: 'marimo', slug: null, name: 'marimo', editor: 'marimo', family: 'application_server', cpe: ['a:coreweave:marimo'] },
  { key: 'mirasvit-cache-warmer', slug: null, name: 'Mirasvit Full Page Cache Warmer', editor: 'Mirasvit', family: 'application_server', cpe: ['a:mirasvit:full_page_cache_warmer'] },
  { key: 'mail-assure', slug: null, name: 'N-able Mail Assure (SpamExperts)', editor: 'N-able', family: 'network_security', cpe: ['a:n-able:mail_assure'] },
  { key: 'nostromo', slug: null, name: 'nostromo (nhttpd)', editor: 'Nazgul', family: 'web_server', cpe: ['a:nazgul:nostromo_nhttpd'] },
  { key: 'webtop-media-transcoder', slug: null, name: 'Openwave Webtop Media Transcoder', editor: 'Openwave Messaging', family: 'messaging', cpe: ['a:openwave:webtop_media_transcoder'] },
  { key: 'oracle-adf', slug: null, name: 'Oracle Application Development Framework (ADF)', editor: 'Oracle', family: 'application_server', cpe: ['a:oracle:application_development_framework'] },
  { key: 'jai-ext', slug: null, name: 'JAI-EXT', editor: 'GeoSolutions', family: 'other', cpe: ['a:geosolutionsgroup:jai-ext'] },
  { key: 'monai-label', slug: null, name: 'MONAI Label', editor: 'Project MONAI', family: 'application_server', cpe: ['a:monai:monai_label'] },
  { key: 'projectsend', slug: null, name: 'ProjectSend', editor: 'ProjectSend', family: 'storage', cpe: ['a:projectsend:projectsend'] },
  { key: 'active-mail', slug: null, name: 'Active! mail', editor: 'QUALITIA', family: 'messaging', cpe: ['a:qualitia:active\\!_mail'] },
  { key: 'ray', slug: null, name: 'Ray', editor: 'Anyscale', family: 'application_server', cpe: ['a:anyscale:ray'] },
  { key: 'rocket-terminal-emulator-web', slug: null, name: 'Rocket Terminal Emulator Web Edition', editor: 'Rocket Software', family: 'integration', cpe: ['a:rocketsoftware:rocket_terminal_emulator'] },
  { key: 'skysea-client-view', slug: null, name: 'SKYSEA Client View', editor: 'Sky', family: 'administration', cpe: ['a:skygroup:skysea_client_view'] },
  { key: 'filezen', slug: null, name: 'FileZen', editor: 'Soliton Systems', family: 'integration', cpe: ['a:soliton:filezen'] },
  { key: 'output-messenger', slug: null, name: 'Output Messenger', editor: 'Srimax', family: 'messaging', cpe: ['a:srimax:output_messenger'] },
  { key: 'strapi', slug: 'strapi', name: 'Strapi', editor: 'Strapi', family: 'application_server', cpe: ['a:strapi:strapi'] },
  { key: 'unrealircd', slug: null, name: 'UnrealIRCd', editor: 'UnrealIRCd', family: 'messaging', cpe: ['a:unrealircd:unrealircd'] },
  { key: 'joomla-content-editor', slug: null, name: 'Joomla Content Editor (JCE)', editor: 'Widget Factory', family: 'application_server', cpe: ['a:widgetfactorylimited:jce'] },
  { key: 'zkteco-biotime', slug: null, name: 'ZKTeco BioTime', editor: 'ZKTeco', family: 'other', cpe: ['a:zkteco:biotime'] },
  // Everyday tools of the KEV catalog. `kind: 'utility'`: adopted as a utility unless another type is asked for.
  // Edge: the NVD product `edge` also holds the Edge retired in 2021, most of it without a version.
  { key: 'google-chrome', slug: null, name: 'Google Chrome', editor: 'Google', family: 'other', kind: 'utility', cpe: ['a:google:chrome'] },
  { key: 'microsoft-edge', slug: null, name: 'Microsoft Edge', editor: 'Microsoft', family: 'other', kind: 'utility', cpe: ['a:microsoft:edge_chromium'] },
  { key: 'mozilla-firefox', slug: null, name: 'Mozilla Firefox', editor: 'Mozilla', family: 'other', kind: 'utility', cpe: ['a:mozilla:firefox', 'a:mozilla:firefox_esr'] },
  { key: 'internet-explorer', slug: null, name: 'Microsoft Internet Explorer', editor: 'Microsoft', family: 'other', kind: 'utility', cpe: ['a:microsoft:internet_explorer'] },
  { key: 'microsoft-office', slug: 'office', name: 'Microsoft Office', editor: 'Microsoft', family: 'other', kind: 'utility', cpe: ['a:microsoft:office'], builds: { '2013 SP1': '15.0' } },
  { key: 'microsoft-365-apps', slug: null, name: 'Microsoft 365 Apps', editor: 'Microsoft', family: 'other', kind: 'utility', cpe: ['a:microsoft:365_apps'] },
  { key: 'adobe-acrobat', slug: null, name: 'Adobe Acrobat', editor: 'Adobe', family: 'other', kind: 'utility', cpe: ['a:adobe:acrobat', 'a:adobe:acrobat_dc'] },
  // Its own numbers (24.001.3xxxx), below those of the Acrobat of the year: one entry for both would accuse it for ever.
  { key: 'adobe-acrobat-2024', slug: null, name: 'Adobe Acrobat 2024', editor: 'Adobe', family: 'other', kind: 'utility', noCpe: 'Verified on 2026-12-29: the NVD files Acrobat 2024 and the Acrobat of the year under one product (a:adobe:acrobat). The CVE.org name tells them apart.' },
  { key: 'adobe-acrobat-reader', slug: null, name: 'Adobe Acrobat Reader', editor: 'Adobe', family: 'other', kind: 'utility', cpe: ['a:adobe:acrobat_reader', 'a:adobe:acrobat_reader_dc'] },
  { key: 'winrar', slug: null, name: 'WinRAR', editor: 'RARLAB', family: 'other', kind: 'utility', cpe: ['a:rarlab:winrar'] },
  { key: '7-zip', slug: null, name: '7-Zip', editor: 'Igor Pavlov', family: 'other', kind: 'utility', cpe: ['a:7-zip:7-zip'] },
  { key: 'notepad-plus-plus', slug: null, name: 'Notepad++', editor: 'Don Ho', family: 'other', kind: 'utility', cpe: ['a:notepad-plus-plus:notepad\\+\\+'] },
];

// CVE.org writes "ESX" for ESXi in 2026, and names the former ESX in no record.
const ESXI_NAMES = [
  { vendor: "n/a", product: "VMware ESXi" },
  { vendor: "VMware", product: "ESX" },
  { vendor: "VMware", product: "ESXi" },
  { vendor: "VMware", product: "VMware ESX" },
  { vendor: "VMware", product: "VMware ESXi" },
];
const VCENTER_NAMES = [
  { vendor: "n/a", product: "VMware vCenter Server" },
  { vendor: "VMware", product: "VMware vCenter Server" },
  { vendor: "vmware", product: "vcenter_server" },
  { vendor: "VMware", product: "vCenter" },
  { vendor: "VMware", product: "VMware vCenter" },
  { vendor: "VMware", product: "VMware vCenter Server (vCenter Server)" },
];

/**
 * Names the publishers write in their CVE Records (`affected` vendor and product), by catalog key,
 * copied into `cve_names` of PRODUCTS. Read on the CVE.org records of the last 24 months (October 2026):
 * the pairs that the NVD filed under the entry's CPE identifiers, kept by hand. A name that carries a
 * release has its `version` (`Windows Server 2019` for the versions labelled `2019`). Red Hat entries
 * have none: Red Hat records carry CPE identifiers. A product named as its own vendor (`Plesk / Plesk`) is
 * listed once its records are read one by one: `Sentry / Sentry` is not Ivanti Sentry. Terms: backend/src/technologies/catalog/LICENSE-cve.txt.
 */
const CVE_NAMES = {
  "ansible-automation-platform": [
    { vendor: "n/a", product: "Red Hat Ansible Automation Platform" },
  ],
  "ibm-semeru-runtime": [
    { vendor: "IBM", product: "Semeru Runtime" },
  ],
  "draytek-vigorconnect": [
    { vendor: "draytek", product: "vigorconnect" },
    { vendor: "n/a", product: "Draytek VigorConnect" },
  ],
  cityworks: [
    { vendor: "Trimble", product: "Cityworks" },
  ],
  otobo: [
    { vendor: "Rother OSS", product: "OTOBO" },
  ],
  "ansible-core": [
    { vendor: "Red Hat", product: "ansible-core" },
  ],
  contour: [
    { vendor: "projectcontour", product: "contour" },
  ],
  teleport: [
    { vendor: "gravitational", product: "teleport" },
  ],
  "windows-server": [
    { vendor: "Microsoft", product: "Windows Server 2025", version: "2025" },
    { vendor: "Microsoft", product: "Windows Server 2025 (Server Core installation)", version: "2025" },
    { vendor: "Microsoft", product: "Windows Server 2022", version: "2022" },
    { vendor: "Microsoft", product: "Windows Server 2022, 23H2 Edition (Server Core installation)", version: "2022" },
    { vendor: "Microsoft", product: "Windows Server 2019", version: "2019" },
    { vendor: "Microsoft", product: "Windows Server 2019 (Server Core installation)", version: "2019" },
    { vendor: "Microsoft", product: "Windows Server 2016", version: "2016" },
    { vendor: "Microsoft", product: "Windows Server 2016 (Server Core installation)", version: "2016" },
    { vendor: "Microsoft", product: "Windows Server 2012 R2", version: "2012 R2" },
    { vendor: "Microsoft", product: "Windows Server 2012 R2 (Server Core installation)", version: "2012 R2" },
    { vendor: "Microsoft", product: "Windows Server 2012", version: "2012" },
    { vendor: "Microsoft", product: "Windows Server 2012 (Server Core installation)", version: "2012" },
    { vendor: "Microsoft", product: "Windows Server 2008 R2 Service Pack 1", version: "2008 R2" },
    { vendor: "Microsoft", product: "Windows Server 2008 R2 Service Pack 1 (Server Core installation)", version: "2008 R2" },
    { vendor: "Microsoft", product: "Windows Server 2008 Service Pack 2", version: "2008" },
    { vendor: "Microsoft", product: "Windows Server 2008 Service Pack 2 (Server Core installation)", version: "2008" },
    { vendor: "Microsoft", product: "Windows Server 2008 R2", version: "2008 R2" },
    { vendor: "Microsoft", product: "Windows Server 2008 R2 Systems Service Pack 1", version: "2008 R2" },
    { vendor: "Microsoft", product: "Windows Server 2008", version: "2008" },
  ],
  // Operating systems (October 2026 lot): Canonical and SUSE publish the release in the product name.
  // SLES names keep the major only: the matching compares the major, and a service pack name
  // (`15 SP5`) would hide the names of the whole major from that service pack (the longest
  // release wins).
  ubuntu: [
    { vendor: "Canonical", product: "Ubuntu Linux" },
    { vendor: "Canonical", product: "Ubuntu" },
    { vendor: "Canonical", product: "Ubuntu 26.04 LTS", version: "26.04" },
    { vendor: "Canonical", product: "Ubuntu 24.04 LTS", version: "24.04" },
    { vendor: "Canonical", product: "Ubuntu 22.04 LTS", version: "22.04" },
    { vendor: "Canonical", product: "Ubuntu 20.04 LTS", version: "20.04" },
    { vendor: "Canonical", product: "Ubuntu 18.04 LTS", version: "18.04" },
    { vendor: "Canonical", product: "Ubuntu 16.04 LTS", version: "16.04" },
  ],
  sles: [
    { vendor: "SUSE", product: "SUSE Linux Enterprise Server" },
    { vendor: "SUSE", product: "SUSE Linux Enterprise Server 15", version: "15" },
    { vendor: "SUSE", product: "SUSE Linux Enterprise Server 15-LTSS", version: "15" },
    { vendor: "SUSE", product: "SUSE Linux Enterprise Server 15 SP1", version: "15" },
    { vendor: "SUSE", product: "SUSE Linux Enterprise Server 15 SP4-LTSS", version: "15" },
    { vendor: "SUSE", product: "SUSE Linux Enterprise Server 15 SP5-LTSS", version: "15" },
    { vendor: "SUSE", product: "SUSE Linux Enterprise Server 15 SP6", version: "15" },
    { vendor: "SUSE", product: "SUSE Linux Enterprise Server 15 SP6-LTSS", version: "15" },
    { vendor: "SUSE", product: "SUSE Linux Enterprise Server 15 SP7", version: "15" },
    { vendor: "SUSE", product: "SUSE Linux Enterprise Server 12", version: "12" },
    { vendor: "SUSE", product: "SUSE Linux Enterprise Server 12-SP4", version: "12" },
    { vendor: "SUSE", product: "SUSE Linux Enterprise Server 12-SP5", version: "12" },
    { vendor: "SUSE", product: "SUSE Linux Enterprise Server 11", version: "11" },
    { vendor: "SUSE", product: "SUSE Linux Enterprise Server 11-SP4-LTSS", version: "11" },
  ],
  mssqlserver: [
    { vendor: "Microsoft", product: "Microsoft SQL Server 2025 (CU 6)", version: "2025" },
    { vendor: "Microsoft", product: "Microsoft SQL Server 2025 CU10", version: "2025" },
    { vendor: "Microsoft", product: "Microsoft SQL Server 2022 (CU 20)", version: "2022" },
    { vendor: "Microsoft", product: "Microsoft SQL Server 2025 for x64-based Systems (GDR)", version: "2025" },
    { vendor: "Microsoft", product: "Microsoft SQL Server 2025 (CU8)", version: "2025" },
    { vendor: "Microsoft", product: "Microsoft SQL Server 2022 (GDR)", version: "2022" },
    { vendor: "Microsoft", product: "Microsoft SQL Server 2022 (CU 26)", version: "2022" },
    { vendor: "Microsoft", product: "Microsoft SQL Server 2019 (GDR)", version: "2019" },
    { vendor: "Microsoft", product: "Microsoft SQL Server 2019 (CU 32)", version: "2019" },
    { vendor: "Microsoft", product: "Microsoft SQL Server 2017 (GDR)", version: "2017" },
    { vendor: "Microsoft", product: "Microsoft SQL Server 2017 (CU 31)", version: "2017" },
    { vendor: "Microsoft", product: "Microsoft SQL Server 2016 Service Pack 3 (GDR)", version: "2016" },
    { vendor: "Microsoft", product: "Microsoft SQL Server 2016 Service Pack 3 Azure Connect Feature Pack", version: "2016" },
    { vendor: "Microsoft", product: "Microsoft SQL Server 2019 (CU 29)", version: "2019" },
  ],
  msexchange: [
    { vendor: "Microsoft", product: "Microsoft Exchange Server Subscription Edition RTM", version: "Subscription Edition" },
    { vendor: "Microsoft", product: "Microsoft Exchange Server 2019 Cumulative Update 15", version: "2019 CU15" },
    { vendor: "Microsoft", product: "Microsoft Exchange Server 2019 Cumulative Update 14", version: "2019 CU14" },
    { vendor: "Microsoft", product: "Microsoft Exchange Server 2016 Cumulative Update 23", version: "2016 CU23" },
  ],
  dotnet: [
    { vendor: "Microsoft", product: ".NET 10.0", version: "10" },
    { vendor: "Microsoft", product: ".NET 9.0", version: "9" },
    { vendor: "Microsoft", product: ".NET 8.0", version: "8" },
    { vendor: "Microsoft", product: ".NET 6.0", version: "6" },
    { vendor: "Microsoft", product: ".NET 7.0", version: "7" },
  ],
  powershell: [
    { vendor: "Microsoft", product: "PowerShell 7.7", version: "7.7" },
    { vendor: "Microsoft", product: "PowerShell 7.6", version: "7.6" },
    { vendor: "Microsoft", product: "PowerShell 7.5", version: "7.5" },
    { vendor: "Microsoft", product: "PowerShell 7.4", version: "7.4" },
    { vendor: "Microsoft", product: "PowerShell Core" },
  ],
  "entra-id": [
    { vendor: "Microsoft", product: "Microsoft Entra" },
    { vendor: "Microsoft", product: "Azure Active Directory" },
  ],
  "azure-kubernetes-service": [
    { vendor: "Microsoft", product: "Azure Kubernetes Service" },
  ],
  jenkins: [
    { vendor: "Jenkins Project", product: "Jenkins" },
    { vendor: "jenkins", product: "jenkins" },
  ],
  tomcat: [
    { vendor: "Apache Software Foundation", product: "Apache Tomcat" },
  ],
  "eclipse-jetty": [
    { vendor: "Eclipse Foundation", product: "Eclipse Jetty" },
    { vendor: "Eclipse Foundation", product: "Jetty" },
    { vendor: "The Eclipse Foundation", product: "Eclipse Jetty" },
    { vendor: "Eclipse Jetty", product: "Eclipse Jetty" },
  ],
  commvault: [
    { vendor: "Commvault", product: "Commvault" },
    { vendor: "Commvault", product: "Commvault Cloud" },
  ],
  "veeam-backup-and-replication": [
    { vendor: "Veeam", product: "Backup and Replication" },
    { vendor: "Veeam", product: "Backup & Replication" },
  ],
  containerd: [
    { vendor: "containerd", product: "containerd" },
  ],
  podman: [
    { vendor: "containers", product: "podman" },
    { vendor: "n/a", product: "podman" },
    { vendor: "podman-container-tools", product: "podman" },
    { vendor: "Podman", product: "podman" },
  ],
  "apache-cassandra": [
    { vendor: "Apache Software Foundation", product: "Apache Cassandra" },
  ],
  elasticsearch: [
    { vendor: "Elastic", product: "Elasticsearch" },
  ],
  "ibm-db2": [
    { vendor: "IBM Corporation", product: "DB2 for Linux, UNIX and Windows" },
    { vendor: "IBM", product: "IBM Db2" },
    { vendor: "IBM", product: "Db2" },
    { vendor: "IBM", product: "Db2 for Linux, UNIX and Windows" },
  ],
  memcached: [
    { vendor: "n/a", product: "memcached" },
    { vendor: "memcached", product: "memcached" },
  ],
  mongodb: [
    { vendor: "mongodb", product: "mongodb" },
    { vendor: "MongoDB Inc.", product: "Server" },
    { vendor: "MongoDB", product: "MongoDB Server" },
    { vendor: "MongoDB Inc", product: "MongoDB Server" },
  ],
  postgresql: [
    { vendor: "n/a", product: "PostgreSQL" },
    { vendor: "PostgreSQL", product: "PostgreSQL" },
  ],
  redis: [
    { vendor: "redis", product: "redis" },
  ],
  valkey: [
    { vendor: "Valkey", product: "Valkey" },
    { vendor: "valkey-io", product: "valkey" },
  ],
  authentik: [
    { vendor: "Authentik Security", product: "authentik" },
    { vendor: "goauthentik", product: "authentik" },
  ],
  "apache-apisix": [
    { vendor: "Apache Software Foundation", product: "Apache APISIX" },
  ],
  "apache-nifi": [
    { vendor: "Apache Software Foundation", product: "Apache NiFi" },
  ],
  "apache-activemq": [
    { vendor: "Apache Software Foundation", product: "Apache ActiveMQ" },
    { vendor: "Apache Software Foundation", product: "Apache ActiveMQ All" },
    { vendor: "Apache Software Foundation", product: "Apache ActiveMQ Broker" },
  ],
  "apache-artemis": [
    { vendor: "Apache Software Foundation", product: "Apache ActiveMQ Artemis" },
    { vendor: "Apache Software Foundation", product: "Apache Artemis" },
  ],
  "apache-kafka": [
    { vendor: "Apache Software Foundation", product: "Apache Kafka" },
  ],
  dovecot: [
    { vendor: "Open-Xchange GmbH", product: "OX Dovecot CE" },
    { vendor: "Open-Xchange GmbH", product: "OX Dovecot Pro" },
  ],
  rabbitmq: [
    { vendor: "rabbitmq", product: "rabbitmq-server" },
  ],
  checkmk: [
    { vendor: "Tribe29", product: "Checkmk" },
    { vendor: "Checkmk GmbH", product: "Checkmk" },
    { vendor: "checkmk", product: "checkmk" },
  ],
  grafana: [
    { vendor: "Grafana", product: "Grafana OSS" },
    { vendor: "Grafana", product: "Grafana" },
    { vendor: "Grafana", product: "Grafana Enterprise" },
  ],
  prometheus: [
    { vendor: "prometheus", product: "prometheus" },
  ],
  splunk: [
    { vendor: "Splunk", product: "Splunk Enterprise" },
  ],
  zabbix: [
    { vendor: "Zabbix", product: "Zabbix" },
  ],
  "bind-9": [
    { vendor: "ISC", product: "BIND 9" },
  ],
  "hashicorp-vault": [
    { vendor: "HashiCorp", product: "Vault" },
    { vendor: "HashiCorp", product: "Vault Enterprise" },
  ],
  "oracle-linux": [
    { vendor: "Oracle Corporation", product: "Oracle Linux" },
  ],
  nodejs: [
    { vendor: "The Node.js Project", product: "Node.js" },
    { vendor: "Node.js", product: "Node.js" },
    { vendor: "nodejs", product: "nodejs" },
    { vendor: "nodejs", product: "node" },
  ],
  php: [
    { vendor: "php", product: "php" },
    { vendor: "PHP Group", product: "PHP" },
  ],
  python: [
    { vendor: "Python Software Foundation", product: "CPython" },
  ],
  "apache-http-server": [
    { vendor: "Apache Software Foundation", product: "Apache HTTP Server" },
  ],
  caddy: [
    { vendor: "caddyserver", product: "caddy" },
  ],
  haproxy: [
    { vendor: "HAProxy", product: "HAProxy" },
  ],
  squid: [
    { vendor: "squid-cache", product: "squid" },
  ],
  traefik: [
    { vendor: "traefik", product: "traefik" },
  ],
  // October 2026 lot: pairs that pass the suggestion rules (at least 3 shared CVE, share 0.2,
  // precision 0.5) on the NVD lists of the entry's identifiers.
  centreon: [
    { vendor: "centreon", product: "centreon_web" },
    { vendor: "Centreon", product: "Centreon" },
    { vendor: "Centreon", product: "Infra Monitoring" },
    { vendor: "Centreon", product: "web" },
  ],
  "citrix-vad": [
    { vendor: "n/a", product: "Citrix Virtual Apps and Desktops" },
  ],
  clickhouse: [
    { vendor: "ClickHouse", product: "ClickHouse" },
    { vendor: "n/a", product: "ClickHouse" },
    { vendor: "yandex", product: "clickhouse" },
  ],
  "docker-engine": [
    { vendor: "Docker", product: "Docker Engine" },
    { vendor: "moby", product: "moby" },
  ],
  go: [
    { vendor: "golang", product: "go" },
  ],
  graylog: [
    { vendor: "Graylog2", product: "graylog2-server" },
  ],
  harbor: [
    { vendor: "goharbor", product: "harbor" },
    { vendor: "Harbor", product: "Harbor" },
    { vendor: "n/a", product: "Harbor" },
  ],
  "ibm-mq": [
    { vendor: "IBM", product: "MQ" },
  ],
  icinga: [
    { vendor: "Icinga", product: "icinga2" },
  ],
  keycloak: [
    { vendor: "Keycloak", product: "keycloak" },
    { vendor: "n/a", product: "keycloak" },
  ],
  kubernetes: [
    { vendor: "Kubernetes", product: "Kubernetes" },
  ],
  mariadb: [
    { vendor: "MariaDB", product: "MariaDB Server" },
    { vendor: "MariaDB Foundation", product: "MariaDB Server" },
    { vendor: "MariaDB", product: "MariaDB" },
    { vendor: "MariaDB", product: "server" },
  ],
  "mulesoft-runtime": [
    { vendor: "n/a", product: "Mulesoft" },
  ],
  mysql: [
    { vendor: "Oracle Corporation", product: "MySQL Server" },
  ],
  neo4j: [
    { vendor: "Neo4j", product: "Neo4j" },
    { vendor: "Neo4j", product: "Neo4j Enterprise Edition" },
    { vendor: "neo4j", product: "Enterprise Edition" },
  ],
  nginx: [
    { vendor: "F5", product: "NGINX Open Source" },
    { vendor: "f5", product: "nginx" },
    { vendor: "nginx", product: "nginx" },
  ],
  opensearch: [
    { vendor: "opensearch-project", product: "OpenSearch" },
    { vendor: "OpenSearch", product: "OpenSearch" },
    { vendor: "OpenSearch", product: "security" },
    { vendor: "opensearch-project", product: "security" },
  ],
  opnsense: [
    { vendor: "Deciso", product: "OPNsense" },
    { vendor: "Deciso B.V.", product: "OPNsense" },
    { vendor: "Opnsense", product: "OPNsense" },
  ],
  "veeam-one": [
    { vendor: "Veeam", product: "One" },
  ],
  // October 2026, catalogue enrichi: publisher names from CVE.org
  // (planning/catalogue-enrichi/cve-names.json). A name that carries a release keeps its
  // version. Stormshield is added by hand: ten CVE in the window, a precise name, and the
  // thresholds could not be measured without an NVD analysis.
  "apache-airflow": [
    { vendor: "n/a", product: "Apache Airflow" },
    { vendor: "apache", product: "airflow" },
    { vendor: "Apache Software Foundation", product: "Apache Airflow", version: null },
  ],
  "apache-spark": [
    { vendor: "Apache Software Foundation", product: "Apache Spark", version: null },
  ],
  "apache-struts": [
    { vendor: "Apache Software Foundation", product: "Apache Struts", version: null },
  ],
  "arista-eos": [
    { vendor: "Arista Networks", product: "EOS", version: null },
  ],
  "artifactory": [
    { vendor: "jfrog", product: "artifactory", version: null },
  ],
  "aruba-aos-cx": [
    { vendor: "Hewlett Packard Enterprise (HPE)", product: "HPE Aruba Networking AOS-CX" },
    { vendor: "Hewlett Packard Enterprise (HPE)", product: "AOS-CX", version: null },
  ],
  "azure-devops-server": [
    { vendor: "Microsoft", product: "Azure DevOps Server 2022", version: "2022" },
  ],
  "big-ip": [
    { vendor: "F5", product: "BIG-IP", version: null },
  ],
  "bitbucket": [
    { vendor: "Atlassian", product: "Bitbucket Data Center", version: null },
  ],
  "check-point-gaia": [
    { vendor: "checkpoint", product: "Quantum Security Gateway", version: null },
    { vendor: "checkpoint", product: "Quantum Security Management", version: null },
    { vendor: "checkpoint", product: "Check Point Mobile Access", version: null },
  ],
  "cisco-asa": [
    { vendor: "Cisco", product: "Cisco Secure Firewall Adaptive Security Appliance (ASA) Software", version: null },
    { vendor: "Cisco", product: "Cisco Adaptive Security Appliance (ASA) Software", version: null },
    { vendor: "cisco", product: "adaptive_security_appliance_software", version: null },
  ],
  "cisco-ftd": [
    { vendor: "Cisco", product: "Cisco Secure Firewall Threat Defense (FTD) Software", version: null },
    { vendor: "Cisco", product: "Cisco Firepower Threat Defense Software", version: null },
    { vendor: "cisco", product: "firepower_threat_defense_software", version: null },
  ],
  "cisco-ios-xe": [
    { vendor: "Cisco", product: "Cisco IOS XE Software", version: null },
  ],
  "cisco-nx-os": [
    { vendor: "Cisco", product: "Cisco NX-OS Software", version: null },
  ],
  "confluence": [
    { vendor: "Atlassian", product: "Confluence Data Center", version: null },
    { vendor: "Atlassian", product: "Confluence Server", version: null },
  ],
  "consul": [
    { vendor: "HashiCorp", product: "Consul", version: null },
    { vendor: "HashiCorp", product: "Consul Enterprise", version: null },
  ],
  "cortex-xdr": [
    { vendor: "Palo Alto Networks", product: "Cortex XDR Agent", version: null },
  ],
  "dell-data-domain": [
    { vendor: "Dell", product: "Dell PowerProtect Data Domain with Data Domain Operating System (DD OS) LTS2023" },
    { vendor: "Dell", product: "Dell PowerProtect Data Domain with Data Domain Operating System (DD OS) LTS2024" },
    { vendor: "Dell", product: "Dell PowerProtect Data Domain with Data Domain Operating System (DD OS) of Feature Release" },
    { vendor: "Dell", product: "PowerProtect Data Domain", version: null },
    { vendor: "Dell", product: "PowerProtect Data Domain with Data Domain Operating System (DD OS) LTS2023", version: null },
    { vendor: "Dell", product: "PowerProtect Data Domain with Data Domain Operating System (DD OS) LTS2024", version: null },
    { vendor: "Dell", product: "PowerProtect Data Domain with Data Domain Operating System (DD OS) of Feature Release", version: null },
  ],
  "dell-powerscale": [
    { vendor: "Dell", product: "PowerScale OneFS", version: null },
  ],
  "dell-powerstore": [
    { vendor: "Dell", product: "PowerStore 500T", version: null },
    { vendor: "Dell", product: "PowerStore 1000T", version: null },
    { vendor: "Dell", product: "PowerStore 1200T", version: null },
    { vendor: "Dell", product: "PowerStore 3000T", version: null },
    { vendor: "Dell", product: "PowerStore 3200Q", version: null },
    { vendor: "Dell", product: "PowerStore 3200T", version: null },
    { vendor: "Dell", product: "PowerStore 5000T", version: null },
    { vendor: "Dell", product: "PowerStore 5200Q", version: null },
    { vendor: "Dell", product: "PowerStore 5200T", version: null },
    { vendor: "Dell", product: "PowerStore 7000T", version: null },
    { vendor: "Dell", product: "PowerStore 9000T", version: null },
    { vendor: "Dell", product: "PowerStore 9200T", version: null },
  ],
  "dell-unity": [
    { vendor: "DELL EMC", product: "Unity" },
    { vendor: "Dell", product: "Unity", version: null },
  ],
  "drupal": [
    { vendor: "Drupal", product: "Core" },
    { vendor: "Drupal", product: "Drupal core", version: null },
    { vendor: "drupal core", product: "drupal core" },
  ],
  "envoy": [
    { vendor: "n/a", product: "Envoy" },
    { vendor: "envoyproxy", product: "envoy", version: null },
  ],
  "exim": [
    { vendor: "Exim", product: "Exim", version: null },
  ],
  "fortios": [
    { vendor: "Fortinet", product: "FortiOS", version: null },
    { vendor: "n/a", product: "Fortinet FortiOS" },
  ],
  "gitlab": [
    { vendor: "GitLab", product: "GitLab", version: null },
  ],
  "ibm-aix": [
    { vendor: "IBM", product: "AIX", version: null },
  ],
  "ibm-i": [
    { vendor: "IBM", product: "i", version: null },
  ],
  "ibm-websphere": [
    { vendor: "IBM", product: "WebSphere Application Server", version: null },
  ],
  "istio": [
    { vendor: "istio", product: "istio", version: null },
  ],
  "ivanti-connect-secure": [
    { vendor: "Ivanti", product: "Connect Secure", version: null },
  ],
  "jira-service-management": [
    { vendor: "atlassian", product: "jira_service_management" },
    { vendor: "Atlassian", product: "Jira Service Management Data Center", version: null },
    { vendor: "Atlassian", product: "Jira Service Management Server", version: null },
  ],
  "jira-software": [
    { vendor: "Atlassian", product: "Jira Server", version: null },
    { vendor: "Atlassian", product: "Jira Data Center", version: null },
  ],
  "juniper-junos": [
    { vendor: "juniper", product: "junos_os" },
    { vendor: "Juniper Networks", product: "Junos OS", version: null },
    { vendor: "Juniper Networks", product: "Junos OS Evolved", version: null },
  ],
  "kibana": [
    { vendor: "Elastic", product: "Kibana", version: null },
  ],
  "log4j": [
    { vendor: "Apache Software Foundation", product: "Apache Log4j Core", version: null },
  ],
  "logstash": [
    { vendor: "Elastic", product: "Logstash", version: null },
  ],
  "netapp-ontap": [
    { vendor: "NetApp", product: "ONTAP 9", version: "9" },
  ],
  "netscaler-adc": [
    { vendor: "Citrix", product: "NetScaler ADC" },
    { vendor: "Citrix", product: "NetScaler Gateway" },
    { vendor: "NetScaler", product: "ADC", version: null },
    { vendor: "NetScaler", product: "Gateway", version: null },
    { vendor: "Citrix NetScaler", product: "ADC", version: null },
    { vendor: "Citrix NetScaler", product: "Gateway", version: null },
  ],
  "nexus": [
    { vendor: "Sonatype", product: "Nexus Repository 3", version: "3" },
    { vendor: "Sonatype", product: "Nexus Repository", version: null },
  ],
  "oracle-solaris": [
    { vendor: "oracle", product: "solaris" },
    { vendor: "Oracle Corporation", product: "Oracle Solaris", version: null },
  ],
  "oracle-weblogic": [
    { vendor: "oracle", product: "weblogic_server" },
    { vendor: "Oracle Corporation", product: "Oracle WebLogic Server", version: null },
    { vendor: "Oracle Corporation", product: "WebLogic Server", version: null },
  ],
  "pangp": [
    { vendor: "Palo Alto Networks", product: "GlobalProtect" },
    { vendor: "Palo Alto Networks", product: "GlobalProtect App", version: null },
    { vendor: "Palo Alto Networks", product: "GlobalProtect UWP App", version: null },
  ],
  "panos": [
    { vendor: "Palo Alto Networks", product: "PAN-OS", version: null },
  ],
  "pure-purity-fa": [
    { vendor: "PureStorage", product: "FlashArray", version: null },
  ],
  "routeros": [
    { vendor: "Mikrotik", product: "RouterOS", version: null },
  ],
  "sharepoint": [
    { vendor: "Microsoft", product: "Microsoft SharePoint Server Subscription Edition", version: "Subscription Edition" },
    { vendor: "Microsoft", product: "Microsoft SharePoint Server 2019", version: "2019" },
    { vendor: "Microsoft", product: "Microsoft SharePoint Enterprise Server 2016", version: "2016" },
  ],
  "sns-firmware": [
    { vendor: "Stormshield", product: "Stormshield Network Security", version: null },
  ],
  "solr": [
    { vendor: "Apache Software Foundation", product: "Apache Solr", version: null },
  ],
  "sonarqube-server": [
    { vendor: "SonarSource", product: "SonarQube", version: null },
    { vendor: "Sonarqube", product: "SonarQube" },
  ],
  "sophos-firewall": [
    { vendor: "Sophos", product: "Sophos Firewall", version: null },
  ],
  "spring-boot": [
    { vendor: "Spring", product: "Spring Boot", version: null },
  ],
  "spring-framework": [
    { vendor: "Spring by VMware", product: "Spring Framework" },
    { vendor: "spring_by_vmware_tanzu", product: "spring_framework" },
    { vendor: "VMware", product: "Spring Framework" },
    { vendor: "n/a", product: "Spring Framework" },
    { vendor: "Spring", product: "Spring Framework", version: null },
  ],
  "synology-dsm": [
    { vendor: "Synology", product: "DiskStation Manager (DSM)", version: null },
  ],
  "wordpress": [
    { vendor: "WordPress Foundation", product: "WordPress" },
    { vendor: "Automattic", product: "WordPress" },
    { vendor: "WordPress", product: "WordPress", version: null },
  ],
  "zookeeper": [
    { vendor: "Apache Software Foundation", product: "Apache ZooKeeper", version: null },
  ],
  // December 2026: names of entries that had none, then of the entries added that month. Each one is
  // published on CVE.org. A name that also covers another product is left out.
  puppet: [
    { vendor: "Perforce", product: "Puppet Core" },
    { vendor: "Puppet", product: "Puppet Agent" },
  ],
  salt: [
    { vendor: "VMware", product: "SALT" },
    { vendor: "Salt Project", product: "Salt" },
    { vendor: "SaltStack", product: "Salt" },
    { vendor: "Salt", product: "SALT" },
  ],
  terraform: [
    { vendor: "HashiCorp", product: "Terraform" },
  ],
  "veritas-netbackup": [
    { vendor: "veritas", product: "netbackup" },
    { vendor: "Cohesity", product: "NetBackup Administration Console web interface" },
  ],
  "rubrik-cdm": [
    { vendor: "rubrik", product: "cdm" },
  ],
  "veeam-backup-for-microsoft-365": [
    { vendor: "Veeam", product: "Backup for Microsoft 365" },
  ],
  rancher: [
    { vendor: "SUSE", product: "Rancher" },
    { vendor: "Rancher", product: "Rancher" },
  ],
  "amazon-aurora-mysql": [
    { vendor: "Amazon", product: "Aurora MySQL" },
  ],
  "amazon-opensearch": [
    { vendor: "AWS", product: "Amazon OpenSearch Service" },
    { vendor: "Amazon", product: "Amazon OpenSearch Service" },
  ],
  "amazon-rds-mariadb": [
    { vendor: "Amazon", product: "RDS for MariaDB" },
  ],
  "amazon-rds-mysql": [
    { vendor: "Amazon", product: "RDS for MySQL" },
  ],
  "azure-database-for-postgresql": [
    { vendor: "Microsoft", product: "Azure Database for PostgreSQL Flexible Server" },
  ],
  "couchbase-server": [
    { vendor: "couchbase", product: "couchbase_server" },
    { vendor: "couchbase", product: "server" },
  ],
  influxdb: [
    { vendor: "influxdata", product: "influxdb" },
  ],
  "oracle-database": [
    { vendor: "Oracle", product: "Oracle Database" },
    { vendor: "Oracle Corporation", product: "Oracle Database Server" },
    { vendor: "Oracle Corporation", product: "Database - Enterprise Edition" },
    { vendor: "Oracle Corporation", product: "Oracle Database" },
  ],
  samba: [
    { vendor: "Samba", product: "Samba" },
    { vendor: "The Samba Team", product: "samba" },
    { vendor: "The Samba Project", product: "samba" },
    { vendor: "Red Hat", product: "samba" },
    { vendor: "n/a", product: "samba" },
    { vendor: "[UNKNOWN]", product: "samba" },
  ],
  "nutanix-aos": [
    { vendor: "Nutanix", product: "Acropolis Operating System (AOS)" },
  ],
  "nutanix-prism": [
    { vendor: "Nutanix", product: "Prism Central" },
  ],
  ovirt: [
    { vendor: "n/a", product: "ovirt-engine" },
    { vendor: "ovirt-engine", product: "ovirt-engine" },
  ],
  "proxmox-ve": [
    { vendor: "proxmox", product: "virtual_environment" },
    { vendor: "Proxmox Server Solutions GmbH", product: "Proxmox Virtual Environment (VE)" },
  ],
  "vmware-cloud-foundation": [
    { vendor: "n/a", product: "VMware Cloud Foundation" },
    { vendor: "VMware", product: "Cloud Foundation" },
    { vendor: "VMware", product: "VMware Cloud Foundation" },
    { vendor: "broadcom", product: "vmware_cloud_foundation" },
  ],
  esxi: ESXI_NAMES,
  vcenter: VCENTER_NAMES,
  vsphere: [...ESXI_NAMES, ...VCENTER_NAMES],
  "kong-gateway": [
    { vendor: "Kong Inc.", product: "Kong Gateway Enterprise" },
    { vendor: "Kong", product: "Kong Enterprise Gateway" },
  ],
  postfix: [
    { vendor: "Postfix", product: "Postfix" },
  ],
  "proxmox-mail-gateway": [
    { vendor: "proxmox", product: "mail_gateway" },
  ],
  "grafana-loki": [
    { vendor: "Grafana", product: "Loki" },
  ],
  prtg: [
    { vendor: "Paessler", product: "PRTG Network Monitor" },
    { vendor: "Paessler GmbH", product: "PRTG Network Monitor" },
  ],
  debian: [
    { vendor: "debian", product: "debian_linux" },
  ],
  "eclipse-temurin": [
    { vendor: "Eclipse Foundation", product: "Adoptium Temurin" },
  ],
  "azul-zulu": [
    { vendor: "azul", product: "zulu" },
  ],
  "oracle-jdk": [
    { vendor: "Oracle Corporation", product: "Oracle Java SE" },
    { vendor: "Oracle Corporation", product: "Java SE JDK and JRE" },
    { vendor: "Oracle Corporation", product: "Java" },
    { vendor: "oracle", product: "java_se" },
    { vendor: "Oracle Corporation", product: "Oracle Java SE, Oracle GraalVM for JDK, Oracle GraalVM Enterprise Edition" },
  ],
  ruby: [
    { vendor: "Ruby", product: "Ruby" },
    { vendor: "ruby-lang", product: "Ruby" },
  ],
  ceph: [
    { vendor: "ceph", product: "ceph" },
    { vendor: "The Ceph Project", product: "ceph" },
    { vendor: "Red Hat", product: "Ceph" },
    { vendor: "Red Hat, Inc.", product: "ceph" },
    { vendor: "n/a", product: "ceph" },
    { vendor: "[UNKNOWN]", product: "ceph" },
  ],
  truenas: [
    { vendor: "iXsystems", product: "TrueNAS CORE" },
    { vendor: "iXsystems", product: "TrueNAS SCALE" },
    { vendor: "TrueNAS", product: "TrueNAS" },
  ],
  freebsd: [
    { vendor: "FreeBSD", product: "FreeBSD" },
  ],
  openbsd: [
    { vendor: "OpenBSD", product: "OpenBSD" },
  ],
  opensuse: [
    { vendor: "openSUSE", product: "Leap" },
    { vendor: "openSUSE", product: "openSUSE Leap 15.4", version: "Leap 15.4" },
    { vendor: "SUSE", product: "openSUSE Leap 15.5", version: "Leap 15.5" },
    { vendor: "SUSE", product: "openSUSE Leap 15.6", version: "Leap 15.6" },
    { vendor: "SUSE", product: "openSUSE Leap 16.0", version: "Leap 16.0" },
    { vendor: "SUSE", product: "openSUSE Leap 16.1", version: "Leap 16.1" },
  ],
  "suse-linux-micro": [
    { vendor: "SUSE", product: "SUSE Linux Enterprise Micro 5.3", version: "5.3" },
    { vendor: "SUSE", product: "SUSE Linux Enterprise Micro 5.4", version: "5.4" },
    { vendor: "SUSE", product: "SUSE Linux Enterprise Micro 5.5", version: "5.5" },
  ],
  "apache-couchdb": [
    { vendor: "Apache Software Foundation", product: "Apache CouchDB" },
  ],
  "apache-hadoop": [
    { vendor: "Apache Software Foundation", product: "Apache Hadoop" },
  ],
  hbase: [
    { vendor: "Apache Software Foundation", product: "Apache HBase" },
  ],
  arangodb: [
    { vendor: "arangodb", product: "arangodb" },
    { vendor: "Arangodb", product: "ArangoDB Community Edition" },
  ],
  etcd: [
    { vendor: "etcd-io", product: "etcd" },
    { vendor: "The etcd Project", product: "etcd" },
  ],
  tarantool: [
    { vendor: "n/a", product: "Tarantool" },
    { vendor: "Tarantool", product: "Tarantool" },
  ],
  vitess: [
    { vendor: "vitessio", product: "vitess" },
  ],
  "apache-flink": [
    { vendor: "Apache Software Foundation", product: "Apache Flink" },
  ],
  coldfusion: [
    { vendor: "Adobe", product: "ColdFusion" },
    { vendor: "Adobe", product: "ColdFusion 2025", version: "2025" },
    { vendor: "Adobe", product: "ColdFusion 2023", version: "2023" },
  ],
  "craft-cms": [
    { vendor: "craftcms", product: "cms" },
    { vendor: "craftcms", product: "craft_cms" },
  ],
  joomla: [
    { vendor: "Joomla! Project", product: "Joomla! CMS" },
    { vendor: "Joomla!", product: "Joomla!" },
  ],
  typo3: [
    { vendor: "TYPO3", product: "TYPO3 CMS" },
    { vendor: "TYPO3", product: "typo3" },
  ],
  umbraco: [
    { vendor: "umbraco", product: "Umbraco-CMS" },
    { vendor: "Umbraco", product: "CMS" },
  ],
  "concrete-cms": [
    { vendor: "Concrete CMS", product: "Concrete CMS" },
    { vendor: "concretecms", product: "concrete_cms" },
  ],
  contao: [
    { vendor: "contao", product: "contao" },
  ],
  magento: [
    { vendor: "Adobe", product: "Adobe Commerce" },
    { vendor: "Adobe", product: "Magento Commerce" },
  ],
  shopware: [
    { vendor: "shopware", product: "shopware" },
    { vendor: "shopware", product: "platform" },
    { vendor: "Shopware AG", product: "Shopware 6", version: "6" },
  ],
  mautic: [
    { vendor: "Mautic", product: "Mautic" },
    { vendor: "Mautic", product: "mautic/core" },
  ],
  "oracle-apex": [
    { vendor: "Oracle Corporation", product: "Oracle APEX" },
    { vendor: "Oracle Corporation", product: "Application Express" },
    { vendor: "Oracle Corporation", product: "Application Express (APEX)" },
    { vendor: "Oracle Corporation", product: "Oracle Application Express" },
  ],
  geoserver: [
    { vendor: "geoserver", product: "geoserver" },
  ],
  varnish: [
    { vendor: "varnish-software", product: "Varnish Cache" },
  ],
  proftpd: [
    { vendor: "n/a", product: "ProFTPD" },
    { vendor: "ProFTPD Project", product: "ProFTPD" },
    { vendor: "ProFTPD", product: "ProFTPD" },
  ],
  virtualbox: [
    { vendor: "Oracle Corporation", product: "Oracle VM VirtualBox" },
    { vendor: "Oracle Corporation", product: "VM VirtualBox" },
  ],
  "argo-cd": [
    { vendor: "argoproj", product: "argo-cd" },
    { vendor: "Argo CD", product: "Argo CD" },
  ],
  "argo-workflows": [
    { vendor: "argoproj", product: "argo-workflows" },
  ],
  flux: [
    { vendor: "fluxcd", product: "flux2" },
  ],
  calico: [
    { vendor: "Tigera", product: "Calico" },
  ],
  cilium: [
    { vendor: "cilium", product: "cilium" },
  ],
  "cert-manager": [
    { vendor: "cert-manager", product: "cert-manager" },
  ],
  kyverno: [
    { vendor: "kyverno", product: "kyverno" },
  ],
  keda: [
    { vendor: "kedacore", product: "keda" },
  ],
  knative: [
    { vendor: "knative", product: "serving" },
  ],
  dapr: [
    { vendor: "dapr", product: "dapr" },
  ],
  "ldap-account-manager": [
    { vendor: "LDAPAccountManager", product: "lam" },
    { vendor: "ldap-account-manager", product: "LDAP Account Manager (LAM)" },
  ],
  roundcube: [
    { vendor: "Roundcube", product: "Webmail" },
    { vendor: "roundcube", product: "roundcube_webmail" },
  ],
  mattermost: [
    { vendor: "Mattermost", product: "Mattermost" },
  ],
  "rocket-chat": [
    { vendor: "RocketChat", product: "Rocket.Chat" },
    { vendor: "Rocket.Chat", product: "Rocket.Chat" },
  ],
  "apache-pulsar": [
    { vendor: "apache", product: "pulsar" },
    { vendor: "Apache Software Foundation", product: "Apache Pulsar" },
    { vendor: "Apache Software Foundation", product: "Apache Pulsar Broker" },
  ],
  bigbluebutton: [
    { vendor: "bigbluebutton", product: "bigbluebutton" },
  ],
  "apache-hop": [
    { vendor: "Apache Software Foundation", product: "Apache Hop Engine" },
  ],
  beats: [
    { vendor: "Elastic", product: "Filebeat" },
    { vendor: "Elastic", product: "Packetbeat" },
    { vendor: "Elastic", product: "Metricbeat" },
    { vendor: "Elastic", product: "Beats" },
  ],
  "fluent-bit": [
    { vendor: "FluentBit", product: "Fluent Bit" },
    { vendor: "fluent", product: "fluent-bit" },
    { vendor: "Fluent Bit", product: "Fluent Bit" },
  ],
  "icinga-web": [
    { vendor: "Icinga", product: "icingaweb2" },
    { vendor: "icinga", product: "icinga_web_2" },
  ],
  metabase: [
    { vendor: "n/a", product: "Metabase" },
    { vendor: "metabase", product: "metabase" },
  ],
  looker: [
    { vendor: "Google Cloud", product: "Looker" },
    { vendor: "Google", product: "Looker" },
  ],
  openssl: [
    { vendor: "OpenSSL", product: "OpenSSL" },
    { vendor: "OpenSSL Software Foundation", product: "OpenSSL" },
  ],
  perl: [
    { vendor: "perl", product: "perl" },
  ],
  erlang: [
    { vendor: "Erlang Project", product: "Erlang/OTP" },
    { vendor: "Erlang", product: "OTP" },
  ],
  rust: [
    { vendor: "rust-lang", product: "rust" },
  ],
  "apache-groovy": [
    { vendor: "Apache Software Foundation", product: "Apache Groovy" },
  ],
  "oracle-graalvm": [
    { vendor: "oracle", product: "graalvm" },
    { vendor: "oracle", product: "graalvm_for_jdk" },
    { vendor: "Oracle Corporation", product: "Oracle GraalVM" },
    { vendor: "Oracle Corporation", product: "Oracle GraalVM for JDK" },
  ],
  "visual-cobol": [
    { vendor: "Micro Focus", product: "Visual COBOL" },
  ],
  openzfs: [
    { vendor: "OpenZFS", product: "OpenZFS" },
  ],
  nextcloud: [
    { vendor: "Nextcloud", product: "Nextcloud Server" },
    { vendor: "Nextcloud", product: "Server" },
  ],
  openvpn: [
    { vendor: "OpenVPN", product: "OpenVPN" },
    { vendor: "OpenVPN Technologies, Inc", product: "OpenVPN" },
  ],
  "isc-dhcp": [
    { vendor: "ISC", product: "ISC DHCP" },
  ],
  clamav: [
    { vendor: "Cisco", product: "ClamAV" },
    { vendor: "ClamAV", product: "ClamAV" },
  ],
  openbao: [
    { vendor: "openbao", product: "openbao" },
  ],
  boundary: [
    { vendor: "HashiCorp", product: "Boundary" },
    { vendor: "HashiCorp", product: "Boundary Enterprise" },
  ],
  "dependency-track": [
    { vendor: "DependencyTrack", product: "dependency-track" },
    { vendor: "Dependency-Track", product: "Dependency-Track" },
  ],
  bamboo: [
    { vendor: "Atlassian", product: "Bamboo Data Center" },
    { vendor: "Atlassian", product: "Bamboo" },
  ],
  controlm: [
    { vendor: "BMC", product: "Control-M" },
    { vendor: "BMC", product: "Control-M/Agent" },
    { vendor: "BMC", product: "Control-M/Server" },
    { vendor: "BMC", product: "Control-M/Enterprise Manager" },
  ],
  foreman: [
    { vendor: "Foreman", product: "foreman" },
    { vendor: "The Foreman Project", product: "foreman" },
    { vendor: "Foreman Project", product: "Foreman" },
    { vendor: "The Foreman", product: "Foreman" },
  ],
  "suse-manager": [
    { vendor: "SUSE", product: "SUSE Manager Server Module 4.3", version: "4.3" },
    { vendor: "SUSE", product: "SUSE Manager Server LTS 4.3", version: "4.3" },
    { vendor: "SUSE", product: "SUSE Manager Server 4.2", version: "4.2" },
  ],
  nomad: [
    { vendor: "HashiCorp", product: "Nomad" },
    { vendor: "HashiCorp", product: "Nomad Enterprise" },
  ],
  opentofu: [
    { vendor: "opentofu", product: "opentofu" },
  ],
  gerrit: [
    { vendor: "Gerrit", product: "Gerrit" },
  ],
  "gitlab-runner": [
    { vendor: "GitLab", product: "GitLab Runner" },
  ],
  forgejo: [
    { vendor: "n/a", product: "Forgejo" },
    { vendor: "Forgejo", product: "Forgejo" },
  ],
  "apache-subversion": [
    { vendor: "Apache Software Foundation", product: "Apache Subversion" },
  ],
  sourcegraph: [
    { vendor: "sourcegraph", product: "sourcegraph" },
  ],
  youtrack: [
    { vendor: "JetBrains", product: "YouTrack" },
  ],
  redmine: [
    { vendor: "n/a", product: "Redmine" },
    { vendor: "Redmine", product: "Redmine" },
  ],
  plesk: [
    { vendor: "WebPros", product: "Plesk" },
    { vendor: "Plesk", product: "Plesk" },
  ],
  phpmyadmin: [
    { vendor: "n/a", product: "phpMyAdmin" },
    { vendor: "phpMyAdmin", product: "phpMyAdmin" },
  ],
  pgadmin: [
    { vendor: "pgadmin", product: "pgadmin" },
    { vendor: "pgadmin.org", product: "pgAdmin 4" },
    { vendor: "pgAdmin Project", product: "pgAdmin 4" },
  ],
  mediawiki: [
    { vendor: "Wikimedia Foundation", product: "MediaWiki" },
    { vendor: "mediawiki", product: "mediawiki" },
  ],
  moodle: [
    { vendor: "moodle", product: "moodle" },
    { vendor: "Moodle Project", product: "moodle" },
    { vendor: "The Moodle Project", product: "moodle" },
  ],
  discourse: [
    { vendor: "n/a", product: "Discourse" },
    { vendor: "discourse", product: "discourse" },
  ],
  filemaker: [
    { vendor: "Claris", product: "FileMaker Server" },
  ],
  "mitel-micollab": [
    { vendor: "Mitel", product: "MiCollab" },
  ],
  "cisco-catalyst-sd-wan": [
    { vendor: "Cisco", product: "Cisco Catalyst SD-WAN Manager" },
    { vendor: "Cisco", product: "Cisco SD-WAN vManage" },
    { vendor: "Cisco", product: "Cisco Catalyst SD-WAN Controller" },
    { vendor: "cisco", product: "catalyst_sd-wan_manager" },
  ],
  zimbra: [
    { vendor: "Synacor", product: "Zimbra Collaboration Suite (ZCS)" },
    { vendor: "Synacor", product: "Zimbra Server" },
    { vendor: "Zimbra", product: "Zimbra" },
    { vendor: "Zimbra", product: "Zimbra Collaboration Suite (ZCS)" },
    { vendor: "Zimbra", product: "Zimbra Collaboration Suite" },
    { vendor: "Zimbra", product: "Collaboration" },
    { vendor: "Synacor", product: "Zimbra Collaboration" },
    { vendor: "synacor", product: "zimbra_collaboration_suite" },
  ],
  "ivanti-epmm": [
    { vendor: "Ivanti", product: "Endpoint Manager Mobile" },
    { vendor: "Ivanti", product: "EPMM" },
    { vendor: "Ivanti", product: "MobileIron Core" },
  ],
  "ivanti-epm": [
    { vendor: "Ivanti", product: "Endpoint Manager" },
    { vendor: "Ivanti", product: "EPM" },
    { vendor: "Ivanti", product: "Ivanti Endpoint Manager" },
  ],
  "ivanti-csa": [
    { vendor: "Ivanti", product: "CSA (Cloud Services Appliance)" },
    { vendor: "Ivanti", product: "Cloud Services Application" },
    { vendor: "ivanti", product: "endpoint_manager_cloud_services_appliance" },
  ],
  "ivanti-sentry": [
    { vendor: "Ivanti", product: "Sentry" },
    { vendor: "Ivanti", product: "MobileIron Sentry" },
  ],
  "ivanti-vtm": [
    { vendor: "Ivanti", product: "Virtual Traffic Manager" },
    { vendor: "Ivanti", product: "vTM" },
  ],
  langflow: [
    { vendor: "IBM", product: "Langflow OSS" },
    { vendor: "langflow-ai", product: "langflow" },
    { vendor: "Langflow", product: "Langflow" },
  ],
  litellm: [
    { vendor: "BerriAI", product: "litellm" },
    { vendor: "berriai", product: "berriai/litellm" },
    { vendor: "LiteLLM", product: "LiteLLM" },
  ],
  "sonicwall-sma1000": [
    { vendor: "SonicWall", product: "SonicWall SMA1000" },
    { vendor: "SonicWall", product: "SMA1000" },
  ],
  "sonicwall-sma100": [
    { vendor: "sonicwall", product: "sma_100" },
    { vendor: "SonicWall", product: "SMA100" },
    { vendor: "SonicWall", product: "SonicWall SMA100" },
  ],
  sonicos: [
    { vendor: "SonicWall", product: "SonicOS" },
  ],
  "n-able-n-central": [
    { vendor: "N-able", product: "N-central" },
  ],
  "solarwinds-web-help-desk": [
    { vendor: "SolarWinds", product: "Web Help Desk" },
  ],
  "serv-u": [
    { vendor: "SolarWinds", product: "Serv-U" },
    { vendor: "SolarWinds", product: "SolarWinds Serv-U" },
  ],
  "beyondtrust-remote-support": [
    { vendor: "BeyondTrust", product: "Remote Support (RS)" },
    { vendor: "BeyondTrust", product: "Remote Support" },
    { vendor: "BeyondTrust", product: "Remote Support(RS) & Privileged Remote Access(PRA)" },
  ],
  "beyondtrust-pra": [
    { vendor: "BeyondTrust", product: "Privileged Remote Access (PRA)" },
    { vendor: "BeyondTrust", product: "Privileged Remote Access" },
    { vendor: "BeyondTrust", product: "Remote Support(RS) & Privileged Remote Access(PRA)" },
  ],
  screenconnect: [
    { vendor: "ConnectWise", product: "ScreenConnect" },
  ],
  simplehelp: [
    { vendor: "Simplehelp", product: "Simplehelp" },
  ],
  fortiweb: [
    { vendor: "Fortinet", product: "FortiWeb" },
  ],
  fortimanager: [
    { vendor: "Fortinet", product: "FortiManager" },
  ],
  fortianalyzer: [
    { vendor: "Fortinet", product: "FortiAnalyzer" },
  ],
  fortiproxy: [
    { vendor: "Fortinet", product: "FortiProxy" },
  ],
  fortimail: [
    { vendor: "Fortinet", product: "FortiMail" },
  ],
  fortisandbox: [
    { vendor: "Fortinet", product: "FortiSandbox" },
  ],
  "forticlient-ems": [
    { vendor: "Fortinet", product: "FortiClientEMS" },
    { vendor: "fortinet", product: "forticlient_enterprise_management_server" },
  ],
  teamcity: [
    { vendor: "JetBrains", product: "TeamCity" },
  ],
  papercut: [
    { vendor: "PaperCut", product: "PaperCut NG/MF" },
    { vendor: "PaperCut", product: "PaperCut NG, PaperCut MF" },
    { vendor: "PaperCut", product: "NG" },
    { vendor: "PaperCut", product: "NG, MF" },
    { vendor: "PaperCut", product: "PaperCut MF/NG" },
    { vendor: "papercut", product: "papercut_ng" },
    { vendor: "papercut", product: "papercut_mf" },
  ],
  "cisco-asyncos": [
    { vendor: "Cisco", product: "Cisco Secure Email" },
    { vendor: "Cisco", product: "Cisco Email Security Appliance (ESA)" },
  ],
  "cisco-ise": [
    { vendor: "Cisco", product: "Cisco Identity Services Engine Software" },
  ],
  "cisco-fmc": [
    { vendor: "Cisco", product: "Cisco Secure Firewall Management Center (FMC)" },
    { vendor: "Cisco", product: "Cisco Firepower Management Center" },
    { vendor: "cisco", product: "firepower_management_center" },
  ],
  "cisco-cucm": [
    { vendor: "Cisco", product: "Cisco Unified Communications Manager" },
    { vendor: "Cisco", product: "Cisco Unified Communications Manager / Cisco Unity Connection" },
  ],
  "cisco-expressway": [
    { vendor: "Cisco", product: "Cisco TelePresence Video Communication Server (VCS) Expressway" },
    { vendor: "Cisco", product: "Cisco TelePresence Video Communication Server (VCS)" },
  ],
  "cisco-broadworks": [
    { vendor: "Cisco", product: "Cisco BroadWorks" },
  ],
  "cisco-ios": [
    { vendor: "Cisco", product: "IOS" },
    { vendor: "Cisco", product: "Cisco IOS" },
    { vendor: "Cisco", product: "Cisco IOS Software" },
  ],
  "delmia-apriso": [
    { vendor: "Dassault Systèmes", product: "DELMIA Apriso" },
    { vendor: "3ds", product: "delmia_apriso" },
  ],
  "apache-ofbiz": [
    { vendor: "Apache Software Foundation", product: "Apache OFBiz" },
    { vendor: "apache", product: "ofbiz" },
    { vendor: "Apache", product: "Apache OFBiz" },
    { vendor: "OFBiz", product: "OFBiz" },
  ],
  "velocloud-orchestrator": [
    { vendor: "Arista Networks", product: "VeloCloud Orchestrator On-Prem" },
    { vendor: "Arista Networks", product: "VeloCloud Orchestrator" },
  ],
  crushftp: [
    { vendor: "CrushFTP", product: "CrushFTP" },
    { vendor: "CrushFTP, LLC", product: "CrushFTP" },
  ],
  "gladinet-centrestack": [
    { vendor: "Gladinet", product: "CentreStack" },
    { vendor: "Gladinet", product: "CentreStack and TrioFox" },
  ],
  "gladinet-triofox": [
    { vendor: "Gladinet", product: "Triofox" },
    { vendor: "Gladinet", product: "CentreStack and TrioFox" },
    { vendor: "TrioFox", product: "TrioFox" },
  ],
  "kentico-xperience": [
    { vendor: "Kentico", product: "CMS" },
    { vendor: "Kentico", product: "Xperience" },
    { vendor: "Kentico", product: "Kentico Xperience" },
    { vendor: "Kentico", product: "Kentico CMS" },
  ],
  liferay: [
    { vendor: "Liferay", product: "Portal" },
    { vendor: "Liferay", product: "DXP" },
    { vendor: "liferay", product: "digital_experience_platform" },
    { vendor: "liferay", product: "liferay_portal" },
  ],
  "palo-alto-expedition": [
    { vendor: "Palo Alto Networks", product: "Expedition" },
    { vendor: "Palo Alto", product: "Palo Alto Networks Expedition Migration Tool" },
    { vendor: "paloaltonetworks", product: "expedition" },
  ],
  servicenow: [
    { vendor: "ServiceNow", product: "ServiceNow AI Platform" },
    { vendor: "ServiceNow", product: "Now Platform" },
    { vendor: "servicenow", product: "servicenow" },
  ],
  smartermail: [
    { vendor: "SmarterTools", product: "SmarterMail" },
    { vendor: "SmarterTools Inc.", product: "SmarterMail" },
  ],
  mdaemon: [
    { vendor: "MDaemon", product: "Email Server" },
  ],
  "unifi-os": [
    { vendor: "Ubiquiti Inc", product: "UniFi OS Server" },
  ],
  "barracuda-esg": [
    { vendor: "Barracuda Networks", product: "Barracuda Email Security Gateway (ESG)" },
    { vendor: "Barracuda Networks", product: "Email Security Gateway (ESG)" },
    { vendor: "Barracuda", product: "Barracuda Email Security Gateway" },
  ],
  "libraesva-esg": [
    { vendor: "Libraesva", product: "Email Security Gateway" },
  ],
  veracore: [
    { vendor: "Advantive", product: "VeraCore" },
  ],
  ahsaycbs: [
    { vendor: "Ahsay", product: "AhsayCBS" },
  ],
  "nakivo-backup": [
    { vendor: "NAKIVO", product: "Backup & Replication Director" },
  ],
  "veeam-service-provider-console": [
    { vendor: "Veeam", product: "Service Provider Console" },
    { vendor: "Veeam", product: "Veeam Service Provider Console" },
  ],
  "dell-recoverpoint-vm": [
    { vendor: "Dell", product: "RecoverPoint for Virtual Machines" },
  ],
  "cleo-harmony": [
    { vendor: "Cleo", product: "Harmony" },
  ],
  "goanywhere-mft": [
    { vendor: "Fortra", product: "GoAnywhere MFT" },
  ],
  "ibm-aspera-faspex": [
    { vendor: "IBM", product: "Aspera Faspex" },
  ],
  "wing-ftp-server": [
    { vendor: "Wing", product: "FTP Server" },
    { vendor: "Wing FTP Server", product: "Wing FTP Server" },
    { vendor: "wftpserver", product: "Wing FTP Server" },
    { vendor: "Wing FTP Software", product: "Wing FTP Server" },
  ],
  "rejetto-hfs": [
    { vendor: "rejetto", product: "hfs" },
    { vendor: "Rejetto", product: "http_file_server" },
    { vendor: "rejetto", product: "hfs2" },
  ],
  proself: [
    { vendor: "North Grid Corporation", product: "Proself Enterprise/Standard Edition" },
    { vendor: "North Grid Corporation", product: "Proself Gateway Edition" },
    { vendor: "North Grid Corporation", product: "Proself Mail Sanitize Edition" },
  ],
  owncloud: [
    { vendor: "owncloud", product: "ownCloud 10", version: "10" },
    { vendor: "OwnCloud", product: "OwnCloud" },
  ],
  cyberpanel: [
    { vendor: "usmannasir", product: "cyberpanel" },
    { vendor: "CyberPanel", product: "CyberPanel" },
  ],
  cpanel: [
    { vendor: "WebPros", product: "cPanel" },
  ],
  pentaho: [
    { vendor: "Hitachi Vantara", product: "Pentaho Business Analytics Server" },
  ],
  "qlik-sense": [
    { vendor: "qlik", product: "qlik_sense" },
    { vendor: "Qlik Sense", product: "Qlik Sense Enterprise on Windows" },
  ],
  "apache-superset": [
    { vendor: "Apache Software Foundation", product: "Apache Superset" },
  ],
  "telerik-report-server": [
    { vendor: "Progress Software", product: "Telerik Report Server" },
    { vendor: "Progress Software Corporation", product: "Telerik Report Server" },
  ],
  "microsoft-defender": [
    { vendor: "Microsoft", product: "Microsoft Defender Antimalware Platform" },
    { vendor: "Microsoft", product: "Microsoft Malware Protection Engine" },
  ],
  "trend-micro-apex-one": [
    { vendor: "Trend Micro, Inc.", product: "Trend Micro Apex One" },
    { vendor: "Trend Micro, Inc.", product: "TrendAI Apex One" },
    { vendor: "Trend Micro", product: "Trend Micro Apex One" },
    { vendor: "trendmicro", product: "apex_one" },
  ],
  wazuh: [
    { vendor: "n/a", product: "Wazuh" },
    { vendor: "wazuh", product: "wazuh" },
    { vendor: "Wazuh", product: "wazuh-manager" },
  ],
  openssh: [
    { vendor: "OpenBSD", product: "OpenSSH" },
  ],
  pingam: [
    { vendor: "ForgeRock Inc.", product: "Access Management" },
    { vendor: "Ping Identity", product: "PingAM" },
    { vendor: "ForgeRock", product: "Access Management" },
  ],
  "oracle-identity-manager": [
    { vendor: "Oracle Corporation", product: "Oracle Identity Manager" },
    { vendor: "Oracle Corporation", product: "Identity Manager" },
  ],
  "oracle-http-server": [
    { vendor: "Oracle Corporation", product: "HTTP Server" },
    { vendor: "Oracle Corporation", product: "Oracle HTTP Server" },
    { vendor: "Oracle Corporation", product: "Oracle HTTP Server, Oracle Weblogic Server Proxy Plug-in" },
  ],
  "oracle-agile-plm": [
    { vendor: "Oracle Corporation", product: "Oracle Agile PLM Framework" },
    { vendor: "Oracle Corporation", product: "Oracle Agile PLM" },
    { vendor: "Oracle Corporation", product: "Agile PLM Framework" },
    { vendor: "oracle", product: "agile_plm" },
  ],
  "oracle-e-business-suite": [
    { vendor: "Oracle Corporation", product: "Configurator" },
    { vendor: "Oracle Corporation", product: "Concurrent Processing" },
    { vendor: "Oracle Corporation", product: "Oracle Concurrent Processing" },
    { vendor: "Oracle Corporation", product: "Oracle Configurator" },
    { vendor: "Oracle Corporation", product: "Oracle Payments" },
  ],
  "peoplesoft-peopletools": [
    { vendor: "Oracle", product: "PeopleSoft Enterprise PT PeopleTools" },
    { vendor: "Oracle Corporation", product: "PeopleSoft Enterprise PeopleTools" },
    { vendor: "Oracle Corporation", product: "PeopleSoft Enterprise PT PeopleTools" },
  ],
  "sap-netweaver": [
    { vendor: "sap", product: "netweaver_application_server_abap" },
    { vendor: "SAP", product: "NetWeaver Application Server for ABAP and ABAP Platform" },
    { vendor: "sap", product: "netweaver_application_server_java" },
    { vendor: "SAP", product: "NetWeaver AS ABAP and ABAP Platform" },
    { vendor: "SAP_SE", product: "NetWeaver AS Java" },
    { vendor: "SAP_SE", product: "SAP NetWeaver Application Server for ABAP and ABAP Platform" },
    { vendor: "SAP_SE", product: "SAP NetWeaver AS ABAP and ABAP Platform" },
    { vendor: "SAP_SE", product: "SAP NetWeaver Application Server ABAP" },
    { vendor: "SAP_SE", product: "SAP NetWeaver Application Server for ABAP" },
    { vendor: "SAP_SE", product: "SAP NetWeaver Application Server ABAP and ABAP Platform" },
    { vendor: "SAP_SE", product: "SAP NetWeaver and ABAP Platform" },
    { vendor: "SAP_SE", product: "SAP NetWeaver Application Server Java" },
    { vendor: "SAP SE", product: "SAP NetWeaver AS JAVA" },
    { vendor: "SAP SE", product: "SAP NetWeaver AS ABAP" },
    { vendor: "sap", product: "netweaver" },
    { vendor: "SAP_SE", product: "SAP NetWeaver Enterprise Portal" },
  ],
  "sap-commerce-cloud": [
    { vendor: "sap", product: "commerce_cloud" },
    { vendor: "SAP_SE", product: "SAP Commerce Cloud" },
    { vendor: "SAP SE", product: "SAP Commerce" },
  ],
  "ptc-windchill": [
    { vendor: "PTC", product: "Windchill PDMLink" },
  ],
  redcap: [
    { vendor: "Vanderbilt", product: "REDCap" },
    { vendor: "Vanderbilt University", product: "REDCap" },
    { vendor: "redcap", product: "redcap" },
  ],
  "whatsup-gold": [
    { vendor: "Progress Software Corporation", product: "WhatsUp Gold" },
    { vendor: "progress", product: "whatsup_gold" },
    { vendor: "progress", product: "whatsupgold" },
  ],
  "sciencelogic-sl1": [
    { vendor: "ScienceLogic", product: "SL1" },
    { vendor: "ScienceLogic", product: "SL 1" },
  ],
  loadmaster: [
    { vendor: "Progress Software", product: "LoadMaster" },
    { vendor: "Progress", product: "LoadMaster" },
    { vendor: "kemptechnologies", product: "loadmaster" },
  ],
  "arrayos-ag": [
    { vendor: "Array Networks", product: "ArrayOS AG" },
    { vendor: "Array Networks", product: "vxAG" },
  ],
  "watchguard-fireware": [
    { vendor: "WatchGuard", product: "Fireware OS" },
  ],
  "zyxel-zld": [
    { vendor: "Zyxel", product: "USG FLEX series firmware" },
    { vendor: "Zyxel", product: "ATP series firmware" },
    { vendor: "Zyxel", product: "VPN series firmware" },
    { vendor: "Zyxel", product: "USG FLEX 50(W) series firmware" },
    { vendor: "Zyxel", product: "USG20(W)-VPN series firmware" },
  ],
  "juniper-session-smart": [
    { vendor: "Juniper Networks", product: "Session Smart Router" },
    { vendor: "Juniper Networks", product: "Session Smart Conductor" },
  ],
  "versa-director": [
    { vendor: "Versa", product: "Director" },
    { vendor: "versa-networks", product: "versa_director" },
  ],
  "versa-concerto": [
    { vendor: "Versa", product: "Concerto" },
  ],
  "aviatrix-controller": [
    { vendor: "Aviatrix", product: "Controller" },
  ],
  "brocade-fabric-os": [
    { vendor: "Brocade", product: "Fabric OS" },
    { vendor: "Brocade", product: "Brocade Fabric OS" },
    { vendor: "Broadcom", product: "Brocade Fabric OS" },
    { vendor: "Brocade Communications Systems, Inc.", product: "Brocade Fabric OS" },
  ],
  "hpe-oneview": [
    { vendor: "Hewlett Packard Enterprise (HPE)", product: "HPE OneView" },
    { vendor: "Hewlett Packard Enterprise", product: "HPE OneView" },
  ],
  "microsoft-configuration-manager": [
    { vendor: "Microsoft", product: "Microsoft Configuration Manager" },
  ],
  "azure-api-management": [
    { vendor: "Microsoft", product: "Azure API Management (APIM)" },
  ],
  "wso2-api-manager": [
    { vendor: "WSO2", product: "WSO2 API Manager" },
  ],
  "mirth-connect": [
    { vendor: "NextGen Healthcare", product: "Mirth Connect" },
  ],
  n8n: [
    { vendor: "n8n-io", product: "n8n" },
    { vendor: "n8n", product: "n8n" },
  ],
  kestra: [
    { vendor: "kestra-io", product: "kestra" },
    { vendor: "Kestra", product: "Kestra" },
  ],
  mlflow: [
    { vendor: "n/a", product: "MLflow" },
    { vendor: "mlflow", product: "mlflow/mlflow" },
    { vendor: "MLflow", product: "MLflow" },
    { vendor: "lfprojects", product: "mlflow" },
  ],
  gitea: [
    { vendor: "Gitea", product: "Gitea" },
    { vendor: "Gitea", product: "Gitea Open Source Git Server" },
    { vendor: "go-gitea", product: "go-gitea/gitea" },
  ],
  gogs: [
    { vendor: "gogs", product: "gogs" },
    { vendor: "gogs", product: "gogs/gogs" },
  ],
  "lanscope-endpoint-manager": [
    { vendor: "MOTEX Inc.", product: "Lanscope Endpoint Manager (On-Premises) (Client program (MR) and Detection agent (DA))" },
    { vendor: "MOTEX Inc.", product: "Lanscope Endpoint Manager (On-Premises) Sub-Manager Server" },
  ],
  "workspace-one-uem": [
    { vendor: "Omnissa", product: "Omnissa Workspace ONE UEM" },
  ],
  "kace-sma": [
    { vendor: "quest", product: "kace_systems_management_appliance" },
  ],
  sysaid: [
    { vendor: "SysAid", product: "Sysaid" },
    { vendor: "SysAid", product: "SysAid On-Prem" },
  ],
  zammad: [
    { vendor: "zammad", product: "zammad" },
    { vendor: "Zammad GmbH", product: "Zammad" },
  ],
  "xen-orchestra": [
    { vendor: "vatesfr", product: "xen-orchestra" },
    { vendor: "xen-orchestra", product: "xo-server" },
  ],
  "acronis-cyber-infrastructure": [
    { vendor: "Acronis", product: "Acronis Cyber Infrastructure" },
    { vendor: "acronis", product: "cyber_infrastructure" },
  ],
  freepbx: [
    { vendor: "FreePBX", product: "FreePBX Framework" },
    { vendor: "Sangoma", product: "FreePBX" },
    { vendor: "FreePBX", product: "framework" },
    { vendor: "FreePBX", product: "endpoint" },
    { vendor: "FreePBX", product: "filestore" },
    { vendor: "FreePBX", product: "FreePBX" },
  ],
  switchvox: [
    { vendor: "Sangoma", product: "Switchvox" },
    { vendor: "Sangoma", product: "Switchvox SMB Edition" },
  ],
  freeswitch: [
    { vendor: "signalwire", product: "freeswitch" },
  ],
  "trueconf-server": [
    { vendor: "TrueConf", product: "TrueConf Server" },
    { vendor: "TrueConf", product: "Server" },
  ],
  "onlyoffice-docs": [
    { vendor: "onlyoffice", product: "ONLYOFFICE Docs" },
    { vendor: "ONLYOFFICE", product: "Document Server" },
    { vendor: "ONLYOFFICE", product: "Docs (Document Server)" },
    { vendor: "onlyoffice", product: "docs" },
  ],
  xwiki: [
    { vendor: "xwiki", product: "xwiki-platform" },
    { vendor: "xwiki", product: "xwiki" },
  ],
  sitecore: [
    { vendor: "Sitecore", product: "Experience Platform (XP)" },
    { vendor: "Sitecore", product: "Experience Platform" },
    { vendor: "Sitecore", product: "Experience Manager" },
    { vendor: "Sitecore", product: "Experience Manager (XM)" },
    { vendor: "Sitecore", product: "Sitecore Experience Manager (XM)" },
  ],
  "movable-type": [
    { vendor: "Six Apart Ltd.", product: "Movable Type" },
    { vendor: "Six Apart Ltd.", product: "Movable Type Premium" },
  ],
  "adobe-experience-manager": [
    { vendor: "Adobe", product: "Adobe Experience Manager" },
    { vendor: "Adobe", product: "Experience Manager" },
    { vendor: "Adobe", product: "Adobe Experience Manager 6.5", version: "6.5" },
  ],
  magicinfo: [
    { vendor: "Samsung Electronics", product: "MagicINFO 9 Server", version: "9" },
  ],
  "quantum-catdv": [
    { vendor: "Quantum", product: "CatDV" },
  ],
  "apache-hugegraph": [
    { vendor: "Apache Software Foundation", product: "Apache HugeGraph-Server" },
  ],
  "acronis-backup-cpanel": [
    { vendor: "Acronis", product: "Acronis Backup plugin for cPanel & WHM" },
  ],
  "acronis-backup-plesk": [
    { vendor: "Acronis", product: "Acronis Backup extension for Plesk" },
  ],
  "acronis-backup-directadmin": [
    { vendor: "Acronis", product: "Acronis Backup plugin for DirectAdmin" },
  ],
  "citrix-session-recording": [
    { vendor: "Citrix", product: "Citrix Session Recording" },
    { vendor: "Cloud Software Group", product: "Citrix Session Recording" },
    { vendor: "Citrix Session Recording", product: "Citrix Session Recording" },
  ],
  "litespeed-cpanel-plugin": [
    { vendor: "LiteSpeed Technologies", product: "cPanel Plugin" },
  ],
  "litespeed-whm-plugin": [
    { vendor: "LiteSpeed Technologies", product: "WHM Plugin" },
  ],
  scadabr: [
    { vendor: "ScadaBR", product: "ScadaBR" },
    { vendor: "n/a", product: "ScadaBR" },
  ],
  "apache-axis": [
    { vendor: "Apache Software Foundation", product: "Apache Axis" },
    { vendor: "Apache Software Foundation", product: "Apache Axis 1.x (EOL)" },
    { vendor: "Apache", product: "Apache Axis 1.4" },
    { vendor: "apache", product: "axis" },
  ],
  "apache-roller": [
    { vendor: "Apache Software Foundation", product: "Apache Roller" },
    { vendor: "Apache", product: "Apache Roller" },
  ],
  "balbooa-forms": [
    { vendor: "balbooa.com", product: "Balbooa Forms extension for Joomla" },
    { vendor: "balbooa.com", product: "Balbooa Forms component for Joomla" },
    { vendor: "balbooa.com", product: "balbooa.com Balbooa Forms extension for Joomla" },
    { vendor: "Balbooa", product: "Balbooa Joomla Forms Builder" },
  ],
  "cisco-smart-license-utility": [
    { vendor: "Cisco", product: "Cisco Smart License Utility" },
  ],
  "collabora-online": [
    { vendor: "CollaboraOnline", product: "online" },
  ],
  "collabora-code-server": [
    { vendor: "Collabora", product: "Collabora Online - Built-in CODE Server" },
  ],
  "control-web-panel": [
    { vendor: "Control Web Panel", product: "Control Web Panel" },
    { vendor: "CentOS Web Panel", product: "CentOS Web Panel" },
    { vendor: "centos-webpanel", product: "CentOS Web Panel" },
  ],
  siteguard: [
    { vendor: "EG Secure Solutions Inc.", product: "SiteGuard Server Edition for IIS" },
    { vendor: "EG Secure Solutions Inc.", product: "SiteGuard Server Edition for Apache httpd" },
    { vendor: "EG Secure Solutions Inc.", product: "SiteGuard Server Edition for Apache httpd on FreeBSD" },
    { vendor: "EG Secure Solutions Inc.", product: "SiteGuard Server Edition for Nginx" },
    { vendor: "EG Secure Solutions Inc.", product: "SiteGuard Server Edition for Nginx on FreeBSD" },
  ],
  "f5-ai-guardrails": [
    { vendor: "F5", product: "F5 AI Guardrails and Red Team" },
  ],
  gpustack: [
    { vendor: "gpustack", product: "gpustack" },
  ],
  icagenda: [
    { vendor: "icagenda.com", product: "iCagenda extension for Joomla" },
  ],
  "page-builder-ck": [
    { vendor: "joomlack.fr", product: "Page Builder CK extension for Joomla" },
    { vendor: "joomlack.fr", product: "JoomlaCK.fr Page Builder CK extension for Joomla" },
  ],
  "sp-page-builder": [
    { vendor: "joomshaper.com", product: "SP Page Builder extension for Joomla" },
    { vendor: "joomshaper.com", product: "SP Page Builder (Free and Pro) extension for Joomla" },
    { vendor: "joomshaper.com", product: "SP Page Builder (Pro) extension for Joomla" },
    { vendor: "joomshaper.net", product: "SP Page Builder extension for Joomla" },
  ],
  marimo: [
    { vendor: "marimo-team", product: "marimo" },
  ],
  "mirasvit-cache-warmer": [
    { vendor: "Mirasvit", product: "Full Page Cache Warmer for Magento 2" },
  ],
  "mail-assure": [
    { vendor: "N-able", product: "MailAssure" },
    { vendor: "N-able", product: "Mail Assure" },
  ],
  nostromo: [
    { vendor: "nazgul", product: "nostromo_nhttpd" },
  ],
  "webtop-media-transcoder": [
    { vendor: "Openwave Messaging (Ireland) Limited", product: "Webtop Media Transcoder" },
  ],
  "oracle-adf": [
    { vendor: "Oracle Corporation", product: "Oracle Application Development Framework (ADF)" },
    { vendor: "Oracle Corporation", product: "Application Development Framework (ADF)" },
  ],
  "jai-ext": [
    { vendor: "geosolutions-it", product: "jai-ext" },
    { vendor: "geosolutionsgroup", product: "jai-ext" },
  ],
  "monai-label": [
    { vendor: "Project-MONIA", product: "MONAI Label" },
  ],
  projectsend: [
    { vendor: "ProjectSend", product: "ProjectSend" },
    { vendor: "n/a", product: "ProjectSend" },
    { vendor: "projectsend", product: "projectsend/projectsend" },
  ],
  "active-mail": [
    { vendor: "QUALITIA CO., LTD.", product: "Active! mail 6" },
  ],
  ray: [
    { vendor: "ray-project", product: "ray" },
    { vendor: "ray-project", product: "ray-project/ray" },
    { vendor: "Anyscale, Inc", product: "Ray" },
    { vendor: "anyscale", product: "ray" },
  ],
  "rocket-terminal-emulator-web": [
    { vendor: "Rocket Software", product: "Rocket Terminal Emulator Web Edition (RTE Web)" },
    { vendor: "Rocket Software", product: "Rocket Web Deployment Manager (WDM)" },
  ],
  "skysea-client-view": [
    { vendor: "Sky Co., LTD.", product: "SKYSEA Client View" },
  ],
  filezen: [
    { vendor: "Soliton Systems K.K.", product: "FileZen" },
  ],
  "output-messenger": [
    { vendor: "Srimax", product: "Output Messenger" },
  ],
  strapi: [
    { vendor: "strapi", product: "strapi" },
    { vendor: "Strapi", product: "Strapi Open Source and Enterprise Headless CMS" },
    { vendor: "n/a", product: "Strapi" },
    { vendor: "strapi", product: "strapi/strapi" },
  ],
  unrealircd: [
    { vendor: "UnrealIRCd", product: "UnrealIRCd" },
  ],
  "joomla-content-editor": [
    { vendor: "joomlacontenteditor.net", product: "Joomla Content Editor (JCE) extension for Joomla" },
  ],
  "zkteco-biotime": [
    { vendor: "ZKTeco", product: "BioTime" },
  ],
  "google-chrome": [
    { vendor: "Google", product: "Chrome" },
  ],
  "microsoft-edge": [
    { vendor: "Microsoft", product: "Microsoft Edge (Chromium-based)" },
    { vendor: "Microsoft", product: "Microsoft Edge (Chromium-based) Extended Stable" },
    { vendor: "Microsoft", product: "Microsoft Edge for Windows" },
  ],
  "mozilla-firefox": [
    { vendor: "Mozilla", product: "Firefox" },
    { vendor: "Mozilla", product: "Firefox ESR" },
    { vendor: "n/a", product: "Firefox" },
    { vendor: "n/a", product: "Mozilla Firefox" },
  ],
  "internet-explorer": [
    { vendor: "Microsoft", product: "Internet Explorer 11", version: "11" },
    { vendor: "Microsoft", product: "Internet Explorer 10", version: "10" },
    { vendor: "Microsoft", product: "Internet Explorer 9", version: "9" },
    { vendor: "Microsoft Corporation", product: "Internet Explorer" },
  ],
  "microsoft-office": [
    { vendor: "Microsoft", product: "Microsoft Office LTSC 2024", version: "2024" },
    { vendor: "Microsoft", product: "Microsoft Office LTSC 2021", version: "2021" },
    { vendor: "Microsoft", product: "Microsoft Office 2019", version: "2019" },
    { vendor: "Microsoft", product: "Microsoft Office 2016", version: "2016" },
    { vendor: "Microsoft", product: "Microsoft Excel 2016", version: "2016" },
    { vendor: "Microsoft", product: "Microsoft Word 2016", version: "2016" },
    { vendor: "Microsoft", product: "Microsoft PowerPoint 2016", version: "2016" },
    { vendor: "Microsoft", product: "Microsoft Outlook 2016", version: "2016" },
    { vendor: "Microsoft", product: "Microsoft Access 2016", version: "2016" },
    { vendor: "Microsoft", product: "Microsoft Publisher 2016", version: "2016" },
    { vendor: "Microsoft", product: "Microsoft Access 2016 (32-bit edition)", version: "2016" },
    { vendor: "Microsoft", product: "Microsoft Access 2016 (64-bit edition)", version: "2016" },
    { vendor: "Microsoft", product: "Microsoft Office 2013 Service Pack 1", version: "2013" },
    { vendor: "Microsoft", product: "Microsoft Excel 2013 Service Pack 1", version: "2013" },
    { vendor: "Microsoft", product: "Microsoft Word 2013 Service Pack 1", version: "2013" },
    { vendor: "Microsoft", product: "Microsoft Outlook 2013 Service Pack 1", version: "2013" },
    { vendor: "Microsoft", product: "Microsoft Publisher 2013 Service Pack 1", version: "2013" },
    { vendor: "Microsoft", product: "Microsoft Office 2013 Click-to-Run (C2R)", version: "2013" },
  ],
  "microsoft-365-apps": [
    { vendor: "Microsoft", product: "Microsoft 365 Apps for Enterprise" },
    { vendor: "Microsoft", product: "Microsoft 365 Apps for Enterprise for 32-bit Systems" },
    { vendor: "Microsoft", product: "Microsoft 365 Apps for Enterprise for 64-bit Systems" },
  ],
  "adobe-acrobat": [
    { vendor: "Adobe", product: "Adobe Acrobat" },
    { vendor: "Adobe", product: "Acrobat" },
    { vendor: "Adobe", product: "Acrobat DC" },
  ],
  "adobe-acrobat-2024": [{ vendor: "Adobe", product: "Acrobat 2024" }],
  "adobe-acrobat-reader": [
    { vendor: "Adobe", product: "Acrobat Reader" },
    { vendor: "Adobe", product: "Acrobat Reader DC" },
  ],
  winrar: [
    { vendor: "RARLAB", product: "WinRAR" },
    { vendor: "win.rar GmbH", product: "WinRAR" },
  ],
  "7-zip": [
    { vendor: "7-Zip", product: "7-Zip" },
    { vendor: "mcmilk", product: "7-Zip" },
    { vendor: "ipavlov", product: "7-Zip" },
    { vendor: "7-zip", product: "7zip" },
  ],
  "notepad-plus-plus": [
    { vendor: "notepad-plus-plus", product: "notepad-plus-plus" },
    { vendor: "Notepad++", product: "Notepad++" },
    { vendor: "Notepad++ Project", product: "Notepad++" },
  ],
};
for (const entry of PRODUCTS) if (CVE_NAMES[entry.key]) entry.cve_names = CVE_NAMES[entry.key];

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

/** `cpe:2.3:a:vendor:product` or `cpe:/a:vendor:product` to `a:vendor:product`, lower case. */
function cpeProduct(id) {
  const parts = String(id).replace(/^cpe:2\.3:/, '').replace(/^cpe:\//, '').split(':');
  if (parts.length < 3 || !/^[aoh]$/.test(parts[0])) return null;
  return `${parts[0]}:${parts[1]}:${parts[2]}`.toLowerCase();
}

/**
 * The CPE identifiers of an entry: the ones endoflife.date publishes (`published`), plus the `cpe`
 * of PRODUCTS, minus its `cpeExclude`, in lower case and sorted; none for an entry with `noCpe`.
 */
function cpeProductsOf(entry, published) {
  if (entry?.noCpe) return [];
  const exclude = new Set((entry?.cpeExclude ?? []).map((id) => id.toLowerCase()));
  const cpe = new Set();
  for (const id of [...published, ...(entry?.cpe ?? [])]) {
    const product = String(id).toLowerCase();
    if (!exclude.has(product)) cpe.add(product);
  }
  return [...cpe].sort();
}

// The living catalog (lot C4) reads endoflife.date between two Kadratis versions with the same rules:
// backend/src/technologies/catalog/catalog-releases.ts repeats `cleanLabel`, `cpeVersionOf` (with the
// `cpeVersion` and `cpeVersions` of PRODUCTS) and `versionsOf`. Change both; its spec checks that it
// gives back the `cpe_version` of every shipped version. There too, `productPerRelease` gives a SQL
// Server release published between two versions its `a:microsoft:sql_server_<year>` product, and a
// Windows Server release from 2003 its `o:microsoft:windows_server_<year>` (Windows 2000 stays out:
// the NVD names it `windows_2000`).

/** "2022 'Dallas'", "24 (LTS)" → "2022", "24". */
function cleanLabel(label, name) {
  const text = String(label ?? name ?? '').replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s*'.*?'\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return text || String(name);
}

/**
 * The NVD version of a release (`cpe_version`), read by the vulnerability matching (lot T6a) in
 * place of the label, which compares on its numeric prefix:
 * - a label that is a version (`9.0`, `2019`) or starts with one glued to letters (`21c`, `2024E`)
 *   needs none: null;
 * - a label whose number is not in front, or followed by words, gives that number:
 *   `IBM MQ 9.4 LTS` → `9.4`, `Core 3.1` → `3.1`, `2016 SP3` → `2016`, `2019 CU15 SU5` → `2019`
 *   (the NVD writes `sql_server:2016` and `exchange_server:2019`, the service pack or cumulative
 *   update in the `update` component); a label without such a number stays null (`Subscription
 *   Edition SU11`: the label stands for it, counted as concerned);
 * - `cpeVersions` of an entry: `[pattern, version]` pairs for the labels without a number the NVD
 *   uses; Exchange `Subscription Edition SU11` → `15.2`, its build line, which the NVD bounds under
 *   `exchange_server_subscription_edition` (`< 15.02.2562.017`); Ivanti `9.1R18` → `9.1` (the
 *   maintenance release is the NVD update); Cortex XDR `7.9.103-ce` → `7.9.103`;
 * - Oracle Database and Check Point Gaia (`cpeVersion: 'label'`): the label in lower case.
 *   Oracle is `19c`; Gaia is `r81.20`;
 * - `escaped-parens`: one ASA or NX-OS version, parentheses escaped and lower case
 *   (`9.16(4.51)` → `9.16\(4.51\)`, `7.0(3)I7(x)` → `7.0\(3\)i7\(x\)`). A label that is not one
 *   version (`7.0(3)F3(3-5)`, `7.0(3)F1/2(x)`) stays null;
 * - `strip-x`: a train written `4.36.x` or `15.x` gives `4.36` or `15` (a branch the matching
 *   compares). Any other label of that entry uses the two rules above.
 * Twin of `cpeVersionOf` in catalog-releases.ts (`CPE_VERSION_RULES`).
 */
function escapedParensVersion(text) {
  const lower = text.toLowerCase();
  if (!/^\d+(?:\.\d+)*(?:\([0-9a-z]+\)|[a-z]\d*)+$/.test(lower)) return null;
  return lower.replace(/[()\\]/g, (char) => `\\${char}`);
}

function cpeVersionOf(label, entry) {
  const text = String(label ?? '').trim();
  if (entry?.cpeVersion === 'label') return text.toLowerCase() || null;
  for (const [pattern, version] of entry?.cpeVersions ?? []) if (pattern.test(text)) return version;
  if (entry?.cpeVersion === 'escaped-parens') {
    const escaped = escapedParensVersion(text);
    if (escaped) return escaped;
  }
  if (entry?.cpeVersion === 'strip-x') {
    const train = /^(\d+(?:\.\d+)*)\.x$/i.exec(text);
    if (train) return train[1];
  }
  if (/^v?\d+(\.\d+)*[a-z]*$/i.test(text)) return null;
  return text.split(/\s+/).find((token) => /^\d+(\.\d+)*$/.test(token)) ?? null;
}

const day = (value) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);

/**
 * Operating systems keep the meaning of the former IT settings catalog. eol_then_paid (Ubuntu,
 * RHEL and its rebuilds, SLES): standard = end of security fixes (eolFrom), extended = paid
 * extension (eoesFrom: ESM, ELS, LTSS) or nothing. active_then_eol (Windows Server, Debian):
 * standard = end of mainstream or regular security support, extended = end of extended support or
 * of Debian LTS (eolFrom). Twin of SUPPORT_RULES in backend/src/technologies/catalog/catalog-releases.ts.
 * Amazon Linux: standard support ends at `eoasFrom`, security support at `eolFrom` (`active_then_eol`).
 * Alpine, AIX, IBM i and Solaris: `eolFrom` is the end of regular support and `eoesFrom` the paid
 * extension when published (`eol_then_paid`). IBM i and Solaris publish that extension; AIX and
 * Alpine publish a single end.
 */
const SUPPORT_RULES = {
  ubuntu: 'eol_then_paid',
  rhel: 'eol_then_paid',
  debian: 'active_then_eol',
  sles: 'eol_then_paid',
  'rocky-linux': 'eol_then_paid',
  almalinux: 'eol_then_paid',
  'oracle-linux': 'eol_then_paid',
  centos: 'eol_then_paid',
  'windows-server': 'active_then_eol',
  'amazon-linux': 'active_then_eol',
  'alpine-linux': 'eol_then_paid',
  'ibm-aix': 'eol_then_paid',
  'ibm-i': 'eol_then_paid',
  'oracle-solaris': 'eol_then_paid',
  freebsd: 'eol_then_paid',
  openbsd: 'eol_then_paid',
  'centos-stream': 'eol_then_paid',
  opensuse: 'eol_then_paid',
  photon: 'eol_then_paid',
  'suse-linux-micro': 'eol_then_paid',
};

/** Other products: standard = end of active support, else end of life; extended = paid extension, else end of life after an active support. */
function supportDates(key, eoas, eol, eoes) {
  const rule = SUPPORT_RULES[key];
  let standard;
  let extended;
  if (rule === 'eol_then_paid') {
    standard = eol ?? eoas;
    extended = eoes;
  } else if (rule === 'active_then_eol') {
    standard = eoas ?? eol;
    extended = eoas ? eol : null;
  } else {
    standard = eoas ?? eol;
    extended = eoes ?? (eoas ? eol : null);
  }
  if (standard && extended && extended <= standard) extended = null;
  return { standard, extended };
}

function versionsOf(releases, today, entry) {
  const os = entry.family === 'operating_system';
  const cutoff = os ? OS_SUPPORT_ENDED_SINCE : `${Number(today.slice(0, 4)) - ENDED_YEARS_KEPT}${today.slice(4)}`;
  const out = [];
  const seen = new Set();
  const sorted = [...releases].sort((a, b) => String(b.releaseDate ?? '').localeCompare(String(a.releaseDate ?? '')));
  for (const release of sorted) {
    if (!release.releaseDate || release.releaseDate > today) continue;
    const eoas = day(release.eoasFrom);
    const eol = day(release.eolFrom);
    const eoes = day(release.eoesFrom);
    const lastEnd = [eoas, eol, eoes].filter(Boolean).sort().at(-1) ?? null;
    if (lastEnd && lastEnd < cutoff) continue;
    if (entry.keepRelease && !entry.keepRelease(release)) continue;
    const name = String(release.name);
    // Without an end date, as endoflife.date says (InfluxDB 2). Not a channel, which has no number (Jenkins Regular).
    const maintained = lastEnd ? lastEnd >= today : release.isMaintained === true && /\d/.test(String(release.label ?? name));
    // The eight newest and those still maintained; every one in the window for an operating system.
    if (!os && out.length >= MAX_VERSIONS && !maintained) continue;
    const label = entry.versionLabel ? entry.versionLabel(release) : cleanLabel(release.label, release.name);
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    const { standard, extended } = supportDates(entry.key, eoas, eol, eoes);
    // Twin of versionsOfReleases: AIX keys the folded label. Windows keys stay the cycle name.
    const folded = entry.key === 'ibm-aix';
    out.push({
      key: folded ? label : name,
      label,
      cpe_version: cpeVersionOf(label, entry),
      build_prefixes: entry.builds?.[label] ? [entry.builds[label]] : folded ? [] : (name !== label && /^\d+(\.\d+)*$/.test(name) ? [name] : []),
      release_date: day(release.releaseDate),
      standard_support_end: standard,
      extended_support_end: extended,
    });
  }
  return out;
}

async function fetchProduct(slug) {
  const response = await fetch(`${API}/${slug}`, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`${slug}: HTTP ${response.status}`);
  return (await response.json()).result;
}

/**
 * `--refresh-cpe-versions`: the existing file with `cpe_version` recomputed, the `cpe` of PRODUCTS
 * added to `cpe_products` and its `cpeExclude` removed (the endoflife.date identifiers already in
 * the file are kept otherwise), the `cve_names`, the `hosting_type`, the `kind` and the `builds` of PRODUCTS copied,
 * nothing fetched.
 */

/** Comparison key of a CVE.org vendor or product. Twin of `cveNameKey` in cve-record.ts. */
function cveNameKey(text) {
  return String(text ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function cveNameIdentity(name) {
  return `${cveNameKey(name.vendor)}\0${cveNameKey(name.product)}\0${String(name.version ?? '').trim()}`;
}

function cveNameText(value, key, place, field, max) {
  if (typeof value !== 'string') throw new Error(`${key}: CVE name ${place} needs a ${field} of 1 to ${max} characters.`);
  const text = value.trim();
  if (text.length < 1 || text.length > max) throw new Error(`${key}: CVE name ${place} needs a ${field} of 1 to ${max} characters.`);
  return text;
}

/**
 * `cve_names` of a PRODUCTS entry, sorted, or null when the entry has none. The same checks as
 * `normalizeCveNames`: an array of at most 50 objects, a vendor and a product of 1 to 200
 * characters, an optional version of at most 50, and no repeated vendor, product and version.
 */
function cveNamesOf(entry) {
  if (!entry || entry.cve_names == null) return null;
  const input = entry.cve_names;
  if (!Array.isArray(input)) throw new Error(`${entry.key}: CVE names must be an array.`);
  if (input.length > 50) throw new Error(`${entry.key}: a technology carries at most 50 CVE names.`);
  const seen = new Set();
  const names = input.map((item, index) => {
    const place = index + 1;
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`${entry.key}: CVE name ${place} must be an object.`);
    const vendor = cveNameText(item.vendor, entry.key, place, 'vendor', 200);
    const product = cveNameText(item.product, entry.key, place, 'product', 200);
    let version = null;
    if ('version' in item && item.version != null) {
      if (typeof item.version !== 'string') throw new Error(`${entry.key}: CVE name ${place} has a version that must be text of at most 50 characters.`);
      const text = item.version.trim();
      if (text.length > 50) throw new Error(`${entry.key}: CVE name ${place} has a version longer than 50 characters.`);
      version = text || null;
    }
    const name = { vendor, product, version };
    const identity = cveNameIdentity(name);
    if (seen.has(identity)) throw new Error(`${entry.key}: CVE name ${place} repeats a vendor, product and version already listed.`);
    seen.add(identity);
    return name;
  });
  names.sort((a, b) =>
    a.vendor.localeCompare(b.vendor, 'en', { sensitivity: 'base' })
    || a.product.localeCompare(b.product, 'en', { sensitivity: 'base' })
    || (a.version ?? '').localeCompare(b.version ?? '', 'en', { sensitivity: 'base' }));
  return names;
}
/** The product with `hosting_type` and `kind` set from its PRODUCTS entry (or removed), right after `mode`. */
function withHostingType(product, entry) {
  const { hosting_type: _previous, kind: _kind, ...rest } = product;
  const out = {};
  for (const [name, value] of Object.entries(rest)) {
    out[name] = value;
    if (name === 'mode' && entry?.hosting_type) out.hosting_type = entry.hosting_type;
    if (name === 'mode' && entry?.kind) out.kind = entry.kind;
  }
  return out;
}

function refreshCpeVersions(out) {
  const catalog = JSON.parse(readFileSync(out, 'utf8'));
  let changed = 0;
  let added = 0;
  let removed = 0;
  catalog.products = catalog.products.map((product) => withHostingType(product, PRODUCTS.find((p) => p.key === product.key)));
  for (const product of catalog.products) {
    const entry = PRODUCTS.find((p) => p.key === product.key);
    const cpe = cpeProductsOf(entry, product.cpe_products);
    added += cpe.filter((id) => !product.cpe_products.includes(id)).length;
    removed += product.cpe_products.filter((id) => !cpe.includes(id)).length;
    product.cpe_products = cpe;
    if (entry?.noCpe) product.noCpe = entry.noCpe;
    else delete product.noCpe;
    if (entry?.security_tracker) product.security_tracker = entry.security_tracker;
    else delete product.security_tracker;
    const names = cveNamesOf(entry);
    if (names) product.cve_names = names;
    else delete product.cve_names;
    for (const version of product.versions) {
      const next = cpeVersionOf(version.label, entry);
      if (next !== version.cpe_version) changed += 1;
      version.cpe_version = next;
      if (entry?.builds?.[version.label]) version.build_prefixes = [entry.builds[version.label]];
    }
  }
  writeFileSync(out, `${JSON.stringify(catalog, null, 2)}\n`);
  process.stderr.write(`${changed} CPE versions changed, ${added} CPE products added, ${removed} removed in ${out}\n`);
}

const NVD = 'https://services.nvd.nist.gov/rest/json';
/**
 * The NVD allows 5 requests in a rolling 30 seconds without a key (one every 6.5 s) and 50 with
 * one (one every 0.7 s). Same header as the backend feed (`apiKey`). The value is never logged.
 */
const NVD_API_KEY = (process.env.NVD_API_KEY ?? '').trim();
const NVD_SPACING_MS = NVD_API_KEY ? 700 : 6500;
/** `part:vendor:product`; the NVD escapes punctuation with a backslash (`veeam_backup_\&_replication`). */
const CPE_PRODUCT_SHAPE = /^[aoh]:(?:[a-z0-9._\-~%!]|\\[^a-z0-9\s])+:(?:[a-z0-9._\-~%!]|\\[^a-z0-9\s])+$/;
let lastNvdCall = 0;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** One GET on the NVD API at the allowed rate; 403, 429, 5xx and network errors retried twice. */
async function nvdGet(path, params) {
  const url = new URL(`${NVD}/${path}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, String(value));
  for (let attempt = 1; ; attempt += 1) {
    const wait = lastNvdCall + NVD_SPACING_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastNvdCall = Date.now();
    let status = 0;
    try {
      const headers = { accept: 'application/json', ...(NVD_API_KEY ? { apiKey: NVD_API_KEY } : {}) };
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(120_000) });
      status = response.status;
      if (response.ok) return await response.json();
    } catch (error) {
      if (attempt >= 3) throw error;
    }
    if (status && ![403, 408, 429].includes(status) && status < 500) throw new Error(`${url}: HTTP ${status}`);
    if (attempt >= 3) throw new Error(`${url}: HTTP ${status}`);
    await sleep(30_000 * attempt);
  }
}

/** `a:vendor:product` → the counts the NVD gives: CPE names of the dictionary, CVE naming it. */
async function nvdCheck(product, latest) {
  const match = `cpe:2.3:${product}`;
  const names = await nvdGet('cpes/2.0', { cpeMatchString: match, resultsPerPage: 1 });
  const cves = await nvdGet('cves/2.0', { virtualMatchString: match, noRejected: '', resultsPerPage: 1 });
  const result = { product, cpe_names: names.totalResults, cves: cves.totalResults };
  if (latest && cves.totalResults > 0) {
    // The CVE API answers in publication order: the last index is the newest CVE.
    const last = await nvdGet('cves/2.0', { virtualMatchString: match, noRejected: '', resultsPerPage: 1, startIndex: cves.totalResults - 1 });
    const cve = last.vulnerabilities?.[0]?.cve;
    result.latest_cve = cve ? `${cve.id} ${String(cve.published).slice(0, 10)}` : null;
  }
  return result;
}

const CURATED_DIR = resolve(ROOT, 'backend/src/technologies/catalog/curated');
/** A build an observed version can start with: digits and dots only (`7.3`, `4.0.1.0`). */
const NUMERIC_PREFIX = /^\d+(\.\d+)*$/;
const CURATED_DATE_FIELDS = ['release_date', 'standard_support_end', 'extended_support_end'];

/** A real calendar day `YYYY-MM-DD`, the form the curated files store. */
function isIsoDay(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const dayOfMonth = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, dayOfMonth));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === dayOfMonth;
}

function isHttpUrl(value) {
  return typeof value === 'string' && /^https:\/\/\S+$/.test(value);
}

function curatedFileNames() {
  return readdirSync(CURATED_DIR).filter((name) => name.endsWith('.json')).sort();
}

function readCuratedFile(key) {
  return JSON.parse(readFileSync(resolve(CURATED_DIR, `${key}.json`), 'utf8'));
}

/**
 * Numeric aliases only, in the file's order, never the label itself. `LTS2026`, `R80.30` and
 * `22.0 MR2` name the same row for a reader; they are not a build prefix.
 */
function buildPrefixesOf(label, aliases) {
  const prefixes = [];
  for (const alias of Array.isArray(aliases) ? aliases : []) {
    if (typeof alias !== 'string' || !NUMERIC_PREFIX.test(alias) || alias === label || prefixes.includes(alias)) continue;
    prefixes.push(alias);
  }
  return prefixes;
}

/** Versions of a Kadratis-maintained product, in the file's order. `note` and the other curation fields stay out. */
function versionsOfCurated(file, entry) {
  return file.versions.map((version) => {
    const label = String(version.label);
    return {
      key: label,
      label,
      release_date: version.release_date ?? null,
      standard_support_end: version.standard_support_end ?? null,
      extended_support_end: version.extended_support_end ?? null,
      cpe_version: cpeVersionOf(label, entry),
      build_prefixes: buildPrefixesOf(label, version.aliases),
      source_url: version.source_url,
      checked_on: version.checked_on,
      no_planned_end: version.no_planned_end === true,
    };
  });
}

/** One curated file: required fields, ISO dates, date order, unique labels, and `no_planned_end`. */
function checkCuratedDocument(key, file, findings) {
  if (!file || typeof file !== 'object' || Array.isArray(file)) {
    findings.push(`${key}: curated file must be an object`);
    return;
  }
  if (file.key !== key) findings.push(`${key}: file key is ${JSON.stringify(file.key)}`);
  for (const field of ['name', 'editor']) {
    if (typeof file[field] !== 'string' || !file[field].trim()) findings.push(`${key}: ${field} is missing`);
  }
  if ('family' in file) findings.push(`${key}: family is set on the PRODUCTS entry, not in the curated file`);
  if (!isHttpUrl(file.lifecycle_url)) findings.push(`${key}: lifecycle_url must be an https URL`);
  if (!('source_updated' in file)) findings.push(`${key}: source_updated is missing`);
  else if (file.source_updated !== null && !isIsoDay(file.source_updated)) findings.push(`${key}: source_updated must be an ISO date or null`);
  if (!Array.isArray(file.versions) || file.versions.length === 0) {
    findings.push(`${key}: versions must be a non-empty array`);
    return;
  }
  const labels = new Set();
  for (const version of file.versions) {
    if (!version || typeof version !== 'object' || Array.isArray(version)) {
      findings.push(`${key}: a version is not an object`);
      continue;
    }
    const label = version.label;
    const place = typeof label === 'string' && label.trim() ? label : '(no label)';
    if (typeof label !== 'string' || label.length < 1 || label.length > 100 || label !== label.trim()) {
      findings.push(`${key}: a version label must be 1 to 100 characters`);
    } else if (labels.has(label)) {
      findings.push(`${key}: label ${label} is repeated`);
    } else {
      labels.add(label);
    }
    for (const field of CURATED_DATE_FIELDS) {
      if (!(field in version)) findings.push(`${key}: ${place}: ${field} is missing`);
      else if (version[field] !== null && !isIsoDay(version[field])) findings.push(`${key}: ${place}: ${field} must be an ISO date or null`);
    }
    if (!isIsoDay(version.checked_on)) findings.push(`${key}: ${place}: checked_on must be an ISO date`);
    if (!isHttpUrl(version.source_url)) findings.push(`${key}: ${place}: source_url must be an https URL`);
    if (typeof version.no_planned_end !== 'boolean') {
      findings.push(`${key}: ${place}: no_planned_end must be a boolean`);
    } else if (version.no_planned_end === true && (version.standard_support_end !== null || version.extended_support_end !== null)) {
      findings.push(`${key}: ${place}: no_planned_end requires both end dates to be null`);
    }
    const ordered = CURATED_DATE_FIELDS
      .map((field) => [field, version[field]])
      .filter(([, value]) => value != null);
    for (let index = 1; index < ordered.length; index += 1) {
      if (ordered[index][1] < ordered[index - 1][1]) {
        findings.push(`${key}: ${place}: ${ordered[index - 1][0]} ${ordered[index - 1][1]} is after ${ordered[index][0]} ${ordered[index][1]}`);
      }
    }
  }
}

/**
 * Each file in `curated/` has a PRODUCTS entry `curated: true` (and the reverse), with the fields
 * and the date rules the catalog build reads. Offline: nothing is fetched.
 */
function checkCurated(findings) {
  let names;
  try {
    names = curatedFileNames();
  } catch (error) {
    findings.push(`curated: ${CURATED_DIR} cannot be read (${error instanceof Error ? error.message : error})`);
    return;
  }
  const fileKeys = new Set(names.map((name) => name.slice(0, -'.json'.length)));
  for (const entry of PRODUCTS) {
    if (!entry.curated) continue;
    if (!fileKeys.has(entry.key)) findings.push(`${entry.key}: curated product without a file in curated/`);
    if (entry.slug) findings.push(`${entry.key}: curated product has slug ${JSON.stringify(entry.slug)}`);
  }
  for (const key of fileKeys) {
    const entry = PRODUCTS.find((product) => product.key === key);
    if (!entry?.curated) findings.push(`${key}: curated file without a curated: true product`);
    let file;
    try {
      file = readCuratedFile(key);
    } catch (error) {
      findings.push(`${key}: curated file is not valid JSON (${error instanceof Error ? error.message : error})`);
      continue;
    }
    checkCuratedDocument(key, file, findings);
  }
}

/**
 * `--check-cpe`: every entry of the file has well-formed identifiers or a `noCpe` reason, and
 * matches PRODUCTS (no `cpeExclude` left, every `cpe` present, and `cve_names` equal to PRODUCTS).
 * Each file in `curated/` matches a `curated: true` product. With --nvd, each identifier is
 * looked up in the NVD; one found neither in the CPE dictionary nor in a CVE is reported, and so is
 * an entry none of whose identifiers names a CVE. Exit code 1 on any finding.
 */
async function checkCpe(out) {
  const catalog = JSON.parse(readFileSync(out, 'utf8'));
  const only = argValue('--only')?.split(',').map((key) => key.trim()).filter(Boolean);
  const nvd = process.argv.includes('--nvd');
  const latest = process.argv.includes('--latest');
  const findings = [];
  const report = [];
  const descriptions = JSON.parse(readFileSync(DESCRIPTIONS, 'utf8')).descriptions;
  checkCurated(findings);
  for (const key of Object.keys(descriptions)) {
    if (!catalog.products.some((product) => product.key === key)) findings.push(`${key}: description of an entry the catalog does not have`);
  }
  for (const product of catalog.products) {
    if (only && !only.includes(product.key)) continue;
    const entry = PRODUCTS.find((p) => p.key === product.key);
    if (!entry) findings.push(`${product.key}: not in PRODUCTS`);
    for (const id of product.cpe_products) {
      if (!CPE_PRODUCT_SHAPE.test(id)) findings.push(`${product.key}: malformed identifier ${id}`);
    }
    const expected = cpeProductsOf(entry, product.cpe_products);
    if (expected.join() !== product.cpe_products.join()) {
      findings.push(`${product.key}: file differs from PRODUCTS (${product.cpe_products.join(' ')} → ${expected.join(' ')}), run --refresh-cpe-versions`);
    }
    if ((product.split_into ?? []).join() !== (entry?.splitInto ?? []).join()) findings.push(`${product.key}: split_into differs from PRODUCTS`);
    for (const key of product.split_into ?? []) if (!catalog.products.some((other) => other.key === key)) findings.push(`${product.key}: split into ${key}, an entry the catalog does not have`);
    if (!product.cpe_products.length && !entry?.noCpe) findings.push(`${product.key}: no CPE identifier and no noCpe reason`);
    if (product.cpe_products.length && entry?.noCpe) findings.push(`${product.key}: noCpe set but identifiers present`);
    let expectedNames = null;
    let fileNames = null;
    try {
      expectedNames = cveNamesOf(entry);
    } catch (error) {
      findings.push(error instanceof Error ? error.message : String(error));
    }
    if (product.cve_names !== undefined) {
      try {
        fileNames = cveNamesOf({ key: product.key, cve_names: product.cve_names });
      } catch (error) {
        findings.push(error instanceof Error ? error.message : String(error));
      }
    }
    if (JSON.stringify(expectedNames) !== JSON.stringify(fileNames)) {
      findings.push(`${product.key}: cve_names differs from PRODUCTS, run --refresh-cpe-versions`);
    }
    for (const language of ['en', 'fr', 'de', 'es']) {
      if (!descriptions[product.key]?.[language]?.trim()) findings.push(`${product.key}: no ${language} description in ${DESCRIPTIONS}`);
    }
    if (!nvd) continue;
    let cves = 0;
    for (const id of product.cpe_products) {
      const result = { key: product.key, ...(await nvdCheck(id, latest)) };
      report.push(result);
      cves += result.cves;
      process.stderr.write(`${product.key.padEnd(32)} ${id.padEnd(48)} ${String(result.cpe_names).padStart(6)} CPE ${String(result.cves).padStart(6)} CVE ${result.latest_cve ?? ''}\n`);
      // A name of the dictionary without CVE yet is kept (Temurin, Corretto); one the NVD uses
      // nowhere is a mistake.
      if (!result.cpe_names && !result.cves) findings.push(`${product.key}: ${id} is neither in the CPE dictionary nor in a CVE`);
    }
    if (product.cpe_products.length && !cves) findings.push(`${product.key}: no identifier names a CVE`);
  }
  const reportFile = argValue('--report');
  if (reportFile) writeFileSync(resolve(reportFile), `${JSON.stringify(report, null, 2)}\n`);
  for (const finding of findings) process.stderr.write(`FINDING ${finding}\n`);
  process.stderr.write(`${findings.length} finding(s)${nvd ? `, ${report.length} identifiers looked up in the NVD` : ''}\n`);
  if (findings.length) process.exitCode = 1;
}

/** `--nvd-count <ids>`: `nvdCheck` on identifiers given by hand, one line each (tab-separated). */
async function nvdCount(list) {
  const latest = process.argv.includes('--latest');
  for (const id of list.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean)) {
    if (!CPE_PRODUCT_SHAPE.test(id)) {
      process.stdout.write(`${id}\tmalformed\n`);
      continue;
    }
    const result = await nvdCheck(id, latest);
    process.stdout.write(`${id}\t${result.cpe_names} CPE\t${result.cves} CVE\t${result.latest_cve ?? ''}\n`);
  }
}

/**
 * `--nvd-search <keywords | pattern>`: the identifiers whose CPE titles hold every keyword, or
 * that match a CPE pattern (`cpe:2.3:` then components, `*` for any), by number of CPE names.
 */
async function nvdSearch(keywords) {
  const query = keywords.startsWith('cpe:2.3:') ? { cpeMatchString: keywords } : { keywordSearch: keywords };
  const counts = new Map();
  let startIndex = 0;
  let total = 0;
  do {
    const page = await nvdGet('cpes/2.0', { ...query, resultsPerPage: 10000, startIndex });
    total = page.totalResults;
    for (const { cpe } of page.products ?? []) {
      const product = cpeProduct(cpe.cpeName);
      if (!product) continue;
      const row = counts.get(product) ?? { names: 0, title: cpe.titles?.find((t) => t.lang === 'en')?.title ?? '' };
      row.names += 1;
      counts.set(product, row);
    }
    startIndex += page.resultsPerPage || 10000;
  } while (startIndex < total && startIndex < 50000);
  const rows = [...counts.entries()].sort((a, b) => b[1].names - a[1].names || a[0].localeCompare(b[0]));
  for (const [product, row] of rows) process.stdout.write(`${String(row.names).padStart(6)}  ${product.padEnd(56)} ${row.title}\n`);
  process.stderr.write(`${total} CPE names for "${keywords}", ${rows.length} identifiers\n`);
}

async function main() {
  const out = resolve(argValue('--out') ?? DEFAULT_OUT);
  if (process.argv.includes('--refresh-cpe-versions')) return refreshCpeVersions(out);
  if (process.argv.includes('--check-cpe')) return checkCpe(out);
  if (process.argv.includes('--nvd-count')) return nvdCount(argValue('--nvd-count') ?? '');
  if (process.argv.includes('--nvd-search')) return nvdSearch(argValue('--nvd-search') ?? '');
  const today = argValue('--today') ?? new Date().toISOString().slice(0, 10);
  const products = [];
  for (const entry of PRODUCTS) {
    const remote = entry.slug && !entry.curated ? await fetchProduct(entry.slug) : null;
    const curated = entry.curated ? readCuratedFile(entry.key) : null;
    const published = [];
    for (const identifier of remote?.identifiers ?? []) {
      if (identifier.type !== 'cpe') continue;
      const product = cpeProduct(identifier.id);
      if (product) published.push(product);
    }
    const cpe = cpeProductsOf(entry, published);
    const names = cveNamesOf(entry);
    products.push({
      key: entry.key,
      name: entry.name,
      editor: entry.editor,
      family: entry.family,
      mode: entry.mode ?? 'installed',
      ...(entry.hosting_type ? { hosting_type: entry.hosting_type } : {}),
      ...(entry.kind ? { kind: entry.kind } : {}),
      ...(entry.splitInto ? { split_into: entry.splitInto } : {}),
      cpe_products: cpe,
      ...(entry.noCpe ? { noCpe: entry.noCpe } : {}),
      ...(names ? { cve_names: names } : {}),
      source_url: curated ? curated.lifecycle_url : (entry.slug ? `https://endoflife.date/${entry.slug}` : null),
      ...(curated ? { source_updated: curated.source_updated ?? null } : {}),
      ...(entry.security_tracker ? { security_tracker: entry.security_tracker } : {}),
      versions: curated ? versionsOfCurated(curated, entry) : (remote ? versionsOf(remote.releases ?? [], today, entry) : []),
    });
    process.stderr.write(`${entry.key}: ${products.at(-1).versions.length} versions, ${cpe.length} CPE\n`);
  }
  products.sort((a, b) => a.family.localeCompare(b.family) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  const catalog = {
    source: {
      name: 'endoflife.date',
      url: 'https://endoflife.date',
      license: 'MIT',
      copyright: 'Copyright 2020 endoflife.date contributors',
      retrieved_on: today,
      script: 'scripts/technologies/build-catalog.mjs',
    },
    products,
  };
  writeFileSync(out, `${JSON.stringify(catalog, null, 2)}\n`);
  process.stderr.write(`${products.length} products written to ${out}\n`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
