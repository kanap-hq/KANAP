import React from 'react';
import TextTooltip from '../../../components/workspace/TextTooltip';
import { Box, Link, ToggleButton, ToggleButtonGroup, Typography, useTheme } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import ViaAssetNames from '../../../components/workspace/ViaAssetNames';
import { RelationsEmpty, RelationsSection, RelationsTable, type RelationsColumn } from '../../../components/workspace/RelationsTable';
import { containerName, doubtTexts, needsRestart, reasonKey, reservedText, shortContainerName, type ApplicationContainer, type LinuxPackage, type PackageCheck } from '../vulnerabilities/linuxPackages';
import { NotVerifiedLine, type NotVerified } from '../vulnerabilities/NotVerified';
import { InstalledVersion, VersionWithNumberMark, type InstalledNumbers } from '../vulnerabilities/ExactNumberMark';
import PackageCheckLines from '../vulnerabilities/PackageCheckLines';
import ApplicationContainers from './ApplicationContainers';
import { useFeatures } from '../../../config/FeaturesContext';
import { isSearchable, type ApplicationSoftware } from './applicationSoftware';
import { SOFTWARE_IDENTIFIERS_ANCHOR } from './SoftwareIdentifiers';
import { versionText } from '../vulnerabilities/vulnerabilityTypes';
import { openSeverityColumns, VulnerabilityCount, type VulnerabilityOpenCounts } from './vulnerabilityOpenColumns';
import { softwarePath } from '../../../utils/softwareKind';
import { softwareName, softwareRecord, type SoftwareApplication, type SoftwareSubject } from '../../../utils/softwareRecord';

/** One technology and version of `GET /assets/:id/vulnerabilities` or `GET /applications/:id/vulnerabilities`. */
export type ReachVulnerabilityRow = {
  technology: SoftwareSubject;
  /** The applications this software is; empty for a technology or a utility. */
  software_of?: SoftwareApplication[];
  version_id: string | null;
  /** The version's label; null without a version. */
  label: string | null;
  /** CVE to review that raise an alert, by severity. */
  /** The exact numbers the line counts, and whether a server or a declaration gives none. */
  numbers?: InstalledNumbers;
  open: VulnerabilityOpenCounts;
  /** Distinct CVE that count (to review, in the alerts). */
  total: number;
  /** Of which critical or high. */
  severe: number;
  /** Severe CVE known as exploited. */
  exploited_severe: number;
  /** Of `total`, those that may already be fixed where the exact number is missing. */
  may_be_fixed?: number;
  /** Application: its servers in service that carry this technology and version directly, with their exact number. */
  servers?: Array<{ id: string; name: string; installed_version?: string | null }>;
  /** Application: it declares this technology and version. */
  declared?: boolean;
  /** Asset, indirect lines only: the asset that carries the technology (the first of `via_assets`). */
  via?: { id: string; name: string; reference: string | null };
  /** Asset, indirect lines only: every asset that carries the technology and version (a host, a cluster's members), by name. */
  via_assets?: Array<{ id: string; name: string; reference: string | null }>;
  /** Asset, indirect lines only: carried through the host that contains it only (its hypervisor), folded. */
  through_host?: boolean;
};

/** A package of a Linux distribution to update, at one version. */
export type ReachPackageRow = {
  id: string;
  package: LinuxPackage;
  installed_version: string;
  /** Null: `reason` says why. */
  target_version: string | null;
  reason?: 'reserved' | 'to_confirm' | null;
  open: { total: number; exploited: number; severe: number };
  closed: { total: number; exploited: number; severe: number };
  to_confirm: number;
  /** The servers that have it; absent on the record of the only one. */
  servers?: Array<{ id: string; name: string }>;
  /** Application: its containers that have it. */
  containers?: Array<{ id: string; name: string; version: string | null }>;
};

/** The answer of the vulnerabilities route of an asset or an application. */
export type ReachVulnerabilities = {
  /** Direct links, one line per technology and version with CVE that count. */
  rows: ReachVulnerabilityRow[];
  /** The packages to update of its Linux servers, the first to update first. Counted in the totals. */
  packages?: ReachPackageRow[];
  /** A server whose inventory lists its packages: what was examined, and what was not. */
  package_check?: PackageCheck | null;
  /** Application only: its containers, from the files put on it. */
  containers?: ApplicationContainer[];
  /** What was not verified on it, as the Vulnerabilities page says it under a filter on the record. */
  not_verified?: NotVerified | null;
  /** Asset only: carried by another asset (a host, a cluster). Not counted. */
  indirect?: ReachVulnerabilityRow[];
  /** Distinct CVE over the direct lines; null when the asset or application is out of service. */
  totals: { open: number; severe: number; exploited_severe: number } | null;
  /**
   * CVE to review kept out of the alerts on this record (a cluster's members included): what the
   * Vulnerabilities page lists on it under Excluded, left out of the lines and the count. Null
   * when `totals` is; absent from an older answer.
   */
  excluded?: number | null;
  /**
   * A cluster only: distinct CVE over its own direct links and those of its members in service,
   * `critical` among them; null when retired.
   */
  member_totals?: { open: number; severe: number; exploited_severe: number; critical?: number } | null;
  /**
   * True while a match is queued or running for a technology of this record that has CPE
   * identifiers, or while a linked product's first collection from the NVD has not finished.
   * The section then says the search is in progress instead of that nothing is to review.
   */
  pending?: boolean;
  /**
   * True when that collection failed and nothing is still running. The section then says the
   * search could not be completed. Absent means false.
   */
  search_failed?: boolean;
  /** Why nothing was searched: no technology linked, or none that can be looked up. Absent or null otherwise. */
  not_searched?: 'no_technology' | 'no_identifier' | 'retired' | null;
};

/** How often a record reads its vulnerabilities again while `pending` is true. */
export const REACH_VULNERABILITIES_POLL_MS = 1_000;

/** Refetch while the search is still pending, and stop once the answer is no longer pending. */
export function reachVulnerabilitiesRefetchMs(data: ReachVulnerabilities | undefined): number | false {
  return data?.pending ? REACH_VULNERABILITIES_POLL_MS : false;
}

/** The anchor of the section. */
export const REACH_VULNERABILITIES_ANCHOR = 'vulnerabilities';

/** A neutral table link: underline and teal on hover only. */
const seeLinkSx = { color: 'kanap.text.primary', fontSize: 13, '&:hover': { color: 'primary.main' } } as const;

/** Two small toggles at the density of the section's title. */
const GROUP_CHOICE_SX = {
  ml: 1,
  whiteSpace: 'nowrap',
  '& .MuiToggleButton-root': { py: '1px', px: 1, fontSize: 12, fontWeight: 400, lineHeight: 1.4, textTransform: 'none', color: 'kanap.text.secondary', borderColor: 'kanap.border.default' },
} as const;

const ON_A_RECORD = ['software', 'servers', 'devices'] as const;

type Props = {
  data: ReachVulnerabilities;
  kind: 'asset' | 'application';
  /** The asset (`AST-n`) or application (`APP-n`) reference, for the links to the Vulnerabilities page. */
  subjectReference: string;
  /** The page's own section title, in place of the default one. */
  heading?: React.ReactNode;
  /**
   * Application: records a declared technology on a server (the flow of the Technologies section).
   * Without it, a declared line shows "Declared" alone.
   */
  onRecordOnServer?: (row: ReachVulnerabilityRow, anchor: HTMLElement) => void;
  /** Application: puts the file of a container on it or removes one, and adds an identifier to its software. */
  canEdit?: boolean;
  /** Application: its id, for the files of its containers. */
  applicationId?: string;
  /**
   * Application: the software it is. Tracked or made in house, its own lines come first, apart from those
   * of its technologies, and can be shown alone.
   */
  software?: Pick<ApplicationSoftware, 'state' | 'software'> | null;
};

/** The tab of a record without a list: its read failed, or it is out of service. */
export function ReachVulnerabilitiesNone({ kind, failed }: { kind: Props['kind']; failed: boolean }) {
  const { t } = useTranslation('it');
  return (
    <RelationsSection title={t('pages.vulnerabilities.section.title')}>
      <RelationsEmpty>{t(failed ? 'pages.vulnerabilities.section.loadFailed' : `pages.vulnerabilities.reach.outOfService.${kind}`)}</RelationsEmpty>
    </RelationsSection>
  );
}

/** Wraps on the spaces only: a word is never cut in two. */
const wordWrapSx = { overflowWrap: 'normal', wordBreak: 'normal' } as const;

/** The assets that carry an indirect line: `via_assets`, else the single `via`. */
const viaOf = (row: ReachVulnerabilityRow) => (row.via_assets && row.via_assets.length > 0 ? row.via_assets : row.via ? [row.via] : []);

/** The name of a line: the technology's, the utility's, or that of the application the software is. */
const nameOf = (row: ReachVulnerabilityRow) => softwareName(softwareRecord(row.technology, row.software_of));

const rowKey = (row: ReachVulnerabilityRow) => `${row.technology.id}:${row.version_id ?? 'none'}:${viaOf(row).map((asset) => asset.id).join('+')}`;

/** "postgres:15", which goes to a second line before its tag. */
const brokenAtTag = (name: string) => { const tag = name.lastIndexOf(':') + 1; return tag > 0 ? <>{name.slice(0, tag)}<wbr />{name.slice(tag)}</> : name; };

/** The packages shown before the others fold under one line. */
const PACKAGES_SHOWN = 15;

/**
 * The Linux packages to update of a record, the first to update first, and for a server what was
 * examined. A package opens the updates of the Vulnerabilities page, on it and on the record.
 */
function LinuxPackages({ rows, check, subjectParam }: { rows: ReachPackageRow[]; check: PackageCheck | null; subjectParam: string }) {
  const { t, i18n } = useTranslation('it');
  const K = 'pages.vulnerabilities.packages';
  const number = (value: number) => value.toLocaleString(i18n.language);
  // Two lines rather than a cut one: the longest word of the four languages takes 66 pixels ("Ausgenutzt"), and the cell 8 more.
  const wrapped = (header: string) => <Box component="span" sx={{ ...wordWrapSx, display: 'block', whiteSpace: 'normal', lineHeight: 1.2 }}>{header}</Box>;
  const count = (key: string, header: string, value: (row: ReachPackageRow) => number, hint?: (row: ReachPackageRow) => string[], attention?: boolean): RelationsColumn<ReachPackageRow> => ({
    key,
    header: wrapped(header),
    width: 78,
    minWidth: key === 'closed' ? 56 : 76,
    align: 'right',
    render: (row) => {
      const hints = value(row) > 0 ? hint?.(row) ?? [] : [];
      const text = <VulnerabilityCount count={value(row)} attention={attention} />;
      return hints.length > 0 ? <TextTooltip title={hints.join('\n')}>{text}</TextTooltip> : text;
    },
  });
  const onServers = rows.some((row) => row.servers?.length);
  const inContainers = rows.some((row) => row.containers?.length);
  const columns: Array<RelationsColumn<ReachPackageRow>> = [
    {
      key: 'package',
      header: t(`${K}.columns.package`),
      wrap: true,
      render: (row) => (
        <Link component={RouterLink} to={`/it/vulnerabilities?view=updates&${subjectParam}&q=${encodeURIComponent(row.package.name)}`} underline="hover" sx={seeLinkSx}>
          {row.package.name}
        </Link>
      ),
    },
    { key: 'installed', header: t('pages.vulnerabilities.updates.columns.installed'), width: 132, wrap: true, render: (row) => row.installed_version },
    {
      key: 'target',
      header: wrapped(t('pages.vulnerabilities.updates.columns.target')),
      width: 132,
      wrap: true,
      render: (row) => {
        const restart = needsRestart(row.package);
        const hints = [
          restart && t(`${K}.restartHint`, { version: row.target_version }),
          ...(row.reason === 'to_confirm' ? doubtTexts(row.package.reasons, t) : []),
          reservedText(row.package, t),
        ].filter(Boolean);
        const text = restart ? t(`${K}.restart`) : row.target_version ?? <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{t(`pages.vulnerabilities.updates.reasons.${reasonKey(row.reason, row.package)}`)}</Box>;
        return hints.length > 0 ? <TextTooltip title={hints.join('\n')}>{text}</TextTooltip> : text;
      },
    },
    ...(onServers || inContainers ? [{
      key: 'servers',
      header: wrapped(t(!inContainers ? 'pages.vulnerabilities.columns.servers' : onServers ? `${K}.columns.carriers` : `${K}.container.title`)),
      width: 110,
      // Holds "Contenedores", 81 pixels.
      minWidth: inContainers ? 90 : 72,
      wrap: true,
      render: ({ servers = [], containers = [] }: ReachPackageRow) => {
        const names = [...servers.map((server) => server.name), ...containers.map(containerName)];
        const shown = [...servers.map((server) => server.name), ...containers.map(shortContainerName)];
        if (names.length <= 2) {
          const text = shown.map((name, at) => <React.Fragment key={at}>{at > 0 && ', '}{brokenAtTag(name)}</React.Fragment>);
          return names.every((name, at) => name === shown[at]) ? <>{text}</> : <TextTooltip title={names.join('\n')}><span>{text}</span></TextTooltip>;
        }
        const counts = [servers.length > 0 && t(`${K}.servers`, { count: servers.length }), containers.length > 0 && t(`${K}.containers`, { count: containers.length })];
        return <TextTooltip title={names.join('\n')}>{counts.filter(Boolean).join(', ')}</TextTooltip>;
      },
    }] : []),
    count('exploited', t('pages.vulnerabilities.columns.exploited'), (row) => row.closed.exploited, undefined, true),
    count('severe', t(`${K}.columns.severe`), (row) => row.closed.severe, undefined, true),
    count('closed', t('pages.vulnerabilities.updates.columns.closed'), (row) => row.closed.total),
    ...(rows.some((row) => row.to_confirm > 0)
      ? [count('toConfirm', t(`${K}.columns.toConfirm`), (row) => row.to_confirm, (row) => doubtTexts(row.package.reasons, t))]
      : []),
  ];
  const rest = rows.slice(PACKAGES_SHOWN);
  const title = t(`${K}.toUpdate`);
  return (
    <Box data-testid="reach-packages">
      {rows.length > 0 && (
        <>
          <Typography component="h3" sx={{ m: 0, mb: 0.5, fontSize: 13, fontWeight: 500, color: 'kanap.text.secondary' }}>
            {`${title} (${number(rows.length)})`}
          </Typography>
          <RelationsTable
            columns={columns}
            rows={rows.slice(0, PACKAGES_SHOWN)}
            rowKey={(row) => row.id}
            folded={rest.length > 0 ? { label: t(`${K}.more`, { count: rest.length }), rows: rest } : undefined}
            ariaLabel={title}
          />
        </>
      )}
      {check && <PackageCheckLines check={check} />}
    </Box>
  );
}

/**
 * The vulnerabilities of an asset or an application: one line per technology and version in a
 * direct link, with the CVE to review in one column per severity (None counted with Low), the total,
 * and "See", which opens the Vulnerabilities page on the subject and the technology. An application
 * names the servers that carry each line, or says it is only declared. An asset may list apart the
 * technologies its cluster's members carry: they are not counted. What only the host it runs on
 * carries (the platform underneath) waits under one folded line, not counted either.
 * Pure: the caller fetches the data, and hides the section while the vulnerability feed is off.
 * The packages of its Linux servers follow, one line per package to update; an application's containers
 * are listed under them, each with what was examined of it.
 * While `pending` is set and no line is ready, the empty line says the search is in progress.
 * The CVE kept out of the alerts are counted on one line under the table, which opens the page on them.
 * The caller refetches on `reachVulnerabilitiesRefetchMs` until `pending` is no longer set.
 */
export default function ReachVulnerabilitiesSection({ data, kind, subjectReference, heading, onRecordOnServer, canEdit = false, applicationId, software }: Props) {
  const { t, i18n } = useTranslation('it');
  const mode = useTheme().palette.mode;
  const subjectParam = `${kind}=${encodeURIComponent(subjectReference)}`;
  const technologyParam = (row: ReachVulnerabilityRow) => `technology=${encodeURIComponent(row.technology.reference ?? row.technology.id)}`;
  const pageOf = (row: ReachVulnerabilityRow) => `/it/vulnerabilities?${subjectParam}&${technologyParam(row)}`;
  // An indirect line counts on the asset that carries it: the page opens there.
  const indirectPageOf = (row: ReachVulnerabilityRow) => (row.via
    ? `/it/vulnerabilities?asset=${encodeURIComponent(row.via.reference ?? row.via.id)}&${technologyParam(row)}`
    : `/it/vulnerabilities?${technologyParam(row)}`);

  // Where the exact number is filled in: the asset's own technologies, or the servers of the technology.
  // The versions of an application's software are on the application itself.
  const numberPage = (row: ReachVulnerabilityRow) => {
    if (row.technology.kind === 'application') return null;
    if (kind === 'asset' && !row.via) return `/it/assets/${encodeURIComponent(subjectReference)}/operations`;
    const page = softwarePath(row.technology.kind ?? 'technology', row.technology.reference ?? row.technology.id);
    return row.technology.kind === 'utility' ? page : `${page}/${row.servers?.length === 0 ? 'applications' : 'servers'}`;
  };
  const withoutNumber = (row: ReachVulnerabilityRow) => {
    const servers = (row.servers ?? []).filter((server) => server.installed_version == null);
    return { names: servers.slice(0, 3).map((server) => server.name), total: servers.length };
  };

  const leading: Array<RelationsColumn<ReachVulnerabilityRow>> = [
    { key: 'technology', header: t('pages.vulnerabilities.columns.technology'), wrap: true, render: nameOf },
    {
      key: 'version',
      header: t('pages.vulnerabilities.columns.version'),
      // Holds the longest word of "Version not recorded (potentially concerned)" in every language
      // ("(möglicherweise": 102px in 13px) with the cell padding.
      width: 120,
      minWidth: 111,
      wrap: true,
      render: (row) => (
        <Box component="span" sx={wordWrapSx}>
          <VersionWithNumberMark text={row.label && row.numbers?.total ? <InstalledVersion version={row.label} numbers={row.numbers} /> : versionText({ version_label: row.label }, t)} count={row.may_be_fixed} where={withoutNumber(row)} to={numberPage(row)} />
        </Box>
      ),
    },
  ];

  const serversColumn: RelationsColumn<ReachVulnerabilityRow> = {
    key: 'servers',
    header: t('pages.vulnerabilities.columns.servers'),
    width: 150,
    // Gives up its room before the version: the table still fits a record with its panel open.
    // The least width holds the header in every language (Servidores: 62px).
    minWidth: 72,
    wrap: true,
    render: (row) => {
      const servers = row.servers ?? [];
      if (servers.length > 0) return servers.map((server) => server.name).join(', ');
      if (!row.declared) return null;
      return (
        // "Record on a server" goes on its own line, under "Declared".
        <Box component="span" data-declared="" sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: 0 }}>
          {row.technology.kind === 'application' ? (
            <Box component="span" sx={{ color: 'kanap.text.secondary' }}>{t('workspace.application.relations.technologyLink.declared')}</Box>
          ) : (
            // Where the link is, and is taken off: the technologies of the application. Its own software is in the section above.
            <TextTooltip asChild title={t('workspace.application.relations.technologyLink.declaredHint')}>
              <Link
                component={RouterLink}
                to={`/it/applications/${encodeURIComponent(subjectReference)}/operations`}
                underline="hover"
                onClick={(event: React.MouseEvent) => event.stopPropagation()}
                sx={{ color: 'kanap.text.secondary', '&:hover': { color: 'primary.main' } }}
              >
                {t('workspace.application.relations.technologyLink.declared')}
              </Link>
            </TextTooltip>
          )}
          {onRecordOnServer && (
            <Link
              component="button"
              type="button"
              underline="hover"
              onClick={(event: React.MouseEvent<HTMLButtonElement>) => { event.stopPropagation(); onRecordOnServer(row, event.currentTarget); }}
              sx={{ fontSize: 12, textAlign: 'left' }}
            >
              {t('workspace.application.relations.technologyServers.action')}
            </Link>
          )}
        </Box>
      );
    },
  };

  const viaColumn: RelationsColumn<ReachVulnerabilityRow> = {
    key: 'via',
    header: t('pages.vulnerabilities.reach.via'),
    width: 150,
    // Gives up its room before the version, like Servers: the indirect table fits 680px.
    // The least width holds the header in every language (Activo).
    minWidth: 72,
    wrap: true,
    render: (row) => <ViaAssetNames assets={viaOf(row)} />,
  };

  const counts = (see: (row: ReachVulnerabilityRow) => string): Array<RelationsColumn<ReachVulnerabilityRow>> => [
    ...openSeverityColumns<ReachVulnerabilityRow>(
      (row) => row.open,
      t,
      mode,
      (severity) => t('pages.vulnerabilities.reach.openHint', { severity }),
      // The table shares the width of the record with its properties panel: abbreviated headers.
      { compact: true },
    ),
    {
      key: 'total',
      header: t('pages.vulnerabilities.section.columns.total'),
      // Gesamt (44px) with the cell padding.
      width: 54,
      align: 'right',
      render: (row) => <VulnerabilityCount count={row.total} total />,
    },
    {
      key: 'see',
      header: '',
      // Ansehen (54px) with the cell padding.
      width: 62,
      align: 'right',
      render: (row) => (
        <Link component={RouterLink} to={see(row)} underline="hover" onClick={(event) => event.stopPropagation()} sx={seeLinkSx}>
          {t('pages.vulnerabilities.section.see')}
        </Link>
      ),
    },
  ];

  const grouped = kind === 'application' && (software?.state === 'tracked' || software?.state === 'in_house');
  const [ownChosen, setOwnChosen] = React.useState(false);
  const ownOnly = grouped && ownChosen;
  const location = useLocation();
  const { config } = useFeatures();
  const searchable = software?.state !== 'tracked' || isSearchable(software.software, config.features.cveNames === true);
  const own = grouped ? data.rows.filter((row) => row.technology.id === software?.software?.id) : [];
  const rows = grouped ? data.rows.filter((row) => !own.includes(row)) : data.rows;
  // The lines of the application's own software all name it: the version says which.
  const ownColumns = [...leading.slice(1), serversColumn, ...counts(pageOf)];
  const directColumns = [...leading, ...(kind === 'application' ? [serversColumn] : []), ...counts(pageOf)];
  // Beside the "Through" column the table is tight: a long name is cut by the ellipsis, whole on hover,
  // and the counts keep their fixed room.
  const indirectLeading = leading.map((column) => (column.key === 'technology'
    ? { ...column, wrap: false, render: (row: ReachVulnerabilityRow) => <TextTooltip title={nameOf(row)}>{nameOf(row)}</TextTooltip> }
    : column));
  const indirectColumns = [...indirectLeading, viaColumn, ...counts(indirectPageOf)];
  const carried = kind === 'asset' ? data.indirect ?? [] : [];
  const indirect = carried.filter((row) => !row.through_host);
  const platform = carried.filter((row) => row.through_host);
  // A search still running, and nothing to show yet: say so, instead of the empty line.
  // A failed collection says the search could not be completed, and only while that line would be empty.
  const packages = data.packages ?? [];
  const check = data.package_check ?? null;
  const nothing = rows.length === 0 && indirect.length === 0 && packages.length === 0;
  const showPending = data.pending === true && nothing;
  const showFailed = !showPending && data.search_failed === true && nothing;
  // Packages nobody examined, or a system whose level is not known: their line says it, and "nothing to review" would not be true.
  const containers = data.containers ?? [];
  const unread = nothing && !showPending && !showFailed
    && ((!!check && check.state !== 'examined') || (['linux_servers', 'windows_servers', 'devices'] as const).some((group) => (data.not_verified?.[group]?.total ?? 0) > 0) || containers.some((one) => one.check?.state !== 'examined' || one.others.length > 0));
  const platformFold = platform.length > 0
    ? { label: t('pages.vulnerabilities.reach.platform', { count: platform.length }), rows: platform }
    : undefined;
  const title = t('pages.vulnerabilities.section.title');
  // A cluster counts its members' vulnerabilities too (`member_totals`), as its column in the list does.
  const shownTotals = data.member_totals ?? data.totals;
  // Of the application and its technologies together: nothing to say of the application alone.
  const open = shownTotals && shownTotals.open > 0 && !ownOnly ? shownTotals.open : null;
  // The count after the title opens the Vulnerabilities page filtered on the record.
  const count = open == null ? undefined : (
    <Link
      component={RouterLink}
      // The vulnerabilities of packages are in the updates to make only.
      to={`/it/vulnerabilities?${packages.length > 0 ? 'view=updates&' : ''}${subjectParam}`}
      underline="hover"
      aria-label={t('pages.vulnerabilities.reach.countLink', { count: open })}
      data-testid="reach-vulnerabilities-count"
      sx={{ color: 'inherit', fontVariantNumeric: 'tabular-nums', '&:hover': { color: 'primary.main' } }}
    >
      {open.toLocaleString(i18n.language)}
    </Link>
  );

  const groupTitle = (group: 'own' | 'technologies') => (
    <Typography component="h3" sx={{ m: 0, mb: 0.5, fontSize: 13, fontWeight: 500, color: 'kanap.text.secondary' }}>{t(`applicationSoftware.groups.${group}`)}</Typography>
  );
  const choice = (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={ownOnly ? 'own' : 'all'}
      onChange={(_, value) => { if (value) setOwnChosen(value === 'own'); }}
      aria-label={t('applicationSoftware.groups.show')}
      sx={GROUP_CHOICE_SX}
    >
      <ToggleButton value="all">{t('applicationSoftware.groups.all')}</ToggleButton>
      <ToggleButton value="own">{t('applicationSoftware.groups.ownOnly')}</ToggleButton>
    </ToggleButtonGroup>
  );

  return (
    <RelationsSection id={REACH_VULNERABILITIES_ANCHOR} scrollMarginTop={16} title={title} heading={heading} count={count} actions={grouped ? choice : undefined}>
      {grouped && (
        <Box data-testid="reach-own" sx={{ mb: ownOnly ? 0 : 2 }}>
          {groupTitle('own')}
          {own.length > 0
            ? <RelationsTable columns={ownColumns} rows={own} rowKey={rowKey} ariaLabel={t('applicationSoftware.groups.own')} />
            : (
              <RelationsEmpty>
                {software?.state === 'in_house'
                  ? t('applicationSoftware.groups.inHouse')
                  : !searchable ? t('pages.vulnerabilities.section.noIdentifier') : t(data.pending ? 'pages.vulnerabilities.section.searching' : data.search_failed ? 'pages.vulnerabilities.section.searchFailed' : 'applicationSoftware.groups.ownNone')}
                {!searchable && canEdit && (
                  <>
                    {' '}
                    <Link component={RouterLink} to={`${location.pathname}${location.search}#${SOFTWARE_IDENTIFIERS_ANCHOR}`} replace underline="hover">
                      {t('pages.vulnerabilities.section.addIdentifier')}
                    </Link>
                  </>
                )}
              </RelationsEmpty>
            )}
        </Box>
      )}
      {!ownOnly && <>
      {grouped && groupTitle('technologies')}
      {rows.length === 0 ? (nothing && !unread && (
        <RelationsEmpty>
          {showPending
            ? <span role="status" data-testid="reach-vulnerabilities-pending">{t('pages.vulnerabilities.section.searching')}</span>
            : showFailed
              ? <span role="status" data-testid="reach-vulnerabilities-failed">{t('pages.vulnerabilities.section.searchFailed')}</span>
              : data.not_searched && !check
                ? t(`pages.vulnerabilities.reach.notSearched.${data.not_searched}.${kind}`)
                : t(grouped ? 'applicationSoftware.groups.technologiesNone' : `pages.vulnerabilities.reach.empty.${kind}`)}
        </RelationsEmpty>
      )) : (
        <RelationsTable columns={directColumns} rows={rows} rowKey={rowKey} ariaLabel={title} />
      )}
      {(packages.length > 0 || check) && (
        <Box sx={{ mt: rows.length > 0 ? 2 : 0 }}><LinuxPackages rows={packages} check={check} subjectParam={subjectParam} /></Box>
      )}
      {applicationId && (containers.length > 0 || canEdit) && (
        <ApplicationContainers applicationId={applicationId} containers={containers} canEdit={canEdit} />
      )}
      </>}
      {/* The containers say it themselves, above. */}
      {!showPending && (
        <Box sx={{ mt: 0.5 }}>
          <NotVerifiedLine data={data.not_verified} kinds={ON_A_RECORD} pageOf={(which) => `/it/vulnerabilities?view=updates&${subjectParam}&unverified=${which}`} />
        </Box>
      )}
      {/* What the lines and the count leave out: the page lists them under Excluded. Not while the search runs. */}
      {!showPending && !!data.excluded && data.excluded > 0 && (
        <Box sx={{ mt: 0.5 }}>
          <Link
            component={RouterLink}
            to={`/it/vulnerabilities?${subjectParam}&alerts=excluded`}
            underline="hover"
            data-testid="reach-vulnerabilities-excluded"
            sx={{ ...seeLinkSx, color: 'kanap.text.secondary' }}
          >
            {t('pages.vulnerabilities.reach.excluded', { count: data.excluded })}
          </Link>
        </Box>
      )}
      {/* What a cluster's members carry: counted with the cluster (`member_totals`). What a host carries folds as the platform. */}
      {indirect.length > 0 && (
        <Box data-testid="reach-indirect" sx={{ mt: 2 }}>
          <Typography component="h3" sx={{ m: 0, mb: 0.5, fontSize: 13, fontWeight: 500, color: 'kanap.text.secondary' }}>
            {t('pages.vulnerabilities.reach.indirect.title')}
          </Typography>
          <RelationsTable
            columns={indirectColumns}
            rows={indirect}
            rowKey={rowKey}
            folded={platformFold}
            ariaLabel={t('pages.vulnerabilities.reach.indirect.title')}
          />
        </Box>
      )}
      {indirect.length === 0 && platformFold && (
        <Box data-testid="reach-platform" sx={{ mt: 1 }}>
          <RelationsTable columns={indirectColumns} rows={[]} rowKey={rowKey} folded={platformFold} ariaLabel={platformFold.label} />
        </Box>
      )}
    </RelationsSection>
  );
}
