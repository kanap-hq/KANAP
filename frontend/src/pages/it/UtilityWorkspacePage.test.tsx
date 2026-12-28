import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import UtilityWorkspacePage from './UtilityWorkspacePage';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
const auth = vi.hoisted(() => ({ level: 'admin' }));
const recent = vi.hoisted(() => ({ addToRecent: vi.fn() }));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({ useRecentlyViewed: () => recent }));
const stableT = (key: string, options?: Record<string, unknown>) => (options?.count === undefined ? key : `${key}:${options.count}`);
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey,
  useTranslation: () => ({ t: stableT, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
const RANK: Record<string, number> = { reader: 1, member: 2, admin: 3 };
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (resource: string, level: string) => resource === 'infrastructure' && RANK[auth.level] >= RANK[level] }),
}));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features: { vulnerabilityFeed: true, cveNames: true } } }) }));
vi.mock('../../api', () => ({ default: http }));
// The shell's layout is covered by its own tests: here it lays its slots out plainly.
vi.mock('../portfolio/workspace/PortfolioDetailWorkspaceShell', () => ({
  default: (props: any) => (
    <div>
      <div data-testid="reference">{props.itemReference}</div>
      <div data-testid="history">{props.history ? `${props.history.table}:${props.history.recordId}` : ''}</div>
      <div data-testid="tabs">{props.tabs.length}</div>
      <h1>{props.title || props.titleFallback}</h1>
      <div data-testid="title-error">{props.titleError}</div>
      {props.canEditTitle && <button onClick={() => props.onTitleSave('7-Zip')}>give title</button>}
      <div>{props.actions}</div>
      <div data-testid="notices">{props.notices}</div>
      <aside>{props.properties}</aside>
      <main>{props.children}</main>
    </div>
  ),
}));

const CHROME = {
  id: 'uti-1', reference: 'UTI-29', name: 'Google Chrome', editor: 'Google', notes: null, cpe_products: ['a:google:chrome'], cve_names: [],
  vulnerability_alerts: false,
  versions: [{ id: 'v1', label: '131', cpe_version: null, build_prefixes: [], standard_support_end: null, extended_support_end: null, notes: null, servers: 2, applications: 0 }],
};
const server = (n: number) => ({ link_id: `l${n}`, kind: 'installed', asset_id: `a${n}`, asset_name: `srv-${n}`, asset_reference: `AST-${n}`, asset_status: 'active', environment: null, operating_system_label: null, version_id: 'v1', version_label: '131', notes: null });
const refused = (status: number, data: unknown) => Object.assign(new Error('refused'), { response: { status, data } });

/** The calls of the shared parts, answered as the API does; `/utilities/…` is per test. */
function serve(utility: (address: string) => unknown = () => CHROME) {
  http.get.mockImplementation(async (url: string) => {
    if (url === '/utilities/ids') return { data: { ids: ['UTI-29'], total: 1 } };
    if (url.startsWith('/utilities/')) return { data: utility(url.slice('/utilities/'.length)) };
    if (url.endsWith('/assets')) return { data: { items: [server(1), server(2)] } };
    if (url.endsWith('/vulnerabilities/summary')) {
      return { data: { technology: { id: 'uti-1', reference: 'UTI-29' }, technology_alerts: false, search: 'searched', cves: 0, versions: [] } };
    }
    if (url.endsWith('/catalog-suggestion')) return { data: { suggestion: null } };
    return { data: { items: [], suggestions: [], versions: [], moves: [] } };
  });
}

function Address() {
  const location = useLocation();
  return <div data-testid="address">{`${location.pathname}${location.search}`}</div>;
}

function renderPage(entry = '/it/utilities/UTI-29') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[entry]}>
            <Address />
            <Routes>
              <Route path="/it/utilities/:id" element={<UtilityWorkspacePage />} />
              <Route path="*" element={<div>another page</div>} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const address = () => screen.getByTestId('address').textContent;
const calledUrls = () => http.get.mock.calls.map(([url]) => String(url));

describe('UtilityWorkspacePage', () => {
  beforeEach(() => {
    Object.values(http).forEach((fn) => fn.mockReset());
    recent.addToRecent.mockReset();
    auth.level = 'admin';
    serve();
  });

  it('shows one page without tabs: versions, servers, vulnerabilities, notes, and its history', async () => {
    renderPage();
    expect(await screen.findByText('srv-1')).toBeInTheDocument();
    expect(screen.getByTestId('reference')).toHaveTextContent('UTI-29');
    expect(screen.getByTestId('tabs')).toHaveTextContent('1');
    expect(screen.getByTestId('history')).toHaveTextContent('technologies:uti-1');
    expect(screen.getAllByText('131').length).toBeGreaterThan(0);
    expect(await screen.findByText('pages.vulnerabilities.section.title')).toBeInTheDocument();
    expect(screen.getByLabelText('workspace.technology.fields.notes')).toBeInTheDocument();
    // What governs a technology is neither shown nor asked for.
    expect(screen.queryByText('workspace.technology.fields.family')).not.toBeInTheDocument();
    expect(calledUrls().filter((url) => /owners|relations|applications/.test(url))).toEqual([]);
    expect(recent.addToRecent).toHaveBeenCalledWith('utility', 'uti-1', 'Google Chrome', 'UTI-29');
  });

  it('brings its own versions into view from the vulnerabilities, on the utility page', async () => {
    renderPage('/it/utilities/UTI-29?sort=name:ASC');
    const link = await screen.findByRole('link', { name: 'pages.vulnerabilities.section.alerts.set' });
    expect(link).toHaveAttribute('href', '/it/utilities/UTI-29?sort=name:ASC#technology-versions');
  });

  it('follows a utility that became a technology or an application', async () => {
    http.get.mockImplementation(async (url: string) => {
      if (url === '/utilities/UTI-29') throw refused(404, { code: 'SOFTWARE_TYPE_CHANGED', moved_to: { kind: 'technology', reference: 'TEC-29' } });
      return { data: {} };
    });
    renderPage();
    await waitFor(() => expect(address()).toBe('/it/technologies/TEC-29'));
  });

  it('says a utility nobody has is not found', async () => {
    http.get.mockImplementation(async (url: string) => {
      if (url === '/utilities/UTI-404') throw refused(404, {});
      return { data: {} };
    });
    renderPage('/it/utilities/UTI-404');
    expect(await screen.findByText('utilities.notFound')).toBeInTheDocument();
  });

  it('turns an address by uuid into the reference, the list context kept', async () => {
    renderPage('/it/utilities/uti-1?sort=name:DESC');
    await waitFor(() => expect(address()).toBe('/it/utilities/UTI-29?sort=name:DESC'));
  });

  it('is written from its title and opens under its reference', async () => {
    serve(() => ({ ...CHROME, id: 'uti-2', reference: 'UTI-30', name: '7-Zip', editor: null, versions: [] }));
    http.post.mockResolvedValue({ data: { id: 'uti-2', reference: 'UTI-30', name: '7-Zip' } });
    renderPage('/it/utilities/new');
    expect(calledUrls()).not.toContain('/utilities/new');
    fireEvent.click(screen.getByText('give title'));
    await waitFor(() => expect(address()).toBe('/it/utilities/UTI-30'));
    expect(http.post).toHaveBeenCalledExactlyOnceWith('/utilities', { name: '7-Zip' });
  });

  it('keeps the new page and says why when the name is taken', async () => {
    http.post.mockRejectedValue(refused(409, { code: 'duplicate' }));
    renderPage('/it/utilities/new');
    fireEvent.click(screen.getByText('give title'));
    await waitFor(() => expect(screen.getByTestId('title-error')).toHaveTextContent('utilities.nameTaken'));
    expect(address()).toBe('/it/utilities/new');
  });

  it('saves the notes on the utility, not on the technologies', async () => {
    http.patch.mockResolvedValue({ data: { ...CHROME, notes: 'To remove' } });
    renderPage();
    const notes = await screen.findByLabelText('workspace.technology.fields.notes');
    fireEvent.change(notes, { target: { value: 'To remove' } });
    await act(async () => { fireEvent.blur(notes); });
    expect(http.patch).toHaveBeenCalledExactlyOnceWith('/utilities/uti-1', { notes: 'To remove' });
  });

  it('gives a reader neither the delete nor an editable field', async () => {
    auth.level = 'reader';
    renderPage();
    expect(await screen.findByText('srv-1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'common:buttons.delete' })).not.toBeInTheDocument();
    expect(screen.queryByText('give title')).not.toBeInTheDocument();
    expect(screen.getByLabelText('workspace.technology.fields.notes')).toBeDisabled();
    expect(screen.queryByText('workspace.technology.versions.add')).not.toBeInTheDocument();
  });

  it('says how many servers lose their link before the delete, then returns to the list', async () => {
    http.post.mockResolvedValue({ data: { refused: [], removes: [] } });
    http.delete.mockResolvedValue({ data: {} });
    renderPage();
    await screen.findByText('srv-1');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    expect(await screen.findByText('utilities.delete.fromServers:2')).toBeInTheDocument();
    const buttons = screen.getAllByRole('button', { name: 'common:buttons.delete' });
    await act(async () => { fireEvent.click(buttons[buttons.length - 1]); });
    await waitFor(() => expect(address()).toBe('/it/utilities'));
    expect(http.delete).toHaveBeenCalledExactlyOnceWith('/utilities/uti-1');
  });
});
