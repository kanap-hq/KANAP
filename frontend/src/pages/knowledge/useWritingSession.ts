import React from 'react';
import api from '../../api';
import { AUTOSAVE_RETRY_DELAYS_MS, autosaveRetryDelayMs, isRetriableAutosaveFailure, type AutosaveStatus } from '../../hooks/useAutosave';
import { giveNestedText } from '../../components/markdownEditorNestedText';
import { releaseLockKeepalive } from '../../lib/releaseLockKeepalive';
import { documentReadOf, lockHolderOf, sameText, workingTextOf, type DocumentLockHolder, type DocumentRead, type DocumentText } from './documentRead';

/** A text waits for this pause before it is saved. */
const AUTOSAVE_MS = 1800;
const HEARTBEAT_MS = 45_000;
/** Without a modification for this long, the lock is given back. */
const REST_MS = 2 * 60_000;

/** Another text took the place of the one written on: the document changed since it was read, or may no longer be written. */
const REPLACED = new Error('Another text took the place of the one written on');

const statusOf = (error: unknown) => Number((error as any)?.response?.status || 0);
const isLockLost = (error: unknown) => [410, 423].includes(statusOf(error));

/** Another person holds the lock, by the refusal of a write. */
export const lockHolderIn = (error: unknown) => lockHolderOf((error as any)?.response?.data?.lock);

/** The page already shows why: another person writes, or another text took the place of the one on screen. */
export function isRefusalShown(error: unknown): boolean {
  return error === REPLACED || !!lockHolderIn(error);
}

/** The saves of the pages left, by address: a page opened again on the document lets them end before it takes the lock. */
const departures = new Map<string, Promise<void>>();

type Page = {
  /** The address the API knows the document by. */
  address: string;
  /** What the form changes in the document last read, null for nothing; `text` is the text typed when it goes. */
  changes: (read: DocumentRead) => { body: Record<string, unknown>; text?: DocumentText } | null;
  /** The document as a write answered it, or as read under the lock: what is typed stays. */
  onRead: (doc: any, before: DocumentRead) => void | Promise<void>;
  /** The text on screen is known to be the last one, and the lock keeps it so. */
  onSafe: () => void;
  /** What is being typed (an accent) is finished before another text takes its place. */
  beforeReplaced: () => Promise<void>;
  /** The document takes its place on screen: it `changed` since `before`, and what was typed goes on it, or it may no longer be written. */
  onReplaced: (doc: any, changed: boolean, before: DocumentRead) => void;
  /** Another person holds the lock; the document as the page has it, with that lock on it. */
  onHeld: (holder: DocumentLockHolder) => any;
  onWritten: () => void;
  onSaveFailed: (error: unknown) => void;
  /** Something of the document did not reach the server yet, its text or another family. */
  pending: () => boolean;
  /** What was typed while a text replaced another is in it. */
  typed: () => Promise<void>;
  /** Everything pending goes; throws on a refusal. */
  flush: () => Promise<void>;
  /** The person comes back to the window, or the lock was lost: the document may have changed. */
  onReturn: () => void;
  /** The person is gone, and this did not reach the server. */
  onLeftUnsaved: (error: unknown) => void;
};

/** One write of the document, on what was read last; every one answers with the document. */
export type SendDocument = (read: DocumentRead, headers: { 'X-Lock-Token': string } | undefined) => Promise<{ data: any; typed?: DocumentText } | null>;

/**
 * The writing of one document. The lock is taken at the first modification and given back after a
 * rest or on the way out. The writes (saves, publication, review, restore) go one at a time, each
 * with the revisions the previous one answered: two at once would carry the same ones, and the
 * second would be refused as a conflict.
 */
function createWritingSession(page: { current: Page }, setStatus: (status: AutosaveStatus) => void) {
  let read = documentReadOf(null);
  let queue: Promise<unknown> = Promise.resolve();
  let running = 0;
  let token: string | null = null;
  // Read again under this lock: nobody else writes the text on screen.
  let safe = false;
  // Given back by a request still on its way: a page that goes away meanwhile sends it again.
  let releasing: string | null = null;
  // The modifications, counted, and the count the last save carried.
  let version = 0;
  let saved = 0;
  // What is typed outlived its lock: it stays, and is only ever written on the text it was typed on.
  let kept = false;
  let retries = 0;
  // The last save got no answer, or a busy one.
  let unanswered = false;
  let left = false;
  let abandoned = false;
  let saveTimer: number | undefined;
  let restTimer: number | undefined;
  let heartbeat: number | undefined;

  const locks = () => `/knowledge/${page.current.address}/locks`;
  const unsaved = () => version !== saved;

  const run = <T,>(task: () => Promise<T>): Promise<T> => {
    running += 1;
    const result = queue.then(task).finally(() => { running -= 1; });
    queue = result.catch(() => undefined);
    return result;
  };

  const forgetLock = () => {
    token = null;
    safe = false;
    kept = unsaved();
    window.clearInterval(heartbeat);
    window.clearTimeout(restTimer);
  };

  const release = async () => {
    const held = token;
    if (!held) return;
    forgetLock();
    releasing = held;
    try {
      await api.delete(locks(), { headers: { 'X-Lock-Token': held } });
    } catch { /* It expires on its own. */ } finally {
      if (releasing === held) releasing = null;
    }
  };

  const rest = () => {
    window.clearTimeout(restTimer);
    restTimer = window.setTimeout(async () => {
      const at = version;
      await flush().catch(() => undefined);
      void run(async () => {
        if (version === at) await release();
      });
    }, REST_MS);
  };

  /** The server no longer takes this lock. */
  const loseLock = (error: unknown) => {
    forgetLock();
    const holder = lockHolderIn(error);
    if (holder) page.current.onHeld(holder);
  };

  const replace = async (doc: any, changed: boolean) => {
    if (changed) await page.current.beforeReplaced();
    const before = read;
    read = documentReadOf(doc);
    saved = version;
    window.clearTimeout(saveTimer);
    setStatus('idle');
    // Before the page puts on it what was typed, which is another modification.
    safe = !!token;
    page.current.onReplaced(doc, changed, before);
  };

  /** Takes the lock when it is not held, and reads the document again under it. In the queue only. */
  const takeLock = async (): Promise<{ 'X-Lock-Token': string }> => {
    if (token) return { 'X-Lock-Token': token };
    const document = `/knowledge/${page.current.address}`;
    if (!left) await departures.get(page.current.address);
    let taken: string;
    try {
      taken = (await api.post(locks())).data.lock_token;
    } catch (error) {
      const holder = lockHolderIn(error);
      const held = holder && page.current.onHeld(holder);
      // A text kept from a lost lock stays on screen, and the text of a page left is told apart.
      if (kept || left) throw error;
      if (held) {
        await replace(held, false);
      } else if ([403, 404, 409].includes(statusOf(error)) && !isRetriableAutosaveFailure(error)) {
        const doc = (await api.get(document)).data;
        // In review, or no longer the person's to write: the page says which.
        if (doc.workflow?.is_active || !doc.can_write) {
          await replace(doc, false);
          throw REPLACED;
        }
      }
      throw error;
    }
    token = taken;
    heartbeat = window.setInterval(async () => {
      try {
        await api.post(`${locks()}/heartbeat`, null, { headers: { 'X-Lock-Token': taken } });
      } catch (error) {
        if (token !== taken || !isLockLost(error)) return;
        loseLock(error);
        page.current.onReturn();
      }
    }, HEARTBEAT_MS);
    rest();
    let doc: any;
    try {
      doc = { ...(await api.get(document)).data, edit_lock: null };
    } catch (error) {
      await release();
      throw error;
    }
    if (sameText(workingTextOf(doc), read.text)) {
      const before = read;
      read = documentReadOf(doc, before);
      safe = true;
      page.current.onSafe();
      await page.current.onRead(doc, before);
    } else if (!kept && !left) {
      await replace(doc, true);
      throw REPLACED;
    }
    // Else the save goes on the revisions the text was typed on, and the server refuses it.
    return { 'X-Lock-Token': taken };
  };

  /** Sends under the lock. One that expired, or that another window of the person took, is taken again once. */
  const underLock = async <T,>(send: (headers: { 'X-Lock-Token': string }) => Promise<T>): Promise<T> => {
    for (let again = false; ; again = true) {
      const headers = await takeLock();
      try {
        return await send(headers);
      } catch (error) {
        if (!isLockLost(error)) throw error;
        loseLock(error);
        if (again || lockHolderIn(error)) throw error;
      }
    }
  };

  const answered = async (answer: Awaited<ReturnType<SendDocument>>) => {
    if (!answer) return;
    const before = read;
    if (answer.data?.revision != null) read = documentReadOf(answer.data, before, answer.typed);
    await page.current.onRead(answer.data, before);
    page.current.onWritten();
  };

  const save = async () => {
    try {
      await run(async () => {
        if (!unsaved()) return;
        if (!page.current.changes(read)) {
          // Undone since: nothing to send.
          saved = version;
          kept = false;
          setStatus('idle');
          return;
        }
        setStatus('saving');
        await answered(await underLock(async (headers) => {
          const sending = version;
          const changes = page.current.changes(read);
          if (!changes) {
            saved = version;
            return null;
          }
          const { revision, draft_revision } = read;
          const { data } = await api.patch(`/knowledge/${page.current.address}`, { ...changes.body, revision, draft_revision }, { headers });
          saved = sending;
          return { data, typed: changes.text };
        }));
        kept = false;
        retries = 0;
        unanswered = false;
        setStatus(unsaved() ? 'pending' : 'saved');
      });
    } catch (error) {
      setStatus(unsaved() ? 'error' : 'idle');
      unanswered = isRetriableAutosaveFailure(error);
      if (!isRefusalShown(error)) page.current.onSaveFailed(error);
      throw error;
    }
  };

  const schedule = (delay: number) => {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      save().catch((error) => {
        // A busy server or no answer: sent again a few times. Else the same text would be refused
        // the same way: it waits for a new modification.
        if (left || !unsaved() || !isRetriableAutosaveFailure(error) || retries >= AUTOSAVE_RETRY_DELAYS_MS.length) return;
        retries += 1;
        schedule(Math.max(AUTOSAVE_MS, autosaveRetryDelayMs(error, retries)));
      });
    }, delay);
  };

  const flush = async () => {
    window.clearTimeout(saveTimer);
    await queue;
    do {
      await page.current.typed();
      if (unsaved()) await save();
    } while (unsaved());
  };

  return {
    lastRead: () => read,
    /** The document is on screen as `doc` gives it. */
    noteRead: (doc: any) => { read = documentReadOf(doc, read); },
    unsaved,
    /** The text on screen is the last one, and nobody else may write it. */
    isSafe: () => safe,
    /** Nothing typed, no write on its way: the document may be read again, its lock held or not (another window of the person takes it over). */
    atRest: () => !unsaved() && running === 0,
    /** Something is still to do before the person goes: a save, a write on its way, the lock to give back. */
    isOpen: () => unsaved() || running > 0 || !!token,
    giveBack: () => run(release),
    /** The person changed the form. */
    modified: () => {
      const first = !unsaved();
      version += 1;
      retries = 0;
      setStatus('pending');
      schedule(AUTOSAVE_MS);
      if (token) rest();
      else if (first) {
        // The save tries again, and says a refusal the page does not show.
        run(takeLock).catch(() => undefined);
      }
    },
    /** The document may be written again: a text kept until then goes. */
    resume: () => { if (unsaved()) schedule(0); },
    /** The connection or the person is back: what got no answer goes again. */
    retry: () => {
      if (!unanswered || !unsaved()) return;
      retries = 0;
      schedule(0);
    },
    flush,
    write: (send: SendDocument, options: { locked: boolean }): Promise<void> => run(async () => {
      if (options.locked) {
        await answered(await underLock((headers) => send(read, headers)));
        return;
      }
      try {
        await answered(await send(read, token ? { 'X-Lock-Token': token } : undefined));
      } catch (error) {
        if (isLockLost(error)) loseLock(error);
        throw error;
      }
    }),
    underLock: <T,>(send: (headers: { 'X-Lock-Token': string }) => Promise<T>) => run(() => underLock(send)),
    /** The server gave the lock back itself. */
    forgetLock,
    /** The document is being deleted: leaving neither saves it nor gives its lock back. */
    abandon: (gone: boolean) => { abandoned = gone; },
    enter: () => { left = false; },
    isLeft: () => left,
    /** Saves what is pending, then gives the lock back. */
    leave: async () => {
      left = true;
      window.clearTimeout(saveTimer);
      if (abandoned) {
        forgetLock();
        return;
      }
      const { address, flush: flushPage, onLeftUnsaved } = page.current;
      const before = departures.get(address);
      const departure = (async () => {
        await before;
        await flushPage().catch(onLeftUnsaved);
      })();
      departures.set(address, departure);
      return departure.then(() => {
        if (departures.get(address) === departure) departures.delete(address);
        return run(release);
      });
    },
    /** The window closes or reloads: axios would not outlive it. */
    vanish: () => {
      const held = token ?? releasing;
      if (!held) return;
      forgetLock();
      releasing = null;
      releaseLockKeepalive(locks(), held);
    },
  };
}

/** A title still being typed is given as its field is left; a way out by the keyboard leaves none. */
export function leaveTitleField() {
  const active = document.activeElement;
  if (active instanceof HTMLInputElement && active.closest('[data-creation-title]')) active.blur();
}

/**
 * The writing session of the page's document, for as long as the page shows it. What is pending
 * goes when the page is left, whatever the way out, and when its window is hidden; the browser asks
 * before it closes one.
 */
export function useWritingSession(page: Page) {
  const [status, setStatus] = React.useState<AutosaveStatus>('idle');
  const pageRef = React.useRef(page);
  pageRef.current = page;
  const [session] = React.useState(() => createWritingSession(pageRef, setStatus));

  React.useEffect(() => {
    const onReturn = () => {
      session.retry();
      pageRef.current.onReturn();
    };
    const onVisibility = () => {
      if (document.visibilityState !== 'hidden') onReturn();
      else if (pageRef.current.pending()) void pageRef.current.flush().catch(() => undefined);
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      leaveTitleField();
      if (!pageRef.current.pending()) return;
      void pageRef.current.flush().catch(() => undefined);
      event.preventDefault();
      event.returnValue = '';
    };
    // The browser's own way back: the page goes on the next turn, its fields and its text with it.
    const onPopState = () => {
      leaveTitleField();
      giveNestedText();
    };
    // Its own for each mount: the clean-up of one takes nothing from the next.
    const onPageHide = () => session.vanish();
    session.enter();
    window.addEventListener('popstate', onPopState);
    window.addEventListener('focus', onReturn);
    window.addEventListener('online', onReturn);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('online', onReturn);
      document.removeEventListener('visibilitychange', onVisibility);
      // The window may close while the page left is still saving.
      void session.leave().then(() => {
        window.removeEventListener('beforeunload', onBeforeUnload);
        window.removeEventListener('pagehide', onPageHide);
      });
    };
  }, [session]);

  return React.useMemo(() => ({
    ...session,
    status,
    pending: () => pageRef.current.pending(),
    flushAll: () => pageRef.current.flush(),
  }), [session, status]);
}
