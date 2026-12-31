import React from 'react';
import { Alert, Box, Button, Link, TextField, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
  type NetboxSubLocationChange,
} from '../../../api/endpoints/netbox';
import { StatusDot, WorkingLabel } from '../../../components/design';
import { useNotify } from '../../../components/notify/NotifyProvider';
import useDebouncedValue from '../../../hooks/useDebouncedValue';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDateTime } from '../../../lib/dateFormat';
import { getApiErrorCode } from '../../../utils/apiErrorMessage';
import {
  ChangeGroup, ChangeRow, Changes, Empty, Fold, IMPORT_WIDTH, ImportHeader, More, Nothing, Questions, ResultLine, Section, SourceText,
  type Answer, type Change, type Question,
} from '../inventory/importParts';
import { K, sourceName } from '../inventory/inventoryText';
import ServerPicker from '../inventory/ServerPicker';
import SetAsideGroups from '../inventory/SetAsideGroups';
import { ROWS_LIMIT, useRows } from '../inventory/useRows';
import NetboxLinkedList from './NetboxLinkedList';
import { AssetName, Diffs, firstValues, nameOf, typeOf } from './netboxRows';
import { DECISION_NOTICE_CODES, netboxErrorText, previewFailureText, rowKey, syncFailureText, syncResultColor, useNoticeText } from './netboxText';
import { useNetboxReview } from './useNetboxReview';
import { useNetboxStatus } from './useNetboxStatus';

const N = 'pages.netbox.';
/** The records of a state the server gives at once. */
const RECORDS_MAX = 200;
const WARNINGS_SHOWN = 20;
const SETTINGS = '/it/settings/netbox';
/** The assets kept although Netbox no longer lists them, among what is left aside. */
const KEPT = 'kept_as_is';
/** More candidates than this are read in the window. */
const CANDIDATES_SHOWN = 3;

const idOf = ({ id }: { id: string }) => id;
type NetboxObject = Pick<NetboxDecision, 'external_type' | 'external_id'>;
/** What the window asks about. */
type Asking = { object: NetboxObject; row: NetboxPlanRow | NetboxRecordRow; settled: boolean };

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
  const more = Array.from(new Set([syncFailureText(sync, t), ...(sync.warnings ?? []).map((warning) => notice(warning))].filter(Boolean)));
  const said = [
    sync.duration_ms != null && t(`${N}strip.seconds`, { count: Math.max(1, Math.round(sync.duration_ms / 1000)) }),
    sync.counts && t(`${N}strip.createdCount`, { count: sync.counts.create }),
    sync.counts && t(`${N}strip.updatedCount`, { count: sync.counts.update }),
  ].filter(Boolean);
  return (
    <SourceText>
      {!at ? t(`${N}review.never`) : (
        <>
          {t(`${N}review.line`, { date: formatShortDateTime(at, locale) })}{' '}
          <StatusDot color={syncResultColor(sync.status, theme.palette.mode)} sx={{ mx: 0.5, verticalAlign: 'middle' }} />
          {[t(`${N}syncStatus.${sync.status}`), ...said].join(' · ')}
        </>
      )}
      {more.slice(0, WARNINGS_SHOWN).map((text) => <div key={text}>{text}</div>)}
      {more.length > WARNINGS_SHOWN && <div>{t(`${K}apply.andMore`, { count: more.length - WARNINGS_SHOWN })}</div>}
    </SourceText>
  );
}

/**
 * Netbox, on the screen of the inventory import: what Kadratis asks, what will change, what is left
 * aside. One button writes what the screen lists and nothing else. What concerns no asset (ignoring
 * an object, keeping an asset that Netbox no longer lists) is kept as it is answered.
 */
export default function NetboxReview({ initial, sources }: { initial: NetboxStatus; sources: React.ReactNode }) {
  const { t } = useTranslation(['it', 'errors', 'common']);
  const notify = useNotify();
  const queryClient = useQueryClient();
  const notice = useNoticeText();
  const [searchParams] = useSearchParams();
  const asked = searchParams.get('list');

  // Read here, with the plan: a run that starts and the plan it takes leave in the same render.
  const status = useNetboxStatus().data ?? initial;
  const running = status.sync.status === 'running';
  const review = useNetboxReview({ ready: status.enabled && !running });
  const { preview, decisions, labels, read, refusal, setRefusal } = review;
  const plan = preview?.ok ? preview : null;
  // Netbox lists their object again, or another object took their asset: neither a question nor an asset to retire.
  const inUse = new Set(plan?.back);
  const retire = review.retire.filter(({ id }) => !inUse.has(id));

  const [typed, setTyped] = React.useState('');
  const q = useDebouncedValue(typed.trim(), 250);
  const [asideOpen, setAsideOpen] = React.useState(asked === 'set_aside');
  const [linkedOpen, setLinkedOpen] = React.useState(asked === 'linked');
  const [reason, setReason] = React.useState<string | null>(null);
  /** How far each list held here is unfolded, for one search. */
  const [unfolded, setUnfolded] = React.useState<{ q: string; shown: Record<string, number> }>({ q: '', shown: {} });
  const [asking, setAsking] = React.useState<Asking | null>(null);
  /** The rows answered at once and not read again yet. */
  const [leaving, setLeaving] = React.useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = React.useState(false);
  /** The button was pressed: the rows it was pressed on, until the plan with the last answers is there. */
  const [queued, setQueued] = React.useState<NetboxObject[] | null>(null);
  /** A run of this page: its result is told at its end. */
  const [follows, setFollows] = React.useState(false);
  const [result, setResult] = React.useState<NetboxStatus['sync'] | null>(null);
  const dismiss = React.useRef<(() => void) | undefined>(undefined);

  // ---------- The records of the earlier synchronisations ----------
  const recordsOf = (state: 'ambiguous' | 'error') => ({
    queryKey: ['netbox-records', state],
    queryFn: () => netboxApi.listRecords({ state, page: 1, limit: RECORDS_MAX }),
    enabled: status.records[state] > 0,
  });
  const ambiguousQuery = useQuery(recordsOf('ambiguous'));
  const errorQuery = useQuery(recordsOf('error'));
  const ambiguousRecords = status.records.ambiguous > 0 ? ambiguousQuery.data?.items : undefined;
  const errorRecords = status.records.error > 0 ? errorQuery.data?.items : undefined;
  const search = q ? { q } : {};
  const listOf = (state: NetboxRecordState, params: { kept?: boolean } = {}) => ([
    ['netbox-records', state, params, q], (page: { page: number; limit: number }) => netboxApi.listRecords({ state, ...params, ...search, ...page }),
  ] as const);
  const missing = useRows(...listOf('missing', { kept: false }), idOf, status.records.missing > 0);
  const ignored = useRows(...listOf('ignored'), idOf, asideOpen && reason === 'ignored');
  const keptCount = useQuery({ queryKey: ['netbox-records', 'missing', 'kept-count'], queryFn: () => netboxApi.listRecords({ state: 'missing', kept: true, page: 1, limit: 1 }) }).data?.total ?? 0;
  const kept = useRows(...listOf('missing', { kept: true }), idOf, asideOpen && reason === KEPT && keptCount > 0);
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
      if (follows && status.sync.status === 'success') setResult(status.sync);
      setFollows(false);
    }
    wasRunning.current = running;
  }, [follows, preview, queryClient, read, refreshRecords, running, status.sync]);

  // ---------- The lists ----------
  const decided = new Map(decisions.map((decision) => [rowKey(decision), decision]));
  const retired = new Set(retire.map(({ id }) => id));
  // A decision just taken back leaves with the plan that knew it.
  const objects = (plan?.rows ?? []).filter((row) => (!row.decision || decided.has(rowKey(row))) && !leaving.has(rowKey(row)));
  const planned = new Map(objects.map((row) => [rowKey(row), row]));
  const remaining = plan?.batch?.remaining ?? 0;
  /** What the last run could not write, by object. */
  const failures = new Map((errorRecords ?? []).map((record) => [rowKey(record), record]));
  const actionOf = (row: NetboxPlanRow) => decided.get(rowKey(row))?.action ?? row.action;
  /** What Netbox will say itself is not shown twice while it is read. */
  const outside = (records: NetboxRecordRow[] | undefined) => (review.reading ? [] : (records ?? []).filter((record) => (
    !leaving.has(rowKey(record)) && !decided.has(rowKey(record)) && !planned.has(rowKey(record))
  )));
  const needle = q.toLowerCase();
  const matches = nameMatches(needle);
  const found = <T extends NetboxPlanRow | NetboxRecordRow>(rows: T[]) => rows.filter(matches);
  const open = (record: NetboxRecordRow) => !retired.has(record.id) && !leaving.has(record.id) && !inUse.has(record.id);
  const lists = {
    ambiguous: found(objects.filter((row) => actionOf(row) === 'ambiguous')),
    recorded: found(outside(ambiguousRecords)),
    errors: found(outside(errorRecords)),
    // Those Netbox stopped listing since the last run come first.
    goneNow: found((plan?.missing ?? []).filter((record) => !record.kept && open(record))),
    gone: missing.rows.filter(open),
    created: found(objects.filter((row) => actionOf(row) === 'create')),
    updated: found(objects.filter((row) => actionOf(row) === 'link' || actionOf(row) === 'update')),
    // Decided on an object that waits for a later batch: no row of the plan says it yet.
    waiting: decisions.filter((decision) => !planned.has(rowKey(decision))),
    retired: found(retire),
  };
  const subLocations = (plan?.sub_locations?.changes ?? []).filter(({ name, location_name }) => !needle || [name, location_name].some((text) => text.toLowerCase().includes(needle)));
  const missingLeft = Math.max(0, (q ? missing.total - missing.rows.filter(({ id }) => inUse.has(id)).length : status.records.missing - inUse.size) - retire.filter(({ state }) => state === 'missing').length);
  const toDecide = lists.ambiguous.length + lists.recorded.length + lists.errors.length + lists.goneNow.length + missingLeft;
  const toWrite = lists.created.length + lists.updated.length + lists.waiting.length + lists.retired.length + subLocations.filter(({ action }) => action !== 'conflict').length;

  /** A list held here, unfolded part by part. */
  const part = <T,>(key: string, rows: T[]) => {
    const upTo = (unfolded.q === q && unfolded.shown[key]) || ROWS_LIMIT;
    const next = () => setUnfolded({ q, shown: { ...(unfolded.q === q ? unfolded.shown : {}), [key]: upTo + ROWS_LIMIT } });
    return { rows: rows.slice(0, upTo), more: <More key={key} shown={Math.min(upTo, rows.length)} total={rows.length} onMore={next} /> };
  };

  // ---------- The answers ----------
  const failure = (error: unknown, fallback: string) => netboxErrorText(error, t, t(`${N}messages.${fallback}`));
  const say = (message: string, undo: () => void) => { dismiss.current = notify({ message, undo }); };
  const said = (key: string, name: string, values: Record<string, string> = {}) => t(`${K}done.${key}`, { name, ...values });
  const objectOf = ({ external_type, external_id }: NetboxObject): NetboxObject => ({ external_type, external_id });
  /** Held until the button: a link to an asset, or a new one. */
  const hold = (row: NetboxPlanRow | NetboxRecordRow, asset: NetboxAssetRef | null) => {
    setAsking(null);
    setResult(null);
    const decision: NetboxDecision = asset ? { ...objectOf(row), action: 'link', asset_id: asset.id } : { ...objectOf(row), action: 'create' };
    const undo = review.decide([decision], asset ? { [rowKey(decision)]: asset } : {});
    say(said('chosen', nameOf(t, row), { target: asset?.name ?? t(`${N}review.newAsset`) }), undo);
  };
  const takeBack = (object: NetboxObject, name: string) => { setResult(null); say(said('takenBack', name), review.takeBack([rowKey(object)])); };
  /** Kept at once: it changes no asset. */
  const keepAnswer = async (keys: string[], send: () => Promise<NetboxRecordRow>, after: (record: NetboxRecordRow) => { message: string; undo?: () => Promise<unknown> }) => {
    setAsking(null);
    setResult(null);
    setRefusal(null);
    setLeaving((before) => new Set([...before, ...keys]));
    const again = async () => { review.replan(); await refreshRecords(); };
    try {
      const { message, undo } = after(await send());
      dismiss.current = notify({
        message,
        ...(undo ? { undo: () => { void undo().catch((error) => setRefusal(failure(error, 'actionFailed'))).then(again); } } : {}),
      });
    } catch (error) {
      setRefusal(failure(error, 'actionFailed'));
    }
    await again();
    setLeaving((before) => new Set(Array.from(before).filter((key) => !keys.includes(key))));
  };
  const ignore = (row: NetboxPlanRow | NetboxRecordRow) => {
    const key = rowKey(row);
    if (decided.has(key)) review.takeBack([key]);
    void keepAnswer([key], () => ('id' in row ? netboxApi.resolveRecord(row.id, { action: 'ignore' }) : netboxApi.ignoreObject(objectOf(row))), (record) => ({
      message: said('ignored', nameOf(t, row)), undo: () => netboxApi.unignoreRecord(record.id),
    }));
  };
  const unignore = (record: NetboxRecordRow) => {
    void keepAnswer([rowKey(record)], () => netboxApi.unignoreRecord(record.id), () => ({ message: said('takenBack', nameOf(t, record)) }));
  };
  const keep = (record: NetboxRecordRow, keeps: boolean) => {
    const send = (value: boolean) => (value ? netboxApi.keepRecord(record.id) : netboxApi.unkeepRecord(record.id));
    void keepAnswer([record.id], () => send(keeps), () => ({ message: said(keeps ? 'keptAsIs' : 'takenBack', nameOf(t, record)), undo: () => send(!keeps) }));
  };
  const setRetired = (record: NetboxRecordRow, value: boolean) => {
    setResult(null);
    review.setRetired(record, value);
    say(said(value ? 'willRetire' : 'takenBack', record.asset?.name ?? nameOf(t, record)), () => review.setRetired(record, !value));
  };

  const start = async (rows: NetboxObject[]) => {
    setSending(true);
    try {
      // The run writes only what this screen listed: every row of it, whatever the search shows.
      const next = await netboxApi.startSync({
        decisions, reviewed: [...rows, ...decisions.map(objectOf)], ...(retire.length > 0 ? { retire: retire.map(({ id }) => id) } : {}),
      });
      dismiss.current?.();
      setFollows(true);
      // The run first: Netbox is read again when it is over, not now.
      queryClient.setQueryData(['netbox-status'], next);
      review.clear();
      void queryClient.invalidateQueries({ queryKey: ['netbox-records'] });
    } catch (error) {
      if (getApiErrorCode(error as Parameters<typeof getApiErrorCode>[0]) === 'NETBOX_SYNC_RUNNING') {
        notify({ message: t(`${N}messages.alreadyRunning`), tone: 'info' });
        await refreshRecords();
      } else setRefusal(failure(error, 'syncFailed'));
    } finally {
      setSending(false);
    }
  };
  const write = () => {
    setRefusal(null);
    setResult(null);
    // The last plan never came: Netbox is read again with the answers first.
    if (review.failed) read();
    setQueued((plan?.rows ?? []).map(objectOf));
  };
  const startRef = React.useRef(start);
  startRef.current = start;
  // The server checks the answers with the plan: the last ones are waited for, and those kept at once too.
  React.useEffect(() => {
    if (!queued || review.busy || leaving.size > 0) return;
    setQueued(null);
    if (!review.failed && !refusal) void startRef.current(queued);
  }, [leaving, queued, refusal, review.busy, review.failed]);

  // ---------- The screen ----------
  const saved = plan?.saved_matches;
  // Nothing matched: everything is out of scope, and writing would only open the automatic runs.
  const unmatched = !!saved && (saved.roles === 0 || saved.sites === 0);
  // An older server would write every object, listed or not, and say nothing about it.
  const serverTooOld = !!plan && plan.batch === undefined;
  const canWrite = !!plan && !unmatched && !serverTooOld && !running;
  /** Everything matches and nothing is linked yet: the first run is what lets the automatic ones go. */
  const firstRun = canWrite && !q && toWrite === 0 && (status.sync.status === 'never' || status.records.linked === 0) && plan.counts.unchanged > 0;
  const busy = sending || !!queued;
  const writeButton = (label: string) => (
    <Button variant="action-primary" disabled={busy} aria-busy={busy || undefined} onClick={write}><WorkingLabel working={busy}>{label}</WorkingLabel></Button>
  );
  const allWrites = q
    ? objects.filter((row) => actionOf(row) !== 'ambiguous' && ['create', 'link', 'update'].includes(actionOf(row))).length + lists.waiting.length + retire.length
      + (plan?.sub_locations?.changes ?? []).filter(({ action }) => action !== 'conflict').length
    : toWrite;

  const choose = (row: NetboxPlanRow | NetboxRecordRow, settled: boolean) => () => setAsking({ object: objectOf(row), row, settled });
  const ambiguousQuestion = (row: NetboxPlanRow | NetboxRecordRow, why: React.ReactNode, canHold: boolean): Question => {
    const { candidates } = row;
    const named = (asset: NetboxAssetRef) => [asset.name, asset.asset_reference && `(${asset.asset_reference})`].filter(Boolean).join(' ');
    const few = candidates.length > 1 && candidates.length <= CANDIDATES_SHOWN;
    const answers: Answer[] = canHold ? [
      ...(candidates.length === 1 ? [{ key: 'accept', label: t(`${K}ask.yes`, { name: candidates[0].asset_reference ?? candidates[0].name }), onClick: () => hold(row, candidates[0]) }] : []),
      ...(few ? candidates.map((asset) => ({ key: asset.id, label: named(asset), onClick: () => hold(row, asset) })) : []),
      { key: 'create', label: t(`${N}review.newAsset`), onClick: () => hold(row, null) },
      { key: 'choose', label: t(candidates.length > 0 ? `${K}actions.other` : `${K}ask.known`), onClick: choose(row, false) },
    ] : [];
    return {
      key: rowKey(row), name: nameOf(t, row), href: row.external_url, on: typeOf(t, row),
      ask: candidates.length === 1 ? t(`${N}review.askIs`, { name: named(candidates[0]) }) : t(`${N}review.${candidates.length > 1 ? 'askWhich' : 'askWhat'}`),
      why, answers: [...answers, { key: 'ignore', label: t(`${K}actions.ignore`), onClick: () => ignore(row) }],
    };
  };
  const goneQuestion = (record: NetboxRecordRow): Question => ({
    key: record.id, name: nameOf(t, record), href: record.external_url,
    on: record.asset && record.asset.name !== record.external_name ? [record.asset.name, record.asset.asset_reference].filter(Boolean).join(' · ') : record.asset?.asset_reference,
    ask: t(`${N}review.askGone`), why: record.seen_by_glpi ? notice(record.message) : null,
    answers: [
      ...(record.seen_by_glpi ? [] : [{ key: 'retire', label: t(`${K}differences.retire`), onClick: () => setRetired(record, true) }]),
      { key: 'keep', label: t(`${K}differences.keep`), onClick: () => keep(record, true) },
    ],
  });
  const asks = {
    ambiguous: part('ambiguous', lists.ambiguous), recorded: part('recorded', lists.recorded), errors: part('errors', lists.errors), goneNow: part('goneNow', lists.goneNow),
  };
  // Out of the plan, an object takes an answer only when a later batch holds it.
  const held = !!plan && remaining > 0;
  const questions: Question[] = [
    ...asks.ambiguous.rows.map((row) => ambiguousQuestion(row, row.warnings.filter(({ code }) => DECISION_NOTICE_CODES.includes(code)).map((warning) => notice(warning, { preview: true })).join(' '), true)),
    ...asks.recorded.rows.map((record) => ambiguousQuestion(record, notice(record.message), held)),
    ...asks.errors.rows.map((record): Question => ({
      key: rowKey(record), name: nameOf(t, record), href: record.external_url, on: typeOf(t, record), ask: t(`${N}review.askError`), why: notice(record.message),
      answers: [
        ...(held ? [{ key: 'choose', label: t(`${K}ask.known`), onClick: choose(record, false) }] : []),
        { key: 'ignore', label: t(`${K}actions.ignore`), onClick: () => ignore(record) },
      ],
    })),
    ...asks.goneNow.rows.map(goneQuestion),
    ...lists.gone.map(goneQuestion),
  ];

  const objectChange = (row: NetboxPlanRow): Change => {
    const key = rowKey(row);
    const decision = decided.get(key);
    const creates = actionOf(row) === 'create';
    const asset = decision?.action === 'link' ? labels[key] ?? row.asset : row.asset;
    const failed = failures.get(key);
    const how = row.matched_by === 'serial' || row.matched_by === 'fqdn' || row.matched_by === 'name' ? t(`${N}preview.matchedBy.${row.matched_by}`) : null;
    // The plan of a decision just taken is on its way: its values are not those of the row.
    const current = !decision || row.decision === decision.action;
    return {
      key, name: nameOf(t, row), href: row.external_url, note: typeOf(t, row),
      to: creates ? (
        <>{t(`${N}review.newAsset`)}{current && <Box sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>{firstValues(t, row)}</Box>}</>
      ) : (
        <>{asset && <AssetName asset={asset} />}{current && <Box sx={{ fontSize: 12, color: 'kanap.text.secondary' }}><Diffs row={row} t={t} /></Box>}</>
      ),
      side: failed ? t(`${N}review.failedBefore`, { reason: notice(failed.message) }) : decision ? null : how,
      actions: decision ? [{ key: 'cancel', label: t(`${K}actions.cancel`), onClick: () => takeBack(row, nameOf(t, row)) }]
        // An object an earlier run linked is settled: only its changes show.
        : row.matched_by === 'link' ? [] : [
          { key: 'edit', label: t(`${K}actions.edit`), onClick: choose(row, true) },
          ...(creates ? [{ key: 'ignore', label: t(`${K}actions.ignore`), onClick: () => ignore(row) }] : []),
        ],
    };
  };
  const recordNames = new Map([...(ambiguousRecords ?? []), ...(errorRecords ?? [])].map((record) => [rowKey(record), record]));
  const waitingChange = (decision: NetboxDecision): Change => {
    const record = recordNames.get(rowKey(decision));
    const name = record ? nameOf(t, record) : t(`${N}records.unnamed`);
    const asset = labels[rowKey(decision)];
    return {
      key: rowKey(decision), name, href: record?.external_url, to: decision.action === 'link' && asset ? <AssetName asset={asset} /> : t(`${N}review.newAsset`),
      actions: [{ key: 'cancel', label: t(`${K}actions.cancel`), onClick: () => takeBack(decision, name) }],
    };
  };
  const subLocationChange = (change: NetboxSubLocationChange): Change => ({
    key: `sub:${change.external_id}`, name: change.action === 'rename' && change.previous_name ? change.previous_name : change.name, href: change.external_url,
    to: change.action === 'rename' ? change.name : t(`${N}preview.subLocations.${change.action}`),
    side: [change.location_name, change.asset_count > 0 && t(`${N}preview.subLocations.assets`, { count: change.asset_count })].filter(Boolean).join(' · '),
    actions: [],
  });
  const groups = [
    { key: 'created', count: lists.created.length, ...part('created', lists.created.map(objectChange)) },
    { key: 'updated', count: lists.updated.length + lists.waiting.length, ...part('updated', [...lists.waiting.map(waitingChange), ...lists.updated.map(objectChange)]) },
    {
      key: 'retired', count: lists.retired.length,
      ...part('retired', lists.retired.map((record): Change => ({
        key: `retire:${record.id}`, name: nameOf(t, record), href: record.external_url,
        to: <>{record.asset && <AssetName asset={record.asset} />}<Box sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{t(`${K}differences.change.retired`)}</Box></>,
        actions: [{ key: 'cancel', label: t(`${K}actions.cancel`), onClick: () => setRetired(record, false) }],
      }))),
    },
    { key: 'subLocations', count: subLocations.length, ...part('subLocations', subLocations.map(subLocationChange)) },
  ].filter(({ rows }) => rows.length > 0);

  const warnings = Array.from(new Set(
    [...(plan?.notices ?? []), ...(plan?.rows ?? []).flatMap((row) => row.warnings)]
      .filter(({ code }) => !DECISION_NOTICE_CODES.includes(code))
      .map((warning) => notice(warning, { preview: true }))
      .filter(Boolean),
  ));
  if (plan?.sub_locations?.available === false) warnings.unshift(t(`${N}previewNotices.locations_unavailable`));

  const skippedByReason = plan ? plan.skipped_by_reason ?? {} : {};
  const reasons = { ...skippedByReason, ignored: status.records.ignored ?? 0, [KEPT]: keptCount };
  const left = Object.values(reasons).reduce((sum, count) => sum + count, 0);
  /** The objects out of scope: Netbox gives their number and the first names. */
  const outOfScope = (of: string) => {
    const names = plan?.skipped_names?.[of] ?? [];
    const more = (skippedByReason[of] ?? 0) - names.length;
    return (
      <Box sx={{ fontSize: 13 }}>
        {names.map((name, index) => <div key={index}>{name.trim() ? name : t(`${N}records.unnamed`)}</div>)}
        {names.length > 0 && more > 0 && <Box sx={{ color: 'kanap.text.tertiary' }}>{t(`${N}preview.skippedMore`, { count: more })}</Box>}
        {of !== 'unnamed' && <Link component={RouterLink} to={SETTINGS} sx={{ display: 'inline-block', mt: 0.75 }}>{t(`${N}preview.noMatches.open`)}</Link>}
      </Box>
    );
  };
  const asideList = reason === 'ignored' ? ignored : kept;
  const back = (onClick: () => void) => [{ key: 'back', label: t(`${K}actions.takeBack`), onClick }];
  const asideRows = asideList.rows.filter((record) => !leaving.has(record.id) && !leaving.has(rowKey(record))).map((record): Change => ({
    key: record.id, name: nameOf(t, record), href: record.external_url, note: typeOf(t, record), to: record.asset && <AssetName asset={record.asset} />,
    actions: back(() => (reason === 'ignored' ? unignore(record) : keep(record, false))),
  }));

  const resultText = () => {
    const counts = result?.counts;
    if (!counts) return null;
    const parts = ([['assetsCreated', counts.create], ['assetsUpdated', counts.update], ['assetsRetired', counts.retired ?? 0]] as const)
      .filter(([, count]) => count > 0).map(([key, count]) => t(`${K}result.${key}`, { count }));
    return [
      parts.length > 0 ? t(`${K}result.done`, { what: parts.join(', ') }) : t(`${K}result.nothing`),
      counts.error > 0 && t(`${K}result.refused`, { count: counts.error }),
      plan && toDecide > 0 && t(`${K}result.asked`, { count: toDecide }),
    ].filter(Boolean).join(' ');
  };

  const body = () => {
    if (review.reading && !running) return <Nothing>{t(`${N}review.reading`, { source: sourceName(t, 'netbox') })}</Nothing>;
    // Nothing is said of the lists before Netbox has answered.
    const settled = !!plan && !unmatched && !review.busy && !running;
    return (
      <>
        {questions.length > 0 && (
          <Section title={t(`${K}review.asksCount`, { count: toDecide })} hint={t(`${K}review.asksHint`)}>
            <Questions rows={questions} busy={busy}>
              {[asks.ambiguous.more, asks.recorded.more, asks.errors.more, asks.goneNow.more]}
              <More shown={missing.rows.length} total={missing.total} {...missing.more} />
            </Questions>
          </Section>
        )}
        {groups.length > 0 && !unmatched && (
          <Section title={t(`${K}review.changes`, { count: toWrite })} hint={t(`${K}review.changesHint`)}>
            {remaining > 0 && <Alert severity="info" sx={{ mb: 1 }}>{t(`${N}preview.batch`, { count: remaining })}</Alert>}
            <Changes>
              {groups.map((group) => (
                <ChangeGroup key={group.key} title={t(`${N}review.groups.${group.key}`, { count: group.count })}>
                  {group.rows.map((row) => <ChangeRow key={row.key} row={row} disabled={busy} />)}
                  {group.more}
                </ChangeGroup>
              ))}
            </Changes>
            {warnings.length > 0 && (
              <Box sx={{ mt: 1.5, fontSize: 13, color: 'kanap.text.secondary' }}>
                <Typography component="h3" sx={{ mb: 0.25, fontSize: 12, fontWeight: 500, color: 'kanap.text.tertiary' }}>{t(`${N}preview.sections.warnings`)}</Typography>
                {warnings.slice(0, WARNINGS_SHOWN).map((warning) => <div key={warning}>{warning}</div>)}
                {warnings.length > WARNINGS_SHOWN && <Box sx={{ color: 'kanap.text.tertiary' }}>{t(`${K}apply.andMore`, { count: warnings.length - WARNINGS_SHOWN })}</Box>}
              </Box>
            )}
          </Section>
        )}
        {q && questions.length + groups.length === 0 && <Nothing>{t(`${K}empty.noMatch`)}</Nothing>}
        {!q && settled && toWrite === 0 && !result && (firstRun
          ? <Empty action={writeButton(t(`${N}review.firstRun`))}>{t(`${N}review.allMatch`)}</Empty>
          : <Nothing>{t(toDecide > 0 ? `${K}empty.nothingReady` : `${N}review.nothing`)}</Nothing>)}
        {left > 0 && (
          <Fold open={asideOpen} onToggle={() => setAsideOpen(!asideOpen)} label={t(`${K}review.${asideOpen ? 'hideAside' : 'showAside'}`, { count: left })}>
            <SetAsideGroups
              reasons={{ servers: reasons, software: {} }}
              labelOf={(of) => (of === KEPT ? t(`${K}groups.${KEPT}`) : t(`${N}skipReason.${of}`, { defaultValue: of }))}
              open={reason}
              onOpen={setReason}
            >
              {reason && reason !== 'ignored' && reason !== KEPT ? outOfScope(reason) : (
                <>
                  {asideRows.map((row) => <ChangeRow key={row.key} row={row} />)}
                  {asideList.ready && q && asideRows.length === 0 && <Box sx={{ px: 1.75, fontSize: 13, color: 'kanap.text.tertiary' }}>{t(`${K}empty.noMatch`)}</Box>}
                  <More shown={asideList.rows.length} total={asideList.total} {...asideList.more} />
                </>
              )}
            </SetAsideGroups>
          </Fold>
        )}
        {status.records.linked > 0 && (
          <Fold open={linkedOpen} onToggle={() => setLinkedOpen(!linkedOpen)} label={t(`${N}review.${linkedOpen ? 'hideLinked' : 'showLinked'}`, { count: status.records.linked })}>
            <NetboxLinkedList />
          </Fold>
        )}
      </>
    );
  };

  const matchedKey = !saved || (saved.roles === 0 && saved.sites === 0) ? 'none' : saved.roles === 0 ? 'roles' : 'sites';
  return (
    <Box sx={{ maxWidth: IMPORT_WIDTH }}>
      <ImportHeader
        title={t(`${K}title`)}
        actions={(
          <>
            <Button variant="action" component={RouterLink} to={SETTINGS}>{t(`${N}tabs.mappings`)}</Button>
            {status.enabled && !running && (
              <Button variant="action" disabled={review.readingAgain || busy} aria-busy={review.readingAgain || undefined} onClick={() => { setResult(null); read(); }}>
                <WorkingLabel working={review.readingAgain}>{t(`${N}review.read`)}</WorkingLabel>
              </Button>
            )}
            {canWrite && allWrites > 0 && writeButton(t(`${K}actions.write`, { count: allWrites }))}
          </>
        )}
      />
      {sources}
      <SourceLine status={status} />
      <Box sx={{ display: 'grid', gap: 1, justifyItems: 'start', '&:not(:empty)': { mt: 1.5 } }}>
        {!status.enabled && <Alert severity="info">{t(`${N}disabledHint`)}</Alert>}
        {running && <Typography role="status" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${N}runningHint`)}</Typography>}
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
      {result?.counts && !running && <ResultLine onClose={() => setResult(null)}>{resultText()}</ResultLine>}
      {(!!typed || toDecide + toWrite > 10 || asideOpen) && (
        <TextField
          variant="standard"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder={t(`${N}review.searchPlaceholder`)}
          inputProps={{ 'aria-label': t(`${K}search`) }}
          sx={{ mt: 2, width: 260, maxWidth: '100%' }}
        />
      )}
      {body()}
      {asking && (
        <ServerPicker
          name={nameOf(t, asking.row)}
          title={t(`${N}review.pickerTitle`, { name: nameOf(t, asking.row) })}
          searchLabel={t(`${N}review.pickerSearch`)}
          proposals={asking.row.candidates.map((asset) => ({ asset: { id: asset.id, name: asset.name, reference: asset.asset_reference }, detail: asset.asset_reference ?? '' }))}
          clusters
          newLabel={t(`${N}review.newAsset`)}
          onClose={() => setAsking(null)}
          onPick={({ id, name, reference }) => hold(asking.row, { id, name, asset_reference: reference })}
          onCreate={'action' in asking.row && asking.row.action === 'create' ? undefined : () => hold(asking.row, null)}
          onIgnore={asking.settled ? () => ignore(asking.row) : undefined}
        />
      )}
    </Box>
  );
}
