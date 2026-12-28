import React from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Link, Select, Tab as MuiTab, Tabs, TextField } from '@mui/material';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import {
  inventoryApi,
  type InventoryGlpi,
  type InventoryNamedTarget,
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
import { HistoryPanelButton } from '../../components/history/RecordHistoryButton';
import { useNotify } from '../../components/notify/NotifyProvider';
import PageHeader from '../../components/PageHeader';
import InfoHint from '../../components/workspace/InfoHint';
import { useFeatures } from '../../config/FeaturesContext';
import useDebouncedValue from '../../hooks/useDebouncedValue';
import useItOpsEnumOptions from '../../hooks/useItOpsEnumOptions';
import { useLocale } from '../../i18n/useLocale';
import { formatShortDateTime } from '../../lib/dateFormat';
import { drawerMenuItemSx, viewTabsSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import ForbiddenPage from '../ForbiddenPage';
import WorkspaceTabs from '../portfolio/workspace/WorkspaceTabs';
import ApplyDialog from './inventory/ApplyDialog';
import DetailDialog, { type DetailOf } from './inventory/DetailDialog';
import DifferencesList from './inventory/DifferencesList';
import { GlpiOff, GlpiReadButton, GlpiSourceLine, useGlpiInventory } from './inventory/GlpiSource';
import { createsOnAccept, serverRow, softwareRow, type RowWords } from './inventory/inventoryRows';
import { K, osText, proposedChoice, SET_ASIDE, sourceName, targetName, targetRef } from './inventory/inventoryText';
import NewServersDialog, { ENVIRONMENTS } from './inventory/NewServersDialog';
import InventoryHistory from './inventory/InventoryHistory';
import ReviewTable, { type ReviewAction, type ReviewColumn, type ReviewSection, type ReviewSort } from './inventory/ReviewTable';
import ServerPicker, { serverProposals } from './inventory/ServerPicker';
import SetAsideGroups from './inventory/SetAsideGroups';
import SoftwarePicker from './inventory/SoftwarePicker';
import { Empty, KeysLegend, toolbarSx } from './inventory/reviewParts';
import { useCursorAmong, useRowCursor } from './inventory/useRowCursor';
import { INVENTORY_KEY, rowKeyOf, useInventoryDecisions, type DecisionStep } from './inventory/useInventoryDecisions';
import { useReviewKeys } from './inventory/useReviewKeys';
import { useSteadyRows } from './inventory/useSteadyRows';
import KadProgress from './inventory/KadProgress';
import NewApplicationDialog from './inventory/NewApplicationDialog';
import NetboxReview from './netbox/NetboxReview';
import { useNetboxStatus } from './netbox/useNetboxStatus';

const LIMIT = 50;
/** What the server takes (`ATTACHMENT_MAX_BYTES`). */
const FILE_MAX_MB = 20;
const KAD_POLL_MS = 3000;
const LIST_KEY = [...INVENTORY_KEY, 'list'] as const;

type Tab = 'to_decide' | 'ready' | 'set_aside' | 'differences';
const TABS: readonly Tab[] = ['to_decide', 'ready', 'set_aside', 'differences'];
type Item = { kind: 'software'; row: InventorySoftware } | { kind: 'servers'; row: InventoryServer };
type Asking =
  | { ask: 'software'; rows: InventorySoftware[] }
  | { ask: 'application'; rows: InventorySoftware[]; name: string; editor: string | null }
  | { ask: 'server'; row: InventoryServer }
  /** The servers to create, and the rest of the group accepted with them. */
  | { ask: 'create'; rows: InventoryServer[]; steps: DecisionStep[]; notSent: InventorySkipped[] };

const softwareOf = (items: readonly Item[]) => items.flatMap((item) => (item.kind === 'software' ? [item.row] : []));
const serversOf = (items: readonly Item[]) => items.flatMap((item) => (item.kind === 'servers' ? [item.row] : []));

/**
 * Inventory import: what the sources saw on the servers, in three lists, whatever the source. The
 * decisions are kept as they are taken; the records change on Apply only.
 */
export default function InventoryPage() {
  const { hasLevel } = useAuth();
  // As its route (`ProtectedRoute`).
  return hasLevel('infrastructure', 'admin') ? <Sources /> : <ForbiddenPage resource="infrastructure" level="admin" />;
}

/** The source reviewed: what the files and the connectors saw, or the objects of a connected Netbox. */
function Sources() {
  const { t } = useTranslation('it');
  const [searchParams, setSearchParams] = useSearchParams();
  const asked = searchParams.get('source');
  const netbox = useNetboxStatus();
  const glpi = useGlpiInventory();
  const summaryQuery = useQuery({ queryKey: [...INVENTORY_KEY, 'summary'], queryFn: () => inventoryApi.summary(), enabled: asked !== 'netbox' });
  const summary = summaryQuery.data;
  const status = netbox.data;
  const holds = (source: string) => !!summary?.sources.some((read) => read.source === source);
  const hasGlpi = !!glpi.data && (glpi.data.connected || holds('glpi'));
  // A workspace that only has GLPI, or only has Netbox, opens on it.
  const onGlpi = hasGlpi && (asked === 'glpi' || (!asked && !holds('file') && (glpi.data!.enabled || holds('glpi'))));
  const onNetbox = !onGlpi && (asked === 'netbox' || (!asked && !!status?.configured && summary?.sources.length === 0));
  // Once: a later reading of a failed summary keeps the review in place.
  const awaited = [glpi, summaryQuery].some((query) => !query.isFetched && query.failureCount === 0);
  if (awaited && asked !== 'netbox') return null;

  if (onNetbox && !status?.configured) {
    if (netbox.isPending) return null;
    return (
      <>
        <PageHeader title={t(`${K}title`)} />
        <Empty action={<Button variant="action" component={RouterLink} to="/admin/integrations">{t('pages.netbox.actions.openSettings')}</Button>}>
          {t(netbox.isError ? `${K}loadFailed` : 'pages.netbox.notConfigured')}
        </Empty>
      </>
    );
  }
  const views = [
    { value: 'files', label: t(hasGlpi ? `${K}sources.file` : 'pages.netbox.review.files') },
    ...(hasGlpi ? [{ value: 'glpi', label: t(`${K}sources.glpi`) }] : []),
    ...(status?.configured ? [{ value: 'netbox', label: t(`${K}sources.netbox`) }] : []),
  ];
  const choice = views.length > 1 ? (
    <Tabs
      value={onNetbox ? 'netbox' : onGlpi ? 'glpi' : 'files'}
      onChange={(_event, next: string) => setSearchParams({ source: next }, { replace: true })}
      aria-label={t('pages.netbox.review.sources')}
      sx={{ ...viewTabsSx, width: 'fit-content', mt: -1, mb: 2.5 }}
    >
      {views.map(({ value, label }) => <MuiTab key={value} value={value} label={label} />)}
    </Tabs>
  ) : null;
  if (onNetbox && status) return <NetboxReview initial={status} sources={choice} />;
  const only = onGlpi ? 'glpi' : hasGlpi ? 'file' : undefined;
  return <InventoryReview key={only ?? 'files'} sources={choice} only={only} glpi={onGlpi ? glpi.data : undefined} />;
}

/** `only`: one source alone, when each has its own view. `glpi`: the state of its reading, on its view. */
function InventoryReview({ sources, only, glpi }: { sources: React.ReactNode; only?: 'file' | 'glpi'; glpi?: InventoryGlpi }) {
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
  const [picked, setSource] = React.useState('');
  const source = only ?? picked;
  const [sort, setSort] = React.useState<{ by: ReviewSort; direction: 'asc' | 'desc' }>({ by: countsCves ? 'vulnerabilities' : 'servers', direction: 'desc' });
  const [kadOnly, setKadOnly] = React.useState(false);
  const [suggestedOnly, setSuggestedOnly] = React.useState(false);
  const [reason, setReason] = React.useState<string | null>(null);
  const [turned, setTurned] = React.useState({ q: '', software: 1, servers: 1, waiting: 1, updates: 1 });
  // Another search starts at its first page, from its first request.
  const pages = React.useMemo(() => (turned.q === q ? turned : { q, software: 1, servers: 1, waiting: 1, updates: 1 }), [q, turned]);
  const turn = React.useCallback((to: { software?: number; servers?: number; waiting?: number; updates?: number }) => setTurned({ ...pages, ...to }), [pages]);
  const cursor = useRowCursor();
  const { current, setCurrent, goTo } = cursor;
  const [selected, setSelected] = React.useState<ReadonlyMap<string, Item>>(new Map());
  const [asking, setAsking] = React.useState<Asking | null>(null);
  const [detail, setDetail] = React.useState<DetailOf | null>(null);
  const [dialog, setDialog] = React.useState<'apply' | 'file' | null>(null);
  const [complete, setComplete] = React.useState(false);
  const [newServer, setNewServer] = React.useState<InventoryNewAsset | null>(null);
  const [startingKad, setStartingKad] = React.useState(false);

  const { leaving, mine, refusal, setRefusal, decide, undo, forget, refresh } = useInventoryDecisions({ onRestored: goTo });
  // A new reading starts another list: what it settled is not Kad's, and keeps no place.
  const [readAt, setReadAt] = React.useState(0);
  const readAgain = React.useCallback(() => {
    setReadAt(Date.now());
    forget();
    void refresh(true);
  }, [forget, refresh]);

  // ---------- What the server says ----------
  const summaryQuery = useQuery({
    queryKey: [...INVENTORY_KEY, 'summary', ...(only ? [only] : [])],
    queryFn: () => inventoryApi.summary(only),
    refetchInterval: (query) => (query.state.data?.kad?.state === 'running' ? KAD_POLL_MS : false),
  });
  const summary = summaryQuery.data;
  const differencesQuery = useQuery({
    queryKey: [...INVENTORY_KEY, 'differences', 'count', only ?? ''],
    queryFn: () => inventoryApi.differences({ page: 1, limit: 1, ...(only ? { source: only } : {}) }),
  });
  const differences = differencesQuery.data?.total ?? 0;
  const asksSource = searchParams.get('source');
  const asked = searchParams.get('list') as Tab | null;
  const tab: Tab = asked && TABS.includes(asked) && (asked !== 'differences' || differences > 0) ? asked : 'to_decide';

  const kad = summary?.kad;
  const kadRuns = kad?.state === 'running';
  // Once he has run here, what he settled keeps its place until the list changes.
  const kadSeen = React.useRef(false);
  if (kadRuns) kadSeen.current = true;
  // The pass the page already knew when it opened, or that the person closed: a later one says what it did.
  const [knownPass, setKnownPass] = React.useState<string | null>();
  const lastPass = kad?.last ?? null;
  if (kad && knownPass === undefined) setKnownPass(lastPass?.id ?? null);
  const ended = !kadRuns && knownPass !== undefined && lastPass && lastPass.id !== knownPass ? lastPass : null;

  const inGroups = tab === 'set_aside';
  const common: InventoryListParams = {
    state: tab as InventoryState,
    limit: LIMIT,
    ...(q ? { q } : {}),
    ...(source ? { source } : {}),
    ...(tab === 'ready' && kadOnly ? { decided_by: 'kad' as const } : {}),
    ...(tab === 'to_decide' && suggestedOnly ? { suggested: true } : {}),
    ...(inGroups && reason ? { reason } : {}),
  };
  const listed = tab !== 'differences' && !!summary && (!inGroups || reason !== null);
  const softwareParams: InventoryListParams = { ...common, sort: sort.by, direction: sort.direction, page: pages.software };
  const serverParams: InventoryListParams = { ...common, sort: 'name', direction: sort.by === 'name' ? sort.direction : 'asc', page: pages.servers };
  const holds = (kind: 'software' | 'servers') => !inGroups || !reason || (summary?.set_aside_reasons?.[kind]?.[reason] ?? 0) > 0;
  // A page keeps the former one on screen while it loads, within the same list only.
  const view = [tab, reason, kadOnly, suggestedOnly].join('|');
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
  // Recognised, and nothing to write before a decision on their servers: under what Apply writes, and out of its count.
  const holdsWaiting = tab === 'ready' && (summary?.waiting_for_server ?? 0) > 0;
  const waitingParams: InventoryListParams = { ...softwareParams, state: 'applied', waiting: true, page: pages.waiting };
  const waitingQuery = useQuery({
    queryKey: [...LIST_KEY, 'waiting', view, waitingParams],
    queryFn: () => inventoryApi.listSoftware(waitingParams),
    enabled: holdsWaiting,
    placeholderData: (previous, query) => (query?.queryKey[3] === view ? keepPreviousData(previous) : undefined),
  });
  const waiting = holdsWaiting ? waitingQuery.data : undefined;
  // The servers that have their record, and that Apply changes: a new version of their operating system.
  const toUpdate = summary?.servers_to_update ?? 0;
  const holdsUpdates = tab === 'ready' && toUpdate > 0;
  const updateParams: InventoryListParams = { ...serverParams, state: 'applied', updates: true, page: pages.updates };
  const updatesQuery = useQuery({
    queryKey: [...LIST_KEY, 'updates', view, updateParams],
    queryFn: () => inventoryApi.listServers(updateParams),
    enabled: holdsUpdates,
    placeholderData: (previous, query) => (query?.queryKey[3] === view ? keepPreviousData(previous) : undefined),
  });
  const updates = holdsUpdates ? updatesQuery.data : undefined;

  // The end of a reading of GLPI: the lists have changed.
  const glpiRuns = glpi?.last.status === 'running';
  const wasRead = React.useRef(glpiRuns);
  React.useEffect(() => {
    if (wasRead.current && !glpiRuns) readAgain();
    wasRead.current = glpiRuns;
  }, [glpiRuns, readAgain]);

  // What Kad settles shows as he goes. A page further on waits for the end: its rows would slide.
  const progress = summary && JSON.stringify([kad?.state, kad?.remaining, summary.software, summary.servers, summary.servers_to_update]);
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
    hold: hold && pages.software === 1, view: JSON.stringify([view, softwareParams, readAt, softwareQuery.dataUpdatedAt > readAt]), mine, full: softwareQuery.data?.items.length === LIMIT,
  });
  const servers = useSteadyRows(serversQuery.data?.items, {
    hold: hold && pages.servers === 1, view: JSON.stringify([view, serverParams, readAt, serversQuery.dataUpdatedAt > readAt]), mine, full: serversQuery.data?.items.length === LIMIT,
  });
  const environmentLabel = React.useCallback((code: string) => {
    const known = ENVIRONMENTS.find(({ value }) => value === code);
    return known ? t(known.labelKey) : code;
  }, [t]);
  const kadAnswers = kad?.state === 'idle' || kadRuns;
  const words = React.useMemo<RowWords>(() => ({
    t, locale, kad: kadAnswers, kindLabel: (code) => labelFor('serverKind', code), environmentLabel,
  }), [environmentLabel, kadAnswers, labelFor, locale, t]);

  const { items, serverRows, updateRows, softwareRows, waitingRows } = React.useMemo(() => {
    const found = new Map<string, Item>();
    const shownServers = servers.flatMap(({ row, settled }) => {
      const key = rowKeyOf('servers', row.id);
      if (leaving.has(key)) return [];
      if (!settled) found.set(key, { kind: 'servers', row });
      return [serverRow(row, key, words, settled)];
    });
    const shownUpdates = (updates?.items ?? []).flatMap((row) => {
      const key = rowKeyOf('servers', row.id);
      if (leaving.has(key)) return [];
      found.set(key, { kind: 'servers', row });
      return [serverRow(row, key, words)];
    });
    const shownSoftware = software.flatMap(({ row, settled }) => {
      const key = rowKeyOf('software', row.id);
      if (leaving.has(key)) return [];
      if (!settled) found.set(key, { kind: 'software', row });
      return [softwareRow(row, key, words, settled)];
    });
    const shownWaiting = (waiting?.items ?? []).flatMap((row) => {
      const key = rowKeyOf('software', row.id);
      if (leaving.has(key)) return [];
      found.set(key, { kind: 'software', row });
      return [softwareRow(row, key, words)];
    });
    return { items: found, serverRows: shownServers, updateRows: shownUpdates, softwareRows: shownSoftware, waitingRows: shownWaiting };
  }, [leaving, servers, software, updates, waiting, words]);
  const order = React.useMemo(() => Array.from(items.keys()), [items]);

  const { move, leave } = useCursorAmong(cursor, { rootRef, order, loading: serversQuery.isFetching || softwareQuery.isFetching || updatesQuery.isFetching || waitingQuery.isFetching });

  // A last page emptied by the decisions gives way to the one before it.
  const lastPage = (total: number | undefined) => Math.max(1, Math.ceil((total ?? 0) / LIMIT));
  const lastSoftware = lastPage(softwareQuery.data?.total);
  const lastServers = lastPage(serversQuery.data?.total);
  const lastWaiting = lastPage(waiting?.total);
  const lastUpdates = lastPage(updates?.total);
  React.useEffect(() => {
    const software = softwareQuery.data && !softwareQuery.isPlaceholderData ? Math.min(pages.software, lastSoftware) : pages.software;
    const servers = serversQuery.data && !serversQuery.isPlaceholderData ? Math.min(pages.servers, lastServers) : pages.servers;
    const held = waiting && !waitingQuery.isPlaceholderData ? Math.min(pages.waiting, lastWaiting) : pages.waiting;
    const changed = updates && !updatesQuery.isPlaceholderData ? Math.min(pages.updates, lastUpdates) : pages.updates;
    if (software !== pages.software || servers !== pages.servers || held !== pages.waiting || changed !== pages.updates) turn({ software, servers, waiting: held, updates: changed });
  }, [lastServers, lastSoftware, lastUpdates, lastWaiting, pages, serversQuery.data, serversQuery.isPlaceholderData, softwareQuery.data, softwareQuery.isPlaceholderData, turn, updates, updatesQuery.isPlaceholderData, waiting, waitingQuery.isPlaceholderData]);

  const firstPages = () => {
    turn({ software: 1, servers: 1, waiting: 1, updates: 1 });
    setCurrent(null);
  };
  React.useEffect(() => { setCurrent(null); }, [q, setCurrent]);

  const openTab = (next: string) => {
    setSearchParams({ ...(asksSource ? { source: asksSource } : {}), ...(next === 'to_decide' ? {} : { list: next }) }, { replace: true });
    setTyped('');
    setReason(null);
    setSelected(new Map());
    setRefusal(null);
    firstPages();
  };

  // ---------- The gestures ----------
  const send = (steps: DecisionStep[], message: (changed: number) => string, notSent: InventorySkipped[] = []) => {
    const keys = new Set(steps.flatMap((step) => step.rows.map((row) => rowKeyOf(step.kind, row.id))));
    leave(keys);
    setSelected((before) => new Map(Array.from(before).filter(([key]) => !keys.has(key))));
    void decide(steps, message, notSent);
  };
  /** "Grafana: accepted", or "3 accepted". */
  const said = (key: string, chosen: readonly Item[], values: Record<string, string> = {}) => (changed: number) => (
    chosen.length === 1 ? t(`${K}done.${key}`, { name: chosen[0].row.name, ...values }) : t(`${K}done.${key}`, { count: changed, ...values })
  );

  const linkTo = (rows: InventorySoftware[], target: InventoryNamedTarget, created = false) => {
    setAsking(null);
    send(
      [{ kind: 'software', rows, decision: { action: 'link', target: targetRef(target) } }],
      created ? () => t(`${K}done.application`, { name: target.name }) : said('chosen', rows.map((row) => ({ kind: 'software', row })), { target: targetName(t, target) }),
    );
  };
  const accept = (chosen: Item[]) => {
    const rows = softwareOf(chosen);
    const known = rows.filter(proposedChoice);
    const notSent = rows.filter((row) => !proposedChoice(row))
      .map((row) => ({ id: row.id, reason: row.candidates_withheld > 0 ? 'withheld' : 'no_candidate' }));
    const machines = serversOf(chosen);
    const created = machines.filter(createsOnAccept);
    const steps: DecisionStep[] = [
      { kind: 'servers', rows: machines.filter((row) => !createsOnAccept(row)), decision: { action: 'accept' } },
      { kind: 'software', rows: known, decision: { action: 'accept' } },
    ];
    if (created.length > 0) setAsking({ ask: 'create', rows: created, steps, notSent });
    else send(steps, said(chosen.length === 1 && chosen[0].row.suggested === SET_ASIDE ? 'setAside' : 'accepted', chosen), notSent);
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
  }, [setCurrent]);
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
    onMove: move,
    onAction: (action) => {
      const row = [...serverRows, ...updateRows, ...softwareRows, ...waitingRows].find(({ key }) => key === current);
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
  const toApply = count('ready') + toUpdate;
  const applyButton = <Button variant="action-primary" disabled={toApply === 0} onClick={() => setDialog('apply')}>{t(`${K}actions.apply`, { count: toApply })}</Button>;
  const loadButton = <Button variant="action" onClick={() => setDialog('file')}>{t(`${K}actions.load`)}</Button>;
  const sourceButton = glpi ? <GlpiReadButton glpi={glpi} onRefused={setRefusal} /> : loadButton;
  const chosen = Array.from(selected.values());
  const sections: ReviewSection[] = [
    {
      key: 'servers', label: t(`${K}sections.servers`, { count: serversQuery.data?.total ?? 0 }), rows: holds('servers') ? serverRows : [],
      total: serversQuery.data?.total ?? 0, page: pages.servers, limit: LIMIT, onPage: (page) => { turn({ servers: page }); setCurrent(null); },
    },
    ...(updates ? [{
      key: 'updates', label: t(`${K}sections.updates`, { count: updates.total }), rows: updateRows,
      total: updates.total, page: pages.updates, limit: LIMIT, onPage: (page: number) => { turn({ updates: page }); setCurrent(null); },
    }] : []),
    {
      key: 'software', label: t(`${K}sections.software`, { count: softwareQuery.data?.total ?? 0 }), rows: holds('software') ? softwareRows : [],
      total: softwareQuery.data?.total ?? 0, page: pages.software, limit: LIMIT, onPage: (page) => { turn({ software: page }); setCurrent(null); },
    },
    ...(waiting ? [{
      key: 'waiting', label: t(`${K}waiting.title`, { count: waiting.total }), hint: t(`${K}waiting.hint`), rows: waitingRows,
      action: (
        <Link component="button" type="button" onClick={() => openTab('to_decide')} sx={{ fontSize: 12, verticalAlign: 'baseline' }}>
          {t(`${K}waiting.toDecide`, { count: summary?.servers.to_decide ?? 0 })}
        </Link>
      ),
      total: waiting.total, page: pages.waiting, limit: LIMIT, onPage: (page: number) => { turn({ waiting: page }); setCurrent(null); },
    }] : []),
  ];
  const loaded = (!holds('software') || !!softwareQuery.data) && (!holds('servers') || !!serversQuery.data) && (!holdsWaiting || !!waiting) && (!holdsUpdates || !!updates);
  const rowsShown = sections.some((section) => section.rows.length > 0);
  const filtered = !!q || !!picked || (tab === 'ready' && kadOnly) || (tab === 'to_decide' && suggestedOnly);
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
  const noMatch = <Empty>{t(`${K}empty.${tab === 'ready' && kadOnly && !q ? 'noKad' : tab === 'to_decide' && suggestedOnly && !q ? 'noSuggestion' : 'noMatch'}`)}</Empty>;
  const listFailed = softwareQuery.isError || serversQuery.isError || updatesQuery.isError || waitingQuery.isError;

  const read = summary?.sources.filter((one) => !only || one.source === only) ?? [];
  const started = read.length > 0;
  /** Nothing left to decide: the list itself offers to apply. */
  const offersApply = tab === 'to_decide' && loaded && !listFailed && !rowsShown && !filtered && toApply > 0;

  const body = () => {
    if (!summary) return null;
    if (!started) return <Empty action={sourceButton}>{glpi && !glpi.enabled ? <GlpiOff /> : t(glpi ? `${K}glpi.first` : `${K}empty.first`)}</Empty>;
    if (tab === 'differences') return <DifferencesList source={only} />;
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
  // He goes by himself after a reading: a pass that stopped before the end can be started again.
  const offersKad = tab === 'to_decide' && (kad?.state === 'off' || kad?.state === 'idle') && kad.remaining > 0;
  // Without a model there is nothing to start, and the reason stays.
  const kadProblem = offersKad || (tab === 'to_decide' && kad?.problem === 'setup' && count('to_decide') > 0) ? kad?.problem : null;
  // An open group moves nothing: its search has its place from the start.
  const hasToolbar = tab !== 'differences' && (inGroups || searches || offersKad || (tab === 'to_decide' && suggestedOnly) || chosen.length > 0);
  const suggestedByKad = (summary?.suggested_by_kad?.software ?? 0) + (summary?.suggested_by_kad?.servers ?? 0);
  const decidedByKad = (summary?.decided_by_kad.software ?? 0) + (summary?.decided_by_kad.servers ?? 0);

  return (
    <Box ref={rootRef}>
      <PageHeader
        title={t(`${K}title`)}
        actions={(
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            {started && (
              <>
                {sourceButton}
                {!offersApply && applyButton}
                <HistoryPanelButton><InventoryHistory /></HistoryPanelButton>
              </>
            )}
          </Box>
        )}
      />
      {sources}
      {summaryQuery.isError && !summary && (
        <Alert severity="error" action={<Button variant="action" onClick={() => { void refresh(); }}>{t('common:buttons.retry')}</Button>}>{t(`${K}loadFailed`)}</Alert>
      )}
      {glpi && summary && (started || glpi.last.status !== 'never') && <GlpiSourceLine glpi={glpi} read={read[0]} />}
      {summary && started && (
        <>
          {!glpi && (
            <Box sx={{ mt: -1.5, fontSize: 13, color: 'kanap.text.secondary' }}>
              {read.map((one) => (
                <div key={one.source}>
                  {one.last_read_at
                    ? t(`${K}source.line`, { source: sourceName(t, one.source), date: formatShortDateTime(one.last_read_at, locale), count: one.servers, installations: one.installations })
                    : t(`${K}source.neverRead`, { source: sourceName(t, one.source) })}
                </div>
              ))}
            </Box>
          )}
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
          {kad && <KadProgress kad={kad} done={ended} onClose={() => setKnownPass(lastPass?.id ?? null)} />}
          {hasToolbar && (
            <Box sx={toolbarSx(chosen.length > 0)}>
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
                  {kadProblem && <Box component="span" role="status" sx={{ flex: '1 1 0', minWidth: 240, fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${K}kad.problem.${kadProblem}`)}</Box>}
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
                  {!only && summary.sources.length > 1 && !inGroups && (
                    <Select
                      variant="standard"
                      displayEmpty
                      value={picked}
                      onChange={(event) => { setSource(event.target.value); firstPages(); }}
                      SelectDisplayProps={{ 'aria-label': t(`${K}source.label`) } as React.HTMLAttributes<HTMLDivElement>}
                      sx={{ width: 150 }}
                    >
                      <MenuItem value="" sx={drawerMenuItemSx}>{t(`${K}source.all`)}</MenuItem>
                      {summary.sources.map((read) => <MenuItem key={read.source} value={read.source} sx={drawerMenuItemSx}>{sourceName(t, read.source)}</MenuItem>)}
                    </Select>
                  )}
                  {tab === 'to_decide' && (suggestedByKad > 0 || suggestedOnly) && (
                    <FormControlLabel
                      control={<Checkbox size="small" checked={suggestedOnly} onChange={(event) => { setSuggestedOnly(event.target.checked); firstPages(); }} />}
                      label={t(`${K}kad.suggestedOnly`)}
                      slotProps={{ typography: { sx: { fontSize: 13 } } }}
                    />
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
              {inGroups && chosen.length === 0 && <Box component="span" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${K}groups.hint`)}</Box>}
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
          onNewApplication={(name, editor) => setAsking({ ask: 'application', rows: asking.rows, name, editor })}
          onPick={(target) => linkTo(asking.rows, target)}
        />
      )}
      {asking?.ask === 'application' && (
        <NewApplicationDialog
          rows={asking.rows}
          name={asking.name}
          editor={asking.editor}
          onClose={() => setAsking(null)}
          onCreated={(target) => linkTo(asking.rows, target, true)}
        />
      )}
      {asking?.ask === 'server' && (
        <ServerPicker
          name={asking.row.name}
          title={t(`${K}picker.serverTitle`, { name: asking.row.name })}
          subtitle={osText(asking.row.os) || undefined}
          searchLabel={t(`${K}picker.searchServer`)}
          proposals={serverProposals(t, asking.row)}
          newLabel={t(`${K}proposal.newServer`)}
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
          source={only}
          onClose={() => setDialog(null)}
          onApplied={() => {
            forget();
            void refresh(true);
            // The records and what is read from them.
            void queryClient.invalidateQueries({ predicate: ({ queryKey }) => /^(asset|technolog|vulnerabilit|application)/.test(String(queryKey[0])) });
          }}
        />
      )}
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
        maxSize={{ bytes: FILE_MAX_MB * 1024 * 1024, message: t(`${K}file.tooLarge`, { max: FILE_MAX_MB }) }}
        summary={(report) => [
          t(`${K}file.${report.dryRun ? 'checked' : 'loaded'}`, { count: report.total }),
          (report.unchanged ?? 0) > 0 && t(`${K}file.known`, { count: report.unchanged }),
        ].filter(Boolean).join(' ')}
        onImported={readAgain}
      />
    </Box>
  );
}
