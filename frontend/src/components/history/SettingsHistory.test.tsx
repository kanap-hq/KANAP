import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import api from '../../api';
import RecordHistory from './RecordHistory';
import { settingsHistoryUrl } from './SettingsHistoryButton';
import type { SettingsHistoryItem } from './settingsHistoryText';
import { SETTINGS_PAGES } from '../../settings/pages';
import { auditTableFilterLabel, SETTINGS_TABLE_FILTER } from '../../lib/audit/auditLogLabels';

vi.mock('../../api', () => ({ default: { get: vi.fn() } }));

const mocked = vi.mocked(api);

/** jsdom here has no localStorage: the language and session modules read it through a guard. */
function stubStorage() {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => values.clear(),
    key: (index: number) => Array.from(values.keys())[index] ?? null,
    get length() { return values.size; },
  };
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
}

function entry(overrides: Partial<SettingsHistoryItem>): SettingsHistoryItem {
  return {
    id: 'entry', at: '2026-11-30T10:00:00.000Z', action: 'update', actor: { kind: 'user', name: 'Ava Reader' },
    table: 'tenants', before: null, after: null, ...overrides,
  };
}

function renderHistory(pageId: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <RecordHistory settingsPage={pageId} url={settingsHistoryUrl(pageId)} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('settings page history', () => {
  beforeEach(async () => {
    stubStorage();
    mocked.get.mockReset();
    await i18n.changeLanguage('en');
  });

  it('reads an organisation page under the settings route and a page of the installation or the platform under the installation route', () => {
    expect(settingsHistoryUrl('org.branding')).toBe('/settings/pages/org.branding/history');
    expect(settingsHistoryUrl('budget.currency')).toBe('/settings/pages/budget.currency/history');
    expect(settingsHistoryUrl('ops.email')).toBe('/admin/installation/pages/ops.email/history');
    expect(settingsHistoryUrl('platform.coa-templates')).toBe('/admin/installation/pages/platform.coa-templates/history');
    // Every id the buttons name is a page of the registry.
    for (const id of ['budget.currency', 'budget.columns', 'budget.allocation-default', 'budget.freeze', 'budget.master-data-freeze',
      'contracts.decision-window', 'it.settings-lists', 'it.settings-netbox', 'knowledge.types', 'org.billing', 'org.auth', 'org.branding',
      'org.ai-models', 'org.ai', 'org.integrations', 'ops.email', 'ops.security', 'ops.feeds', 'ops.scheduled-tasks', 'platform.coa-templates', 'platform.standard-accounts',
      'platform.platform-ai', 'portfolio.settings-criteria', 'portfolio.settings-teams', 'agents.shared-context', 'knowledge.library']) {
      expect(SETTINGS_PAGES.some((page) => page.id === id), id).toBe(true);
    }
  });

  it('reads the changes of the page in words, with their author', async () => {
    mocked.get.mockResolvedValue({
      data: {
        items: [
          entry({ id: 'currency', before: { reportingCurrency: 'EUR' }, after: { reportingCurrency: 'USD' } }),
          entry({ id: 'system', actor: { kind: 'system', name: null }, before: { defaultSpendCurrency: 'EUR' }, after: { defaultSpendCurrency: 'CHF' } }),
        ],
        nextCursor: null,
      },
    });
    renderHistory('budget.currency');
    expect(await screen.findByText('Ava Reader')).toBeInTheDocument();
    expect(mocked.get).toHaveBeenCalledWith('/settings/pages/budget.currency/history', { params: { limit: expect.any(Number) } });
    const text = document.body.textContent ?? '';
    expect(text).toContain('EUR');
    expect(text).toContain('USD');
    expect(text).toContain('CHF');
    expect(text).not.toContain('reportingCurrency');
  });

  it('names the row of the list an update changed, without an arrow, before its changes', async () => {
    mocked.get.mockResolvedValue({
      data: {
        items: [entry({
          id: 'archived', table: 'ai_shared_context_profiles', names: ['name'],
          before: { name: 'Factory context', description: 'Brest', status: 'active' },
          after: { name: 'Factory context', description: 'Brest', status: 'archived' },
        })],
        nextCursor: null,
      },
    });
    renderHistory('agents.shared-context');
    const name = await screen.findByText('Factory context');
    const nameLine = name.parentElement as HTMLElement;
    expect(nameLine.textContent).not.toContain('→');
    const statusLine = nameLine.nextElementSibling as HTMLElement;
    expect(statusLine.textContent).toContain('→');
    expect(document.body.textContent).not.toContain('Brest');
  });

  it('reads a contract type\'s daily rate changed as its type, then the rate before and after', async () => {
    const type = '0b6f3c1e-1a2b-4c3d-8e9f-0123456789ab';
    mocked.get.mockResolvedValue({
      data: {
        items: [entry({
          id: 'rate', table: 'portfolio_cost_rates', names: ['employment_type_id'],
          before: { employment_type_id: type, daily_rate: 500 },
          after: { employment_type_id: type, daily_rate: 550 },
          records: { [type]: { ref: null, name: 'Internal' } },
        })],
        nextCursor: null,
      },
    });
    renderHistory('portfolio.settings-contract-types');
    const nameLine = (await screen.findByText('Internal')).parentElement as HTMLElement;
    expect(nameLine.textContent).not.toContain('→');
    const rateLine = nameLine.nextElementSibling as HTMLElement;
    expect(rateLine.textContent).toMatch(/500\s*→\s*550/);
  });

  it('names the settings value of the audit log table filter', () => {
    const t = i18n.getFixedT('en', 'admin');
    expect(auditTableFilterLabel(SETTINGS_TABLE_FILTER, t)).toBe('Settings');
  });
});
