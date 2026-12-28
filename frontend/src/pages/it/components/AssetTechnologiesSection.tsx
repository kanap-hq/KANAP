import TextTooltip from '../../../components/workspace/TextTooltip';
import React from 'react';
import { Alert, Box, IconButton, Link as MLink, Stack, Tooltip, useTheme } from '@mui/material';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import api from '../../../api';
import useItOpsEnumOptions from '../../../hooks/useItOpsEnumOptions';
import { useLocale } from '../../../i18n/useLocale';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { formatSupportDate, supportStateColor, supportStateOf } from '../../../utils/supportState';
import ViaAssetNames from '../../../components/workspace/ViaAssetNames';
import { RelationRef, RelationsEmpty, RelationsSection, RelationsTable, type RelationsColumn } from '../../../components/workspace/RelationsTable';
import RelationAddPicker, { type RelationOption } from '../../../components/workspace/RelationAddPicker';
import { invalidateTechnologyLinks } from './technologyLinkQueries';
import VulnerabilityCountCell from '../../../components/vulnerabilities/VulnerabilityCountCell';
import { otherApplications, softwareRecord, type SoftwareApplication } from '../../../utils/softwareRecord';
import type { SoftwareKind } from '../../../utils/softwareKind';
import type { ReachVulnerabilityRow } from '../workspace/ReachVulnerabilitiesSection';
import TechnologyVersionPicker, { InstalledNumber, type NumberChange, type VersionChoice, type VersionOption } from './TechnologyVersionPicker';

/** One row of `GET /assets/:id/technologies` (doc/api-reference.md, "From the asset's side"). */
export type AssetTechnologyRow = {
  kind: 'installed' | 'carried';
  removable: boolean;
  link_id: string | null;
  technology_id: string;
  technology_name: string | null;
  technology_reference: string | null;
  /** The software of the line: `kind` above is the kind of link. */
  technology?: { kind?: SoftwareKind };
  /** The applications this software is, among those the person reads; empty for a technology or a utility. */
  software_of?: SoftwareApplication[];
  family: string | null;
  technology_version_id: string | null;
  version_label: string | null;
  /** The exact number installed (13.2.9) beside the version (13.2); null when nobody gave it. */
  installed_version?: string | null;
  via_asset_id: string | null;
  via_asset_name: string | null;
  /** Every asset that carries the line (a host, the members of a cluster), by name: one line per technology and version. */
  via_assets?: Array<{ id: string; name: string; reference: string | null }>;
  /** The server's operating system. The list already puts that link first. */
  is_operating_system?: boolean;
  /** Carried through the host that contains the asset only (its hypervisor): the platform underneath, folded. */
  through_host?: boolean;
  standard_support_end?: string | null;
  extended_support_end?: string | null;
};

export const assetTechnologiesKey = (assetId: string) => ['asset-technologies', assetId] as const;

const PAGE = 30;

const kindOf = (row: AssetTechnologyRow): SoftwareKind => row.technology?.kind ?? 'technology';
/** The record a line opens and is named by: the application, for the software it is. */
const recordOf = (row: AssetTechnologyRow) => softwareRecord({
  id: row.technology_id, kind: kindOf(row), reference: row.technology_reference, name: row.technology_name ?? '',
}, row.software_of);

type Props = {
  assetId: string;
  canManage: boolean;
  /** A physical server keeps "on this server". Every other kind says "on this asset". */
  isServer?: boolean;
  /** The section title of the page around it (the asset's Technical tab), so it reads like its neighbours. */
  heading?: (title: string) => React.ReactNode;
  /** The asset's vulnerabilities that count, and its reference for the Vulnerabilities page. Without it (feed off, asset retired) the utilities show none. */
  vulnerabilities?: { rows: ReachVulnerabilityRow[]; assetReference: string } | null;
};

/**
 * What a server carries: technologies installed on it (removable) and carried to it by a cluster's
 * members (with them, not removable). What only the host it runs on carries (`through_host`, the
 * platform underneath) waits under one folded line, left out of the count. The marked operating
 * system leads the list. Managers add a technology then its version, and change a version from
 * the version or from Edit. Each change is saved at once. One line when empty.
 * The utilities wait under a folded line of their own, with their vulnerabilities. The software an
 * application is shows under the application's name, and is changed on that application.
 */
export default function AssetTechnologiesSection({ assetId, canManage, isServer = true, heading, vulnerabilities = null }: Props) {
  const { t } = useTranslation(['it', 'common']);
  const { labelFor } = useItOpsEnumOptions();
  const theme = useTheme();
  const locale = useLocale();
  const queryClient = useQueryClient();
  const key = assetTechnologiesKey(assetId);
  const [adding, setAdding] = React.useState<{ anchor: HTMLElement; technology: RelationOption | null } | null>(null);
  const [versionEdit, setVersionEdit] = React.useState<{ row: AssetTechnologyRow; anchor: HTMLElement } | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const { data } = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<{ items: AssetTechnologyRow[] }>(`/assets/${assetId}/technologies`)).data,
    enabled: !!assetId,
  });
  const pickedId = adding?.technology?.id ?? versionEdit?.row.technology_id ?? null;
  const { data: versions } = useQuery({
    queryKey: ['technology-versions', pickedId],
    queryFn: async () => (await api.get<{ items: VersionOption[] }>(`/technologies/${pickedId}/versions`)).data.items,
    enabled: !!pickedId,
  });

  const refresh = React.useCallback(async () => {
    await invalidateTechnologyLinks(queryClient);
  }, [queryClient]);

  const failed = (e: unknown) => setError(getApiErrorMessage(e, t, t('workspace.asset.technologies.saveFailed')));

  const add = async (technology: RelationOption, choice: VersionChoice) => {
    setError(null);
    try {
      await api.post(`/assets/${assetId}/technologies`, { technology_id: technology.id, ...choice });
    } catch (e) {
      failed(e);
    }
    await refresh();
  };

  const changeVersion = async (row: AssetTechnologyRow, choice: VersionChoice | NumberChange) => {
    if (!row.link_id) return;
    setError(null);
    try {
      await api.patch(`/technologies/${row.technology_id}/assets/${row.link_id}`, choice);
    } catch (e) {
      failed(e);
    }
    await refresh();
  };

  const openVersion = (row: AssetTechnologyRow, anchor: HTMLElement) => {
    setVersionEdit({ row, anchor });
  };

  const remove = async (row: AssetTechnologyRow) => {
    setError(null);
    const previous = queryClient.getQueryData<{ items: AssetTechnologyRow[] }>(key);
    queryClient.setQueryData<{ items: AssetTechnologyRow[] }>(key, (prev) => (prev ? { items: prev.items.filter((item) => item.link_id !== row.link_id) } : prev));
    try {
      await api.delete(`/assets/${assetId}/technologies/${row.link_id}`);
    } catch (e) {
      if (previous) queryClient.setQueryData(key, previous);
      failed(e);
      return;
    }
    await refresh();
  };

  const search = React.useCallback(async (q: string, signal?: AbortSignal): Promise<RelationOption[]> => {
    const res = await api.get<{ items: Array<{ id: string; name: string; reference: string | null; editor: string | null }> }>('/technologies/lookup', {
      params: { limit: PAGE, ...(q ? { q } : {}) },
      signal,
    });
    return (res.data?.items || []).map((row) => ({ id: row.id, label: row.name, ref: row.reference, hint: row.editor }));
  }, []);

  const items = data?.items ?? [];
  const rows = items.filter((row) => !row.through_host && kindOf(row) !== 'utility');
  const utilities = items.filter((row) => !row.through_host && kindOf(row) === 'utility');
  const platform = items.filter((row) => row.through_host);
  const dash = '—';
  const columns: Array<RelationsColumn<AssetTechnologyRow>> = [
    { key: 'ref', header: t('workspace.asset.technologies.columns.ref'), width: 64, render: (row) => <RelationRef>{recordOf(row).reference ?? dash}</RelationRef> },
    { key: 'name', header: t('workspace.asset.technologies.columns.name'), render: (row) => {
      const record = recordOf(row);
      const others = otherApplications(record);
      return (
      <Box component="span" sx={{ display: 'flex', alignItems: 'baseline', gap: 0.75, minWidth: 0 }}>
        <TextTooltip asChild title={record.name || undefined}>
          <Box component="span" sx={{ flexShrink: 0, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {record.name || dash}
          </Box>
        </TextTooltip>
        {others && (
          <TextTooltip title={others}><Box component="span" sx={{ color: 'kanap.text.tertiary', fontSize: 12 }}>{`+${record.others.length}`}</Box></TextTooltip>
        )}
        {row.is_operating_system && (
          // In a narrow table the mark gives way before the name.
          <Box component="span" sx={{ color: 'kanap.text.tertiary', fontSize: 12, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {t('workspace.asset.technologies.operatingSystem')}
          </Box>
        )}
      </Box>
      );
    } },
    { key: 'family', header: t('workspace.asset.technologies.columns.family'), width: 180, hideOrder: 2,
      render: (row) => {
        // An application's software has no family that means anything on its record: the line says what it is.
        const family = kindOf(row) === 'application' ? t('pages.vulnerabilities.kinds.application') : row.family ? labelFor('technologyFamily', row.family) || row.family : dash;
        return <TextTooltip title={family}>{family}</TextTooltip>;
      },
    },
    {
      key: 'version', header: t('workspace.asset.technologies.columns.version'), width: 128,
      render: (row) => {
        const standardEnd = row.standard_support_end ?? null;
        const extendedEnd = row.extended_support_end ?? null;
        const color = supportStateColor(supportStateOf(standardEnd, extendedEnd), theme);
        const hint = [
          standardEnd ? t('workspace.asset.technical.standardSupportEnds', { date: formatSupportDate(standardEnd, locale) }) : '',
          extendedEnd ? t('workspace.asset.technical.extendedSupportEnds', { date: formatSupportDate(extendedEnd, locale) }) : '',
        ].filter(Boolean).join(' / ');
        // The label leads the hint, so a clipped version stays readable on hover.
        const title = Array.from(new Set([row.version_label, row.installed_version, hint])).filter(Boolean).join(' · ')
          || t('workspace.technology.versionPicker.unknown');
        const label = (
          <>
            {row.version_label ?? <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{dash}</Box>}
            <InstalledNumber value={row.installed_version} label={row.version_label} />
          </>
        );
        const clip = { display: 'block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;
        const editable = canManage && row.kind === 'installed' && !!row.link_id && kindOf(row) !== 'application';
        if (!editable) {
          return <TextTooltip asChild title={title}><Box component="span" sx={{ color, ...clip }}>{label}</Box></TextTooltip>;
        }
        return (
          <TextTooltip asChild title={title}>
            <Box
              component="button"
              type="button"
              aria-label={t('workspace.asset.technologies.changeVersion', { name: row.technology_name ?? '' })}
              onClick={(event) => {
                event.stopPropagation();
                openVersion(row, event.currentTarget);
              }}
              sx={{
                all: 'unset',
                ...clip,
                color,
                cursor: 'pointer',
              }}
            >
              {label}
            </Box>
          </TextTooltip>
        );
      },
    },
    {
      key: 'via', header: <TextTooltip title={t('workspace.asset.technologies.columns.viaHint')}>{t('workspace.asset.technologies.columns.via')}</TextTooltip>, width: 140, wrap: true, hideOrder: 1,
      render: (row) => {
        if (row.via_assets && row.via_assets.length > 0) return <ViaAssetNames assets={row.via_assets} />;
        return row.via_asset_name ? <TextTooltip title={row.via_asset_name}>{row.via_asset_name}</TextTooltip> : null;
      },
    },
  ];
  // What the utilities raise in the alerts is counted; the others, out of them, open on the page.
  const vulnerabilitiesColumn: RelationsColumn<AssetTechnologyRow> = {
    key: 'vulnerabilities',
    header: t('pages.technologies.columns.vulnerabilitiesShort'),
    width: 120,
    align: 'right',
    render: (row) => {
      if (!vulnerabilities) return null;
      const counted = vulnerabilities.rows.find((line) => line.technology.id === row.technology_id && line.version_id === row.technology_version_id);
      const page = `/it/vulnerabilities?asset=${encodeURIComponent(vulnerabilities.assetReference)}&technology=${encodeURIComponent(row.technology_reference ?? row.technology_id)}`;
      if (counted) return <VulnerabilityCountCell count={counted.total} severe={counted.severe} to={page} />;
      return (
        <MLink
          component={RouterLink}
          to={`${page}&alerts=all`}
          underline="hover"
          onClick={(event: React.MouseEvent) => event.stopPropagation()}
          aria-label={t('pages.vulnerabilities.reach.seeOf', { name: row.technology_name ?? '' })}
          sx={{ fontSize: 13, color: 'kanap.text.secondary', '&:hover': { color: 'primary.main' } }}
        >
          {t('pages.vulnerabilities.section.see')}
        </MLink>
      );
    },
  };
  // "Via" only when a row is deduced: a direct link has nothing there.
  const withVia = (list: AssetTechnologyRow[]) => (list.some((row) => row.kind === 'carried') ? columns : columns.filter((column) => column.key !== 'via'));
  const title = t('workspace.asset.technologies.title');
  const searchLabel = t('workspace.asset.technologies.search');
  const rowProps = {
    rowKey: (row: AssetTechnologyRow) => `${row.kind}:${row.link_id ?? ''}:${row.technology_id}:${row.via_asset_id ?? ''}:${row.technology_version_id ?? ''}`,
    rowHref: (row: AssetTechnologyRow) => recordOf(row).path,
    onRemove: canManage ? (row: AssetTechnologyRow) => { void remove(row); } : undefined,
    canRemove: (row: AssetTechnologyRow) => row.removable && !!row.link_id && kindOf(row) !== 'application',
    removeLabel: (row: AssetTechnologyRow) => t('workspace.asset.technologies.remove', { name: row.technology_name ?? '' }),
    action: canManage ? {
      width: 32,
      render: (row: AssetTechnologyRow) => (row.kind === 'installed' && row.link_id && kindOf(row) !== 'application' ? (
        <Tooltip title={t('workspace.asset.technologies.edit')} enterTouchDelay={0}>
          <IconButton
            size="small"
            aria-label={t('workspace.asset.technologies.editNamed', { name: row.technology_name ?? '' })}
            onClick={(event) => openVersion(row, event.currentTarget)}
            sx={{ p: '2px', color: 'kanap.text.tertiary' }}
          >
            <EditOutlinedIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
      ) : null),
    } : undefined,
  };

  return (
    <Stack spacing={1}>
      {!!error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      <RelationsSection
        title={title}
        heading={heading?.(title)}
        count={data && rows.length > 0 ? rows.length : undefined}
        onAdd={canManage && data ? (anchor) => setAdding({ anchor, technology: null }) : undefined}
        adding={!!adding}
        addLabel={t('workspace.asset.technologies.add')}
      >
        {adding && !adding.technology && (
          <RelationAddPicker
            anchorEl={adding.anchor}
            searchKey={`asset-technologies-${assetId}`}
            search={search}
            excludeIds={new Set()}
            placeholder={searchLabel}
            ariaLabel={searchLabel}
            onPick={(technology) => setAdding({ anchor: adding.anchor, technology })}
            onClose={() => setAdding(null)}
          />
        )}
        {adding?.technology && (
          <TechnologyVersionPicker
            anchorEl={adding.anchor}
            versions={versions}
            onPick={(choice) => { const technology = adding.technology!; setAdding(null); void add(technology, choice); }}
            onClose={() => setAdding(null)}
          />
        )}
        {versionEdit && (
          <TechnologyVersionPicker
            anchorEl={versionEdit.anchor}
            align="right"
            versions={versions}
            current={versionEdit.row.technology_version_id}
            installed={versionEdit.row.installed_version}
            onNumber={(change) => { const row = versionEdit.row; setVersionEdit(null); void changeVersion(row, change); }}
            onPick={(choice) => { const row = versionEdit.row; setVersionEdit(null); void changeVersion(row, choice); }}
            onClose={() => setVersionEdit(null)}
          />
        )}
        {data && rows.length === 0 && (
          <RelationsEmpty>{t(isServer ? 'workspace.asset.technologies.empty' : 'workspace.asset.technologies.emptyAsset')}</RelationsEmpty>
        )}
        {(rows.length > 0 || platform.length > 0) && (
          <RelationsTable
            ariaLabel={title}
            columns={withVia([...rows, ...platform])}
            rows={rows}
            folded={platform.length > 0 ? { label: t('workspace.asset.technologies.platform', { count: platform.length }), rows: platform } : undefined}
            {...rowProps}
          />
        )}
        {utilities.length > 0 && (
          <Box data-testid="asset-utilities" sx={{ pt: 2 }}>
            <RelationsTable
              ariaLabel={t('utilities.title')}
              columns={[...withVia(utilities).filter((column) => column.key !== 'family'), ...(vulnerabilities ? [vulnerabilitiesColumn] : [])]}
              rows={[]}
              folded={{ label: t('utilities.titleCount', { count: utilities.length }), rows: utilities }}
              {...rowProps}
            />
          </Box>
        )}
      </RelationsSection>
    </Stack>
  );
}
