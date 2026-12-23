import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

const apiGet = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  // A count rides on the key, so the words of the window's contents show what they count.
  useTranslation: () => ({ t: (key: string, options?: { count?: number }) => (options?.count == null ? key : `${key}:${options.count}`), i18n: { language: 'en', resolvedLanguage: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => undefined },
}));
vi.mock('../../../api', () => ({ default: { get: apiGet } }));

import ApplicationAudienceFields, { type ApplicationAudience, type AudienceSaveResult } from './ApplicationAudienceFields';
import type { CompanyRemoval } from './ApplicationCompanyRemovalDialog';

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
const CHOOSE = 'workspace.application.ownership.chooseCompany';
const REQUIRED = 'workspace.application.ownership.companyRequired';
/** A new record's draft: the server gives the whole group on creation. */
const NOTHING: ApplicationAudience = { all_companies: false, company_ids: [], department_ids: [] };

function serve(rows: Array<{ id: string; company_id?: string }>, params: { ids?: string; company_id?: string; q?: string }) {
  const ids = params.ids ? params.ids.split(',') : null;
  const items = rows.filter((row) => (ids ? ids.includes(row.id) : !params.company_id || row.company_id === params.company_id));
  return { data: { items, has_more: false } };
}

/** The fingerprints each save carried, in order (`undefined`: none). */
let fingerprints: Array<string | undefined> = [];

/**
 * The page's role: it stores what it is given, unless the server refuses (`refuse`) or answers with
 * the thread of the removal (`answer`, given the fingerprint of the save).
 */
function renderFields(
  initial: ApplicationAudience,
  options: { canManage?: boolean; refuse?: boolean; answer?: (fingerprint: string | undefined) => AudienceSaveResult } = {},
) {
  const saves: ApplicationAudience[] = [];
  fingerprints = [];
  function Harness() {
    const [saved, setSaved] = React.useState(initial);
    const onSave = React.useCallback(async (next: ApplicationAudience, fingerprint?: string): Promise<AudienceSaveResult> => {
      saves.push(next);
      fingerprints.push(fingerprint);
      await Promise.resolve();
      const answer = options.answer?.(fingerprint);
      if (answer) return answer;
      if (!options.refuse) setSaved(next);
    }, []);
    return <ApplicationAudienceFields saved={saved} canManage={options.canManage ?? true} onSave={onSave} />;
  }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter><Harness /></MemoryRouter>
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

  it('shows the companies by name and the departments by company then by name, whatever the order chosen', async () => {
    renderFields({ all_companies: false, company_ids: ['c-2', 'c-1', 'c-3'], department_ids: ['d-2', 'd-3', 'd-4'] });
    await waitFor(() => expect(companiesField().textContent).toBe('Formaggio SRL, Fromage SA, Kaas BV'));
    await waitFor(() => expect(departmentsField().textContent).toBe('Juridique · Formaggio SRL, Finance · Fromage SA, Achats · Kaas BV'));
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

  it('waits for a company when the whole group is unticked, then keeps the departments of that company', async () => {
    const saves = renderFields({ all_companies: true, company_ids: ['c-1', 'c-2', 'c-3'], department_ids: ['d-1', 'd-2'] });
    await waitFor(() => expect(departmentsField().textContent).toContain('Achats'));
    fireEvent.mouseDown(companiesField());
    fireEvent.click(await screen.findByRole('option', { name: WHOLE_GROUP }));
    fireEvent.click(await screen.findByRole('option', { name: 'Fromage SA' }));
    expect(saves).toEqual([]);
    await closeList();
    await waitFor(() => expect(saves).toEqual([{ all_companies: false, company_ids: ['c-1'], department_ids: ['d-1'] }]));
    await waitFor(() => expect(companiesField().textContent).toBe('Fromage SA'));
    expect(screen.queryByText(REQUIRED)).toBeNull();
  });

  it('writes nothing when the list closes without a company: the whole group shows again, with the reason', async () => {
    const saves = renderFields({ all_companies: true, company_ids: ['c-1', 'c-2', 'c-3'], department_ids: ['d-1'] });
    fireEvent.mouseDown(companiesField());
    fireEvent.click(await screen.findByRole('option', { name: WHOLE_GROUP }));
    await waitFor(() => expect(screen.getByText(CHOOSE)).toBeInTheDocument());
    await closeList();
    expect(saves).toEqual([]);
    expect(companiesField().textContent).toBe(WHOLE_GROUP);
    expect(screen.getByRole('status').textContent).toBe(REQUIRED);
    // The reason leaves when the list opens again.
    fireEvent.mouseDown(companiesField());
    await waitFor(() => expect(screen.queryByText(REQUIRED)).toBeNull());
  });

  it('never saves the last company taken off, and replaces it by the next one ticked', async () => {
    const saves = renderFields({ all_companies: false, company_ids: ['c-1'], department_ids: ['d-1'] });
    await waitFor(() => expect(companiesField().textContent).toBe('Fromage SA'));
    fireEvent.mouseDown(companiesField());
    fireEvent.click(await screen.findByRole('option', { name: 'Fromage SA' }));
    await waitFor(() => expect(screen.getByText(CHOOSE)).toBeInTheDocument());
    // Ticked again: back to what is saved, nothing to write.
    fireEvent.click(screen.getByRole('option', { name: 'Fromage SA' }));
    await closeList();
    expect(saves).toEqual([]);
    expect(screen.queryByText(REQUIRED)).toBeNull();
    fireEvent.mouseDown(companiesField());
    fireEvent.click(await screen.findByRole('option', { name: 'Fromage SA' }));
    fireEvent.click(screen.getByRole('option', { name: 'Kaas BV' }));
    await closeList();
    await waitFor(() => expect(saves).toEqual([{ all_companies: false, company_ids: ['c-2'], department_ids: [] }]));
    expect(companiesField().textContent).toBe('Kaas BV');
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

  describe('all and none', () => {
    const ALL = 'labels.all';
    const NONE = 'labels.none';
    const many = Array.from({ length: 40 }, (_, index) => {
      const number = String(index + 1).padStart(2, '0');
      return { id: `m-${number}`, name: `Company ${number}`, item_number: index + 1 };
    });
    // Disabled: no search offers it, and the whole group holds it.
    const DISABLED = { id: 'm-off', name: 'Closed company', item_number: 41 };
    const HELD: ApplicationAudience = { all_companies: true, company_ids: [...many, DISABLED].map((row) => row.id), department_ids: [] };
    const ticked = () => within(screen.getByRole('listbox')).getAllByRole('option').filter((row) => row.getAttribute('aria-selected') === 'true').map((row) => row.textContent);
    /** The companies by pages of 30, as the server reads them. */
    function serveMany() {
      apiGet.mockImplementation(async (url: string, config?: { params?: { ids?: string; q?: string; limit?: number } }) => {
        const params = config?.params ?? {};
        if (url !== '/companies/lookup') return serve([], {});
        if (params.ids) {
          const ids = params.ids.split(',');
          return { data: { items: [...many, DISABLED].filter((row) => ids.includes(row.id)), has_more: false } };
        }
        const found = many.filter((row) => row.name.toLowerCase().includes((params.q ?? '').toLowerCase()));
        return { data: { items: found.slice(0, 30), has_more: found.length > 30 } };
      });
    }

    it('shows every company ticked with the whole group, and unticking one keeps all the others in one save', async () => {
      const saves = renderFields({ all_companies: true, company_ids: ['c-1', 'c-2', 'c-3'], department_ids: ['d-1', 'd-2'] });
      await waitFor(() => expect(departmentsField().textContent).toContain('Kaas BV'));
      fireEvent.mouseDown(companiesField());
      await screen.findByRole('option', { name: 'Kaas BV' });
      expect(ticked()).toEqual(listedNames());
      const before = listedNames();
      fireEvent.click(screen.getByRole('option', { name: 'Kaas BV' }));
      await waitFor(() => expect(saves).toEqual([{ all_companies: false, company_ids: ['c-1', 'c-3'], department_ids: ['d-1'] }]));
      await waitFor(() => expect(ticked()).toEqual(['Fromage SA', 'Formaggio SRL']));
      // No row moves under the pointer.
      expect(listedNames()).toEqual(before);
      await closeList();
      await waitFor(() => expect(companiesField().textContent).toBe('Formaggio SRL, Fromage SA'));
    });

    it('keeps the companies beyond the page read and the disabled ones when one is unticked', async () => {
      serveMany();
      const saves = renderFields(HELD);
      fireEvent.mouseDown(companiesField());
      fireEvent.click(await screen.findByRole('option', { name: 'Company 02' }));
      await waitFor(() => expect(saves).toHaveLength(1));
      expect(saves[0].company_ids).toEqual(HELD.company_ids.filter((id) => id !== 'm-02'));
    });

    it('keeps them all too when the company unticked comes from a search', async () => {
      serveMany();
      const saves = renderFields(HELD);
      fireEvent.mouseDown(companiesField());
      await screen.findByRole('option', { name: 'Company 02' });
      fireEvent.change(search(), { target: { value: 'Company 39' } });
      await waitFor(() => expect(listedNames()).toEqual(['Company 39']));
      fireEvent.click(screen.getByRole('option', { name: 'Company 39' }));
      await waitFor(() => expect(saves).toHaveLength(1));
      expect(saves[0].company_ids).toEqual(HELD.company_ids.filter((id) => id !== 'm-39'));
      // The search cleared, the company unticked is still listed.
      fireEvent.change(search(), { target: { value: '' } });
      await waitFor(() => expect(listedNames()).toContain('Company 01'));
      expect(listedNames()).toContain('Company 39');
      expect(ticked()).not.toContain('Company 39');
    });

    it('chooses the whole group with "All", as its row does', async () => {
      const saves = renderFields({ all_companies: false, company_ids: ['c-1'], department_ids: ['d-1'] });
      await waitFor(() => expect(companiesField().textContent).toBe('Fromage SA'));
      fireEvent.mouseDown(companiesField());
      fireEvent.click(await screen.findByRole('button', { name: ALL }));
      await waitFor(() => expect(saves).toEqual([{ all_companies: true, company_ids: [], department_ids: ['d-1'] }]));
      // Already the whole group: nothing more to write.
      fireEvent.click(screen.getByRole('button', { name: ALL }));
      await closeList();
      expect(saves).toHaveLength(1);
      expect(companiesField().textContent).toBe(WHOLE_GROUP);
    });

    it('ticks every row listed with "All", those beyond the page read too, and keeps them listed after "None"', async () => {
      serveMany();
      const chosen = [...many.slice(1).map((row) => row.id), DISABLED.id];
      const saves = renderFields({ all_companies: false, company_ids: chosen, department_ids: [] });
      await waitFor(() => expect(companiesField()).not.toHaveAttribute('aria-disabled', 'true'));
      fireEvent.mouseDown(companiesField());
      await screen.findByRole('option', { name: 'Company 01' });
      const names = listedNames().slice(1);
      expect(names).toHaveLength(41);
      fireEvent.click(screen.getByRole('button', { name: ALL }));
      await waitFor(() => expect(ticked()).toEqual([WHOLE_GROUP, ...names].map((name) => expect.stringContaining(name!))));
      fireEvent.click(screen.getByRole('button', { name: NONE }));
      await waitFor(() => expect(ticked()).toEqual([]));
      expect(listedNames().slice(1)).toEqual(names);
      expect(saves).toHaveLength(1);
    });

    it('unticks everything with "None", then saves the companies ticked together, with their departments', async () => {
      const saves = renderFields({ all_companies: true, company_ids: ['c-1', 'c-2', 'c-3'], department_ids: ['d-1', 'd-2', 'd-4'] });
      await waitFor(() => expect(departmentsField().textContent).toContain('Kaas BV'));
      fireEvent.mouseDown(companiesField());
      await screen.findByRole('option', { name: 'Kaas BV' });
      fireEvent.click(screen.getByRole('button', { name: NONE }));
      await waitFor(() => expect(ticked()).toEqual([]));
      fireEvent.click(screen.getByRole('option', { name: 'Fromage SA' }));
      fireEvent.click(screen.getByRole('option', { name: 'Kaas BV' }));
      expect(ticked()).toEqual(['Fromage SA', 'Kaas BV']);
      expect(saves).toEqual([]);
      await closeList();
      await waitFor(() => expect(saves).toEqual([{ all_companies: false, company_ids: ['c-1', 'c-2'], department_ids: ['d-1', 'd-2'] }]));
      await waitFor(() => expect(companiesField().textContent).toBe('Fromage SA, Kaas BV'));
    });

    it('writes nothing when the list closes on "None", and says why', async () => {
      const saves = renderFields({ all_companies: false, company_ids: ['c-1', 'c-2'], department_ids: [] });
      await waitFor(() => expect(companiesField().textContent).toBe('Fromage SA, Kaas BV'));
      fireEvent.mouseDown(companiesField());
      fireEvent.click(await screen.findByRole('button', { name: NONE }));
      await closeList();
      expect(saves).toEqual([]);
      expect(companiesField().textContent).toBe('Fromage SA, Kaas BV');
      expect(screen.getByRole('status').textContent).toBe(REQUIRED);
    });

    it('hides both during a search: they act on every company', async () => {
      renderFields({ all_companies: true, company_ids: ['c-1', 'c-2', 'c-3'], department_ids: [] });
      fireEvent.mouseDown(companiesField());
      await screen.findByRole('button', { name: NONE });
      fireEvent.change(search(), { target: { value: 'Kaas' } });
      expect(screen.queryByRole('button', { name: ALL })).toBeNull();
      expect(screen.queryByRole('button', { name: NONE })).toBeNull();
      fireEvent.change(search(), { target: { value: '' } });
      expect(screen.getByRole('button', { name: ALL })).toBeInTheDocument();
    });
  });

  describe('the removal of a company that changes interfaces', () => {
    const REMOVAL: CompanyRemoval = {
      companies: [{ id: 'c-2', name: 'Kaas BV' }],
      items: [
        { type: 'interface', action: 'remove_companies', id: 'i-1', reference: 'INT-1', name: 'Both feed', companies: [{ id: 'c-2', name: 'Kaas BV' }] },
        {
          type: 'interface', action: 'delete', id: 'i-2', reference: 'INT-2', name: 'Armor feed', companies: [{ id: 'c-2', name: 'Kaas BV' }],
          contents: { legs: 2, bindings: 1, mappings: 0, specification: 1 },
        },
      ],
      blockers: [],
      fingerprint: 'fp-1',
    };
    const REMOVE = 'common:buttons.remove';
    const dialog = () => screen.getByRole('dialog');
    async function untickKaas(saved: ApplicationAudience = { all_companies: false, company_ids: ['c-1', 'c-2'], department_ids: [] }, options: Parameters<typeof renderFields>[1] = {}) {
      const saves = renderFields(saved, options);
      await waitFor(() => expect(companiesField().textContent).toBe('Fromage SA, Kaas BV'));
      fireEvent.mouseDown(companiesField());
      fireEvent.click(await screen.findByRole('option', { name: 'Kaas BV' }));
      await closeList();
      return saves;
    }

    it('names what the interfaces lose and what is deleted with its content, each with a link to its page', async () => {
      await untickKaas(undefined, { answer: (fingerprint) => (fingerprint ? undefined : { removal: REMOVAL }) });
      await screen.findByRole('dialog');
      expect(within(dialog()).getByText('workspace.application.removal.title')).toBeInTheDocument();
      expect(within(dialog()).getByText('workspace.application.removal.interface.remove_companies:1')).toBeInTheDocument();
      expect(within(dialog()).getByText('workspace.application.removal.interface.delete:1')).toBeInTheDocument();
      expect(within(dialog()).getByRole('link', { name: 'Both feed' })).toHaveAttribute('href', '/it/interfaces/INT-1/overview');
      const deleted = within(dialog()).getByRole('link', { name: 'Armor feed' });
      expect(deleted).toHaveAttribute('href', '/it/interfaces/INT-2/overview');
      // Only what the deletion takes: the counts that are not zero.
      const row = deleted.closest('li')!.textContent;
      expect(row).toContain('workspace.application.removal.contents.legs:2');
      expect(row).toContain('workspace.application.removal.contents.bindings:1');
      expect(row).toContain('workspace.application.removal.contents.specification:1');
      expect(row).not.toContain('mappings');
      expect(within(dialog()).queryByRole('status')).toBeNull();
    });

    it('confirms with the fingerprint of what it showed, then the field holds the choice', async () => {
      const saves = await untickKaas(undefined, { answer: (fingerprint) => (fingerprint ? undefined : { removal: REMOVAL }) });
      fireEvent.click(await screen.findByRole('button', { name: REMOVE }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(fingerprints).toEqual([undefined, 'fp-1']);
      expect(saves[1]).toEqual(saves[0]);
      await waitFor(() => expect(companiesField().textContent).toBe('Fromage SA'));
    });

    it('lists the items and offers no confirmation to a person who may not delete the interfaces', async () => {
      const blocked: CompanyRemoval = { ...REMOVAL, blockers: [{ code: 'INTERFACE_DELETE_ADMIN_REQUIRED', resource: 'applications', level: 'admin', item_ids: ['i-2'] }] };
      await untickKaas(undefined, { answer: () => ({ removal: blocked }) });
      await screen.findByRole('dialog');
      expect(within(dialog()).getByText('workspace.application.removal.blocked')).toBeInTheDocument();
      expect(within(dialog()).getByRole('link', { name: 'Armor feed' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: REMOVE })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'common:buttons.close' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(fingerprints).toEqual([undefined]);
    });

    it('shows the new thread and says it changed when the server answers with one on confirmation', async () => {
      const moved: CompanyRemoval = { ...REMOVAL, items: REMOVAL.items.slice(0, 1), fingerprint: 'fp-2' };
      await untickKaas(undefined, { answer: (fingerprint) => ({ removal: fingerprint ? moved : REMOVAL }) });
      fireEvent.click(await screen.findByRole('button', { name: REMOVE }));
      await waitFor(() => expect(within(dialog()).getByRole('status').textContent).toBe('workspace.application.removal.changed'));
      expect(within(dialog()).queryByRole('link', { name: 'Armor feed' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: REMOVE }));
      await waitFor(() => expect(fingerprints).toEqual([undefined, 'fp-1', 'fp-2']));
    });

    it('writes nothing on Cancel or Escape, and the field shows the saved companies again', async () => {
      await untickKaas(undefined, { answer: () => ({ removal: REMOVAL }) });
      fireEvent.click(await screen.findByRole('button', { name: 'buttons.cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(companiesField().textContent).toBe('Fromage SA, Kaas BV');
      expect(fingerprints).toEqual([undefined]);

      fireEvent.mouseDown(companiesField());
      fireEvent.click(await screen.findByRole('option', { name: 'Kaas BV' }));
      await closeList();
      fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(companiesField().textContent).toBe('Fromage SA, Kaas BV');
      expect(fingerprints).toEqual([undefined, undefined]);
    });

    it('asks before leaving the whole group by one company, and shows it again on Cancel', async () => {
      renderFields({ all_companies: true, company_ids: ['c-1', 'c-2', 'c-3'], department_ids: [] }, { answer: () => ({ removal: REMOVAL }) });
      fireEvent.mouseDown(companiesField());
      fireEvent.click(await screen.findByRole('option', { name: 'Kaas BV' }));
      await closeList();
      fireEvent.click(await screen.findByRole('button', { name: 'buttons.cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(companiesField().textContent).toBe(WHOLE_GROUP);
      expect(fingerprints).toEqual([undefined]);
    });

    it('shows the whole group again when the person cancels the company chosen in its place', async () => {
      renderFields({ all_companies: true, company_ids: ['c-1', 'c-2'], department_ids: [] }, { answer: () => ({ removal: REMOVAL }) });
      fireEvent.mouseDown(companiesField());
      fireEvent.click(await screen.findByRole('option', { name: WHOLE_GROUP }));
      fireEvent.click(await screen.findByRole('option', { name: 'Fromage SA' }));
      await closeList();
      fireEvent.click(await screen.findByRole('button', { name: 'buttons.cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(companiesField().textContent).toBe(WHOLE_GROUP);
      expect(fingerprints).toEqual([undefined]);
    });
  });
});
