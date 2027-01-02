import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import { resetCreationStore } from '../../components/workspace/creation/creationStore';

const stableT = vi.hoisted(() => (key: string) => key);

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: stableT, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: () => true, profile: { id: 'user-1' }, dataAccess: null }),
}));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'fromage' }) }));
vi.mock('../../hooks/useContractNav', () => ({
  useContractNav: () => ({ ids: [], index: 0, total: 0, hasPrev: false, hasNext: false, prevId: null, nextId: null }),
}));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({ useRecentlyViewed: () => ({ addToRecent: vi.fn() }) }));
vi.mock('../../components/MarkdownEditor', () => ({
  default: ({ value, onChange }: { value: string; onChange: (next: string) => void }) => (
    <textarea aria-label="markdown-editor" value={value ?? ''} onChange={(event) => onChange(event.target.value)} />
  ),
}));
// The pickers as plain inputs: what the page does with their values is what is tested here.
vi.mock('../../components/fields/SupplierSelect', () => ({
  default: ({ label, value, onChange }: { label: string; value: string; onChange: (next: string | null) => void }) => (
    <input aria-label={label} value={value} onChange={(event) => onChange(event.target.value || null)} />
  ),
}));
vi.mock('../../components/fields/CompanySelect', () => ({
  default: ({ label, value, onChange }: { label: string; value: string; onChange: (next: string | null) => void }) => (
    <input aria-label={label} value={value} onChange={(event) => onChange(event.target.value || null)} />
  ),
}));
vi.mock('../../components/fields/DateEUField', () => ({
  default: ({ valueYmd, onChangeYmd }: { valueYmd: string; onChangeYmd: (next: string) => void }) => (
    <input aria-label="start-date" value={valueYmd} onChange={(event) => onChangeYmd(event.target.value)} />
  ),
}));

import { markedLabels } from '../../test/missingMarks';
import api from '../../api';
import ContractWorkspacePage from './ContractWorkspacePage';
import { TITLE_FIELD } from '../../test/titleField';
import { PAGE_FIELD, pressInto } from '../../test/creationHold';
import { until } from '../../test/untilShown';

const mocked = api as unknown as Record<'get' | 'post' | 'patch' | 'delete', ReturnType<typeof vi.fn>>;

/** What the server stores for the contract the draft created: the amount is the one sent with it. */
const STORED = {
  id: 'c-new',
  item_number: 7,
  name: 'Oracle support',
  status: 'enabled',
  disabled_at: null,
  company_id: 'co-1',
  supplier_id: 'sup-1',
  owner_user_id: null,
  start_date: '2026-01-01',
  duration_months: 24,
  auto_renewal: true,
  notice_period_months: 0,
  yearly_amount_at_signature: 0,
  currency: 'EUR',
  billing_frequency: 'annual',
  notes: null,
  created_at: '2026-11-12T10:00:00Z',
  updated_at: '2026-11-12T10:00:00Z',
  supplier_name: 'Oracle',
  company_name: 'Fromage & Co',
  owner_name: null,
};

function Where() {
  const location = useLocation();
  return <div data-testid="where">{location.pathname}</div>;
}

function renderNew() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={['/ops/contracts/new/overview']}>
            <Where />
            <Routes>
              <Route path="/ops/contracts/:id/:tab" element={<ContractWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('ContractWorkspacePage typing while the contract is created', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetCreationStore();
    mocked.get.mockImplementation(async (url: string) => {
      if (url === '/currency/settings') return { data: { reportingCurrency: 'EUR', defaultSpendCurrency: 'EUR', allowedCurrencies: ['EUR', 'USD'] } };
      // The server reads the contract by its uuid or its reference alike.
      if (url === '/contracts/c-new' || url === '/contracts/CTR-7') return { data: STORED };
      if (url === '/contracts/c-new/relation-counts') return { data: { budget_lines: 0, relations: 0 } };
      if (url === '/contracts/c-new/tasks') return { data: [] };
      return { data: { items: [] } };
    });
    mocked.patch.mockResolvedValue({ data: {} });
  });

  /** A new contract with every required field given and its write pending: `answer` ends the write. */
  async function startWrite() {
    let answer: (value: unknown) => void = () => undefined;
    mocked.post.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    renderNew();
    const title = screen.getByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(title, { target: { value: 'Oracle support' } });
    fireEvent.blur(title);
    const drawer = screen.getByRole('complementary');
    fireEvent.change(within(drawer).getByLabelText('contracts.fields.supplier'), { target: { value: 'sup-1' } });
    fireEvent.change(within(drawer).getByLabelText('contracts.fields.company'), { target: { value: 'co-1' } });
    fireEvent.change(within(drawer).getByLabelText('start-date'), { target: { value: '2026-01-01' } });
    await waitFor(() => expect(within(drawer).getByRole('combobox', { name: 'contracts.fields.currency' })).toHaveValue('EUR · Euro'));
    const duration = within(drawer).getByRole('textbox', { name: 'contracts.fields.durationMonths' });
    fireEvent.change(duration, { target: { value: '24' } });
    // The duration gives way to another field of the page.
    fireEvent.blur(duration, { relatedTarget: title });
    await waitFor(() => expect(mocked.post).toHaveBeenCalledTimes(1));
    return { drawer, finish: () => act(async () => { answer({ data: { ...STORED, creation_token: 'tok' } }); }) };
  }

  it('keeps the notes typed while the contract is written: same editor, same focus, saved on the new contract', async () => {
    const { finish } = await startWrite();
    // The person goes on to the notes and types a first letter while the contract is written.
    const notes = await screen.findByLabelText('markdown-editor', { selector: PAGE_FIELD });
    pressInto(notes);
    fireEvent.change(notes, { target: { value: 'S' } });
    await finish();
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/ops/contracts/CTR-7/overview'));
    await until(() => { if (!mocked.get.mock.calls.some(([url]) => url === '/contracts/c-new')) throw new Error('contract not read'); });
    // Its tabs read their routes by the uuid.
    await until(() => { if (!mocked.get.mock.calls.some(([url]) => url === '/contracts/c-new/relation-counts')) throw new Error('counts not read'); });

    // The rest of the sentence goes to the same editor, which still has the focus.
    const shown = screen.getByLabelText('markdown-editor', { selector: PAGE_FIELD }) as HTMLTextAreaElement;
    expect(shown === notes).toBe(true);
    expect(document.activeElement === shown).toBe(true);
    fireEvent.change(shown, { target: { value: 'Signed by the CIO' } });
    await until(() => { if (shown.value !== 'Signed by the CIO') throw new Error(`notes show "${shown.value}"`); });
    fireEvent.blur(shown);
    await until(() => { if (!mocked.patch.mock.calls.some(([url, body]) => url === '/contracts/c-new' && body?.notes === 'Signed by the CIO')) throw new Error(`patches: ${JSON.stringify(mocked.patch.mock.calls)}`); });
  });

  /** The contract answers with the name it was last given. */
  function storeNames() {
    let name = STORED.name;
    const read = mocked.get.getMockImplementation() as (url: string) => Promise<unknown>;
    mocked.get.mockImplementation(async (url: string) => (
      url === '/contracts/c-new' || url === '/contracts/CTR-7' ? { data: { ...STORED, name } } : read(url)
    ));
    mocked.patch.mockImplementation(async (_url: string, body: { name?: string }) => {
      name = body.name ?? name;
      return { data: { ...STORED, name } };
    });
  }

  it('saves on the new contract the name given while it was written', async () => {
    storeNames();
    const { finish } = await startWrite();
    const title = screen.getByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(title, { target: { value: 'Oracle licences' } });
    fireEvent.blur(title);
    await finish();
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/ops/contracts/CTR-7/overview'));
    await until(() => { if (!mocked.patch.mock.calls.some(([url, body]) => url === '/contracts/c-new' && body?.name === 'Oracle licences')) throw new Error(`patches: ${JSON.stringify(mocked.patch.mock.calls)}`); });
    expect(mocked.post).toHaveBeenCalledTimes(1);
    await until(() => { screen.getByDisplayValue('Oracle licences'); });
  });

  it('asks for a name when it is emptied while the contract is written, and keeps the name sent', async () => {
    storeNames();
    const { finish } = await startWrite();
    const title = screen.getByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(title, { target: { value: '' } });
    fireEvent.blur(title);
    await finish();
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/ops/contracts/CTR-7/overview'));
    await until(() => { screen.getByText('contracts.messages.nameRequired'); });
    expect(mocked.patch.mock.calls.filter(([, body]) => body && 'name' in body)).toEqual([]);
  });

  it('keeps the amount typed while the contract is written, shows it and saves it on the new contract', async () => {
    let answer: (value: unknown) => void = () => undefined;
    mocked.post.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    renderNew();
    const title = screen.getByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(title, { target: { value: 'Oracle support' } });
    fireEvent.blur(title);
    const drawer = screen.getByRole('complementary');
    fireEvent.change(within(drawer).getByLabelText('contracts.fields.supplier'), { target: { value: 'sup-1' } });
    fireEvent.change(within(drawer).getByLabelText('contracts.fields.company'), { target: { value: 'co-1' } });
    fireEvent.change(within(drawer).getByLabelText('start-date'), { target: { value: '2026-01-01' } });
    await waitFor(() => expect(within(drawer).getByRole('combobox', { name: 'contracts.fields.currency' })).toHaveValue('EUR · Euro'));
    const duration = within(drawer).getByRole('textbox', { name: 'contracts.fields.durationMonths' });
    fireEvent.change(duration, { target: { value: '24' } });
    // The duration gives way to another field of the page.
    fireEvent.blur(duration, { relatedTarget: title });
    await waitFor(() => expect(mocked.post).toHaveBeenCalledTimes(1));

    // The person moves on to the amount while the contract is being written.
    const amount = within(drawer).getByRole('textbox', { name: 'contracts.fields.yearlyAmount' });
    pressInto(amount);
    fireEvent.change(amount, { target: { value: '12000' } });

    await act(async () => { answer({ data: { ...STORED, creation_token: 'tok' } }); });
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/ops/contracts/CTR-7/overview'));

    // The same field still has the focus and what was typed, and the amount is saved on the new contract.
    await waitFor(() => expect(mocked.get).toHaveBeenCalledWith('/contracts/c-new'));
    const shown = within(screen.getByRole('complementary')).getByRole('textbox', { name: 'contracts.fields.yearlyAmount' });
    // Short failure messages: a failed DOM matcher prints the whole page.
    await until(() => { if ((shown as HTMLInputElement).value !== '12000') throw new Error(`amount shows "${(shown as HTMLInputElement).value}"`); });
    expect(shown === amount).toBe(true);
    expect(document.activeElement === shown).toBe(true);
    fireEvent.blur(shown);
    await until(() => { if (!mocked.patch.mock.calls.some(([url, body]) => url === '/contracts/c-new' && body?.yearly_amount_at_signature === 12000)) throw new Error(`patches: ${JSON.stringify(mocked.patch.mock.calls)}`); });
  });

  it('goes from the duration to the notice period on Tab while the contract is written, and saves there what is typed', async () => {
    const user = userEvent.setup();
    let answer: (value: unknown) => void = () => undefined;
    mocked.post.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    renderNew();
    const title = screen.getByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(title, { target: { value: 'Oracle support' } });
    fireEvent.blur(title);
    const drawer = screen.getByRole('complementary');
    fireEvent.change(within(drawer).getByLabelText('contracts.fields.supplier'), { target: { value: 'sup-1' } });
    fireEvent.change(within(drawer).getByLabelText('contracts.fields.company'), { target: { value: 'co-1' } });
    fireEvent.change(within(drawer).getByLabelText('start-date'), { target: { value: '2026-01-01' } });
    await waitFor(() => expect(within(drawer).getByRole('combobox', { name: 'contracts.fields.currency' })).toHaveValue('EUR · Euro'));
    await user.click(within(drawer).getByRole('textbox', { name: 'contracts.fields.durationMonths' }));
    await user.keyboard('24');
    await user.tab();
    await waitFor(() => expect(mocked.post).toHaveBeenCalledTimes(1));
    const notice = within(drawer).getByRole('textbox', { name: 'contracts.fields.noticeMonths' }) as HTMLInputElement;
    expect(document.activeElement === notice).toBe(true);
    await user.keyboard('3');
    await act(async () => { answer({ data: { ...STORED, creation_token: 'tok' } }); });
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/ops/contracts/CTR-7/overview'));
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(document.activeElement === notice).toBe(true);
    await user.tab();
    await until(() => { if (!mocked.patch.mock.calls.some(([url, body]) => url === '/contracts/c-new' && body?.notice_period_months === 3)) throw new Error(`patches: ${JSON.stringify(mocked.patch.mock.calls)}`); });
    expect((screen.getByLabelText('markdown-editor', { selector: PAGE_FIELD }) as HTMLTextAreaElement).value).toBe('');
  });

  it('creates a complete contract on Create and stays on it with Done, which goes back where the creation started', async () => {
    mocked.post.mockResolvedValue({ data: { ...STORED, creation_token: 'tok' } });
    renderNew();
    const drawer = screen.getByRole('complementary');
    fireEvent.change(within(drawer).getByLabelText('contracts.fields.supplier'), { target: { value: 'sup-1' } });
    fireEvent.change(within(drawer).getByLabelText('contracts.fields.company'), { target: { value: 'co-1' } });
    fireEvent.change(within(drawer).getByLabelText('start-date'), { target: { value: '2026-01-01' } });
    await waitFor(() => expect(within(drawer).getByRole('combobox', { name: 'contracts.fields.currency' })).toHaveValue('EUR · Euro'));
    const duration = within(drawer).getByRole('textbox', { name: 'contracts.fields.durationMonths' });
    fireEvent.change(duration, { target: { value: '24' } });
    fireEvent.blur(duration);
    // The name is typed, not yet committed: Create writes the contract.
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: 'Oracle support' } });
    expect(mocked.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/ops/contracts/CTR-7/overview'));
    const done = await screen.findByRole('button', { name: 'common:buttons.done' });
    expect(mocked.post).toHaveBeenCalledTimes(1);

    // A duration emptied on the contract being created comes back: nothing is missing.
    const shown = within(screen.getByRole('complementary')).getByRole('textbox', { name: 'contracts.fields.durationMonths' });
    await until(() => { if ((shown as HTMLInputElement).value !== '24') throw new Error(`duration shows "${(shown as HTMLInputElement).value}"`); });
    fireEvent.change(shown, { target: { value: '' } });
    fireEvent.blur(shown);
    expect((shown as HTMLInputElement).value).toBe('24');
    fireEvent.click(done);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/ops\/contracts$/));
  });

  it('marks what a named contract lacks on Create and puts the cursor in the first field, with no sentence under them', async () => {
    renderNew();
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: 'Oracle support' } });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    await waitFor(() => expect(markedLabels()).toEqual(['contracts.fields.supplier', 'contracts.fields.company', 'contracts.fields.startDate', 'contracts.fields.durationMonths']));
    const drawer = screen.getByRole('complementary');
    await waitFor(() => expect(within(drawer).getByLabelText('contracts.fields.supplier')).toHaveFocus());
    expect(screen.queryAllByText(/Required$/)).toHaveLength(0);
    expect(mocked.post).not.toHaveBeenCalled();
  });
});

