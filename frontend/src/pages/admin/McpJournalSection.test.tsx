import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import api from '../../api';
import McpJournalSection from './McpJournalSection';

vi.mock('../../api', () => ({ default: { get: vi.fn() } }));

const page = {
  items: [],
  limit: 25,
  offset: 0,
  has_more: false,
  facets: {
    people: [{ id: 'u1', name: 'Ana Silva' }, { id: 'u2', name: null }],
    keys: [
      { id: 'k1', label: 'Laptop', credential_kind: 'api_key', oauth_client_name: null, oauth_redirect_host: null, user_id: 'u1', revoked: false },
      { id: 'k2', label: 'Claude', credential_kind: 'oauth', oauth_client_name: 'Claude', oauth_redirect_host: 'claude.ai', user_id: 'u1', revoked: true },
    ],
  },
};

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <McpJournalSection />
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

const lastParams = () => (api.get as any).mock.calls.at(-1)[1].params;

describe('McpJournalSection filters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (api.get as any).mockResolvedValue({ data: page });
  });

  it('asks for several keys or connections and several people, comma separated, and for all once cleared', async () => {
    renderSection();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/ai/admin/mcp-audit', expect.anything()));
    expect(lastParams()).not.toHaveProperty('api_key_id');

    const keyField = screen.getByRole('combobox', { name: 'Key or connection' });
    expect(keyField.textContent).toBe('All');
    fireEvent.mouseDown(keyField);
    const keys = await screen.findByRole('listbox');
    fireEvent.click(within(keys).getByRole('option', { name: 'Laptop' }));
    fireEvent.click(within(keys).getByRole('option', { name: /Claude · claude\.ai/ }));
    await waitFor(() => expect(lastParams()).toMatchObject({ api_key_id: 'k1,k2', offset: 0 }));
    fireEvent.keyDown(keys, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Person' }));
    const people = await screen.findByRole('listbox');
    fireEvent.click(within(people).getByRole('option', { name: 'Ana Silva' }));
    fireEvent.click(within(people).getByRole('option', { name: 'Former user' }));
    await waitFor(() => expect(lastParams()).toMatchObject({ user_id: 'u1,u2', api_key_id: 'k1,k2' }));
    // The head row empties the field: every person again.
    fireEvent.click(within(people).getByRole('option', { name: 'All' }));
    await waitFor(() => expect(lastParams()).not.toHaveProperty('user_id'));
    expect(lastParams()).toMatchObject({ api_key_id: 'k1,k2' });
  });

  it('keeps a chosen key the journal no longer lists, named as no longer available, until it is unticked', async () => {
    renderSection();
    const keyField = await screen.findByRole('combobox', { name: 'Key or connection' });
    await waitFor(() => expect(keyField).not.toHaveAttribute('aria-disabled', 'true'));
    fireEvent.mouseDown(keyField);
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Laptop' }));
    await waitFor(() => expect(lastParams()).toMatchObject({ api_key_id: 'k1' }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });

    // The key was deleted meanwhile: the next page no longer lists it.
    (api.get as any).mockResolvedValue({ data: { ...page, facets: { ...page.facets, keys: [page.facets.keys[1]] } } });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Result' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Refused' }));
    await waitFor(() => expect(lastParams()).toMatchObject({ api_key_id: 'k1', result: 'refused' }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    const held = screen.getByRole('combobox', { name: 'Key or connection' });
    await waitFor(() => expect(held.textContent).toBe('Value no longer available'));

    fireEvent.mouseDown(held);
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Value no longer available' }));
    await waitFor(() => expect(lastParams()).not.toHaveProperty('api_key_id'));
    expect(lastParams()).toMatchObject({ result: 'refused' });
  });
});
