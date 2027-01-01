import React from 'react';
import { Alert, Box, Button, MenuItem, Select, TextField } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import {
  inventoryApi,
  type InventoryApplied,
  type InventoryDeploymentChoice,
  type InventoryDifference,
  type InventoryDifferenceAnswer,
  type InventoryDifferencePage,
  type InventoryGlpi,
  type InventoryListParams,
  type InventoryNamedTarget,
  type InventoryNewAsset,
  type InventoryPage,
  type InventoryPlace,
  type InventoryPlacement,
  type InventoryPreview,
  type InventoryServer,
  type InventorySiteAnswer,
  type InventorySoftware,
  type InventorySoftwareType,
  type InventorySummary,
} from '../../../api/endpoints/inventory';
import api from '../../../api';
import { useAuth } from '../../../auth/AuthContext';
import { KanapDialog, WorkingLabel } from '../../../components/design';
import LocationSelect from '../../../components/fields/LocationSelect';
import { HistoryPanelButton } from '../../../components/history/RecordHistoryButton';
import { useNotify } from '../../../components/notify/NotifyProvider';
import { useFeatures } from '../../../config/FeaturesContext';
import useDebouncedValue from '../../../hooks/useDebouncedValue';
import { useLocationOptions } from '../../../hooks/useLocationOptions';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDateTime } from '../../../lib/dateFormat';
import { drawerMenuItemSx, inlineControlSx, rowFieldSx, tealLinkSx } from '../../../theme/formSx';
import { getApiErrorCode, getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { compareEnvironments, environmentLabel } from '../../../utils/applicationEnvironments';
import { softwareListPath } from '../../../utils/softwareKind';
import ApplicationSummary from './ApplicationSummary';
import DeploymentDialog from './DeploymentDialog';
import DeploymentSelect from './DeploymentSelect';
import DetailDialog, { type DetailOf } from './DetailDialog';
import { byKey, choiceValue, deploymentText, differencePage, differenceWords, type DifferenceRow } from './differenceText';
import FileDrop from './FileDrop';
import { GlpiOff, GlpiReadButton, GlpiSourceLine } from './GlpiSource';
import {
  type Change, ChangeGroup, ChangeRow, Changes, CountLink, Empty, Fold, IMPORT_WIDTH, ImportHeader, KadMark, More, Nothing, type Question, Questions, ResultLine, rowActionSx, Section, SourceText, Tag,
} from './importParts';
import InventoryHistory from './InventoryHistory';
import { namesServers, serverQuestion, serversText, softwareQuestion, unreadableText, updatesText, versionsText } from './inventoryQuestions';
import { asType, isNewTarget, isWithheld, K, NEW_UTILITY, type NewTarget, osText, publisherName, reasonText, SET_ASIDE, sourceName, sourceText, targetName, targetRef, typeOf } from './inventoryText';
import KadProgress from './KadProgress';
import NewServers from './NewServers';
import NewServersDialog from './NewServersDialog';
import ServerPicker, { serverProposals } from './ServerPicker';
import SetAsideGroups from './SetAsideGroups';
import SoftwarePicker from './SoftwarePicker';
import { grouped, INVENTORY_KEY, PREVIEW_KEY, rowKeyOf, useInventoryDecisions, type DecisionStep } from './useInventoryDecisions';
import { useRows } from './useRows';

/** The most the server gives at once: to read a whole list. */
const ALL = 200;
const KAD_POLL_MS = 3000;
const PLACES_SHOWN = 20;
/** What the software becomes, in the order of its groups. */
const TYPES = ['application', 'technology', 'utility'] as const;
const VULNERABILITY_SETTINGS = '/it-ops/settings/vulnerabilities';
const LIST_KEY = [...INVENTORY_KEY, 'list'] as const;
/** The lines the inventory and the records keep saying differently, among what is left aside. */
const KEPT = 'kept_as_is';

/** The words of a new record, by its type: in its menu, and in the notice of a choice. */
const NEW_AS: Record<InventorySoftwareType, 'new' | 'new_utility' | 'new_application'> = { application: 'new_application', technology: 'new', utility: 'new_utility' };

const idOf = ({ id }: { id: string }) => id;
/** Two versions of one technology on a machine are two rows of one key. */
const differenceId = ({ kind, server, key, technology, read, recorded }: InventoryDifference) => [kind, key, server.id, technology?.id, read?.version, recorded?.version, recorded?.installed_version].join('|');

/** Every row of a list, on screen or not. */
async function readAll<T>(read: (params: InventoryListParams) => Promise<InventoryPage<T>>, params: InventoryListParams): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 1; ; page += 1) {
    const found = await read({ ...params, page, limit: ALL });
    rows.push(...found.items);
    if (found.items.length === 0 || page * found.limit >= found.total) return rows;
  }
}

type Asking = { ask: 'software'; row: InventorySoftware; settled: boolean } | { ask: 'server'; row: InventoryServer; settled: boolean } | { ask: 'create'; row: InventoryServer };
/** What was on screen when the button was pressed, and what the server answered. */
type Result = { software: number; updates: number; report: InventoryApplied };

/**
 * A file or GLPI, on one screen: what Kadratis asks, what will change, what is left aside. The answers
 * are kept as they are given; one button writes everything that is ready. `glpi`: the state of its reading.
 */
export default function InventoryReview({ sources, source, glpi }: { sources: React.ReactNode; source: 'file' | 'glpi'; glpi?: InventoryGlpi }) {
  const { t } = useTranslation(['it', 'errors', 'common']);
  const locale = useLocale();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const { config } = useFeatures();
  const { hasLevel } = useAuth();
  const applications = hasLevel('applications', 'member');
  /** Whether this person may say that new utilities are listed, or not. */
  const setsUtilities = config.features.vulnerabilityFeed && hasLevel('settings', 'admin');
  const locations = useLocationOptions();
  const [searchParams] = useSearchParams();

  // ---------- What the person looks at ----------
  const [typed, setTyped] = React.useState('');
  const q = useDebouncedValue(typed.trim(), 250);
  const [asideOpen, setAsideOpen] = React.useState(searchParams.get('list') === 'set_aside');
  const [reason, setReason] = React.useState<string | null>(null);
  const [asking, setAsking] = React.useState<Asking | null>(null);
  const [detail, setDetail] = React.useState<DetailOf | null>(null);
  /** The place of another file, over the lists. */
  const [dropping, setDropping] = React.useState(false);
  const [notes, setNotes] = React.useState<string[]>([]);
  /** The questions, while Kad is still answering some. */
  const [peeking, setPeeking] = React.useState(false);
  const [startingKad, setStartingKad] = React.useState(false);
  const [working, setWorking] = React.useState(false);
  const [writing, setWriting] = React.useState(false);
  const [result, setResult] = React.useState<Result | null>(null);
  const [reporting, setReporting] = React.useState(false);

  const { leaving, refusal, setRefusal, decide, forget, refresh, settled } = useInventoryDecisions();
  const readAgain = React.useCallback(() => {
    forget();
    setResult(null);
    setPeeking(false);
    void refresh();
  }, [forget, refresh]);

  // ---------- What the server says ----------
  const summaryKey = [...INVENTORY_KEY, 'summary', source];
  const summaryQuery = useQuery({
    queryKey: summaryKey,
    queryFn: () => inventoryApi.summary(source),
    refetchInterval: (query) => (query.state.data?.kad?.state === 'running' ? KAD_POLL_MS : false),
  });
  const summary = summaryQuery.data;
  const kad = summary?.kad;
  const kadRuns = kad?.state === 'running';
  // The pass the page already knew when it opened, or that the person closed: a later one says what it did.
  const [knownPass, setKnownPass] = React.useState<string | null>();
  const lastPass = kad?.last ?? null;
  if (kad && knownPass === undefined) setKnownPass(lastPass?.id ?? null);
  const ended = !kadRuns && knownPass !== undefined && lastPass && lastPass.id !== knownPass ? lastPass : null;

  const read = summary?.sources.find((one) => one.source === source);
  const started = !!read;
  const toUpdate = summary?.servers_to_update ?? 0;
  const toComplete = summary?.records_to_complete ?? 0;
  const common: InventoryListParams = { source, ...(q ? { q } : {}) };
  const bySoftware = { ...common, sort: config.features.cveNames ? 'vulnerabilities' as const : 'servers' as const, direction: 'desc' as const };
  const byName = { ...common, sort: 'name' as const, direction: 'asc' as const };
  const some = (count: number | undefined) => started && (count ?? 0) > 0;

  /** One list of the server, for these parameters. */
  const listOf = <T,>(name: string, params: InventoryListParams, read: (params: InventoryListParams) => Promise<InventoryPage<T>>) => ([[...LIST_KEY, name, params], (page: { page: number; limit: number }) => read({ ...params, ...page })] as const);
  // The servers that wait for the site of their place are asked by place.
  const unplaced = summary?.places_to_decide ?? { places: 0, servers: 0 };
  const askedAlone = Math.max(0, (summary?.servers.to_decide ?? 0) - unplaced.servers);
  const askedServers = useRows(...listOf('questions-servers', { ...byName, state: 'to_decide', not_reason: 'site_unknown' }, inventoryApi.listServers), idOf, some(askedAlone));
  const placesQuery = useQuery({ queryKey: [...LIST_KEY, 'questions-places', source], queryFn: () => inventoryApi.places(source), enabled: some(unplaced.places) });
  const askedSoftware = useRows(...listOf('questions-software', { ...bySoftware, state: 'to_decide' }, inventoryApi.listSoftware), idOf, some(summary?.software.to_decide));
  const created = useRows(...listOf('created', { ...byName, state: 'ready', action: 'create' }, inventoryApi.listServers), idOf, some(summary?.servers.ready));
  const linked = useRows(...listOf('linked', { ...byName, state: 'ready', action: 'link' }, inventoryApi.listServers), idOf, some(summary?.servers.ready));
  const updated = useRows(...listOf('updated', { ...byName, state: 'applied', updates: true }, inventoryApi.listServers), idOf, some(toUpdate));
  const ofType = (type: InventorySoftwareType) => listOf(`software-${type}`, { ...bySoftware, state: 'ready', type }, inventoryApi.listSoftware);
  const software = {
    application: useRows(...ofType('application'), idOf, some(summary?.ready_types.application)),
    technology: useRows(...ofType('technology'), idOf, some(summary?.ready_types.technology)),
    utility: useRows(...ofType('utility'), idOf, some(summary?.ready_types.utility)),
  };
  const aside = (kind: 'software' | 'servers') => started && asideOpen && !!reason && reason !== KEPT && some(summary?.set_aside_reasons[kind][reason]);
  const asideServers = useRows(...listOf('aside-servers', { ...byName, state: 'set_aside', reason: reason ?? undefined }, inventoryApi.listServers), idOf, aside('servers'));
  const asideSoftware = useRows(...listOf('aside-software', { ...bySoftware, state: 'set_aside', reason: reason ?? undefined }, inventoryApi.listSoftware), idOf, aside('software'));
  const differencesOf = (answer: 'open' | InventoryDifferenceAnswer) => ({ page, limit }: InventoryListParams) => inventoryApi.differences({ answer, source, ...(q ? { q } : {}), page, limit });
  // The counts alone, whatever is searched.
  const countsKey = [...INVENTORY_KEY, 'differences', source];
  const differenceCounts = useQuery({ queryKey: countsKey, queryFn: () => inventoryApi.differences({ answer: 'open', source, page: 1, limit: 1 }), enabled: started });
  const differs = differenceCounts.data?.counts ?? { open: 0, take: 0, keep: 0 };
  const askedDifferences = useRows(...listOf('questions-differences', common, differencesOf('open')), differenceId, some(differs.open));
  const takenDifferences = useRows(...listOf('taken', common, differencesOf('take')), differenceId, some(differs.take));
  const keptDifferences = useRows(...listOf('kept', common, differencesOf('keep')), differenceId, asideOpen && reason === KEPT && some(differs.keep));

  const toWrite = (summary ? summary.software.ready + summary.servers.ready : 0) + toUpdate + toComplete + differs.take;
  const previewKey = [...PREVIEW_KEY, source];
  const readPreview = () => inventoryApi.preview({ source });
  // Read with the lists: the button writes what they show, and nothing that came since.
  const { data: plan } = useQuery({ queryKey: previewKey, queryFn: readPreview, enabled: started && toWrite > 0 });

  // The end of a reading of GLPI: the lists have changed.
  const glpiRuns = glpi?.last.status === 'running';
  const wasRead = React.useRef(glpiRuns);
  React.useEffect(() => {
    if (wasRead.current && !glpiRuns) readAgain();
    wasRead.current = glpiRuns;
  }, [glpiRuns, readAgain]);

  // What Kad settles joins what will change as he goes. The questions wait for the end: none slides under the pointer.
  const progress = summary && JSON.stringify([kad?.state, kad?.remaining, summary.software, summary.servers, summary.servers_to_update]);
  const lastProgress = React.useRef(progress);
  const wasRunning = React.useRef(kadRuns);
  React.useEffect(() => {
    const changed = lastProgress.current !== undefined && lastProgress.current !== progress;
    const followed = kadRuns || wasRunning.current;
    lastProgress.current = progress;
    wasRunning.current = kadRuns;
    if (!changed || !followed) return;
    void queryClient.invalidateQueries({ queryKey: PREVIEW_KEY });
    void queryClient.invalidateQueries({ queryKey: LIST_KEY, predicate: ({ queryKey }) => !kadRuns || !String(queryKey[2]).startsWith('questions') });
  }, [kadRuns, progress, queryClient]);

  // ---------- The answers ----------
  const send = (steps: DecisionStep[], message: (changed: number) => string) => { setResult(null); void decide(steps, message); };
  /** "Grafana: ignored", or "3 accepted". */
  const said = (key: string, name: string | null, values: Record<string, string> = {}) => (changed: number) => (
    name === null ? t(`${K}done.${key}`, { count: changed, ...values }) : t(`${K}done.${key}`, { name, ...values })
  );
  const onSoftware = (row: InventorySoftware, decision: Extract<DecisionStep, { kind: 'software' }>['decision'], done: string, values?: Record<string, string>) => (
    send([{ kind: 'software', rows: [row], decision }], said(done, row.name, values))
  );
  const onServer = (row: InventoryServer, decision: Extract<DecisionStep, { kind: 'servers' }>['decision'], done: string, values?: Record<string, string>) => (
    send([{ kind: 'servers', rows: [row], decision }], said(done, row.name, values))
  );
  const linkTo = (row: InventorySoftware, target: InventoryNamedTarget) => {
    setAsking(null);
    onSoftware(row, { action: 'link', target: targetRef(target) }, isNewTarget(target) ? NEW_AS[typeOf(target)] : 'chosen', { target: targetName(t, target) });
  };
  /** Whether new utilities are listed: the choice of the settings, taken where they show. */
  const listUtilities = async (listed: boolean, undone = false) => {
    setRefusal(null);
    try {
      await api.patch(VULNERABILITY_SETTINGS, { utilities_inventoried: listed });
      if (!undone) notify({ message: t(`${K}done.${listed ? 'utilitiesListed' : 'utilitiesLeft'}`), undo: () => listUtilities(!listed, true) });
      setReason(null);
      void queryClient.invalidateQueries({ queryKey: ['it-ops-settings', 'vulnerabilities'] });
      await refresh();
    } catch (error) {
      setRefusal(getApiErrorMessage(error, t, t(`${K}refusal.failed`)));
    }
  };
  /** The workstations left aside, back with their software. */
  const takeWorkstations = async () => {
    setWorking(true);
    try {
      const rows = await readAll(inventoryApi.listServers, { source, state: 'set_aside', reason: 'workstation' });
      send([{ kind: 'servers', rows, decision: { action: 'create' } }], said('workstations', null));
      await settled();
    } catch (error) {
      setRefusal(getApiErrorMessage(error, t, t(`${K}loadFailed`)));
    } finally {
      setWorking(false);
    }
  };
  const create = (row: InventoryServer) => {
    // The server proposes the type, the environment and the site; without any site there is nothing to propose.
    if (locations.data?.length === 0 && !row.place) setAsking({ ask: 'create', row });
    else { setAsking(null); onServer(row, { action: 'create' }, 'newServer'); }
  };
  /** The deployment chosen for a question, until it is answered. */
  const [chosen, setChosen] = React.useState<Readonly<Record<string, InventoryDeploymentChoice>>>({});
  /** The servers another deployment is asked for, in its window. */
  const [placing, setPlacing] = React.useState<{ name: string; rows: InventoryDifference[]; onSave: (rows: InventoryDifference[], choice: InventoryDeploymentChoice) => void } | null>(null);
  /** The deployment just chosen on a line, until what will change is read again. */
  const [moved, setMoved] = React.useState<{ group: string; to: InventoryDeploymentChoice } | null>(null);
  /** The site chosen for a place, until it is answered, and whether the places beside it have the same. */
  const [sites, setSites] = React.useState<Readonly<Record<string, { site?: InventorySiteAnswer; also?: boolean }>>>({});
  const [placesShown, setPlacesShown] = React.useState(PLACES_SHOWN);
  const serversAt = (place: string) => readAll(inventoryApi.listServers, { source, state: 'to_decide', reason: 'site_unknown', place });
  /** An answer that needs every server of a place, on screen or not. */
  const forPlace = async (place: string, stepsOf: (rows: InventoryServer[]) => DecisionStep[], message: (changed: number) => string) => {
    setWorking(true);
    try {
      send(stepsOf(await serversAt(place)), message);
      await settled();
    } catch (error) {
      setRefusal(getApiErrorMessage(error, t, t(`${K}loadFailed`)));
    } finally {
      setWorking(false);
    }
  };
  const answerPlace = ({ place, beside }: InventoryPlace) => {
    const { site, also } = sites[place];
    const step = (servers?: string[]): DecisionStep => ({ kind: 'places', rows: [{ place, answered: also && beside ? beside.place : place, servers }], decision: site! });
    const message = said('placed', place);
    // A file keeps no place: the answer is on its servers.
    if (source === 'glpi') send([step()], message);
    else void forPlace(place, (rows) => [step(rows.map(({ id }) => id))], message);
  };
  const saidChosen = ({ deployments }: InventoryDifference, name: string, to: InventoryDeploymentChoice) => said('chosen', name, { target: (deployments && deploymentText(t, deployments, to)) ?? '' });
  const answerDifference = ({ rows }: DifferenceRow, name: string, answer: InventoryDifferenceAnswer | null, deployment: InventoryDeploymentChoice | null = null) => (
    send(
      [{ kind: 'differences', rows, decision: answer, chosen: deployment ?? undefined }],
      answer === 'take' && deployment ? saidChosen(rows[0], name, deployment) : said(answer === 'take' ? 'taken' : answer === 'keep' ? 'keptAsIs' : 'takenBack', name),
    )
  );
  /** The servers of an application that go to one deployment without a question. */
  const placedIn = async (application: string, deployment: InventoryDeploymentChoice) => (
    await readAll(({ page: at, limit }) => inventoryApi.differences({ source, kind: 'deployment_proposed', application, page: at, limit }), {})
  ).filter((row) => choiceValue(row.deployments?.chosen) === choiceValue(deployment));
  /** They go to another one: all of them, or `rows`. */
  const place = async (application: { id: string; name: string }, offer: InventoryPlacement, from: InventoryDeploymentChoice, to: InventoryDeploymentChoice, rows?: InventoryDifference[]) => {
    setResult(null);
    if (!rows) setMoved({ group: `${application.id}|${choiceValue(from)}`, to });
    await decide(
      async () => [{ kind: 'differences', rows: rows ?? await placedIn(application.id, from), decision: 'take', chosen: to }],
      said('chosen', application.name, { target: deploymentText(t, offer, to) ?? '' }),
    );
    // Already read again after the answer: this waits for it.
    await queryClient.invalidateQueries({ queryKey: PREVIEW_KEY }, { cancelRefetch: false });
    setMoved(null);
  };
  const placeElsewhere = async (application: { id: string; name: string }, offer: InventoryPlacement, from: InventoryDeploymentChoice) => {
    setWorking(true);
    try {
      const rows = await placedIn(application.id, from);
      if (rows.length > 0) setPlacing({ name: application.name, rows, onSave: (some, to) => { void place(application, offer, from, to, some); } });
      else await refresh();
    } catch (error) {
      setRefusal(getApiErrorMessage(error, t, t(`${K}loadFailed`)));
    } finally {
      setWorking(false);
    }
  };
  /** The questions to answer with all those alike: between the same two sites, or for the same application in the same environment. */
  const [alike, setAlike] = React.useState<Readonly<Record<string, boolean>>>({});
  const isAlike = (row: InventoryDifference) => (other: InventoryDifference) => other.kind === row.kind && (
    row.kind === 'location_differs' ? other.recorded?.version === row.recorded?.version && other.read?.version === row.read?.version
      : (row.kind === 'no_deployment' || row.kind === 'several_deployments') && !!row.application && !isWithheld(row.application) && !!other.application && !isWithheld(other.application)
        && other.application.id === row.application.id && other.deployments?.environment === row.deployments?.environment);
  const answerAlike = async (row: InventoryDifference, name: string, answer: InventoryDifferenceAnswer, deployment?: InventoryDeploymentChoice) => {
    setWorking(true);
    try {
      const rows = await readAll(({ page: at, limit }) => inventoryApi.differences({ source, kind: row.kind, answer: 'open', page: at, limit }), {});
      send(
        [{ kind: 'differences', rows: rows.filter(isAlike(row)), decision: answer, chosen: deployment }],
        answer === 'take' && deployment ? saidChosen(row, name, deployment) : said(answer === 'take' ? 'takenAll' : 'keptAll', null),
      );
      await settled();
    } catch (error) {
      setRefusal(getApiErrorMessage(error, t, t(`${K}loadFailed`)));
    } finally {
      setWorking(false);
    }
  };
  const acceptSuggested = async () => {
    setWorking(true);
    try {
      const asked = { source, state: 'to_decide' as const, suggested: true };
      const [servers, rows] = await Promise.all([
        (summary?.suggested_by_kad?.servers ?? 0) > 0 ? readAll(inventoryApi.listServers, asked) : [],
        (summary?.suggested_by_kad?.software ?? 0) > 0 ? readAll(inventoryApi.listSoftware, asked) : [],
      ]);
      send([{ kind: 'servers', rows: servers, decision: { action: 'accept' } }, { kind: 'software', rows, decision: { action: 'accept' } }], said('accepted', null));
      await settled();
    } catch (error) {
      setRefusal(getApiErrorMessage(error, t, t(`${K}loadFailed`)));
    } finally {
      setWorking(false);
    }
  };

  /** The values chosen and not read again yet, by server. */
  const [drafts, setDrafts] = React.useState<Readonly<Record<string, InventoryNewAsset>>>({});
  /** The same, for a choice made before the screen is drawn again. */
  const drafted = React.useRef(drafts);
  const draft = (next: Readonly<Record<string, InventoryNewAsset>>) => { drafted.current = next; setDrafts(next); };
  const assetOf = (row: InventoryServer): InventoryNewAsset => drafted.current[row.id] ?? row.proposal?.asset ?? { kind: '', environment: 'prod', location_id: '' };
  const edits = React.useRef(0);
  /** One value of a new server, or of all of them: it shows at once and is kept as it is chosen. */
  const changeServers = async (one: InventoryServer | null, patch: Partial<InventoryNewAsset>) => {
    setResult(null);
    edits.current += 1;
    const mine = edits.current;
    const chosen = new Map((one ? [one] : created.rows).map((row) => [row.id, { ...assetOf(row), ...patch }]));
    draft({ ...drafted.current, ...Object.fromEntries(chosen) });
    // All of them, or all those the search shows, are read once the earlier choices are kept: each has its own values, but for this one.
    await decide(async () => {
      const rows = one ? [one] : await readAll(inventoryApi.listServers, { ...byName, state: 'ready', action: 'create' });
      return grouped(rows, (row) => ({ decision: (one && chosen.get(row.id)) || { ...row.proposal!.asset!, ...patch } }))
        .map(({ rows: same, decision }) => ({ kind: 'servers' as const, rows: same, decision: { action: 'create' as const, asset: decision } }));
    }, null);
    // A later choice still shows its own.
    if (mine === edits.current) draft({});
  };

  const letKadCheck = async () => {
    setStartingKad(true);
    try {
      const { started: begun } = await inventoryApi.runKad();
      if (!begun) notify({ message: t(`${K}kad.nothing`), tone: 'info' });
      await queryClient.invalidateQueries({ queryKey: [...INVENTORY_KEY, 'summary'] });
    } catch (error) {
      setRefusal(getApiErrorMessage(error, t, t(`${K}kad.runFailed`)));
    } finally {
      setStartingKad(false);
    }
  };

  const write = async () => {
    setWriting(true);
    setRefusal(null);
    setResult(null);
    try {
      // The answers just given count: the plan is the one of the lists they leave.
      if (!(await settled())) return;
      const { digest } = await queryClient.fetchQuery<InventoryPreview>({ queryKey: previewKey, queryFn: readPreview, staleTime: Infinity });
      // Counted with that plan: an answer given just before the click is in it.
      const ready = queryClient.getQueryData<InventorySummary>(summaryKey);
      const taken = queryClient.getQueryData<InventoryDifferencePage>(countsKey)?.counts.take ?? 0;
      const report = await inventoryApi.apply(digest, { source });
      forget();
      setResult({ software: ready?.software.ready ?? 0, updates: (ready?.servers_to_update ?? 0) + (ready?.records_to_complete ?? 0) + taken, report });
      await refresh();
      // The records and what is read from them.
      void queryClient.invalidateQueries({ predicate: ({ queryKey }) => /^(asset|technolog|vulnerabilit|application)/.test(String(queryKey[0])) });
    } catch (error) {
      const changed = getApiErrorCode(error as Parameters<typeof getApiErrorCode>[0]) === 'inventory_changed';
      if (changed) await refresh();
      setRefusal(changed ? t(`${K}review.changed`) : getApiErrorMessage(error, t, t(`${K}apply.failed`)));
    } finally {
      setWriting(false);
    }
  };

  // ---------- The rows ----------
  const stays = (kind: DecisionStep['kind']) => (row: { id: string }) => !leaving.has(rowKeyOf(kind, row.id));
  const open = (kind: 'software' | 'servers', row: { id: string; name: string }) => () => setDetail({ kind, id: row.id, name: row.name });
  /** A number of servers opens their list; names say it all. */
  const onServers = (row: InventorySoftware, text: string) => (row.servers > 0 && !namesServers(row) ? <CountLink onClick={open('software', row)}>{text}</CountLink> : text);
  const differenceRows = (rows: Parameters<typeof byKey>[0]) => byKey(rows).filter(({ row }) => !leaving.has(rowKeyOf('differences', row.key)));
  const askedPlaces = (unplaced.places > 0 ? placesQuery.data?.items ?? [] : []).filter(({ place, asked: waiting, asked_names: names }) => (
    waiting > 0 && !leaving.has(rowKeyOf('places', place)) && [place, ...names].some((text) => text.toLowerCase().includes(q.toLowerCase()))));
  const questions: Question[] = [
    ...askedPlaces.slice(0, placesShown).map((item): Question => {
      const { place, asked: waiting, asked_names: names, beside } = item;
      const { site, also = false } = sites[place] ?? {};
      const choose = (next: { site?: InventorySiteAnswer; also?: boolean }) => setSites((current) => ({ ...current, [place]: { ...current[place], ...next } }));
      return {
        key: `places:${place}`, name: place, on: t(`${K}places.servers`, { count: waiting }), ask: t(`${K}places.ask`),
        why: [names.join(', '), waiting > names.length && t(`${K}places.more`, { count: waiting - names.length })].filter(Boolean).join(' · '),
        field: (
          <Box sx={{ width: 260, mr: 0.75 }}>
            <LocationSelect
              hideLabel
              textFieldSx={rowFieldSx}
              label={`${t(`${K}create.location`)}: ${place}`}
              placeholder={t(`${K}places.choose`)}
              value={site && 'location_id' in site ? site.location_id : null}
              pending={site && 'new_location' in site ? site.new_location : undefined}
              onChange={(location) => choose({ site: location ? { location_id: location } : undefined })}
              onNew={(created) => choose({ site: { new_location: created } })}
              disabled={working || writing}
            />
          </Box>
        ),
        also: source === 'glpi' && beside ? { label: t(`${K}places.also`, { count: beside.places, place: beside.place }), checked: also, onChange: (checked) => choose({ also: checked }) } : undefined,
        answers: [
          { key: 'choose', label: t(`${K}differences.choose`), disabled: !site, onClick: () => answerPlace(item) },
          { key: 'ignore', label: t(`${K}actions.ignore`), onClick: () => { void forPlace(place, (rows) => [{ kind: 'servers', rows, decision: { action: 'set_aside' } }], said('placeIgnored', place)); } },
        ],
      };
    }),
    ...askedServers.rows.filter(stays('servers')).map((row): Question => ({
      key: `servers:${row.id}`, name: row.name, onOpen: open('servers', row), version: osText(row.os),
      ...serverQuestion(t, row, {
        accept: () => onServer(row, { action: 'accept' }, 'accepted'),
        create: () => create(row),
        choose: () => setAsking({ ask: 'server', row, settled: false }),
        ignore: () => onServer(row, { action: 'set_aside' }, 'ignored'),
      }),
    })),
    ...askedSoftware.rows.filter(stays('software')).map((row): Question => ({
      key: `software:${row.id}`, name: row.name, onOpen: open('software', row), version: versionsText(t, row), on: onServers(row, t(`${K}review.on`, { servers: serversText(t, row) })),
      ...softwareQuestion(t, row, {
        accept: () => onSoftware(row, { action: 'accept' }, row.suggested === SET_ASIDE ? 'ignored' : row.suggested === NEW_UTILITY ? NEW_AS.utility : 'accepted'),
        link: (target) => linkTo(row, target),
        choose: () => setAsking({ ask: 'software', row, settled: false }),
        ignore: () => onSoftware(row, { action: 'set_aside' }, 'ignored'),
      }),
    })),
    ...differenceRows(askedDifferences.rows).map((item): Question => {
      const words = differenceWords(t, locale, item);
      const page = differencePage(item.row);
      const { key, can_take, deployments } = item.row;
      const several = askedDifferences.rows.some((row) => row.key !== key && isAlike(item.row)(row));
      const answer = (given: InventoryDifferenceAnswer, deployment?: InventoryDeploymentChoice) => (
        several && alike[key] ? void answerAlike(item.row, words.name, given, deployment) : answerDifference(item, words.name, given, deployment));
      const offer = can_take ? deployments : undefined;
      // One retired since is no longer a choice.
      const picked = offer ? [chosen[key], offer.chosen].find((choice) => deploymentText(t, offer, choice)) ?? null : null;
      const choose = (choice: InventoryDeploymentChoice) => setChosen((current) => ({ ...current, [key]: choice }));
      return {
        key: `differences:${item.row.key}`, name: words.name, on: words.on && t(`${K}review.on`, { servers: words.on }), ask: words.ask, why: words.why,
        field: offer && (
          <DeploymentSelect
            name={words.name}
            offer={offer}
            chosen={picked}
            disabled={working || writing}
            onChoose={choose}
            onOther={() => setPlacing({ name: words.name, rows: [item.row], onSave: (_, choice) => { choose(choice); answer('take', choice); } })}
          />
        ),
        answers: [
          ...(words.take ? [{ key: 'take', label: words.take, disabled: !!offer && !picked, onClick: () => answer('take', picked ?? undefined) }] : page ? [{ key: 'open', label: t(`${K}differences.open`), to: page }] : []),
          { key: 'keep', label: words.keep, onClick: () => answer('keep') },
        ],
        also: several ? { label: t(`${K}places.alsoServers`), checked: !!alike[key], onChange: (checked) => setAlike((current) => ({ ...current, [key]: checked })) } : undefined,
      };
    }),
  ];
  const edit = (onClick: () => void) => ({ key: 'edit', label: t(`${K}actions.edit`), onClick });
  const cancel = (onClick: () => void) => ({ key: 'cancel', label: t(`${K}actions.cancel`), onClick });
  /** A person's answer is taken back; what Kadratis or Kad said is corrected. */
  const correct = (row: InventoryServer | InventorySoftware) => (row.decided_by === 'person'
    ? cancel(() => ('versions' in row ? onSoftware(row, 'undo', 'takenBack') : onServer(row, 'undo', 'takenBack')))
    : edit(() => setAsking('versions' in row ? { ask: 'software', row, settled: true } : { ask: 'server', row, settled: true })));
  const byKad = (row: InventoryServer | InventorySoftware) => (row.decided_by === 'kad' ? <KadMark why={row.decision_note} /> : null);
  const newRows = created.rows.filter(stays('servers'));
  const serverChange = (row: InventoryServer): Change => ({
    key: `servers:${row.id}`, name: row.name, onOpen: open('servers', row), note: osText(row.os) || null,
    to: (
      <>
        {row.asset && <div>{row.asset.name}{row.asset.reference && <Tag>{row.asset.reference}</Tag>}</div>}
        {updatesText(t, row.updates).map((text) => <div key={text}>{text}</div>)}
      </>
    ),
    side: byKad(row) ?? (row.state === 'ready' ? reasonText(t, row) : null),
    actions: [correct(row)],
  });
  const linkedRows = linked.rows.filter(stays('servers')).map(serverChange);
  const identified = (plan?.identified?.items ?? []).filter(({ name, product }) => [name, product].some((one) => one.toLowerCase().includes(q.toLowerCase())));
  const updatedRows = [
    ...updated.rows.filter(stays('servers')).map(serverChange),
    ...differenceRows(takenDifferences.rows).map((item): Change => {
      const words = differenceWords(t, locale, item);
      return {
        key: `differences:${item.row.key}`, name: words.name, to: words.change, side: words.on,
        actions: [cancel(() => answerDifference(item, words.name, null))],
      };
    }),
    ...identified.map(({ id, reference, name, product, editor }): Change => ({
      key: `records:${id}`, name, to: t(`${K}proposal.${editor ? 'identifiesWithEditor' : 'identifies'}`, { product, editor }), side: reference, actions: [],
    })),
  ];
  /** What the operating systems of the servers add, beside the software. */
  const ofSystems = toWrite > 0 ? plan?.operating_systems.technologies : undefined;
  const systemRows = (ofSystems?.items ?? []).map(({ target, servers }): Change => {
    const name = targetName(t, target);
    return { key: `systems:${name}`, name, note: t(`${K}detail.os`), to: t(`${K}proposal.new`), side: t(`${K}review.servers`, { count: servers }), actions: [] };
  }).filter(({ name }) => name.toLowerCase().includes(q.toLowerCase()));
  const newSystems = q ? systemRows.length : ofSystems?.created ?? 0;
  /** The type of a record to create, changed on the line. */
  const typeMenu = (row: InventorySoftware, target: NewTarget) => {
    const type = typeOf(target);
    return (
      <Select
        variant="standard"
        value={type}
        onChange={(event) => linkTo(row, asType(target, event.target.value as InventorySoftwareType))}
        SelectDisplayProps={{ 'aria-label': t(`${K}proposal.typeOf`, { name: row.name }) } as React.HTMLAttributes<HTMLDivElement>}
        sx={{ ...inlineControlSx, '& .MuiSelect-select': { fontSize: '12px !important', color: 'kanap.text.secondary' } }}
      >
        {TYPES.filter((one) => one !== 'application' || applications || type === one).map((one) => <MenuItem key={one} value={one} sx={drawerMenuItemSx}>{t(`${K}proposal.${NEW_AS[one]}`)}</MenuItem>)}
      </Select>
    );
  };
  const softwareChange = (row: InventorySoftware): Change => {
    const { target, fills } = row;
    const fresh = isNewTarget(target);
    const filled = fills?.total ? [t(`${K}proposal.number`, { numbers: fills.items.map(({ number }) => number).join(', ') }), fills.total > fills.items.length && t(`${K}versions.more`, { count: fills.total - fills.items.length })].filter(Boolean).join(' · ') : null;
    // On a new record his reason is read at once: it says the type too.
    const environments = target?.kind === 'new_application'
      ? Array.from(new Set((plan?.applications.deployments?.items ?? []).flatMap(({ application, environment }) => (!isWithheld(application) && application.kind === 'new_application' && application.name === target.name ? [environment] : [])))).sort(compareEnvironments)
      : [];
    const reasoned = fresh && row.decided_by === 'kad' && row.decision_note;
    const application = target?.kind === 'application' && !isWithheld(target) ? target : null;
    const placement = application && plan?.applications.placements?.find((one) => !isWithheld(one.application) && one.application.id === application.id);
    return {
      key: `software:${row.id}`, name: row.name, onOpen: open('software', row), version: versionsText(t, row), note: unreadableText(t, row) || null,
      to: target && (
        <>
          {fresh
            ? <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 1 }}><span>{targetName(t, target)}</span>{typeMenu(row, target)}</Box>
            : <>{targetName(t, target)}{'reference' in target && target.reference && <Tag>{target.reference}</Tag>}</>}
          {environments.length > 0 && <Box sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>{t(`${K}proposal.deployments`, { count: environments.length, environments: environments.map((one) => environmentLabel(t, one)).join(', ') })}</Box>}
          {application && placement && placement.groups.map((group) => {
            // Said when they are not all the servers of the line.
            const servers = (placement.groups.length > 1 || group.servers < row.servers) && [group.items.join(', '), group.servers > group.items.length && t(`${K}places.more`, { count: group.servers - group.items.length })].filter(Boolean).join(' · ');
            return (
              <Box key={choiceValue(group.chosen)} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 1, fontSize: 12, color: 'kanap.text.tertiary' }}>
                <DeploymentSelect
                  inline
                  name={servers ? `${application.name} (${servers})` : application.name}
                  offer={placement}
                  chosen={moved?.group === `${application.id}|${choiceValue(group.chosen)}` ? moved.to : group.chosen}
                  disabled={working || writing || !!moved}
                  onChoose={(to) => { void place(application, placement, group.chosen, to); }}
                  onOther={() => { void placeElsewhere(application, placement, group.chosen); }}
                />
                {servers && <span>{servers}</span>}
              </Box>
            );
          })}
          {filled && <Box sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>{filled}</Box>}
          {reasoned && <Box sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}><KadMark /> {reasoned}</Box>}
        </>
      ),
      side: <>{onServers(row, serversText(t, row))}{row.decided_by === 'kad' && !reasoned && <>{' · '}{byKad(row)}</>}</>,
      actions: [correct(row)],
    };
  };
  const softwareRows = Object.fromEntries(TYPES.map((type) => [type, software[type].rows.filter(stays('software')).map(softwareChange)])) as Record<InventorySoftwareType, Change[]>;
  softwareRows.technology.push(...systemRows);
  const back = (onClick: () => void) => ({ key: 'back', label: t(`${K}actions.takeBack`), onClick });
  const why = (row: InventoryServer | InventorySoftware) => (row.reason === 'person' ? reasonText(t, row) : row.decision_note);
  /** What a rule left aside comes back by saying what it is. */
  const asideRows: Change[] = [
    ...asideServers.rows.filter(stays('servers')).map((row): Change => ({
      key: `servers:${row.id}`, name: row.name, onOpen: open('servers', row), version: osText(row.os), to: why(row),
      actions: [back(() => (row.decided_by === 'rule' ? setAsking({ ask: 'server', row, settled: false }) : onServer(row, 'undo', 'takenBack')))],
    })),
    ...asideSoftware.rows.filter(stays('software')).map((row): Change => ({
      key: `software:${row.id}`, name: row.name, onOpen: open('software', row), version: versionsText(t, row), to: why(row), side: onServers(row, serversText(t, row)),
      actions: [back(() => (
        // One utility among those left aside: this one is recorded, the others stay there.
        row.reason === NEW_UTILITY ? linkTo(row, row.target && !isWithheld(row.target) ? row.target : { kind: 'new', name: row.name, editor: publisherName(row.publisher) || null, as: 'utility' })
          : row.decided_by === 'rule' ? setAsking({ ask: 'software', row, settled: false }) : onSoftware(row, 'undo', 'takenBack')))],
    })),
    ...differenceRows(keptDifferences.rows).map((item): Change => {
      const words = differenceWords(t, locale, item);
      return { key: `differences:${item.row.key}`, name: words.name, to: words.why, side: words.on, actions: [back(() => answerDifference(item, words.name, null))] };
    }),
  ];

  // ---------- The screen ----------
  const lists = [askedServers, askedSoftware, askedDifferences, created, linked, updated, ...Object.values(software), takenDifferences];
  const failed = lists.some((list) => list.failed) || differenceCounts.isError || placesQuery.isError;
  const allRead = started && !!differenceCounts.data && (unplaced.places === 0 || !!placesQuery.data) && lists.every((list) => list.ready);
  // Once shown, the page stays while the first row of a list is read: an answer given meanwhile must reach its button.
  const [shown, setShown] = React.useState(false);
  if (allRead && !shown) setShown(true);
  const loaded = started && (allRead || shown);
  const asked = (summary ? summary.software.to_decide + askedAlone + unplaced.places : 0) + differs.open;
  const askedFound = q ? askedPlaces.length + askedServers.total + askedSoftware.total + askedDifferences.total : asked;
  const changesFound = q ? created.total + linked.total + updated.total + TYPES.reduce((sum, type) => sum + software[type].total, 0) + takenDifferences.total + identified.length + newSystems : toWrite + newSystems;
  const left = (summary ? summary.software.set_aside + summary.servers.set_aside : 0) + differs.keep;
  const suggested = (summary?.suggested_by_kad?.software ?? 0) + (summary?.suggested_by_kad?.servers ?? 0);
  const waitsForKad = kadRuns && !peeking;
  // He goes by himself after a reading: a pass that stopped before the end can be started again.
  const offersKad = (kad?.state === 'off' || kad?.state === 'idle') && kad.remaining > 0;
  // Without a model there is nothing to start, and the reason stays.
  const kadProblem = offersKad || (kad?.problem === 'setup' && asked > 0) ? kad?.problem : null;
  const label = source === 'glpi' ? sourceName(t, 'glpi') : read?.filename || t(`${K}review.yourFile`);
  // What the last reading held: a file adds to the ones before, and the line names that file.
  const held = read?.last_read ?? { servers: read?.servers ?? 0, software: summary ? Object.values(summary.software).reduce((sum, count) => sum + count, 0) : 0 };

  /** GLPI at another address: nothing is automatic before a person has confirmed its servers, even with nothing to write. */
  const confirms = !!glpi?.last.notices.some(({ code }) => code === 'apply_first');
  const writeButton = (words: string) => (
    <Button variant="action-primary" disabled={writing || working} aria-busy={writing || undefined} onClick={() => { void write(); }}>
      <WorkingLabel working={writing}>{words}</WorkingLabel>
    </Button>
  );

  const resultText = () => {
    if (!result) return null;
    const { report } = result;
    const refusedOf = (...kinds: string[]) => report.refused.items.filter(({ kind }) => kinds.includes(kind)).length;
    const said = (counts: ReadonlyArray<readonly [string, number]>) => counts.filter(([, count]) => count > 0).map(([key, count]) => t(`${K}result.${key}`, { count }));
    const bySystems = report.operating_systems.technologies?.created ?? 0;
    // The new records are among the software linked, those of the operating systems aside: how many of each type.
    const made = said([['applications', report.applications.created ?? 0], ['technologies', report.technologies.created - bySystems], ['utilities', report.utilities?.created ?? 0]]);
    const linkedSoftware = said([['software', Math.max(0, result.software - refusedOf('software'))]]).map((text) => (made.length > 0 ? `${text} (${made.join(', ')})` : text));
    const parts = [
      ...said([['serversCreated', report.servers.created], ['serversLinked', report.servers.linked], ['locations', report.locations?.created ?? 0], ['systemTechnologies', bySystems]]),
      ...linkedSoftware,
      ...said([['records', Math.max(0, result.updates - refusedOf('operating_system', 'difference'))]]),
    ];
    return [
      parts.length > 0 ? t(`${K}result.done`, { what: parts.join(', ') }) : t(`${K}result.nothing`),
      report.refused.total > 0 && t(`${K}result.refused`, { count: report.refused.total }),
      asked > 0 && t(`${K}result.asked`, { count: asked }),
    ].filter(Boolean).join(' ');
  };

  const body = () => {
    if (!summary) return null;
    if (dropping || (!started && !glpi)) {
      return (
        <FileDrop
          onCancel={started ? () => setDropping(false) : undefined}
          onLoaded={(said) => { setNotes(said); setDropping(false); setTyped(''); readAgain(); }}
        />
      );
    }
    if (!started) return <Empty action={glpi && <GlpiReadButton glpi={glpi} onRefused={setRefusal} />}>{glpi && !glpi.enabled ? <GlpiOff /> : t(`${K}glpi.first`)}</Empty>;
    if (failed) {
      return <Alert severity="error" sx={{ mt: 2 }} action={<Button variant="action" onClick={() => { void refresh(); }}>{t('common:buttons.retry')}</Button>}>{t(`${K}loadFailed`)}</Alert>;
    }
    if (!loaded) return null;
    const groups = [
      { key: 'created', count: created.total, rows: newRows.length },
      { key: 'linked', count: linked.total, rows: linkedRows.length },
      { key: 'updated', count: updated.total + takenDifferences.total + (q ? identified.length : toComplete), rows: updatedRows.length },
      ...TYPES.map((type) => ({ key: type as string, count: software[type].total + (type === 'technology' ? newSystems : 0), rows: softwareRows[type].length })),
    ].filter(({ rows }) => rows > 0);
    const title = (key: string) => t(`${K}groupsOfChanges.${key}`, { count: groups.find((group) => group.key === key)?.count ?? 0 });
    const shows = (key: string) => groups.some((group) => group.key === key);
    const nextOf = (list: { rows: readonly unknown[]; total: number; more: { onMore: () => void; loading: boolean } }) => <More shown={list.rows.length} total={list.total} {...list.more} />;
    const asks = questions.length > 0 || kadRuns || !!ended || offersKad || !!kadProblem;
    return (
      <>
        {asks && (
          <Section
            title={waitsForKad || askedFound === 0 ? t(`${K}review.asks`) : t(`${K}review.asksCount`, { count: askedFound })}
            hint={questions.length > 0 && !waitsForKad ? t(`${K}review.asksHint`) : null}
            action={!waitsForKad && !q && suggested > 1
              ? <Box component="button" type="button" disabled={working} onClick={() => { void acceptSuggested(); }} sx={{ ...tealLinkSx, fontSize: 13 }}>{t(`${K}review.acceptSuggested`, { count: suggested })}</Box>
              : null}
          >
            {kad && (
              <KadProgress
                suggested={suggested}
                kad={kad}
                done={ended}
                onClose={() => setKnownPass(lastPass?.id ?? null)}
                action={waitsForKad && asked > 0 ? <Box component="button" type="button" onClick={() => setPeeking(true)} sx={{ ...tealLinkSx, fontSize: 13 }}>{t(`${K}kad.peek`)}</Box> : undefined}
              />
            )}
            {(offersKad || kadProblem) && (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.25, mb: 1, fontSize: 13, color: 'kanap.text.secondary' }}>
                {offersKad && (
                  <Button variant="action" size="small" disabled={startingKad} aria-busy={startingKad || undefined} onClick={() => { void letKadCheck(); }}>
                    <WorkingLabel working={startingKad}>{t(`${K}kad.run`)}</WorkingLabel>
                  </Button>
                )}
                {kadProblem && <Box component="span" role="status" sx={{ flex: '1 1 240px' }}>{t(`${K}kad.problem.${kadProblem}`)}</Box>}
              </Box>
            )}
            {!waitsForKad && (
              <Questions rows={questions} busy={working || writing}>
                <More shown={Math.min(placesShown, askedPlaces.length)} total={askedPlaces.length} onMore={() => setPlacesShown(placesShown + PLACES_SHOWN)} />
                {[askedServers, askedSoftware, askedDifferences].map((list, index) => <React.Fragment key={index}>{nextOf(list)}</React.Fragment>)}
              </Questions>
            )}
          </Section>
        )}
        {groups.length > 0 && (
          <Section title={t(`${K}review.changes`, { count: changesFound })} hint={t(`${K}review.changesHint`)}>
            <Changes>
              {shows('created') && (
                <ChangeGroup title={title('created')}>
                  <NewServers
                    rows={newRows}
                    total={created.total}
                    assetOf={assetOf}
                    onChange={(row, patch) => { void changeServers(row, patch); }}
                    onOpen={(row) => open('servers', row)()}
                    onChoose={(row) => setAsking({ ask: 'server', row, settled: true })}
                    onIgnore={(row) => onServer(row, { action: 'set_aside' }, row.software > 0 ? 'ignoredWithSoftware' : 'ignored')}
                  />
                  {nextOf(created)}
                </ChangeGroup>
              )}
              {shows('linked') && <ChangeGroup title={title('linked')}>{linkedRows.map((row) => <ChangeRow key={row.key} row={row} />)}{nextOf(linked)}</ChangeGroup>}
              {shows('updated') && <ChangeGroup title={title('updated')}>{updatedRows.map((row) => <ChangeRow key={row.key} row={row} />)}{nextOf(updated)}{nextOf(takenDifferences)}</ChangeGroup>}
              {TYPES.filter(shows).map((type) => (
                <ChangeGroup
                  key={type}
                  title={title(type)}
                  action={type === 'utility' && setsUtilities && summary.utilities_inventoried
                    ? <Box component="button" type="button" disabled={working || writing} onClick={() => { void listUtilities(false); }} sx={rowActionSx}>{t(`${K}review.leaveUtilities`)}</Box>
                    : undefined}
                >
                  {softwareRows[type].map((row) => <ChangeRow key={row.key} row={row} />)}
                  {nextOf(software[type])}
                </ChangeGroup>
              ))}
            </Changes>
          </Section>
        )}
        {q && questions.length === 0 && groups.length === 0 && <Nothing>{t(`${K}empty.noMatch`)}</Nothing>}
        {/* The result already says it. */}
        {!q && !kadRuns && toWrite === 0 && !result && (confirms ? <Empty action={writeButton(t(`${K}review.confirm`))}>{t(`${K}empty.nothingReady`)}</Empty> : <Nothing>{t(`${K}empty.${asked > 0 ? 'nothingReady' : source === 'glpi' ? 'upToDateGlpi' : 'upToDate'}`)}</Nothing>)}
        {left > 0 && (
          <Fold open={asideOpen} onToggle={() => setAsideOpen(!asideOpen)} label={t(`${K}review.${asideOpen ? 'hideAside' : 'showAside'}`, { count: left })}>
            <Box sx={{ mb: 1, fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${K}groups.hint`)}</Box>
            <SetAsideGroups
              reasons={{ servers: { ...summary.set_aside_reasons.servers, [KEPT]: differs.keep }, software: summary.set_aside_reasons.software }}
              open={reason}
              onOpen={setReason}
            >
              {reason === NEW_UTILITY && setsUtilities && !summary.utilities_inventoried && (
                <Box sx={{ px: 1.75, py: 0.5, fontSize: 13 }}>
                  <Box component="button" type="button" disabled={working || writing} onClick={() => { void listUtilities(true); }} sx={tealLinkSx}>{t(`${K}review.listUtilities`)}</Box>
                </Box>
              )}
              {asideRows.length > 0
                ? asideRows.map((row) => <ChangeRow key={row.key} row={row} />)
                : [asideServers, asideSoftware, keptDifferences].every((list) => list.ready) && q ? <Box sx={{ px: 1.75, fontSize: 13, color: 'kanap.text.tertiary' }}>{t(`${K}empty.noMatch`)}</Box> : null}
              {[asideServers, asideSoftware, keptDifferences].map((list, index) => <React.Fragment key={index}>{nextOf(list)}</React.Fragment>)}
            </SetAsideGroups>
          </Fold>
        )}
      </>
    );
  };

  const { total: desks = 0, systems = [] } = summary?.workstations ?? {};
  const desksLine = desks > 0 && (
    <>
      {' · '}{systems.length === 1 ? t(`${K}source.workstationsOf`, { count: desks, system: systems[0] }) : t(`${K}source.workstations`, { count: desks })}{' '}
      <Box component="button" type="button" disabled={working || writing} aria-label={`${t(`${K}actions.takeBack`)}: ${t(`${K}groups.workstation`)}`} onClick={() => { void takeWorkstations(); }} sx={{ ...tealLinkSx, fontSize: 13 }}>{t(`${K}actions.takeBack`)}</Box>
    </>
  );
  const lines = started && !dropping;
  const searches = lines && loaded && !failed && (!!typed || asked + toWrite > 10 || asideOpen);
  return (
    <Box sx={{ maxWidth: IMPORT_WIDTH }}>
      <ImportHeader
        title={t(`${K}title`)}
        actions={started && (
          <>
            {glpi && <Button variant="action" component={RouterLink} to="/it/settings/glpi">{t('pages.netbox.tabs.mappings')}</Button>}
            {glpi ? <GlpiReadButton glpi={glpi} onRefused={setRefusal} /> : !dropping && <Button variant="action" onClick={() => setDropping(true)}>{t(`${K}actions.otherFile`)}</Button>}
            <HistoryPanelButton><InventoryHistory /></HistoryPanelButton>
            {lines && toWrite > 0 && writeButton(t(`${K}actions.write`, { count: toWrite + (ofSystems?.created ?? 0) }))}
          </>
        )}
      />
      {sources}
      {summaryQuery.isError && !summary && (
        <Alert severity="error" action={<Button variant="action" onClick={() => { void refresh(); }}>{t('common:buttons.retry')}</Button>}>{t(`${K}loadFailed`)}</Alert>
      )}
      {glpi && summary && (started || glpi.last.status !== 'never') && <GlpiSourceLine glpi={glpi} read={read} held={held} aside={desksLine} />}
      {!glpi && read && !dropping && (
        <SourceText>{sourceText(t, { source: label, date: formatShortDateTime(read.last_read_at, locale), ...held })}{desksLine}</SourceText>
      )}
      {result && lines && <ResultLine link={(result.report.utilities?.created ?? 0) > 0 ? { to: softwareListPath('utility'), label: t(`${K}result.seeUtilities`) } : null} onDetail={() => setReporting(true)} onClose={() => setResult(null)}>{resultText()}</ResultLine>}
      {notes.length > 0 && lines && <Alert severity="info" onClose={() => setNotes([])} sx={{ mt: 1.5 }}>{notes.map((note) => <div key={note}>{note}</div>)}</Alert>}
      {refusal && <Alert severity="warning" onClose={() => setRefusal(null)} sx={{ mt: 1.5 }}>{refusal}</Alert>}
      {searches && (
        <TextField
          variant="standard"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder={t(`${K}searchPlaceholder`)}
          inputProps={{ 'aria-label': t(`${K}search`) }}
          sx={{ mt: 2, width: 260, maxWidth: '100%' }}
        />
      )}
      {body()}

      {asking?.ask === 'software' && (
        <SoftwarePicker
          row={asking.row}
          onClose={() => setAsking(null)}
          onPick={(target) => linkTo(asking.row, target)}
          onIgnore={asking.settled ? () => { setAsking(null); onSoftware(asking.row, { action: 'set_aside' }, 'ignored'); } : undefined}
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
          onCreate={asking.row.proposal?.action === 'create' ? undefined : () => create(asking.row)}
          onIgnore={asking.settled ? () => { setAsking(null); onServer(asking.row, { action: 'set_aside' }, 'ignored'); } : undefined}
          onPick={(asset) => { setAsking(null); onServer(asking.row, { action: 'link', asset_id: asset.id }, 'chosen', { target: asset.name }); }}
        />
      )}
      {asking?.ask === 'create' && (
        <NewServersDialog
          name={asking.row.name}
          onClose={() => setAsking(null)}
          onSave={(asset) => { setAsking(null); onServer(asking.row, { action: 'create', asset }, 'newServer'); }}
        />
      )}
      {placing && (
        <DeploymentDialog name={placing.name} rows={placing.rows} onClose={() => setPlacing(null)} onSave={(rows, choice) => { setPlacing(null); placing.onSave(rows, choice); }} />
      )}
      {detail && <DetailDialog of={detail} onClose={() => setDetail(null)} />}
      {reporting && result && (
        <KanapDialog open title={t(`${K}apply.reportTitle`)} onClose={() => setReporting(false)} onSave={() => setReporting(false)} showSave={false} cancelLabel={t('common:buttons.close')} sx={{ maxWidth: 620 }}>
          <ApplicationSummary plan={result.report} />
        </KanapDialog>
      )}
    </Box>
  );
}
