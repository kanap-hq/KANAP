import React from 'react';
import { Alert, Box, Button, Link, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, Navigate, useSearchParams } from 'react-router-dom';
import { useTheme, type Theme } from '@mui/material/styles';
import ForbiddenPage from '../ForbiddenPage';
import { useAuth } from '../../auth/AuthContext';
import { StatusDot } from '../../components/design';
import { drawerMenuItemSx, pageSelectSx } from '../../theme/formSx';
import { metricStripSx } from '../../theme/stripSx';
import { formatShortDateTime } from '../../lib/dateFormat';
import { useLocale } from '../../i18n/useLocale';
import useItOpsEnumOptions from '../../hooks/useItOpsEnumOptions';
import InfoHint from '../../components/workspace/InfoHint';
import { netboxReviewPath } from './netbox/netboxReviewPath';
import { netboxErrorText, syncFailureText, syncResultColor, useNoticeText, useRelativeLabel } from './netbox/netboxText';
import { useNetboxStatus } from './netbox/useNetboxStatus';
import type { SettingsAutosave } from '../../components/settings';
import { autosaveErrorMessage, isTransientSaveFailure } from '../../hooks/useAutosave';
import { netboxApi, type NetboxMappingEntry, type NetboxStatus } from '../../api/endpoints/netbox';

const pageSx = (theme: Theme) => ({
  ...metricStripSx(theme),
  '& .kanap-table': { width: '100%', borderCollapse: 'collapse' },
  '& .kanap-table th': {
    fontSize: 12, fontWeight: 500, color: theme.palette.kanap.text.tertiary,
    textAlign: 'left', p: '6px 8px',
    borderBottom: `1px solid ${theme.palette.kanap.border.default}`,
  },
  '& .kanap-table td': {
    fontSize: 13, fontWeight: 400, color: theme.palette.kanap.text.primary,
    p: '8px 8px', borderBottom: `1px solid ${theme.palette.kanap.border.soft}`,
    verticalAlign: 'middle',
  },
  '& .kanap-table tr:hover td': { bgcolor: theme.palette.action.hover },
  // Charter: no teal on table cell text. Links stay neutral at rest, underline on hover.
  '& .kanap-table td a': { color: 'inherit', textDecoration: 'none' },
  '& .kanap-table td a:hover': { textDecoration: 'underline' },
  '& .kanap-muted': { color: theme.palette.kanap.text.tertiary },
  '& .kanap-subhead': { fontSize: 12, fontWeight: 500, color: theme.palette.kanap.text.tertiary, mb: 0.5 },
  // Both mapping tables get the same column geometry so roles and sites line up.
  '& .kanap-map-table': { maxWidth: 860 },
  '& .kanap-map-table col.name': { width: '42%' },
  '& .kanap-map-table col.count': { width: '22%' },
  '& .kanap-map-table col.target': { width: '36%' },
});

/** Single full-width strip: when the last run happened, how it was started, how long it took, its result, and the record counts. */
function SyncStrip({ status }: { status: NetboxStatus }) {
  const { t } = useTranslation(['it', 'errors']);
  const noticeText = useNoticeText();
  const theme = useTheme();
  const locale = useLocale();
  const relative = useRelativeLabel();
  const lastAt = status.sync.finished_at || status.sync.started_at;
  const counts = status.sync.counts;
  const failureText = syncFailureText(status.sync, t);

  return (
    <Box className="kanap-strip">
      <Box className="kanap-strip-group">
        <Box component="span" className="kanap-strip-label">{t('pages.netbox.strip.lastSync')}</Box>
        <Box component="span" className="kanap-strip-val">
          {lastAt ? (relative(lastAt) || formatShortDateTime(lastAt, locale)) : t('pages.netbox.strip.never')}
        </Box>
        {lastAt ? <Box component="span" className="kanap-strip-sub">{formatShortDateTime(lastAt, locale)}</Box> : null}
      </Box>
      <Box className="kanap-strip-group">
        <Box component="span" className="kanap-strip-label">{t('pages.netbox.strip.trigger')}</Box>
        <Box component="span" className="kanap-strip-val">
          {status.sync.trigger ? t(`pages.netbox.trigger.${status.sync.trigger}`) : '—'}
        </Box>
      </Box>
      <Box className="kanap-strip-group">
        <Box component="span" className="kanap-strip-label">{t('pages.netbox.strip.duration')}</Box>
        <Box component="span" className="kanap-strip-val">
          {status.sync.duration_ms != null
            ? t('pages.netbox.strip.seconds', { count: Math.max(1, Math.round(status.sync.duration_ms / 1000)) })
            : '—'}
        </Box>
      </Box>
      <Box className="kanap-strip-group">
        <Box component="span" className="kanap-strip-label">{t('pages.netbox.strip.result')}</Box>
        <Box component="span" className="kanap-strip-val">
          <StatusDot color={syncResultColor(status.sync.status, theme.palette.mode)} />
          {t(`pages.netbox.syncStatus.${status.sync.status}`)}
        </Box>
        {failureText ? <Box component="span" className="kanap-strip-sub">{failureText}</Box> : null}
        {(status.sync.warnings ?? []).map((warning) => (
          <Box key={warning.code} component="span" className="kanap-strip-sub">{noticeText(warning)}</Box>
        ))}
      </Box>
      <Box className="kanap-strip-group">
        <Box component="span" className="kanap-strip-label">{t('pages.netbox.strip.records')}</Box>
        <Box component="span" className="kanap-strip-val">
          {t('pages.netbox.strip.recordCounts', {
            linked: status.records.linked ?? 0,
            attention: (status.records.ambiguous ?? 0) + (status.records.missing ?? 0) + (status.records.error ?? 0),
          })}
        </Box>
        {counts ? (
          <Box component="span" className="kanap-strip-sub">
            {t('pages.netbox.strip.lastRun', {
              summary: [
                t('pages.netbox.strip.createdCount', { count: counts.create }),
                t('pages.netbox.strip.updatedCount', { count: counts.update }),
              ].join(', '),
            })}
          </Box>
        ) : null}
      </Box>
    </Box>
  );
}


/** Reserved mapping rows the backend synthesises; their label is ours to translate. */
const RESERVED_ROLE_LABEL_KEYS: Record<string, string> = {
  'kanap:virtual-machines': 'pages.netbox.mappings.reservedRoles.virtualMachines',
};

type MappingKind = 'role' | 'site' | 'os' | 'cluster';
type MappingOptions = Awaited<ReturnType<typeof netboxApi.getMappingOptions>>;
type MappingEntry = [kind: MappingKind, key: string, value: string];
const MAPPING_KINDS: MappingKind[] = ['role', 'site', 'os', 'cluster'];
const SAVED_MAP = { role: 'role_map', site: 'site_map', os: 'os_map', cluster: 'cluster_map' } as const;
const SUGGESTED_MAP = { role: 'suggested_role_map', site: 'suggested_site_map', os: 'suggested_os_map', cluster: 'suggested_cluster_map' } as const;
const DECLINED = { role: 'declined_roles', site: 'declined_sites', os: 'declined_operating_systems', cluster: 'declined_clusters' } as const;
const MAPPING_OPTIONS_KEY = ['netbox-mapping-options'];
const STORED_MAPPING_FIELDS = [
  'role_map', 'site_map', 'os_map', 'cluster_map', 'cluster_names',
  'declined_roles', 'declined_sites', 'declined_operating_systems', 'declined_clusters',
] as const;

const savedMapOf = (data: MappingOptions | undefined, kind: MappingKind) => (data?.[SAVED_MAP[kind]] ?? {}) as Record<string, string>;
const suggestedMapOf = (data: MappingOptions | undefined, kind: MappingKind) => (data?.[SUGGESTED_MAP[kind]] ?? {}) as Record<string, string>;
const declinedOf = (data: MappingOptions | undefined, kind: MappingKind) => new Set(data?.[DECLINED[kind]] ?? []);

/**
 * The body of a save: the matches stored as last known (the cache, which every save updates) and the
 * entries given. Never the screen's maps: a suggestion is sent only when kept, and a screen drawn while a
 * save waited cannot send an empty map.
 */
function mappingBody(data: MappingOptions | undefined, entries: MappingEntry[]) {
  const maps = Object.fromEntries(MAPPING_KINDS.map((kind) => [kind, { ...savedMapOf(data, kind) }])) as Record<MappingKind, Record<string, string>>;
  for (const [kind, key, value] of entries) maps[kind][key] = value;
  return {
    role_map: maps.role,
    site_map: maps.site,
    os_map: maps.os,
    // A server that does not match clusters yet sends no list, and a Netbox
    // that did not return its clusters shows no table: leave the saved
    // cluster matches alone so the other matches still save.
    ...(data?.clusters && !data.clusters_unavailable ? {
      cluster_map: maps.cluster,
      cluster_names: Object.fromEntries(data.clusters.map((cluster) => [cluster.id, cluster.name])),
    } : {}),
  };
}

/**
 * Netbox roles and sites decide what is imported at all, so the mapping form lives next to the records.
 * Each choice saves itself through the page's autosave, one field per row: the save sends the stored
 * matches with that choice, and its answer (the stored matches) replaces them in the cache. Suggestions
 * are saved only through "Keep the suggestions".
 */
function MappingsSection({ autosave }: { autosave: SettingsAutosave }) {
  const { t } = useTranslation(['it', 'common']);
  const { labelFor } = useItOpsEnumOptions();
  // The mapping endpoint returns the stored catalog label. The screen prefers the localized name.
  const assetKindLabel = (kind: { code: string; label: string }) => {
    const localized = labelFor('serverKind', kind.code);
    return localized && localized !== kind.code ? localized : kind.label;
  };
  const queryClient = useQueryClient();
  const optionsQuery = useQuery({
    queryKey: MAPPING_OPTIONS_KEY,
    queryFn: () => netboxApi.getMappingOptions(),
  });
  // The choices not saved yet, by `<kind>:<key>`: shown over the stored match until their save ends.
  const [choices, setChoices] = React.useState<Record<string, string>>({});
  const data = optionsQuery.data;

  // Sends the stored matches with `entries`, then writes the server's answer into the cache before
  // "Saved". Runs when the autosave reaches it, so it reads the matches the saves before it stored.
  const send = async (entries: MappingEntry[]) => {
    const result = await netboxApi.saveMapping(mappingBody(queryClient.getQueryData<MappingOptions>(MAPPING_OPTIONS_KEY), entries));
    const stored = Object.fromEntries(
      STORED_MAPPING_FIELDS
        .filter((key) => result?.[key] !== undefined)
        .map((key) => [key, result[key]]),
    );
    queryClient.setQueryData<MappingOptions>(MAPPING_OPTIONS_KEY, (old) => (old ? { ...old, ...stored } : old));
    return result;
  };
  // A choice whose save ended leaves the screen to the stored match (refused: the stored match comes back).
  const settle = (id: string, value: string) => setChoices((current) => {
    if (current[id] !== value) return current;
    const next = { ...current };
    delete next[id];
    return next;
  });
  const choose = (kind: MappingKind, key: string, value: string) => {
    const id = `${kind}:${key}`;
    setChoices((current) => ({ ...current, [id]: value }));
    autosave.choose(`mapping:${id}`, async () => {
      try {
        const result = await send([[kind, key, value]]);
        settle(id, value);
        return result;
      } catch (failure) {
        // The busy server keeps the save to send it again: the choice stays on screen meanwhile.
        if (!isTransientSaveFailure(failure)) settle(id, value);
        throw failure;
      }
    });
  };

  if (optionsQuery.isError) {
    return <Alert severity="error">{netboxErrorText(optionsQuery.error, t, t('pages.netbox.messages.mappingFailed'))}</Alert>;
  }
  if (!data) return null;

  // A row shows its choice waiting, else its stored match, else Kadratis' suggestion.
  // A key set to "Do not import" shows that choice: no suggestion, even one the
  // last read of Netbox still carries, until a real value replaces it.
  const suggestion = (kind: MappingKind, key: string) => (
    !(`${kind}:${key}` in choices)
    && !savedMapOf(data, kind)[key]
    && !declinedOf(data, kind).has(key)
    && !!suggestedMapOf(data, kind)[key]
  );
  const shownMap = (kind: MappingKind): Record<string, string> => {
    const declined = declinedOf(data, kind);
    const shown: Record<string, string> = {};
    for (const [key, value] of Object.entries(suggestedMapOf(data, kind))) {
      if (!declined.has(key)) shown[key] = value;
    }
    for (const [key, value] of Object.entries(savedMapOf(data, kind))) if (value) shown[key] = value;
    for (const [id, value] of Object.entries(choices)) {
      if (id.startsWith(`${kind}:`)) shown[id.slice(kind.length + 1)] = value;
    }
    return shown;
  };
  const roleMap = shownMap('role');
  const siteMap = shownMap('site');
  const osMap = shownMap('os');
  const clusterMap = shownMap('cluster');

  // The suggestions shown: nothing here decides an import until they are kept.
  const suggestions: MappingEntry[] = MAPPING_KINDS.flatMap((kind) => Object.entries(suggestedMapOf(data, kind))
    .filter(([key]) => suggestion(kind, key))
    .map(([key, value]): MappingEntry => [kind, key, value]));
  const unsavedCount = suggestions.length;
  const keepSuggestions = () => autosave.choose('mapping:suggestions', () => send(suggestions));
  const refusal = [
    'mapping:suggestions',
    ...MAPPING_KINDS.flatMap((kind) => [
      ...Object.keys(suggestedMapOf(data, kind)), ...Object.keys(savedMapOf(data, kind)),
      ...(kind === 'role' ? data.roles.map((role) => role.slug) : []),
      ...(kind === 'site' ? data.sites.map((site) => site.slug) : []),
      ...(kind === 'os' ? (data.platforms ?? []).map((platform) => platform.slug) : []),
      ...(kind === 'cluster' ? (data.clusters ?? []).map((cluster) => cluster.id) : []),
    ].map((key) => `mapping:${kind}:${key}`)),
  ].map((field) => autosave.errorOf(field)).find(Boolean) ?? null;
  const refusalText = refusal
    ? netboxErrorText(refusal, t, t('pages.netbox.messages.mappingSaveFailed'))
    : autosave.error ? autosaveErrorMessage(autosave.error, t, t('pages.netbox.messages.mappingSaveFailed')) : null;

  /** Roles count devices, the reserved row counts virtual machines, a site can have both. */
  const countLabel = (entry: NetboxMappingEntry): string => {
    const parts: string[] = [];
    if (entry.device_count > 0) {
      parts.push(t('pages.netbox.mappings.counts.devices', { count: entry.device_count }));
    }
    if (entry.vm_count > 0) {
      parts.push(t('pages.netbox.mappings.counts.virtualMachines', { count: entry.vm_count }));
    }
    return parts.length > 0 ? parts.join(' · ') : t('pages.netbox.mappings.counts.none');
  };

  // A server that does not match platforms yet sends none: the section then
  // says so in one line rather than drawing an empty table.
  const platforms = data.platforms ?? [];
  const kanapClusters = data.kanap_clusters ?? [];
  // A saved match whose Netbox cluster is no longer listed keeps a row, under
  // the name stored with it, so it can still be cleared.
  const clusters = [
    ...(data.clusters ?? []).map((cluster) => ({ ...cluster, listed: true })),
    ...Object.keys(data.cluster_map ?? {})
      .filter((id) => !(data.clusters ?? []).some((cluster) => cluster.id === id))
      .map((id) => ({ id, name: data.cluster_names?.[id] || id, vm_count: 0, listed: false })),
  ];

  const entryLabel = (entry: NetboxMappingEntry): string => {
    const key = RESERVED_ROLE_LABEL_KEYS[entry.slug];
    return key ? t(key) : entry.name;
  };

  return (
    <Stack spacing={2.5}>
      <Typography variant="body2" color="text.secondary">{t('pages.netbox.mappings.intro')}</Typography>

      {refusalText ? (
        <Typography role="alert" sx={{ fontSize: 12, color: 'kanap.danger' }}>{refusalText}</Typography>
      ) : null}
      {unsavedCount > 0 ? (
        // Sized to its text, so the action stays next to the sentence instead
        // of drifting to the far edge of a wide page.
        <Alert
          severity="warning"
          action={(
            <Button variant="action" onClick={keepSuggestions} sx={{ whiteSpace: 'nowrap' }}>
              {t('pages.netbox.mappings.keepSuggestions')}
            </Button>
          )}
          sx={{ width: 'fit-content', maxWidth: '100%' }}
        >
          {t('pages.netbox.mappings.unsaved', { count: unsavedCount })}
        </Alert>
      ) : null}

      <Box>
        <Box className="kanap-subhead">{t('pages.netbox.mappings.roles')}</Box>
        <Box component="table" className="kanap-table kanap-map-table">
          <colgroup>
            <col className="name" />
            <col className="count" />
            <col className="target" />
          </colgroup>
          <thead>
            <tr>
              <th>{t('pages.netbox.mappings.columns.netboxRole')}</th>
              <th>{t('pages.netbox.mappings.columns.objects')}</th>
              <th>{t('pages.netbox.mappings.columns.assetType')}</th>
            </tr>
          </thead>
          <tbody>
            {data.roles.map((role) => (
              <tr key={role.slug}>
                <td>{entryLabel(role)}</td>
                <td>{countLabel(role)}</td>
                <td>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <TextField
                      select
                      size="small"
                      variant="standard"
                      SelectProps={{ displayEmpty: true }}
                      inputProps={{ 'aria-label': entryLabel(role) }}
                      value={roleMap[role.slug] || ''}
                      onChange={(event) => choose('role', role.slug, event.target.value)}
                      sx={pageSelectSx}
                    >
                      <MenuItem value="" sx={drawerMenuItemSx}>{t('pages.netbox.mappings.doNotImport')}</MenuItem>
                      {data.asset_kinds.map((kind) => (
                        <MenuItem key={kind.code} value={kind.code} sx={drawerMenuItemSx}>{assetKindLabel(kind)}</MenuItem>
                      ))}
                    </TextField>
                    {suggestion('role', role.slug) ? (
                      <Box component="span" className="kanap-muted" sx={{ fontSize: 11 }}>
                        {t('pages.netbox.mappings.suggested')}
                      </Box>
                    ) : null}
                  </Stack>
                </td>
              </tr>
            ))}
          </tbody>
        </Box>
      </Box>

      <Box>
        <Stack direction="row" spacing={0.75} alignItems="center" className="kanap-subhead">
          <Box component="span">{t('pages.netbox.mappings.sites')}</Box>
          <InfoHint text={t('pages.netbox.mappings.subLocationsHint')} />
        </Stack>
        <Box component="table" className="kanap-table kanap-map-table">
          <colgroup>
            <col className="name" />
            <col className="count" />
            <col className="target" />
          </colgroup>
          <thead>
            <tr>
              <th>{t('pages.netbox.mappings.columns.netboxSite')}</th>
              <th>{t('pages.netbox.mappings.columns.objects')}</th>
              <th>{t('pages.netbox.mappings.columns.location')}</th>
            </tr>
          </thead>
          <tbody>
            {data.sites.map((site) => (
              <tr key={site.slug}>
                <td>{site.name}</td>
                <td>{countLabel(site)}</td>
                <td>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <TextField
                      select
                      size="small"
                      variant="standard"
                      SelectProps={{ displayEmpty: true }}
                      inputProps={{ 'aria-label': site.name }}
                      value={siteMap[site.slug] || ''}
                      onChange={(event) => choose('site', site.slug, event.target.value)}
                      sx={pageSelectSx}
                    >
                      <MenuItem value="" sx={drawerMenuItemSx}>{t('pages.netbox.mappings.doNotImport')}</MenuItem>
                      {data.locations.map((location) => (
                        <MenuItem key={location.id} value={location.id} sx={drawerMenuItemSx}>{location.name}</MenuItem>
                      ))}
                    </TextField>
                    {suggestion('site', site.slug) ? (
                      <Box component="span" className="kanap-muted" sx={{ fontSize: 11 }}>
                        {t('pages.netbox.mappings.suggested')}
                      </Box>
                    ) : null}
                  </Stack>
                </td>
              </tr>
            ))}
          </tbody>
        </Box>
      </Box>

      <Box>
        <Box className="kanap-subhead">{t('pages.netbox.mappings.operatingSystems')}</Box>
        <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 1 }}>
          {t('pages.netbox.mappings.operatingSystemsHint')}
        </Typography>
        {data.platforms_unavailable ? (
          <Box component="span" className="kanap-muted">{t('pages.netbox.mappings.platformsUnavailable')}</Box>
        ) : platforms.length === 0 ? (
          <Box component="span" className="kanap-muted">{t('pages.netbox.mappings.noPlatforms')}</Box>
        ) : (
          <Box component="table" className="kanap-table kanap-map-table">
            <colgroup>
              <col className="name" />
              <col className="count" />
              <col className="target" />
            </colgroup>
            <thead>
              <tr>
                <th>{t('pages.netbox.mappings.columns.netboxPlatform')}</th>
                <th>{t('pages.netbox.mappings.columns.objects')}</th>
                <th>{t('pages.netbox.mappings.columns.operatingSystem')}</th>
              </tr>
            </thead>
            <tbody>
              {platforms.map((platform) => (
                <tr key={platform.slug}>
                  <td>{platform.name}</td>
                  <td>{countLabel(platform)}</td>
                  <td>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <TextField
                        select
                        size="small"
                        variant="standard"
                        SelectProps={{ displayEmpty: true }}
                        inputProps={{ 'aria-label': platform.name }}
                        value={osMap[platform.slug] || ''}
                        onChange={(event) => choose('os', platform.slug, event.target.value)}
                        sx={pageSelectSx}
                      >
                        <MenuItem value="" sx={drawerMenuItemSx}>{t('pages.netbox.mappings.noOperatingSystem')}</MenuItem>
                        {(osMap[platform.slug] && !(data.operating_systems ?? []).some((option) => option.code === osMap[platform.slug])) ? (
                          <MenuItem value={osMap[platform.slug]} sx={drawerMenuItemSx}>{osMap[platform.slug]}</MenuItem>
                        ) : null}
                        {(data.operating_systems ?? []).map((option) => (
                          <MenuItem key={option.code} value={option.code} sx={drawerMenuItemSx}>{option.label}</MenuItem>
                        ))}
                      </TextField>
                      {suggestion('os', platform.slug) ? (
                        <Box component="span" className="kanap-muted" sx={{ fontSize: 11 }}>
                          {t('pages.netbox.mappings.suggested')}
                        </Box>
                      ) : null}
                    </Stack>
                  </td>
                </tr>
              ))}
            </tbody>
          </Box>
        )}
      </Box>

      {data.clusters ? (
        <Box>
          <Stack direction="row" spacing={0.75} alignItems="center" className="kanap-subhead">
            <Box component="span">{t('pages.netbox.mappings.clusters')}</Box>
            <InfoHint text={t('pages.netbox.mappings.clustersHint')} />
          </Stack>
          {data.clusters_unavailable ? (
            <Box component="span" className="kanap-muted">{t('pages.netbox.mappings.clustersUnavailable')}</Box>
          ) : clusters.length === 0 ? (
            <Box component="span" className="kanap-muted">{t('pages.netbox.mappings.noClusters')}</Box>
          ) : (
            <Box component="table" className="kanap-table kanap-map-table">
              <colgroup>
                <col className="name" />
                <col className="count" />
                <col className="target" />
              </colgroup>
              <thead>
                <tr>
                  <th>{t('pages.netbox.mappings.columns.netboxCluster')}</th>
                  <th>{t('pages.netbox.mappings.columns.objects')}</th>
                  <th>{t('pages.netbox.mappings.columns.kanapCluster')}</th>
                </tr>
              </thead>
              <tbody>
                {clusters.map((cluster) => (
                  <tr key={cluster.id}>
                    <td>{cluster.name}</td>
                    <td>
                      {cluster.listed
                        ? (cluster.vm_count > 0
                          ? t('pages.netbox.mappings.counts.virtualMachines', { count: cluster.vm_count })
                          : t('pages.netbox.mappings.counts.none'))
                        : t('pages.netbox.mappings.clusterNotInNetbox')}
                    </td>
                    <td>
                      <Stack direction="row" spacing={1} alignItems="center">
                        <TextField
                          select
                          size="small"
                          variant="standard"
                          SelectProps={{ displayEmpty: true }}
                          inputProps={{ 'aria-label': cluster.name }}
                          value={clusterMap[cluster.id] || ''}
                          onChange={(event) => choose('cluster', cluster.id, event.target.value)}
                          sx={pageSelectSx}
                        >
                          <MenuItem value="" sx={drawerMenuItemSx}>{t('pages.netbox.mappings.noCluster')}</MenuItem>
                          {/* A saved match on an asset that is retired, deleted or no longer a cluster. */}
                          {(clusterMap[cluster.id] && !kanapClusters.some((option) => option.id === clusterMap[cluster.id])) ? (
                            <MenuItem value={clusterMap[cluster.id]} sx={drawerMenuItemSx}>
                              {t('pages.netbox.mappings.clusterUnavailable')}
                            </MenuItem>
                          ) : null}
                          {kanapClusters.map((option) => (
                            <MenuItem key={option.id} value={option.id} sx={drawerMenuItemSx}>{option.name}</MenuItem>
                          ))}
                        </TextField>
                        {suggestion('cluster', cluster.id) ? (
                          <Box component="span" className="kanap-muted" sx={{ fontSize: 11 }}>
                            {t('pages.netbox.mappings.suggested')}
                          </Box>
                        ) : null}
                      </Stack>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Box>
          )}
        </Box>
      ) : null}
    </Stack>
  );
}

/**
 * The Netbox connection as the settings hold it: what the last synchronisation did, the way to the
 * review where its objects are decided, and the matches that decide what is imported. The matches
 * save through `autosave`, the page's, whose state the page header shows.
 */
export function NetboxSyncPanel({ autosave }: { autosave: SettingsAutosave }) {
  const { t } = useTranslation(['it', 'common']);
  const { hasLevel } = useAuth();
  const [searchParams] = useSearchParams();
  const canManage = hasLevel('infrastructure', 'admin');
  const status = useNetboxStatus({ enabled: canManage }).data;

  if (!canManage) return <ForbiddenPage resource="infrastructure" level="admin" />;
  // The records were listed here, by `?state=`: a link kept from then opens the review.
  const state = searchParams.get('state');
  if (state) return <Navigate to={netboxReviewPath(state)} replace />;
  if (!status) return null;

  if (!status.configured) {
    return (
      <Typography variant="body2" color="text.secondary">
        {t('pages.netbox.notConfigured')}{' '}
        <Link component={RouterLink} to="/admin/integrations">{t('pages.netbox.actions.openSettings')}</Link>
      </Typography>
    );
  }
  const running = status.sync.status === 'running';
  return (
    <Box sx={pageSx}>
      <Stack spacing={2.5}>
        <SyncStrip status={status} />
        {(status.review_pending ?? 0) > 0 && !running ? (
          <Alert severity="warning" sx={{ width: 'fit-content', maxWidth: '100%' }}>
            {t('pages.netbox.reviewPending', { count: status.review_pending })}
          </Alert>
        ) : null}
        <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
          <Button variant="contained" component={RouterLink} to={netboxReviewPath()}>{t('pages.netbox.actions.syncNow')}</Button>
          {!status.enabled || running ? (
            <Typography variant="caption" color="text.secondary">{t(running ? 'pages.netbox.runningHint' : 'pages.netbox.disabledHint')}</Typography>
          ) : null}
        </Stack>
        <MappingsSection autosave={autosave} />
      </Stack>
    </Box>
  );
}
