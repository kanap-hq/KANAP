import React from 'react';
import { useTranslation } from 'react-i18next';
import useAutosave, {
  isTransientSaveFailure,
  useAutosaveRegistry,
  type AutosaveQueue,
  type AutosaveRegistry,
  type AutosaveStatus,
} from '../../hooks/useAutosave';
import { registerLeaveGuard } from '../../hooks/leaveGuard';
import { useKanapDialogs } from '../design';

/** The save of one field: the page's call to its API. */
export type SettingSave = () => Promise<unknown>;

/**
 * What a save resolves to when it stored nothing (nothing left to send once it ran, or a refusal of a
 * value no longer shown): a run of such saves alone never says "Saved".
 */
export const SETTINGS_NOTHING_SAVED = Symbol('settings-nothing-saved');

/** Wait before a text being typed is sent, when the field keeps the focus (design-ecrans.md §4). */
export const SETTINGS_TEXT_DELAY_MS = 700;

export interface SettingsAutosave {
  /**
   * The page's one save state, shown by `SettingsPage` in its header. `saving` while a request is on
   * its way, whatever waits behind it. Otherwise `pending` while a text waits (`hold`), like a text
   * waiting for its pause. Once nothing goes, `error` ("Not saved")
   * while the page shows a refusal (that of a field, `errorOf` and `refusalShown`, or its own,
   * `refused`), whatever the other fields do or wait for, and while the busy server keeps a save.
   */
  status: AutosaveStatus;
  /**
   * A save the busy server put off and that is still kept once its automatic retries are spent: it
   * goes again with the next change (`autosaveErrorMessage` says so). Null otherwise.
   */
  error: unknown;
  /**
   * The server's refusal of the last value sent for `field`, until that field changes again (null
   * otherwise). The page shows the stored value again and this refusal under the field.
   */
  errorOf: (field: string) => unknown;
  /**
   * A choice, a switch, a date: sent at once. `null` when the page's validation refuses the value:
   * nothing is sent for the field and what waited for it is dropped, so the stored value stays.
   */
  choose: (field: string, save: SettingSave | null) => void;
  /**
   * A text being typed: sent 700 ms after the last key, or at once when the field loses the focus
   * (`commit`). Typed while a save is on its way, it still waits for its own pause, then goes in one
   * request. `null` when the value is refused (or back to the value the server holds or was last
   * asked for, `useRequestedValues`): nothing waits for the field.
   */
  type: (field: string, save: SettingSave | null) => void;
  /**
   * A long text whose every save counts (each one makes a new version of the record): sent only when
   * the field loses the focus (`commit`), on `flush` or on leaving the page, never after a pause. It
   * waits meanwhile (`isBusy`). `null` as for `type`.
   */
  hold: (field: string, save: SettingSave | null) => void;
  /** The text field lost the focus: what waits is sent now (after the save on its way, if any). */
  commit: () => void;
  /** Sends what waits, a text typed meanwhile included; false when a save failed. */
  flush: () => Promise<boolean>;
  /** Something waits or is being sent. */
  isBusy: () => boolean;
}

export interface SettingsAutosaveOptions {
  /**
   * The queue of the page's other writes to the same record: these saves run in its order, after
   * what is already in it (a record whose every update rewrites it whole).
   */
  queue?: AutosaveQueue;
  /**
   * The page's registry, when the page has several autosaves (one per section): its flushes (a tab
   * change) and its warning on a reload see this one too, and leaving the page asks one question for
   * all of them. Without it the hook keeps its own.
   */
  registry?: AutosaveRegistry;
  /**
   * The page shows a refusal that is not one of its fields' (a cell of a list marked, a reason
   * under a list, an alert): the state says "Not saved" while it shows, as for a field.
   */
  refused?: boolean;
  /**
   * The page shows the refusal of `field` now (`errorOf`). Every field's by default; a page that
   * hides some (the fields of another record, a record deleted) or shows its refusals itself says
   * which: the state says "Not saved" only for a refusal on screen.
   */
  refusalShown?: (field: string) => boolean;
}

/** What leaving the page needs from one autosave of a registry. */
type LeaveMember = {
  flush: () => Promise<boolean>;
  isBusy: () => boolean;
  discard: () => void;
  ask: () => Promise<boolean>;
};

// The autosaves of each registry, behind one leave guard: leaving sends what each one waits for,
// then asks once for all of them.
const leaveMembers = new WeakMap<AutosaveRegistry, { members: Set<LeaveMember>; unregister: () => void }>();

function joinLeaveGuard(registry: AutosaveRegistry, member: LeaveMember): () => void {
  let entry = leaveMembers.get(registry);
  if (!entry) {
    const members = new Set<LeaveMember>();
    const unregister = registerLeaveGuard({
      isBusy: () => [...members].some((one) => one.isBusy()),
      leave: async () => {
        const all = [...members];
        const results = await Promise.all(all.map((one) => one.flush().catch(() => false)));
        if (results.every(Boolean)) return true;
        // Refused: the person stays and reads the refusal under its field, like on a budget line.
        if (all.some((one, index) => !results[index] && !one.isBusy())) return false;
        // What the busy server put off is still kept: one question for all of them.
        if (!(await all[0].ask())) return false;
        for (const one of all) one.discard();
        return true;
      },
    });
    entry = { members, unregister };
    leaveMembers.set(registry, entry);
  }
  const joined = entry;
  joined.members.add(member);
  return () => {
    joined.members.delete(member);
    if (joined.members.size > 0) return;
    joined.unregister();
    if (leaveMembers.get(registry) === joined) leaveMembers.delete(registry);
  };
}

/**
 * The one autosave of a settings page, on `useAutosave`. Every field of the page goes through it, so
 * the page has a single "Saving… / Saved" state. Saves of different fields queue in order; a new
 * value of a field replaces the one still waiting for it. A text typed while a save is on its way
 * waits for its own pause, so a field never has two requests on their way. Every waiting field is sent, whatever the
 * server answers the others: a refusal is kept for its field (`errorOf`), a field the busy server
 * puts off is sent again.
 *
 * Leaving the page through the app's links (the leave guard) first sends what waits. A refused save
 * keeps the person on the page, its refusal under its field; a save still kept (busy server) asks
 * before leaving, once for every autosave of the registry. A reload or a closed tab warns while
 * something waits (`useAutosaveRegistry`).
 */
export function useSettingsAutosave(options?: SettingsAutosaveOptions): SettingsAutosave {
  const { t } = useTranslation(['common']);
  const dialogs = useKanapDialogs();
  const ownRegistry = useAutosaveRegistry();
  const registry = options?.registry ?? ownRegistry;
  const [error, setError] = React.useState<unknown>(null);
  const [refusals, setRefusals] = React.useState<Record<string, unknown>>({});
  // The refusals are kept by field as the run meets them; `useAutosave` only reports the kept save.
  const onError = React.useCallback((failure: unknown) => {
    if (isTransientSaveFailure(failure)) setError(failure);
  }, []);
  // The hook registers itself below: the registry must also see the saves held for a field's exit.
  const autosave = useAutosave({ delay: SETTINGS_TEXT_DELAY_MS, queue: options?.queue, onError, waitForPause: true });
  const { schedule, flush: flushAutosave, discard, unschedule, isBusy: autosaveBusy, status } = autosave;
  // The refusals as they stand, read when a run ends: a field changed since has none.
  const refusalsRef = React.useRef(new Map<string, unknown>());
  // The fields refused by a run that ended while a text waited: reported once nothing typed waits,
  // if their field still shows the value refused.
  const standingRef = React.useRef(new Set<string>());
  // Field -> its latest save, in the order the fields changed.
  const pendingRef = React.useRef(new Map<string, SettingSave>());
  // The fields of `pendingRef` whose save waits for the field's exit (`hold`), not for a pause.
  const heldRef = React.useRef(new Set<string>());
  // Something waits for its field's exit: the state says a change is not sent yet.
  const [holding, setHolding] = React.useState(false);
  // The last run stored nothing (`SETTINGS_NOTHING_SAVED`): its end is not "Saved".
  const [storedNothing, setStoredNothing] = React.useState(false);
  const syncHolding = React.useCallback(() => setHolding(heldRef.current.size > 0), []);
  // A run of the waiting saves is on its way: its outcome must not be dropped.
  const runningRef = React.useRef(false);
  // The same for the state shown: a request on its way says "Saving…", whatever waits behind it.
  const [sending, setSending] = React.useState(false);
  const scheduleRef = React.useRef(schedule);
  scheduleRef.current = schedule;
  const flushRef = React.useRef(flushAutosave);
  flushRef.current = flushAutosave;

  // Runs every save waiting at that moment, in order, whatever the server answers each one. A
  // refusal is kept for its field, unless a newer value of the field came meanwhile; a save the busy
  // server puts off goes back in the queue, unless a newer value came. A refusal is raised (a flush
  // reports the failure) once a run ends with nothing typed waiting, if its field has not changed
  // since; a put off save is raised otherwise, so `useAutosave` retries it.
  const runPending = React.useCallback(async function run(): Promise<void> {
    const entries = [...pendingRef.current.entries()].filter(([field]) => !heldRef.current.has(field));
    for (const [field] of entries) pendingRef.current.delete(field);
    let refusal: unknown = null;
    let putOff: unknown = null;
    let stored = false;
    runningRef.current = true;
    setSending(true);
    try {
      for (const [field, save] of entries) {
        try {
          if ((await save()) !== SETTINGS_NOTHING_SAVED) stored = true;
        } catch (failure) {
          // A newer value of the field waits: it is sent, and its own outcome counts.
          const replaced = pendingRef.current.has(field);
          if (isTransientSaveFailure(failure)) {
            putOff ??= failure;
            if (!replaced) pendingRef.current.set(field, save);
          } else if (!replaced) {
            refusal ??= failure;
            refusalsRef.current.set(field, failure);
            standingRef.current.add(field);
            setRefusals((current) => ({ ...current, [field]: failure }));
          }
        }
      }
    } finally {
      runningRef.current = false;
      setSending(false);
      setStoredNothing(!stored);
    }
    const standing = [...standingRef.current].filter((field) => refusalsRef.current.has(field));
    standingRef.current = new Set(standing);
    if (putOff) {
      // What the busy server put off goes in a run of its own, right after a refused one, which
      // reports the refusal; otherwise `useAutosave` retries it.
      if (!refusal) throw putOff;
      scheduleRef.current(run);
      void flushRef.current({ once: true });
      return;
    }
    // A text typed meanwhile waits for its pause: the person may still change the refused field.
    if (standing.length === 0 || [...pendingRef.current.keys()].some((field) => !heldRef.current.has(field))) return;
    standingRef.current.clear();
    throw refusalsRef.current.get(standing[0]);
  }, []);

  const put = React.useCallback((field: string, save: SettingSave | null, held = false): boolean => {
    setError(null);
    refusalsRef.current.delete(field);
    setRefusals((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    pendingRef.current.delete(field);
    heldRef.current.delete(field);
    if (save) {
      pendingRef.current.set(field, save);
      if (held) heldRef.current.add(field);
    }
    syncHolding();
    if (pendingRef.current.size > heldRef.current.size) {
      schedule(runPending);
      return true;
    }
    // Nothing left to send now (a held save waits for its field's exit): only what waited is
    // dropped. A run on its way keeps its outcome (its refusal, the retry of a save the busy server
    // put off).
    if (runningRef.current) unschedule();
    else discard();
    return false;
  }, [schedule, runPending, discard, unschedule, syncHolding]);

  // The held saves go with the others: the field was left, or the page sends everything.
  const release = React.useCallback(() => {
    if (heldRef.current.size === 0) return;
    heldRef.current.clear();
    syncHolding();
    schedule(runPending);
  }, [schedule, runPending, syncHolding]);

  // Sent after the save on its way, if any; a text typed meanwhile waits for its own pause.
  const choose = React.useCallback((field: string, save: SettingSave | null) => {
    if (put(field, save)) void flushAutosave({ once: true });
  }, [put, flushAutosave]);

  const type = React.useCallback((field: string, save: SettingSave | null) => {
    put(field, save);
  }, [put]);

  const hold = React.useCallback((field: string, save: SettingSave | null) => {
    put(field, save, true);
  }, [put]);

  const commit = React.useCallback(() => {
    release();
    if (pendingRef.current.size > 0) void flushAutosave({ once: true });
  }, [release, flushAutosave]);

  const flush = React.useCallback(() => {
    release();
    return flushAutosave();
  }, [release, flushAutosave]);

  const isBusy = React.useCallback(() => autosaveBusy() || pendingRef.current.size > 0, [autosaveBusy]);

  const discardAll = React.useCallback(() => {
    pendingRef.current.clear();
    heldRef.current.clear();
    standingRef.current.clear();
    syncHolding();
    discard();
  }, [discard, syncHolding]);

  const ask = React.useCallback(() => dialogs.confirm({
    title: t('common:autosave.leaveTitle'),
    message: t('common:autosave.leaveMessage'),
    confirmLabel: t('common:autosave.leaveConfirm'),
    intent: 'danger',
  }), [dialogs, t]);

  // In the registry under the hook's own busy state and flush, held saves included; behind the
  // registry's one leave guard.
  const latestRef = React.useRef({ flush, isBusy, discardAll, ask });
  latestRef.current = { flush, isBusy, discardAll, ask };
  React.useEffect(() => {
    const member = {
      flush: () => latestRef.current.flush(),
      isBusy: () => latestRef.current.isBusy(),
      discard: () => latestRef.current.discardAll(),
    };
    const leaveRegistration = joinLeaveGuard(registry, { ...member, ask: () => latestRef.current.ask() });
    const unregister = registry.register(member);
    return () => {
      unregister();
      leaveRegistration();
    };
  }, [registry]);

  // Unmounted without a flush (the browser's way back): a held save goes anyway, like the others.
  React.useEffect(() => () => {
    if (heldRef.current.size > 0) void latestRef.current.flush().catch(() => undefined);
  }, []);

  const errorOf = React.useCallback((field: string) => refusals[field] ?? null, [refusals]);

  // Once nothing goes, "Not saved" while, and only while, a refusal stands under a field (or the busy
  // server keeps a save, `error`), a text waiting elsewhere included: the saves of the other fields
  // neither clear it nor raise it. A request on its way is `saving`, whatever waits behind it.
  const refusalShown = options?.refusalShown;
  const refusalStands = Object.keys(refusals).some((field) => !refusalShown || refusalShown(field)) || !!options?.refused;
  const progress: AutosaveStatus = sending ? 'saving'
    : holding && (status === 'idle' || status === 'saved') ? 'pending' : status;
  const busy = progress === 'saving' || progress === 'conflict';
  const shownStatus: AutosaveStatus = busy ? progress
    : refusalStands ? 'error'
      : (progress === 'error' && !error) || (progress === 'saved' && storedNothing) ? 'idle' : progress;

  return { status: shownStatus, error, errorOf, choose, type, hold, commit, flush, isBusy };
}

export default useSettingsAutosave;
