import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import { enabledCriterionIdsQueryKey } from './useEnabledCriterionIds';
import RequestWorkspacePage from './RequestWorkspacePage';
import { reloadAsks } from '../../test/reloadPage';

const { get, post, patch } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));

const stableT = (key: string) => key;
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: stableT, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: () => true, profile: { id: 'u-1' } }),
}));
vi.mock('../../api', () => ({ default: { get, post, patch, delete: vi.fn() } }));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../hooks/useRequestNav', () => ({
  useRequestNav: () => ({ total: 0, index: 0, hasPrev: false, hasNext: false, prevId: null, nextId: null }),
}));
vi.mock('../../hooks/useClassificationDefaults', () => ({
  useClassificationDefaults: () => ({ data: null, isLoading: false }),
}));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({ useRecentlyViewed: () => ({ addToRecent: () => undefined }) }));
vi.mock('./workspace/portfolioRelations', () => ({
  portfolioLinksKey: (entity: string, id: string) => ['portfolio-links', entity, id],
  usePortfolioRelationsBadge: () => 0,
}));
vi.mock('./workspace/PortfolioDetailWorkspaceShell', () => ({
  default: (props: { title?: string; titleFallback?: string; metadata?: React.ReactNode; children?: React.ReactNode }) => (
    <div>
      <h1>{props.title || props.titleFallback}</h1>
      <div data-testid="metadata">{props.metadata}</div>
      <main>{props.children}</main>
    </div>
  ),
}));
vi.mock('./workspace/request/RequestPropertyPanel', () => ({ default: () => null }));
vi.mock('./workspace/request/RequestSummaryTab', () => ({ default: () => null }));
vi.mock('./workspace/request/RequestActivityTab', () => ({ default: () => null }));
vi.mock('../../components/workspace/SendLinkButton', () => ({ default: () => null }));
vi.mock('../../components/workspace/MetadataUserPicker', () => ({
  default: () => null,
  formatMetadataUserName: () => '',
}));
vi.mock('../../components/history/RecordHistoryTab', () => ({ default: () => null }));

const CRITERIA = [
  { id: 'c-value', enabled: true },
  { id: 'c-cost', enabled: true },
  { id: 'c-old', enabled: false },
];

const baseRequest = {
  id: 'req-1',
  item_number: 4,
  name: 'Data platform',
  status: 'pending_review',
  activities: [],
  priority_score: 50,
  priority_override: false,
  override_value: null as number | null,
  criteria_values: {} as Record<string, string>,
};

let request = { ...baseRequest };

/** The header as the document holds it now. The page draws it while it loads, so a node kept from an
 *  earlier read can be one the page has replaced: every assertion reads it again. */
function header() {
  return within(screen.getByTestId('metadata'));
}

/** The record has been read twice, on the address the page was opened on and under its reference
 *  (`REQ-4`): the header holds what it will hold, so an absence read there is the page's answer and
 *  not a half-loaded one. */
async function waitForSettledHeader() {
  await screen.findByRole('heading', { name: 'Data platform' });
  await waitFor(() => expect(get.mock.calls.some(([url]) => url === '/portfolio/requests/REQ-4')).toBe(true));
}

function renderPage(tab = 'summary') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return client.prefetchQuery({
    queryKey: enabledCriterionIdsQueryKey,
    queryFn: async () => ['c-value', 'c-cost'],
  }).then(() => {
    render(
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>
          <KanapDialogProvider>
            <MemoryRouter initialEntries={[`/portfolio/requests/req-1/${tab}`]}>
              <Link to={`/portfolio/requests/REQ-5/${tab}`}>Next</Link>
              <Routes>
                <Route path="/portfolio/requests/:id/:tab" element={<RequestWorkspacePage />} />
              </Routes>
            </MemoryRouter>
          </KanapDialogProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );
  });
}

describe('RequestWorkspacePage priority', () => {
  beforeEach(() => {
    request = { ...baseRequest, criteria_values: {} };
    get.mockReset();
    post.mockReset();
    get.mockImplementation(async (url: string) => {
      // The page reads the record on the address it was opened on, then under its reference: the API
      // answers the same record at both addresses.
      if (url === '/portfolio/requests/req-1' || url === '/portfolio/requests/REQ-4') return { data: request };
      if (url === '/portfolio/criteria') return { data: CRITERIA };
      if (url === '/portfolio/classification/all') return { data: { sources: [], categories: [], streams: [] } };
      if (url === '/portfolio/settings') return { data: { mandatory_bypass_enabled: false } };
      return { data: {} };
    });
  });

  afterEach(() => { vi.useRealTimers(); });

  async function scoringTab() {
    const criteria = ['value', 'cost'].map((key) => ({
      id: `c-${key}`, name: key, enabled: true, weight: 1,
      values: ['low', 'high'].map((label, position) => ({ id: `${key}-${label}`, label: `${key} ${label}`, position })),
    }));
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/criteria') return { data: criteria };
      if (url === '/portfolio/requests/REQ-5') return { data: { ...baseRequest, id: 'req-2', item_number: 5, name: 'Platform 2' } };
      if (url.startsWith('/portfolio/requests/')) return { data: request };
      return { data: {} };
    });
    await renderPage('scoring');
    await waitForSettledHeader();
    const first = await screen.findByRole('button', { name: 'value high' });
    vi.useFakeTimers();
    return first;
  }

  it('saves the feasibility comment typed just before leaving, on its own request, and asks before a reload', async () => {
    patch.mockReset();
    patch.mockResolvedValue({ data: {} });
    await renderPage('analysis');
    await waitForSettledHeader();
    const comment = (await screen.findAllByRole('textbox'))[0];
    expect(reloadAsks()).toBe(false);
    fireEvent.change(comment, { target: { value: 'Needs a second site' } });
    fireEvent.click(screen.getByRole('link', { name: 'Next' }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch).toHaveBeenCalledWith('/portfolio/requests/REQ-4', {
      feasibility_review: expect.objectContaining({ technical_feasibility: { status: 'not_assessed', comment: 'Needs a second site' } }),
    });
    patch.mockImplementation(() => new Promise(() => undefined));
    fireEvent.change((await screen.findAllByRole('textbox'))[0], { target: { value: 'Later' } });
    expect(reloadAsks()).toBe(true);
    expect(patch).toHaveBeenCalledTimes(2);
  });

  it('saves the latest choices after a slow response without posting in parallel', async () => {
    let finish!: () => void;
    post.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ data: { priority_score: 50 } }); }))
      .mockResolvedValueOnce({ data: { priority_score: 100 } });
    fireEvent.click(await scoringTab());
    await act(() => vi.advanceTimersByTimeAsync(900));
    fireEvent.click(screen.getByRole('button', { name: 'cost low' }));
    fireEvent.click(screen.getByRole('button', { name: 'cost high' }));
    await act(() => vi.advanceTimersByTimeAsync(900));
    expect(post).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenLastCalledWith('/portfolio/criteria/requests/req-1/score', {
      criteria_values: { 'c-value': 'value-high', 'c-cost': 'cost-high' },
    });
    expect(header().getByText('100')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'cost high' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('removes an override unticked while its activation is in flight', async () => {
    let finish!: () => void;
    post.mockResolvedValueOnce({ data: { priority_score: null } })
      .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ data: { priority_score: 50 } }); }))
      .mockResolvedValueOnce({ data: { priority_score: 50, priority_override: true } })
      .mockResolvedValueOnce({ data: { priority_score: null } });
    await scoringTab();
    const checkbox = screen.getByRole('checkbox');
    fireEvent.click(checkbox);
    await act(() => vi.advanceTimersByTimeAsync(900));
    fireEvent.click(checkbox);
    await act(async () => finish());
    await act(() => vi.advanceTimersByTimeAsync(900));
    expect(post).toHaveBeenLastCalledWith('/portfolio/criteria/requests/req-1/override', { enabled: false });
    expect(checkbox).not.toBeChecked();
  });

  it('shows a failure, keeps the draft and saves both choices on the next edit', async () => {
    post.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({ data: { priority_score: 100 } });
    fireEvent.click(await scoringTab());
    await act(() => vi.advanceTimersByTimeAsync(900));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'cost high' }));
    await act(() => vi.advanceTimersByTimeAsync(900));
    expect(post).toHaveBeenLastCalledWith('/portfolio/criteria/requests/req-1/score', {
      criteria_values: { 'c-value': 'value-high', 'c-cost': 'cost-high' },
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ignores a late reply on another record', async () => {
    let finish!: () => void;
    post.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ data: { priority_score: 87 } }); }));
    fireEvent.click(await scoringTab());
    await act(() => vi.advanceTimersByTimeAsync(900));
    vi.useRealTimers();
    fireEvent.click(screen.getByText('Next'));
    await screen.findByRole('heading', { name: 'Platform 2' });
    await act(async () => finish());
    expect(screen.getByRole('button', { name: 'value high' })).toHaveAttribute('aria-pressed', 'false');
    expect(header().queryByText('87')).toBeNull();
  });

  it('keeps converted requests read-only', async () => {
    request.status = 'converted';
    const button = await scoringTab();
    expect(button).toBeDisabled();
    fireEvent.click(button);
    await act(() => vi.advanceTimersByTimeAsync(900));
    expect(post).not.toHaveBeenCalled();
  });

  it('shows no priority in the header when no enabled criterion is answered', async () => {
    await renderPage();
    await waitForSettledHeader();
    expect(header().queryByText('50')).toBeNull();
  });

  it('shows no priority when the only answer belongs to a disabled criterion', async () => {
    request = { ...baseRequest, priority_score: 40, criteria_values: { 'c-old': 'v-b' } };
    await renderPage();
    await waitForSettledHeader();
    expect(header().queryByText('40')).toBeNull();
  });

  it('shows the score in the header once an enabled criterion is answered', async () => {
    request = { ...baseRequest, priority_score: 100, criteria_values: { 'c-value': 'v-high' } };
    await renderPage();
    await waitFor(() => expect(header().queryByText('100')).not.toBeNull());
  });

  it('shows the override value in the header when no criterion is answered', async () => {
    request = {
      ...baseRequest,
      priority_score: 50,
      priority_override: true,
      override_value: 72,
      criteria_values: {},
    };
    await renderPage();
    await waitFor(() => expect(header().queryByText('72')).not.toBeNull());
    await waitForSettledHeader();
    expect(header().queryByText('50')).toBeNull();
  });
});
