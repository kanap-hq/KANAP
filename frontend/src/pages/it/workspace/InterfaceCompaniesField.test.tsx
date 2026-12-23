import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

const apiGet = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: { names?: string }) => (options?.names ? `${key}:${options.names}` : key), i18n: { language: 'en', resolvedLanguage: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => undefined },
}));
vi.mock('../../../api', () => ({ default: { get: apiGet } }));

import InterfaceCompaniesField from './InterfaceCompaniesField';

const COMPANIES = [
  { id: 'c-1', name: 'Fromage SA' },
  { id: 'c-2', name: 'Kaas BV' },
  { id: 'c-3', name: 'Formaggio SRL' },
];
// The source holds Fromage SA and Kaas BV, the target Kaas BV only; Formaggio SRL is in neither, a second source holds it.
const APPLICATION_COMPANIES: Record<string, string[]> = { 'app-s': ['c-1', 'c-2'], 'app-t': ['c-2'], 'app-u': ['c-3'] };
const FIELD = 'it:workspace.interface.fields.companies';
const AUTO = 'it:workspace.interface.fields.companiesAutomatic';

type Detail = Parameters<typeof InterfaceCompaniesField>[0]['data'];
const detail = (extra: Record<string, unknown>) => ({
  id: 'int-1',
  source_application_id: 'app-s',
  target_application_id: 'app-t',
  companies: [],
  effective_companies: [{ id: 'c-2', name: 'Kaas BV' }],
  ...extra,
}) as unknown as Detail;

function renderField(data: Detail, onReplace = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <InterfaceCompaniesField data={data} canManage onReplace={onReplace} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return onReplace;
}
const field = () => screen.getByRole('combobox', { name: FIELD });
const listed = () => within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);

describe('InterfaceCompaniesField', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockImplementation(async (url: string, config?: { params?: { ids?: string } }) => {
      const application = /^\/applications\/(.+)\/companies$/.exec(url)?.[1];
      if (application) return { data: (APPLICATION_COMPANIES[application] ?? []).map((company_id) => ({ company_id })) };
      if (url === '/companies/lookup') {
        const ids = String(config?.params?.ids ?? '').split(',').filter(Boolean);
        return { data: { items: COMPANIES.filter((company) => ids.includes(company.id)), has_more: false } };
      }
      throw new Error(`unexpected ${url}`);
    });
  });
  afterEach(cleanup);

  it('without a restriction, ticks Automatic and names the computed companies after it', async () => {
    renderField(detail({ effective_companies: [{ id: 'c-2', name: 'Kaas BV' }, { id: 'c-1', name: 'Fromage SA' }] }));
    expect(field().textContent).toBe(`${AUTO} · Fromage SA, Kaas BV`);
    fireEvent.mouseDown(field());
    await screen.findByRole('option', { name: 'Kaas BV' });
    // Automatic leads the list, followed by its hint.
    expect(listed()).toEqual([`${AUTO}${AUTO}Hint`, 'Fromage SA', 'Kaas BV']);
    // Only Automatic is ticked: the computed companies are not a choice.
    expect(screen.getByRole('option', { name: AUTO })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('option', { name: 'Kaas BV' })).toHaveAttribute('aria-selected', 'false');
  });

  it('says the whole group when the computed companies are all those of the workspace', () => {
    const effective_companies = [{ id: 'c-2', name: 'Kaas BV' }, { id: 'c-1', name: 'Fromage SA' }];
    renderField(detail({ effective_companies, group_company_ids: ['c-1', 'c-2'] }));
    expect(field().textContent).toBe(`${AUTO} · it:workspace.application.ownership.wholeGroup`);
    cleanup();
    renderField(detail({ effective_companies, group_company_ids: ['c-1', 'c-2', 'c-3'] }));
    expect(field().textContent).toBe(`${AUTO} · Fromage SA, Kaas BV`);
  });

  it('reads Automatic alone when no company is computed', () => {
    renderField(detail({ effective_companies: [] }));
    expect(field().textContent).toBe(AUTO);
  });

  it('shows the companies of a restriction by name, Automatic unticked', async () => {
    renderField(detail({
      companies: [{ company_id: 'c-2', name: 'Kaas BV', out_of_rule: false }, { company_id: 'c-1', name: 'Fromage SA', out_of_rule: false }],
    }));
    expect(field().textContent).toBe('Fromage SA, Kaas BV');
    fireEvent.mouseDown(field());
    expect(await screen.findByRole('option', { name: AUTO })).toHaveAttribute('aria-selected', 'false');
  });

  it('offers only the companies of the source and the target, and restricts to the one ticked', async () => {
    const onReplace = renderField(detail({}));
    fireEvent.mouseDown(field());
    await screen.findByRole('option', { name: 'Kaas BV' });
    fireEvent.click(screen.getByRole('option', { name: 'Fromage SA' }));
    expect(onReplace).toHaveBeenCalledWith(['c-1']);
  });

  it('offers the companies of every source and target when the interface has several', async () => {
    const leg = (id: string, source: string | null, target: string | null) => ({ id, source_application_id: source, target_application_id: target });
    const onReplace = renderField(detail({ source_application_id: null, target_application_id: null,
      legs: [leg('in-1', 'app-s', null), leg('in-2', 'app-u', null), leg('out', null, 'app-t')] } as never));
    fireEvent.mouseDown(field());
    // The company of the second source, that no header names.
    fireEvent.click(await screen.findByRole('option', { name: 'Formaggio SRL' }));
    expect(onReplace).toHaveBeenCalledWith(['c-3']);
    expect(screen.getByRole('option', { name: 'Kaas BV' })).toBeInTheDocument();
  });

  it('writes nothing when Automatic is unticked alone', async () => {
    const onReplace = renderField(detail({}));
    fireEvent.mouseDown(field());
    fireEvent.click(await screen.findByRole('option', { name: AUTO }));
    expect(onReplace).not.toHaveBeenCalled();
  });

  it('ticking Automatic again goes back to the calculation: an empty list is sent', async () => {
    const onReplace = renderField(detail({ companies: [{ company_id: 'c-1', name: 'Fromage SA', out_of_rule: false }] }));
    fireEvent.mouseDown(field());
    fireEvent.click(await screen.findByRole('option', { name: AUTO }));
    expect(onReplace).toHaveBeenCalledWith([]);
  });

  it('unticking the last company of a restriction goes back to the calculation', async () => {
    const onReplace = renderField(detail({ companies: [{ company_id: 'c-1', name: 'Fromage SA', out_of_rule: false }] }));
    expect(field().textContent).toBe('Fromage SA');
    fireEvent.mouseDown(field());
    fireEvent.click(await screen.findByRole('option', { name: 'Fromage SA' }));
    expect(onReplace).toHaveBeenCalledWith([]);
  });

  it('flags a company of the restriction that is in neither application, and removing it stays possible', async () => {
    const onReplace = renderField(detail({
      companies: [
        { company_id: 'c-3', name: 'Formaggio SRL', out_of_rule: true },
        { company_id: 'c-2', name: 'Kaas BV', out_of_rule: false },
      ],
    }));
    expect(screen.getByTestId('company-out-of-rule')).toBeInTheDocument();
    fireEvent.mouseDown(field());
    const row = await screen.findByRole('option', { name: /Formaggio SRL/ });
    expect(within(row).getByLabelText('it:workspace.interface.fields.companyOutOfRule:Formaggio SRL')).toBeInTheDocument();
    expect(within(screen.getByRole('option', { name: 'Kaas BV' })).queryByLabelText(/companyOutOfRule/)).toBeNull();
    fireEvent.click(row);
    expect(onReplace).toHaveBeenCalledWith(['c-2']);
  });

  it('shows no warning when every company of the restriction is in rule', async () => {
    renderField(detail({ companies: [{ company_id: 'c-1', name: 'Fromage SA', out_of_rule: false }] }));
    await waitFor(() => expect(apiGet).toHaveBeenCalled());
    expect(screen.queryByTestId('company-out-of-rule')).toBeNull();
  });
});
