import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';

const navigateMock = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ canEdit: true, canAdmin: true, limited: false }));
// A stable `t`: a new one on each render would loop the effects.
const t = vi.hoisted(() => (key: string, options?: Record<string, unknown>) => (
  options?.field ? `${key}:${String(options.field)}` : key
));

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => navigateMock,
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (_resource: string, level: string) => auth.canEdit && (level !== 'admin' || auth.canAdmin),
    profile: { id: 'user-1' },
    dataAccess: auth.limited ? { available: true, mode: 'limited', nodes: [], modules: ['budget'] } : null,
  }),
}));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({
  useRecentlyViewed: () => ({ items: [], addToRecent: vi.fn(), clearRecent: vi.fn() }),
}));
// The shared history: the header button must hand it the contact's table and identifier.
vi.mock('../../components/history/RecordHistory', () => ({
  default: ({ table, recordId }: { table: string; recordId: string }) => (
    <div data-testid="record-history">{`${table}:${recordId}`}</div>
  ),
}));
// The supplier picker searches the API: a stub picks a supplier or clears it.
vi.mock('../../components/fields/SupplierSelect', () => ({
  // One field in the tab order, as the real picker; the buttons only drive the tests.
  default: (props: { label?: string; value: string | null; onChange: (v: string | null) => void; disabled?: boolean; selectedOption?: { item_number?: number | null } | null }) => (
    <div data-testid="supplier-select" data-value={props.value ?? ''} data-disabled={String(!!props.disabled)} data-selected-number={props.selectedOption?.item_number ?? ''}>
      <input aria-label={props.label} value={props.value ?? ''} disabled={props.disabled} readOnly />
      <button type="button" tabIndex={-1} onClick={() => props.onChange('s-2')}>pick supplier</button>
      <button type="button" tabIndex={-1} onClick={() => props.onChange(null)}>clear supplier</button>
    </div>
  ),
}));

import { markedLabels } from '../../test/missingMarks';
import api from '../../api';
import ContactWorkspacePage from './ContactWorkspacePage';
import { findCreatedRecordField } from '../../components/workspace/creation/creationFieldFocus';

const mocked = api as unknown as {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  patch: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
};

const CONTACT = {
  id: 'c-1',
  first_name: 'Alex',
  last_name: 'Martin',
  job_title: 'Account manager',
  email: 'alex@example.com',
  phone: '+33 123456789',
  mobile: null,
  country: null,
  notes: 'Prefers email',
  active: true,
  supplier_id: 's-1',
  supplier_role: 'commercial',
  supplier_name: 'Supplier A',
  supplier_option: { id: 's-1', item_number: 3, name: 'Supplier A', erp_supplier_id: 'SUP-003', status: 'enabled' },
};

let stored: Record<string, unknown>;

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

function renderAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[path]}>
            <LocationProbe />
            <Routes>
              <Route path="/master-data/contacts/:id" element={<ContactWorkspacePage />} />
              <Route path="/master-data/contacts/:id/:tab" element={<ContactWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const lastPatch = () => mocked.patch.mock.calls[mocked.patch.mock.calls.length - 1];

describe('ContactWorkspacePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.canEdit = true;
    auth.canAdmin = true;
    mocked.delete.mockResolvedValue({ data: {} });
    stored = { ...CONTACT };
    mocked.get.mockImplementation(async (url: string) => {
      if (url === '/contacts/c-1') return { data: stored };
      if (url.endsWith('/usages')) return { data: { total: 0, groups: [] } };
      return { data: { items: [] } };
    });
    mocked.patch.mockImplementation(async (_url: string, body: Record<string, unknown>) => {
      const { supplier_name: _name, ...rest } = stored;
      stored = { ...stored, ...body, supplier_name: body.supplier_id === 's-2' ? 'Supplier B' : stored.supplier_name };
      return { data: { ...rest, ...body } };
    });
  });

  it('shows the name as title, the supplier as a link and no save button', async () => {
    renderAt('/master-data/contacts/c-1/overview');
    expect(await screen.findByText('Alex Martin')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Supplier A' })).toHaveAttribute('href', '/master-data/suppliers/SUP-3/overview');
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /reset/i })).toBeNull();
  });

  // The chosen supplier shows its reference (`SUP-3`) in the picker's list, as the others do.
  it("gives the supplier picker the detail's option, reference included", async () => {
    renderAt('/master-data/contacts/c-1/overview');
    expect(await screen.findByText('Alex Martin')).toBeInTheDocument();
    expect(screen.getByTestId('supplier-select')).toHaveAttribute('data-selected-number', '3');
  });

  it('shows the History button in the header and opens the contact history', async () => {
    renderAt('/master-data/contacts/c-1/overview');
    await screen.findByText('Alex Martin');
    // One tab: no History tab, a button beside the title instead.
    expect(screen.queryByRole('tab', { name: 'admin:auditLogs.history.title' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'admin:auditLogs.history.title' }));
    expect(await screen.findByTestId('record-history')).toHaveTextContent('contacts:c-1');
  });

  it('hides delete from someone who is not a contacts admin', async () => {
    auth.canAdmin = false;
    renderAt('/master-data/contacts/c-1/overview');
    await screen.findByText('Alex Martin');
    expect(screen.queryByRole('button', { name: 'common:buttons.delete' })).toBeNull();
  });

  it('deletes a contact after a confirmation that names the links it removes, then returns to the list', async () => {
    renderAt('/master-data/contacts/c-1/overview');
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('contacts.delete.warning')).toBeInTheDocument();
    expect(mocked.post).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(mocked.delete).toHaveBeenCalledWith('/contacts/c-1'));
    expect(navigateMock).toHaveBeenCalledWith('/master-data/contacts');
  });

  it('shows the email as title when the contact has no name', async () => {
    stored = { ...CONTACT, first_name: null, last_name: null };
    renderAt('/master-data/contacts/c-1/overview');
    expect(await screen.findByText('alex@example.com', { selector: 'span' })).toBeInTheDocument();
  });

  it('shows the generic fallback as an empty title when the contact has no name and no email', async () => {
    stored = { ...CONTACT, first_name: null, last_name: null, email: null };
    renderAt('/master-data/contacts/c-1/overview');
    await screen.findByLabelText('contacts.fields.email');
    const title = within(screen.getByRole('button', { name: 'common:buttons.editTitle' })).getByText('contacts.contactFallback');
    expect(getComputedStyle(title).borderBottomStyle).toBe('dashed');
  });

  it('saves first and last name together when focus leaves the title', async () => {
    renderAt('/master-data/contacts/c-1/overview');
    fireEvent.click(await screen.findByText('Alex Martin'));
    const first = screen.getByLabelText('contacts.fields.firstName');
    const last = screen.getByLabelText('contacts.fields.lastName');
    fireEvent.change(first, { target: { value: 'Alexandra' } });
    // Moving from one name to the other saves nothing yet.
    fireEvent.blur(first, { relatedTarget: last });
    expect(mocked.patch).not.toHaveBeenCalled();
    fireEvent.change(last, { target: { value: 'Martin Dupont' } });
    fireEvent.blur(last);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(1));
    expect(lastPatch()).toEqual(['/contacts/c-1', { first_name: 'Alexandra', last_name: 'Martin Dupont' }]);
  });

  it('saves the email and the job title on blur, with nothing sent when unchanged', async () => {
    renderAt('/master-data/contacts/c-1/overview');
    const job = await screen.findByLabelText('contacts.fields.jobTitle');
    await waitFor(() => expect(job).toHaveValue('Account manager'));
    fireEvent.focus(job);
    fireEvent.blur(job);
    expect(mocked.patch).not.toHaveBeenCalled();
    fireEvent.focus(job);
    fireEvent.change(job, { target: { value: 'Sales director' } });
    fireEvent.blur(job);
    await waitFor(() => expect(lastPatch()).toEqual(['/contacts/c-1', { job_title: 'Sales director' }]));

    const email = screen.getByLabelText('contacts.fields.email');
    fireEvent.focus(email);
    fireEvent.change(email, { target: { value: 'alex.martin@example.com' } });
    fireEvent.blur(email);
    await waitFor(() => expect(lastPatch()).toEqual(['/contacts/c-1', { email: 'alex.martin@example.com' }]));
  });

  // First hour of 26.12.4: an old tab sent the email it had read with a phone, and restored it.
  it('leaves an email changed in another tab since the page was read', async () => {
    renderAt('/master-data/contacts/c-1/overview');
    const phone = await screen.findByLabelText('contacts.fields.phone');
    stored = { ...stored, email: 'alex.new@example.com', last_name: 'Durand' };
    fireEvent.focus(phone);
    fireEvent.change(phone, { target: { value: '198765432' } });
    fireEvent.blur(phone);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(1));
    expect(Object.keys(lastPatch()[1])).not.toContain('email');
    expect(lastPatch()[1].phone).toBe('+33 198765432');
    expect(stored.email).toBe('alex.new@example.com');
    await waitFor(() => expect(screen.getByLabelText('contacts.fields.email')).toHaveValue('alex.new@example.com'));
  });

  it('shows an invalid email on the field and saves nothing', async () => {
    renderAt('/master-data/contacts/c-1/overview');
    const email = await screen.findByLabelText('contacts.fields.email');
    await waitFor(() => expect(email).toHaveValue('alex@example.com'));
    fireEvent.focus(email);
    fireEvent.change(email, { target: { value: 'not-an-email' } });
    fireEvent.blur(email);
    expect(await screen.findByText('master-data:contacts.messages.emailInvalid')).toBeInTheDocument();
    expect(mocked.patch).not.toHaveBeenCalled();
    expect(email).toHaveValue('not-an-email');
  });

  it('shows an email another contact has on the field', async () => {
    mocked.patch.mockRejectedValueOnce({ response: { status: 400, data: { code: 'CONTACT_EMAIL_TAKEN', message: 'A contact with this email already exists' } } });
    renderAt('/master-data/contacts/c-1/overview');
    const email = await screen.findByLabelText('contacts.fields.email');
    await waitFor(() => expect(email).toHaveValue('alex@example.com'));
    fireEvent.focus(email);
    fireEvent.change(email, { target: { value: 'taken@example.com' } });
    fireEvent.blur(email);
    expect(await screen.findByText('contacts.messages.emailTaken')).toBeInTheDocument();
  });

  it('refuses a phone number out of format, and saves a valid one with the country of its dial code', async () => {
    stored = { ...CONTACT, phone: null };
    renderAt('/master-data/contacts/c-1/overview');
    const phone = await screen.findByLabelText('contacts.fields.phone');
    const code = screen.getByLabelText('contacts.fields.dialCodeOf:contacts.fields.phone');
    fireEvent.focus(code);
    fireEvent.change(code, { target: { value: '+44' } });
    fireEvent.change(phone, { target: { value: '12' } });
    fireEvent.blur(phone);
    expect(await screen.findByText('master-data:contacts.messages.phoneInvalid')).toBeInTheDocument();
    expect(mocked.patch).not.toHaveBeenCalled();

    fireEvent.focus(phone);
    fireEvent.change(phone, { target: { value: '20 7946 0958' } });
    fireEvent.blur(phone);
    await waitFor(() => expect(lastPatch()).toEqual([
      '/contacts/c-1',
      { phone: '+44 20 7946 0958', country: 'GB' },
    ]));
    await waitFor(() => expect(screen.queryByText('master-data:contacts.messages.phoneInvalid')).toBeNull());
  });

  it('declares its notes as the place of the cursor once a contact is created', async () => {
    renderAt('/master-data/contacts/c-1/overview');
    const notes = await screen.findByLabelText('contacts.fields.notes');
    expect(findCreatedRecordField(document.body)).toBe(notes);
  });

  it('saves the notes after a pause in typing, and at once when focus leaves them', async () => {
    renderAt('/master-data/contacts/c-1/overview');
    const notes = await screen.findByLabelText('contacts.fields.notes');
    await waitFor(() => expect(notes).toHaveValue('Prefers email'));
    fireEvent.focus(notes);
    fireEvent.change(notes, { target: { value: 'Prefers phone' } });
    expect(mocked.patch).not.toHaveBeenCalled();
    await waitFor(() => expect(lastPatch()).toEqual(['/contacts/c-1', { notes: 'Prefers phone' }]), { timeout: 2000 });

    fireEvent.change(notes, { target: { value: 'Prefers phone calls' } });
    fireEvent.blur(notes);
    await waitFor(() => expect(lastPatch()).toEqual(['/contacts/c-1', { notes: 'Prefers phone calls' }]));
  });

  it('saves the status and the contact type from the metadata menus', async () => {
    renderAt('/master-data/contacts/c-1/overview');
    fireEvent.click(await screen.findByRole('button', { name: 'contacts.status.active' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'contacts.status.inactive' }));
    await waitFor(() => expect(lastPatch()).toEqual(['/contacts/c-1', { active: false }]));

    fireEvent.click(screen.getByRole('button', { name: 'contacts.fields.contactType' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'contacts.roles.technical' }));
    await waitFor(() => expect(lastPatch()).toEqual([
      '/contacts/c-1',
      { supplier_role: 'technical' },
    ]));
  });

  it('gives a supplier chosen for a contact without one the default type, in the same save', async () => {
    stored = { ...CONTACT, supplier_id: null, supplier_role: null, supplier_name: null };
    renderAt('/master-data/contacts/c-1/overview');
    expect(await screen.findByText('contacts.metadata.supplierMissing')).toBeInTheDocument();
    // No supplier: no type to choose.
    expect(screen.queryByRole('button', { name: 'contacts.fields.contactType' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'pick supplier' }));
    await waitFor(() => expect(lastPatch()).toEqual([
      '/contacts/c-1',
      { supplier_id: 's-2', supplier_role: 'commercial' },
    ]));
    expect(await screen.findByRole('link', { name: 'Supplier B' })).toBeInTheDocument();
  });

  it('keeps the type of a contact that changes supplier, and clears both together', async () => {
    stored = { ...CONTACT, supplier_role: 'support' };
    renderAt('/master-data/contacts/c-1/overview');
    await screen.findByRole('link', { name: 'Supplier A' });
    fireEvent.click(screen.getByRole('button', { name: 'pick supplier' }));
    await waitFor(() => expect(lastPatch()).toEqual([
      '/contacts/c-1',
      { supplier_id: 's-2', supplier_role: 'support' },
    ]));
    fireEvent.click(screen.getByRole('button', { name: 'clear supplier' }));
    await waitFor(() => expect(lastPatch()).toEqual([
      '/contacts/c-1',
      { supplier_id: null, supplier_role: null },
    ]));
  });

  it('gives the focus back to the type field of the properties after a choice, and Tab goes on to the email', async () => {
    const user = userEvent.setup();
    renderAt('/master-data/contacts/c-1/overview');
    const type = await screen.findByRole('combobox', { name: 'contacts.fields.contactType' });
    type.focus();
    await user.keyboard('{Enter}');
    await user.click(await screen.findByRole('option', { name: 'contacts.roles.support' }));
    await waitFor(() => expect(lastPatch()).toEqual([
      '/contacts/c-1',
      { supplier_role: 'support' },
    ]));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'contacts.fields.contactType' })));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByLabelText('contacts.fields.email'));
  });

  it('flags a supplier stored without a type', async () => {
    stored = { ...CONTACT, supplier_role: null };
    renderAt('/master-data/contacts/c-1/overview');
    expect(await screen.findByText('contacts.metadata.typeMissing')).toBeInTheDocument();
    expect(screen.getByText('contacts.messages.typeRequired')).toBeInTheDocument();
  });

  it('lets an admin whose data access is limited edit the contact, without deleting it', async () => {
    auth.limited = true;
    try {
      renderAt('/master-data/contacts/c-1/overview');
      expect(await screen.findByLabelText('contacts.fields.email')).toBeEnabled();
      expect(screen.queryByRole('button', { name: 'common:buttons.delete' })).toBeNull();
    } finally {
      auth.limited = false;
    }
  });

  it('shows the page read-only without manager access', async () => {
    auth.canEdit = false;
    renderAt('/master-data/contacts/c-1/overview');
    fireEvent.click(await screen.findByText('Alex Martin'));
    expect(screen.queryByLabelText('contacts.fields.firstName')).toBeNull();
    expect(screen.getByLabelText('contacts.fields.email')).toBeDisabled();
  });

  it('opens from the addresses other pages link to', async () => {
    renderAt('/master-data/contacts/c-1');
    expect(await screen.findByText('Alex Martin')).toBeInTheDocument();
  });

  it('sends a former tab address to the contact page', async () => {
    renderAt('/master-data/contacts/c-1/details?sort=last_name%3AASC');
    expect(await screen.findByText('Alex Martin')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/master-data/contacts/c-1/overview');
  });

  it('closes to the list with its sort and filters', async () => {
    renderAt('/master-data/contacts/c-1/overview?sort=last_name%3AASC&q=alex');
    await screen.findByText('Alex Martin');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.close' }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/master-data/contacts?sort=last_name%3AASC&q=alex'));
  });
});

describe('ContactWorkspacePage create', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.canEdit = true;
    mocked.get.mockResolvedValue({ data: { items: [] } });
    mocked.post.mockResolvedValue({ data: { id: 'c-9' } });
  });

  it('shows no History button while creating', async () => {
    renderAt('/master-data/contacts/new/overview');
    expect(screen.queryByRole('button', { name: 'admin:auditLogs.history.title' })).toBeNull();
  });

  it('creates a contact from a supplier with its type once it has its email, then opens it with the way back to the supplier', async () => {
    renderAt('/master-data/contacts/new/overview?supplier_id=s-1&supplier_role=technical&returnTo=/master-data/suppliers/s-1/contacts');
    expect(screen.getByTestId('supplier-select')).toHaveAttribute('data-value', 's-1');
    expect(screen.getByTestId('supplier-select')).toHaveAttribute('data-disabled', 'true');
    // The names alone create nothing: the email is the contact's key.
    fireEvent.change(screen.getByLabelText('contacts.fields.firstName'), { target: { value: 'Sam' } });
    fireEvent.change(screen.getByLabelText('contacts.fields.lastName'), { target: { value: 'Stone' } });
    fireEvent.blur(screen.getByLabelText('contacts.fields.lastName'));
    expect(mocked.post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('contacts.fields.email'), { target: { value: 'sam@example.com' } });
    // The email gives way to another field of the page.
    fireEvent.blur(screen.getByLabelText('contacts.fields.email'), { relatedTarget: screen.getByLabelText('contacts.fields.jobTitle') });
    await waitFor(() => expect(mocked.post).toHaveBeenCalledTimes(1));
    expect(mocked.post.mock.calls[0][1]).toMatchObject({
      email: 'sam@example.com',
      first_name: 'Sam',
      last_name: 'Stone',
      supplier_id: 's-1',
      supplier_role: 'technical',
      active: true,
    });
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith(
      '/master-data/contacts/c-9/overview?returnTo=%2Fmaster-data%2Fsuppliers%2Fs-1%2Fcontacts',
      { replace: true },
    ));
  });

  it('names the suppliers on the way back when it opened from a supplier', async () => {
    renderAt('/master-data/contacts/new/overview?supplier_id=s-1&supplier_role=technical&returnTo=/master-data/suppliers/s-1/contacts');
    const back = within(screen.getByRole('banner')).getByRole('button', { name: 'suppliers.title' });
    expect(within(screen.getByRole('banner')).queryByRole('button', { name: 'contacts.title' })).toBeNull();
    fireEvent.click(back);
    expect(navigateMock).toHaveBeenCalledWith('/master-data/suppliers/s-1/contacts');
  });

  it('gives a supplier chosen on the form the default type', async () => {
    renderAt('/master-data/contacts/new/overview?sort=last_name%3AASC');
    fireEvent.click(screen.getByRole('button', { name: 'pick supplier' }));
    fireEvent.change(screen.getByLabelText('contacts.fields.email'), { target: { value: 'sam@example.com' } });
    // The email gives way to another field of the page.
    fireEvent.blur(screen.getByLabelText('contacts.fields.email'), { relatedTarget: screen.getByLabelText('contacts.fields.jobTitle') });
    await waitFor(() => expect(mocked.post).toHaveBeenCalledTimes(1));
    expect(mocked.post.mock.calls[0][1]).toMatchObject({ supplier_id: 's-2', supplier_role: 'commercial' });
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/master-data/contacts/c-9/overview?sort=last_name%3AASC', { replace: true }));
  });

  it('shows the errors on their fields and creates nothing', async () => {
    renderAt('/master-data/contacts/new/overview');
    fireEvent.change(screen.getByLabelText('contacts.fields.email'), { target: { value: 'sam' } });
    fireEvent.blur(screen.getByLabelText('contacts.fields.email'));
    fireEvent.change(screen.getByLabelText('contacts.fields.mobile'), { target: { value: '12' } });
    fireEvent.blur(screen.getByLabelText('contacts.fields.mobile'));
    // Nothing is checked before Create.
    expect(screen.queryByText('master-data:contacts.messages.emailInvalid')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(await screen.findByText('master-data:contacts.messages.emailInvalid')).toBeInTheDocument();
    expect(screen.getByText('master-data:contacts.messages.phoneInvalid')).toBeInTheDocument();
    expect(mocked.post).not.toHaveBeenCalled();
    // A corrected field loses its error once it is left, as on a saved contact.
    fireEvent.change(screen.getByLabelText('contacts.fields.email'), { target: { value: 'sam@example.com' } });
    fireEvent.blur(screen.getByLabelText('contacts.fields.email'));
    expect(screen.queryByText('master-data:contacts.messages.emailInvalid')).toBeNull();
  });

  it('marks the empty email on Create and puts the cursor in it, with no sentence under it', async () => {
    renderAt('/master-data/contacts/new/overview');
    fireEvent.change(screen.getByLabelText('contacts.fields.firstName'), { target: { value: 'Sam' } });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    await waitFor(() => expect(markedLabels()).toEqual(['contacts.fields.email']));
    await waitFor(() => expect(screen.getByLabelText('contacts.fields.email')).toHaveFocus());
    expect(screen.queryAllByText(/Required$|Invalid$/)).toHaveLength(0);
    expect(mocked.post).not.toHaveBeenCalled();
  });

  it('opens with first and last name to type in the header, and no name fields in the form', () => {
    renderAt('/master-data/contacts/new/overview');
    // One first name and one last name, in the title: the form has none.
    expect(screen.getAllByLabelText('contacts.fields.firstName')).toHaveLength(1);
    expect(screen.getAllByLabelText('contacts.fields.lastName')).toHaveLength(1);
    expect(screen.getByLabelText('contacts.fields.firstName')).toHaveFocus();
    expect(screen.getByLabelText('contacts.fields.firstName')).toHaveAttribute('placeholder', 'contacts.fields.firstName');
    expect(screen.queryByRole('button', { name: 'common:buttons.close' })).toBeNull();
  });

  it('leaves without creating on Cancel, and on Escape with no name typed', () => {
    renderAt('/master-data/contacts/new/overview?sort=last_name%3AASC');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.cancel' }));
    expect(navigateMock).toHaveBeenCalledWith('/master-data/contacts?sort=last_name%3AASC');
    navigateMock.mockClear();
    fireEvent.keyDown(screen.getByLabelText('contacts.fields.firstName'), { key: 'Escape' });
    expect(navigateMock).toHaveBeenCalledWith('/master-data/contacts?sort=last_name%3AASC');
    expect(mocked.post).not.toHaveBeenCalled();
  });

  it('moves through the header name and the fields with Tab, a type chosen from its menu included', async () => {
    const user = userEvent.setup();
    renderAt('/master-data/contacts/new/overview');
    fireEvent.click(screen.getByRole('button', { name: 'pick supplier' }));
    const firstName = screen.getByLabelText('contacts.fields.firstName');
    firstName.focus();
    const expectNext = async (element: HTMLElement) => {
      await user.tab();
      expect(document.activeElement).toBe(element);
    };
    await expectNext(screen.getByLabelText('contacts.fields.lastName'));
    // The fields sit in the contact's Properties drawer, as on a saved contact.
    const type = screen.getByRole('combobox', { name: 'contacts.fields.contactType' });
    type.focus();
    // A choice made in the menu gives the focus back to the field, so Tab goes on from there.
    await user.keyboard('{Enter}');
    await user.click(await screen.findByRole('option', { name: 'contacts.roles.technical' }));
    await waitFor(() => expect(document.activeElement).toBe(type));
    await expectNext(screen.getByLabelText('contacts.fields.email'));
    // The last required field leads to the notes, the contact's free text.
    await expectNext(screen.getByLabelText('contacts.fields.notes'));
    // The other fields follow in the drawer's order.
    screen.getByLabelText('contacts.fields.jobTitle').focus();
    await expectNext(screen.getByLabelText('contacts.fields.dialCodeOf:contacts.fields.phone'));
    await expectNext(screen.getByLabelText('contacts.fields.phone'));
    await expectNext(screen.getByLabelText('contacts.fields.dialCodeOf:contacts.fields.mobile'));
    await expectNext(screen.getByLabelText('contacts.fields.mobile'));
    await expectNext(screen.getByLabelText('companies.fields.country'));
  });

  it('ignores a return address outside the app', async () => {
    renderAt('/master-data/contacts/new/overview?returnTo=//example.com');
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: 'contacts.title' }));
    expect(navigateMock).toHaveBeenCalledWith('/master-data/contacts');
  });
});

describe('ContactWorkspacePage: used by', () => {
  const USAGES = {
    total: 2,
    groups: [
      { type: 'suppliers', total: 1, items: [{ id: 's-1', reference: null, name: 'Supplier A', status: 'enabled', active: true, roles: ['commercial'] }] },
      { type: 'contracts', total: 1, items: [{ id: 'k-1', reference: null, name: 'Support contract', status: 'enabled', active: true, roles: ['support'] }] },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    auth.canEdit = true;
    auth.canAdmin = true;
    mocked.delete.mockResolvedValue({ data: {} });
    stored = { ...CONTACT };
    mocked.get.mockImplementation(async (url: string) => {
      if (url === '/contacts/c-1') return { data: stored };
      if (url === '/contacts/c-1/usages') return { data: USAGES };
      return { data: { items: [] } };
    });
  });

  it('shows the uses under the notes of the overview, with the contact\'s roles', async () => {
    renderAt('/master-data/contacts/c-1/overview');
    const section = await screen.findByRole('region', { name: 'shared.usages.title' });
    const contract = await within(section).findByRole('link', { name: /Support contract/ });
    expect(contract).toHaveAttribute('href', '/ops/contracts/k-1');
    expect(contract).toHaveTextContent('contacts.roles.support');
    expect(screen.getByText('Prefers email').compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'shared.usages.title' })).toBeNull();
  });

  it('scrolls to the section from the header count', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    renderAt('/master-data/contacts/c-1/overview');
    await screen.findByRole('region', { name: 'shared.usages.title' });
    fireEvent.click(await screen.findByRole('button', { name: /shared\.usages\.title.*2/ }));
    expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
  });

  it('shows the new contact type of the supplier in the section once it is saved', async () => {
    let roles = ['commercial'];
    mocked.get.mockImplementation(async (url: string) => {
      if (url === '/contacts/c-1') return { data: stored };
      if (url === '/contacts/c-1/usages') {
        return { data: { ...USAGES, groups: [{ ...USAGES.groups[0], items: [{ ...USAGES.groups[0].items[0], roles }] }, USAGES.groups[1]] } };
      }
      return { data: { items: [] } };
    });
    mocked.patch.mockImplementation(async (_url: string, body: Record<string, unknown>) => {
      stored = { ...stored, ...body };
      roles = [String(body.supplier_role)];
      return { data: stored };
    });
    renderAt('/master-data/contacts/c-1/overview');
    const section = await screen.findByRole('region', { name: 'shared.usages.title' });
    expect(await within(section).findByRole('link', { name: /Supplier A/ })).toHaveTextContent('contacts.roles.commercial');
    fireEvent.click(screen.getByRole('button', { name: 'contacts.fields.contactType' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'contacts.roles.technical' }));
    await waitFor(() => expect(within(section).getByRole('link', { name: /Supplier A/ })).toHaveTextContent('contacts.roles.technical'));
  });

  it('sends the former Used by tab address to the overview', async () => {
    renderAt('/master-data/contacts/c-1/usages');
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/master-data/contacts/c-1/overview'));
  });
});
