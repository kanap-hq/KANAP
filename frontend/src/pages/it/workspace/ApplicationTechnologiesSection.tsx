import TextTooltip from '../../../components/workspace/TextTooltip';
import React from 'react';
import { Alert, Box, IconButton, Tooltip, Typography, useTheme } from '@mui/material';
import DnsOutlinedIcon from '@mui/icons-material/DnsOutlined';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { useAuth } from '../../../auth/AuthContext';
import useItOpsEnumOptions from '../../../hooks/useItOpsEnumOptions';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { formatSupportDate, SUPPORT_HORIZON_MONTHS, supportStateColor, supportStateNeedsAttention, supportStateOf, type SupportState } from '../../../utils/supportState';
import { RelationRef, RelationsEmpty, RelationsSection, RelationsTable, type RelationsColumn } from '../../../components/workspace/RelationsTable';
import ViaAssetNames from '../../../components/workspace/ViaAssetNames';
import RelationAddPicker, { type RelationOption } from '../../../components/workspace/RelationAddPicker';
import { invalidateTechnologyLinks } from '../components/technologyLinkQueries';
import { HelpTip } from '../components/HelpTip';
import TechnologyVersionPicker, { LinkVersion, linkVersionTitle, type NumberChange, type VersionChoice, type VersionOption } from '../components/TechnologyVersionPicker';
import { applicationRelationsKey, type ApplicationRelationsData, type TechnologyRow } from './ApplicationRelationsTab';
import { saysVersion } from '../components/installedVersionFit';
import TechnologyServersProposal from './TechnologyServersProposal';

const PAGE = 30;

/**
 * The End of support report's name of the states that call for attention (`pages.endOfSupport.states`).
 * `ending_soon` is named apart: the record always counts {@link SUPPORT_HORIZON_MONTHS}, while the
 * report's "Ends soon" means "within the horizon the report is open on".
 */
const REPORT_STATE: Partial<Record<SupportState, string>> = { ended: 'out_of_support', extended: 'extended_support' };

type Declaration = NonNullable<TechnologyRow['declarations']>[number];

/**
 * The versions of a line, each once: the exact numbers in place of the version they say (`said`, `16.1` for `16`), and
 * the numbers that say none of them (`beside`, a build of Windows). A version of `without` is written already.
 */
export function versionsOnScreen(versions: readonly string[], numbers: readonly string[], without: ReadonlySet<string | null> = new Set()): { said: string[]; beside: string[] } {
  // `1.24.0` is of `1.24` and of no `1`, when a technology has both.
  const labelOf = (number: string) => versions.filter((label) => saysVersion(number, label)).sort((a, b) => b.length - a.length)[0];
  const said = versions.flatMap((label) => {
    const own = numbers.filter((number) => labelOf(number) === label);
    return own.length > 0 ? own : without.has(label) ? [] : [label];
  });
  return { said, beside: numbers.filter((number) => !labelOf(number)) };
}

/** What a step of the add (or of "Record on a server") holds so far. */
type Flow =
  | { step: 'technology'; anchor: HTMLElement }
  | { step: 'version'; anchor: HTMLElement; technology: RelationOption }
  | { step: 'servers'; anchor: HTMLElement; technology: RelationOption; choice: VersionChoice; version: string | null; mode: 'add' | 'record' };

/**
 * The technologies of an application, the same section the Relations tab used to show (lot T2a):
 * declared rows can be added and removed, hosted rows stay, with the server they come from (the
 * server's page changes them). An add picks the technology, then its version, then, when the
 * application has deployment servers, offers to record it on them (nothing ticked). The version of
 * a declaration changes from the version; a declaration no server of the application carries can
 * be recorded on one. One read of `GET /applications/:id/relations`; each write is one call.
 */
/** What the section lends to another one that lists the same technologies. */
export type ApplicationTechnologyTools = {
  /**
   * Opens "Record on a server" for a declared technology and version, the flow of the section's own
   * row action. Undefined when the user may not record on servers or the application has none.
   */
  recordOnServer?: (
    target: { technologyId: string; name: string; versionId: string | null; version: string | null },
    anchor: HTMLElement,
  ) => void;
};

export default function ApplicationTechnologiesSection({
  id,
  render,
}: {
  id: string;
  /** Another content, with the tools of the section and in its place: shown even when the user may not see the technologies. */
  render?: (tools: ApplicationTechnologyTools) => React.ReactNode;
}) {
  const { t, i18n } = useTranslation(['it', 'common']);
  const { hasLevel } = useAuth();
  const theme = useTheme();
  const { labelFor } = useItOpsEnumOptions();
  const queryClient = useQueryClient();
  const [flow, setFlow] = React.useState<Flow | null>(null);
  const [versionEdit, setVersionEdit] = React.useState<{ row: TechnologyRow; declaration: Declaration; anchor: HTMLElement } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const key = applicationRelationsKey(id);
  const lang = i18n.language;
  const canEdit = hasLevel('applications', 'manager') && hasLevel('infrastructure', 'manager');
  // Recording on a server writes the server's technologies: the right of the asset side.
  const canRecordOnServers = canEdit && hasLevel('infrastructure', 'manager');

  const { data } = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<ApplicationRelationsData>(`/applications/${id}/relations`)).data,
  });

  const pickedId = (flow && flow.step !== 'technology' ? flow.technology.id : null) ?? versionEdit?.row.id ?? null;
  const { data: versions } = useQuery({
    queryKey: ['technology-versions', pickedId],
    queryFn: async () => (await api.get<{ items: VersionOption[] }>(`/technologies/${pickedId}/versions`)).data.items,
    enabled: !!pickedId,
  });

  const refresh = React.useCallback(async () => {
    // The servers' own sections show the links recorded from here.
    await invalidateTechnologyLinks(queryClient);
  }, [queryClient]);

  const failed = React.useCallback((e: unknown) => {
    setError(getApiErrorMessage(e, t, t('messages.saveRelationsFailed')));
  }, [t]);

  const link = React.useCallback(async (targetId: string, choice: VersionChoice, assetIds: string[] = []) => {
    setError(null);
    try {
      await api.post(`/applications/${id}/relations/technologies`, { id: targetId, ...choice, ...(assetIds.length ? { asset_ids: assetIds } : {}) });
    } catch (e) {
      failed(e);
    }
    await refresh();
  }, [failed, id, refresh]);

  const changeVersion = React.useCallback(async (row: TechnologyRow, declaration: Declaration, choice: VersionChoice | NumberChange) => {
    setError(null);
    try {
      await api.patch(`/technologies/${row.id}/application-links/${declaration.link_id}`, choice);
    } catch (e) {
      failed(e);
    }
    await refresh();
  }, [failed, refresh]);

  const unlink = React.useCallback(async (targetId: string) => {
    setError(null);
    const previous = queryClient.getQueryData<ApplicationRelationsData>(key);
    queryClient.setQueryData<ApplicationRelationsData>(key, (prev) => {
      if (!prev?.technologies) return prev;
      // A technology also hosted by a server stays, as hosted only.
      const technologies = prev.technologies
        .map((row) => (row.id === targetId ? { ...row, declared: false } : row))
        .filter((row) => row.declared || row.hosted);
      return { ...prev, technologies };
    });
    try {
      await api.delete(`/applications/${id}/relations/technologies/${targetId}`);
    } catch (e) {
      if (previous) queryClient.setQueryData(key, previous);
      failed(e);
      return;
    }
    await refresh();
  }, [failed, id, key, queryClient, refresh]);

  // The family of each technology the picker offered: an operating system is not offered on servers.
  const lookedUpFamilies = React.useRef(new Map<string, string | null>());
  const search = React.useCallback(async (q: string, signal?: AbortSignal) => {
    const res = await api.get<{ items: Array<{ id: string; name: string; reference: string | null; editor: string | null; family?: string | null }> }>('/technologies/lookup', {
      params: { limit: PAGE, ...(q ? { q } : {}) },
      signal,
    });
    for (const row of res.data?.items || []) lookedUpFamilies.current.set(row.id, row.family ?? null);
    return (res.data?.items || []).map((row) => ({ id: row.id, label: row.name, ref: row.reference, hint: row.editor }));
  }, []);

  if (data && data.technologies === null) return render ? <>{render({})}</> : null;

  const rows = data?.technologies ?? [];
  const servers = data?.deployment_servers ?? [];
  /** The servers of the application that carry the technology already (installed, or through their host). */
  const carryingOf = (technologyId: string) => new Set(rows.find((row) => row.id === technologyId)?.via.map((via) => via.asset_id) ?? []);
  /** Whether a technology can be recorded on a server from here: an operating system is set on the server's page. */
  const offersServers = (technologyId: string, family: string | null) => {
    if (!canRecordOnServers || family === 'operating_system' || servers.length === 0) return false;
    const carrying = carryingOf(technologyId);
    return servers.some((server) => !carrying.has(server.asset_id));
  };
  const versionText = (choice: VersionChoice): string | null => ('version_label' in choice
    ? choice.version_label.trim()
    : choice.technology_version_id ? versions?.find((v) => v.id === choice.technology_version_id)?.label ?? null : null);
  const familyOf = (technologyId: string) => rows.find((row) => row.id === technologyId)?.family ?? lookedUpFamilies.current.get(technologyId) ?? null;
  const pickVersion = (technology: RelationOption, anchor: HTMLElement, choice: VersionChoice) => {
    if (!offersServers(technology.id, familyOf(technology.id))) {
      setFlow(null);
      void link(technology.id, choice);
      return;
    }
    setFlow({ step: 'servers', anchor, technology, choice, version: versionText(choice), mode: 'add' });
  };
  const recordOnServer: ApplicationTechnologyTools['recordOnServer'] = data && canRecordOnServers && servers.length > 0
    ? (target, anchor) => {
      if (!offersServers(target.technologyId, familyOf(target.technologyId))) return;
      setFlow({
        step: 'servers',
        anchor,
        technology: { id: target.technologyId, label: target.name },
        choice: { technology_version_id: target.versionId },
        version: target.version,
        mode: 'record',
      });
    }
    : undefined;
  const dash = '—';
  const title = t('workspace.application.relations.sections.technologies');
  const familyLabel = (code: string | null) => (code ? labelFor('technologyFamily', code) || code : dash);
  const serverLabel = (via: TechnologyRow['via'][number]) => (via.host_name
    ? t('workspace.application.relations.viaHost', { server: via.asset_name ?? dash, host: via.host_name })
    : via.asset_name ?? dash);
  const technologyLink = (row: TechnologyRow) => (row.declared && row.hosted ? 'both' : row.declared ? 'declared' : 'hosted');
  const columns: Array<RelationsColumn<TechnologyRow>> = [
    { key: 'ref', header: t('workspace.application.relations.columns.ref'), width: 72, render: (row) => <RelationRef>{row.reference ?? dash}</RelationRef> },
    { key: 'name', header: t('workspace.application.relations.columns.name'), render: (row) => <TextTooltip title={row.name ?? undefined}>{row.name ?? dash}</TextTooltip> },
    { key: 'family', header: t('workspace.application.relations.columns.family'), width: 150, hideOrder: 3, render: (row) => familyLabel(row.family) },
    {
      key: 'version', header: t('workspace.application.relations.columns.version'), width: rows.some((row) => row.installed_versions?.length) ? 136 : 72,
      render: (row) => {
        // The declared versions change from here; the versions the servers carry change on their page. What a server
        // says better leaves the line: a declaration without a version, or without the number the server gives.
        const all = canEdit ? row.declarations ?? [] : [];
        const declared = new Set(all.map((d) => d.version_label).filter(Boolean));
        const declaredNumbers = new Set(all.map((d) => d.installed_version).filter(Boolean));
        const numbers = (row.installed_versions ?? []).filter((number) => !declaredNumbers.has(number));
        const declarations = all.filter(({ version_label: label, installed_version: number }) => !!number
          || !(label ? numbers.some((one) => saysVersion(one, label)) : row.hosted && row.versions.length > 0));
        const kept = new Set(declarations.map((d) => d.version_label));
        const { said, beside } = versionsOnScreen(row.versions, numbers, kept);
        if (declarations.length + said.length + beside.length === 0) {
          return <TextTooltip asChild title={t('workspace.application.relations.versionUnknown')}><Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{dash}</Box></TextTooltip>;
        }
        return (
          <Box component="span" sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {declarations.map((declaration, index) => (
              <React.Fragment key={declaration.link_id}>
                {index > 0 && ', '}
                <TextTooltip asChild title={linkVersionTitle(declaration.version_label, declaration.installed_version) || t('workspace.application.relations.versionUnknown')}>
                  <Box
                    component="button"
                    type="button"
                    aria-label={t('workspace.application.relations.technologyServers.changeVersion', { name: row.name ?? '' })}
                    onClick={(event: React.MouseEvent<HTMLElement>) => {
                      event.stopPropagation();
                      setVersionEdit({ row, declaration, anchor: event.currentTarget });
                    }}
                    sx={{ all: 'unset', cursor: 'pointer' }}
                  >
                    <LinkVersion label={declaration.version_label} number={declaration.installed_version} />
                  </Box>
                </TextTooltip>
              </React.Fragment>
            ))}
            {said.length + beside.length > 0 && (
              <TextTooltip title={[...said, ...beside].join(', ')}>
                {said.length > 0 && `${declarations.length > 0 ? ', ' : ''}${said.join(', ')}`}
                {beside.length > 0 && <>{' '}<Box component="span" sx={{ ml: 0.25, fontSize: 12, color: 'kanap.text.tertiary' }}>{beside.join(', ')}</Box></>}
              </TextTooltip>
            )}
          </Box>
        );
      },
    },
    {
      key: 'link', header: t('workspace.application.relations.columns.link'), width: 120, hideOrder: 2,
      render: (row) => {
        const label = t(`workspace.application.relations.technologyLink.${technologyLink(row)}`);
        return <TextTooltip title={label}>{label}</TextTooltip>;
      },
    },
    {
      // Wraps at 140px, like a technology's servers, so every name stays readable.
      key: 'via', header: t('workspace.application.relations.columns.via'), width: 140, wrap: true, hideOrder: 1,
      render: (row) => (
        <ViaAssetNames
          assets={row.via.map((via) => ({ id: via.asset_id, name: serverLabel(via), reference: via.asset_reference ?? null }))}
          href={(asset) => `/it/assets/${asset.reference || asset.id}/operations`}
        />
      ),
    },
    {
      key: 'supportEnd', header: t('workspace.application.relations.columns.supportEnd'), width: 100,
      // The report's date and state: the end passed, or the next one to come, of the most pressing version.
      render: (row) => {
        if (!row.support_end) return dash;
        const standardEnd = row.standard_support_end ?? null;
        const extendedEnd = row.extended_support_end ?? null;
        const state = supportStateOf(standardEnd, extendedEnd);
        const ends = [
          standardEnd ? t('workspace.asset.technical.standardSupportEnds', { date: formatSupportDate(standardEnd, lang) }) : '',
          extendedEnd ? t('workspace.asset.technical.extendedSupportEnds', { date: formatSupportDate(extendedEnd, lang) }) : '',
        ].filter(Boolean).join(' / ');
        const stateLabel = state === 'ending_soon'
          ? t('workspace.application.relations.endsWithinMonths', { count: SUPPORT_HORIZON_MONTHS })
          : REPORT_STATE[state] ? t(`pages.endOfSupport.states.${REPORT_STATE[state]}`) : '';
        const title = [stateLabel, ends].filter(Boolean).join(' · ');
        return (
          <TextTooltip asChild title={title}>
            <Box
              component="span"
              data-state={state}
              sx={{ color: supportStateNeedsAttention(state) ? supportStateColor(state, theme) : 'inherit' }}
            >
              {formatSupportDate(row.support_end, lang)}
            </Box>
          </TextTooltip>
        );
      },
    },
  ];
  const searchLabel = t('workspace.application.relations.search.technologies');
  const failure = !!error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>;
  const serversChoice = flow?.step === 'servers' && (
    <TechnologyServersProposal
      anchorEl={flow.anchor}
      align={flow.mode === 'record' ? 'right' : 'left'}
      technology={flow.technology.label}
      version={flow.version}
      servers={servers}
      carrying={carryingOf(flow.technology.id)}
      mode={flow.mode}
      onConfirm={async (assetIds) => {
        const { technology, choice } = flow;
        setFlow(null);
        await link(technology.id, choice, assetIds);
      }}
      onClose={() => setFlow(null)}
    />
  );
  if (render) return <>{failure}{render({ recordOnServer })}{serversChoice}</>;

  return (
    <>
      {failure}
      <RelationsSection
        title={title}
        heading={(
          <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
            <Typography component="h2" sx={{ m: 0, fontSize: 14, fontWeight: 500, lineHeight: 1.4, color: 'kanap.text.primary' }}>{title}</Typography>
            <HelpTip label={title} help={t('workspace.application.relations.sections.technologiesHelp')} />
          </Box>
        )}
        count={data ? rows.length : undefined}
        onAdd={canEdit && data ? (anchor) => setFlow({ step: 'technology', anchor }) : undefined}
        adding={!!flow && !(flow.step === 'servers' && flow.mode === 'record')}
        addLabel={t('workspace.application.relations.add')}
      >
        {flow?.step === 'technology' && (
          <RelationAddPicker
            anchorEl={flow.anchor}
            searchKey={`application-technologies-${id}`}
            search={search}
            excludeIds={new Set(rows.filter((row) => row.declared).map((row) => row.id))}
            placeholder={searchLabel}
            ariaLabel={searchLabel}
            onPick={(technology) => setFlow({ step: 'version', anchor: flow.anchor, technology })}
            onClose={() => setFlow(null)}
          />
        )}
        {flow?.step === 'version' && (
          <TechnologyVersionPicker
            anchorEl={flow.anchor}
            versions={versions}
            onPick={(choice) => pickVersion(flow.technology, flow.anchor, choice)}
            onClose={() => setFlow(null)}
          />
        )}
        {serversChoice}
        {versionEdit && (
          <TechnologyVersionPicker
            anchorEl={versionEdit.anchor}
            align="right"
            versions={versions}
            current={versionEdit.declaration.technology_version_id}
            installed={versionEdit.declaration.installed_version}
            onNumber={(change) => { const { row, declaration } = versionEdit; setVersionEdit(null); void changeVersion(row, declaration, change); }}
            onPick={(choice) => { const { row, declaration } = versionEdit; setVersionEdit(null); void changeVersion(row, declaration, choice); }}
            onClose={() => setVersionEdit(null)}
          />
        )}
        {rows.length === 0 ? (
          <RelationsEmpty>{t('workspace.application.relations.empty.technologies')}</RelationsEmpty>
        ) : (
          <RelationsTable
            ariaLabel={title}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            rowHref={(row) => `/it/technologies/${row.reference ?? row.id}`}
            onRemove={canEdit ? (row) => { void unlink(row.id); } : undefined}
            removeLabel={(row) => t('workspace.application.relations.remove', { name: row.name ?? row.reference ?? '' })}
            canRemove={(row) => row.declared}
            action={canRecordOnServers && servers.length > 0 ? {
              width: 32,
              render: (row) => {
                const declarations = row.declarations ?? [];
                // A declaration no server of the application carries yet; one version, to record that one.
                if (!row.declared || row.hosted || declarations.length !== 1 || !offersServers(row.id, row.family)) return null;
                const declaration = declarations[0];
                const label = t('workspace.application.relations.technologyServers.actionNamed', { name: row.name ?? '' });
                return (
                  <Tooltip title={t('workspace.application.relations.technologyServers.action')} enterTouchDelay={0}>
                    <IconButton
                      size="small"
                      aria-label={label}
                      onClick={(event) => setFlow({
                        step: 'servers',
                        anchor: event.currentTarget,
                        technology: { id: row.id, label: row.name ?? row.reference ?? '' },
                        choice: { technology_version_id: declaration.technology_version_id, ...(declaration.installed_version ? { installed_version: declaration.installed_version } : {}) },
                        version: declaration.version_label,
                        mode: 'record',
                      })}
                      sx={{ p: '2px', color: 'kanap.text.tertiary' }}
                    >
                      <DnsOutlinedIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Tooltip>
                );
              },
            } : undefined}
          />
        )}
      </RelationsSection>
    </>
  );
}
