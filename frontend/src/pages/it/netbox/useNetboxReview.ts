import React from 'react';
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  netboxApi,
  type NetboxAssetRef,
  type NetboxDecision,
  type NetboxPreviewResult,
} from '../../../api/endpoints/netbox';
import { netboxErrorText, rowKey } from './netboxText';

const REVIEW_KEY = ['netbox-review'];
/** After the last gesture, before the plan is calculated again. */
const ASK_AGAIN_MS = 600;
/** The server keeps what it read of Netbox this long: an older plan is read again on arrival. */
const FRESH_MS = 2 * 60 * 1000;

type Held = {
  /** Kept here only: the server learns them with each preview, and writes them on Apply. */
  decisions: NetboxDecision[];
  /** The name of the asset a decision links to. */
  labels: Record<string, NetboxAssetRef>;
  preview: NetboxPreviewResult | null;
  readAt: number;
  /** The changes made to the decisions, and the last one the plan takes into account. */
  asked: number;
  answered: number;
  /** The objects decided since the last plan: the server refuses them together. */
  pending: string[];
  /** One of them went back to an earlier state: without it, the plan on screen is not the one to keep. */
  reverted: boolean;
};
const EMPTY: Held = { decisions: [], labels: {}, preview: null, readAt: 0, asked: 0, answered: 0, pending: [], reverted: false };

/**
 * The plan of a synchronisation and the decisions held for it until Apply. Both outlive the page,
 * not the session: a person who comes back finds the decisions taken. `ready`: Netbox can be read.
 */
export function useNetboxReview({ ready }: { ready: boolean }) {
  const { t } = useTranslation(['it', 'errors']);
  const queryClient = useQueryClient();
  const { data: held = EMPTY } = useQuery<Held>({ queryKey: REVIEW_KEY, queryFn: skipToken, initialData: EMPTY, staleTime: Infinity, gcTime: Infinity });
  const [busy, setBusy] = React.useState<'read' | 'plan' | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [refusal, setRefusal] = React.useState<string | null>(null);
  const history = React.useRef<Array<{ keys: string[]; before: NetboxDecision[] }>>([]);
  const turn = React.useRef(0);
  const words = React.useRef(t);
  words.current = t;

  const now = React.useCallback(() => queryClient.getQueryData<Held>(REVIEW_KEY) ?? EMPTY, [queryClient]);
  const update = React.useCallback((next: Partial<Held>) => {
    queryClient.setQueryData<Held>(REVIEW_KEY, { ...now(), ...next });
  }, [now, queryClient]);

  /** `fresh`: Netbox is read again. Otherwise the server plans on what it has just read. */
  const ask = React.useCallback(async (fresh: boolean) => {
    const { decisions, asked } = now();
    turn.current += 1;
    const mine = turn.current;
    // An answer to older decisions never replaces a newer plan.
    const outdated = () => mine !== turn.current || now().asked !== asked;
    setBusy(fresh ? 'read' : 'plan');
    setFailed(false);
    try {
      const preview = await netboxApi.previewSync(fresh ? (decisions.length > 0 ? { decisions } : {}) : { decisions, reuse_inventory: true });
      if (outdated()) return;
      update({ preview, answered: asked, pending: [], reverted: false, ...(fresh ? { readAt: Date.now() } : {}) });
    } catch (error) {
      if (outdated()) return;
      setRefusal(netboxErrorText(error, words.current, words.current('pages.netbox.messages.previewFailed')));
      const status = (error as { response?: { status?: number } }).response?.status ?? 0;
      const { pending, reverted } = now();
      const refused = pending.length > 0 ? pending : decisions.map(rowKey);
      if (status < 400 || status >= 500 || refused.length === 0) {
        // Not an answer about the decisions: they stay, until Netbox is read again.
        setFailed(true);
        return;
      }
      // The plan on screen is the one of what is left, unless it was made with the refused decisions.
      const matches = !fresh && !reverted && pending.length > 0;
      update({
        decisions: now().decisions.filter((decision) => !refused.includes(rowKey(decision))),
        pending: [], reverted: false, asked: asked + 1, answered: matches ? asked + 1 : asked,
      });
    } finally {
      if (mine === turn.current) setBusy(null);
    }
  }, [now, update]);

  const arrived = React.useRef(false);
  React.useEffect(() => {
    if (!ready || busy || failed) return;
    const { preview, readAt } = now();
    const old = !arrived.current && Date.now() - readAt > FRESH_MS;
    arrived.current = true;
    if (!preview || old) void ask(true);
  }, [ask, busy, failed, held.preview, now, ready]);

  const behind = held.asked !== held.answered;
  React.useEffect(() => {
    if (!ready || !behind || failed || !now().preview) return undefined;
    const timer = window.setTimeout(() => { void ask(false); }, ASK_AGAIN_MS);
    return () => window.clearTimeout(timer);
  }, [ask, behind, failed, held.asked, now, ready]);

  React.useEffect(() => {
    if (held.decisions.length === 0) return undefined;
    // The decisions live in this tab only.
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [held.decisions.length]);

  /** `next` takes the place of what was decided on these objects. */
  const replace = React.useCallback((keys: string[], next: NetboxDecision[], labels: Record<string, NetboxAssetRef>, reverted: boolean) => {
    const { decisions, labels: known, asked, pending, reverted: before } = now();
    setRefusal(null);
    setFailed(false);
    update({
      decisions: [...decisions.filter((decision) => !keys.includes(rowKey(decision))), ...next],
      labels: { ...known, ...labels },
      asked: asked + 1,
      pending: Array.from(new Set([...pending, ...keys])),
      reverted: before || reverted,
    });
  }, [now, update]);

  const remember = React.useCallback((keys: string[]) => {
    history.current.push({ keys, before: now().decisions.filter((decision) => keys.includes(rowKey(decision))) });
  }, [now]);

  const decide = React.useCallback((next: NetboxDecision[], labels: Record<string, NetboxAssetRef> = {}) => {
    const keys = next.map(rowKey);
    remember(keys);
    replace(keys, next, labels, false);
  }, [remember, replace]);

  const takeBack = React.useCallback((keys: string[]) => {
    remember(keys);
    replace(keys, [], {}, true);
  }, [remember, replace]);

  const undo = React.useCallback(() => {
    const last = history.current.pop();
    if (last) replace(last.keys, last.before, {}, true);
  }, [replace]);

  return {
    ...held,
    /** The plan on screen is not the one of the decisions yet. */
    busy: busy !== null || (behind && !failed),
    /** Nothing to show before Netbox answers. */
    reading: ready && !held.preview && !failed,
    readingAgain: busy === 'read',
    /** The last request had no answer about the plan: what is on screen may not be what Apply would do. */
    failed,
    refusal,
    setRefusal,
    decide,
    takeBack,
    undo,
    /** What was just written cannot be undone: Z must not undo the gesture before it instead. */
    forget: React.useCallback(() => { history.current = []; }, []),
    read: React.useCallback(() => { setRefusal(null); void ask(true); }, [ask]),
    /** The records changed: the same reading of Netbox, planned again. */
    replan: React.useCallback(() => { if (now().preview) update({ asked: now().asked + 1 }); }, [now, update]),
    /** Apply has taken the plan and its decisions. */
    clear: React.useCallback(() => { history.current = []; turn.current += 1; setBusy(null); queryClient.setQueryData(REVIEW_KEY, EMPTY); }, [queryClient]),
  };
}
