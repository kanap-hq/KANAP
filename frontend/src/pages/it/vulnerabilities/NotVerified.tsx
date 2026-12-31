import { Box, IconButton, Link as MLink, Stack, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { Fragment } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import TextTooltip from '../../../components/workspace/TextTooltip';
import { otherApplications, softwareRecord, type SoftwareApplication } from '../../../utils/softwareRecord';
import type { SoftwareKind } from '../../../utils/softwareKind';
import { DetailBlock, RecordLink, detailCloseButtonSx, detailDrawerBodySx, detailDrawerHeaderSx, listSx, quietSx } from './detailParts';
import { containerName, packageCheckKey, type PackageCheck } from './linuxPackages';

const K = 'pages.vulnerabilities.notVerified';

type Subject = { id: string; name: string; reference: string | null };
type Some<T> = { total: number; items: T[] };
/** Why the packages of a server or of a container were not examined: the states of `PackageCheck`, or no list, or no inventory. */
type WhyNotExamined = Pick<PackageCheck, 'reason' | 'release'> & { state: PackageCheck['state'] | 'no_list' | 'no_inventory' };
/** A software Kadratis did not look up. `applications`: those it is, among those the person reads. */
export type SoftwareWithoutIdentifier = Subject & { kind: SoftwareKind; applications: SoftwareApplication[] };
/** What was not verified (`GET /vulnerabilities/not-verified`, and `not_verified` of the records). */
export type NotVerified = {
  /** Without an identifier to look up. */
  software: Some<SoftwareWithoutIdentifier>;
  /** With identifiers, whose search could not be completed. */
  search_failed: Some<SoftwareWithoutIdentifier>;
  /** Applications whose name says which product they are, and that nobody confirmed. */
  applications_to_identify: Some<Subject>;
  servers_without_system: Some<Subject>;
  windows_servers: Some<Subject>;
  linux_servers: Some<Subject & { why?: WhyNotExamined }>;
  containers: Some<{ id: string; name: string; version: string | null; application: Subject; why?: WhyNotExamined }>;
  /** On an operating system that alerts once the exact version is known; `cves` and `exploited`: what may concern them until then. */
  devices: Some<DeviceWithoutLevel> & { cves: number; exploited: number };
};
type DeviceWithoutLevel = Subject & { system: Subject; version: string | null; number: string | null };

export const NOT_VERIFIED_KINDS = ['software', 'servers', 'devices', 'containers'] as const;
export type NotVerifiedKind = (typeof NOT_VERIFIED_KINDS)[number];

/** `unverified=<kind>` on the address: its list opens with the page (a record, the home tile). */
export function unverifiedFromSearch(search: string): NotVerifiedKind | null {
  const value = new URLSearchParams(search).get('unverified');
  return NOT_VERIFIED_KINDS.find((kind) => kind === value) ?? null;
}

/** Each reason of a kind, with how many it holds: "10 Windows servers without a patch level". */
const reasonsOf = (data: NotVerified) => ({
  software: [['software', data.software.total], ['failed', data.search_failed.total], ['applications', data.applications_to_identify.total]],
  servers: [['windows', data.windows_servers.total], ['linux', data.linux_servers.total], ['no_system', data.servers_without_system.total]],
  devices: [['devices', data.devices.total]],
  containers: [['containers', data.containers.total]],
} satisfies Record<NotVerifiedKind, Array<[string, number]>>);

/** "5 devices (7 exploited vulnerabilities possible)": what is out of the alerts for want of a version is said beside them. */
const withExploited = (kind: NotVerifiedKind, data: NotVerified, text: string, t: TFunction) => (
  kind === 'devices' && data.devices.exploited > 0 ? `${text} (${t(`${K}.devicesExploited`, { count: data.devices.exploited })})` : text
);

const linkSx = { fontSize: 13, color: 'inherit', verticalAlign: 'baseline', '&:hover': { color: 'primary.main' } } as const;

/**
 * "Not verified: 14 software products · 12 servers · 1 container", each opening its list, the reason on hover.
 * On a record (`pageOf`), the reasons are in the text, and each opens the page. Nothing to say: no line. `onRetry`: the
 * reading failed, which must not look like "nothing to say".
 */
export function NotVerifiedLine(props: { data: NotVerified | null | undefined; kinds?: readonly NotVerifiedKind[]; onRetry?: () => void } & (
  { onOpen: (kind: NotVerifiedKind) => void; pageOf?: never } | { pageOf: (kind: NotVerifiedKind) => string; onOpen?: never }
)) {
  const { t } = useTranslation(['it', 'common']);
  const { data, kinds = NOT_VERIFIED_KINDS, onRetry } = props;
  if (onRetry) {
    return (
      <Typography component="div" role="alert" data-testid="not-verified" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
        {t(`${K}.label`)} {t(`${K}.unread`)}{' · '}
        <MLink component="button" type="button" underline="hover" onClick={onRetry} sx={linkSx}>{t('common:buttons.retry')}</MLink>
      </Typography>
    );
  }
  if (!data) return null;
  const reasons = reasonsOf(data);
  const reasonText = ([reason, count]: [string, number]) => t(`${K}.reasons.${reason}`, { count });
  const some = kinds.map((kind) => ({ kind, said: (reasons[kind] as Array<[string, number]>).filter(([, count]) => count > 0) })).filter(({ said }) => said.length > 0);
  if (some.length === 0) return null;
  return (
    <Typography component="div" data-testid="not-verified" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
      {t(`${K}.label`)}{' '}
      {some.map(({ kind, said }, index) => (
        <Fragment key={kind}>
          {index > 0 && ' · '}
          {props.pageOf ? (
            <MLink component={RouterLink} to={props.pageOf(kind)} underline="hover" sx={linkSx}>{withExploited(kind, data, said.map(reasonText).join(' · '), t)}</MLink>
          ) : (
            <TextTooltip asChild title={said.map(reasonText).join('\n')}>
              <MLink component="button" type="button" underline="hover" onClick={() => props.onOpen?.(kind)} sx={linkSx}>
                {withExploited(kind, data, t(`${K}.${kind}`, { count: said.reduce((sum, [, count]) => sum + count, 0) }), t)}
              </MLink>
            </TextTooltip>
          )}
        </Fragment>
      ))}
    </Typography>
  );
}

/** Where a software is told which product it is, on its vulnerabilities (a utility has one page); null when the person reads none. */
const identifiersPage = (software: SoftwareWithoutIdentifier) => {
  const { path, kind } = softwareRecord(software, software.applications);
  return path && `${path}${kind === 'utility' ? '' : '/vulnerabilities'}`;
};

/** "no inventory imported", with the whole sentence and what to do on hover. */
function Why({ why, of }: { why: WhyNotExamined | undefined; of: 'server' | 'container' }) {
  const { t } = useTranslation('it');
  if (!why) return null;
  const { state, reason, release } = why;
  const without = state === 'no_list' || state === 'no_inventory';
  const key = without ? state : packageCheckKey({ state, reason, release }, of);
  return (
    <TextTooltip asChild title={t(without ? `${K}.whyHint.${key}` : `pages.vulnerabilities.packages.check.${key}`, { release })}>
      <Box component="span" data-testid="not-verified-why" sx={{ color: 'kanap.text.tertiary' }}>{` · ${t(`${K}.why.${key}`, { release })}`}</Box>
    </TextTooltip>
  );
}

/** An empty list about a software nothing can be looked up for: it says so, with the way to link it. */
export function CannotLookUp({ software }: { software: SoftwareWithoutIdentifier[] }) {
  const { t } = useTranslation('it');
  return (
    <Stack alignItems="center" spacing={0.5} data-testid="vulnerabilities-empty">
      <Typography sx={quietSx}>{t('pages.vulnerabilities.empty.unsearchable', { count: software.length })}</Typography>
      {software.map((one) => {
        const page = identifiersPage(one);
        return page && (
          <MLink key={one.id} component={RouterLink} to={page} underline="hover" sx={{ fontSize: 13 }}>
            {t('pages.vulnerabilities.empty.relate', { name: softwareRecord(one, one.applications).name })}
          </MLink>
        );
      })}
    </Stack>
  );
}

function Rows<T>({ title, some, children }: { title?: string; some: Some<T>; children: (item: T) => React.ReactNode }) {
  const { t } = useTranslation('it');
  if (some.total === 0) return null;
  const more = some.total - some.items.length;
  return (
    <Box sx={{ mb: 3 }}>
      <DetailBlock title={title}>
        <Box component="ul" sx={{ ...listSx, gap: '4px' }}>{some.items.map(children)}</Box>
        {more > 0 && <Typography sx={{ ...quietSx, mt: 1 }}>{t('pages.vulnerabilities.packages.check.moreNames', { count: more })}</Typography>}
      </DetailBlock>
    </Box>
  );
}

/** The side panel of one of the numbers: each software, server or container it counts, on the record that settles it. */
export function NotVerifiedPanel({ kind, data, onClose }: { kind: NotVerifiedKind; data: NotVerified | null | undefined; onClose: () => void }) {
  const { t } = useTranslation('it');
  const said = data ? (reasonsOf(data)[kind] as Array<[string, number]>).filter(([, count]) => count > 0) : [];
  const text = ([reason, count]: [string, number]) => t(`${K}.reasons.${reason}`, { count });
  const server = (one: Subject & { why?: WhyNotExamined }) => (
    <li key={one.id}>
      <RecordLink to={`/it/assets/${one.reference || one.id}/vulnerabilities`}>{one.name}</RecordLink>
      <Why why={one.why} of="server" />
    </li>
  );
  const software = (one: SoftwareWithoutIdentifier) => {
    const record = softwareRecord(one, one.applications);
    const page = identifiersPage(one);
    const others = otherApplications(record);
    return (
      <li key={one.id}>
        {page ? <RecordLink to={page}>{record.name}</RecordLink> : record.name}
        {others && <TextTooltip title={others}><Box component="span" sx={{ ml: 0.5, color: 'kanap.text.tertiary' }}>{`+ ${record.others.length}`}</Box></TextTooltip>}
        <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{` · ${t(`pages.vulnerabilities.kinds.${one.kind}`)}`}</Box>
      </li>
    );
  };
  // A system several of them are on: its page has the versions of all of them.
  const systems = kind === 'devices' && data ? Array.from(new Map(data.devices.items.map(({ system }) => [system.id, system])).values()) : [];
  const shared = systems.filter(({ id }) => (data?.devices.items.filter(({ system }) => system.id === id).length ?? 0) > 1);
  const several = said.length > 1;
  const count = said.reduce((sum, [, some]) => sum + some, 0);
  return (
    <>
      <Stack direction="row" alignItems="flex-start" justifyContent="space-between" sx={detailDrawerHeaderSx}>
        <Typography component="h2" sx={{ fontSize: 14, fontWeight: 500, color: 'kanap.text.primary', lineHeight: 1.3, pt: '5px' }}>
          {said.length === 1 ? text(said[0]) : `${t(`${K}.label`)} ${t(`${K}.${kind}`, { count })}`}
        </Typography>
        <IconButton aria-label={t('pages.vulnerabilities.panel.close')} onClick={onClose} sx={detailCloseButtonSx}><CloseIcon fontSize="small" /></IconButton>
      </Stack>
      <Box sx={detailDrawerBodySx} data-testid="not-verified-panel">
        {data && kind === 'software' && (
          <>
            <Rows title={several ? text(['software', data.software.total]) : undefined} some={data.software}>{software}</Rows>
            <Rows title={several ? text(['failed', data.search_failed.total]) : undefined} some={data.search_failed}>{software}</Rows>
            <Rows title={several ? text(['applications', data.applications_to_identify.total]) : undefined} some={data.applications_to_identify}>
              {(one) => <li key={one.id}><RecordLink to={`/it/applications/${one.reference || one.id}/vulnerabilities`}>{one.name}</RecordLink></li>}
            </Rows>
          </>
        )}
        {data && kind === 'servers' && (
          <>
            <Rows title={several ? text(['windows', data.windows_servers.total]) : undefined} some={data.windows_servers}>{server}</Rows>
            <Rows title={several ? text(['linux', data.linux_servers.total]) : undefined} some={data.linux_servers}>{server}</Rows>
            <Rows title={several ? text(['no_system', data.servers_without_system.total]) : undefined} some={data.servers_without_system}>{server}</Rows>
          </>
        )}
        {data && kind === 'devices' && data.devices.total > 0 && (
          <>
            <Box sx={{ ...listSx, gap: '4px', mb: 3 }}>
              {data.devices.exploited > 0 && <Box component="span" sx={{ color: 'kanap.orangeText' }}>{t(`${K}.devicesExploited`, { count: data.devices.exploited })}</Box>}
              <span>{t(`${K}.devicesHint`, { count: data.devices.cves })}</span>
              {shared.map((system) => <RecordLink key={system.id} to={`/it/technologies/${system.reference || system.id}/servers`}>{t(`${K}.enterVersions`, { name: system.name })}</RecordLink>)}
            </Box>
            <Rows some={data.devices}>
              {(one) => (
                <li key={one.id}>
                  <RecordLink to={`/it/assets/${one.reference || one.id}/operations`}>{one.name}</RecordLink>
                  <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{` · ${[one.system.name, one.number ?? one.version].filter(Boolean).join(' ')}`}</Box>
                </li>
              )}
            </Rows>
          </>
        )}
        {data && kind === 'containers' && (
          <Rows some={data.containers}>
            {(one) => (
              <li key={one.id}>
                {containerName(one)}
                <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{' · '}</Box>
                <RecordLink to={`/it/applications/${one.application.reference || one.application.id}/vulnerabilities`}>{one.application.name}</RecordLink>
                <Why why={one.why} of="container" />
              </li>
            )}
          </Rows>
        )}
      </Box>
    </>
  );
}
