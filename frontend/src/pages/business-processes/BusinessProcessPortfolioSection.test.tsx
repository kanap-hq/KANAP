import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import api from '../../api';
import BusinessProcessPortfolioSection from './BusinessProcessPortfolioSection';

// The requests and the projects a process carries (lot N3): two read only sections under the
// applications, each naming the sub-process the row comes from.

const translation = {
  // The status of a row goes through `defaultValue`: it shows the server's own value when the
  // language has no label for it.
  t: (key: string, opts?: Record<string, unknown>) => (typeof opts?.defaultValue === 'string' ? opts.defaultValue : key),
  i18n: { language: 'en', resolvedLanguage: 'en' },
};
vi.mock('react-i18next', () => ({ useTranslation: () => translation }));
vi.mock('../../api', () => ({ default: { get: vi.fn() } }));

const mocked = vi.mocked(api);
const REQUESTS = 'businessProcesses.portfolio.sections.requests';
const PROJECTS = 'businessProcesses.portfolio.sections.projects';

type Row = {
  id: string;
  item_number: number | null;
  name: string;
  status: string | null;
  via?: { id: string; name: string; path?: string | null } | null;
};

const OWN_REQUEST: Row = { id: 'req-1', item_number: 4, name: 'Cold rooms', status: 'approved', via: null };
/** A request of a sub-process: it comes from Caves, two levels under the process. */
const BELOW_REQUEST: Row = { id: 'req-2', item_number: 9, name: 'Ageing plan', status: 'pending_review', via: { id: 'bp-3', name: 'Caves', path: 'Production › Aging › Caves' } };
const PROJECT: Row = { id: 'prj-1', item_number: 2, name: 'Cave sensors', status: 'in_progress' };

function Location() {
  return <div data-testid="location">{useLocation().pathname}</div>;
}

function renderSection(lists: { requests: Row[] | null; projects: Row[] | null }) {
  mocked.get.mockImplementation(async (url: string) => {
    if (url === '/business-processes/bp-1/portfolio') return { data: lists } as never;
    throw new Error(`unexpected GET ${url}`);
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter initialEntries={['/master-data/business-processes/bp-1/relations']}>
          <Routes>
            <Route path="*" element={<><BusinessProcessPortfolioSection id="bp-1" /><Location /></>} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocked.get.mockReset();
});

describe('BusinessProcessPortfolioSection', () => {
  it('lists the requests and the projects with their reference, status and sub-process', async () => {
    renderSection({ requests: [OWN_REQUEST, BELOW_REQUEST], projects: [PROJECT] });
    const requests = await screen.findByRole('table', { name: REQUESTS });
    const projects = screen.getByRole('table', { name: PROJECTS });
    expect(within(requests).getByRole('columnheader', { name: 'businessProcesses.portfolio.columns.ref' })).toBeTruthy();
    expect(within(requests).getByText('REQ-4')).toBeTruthy();
    expect(within(requests).getByText('REQ-9')).toBeTruthy();
    expect(within(projects).getByText('PRJ-2')).toBeTruthy();
    expect(within(requests).getByText('approved')).toBeTruthy();
    expect(within(projects).getByText('in_progress')).toBeTruthy();
    // The sub-process a row comes from, its path from the top in a tooltip, a dash on the other.
    const via = within(requests).getByText('Caves');
    fireEvent.mouseOver(via);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Production › Aging › Caves');
    expect(within(requests).getByText('—')).toBeTruthy();
  });

  it('opens a row on its record', async () => {
    renderSection({ requests: [OWN_REQUEST], projects: [PROJECT] });
    const requests = await screen.findByRole('table', { name: REQUESTS });
    fireEvent.click(within(requests).getByText('Cold rooms'));
    expect(screen.getByTestId('location').textContent).toBe('/portfolio/requests/REQ-4');
    fireEvent.click(within(screen.getByRole('table', { name: PROJECTS })).getByText('Cave sensors'));
    expect(screen.getByTestId('location').textContent).toBe('/portfolio/projects/PRJ-2');
  });

  it('shows one line per empty section', async () => {
    renderSection({ requests: [], projects: [] });
    expect(await screen.findByText('businessProcesses.portfolio.empty.requests')).toBeTruthy();
    expect(screen.getByText('businessProcesses.portfolio.empty.projects')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('offers no action on any row: the link is written on the request and the project side', async () => {
    renderSection({ requests: [BELOW_REQUEST], projects: [PROJECT] });
    const rows = await screen.findAllByRole('row');
    for (const row of rows) expect(within(row).queryByRole('button')).toBeNull();
    expect(within(rows[1]).getByText('Caves')).toBeTruthy();
  });

  // The « Via » column wraps, the rule of every other one of the app: a sub-process name that does
  // not fit breaks on a second line instead of being cut by the ellipsis.
  it('wraps the sub-process name instead of cutting it', async () => {
    renderSection({ requests: [BELOW_REQUEST], projects: [PROJECT] });
    const requests = await screen.findByRole('table', { name: REQUESTS });
    expect(getComputedStyle(within(requests).getByText('Caves').closest('td')!).whiteSpace).toBe('normal');
  });

  it('drops a section the server sends no list for, and nothing when it sends none', async () => {
    renderSection({ requests: null, projects: [PROJECT] });
    await screen.findByRole('table', { name: PROJECTS });
    expect(screen.queryByRole('region', { name: REQUESTS })).toBeNull();
    expect(screen.queryByText('businessProcesses.portfolio.empty.requests')).toBeNull();
    cleanup();
    renderSection({ requests: null, projects: null });
    await waitFor(() => expect(mocked.get).toHaveBeenCalledWith('/business-processes/bp-1/portfolio'));
    expect(screen.queryByRole('region')).toBeNull();
  });
});