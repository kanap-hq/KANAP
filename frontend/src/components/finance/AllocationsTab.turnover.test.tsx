import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { I18nextProvider } from 'react-i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import { OPEX_FINANCE_CONFIG } from './config';
import { KanapDialogProvider } from '../design';
import { formatCount } from '../../i18n/formatters';

vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn() } }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ profile: { id: 'me' }, hasLevel: () => true }) }));

import api from '../../api';
import AllocationsTab from './AllocationsTab';

const mocked = api as unknown as { get: ReturnType<typeof vi.fn> };
const YEAR = 2026;

// The turnover split is computed in the reporting currency: the tab names each company's base
// currency next to its turnover, and names each company left out for lack of a rate.
function serve(warning: unknown) {
  mocked.get.mockImplementation(async (url: string) => {
    if (url === '/spend-items/item-1/versions') {
      return { data: [{ id: 'v-1', budget_year: YEAR, allocation_method: 'turnover', allocation_driver: 'turnover' }] };
    }
    if (url === '/spend-versions/v-1/allocations') {
      return { data: {
        items: [
          { company_id: 'paris', department_id: null, allocation_pct: 66.6667 },
          { company_id: 'ny', department_id: null, allocation_pct: 33.3333 },
        ],
        method: 'turnover', driver: 'turnover', base_signature: 'sig', totals: { planned: 1000 }, warning,
      } };
    }
    if (url === '/companies') {
      return { data: { items: [
        { id: 'paris', name: 'Paris', base_currency: 'EUR', turnover_year: 70 },
        { id: 'ny', name: 'New York', base_currency: 'usd', turnover_year: 35 },
      ] } };
    }
    if (url === '/departments') return { data: { items: [] } };
    if (url === '/allocation-rules/active') return { data: { mode: 'auto', method: 'headcount' } };
    throw new Error(`unexpected GET ${url}`);
  });
}

async function renderTab(language = 'en') {
  await i18n.changeLanguage(language);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>
          <KanapDialogProvider>
            <AllocationsTab id="item-1" year={YEAR} onYearChange={() => undefined} config={OPEX_FINANCE_CONFIG} />
          </KanapDialogProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

describe('AllocationsTab by turnover', () => {
  beforeEach(() => { mocked.get.mockReset(); });

  it("names each company's base currency next to its turnover", async () => {
    serve(null);
    await renderTab();
    expect(await screen.findByText('35 M USD')).toBeInTheDocument();
    expect(screen.getByText('70 M EUR')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says which company is left out when its turnover has no rate', async () => {
    serve({
      code: 'turnover_fx_missing',
      items: [{ companyId: 'ny', companyName: 'New York', currency: 'USD', year: YEAR }],
      reportingCurrency: 'EUR',
    });
    await renderTab();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'New York is left out of the allocation: no exchange rate from USD to EUR for 2026.',
    );
  });
});

// The quantity that drives the split is a number read on screen: it follows the language.
describe('AllocationsTab driver column', () => {
  beforeEach(() => { mocked.get.mockReset(); });

  function serveHeadcount() {
    mocked.get.mockImplementation(async (url: string) => {
      if (url === '/spend-items/item-1/versions') {
        return { data: [{ id: 'v-1', budget_year: YEAR, allocation_method: 'headcount', allocation_driver: 'headcount' }] };
      }
      if (url === '/spend-versions/v-1/allocations') {
        return { data: { items: [{ company_id: 'paris', department_id: null, allocation_pct: 100 }], method: 'headcount', driver: 'headcount', base_signature: 'sig', totals: { planned: 1000 } } };
      }
      if (url === '/companies') return { data: { items: [{ id: 'paris', name: 'Paris', base_currency: 'EUR', headcount_year: 1200, turnover_year: 1250.5 }] } };
      if (url === '/departments') return { data: { items: [] } };
      if (url === '/allocation-rules/active') return { data: { mode: 'auto', method: 'headcount' } };
      throw new Error(`unexpected GET ${url}`);
    });
  }

  it.each([['en', '1,200'], ['de', '1.200'], ['fr', formatCount(1200, 'fr')]])('groups the headcount in %s', async (language, expected) => {
    serveHeadcount();
    await renderTab(language);
    // Testing Library collapses the no-break spaces of the page: the expected text too.
    expect(await screen.findByText(expected.replace(/\s/g, ' '))).toBeInTheDocument();
    await i18n.changeLanguage('en');
  });
});
