import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';

const navigateMock = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ canEdit: true, canAdmin: true, limited: false }));
const addToRecent = vi.hoisted(() => vi.fn());
const i18nLanguage = vi.hoisted(() => ({ current: 'en' }));

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({
    t: (key: string, params?: { currency?: string; fields?: string }) => (params?.currency ? `${key} ${params.currency}` : params?.fields ? `${key}: ${params.fields}` : key),
    i18n: {
      get language() { return i18nLanguage.current; },
      get resolvedLanguage() { return i18nLanguage.current; },
    },
  }),
}));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => navigateMock,
}));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (_resource: string, level: string) => (level === 'admin' ? auth.canAdmin : auth.canEdit),
    profile: { id: 'user-1' },
    dataAccess: { mode: auth.limited ? 'limited' : 'all', nodes: [] },
  }),
}));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({
  useRecentlyViewed: () => ({ items: [], addToRecent, clearRecent: vi.fn() }),
}));
vi.mock('../../hooks/useCompanyNav', () => ({
  useCompanyNav: () => ({ ids: [], index: 0, total: 0, hasPrev: false, hasNext: false, prevId: null, nextId: null }),
}));
vi.mock('../../hooks/useFreezeState', () => ({
  useFreezeState: () => ({ data: undefined, isLoading: false }),
}));
vi.mock('../../components/history/RecordHistory', () => ({
  default: ({ table, recordId }: { table: string; recordId: string }) => <div>{`${table}:${recordId}`}</div>,
}));

import { markedLabels } from '../../test/missingMarks';
import api from '../../api';
import frMasterData from '../../locales/fr/master-data.json';
import deMasterData from '../../locales/de/master-data.json';
import esMasterData from '../../locales/es/master-data.json';
import enMasterData from '../../locales/en/master-data.json';
import CompanyWorkspacePage from './CompanyWorkspacePage';
import { findCreatedRecordField } from '../../components/workspace/creation/creationFieldFocus';
import { TITLE_FIELD } from '../../test/titleField';

const mocked = api as unknown as {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  patch: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
};

const COMPANY = {
  id: 'co-1',
  name: 'Acme France',
  coa_id: 'coa-fr',
  country_iso: 'FR',
  base_currency: 'EUR',
  city: 'Paris',
  address1: '12 rue Principale',
  address2: null,
  postal_code: '75001',
  state: null,
  reg_number: null,
  vat_number: null,
  notes: 'Main entity',
  status: 'enabled',
  disabled_at: null,
};

const COAS = [
  { id: 'coa-fr', code: 'COA-FR', name: 'French chart', country_iso: 'FR', scope: 'COUNTRY', is_default: true, is_global_default: false },
  { id: 'coa-de', code: 'COA-DE', name: 'German chart', country_iso: 'DE', scope: 'COUNTRY', is_default: true, is_global_default: false },
  { id: 'coa-global', code: 'COA-GL', name: 'Group chart', country_iso: null, scope: 'GLOBAL', is_default: false, is_global_default: true },
];

const Y = new Date().getFullYear();
const metrics: Record<number, Record<string, unknown> | null> = {
  [Y]: { headcount: 50, it_users: 10, turnover: '12.500' },
  [Y + 1]: null,
};

function renderAt(path: string, mode: 'light' | 'dark' = 'light') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme(mode)}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[path]}>
            <Link to="/master-data/companies/co-2/overview">go to co-2</Link>
            <Routes>
              <Route path="/master-data/companies/:id/:tab" element={<CompanyWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
  const result = render(tree());
  return { ...result, renderAgain: () => result.rerender(tree()) };
}

async function pickOption(label: string, typed: string, option: string) {
  const input = await screen.findByLabelText(label);
  fireEvent.change(input, { target: { value: typed } });
  fireEvent.click(await screen.findByRole('option', { name: option }));
}

describe('CompanyWorkspacePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    i18nLanguage.current = 'en';
    auth.canEdit = true;
    auth.canAdmin = true;
    auth.limited = false;
    mocked.get.mockImplementation(async (url: string, config?: { params?: { year?: number } }) => {
      if (url === '/companies/co-1') return { data: COMPANY };
      if (url === '/companies/co-2') return { data: { ...COMPANY, id: 'co-2', name: 'Acme Germany', address1: 'Hauptstrasse 1' } };
      if (url === '/chart-of-accounts') return { data: { items: COAS } };
      if (url === '/company-metrics/co-1') return { data: metrics[config?.params?.year ?? 0] ?? null };
      return { data: { items: [] } };
    });
    mocked.patch.mockImplementation(async (url: string, body: Record<string, unknown>) => (
      url.startsWith('/companies/') ? { data: { ...COMPANY, ...body } } : { data: body }
    ));
  });

  it('has no save or reset button and translated tabs', async () => {
    renderAt('/master-data/companies/co-1/overview');
    await screen.findByText('Acme France');
    expect(screen.queryByRole('button', { name: 'common:buttons.saveChanges' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'common:buttons.reset' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'shared.labels.overview' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'shared.labels.details' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'shared.labels.history' })).toBeInTheDocument();
  });

  it('opens the History tab with the company history, greyed in creation', async () => {
    const history = renderAt('/master-data/companies/co-1/history');
    expect(await screen.findByText('companies:co-1')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'shared.labels.history' })).toHaveAttribute('aria-selected', 'true');
    history.unmount();

    renderAt('/master-data/companies/new/overview');
    expect(await screen.findByPlaceholderText('companies.newCompany')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'shared.labels.history' })).toBeDisabled();
  });

  it('opens the Access tab for an unscoped user administrator', async () => {
    renderAt('/master-data/companies/co-1/access');
    expect(await screen.findByText('admin:dataAccess.accessTab.full')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'shared.labels.access' })).toHaveAttribute('aria-selected', 'true');
  });

  it('hides the Access tab from a limited person', async () => {
    auth.limited = true;
    renderAt('/master-data/companies/co-1/access');
    await screen.findByText('Acme France');
    expect(screen.queryByRole('tab', { name: 'shared.labels.access' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'shared.labels.overview' })).toHaveAttribute('aria-selected', 'true');
  });

  it('replaces a hidden Access route with the overview', async () => {
    auth.limited = true;
    renderAt('/master-data/companies/co-1/access');
    await screen.findByText('Acme France');
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith(
      '/master-data/companies/co-1/overview',
      { replace: true },
    ));
  });

  it('shows the status in the header and saves it from the metadata menu, as a supplier', async () => {
    renderAt('/master-data/companies/co-1/overview');
    fireEvent.click(await screen.findByRole('button', { name: 'companies.status.enabled' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'companies.status.disabled' }));
    await waitFor(() => expect(mocked.patch).toHaveBeenLastCalledWith('/companies/co-1', { status: 'disabled' }));
    fireEvent.click(await screen.findByRole('button', { name: 'companies.status.disabled' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'companies.status.enabled' }));
    await waitFor(() => expect(mocked.patch).toHaveBeenLastCalledWith('/companies/co-1', { status: 'enabled', disabled_at: null }));
  });

  it('shows a read-only user the status without a menu', async () => {
    auth.canEdit = false;
    auth.canAdmin = false;
    renderAt('/master-data/companies/co-1/overview');
    fireEvent.click(await screen.findByRole('button', { name: 'companies.status.enabled' }));
    expect(screen.queryByRole('menuitem', { name: 'companies.status.disabled' })).toBeNull();
  });

  it('saves a name change on blur', async () => {
    renderAt('/master-data/companies/co-1/overview');
    fireEvent.click(await screen.findByText('Acme France'));
    const input = screen.getByDisplayValue('Acme France');
    fireEvent.change(input, { target: { value: 'Acme France SAS' } });
    expect(mocked.patch).not.toHaveBeenCalled();
    fireEvent.blur(input);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/companies/co-1', { name: 'Acme France SAS' }));
  });

  it('shows a refused name under the name', async () => {
    mocked.patch.mockRejectedValueOnce({ response: { data: { message: 'Name refused.' } } });
    renderAt('/master-data/companies/co-1/overview');
    fireEvent.click(await screen.findByText('Acme France'));
    const input = screen.getByDisplayValue('Acme France');
    fireEvent.change(input, { target: { value: 'Other' } });
    fireEvent.blur(input);
    expect(await screen.findByText('Name refused.')).toBeInTheDocument();
    expect(screen.getByText('Other')).toBeInTheDocument();
    // The message under the name is the only alert: no banner repeats it.
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('announces a refused name, ties it to the title and shows it in the readable red of dark mode', async () => {
    mocked.patch.mockRejectedValue({ response: { status: 409, data: { code: 'duplicate', message: 'Another company already has this name.' } } });
    renderAt('/master-data/companies/co-1/overview', 'dark');
    const { kanap } = createAppTheme('dark').palette;
    fireEvent.click(await screen.findByText('Acme France'));
    fireEvent.change(screen.getByDisplayValue('Acme France'), { target: { value: 'acme germany' } });
    fireEvent.blur(screen.getByDisplayValue('acme germany'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('companies.messages.nameTaken');
    expect(alert.id).not.toBe('');
    expect(alert).toHaveStyle({ color: kanap.danger });
    expect(screen.getByRole('button', { name: 'common:buttons.editTitle' })).toHaveAttribute('aria-describedby', alert.id);

    fireEvent.click(screen.getByText('acme germany'));
    const input = screen.getByRole('textbox', { name: 'companies.fields.name' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', screen.getByRole('alert').id);
    expect(input).not.toHaveAttribute('aria-required');
    expect(input).toHaveStyle({ borderBottomColor: kanap.danger });
  });

  it('keeps a duplicate name under the message until the name changes or the edit is cancelled', async () => {
    mocked.patch.mockRejectedValue({ response: { status: 409, data: { code: 'duplicate', message: 'Another company already has this name.' } } });
    renderAt('/master-data/companies/co-1/overview');
    fireEvent.click(await screen.findByText('Acme France'));
    const input = screen.getByDisplayValue('Acme France');
    fireEvent.change(input, { target: { value: 'acme germany' } });
    fireEvent.blur(input);
    expect(await screen.findByText('companies.messages.nameTaken')).toBeInTheDocument();
    expect(screen.getByText('acme germany')).toBeInTheDocument();
    expect(screen.queryByText('Acme France')).toBeNull();

    fireEvent.click(screen.getByText('acme germany'));
    const again = screen.getByDisplayValue('acme germany');
    fireEvent.change(again, { target: { value: 'acme germany 2' } });
    expect(screen.queryByText('companies.messages.nameTaken')).toBeNull();

    fireEvent.keyDown(again, { key: 'Escape' });
    expect(screen.queryByText('companies.messages.nameTaken')).toBeNull();
    expect(screen.getByText('Acme France')).toBeInTheDocument();
  });

  it('saves an address field on blur, and nothing when it is unchanged', async () => {
    renderAt('/master-data/companies/co-1/overview');
    const city = await screen.findByLabelText('companies.fields.city');
    await waitFor(() => expect(city).toHaveValue('Paris'));
    fireEvent.blur(city);
    fireEvent.change(city, { target: { value: ' Lyon ' } });
    fireEvent.blur(city);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/companies/co-1', { city: 'Lyon' }));
    const address2 = screen.getByLabelText('companies.fields.address2');
    fireEvent.change(address2, { target: { value: 'Building B' } });
    fireEvent.blur(address2);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/companies/co-1', { address2: 'Building B' }));
    expect(mocked.patch).toHaveBeenCalledTimes(2);
  });

  it('shows an empty city when the stored city is the starting-company placeholder', async () => {
    mocked.get.mockImplementation(async (url: string, config?: { params?: { year?: number } }) => {
      if (url === '/companies/co-1') return { data: { ...COMPANY, city: 'Unknown' } };
      if (url === '/chart-of-accounts') return { data: { items: COAS } };
      if (url === '/company-metrics/co-1') return { data: metrics[config?.params?.year ?? 0] ?? null };
      return { data: { items: [] } };
    });
    renderAt('/master-data/companies/co-1/overview');
    const city = await screen.findByLabelText('companies.fields.city');
    await waitFor(() => expect(city).toHaveValue(''));
    expect(screen.queryByDisplayValue('Unknown')).toBeNull();
    fireEvent.blur(city);
    expect(await screen.findByText('companies.messages.cityRequired')).toBeInTheDocument();
    expect(city).toHaveValue('');
    expect(mocked.patch).not.toHaveBeenCalled();
  });

  it('refuses an empty city without a request', async () => {
    renderAt('/master-data/companies/co-1/overview');
    const city = await screen.findByLabelText('companies.fields.city');
    await waitFor(() => expect(city).toHaveValue('Paris'));
    fireEvent.change(city, { target: { value: '  ' } });
    fireEvent.blur(city);
    expect(await screen.findByText('companies.messages.cityRequired')).toBeInTheDocument();
    expect(mocked.patch).not.toHaveBeenCalled();
  });

  it('puts the city back when it is cleared, and keeps the message until the next input', async () => {
    renderAt('/master-data/companies/co-1/overview');
    const city = await screen.findByLabelText('companies.fields.city');
    await waitFor(() => expect(city).toHaveValue('Paris'));
    fireEvent.change(city, { target: { value: '  ' } });
    fireEvent.blur(city);
    expect(await screen.findByText('companies.messages.cityRequired')).toBeInTheDocument();
    expect(city).toHaveValue('Paris');
    fireEvent.change(city, { target: { value: 'P' } });
    expect(screen.queryByText('companies.messages.cityRequired')).toBeNull();
    expect(mocked.patch).not.toHaveBeenCalled();
  });

  it('shows a refusal under the field the body names', async () => {
    mocked.patch.mockRejectedValueOnce({ response: { data: { message: 'VAT number refused.', field: 'vat_number' } } });
    renderAt('/master-data/companies/co-1/overview');
    const notes = await screen.findByLabelText('companies.fields.notes');
    fireEvent.change(notes, { target: { value: 'Holding' } });
    fireEvent.blur(notes);
    expect(await screen.findByText('VAT number refused.')).toBeInTheDocument();
    expect(screen.getByLabelText('companies.fields.vatNumber')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('companies.fields.notes')).toHaveAttribute('aria-invalid', 'false');
  });

  it('sends the new country default chart with a country change', async () => {
    renderAt('/master-data/companies/co-1/overview');
    await screen.findByText('Acme France');
    await waitFor(() => expect(screen.getByLabelText('companies.fields.chartOfAccounts')).toHaveValue('COA-FR · French chart'));
    await pickOption('companies.fields.country', 'Germ', 'Germany (DE)');
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/companies/co-1', { country_iso: 'DE', coa_id: 'coa-de' }));
  });

  it('keeps a global chart when the country changes', async () => {
    mocked.get.mockImplementation(async (url: string) => {
      if (url === '/companies/co-1') return { data: { ...COMPANY, coa_id: 'coa-global' } };
      if (url === '/chart-of-accounts') return { data: { items: COAS } };
      return { data: { items: [] } };
    });
    renderAt('/master-data/companies/co-1/overview');
    await waitFor(() => expect(screen.getByLabelText('companies.fields.chartOfAccounts')).toHaveValue('COA-GL · Group chart'));
    await pickOption('companies.fields.country', 'Germ', 'Germany (DE)');
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/companies/co-1', { country_iso: 'DE' }));
  });

  it('saves a currency change on change', async () => {
    renderAt('/master-data/companies/co-1/overview');
    await screen.findByText('Acme France');
    await pickOption('companies.fields.baseCurrency', 'US Dollar', 'USD · US Dollar');
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/companies/co-1', { base_currency: 'USD' }));
  });

  it('declares its notes as the place of the cursor once a company is created', async () => {
    renderAt('/master-data/companies/co-1/overview');
    const notes = await screen.findByLabelText('companies.fields.notes');
    expect(findCreatedRecordField(document.body)).toBe(notes);
  });

  it('declares no description to a person who may not change it', async () => {
    auth.canEdit = false;
    auth.canAdmin = false;
    renderAt('/master-data/companies/co-1/overview');
    await screen.findByLabelText('companies.fields.notes');
    expect(document.querySelector('[data-creation-description]')).toBeNull();
    expect(findCreatedRecordField(document.body)).not.toBe(screen.getByLabelText('companies.fields.notes'));
  });

  it('shows read-only users disabled fields and no title edit', async () => {
    auth.canEdit = false;
    auth.canAdmin = false;
    renderAt('/master-data/companies/co-1/overview');
    const city = await screen.findByLabelText('companies.fields.city');
    expect(city).toBeDisabled();
    expect(screen.getByLabelText('companies.fields.notes')).toBeDisabled();
    expect(screen.getByLabelText('companies.fields.country')).toBeDisabled();
    fireEvent.click(screen.getByText('Acme France'));
    expect(screen.queryByDisplayValue('Acme France')).toBeNull();
  });

  it('drops a late refusal from the company the user has left', async () => {
    let fail: (reason: unknown) => void = () => undefined;
    mocked.patch.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
    renderAt('/master-data/companies/co-1/overview');
    const address1 = await screen.findByLabelText('companies.fields.address1');
    fireEvent.change(address1, { target: { value: '1 Avenue' } });
    fireEvent.blur(address1);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('link', { name: 'go to co-2' }));
    await waitFor(() => expect(screen.getByLabelText('companies.fields.address1')).toHaveValue('Hauptstrasse 1'));
    fail({ response: { data: { message: 'Address refused.' } } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText('Address refused.')).toBeNull();
  });

  it('names the title still to give by its prompt and says it is required, and ties the empty-title message to it', async () => {
    renderAt('/master-data/companies/new/overview');
    const title = screen.getByRole('textbox', { name: 'companies.newCompany' });
    expect(title).toHaveAttribute('aria-required', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('companies.messages.nameRequired');
    expect(title).toHaveAttribute('aria-invalid', 'true');
    expect(title.getAttribute('aria-describedby')).toBe(alert.id);
  });

  it('marks the missing fields on Create, without a sentence under them, and drops each mark once the field has a value', async () => {
    renderAt('/master-data/companies/new/overview');
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: 'Acme' } });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(markedLabels()).toEqual(['companies.fields.city', 'companies.fields.country', 'companies.fields.baseCurrency']);
    expect(screen.getByLabelText('companies.fields.country')).toHaveAttribute('aria-invalid', 'true');
    // A screen reader hears which fields, in screen order; each mark carries an icon named Missing.
    await waitFor(() => expect(screen.getAllByRole('status').map((node) => node.textContent).join('')).toBe(
      'common:creation.missingFields: companies.fields.city, companies.fields.country, companies.fields.baseCurrency',
    ));
    expect(screen.getAllByRole('img', { name: 'common:creation.missingMark' })).toHaveLength(3);
    // The cursor goes to the first one on the screen: the city, in the page before the panel.
    await waitFor(() => expect(screen.getByLabelText('companies.fields.city')).toHaveFocus());
    expect(screen.queryAllByText(/Required$/)).toHaveLength(0);
    expect(mocked.post).not.toHaveBeenCalled();

    // The country brings its currency: both marks go.
    await pickOption('companies.fields.country', 'Germ', 'Germany (DE)');
    expect(markedLabels()).toEqual(['companies.fields.city']);
    expect(screen.getByLabelText('companies.fields.baseCurrency')).toHaveValue('EUR · Euro');

    fireEvent.change(screen.getByLabelText('companies.fields.city'), { target: { value: 'Berlin' } });
    fireEvent.blur(screen.getByLabelText('companies.fields.city'));
    expect(markedLabels()).toEqual([]);
  });

  it('keeps the message under the empty title on Create, the cursor in it, and marks the fields still missing', async () => {
    renderAt('/master-data/companies/new/overview');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(await screen.findByText('companies.messages.nameRequired')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: TITLE_FIELD })).toHaveFocus();
    expect(markedLabels()).toEqual(['companies.fields.city', 'companies.fields.country', 'companies.fields.baseCurrency']);
    expect(screen.queryAllByText(/Required$/).map((el) => el.textContent)).toEqual(['companies.messages.nameRequired']);
  });

  it('marks what is missing on Create, then creates the company once complete, the chart preselected from the country', async () => {
    mocked.post.mockResolvedValue({ data: { ...COMPANY, id: 'co-new', creation_token: 'token-1' } });
    renderAt('/master-data/companies/new/overview?year=2026');
    // The company's own page: country and currency sit in its Properties drawer.
    expect(screen.getByRole('complementary')).toContainElement(screen.getByLabelText('companies.fields.country'));
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(await screen.findByText('companies.messages.nameRequired')).toBeInTheDocument();
    expect(markedLabels()).toEqual(['companies.fields.city', 'companies.fields.country', 'companies.fields.baseCurrency']);
    expect(mocked.post).not.toHaveBeenCalled();

    await waitFor(() => expect(mocked.get).toHaveBeenCalledWith('/chart-of-accounts', expect.anything()));
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: 'Acme Germany' } });
    await pickOption('companies.fields.country', 'Germ', 'Germany (DE)');
    await waitFor(() => expect(screen.getByLabelText('companies.fields.chartOfAccounts')).toHaveValue('COA-DE · German chart'));
    await pickOption('companies.fields.baseCurrency', 'Euro', 'EUR · Euro');
    fireEvent.change(screen.getByLabelText('companies.fields.vatNumber'), { target: { value: 'DE123' } });
    fireEvent.blur(screen.getByLabelText('companies.fields.vatNumber'));
    expect(mocked.post).not.toHaveBeenCalled();
    // The city is the last field the company needs.
    fireEvent.change(screen.getByLabelText('companies.fields.city'), { target: { value: 'Berlin' } });
    // The city gives way to another field of the page.
    fireEvent.blur(screen.getByLabelText('companies.fields.city'), { relatedTarget: screen.getByLabelText('companies.fields.vatNumber') });
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/companies', {
      name: 'Acme Germany',
      coa_id: 'coa-de',
      country_iso: 'DE',
      city: 'Berlin',
      postal_code: null,
      address1: null,
      address2: null,
      reg_number: null,
      vat_number: 'DE123',
      state: null,
      base_currency: 'EUR',
      status: 'enabled',
      disabled_at: null,
      notes: null,
    }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/master-data/companies/co-new/overview?year=2026', { replace: true }));
  });

  it('says another company has the name, under the header title, when a create is refused as a duplicate', async () => {
    mocked.post.mockRejectedValueOnce({ response: { status: 409, data: { code: 'duplicate', message: 'Another company already has this name.' } } });
    renderAt('/master-data/companies/new/overview');
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: 'acme' } });
    await pickOption('companies.fields.country', 'Fran', 'France (FR)');
    await pickOption('companies.fields.baseCurrency', 'Euro', 'EUR · Euro');
    fireEvent.change(screen.getByLabelText('companies.fields.city'), { target: { value: 'Paris' } });
    fireEvent.blur(screen.getByLabelText('companies.fields.city'));
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(await screen.findByText('companies.messages.nameTaken')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: TITLE_FIELD })).toHaveFocus();
    expect(navigateMock).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: 'acme 2' } });
    expect(screen.queryByText('companies.messages.nameTaken')).toBeNull();
  });

  it('shows a create refusal under the field the body names', async () => {
    mocked.post.mockRejectedValueOnce({ response: { data: { message: 'Name already used.', field: 'name' } } });
    renderAt('/master-data/companies/new/overview');
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: 'Acme' } });
    await pickOption('companies.fields.country', 'Fran', 'France (FR)');
    await pickOption('companies.fields.baseCurrency', 'Euro', 'EUR · Euro');
    fireEvent.change(screen.getByLabelText('companies.fields.city'), { target: { value: 'Paris' } });
    fireEvent.blur(screen.getByLabelText('companies.fields.city'));
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(await screen.findByText('Name already used.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: TITLE_FIELD })).toHaveFocus();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('shows a comma in the turnover example for French, German and Spanish', () => {
    expect(frMasterData.companies.placeholders.turnover).toBe('ex. 12,5');
    expect(deMasterData.companies.placeholders.turnover).toBe('z. B. 12,5');
    expect(esMasterData.companies.placeholders.turnover).toBe('p. ej., 12,5');
    expect(enMasterData.companies.placeholders.turnover).toBe('e.g., 12.5');
    expect(enMasterData.companies.fields.turnover).toBe('Turnover (M {{currency}})');
    expect(frMasterData.companies.fields.turnover).toBe("Chiffre d'affaires (M {{currency}})");
    expect(deMasterData.companies.fields.turnover).toBe('Umsatz (Mio. {{currency}})');
    expect(esMasterData.companies.fields.turnover).toBe('Facturación (M {{currency}})');
  });

  it('names the turnover in millions of the company base currency', async () => {
    mocked.get.mockImplementation(async (url: string, config?: { params?: { year?: number } }) => {
      if (url === '/companies/co-1') return { data: { ...COMPANY, base_currency: 'USD' } };
      if (url === '/chart-of-accounts') return { data: { items: COAS } };
      if (url === '/company-metrics/co-1') return { data: metrics[config?.params?.year ?? 0] ?? null };
      return { data: { items: [] } };
    });
    renderAt(`/master-data/companies/co-1/details?year=${Y}`);
    expect(await screen.findByLabelText('companies.fields.turnover USD')).toBeInTheDocument();
  });

  it('reads a comma as the decimal mark when the application is in French', async () => {
    i18nLanguage.current = 'fr';
    renderAt(`/master-data/companies/co-1/details?year=${Y}`);
    const turnover = await screen.findByLabelText('companies.fields.turnover EUR');
    await waitFor(() => expect(turnover).toHaveValue('12,5'));
    expect(turnover).toHaveAttribute('inputmode', 'decimal');
    expect(turnover).not.toHaveAttribute('type', 'number');
    fireEvent.change(turnover, { target: { value: '8,25' } });
    fireEvent.blur(turnover);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith(
      '/company-metrics/co-1', { headcount: 50, it_users: 10, turnover: 8.25 }, { params: { year: Y } },
    ));
  });

  it('saves each metric for the selected year with the stored values of the others', async () => {
    renderAt(`/master-data/companies/co-1/details?year=${Y}`);
    const headcount = await screen.findByLabelText('companies.fields.headcount');
    await waitFor(() => expect(headcount).toHaveValue('50'));
    expect(screen.getByLabelText('companies.fields.turnover EUR')).toHaveValue('12.5');
    fireEvent.change(headcount, { target: { value: '55' } });
    fireEvent.blur(headcount);
    const itUsers = screen.getByLabelText('companies.fields.itUsers');
    fireEvent.change(itUsers, { target: { value: '' } });
    fireEvent.blur(itUsers);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(2));
    expect(mocked.patch).toHaveBeenNthCalledWith(1,
      '/company-metrics/co-1', { headcount: 55, it_users: 10, turnover: 12.5 }, { params: { year: Y } });
    // The second write starts from what the first stored, never from the headcount it replaced.
    expect(mocked.patch).toHaveBeenNthCalledWith(2,
      '/company-metrics/co-1', { headcount: 55, it_users: null, turnover: 12.5 }, { params: { year: Y } });
  });

  it('starts a year without metrics with every field empty', async () => {
    renderAt(`/master-data/companies/co-1/details?year=${Y + 1}`);
    const headcount = await screen.findByLabelText('companies.fields.headcount');
    await waitFor(() => expect(headcount).not.toBeDisabled());
    expect(headcount).toHaveValue('');
    expect(screen.getByLabelText('companies.fields.itUsers')).toHaveValue('');
    // Leaving the empty headcount of an empty year is not an edit: no message, no write.
    fireEvent.focus(headcount);
    fireEvent.blur(headcount);
    expect(screen.queryByText('companies.messages.headcountInvalid')).toBeNull();
    expect(mocked.patch).not.toHaveBeenCalled();
    const turnover = screen.getByLabelText('companies.fields.turnover EUR');
    expect(turnover).toHaveValue('');
    fireEvent.change(turnover, { target: { value: '3.25' } });
    fireEvent.blur(turnover);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith(
      '/company-metrics/co-1', { headcount: 0, it_users: null, turnover: 3.25 }, { params: { year: Y + 1 } },
    ));
  });

  it('says what a valid metric is in plain words', async () => {
    renderAt(`/master-data/companies/co-1/details?year=${Y}`);
    const headcount = await screen.findByLabelText('companies.fields.headcount');
    await waitFor(() => expect(headcount).toHaveValue('50'));
    fireEvent.change(headcount, { target: { value: '' } });
    fireEvent.blur(headcount);
    expect(await screen.findByText('companies.messages.headcountInvalid')).toBeInTheDocument();
    const turnover = screen.getByLabelText('companies.fields.turnover EUR');
    fireEvent.change(turnover, { target: { value: '1.2345' } });
    fireEvent.blur(turnover);
    expect(await screen.findByText('companies.messages.turnoverInvalid')).toBeInTheDocument();
    expect(mocked.patch).not.toHaveBeenCalled();
  });

  it('puts the stored metric back when the typed value is refused, and keeps the message until the next input', async () => {
    renderAt(`/master-data/companies/co-1/details?year=${Y}`);
    const headcount = await screen.findByLabelText('companies.fields.headcount');
    await waitFor(() => expect(headcount).toHaveValue('50'));

    fireEvent.change(headcount, { target: { value: '' } });
    fireEvent.blur(headcount);
    expect(await screen.findByText('companies.messages.headcountInvalid')).toBeInTheDocument();
    expect(headcount).toHaveValue('50');

    fireEvent.change(headcount, { target: { value: '-1' } });
    expect(screen.queryByText('companies.messages.headcountInvalid')).toBeNull();
    fireEvent.blur(headcount);
    expect(await screen.findByText('companies.messages.headcountInvalid')).toBeInTheDocument();
    expect(headcount).toHaveValue('50');

    fireEvent.change(headcount, { target: { value: '12.5' } });
    fireEvent.blur(headcount);
    expect(headcount).toHaveValue('50');
    expect(screen.getByText('companies.messages.headcountInvalid')).toBeInTheDocument();

    const itUsers = screen.getByLabelText('companies.fields.itUsers');
    fireEvent.change(itUsers, { target: { value: '3.2' } });
    fireEvent.blur(itUsers);
    expect(itUsers).toHaveValue('10');
    expect(screen.getByText('companies.messages.itUsersInvalid')).toBeInTheDocument();

    const turnover = screen.getByLabelText('companies.fields.turnover EUR');
    fireEvent.change(turnover, { target: { value: '-4' } });
    fireEvent.blur(turnover);
    expect(turnover).toHaveValue('12.5');
    expect(screen.getByText('companies.messages.turnoverInvalid')).toBeInTheDocument();

    fireEvent.change(turnover, { target: { value: '1.23456' } });
    expect(screen.queryByText('companies.messages.turnoverInvalid')).toBeNull();
    fireEvent.blur(turnover);
    expect(turnover).toHaveValue('12.5');
    expect(screen.getByText('companies.messages.turnoverInvalid')).toBeInTheDocument();
    expect(mocked.patch).not.toHaveBeenCalled();
  });

  it('puts the stored metric back when the server refuses it, and keeps that message until the next input', async () => {
    mocked.patch.mockRejectedValueOnce({ response: { data: { message: 'Metric refused.' } } });
    renderAt(`/master-data/companies/co-1/details?year=${Y}`);
    const headcount = await screen.findByLabelText('companies.fields.headcount');
    await waitFor(() => expect(headcount).toHaveValue('50'));
    fireEvent.change(headcount, { target: { value: '60' } });
    fireEvent.blur(headcount);
    expect(await screen.findByText('Metric refused.')).toBeInTheDocument();
    expect(headcount).toHaveValue('50');
    fireEvent.change(headcount, { target: { value: '61' } });
    expect(screen.queryByText('Metric refused.')).toBeNull();
  });

  function holdPatch() {
    let release: (value: { data: Record<string, unknown> } | PromiseLike<{ data: Record<string, unknown> }>) => void = () => undefined;
    mocked.patch.mockImplementation((url: string, body: Record<string, unknown>) => new Promise((resolve) => {
      release = () => resolve(url.startsWith('/companies/') ? { data: { ...COMPANY, ...body } } : { data: body });
    }));
    return () => release({ data: {} });
  }

  it('shows Saving, then Saved, when leaving a company field saves', async () => {
    const release = holdPatch();
    renderAt('/master-data/companies/co-1/overview');
    const city = await screen.findByLabelText('companies.fields.city');
    await waitFor(() => expect(city).toHaveValue('Paris'));
    fireEvent.blur(city);
    expect(screen.queryByText('common:status.saving')).toBeNull();
    fireEvent.change(city, { target: { value: 'Lyon' } });
    fireEvent.blur(city);
    expect(await screen.findByText('common:status.saving')).toBeInTheDocument();
    release();
    expect(await screen.findByText('common:status.saved')).toBeInTheDocument();
    expect(screen.queryByText('common:status.saving')).toBeNull();
  });

  it('shows Saving, then Saved, when leaving a metric saves', async () => {
    const release = holdPatch();
    renderAt(`/master-data/companies/co-1/details?year=${Y}`);
    const headcount = await screen.findByLabelText('companies.fields.headcount');
    await waitFor(() => expect(headcount).toHaveValue('50'));
    fireEvent.change(headcount, { target: { value: '55' } });
    fireEvent.blur(headcount);
    expect(await screen.findByText('common:status.saving')).toBeInTheDocument();
    release();
    expect(await screen.findByText('common:status.saved')).toBeInTheDocument();
    expect(screen.queryByText('common:status.saving')).toBeNull();
  });

  it('does not show Saved when the save is refused', async () => {
    let rejectPatch: (reason: unknown) => void = () => undefined;
    mocked.patch.mockImplementation(() => new Promise((_resolve, reject) => { rejectPatch = reject; }));
    renderAt('/master-data/companies/co-1/overview');
    const city = await screen.findByLabelText('companies.fields.city');
    await waitFor(() => expect(city).toHaveValue('Paris'));
    fireEvent.change(city, { target: { value: 'Lyon' } });
    fireEvent.blur(city);
    expect(await screen.findByText('common:status.saving')).toBeInTheDocument();
    rejectPatch({ response: { data: { message: 'City refused.' } } });
    expect(await screen.findByText('City refused.')).toBeInTheDocument();
    expect(screen.queryByText('common:status.saved')).toBeNull();
    expect(screen.queryByText('common:status.saving')).toBeNull();
  });

  it('switches year while a metric save is still running', async () => {
    let finish: (value: unknown) => void = () => undefined;
    mocked.patch.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    renderAt(`/master-data/companies/co-1/details?year=${Y}`);
    const headcount = await screen.findByLabelText('companies.fields.headcount');
    await waitFor(() => expect(headcount).toHaveValue('50'));
    fireEvent.change(headcount, { target: { value: '60' } });
    fireEvent.blur(headcount);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('tab', { name: String(Y + 1) }));
    await waitFor(() => expect(screen.getByLabelText('companies.fields.headcount')).not.toBeDisabled());
    expect(screen.getByLabelText('companies.fields.headcount')).toHaveValue('');
    finish({ data: { headcount: 60, it_users: 10, turnover: '12.5' } });
  });

  it('remembers the company in recently viewed', async () => {
    renderAt('/master-data/companies/co-1/overview');
    await screen.findByText('Acme France');
    await waitFor(() => expect(addToRecent).toHaveBeenCalledWith('company', 'co-1', 'Acme France', undefined));
  });

  it('hides delete from someone who is not a companies admin', async () => {
    auth.canAdmin = false;
    renderAt('/master-data/companies/co-1/overview');
    await screen.findByText('Acme France');
    expect(screen.queryByRole('button', { name: 'common:buttons.delete' })).toBeNull();
  });

  it('refuses to delete a company that is in use, and offers no confirmation', async () => {
    mocked.post.mockResolvedValue({
      data: { refused: [{ id: 'co-1', name: 'Acme France', code: 'COMPANY_IN_USE', usages: [{ type: 'contracts', total: 2 }] }] },
    });
    renderAt('/master-data/companies/co-1/overview');
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(mocked.post).toHaveBeenCalledWith('/companies/delete-check', { ids: ['co-1'] });
    expect(within(dialog).getByText('errors:COMPANY_IN_USE')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('button').map((button) => button.textContent).filter(Boolean)).toEqual(['buttons.close']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mocked.delete).not.toHaveBeenCalled();
  });

  it('shows a headcount of zero that is actually stored', async () => {
    metrics[Y + 2] = { headcount: 0, it_users: null, turnover: null };
    renderAt(`/master-data/companies/co-1/details?year=${Y + 2}`);
    const headcount = await screen.findByLabelText('companies.fields.headcount');
    await waitFor(() => expect(headcount).toHaveValue('0'));
    delete metrics[Y + 2];
  });

  it('deletes a company nothing uses, then returns to the list', async () => {
    mocked.post.mockResolvedValue({ data: { refused: [] } });
    mocked.delete.mockResolvedValue({ data: {} });
    renderAt('/master-data/companies/co-1/overview?year=2026');
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('common:delete.cannotUndo')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(mocked.delete).toHaveBeenCalledWith('/companies/co-1'));
    expect(navigateMock).toHaveBeenCalledWith('/master-data/companies?year=2026');
  });

  it('does not load the deleted company again after deleting it', async () => {
    mocked.post.mockResolvedValue({ data: { refused: [] } });
    mocked.delete.mockResolvedValue({ data: {} });
    const { renderAgain } = renderAt('/master-data/companies/co-1/overview');
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    const loadsBefore = mocked.get.mock.calls.filter(([url]) => url === '/companies/co-1').length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/master-data/companies'));
    // The router can keep the page on screen while the list loads: a render then must not reload it.
    renderAgain();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mocked.get.mock.calls.filter(([url]) => url === '/companies/co-1')).toHaveLength(loadsBefore);
  });

  it('does not delete a company when the confirmation is cancelled', async () => {
    mocked.post.mockResolvedValue({ data: { refused: [] } });
    renderAt('/master-data/companies/co-1/overview');
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mocked.delete).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });
});
