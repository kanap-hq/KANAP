import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AgentsApprovalsPage from './AgentsApprovalsPage';
import { aiAgentControlApi } from '../../ai/aiApi';
import { createAppTheme } from '../../config/ThemeContext';
import i18n from '../../i18n';

vi.mock('../../components/PageHeader', () => ({ default: ({ title }: { title: string }) => <div>{title}</div> }));

function action(id: string, ticket: string, status: string) {
  return {
    id,
    status,
    capability_name: 'ticketing.ticket.internal_note.add_approved',
    provider_kind: 'ticketing',
    provider_key: 'glpi',
    target_type: 'ticket',
    target_ref: ticket,
    error_message: null,
    expires_at: null,
    metadata_json: { agent_definition_id: 'agent-1' },
    created_at: '2026-12-30T09:00:00.000Z',
    updated_at: '2026-12-30T09:00:00.000Z',
  };
}

function renderPage() {
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><AgentsApprovalsPage /></MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

describe('AgentsApprovalsPage', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    vi.spyOn(aiAgentControlApi, 'getQueueOverview').mockResolvedValue({
      definitions: [], work_items: [], target_states: [], action_requests: [], counts: {},
    } as any);
    vi.spyOn(aiAgentControlApi, 'getBadges').mockResolvedValue({ pendingApprovals: 1 } as any);
    vi.spyOn(aiAgentControlApi, 'getAttentionSummary').mockResolvedValue({ actions: 2, work_items: 0, total: 2 });
  });

  it('lists a failure beside a pending proposal of its ticket, then loads the rest', async () => {
    const list = vi.spyOn(aiAgentControlApi, 'listActions').mockImplementation(async (params) => (
      params?.offset
        ? { items: [action('failed-2', '72', 'failed')], next_offset: null }
        : { items: [action('pending-1', '71', 'pending'), action('failed-1', '71', 'failed')], next_offset: 100 }
    ) as any);
    renderPage();

    // One of the two failures the section counts is on the first page.
    expect(await screen.findByText('Showing the most recent 1 of 2.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Acknowledge' })).toHaveLength(2));
    expect(list).toHaveBeenLastCalledWith({ limit: 100, status: 'all', offset: 100 });
    expect(screen.queryByText(/Showing the most recent/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });
});
