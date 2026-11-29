import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useSearchParams } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

// Texts come from the real English strings; `t` is created once so effects do not loop.
vi.mock('react-i18next', async () => {
  const i18next = (await import('i18next')).default;
  const enOps = (await import('../../locales/en/ops.json')).default;
  const enCommon = (await import('../../locales/en/common.json')).default;
  const real = i18next.createInstance();
  await real.init({
    lng: 'en',
    resources: { en: { ops: enOps, common: enCommon } },
    ns: ['ops', 'common'], defaultNS: 'ops',
    interpolation: { escapeValue: false },
  });
  // One stable translation per first namespace: the shared dialog reads `common` keys without a prefix.
  const byNamespace = new Map<string, { t: (key: string, options?: unknown) => string; i18n: object }>();
  const useTranslation = (ns?: string | string[]) => {
    const first = (Array.isArray(ns) ? ns[0] : ns) ?? 'ops';
    let translation = byNamespace.get(first);
    if (!translation) {
      const fixed = real.getFixedT('en', first);
      translation = {
        t: (key: string, options?: unknown) => fixed(key, options as Record<string, unknown>),
        i18n: {
          get language() { return i18nState.language; },
          get resolvedLanguage() { return i18nState.language; },
        },
      };
      byNamespace.set(first, translation);
    }
    return translation;
  };
  return { useTranslation, initReactI18next: { type: '3rdParty', init: () => undefined } };
});
vi.mock('../../api', () => ({ default: { get: vi.fn(), patch: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
const auth = vi.hoisted(() => ({ budgetAdmin: true }));
const i18nState = vi.hoisted(() => ({ language: 'en' }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level: string) => resource === 'budget_ops' && (level === 'reader' || auth.budgetAdmin),
  }),
}));

import api from '../../api';
import { KanapDialogProvider } from '../../components/design';
import { RATE_SYNC_FOLLOW_UP_MS } from '../../hooks/useCurrencyRates';
import CurrencySettingsPage from './CurrencySettingsPage';

type Mock = ReturnType<typeof vi.fn>;
const mocked = api as unknown as { get: Mock; patch: Mock; post: Mock; put: Mock; delete: Mock };

/** A restricted list: the server keeps the reporting and default currencies in it. */
const SETTINGS = {
  reportingCurrency: 'CHF',
  defaultSpendCurrency: 'EUR',
  allowedCurrencies: ['CHF', 'EUR', 'USD', 'GBP'],
};

/** 2025 in CHF: EUR entered by hand, USD estimated from the previous year, NOK missing. */
const RATES_2025 = {
  fiscalYear: 2025,
  baseCurrency: 'CHF',
  rates: { CHF: 1, EUR: 0.93, USD: 0.88 },
  rateSources: { CHF: 'identity', EUR: 'manual', USD: 'estimate' },
  capturedAt: '2026-10-19T10:00:00.000Z',
  source: 'world-bank',
};
const NOK_2025 = { currency: 'NOK', year: 2025 };

let settings: typeof SETTINGS | (Omit<typeof SETTINGS, 'allowedCurrencies'> & { allowedCurrencies: string[] | null }) = SETTINGS;
let matrix: { currencies: string[]; rates: unknown[] } = { currencies: [], rates: [] };
let missing: unknown[] = [];
let impact: unknown = { manualRates: [], frozenVersions: [], allowedAdded: false };

function SearchProbe() {
  const [params] = useSearchParams();
  return <div data-testid="search">{params.toString()}</div>;
}

function renderPage(initialEntry = '/ops/operations/currency') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <CurrencySettingsPage />
            <SearchProbe />
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const field = (name: string) => screen.getByRole('combobox', { name }) as HTMLInputElement;
const reportingField = () => field('Reporting currency');
const LOCKED_NOTE = 'Reporting or default currency: always allowed';
/** The allowed currencies field, found while its list is open too (the list hides the page). */
const allowedField = () => screen.getByRole('combobox', { name: 'Allowed currencies', hidden: true });
/** What the closed allowed currencies field reads. */
const allowedText = () => allowedField().textContent;
/** Opens the allowed currencies list. */
function openAllowed() {
  fireEvent.mouseDown(allowedField());
  return screen.getByRole('listbox');
}
const allowedRow = (code: string) => within(screen.getByRole('listbox')).getByRole('option', { name: new RegExp(`^${code} · `) });
const allCurrenciesRow = () => within(screen.getByRole('listbox')).getByRole('option', { name: 'All currencies' });
const listedRows = () => within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent?.slice(0, 3));
/** Closes the allowed currencies list, back to the page once the list has gone. */
async function closeAllowed() {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search' }), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
}
const refreshButton = () => screen.getByRole('button', { name: 'Refresh rates' });
const saved = (value: Partial<Omit<typeof SETTINGS, 'allowedCurrencies'>> & { allowedCurrencies?: string[] | null; refreshYears?: number[] }) => ({
  data: { ...settings, refreshYears: [], ...value },
});

/** Waits until the stored settings are on screen. */
async function waitForSettings() {
  await waitFor(() => expect(reportingField().value).toMatch(/^CHF · /));
}

/** Types a code in a currency field and picks it in the list. */
async function pick(user: ReturnType<typeof userEvent.setup>, name: string, code: string) {
  const input = field(name);
  await user.click(input);
  await user.clear(input);
  await user.type(input, code);
  await user.click(await screen.findByRole('option', { name: new RegExp(`^${code} · `) }));
}

describe('CurrencySettingsPage', () => {
  beforeEach(() => {
    auth.budgetAdmin = true;
    i18nState.language = 'en';
    settings = SETTINGS;
    matrix = { currencies: [], rates: [] };
    missing = [];
    impact = { manualRates: [], frozenVersions: [], allowedAdded: false };
    for (const fn of Object.values(mocked)) fn.mockReset();
    mocked.get.mockImplementation(async (url: string) => {
      if (url === '/currency/settings') return { data: settings };
      if (url === '/currency/rates') return { data: matrix };
      if (url === '/currency/rates/missing') return { data: { items: missing } };
      if (url === '/currency/reporting-change-impact') return { data: impact };
      throw new Error(`unexpected GET ${url}`);
    });
  });

  it('lets a budget administrator change the currencies, with no save button', async () => {
    renderPage();
    await waitForSettings();

    expect(screen.getByRole('heading', { level: 1, name: 'Currencies' })).toBeInTheDocument();
    expect(screen.queryByText('You need the “Admin” right on “Budget settings and operations” to use this page.')).not.toBeInTheDocument();
    const fields = screen.getAllByRole('combobox');
    expect(fields).toHaveLength(3);
    for (const control of fields) {
      expect(control).not.toHaveAttribute('readonly');
      expect(control).not.toHaveAttribute('aria-readonly', 'true');
    }
    expect(field('Default currency').value).toMatch(/^EUR · /);
    expect(screen.queryByRole('combobox', { name: /OPEX|CAPEX/ })).not.toBeInTheDocument();
    // The allowed currencies read as their codes on one line, with no chip.
    expect(allowedText()).toBe('CHF, EUR, USD, GBP');
    expect(document.querySelector('.MuiChip-root')).toBeNull();
    // The reporting and default currencies share one row, the allowed list under it.
    let row = reportingField().parentElement as HTMLElement;
    while (!row.contains(field('Default currency'))) row = row.parentElement as HTMLElement;
    expect(window.getComputedStyle(row).display).toBe('grid');
    expect(row.contains(field('Allowed currencies'))).toBe(false);
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Operations' })).toBeInTheDocument();
    expect(refreshButton()).toBeEnabled();
    expect(await screen.findByText('No FX rate snapshots captured yet. Run "Refresh rates" to create one.')).toBeInTheDocument();
  });

  it('sends the one field chosen, and fetches nothing when the answer names no year', async () => {
    const user = userEvent.setup();
    mocked.patch.mockResolvedValue(saved({ defaultSpendCurrency: 'GBP' }));
    renderPage();
    await waitForSettings();

    await pick(user, 'Default currency', 'GBP');
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(1));
    expect(mocked.patch).toHaveBeenCalledWith('/currency/settings', { defaultSpendCurrency: 'GBP' });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(field('Default currency').value).toMatch(/^GBP · /);
    expect(mocked.get.mock.calls.some(([url]) => url === '/currency/reporting-change-impact')).toBe(false);
    expect(mocked.post).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows what the server stored: a new default joins the restricted list, and its rates are fetched', async () => {
    const user = userEvent.setup();
    mocked.patch.mockResolvedValue(saved({ defaultSpendCurrency: 'SEK', allowedCurrencies: ['CHF', 'EUR', 'USD', 'GBP', 'SEK'], refreshYears: [2026] }));
    mocked.post.mockResolvedValue({ data: { ok: true, completed: true, years: [2026], fetched: 1, stillMissing: [] } });
    renderPage();
    await waitForSettings();

    await pick(user, 'Default currency', 'SEK');
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/currency/settings', { defaultSpendCurrency: 'SEK' }));
    await waitFor(() => expect(allowedText()).toBe('CHF, EUR, USD, GBP, SEK'));
    // The default moved to SEK: EUR may be unticked now, SEK may not.
    openAllowed();
    expect(allowedRow('SEK')).toHaveAttribute('aria-disabled', 'true');
    expect(allowedRow('SEK')).toHaveTextContent(LOCKED_NOTE);
    expect(allowedRow('EUR')).not.toHaveAttribute('aria-disabled', 'true');
    expect(allowedRow('EUR')).not.toHaveTextContent(LOCKED_NOTE);
    await closeAllowed();
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/currency/rates/refresh', { years: [2026] }));
    expect(await screen.findByText('1 rate fetched. Every currency in use has a rate.')).toBeInTheDocument();
  });

  it('shows the stored value again, with the refusal under the field, when the server refuses a save', async () => {
    const user = userEvent.setup();
    mocked.patch.mockRejectedValue({ response: { status: 400, data: { code: 'currency_invalid', message: 'Unknown currency' } } });
    renderPage();
    await waitForSettings();

    await pick(user, 'Default currency', 'GBP');
    await waitFor(() => expect(field('Default currency')).toHaveAttribute('aria-invalid', 'true'));
    expect(field('Default currency').value).toMatch(/^EUR · /);
    expect(await screen.findByText('Not saved')).toBeInTheDocument();
  });

  it('says Not saved while a refusal shows under its field, and no longer once the field is chosen again', async () => {
    const user = userEvent.setup();
    mocked.patch.mockRejectedValueOnce({ response: { status: 400, data: { code: 'currency_invalid', message: 'Unknown currency' } } });
    mocked.patch.mockResolvedValue(saved({ defaultSpendCurrency: 'USD' }));
    renderPage();
    await waitForSettings();
    await pick(user, 'Default currency', 'GBP');
    expect(await screen.findByText('Not saved')).toBeInTheDocument();
    await pick(user, 'Default currency', 'USD');
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.queryByText('Not saved')).not.toBeInTheDocument();
    expect(field('Default currency')).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('keeps the reporting and default currencies ticked in a restricted list, and saves each currency ticked or unticked', async () => {
    const user = userEvent.setup();
    mocked.patch.mockImplementation(async (_url: string, body: { allowedCurrencies: string[] }) => saved({ allowedCurrencies: body.allowedCurrencies }));
    renderPage();
    await waitForSettings();

    // The reporting and the default currency are ticked and inactive, with their reason.
    openAllowed();
    for (const code of ['CHF', 'EUR']) {
      expect(allowedRow(code), code).toHaveAttribute('aria-disabled', 'true');
      expect(allowedRow(code), code).toHaveAttribute('aria-selected', 'true');
      expect(allowedRow(code), code).toHaveTextContent(LOCKED_NOTE);
    }
    fireEvent.click(allowedRow('CHF'));
    expect(mocked.patch).not.toHaveBeenCalled();

    // Each tick saves the list once; the list stays open.
    await user.click(allowedRow('GBP'));
    await waitFor(() => expect(mocked.patch).toHaveBeenLastCalledWith('/currency/settings', { allowedCurrencies: ['CHF', 'EUR', 'USD'] }));
    await waitFor(() => expect(allowedText()).toBe('CHF, EUR, USD'));
    await user.click(allowedRow('USD'));
    await waitFor(() => expect(mocked.patch).toHaveBeenLastCalledWith('/currency/settings', { allowedCurrencies: ['CHF', 'EUR'] }));
    await waitFor(() => expect(allowedText()).toBe('CHF, EUR'));

    // Backspace in an empty search takes nothing.
    const search = screen.getByRole('combobox', { name: 'Search' });
    await user.click(search);
    await user.keyboard('{Backspace}');
    expect(allowedText()).toBe('CHF, EUR');
    expect(mocked.patch).toHaveBeenCalledTimes(2);

    await user.type(search, 'SEK');
    await user.click(allowedRow('SEK'));
    await waitFor(() => expect(mocked.patch).toHaveBeenLastCalledWith('/currency/settings', { allowedCurrencies: ['CHF', 'EUR', 'SEK'] }));
    expect(mocked.patch).toHaveBeenCalledTimes(3);
    await closeAllowed();
    expect(allowedText()).toBe('CHF, EUR, SEK');
  });

  it('allows every currency again with the All currencies row', async () => {
    const user = userEvent.setup();
    mocked.patch.mockResolvedValue(saved({ allowedCurrencies: null }));
    renderPage();
    await waitForSettings();

    openAllowed();
    // A mode, above the chosen currencies.
    expect(listedRows().slice(0, 5)).toEqual(['All', 'CHF', 'EUR', 'USD', 'GBP']);
    expect(allCurrenciesRow()).toHaveAttribute('aria-selected', 'false');
    expect(allCurrenciesRow()).not.toHaveAttribute('aria-disabled', 'true');
    await user.click(allCurrenciesRow());
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/currency/settings', { allowedCurrencies: [] }));
    await waitFor(() => expect(allCurrenciesRow()).toHaveAttribute('aria-selected', 'true'));
    // Every currency allowed: nothing is locked any more.
    expect(allowedRow('CHF')).not.toHaveAttribute('aria-disabled', 'true');
    await closeAllowed();
    expect(allowedText()).toBe('All currencies');
    expect(mocked.patch).toHaveBeenCalledTimes(1);
    expect(mocked.post).not.toHaveBeenCalled();
  });

  it('says every currency is allowed when no list is set, and restricts it with a first tick', async () => {
    const user = userEvent.setup();
    settings = { ...SETTINGS, allowedCurrencies: null };
    mocked.patch.mockResolvedValue(saved({ allowedCurrencies: ['CHF', 'EUR', 'SEK'] }));
    renderPage();
    await waitForSettings();

    expect(allowedText()).toBe('All currencies');
    openAllowed();
    expect(listedRows()[0]).toBe('All');
    expect(allCurrenciesRow()).toHaveAttribute('aria-selected', 'true');
    expect(allCurrenciesRow()).toHaveAttribute('aria-disabled', 'true');
    // A search keeps the row when it names it, and leaves it out otherwise.
    const search = screen.getByRole('combobox', { name: 'Search' });
    await user.type(search, 'all');
    expect(listedRows()[0]).toBe('All');
    await user.clear(search);
    await user.type(search, 'SEK');
    expect(within(screen.getByRole('listbox')).queryByRole('option', { name: 'All currencies' })).toBeNull();
    await user.click(allowedRow('SEK'));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/currency/settings', { allowedCurrencies: ['SEK'] }));
    await closeAllowed();
    await waitFor(() => expect(allowedText()).toBe('CHF, EUR, SEK'));
  });

  it('fetches the rates once, when the list closes, for currencies saved one after the other', async () => {
    const user = userEvent.setup();
    const years: Record<string, number[]> = { SEK: [2026], NOK: [2025, 2026], DKK: [2024] };
    mocked.patch.mockImplementation(async (_url: string, body: { allowedCurrencies: string[] }) => {
      const added = body.allowedCurrencies[body.allowedCurrencies.length - 1];
      return saved({ allowedCurrencies: body.allowedCurrencies, refreshYears: years[added] ?? [] });
    });
    mocked.post.mockResolvedValue({ data: { ok: true, completed: true, years: [2024, 2025, 2026], fetched: 3, stillMissing: [] } });
    renderPage();
    await waitForSettings();

    openAllowed();
    const search = screen.getByRole('combobox', { name: 'Search' });
    let saves = 0;
    for (const code of ['SEK', 'NOK', 'DKK']) {
      await user.clear(search);
      await user.type(search, code);
      await user.click(allowedRow(code));
      // Each save ends before the next tick, as by hand.
      saves += 1;
      await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(saves));
      await waitFor(() => expect(screen.getByText('Saved')).toBeInTheDocument());
    }
    expect(mocked.post).not.toHaveBeenCalled();
    await closeAllowed();
    await waitFor(() => expect(mocked.post).toHaveBeenCalledTimes(1));
    expect(mocked.post).toHaveBeenCalledWith('/currency/rates/refresh', { years: [2024, 2025, 2026] });
    expect(await screen.findByText('3 rates fetched. Every currency in use has a rate.')).toBeInTheDocument();
    expect(mocked.post).toHaveBeenCalledTimes(1);
  });

  it('fetches the rates once after the save still on its way when the list closes', async () => {
    const user = userEvent.setup();
    let answer: (value: unknown) => void = () => undefined;
    mocked.patch.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    mocked.post.mockResolvedValue({ data: { ok: true, completed: true, years: [2026], fetched: 1, stillMissing: [] } });
    renderPage();
    await waitForSettings();

    openAllowed();
    await user.type(screen.getByRole('combobox', { name: 'Search' }), 'SEK');
    await user.click(allowedRow('SEK'));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(1));
    await closeAllowed();
    expect(mocked.post).not.toHaveBeenCalled();
    answer(saved({ allowedCurrencies: ['CHF', 'EUR', 'USD', 'GBP', 'SEK'], refreshYears: [2026] }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/currency/rates/refresh', { years: [2026] }));
    expect(mocked.post).toHaveBeenCalledTimes(1);
  });

  it('fetches the rates at once for a new default currency', async () => {
    const user = userEvent.setup();
    mocked.patch.mockResolvedValue(saved({ defaultSpendCurrency: 'SEK', allowedCurrencies: ['CHF', 'EUR', 'USD', 'GBP', 'SEK'], refreshYears: [2026] }));
    mocked.post.mockResolvedValue({ data: { ok: true, completed: true, years: [2026], fetched: 1, stillMissing: [] } });
    renderPage();
    await waitForSettings();

    await pick(user, 'Default currency', 'SEK');
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/currency/rates/refresh', { years: [2026] }));
    expect(mocked.post).toHaveBeenCalledTimes(1);
  });

  it('fetches the rates once for one new currency', async () => {
    const user = userEvent.setup();
    mocked.patch.mockResolvedValue(saved({ allowedCurrencies: ['CHF', 'EUR', 'USD', 'GBP', 'SEK'], refreshYears: [2026] }));
    mocked.post.mockResolvedValue({ data: { ok: true, completed: true, years: [2026], fetched: 1, stillMissing: [] } });
    renderPage();
    await waitForSettings();

    openAllowed();
    await user.type(screen.getByRole('combobox', { name: 'Search' }), 'SEK');
    await user.click(allowedRow('SEK'));
    await waitFor(() => expect(screen.getByText('Saved')).toBeInTheDocument());
    await closeAllowed();
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/currency/rates/refresh', { years: [2026] }));
    expect(mocked.post).toHaveBeenCalledTimes(1);
  });

  it('fetches nothing for a refused save', async () => {
    const user = userEvent.setup();
    mocked.patch.mockRejectedValue({ response: { status: 400, data: { code: 'currency_invalid', message: 'Unknown currency' } } });
    renderPage();
    await waitForSettings();

    openAllowed();
    await user.type(screen.getByRole('combobox', { name: 'Search' }), 'SEK');
    await user.click(allowedRow('SEK'));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(1));
    await closeAllowed();
    expect(await screen.findByText('Not saved')).toBeInTheDocument();
    expect(mocked.post).not.toHaveBeenCalled();
  });

  it('shows the currencies read-only to a budget administration reader, with no operation', async () => {
    auth.budgetAdmin = false;
    renderPage();
    await waitForSettings();

    expect(screen.queryByText('You need the “Admin” right on “Budget settings and operations” to use this page.')).not.toBeInTheDocument();
    const fields = screen.getAllByRole('combobox');
    expect(fields).toHaveLength(3);
    for (const control of fields) {
      expect(control.hasAttribute('readonly') || control.getAttribute('aria-readonly') === 'true', control.getAttribute('aria-label') ?? '').toBe(true);
    }
    expect(allowedText()).toBe('CHF, EUR, USD, GBP');
    fireEvent.mouseDown(allowedField());
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear', hidden: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Operations' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Refresh rates' })).not.toBeInTheDocument();
    expect(await screen.findByText('No FX rate snapshots captured yet.')).toBeInTheDocument();
    expect(screen.queryByText(/Refresh rates/)).not.toBeInTheDocument();
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();

    await userEvent.setup().click(reportingField());
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(mocked.patch).not.toHaveBeenCalled();
    expect(mocked.post).not.toHaveBeenCalled();
  });

  it('shows one line instead of the page when the settings cannot be read', async () => {
    mocked.get.mockImplementation(async (url: string) => {
      if (url === '/currency/settings') throw new Error('down');
      if (url === '/currency/rates') return { data: matrix };
      if (url === '/currency/rates/missing') return { data: { items: missing } };
      throw new Error(`unexpected GET ${url}`);
    });
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load current currency settings.');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Refresh rates' })).not.toBeInTheDocument();
  });

  it('says every currency has a rate when none is missing', async () => {
    matrix = { currencies: ['CHF', 'EUR', 'USD'], rates: [RATES_2025] };
    renderPage();

    expect(await screen.findByText('Every currency in use has a rate.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Exchange rates' })).toBeInTheDocument();
    expect(screen.queryByText(/per fiscal year/)).not.toBeInTheDocument();
    expect(screen.queryByText(/exchange rates? missing/)).not.toBeInTheDocument();
  });

  it('shows no manual footnote when no rate was entered by hand', async () => {
    matrix = {
      currencies: ['CHF', 'EUR', 'USD'],
      rates: [{ ...RATES_2025, rateSources: { CHF: 'identity', EUR: 'world-bank-annual', USD: 'estimate' } }],
    };
    renderPage();

    expect(await screen.findByText('0.93')).toBeInTheDocument();
    expect(screen.queryByText('* Rate entered manually')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Rate entered manually')).not.toBeInTheDocument();
  });

  it('lists the missing pairs and marks manual and estimated rates', async () => {
    matrix = { currencies: ['CHF', 'EUR', 'USD', 'NOK'], rates: [RATES_2025] };
    missing = [NOK_2025];
    renderPage();

    expect(await screen.findByText('1 exchange rate missing')).toBeInTheDocument();
    expect(screen.getByText('NOK · 2025')).toBeInTheDocument();
    expect(screen.getByText(
      'No source publishes this rate yet; amounts in this currency are left out of totals until it has one.',
    )).toBeInTheDocument();
    expect(screen.queryByText('Every currency in use has a rate.')).not.toBeInTheDocument();

    const table = screen.getByRole('table');
    expect(within(table).getByText('NOK')).toBeInTheDocument();
    expect(within(table).getByText('—')).toBeInTheDocument();
    expect(within(table).getByText('0.93')).toBeInTheDocument();
    // A manual rate carries an asterisk, explained once under the table.
    expect(within(table).getByLabelText('Rate entered manually')).toHaveTextContent('*');
    expect(screen.getByText('* Rate entered manually')).toBeInTheDocument();
    // The tooltip text is the mark's accessible name.
    expect(within(table).getByLabelText(
      'The source has not published this year yet; the nearest published year is used until it does.',
    )).toHaveTextContent('estimate');
    // The reporting currency is 1 by definition: its cell is not editable.
    expect(screen.queryByRole('button', { name: 'Edit the rate for CHF in 2025' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit the rate for USD in 2025' })).toBeInTheDocument();
  });

  it('lets an editor enter a rate for a missing pair with a comma as decimal mark', async () => {
    const user = userEvent.setup();
    matrix = { currencies: ['CHF', 'EUR', 'USD', 'NOK'], rates: [RATES_2025] };
    missing = [NOK_2025];
    mocked.put.mockResolvedValue({ data: RATES_2025 });
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Enter a rate for NOK in 2025' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Manual exchange rate')).toBeInTheDocument();
    expect(within(dialog).getByText('NOK · 2025')).toBeInTheDocument();
    expect(within(dialog).getByText('Use the average rate of the year published by your central bank or your treasury.')).toBeInTheDocument();
    expect(within(dialog).getByText('A manual rate replaces the automatic rate for this year until you remove it.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Remove manual rate' })).not.toBeInTheDocument();

    const field = within(dialog).getByRole('textbox', { name: 'Rate in CHF for 1 NOK' });
    expect(field).toHaveValue('');
    await user.type(field, '0,0852');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mocked.put).toHaveBeenCalledWith('/currency/rates/manual', { currency: 'NOK', year: 2025, rate: 0.0852 }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('focuses the rate field, saves with Enter and closes with Escape', async () => {
    const user = userEvent.setup();
    matrix = { currencies: ['CHF', 'EUR', 'USD'], rates: [RATES_2025] };
    mocked.put.mockResolvedValue({ data: { ...RATES_2025, frozenVersions: 0 } });
    renderPage();

    const cell = await screen.findByRole('button', { name: 'Edit the rate for EUR in 2025' });
    await user.click(cell);
    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByRole('textbox', { name: 'Rate in CHF for 1 EUR' });
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).not.toHaveAttribute('placeholder');

    await user.keyboard('{Enter}');
    await waitFor(() => expect(mocked.put).toHaveBeenCalledWith('/currency/rates/manual', { currency: 'EUR', year: 2025, rate: 0.93 }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Edit the rate for USD in 2025' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mocked.put).toHaveBeenCalledTimes(1);
  });

  it('explains a neighbouring automatic rate and validates before sending', async () => {
    const user = userEvent.setup();
    matrix = {
      currencies: ['CHF', 'USD', 'NOK'],
      rates: [
        {
          ...RATES_2025,
          fiscalYear: 2024,
          rates: { CHF: 1, USD: 0.0858 },
          rateSources: { CHF: 'identity', USD: 'world-bank-annual' },
        },
        RATES_2025,
      ],
    };
    missing = [NOK_2025];
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Edit the rate for USD in 2025' }));
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Automatic rate for 2024: 0.0858')).toBeInTheDocument();
    expect(within(dialog).queryByText('Use the average rate of the year published by your central bank or your treasury.')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(await screen.findByRole('button', { name: 'Enter a rate for NOK in 2025' }));
    dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByRole('textbox', { name: 'Rate in CHF for 1 NOK' });
    expect(within(dialog).getByText('Use the average rate of the year published by your central bank or your treasury.')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('Enter a rate.')).toBeInTheDocument();

    await user.type(field, 'abc');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('Enter a number.')).toBeInTheDocument();

    await user.clear(field);
    await user.type(field, '0');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('Enter a rate greater than 0.')).toBeInTheDocument();

    await user.clear(field);
    await user.type(field, '1000000001');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('The rate cannot be greater than 1,000,000,000.')).toBeInTheDocument();

    await user.clear(field);
    await user.type(field, '0.0000004');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('Rounded to 6 decimal places, this rate is 0.')).toBeInTheDocument();
    expect(mocked.put).not.toHaveBeenCalled();
  });

  it('maps a server code under the field and keeps an unknown code generic', async () => {
    const user = userEvent.setup();
    matrix = { currencies: ['CHF', 'NOK'], rates: [RATES_2025] };
    missing = [NOK_2025];
    mocked.put.mockRejectedValueOnce({
      response: { data: { code: 'rate_too_small', message: 'Rate rounds to 0 at 6 decimal places and cannot be stored.' } },
    });
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Enter a rate for NOK in 2025' }));
    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByRole('textbox', { name: 'Rate in CHF for 1 NOK' });
    await user.type(field, '0.5');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('This rate is too small: rounded to 6 decimal places, it is 0.')).toBeInTheDocument();
    expect(within(dialog).queryByText('Rate rounds to 0 at 6 decimal places and cannot be stored.')).not.toBeInTheDocument();

    mocked.put.mockRejectedValueOnce({ response: { data: { code: 'nope', message: 'English boom' } } });
    await user.clear(field);
    await user.type(field, '0.5');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('The rate could not be saved.')).toBeInTheDocument();
    expect(within(dialog).queryByText('English boom')).not.toBeInTheDocument();
  });

  it('tells how many frozen versions keep their rate after a save or a removal', async () => {
    const user = userEvent.setup();
    matrix = { currencies: ['CHF', 'EUR', 'NOK'], rates: [RATES_2025] };
    missing = [NOK_2025];
    mocked.put.mockResolvedValue({ data: { ...RATES_2025, frozenVersions: 2 } });
    mocked.delete.mockResolvedValue({ data: { ok: true, refreshQueued: false, frozenVersions: 1 } });
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Enter a rate for NOK in 2025' }));
    let dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: 'Rate in CHF for 1 NOK' }), '0,0852');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('The 2 frozen versions of 2025 keep the rate from when they were frozen.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit the rate for EUR in 2025' }));
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Remove manual rate' }));
    expect(await screen.findByText('The frozen version of 2025 keeps the rate from when it was frozen.')).toBeInTheDocument();
    expect(screen.getByText('The automatic rate will be fetched again.')).toBeInTheDocument();
  });

  it('explains the manual marker from the keyboard', async () => {
    const user = userEvent.setup();
    matrix = { currencies: ['CHF', 'EUR', 'USD'], rates: [RATES_2025] };
    renderPage();
    const cell = await screen.findByRole('button', { name: 'Edit the rate for EUR in 2025' });
    const marker = screen.getByLabelText('Rate entered manually');
    expect(marker).toHaveTextContent('*');
    expect(marker).toHaveAttribute('tabindex', '0');
    // Tab from the cell. A programmatic focus() does not match :focus-visible after a click,
    // and that is the only signal MUI uses to open the tooltip.
    cell.focus();
    await user.tab();
    expect(marker).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Rate entered manually');
  });

  it('opens a manual rate from its cell, pre-filled, and removes it', async () => {
    const user = userEvent.setup();
    matrix = { currencies: ['CHF', 'EUR', 'USD'], rates: [RATES_2025] };
    mocked.delete.mockResolvedValue({ data: { ok: true, refreshQueued: false } });
    renderPage();

    const cell = await screen.findByRole('button', { name: 'Edit the rate for EUR in 2025' });
    cell.focus();
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('EUR · 2025')).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'Rate in CHF for 1 EUR' })).toHaveValue('0.93');

    await user.click(within(dialog).getByRole('button', { name: 'Remove manual rate' }));
    await waitFor(() => expect(mocked.delete).toHaveBeenCalledWith('/currency/rates/manual/2025/EUR'));
    expect(await screen.findByText('The automatic rate will be fetched again.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocked.put).not.toHaveBeenCalled();
  });

  it('waits for the refresh a removal queued, then reads the rates again', async () => {
    const user = userEvent.setup();
    matrix = { currencies: ['CHF', 'EUR', 'USD'], rates: [RATES_2025] };
    mocked.delete.mockResolvedValue({ data: { ok: true, refreshQueued: true, frozenVersions: 0 } });
    mocked.post.mockResolvedValue({ data: { ok: true, completed: true, failed: false, years: [2025], fetched: 1, stillMissing: [] } });
    renderPage();

    const cell = await screen.findByRole('button', { name: 'Edit the rate for EUR in 2025' });
    cell.focus();
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog');
    const readsBefore = mocked.get.mock.calls.filter(([url]) => url === '/currency/rates').length;
    await user.click(within(dialog).getByRole('button', { name: 'Remove manual rate' }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/currency/rates/refresh', { years: [2025] }));
    await waitFor(() => expect(mocked.get.mock.calls.filter(([url]) => url === '/currency/rates').length).toBeGreaterThan(readsBefore));
  });

  it('builds matrix rows from currencies, in that order, and trims trailing zeros', async () => {
    matrix = {
      currencies: ['CHF', 'USD', 'EUR'],
      rates: [{
        ...RATES_2025,
        rates: { CHF: 1, EUR: 0.93, USD: 1.080803, GBP: 1.1 },
        rateSources: { CHF: 'identity', EUR: 'manual', USD: 'world-bank-annual', GBP: 'world-bank-annual' },
      }],
    };
    renderPage();

    const table = await screen.findByRole('table');
    const codes = within(table).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0].textContent);
    expect(codes).toEqual(['CHF', 'USD', 'EUR']);
    expect(within(table).queryByText('GBP')).not.toBeInTheDocument();
    expect(within(table).getByText('1.080803')).toBeInTheDocument();
    expect(within(table).getByText('0.93')).toBeInTheDocument();
    expect(within(table).queryByText('0.930000')).not.toBeInTheDocument();
  });

  it('writes rates in the French number format, including the prefilled manual rate', async () => {
    const user = userEvent.setup();
    i18nState.language = 'fr';
    matrix = {
      currencies: ['CHF', 'USD', 'EUR'],
      rates: [{
        ...RATES_2025,
        rates: { CHF: 1, EUR: 0.93, USD: 1.080803 },
        rateSources: { CHF: 'identity', EUR: 'manual', USD: 'world-bank-annual' },
      }],
    };
    renderPage();

    const table = await screen.findByRole('table');
    expect(within(table).getByText('1,080803')).toBeInTheDocument();
    expect(within(table).getByText('0,93')).toBeInTheDocument();

    await user.click(within(table).getByRole('button', { name: 'Edit the rate for USD in 2025' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: 'Rate in CHF for 1 USD' })).toHaveValue('1,080803');
  });

  it('shows the rates read-only to a budget reader', async () => {
    auth.budgetAdmin = false;
    matrix = { currencies: ['CHF', 'EUR', 'USD', 'NOK'], rates: [RATES_2025] };
    missing = [NOK_2025];
    renderPage();

    expect(await screen.findByText('NOK · 2025')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enter a rate/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit the rate/ })).not.toBeInTheDocument();
    expect(within(screen.getByRole('table')).queryAllByRole('button')).toHaveLength(0);
  });

  it('opens the manual rate dialog from a deep link and drops the parameters', async () => {
    missing = [{ currency: 'ZAR', year: 2028 }];
    matrix = { currencies: ['CHF'], rates: [RATES_2025] };
    renderPage('/ops/operations/currency?currency=ZAR&year=2028');

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('ZAR · 2028')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('search').textContent).toBe(''));
  });

  it('highlights the missing row from a deep link when the rate cannot be edited', async () => {
    auth.budgetAdmin = false;
    missing = [{ currency: 'ZAR', year: 2028 }];
    matrix = { currencies: ['CHF'], rates: [RATES_2025] };
    renderPage('/ops/operations/currency?currency=ZAR&year=2028');

    const row = await screen.findByRole('listitem');
    expect(row).toHaveAttribute('data-highlight', 'true');
    expect(row).toHaveTextContent('ZAR · 2028');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('search').textContent).toBe(''));
  });

  it('highlights the matrix cell from a deep link when the rate is already there', async () => {
    matrix = { currencies: ['CHF', 'EUR', 'USD'], rates: [RATES_2025] };
    renderPage('/ops/operations/currency?currency=EUR&year=2025');

    await waitFor(() => expect(document.getElementById('currency-cell-EUR-2025')).toHaveAttribute('data-highlight', 'true'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('search').textContent).toBe(''));
  });

  it('refreshes the rates without a question, then writes what was fetched and what is still missing beside the pill', async () => {
    const user = userEvent.setup();
    let resolvePost: (value: unknown) => void = () => undefined;
    mocked.post.mockImplementation(() => new Promise((resolve) => { resolvePost = resolve; }));
    renderPage();
    await waitForSettings();

    const button = refreshButton();
    await user.click(button);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(button).toBeDisabled());
    expect(mocked.post).toHaveBeenCalledWith('/currency/rates/refresh', {});

    resolvePost({
      data: {
        ok: true,
        completed: true,
        years: [2026, 2028],
        fetched: 2,
        stillMissing: [{ currency: 'ZAR', year: 2028 }, { currency: 'XTS', year: 2026 }],
      },
    });
    const result = await screen.findByText('2 rates fetched. Still missing: ZAR 2028, XTS 2026.');
    expect(result).toHaveAttribute('role', 'status');
    await waitFor(() => expect(button).toBeEnabled());
    await waitFor(() => expect(mocked.get.mock.calls.filter(([url]) => url === '/currency/rates').length).toBeGreaterThan(1));
    expect(mocked.get.mock.calls.filter(([url]) => url === '/currency/rates/missing').length).toBeGreaterThan(1);
  });

  it('says the rate source did not respond, as a refusal, and leaves the manual rates to enter', async () => {
    const user = userEvent.setup();
    matrix = { currencies: ['CHF', 'ZAR'], rates: [RATES_2025] };
    missing = [{ currency: 'ZAR', year: 2028 }];
    mocked.post.mockResolvedValue({
      data: { ok: true, completed: true, failed: true, years: [2026], fetched: 0, stillMissing: [{ currency: 'ZAR', year: 2028 }] },
    });
    renderPage();
    await waitForSettings();
    await user.click(refreshButton());
    const result = await screen.findByText(
      'The exchange rate source did not respond. Try again later, or enter the missing rates. Still missing: ZAR 2028.',
    );
    expect(result).not.toHaveTextContent('fetched');
    // An installation without a rate source: the rate is entered by hand.
    expect(screen.getByRole('button', { name: 'Enter a rate for ZAR in 2028' })).toBeInTheDocument();
  });

  it('says why a refresh failed', async () => {
    const user = userEvent.setup();
    mocked.post.mockRejectedValue(new Error('boom'));
    renderPage();
    await waitForSettings();
    await user.click(refreshButton());
    expect(await screen.findByText('Failed to refresh FX rates')).toBeInTheDocument();
  });

  it.each([
    ['the rates are up to date', { fetched: 0, stillMissing: [] }, 'Exchange rates are up to date.'],
    ['nothing new was fetched', { fetched: 0, stillMissing: [{ currency: 'FKP', year: 2026 }] }, 'No new rate was fetched. Still missing: FKP 2026.'],
    ['every used currency has a rate', { fetched: 3, stillMissing: [] }, '3 rates fetched. Every currency in use has a rate.'],
  ])('says %s', async (_name, outcome, text) => {
    const user = userEvent.setup();
    mocked.post.mockResolvedValue({ data: { ok: true, completed: true, years: [2026], ...outcome } });
    renderPage();
    await waitForSettings();
    await user.click(refreshButton());
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('says a refresh continues in the background and looks again once', async () => {
    const user = userEvent.setup();
    const realSetTimeout = window.setTimeout.bind(window);
    const followUps: Array<() => void> = [];
    const spy = vi.spyOn(window, 'setTimeout').mockImplementation(((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
      if (ms === RATE_SYNC_FOLLOW_UP_MS) {
        followUps.push(() => {
          if (typeof fn === 'function') fn(...args);
        });
        return 900_001 as unknown as ReturnType<typeof setTimeout>;
      }
      return realSetTimeout(fn, ms as number, ...(args as []));
    }) as typeof window.setTimeout);
    try {
      mocked.post.mockResolvedValue({ data: { ok: true, completed: false, years: [2026] } });
      renderPage();
      await waitForSettings();
      const ratesBefore = mocked.get.mock.calls.filter(([url]) => url === '/currency/rates').length;
      await user.click(refreshButton());
      expect(await screen.findByText('Synchronisation continues in the background.')).toBeInTheDocument();
      expect(followUps).toHaveLength(1);
      expect(mocked.get.mock.calls.filter(([url]) => url === '/currency/rates').length).toBe(ratesBefore);

      followUps[0]();
      await waitFor(() => expect(mocked.get.mock.calls.filter(([url]) => url === '/currency/rates').length).toBeGreaterThan(ratesBefore));
      expect(mocked.get.mock.calls.filter(([url]) => url === '/currency/rates/missing').length).toBeGreaterThan(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('confirms a reporting currency change with the rates, frozen versions and allowed list, then fetches the years in use', async () => {
    const user = userEvent.setup();
    impact = {
      manualRates: [{ currency: 'EUR', year: 2025, rate: 0.0858 }],
      frozenVersions: [{ year: 2025, count: 3 }, { year: 2024, count: 1 }],
      allowedAdded: true,
    };
    let resolvePatch: (value: unknown) => void = () => undefined;
    mocked.patch.mockImplementation(() => new Promise((resolve) => { resolvePatch = resolve; }));
    renderPage();
    await waitForSettings();

    await pick(user, 'Reporting currency', 'NOK');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Change the reporting currency to NOK?' })).toBeInTheDocument();
    expect(within(dialog).getByText("Every amount is converted to NOK at that year's rate. Rates are fetched for the years in use.")).toBeInTheDocument();
    expect(within(dialog).getByText('These manually entered rates no longer apply. They apply again if you choose CHF again.')).toBeInTheDocument();
    expect(within(dialog).getByText('EUR 2025: 0.0858')).toBeInTheDocument();
    expect(within(dialog).getByText("The frozen versions of 2025 (3) keep the rates from when they were frozen, converted to NOK at that year's rate.")).toBeInTheDocument();
    expect(within(dialog).getByText("The frozen version of 2024 keeps the rates from when it was frozen, converted to NOK at that year's rate.")).toBeInTheDocument();
    expect(within(dialog).getByText('NOK will be added to the allowed currencies.')).toBeInTheDocument();
    expect(mocked.patch).not.toHaveBeenCalled();
    expect(mocked.get).toHaveBeenCalledWith('/currency/reporting-change-impact', { params: { to: 'NOK' } });

    const confirm = within(dialog).getByRole('button', { name: 'Change the currency' });
    await user.click(confirm);
    await waitFor(() => expect(confirm).toBeDisabled());
    expect(within(confirm).getByRole('progressbar')).toBeInTheDocument();
    expect(mocked.patch).toHaveBeenCalledWith('/currency/settings', { reportingCurrency: 'NOK' });
    let resolvePost: (value: unknown) => void = () => undefined;
    mocked.post.mockImplementation(() => new Promise((resolve) => { resolvePost = resolve; }));
    resolvePatch(saved({ reportingCurrency: 'NOK', allowedCurrencies: ['CHF', 'EUR', 'USD', 'GBP', 'NOK'], refreshYears: [2024, 2025] }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/currency/rates/refresh', { years: [2024, 2025] }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(reportingField().value).toMatch(/^NOK · /);
    await waitFor(() => expect(refreshButton()).toBeDisabled());
    resolvePost({ data: { ok: true, completed: true, years: [2024, 2025], fetched: 1, stillMissing: [{ currency: 'ZAR', year: 2028 }] } });
    expect(await screen.findByText('1 rate fetched. Still missing: ZAR 2028.')).toBeInTheDocument();
    expect(mocked.patch).toHaveBeenCalledTimes(1);
  });

  describe('when the busy server puts off the new reporting currency', () => {
    // A 503 `busy` with a Retry-After of 9 s: every automatic retry waits 9 000 ms, and only those waits are held here.
    const BUSY = { response: { status: 503, data: { code: 'busy' }, headers: { 'retry-after': '9' } } };
    const RETRY_WAIT_MS = 9_000;
    let retries: Array<() => void> = [];
    let spy: { mockRestore: () => void } | null = null;

    beforeEach(() => {
      retries = [];
      const realSetTimeout = window.setTimeout.bind(window);
      spy = vi.spyOn(window, 'setTimeout').mockImplementation(((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
        if (ms === RETRY_WAIT_MS) {
          retries.push(() => {
            if (typeof fn === 'function') fn(...args);
          });
          return 900_002 as unknown as ReturnType<typeof setTimeout>;
        }
        return realSetTimeout(fn, ms as number, ...(args as []));
      }) as typeof window.setTimeout);
    });

    afterEach(() => {
      spy?.mockRestore();
      spy = null;
    });

    const impactReads = () => mocked.get.mock.calls.filter(([url]) => url === '/currency/reporting-change-impact').length;

    async function confirmNok(user: ReturnType<typeof userEvent.setup>) {
      await pick(user, 'Reporting currency', 'NOK');
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: 'Change the currency' }));
      await waitFor(() => expect(retries).toHaveLength(1));
    }

    it('keeps the field closed to a second choice until the retry is stored, then shows what the server stored', async () => {
      const user = userEvent.setup();
      mocked.patch
        .mockRejectedValueOnce(BUSY)
        .mockResolvedValueOnce(saved({ reportingCurrency: 'NOK', allowedCurrencies: ['CHF', 'EUR', 'USD', 'GBP', 'NOK'] }));
      renderPage();
      await waitForSettings();

      await confirmNok(user);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(reportingField().value).toMatch(/^NOK · /);
      expect(reportingField()).toBeDisabled();

      retries[0]();
      await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(reportingField()).toBeEnabled());
      expect(mocked.patch.mock.calls.map(([, body]) => body)).toEqual([{ reportingCurrency: 'NOK' }, { reportingCurrency: 'NOK' }]);
      expect(reportingField().value).toMatch(/^NOK · /);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(impactReads()).toBe(1);
    });

    it('opens the field again once the retries are spent, the new currency kept with the page error', async () => {
      const user = userEvent.setup();
      mocked.patch.mockRejectedValue(BUSY);
      renderPage();
      await waitForSettings();

      await confirmNok(user);
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        expect(reportingField()).toBeDisabled();
        retries[attempt - 1]();
        await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(attempt + 1));
      }
      await waitFor(() => expect(reportingField()).toBeEnabled());
      expect(await screen.findByText('Not saved')).toBeInTheDocument();
      // The page error of a save kept (its text lives in the `errors` namespace, not loaded here).
      expect(screen.getByText('notSavedYet')).toBeInTheDocument();
      expect(reportingField().value).toMatch(/^NOK · /);
      expect(retries).toHaveLength(3);

      // Another choice cancelled shows the currency whose save is kept again, and sends nothing.
      await pick(user, 'Reporting currency', 'SEK');
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(reportingField().value).toMatch(/^NOK · /);
      expect(mocked.patch).toHaveBeenCalledTimes(4);

      // Choosing the stored currency again drops the save kept for NOK, without a question.
      await pick(user, 'Reporting currency', 'CHF');
      await waitFor(() => expect(reportingField().value).toMatch(/^CHF · /));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByText('notSavedYet')).not.toBeInTheDocument();
      expect(impactReads()).toBe(2);
      expect(mocked.patch).toHaveBeenCalledTimes(4);
    });
  });

  it.each([['Cancel', 'the Cancel button'], ['Escape', 'Escape']])('puts the reporting currency back, sending nothing, on %s', async (gesture) => {
    const user = userEvent.setup();
    renderPage();
    await waitForSettings();
    await pick(user, 'Reporting currency', 'NOK');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText(/no longer apply/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/will be added/)).not.toBeInTheDocument();
    if (gesture === 'Cancel') await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    else await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(reportingField().value).toMatch(/^CHF · /);
    expect(mocked.patch).not.toHaveBeenCalled();
  });

  it('puts the reporting currency back, the error under the field, when its impact cannot be read', async () => {
    const user = userEvent.setup();
    mocked.get.mockImplementation(async (url: string) => {
      if (url === '/currency/settings') return { data: settings };
      if (url === '/currency/rates') return { data: matrix };
      if (url === '/currency/rates/missing') return { data: { items: missing } };
      throw new Error('down');
    });
    renderPage();
    await waitForSettings();
    await pick(user, 'Reporting currency', 'NOK');
    expect(await screen.findByText('Failed to update settings')).toBeInTheDocument();
    expect(reportingField().value).toMatch(/^CHF · /);
    expect(reportingField()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocked.patch).not.toHaveBeenCalled();
  });
});
