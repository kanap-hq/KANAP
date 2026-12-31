import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';

const t = vi.hoisted(() => (key: string, options?: Record<string, unknown>) => (
  options ? `${key}|${JSON.stringify(options)}` : key
));
const auth = vi.hoisted(() => ({
  admin: true,
  limited: false,
  profileId: 'someone-else',
  tenantAuth: null as null | { sso_provider: string; sso_enabled: boolean },
}));
const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
const put = vi.hoisted(() => vi.fn());
const patch = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme', oidcSignIn: 'Keycloak' }) }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level: string) => (
      resource === 'users' && level === 'admin' ? auth.admin : true
    ),
    profile: { id: auth.profileId },
    tenantAuth: auth.tenantAuth,
    dataAccess: { mode: auth.limited ? 'limited' : 'all', nodes: [] },
  }),
}));
vi.mock('../../api', () => ({ default: { get, post, put, patch, delete: vi.fn() } }));
vi.mock('../../components/notify/NotifyProvider', () => ({ useNotify: () => notify }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../components/fields/CompanySelect', () => ({
  default: (props: { onChange: (id: string | null, company?: { id: string; name: string } | null) => void }) => (
    <button type="button" onClick={() => props.onChange('co-2', { id: 'co-2', name: 'Beta Spain' })}>pick company</button>
  ),
}));
vi.mock('../../components/fields/CostCenterSelect', () => ({
  default: (props: { onChange: (id: string | null, node: unknown) => void }) => (
    <button
      type="button"
      onClick={() => props.onChange('cc-2', { id: 'cc-2', code: 'OPS', name: 'Operations', kind: 'cost_center' })}
    >
      pick cost center
    </button>
  ),
}));
vi.mock('../../hooks/useCostCenterTree', () => ({
  useCostCenterTree: () => ({
    ready: true,
    nodes: [],
    byId: new Map(),
    hasAny: true,
    isError: false,
    descendantIds: () => new Set(),
  }),
}));

import UserDialog from './UserDialog';

const ROLE_ID = '11111111-1111-4111-8111-111111111111';
const ROLE = { id: ROLE_ID, role_name: 'Budget member', role_description: '' };

const USER = {
  id: 'u-1',
  email: 'marta@example.test',
  first_name: 'Marta',
  last_name: 'Ruiz',
  job_title: 'CFO',
  business_phone: '555 0100',
  mobile_phone: '555 0101',
  role_ids: [ROLE_ID],
  roles: [ROLE],
  company_id: null,
  department_id: null,
  status: 'enabled',
  external_auth_provider: null,
};

const PERSON_ACCESS = {
  mode: 'limited',
  nodes: [
    { type: 'company', id: 'co-1', name: 'Alpha Spain', access: 'edit' },
    { type: 'cost_center', id: 'cc-1', name: 'Infrastructure', code: 'INF', kind: 'group', access: 'read' },
  ],
  updated_at: '2026-11-12T10:00:00.000Z',
  updated_by_name: 'Claire Dubois',
  is_administrator: false,
  available: true,
  budget_owner_centers: [{ id: 'cc-9', code: 'FIN', name: 'Finance' }],
};

const PREVIEW = { lines: 312, editable_lines: 280, contracts: 45 };

type DialogProps = React.ComponentProps<typeof UserDialog>;

function renderDialog(props: Partial<DialogProps> = {}) {
  const onClose = props.onClose ?? vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (open: boolean) => (
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter>
            <UserDialog
              mode="edit"
              userId="u-1"
              personName="Marta Ruiz"
              onClose={onClose}
              {...props}
              open={open}
            />
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
  const view = render(tree(props.open ?? true));
  // The same dialog kept mounted, closed or opened again by its parent.
  const setOpen = (open: boolean) => view.rerender(tree(open));
  return { ...view, onClose, setOpen };
}

const saveButton = () => screen.getByRole('button', { name: 'buttons.save' }) as HTMLButtonElement;
const accessBody = {
  mode: 'limited',
  nodes: [
    { type: 'company', id: 'co-1', access: 'read' },
    { type: 'cost_center', id: 'cc-1', access: 'read' },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.admin = true;
  auth.limited = false;
  auth.profileId = 'someone-else';
  auth.tenantAuth = null;
  get.mockImplementation(async (url: string) => {
    if (url === '/users/u-1') return { data: USER };
    if (url === '/users/u-1/roles') return { data: { items: [ROLE] } };
    if (url === '/users/u-1/data-access') return { data: PERSON_ACCESS };
    if (url === '/roles') return { data: { items: [ROLE] } };
    return { data: { items: [] } };
  });
  post.mockResolvedValue({ data: PREVIEW });
  put.mockResolvedValue({ data: PERSON_ACCESS });
  patch.mockResolvedValue({ data: USER });
});

describe('UserDialog tabs', () => {
  it('shows the three tabs to a users administrator and opens on Identity', async () => {
    renderDialog();
    expect(await screen.findByRole('tab', { name: 'users.dialogs.identity' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'users.dialogs.identity',
      'users.actions.dataAccess',
      'auditLogs.history.title',
    ]);
    expect(await screen.findByRole('textbox', { name: 'userForm.fields.email' })).toBeInTheDocument();
  });

  it('reads the history on the first open of its tab only, and keeps it when the tab changes', async () => {
    renderDialog();
    await screen.findByRole('textbox', { name: 'userForm.fields.email' });
    const historyUrl = '/records/users/u-1/history';
    const historyReads = () => get.mock.calls.filter(([url]) => url === historyUrl).length;
    expect(historyReads()).toBe(0);
    fireEvent.click(screen.getByRole('tab', { name: 'auditLogs.history.title' }));
    await waitFor(() => expect(historyReads()).toBe(1));
    expect(screen.getByRole('tabpanel', { name: 'auditLogs.history.title' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'users.dialogs.identity' }));
    fireEvent.click(screen.getByRole('tab', { name: 'auditLogs.history.title' }));
    expect(historyReads()).toBe(1);
    expect(screen.getByRole('button', { name: 'buttons.save' })).toBeDisabled();
  });

  it('opens again on Identity without reading the history when the parent keeps it mounted', async () => {
    const { setOpen } = renderDialog({ initialTab: 'identity' });
    await screen.findByRole('textbox', { name: 'userForm.fields.email' });
    const historyReads = () => get.mock.calls.filter(([url]) => url === '/records/users/u-1/history').length;
    fireEvent.click(screen.getByRole('tab', { name: 'auditLogs.history.title' }));
    await waitFor(() => expect(historyReads()).toBe(1));
    setOpen(false);
    setOpen(true);
    expect(await screen.findByRole('tab', { name: 'users.dialogs.identity' })).toHaveAttribute('aria-selected', 'true');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(historyReads()).toBe(1);
    expect(screen.queryByRole('tabpanel', { name: 'auditLogs.history.title' })).toBeNull();
  });

  describe('last tab used', () => {
    const KEY = 'kanap-record-tab:acme:someone-else:user';
    let store: Record<string, string>;
    beforeEach(() => {
      store = {};
      vi.stubGlobal('localStorage', { getItem: (key: string) => store[key] ?? null, setItem: (key: string, value: string) => { store[key] = value; } });
    });
    afterEach(() => vi.unstubAllGlobals());
    const history = () => screen.findByRole('tab', { name: 'auditLogs.history.title' });

    it('opens the next person on the tab clicked on this one', async () => {
      const { unmount } = renderDialog();
      fireEvent.click(await history());
      expect(store[KEY]).toBe('history');
      unmount();
      renderDialog();
      await waitFor(async () => expect(await history()).toHaveAttribute('aria-selected', 'true'));
    });

    it('opens on the tab asked for, and on Identity when the remembered one is not shown', async () => {
      store[KEY] = 'history';
      const { unmount } = renderDialog({ initialTab: 'access' });
      expect(await screen.findByRole('tab', { name: 'users.actions.dataAccess' })).toHaveAttribute('aria-selected', 'true');
      unmount();
      auth.admin = false;
      renderDialog();
      expect(await screen.findByRole('textbox', { name: 'userForm.fields.email' })).toBeVisible();
      expect(store[KEY]).toBe('history');
    });
  });

  it('has no tab bar in create mode and keeps Save and invite', async () => {
    renderDialog({ mode: 'create', userId: undefined, personName: undefined });
    expect(screen.getByText('users.dialogs.newUser')).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByRole('button', { name: 'users.dialogs.saveAndInvite' })).toBeInTheDocument();
  });

  // Two scroll areas at once (the panel's own and the dialog body's) read as one broken dialog.
  const contentPanel = () => {
    const form = screen.getByRole('dialog').querySelector('form') as HTMLElement;
    const body = [...form.children]
      .find((child) => window.getComputedStyle(child).getPropertyValue('overflow-y') === 'auto') as HTMLElement;
    const email = screen.getByRole('textbox', { name: 'userForm.fields.email' });
    return [...body.children].find((child) => child.contains(email)) as HTMLElement;
  };

  it('bounds its content panel with nothing when it draws no tabs, the dialog body scrolls alone', async () => {
    renderDialog({ mode: 'create', userId: undefined, personName: undefined });
    await screen.findByRole('textbox', { name: 'userForm.fields.email' });
    const style = window.getComputedStyle(contentPanel());
    expect(style.getPropertyValue('max-height')).toBe('none');
    expect(style.getPropertyValue('overflow-y')).toBe('visible');
  });

  it('gives its content panel one height for its tabs, so the dialog does not jump between them', async () => {
    renderDialog();
    await screen.findByRole('textbox', { name: 'userForm.fields.email' });
    const style = window.getComputedStyle(contentPanel());
    expect(style.getPropertyValue('overflow-y')).toBe('auto');
    expect(style.getPropertyValue('scroll-padding-block')).toBe('8px');
    expect(style.getPropertyValue('height')).toBe(`${Math.min(600, window.innerHeight - 260)}px`);
  });

  it('shows the history of the viewer’s own account, without its access', async () => {
    auth.profileId = 'u-1';
    renderDialog();
    expect(await screen.findByRole('textbox', { name: 'userForm.fields.email' })).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['users.dialogs.identity', 'auditLogs.history.title']);
  });

  it('has no tab bar for a limited viewer', async () => {
    auth.limited = true;
    renderDialog();
    expect(await screen.findByRole('textbox', { name: 'userForm.fields.email' })).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('has no tab bar without the users administration', async () => {
    auth.admin = false;
    renderDialog();
    expect(await screen.findByRole('textbox', { name: 'userForm.fields.email' })).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('opens on the Access tab when asked, as the row menu and the administration page do', async () => {
    renderDialog({ initialTab: 'access' });
    expect(await screen.findByRole('tab', { name: 'users.actions.dataAccess' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('Alpha Spain')).toBeInTheDocument();
  });
});

describe('UserDialog validation', () => {
  it('shows no error on a new user until the email is typed, and keeps Save disabled while it is invalid', async () => {
    renderDialog({ mode: 'create', userId: undefined, personName: undefined });
    const email = await screen.findByRole('textbox', { name: 'userForm.fields.email' });
    // Validation on mount used to arrive after the first paint: let that pass before asserting.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(email).toHaveValue('');
    expect(email).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText('validation:required')).not.toBeInTheDocument();
    expect(screen.queryByText('validation:invalidEmail')).not.toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'users.dialogs.saveAndInvite' })).toBeDisabled();

    fireEvent.change(email, { target: { value: 'not-an-email' } });
    await waitFor(() => expect(email).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByText('validation:invalidEmail')).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'users.dialogs.saveAndInvite' })).toBeDisabled();

    fireEvent.change(email, { target: { value: 'ada@example.test' } });
    await waitFor(() => expect(saveButton()).toBeEnabled());
    expect(screen.getByRole('button', { name: 'users.dialogs.saveAndInvite' })).toBeEnabled();
    expect(email).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('shows no error when editing and enables Save after a change', async () => {
    renderDialog();
    const email = await screen.findByRole('textbox', { name: 'userForm.fields.email' });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(email).toHaveValue('marta@example.test');
    expect(email).not.toHaveAttribute('aria-invalid', 'true');
    expect(saveButton()).toBeDisabled();

    fireEvent.change(screen.getByRole('textbox', { name: 'userForm.fields.firstName' }), { target: { value: 'Marta2' } });
    await waitFor(() => expect(saveButton()).toBeEnabled());
    expect(email).not.toHaveAttribute('aria-invalid', 'true');
  });
});

describe('UserDialog save', () => {
  it('opens again on what the server holds after a save, as its parents open it with a new key', async () => {
    // The application's cache keeps a read for 30 seconds (`appQueryClient.ts`).
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const SECOND_ROLE = { id: '22222222-2222-4222-8222-222222222222', role_name: 'Tasks member', role_description: '' };
    const base = get.getMockImplementation()!;
    get.mockImplementation(async (url: string) => (url === '/roles' ? { data: { items: [ROLE, SECOND_ROLE] } } : base(url)));
    const dialog = (opening: number | null) => (
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>
          <KanapDialogProvider>
            <MemoryRouter>
              {opening !== null && (
                <UserDialog key={opening} open mode="edit" userId="u-1" personName="Marta Ruiz" onClose={vi.fn()} />
              )}
            </MemoryRouter>
          </KanapDialogProvider>
        </ThemeProvider>
      </QueryClientProvider>
    );
    const view = render(dialog(1));
    const firstName = await screen.findByRole('textbox', { name: 'userForm.fields.firstName' });
    fireEvent.change(firstName, { target: { value: 'Marta2' } });
    await waitFor(() => expect(saveButton()).toBeEnabled());
    // The server now holds the new name and a second role.
    get.mockImplementation(async (url: string) => {
      if (url === '/users/u-1') return { data: { ...USER, first_name: 'Marta2', role_ids: [ROLE_ID, SECOND_ROLE.id] } };
      if (url === '/users/u-1/roles') return { data: { items: [ROLE, SECOND_ROLE] } };
      if (url === '/users/u-1/data-access') return { data: PERSON_ACCESS };
      if (url === '/roles') return { data: { items: [ROLE, SECOND_ROLE] } };
      return { data: { items: [] } };
    });
    fireEvent.click(saveButton());
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    view.rerender(dialog(null));
    view.rerender(dialog(2));
    // The reopened dialog has read the person again: a short wait, then what it shows.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(screen.getByRole('textbox', { name: 'userForm.fields.firstName' })).toHaveValue('Marta2');
    // The roles shown are those the server holds, never those of the first opening.
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'userForm.fields.roles' })).toHaveTextContent('Budget member, Tasks member'));
  });

  it('saves only the identity when only it changed', async () => {
    renderDialog();
    const firstName = await screen.findByRole('textbox', { name: 'userForm.fields.firstName' });
    fireEvent.change(firstName, { target: { value: 'Marta2' } });
    await waitFor(() => expect(saveButton()).toBeEnabled());
    fireEvent.click(saveButton());
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/users/u-1', expect.objectContaining({ first_name: 'Marta2' })));
    expect(put).not.toHaveBeenCalledWith('/users/u-1/roles', expect.anything());
    expect(put).not.toHaveBeenCalledWith('/users/u-1/data-access', expect.anything());
  });

  it.each(['contact', 'invited', 'enabled', 'disabled'])('leaves out the roles and the status nobody touched (%s)', async (status) => {
    get.mockImplementation(async (url: string) => {
      if (url === '/users/u-1') return { data: { ...USER, status } };
      if (url === '/users/u-1/roles') return { data: { items: [ROLE] } };
      if (url === '/roles') return { data: { items: [ROLE] } };
      return { data: { items: [] } };
    });
    renderDialog();
    fireEvent.change(await screen.findByRole('textbox', { name: 'userForm.fields.firstName' }), { target: { value: 'Marta2' } });
    await waitFor(() => expect(saveButton()).toBeEnabled());
    fireEvent.click(saveButton());
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch.mock.calls[0][1]).toMatchObject({ first_name: 'Marta2' });
    expect(patch.mock.calls[0][1]).not.toHaveProperty('status');
    expect(patch.mock.calls[0][1]).not.toHaveProperty('role_ids');
  });

  it('sends the roles the administrator changed, with the profile in one request', async () => {
    const SECOND_ROLE = { id: '22222222-2222-4222-8222-222222222222', role_name: 'Tasks member', role_description: '' };
    get.mockImplementation(async (url: string) => {
      if (url === '/users/u-1') return { data: USER };
      if (url === '/users/u-1/roles') return { data: { items: [ROLE] } };
      if (url === '/roles') return { data: { items: [ROLE, SECOND_ROLE] } };
      return { data: { items: [] } };
    });
    renderDialog();
    const roles = await screen.findByRole('combobox', { name: 'userForm.fields.roles' });
    await waitFor(() => expect(roles).toHaveTextContent('Budget member'));
    fireEvent.keyDown(roles, { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: /Tasks member/ }));
    // Closes the list: the rest of the dialog is hidden from assistive technology while it is open.
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(saveButton()).toBeEnabled());
    fireEvent.click(saveButton());
    // A refusal of the profile or of the roles writes neither.
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/users/u-1', expect.objectContaining({ role_ids: [ROLE_ID, SECOND_ROLE.id] })));
    expect(patch.mock.calls[0][1]).not.toHaveProperty('status');
  });

  it('leaves the roles out of the save when they could not be read', async () => {
    get.mockImplementation(async (url: string) => {
      if (url === '/users/u-1') return { data: USER };
      if (url === '/users/u-1/roles') throw new Error('roles unavailable');
      if (url === '/users/u-1/data-access') return { data: PERSON_ACCESS };
      if (url === '/roles') return { data: { items: [ROLE] } };
      return { data: { items: [] } };
    });
    renderDialog();
    const firstName = await screen.findByRole('textbox', { name: 'userForm.fields.firstName' });
    expect(screen.getByRole('combobox', { name: 'userForm.fields.roles' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.change(firstName, { target: { value: 'Marta2' } });
    await waitFor(() => expect(saveButton()).toBeEnabled());
    fireEvent.click(saveButton());
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/users/u-1', expect.objectContaining({ first_name: 'Marta2' })));
    expect(patch.mock.calls[0][1]).not.toHaveProperty('role_ids');
    expect(put).not.toHaveBeenCalledWith('/users/u-1/roles', expect.anything());
  });

  it('saves only the access when only it changed', async () => {
    renderDialog({ initialTab: 'access' });
    await screen.findByText('Alpha Spain');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'admin:dataAccess.accessLabel|{"name":"Alpha Spain"}' }));
    fireEvent.click(screen.getByRole('option', { name: 'admin:dataAccess.access.read' }));
    await waitFor(() => expect(saveButton()).toBeEnabled());
    fireEvent.click(saveButton());
    await waitFor(() => expect(put).toHaveBeenCalledWith('/users/u-1/data-access', accessBody));
    expect(patch).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalledWith('/users/u-1/roles', expect.anything());
  });

  it('saves both when both changed', async () => {
    const calls: string[] = [];
    patch.mockImplementation(async (url: string) => {
      calls.push(`patch ${url}`);
      return { data: USER };
    });
    put.mockImplementation(async (url: string) => {
      calls.push(`put ${url}`);
      return { data: url.endsWith('/data-access') ? PERSON_ACCESS : { items: [ROLE] } };
    });

    renderDialog();
    const firstName = await screen.findByRole('textbox', { name: 'userForm.fields.firstName' });
    fireEvent.change(firstName, { target: { value: 'Marta2' } });
    fireEvent.click(screen.getByRole('tab', { name: 'users.actions.dataAccess' }));
    await screen.findByText('Alpha Spain');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'admin:dataAccess.accessLabel|{"name":"Alpha Spain"}' }));
    fireEvent.click(screen.getByRole('option', { name: 'admin:dataAccess.access.read' }));
    fireEvent.click(screen.getByRole('tab', { name: 'users.dialogs.identity' }));
    await waitFor(() => expect(saveButton()).toBeEnabled());
    fireEvent.click(saveButton());

    await waitFor(() => expect(calls).toEqual([
      'patch /users/u-1',
      'put /users/u-1/data-access',
    ]));
  });

  it('keeps the unsaved values of both tabs when switching', async () => {
    renderDialog();
    const firstName = await screen.findByRole('textbox', { name: 'userForm.fields.firstName' });
    fireEvent.change(firstName, { target: { value: 'Marta2' } });
    fireEvent.click(screen.getByRole('tab', { name: 'users.actions.dataAccess' }));
    await screen.findByText('Alpha Spain');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'admin:dataAccess.accessLabel|{"name":"Alpha Spain"}' }));
    fireEvent.click(screen.getByRole('option', { name: 'admin:dataAccess.access.read' }));

    fireEvent.click(screen.getByRole('tab', { name: 'users.dialogs.identity' }));
    expect(screen.getByRole('textbox', { name: 'userForm.fields.firstName' })).toHaveValue('Marta2');
    fireEvent.click(screen.getByRole('tab', { name: 'users.actions.dataAccess' }));
    expect(screen.getByRole('combobox', { name: 'admin:dataAccess.accessLabel|{"name":"Alpha Spain"}' }))
      .toHaveTextContent('admin:dataAccess.access.read');
  });

  it('switches to the Access tab on an access error and keeps the dialog open', async () => {
    put.mockImplementation(async (url: string) => {
      if (url === '/users/u-1/data-access') {
        throw {
          response: {
            status: 409,
            data: { code: 'DATA_ACCESS_UNAVAILABLE', message: 'Data-scoped access is unavailable.' },
          },
        };
      }
      return { data: { items: [ROLE] } };
    });

    const { onClose } = renderDialog();
    const firstName = await screen.findByRole('textbox', { name: 'userForm.fields.firstName' });
    fireEvent.change(firstName, { target: { value: 'Marta2' } });
    fireEvent.click(screen.getByRole('tab', { name: 'users.actions.dataAccess' }));
    await screen.findByText('Alpha Spain');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'admin:dataAccess.accessLabel|{"name":"Alpha Spain"}' }));
    fireEvent.click(screen.getByRole('option', { name: 'admin:dataAccess.access.read' }));
    fireEvent.click(screen.getByRole('tab', { name: 'users.dialogs.identity' }));
    await waitFor(() => expect(saveButton()).toBeEnabled());
    fireEvent.click(saveButton());

    expect(await screen.findByText(/errors:DATA_ACCESS_UNAVAILABLE/)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'users.actions.dataAccess' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('users.dialogs.editUser')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('lets Cancel discard both sides', async () => {
    const { onClose } = renderDialog();
    const firstName = await screen.findByRole('textbox', { name: 'userForm.fields.firstName' });
    fireEvent.change(firstName, { target: { value: 'Marta2' } });
    fireEvent.click(screen.getByRole('button', { name: 'buttons.cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });
});

describe('UserDialog rights of the reader', () => {
  const HELD_HIGH = { id: '22222222-2222-4222-8222-222222222222', role_name: 'Finance lead', role_description: '', grantable: false };
  const OTHER_HIGH = { id: '33333333-3333-4333-8333-333333333333', role_name: 'Treasury lead', role_description: '', grantable: false };

  it('shows a person with more rights than the reader without a way to change them', async () => {
    get.mockImplementation(async (url: string) => {
      if (url === '/users/u-1') return { data: { ...USER, above_own_rights: true } };
      if (url === '/users/u-1/roles') return { data: { items: [ROLE] } };
      if (url === '/roles') return { data: { items: [ROLE] } };
      return { data: { items: [] } };
    });
    renderDialog();
    const email = await screen.findByRole('textbox', { name: 'userForm.fields.email' });
    expect(email).toBeDisabled();
    expect(screen.getByRole('textbox', { name: 'userForm.fields.firstName' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'userForm.fields.roles' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('users.dialogs.viewUser')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'buttons.save' })).toBeNull();
    expect(screen.getByRole('button', { name: 'common:buttons.close' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'users.actions.dataAccess' })).toBeNull();
    // The history only reads: it is shown for a person above the reader's rights too.
    fireEvent.click(screen.getByRole('tab', { name: 'auditLogs.history.title' }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/records/users/u-1/history', expect.anything()));
  });

  it('offers only the roles the reader may give, and keeps those the person holds', async () => {
    get.mockImplementation(async (url: string) => {
      if (url === '/users/u-1') return { data: { ...USER, above_own_rights: false } };
      if (url === '/users/u-1/roles') return { data: { items: [ROLE, HELD_HIGH] } };
      if (url === '/roles') return { data: { items: [{ ...ROLE, grantable: true }, HELD_HIGH, OTHER_HIGH] } };
      return { data: { items: [] } };
    });
    renderDialog();
    const roles = await screen.findByRole('combobox', { name: 'userForm.fields.roles' });
    await waitFor(() => expect(roles).toHaveTextContent('Budget member, Finance lead'));
    fireEvent.keyDown(roles, { key: 'ArrowDown' });
    const option = (name: string) => screen.getByRole('option', { name: new RegExp(name) });
    expect(option('Treasury lead')).toHaveAttribute('aria-disabled', 'true');
    expect(option('Finance lead')).not.toHaveAttribute('aria-disabled', 'true');
    expect(option('Budget member')).not.toHaveAttribute('aria-disabled', 'true');
  });
});

describe('UserDialog save of the fields the Microsoft directory writes', () => {
  const DIRECTORY_FIELDS = ['first_name', 'last_name', 'job_title', 'business_phone', 'mobile_phone'];
  // 59 characters: more than the form holds (50), so the form reads it as empty.
  const LONG_PHONE = '+33 1 23 45 67 89 extension 1234 switchboard reception desk';

  async function saveStatusChange(account: Record<string, unknown>) {
    get.mockImplementation(async (url: string) => {
      if (url === '/users/u-1') return { data: account };
      if (url === '/users/u-1/roles') return { data: { items: [ROLE] } };
      if (url === '/roles') return { data: { items: [ROLE] } };
      return { data: { items: [] } };
    });
    renderDialog();
    await screen.findByRole('textbox', { name: 'userForm.fields.firstName' });
    fireEvent.click(await screen.findByLabelText('userForm.fields.enabled'));
    await waitFor(() => expect(saveButton()).toBeEnabled());
    fireEvent.click(saveButton());
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    return patch.mock.calls[0][1] as Record<string, unknown>;
  }

  it('leaves them out for an account of the directory, even a phone the form cannot hold', async () => {
    auth.tenantAuth = { sso_provider: 'entra', sso_enabled: true };
    const sent = await saveStatusChange({ ...USER, external_auth_provider: 'entra', business_phone: LONG_PHONE });
    expect(sent.status).toBe('disabled');
    for (const field of DIRECTORY_FIELDS) expect(sent, field).not.toHaveProperty(field);
  });

  it('still sends them for a local account', async () => {
    const sent = await saveStatusChange({ ...USER });
    expect(sent.status).toBe('disabled');
    for (const field of DIRECTORY_FIELDS) expect(sent, field).toHaveProperty(field);
  });
});

describe('UserDialog save and invite', () => {
  const email = 'julie.martin@example.com';
  const confirmText = `users.messages.inviteConfirm|{"count":1,"email":"${email}"}`;

  async function askToInvite() {
    renderDialog({ mode: 'create', userId: undefined, personName: undefined });
    fireEvent.change(screen.getByRole('textbox', { name: 'userForm.fields.email' }), {
      target: { value: email },
    });
    const invite = screen.getByRole('button', { name: 'users.dialogs.saveAndInvite' });
    await waitFor(() => expect(invite).toBeEnabled());
    fireEvent.click(invite);
    const message = await screen.findByText(confirmText);
    const dialog = message.closest('[role="dialog"]');
    if (!dialog) throw new Error('confirmation dialog missing');
    return dialog as HTMLElement;
  }

  it('asks before saving and sends nothing when cancelled', async () => {
    const dialog = await askToInvite();
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.cancel' }));
    await waitFor(() => expect(screen.queryByText(confirmText)).not.toBeInTheDocument());
    expect(post).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
    expect(screen.getByText('users.dialogs.newUser')).toBeInTheDocument();
  });

  it('creates the user and sends the invitation after confirmation', async () => {
    post.mockImplementation(async (url: string) => (
      url === '/users' ? { data: { id: 'new-1' } } : { data: {} }
    ));
    const dialog = await askToInvite();
    fireEvent.click(within(dialog).getByRole('button', { name: 'users.actions.sendInvite' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/users/new-1/invite'));
    expect(post).toHaveBeenCalledWith('/users', expect.objectContaining({ email }));
    const urls = post.mock.calls.map((call: unknown[]) => call[0]);
    expect(urls.indexOf('/users')).toBeGreaterThanOrEqual(0);
    expect(urls.indexOf('/users')).toBeLessThan(urls.indexOf('/users/new-1/invite'));
    await waitFor(() => expect(notify).toHaveBeenCalledWith({ message: `users.messages.inviteSentOne|${JSON.stringify({ email })}` }));
  });

  it('creates the person and their roles in one request', async () => {
    post.mockImplementation(async (url: string) => (
      url === '/users' ? { data: { id: 'new-1' } } : { data: {} }
    ));
    const { onClose } = renderDialog({ mode: 'create', userId: undefined, personName: undefined });
    fireEvent.change(screen.getByRole('textbox', { name: 'userForm.fields.email' }), {
      target: { value: email },
    });
    await waitFor(() => expect(saveButton()).toBeEnabled());
    fireEvent.click(saveButton());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/users', expect.objectContaining({ email, role_ids: [] }));
    expect(put).not.toHaveBeenCalled();
  });

  it('sends no invitation when the creation is refused, and keeps the dialog open', async () => {
    post.mockImplementation(async (url: string) => {
      if (url === '/users') {
        throw { response: { status: 403, data: { code: 'administrator_required', message: 'Only an administrator can give the Administrator role.' } } };
      }
      return { data: {} };
    });
    const dialog = await askToInvite();
    fireEvent.click(within(dialog).getByRole('button', { name: 'users.actions.sendInvite' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/users', expect.objectContaining({ email })));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(post).toHaveBeenCalledTimes(1);
    expect(put).not.toHaveBeenCalled();
    expect(screen.getByText('users.dialogs.newUser')).toBeInTheDocument();
  });

  it('says that the address is taken, in the language of the screen, and creates nothing', async () => {
    post.mockImplementation(async (url: string) => {
      if (url === '/users') {
        throw { response: { status: 409, data: { code: 'USER_EMAIL_TAKEN', message: 'A person already has this e-mail address.' } } };
      }
      return { data: {} };
    });
    const { onClose } = renderDialog({ mode: 'create', userId: undefined, personName: undefined });
    fireEvent.change(screen.getByRole('textbox', { name: 'userForm.fields.email' }), {
      target: { value: email },
    });
    await waitFor(() => expect(saveButton()).toBeEnabled());
    fireEvent.click(saveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('errors:USER_EMAIL_TAKEN');
    expect(onClose).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('shows the refusal of a creation with no address, and keeps the dialog open', async () => {
    post.mockImplementation(async (url: string) => {
      if (url === '/users') {
        throw { response: { status: 400, data: { code: 'USER_EMAIL_REQUIRED', field: 'email', message: 'An email address is required.' } } };
      }
      return { data: {} };
    });
    const { onClose } = renderDialog({ mode: 'create', userId: undefined, personName: undefined });
    fireEvent.change(screen.getByRole('textbox', { name: 'userForm.fields.email' }), {
      target: { value: email },
    });
    await waitFor(() => expect(saveButton()).toBeEnabled());
    fireEvent.click(saveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('errors:USER_EMAIL_REQUIRED');
    expect(onClose).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('stays on the created person when the invitation fails, and sends only the invitation again', async () => {
    const created = { ...USER, id: 'new-1', email, first_name: null, last_name: null, roles: [] };
    get.mockImplementation(async (url: string) => {
      if (url === '/users/new-1') return { data: created };
      if (url === '/users/new-1/roles') return { data: { items: [] } };
      if (url === '/roles') return { data: { items: [ROLE] } };
      return { data: { items: [] } };
    });
    let invites = 0;
    post.mockImplementation(async (url: string) => {
      if (url === '/users') return { data: { id: 'new-1' } };
      if (url === '/users/new-1/invite' && invites++ === 0) {
        throw { response: { status: 503, data: { code: 'INVITATION_EMAIL_NOT_SENT', message: 'The invitation is saved, but its e-mail could not be sent. Send the invitation again.' } } };
      }
      return { data: {} };
    });
    const onSaved = vi.fn();
    const { onClose } = renderDialog({ mode: 'create', userId: undefined, personName: undefined, onSaved });
    fireEvent.change(screen.getByRole('textbox', { name: 'userForm.fields.email' }), { target: { value: email } });
    const invite = screen.getByRole('button', { name: 'users.dialogs.saveAndInvite' });
    await waitFor(() => expect(invite).toBeEnabled());
    fireEvent.click(invite);
    fireEvent.click(within((await screen.findByText(confirmText)).closest('[role="dialog"]') as HTMLElement)
      .getByRole('button', { name: 'users.actions.sendInvite' }));
    // The refusal is shown in the language of the screen.
    expect(await screen.findByRole('alert')).toHaveTextContent('errors:INVITATION_EMAIL_NOT_SENT');
    // The person exists: the dialog shows them, the list is refreshed, nothing is closed.
    await waitFor(() => expect(get).toHaveBeenCalledWith('/users/new-1'));
    expect(onSaved).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    const again = screen.getByRole('button', { name: 'users.dialogs.saveAndInvite' });
    await waitFor(() => expect(again).toBeEnabled());
    fireEvent.click(again);
    fireEvent.click(within((await screen.findByText(confirmText)).closest('[role="dialog"]') as HTMLElement)
      .getByRole('button', { name: 'users.actions.sendInvite' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(post.mock.calls.map((call: unknown[]) => call[0])).toEqual(['/users', '/users/new-1/invite', '/users/new-1/invite']);
    // Said once: when the invitation left.
    expect(notify.mock.calls).toEqual([[{ message: expect.stringContaining('users.messages.inviteSentOne') }]]);
    expect(patch).not.toHaveBeenCalled();
  });

  it('asks no sign-in choice in a workspace without Microsoft sign-in', async () => {
    const dialog = await askToInvite();
    expect(within(dialog).queryByRole('radiogroup')).not.toBeInTheDocument();
  });

  it('invites with Microsoft by default in a workspace with Microsoft sign-in', async () => {
    auth.tenantAuth = { sso_provider: 'entra', sso_enabled: true };
    post.mockImplementation(async (url: string) => (
      url === '/users' ? { data: { id: 'new-1' } } : { data: {} }
    ));
    const dialog = await askToInvite();
    const choice = within(dialog).getByRole('radiogroup', { name: 'users.invite.signIn' });
    expect(within(choice).getByRole('radio', { name: 'users.invite.withMicrosoft' })).toBeChecked();
    expect(within(choice).getByRole('radio', { name: 'users.invite.withPassword' })).not.toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', { name: 'users.actions.sendInvite' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/users/new-1/invite', { sign_in: 'microsoft' }));
  });

  it('invites with the OpenID Connect server by default in a workspace that signs in with it', async () => {
    auth.tenantAuth = { sso_provider: 'oidc', sso_enabled: true };
    post.mockImplementation(async (url: string) => (
      url === '/users' ? { data: { id: 'new-1' } } : { data: {} }
    ));
    const dialog = await askToInvite();
    expect(within(dialog).getByRole('radio', { name: /^users\.invite\.withProvider/ })).toBeChecked();
    expect(within(dialog).queryByRole('radio', { name: 'users.invite.withMicrosoft' })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'users.actions.sendInvite' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/users/new-1/invite', { sign_in: 'oidc' }));
  });

  it('invites with a password link when the administrator chooses it', async () => {
    auth.tenantAuth = { sso_provider: 'entra', sso_enabled: true };
    post.mockImplementation(async (url: string) => (
      url === '/users' ? { data: { id: 'new-1' } } : { data: {} }
    ));
    const dialog = await askToInvite();
    fireEvent.click(within(dialog).getByRole('radio', { name: 'users.invite.withPassword' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'users.actions.sendInvite' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/users/new-1/invite', { sign_in: 'password' }));
  });
});

describe('UserDialog empty role list', () => {
  const CONTACT_ID = '22222222-2222-4222-8222-222222222222';
  const CONTACT = {
    id: CONTACT_ID,
    role_name: 'Contact',
    role_description: 'Directory contact without app access by default',
    is_system: true,
  };

  // The column is NOT NULL, so a user with no role row still carries Contact there.
  function userWithLegacyContactOnly() {
    const { role_ids: _roleIds, roles: _roles, ...rest } = USER;
    return {
      ...rest,
      role_id: CONTACT_ID,
      role: { id: CONTACT_ID, role_name: 'Contact' },
    };
  }

  function mockOpenedUser(
    user: Record<string, unknown>,
    roleItems: Array<{ id: string; name?: string; is_primary?: boolean }>,
  ) {
    get.mockImplementation(async (url: string) => {
      if (url === '/users/u-1') return { data: user };
      if (url === '/users/u-1/roles') return { data: { items: roleItems } };
      if (url === '/users/u-1/data-access') return { data: PERSON_ACCESS };
      if (url === '/roles') return { data: { items: [CONTACT, ROLE] } };
      return { data: { items: [] } };
    });
  }

  async function waitForRolesLoaded() {
    await screen.findByRole('textbox', { name: 'userForm.fields.email' });
    await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
  }

  it('shows no role chip when the role list is empty, and saving leaves the roles alone', async () => {
    mockOpenedUser(userWithLegacyContactOnly(), []);
    renderDialog();
    await waitForRolesLoaded();
    expect(screen.queryByText(/builtIn\.contact\.name/)).not.toBeInTheDocument();
    expect(screen.getByText('userForm.fields.rolesEmptyHint')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: 'userForm.fields.firstName' }), {
      target: { value: 'Marta2' },
    });
    await waitFor(() => expect(saveButton()).toBeEnabled());
    fireEvent.click(saveButton());
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch.mock.calls[0][1]).not.toHaveProperty('role_ids');
  });

  it('shows the chips from the role list and ignores the legacy Contact column', async () => {
    mockOpenedUser(
      { ...userWithLegacyContactOnly(), role_ids: [CONTACT_ID] },
      [{ id: ROLE_ID, name: 'Budget member', is_primary: true }],
    );
    renderDialog();
    expect(await screen.findByText('Budget member')).toBeInTheDocument();
    await waitForRolesLoaded();
    expect(screen.queryByText(/builtIn\.contact\.name/)).not.toBeInTheDocument();
  });
});
