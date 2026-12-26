import React from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Select, TextField, Typography } from '@mui/material';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import {
  inventoryApi,
  type InventoryListParams,
  type InventoryNewAsset,
  type InventoryServer,
  type InventorySkipped,
  type InventorySoftware,
  type InventoryState,
} from '../../api/endpoints/inventory';
import { useAuth } from '../../auth/AuthContext';
import CsvImportDialog from '../../components/csv/CsvImportDialog';
import { WorkingLabel } from '../../components/design';
import { useNotify } from '../../components/notify/NotifyProvider';
import PageHeader from '../../components/PageHeader';
import InfoHint from '../../components/workspace/InfoHint';
import { useFeatures } from '../../config/FeaturesContext';
import { MONO_FONT_FAMILY } from '../../config/ThemeContext';
import useDebouncedValue from '../../hooks/useDebouncedValue';
import useItOpsEnumOptions from '../../hooks/useItOpsEnumOptions';
import { useLocale } from '../../i18n/useLocale';
import { formatShortDateTime } from '../../lib/dateFormat';
import { drawerMenuItemSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import ForbiddenPage from '../ForbiddenPage';
import WorkspaceTabs from '../portfolio/workspace/WorkspaceTabs';
import ApplyDialog from './inventory/ApplyDialog';
import DetailDialog, { type DetailOf } from './inventory/DetailDialog';
import DifferencesList from './inventory/DifferencesList';
import { createsOnAccept, serverRow, softwareRow, type RowWords } from './inventory/inventoryRows';
import { K, sourceName, targetName, targetRef } from './inventory/inventoryText';
import NewServersDialog, { ENVIRONMENTS } from './inventory/NewServersDialog';
import ReportsDialog from './inventory/ReportsDialog';
import ReviewTable, { type ReviewAction, type ReviewColumn, type ReviewSection, type ReviewSort } from './inventory/ReviewTable';
import ServerPicker from './inventory/ServerPicker';
import SetAsideGroups from './inventory/SetAsideGroups';
import SoftwarePicker from './inventory/SoftwarePicker';
import { INVENTORY_KEY, rowKeyOf, useInventoryDecisions, type DecisionStep } from './inventory/useInventoryDecisions';
import { useReviewKeys } from './inventory/useReviewKeys';
import { useSteadyRows } from './inventory/useSteadyRows';

const LIMIT = 50;
const KAD_POLL_MS = 3000;
const LIST_KEY = [...INVENTORY_KEY, 'list'] as const;

type Tab = 'to_decide' | 'ready' | 'set_aside' | 'differences';
const TABS: readonly Tab[] = ['to_decide', 'ready', 'set_aside', 'differences'];
type Item = { kind: 'software'; row: InventorySoftware } | { kind: 'servers'; row: InventoryServer };
type Asking =
  | { ask: 'software'; rows: InventorySoftware[] }
  | { ask: 'server'; row: InventoryServer }
  /** The servers to create, and the rest of the group accepted with them. */
  | { ask: 'create'; rows: InventoryServer[]; steps: DecisionStep[]; notSent: InventorySkipped[] };

const softwareOf = (items: readonly Item[]) => items.flatMap((item) => (item.kind === 'software' ? [item.row] : []));
const serversOf = (items: readonly Item[]) => items.flatMap((item) => (item.kind === 'servers' ? [item.row] : []));

function Empty({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <Box sx={{ py: 5, px: 2, textAlign: 'center', border: '1px solid', borderColor: 'kanap.border.default', borderRadius: '8px', bgcolor: 'kanap.bg.primary' }}>
      <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{children}</Typography>
      {action && <Box sx={{ mt: 1.5 }}>{action}</Box>}
    </Box>
  );
}

function KeysLegend() {
  const { t } = useTranslation('it');
  const key = (name: string) => (
    <Box component="kbd" sx={{ px: 0.5, border: '1px solid', borderColor: 'kanap.border.strong', borderRadius: '4px', fontFamily: MONO_FONT_FAMILY, fontSize: 11 }}>{name}</Box>
  );
  return (
    <Box aria-label={t(`${K}keys.label`)} role="note" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.25, fontSize: 12, color: 'kanap.text.tertiary' }}>
      <span>{key('↑')} {key('↓')} {t(`${K}keys.move`)}</span>
      <span>{key('A')} {t(`${K}keys.accept`)}</span>
      <span>{key('C')} {t(`${K}keys.choose`)}</span>
      <span>{key('E')} {t(`${K}keys.setAside`)}</span>
      <span>{key('Z')} {t(`${K}keys.undo`)}</span>
    </Box>
  );
}

/**
 * Inventory import: what the sources saw on the servers, in three lists, whatever the source. The
 * decisions are kept as they are taken; the records change on Apply only.
 */
export default function InventoryPage() {
  const { hasLevel } = useAuth();
  // The IT menu opens to a reader of the infrastructure; an import is its administrator's.
  return hasLevel('infrastructure', 'admin') ? <InventoryReview /> : <ForbiddenPage />;
}

function InventoryReview() {
  const { t } = useTranslation(['it', 'errors', 'common']);
  const locale = useLocale();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const { config } = useFeatures();
  const { labelFor } = useItOpsEnumOptions();
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  // ---------- What the person looks at ----------
  const countsCves = config.features.cveNames;
  const [typed, setTyped] = React.useState('');
  const q = useDebouncedValue(typed.trim(), 250);
  const [source, setSource] = React.useState('');
  const [sort, setSort] = React.useState<{ by: ReviewSort; direction: 'asc' | 'desc' }>({ by: countsCves ? 'vulnerabilities' : 'servers', direction: 'desc' });
  const [kadOnly, setKadOnly] = React.useState(false);
  const [reason, setReason] = React.useState<string | null>(null);
  const [turned, setTurned] = React.useState({ q: '', software: 1, servers: 1 });
  // Another search starts at its first page, from its first request.
  const pages = React.useMemo(() => (turned.q === q ? turned : { q, software: 1, servers: 1 }), [q, turned]);
  const turn = React.useCallback((to: { software?: number; servers?: number }) => setTurned({ ...pages, ...to }), [pages]);
  const [current, setCurrent] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState<ReadonlyMap<string, Item>>(new Map());
  const [asking, setAsking] = React.useState<Asking | null>(null);
  const [detail, setDetail] = React.useState<DetailOf | null>(null);
  const [dialog, setDialog] = React.useState<'apply' | 'reports' | 'file' | null>(null);
  const [complete, setComplete] = React.useState(false);
  const [newServer, setNewServer] = React.useState<InventoryNewAsset | null>(null);
  const [startingKad, setStartingKad] = React.useState(false);

  const focusNext = React.useRef(false);
  const goTo = React.useCallback((key: string | null) => { focusNext.current = key !== null; setCurrent(key); }, []);
  const { leaving, mine, refusal, setRefusal, decide, undo, forget, refresh } = useInventoryDecisions({ onRestored: goTo });

  // ---------- What the server says ----------
  const summaryQuery = useQuery({
    queryKey: [...INVENTORY_KEY, 'summary'],
    queryFn: inventoryApi.summary,
    refetchInterval: (query) => (query.state.data?.kad?.state === 'running' ? KAD_POLL_MS : false),
  });
  const summary = summaryQuery.data;
  const differencesQuery = useQuery({
    queryKey: [...INVENTORY_KEY, 'differences', 'count'],
    queryFn: () => inventoryApi.differences({ page: 1, limit: 1 }),
  });
  const differences = differencesQuery.data?.total ?? 0;
  const asked = searchParams.get('list') as Tab | null;
  const tab: Tab = asked && TABS.includes(asked) && (asked !== 'differences' || differences > 0) ? asked : 'to_decide';

  const kad = summary?.kad;
  const kadRuns = kad?.state === 'running';
  // Once he has run here, what he settled keeps its place until the list changes.
  const kadSeen = React.useRef(false);
  if (kadRuns) kadSeen.current = true;

  const inGroups = tab === 'set_aside';
  const common: InventoryListParams = {
    state: tab as InventoryState,
    limit: LIMIT,
    ...(q ? { q } : {}),
    ...(source ? { source } : {}),
    ...(tab === 'ready' && kadOnly ? { decided_by: 'kad' as const } : {}),
    ...(inGroups && reason ? { reason } : {}),
  };
  const listed = tab !== 'differences' && !!summary && (!inGroups || reason !== null);
  const softwareParams: InventoryListParams = { ...common, sort: sort.by, direction: sort.direction, page: pages.software };
  const serverParams: InventoryListParams = { ...common, sort: 'name', direction: sort.by === 'name' ? sort.direction : 'asc', page: pages.servers };
  const holds = (kind: 'software' | 'servers') => !inGroups || !reason || (summary?.set_aside_reasons?.[kind]?.[reason] ?? 0) > 0;
  // A page keeps the former one on screen while it loads, within the same list only.
  const view = [tab, reason, kadOnly].join('|');
  const softwareQuery = useQuery({
    queryKey: [...LIST_KEY, 'software', view, softwareParams],
    queryFn: () => inventoryApi.listSoftware(softwareParams),
    enabled: listed && holds('software'),
    placeholderData: (previous, query) => (query?.queryKey[3] === view ? keepPreviousData(previous) : undefined),
  });
  const serversQuery = useQuery({
    queryKey: [...LIST_KEY, 'servers', view, serverParams],
    queryFn: () => inventoryApi.listServers(serverParams),
    enabled: listed && holds('servers'),
    placeholderData: (previous, query) => (query?.queryKey[3] === view ? keepPreviousData(previous) : undefined),
  });

  // What Kad settles shows as he goes. A page further on waits for the end: its rows would slide.
  const progress = summary && JSON.stringify([kad?.state, kad?.remaining, summary.software, summary.servers]);
  const lastProgress = React.useRef(progress);
  React.useEffect(() => {
    const changed = lastProgress.current !== undefined && lastProgress.current !== progress;
    lastProgress.current = progress;
    if (!changed || !kadSeen.current) return;
    void queryClient.invalidateQueries({
      queryKey: LIST_KEY,
      predicate: (query) => !kadRuns || (query.queryKey[4] as InventoryListParams).page === 1,
    });
  }, [kadRuns, progress, queryClient]);

  // ---------- The rows ----------
  const hold = tab === 'to_decide' && kadSeen.current;
  const software = useSteadyRows(softwareQuery.data?.items, {
    hold: hold && pages.software === 1, view: JSON.stringify([view, softwareParams]), mine, full: softwareQuery.data?.items.length === LIMIT,
  });
  const servers = useSteadyRows(serversQuery.data?.items, {
    hold: hold && pages.servers === 1, view: JSON.stringify([view, serverParams]), mine, full: serversQuery.data?.items.length === LIMIT,
  });
  const environmentLabel = React.useCallback((code: string) => {
    const known = ENVIRONMENTS.find(({ value }) => value === code);
    return known ? t(known.labelKey) : code;
  }, [t]);
  const kadAnswers = kad?.state === 'idle' || kadRuns;
  const words = React.useMemo<RowWords>(() => ({
    t, locale, kad: kadAnswers, kindLabel: (code) => labelFor('serverKind', code), environmentLabel,
  }), [environmentLabel, kadAnswers, labelFor, locale, t]);

  const { items, serverRows, softwareRows } = React.useMemo(() => {
    const found = new Map<string, Item>();
    const shownServers = servers.flatMap(({ row, settled }) => {
      const key = rowKeyOf('servers', row.id);
      if (leaving.has(key)) return [];
      if (!settled) found.set(key, { kind: 'servers', row });
      return [serverRow(row, key, words, settled)];
    });
    const shownSoftware = software.flatMap(({ row, settled }) => {
      const key = rowKeyOf('software', row.id);
      if (leaving.has(key)) return [];
      if (!settled) found.set(key, { kind: 'software', row });
      return [softwareRow(row, key, words, settled)];
    });
    return { items: found, serverRows: shownServers, softwareRows: shownSoftware };
  }, [leaving, servers, software, words]);
  const order = React.useMemo(() => Array.from(items.keys()), [items]);

  // The place of the row in hand: the one that takes it when it leaves.
  const place = React.useRef(0);
  React.useEffect(() => {
    if (current === null) return;
    const at = order.indexOf(current);
    if (at >= 0) place.current = at;
    else if (order.length > 0 && !softwareQuery.isFetching && !serversQuery.isFetching) setCurrent(order[Math.min(place.current, order.length - 1)]);
  }, [current, order, serversQuery.isFetching, softwareQuery.isFetching]);

  React.useEffect(() => {
    if (!focusNext.current || current === null) return;
    const row = rootRef.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(current)}"]`);
    if (!row) return;
    focusNext.current = false;
    row.focus({ preventScroll: true });
    row.scrollIntoView?.({ block: 'nearest' });
  }, [current, order]);

  // A last page emptied by the decisions gives way to the one before it.
  const lastPage = (total: number | undefined) => Math.max(1, Math.ceil((total ?? 0) / LIMIT));
  const lastSoftware = lastPage(softwareQuery.data?.total);
  const lastServers = lastPage(serversQuery.data?.total);
  React.useEffect(() => {
    const software = softwareQuery.data && !softwareQuery.isPlaceholderData ? Math.min(pages.software, lastSoftware) : pages.software;
    const servers = serversQuery.data && !serversQuery.isPlaceholderData ? Math.min(pages.servers, lastServers) : pages.servers;
    if (software !== pages.software || servers !== pages.servers) turn({ software, servers });
  }, [lastServers, lastSoftware, pages, serversQuery.data, serversQuery.isPlaceholderData, softwareQuery.data, softwareQuery.isPlaceholderData, turn]);

  const firstPages = () => {
    turn({ software: 1, servers: 1 });
    setCurrent(null);
  };
  React.useEffect(() => { setCurrent(null); }, [q]);

  const openTab = (next: string) => {
    setSearchParams(next === 'to_decide' ? {} : { list: next }, { replace: true });
    setTyped('');
    setReason(null);
    setSelected(new Map());
    setRefusal(null);
    firstPages();
  };

  // ---------- The gestures ----------
  const send = (steps: DecisionStep[], message: (changed: number) => string, notSent: InventorySkipped[] = []) => {
    const keys = new Set(steps.flatMap((step) => step.rows.map((row) => rowKeyOf(step.kind, row.id))));
    if (current && keys.has(current)) {
      const at = order.indexOf(current);
      goTo(order.slice(at + 1).find((key) => !keys.has(key)) ?? order.slice(0, at).reverse().find((key) => !keys.has(key)) ?? null);
    }
    setSelected((before) => new Map(Array.from(before).filter(([key]) => !keys.has(key))));
    void decide(steps, message, notSent);
  };
  /** "Grafana: accepted", or "3 accepted". */
  const said = (key: string, chosen: readonly Item[], values: Record<string, string> = {}) => (changed: number) => (
    chosen.length === 1 ? t(`${K}done.${key}`, { name: chosen[0].row.name, ...values }) : t(`${K}done.${key}`, { count: changed, ...values })
  );

  const accept = (chosen: Item[]) => {
    const rows = softwareOf(chosen);
    const known = rows.filter((row) => row.candidates.length > 0);
    const notSent = rows.filter((row) => row.candidates.length === 0)
      .map((row) => ({ id: row.id, reason: row.candidates_withheld > 0 ? 'withheld' : 'no_candidate' }));
    const machines = serversOf(chosen);
    const created = machines.filter(createsOnAccept);
    const steps: DecisionStep[] = [
      { kind: 'servers', rows: machines.filter((row) => !createsOnAccept(row)), decision: { action: 'accept' } },
      { kind: 'software', rows: known, decision: { action: 'accept' } },
    ];
    if (created.length > 0) setAsking({ ask: 'create', rows: created, steps, notSent });
    else send(steps, said('accepted', chosen), notSent);
  };
  const setAside = (chosen: Item[]) => send([
    { kind: 'servers', rows: serversOf(chosen), decision: { action: 'set_aside' } },
    { kind: 'software', rows: softwareOf(chosen), decision: { action: 'set_aside' } },
  ], said('setAside', chosen));
  const choose = (chosen: Item[]) => {
    const machines = serversOf(chosen);
    if (machines.length === 0) setAsking({ ask: 'software', rows: softwareOf(chosen) });
    else if (chosen.length === 1) setAsking({ ask: 'server', row: machines[0] });
  };
  /** A person's or Kad's decision is undone. What a rule set aside comes back by saying what it is. */
  const takeBack = (chosen: Item[]) => {
    const decided = chosen.filter(({ row }) => row.decided_by !== 'rule');
    const byRule = chosen.filter(({ row }) => row.decided_by === 'rule');
    if (decided.length === 0 && (byRule.length === 1 || byRule.every(({ kind }) => kind === 'software'))) {
      choose(byRule);
      return;
    }
    send([
      { kind: 'servers', rows: serversOf(decided), decision: 'undo' },
      { kind: 'software', rows: softwareOf(decided), decision: 'undo' },
    ], said('takenBack', decided), byRule.map(({ row }) => ({ id: row.id, reason: 'set_aside_by_rule' })));
  };
  const act = (action: ReviewAction, chosen: Item[]) => {
    if (chosen.length === 0) return;
    if (action === 'accept') accept(chosen);
    else if (action === 'choose') choose(chosen);
    else if (action === 'set_aside') setAside(chosen);
    else takeBack(chosen);
  };
  // The rows are memoized: one handler for all of them, whatever the render.
  const latestAct = React.useRef(act);
  latestAct.current = act;
  const latestItems = React.useRef(items);
  latestItems.current = items;
  const onRowAction = React.useCallback((action: ReviewAction, key: string) => {
    const item = latestItems.current.get(key);
    if (!item) return;
    setCurrent(key);
    latestAct.current(action, [item]);
  }, []);
  const onSelect = React.useCallback((key: string, chosen: boolean) => {
    const item = latestItems.current.get(key);
    setSelected((before) => {
      const next = new Map(before);
      if (chosen && item) next.set(key, item);
      else next.delete(key);
      return next;
    });
  }, []);
  const onSelectAll = (keys: string[], chosen: boolean) => setSelected((before) => {
    const next = new Map(before);
    keys.forEach((key) => { const item = items.get(key); if (chosen && item) next.set(key, item); else next.delete(key); });
    return next;
  });
  const onOpen = React.useCallback((key: string) => {
    const item = latestItems.current.get(key);
    if (item) setDetail({ kind: item.kind, id: item.row.id, name: item.row.name });
  }, []);

  useReviewKeys({
    rootRef,
    enabled: tab !== 'differences',
    onMove: (step) => {
      if (order.length === 0) return;
      const at = current === null ? -1 : order.indexOf(current);
      goTo(order[at < 0 ? 0 : Math.max(0, Math.min(order.length - 1, at + step))]);
    },
    onAction: (action) => {
      const row = [...serverRows, ...softwareRows].find(({ key }) => key === current);
      const wanted = action === 'choose' && row && !row.actions.includes('choose') ? 'take_back' : action;
      if (row?.actions.includes(wanted)) onRowAction(wanted, row.key);
    },
    onUndo: () => { void undo(); },
  });

  const letKadCheck = async () => {
    setStartingKad(true);
    try {
      const { started } = await inventoryApi.runKad();
      if (!started) notify({ message: t(`${K}kad.nothing`), tone: 'info' });
      await queryClient.invalidateQueries({ queryKey: [...INVENTORY_KEY, 'summary'] });
    } catch (error) {
      setRefusal(getApiErrorMessage(error, t, t(`${K}kad.runFailed`)));
    } finally {
      setStartingKad(false);
    }
  };

  // ---------- The screen ----------
  const count = (state: InventoryState) => (summary ? summary.software[state] + summary.servers[state] : 0);
  const toApply = count('ready');
  const applyButton = <Button variant="action-primary" disabled={toApply === 0} onClick={() => setDialog('apply')}>{t(`${K}actions.apply`, { count: toApply })}</Button>;
  const loadButton = <Button variant="action" onClick={() => setDialog('file')}>{t(`${K}actions.load`)}</Button>;
  const chosen = Array.from(selected.values());
  const sections: ReviewSection[] = [
    {
      key: 'servers', label: t(`${K}sections.servers`, { count: serversQuery.data?.total ?? 0 }), rows: holds('servers') ? serverRows : [],
      total: serversQuery.data?.total ?? 0, page: pages.servers, limit: LIMIT, onPage: (page) => { turn({ servers: page }); setCurrent(null); },
    },
    {
      key: 'software', label: t(`${K}sections.software`, { count: softwareQuery.data?.total ?? 0 }), rows: holds('software') ? softwareRows : [],
      total: softwareQuery.data?.total ?? 0, page: pages.software, limit: LIMIT, onPage: (page) => { turn({ software: page }); setCurrent(null); },
    },
  ];
  const loaded = (!holds('software') || !!softwareQuery.data) && (!holds('servers') || !!serversQuery.data);
  const rowsShown = sections.some((section) => section.rows.length > 0);
  const filtered = !!q || !!source || (tab === 'ready' && kadOnly);
  // The rows are memoized on it.
  const columns = React.useMemo<ReviewColumn[]>(() => {
    // A group says the reason once, unless the reason is somebody's.
    if (inGroups) return reason === 'person' || reason === 'kad' ? ['source', 'reason', 'servers'] : ['source', 'servers'];
    return countsCves ? ['source', 'proposal', 'reason', 'servers', 'vulnerabilities'] : ['source', 'proposal', 'reason', 'servers'];
  }, [countsCves, inGroups, reason]);
  const table = (
    <ReviewTable
      ariaLabel={t(`${K}tabs.label`)}
      sections={sections}
      sort={sort.by}
      direction={sort.direction}
      onSort={(by) => {
        setSort((now) => (now.by === by ? { by, direction: now.direction === 'asc' ? 'desc' : 'asc' } : { by, direction: by === 'name' ? 'asc' : 'desc' }));
        firstPages();
      }}
      current={current}
      onCurrent={setCurrent}
      selected={selected}
      onSelect={onSelect}
      onSelectAll={onSelectAll}
      onOpen={onOpen}
      onAction={onRowAction}
      columns={columns}
    />
  );
  const noMatch = <Empty>{t(`${K}empty.${tab === 'ready' && kadOnly && !q ? 'noKad' : 'noMatch'}`)}</Empty>;
  const listFailed = softwareQuery.isError || serversQuery.isError;

  const started = !!summary && summary.sources.length > 0;
  /** Nothing left to decide: the list itself offers to apply. */
  const offersApply = tab === 'to_decide' && loaded && !listFailed && !rowsShown && !filtered && toApply > 0;

  const body = () => {
    if (!summary) return null;
    if (!started) return <Empty action={loadButton}>{t(`${K}empty.first`)}</Empty>;
    if (tab === 'differences') return <DifferencesList />;
    if (listFailed) {
      return <Alert severity="error" action={<Button variant="action" onClick={() => { void refresh(); }}>{t('common:buttons.retry')}</Button>}>{t(`${K}loadFailed`)}</Alert>;
    }
    if (inGroups) {
      return (
        <SetAsideGroups reasons={summary.set_aside_reasons} open={reason} onOpen={(next) => { setReason(next); setTyped(''); setSelected(new Map()); firstPages(); }}>
          {!loaded ? null : rowsShown ? table : noMatch}
        </SetAsideGroups>
      );
    }
    if (!loaded) return null;
    if (rowsShown) return table;
    if (filtered) return noMatch;
    if (tab === 'ready') return <Empty>{t(`${K}empty.ready`)}</Empty>;
    return offersApply ? <Empty action={applyButton}>{t(`${K}empty.allDecided`)}</Empty> : <Empty>{t(`${K}empty.nothingNew`)}</Empty>;
  };

  const bulk = (action: ReviewAction, label: string) => <Button variant="action" size="small" onClick={() => act(action, chosen)}>{t(`${K}actions.${label}`)}</Button>;
  const searches = tab !== 'differences' && (!inGroups || reason !== null) && (rowsShown || filtered);
  const offersKad = tab === 'to_decide' && kad?.state === 'off' && count('to_decide') > 0;
  // An open group moves nothing: its search has its place from the start.
  const hasToolbar = tab !== 'differences' && (inGroups || searches || kadRuns || offersKad || chosen.length > 0);
  const decidedByKad = (summary?.decided_by_kad.software ?? 0) + (summary?.decided_by_kad.servers ?? 0);

  return (
    <Box ref={rootRef}>
      <PageHeader
        title={t(`${K}title`)}
        actions={(
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            {started && (
              <>
                <Button variant="action" onClick={() => setDialog('reports')}>{t(`${K}actions.reports`)}</Button>
                {loadButton}
                {!offersApply && applyButton}
              </>
            )}
          </Box>
        )}
      />
      {summaryQuery.isError && !summary && (
        <Alert severity="error" action={<Button variant="action" onClick={() => { void refresh(); }}>{t('common:buttons.retry')}</Button>}>{t(`${K}loadFailed`)}</Alert>
      )}
      {started && (
        <>
          <Box sx={{ mt: -1.5, fontSize: 13, color: 'kanap.text.secondary' }}>
            {summary.sources.map((read) => (
              <div key={read.source}>
                {read.last_read_at
                  ? t(`${K}source.line`, { source: sourceName(t, read.source), date: formatShortDateTime(read.last_read_at, locale), count: read.servers, installations: read.installations })
                  : t(`${K}source.neverRead`, { source: sourceName(t, read.source) })}
              </div>
            ))}
          </Box>
          <WorkspaceTabs
            ariaLabel={t(`${K}tabs.label`)}
            activeTab={tab}
            onTabChange={openTab}
            tabs={[
              { key: 'to_decide', label: t(`${K}tabs.to_decide`, { count: count('to_decide') }) },
              { key: 'ready', label: t(`${K}tabs.ready`, { count: toApply }) },
              { key: 'set_aside', label: t(`${K}tabs.set_aside`, { count: count('set_aside') }) },
              ...(differences > 0 ? [{ key: 'differences', label: t(`${K}tabs.differences`, { count: differences }) }] : []),
            ]}
          />
          {hasToolbar && (
            <Box
              sx={{
                display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, minHeight: 46,
                // The gestures of a selection follow the rows it is made on (16 px: the page's own margin).
                ...(chosen.length > 0 ? { position: 'sticky', top: -16, zIndex: 2, bgcolor: 'background.default' } : {}),
              }}
            >
              {chosen.length > 0 ? (
                <>
                  <Box component="span" role="status" sx={{ fontSize: 13 }}>{t(`${K}selected`, { count: chosen.length })}</Box>
                  {tab === 'to_decide' && bulk('accept', 'accept')}
                  {tab !== 'to_decide' && bulk('take_back', 'takeBack')}
                  {!inGroups && chosen.every(({ kind }) => kind === 'software') && bulk('choose', 'chooseSelected')}
                  {!inGroups && bulk('set_aside', 'setAside')}
                </>
              ) : (
                <>
                  {offersKad && (
                    <Button variant="action" disabled={startingKad} aria-busy={startingKad || undefined} onClick={() => { void letKadCheck(); }}>
                      <WorkingLabel working={startingKad}>{t(`${K}kad.run`)}</WorkingLabel>
                    </Button>
                  )}
                  {searches && (
                    <TextField
                      variant="standard"
                      value={typed}
                      onChange={(event) => setTyped(event.target.value)}
                      placeholder={t(`${K}searchPlaceholder`)}
                      inputProps={{ 'aria-label': t(`${K}search`) }}
                      sx={{ width: 220 }}
                    />
                  )}
                  {summary.sources.length > 1 && !inGroups && (
                    <Select
                      variant="standard"
                      displayEmpty
                      value={source}
                      onChange={(event) => { setSource(event.target.value); firstPages(); }}
                      SelectDisplayProps={{ 'aria-label': t(`${K}source.label`) } as React.HTMLAttributes<HTMLDivElement>}
                      sx={{ width: 150 }}
                    >
                      <MenuItem value="" sx={drawerMenuItemSx}>{t(`${K}source.all`)}</MenuItem>
                      {summary.sources.map((read) => <MenuItem key={read.source} value={read.source} sx={drawerMenuItemSx}>{sourceName(t, read.source)}</MenuItem>)}
                    </Select>
                  )}
                  {tab === 'ready' && (decidedByKad > 0 || kadOnly) && (
                    <FormControlLabel
                      control={<Checkbox size="small" checked={kadOnly} onChange={(event) => { setKadOnly(event.target.checked); firstPages(); }} />}
                      label={t(`${K}kad.only`)}
                      slotProps={{ typography: { sx: { fontSize: 13 } } }}
                    />
                  )}
                </>
              )}
              {kadRuns && (
                <Box component="span" role="status" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
                  {kad.remaining > 0 ? t(`${K}kad.remaining`, { count: kad.remaining }) : t(`${K}kad.running`)}
                </Box>
              )}
              {tab === 'to_decide' && rowsShown && <Box sx={{ ml: 'auto' }}><KeysLegend /></Box>}
            </Box>
          )}
        </>
      )}
      {refusal && <Alert severity="warning" onClose={() => setRefusal(null)} sx={{ mb: 1.5 }}>{refusal}</Alert>}
      {body()}

      {asking?.ask === 'software' && (
        <SoftwarePicker
          rows={asking.rows}
          onClose={() => setAsking(null)}
          onPick={(target) => {
            const { rows } = asking;
            setAsking(null);
            send(
              [{ kind: 'software', rows, decision: { action: 'link', target: targetRef(target) } }],
              said('chosen', rows.map((row) => ({ kind: 'software', row })), { target: targetName(t, target) }),
            );
          }}
        />
      )}
      {asking?.ask === 'server' && (
        <ServerPicker
          row={asking.row}
          onClose={() => setAsking(null)}
          onCreate={() => setAsking({ ask: 'create', rows: [asking.row], steps: [], notSent: [] })}
          onPick={(asset) => {
            const { row } = asking;
            setAsking(null);
            send([{ kind: 'servers', rows: [row], decision: { action: 'link', asset_id: asset.id } }], said('chosen', [{ kind: 'servers', row }], { target: asset.name }));
          }}
        />
      )}
      {asking?.ask === 'create' && (
        <NewServersDialog
          names={asking.rows.map(({ name }) => name)}
          initial={newServer}
          onClose={() => setAsking(null)}
          onSave={(asset) => {
            const { rows, steps, notSent } = asking;
            setAsking(null);
            setNewServer(asset);
            const all: DecisionStep[] = [{ kind: 'servers', rows, decision: { action: 'create', asset } }, ...steps];
            send(all, said('accepted', all.flatMap((step) => step.rows.map((row) => ({ kind: step.kind, row }) as Item))), notSent);
          }}
        />
      )}
      {detail && <DetailDialog of={detail} onClose={() => setDetail(null)} />}
      {dialog === 'apply' && (
        <ApplyDialog
          onClose={() => setDialog(null)}
          onApplied={() => {
            forget();
            void refresh(true);
            // The records and what is read from them.
            void queryClient.invalidateQueries({ predicate: ({ queryKey }) => /^(asset|technolog|vulnerabilit|application)/.test(String(queryKey[0])) });
          }}
        />
      )}
      {dialog === 'reports' && <ReportsDialog onClose={() => setDialog(null)} />}
      <CsvImportDialog
        open={dialog === 'file'}
        onClose={() => setDialog(null)}
        endpoint="/inventory/file"
        title={t(`${K}file.title`)}
        flexibleFormat
        params={{ complete }}
        options={(
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1 }}>
            <FormControlLabel
              control={<Checkbox size="small" checked={complete} onChange={(event) => setComplete(event.target.checked)} />}
              label={t(`${K}file.complete`)}
              slotProps={{ typography: { sx: { fontSize: 13 } } }}
              sx={{ mr: 0 }}
            />
            <InfoHint text={t(`${K}file.completeHint`)} />
          </Box>
        )}
        onImported={() => { forget(); void refresh(true); }}
      />
    </Box>
  );
}
