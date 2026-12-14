import React from 'react';
import { useMutation } from '@tanstack/react-query';
import LinkIcon from '@mui/icons-material/Link';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Button, CircularProgress, Stack, ToggleButton, ToggleButtonGroup } from '@mui/material';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { useTranslation } from 'react-i18next';
import KanapDialog from '../../../../components/design/KanapDialog';
import { WorkingLabel } from '../../../../components/design/WorkingLabel';
import { useLocale } from '../../../../i18n/useLocale';
import { formatDay, toDay } from './geometry';
import { useAuth } from '../../../../auth/AuthContext';
import PanelResizeHandle, { usePropertiesPanelWidth } from '../../../../components/workspace/PanelResizeHandle';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import ReportExportButton from '../../../../components/reports/ReportExportButton';
import RoadmapComparison from './RoadmapComparison';
import RequestSimulation from './RequestSimulation';
import RoadmapBoard from './RoadmapBoard';
import RoadmapPanel from './RoadmapPanel';
import RoadmapVersions from './RoadmapVersions';
import { RoadmapFacts, RoadmapSettings } from './RoadmapSummary';
import { arrivalOf, personLoad, type ArrivalMiss } from './panels';
import type { Exploration, RoadmapProject, RoadmapScale, RoadmapSelection } from './types';
import { moveProject, useExploration } from './useExploration';
import { useRoadmapScope } from './useRoadmap';

/** What the board keeps beside the panel: its frozen column (434), about eight weeks and its margins. */
const BOARD_MIN_WIDTH = 700;
const E = 'planning.board.explore';

/**
 * The roadmap view of the planning page: the roadmap on opening, read in the browser's time zone,
 * its four facts, its settings and the exploration on the same board; beside them, the
 * properties panel of the record pages (a column of the page, resizable) while something is selected.
 * `?project=PRJ-12` or `?contributor=MEM-4` selects that row on arrival and opens its panel.
 */
export default function RoadmapView() {
  // A proposal belongs to the reader and the permissions with which it was computed.
  const scope = useRoadmapScope();
  return <RoadmapContent key={scope} />;
}

function RoadmapContent() {
  const { t } = useTranslation(['portfolio', 'errors']);
  const { hasLevel, subscription } = useAuth();
  const [versionsOpen, setVersionsOpen] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);
  const [scale, setScale] = React.useState<RoadmapScale>('week');
  const [selection, setSelection] = React.useState<RoadmapSelection>(null);
  const [miss, setMiss] = React.useState<ArrivalMiss | null>(null);
  /** A selection made by the address, still to bring into view and to give the focus to. */
  const [arrival, setArrival] = React.useState(false);
  /** A selection made outside the board (the address, a critical resource): its row still to bring into view. */
  const [reveal, setReveal] = React.useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const askedProject = searchParams.get('project');
  const askedContributor = searchParams.get('contributor');

  const { exportBody, opening, shown, requested, pending, failed, calculate, validation, conflict, restart, outdated, error, retry, back, tz } = useExploration();
  const data = shown?.roadmap ?? opening.data;
  const input = shown?.input;
  const { hash, pathname, search } = useLocation();
  const navigate = useNavigate();
  const locale = useLocale();
  const consumed = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!hash.startsWith('#simulation=')) { consumed.current = null; return; }
    if (consumed.current === hash || !opening.data) return;
    consumed.current = hash;
    setConfirm(false);
    setSelection(null);
    navigate({ pathname, search, hash: '' }, { replace: true });
    calculate(undefined, hash.slice('#simulation='.length));
  }, [hash, pathname, search, navigate, opening.data, calculate]);
  const copy = useMutation({
    mutationFn: (token: string) => navigator.clipboard.writeText(
      window.location.origin + '/portfolio/planning?view=board#simulation=' + token),
  });
  const canSimulate = hasLevel('portfolio_requests', 'reader');
  const askedRequest = searchParams.get('request');
  const [requestUnavailable, setRequestUnavailable] = React.useState(false);
  const compareButton = React.useRef<HTMLButtonElement>(null);

  // The address is read once per reference asked, on the first answer: a refetch does not
  // reopen a panel the person closed.
  const handled = React.useRef<string | null>(null);
  React.useEffect(() => {
    const asked = `${askedProject ?? ''}|${askedContributor ?? ''}`;
    if (!data || handled.current === asked) return;
    handled.current = asked;
    const arrival = arrivalOf(data, { project: askedProject, contributor: askedContributor });
    if (!arrival) return;
    if ('selection' in arrival) {
      setSelection(arrival.selection);
      setArrival(true);
      setReveal(true);
      setMiss(null);
    } else setMiss(arrival.miss);
  }, [data, askedProject, askedContributor]);

  const select = React.useCallback((next: RoadmapSelection) => {
    setSelection(next);
    setArrival(false);
    setReveal(false);
    setMiss(null);
  }, []);
  const close = React.useCallback(() => {
    const key = selection?.kind === 'project' ? selection.key : selection?.kind === 'person' ? `p:${selection.key}` : null;
    select(null);
    // The address no longer asks for what was closed.
    if (searchParams.has('project') || searchParams.has('contributor')) {
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.delete('project');
        next.delete('contributor');
        return next;
      }, { replace: true });
    }
    // The focus goes back to what opened the panel: its row, the "to complete" fact, or else the
    // row of the board that takes the Tab.
    const target = key ? document.querySelector<HTMLElement>(`[data-row="${key}"]`)
      : selection?.kind === 'compare' ? compareButton.current
        : selection?.kind === 'missing' ? document.querySelector<HTMLElement>('[data-fact="open"]') : null;
    (target ?? document.querySelector<HTMLElement>('.rb-row[tabindex="0"]'))?.focus({ preventScroll: true });
  }, [selection, select, searchParams, setSearchParams]);

  const dismissRequest = () => {
    if (!askedRequest) return;
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete('request');
      return next;
    }, { replace: true });
  };

  // Select a newly scheduled request, including after completing an estimate.
  const scheduledRequest = data?.projects.find((p) => p.key === data.simulatedRequest?.ref)?.key;
  React.useEffect(() => {
    if (scheduledRequest) {
      select({ kind: 'project', key: scheduledRequest });
      setReveal(true);
    }
  }, [scheduledRequest, select]);

  // A selection the answer no longer holds (after a reload) closes its panel.
  const vanished = !!data && !!selection && (
    (selection.kind === 'compare' && !shown)
    || (selection.kind === 'project' && !data.projects.some((p) => p.key === selection.key))
    || (selection.kind === 'person' && !personLoad(data, selection.key)));
  React.useEffect(() => {
    if (vanished) select(null);
  }, [vanished, select]);

  // The properties panel of the record pages: its width kept in the browser, bounded by the row.
  const rowRef = React.useRef<HTMLDivElement>(null);
  const panelOpen = !!data && !!selection && !vanished;
  const panelWidth = usePropertiesPanelWidth('kanap.planning.drawerWidth', () => rowRef.current, panelOpen);
  // The board keeps its frozen column and a few weeks beside the panel: a narrower bound than a
  // record page's, measured on the same row.
  const [rowWidth, setRowWidth] = React.useState<number | null>(null);
  React.useLayoutEffect(() => {
    const row = rowRef.current;
    if (!panelOpen || !row) return undefined;
    const measure = () => setRowWidth(row.getBoundingClientRect().width || null);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(row);
    return () => observer?.disconnect();
  }, [panelOpen]);
  // A comparison needs three date columns beside the row label. Keep the saved width for other panels.
  const panelMin = selection?.kind === 'compare' ? Math.min(340, panelWidth.max) : panelWidth.min;
  const panelMax = rowWidth ? Math.min(panelWidth.max, Math.max(panelMin, rowWidth - BOARD_MIN_WIDTH)) : panelWidth.max;
  const panelShown = Math.max(panelMin, Math.min(panelWidth.width, panelMax));

  // The page's own column: the content scrolls on its own, the panel beside it keeps its height.
  const frame = (content: React.ReactNode, panel: React.ReactNode = null) => (
    <Box
      ref={rowRef}
      sx={{ flex: 1, minHeight: 380, display: 'flex', minWidth: 0 }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && selection) close();
      }}
    >
      <Box sx={{ flex: 1, minWidth: 0, overflow: 'auto', px: 3, pb: 2, pr: panel ? '29px' : 3 }}>{content}</Box>
      {panel}
    </Box>
  );

  if (opening.isLoading && !shown) return frame(<CircularProgress size={20} />);
  if ((!shown && opening.error) || !data) {
    return frame(
      <Box role="alert" sx={(theme) => ({ fontSize: 13, color: theme.palette.kanap.text.secondary })}>
        {getApiErrorMessage(opening.error, t, t('planning.board.loadFailed'))}
      </Box>,
    );
  }
  const canValidate = hasLevel('portfolio_planning', 'admin') && hasLevel('portfolio_projects', 'member')
    && subscription?.access_allowed !== false && data.projects.every((p) => p.id);
  const trial = input?.trialDeadline;
  const trialProject = trial && data.projects.find((p) => p.id === trial.projectId);
  const blocked = !!trial || !!data.simulatedRequest || pending || failed || conflict || !!input?.removed.length || validation.isPending;
  const change = (next: Exploration) => {
    setRequestUnavailable(false);
    if (selection?.kind === 'compare') select(null);
    calculate(next);
  };
  const simulate = (request: Exploration['request']) => {
    const current = input ?? { settings: data.settings, slots: [], removed: [] };
    const keep = (id: string) => request?.ref === current.request?.ref || id !== current.request?.ref;
    change({ ...current, request, slots: current.slots.filter(keep), rank: current.rank?.filter(keep) });
  };
  const remove = input && !pending && !restart ? ({ id, name, ref }: RoadmapProject) => {
    if (id && id === input.request?.ref) simulate(undefined);
    else if (id) change({ ...input, trialDeadline: trial?.projectId === id ? undefined : trial, removed: [...input.removed, { id, name, ref }] });
  } : undefined;
  const canOpenContributors = data.readsPersons && hasLevel('portfolio_settings', 'reader');
  const missText = miss && (miss.kind === 'contributor' ? t('planning.board.arrival.contributor')
    : miss.code === 'unknown' ? t('planning.board.arrival.project')
      : t('planning.board.arrival.projectBecause', { reason: t(`planning.board.arrival.reasons.${miss.code}`) }));

  const panel = panelOpen && selection ? (
    <>
      {/* The tab and the resize handle of the record pages, on the panel's left edge. */}
      <Box sx={{ width: 0, position: 'relative', alignSelf: 'stretch' }}>
        <Box
          component="button"
          type="button"
          onClick={close}
          aria-label={t('workspace.closeProperties')}
          aria-expanded
          sx={(theme) => ({
            position: 'absolute', top: 0, right: 0, width: 26, height: 120, zIndex: 2, p: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
            bgcolor: theme.palette.kanap.tab.bgActive,
            border: `1px solid ${theme.palette.kanap.tab.borderActive}`, borderRight: 'none', borderRadius: '8px 0 0 8px',
          })}
        >
          <Box
            component="span"
            sx={(theme) => ({
              writingMode: 'vertical-rl', transform: 'rotate(180deg)', display: 'flex', alignItems: 'center', gap: '8px',
              fontSize: '11px', fontWeight: 500, color: theme.palette.kanap.tab.fgActive, pointerEvents: 'none',
            })}
          >
            <ChevronRightIcon sx={{ fontSize: 14 }} />
            <span>{t('workspace.sidebarTitle')}</span>
          </Box>
        </Box>
        <PanelResizeHandle
          ariaLabel={t('workspace.resizeProperties')}
          width={panelShown}
          min={panelMin}
          max={panelMax}
          onResize={(next) => panelWidth.setWidth(Math.min(next, panelMax))}
          onReset={panelWidth.reset}
          sx={{ left: 'auto', right: -3 }}
        />
      </Box>
      <Box
        data-testid="roadmap-panel-column"
        // Inline: a drag gives a new width on each frame.
        style={{ width: panelShown }}
        sx={(theme) => ({
          flexShrink: 0, alignSelf: 'stretch', overflow: 'hidden', pt: '10px',
          borderLeft: `1px solid ${theme.palette.kanap.border.default}`, bgcolor: theme.palette.kanap.bg.drawer,
        })}
      >
        <RoadmapPanel
          // A new instance per selection: its scroll starts at the top.
          key={`${selection.kind}:${selection.key}`}
          roadmap={data}
          selection={selection}
          onClose={close}
          onRemove={remove}
          trialDeadline={trial}
          onTrial={input && !pending && !restart && !validation.isPending ? (projectId, date) =>
            change({ ...input, trialDeadline: date ? { projectId, date } : undefined }) : undefined}
          comparison={input && <RoadmapComparison roadmap={data} input={input} tz={tz} onLostAccess={back} onOutdated={(reference) => { select(null); outdated(reference); }} />}
          focusOnOpen={arrival}
          canOpenContributors={canOpenContributors}
          canCreateContributors={data.readsPersons && hasLevel('portfolio_settings', 'member')}
        />
      </Box>
    </>
  ) : null;

  return frame(
    <>
      <Stack direction="row" alignItems="center" flexWrap="wrap" useFlexGap gap={1} sx={{ mb: 1.5 }}>
        {canSimulate && <RequestSimulation roadmap={data} change={simulate} current={input?.request}
          asked={askedRequest} dismiss={dismissRequest} onLostAccess={() => { setRequestUnavailable(true); back(); }}
          disabled={pending || validation.isPending || !!restart} />}
        {input ? (
          <>
            <Box role="status" sx={{ fontSize: 13, color: 'text.secondary' }}>
              {t(E + '.state')}
              {pending && <CircularProgress size={12} sx={{ ml: 1 }} aria-label={t('common:status.loading')} />}
            </Box>
            <Button variant="action" sx={{ ml: 'auto' }} disabled={validation.isPending} onClick={() => {
              select(null);
              back();
            }}>{t(E + '.back')}</Button>
            <Button variant="action" startIcon={<LinkIcon />}
              disabled={!data.resumeToken || pending || failed || conflict || copy.isPending || !!input.removed.length}
              onClick={() => data.resumeToken && copy.mutate(data.resumeToken)}>
              {t(E + '.personalLink')}
            </Button>
            {data.resumeToken && !pending && !failed && !conflict && copy.variables === data.resumeToken && (copy.isSuccess || copy.isError) && (
              <Box role="status" sx={{ fontSize: 13 }}>{t(E + (copy.isSuccess ? '.copied' : '.copyFailed'))}</Box>
            )}
            {canValidate && !trial && !data.simulatedRequest && (
              <Button variant="action-primary" disabled={blocked} onClick={() => setConfirm(true)}>
                {t(E + '.validate')}
              </Button>
            )}
          </>
        ) : (
          <Stack direction="row" gap={1} sx={{ ml: 'auto' }}>
            {data.version && (
              <Button variant="action" disabled={pending} onClick={() => setVersionsOpen(true)}>{t('planning.board.versions.title')}</Button>
            )}
            {versionsOpen && <RoadmapVersions close={() => setVersionsOpen(false)} simulate={(next) => {
              select(null);
              calculate(next);
            }} />}
            <Button variant="action-primary" disabled={pending} aria-busy={pending} onClick={() => calculate()}>
              <WorkingLabel working={pending}>{t(E + '.propose')}</WorkingLabel>
            </Button>
          </Stack>
        )}
      </Stack>
      {trial && input && (
        <Stack direction="row" alignItems="center" gap={1} sx={{ mb: 1, fontSize: 13 }}>
          {t(E + '.trialActive', { project: trialProject?.ref ?? '', date: formatDay(toDay(trial.date), locale) })}
          <Button variant="action" disabled={pending || !!restart}
            onClick={() => change({ ...input, trialDeadline: undefined })}>{t(E + '.clearTrial')}</Button>
        </Stack>
      )}
      {requestUnavailable && <Box role="alert" sx={{ mb: 1, fontSize: 13, color: 'kanap.danger' }}>
        {t('errors:roadmap_request_unavailable')}
      </Box>}
      {(error || (restart && !pending)) && (
        <Stack role="alert" direction="row" alignItems="center" gap={1} sx={{ mb: 1, fontSize: 13, color: 'kanap.danger' }}>
          {restart && !failed
            ? t(restart === 'comparison' ? E + '.outdated' : 'errors:roadmap_version_moved')
            : getApiErrorMessage(error, t, t(failed ? E + '.failed' : 'common:messages.saveFailed'))}
          {input && (failed || conflict) && (
            <Button variant="action" onClick={retry}>{t(failed ? 'common:buttons.retry' : E + '.again')}</Button>
          )}
        </Stack>
      )}
      <RoadmapFacts
        roadmap={data}
        toCompleteOpen={selection?.kind === 'missing'}
        onPerson={(personId) => {
          select({ kind: 'person', key: personId });
          setReveal(true);
        }}
        onToComplete={() => (selection?.kind === 'missing' ? close() : select({ kind: 'missing', key: 'missing' }))}
      />
      <RoadmapSettings
        roadmap={data}
        settings={input && requested?.settings}
        onChange={input && requested && !restart ? (settings) => change({ ...requested, settings }) : undefined}
      >
        {input && (
          <Button variant="action" ref={compareButton} aria-expanded={selection?.kind === 'compare'} disabled={pending || failed || conflict}
            onClick={() => selection?.kind === 'compare' ? close() : select({ kind: 'compare', key: 'compare' })}>
            {t(E + '.compare')}
          </Button>
        )}
        {data.readsPersons && hasLevel('portfolio_reports', 'reader') && (
          <ReportExportButton
            label={t('planning.workload.export')}
            url="/portfolio/reports/roadmap/occupation/export"
            params={{ tz }}
            body={exportBody}
            tables={[
              { key: 'contributors', label: t('planning.workload.contributors') },
              { key: 'teams', label: t('planning.workload.teams') },
            ]}
            fileBase="roadmap-occupation"
            disabled={pending || failed || conflict || validation.isPending}
          />
        )}
        <ToggleButtonGroup
          size="small"
          exclusive
          value={scale}
          aria-label={t('planning.board.scale.label')}
          onChange={(_, value: RoadmapScale | null) => {
            if (value) setScale(value);
          }}
        >
          <ToggleButton value="week">{t('planning.board.scale.week')}</ToggleButton>
          <ToggleButton value="month">{t('planning.board.scale.month')}</ToggleButton>
        </ToggleButtonGroup>
      </RoadmapSettings>
      {missText && (
        <Box role="status" sx={(theme) => ({ mb: 1, fontSize: 13, color: theme.palette.kanap.text.secondary })}>{missText}</Box>
      )}
      {input && input.removed.length > 0 && (
        <Stack direction="row" alignItems="center" useFlexGap gap={1} flexWrap="wrap" sx={{ mb: 1, fontSize: 13 }}>
          {t(canValidate ? E + '.blocked' : E + '.removed')}
          {input.removed.map((p) => (
            <Button variant="action" key={p.id} disabled={pending || !!restart}
              onClick={() => change({ ...input, removed: input.removed.filter((r) => r.id !== p.id) })}>
              {t(E + '.restore', { name: [p.ref, p.name].filter(Boolean).join(' ') })}
            </Button>
          ))}
        </Stack>
      )}
      {shown && canValidate && (
        <KanapDialog
          title={t(E + '.confirm')}
          open={confirm}
          onClose={() => { if (!validation.isPending) setConfirm(false); }}
          saveLabel={t(E + '.validate')}
          saveDisabled={blocked}
          saveLoading={validation.isPending}
          onSave={() => {
            if (blocked) return;
            validation.mutate(shown, { onSettled: () => setConfirm(false) });
          }}
        >
          {t(E + '.write')}
          {data.projects.some((p) => p.start && !p.end) && ' ' + t(E + '.clearEnd')}
        </KanapDialog>
      )}
      <RoadmapBoard
        roadmap={data}
        scale={scale}
        selection={selection}
        onSelect={select}
        onMove={input && !pending && !restart ? (from, to) => change(moveProject(data, input, from, to)) : undefined}
        onRemove={remove}
        reveal={reveal}
        onRevealed={() => setReveal(false)}
      />
    </>,
    panel,
  );
}
