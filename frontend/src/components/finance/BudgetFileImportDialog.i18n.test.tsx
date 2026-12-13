import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../api', () => ({
  default: {
    post: vi.fn(),
    get: vi.fn(async () => ({ data: (await import('../../services/budgetColumns')).DEFAULT_BUDGET_COLUMNS })),
  },
}));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features: { importXlsx: true } }, isLoading: false }) }));

import api from '../../api';
import i18n from '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import BudgetFileImportDialog from './BudgetFileImportDialog';

// The warning of a changed column that follows its calculation lines, in the real locale texts:
// the count with the right plural, the column's name and the lines' total as the app writes amounts.

const post = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;

const report = (count: number, total: string, over: Record<string, unknown> = {}) => ({
  ok: true,
  notices: { dates: null, amounts: null },
  fileErrors: [],
  headerErrors: [],
  errors: [],
  errorCount: 0,
  missing: [],
  deleted: [],
  deletedCount: 0,
  changes: { created: 0, updated: 1, unchanged: 0, createdLines: [], updatedLines: [] },
  changedSinceExport: [],
  changedSinceExportCount: 0,
  warnings: {
    duplicates: [],
    ignoredColumns: [],
    supplierNames: [],
    ignoredCells: [],
    calculationLines: [{ line: 2, item: 'BL-83', column: 'revision', year: 2026, count, total, message: 'server sentence' }],
  },
  creates: { dimensionValues: [], suppliers: [] },
  supplierMessage: null,
  snapshot: { lines: [] },
  ...over,
});

/** The text of the first line the dialog shows for a report of `data`, read in `lng`. */
async function reportIn(lng: string, data: unknown, find: RegExp): Promise<string> {
  await i18n.changeLanguage(lng);
  post.mockResolvedValueOnce({ data });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={client}>
          <BudgetFileImportDialog open onClose={() => undefined} scope="opex" canCreateSuppliers />
        </QueryClientProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(['item_number\n'], 'opex.csv', { type: 'text/csv' })] } });
  return (await screen.findByText(find)).textContent ?? '';
}

function warningIn(lng: string, count: number, total: string): Promise<string> {
  return reportIn(lng, report(count, total), /^BL-83 · /);
}

/** A file whose `budget_27` column is refused, coded when the server sends the sentences it words. */
function amountHeaderIn(lng: string, coded: boolean): Promise<string> {
  const message = "Column 'budget_27' is not a valid amount column. A year has four digits, for example budget_2027.";
  return reportIn(lng, report(0, '0.00', {
    ok: false,
    headerErrors: [message],
    warnings: { duplicates: [], ignoredColumns: [], supplierNames: [], ignoredCells: [], calculationLines: [] },
    ...(coded
      ? { headerErrorSentences: [{ message, code: 'CSV_HEADER_AMOUNT_YEAR_DIGITS', params: { column: 'budget_27', example: 'budget_2027' } }] }
      : {}),
  }), /budget_27/);
}

// A header refusal (lot S2-2 of 26.12.2): the report carries the sentence by its code, so the screen
// words it; without that field the server's English text stays.
describe('BudgetFileImportDialog header refusals', () => {
  beforeEach(() => post.mockReset());
  afterEach(async () => { await i18n.changeLanguage('en'); });

  it('names the retired column and suggests checking the available cost pool', async () => {
    const warnings = { ...report(0, '0').warnings, ignoredColumns: ['analytics:default'], legacyDefault: { costPoolAvailable: true } };
    expect(await reportIn('fr', report(0, '0', { warnings }), /analytics:cost_pool/)).toContain('analytics:default');
    expect(screen.getByText(/^Colonne ignorée/).textContent).toContain('analytics:default');
  });

  it('suggests a fresh export when the replacement is unclear', async () => {
    const warnings = { ...report(0, '0').warnings, ignoredColumns: ['analytics:default'], legacyDefault: { costPoolAvailable: false } };
    expect(await reportIn('en', report(0, '0', { warnings }), /fresh export/)).toContain('analytics:default');
    expect(screen.queryByText(/analytics:cost_pool/)).toBeNull();
  });

  it('directs people to the charts of accounts for a missing account', async () => {
    const missing = [{ type: 'accounts', count: 1, examples: ['9999'] }];
    expect(await reportIn('fr', report(0, '0', { ok: false, missing }), /9999/)).toContain('Référentiel > Plans comptables');
  });

  it('words a refused amount column in French, with its example', async () => {
    expect(await amountHeaderIn('fr', true)).toBe(
      'La colonne \u00ab\u00a0budget_27\u00a0\u00bb n\'est pas une colonne de montant valide. Une année s\'écrit sur quatre chiffres, par exemple budget_2027.',
    );
  });

  it('shows the server sentence when the report carries no coded sentence', async () => {
    expect(await amountHeaderIn('en', false)).toBe(
      "Column 'budget_27' is not a valid amount column. A year has four digits, for example budget_2027.",
    );
  });
});

describe('BudgetFileImportDialog calculation lines warning', () => {
  beforeEach(() => post.mockReset());
  afterEach(async () => { await i18n.changeLanguage('en'); });

  it('says it in English, one line and several', async () => {
    expect(await warningIn('en', 3, '281280.00')).toBe('BL-83 · Revision 2026: 3 calculation lines (281,280) will no longer drive these amounts.');
  });

  it('says one line in English', async () => {
    expect(await warningIn('en', 1, '209280.00')).toBe('BL-83 · Revision 2026: 1 calculation line (209,280) will no longer drive these amounts.');
  });

  it('says it in French, with non-breaking spaces', async () => {
    expect(await warningIn('fr', 3, '281280.00'))
      .toBe('BL-83 · Révision 2026\u00a0: 3 lignes de calcul (281\u202f280) ne piloteront plus ces montants.');
  });

  it('says one line in French', async () => {
    expect(await warningIn('fr', 1, '209280.00'))
      .toBe('BL-83 · Révision 2026\u00a0: 1 ligne de calcul (209\u202f280) ne pilotera plus ces montants.');
  });
});
