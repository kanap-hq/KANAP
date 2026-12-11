import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

const apiGet = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => undefined },
}));
vi.mock('../../../api', () => ({ default: { get: apiGet } }));

import ApplicationAudienceFields, { type ApplicationAudience } from './ApplicationAudienceFields';

const COMPANIES = [
  { id: 'c-1', name: 'Fromage SA', item_number: 1 },
  { id: 'c-2', name: 'Kaas BV', item_number: 2 },
  { id: 'c-3', name: 'Formaggio SRL', item_number: 3 },
];
const DEPARTMENTS = [
  { id: 'd-1', name: 'Achats', company_id: 'c-1', item_number: 1 },
  { id: 'd-3', name: 'Finance', company_id: 'c-1', item_number: 3 },
  { id: 'd-2', name: 'Achats', company_id: 'c-2', item_number: 2 },
  { id: 'd-4', name: 'Juridique', company_id: 'c-3', item_number: 4 },
];
const WHOLE_GROUP = 'workspace.application.ownership.wholeGroup';
const COMPANIES_FIELD = 'workspace.application.ownership.companies';
const DEPARTMENTS_FIELD = 'workspace.application.ownership.departments';
const NOTHING: ApplicationAudience = { all_companies: false, company_ids: [], department_ids: [] };

function serve(rows: Array<{ id: string; company_id?: string }>, params: { ids?: string; company_id?: string; q?: string }) {
  const ids = params.ids ? params.ids.split(',') : null;
  const items = rows.filter((row) => (ids ? ids.includes(row.id) : !params.company_id || row.company_id === params.company_id));
  return { data: { items, has_more: false } };
}

/** The page's role: it stores what it is given, unless the server refuses (`refuse`). */
function renderFields(initial: ApplicationAudience, options: { canManage?: boolean; refuse?: boolean } = {}) {
  const saves: ApplicationAudience[] = [];
  function Harness() {
    const [saved, setSaved] = React.useState(initial);
    const onSave = React.useCallback(async (next: ApplicationAudience) => {
      saves.push(next);
      await Promise.resolve();
      if (!options.refuse) setSaved(next);
    }, []);
    return <ApplicationAudienceFields saved={saved} canManage={options.canManage ?? true} onSave={onSave} />;
  }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <Harness />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return saves;
}

const companiesField = () => screen.getByRole('combobox', { name: COMPANIES_FIELD });
const departmentsField = () => screen.getByRole('combobox', { name: DEPARTMENTS_FIELD });
const search = () => screen.getByRole('combobox', { name: 'selects.multiChoiceSearch' });
async function closeList() {
  fireEvent.keyDown(search(), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
}
const listedNames = () => within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);

describe('ApplicationAudienceFields', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockImplementation(async (url: string, config?: { params?: { ids?: string; company_id?: string; q?: string } }) => {
      const params = config?.params ?? {};
      if (url === '/companies/lookup') return serve(COMPANIES, params);
      if (url === '/departments/lookup') return serve(DEPARTMENTS, params);
      throw new Error(`unexpected ${url}`);
    });
  });
  afterEach(cleanup);

  it('offers the departments of the company chosen, and names no company on the field', async () => {
    renderFields({ all_companies: false, company_ids: ['c-1'], department_ids: ['d-1'] });
    await waitFor(() => expect(departmentsField().textContent).toBe('Achats'));
    fireEvent.mouseDown(departmentsField());
    await screen.findByRole('option', { name: 'Finance' });
    expect(listedNames()).toEqual(['Achats', 'Finance']);
  });

  it('offers only the departments of the companies chosen, and names the company from two companies on', async () => {
    renderFields({ all_companies: false, company_ids: ['c-1', 'c-2'], department_ids: ['d-1'] });
    await waitFor(() => expect(departmentsField().textContent).toBe('Achats · Fromage SA'));
    fireEvent.mouseDown(departmentsField());
    await screen.findByRole('option', { name: 'Finance' });
    // The other companies' departments are not offered; the chosen one names its company.
    expect(listedNames()).toEqual(['Achats · Fromage SA', 'Finance', 'Achats']);
  });

  it('asks the server for the departments of all the companies chosen, one company by its own id', async () => {
    renderFields({ all_companies: false, company_ids: ['c-2', 'c-1'], department_ids: [] });
    fireEvent.mouseDown(departmentsField());
    await screen.findByRole('option', { name: 'Finance' });
    const asked = () => apiGet.mock.calls.filter(([url]) => url === '/departments/lookup').map(([, config]) => config?.params);
    expect(asked().some((params) => params?.company_ids === 'c-1,c-2' && params?.company_id === undefined)).toBe(true);
  });

  it('keeps the departments field closed until a company is chosen', async () => {
    renderFields(NOTHING);
    expect(departmentsField()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.mouseDown(companiesField());
    fireEvent.click(await screen.findByRole('option', { name: 'Kaas BV' }));
    await closeList();
    await waitFor(() => expect(departmentsField()).not.toHaveAttribute('aria-disabled', 'true'));
  });

  it('chooses the whole group with one tick and shows that word alone', async () => {
    const saves = renderFields({ all_companies: false, company_ids: ['c-1'], department_ids: [] });
    await waitFor(() => expect(companiesField().textContent).toBe('Fromage SA'));
    fireEvent.mouseDown(companiesField());
    fireEvent.click(await screen.findByRole('option', { name: WHOLE_GROUP }));
    await waitFor(() => expect(saves).toEqual([{ all_companies: true, company_ids: [], department_ids: [] }]));
    await closeList();
    await waitFor(() => expect(companiesField().textContent).toBe(WHOLE_GROUP));
    expect(departmentsField()).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('shows the whole group alone when the application holds every company', async () => {
    renderFields({ all_companies: true, company_ids: ['c-1', 'c-2', 'c-3'], department_ids: [] });
    expect(companiesField().textContent).toBe(WHOLE_GROUP);
  });

  it('removes the departments of a company taken off, in the same save', async () => {
    const saves = renderFields({ all_companies: false, company_ids: ['c-1', 'c-2'], department_ids: ['d-1', 'd-2'] });
    await waitFor(() => expect(departmentsField().textContent).toContain('Kaas BV'));
    fireEvent.mouseDown(companiesField());
    fireEvent.click(await screen.findByRole('option', { name: 'Kaas BV' }));
    await waitFor(() => expect(saves).toEqual([{ all_companies: false, company_ids: ['c-1'], department_ids: ['d-1'] }]));
    await closeList();
    await waitFor(() => expect(departmentsField().textContent).toBe('Achats'));
  });

  it('shows the saved value again when the save does not change it', async () => {
    const saves = renderFields({ all_companies: false, company_ids: ['c-1'], department_ids: [] }, { refuse: true });
    await waitFor(() => expect(companiesField().textContent).toBe('Fromage SA'));
    fireEvent.mouseDown(companiesField());
    fireEvent.click(await screen.findByRole('option', { name: 'Kaas BV' }));
    await waitFor(() => expect(saves).toHaveLength(1));
    await closeList();
    await waitFor(() => expect(companiesField().textContent).toBe('Fromage SA'));
  });

  it('is read only without the member level', async () => {
    renderFields({ all_companies: false, company_ids: ['c-1'], department_ids: ['d-1'] }, { canManage: false });
    await waitFor(() => expect(departmentsField().textContent).toBe('Achats'));
    expect(companiesField()).toHaveAttribute('aria-disabled', 'true');
    expect(departmentsField()).toHaveAttribute('aria-disabled', 'true');
  });
});
