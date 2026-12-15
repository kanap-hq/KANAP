import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InterfaceInstanceChangePreview, InterfaceInstanceCommand } from '../../api/endpoints/interfaceChanges';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));

const api = vi.hoisted(() => ({ preview: vi.fn(), apply: vi.fn() }));
vi.mock('../../api/endpoints/interfaceChanges', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/endpoints/interfaceChanges')>()),
  previewInterfaceChange: api.preview,
  applyInterfaceChange: api.apply,
}));

import { useInterfaceChange } from './useInterfaceChange';

const COMMAND: InterfaceInstanceCommand = { operation: 'delete_instance', interface_instance_id: 'inst-1' };
const preview = (fingerprint: string, extra: Partial<InterfaceInstanceChangePreview> = {}): InterfaceInstanceChangePreview => ({
  command: COMMAND, creates: [], removes: [{ table: 'interface_instances', id: 'inst-1' }], usages: [], signals: [],
  gaps: { created: [], changed: [], removed: [] }, blockers: [], requires_confirmation: true, fingerprint, ...extra,
});
const refusal = (status: number, data: Record<string, unknown>) => ({ response: { status, data } });
const RESULT = null;

function setup() {
  const onApplied = vi.fn();
  const hook = renderHook(() => useInterfaceChange<InterfaceInstanceCommand>(onApplied));
  return { ...hook, onApplied };
}

async function previewShown(hook: ReturnType<typeof setup>, shown: InterfaceInstanceChangePreview) {
  api.preview.mockResolvedValueOnce(shown);
  act(() => hook.result.current.requestPreview(COMMAND));
  await waitFor(() => expect(hook.result.current.preview).toEqual(shown));
}

describe('useInterfaceChange', () => {
  afterEach(() => { api.preview.mockReset(); api.apply.mockReset(); });

  it('asks for the preview and shows it, writing nothing', async () => {
    const hook = setup();
    api.preview.mockReturnValueOnce(new Promise(() => undefined));
    act(() => hook.result.current.requestPreview(COMMAND));
    expect(hook.result.current).toMatchObject({ open: true, loading: true, preview: null });
    await previewShown(hook, preview('fp-1'));
    expect(hook.result.current).toMatchObject({ open: true, loading: false, changed: false, blockers: [] });
    expect(api.preview).toHaveBeenLastCalledWith(COMMAND, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(api.apply).not.toHaveBeenCalled();
  });

  it('confirms with the fingerprint of the preview shown', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    api.apply.mockResolvedValueOnce(RESULT);
    await act(() => hook.result.current.confirm());
    expect(api.apply).toHaveBeenCalledWith(COMMAND, 'fp-1', expect.anything());
    expect(hook.onApplied).toHaveBeenCalledWith(RESULT);
    expect(hook.result.current.open).toBe(false);
  });

  it('writes at once a change that needs no confirmation', async () => {
    const hook = setup();
    api.apply.mockResolvedValueOnce(RESULT);
    await act(() => hook.result.current.apply(COMMAND));
    expect(api.apply).toHaveBeenCalledWith(COMMAND, undefined, expect.anything());
    expect(hook.onApplied).toHaveBeenCalledTimes(1);
    expect(hook.result.current.open).toBe(false);
  });

  it('opens on the preview a direct write needs confirmed, then sends its fingerprint', async () => {
    const hook = setup();
    api.apply.mockRejectedValueOnce(refusal(409, { code: 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', preview: preview('fp-2') }));
    await act(() => hook.result.current.apply(COMMAND));
    expect(hook.result.current).toMatchObject({ open: true, changed: true, preview: { fingerprint: 'fp-2' } });
    expect(hook.onApplied).not.toHaveBeenCalled();
    api.apply.mockResolvedValueOnce(RESULT);
    await act(() => hook.result.current.confirm());
    expect(api.apply).toHaveBeenLastCalledWith(COMMAND, 'fp-2', expect.anything());
    expect(hook.onApplied).toHaveBeenCalledTimes(1);
  });

  it('replaces a preview that changed and asks again, then confirms the new one', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    api.apply.mockRejectedValueOnce(refusal(409, { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', preview: preview('fp-3') }));
    await act(() => hook.result.current.confirm());
    expect(hook.result.current).toMatchObject({ open: true, changed: true, applying: false, preview: { fingerprint: 'fp-3' } });
    expect(hook.onApplied).not.toHaveBeenCalled();
    api.apply.mockResolvedValueOnce(RESULT);
    await act(() => hook.result.current.confirm());
    expect(api.apply.mock.calls.map((call) => call[1])).toEqual(['fp-1', 'fp-3']);
    expect(hook.onApplied).toHaveBeenCalledTimes(1);
  });

  it('sends a concurrent write once more, then succeeds', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    api.apply.mockRejectedValueOnce(refusal(409, { code: 'retry', message: 'Changed meanwhile.' })).mockResolvedValueOnce(RESULT);
    await act(() => hook.result.current.confirm());
    expect(api.apply).toHaveBeenCalledTimes(2);
    expect(hook.onApplied).toHaveBeenCalledTimes(1);
  });

  it('gives the refusal after a second concurrent write', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    api.apply.mockRejectedValue(refusal(409, { code: 'retry', message: 'Changed meanwhile.' }));
    await act(() => hook.result.current.confirm());
    expect(api.apply).toHaveBeenCalledTimes(2);
    expect(hook.result.current).toMatchObject({ open: true, applying: false, error: 'Changed meanwhile.' });
    expect(hook.onApplied).not.toHaveBeenCalled();
  });

  it('shows the blockers of a refused write and confirms nothing more', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    const blockers = [{ code: 'INTERFACE_PATH_DUPLICATE_CELL', message: 'Two bindings on one leg.', params: {} }];
    api.apply.mockRejectedValueOnce(refusal(400, { ...blockers[0], blockers }));
    await act(() => hook.result.current.confirm());
    expect(hook.result.current).toMatchObject({ open: true, blockers, error: null });
    await act(() => hook.result.current.confirm());
    expect(api.apply).toHaveBeenCalledTimes(1);
  });

  it('confirms nothing on a preview with blockers', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1', { blockers: [{ code: 'X', message: 'No.', params: {} }] }));
    await act(() => hook.result.current.confirm());
    expect(api.apply).not.toHaveBeenCalled();
  });

  it('reads any other refusal through the shared fallback', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    api.apply.mockRejectedValueOnce(refusal(403, { message: 'You may not change this interface.' }));
    await act(() => hook.result.current.confirm());
    expect(hook.result.current).toMatchObject({ open: true, applying: false, blockers: [], error: 'You may not change this interface.' });
  });

  it('drops the answer of a call running when the component unmounts', async () => {
    const hook = setup();
    await previewShown(hook, preview('fp-1'));
    let answer: (value: unknown) => void = () => undefined;
    api.apply.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    act(() => { void hook.result.current.confirm(); });
    const { signal } = api.apply.mock.calls[0][2] as { signal: AbortSignal };
    hook.unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => answer(RESULT));
    expect(hook.onApplied).not.toHaveBeenCalled();
  });

  it('drops the answer of a call running when the window closes', async () => {
    const hook = setup();
    let answer: (value: unknown) => void = () => undefined;
    api.preview.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    act(() => hook.result.current.requestPreview(COMMAND));
    act(() => hook.result.current.close());
    await act(async () => answer(preview('fp-1')));
    expect(hook.result.current).toMatchObject({ open: false, preview: null, loading: false });
  });
});
