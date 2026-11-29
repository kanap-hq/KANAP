import React from 'react';
import '../../i18n';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { TextField } from '@mui/material';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../design';
import { confirmLeave, isLeaveGuarded } from '../../hooks/leaveGuard';
import { ConnectionCard, ConnectionSecretField, connectionValueMissing, type ConnectionCardProps } from './ConnectionCard';
import { SettingField } from './SettingField';

const PASSED = { ok: true, tested_at: '2026-10-15T10:42:00.000Z' };
const FAILED = { ok: false, tested_at: '2026-10-16T09:00:00.000Z' };

function renderCard(props: Partial<ConnectionCardProps> = {}) {
  const view = (next: Partial<ConnectionCardProps>) => (
    <ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <ConnectionCard
          title="Example system"
          configured={false}
          dirty={false}
          onTest={() => undefined}
          onSave={() => undefined}
          {...next}
        >
          {({ locked }) => (
            <SettingField label="Address">
              {({ aria }) => (
                <TextField variant="standard" defaultValue="https://example.com" InputProps={{ readOnly: locked }} inputProps={{ 'aria-label': 'Address', ...aria }} />
              )}
            </SettingField>
          )}
        </ConnectionCard>
      </KanapDialogProvider>
    </ThemeProvider>
  );
  const result = render(view(props));
  return { ...result, rerender: (next: Partial<ConnectionCardProps>) => result.rerender(view(next)) };
}

describe('ConnectionCard', () => {
  it('says what is known of the connection, in order', () => {
    const { rerender } = renderCard();
    expect(screen.getByRole('status')).toHaveTextContent('Never tested');

    rerender({ configured: true });
    expect(screen.getByRole('status')).toHaveTextContent('Saved, not tested yet');

    rerender({ configured: true, storedTest: PASSED });
    expect(screen.getByRole('status')).toHaveTextContent(/^Last test passed on 15 Oct( 2026)? at /);

    // A change makes the stored result stale.
    rerender({ configured: true, storedTest: PASSED, dirty: true });
    expect(screen.getByRole('status')).toHaveTextContent('Changes not saved');

    // A test of the values on screen says how it went, after its date: its cause or what the system answered.
    rerender({ configured: true, storedTest: PASSED, dirty: true, sessionTest: { ...FAILED, cause: 'The server could not be reached.' } });
    expect(screen.getByRole('status')).toHaveTextContent(/^Last test failed on 16 Oct.* · The server could not be reached\.$/);
    rerender({ configured: true, storedTest: PASSED, dirty: true, sessionTest: { ...FAILED, ok: true, detail: 'Version 4.1' } });
    expect(screen.getByRole('status')).toHaveTextContent(/^Last test passed on 16 Oct.* · Version 4\.1$/);

    // After a reload, the stored test says what the session test said, after its date.
    rerender({ configured: true, storedTest: { ...PASSED, detail: 'Version 4.1' } });
    expect(screen.getByRole('status')).toHaveTextContent(/^Last test passed on 15 Oct.* · Version 4\.1$/);
    rerender({ configured: true, storedTest: { ...FAILED, cause: 'The server could not be reached.' } });
    expect(screen.getByRole('status')).toHaveTextContent(/^Last test failed on 16 Oct.* · The server could not be reached\.$/);

    // A session test older than the stored one gives way to it.
    rerender({ configured: true, storedTest: FAILED, sessionTest: { ...PASSED, detail: 'Old' } });
    expect(screen.getByRole('status')).toHaveTextContent(/^Last test failed on 16 Oct/);

    rerender({ configured: true, testing: true, sessionTest: FAILED });
    expect(screen.getByRole('status')).toHaveTextContent('Testing…');
    expect(screen.getByRole('button', { name: 'Test' })).toBeDisabled();

    rerender({ status: { tone: 'danger', text: 'Account disconnected' }, testing: true });
    expect(screen.getByRole('status')).toHaveTextContent('Account disconnected');
  });

  it('keeps Save off while nothing changed or the card refuses it', () => {
    const onSave = vi.fn();
    const { rerender } = renderCard({ onSave });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Test' })).toBeEnabled();

    rerender({ onSave, dirty: true });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledTimes(1);

    rerender({ onSave, dirty: true, saveDisabled: true });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    rerender({ onSave, dirty: true, saving: true });
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  });

  it('offers a way back to the saved values only when its owner gives one', () => {
    const onCancel = vi.fn();
    const { rerender } = renderCard({ dirty: true });
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();

    rerender({ dirty: true, onCancel });
    const buttons = screen.getAllByRole('button').map((button) => button.textContent);
    expect(buttons).toEqual(['Test', 'Save', 'Cancel']);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    // Nothing to go back to on a file card.
    rerender({ dirty: true, onCancel, source: 'file' });
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
  });

  it('puts the card actions in place of Save', () => {
    renderCard({ actions: <button type="button">Disconnect</button> });
    expect(screen.getByRole('button', { name: 'Disconnect' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Test' })).toBeInTheDocument();
  });

  it('shows values set in the configuration file read-only, with Test only', () => {
    renderCard({ source: 'file', fileHint: 'Remove the variable from the file to set it here.', dirty: true, actions: <button type="button">Disconnect</button> });
    expect(screen.getByText('Set in the configuration file')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Remove the variable from the file to set it here.' })).toBeInTheDocument();
    expect(screen.getByLabelText('Address')).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Disconnect' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Test' })).toBeEnabled();
    // Nothing on a file card can be lost by leaving.
    expect(isLeaveGuarded()).toBe(false);
  });

  it('puts a grey word beside the name of a card given a tag', () => {
    const { rerender } = renderCard({ tag: 'installation' });
    const name = screen.getByRole('heading', { level: 2, name: 'Example system' });
    expect(name.parentElement).toHaveTextContent('Example systeminstallation');
    expect(screen.getByRole('region', { name: 'Example system' })).toBeInTheDocument();
    rerender({});
    expect(screen.queryByText('installation')).not.toBeInTheDocument();
  });

  it('shows one line instead of the fields while loading or after a failed load', () => {
    const { rerender } = renderCard({ loading: true });
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByLabelText('Address')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Test' })).not.toBeInTheDocument();
    rerender({ error: 'The connection could not be loaded.' });
    expect(screen.getByRole('alert')).toHaveTextContent('The connection could not be loaded.');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('asks before leaving a changed card', async () => {
    const { rerender, unmount } = renderCard();
    expect(isLeaveGuarded()).toBe(false);

    rerender({ dirty: true });
    expect(isLeaveGuarded()).toBe(true);
    let leave: Promise<boolean> = Promise.resolve(false);
    act(() => { leave = confirmLeave(); });
    expect(await screen.findByText('You have unsaved changes. Leave without saving?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
    await expect(leave).resolves.toBe(false);
    unmount();
    expect(isLeaveGuarded()).toBe(false);
  });
});

describe('ConnectionSecretField', () => {
  function renderSecret(props: Partial<React.ComponentProps<typeof ConnectionSecretField>> = {}) {
    const onChange = vi.fn();
    function Harness() {
      const [value, setValue] = React.useState('');
      return (
        <ConnectionSecretField
          label="API key"
          hint="In the system, Settings then API keys."
          stored
          value={value}
          onChange={(next) => { setValue(next); onChange(next); }}
          {...props}
        />
      );
    }
    render(<ThemeProvider theme={createAppTheme('light')}><Harness /></ThemeProvider>);
    return { onChange };
  }

  it('never reads a saved secret back: dots, greyed, and Replace opens the field', async () => {
    const { onChange } = renderSecret();
    expect(screen.getByLabelText('API key')).toBeDisabled();
    expect(screen.getByRole('img', { name: 'In the system, Settings then API keys.' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Replace API key' }));
    const input = screen.getByLabelText('API key');
    expect(input).toBeEnabled();
    expect(input).toHaveValue('');
    expect(input).toHaveAttribute('type', 'password');
    await waitFor(() => expect(input).toHaveFocus());
    fireEvent.change(input, { target: { value: 'new-key' } });
    expect(onChange).toHaveBeenCalledWith('new-key');
  });

  it('tells its owner that Replace was chosen, so that an empty field can clear the saved secret', () => {
    const onReplace = vi.fn();
    renderSecret({ onReplace });
    expect(onReplace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Replace API key' }));
    expect(onReplace).toHaveBeenCalledTimes(1);
  });

  it('goes back to the saved secret on Escape when its owner gives a way back', async () => {
    const onCancel = vi.fn();
    renderSecret({ onCancel });
    fireEvent.click(screen.getByRole('button', { name: 'Replace API key' }));
    const input = screen.getByLabelText('API key');
    fireEvent.change(input, { target: { value: 'typed' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('API key')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Replace API key' })).toBeInTheDocument();
  });

  it('keeps the field open on Escape without a way back', () => {
    renderSecret();
    fireEvent.click(screen.getByRole('button', { name: 'Replace API key' }));
    fireEvent.keyDown(screen.getByLabelText('API key'), { key: 'Escape' });
    expect(screen.getByLabelText('API key')).toBeEnabled();
  });

  it('asks for the secret again when the address changed', () => {
    renderSecret({ addressChanged: true });
    expect(screen.queryByRole('button', { name: 'Replace API key' })).not.toBeInTheDocument();
    const input = screen.getByLabelText('API key');
    expect(input).toBeRequired();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('The address changed: enter it again.')).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'typed' } });
    expect(screen.queryByText('The address changed: enter it again.')).not.toBeInTheDocument();
  });

  it('lets an optional secret go at a new address, saying so without an error', () => {
    renderSecret({ addressChanged: true, optional: true });
    const input = screen.getByLabelText('API key');
    expect(input).not.toBeRequired();
    expect(input).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText('The address changed: enter it again.')).not.toBeInTheDocument();
    const note = screen.getByText('The saved value is not sent to the new address. Enter it again to keep it.');
    expect(input).toHaveAttribute('aria-describedby', note.id);
    fireEvent.change(input, { target: { value: 'typed' } });
    expect(screen.queryByText(/not sent to the new address/)).not.toBeInTheDocument();
  });

  it('keeps Test off while the address or a required secret is missing', () => {
    expect(connectionValueMissing(' ')).toBe(true);
    expect(connectionValueMissing('https://example.com')).toBe(false);
    const secret = { stored: false, typed: '', addressChanged: false };
    expect(connectionValueMissing('https://example.com', secret)).toBe(true);
    expect(connectionValueMissing('https://example.com', { ...secret, typed: 'key' })).toBe(false);
    expect(connectionValueMissing('https://example.com', { ...secret, stored: true })).toBe(false);
    expect(connectionValueMissing('https://example.com', { ...secret, stored: true, addressChanged: true })).toBe(true);
  });

  it('offers no Replace on a file card, and an open field when nothing is saved', () => {
    renderSecret({ locked: true });
    expect(screen.getByLabelText('API key')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Replace API key' })).not.toBeInTheDocument();
  });

  it('is an open field when nothing is saved', () => {
    renderSecret({ stored: false, placeholder: 'Paste the key' });
    expect(screen.getByPlaceholderText('Paste the key')).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Replace API key' })).not.toBeInTheDocument();
  });
});

