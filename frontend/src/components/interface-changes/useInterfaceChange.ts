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
  /** The preview shown; its fingerprint goes with the confirmation. */
  preview: P | null;
  loading: boolean;
  applying: boolean;
  /** The server answered with a new preview: the situation changed, the confirmation is to give again. */
  changed: boolean;
  blockers: InterfaceChangeBlocker[];
  /** A refusal without blockers, in the screen's words (the shared fallback of API errors). */
  error: string | null;
};

export type InterfaceChange<C extends InterfaceChangeCommand> = InterfaceChangeState<InterfaceChangePreviewOf<C>> & {
  /** Asks for the preview of `command` and opens the window on it. */
  requestPreview: (command: C) => void;
  /** Writes `command` at once; a change that needs a confirmation opens the window on its preview. */
  apply: (command: C) => Promise<InterfaceChangeResultOf<C> | undefined>;
  /** Applies the command of the preview shown, with that preview's fingerprint. */
  confirm: () => Promise<InterfaceChangeResultOf<C> | undefined>;
  /** Closes the window and drops the answer of a call still running. */
  close: () => void;
};

const IDLE: InterfaceChangeState<never> = { open: false, preview: null, loading: false, applying: false, changed: false, blockers: [], error: null };

type ErrorResponse = { status?: number; data?: { code?: string; blockers?: InterfaceChangeBlocker[]; preview?: unknown } };
const responseOf = (error: unknown): ErrorResponse | undefined => (error as { response?: ErrorResponse } | null)?.response;

/** A concurrent write (409 `retry`) is sent once more, then its refusal stands. */
async function withOneRetry<T>(call: () => Promise<T>, signal: AbortSignal): Promise<T> {
  try {
    return await call();
  } catch (error) {
    const response = responseOf(error);
    if (response?.status !== 409 || response.data?.code !== 'retry' || signal.aborted) throw error;
    return call();
  }
}

/**
 * One change of the interface model: its preview, then its application with the fingerprint of the
 * preview shown. A 409 that carries a new preview replaces it and asks for the confirmation again;
 * a 400 with blockers shows them and confirms nothing; any other refusal reads through the shared
 * fallback. Closing the window or unmounting drops the call running.
 */
export function useInterfaceChange<C extends InterfaceChangeCommand>(
  onApplied?: (result: InterfaceChangeResultOf<C>) => void,
): InterfaceChange<C> {
  type P = InterfaceChangePreviewOf<C>;
  const { t } = useTranslation(['it', 'errors', 'common']);
  const [state, setState] = useState<InterfaceChangeState<P>>(IDLE);
  // The command of the window and the call of its last request: a new request or a close aborts it.
  const run = useRef<{ command: C; controller: AbortController } | null>(null);
  const shown = useRef<P | null>(null);
  // The callbacks keep their identity across renders: a screen may start a preview from an effect.
  const applied = useRef(onApplied);
  const translate = useRef(t);
  useEffect(() => { applied.current = onApplied; translate.current = t; });
  useEffect(() => () => run.current?.controller.abort(), []);

  const begin = useCallback((command: C) => {
    run.current?.controller.abort();
    const controller = new AbortController();
    run.current = { command, controller };
    shown.current = null;
    return controller;
  }, []);
  const live = (controller: AbortController) => run.current?.controller === controller && !controller.signal.aborted;

  const show = useCallback((preview: P, changed: boolean) => {
    shown.current = preview;
    const { blockers } = preview as InterfaceChangePreviewBase;
    setState({ open: true, preview, loading: false, applying: false, changed, blockers, error: null });
  }, []);

  const fail = useCallback((error: unknown) => {
    const response = responseOf(error);
    const data = response?.data;
    if (response?.status === 409 && data?.preview
      && (data.code === INTERFACE_CHANGE_CONFIRMATION_REQUIRED || data.code === INTERFACE_CHANGE_PREVIEW_CHANGED)) {
      show(data.preview as P, true);
      return;
    }
    const blockers = response?.status === 400 && Array.isArray(data?.blockers) && data.blockers.length ? data.blockers : null;
    const tr = translate.current;
    setState((prev) => ({
      ...prev, open: true, loading: false, applying: false, blockers: blockers ?? prev.blockers,
      error: blockers ? null : getApiErrorMessage(error, tr, tr('it:components.interfaceChanges.failed')),
    }));
  }, [show]);

  const write = useCallback(async (controller: AbortController, command: C, fingerprint?: string) => {
    setState((prev) => ({ ...prev, applying: true, error: null }));
    try {
      const result = await withOneRetry(() => applyInterfaceChange(command, fingerprint, { signal: controller.signal }), controller.signal);
      if (!live(controller)) return undefined;
      run.current = null;
      shown.current = null;
      setState(IDLE);
      applied.current?.(result);
      return result;
    } catch (error) {
      if (live(controller)) fail(error);
      return undefined;
    }
  }, [fail]);

  const requestPreview = useCallback((command: C) => {
    const controller = begin(command);
    setState({ ...IDLE, open: true, loading: true });
    withOneRetry(() => previewInterfaceChange(command, { signal: controller.signal }), controller.signal).then(
      (preview) => { if (live(controller)) show(preview, false); },
      (error) => { if (live(controller)) fail(error); },
    );
  }, [begin, fail, show]);

  const apply = useCallback((command: C) => {
    const controller = begin(command);
    setState(IDLE);
    return write(controller, command);
  }, [begin, write]);

  const confirm = useCallback(() => {
    const current = run.current;
    const preview = shown.current as InterfaceChangePreviewBase | null;
    if (!current || !preview || state.blockers.length || state.loading || state.applying) return Promise.resolve(undefined);
    return write(current.controller, current.command, preview.fingerprint);
  }, [state.applying, state.blockers.length, state.loading, write]);

  const close = useCallback(() => {
    run.current?.controller.abort();
    run.current = null;
    shown.current = null;
    setState(IDLE);
  }, []);

  return { ...state, requestPreview, apply, confirm, close };
}
