import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import type { InterfaceInstanceChangePreview, InterfaceInstanceCommand } from '../../api/endpoints/interfaceChanges';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => undefined },
}));

const api = vi.hoisted(() => ({ preview: vi.fn(), apply: vi.fn() }));
vi.mock('../../api/endpoints/interfaceChanges', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/endpoints/interfaceChanges')>()),
  previewInterfaceChange: api.preview,
  applyInterfaceChange: api.apply,
}));

import InterfaceChangeDialog from './InterfaceChangeDialog';
import { useInterfaceChange } from './useInterfaceChange';

const COMMAND: InterfaceInstanceCommand = { operation: 'delete_instance', interface_instance_id: 'inst-1' };
const BLOCKER = { code: 'INTERFACE_PATH_DUPLICATE_CELL', message: 'Two bindings on one leg.', params: {} };
const preview = (fingerprint: string, extra: Partial<InterfaceInstanceChangePreview> = {}): InterfaceInstanceChangePreview => ({
  command: COMMAND, creates: [], removes: [{ table: 'interface_instances', id: 'inst-1' }], usages: [], signals: [],
  gaps: { created: [], changed: [], removed: [] }, blockers: [], requires_confirmation: true, fingerprint, ...extra,
});

/** A screen with the real hook: it asks for the preview of `COMMAND` once mounted. */
function Screen() {
  const change = useInterfaceChange<InterfaceInstanceCommand>();
  React.useEffect(() => { change.requestPreview(COMMAND); }, [change.requestPreview]);
  return (
    <ThemeProvider theme={createAppTheme('light')}>
      <InterfaceChangeDialog
        change={change}
        title="Remove the instance"
        confirmLabel="Remove"
        renderEffects={(shown) => <span>{`removes ${shown.removes.length}`}</span>}
        renderGaps={() => <span>gaps text</span>}
        renderBlocker={(blocker) => (blocker.code === 'KNOWN' ? <span>screen words</span> : null)}
      />
    </ThemeProvider>
  );
}

const confirmButton = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' });

describe('InterfaceChangeDialog', () => {
  afterEach(() => { cleanup(); api.preview.mockReset(); api.apply.mockReset(); });

  it('renders the three zones and confirms with the preview shown', async () => {
    api.preview.mockResolvedValueOnce(preview('fp-1'));
    render(<Screen />);
    await screen.findByText('removes 1');
    expect(screen.getByText('components.interfaceChanges.zones.effects')).toBeInTheDocument();
    expect(screen.getByText('components.interfaceChanges.zones.gaps')).toBeInTheDocument();
    expect(screen.getByText('gaps text')).toBeInTheDocument();
    expect(screen.queryByText('components.interfaceChanges.zones.blockers')).toBeNull();
    api.apply.mockResolvedValueOnce(null);
    fireEvent.click(confirmButton());
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith(COMMAND, 'fp-1'));
  });

  it('keeps the confirmation off while a blocker stands, each in words', async () => {
    api.preview.mockResolvedValueOnce(preview('fp-1', { blockers: [{ ...BLOCKER, code: 'KNOWN' }, BLOCKER] }));
    render(<Screen />);
    await screen.findByText('components.interfaceChanges.zones.blockers');
    expect(screen.getByText('screen words')).toBeInTheDocument();
    // An unknown code keeps the shared fallback: the server's sentence.
    expect(screen.getByText('Two bindings on one leg.')).toBeInTheDocument();
    expect(confirmButton()).toBeDisabled();
  });

  it('closes on Escape without any write', async () => {
    api.preview.mockResolvedValueOnce(preview('fp-1'));
    render(<Screen />);
    await screen.findByText('removes 1');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByText('removes 1')).toBeNull());
    expect(api.apply).not.toHaveBeenCalled();
  });

  it('shows the preview loading, its confirmation off', async () => {
    let answer: (value: InterfaceInstanceChangePreview) => void = () => undefined;
    api.preview.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    render(<Screen />);
    expect(within(screen.getByRole('dialog')).getByText('common:status.loading')).toBeInTheDocument();
    expect(confirmButton()).toBeDisabled();
    await act(async () => answer(preview('fp-1')));
    expect(screen.queryByText('common:status.loading')).toBeNull();
    expect(confirmButton()).toBeEnabled();
  });

  it('stays open on Escape and Cancel while a write runs, its confirmation off', async () => {
    api.preview.mockResolvedValueOnce(preview('fp-1'));
    render(<Screen />);
    await screen.findByText('removes 1');
    let answer: (value: null) => void = () => undefined;
    api.apply.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    await act(async () => { fireEvent.click(confirmButton()); });
    expect(confirmButton()).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'buttons.cancel' }));
    expect(screen.getByText('removes 1')).toBeInTheDocument();
    expect(api.apply).toHaveBeenCalledTimes(1);
    await act(async () => answer(null));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says a preview changed and asks for the confirmation again', async () => {
    api.preview.mockResolvedValueOnce(preview('fp-1'));
    render(<Screen />);
    await screen.findByText('removes 1');
    expect(screen.queryByRole('status')).toBeNull();
    api.apply.mockRejectedValueOnce({ response: { status: 409, data: { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', preview: preview('fp-2') } } });
    await act(async () => { fireEvent.click(confirmButton()); });
    expect(await screen.findByRole('status')).toHaveTextContent('components.interfaceChanges.changed');
    expect(confirmButton()).toBeEnabled();
    api.apply.mockResolvedValueOnce(null);
    fireEvent.click(confirmButton());
    await waitFor(() => expect(api.apply).toHaveBeenLastCalledWith(COMMAND, 'fp-2'));
  });
});
