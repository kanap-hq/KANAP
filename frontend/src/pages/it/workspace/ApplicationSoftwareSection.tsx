import React from 'react';
import { Autocomplete, Box, Button, FormControlLabel, Link, MenuItem, Select, Switch, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import api from '../../../api';
import { KanapDialog, PropertyRow, useKanapDialogs } from '../../../components/design';
import { useNotify } from '../../../components/notify/NotifyProvider';
import { invalidateSoftware } from '../../../components/software/changeType';
import SameProductLine from '../../../components/software/SameProductLine';
import RelationAddPicker, { type RelationOption } from '../../../components/workspace/RelationAddPicker';
import { RelationsEmpty, RelationsSection, RelationsTable, type RelationsColumn } from '../../../components/workspace/RelationsTable';
import TextTooltip from '../../../components/workspace/TextTooltip';
import { useFeatures } from '../../../config/FeaturesContext';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDate } from '../../../lib/dateFormat';
import { drawerAutocompleteListboxSx, drawerMenuItemSx, drawerSelectSx } from '../../../theme/formSx';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { softwarePath } from '../../../utils/softwareKind';
import { formatSupportDate, supportStateColor, supportStateNeedsAttention, supportStateOf } from '../../../utils/supportState';
import { editorBeside, type CloseProduct } from '../components/knownProducts';
import CloseProducts from './CloseProducts';
import SoftwareIdentifiers from './SoftwareIdentifiers';
import { VersionWithNumberMark } from '../vulnerabilities/ExactNumberMark';
import { applicationSoftwareKey, isSearchable, shownVersion, type ApplicationSoftware, type ApplicationSoftwareVersion, type SoftwareChoice, type SoftwareTarget } from './applicationSoftware';

/** The version an application says without a server, in the list of the servers. */
const NO_SERVER = 'none';
const actionSx = { fontSize: 12, minWidth: 0, px: 1 } as const;

type VersionDraft = { linkId: string | null; server: string; version: string };

/** One version of the application's software: on one of its servers, or on the application itself. It is chosen among the known ones, or typed. */
function VersionDialog({ applicationId, data, draft, onChange, onClose, onSave }: {
  applicationId: string;
  data: ApplicationSoftware;
  draft: VersionDraft | null;
  onChange: (draft: VersionDraft) => void;
  onClose: () => void;
  /** The reason it failed, or null once saved. */
  onSave: (draft: VersionDraft) => Promise<string | null>;
}) {
  const { t } = useTranslation(['it', 'common']);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const versionRef = React.useRef<HTMLInputElement>(null);
  const serverId = React.useId();
  // Kept while the window closes, so that it does not empty itself on screen.
  const [shown, setShown] = React.useState<VersionDraft | null>(draft);
  if (draft && draft !== shown) setShown(draft);
  const open = !!draft;
  React.useEffect(() => { if (open) setError(null); }, [open]);
  const softwareId = data.software?.id;
  const known = useQuery({
    queryKey: [...applicationSoftwareKey(applicationId), 'known-versions', softwareId],
    queryFn: async () => (await api.get<{ versions: Array<{ label: string }> }>(`/applications/${applicationId}/software/known-versions`)).data.versions.map(({ label }) => label),
    enabled: open && !!softwareId,
  }).data ?? [];
  const servers = [...data.servers, ...data.versions.flatMap(({ asset }) => (asset && !data.servers.some(({ id }) => id === asset.id) ? [asset] : []))];
  return (
    <KanapDialog
      open={open}
      title={t(shown?.linkId ? 'it:applicationSoftware.version.edit' : 'it:applicationSoftware.version.add')}
      onClose={onClose}
      onSave={async () => {
        if (!draft) return;
        setSaving(true);
        setError(await onSave(draft));
        setSaving(false);
      }}
      saveDisabled={!shown?.version.trim() || saving}
      saveLoading={saving}
      initialFocusRef={versionRef}
      notice={error ? <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger' }}>{error}</Typography> : undefined}
    >
      <PropertyRow label={<span id={serverId}>{t('it:applicationSoftware.columns.server')}</span>}>
        <Select
          variant="standard"
          fullWidth
          value={shown?.server ?? NO_SERVER}
          disabled={!!shown?.linkId}
          onChange={(event) => { if (draft) onChange({ ...draft, server: event.target.value }); }}
          sx={drawerSelectSx}
          SelectDisplayProps={{ 'aria-labelledby': serverId } as React.HTMLAttributes<HTMLDivElement>}
        >
          {servers.map((server) => <MenuItem key={server.id} value={server.id} sx={drawerMenuItemSx}>{server.name}</MenuItem>)}
          <MenuItem value={NO_SERVER} sx={drawerMenuItemSx}>{t('it:applicationSoftware.noServer')}</MenuItem>
        </Select>
      </PropertyRow>
      <PropertyRow label={t('it:applicationSoftware.columns.version')} required>
        <Autocomplete
          freeSolo
          forcePopupIcon={known.length > 0}
          options={known}
          // The version already there names one line: the others stay in reach until something is typed.
          filterOptions={(options, { inputValue }) => (inputValue === '' || options.includes(inputValue) ? options : options.filter((label) => label.toLowerCase().includes(inputValue.trim().toLowerCase())))}
          inputValue={shown?.version ?? ''}
          value={null}
          onInputChange={(_event, version, reason) => { if (draft && reason !== 'reset') onChange({ ...draft, version }); }}
          onChange={(_event, version) => { if (draft && version) onChange({ ...draft, version }); }}
          ListboxProps={{ sx: drawerAutocompleteListboxSx }}
          renderInput={(params) => (
            <TextField
              {...params}
              variant="standard"
              inputRef={versionRef}
              placeholder={t('it:applicationSoftware.version.placeholder')}
              inputProps={{ ...params.inputProps, 'aria-label': t('it:applicationSoftware.columns.version'), maxLength: 100 }}
            />
          )}
        />
      </PropertyRow>
    </KanapDialog>
  );
}

/** What its vulnerabilities are searched on, under the rights of the application, for every application that follows it. */
export function ApplicationSoftwareIdentifiers({ applicationId, data, canManage, onError }: {
  applicationId: string;
  data: ApplicationSoftware;
  canManage: boolean;
  onError: (message: string) => void;
}) {
  const { t } = useTranslation('it');
  const queryClient = useQueryClient();
  const base = `/applications/${applicationId}/software`;
  if (!data.software) return null;
  return (
    <SoftwareIdentifiers
      software={data.software}
      canManage={canManage}
      cveNamePaths={{ directory: `${base}/cve-names`, suggestions: `${base}/cve-names/suggestions` }}
      onChange={async (patch) => {
        try {
          queryClient.setQueryData(applicationSoftwareKey(applicationId), (await api.put<ApplicationSoftware>(`${base}/identifiers`, patch)).data);
          await invalidateSoftware(queryClient, 'active');
        } catch (err) {
          onError(getApiErrorMessage(err, t, t('applicationSoftware.saveFailed')));
        }
      }}
    />
  );
}

/**
 * The software an application is ("Tracked software"): a question while it is only recognised, then its
 * versions on the application's servers, their end of support and their vulnerabilities, and whether it is
 * in the alerts. An application made in house has none. Everything is under the rights of the application.
 */
export default function ApplicationSoftwareSection({ applicationId, applicationReference, data, canManage, identify = false }: {
  applicationId: string;
  applicationReference: string;
  data: ApplicationSoftware;
  canManage: boolean;
  /** Beside its vulnerabilities: a software without identifier asks which product it is. */
  identify?: boolean;
}) {
  const { t } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const dialogs = useKanapDialogs();
  const { config } = useFeatures();
  const searchable = isSearchable(data.software, config.features.cveNames === true);
  const [picker, setPicker] = React.useState<HTMLElement | null>(null);
  const [draft, setDraft] = React.useState<VersionDraft | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const choices = React.useRef(new Map<string, SoftwareChoice>());
  const base = `/applications/${applicationId}/software`;
  const { software, suggestion, versions, state } = data;

  /** One write: its answer is the new state, and what shows the software elsewhere is read again. */
  const write = async (send: () => Promise<{ data: ApplicationSoftware }>): Promise<string | null> => {
    setSaving(true);
    setError(null);
    try {
      queryClient.setQueryData(applicationSoftwareKey(applicationId), (await send()).data);
      await invalidateSoftware(queryClient, 'active');
      return null;
    } catch (err) {
      return getApiErrorMessage(err, t, t('it:applicationSoftware.saveFailed'));
    } finally {
      setSaving(false);
    }
  };
  const run = async (send: () => Promise<{ data: ApplicationSoftware }>, said?: { message: string; undo?: () => Promise<void> }) => {
    const failed = await write(send);
    setError(failed);
    if (!failed && said) notify(said);
  };

  /** Another software, or none: the versions of the present one leave with it, so the person is asked first. */
  const mayLeave = async (title: string, confirmLabel: string) => !software || versions.length === 0 || dialogs.confirm({
    title, message: t('it:applicationSoftware.leave', { name: software.name, count: versions.length }), confirmLabel,
  });
  const follow = async (target: SoftwareTarget, name: string) => {
    if (!(await mayLeave(t('it:applicationSoftware.replaceTitle', { name }), t('it:applicationSoftware.replace')))) return;
    await run(() => api.put(base, { target }), {
      message: t('it:applicationSoftware.followed', { name }),
      // The first software of the application: taken back whole. After another one, its versions are gone.
      ...(software ? {} : { undo: () => run(() => api.put(base, state === 'in_house' ? { in_house: true } : { none: true })) }),
    });
  };
  const leave = async (body: { none: true } | { in_house: true }) => {
    const inHouse = 'in_house' in body;
    if (!(await mayLeave(t('it:applicationSoftware.stopTitle', { name: software?.name }), t('it:applicationSoftware.stop')))) return;
    await run(() => api.put(base, body), inHouse && !software ? { message: t('it:applicationSoftware.inHouseSaved'), undo: () => run(() => api.put(base, { none: true })) } : undefined);
  };

  /** What its vulnerabilities are searched on, from the product a person says it is. */
  const identifyAs = ({ name, cpe_products, cve_names }: CloseProduct) => run(() => api.put(`${base}/identifiers`, { cpe_products, cve_names }), {
    message: t('it:workspace.technology.suggestion.linked', { name }),
    undo: () => run(() => api.put(`${base}/identifiers`, { cpe_products: [], cve_names: [] })),
  });

  const search = async (q: string, signal?: AbortSignal): Promise<RelationOption[]> => {
    if (q.trim().length < 2) return [];
    const { items } = (await api.get<{ items: SoftwareChoice[] }>(`${base}/choices`, { params: { q }, signal })).data;
    return items.map((choice) => {
      const id = JSON.stringify(choice.target);
      choices.current.set(id, choice);
      return {
        id,
        label: choice.name,
        hint: choice.applications.length > 0
          ? t('it:applicationSoftware.usedBy', { names: choice.applications.map(({ name }) => name).join(', ') })
          : editorBeside(choice.name, choice.editor),
      };
    });
  };

  const button = (label: string, onClick: (event: React.MouseEvent<HTMLButtonElement>) => void, variant: 'text' | 'action' | 'action-primary' = 'text') => (
    <Button key={label} variant={variant} size="small" disabled={saving} onClick={onClick} sx={variant === 'text' ? actionSx : undefined}>{label}</Button>
  );
  const pick = (label: string, variant?: 'action') => button(label, (event) => setPicker(event.currentTarget), variant);
  const inHouse = button(t('it:applicationSoftware.markInHouse'), () => { void leave({ in_house: true }); }, 'action');
  const addVersion = () => setDraft({ linkId: null, server: data.servers[0]?.id ?? NO_SERVER, version: '' });

  const columns: Array<RelationsColumn<ApplicationSoftwareVersion>> = [
    {
      key: 'version',
      header: t('it:applicationSoftware.columns.version'),
      width: 120,
      render: (row) => {
        const text = shownVersion(row) ?? '—';
        const title = [row.label, row.installed_version].filter((value, at, all) => value && all.indexOf(value) === at).join(' · ');
        const version = canManage ? (
          <TextTooltip asChild title={title}>
            <Box
              component="button"
              type="button"
              aria-label={t('it:applicationSoftware.version.editNamed', { version: text, server: row.asset?.name ?? t('it:applicationSoftware.noServer') })}
              onClick={() => setDraft({ linkId: row.link_id, server: row.asset?.id ?? NO_SERVER, version: shownVersion(row) ?? '' })}
              sx={(theme) => ({ all: 'unset', cursor: 'pointer', '&:hover': { color: 'primary.main' }, '&:focus-visible': { outline: `2px solid ${theme.palette.kanap.teal}`, outlineOffset: 2 } })}
            >
              {text}
            </Box>
          </TextTooltip>
        ) : <TextTooltip title={title}>{text}</TextTooltip>;
        return <VersionWithNumberMark text={version} count={row.vulnerabilities?.may_be_fixed} />;
      },
    },
    { key: 'server', header: t('it:applicationSoftware.columns.server'), wrap: true, render: ({ asset }) => asset?.name ?? <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{t('it:applicationSoftware.noServer')}</Box> },
    {
      key: 'read',
      header: t('it:applicationSoftware.columns.read'),
      width: 120,
      hideOrder: 1,
      render: (row) => (row.observed_at ? formatShortDate(row.observed_at, locale) : row.source === 'manual' ? t('it:applicationSoftware.byHand') : '—'),
    },
    {
      key: 'support',
      header: t('it:applicationSoftware.columns.support'),
      width: 120,
      render: (row) => {
        const supportState = supportStateOf(row.standard_support_end, row.extended_support_end);
        const end = supportState === 'extended' || !row.standard_support_end ? row.extended_support_end : row.standard_support_end;
        return end ? (
          <Box component="span" data-state={supportState} sx={(theme) => ({ color: supportStateNeedsAttention(supportState) ? supportStateColor(supportState, theme) : 'inherit' })}>
            {formatSupportDate(end, locale)}
          </Box>
        ) : '—';
      },
    },
    ...(versions.some((row) => row.vulnerabilities) ? [{
      key: 'vulnerabilities',
      header: t('it:applicationSoftware.columns.vulnerabilities'),
      width: 110,
      align: 'right' as const,
      render: ({ vulnerabilities }: ApplicationSoftwareVersion) => (vulnerabilities?.open ? (
        <Link
          component={RouterLink}
          to={`/it/vulnerabilities?application=${encodeURIComponent(applicationReference)}&technology=${encodeURIComponent(software?.id ?? '')}`}
          underline="hover"
          sx={{ color: 'kanap.text.primary', fontVariantNumeric: 'tabular-nums', '&:hover': { color: 'primary.main' } }}
        >
          {vulnerabilities.open}
        </Link>
      ) : <Box component="span" sx={{ color: 'kanap.text.tertiary', fontVariantNumeric: 'tabular-nums' }}>{searchable ? 0 : '—'}</Box>),
    }] : []),
  ];

  return (
    <RelationsSection
      title={t('it:applicationSoftware.title')}
      hint={t('it:applicationSoftware.hint')}
      actions={(
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 0.75, minWidth: 0 }}>
          {software && <Typography component="span" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{[software.name, editorBeside(software.name, software.editor)].filter(Boolean).join(' · ')}</Typography>}
          {canManage && state === 'tracked' && [
            pick(t('it:applicationSoftware.modify')),
            button(t('it:applicationSoftware.stop'), () => { void leave({ none: true }); }),
            button(t('it:applicationSoftware.addVersion'), addVersion),
          ]}
          {canManage && state === 'in_house' && [
            pick(t('it:applicationSoftware.choose')),
            button(t('it:applicationSoftware.notInHouse'), () => { void leave({ none: true }); }),
          ]}
        </Box>
      )}
    >
      {error && <Typography role="alert" sx={{ mb: 1, fontSize: 13, color: 'kanap.danger' }}>{error}</Typography>}
      {identify && canManage && state === 'tracked' && !searchable && config.features.vulnerabilityFeed === true && (
        <Box sx={{ mb: 1.5 }}>
          {(data.close_products ?? []).length > 0 ? (
            <CloseProducts products={data.close_products!} busy={saving} onChoose={(product) => { void identifyAs(product); }}>{inHouse}</CloseProducts>
          ) : (
            <Box data-testid="application-no-product" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5, rowGap: 0.5 }}>
              <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('it:workspace.technology.suggestion.noneClose')}</Typography>
              {inHouse}
            </Box>
          )}
        </Box>
      )}
      {state === 'in_house' && <RelationsEmpty>{t('it:applicationSoftware.inHouse')}</RelationsEmpty>}
      {(state === 'suggested' || state === 'untracked') && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 2, rowGap: 1 }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: 13 }}>
              {!suggestion
                ? t('it:applicationSoftware.untracked')
                : editorBeside(suggestion.name, suggestion.editor)
                  ? t('it:applicationSoftware.question', { name: suggestion.name, editor: suggestion.editor })
                  : t('it:applicationSoftware.questionNameOnly', { name: suggestion.name })}
            </Typography>
          </Box>
          {canManage && (
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
              {suggestion && button(t('it:applicationSoftware.confirm'), () => { void follow(suggestion.target, suggestion.name); }, 'action-primary')}
              {pick(t(suggestion ? 'it:applicationSoftware.other' : 'it:applicationSoftware.choose'), 'action')}
              {inHouse}
            </Box>
          )}
        </Box>
      )}
      {software && (
        <>
          {software.shared_with.length > 0 && (
            <Typography component="div" sx={{ mb: 0.75, fontSize: 13, color: 'kanap.text.secondary' }}>
              {t('it:applicationSoftware.sharedWith')}{' '}
              {software.shared_with.map((other, at) => (
                <React.Fragment key={other.id}>
                  {at > 0 && ', '}
                  <Link component={RouterLink} to={softwarePath('application', other.reference ?? other.id)} underline="hover" sx={{ color: 'kanap.text.primary', '&:hover': { color: 'primary.main' } }}>{other.name}</Link>
                </React.Fragment>
              ))}
            </Typography>
          )}
          {data.same_product && <SameProductLine record={data.same_product} applicationId={applicationId} />}
          {versions.length === 0 ? <RelationsEmpty>{t('it:applicationSoftware.empty')}</RelationsEmpty> : (
            <RelationsTable
              columns={columns}
              rows={versions}
              rowKey={(row) => row.link_id}
              ariaLabel={t('it:applicationSoftware.title')}
              onRemove={canManage ? (row) => { void run(() => api.delete(`${base}/versions/${row.link_id}`)); } : undefined}
              removeLabel={(row) => t('it:applicationSoftware.version.remove', { version: shownVersion(row) ?? '', server: row.asset?.name ?? t('it:applicationSoftware.noServer') })}
            />
          )}
          {config.features.vulnerabilityFeed === true && (
            <FormControlLabel
              sx={{ mt: 1, ml: 0, gap: 1, '& .MuiFormControlLabel-label': { fontSize: 13 } }}
              control={(
                <Switch
                  size="small"
                  checked={software.vulnerability_alerts}
                  disabled={!canManage || saving}
                  onChange={(event) => { const enabled = event.target.checked; void run(() => api.put(`${base}/alerts`, { enabled })); }}
                />
              )}
              label={t('it:applicationSoftware.alerts')}
            />
          )}
          {config.features.vulnerabilityFeed === true && software.shared_with_hidden > 0 && (
            <Typography sx={{ mt: 0.25, fontSize: 12, color: 'kanap.text.secondary' }}>{t('it:applicationSoftware.alertsHidden', { count: software.shared_with_hidden })}</Typography>
          )}
        </>
      )}
      {picker && (
        <RelationAddPicker
          anchorEl={picker}
          searchKey={`application-software-${applicationId}`}
          search={search}
          excludeIds={new Set(software ? [JSON.stringify({ kind: 'software', id: software.id })] : [])}
          emptyList={<Typography sx={{ px: 1, py: 1.25, fontSize: 13, color: 'kanap.text.secondary' }}>{t('it:applicationSoftware.pickerHint')}</Typography>}
          placeholder={t('it:applicationSoftware.search')}
          ariaLabel={t('it:applicationSoftware.search')}
          onPick={(option) => {
            const choice = choices.current.get(option.id);
            setPicker(null);
            if (choice) void follow(choice.target, choice.name);
          }}
          onClose={() => setPicker(null)}
          action={{
            // A name already offered is taken from the list, whatever its case.
            label: (text, options) => (text.length < 2 || options.some(({ label }) => label.toLowerCase() === text.toLowerCase()) ? null : t('it:applicationSoftware.create', { name: text })),
            onChoose: (text) => { setPicker(null); void follow({ kind: 'new', name: text }, text); },
          }}
        />
      )}
      <VersionDialog
        applicationId={applicationId}
        data={data}
        draft={draft}
        onChange={setDraft}
        onClose={() => setDraft(null)}
        onSave={async ({ linkId, server, version }) => {
          const failed = await write(() => (linkId
            ? api.patch(`${base}/versions/${linkId}`, { version: version.trim() })
            : api.post(`${base}/versions`, { ...(server === NO_SERVER ? {} : { asset_id: server }), version: version.trim() })));
          if (!failed) setDraft(null);
          return failed;
        }}
      />
    </RelationsSection>
  );
}
