import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import RequestWorkspacePage from './RequestWorkspacePage';

const get = vi.hoisted(() => vi.fn());
const patch = vi.hoisted(() => vi.fn());
const navParams = vi.hoisted(() => [] as Array<{ extraParams?: Record<string, string | undefined> }>);

const stableT = (key: string) => key;
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: stableT, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: () => true, profile: { id: 'u-1' } }),
}));
vi.mock('../../api', () => ({ default: { get, post: vi.fn(), patch, delete: vi.fn() } }));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../hooks/useRequestNav', () => ({
  useRequestNav: (params: unknown) => {
    navParams.push(params as { extraParams?: Record<string, string | undefined> });
    return { total: 0, index: 0, hasPrev: false, hasNext: false, prevId: null, nextId: null };
  },
}));
vi.mock('../../hooks/useClassificationDefaults', () => ({
  useClassificationDefaults: () => ({ data: null, isLoading: false }),
}));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({ useRecentlyViewed: () => ({ addToRecent: () => undefined }) }));
vi.mock('./workspace/portfolioRelations', () => ({
  portfolioLinksKey: (entity: string, id: string) => ['portfolio-links', entity, id],
  usePortfolioRelationsBadge: () => 0,
}));
// The shell's layout is covered by its own tests: here it lays its slots out plainly.
vi.mock('./workspace/PortfolioDetailWorkspaceShell', () => ({
  default: (props: any) => (
    <div>
      <button onClick={() => props.onTitleSave('Updated')}>rename</button>
      <h1 data-save={props.saveStatus}>{props.title || props.titleFallback}</h1>
      <div data-testid="workspace-notices">{props.notices}</div>
      {props.actions}
      <div role="tablist">
        {props.tabs.map((tab: any) => (
          <button key={tab.key} role="tab" disabled={tab.disabled} onClick={() => props.onTabChange(tab.key)}>{tab.label}</button>
        ))}
      </div>
      <main>{props.children}</main>
    </div>
  ),
}));
vi.mock('./workspace/request/RequestPropertyPanel', () => ({ default: () => null }));
vi.mock('./workspace/request/RequestSummaryTab', () => ({ default: () => <div data-testid="request-summary" /> }));
vi.mock('./workspace/request/RequestActivityTab', () => ({ default: () => <div data-testid="request-activity" /> }));
vi.mock('../../components/workspace/SendLinkButton', () => ({ default: () => null }));
vi.mock('../../components/workspace/MetadataUserPicker', () => ({
  default: () => null,
  formatMetadataUserName: () => '',
}));
vi.mock('../../components/history/RecordHistoryTab', () => ({
  default: (props: { table: string; recordId: string }) => <div data-testid="record-history">{`${props.table}:${props.recordId}`}</div>,
}));

const REQUEST = { id: 'req-1', item_number: 4, name: 'Data platform', status: 'pending_review', activities: [] };

function Location() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function BackButton() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>step back</button>;
}

function renderPage(entry: string | string[]) {
  const entries = Array.isArray(entry) ? entry : [entry];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
            <Location />
            <BackButton />
            <Routes>
              <Route path="/start" element={<div data-testid="start" />} />
              <Route path="/portfolio/requests/:id/:tab" element={<RequestWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const location = () => screen.getByTestId('location').textContent;

describe('RequestWorkspacePage history', () => {
  beforeEach(() => {
    get.mockReset();
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/requests/req-1' || url === '/portfolio/requests/REQ-4') return { data: REQUEST };
      if (url === '/portfolio/classification/all') return { data: { sources: [], categories: [], streams: [] } };
      return { data: {} };
    });
  });

  it('does not confirm a refused title change', async () => {
    let fail!: (e: Error) => void;
    patch.mockReturnValueOnce(new Promise((_resolve, reject) => { fail = reject; }));
    renderPage('/portfolio/requests/REQ-4/history');
    await screen.findByRole('link', { name: 'planning.board.request.add' });
    fireEvent.click(screen.getByText('rename'));
    expect(document.querySelector('h1')).toHaveAttribute('data-save', 'saving');
    fail(new Error('Refused'));
    await waitFor(() => expect(document.querySelector('h1')).toHaveAttribute('data-save', 'idle'));
  });

  it('opens the simulation by request reference only while the request is eligible', async () => {
    const { unmount } = renderPage('/portfolio/requests/REQ-4/history');
    const link = await screen.findByRole('link', { name: 'planning.board.request.add' });
    expect(link).toHaveAttribute('href', '/portfolio/planning?view=board&request=REQ-4');
    unmount();
    get.mockImplementation(async (url: string) => ({ data: url.endsWith('REQ-4') ? { ...REQUEST, status: 'converted' } : {} }));
    renderPage('/portfolio/requests/REQ-4/history');
    await screen.findByTestId('record-history');
    expect(screen.queryByRole('link', { name: 'planning.board.request.add' })).toBeNull();
  });

  it('puts the History tab last and renders the request history on it', async () => {
    renderPage('/portfolio/requests/req-1/history');
    expect(await screen.findByTestId('record-history')).toHaveTextContent('portfolio_requests:req-1');
    const tabs = screen.getAllByRole('tab');
    expect(tabs[tabs.length - 1]).toHaveTextContent('portfolio:labels.history');
    expect((tabs[tabs.length - 1] as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByTestId('request-summary')).toBeNull();
  });

  it('disables the History tab while the request is created, and shows no history', async () => {
    renderPage('/portfolio/requests/new/summary');
    expect(await screen.findByTestId('request-summary')).toBeInTheDocument();
    const history = screen.getByRole('tab', { name: 'portfolio:labels.history' }) as HTMLButtonElement;
    expect(history.disabled).toBe(true);
    expect(screen.queryByTestId('record-history')).toBeNull();
  });

  it('asks the neighbours of every status when opened from the list, as its status filter decides', async () => {
    navParams.length = 0;
    renderPage('/portfolio/requests/req-1/history?requestScope=all&sort=name%3AASC');
    await screen.findByTestId('record-history');
    expect(navParams[navParams.length - 1].extraParams).toEqual({ status: 'all' });
  });

  it('keeps the server default for the neighbours when opened from elsewhere', async () => {
    navParams.length = 0;
    renderPage('/portfolio/requests/req-1/history');
    await screen.findByTestId('record-history');
    expect(navParams[navParams.length - 1].extraParams).toBeUndefined();
  });
});

// A request's address names it by its reference (`REQ-4`): an address by uuid moves to it through
// the router, and stays there through a tab change and a step back.
describe('RequestWorkspacePage, request that does not exist', () => {
  it('says so and leads back to the list, without an empty record', async () => {
    get.mockReset();
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/requests/REQ-99') throw { response: { status: 404 } };
      return { data: {} };
    });
    renderPage('/portfolio/requests/REQ-99/summary');
    expect(await screen.findByText('portfolio:workspace.request.messages.notFound')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'portfolio:requests.backToList' })).toHaveAttribute('href', '/portfolio/requests');
    expect(screen.queryByRole('tablist')).toBeNull();
  });
});

describe('RequestWorkspacePage address', () => {
  beforeEach(() => {
    get.mockReset();
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/requests/req-1' || url === '/portfolio/requests/REQ-4') return { data: REQUEST };
      if (url === '/portfolio/classification/all') return { data: { sources: [], categories: [], streams: [] } };
      return { data: {} };
    });
  });

  it('moves an address by uuid to the reference, keeping its tab and its query', async () => {
    renderPage(['/start', '/portfolio/requests/req-1/summary?requestScope=all']);
    await waitFor(() => expect(location()).toBe('/portfolio/requests/REQ-4/summary?requestScope=all'));
    expect(screen.getByTestId('request-summary')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'portfolio:labels.history' }));
    await waitFor(() => expect(location()).toBe('/portfolio/requests/REQ-4/history?requestScope=all'));
    expect(await screen.findByTestId('record-history')).toHaveTextContent('portfolio_requests:req-1');
    fireEvent.click(screen.getByRole('button', { name: 'step back' }));
    await waitFor(() => expect(location()).toBe('/portfolio/requests/REQ-4/summary?requestScope=all'));
    // The step back reaches the page before the request, never its uuid address.
    fireEvent.click(screen.getByRole('button', { name: 'step back' }));
    await waitFor(() => expect(location()).toBe('/start'));
  });

  it('leaves an address by reference as it is', async () => {
    renderPage('/portfolio/requests/REQ-4/summary');
    expect(await screen.findByTestId('request-summary')).toBeInTheDocument();
    expect(location()).toBe('/portfolio/requests/REQ-4/summary');
  });
});
