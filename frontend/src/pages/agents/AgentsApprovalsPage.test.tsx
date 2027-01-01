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

let level = 'contributor';
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (resource: string, asked: string) => resource === 'ai_agents' && (asked === 'reader' || asked === level) }),
}));
vi.mock('../../components/PageHeader', () => ({ default: ({ title }: { title: string }) => <div>{title}</div> }));

function action(id: string, ticket: string, status: string, agentId = 'agent-1') {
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
    metadata_json: { agent_definition_id: agentId },
    created_at: '2026-12-30T09:00:00.000Z',
    updated_at: '2026-12-30T09:00:00.000Z',
  };
}

function renderPage(agentKey?: string) {
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><AgentsApprovalsPage agentKey={agentKey} /></MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

describe('AgentsApprovalsPage', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    level = 'contributor';
    vi.spyOn(aiAgentControlApi, 'getQueueOverview').mockResolvedValue({
      definitions: [{ id: 'agent-1', agent_key: 'desk' }, { id: 'agent-2', agent_key: 'night' }], work_items: [], target_states: [], action_requests: [], counts: {},
    } as any);
    vi.spyOn(aiAgentControlApi, 'getBadges').mockResolvedValue({ pendingApprovals: 1, pendingByAgent: { 'agent-1': 1 } });
    vi.spyOn(aiAgentControlApi, 'getAttentionSummary').mockResolvedValue({ actions: 2, work_items: 0, total: 2, by_agent: { 'agent-1': 2 } });
  });

  it('lists a failure beside a pending proposal of its ticket, then loads the rest', async () => {
    const list = vi.spyOn(aiAgentControlApi, 'listActions').mockImplementation(async (params) => (
      params?.offset
        ? { items: [action('failed-2', '72', 'failed')], next_offset: null }
        : { items: [action('pending-1', '71', 'pending'), action('failed-1', '71', 'failed')], next_offset: 100 }
    ) as any);
    renderPage();

    // One of the two failures the section counts is on the first page.
    expect(await screen.findByText('1 more to show')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Acknowledge' })).toHaveLength(2));
    expect(list).toHaveBeenLastCalledWith({ limit: 100, status: 'all', offset: 100 });
    expect(screen.queryByText(/more to show/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  // The first page holds the newest proposals of every agent: the numbers are the server's.
  describe('while proposals remain to load', () => {
    beforeEach(() => {
      vi.spyOn(aiAgentControlApi, 'getBadges').mockResolvedValue({ pendingApprovals: 3, pendingByAgent: { 'agent-1': 2, 'agent-2': 1 } });
      vi.spyOn(aiAgentControlApi, 'getAttentionSummary').mockResolvedValue({ actions: 0, work_items: 0, total: 0, by_agent: {} });
      vi.spyOn(aiAgentControlApi, 'listActions').mockImplementation(async (params) => (
        params?.offset
          ? { items: [action('p-2', '71', 'pending'), action('p-3', '80', 'pending', 'agent-2')], next_offset: null }
          : { items: [action('p-1', '71', 'pending'), action('done-1', '70', 'executed')], next_offset: 100 }
      ) as any);
    });
    const count = (title: string) => screen.getByText(title).nextElementSibling?.textContent ?? null;

    it('counts every pending proposal, and gives no number it does not have', async () => {
      renderPage();
      expect(await screen.findByText('2 more to show')).toBeInTheDocument();
      expect(count('Needs your decision')).toBe('3');
      expect(count('Recently finished')).toBeNull();
      expect(screen.queryByText('1 proposal')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
      expect(await screen.findByText('2 proposals')).toBeInTheDocument();
      expect(count('Needs your decision')).toBe('3');
      expect(count('Recently finished')).toBe('1');
    });

    it('never says an agent waits for nothing while its proposals are not loaded', async () => {
      renderPage('night');
      expect(await screen.findByText('1 more to show')).toBeInTheDocument();
      expect(count('Needs your decision')).toBe('1');
      expect(screen.queryByText('Nothing needs your decision.')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
      expect(await screen.findByRole('button', { name: 'Approve' })).toBeInTheDocument();
    });
  });

  describe('with everything loaded', () => {
    beforeEach(() => {
      vi.spyOn(aiAgentControlApi, 'listActions').mockResolvedValue({
        items: [action('pending-1', '71', 'pending'), action('failed-1', '71', 'failed'), action('failed-2', '72', 'failed')], next_offset: null,
      } as any);
    });

    it('names the state of a ticket the queue does not hold in the language of the person', async () => {
      renderPage();
      await screen.findByRole('button', { name: 'Approve' });
      expect(screen.queryByText(/unknown/i)).not.toBeInTheDocument();
    });

    it('keeps the answer to a click in view wherever the page is scrolled', async () => {
      vi.spyOn(aiAgentControlApi, 'acknowledgeAttention').mockRejectedValue(new Error('refused'));
      renderPage();
      fireEvent.click((await screen.findAllByRole('button', { name: 'Acknowledge' }))[0]);
      const alert = await screen.findByRole('alert');
      expect(getComputedStyle(alert.parentElement!)).toMatchObject({ position: 'sticky', top: '0px' });
    });

    it('shows a reader the lists without the buttons the server refuses them', async () => {
      level = 'reader';
      renderPage();
      expect(await screen.findByText('Needs attention')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Approve|Reject|Dismiss|Acknowledge|Re-run/ })).not.toBeInTheDocument();
    });
  });
});
