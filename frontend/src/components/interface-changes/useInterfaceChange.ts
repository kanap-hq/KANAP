import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  INTERFACE_CHANGE_CONFIRMATION_REQUIRED, INTERFACE_CHANGE_PREVIEW_CHANGED, applyInterfaceChange, previewInterfaceChange,
  type InterfaceChangeBlocker, type InterfaceChangeCommand, type InterfaceChangePreviewBase, type InterfaceChangePreviewOf,
  type InterfaceChangeResultOf,
} from '../../api/endpoints/interfaceChanges';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';

export type InterfaceChangeState<P> = {
  /** The preview window is shown: a preview asked for, a confirmation the server asks for, or a refusal. */
  open: boolean;
  /** The preview shown; its fingerprint goes with the confirmation. It stays after a close, until the next request. */
  preview: P | null;
  loading: boolean;
  applying: boolean;
  /** The server answered with a new preview: the situation changed, the confirmation is to give again. */
  changed: boolean;
  blockers: InterfaceChangeBlocker[];
  /** A refusal without blockers, in the screen's words (the shared fallback of API errors). */
  error: string | null;
  /** The code of that refusal, when the server gave one: a screen may say it in its own words. */
  errorCode: string | null;
};

export type InterfaceChange<C extends InterfaceChangeCommand> = InterfaceChangeState<InterfaceChangePreviewOf<C>> & {
  /** Asks for the preview of `command` and opens the window on it. Nothing while a write runs. */
  requestPreview: (command: C) => void;
  /** Writes `command` at once; a change that needs a confirmation opens the window on its preview. */
  apply: (command: C) => Promise<InterfaceChangeResultOf<C> | undefined>;
  /** Applies the command of the preview shown, with that preview's fingerprint. */
  confirm: () => Promise<InterfaceChangeResultOf<C> | undefined>;
  /** Closes the window and drops a preview still loading. Nothing while a write runs. */
  close: () => void;
};

const IDLE: InterfaceChangeState<never> = { open: false, preview: null, loading: false, applying: false, changed: false, blockers: [], error: null, errorCode: null };

type ErrorResponse = { status?: number; data?: { code?: string; blockers?: InterfaceChangeBlocker[]; preview?: unknown } };
const responseOf = (error: unknown): ErrorResponse | undefined => (error as { response?: ErrorResponse } | null)?.response;
const codeOf = (error: unknown) => responseOf(error)?.data?.code ?? null;

/** A concurrent write (409 `retry`) is sent once more, then its refusal stands. */
async function withOneRetry<T>(call: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  try {
    return await call();
  } catch (error) {
    const response = responseOf(error);
    if (response?.status !== 409 || response.data?.code !== 'retry' || signal?.aborted) throw error;
    return call();
  }
}

/**
 * One change of the interface model: its preview, then its application with the fingerprint of the
 * preview shown. A 409 that carries a new preview replaces it and asks for the confirmation again;
 * a refusal without one keeps its blockers or its error and reads the preview again; any other
 * refusal reads through the shared fallback. A preview is dropped on a close, a new request or an
 * unmount; a write sent is never dropped: one at a time, and `onApplied` follows it even unmounted.
 * `idempotencyKey` (a series) goes with every write, the same one on each attempt; `describeError`
 * gives a refusal the screen's own words before the shared fallback.
 */
export function useInterfaceChange<C extends InterfaceChangeCommand>(
  onApplied?: (result: InterfaceChangeResultOf<C>) => void,
  options?: { idempotencyKey?: string; describeError?: (error: unknown) => string | null },
): InterfaceChange<C> {
  type P = InterfaceChangePreviewOf<C>;
  const { t } = useTranslation(['it', 'errors', 'common']);
  const [state, setState] = useState<InterfaceChangeState<P>>(IDLE);
  // The command of the window, the preview call running, the write running, the preview shown.
  const command = useRef<C | null>(null);
  const previewCall = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const shown = useRef<P | null>(null);
  const mounted = useRef(true);
  // The callbacks keep their identity across renders: a screen may start a preview from an effect.
  const applied = useRef(onApplied);
  const translate = useRef(t);
  const key = useRef(options?.idempotencyKey);
  const describe = useRef(options?.describeError);
  useEffect(() => { applied.current = onApplied; translate.current = t; key.current = options?.idempotencyKey; describe.current = options?.describeError; });
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; previewCall.current?.abort(); };
  }, []);

  const update = useCallback((next: (prev: InterfaceChangeState<P>) => InterfaceChangeState<P>) => {
    if (mounted.current) setState(next);
  }, []);
  const messageOf = (error: unknown) => describe.current?.(error)
    ?? getApiErrorMessage(error, translate.current, translate.current('it:components.interfaceChanges.failed'));

  /** Reads the preview of `next`. After a refused write (`afterRefusal`), its error stays and a failure keeps the refusal. */
  const readPreview = useCallback((next: C, afterRefusal: boolean) => {
    previewCall.current?.abort();
    const controller = new AbortController();
    previewCall.current = controller;
    const current = () => previewCall.current === controller && !controller.signal.aborted;
    withOneRetry(() => previewInterfaceChange(next, { signal: controller.signal }), controller.signal).then(
      (preview) => {
        if (!current()) return;
        previewCall.current = null;
        shown.current = preview;
        const { blockers } = preview as InterfaceChangePreviewBase;
        update((prev) => ({ ...prev, preview, loading: false, blockers, ...(afterRefusal ? {} : { changed: false, error: null, errorCode: null }) }));
      },
      (error) => {
        if (!current()) return;
        previewCall.current = null;
        update((prev) => ({ ...prev, loading: false, ...(afterRefusal ? {} : { error: messageOf(error), errorCode: codeOf(error) }) }));
      },
    );
  }, [update]);

  const refused = useCallback((error: unknown, sent: C) => {
    const response = responseOf(error);
    const data = response?.data;
    const code = data?.code;
    if (response?.status === 409 && data?.preview && (code === INTERFACE_CHANGE_CONFIRMATION_REQUIRED || code === INTERFACE_CHANGE_PREVIEW_CHANGED)) {
      shown.current = data.preview as P;
      const { blockers } = data.preview as InterfaceChangePreviewBase;
      update(() => ({ open: true, preview: data.preview as P, loading: false, applying: false,
        changed: code === INTERFACE_CHANGE_PREVIEW_CHANGED, blockers, error: null, errorCode: null }));
      return;
    }
    const blockers = response?.status === 400 && Array.isArray(data?.blockers) && data.blockers.length ? data.blockers : null;
    // A refusal that says the state moved without a new preview: read it again, so no stale effect shows.
    const again = !!blockers || (response?.status === 409 && code !== 'retry');
    update((prev) => ({
      ...prev, open: true, applying: false, loading: again, blockers: blockers ?? prev.blockers,
      error: blockers ? null : messageOf(error), errorCode: blockers ? null : codeOf(error),
    }));
    if (again && mounted.current) readPreview(sent, true);
  }, [readPreview, update]);

  const write = useCallback(async (sent: C, fingerprint?: string) => {
    if (writing.current) return undefined;
    writing.current = true;
    previewCall.current?.abort();
    previewCall.current = null;
    update((prev) => ({ ...prev, loading: false, applying: true, error: null, errorCode: null }));
    try {
      const idempotencyKey = key.current;
      const result = await withOneRetry(() => (idempotencyKey
        ? applyInterfaceChange(sent, fingerprint, { idempotencyKey }) : applyInterfaceChange(sent, fingerprint)));
      writing.current = false;
      update((prev) => ({ ...prev, open: false, applying: false, changed: false, error: null, errorCode: null }));
      applied.current?.(result);
      return result;
    } catch (error) {
      writing.current = false;
      refused(error, sent);
      return undefined;
    }
  }, [refused, update]);

  const requestPreview = useCallback((next: C) => {
    if (writing.current) return;
    command.current = next;
    shown.current = null;
    update(() => ({ ...IDLE, open: true, loading: true }));
    readPreview(next, false);
  }, [readPreview, update]);

  const apply = useCallback((next: C) => {
    if (writing.current) return Promise.resolve(undefined);
    command.current = next;
    shown.current = null;
    update(() => IDLE);
    return write(next);
  }, [update, write]);

  const confirm = useCallback(() => {
    const sent = command.current;
    const preview = shown.current as InterfaceChangePreviewBase | null;
    if (!sent || !preview || state.blockers.length || state.loading) return Promise.resolve(undefined);
    return write(sent, preview.fingerprint);
  }, [state.blockers.length, state.loading, write]);

  const close = useCallback(() => {
    if (writing.current) return;
    previewCall.current?.abort();
    previewCall.current = null;
    update((prev) => ({ ...prev, open: false, loading: false }));
  }, [update]);

  return { ...state, requestPreview, apply, confirm, close };
}
