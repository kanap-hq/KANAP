import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { flushAgGridTimers } from '../../test/agGridTimers';
import { stubOffsetParent } from '../../test/jsdomOffsetParent';

const grid = vi.hoisted(() => ({ props: null as null | Record<string, unknown>, real: false }));
const auth = vi.hoisted(() => ({ write: true }));
const i18n = vi.hoisted(() => ({
  t: (key: string) => key,
  i18n: { language: 'en', resolvedLanguage: 'en', getResourceBundle: () => ({}) },
}));

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => i18n,
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (_area: string, level: string) => level === 'reader' || auth.write,
    profile: { id: 'u-1' },
    user: null,
  }),
}));
vi.mock('../../api', () => ({ default: { get: vi.fn(async () => ({ data: { items: [] } })), post: vi.fn() } }));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'fromage' }) }));
vi.mock('../../config/ThemeContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../config/ThemeContext')>();
  return { ...actual, useThemeMode: () => ({ resolvedMode: 'light' }) };
});
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../components/ServerDataGrid', async () => {
  const React = await import('react');
  const actual = await vi.importActual<typeof import('../../components/ServerDataGrid')>('../../components/ServerDataGrid');
  return {
    default: (props: Record<string, unknown>) => {
      grid.props = props;
      if (!grid.real) return null;
      return React.createElement(actual.default as React.ComponentType<Record<string, unknown>>, props);
    },
  };
});
vi.mock('../../components/csv', () => ({ CsvExportDialogV2: () => null, CsvImportDialogV2: () => null }));
vi.mock('../../components/PageHeader', () => ({ default: () => null }));

import api from '../../api';
import ProjectsPage from './ProjectsPage';
import RequestsPage from './RequestsPage';

const get = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;

function renderPage(page: React.ReactElement) {
  grid.props = null;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter>{page}</MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

function expectEmptyLine(testId: string, sentenceKey: string, buttonKey: string) {
  const emptyState = grid.props?.emptyState as React.ReactElement;
  render(<ThemeProvider theme={createAppTheme('light')}>{emptyState}</ThemeProvider>);
  const empty = screen.getByTestId(testId);
  expect(empty.textContent).toContain(sentenceKey);
  expect(empty.querySelector('button')?.textContent).toBe(buttonKey);
}

describe('portfolio list empty states', () => {
  beforeEach(() => {
    auth.write = true;
  });

  it('says a project list is empty in one line, with the creation for someone who may create', () => {
    renderPage(<ProjectsPage />);
    expectEmptyLine('projects-empty', 'projects.empty', 'projects.actions.new');
  });

  it('says a request list is empty in one line, with the creation for someone who may create', () => {
    renderPage(<RequestsPage />);
    expectEmptyLine('requests-empty', 'requests.empty', 'requests.actions.new');
  });

  it('leaves the creation out of an empty project or request list for a reader', () => {
    auth.write = false;
    renderPage(<ProjectsPage />);
    const projects = grid.props?.emptyState as React.ReactElement;
    render(<ThemeProvider theme={createAppTheme('light')}>{projects}</ThemeProvider>);
    expect(screen.getByTestId('projects-empty').textContent).toBe('projects.empty');
    expect(screen.getByTestId('projects-empty').querySelector('button')).toBeNull();

    renderPage(<RequestsPage />);
    const requests = grid.props?.emptyState as React.ReactElement;
    render(<ThemeProvider theme={createAppTheme('light')}>{requests}</ThemeProvider>);
    expect(screen.getByTestId('requests-empty').textContent).toBe('requests.empty');
    expect(screen.getByTestId('requests-empty').querySelector('button')).toBeNull();
  });
});

describe('requests list with one converted request', () => {
  beforeEach(() => {
    grid.real = true;
    auth.write = true;
    get.mockReset();
    stubOffsetParent();
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => { stored.set(key, value); },
      removeItem: (key: string) => { stored.delete(key); },
    });
  });

  afterEach(async () => {
    grid.real = false;
    cleanup();
    await flushAgGridTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    get.mockReset();
    get.mockImplementation(async () => ({ data: { items: [] } }));
  });

  it('says the opening status filter hides it, and offers to clear the filters', async () => {
    get.mockImplementation(async (url: string, config?: { params?: Record<string, unknown> }) => {
      if (url === '/portfolio/criteria') return { data: [] };
      if (url === '/portfolio/requests') {
        const params = config?.params ?? {};
        if (typeof params.filters === 'string') return { data: { items: [], total: 0, page: 1, limit: 50 } };
        return {
          data: {
            items: [{ id: 'req-1', name: 'Already a project', status: 'converted', item_number: 4 }],
            total: 1,
            page: 1,
            limit: 1,
          },
        };
      }
      return { data: {} };
    });
    const view = renderPage(<RequestsPage />);
    expect(await screen.findByText('common:filters.noResultsFiltered')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'common:filters.clearAll' })).toBeInTheDocument();
    expect(screen.queryByTestId('requests-empty')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'requests.actions.new' })).not.toBeInTheDocument();
    const probe = get.mock.calls.find((call) => {
      if (call[0] !== '/portfolio/requests') return false;
      const params = (call[1] as { params?: Record<string, unknown> } | undefined)?.params;
      return !!params && params.filters == null && Number(params.limit) === 1;
    });
    expect(probe).toBeTruthy();
    expect((probe![1] as { params: Record<string, unknown> }).params).toMatchObject({ status: 'all', limit: 1 });
    view.unmount();
  }, 20_000);
});
