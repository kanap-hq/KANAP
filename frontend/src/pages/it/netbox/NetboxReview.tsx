import React from 'react';
import { Alert, Box, Button, Link, TextField, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import {
  netboxApi,
  type NetboxAssetRef,
  type NetboxDecision,
  type NetboxPlanRow,
  type NetboxRecordRow,
  type NetboxRecordState,
  type NetboxStatus,
} from '../../../api/endpoints/netbox';
import { KanapDialog, StatusDot, WorkingLabel } from '../../../components/design';
import { useNotify } from '../../../components/notify/NotifyProvider';
import PageHeader from '../../../components/PageHeader';
import useDebouncedValue from '../../../hooks/useDebouncedValue';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDateTime } from '../../../lib/dateFormat';
import { getApiErrorCode } from '../../../utils/apiErrorMessage';
import WorkspaceTabs from '../../portfolio/workspace/WorkspaceTabs';
import { K, skippedText, sourceName } from '../inventory/inventoryText';
import { Empty, KeysLegend, toolbarSx } from '../inventory/reviewParts';
import ReviewTable, { type ReviewAction, type ReviewColumn, type ReviewRow, type ReviewSection } from '../inventory/ReviewTable';
import ServerPicker from '../inventory/ServerPicker';
import SetAsideGroups from '../inventory/SetAsideGroups';
import { useReviewKeys } from '../inventory/useReviewKeys';
import { useCursorAmong, useRowCursor } from '../inventory/useRowCursor';
import NetboxApplyDialog from './NetboxApplyDialog';
import NetboxLinkedList from './NetboxLinkedList';
import { planRow, recordRow, type NetboxWords } from './netboxRows';
import { netboxErrorText, previewFailureText, rowKey, syncFailureText, syncResultColor, useNoticeText } from './netboxText';
import { useNetboxReview } from './useNetboxReview';
import { useNetboxStatus } from './useNetboxStatus';

const N = 'pages.netbox.';
const LIMIT = 50;
/** The records of a state the server gives at once. */
const RECORDS_MAX = 200;
const SETTINGS = '/it/settings/netbox';

type Tab = 'to_decide' | 'ready' | 'set_aside' | 'linked';
const TABS: readonly Tab[] = ['to_decide', 'ready', 'set_aside', 'linked'];
const COLUMNS: readonly ReviewColumn[] = ['source', 'proposal', 'reason'];

/** A line of the lists. `held`: its gestures wait for Apply, because the plan can take a decision on it. */
type Item = { plan?: NetboxPlanRow; record?: NetboxRecordRow; held: boolean; row: ReviewRow };

const nameMatches = (needle: string) => (row: NetboxPlanRow | NetboxRecordRow) => !needle || [
  row.external_name,
  row.asset?.name,
  row.asset?.asset_reference,
  ...row.candidates.flatMap(({ name, asset_reference }) => [name, asset_reference]),
].some((value) => (value ?? '').toLowerCase().includes(needle));

/** When Netbox was last synchronised, and what came of it. */
function SourceLine({ status }: { status: NetboxStatus }) {
  const { t } = useTranslation(['it', 'errors']);
  const theme = useTheme();
  const locale = useLocale();
  const notice = useNoticeText();
  const { sync } = status;
  const at = sync.finished_at || sync.started_at;
  const more = [syncFailureText(sync, t), ...(sync.warnings ?? []).map((warning) => notice(warning))].filter(Boolean);
  const said = [
    sync.duration_ms != null && t(`${N}strip.seconds`, { count: Math.max(1, Math.round(sync.duration_ms / 1000)) }),
    sync.counts && t(`${N}strip.createdCount`, { count: sync.counts.create }),
    sync.counts && t(`${N}strip.updatedCount`, { count: sync.counts.update }),
  ].filter(Boolean);
  return (
    <Box sx={{ mt: -1.5, fontSize: 13, color: 'kanap.text.secondary' }}>
      {!at ? t(`${N}review.never`) : (
        <>
          {t(`${N}review.line`, { date: formatShortDateTime(at, locale) })}{' '}
          <StatusDot color={syncResultColor(sync.status, theme.palette.mode)} sx={{ mx: 0.5, verticalAlign: 'middle' }} />
          {[t(`${N}syncStatus.${sync.status}`), ...said].join(' · ')}
        </>
      )}
      {more.map((text) => <div key={text}>{text}</div>)}
      {(status.review_pending ?? 0) > 0 && sync.status !== 'running' && <div>{t(`${N}reviewPending`, { count: status.review_pending })}</div>}
    </Box>
  );
}

/**
 * The Netbox objects, in the lists of the inventory import. The decisions are held here until Apply,
 * which writes what the plan lists and nothing else. Two gestures concern a record of an earlier run
 * that no plan can take: retiring its asset, which writes at once and says so, and leaving it aside
 * (or taking it back), which touches no asset.
 */
export default function NetboxReview({ initial, sources }: { initial: NetboxStatus; sources: React.ReactNode }) {
  const { t } = useTranslation(['it', 'errors', 'common']);
  const notify = useNotify();
  const queryClient = useQueryClient();
  const notice = useNoticeText();
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const asked = searchParams.get('list') as Tab | null;
  const tab: Tab = asked && TABS.includes(asked) ? asked : 'to_decide';

  // Read here, with the plan: a run that starts and the plan it takes leave in the same render.
  const status = useNetboxStatus().data ?? initial;
  const running = status.sync.status === 'running';
  const review = useNetboxReview({ ready: status.enabled && !running });
  const { preview, decisions, labels, read, refusal, setRefusal } = review;
  const plan = preview?.ok ? preview : null;

  const [typed, setTyped] = React.useState('');
  const q = useDebouncedValue(typed.trim(), 250);
  const [reason, setReason] = React.useState<string | null>(null);
  const [turned, setTurned] = React.useState<{ q: string; pages: Record<string, number> }>({ q: '', pages: {} });
  // Another search starts at its first page, from its first request.
  const pages = React.useMemo(() => (turned.q === q ? turned.pages : {}), [q, turned]);
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set());
  const [choosing, setChoosing] = React.useState<string | null>(null);
  const [retiring, setRetiring] = React.useState<NetboxRecordRow | null>(null);
  const [writing, setWriting] = React.useState(false);
  const [applying, setApplying] = React.useState(false);
  const [applyOpen, setApplyOpen] = React.useState(false);
  const [applyError, setApplyError] = React.useState<string | null>(null);
  const cursor = useRowCursor();
  const { current, setCurrent } = cursor;

  // ---------- The records of the earlier synchronisations ----------
  const records = (state: NetboxRecordState, params: { q?: string; page: number; limit: number }) => ({
    queryKey: ['netbox-records', state, params.q ?? '', params.page, params.limit],
    queryFn: () => netboxApi.listRecords({ state, ...params }),
    placeholderData: keepPreviousData,
  });
  const paged = (key: string) => ({ ...(q ? { q } : {}), page: pages[key] ?? 1, limit: LIMIT });
  const ambiguousQuery = useQuery({ ...records('ambiguous', { page: 1, limit: RECORDS_MAX }), enabled: status.records.ambiguous > 0 });
  const errorQuery = useQuery({ ...records('error', { page: 1, limit: RECORDS_MAX }), enabled: status.records.error > 0 });
  const missingQuery = useQuery({ ...records('missing', paged('missing')), enabled: tab === 'to_decide' && status.records.missing > 0 });
  const ignoredQuery = useQuery({ ...records('ignored', paged('ignored')), enabled: tab === 'set_aside' && reason === 'ignored' });
  const recordsOf = (state: 'ambiguous' | 'error' | 'missing', query: { data?: { items: NetboxRecordRow[] } }) => (
    status.records[state] > 0 ? query.data?.items : undefined
  );
  const ambiguousRecords = recordsOf('ambiguous', ambiguousQuery);
  const errorRecords = recordsOf('error', errorQuery);
  const missingRecords = recordsOf('missing', missingQuery);
  const refreshRecords = React.useCallback(() => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['netbox-status'] }),
    queryClient.invalidateQueries({ queryKey: ['netbox-records'] }),
  ]), [queryClient]);

  // The end of a run: the assets have changed, and the next batch is read by itself.
  const wasRunning = React.useRef(running);
  React.useEffect(() => {
    if (wasRunning.current && !running) {
      void refreshRecords();
      void queryClient.invalidateQueries({ predicate: ({ queryKey }) => /^asset/.test(String(queryKey[0])) });
      // A plan made before that run says what is no longer to do.
      if (preview) read();
    }
    wasRunning.current = running;
  }, [preview, queryClient, read, refreshRecords, running]);

  // ---------- The lists ----------
  const lists = React.useMemo(() => {
    const words: NetboxWords = { t, notice };
    const decided = new Map(decisions.map((decision) => [rowKey(decision), decision]));
    // A decision just taken back leaves with the plan that knew it.
    const objects = (plan?.rows ?? []).filter((row) => !row.decision || decided.has(rowKey(row)));
    const planned = new Map(objects.map((row) => [rowKey(row), row]));
    const remaining = plan?.batch?.remaining ?? 0;
    const failedBefore = (errorRecords ?? []).filter((record) => planned.get(rowKey(record))?.action !== 'ambiguous');
    const failedKeys = new Set(failedBefore.map(rowKey));

    const ofPlan = (row: NetboxPlanRow): Item => {
      const key = rowKey(row);
      return { plan: row, held: true, row: planRow(row, key, words, decided.get(key) ?? null, labels[key]) };
    };
    const ofRecord = (record: NetboxRecordRow, fixed?: ReviewAction[], after?: string): Item => {
      const row = planned.get(rowKey(record));
      const held = !fixed && !!plan && (!!row || remaining > 0);
      const actions: ReviewAction[] = fixed ?? (held && row?.matched_by !== 'link' ? ['choose', 'set_aside'] : ['set_aside']);
      return { record, plan: row, held, row: recordRow(record, `record:${record.id}`, words, actions, { after, plan: row }) };
    };

    const undecided = objects.filter((row) => !decided.has(rowKey(row)));
    // While Netbox is read, what it will say anyway is not shown twice.
    const recorded = review.reading ? [] : (ambiguousRecords ?? []).filter((record) => !planned.has(rowKey(record)) && !decided.has(rowKey(record)));
    const action = (row: NetboxPlanRow) => decided.get(rowKey(row))?.action;
    return {
      ambiguous: [...undecided.filter((row) => row.action === 'ambiguous').map(ofPlan), ...recorded.map((record) => ofRecord(record))],
      errors: (review.reading ? [] : failedBefore).filter((record) => !decided.has(rowKey(record)))
        .map((record) => ofRecord(record, undefined, planned.has(rowKey(record)) ? t(`${N}review.retriedNext`) : undefined)),
      created: objects.filter((row) => action(row) === 'create' || (!action(row) && row.action === 'create' && !failedKeys.has(rowKey(row)))).map(ofPlan),
      updated: objects.filter((row) => action(row) === 'link' || (!action(row) && row.action === 'update' && !failedKeys.has(rowKey(row)))).map(ofPlan),
      left: objects.filter((row) => action(row) === 'ignore').map(ofPlan),
      gone: (plan?.missing ?? []).map((record) => ofRecord(record, [], t(`${N}review.goneNext`))),
      retried: undecided.filter((row) => failedKeys.has(rowKey(row)) && (row.action === 'create' || row.action === 'update')).length,
    };
  }, [ambiguousRecords, decisions, errorRecords, labels, notice, plan, review.reading, t]);

  const setPage = (key: string, page: number) => { setTurned({ q, pages: { ...pages, [key]: page } }); setCurrent(null); };
  const needle = q.toLowerCase();
  /** A list held here, filtered and cut into pages here. `total`: more than what this batch lists. */
  const local = (key: string, all: Item[], label: string, { total = 0, hint }: { total?: number; hint?: string } = {}): ReviewSection & { items: Item[] } => {
    const matches = nameMatches(needle);
    const found = all.filter((item) => matches((item.plan ?? item.record)!));
    const page = Math.min(pages[key] ?? 1, Math.max(1, Math.ceil(found.length / LIMIT)));
    const items = found.slice((page - 1) * LIMIT, page * LIMIT);
    return {
      key, hint, items, rows: items.map(({ row }) => row), total: found.length, page, limit: LIMIT, onPage: (next) => setPage(key, next),
      label: t(label, { n: !needle && total > all.length && (plan?.batch?.remaining ?? 0) > 0 ? `${found.length} / ${total}` : found.length }),
    };
  };
  const remote = (key: string, found: NetboxRecordRow[] | undefined, total: number, label: string, actions: ReviewAction[]): ReviewSection & { items: Item[] } => {
    const items = (found ?? []).map((record): Item => ({ record, held: false, row: recordRow(record, `record:${record.id}`, { t, notice }, record.asset && !record.seen_by_glpi ? actions : actions.filter((action) => action !== 'retire')) }));
    return { key, items, rows: items.map(({ row }) => row), total, page: pages[key] ?? 1, limit: LIMIT, onPage: (next) => setPage(key, next), label };
  };
  const missingTotal = missingRecords ? missingQuery.data?.total ?? 0 : 0;
  // The rows are memoized one by one: a render redraws only those that changed.
  const sections = tab === 'to_decide' ? [
    local('ambiguous', lists.ambiguous, `${N}preview.sections.ambiguous`),
    local('errors', lists.errors, `${N}review.errors`),
    remote('missing', missingRecords, missingTotal, t(`${N}preview.sections.missing`, { n: missingTotal }), ['retire', 'set_aside']),
  ] : tab === 'ready' ? [
    local('created', lists.created, `${N}preview.sections.created`, { total: plan?.counts.create, hint: t(`${N}preview.hints.created`) }),
    local('updated', lists.updated, `${N}preview.sections.updated`, { total: plan?.counts.update, hint: t(`${N}preview.hints.updated`) }),
    local('gone', lists.gone, `${N}review.gone`),
  ] : tab === 'set_aside' && reason === 'ignored' ? [
    local('left', lists.left, `${N}review.leftNext`),
    remote('ignored', ignoredQuery.data?.items, ignoredQuery.data?.total ?? 0, '', ['take_back']),
  ] : [];
  const items = new Map(sections.flatMap((section) => section.items.map((item) => [item.row.key, item] as const)));
  const orderText = Array.from(items.keys()).join('\n');
  const order = React.useMemo(() => (orderText ? orderText.split('\n') : []), [orderText]);
  const loading = review.busy || missingQuery.isFetching || ignoredQuery.isFetching;
  const { move, leave } = useCursorAmong(cursor, { rootRef, order, loading });
  React.useEffect(() => { setCurrent(null); }, [q, setCurrent]);

  const openTab = (next: string) => {
    setSearchParams({ source: 'netbox', ...(next === 'to_decide' ? {} : { list: next }) }, { replace: true });
    setTyped('');
    setReason(null);
    setSelected(new Set());
    setRefusal(null);
    setTurned({ q: '', pages: {} });
    setCurrent(null);
  };

  // ---------- The gestures ----------
  const failure = (error: unknown, fallback: string) => netboxErrorText(error, t, t(`${N}messages.${fallback}`));
  const going = (chosen: Item[]) => {
    const keys = new Set(chosen.map(({ row }) => row.key));
    leave(keys);
    setSelected((before) => new Set(Array.from(before).filter((key) => !keys.has(key))));
  };
  /** "par-esx-01: accepted", or "3 accepted". */
  const said = (key: string, chosen: Item[], values: Record<string, string> = {}) => (
    chosen.length === 1 ? t(`${K}done.${key}`, { name: chosen[0].row.name, ...values }) : t(`${K}done.${key}`, { count: chosen.length, ...values })
  );
  const objectOf = ({ plan: row, record }: Item) => {
    const { external_type, external_id } = (row ?? record)!;
    return { external_type, external_id };
  };
  const hold = (chosen: Item[], of: (item: Item) => Pick<NetboxDecision, 'action'> & { asset?: NetboxAssetRef }, message: string) => {
    if (chosen.length === 0) return;
    going(chosen);
    const names: Record<string, NetboxAssetRef> = {};
    review.decide(chosen.map((item) => {
      const { action, asset } = of(item);
      const decision: NetboxDecision = { ...objectOf(item), action };
      if (asset) { decision.asset_id = asset.id; names[rowKey(decision)] = asset; }
      return decision;
    }), names);
    notify({ message, undo: review.undo });
  };
  /** A change to the records themselves: made one after the other, at once. */
  const write = async (chosen: Item[], send: (record: NetboxRecordRow) => Promise<NetboxRecordRow>, message: (last: NetboxRecordRow | null) => string) => {
    setRefusal(null);
    setWriting(true);
    going(chosen);
    review.forget();
    let last: NetboxRecordRow | null = null;
    try {
      for (const { record } of chosen) last = await send(record!);
      notify({ message: message(last) });
    } catch (error) {
      setRefusal(failure(error, 'actionFailed'));
    } finally {
      review.replan();
      await refreshRecords();
      setWriting(false);
    }
  };
  const setAside = async (chosen: Item[]) => {
    const recorded = chosen.filter(({ held }) => !held);
    const held = chosen.filter((item) => item.held);
    if (recorded.length > 0) await write(recorded, (record) => netboxApi.resolveRecord(record.id, { action: 'ignore' }), () => said('setAside', recorded));
    hold(held, () => ({ action: 'ignore' }), said('setAside', held));
  };
  const skipped = (chosen: Item[], reasonOf: (item: Item) => string) => (
    setRefusal(skippedText(t, chosen.map((item) => ({ id: item.row.key, reason: reasonOf(item) }))))
  );
  const act = (action: ReviewAction, chosen: Item[]) => {
    if (writing || chosen.length === 0) return;
    const able = chosen.filter(({ row }) => row.actions.includes(action));
    const others = chosen.filter((item) => !able.includes(item));
    if (action === 'choose') { if (able.length === 1) setChoosing(able[0].row.key); return; }
    if (action === 'retire') { setRetiring(able[0]?.record ?? null); return; }
    setRefusal(null);
    if (action === 'accept') {
      hold(able, ({ plan: row }) => ({ action: 'link', asset: row!.candidates[0] }), said('accepted', able));
      skipped(others, ({ plan: row }) => ((row?.candidates.length ?? 0) > 1 ? 'several_candidates' : 'no_candidate'));
    } else if (action === 'set_aside') {
      void setAside(able);
    } else {
      // What an earlier run left aside is taken back at once, what waits for Apply here.
      const recorded = tab === 'set_aside' ? able.filter(({ held }) => !held) : [];
      const held = able.filter((item) => !recorded.includes(item));
      if (held.length > 0) {
        going(held);
        review.takeBack(held.map((item) => rowKey(objectOf(item))));
        notify({ message: said('takenBack', held), undo: review.undo });
      }
      if (recorded.length > 0) void write(recorded, (record) => netboxApi.unignoreRecord(record.id), (last) => (recorded.length === 1 && notice(last?.message)) || said('takenBack', recorded));
      skipped(others, () => 'not_decided');
    }
  };
  const latest = React.useRef({ act, items });
  latest.current = { act, items };
  const onRowAction = React.useCallback((action: ReviewAction, key: string) => {
    const item = latest.current.items.get(key);
    if (!item) return;
    setCurrent(key);
    latest.current.act(action, [item]);
  }, [setCurrent]);
  const onSelectAll = React.useCallback((keys: string[], chosen: boolean) => setSelected((before) => {
    const next = new Set(before);
    keys.forEach((key) => { if (chosen) next.add(key); else next.delete(key); });
    return next;
  }), []);
  const onSelect = React.useCallback((key: string, chosen: boolean) => onSelectAll([key], chosen), [onSelectAll]);

  useReviewKeys({
    rootRef,
    enabled: tab !== 'linked',
    onMove: move,
    onAction: (action) => {
      const actions = current === null ? undefined : items.get(current)?.row.actions;
      const wanted = action === 'choose' && actions && !actions.includes('choose') ? 'take_back' : action;
      if (current !== null && actions?.includes(wanted)) onRowAction(wanted, current);
    },
    onUndo: review.undo,
  });

  const retire = async () => {
    const item = Array.from(items.values()).find(({ record }) => record?.id === retiring?.id);
    if (item) await write([item], (record) => netboxApi.retireAsset(record.id), () => t(`${N}review.retired`, { name: retiring?.asset?.name ?? item.row.name }));
    setRetiring(null);
  };

  const apply = async () => {
    if (!plan) return;
    setApplying(true);
    setApplyError(null);
    try {
      // The run writes only what this plan listed: every row of it, whatever the search shows.
      const next = await netboxApi.startSync({
        decisions,
        reviewed: plan.rows.map(({ external_type, external_id }) => ({ external_type, external_id })),
      });
      setApplyOpen(false);
      // The run first: Netbox is read again when it is over, not now.
      queryClient.setQueryData(['netbox-status'], next);
      review.clear();
      setSelected(new Set());
      void queryClient.invalidateQueries({ queryKey: ['netbox-records'] });
    } catch (error) {
      if (getApiErrorCode(error as Parameters<typeof getApiErrorCode>[0]) === 'NETBOX_SYNC_RUNNING') {
        setApplyOpen(false);
        notify({ message: t(`${N}messages.alreadyRunning`), tone: 'info' });
        await refreshRecords();
      } else setApplyError(failure(error, 'syncFailed'));
    } finally {
      setApplying(false);
    }
  };

  // ---------- The screen ----------
  const matches = plan?.saved_matches;
  // Nothing matched: everything is out of scope, and applying would only open the automatic runs.
  const unmatched = !!matches && (matches.roles === 0 || matches.sites === 0);
  // An older server would write every object, listed or not, and say nothing about it.
  const serverTooOld = !!plan && plan.batch === undefined;
  const ready = lists.created.length + lists.updated.length + lists.gone.length;
  const toDecide = lists.ambiguous.length + lists.errors.length + (status.records.missing ?? 0);
  const skippedByReason = plan ? plan.skipped_by_reason ?? plan.rows.reduce<Record<string, number>>((counts, row) => (
    row.action === 'skipped' && !row.decision ? { ...counts, [row.skip_reason ?? 'ignored']: (counts[row.skip_reason ?? 'ignored'] ?? 0) + 1 } : counts
  ), {}) : {};
  const reasons = { ...skippedByReason, ignored: (status.records.ignored ?? 0) + lists.left.length };
  const setAsideCount = Object.values(reasons).reduce((sum, count) => sum + count, 0);
  const canApply = !!plan && !unmatched && !serverTooOld && !running;
  const applyButton = (
    <Button variant="action-primary" disabled={!canApply} onClick={() => { setApplyError(null); setApplyOpen(true); }}>
      {ready > 0 ? t(`${K}actions.apply`, { count: ready }) : t(`${N}preview.apply`)}
    </Button>
  );
  const chosen = Array.from(selected).flatMap((key) => items.get(key) ?? []);
  const rowsShown = items.size > 0;
  const offersApply = tab === 'to_decide' && canApply && !review.busy && !rowsShown && !q && ready + lists.left.length > 0;
  const bulk = (action: ReviewAction, label: string) => (
    <Button variant="action" size="small" disabled={writing} onClick={() => act(action, chosen)}>{t(`${K}actions.${label}`)}</Button>
  );
  const table = (
    <ReviewTable
      ariaLabel={t(`${K}tabs.label`)}
      sections={sections}
      current={current}
      onCurrent={setCurrent}
      selected={selected}
      onSelect={onSelect}
      onSelectAll={onSelectAll}
      onAction={onRowAction}
      columns={COLUMNS}
    />
  );
  const searches = tab === 'ready' || tab === 'to_decide' ? rowsShown || !!typed : tab === 'set_aside' && reason === 'ignored';
  const hasToolbar = tab !== 'linked' && (searches || chosen.length > 0);

  /** The objects out of scope: Netbox gives their number and the first names. */
  const outOfScope = (of: string) => {
    const names = plan?.skipped_names?.[of] ?? plan?.rows.filter((row) => row.action === 'skipped' && row.skip_reason === of).map(({ external_name }) => external_name ?? '') ?? [];
    const more = (skippedByReason[of] ?? 0) - names.length;
    return (
      <Box sx={{ fontSize: 13 }}>
        {names.map((name, index) => <div key={index}>{name.trim() ? name : t(`${N}records.unnamed`)}</div>)}
        {names.length > 0 && more > 0 && <Box sx={{ color: 'kanap.text.tertiary' }}>{t(`${N}preview.skippedMore`, { count: more })}</Box>}
        {of !== 'unnamed' && <Link component={RouterLink} to={SETTINGS} sx={{ display: 'inline-block', mt: 0.75 }}>{t(`${N}preview.noMatches.open`)}</Link>}
      </Box>
    );
  };

  const body = () => {
    if (tab === 'linked') return <NetboxLinkedList />;
    if (tab === 'set_aside') {
      return (
        <SetAsideGroups
          reasons={{ servers: reasons, software: {} }}
          labelOf={(of) => t(`${N}skipReason.${of}`, { defaultValue: of })}
          open={reason}
          onOpen={(next) => { setReason(next); setTyped(''); setSelected(new Set()); setTurned({ q: '', pages: {} }); setCurrent(null); }}
        >
          {reason !== 'ignored' ? reason && outOfScope(reason) : rowsShown ? table : !ignoredQuery.data ? null : <Empty>{t(`${K}empty.noMatch`)}</Empty>}
        </SetAsideGroups>
      );
    }
    if (rowsShown) return table;
    if (q) return <Empty>{t(`${K}empty.noMatch`)}</Empty>;
    // Nothing is said of the lists before Netbox has answered.
    if (!plan || unmatched || loading) return null;
    if (tab === 'ready') return <Empty>{t(`${K}empty.ready`)}</Empty>;
    return offersApply ? <Empty action={applyButton}>{t(`${K}empty.allDecided`)}</Empty> : <Empty>{t(`${N}review.nothing`)}</Empty>;
  };

  const target = choosing === null ? undefined : items.get(choosing);
  const targetRow = target?.plan ?? target?.record;
  const matchedKey = !matches || (matches.roles === 0 && matches.sites === 0) ? 'none' : matches.roles === 0 ? 'roles' : 'sites';

  return (
    <Box ref={rootRef}>
      <PageHeader
        title={t(`${K}title`)}
        actions={(
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button variant="action" component={RouterLink} to={SETTINGS}>{t(`${N}tabs.mappings`)}</Button>
            <Button variant="action" disabled={!status.enabled || running || review.busy} aria-busy={review.readingAgain || undefined} onClick={read}>
              <WorkingLabel working={review.readingAgain}>{t(`${N}review.read`)}</WorkingLabel>
            </Button>
            {!offersApply && applyButton}
          </Box>
        )}
      />
      {sources}
      <SourceLine status={status} />
      <WorkspaceTabs
        ariaLabel={t(`${K}tabs.label`)}
        activeTab={tab}
        onTabChange={openTab}
        tabs={[
          { key: 'to_decide', label: t(`${K}tabs.to_decide`, { count: toDecide }) },
          { key: 'ready', label: t(`${K}tabs.ready`, { count: ready }) },
          { key: 'set_aside', label: t(`${K}tabs.set_aside`, { count: setAsideCount }) },
          { key: 'linked', label: t(`${N}review.linked`, { count: status.records.linked ?? 0 }) },
        ]}
      />
      <Box sx={{ display: 'grid', gap: 1, justifyItems: 'start', '&:not(:empty)': { mb: 1.5 } }}>
        {!status.enabled && <Alert severity="info">{t(`${N}disabledHint`)}</Alert>}
        {running && <Typography role="status" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${N}runningHint`)}</Typography>}
        {review.reading && !running && <Typography role="status" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${N}review.reading`, { source: sourceName(t, 'netbox') })}</Typography>}
        {preview && !preview.ok && <Alert severity="error">{previewFailureText(preview, t)}</Alert>}
        {serverTooOld && <Alert severity="error">{t(`${N}preview.serverTooOld`)}</Alert>}
        {unmatched && (
          <Alert severity="warning" action={<Button variant="action" component={RouterLink} to={SETTINGS} sx={{ whiteSpace: 'nowrap' }}>{t(`${N}preview.noMatches.open`)}</Button>}>
            {t(`${N}preview.noMatches.${matchedKey}`)}
          </Alert>
        )}
        {plan?.message && !unmatched && <Alert severity="info">{plan.code ? t(`${N}previewNotices.${plan.code}`, { defaultValue: plan.message }) : plan.message}</Alert>}
        {refusal && <Alert severity="warning" onClose={() => setRefusal(null)}>{refusal}</Alert>}
      </Box>
      {hasToolbar && (
        <Box sx={toolbarSx(chosen.length > 0)}>
          {chosen.length > 0 ? (
            <>
              <Box component="span" role="status" sx={{ fontSize: 13 }}>{t(`${K}selected`, { count: chosen.length })}</Box>
              {tab === 'to_decide' && bulk('accept', 'accept')}
              {tab !== 'to_decide' && bulk('take_back', 'takeBack')}
              {tab !== 'set_aside' && bulk('set_aside', 'setAside')}
            </>
          ) : searches && (
            <TextField
              variant="standard"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              placeholder={t(`${N}review.searchPlaceholder`)}
              inputProps={{ 'aria-label': t(`${K}search`) }}
              sx={{ width: 220 }}
            />
          )}
          {tab === 'to_decide' && rowsShown && <Box sx={{ ml: 'auto' }}><KeysLegend /></Box>}
        </Box>
      )}
      {body()}

      {target && targetRow && (
        <ServerPicker
          name={target.row.name}
          title={t(`${N}review.pickerTitle`, { name: target.row.name })}
          searchLabel={t(`${N}review.pickerSearch`)}
          proposals={targetRow.candidates.map((asset) => ({ asset: { id: asset.id, name: asset.name, reference: asset.asset_reference }, detail: asset.asset_reference ?? '' }))}
          clusters
          newLabel={t(`${N}review.newAsset`)}
          onClose={() => setChoosing(null)}
          onPick={({ id, name, reference }) => {
            setChoosing(null);
            hold([target], () => ({ action: 'link', asset: { id, name, asset_reference: reference } }), said('chosen', [target], { target: name }));
          }}
          onCreate={target.plan?.action === 'create' ? undefined : () => {
            setChoosing(null);
            hold([target], () => ({ action: 'create' }), said('chosen', [target], { target: t(`${N}review.newAsset`) }));
          }}
        />
      )}
      <KanapDialog
        open={!!retiring}
        title={t(`${N}retire.title`)}
        onClose={() => setRetiring(null)}
        onSave={() => { void retire(); }}
        saveLabel={t(`${N}retire.confirm`)}
        saveVariant="action-danger"
        saveLoading={writing}
      >
        <Typography variant="body2">{t(`${N}retire.body`, { name: retiring?.asset?.name || retiring?.external_name || '' })}</Typography>
        <Typography variant="body2" sx={{ mt: 1 }}>{t(`${N}review.atOnce`)}</Typography>
      </KanapDialog>
      {applyOpen && plan && (
        <NetboxApplyDialog
          preview={plan}
          retried={lists.retried}
          updating={review.busy}
          blocked={!canApply || review.failed}
          applying={applying}
          error={applyError}
          onApply={() => { void apply(); }}
          onClose={() => setApplyOpen(false)}
        />
      )}
    </Box>
  );
}
