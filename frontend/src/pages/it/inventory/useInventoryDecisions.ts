import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  inventoryApi,
  type InventoryChoices,
  type InventoryDecisionAnswer,
  type InventoryServer,
  type InventoryServerDecision,
  type InventorySkipped,
  type InventorySoftware,
  type InventorySoftwareDecision,
} from '../../../api/endpoints/inventory';
import { useNotify } from '../../../components/notify/NotifyProvider';
import { getApiErrorCode, getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { isWithheld, K, proposedChoice, skippedText, targetRef } from './inventoryText';

export const INVENTORY_KEY = ['inventory'] as const;
/** The rows a decision route takes at once. */
const DECIDE_MAX = 500;

export type SoftwareStep = { kind: 'software'; rows: InventorySoftware[]; decision: InventorySoftwareDecision | 'undo'; note?: string };
export type ServerStep = { kind: 'servers'; rows: InventoryServer[]; decision: InventoryServerDecision | 'undo'; note?: string };
export type DecisionStep = SoftwareStep | ServerStep;

export const rowKeyOf = (kind: DecisionStep['kind'], id: string) => `${kind}:${id}`;

type Done = { software: InventorySoftware[]; servers: InventoryServer[]; /** It let go of links already written. */ leftLinks?: boolean; /** Takes its notice away. */ dismiss?: () => void };

/** What Accept takes for these rows, as the page shows it: Kad's suggestion, else the first proposal. */
function acceptedOf(step: DecisionStep, ids: string[]): InventoryChoices | undefined {
  if (step.decision === 'undo' || step.decision.action !== 'accept') return undefined;
  const rows: Array<InventorySoftware | InventoryServer> = step.rows;
  return Object.fromEntries(rows.flatMap((row) => { const choice = proposedChoice(row); return choice && ids.includes(row.id) ? [[row.id, choice]] : []; }));
}

function send(step: DecisionStep, ids: string[]): Promise<InventoryDecisionAnswer<unknown>> {
  if (step.kind === 'software') {
    return step.decision === 'undo' ? inventoryApi.undoSoftware(ids) : inventoryApi.decideSoftware(ids, step.decision, step.note, acceptedOf(step, ids));
  }
  return step.decision === 'undo' ? inventoryApi.undoServers(ids) : inventoryApi.decideServers(ids, step.decision, step.note, acceptedOf(step, ids));
}

/** Rows that go back with the same call, together. */
function grouped<R, D>(rows: readonly R[], of: (row: R) => { decision: D; note?: string }): Array<{ rows: R[]; decision: D; note?: string }> {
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
export function stepsBack(before: Done): DecisionStep[] {
  const software = grouped<InventorySoftware, SoftwareStep['decision']>(before.software, (row) => {
    const note = row.decision_note ?? undefined;
    if (row.decided_by === 'rule') return { decision: 'undo' };
    if (row.state === 'set_aside') return { decision: { action: 'set_aside' }, note };
    if (row.target && !isWithheld(row.target)) return { decision: { action: 'link', target: targetRef(row.target) }, note };
    return { decision: 'undo' };
  }).map((group): DecisionStep => ({ kind: 'software', ...group }));
  const servers = grouped<InventoryServer, ServerStep['decision']>(before.servers, (row) => {
    const note = row.decision_note ?? undefined;
    if (row.decided_by === 'rule') return { decision: 'undo' };
    if (row.state === 'set_aside') return { decision: { action: 'set_aside' }, note };
    if (row.proposal?.action === 'create' && row.proposal.asset) return { decision: { action: 'create', asset: row.proposal.asset }, note };
    if (row.proposal?.action === 'link' && row.asset) return { decision: { action: 'link', asset_id: row.asset.id }, note };
    return { decision: 'undo' };
  }).map((group): DecisionStep => ({ kind: 'servers', ...group }));
  return [...software, ...servers];
}

/**
 * The decisions taken on the lists: sent one after the other, the rows out of sight at once, each
 * one kept until Apply to be put back, the latest first.
 */
export function useInventoryDecisions({ onRestored }: { onRestored: (key: string) => void }) {
  const { t } = useTranslation(['it', 'errors', 'common']);
  const notify = useNotify();
  const queryClient = useQueryClient();
  /** The rows decided and not read again yet. */
  const [leaving, setLeaving] = React.useState<ReadonlySet<string>>(new Set());
  const [refusal, setRefusal] = React.useState<string | null>(null);
  const history = React.useRef<Done[]>([]);
  const chain = React.useRef<Promise<void>>(Promise.resolve());

  /** The rows a person decided here: they leave the lists at once. */
  const mine = React.useRef(new Set<string>()).current;

  /** The lists and their counts; the differences only when a decision touches what was written. */
  const refresh = React.useCallback((withDifferences = false) => queryClient.invalidateQueries({
    queryKey: INVENTORY_KEY,
    predicate: (query) => withDifferences || query.queryKey[1] !== 'differences',
  }), [queryClient]);

  const run = React.useCallback(async (steps: DecisionStep[]) => {
    const done: Done = { software: [], servers: [] };
    const skipped: InventorySkipped[] = [];
    let leftLinks = 0;
    let failure: string | null = null;
    try {
      for (const step of steps) {
        for (let from = 0; from < step.rows.length; from += DECIDE_MAX) {
          const ids = step.rows.slice(from, from + DECIDE_MAX).map(({ id }) => id);
          const answer = await send(step, ids);
          skipped.push(...answer.skipped);
          leftLinks += answer.left_links ?? 0;
          const kept = new Set(answer.skipped.map(({ id }) => id));
          const changed = (row: { id: string }) => ids.includes(row.id) && !kept.has(row.id);
          if (step.kind === 'software') done.software.push(...step.rows.filter(changed));
          else done.servers.push(...step.rows.filter(changed));
        }
      }
    } catch (error) {
      const code = getApiErrorCode(error as Parameters<typeof getApiErrorCode>[0]);
      const known = code ? t(`${K}refusal.reasons.${code}`, { defaultValue: '' }) : '';
      failure = known
        ? t(`${K}refusal.title`, { count: 1, reasons: known })
        : getApiErrorMessage(error, t, t(`${K}refusal.failed`));
    }
    return { done, skipped, leftLinks, failure };
  }, [t]);

  /** Puts back one decision, the latest when none is named: its notice goes with it. */
  const undo = React.useCallback((one?: Done) => {
    chain.current = chain.current.then(async () => {
      const before = one ?? history.current[history.current.length - 1];
      const place = before ? history.current.indexOf(before) : -1;
      if (place < 0) return;
      history.current.splice(place, 1);
      before.dismiss?.();
      setRefusal(null);
      const { failure } = await run(stepsBack(before));
      if (failure) {
        // Kept, to be tried again.
        history.current.splice(place, 0, before);
        setRefusal(failure);
      }
      [...before.software, ...before.servers].forEach(({ id }) => mine.delete(id));
      await refresh(before.leftLinks);
      const first = before.servers[0] ? rowKeyOf('servers', before.servers[0].id) : before.software[0] ? rowKeyOf('software', before.software[0].id) : null;
      if (first && !failure) onRestored(first);
    });
    return chain.current;
  }, [mine, onRestored, refresh, run]);

  /** `message` words the notice, from the number of rows changed. `notSent`: rows the page left out itself. */
  const decide = React.useCallback((steps: DecisionStep[], message: (changed: number) => string, notSent: InventorySkipped[] = []) => {
    const kept = steps.filter((step) => step.rows.length > 0);
    if (kept.length === 0) {
      setRefusal(skippedText(t, notSent));
      return chain.current;
    }
    const keys = kept.flatMap((step) => step.rows.map((row) => rowKeyOf(step.kind, row.id)));
    setRefusal(null);
    kept.forEach((step) => step.rows.forEach(({ id }) => mine.add(id)));
    setLeaving((current) => new Set([...current, ...keys]));
    chain.current = chain.current.then(async () => {
      const { done, skipped, leftLinks, failure } = await run(kept);
      const changed = done.software.length + done.servers.length;
      if (changed > 0) {
        done.leftLinks = leftLinks > 0;
        history.current.push(done);
        const said = message(changed);
        // The name of a product or of a publisher may end with its own full stop.
        const left = leftLinks > 0 ? `${/[.!?]$/.test(said) ? '' : '.'} ${t(`${K}done.leftLinks`, { count: leftLinks })}` : '';
        done.dismiss = notify({ message: `${said}${left}`, undo: () => undo(done) });
      }
      const refused = [failure, skippedText(t, [...skipped, ...notSent])].filter(Boolean).join(' ');
      if (refused) setRefusal(refused);
      await refresh(leftLinks > 0);
      setLeaving((current) => new Set(Array.from(current).filter((key) => !keys.includes(key))));
    });
    return chain.current;
  }, [mine, notify, refresh, run, t, undo]);

  /** After Apply or a new file, nothing is left to put back and what was refused is out of date. */
  const forget = React.useCallback(() => {
    history.current.forEach(({ dismiss }) => dismiss?.());
    history.current = [];
    setRefusal(null);
  }, []);

  const undoLast = React.useCallback(() => undo(), [undo]);
  return { leaving, mine, refusal, setRefusal, decide, undo: undoLast, forget, refresh };
}
