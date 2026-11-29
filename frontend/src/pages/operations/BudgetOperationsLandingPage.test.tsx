import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

const translation = vi.hoisted(() => ({ t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } }));
vi.mock('react-i18next', () => ({ useTranslation: () => translation }));
const auth = vi.hoisted(() => ({
  limited: false,
  grants: {} as Record<string, string>,
  rank: { reader: 1, member: 3, admin: 4 } as Record<string, number>,
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level: string) => (auth.rank[auth.grants[resource]] ?? 0) >= auth.rank[level],
    dataAccess: auth.limited ? { available: true, mode: 'limited', nodes: [], modules: [] } : null,
  }),
}));

import BudgetOperationsLandingPage from './BudgetOperationsLandingPage';

function renderPage() {
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <MemoryRouter>
        <BudgetOperationsLandingPage />
      </MemoryRouter>
    </ThemeProvider>,
  );
}

const section = (name: string) => screen.getByRole('region', { name });
const hrefs = (region: HTMLElement) => within(region).getAllByRole('link').map((link) => link.getAttribute('href'));

const BUDGET_ADMIN = { budget: 'admin', budget_ops: 'admin' };
const BUDGET_MEMBER = { budget: 'member', budget_ops: 'reader', companies: 'reader', departments: 'member' };
const BUDGET_READER = { budget: 'reader', companies: 'reader', departments: 'reader' };

describe('BudgetOperationsLandingPage', () => {
  beforeEach(() => {
    auth.grants = {};
    auth.limited = false;
  });

  it('shows no tile to a budget administrator whose data access is limited: every operation is reserved', () => {
    auth.grants = BUDGET_ADMIN;
    auth.limited = true;
    renderPage();

    expect(screen.queryAllByRole('region')).toHaveLength(0);
  });

  it('shows every tile to a budget administrator: the settings under the page title, then the titled operations', () => {
    auth.grants = BUDGET_ADMIN;
    renderPage();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('operations.title');
    // The settings section has no visible title: only the operations are titled.
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'operations.sections.operations',
    ]);
    expect(hrefs(section('operations.sections.settings'))).toEqual([
      '/ops/operations/currency',
      '/ops/operations/columns',
      '/ops/operations/allocation-default',
      '/ops/operations/freeze',
    ]);
    expect(hrefs(section('operations.sections.operations'))).toEqual([
      '/ops/operations/copy-budget',
      '/ops/operations/column-reset',
      '/ops/operations/master-data-freeze',
      '/ops/operations/metrics-copy',
    ]);
    expect(screen.getByRole('link', { name: /operations\.cards\.currencyTitle/ })).toHaveAttribute('href', '/ops/operations/currency');
  });

  it('shows a budget member the three settings tiles it reads, and no operation', () => {
    auth.grants = BUDGET_MEMBER;
    renderPage();

    expect(hrefs(section('operations.sections.settings'))).toEqual([
      '/ops/operations/currency',
      '/ops/operations/columns',
      '/ops/operations/allocation-default',
      '/ops/operations/freeze',
    ]);
    expect(screen.queryByRole('region', { name: 'operations.sections.operations' })).not.toBeInTheDocument();
  });

  it('shows no tile to a budget reader, who reads the budget lines and not their settings', () => {
    auth.grants = BUDGET_READER;
    renderPage();

    expect(screen.queryAllByRole('region')).toHaveLength(0);
  });

  it('shows the item operations only to a budget lines administrator, and hides the empty settings section', () => {
    auth.grants = { budget: 'admin' };
    renderPage();

    expect(screen.queryByRole('region', { name: 'operations.sections.settings' })).not.toBeInTheDocument();
    expect(hrefs(section('operations.sections.operations'))).toEqual([
      '/ops/operations/copy-budget',
      '/ops/operations/column-reset',
    ]);
  });

  it('shows the master data tiles to a departments administrator with budget access', () => {
    auth.grants = { ...BUDGET_MEMBER, departments: 'admin' };
    renderPage();

    expect(hrefs(section('operations.sections.operations'))).toEqual([
      '/ops/operations/master-data-freeze',
      '/ops/operations/metrics-copy',
    ]);
  });

  it('shows no tile without any right', () => {
    renderPage();

    expect(screen.queryAllByRole('region')).toHaveLength(0);
  });
});
