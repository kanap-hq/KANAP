import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';

const navigateMock = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ canAdmin: true }));

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => navigateMock,
}));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (_resource: string, level: string) => level !== 'admin' || auth.canAdmin, profile: { id: 'user-1' } }),
}));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../hooks/useDepartmentNav', () => ({
  useDepartmentNav: () => ({ ids: [], index: 0, total: 0, hasPrev: false, hasNext: false, prevId: null, nextId: null }),
}));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({
  useRecentlyViewed: () => ({ items: [], addToRecent: vi.fn(), clearRecent: vi.fn() }),
}));
vi.mock('../../hooks/useFreezeState', () => ({
  useFreezeState: () => ({ data: undefined, isLoading: false }),
}));
vi.mock('../../components/history/RecordHistory', () => ({
  default: ({ table, recordId }: { table: string; recordId: string }) => <div>{`${table}:${recordId}`}</div>,
}));
vi.mock('../../components/fields/CompanySelect', async () => {
  const { useState } = await import('react');
  // Like the real field, it keeps showing a pick until it is drawn again.
  function CompanySelectMock(props: { value: string | null; helperText?: string; onChange: (v: string | null) => void }) {
    const [picked, setPicked] = useState<string | null>(null);
    return (
      <>
        <button type="button" data-shown={picked ?? props.value ?? ''} onClick={() => { setPicked('company-2'); props.onChange('company-2'); }}>pick company</button>
        {props.helperText && <span>{props.helperText}</span>}
      </>
    );
  }
  return { default: CompanySelectMock };
});

import api from '../../api';
import DepartmentWorkspacePage from './DepartmentWorkspacePage';
import { findCreatedRecordField } from '../../components/workspace/creation/creationFieldFocus';
import { TITLE_FIELD } from '../../test/titleField';

const mocked = api as unknown as {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  patch: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
};

const DEPARTMENT = {
  id: 'dep-1',
  name: 'Finance',
  company_id: 'company-1',
  description: 'Accounting',
  status: 'enabled',
  disabled_at: null,
};

const Y = new Date().getFullYear();
const headcounts: Record<number, number> = { [Y]: 5, [Y + 1]: 6 };

function renderAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[path]}>
            <Link to="/master-data/departments/dep-2/overview">go to dep-2</Link>
            <Routes>
              <Route path="/master-data/departments/:id/:tab" element={<DepartmentWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('DepartmentWorkspacePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.canAdmin = true;
    mocked.delete.mockResolvedValue({ data: {} });
    mocked.get.mockImplementation(async (url: string, config?: { params?: { year?: number } }) => {
      if (url === '/departments/dep-1') return { data: DEPARTMENT };
      if (url === '/departments/dep-2') return { data: { ...DEPARTMENT, id: 'dep-2', name: 'Legal', description: 'Contracts' } };
      if (url === '/department-metrics/dep-1') return { data: { headcount: headcounts[config?.params?.year ?? 0] ?? 0 } };
      return { data: { items: [] } };
    });
    mocked.patch.mockImplementation(async (url: string, body: Record<string, unknown>) => (
      url.startsWith('/departments/') ? { data: { ...DEPARTMENT, ...body } } : { data: body }
    ));
  });

  it('has no save or reset button', async () => {
    renderAt('/master-data/departments/dep-1/overview');
    await screen.findByText('Finance');
    expect(screen.queryByRole('button', { name: 'common:buttons.saveChanges' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'common:buttons.reset' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'shared.labels.overview' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'shared.labels.details' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'shared.labels.history' })).toBeInTheDocument();
  });

  it('opens the History tab with the department history, greyed in creation', async () => {
    const history = renderAt('/master-data/departments/dep-1/history');
    expect(await screen.findByText('departments:dep-1')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'shared.labels.history' })).toHaveAttribute('aria-selected', 'true');
    history.unmount();

    renderAt('/master-data/departments/new/overview');
    expect(await screen.findByPlaceholderText('departments.newDepartment')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'shared.labels.history' })).toBeDisabled();
    expect(screen.getByRole('tab', { name: 'shared.labels.details' })).toBeDisabled();
  });

  it('hides delete from someone who is not a departments admin', async () => {
    auth.canAdmin = false;
    renderAt('/master-data/departments/dep-1/overview');
    await screen.findByText('Finance');
    expect(screen.queryByRole('button', { name: 'common:buttons.delete' })).toBeNull();
  });

  it('refuses to delete a department that is in use, and offers no confirmation', async () => {
    mocked.post.mockResolvedValue({
      data: { refused: [{ id: 'dep-1', name: 'Finance', code: 'DEPARTMENT_IN_USE', usages: [{ type: 'budget_lines', total: 3 }] }] },
    });
    renderAt('/master-data/departments/dep-1/overview');
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(mocked.post).toHaveBeenCalledWith('/departments/delete-check', { ids: ['dep-1'] });
    expect(within(dialog).getByText('errors:DEPARTMENT_IN_USE')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('button').map((button) => button.textContent).filter(Boolean)).toEqual(['buttons.close']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mocked.delete).not.toHaveBeenCalled();
  });

  it('deletes a department nothing uses, then returns to the list', async () => {
    mocked.post.mockResolvedValue({ data: { refused: [] } });
    renderAt(`/master-data/departments/dep-1/overview?year=${Y}`);
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('common:delete.cannotUndo')).toBeInTheDocument();
    const loadsBefore = mocked.get.mock.calls.filter(([url]) => url === '/departments/dep-1').length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(mocked.delete).toHaveBeenCalledWith('/departments/dep-1'));
    expect(navigateMock).toHaveBeenCalledWith(`/master-data/departments?year=${Y}`);
    expect(mocked.get.mock.calls.filter(([url]) => url === '/departments/dep-1')).toHaveLength(loadsBefore);
  });

  it('saves a name change on blur', async () => {
    renderAt('/master-data/departments/dep-1/overview');
    fireEvent.click(await screen.findByText('Finance'));
    const input = screen.getByDisplayValue('Finance');
    fireEvent.change(input, { target: { value: 'Finance and control' } });
    expect(mocked.patch).not.toHaveBeenCalled();
    fireEvent.blur(input);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/departments/dep-1', { name: 'Finance and control' }));
  });

  it('says another department has the name, under the name, on a 409 duplicate', async () => {
    mocked.patch.mockRejectedValueOnce({ response: { status: 409, data: { code: 'duplicate', message: 'Taken.' } } });
    renderAt('/master-data/departments/dep-1/overview');
    fireEvent.click(await screen.findByText('Finance'));
    const input = screen.getByDisplayValue('Finance');
    fireEvent.change(input, { target: { value: 'legal' } });
    fireEvent.blur(input);
    expect(await screen.findByText('departments.messages.nameTaken')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('departments.messages.nameTaken');
  });

  it('says another department has the name, under the header title, when a create is refused as a duplicate', async () => {
    mocked.post.mockRejectedValueOnce({ response: { status: 409, data: { code: 'duplicate', message: 'Taken.' } } });
    renderAt('/master-data/departments/new/overview');
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: 'legal' } });
    fireEvent.click(screen.getByRole('button', { name: 'pick company' }));
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(await screen.findByText('departments.messages.nameTaken')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: TITLE_FIELD })).toHaveFocus();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('declares its description as the place of the cursor once a department is created', async () => {
    renderAt('/master-data/departments/dep-1/overview');
    const description = await screen.findByLabelText('departments.fields.description');
    expect(findCreatedRecordField(document.body)).toBe(description);
  });

  it('saves the description on blur', async () => {
    renderAt('/master-data/departments/dep-1/overview');
    const description = await screen.findByLabelText('departments.fields.description');
    fireEvent.change(description, { target: { value: 'Accounting and payroll' } });
    fireEvent.blur(description);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/departments/dep-1', { description: 'Accounting and payroll' }));
  });

  it('saves a company change on change', async () => {
    renderAt('/master-data/departments/dep-1/overview');
    fireEvent.click(await screen.findByRole('button', { name: 'pick company' }));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/departments/dep-1', { company_id: 'company-2' }));
  });

  it('shows the saved company again when a company change is refused', async () => {
    mocked.patch.mockRejectedValueOnce({ response: { status: 400, data: { code: 'DEPARTMENT_MOVE_IN_USE', message: 'In use.', params: { name: 'Finance' } } } });
    renderAt('/master-data/departments/dep-1/overview');
    const field = await screen.findByRole('button', { name: 'pick company' });
    fireEvent.click(field);
    expect(await screen.findByText('errors:DEPARTMENT_MOVE_IN_USE')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'pick company' })).toHaveAttribute('data-shown', 'company-1'));
  });

  it('saves the headcount per year on blur', async () => {
    renderAt(`/master-data/departments/dep-1/details?year=${Y}`);
    const headcount = await screen.findByLabelText('departments.fields.headcount');
    await waitFor(() => expect(headcount).toHaveValue(5));
    fireEvent.change(headcount, { target: { value: '7' } });
    fireEvent.blur(headcount);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith(
      '/department-metrics/dep-1', { headcount: 7 }, { params: { year: Y } },
    ));
    fireEvent.click(screen.getByRole('tab', { name: String(Y + 1) }));
    await waitFor(() => expect(screen.getByLabelText('departments.fields.headcount')).toHaveValue(6));
    const next = screen.getByLabelText('departments.fields.headcount');
    fireEvent.change(next, { target: { value: '9' } });
    fireEvent.blur(next);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith(
      '/department-metrics/dep-1', { headcount: 9 }, { params: { year: Y + 1 } },
    ));
    expect(mocked.patch).toHaveBeenCalledTimes(2);
  });

  it('fills the one company of the workspace, and writes the department only once its name is given (lot A2)', async () => {
    mocked.post.mockResolvedValue({ data: { ...DEPARTMENT, id: 'dep-new', creation_token: 'token-1' } });
    mocked.get.mockImplementation(async (url: string) => {
      if (url === '/companies/lookup') return { data: { items: [{ id: 'company-1', name: 'Fromage SA' }], has_more: false } };
      return { data: { items: [] } };
    });
    renderAt('/master-data/departments/new/overview');
    await waitFor(() => expect(mocked.get).toHaveBeenCalledWith('/companies/lookup', expect.objectContaining({ params: { limit: 2 } })));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mocked.post).not.toHaveBeenCalled();
    const title = screen.getByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(title, { target: { value: 'Legal' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/departments', expect.objectContaining({ name: 'Legal', company_id: 'company-1' })));
    expect(mocked.post).toHaveBeenCalledTimes(1);
  });

  it('creates the department once it has its name and company, then opens it', async () => {
    mocked.post.mockResolvedValue({ data: { ...DEPARTMENT, id: 'dep-new', creation_token: 'token-1' } });
    renderAt('/master-data/departments/new/overview?year=2026');
    const title = screen.getByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(title, { target: { value: 'Legal' } });
    act(() => title.focus());
    // Enter gives the name.
    fireEvent.keyDown(title, { key: 'Enter' });
    expect(mocked.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'pick company' }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/departments', {
      name: 'Legal', company_id: 'company-2', description: null, status: 'enabled', disabled_at: null,
    }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/master-data/departments/dep-new/overview?year=2026', { replace: true }));
  });

  it('changes year on a click made while the headcount save is still running', async () => {
    let finish: (value: unknown) => void = () => undefined;
    mocked.patch.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    renderAt(`/master-data/departments/dep-1/details?year=${Y}`);
    const headcount = await screen.findByLabelText('departments.fields.headcount');
    await waitFor(() => expect(headcount).toHaveValue(5));
    fireEvent.change(headcount, { target: { value: '7' } });
    fireEvent.blur(headcount);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(1));
    const nextYear = screen.getByRole('tab', { name: String(Y + 1) });
    expect(nextYear).not.toBeDisabled();
    fireEvent.click(nextYear);
    await waitFor(() => expect(screen.getByLabelText('departments.fields.headcount')).toHaveValue(6));
    expect(screen.getByLabelText('departments.fields.headcount')).not.toBeDisabled();
    finish({ data: { headcount: 7 } });
    expect(mocked.patch).toHaveBeenCalledWith('/department-metrics/dep-1', { headcount: 7 }, { params: { year: Y } });
  });

  it('says what a valid headcount is in plain words', async () => {
    renderAt(`/master-data/departments/dep-1/details?year=${Y}`);
    const headcount = await screen.findByLabelText('departments.fields.headcount');
    await waitFor(() => expect(headcount).toHaveValue(5));
    fireEvent.change(headcount, { target: { value: '' } });
    fireEvent.blur(headcount);
    expect(await screen.findByText('departments.messages.headcountInvalid')).toBeInTheDocument();
    expect(mocked.patch).not.toHaveBeenCalled();
  });

  it('keeps the headcount disabled after a failed load', async () => {
    mocked.get.mockImplementation(async (url: string) => {
      if (url === '/departments/dep-1') return { data: DEPARTMENT };
      throw { response: { data: { message: 'Metrics unavailable.' } } };
    });
    renderAt(`/master-data/departments/dep-1/details?year=${Y}`);
    expect(await screen.findByText('Metrics unavailable.')).toBeInTheDocument();
    expect(screen.getByLabelText('departments.fields.headcount')).toBeDisabled();
  });

  it('drops a late refusal from the department the user has left', async () => {
    let fail: (reason: unknown) => void = () => undefined;
    mocked.patch.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
    renderAt('/master-data/departments/dep-1/overview');
    const description = await screen.findByLabelText('departments.fields.description');
    fireEvent.change(description, { target: { value: 'Payroll' } });
    fireEvent.blur(description);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('link', { name: 'go to dep-2' }));
    await waitFor(() => expect(screen.getByLabelText('departments.fields.description')).toHaveValue('Contracts'));
    fail({ response: { data: { message: 'Description refused.' } } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText('Description refused.')).toBeNull();
  });

  it('keeps the description the user types while an earlier save lands', async () => {
    let finish: (value: unknown) => void = () => undefined;
    mocked.patch.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    renderAt('/master-data/departments/dep-1/overview');
    const description = await screen.findByLabelText('departments.fields.description');
    fireEvent.focus(description);
    fireEvent.change(description, { target: { value: 'Accounting and' } });
    fireEvent.blur(description);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/departments/dep-1', { description: 'Accounting and' }));
    fireEvent.focus(description);
    fireEvent.change(description, { target: { value: 'Accounting and payroll' } });
    finish({ data: { ...DEPARTMENT, description: 'Accounting and' } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(description).toHaveValue('Accounting and payroll');
    fireEvent.blur(description);
    await waitFor(() => expect(mocked.patch).toHaveBeenLastCalledWith('/departments/dep-1', { description: 'Accounting and payroll' }));
  });

  it('keeps the headcount the user types while an earlier save lands', async () => {
    let finish: (value: unknown) => void = () => undefined;
    mocked.patch.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    renderAt(`/master-data/departments/dep-1/details?year=${Y}`);
    const headcount = await screen.findByLabelText('departments.fields.headcount');
    await waitFor(() => expect(headcount).toHaveValue(5));
    fireEvent.focus(headcount);
    fireEvent.change(headcount, { target: { value: '1' } });
    fireEvent.blur(headcount);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith(
      '/department-metrics/dep-1', { headcount: 1 }, { params: { year: Y } },
    ));
    fireEvent.focus(headcount);
    fireEvent.change(headcount, { target: { value: '12' } });
    finish({ data: { headcount: 1 } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(headcount).toHaveValue(12);
    fireEvent.blur(headcount);
    await waitFor(() => expect(mocked.patch).toHaveBeenLastCalledWith(
      '/department-metrics/dep-1', { headcount: 12 }, { params: { year: Y } },
    ));
  });
});
