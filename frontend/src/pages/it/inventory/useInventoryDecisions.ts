import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  inventoryApi,
  type InventoryChoices,
  type InventoryDecisionAnswer,
  type InventoryDeploymentChoice,
  type InventoryDifference,
  type InventoryDifferenceAnswer,
  type InventoryServer,
  type InventoryServerDecision,
  type InventorySiteAnswer,
  type InventorySkipped,
  type InventorySoftware,
  type InventorySoftwareDecision,
} from '../../../api/endpoints/inventory';
import { useNotify } from '../../../components/notify/NotifyProvider';
import { getApiErrorCode, getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { isWithheld, K, proposedChoice, skippedText, targetRef } from './inventoryText';

export const INVENTORY_KEY = ['inventory'] as const;
/** What the button writes, calculated beside the lists: a decision does not wait for it. */
export const PREVIEW_KEY = [...INVENTORY_KEY, 'preview'] as const;
/** The rows a decision route takes at once. */
const DECIDE_MAX = 500;

export type SoftwareStep = { kind: 'software'; rows: InventorySoftware[]; decision: InventorySoftwareDecision | 'undo'; note?: string };
export type ServerStep = { kind: 'servers'; rows: InventoryServer[]; decision: InventoryServerDecision | 'undo'; note?: string };
export type DifferenceStep = { kind: 'differences'; rows: InventoryDifference[]; decision: InventoryDifferenceAnswer | null; /** The deployment taken; without it, the one each row has. */ chosen?: InventoryDeploymentChoice };
/** The site of a place. `answered`: where the answer is kept, the place itself or the one it stands in. `servers`: those of a file, which keeps no place. */
export type PlaceRow = { place: string; answered: string; servers?: string[] };
export type PlaceStep = { kind: 'places'; rows: PlaceRow[]; decision: InventorySiteAnswer | null };
export type DecisionStep = SoftwareStep | ServerStep | DifferenceStep | PlaceStep;

export const rowKeyOf = (kind: DecisionStep['kind'], id: string) => `${kind}:${id}`;
const idsOf = (step: DecisionStep): string[] => {
  if (step.kind === 'differences') return Array.from(new Set(step.rows.map(({ key }) => key)));
  return step.kind === 'places' ? step.rows.map(({ place }) => place) : step.rows.map(({ id }) => id);
};

type Done = { steps: DecisionStep[]; /** Takes its notice away. */ dismiss?: () => void };

/** What Accept takes for these rows, as the page shows it: Kad's suggestion, else the first proposal. */
function acceptedOf(step: SoftwareStep | ServerStep, ids: string[]): InventoryChoices | undefined {
  if (step.decision === 'undo' || step.decision.action !== 'accept') return undefined;
  const rows: Array<InventorySoftware | InventoryServer> = step.rows;
  return Object.fromEntries(rows.flatMap((row) => { const choice = proposedChoice(row); return choice && ids.includes(row.id) ? [[row.id, choice]] : []; }));
}

/** Kept with the place for GLPI, on each server for a file. */
async function sendPlaces({ rows, decision }: PlaceStep, places: string[]): Promise<{ skipped: InventorySkipped[] }> {
  const skipped: InventorySkipped[] = [];
  for (const { answered, servers } of rows.filter(({ place }) => places.includes(place))) {
    if (!servers) await inventoryApi.answerPlace(answered, decision);
    for (let from = 0; from < (servers?.length ?? 0); from += DECIDE_MAX) {
      const ids = servers!.slice(from, from + DECIDE_MAX);
      skipped.push(...(await (decision ? inventoryApi.decideServers(ids, { action: 'create', site: decision }) : inventoryApi.undoServers(ids))).skipped);
    }
  }
  return { skipped };
}

function send(step: DecisionStep, ids: string[]): Promise<Pick<InventoryDecisionAnswer<unknown>, 'skipped' | 'left_links'>> {
  if (step.kind === 'places') return sendPlaces(step, ids);
  if (step.kind === 'differences') {
    const rows = step.rows.filter(({ key }) => ids.includes(key));
    const chosen = step.decision === 'take' ? rows.flatMap(({ key, deployments }) => { const choice = step.chosen ?? deployments?.chosen; return choice ? [[key, choice] as const] : []; }) : [];
    return inventoryApi.answerDifferences(ids, step.decision, Object.fromEntries(rows.map(({ key, value }) => [key, value])), Object.fromEntries(chosen));
  }
  if (step.kind === 'software') {
    return step.decision === 'undo' ? inventoryApi.undoSoftware(ids) : inventoryApi.decideSoftware(ids, step.decision, step.note, acceptedOf(step, ids));
  }
  return step.decision === 'undo' ? inventoryApi.undoServers(ids) : inventoryApi.decideServers(ids, step.decision, step.note, acceptedOf(step, ids));
}

/** Rows that go with the same call, together. */
export function grouped<R, D>(rows: readonly R[], of: (row: R) => { decision: D; note?: string }): Array<{ rows: R[]; decision: D; note?: string }> {
  const groups = new Map<string, { rows: R[]; decision: D; note?: string }>();
  rows.forEach((row) => {
    const next = of(row);
    const key = JSON.stringify(next);
    const group = groups.get(key);
    if (group) group.rows.push(row);
    else groups.set(key, { rows: [row], ...next });
  });
  return Array.from(groups.values());
}

/**
 * What puts rows back as they were. What the rules said comes back by the undo route; a decision a
 * person or Kad had taken is taken again, as the person's.
 */
export function stepsBack(before: readonly DecisionStep[]): DecisionStep[] {
  return before.flatMap((step): DecisionStep[] => {
    if (step.kind === 'differences') return grouped(step.rows, (row) => ({ decision: row.answer })).map((group) => ({ kind: 'differences', ...group }));
    // It had no answer: that is why it was asked.
    if (step.kind === 'places') return [{ ...step, decision: null }];
    if (step.kind === 'software') {
      return grouped<InventorySoftware, SoftwareStep['decision']>(step.rows, (row) => {
        const note = row.decision_note ?? undefined;
        if (row.decided_by === 'rule') return { decision: 'undo' };
        if (row.state === 'set_aside') return { decision: { action: 'set_aside' }, note };
        if (row.target && !isWithheld(row.target)) return { decision: { action: 'link', target: targetRef(row.target) }, note };
        return { decision: 'undo' };
      }).map((group) => ({ kind: 'software', ...group }));
    }
    return grouped<InventoryServer, ServerStep['decision']>(step.rows, (row) => {
      const note = row.decision_note ?? undefined;
      if (row.decided_by === 'rule') return { decision: 'undo' };
      if (row.state === 'set_aside') return { decision: { action: 'set_aside' }, note };
      if (row.proposal?.action === 'create' && row.proposal.asset) return { decision: { action: 'create', asset: row.proposal.asset }, note };
      if (row.proposal?.action === 'link' && row.asset) return { decision: { action: 'link', asset_id: row.asset.id }, note };
      return { decision: 'undo' };
    }).map((group) => ({ kind: 'servers', ...group }));
  });
}

/**
 * The answers given on the page: sent one after the other, the rows out of sight at once, each one
 * kept until the records are written, to be put back.
 */
export function useInventoryDecisions() {
  const { t } = useTranslation(['it', 'errors', 'common']);
  const notify = useNotify();
  const queryClient = useQueryClient();
  /** The rows decided and not read again yet. */
  const [leaving, setLeaving] = React.useState<ReadonlySet<string>>(new Set());
  const [refusal, setRefusal] = React.useState<string | null>(null);
  const history = React.useRef<Done[]>([]);
  const chain = React.useRef<Promise<void>>(Promise.resolve());
  /** An answer did not reach the server since `settled` was last asked. */
  const failed = React.useRef(false);

  const refresh = React.useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: PREVIEW_KEY });
    return queryClient.invalidateQueries({ queryKey: INVENTORY_KEY, predicate: ({ queryKey }) => queryKey[1] !== PREVIEW_KEY[1] });
  }, [queryClient]);

  const run = React.useCallback(async (asked: DecisionStep[] | (() => Promise<DecisionStep[]>)) => {
    const done: DecisionStep[] = [];
    const skipped: InventorySkipped[] = [];
    let changed = 0;
    let leftLinks = 0;
    let failure: string | null = null;
    try {
      for (const step of typeof asked === 'function' ? await asked() : asked) {
        const all = idsOf(step);
        for (let from = 0; from < all.length; from += DECIDE_MAX) {
          const ids = all.slice(from, from + DECIDE_MAX);
          const answer = await send(step, ids);
          skipped.push(...answer.skipped);
          leftLinks += answer.left_links ?? 0;
          const kept = new Set(answer.skipped.map(({ id }) => id));
          const written = new Set(ids.filter((id) => !kept.has(id)));
          if (written.size === 0) continue;
          changed += written.size;
          // Only the rows of this call that changed.
          if (step.kind === 'differences') done.push({ ...step, rows: step.rows.filter(({ key }) => written.has(key)) });
          else if (step.kind === 'places') done.push({ ...step, rows: step.rows.filter(({ place }) => written.has(place)) });
          else if (step.kind === 'software') done.push({ ...step, rows: step.rows.filter(({ id }) => written.has(id)) });
          else done.push({ ...step, rows: step.rows.filter(({ id }) => written.has(id)) });
        }
      }
    } catch (error) {
      const code = getApiErrorCode(error as Parameters<typeof getApiErrorCode>[0]);
      const known = code ? t(`${K}refusal.reasons.${code}`, { defaultValue: '' }) : '';
      failure = known
        ? t(`${K}refusal.title`, { count: 1, reasons: known })
        : getApiErrorMessage(error, t, t(`${K}refusal.failed`));
    }
    return { done, changed, skipped, leftLinks, failure };
  }, [t]);

  /** Puts back one decision: its notice goes with it. */
  const undo = React.useCallback((one: Done) => {
    chain.current = chain.current.then(async () => {
      const place = history.current.indexOf(one);
      if (place < 0) return;
      history.current.splice(place, 1);
      one.dismiss?.();
      setRefusal(null);
      const { failure } = await run(stepsBack(one.steps));
      if (failure) {
        // Kept, to be tried again.
        history.current.splice(place, 0, one);
        setRefusal(failure);
        failed.current = true;
      }
      await refresh();
    });
    return chain.current;
  }, [refresh, run]);

  /**
   * `message` words the notice, from the number of rows changed; without one the rows stay in place and
   * the page shows the change itself. `notSent`: rows the page left out itself.
   * `steps` may be read when their turn comes: whoever waits for the answers waits for that reading too.
   */
  const decide = React.useCallback((steps: DecisionStep[] | (() => Promise<DecisionStep[]>), message: ((changed: number) => string) | null, notSent: InventorySkipped[] = []) => {
    const known = typeof steps === 'function' ? null : steps.filter((step) => step.rows.length > 0);
    if (known?.length === 0) {
      setRefusal(skippedText(t, notSent));
      return chain.current;
    }
    const keys = message && known ? known.flatMap((step) => idsOf(step).map((id) => rowKeyOf(step.kind, id))) : [];
    setRefusal(null);
    if (keys.length > 0) setLeaving((current) => new Set([...current, ...keys]));
    chain.current = chain.current.then(async () => {
      const { done, changed, skipped, leftLinks, failure } = await run(known ?? (steps as () => Promise<DecisionStep[]>));
      if (changed > 0 && message) {
        const one: Done = { steps: done };
        history.current.push(one);
        const said = message(changed);
        // The name of a product or of a publisher may end with its own full stop.
        const left = leftLinks > 0 ? `${/[.!?]$/.test(said) ? '' : '.'} ${t(`${K}done.leftLinks`, { count: leftLinks })}` : '';
        one.dismiss = notify({ message: `${said}${left}`, undo: () => undo(one) });
      }
      const refused = [failure, skippedText(t, [...skipped, ...notSent])].filter(Boolean).join(' ');
      if (refused) {
        setRefusal(refused);
        failed.current = true;
      }
      await refresh();
      if (keys.length > 0) setLeaving((current) => new Set(Array.from(current).filter((key) => !keys.includes(key))));
    });
    return chain.current;
  }, [notify, refresh, run, t, undo]);

  /** Once the records are written or another file is read, nothing is left to put back and what was refused is out of date. */
  const forget = React.useCallback(() => {
    history.current.forEach(({ dismiss }) => dismiss?.());
    history.current = [];
    setRefusal(null);
  }, []);

  /** Every answer given has reached the server, and the lists are read again. False: one of them was not taken meanwhile. */
  const settled = React.useCallback(async () => {
    failed.current = false;
    await chain.current;
    return !failed.current;
  }, []);

  return { leaving, refusal, setRefusal, decide, forget, refresh, settled };
}
