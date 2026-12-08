import React from 'react';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import frAdmin from '../../locales/fr/admin.json';
import enAdmin from '../../locales/en/admin.json';
import deAdmin from '../../locales/de/admin.json';
import esAdmin from '../../locales/es/admin.json';
import { KanapDialogProvider } from '../../components/design';
import RolesPage from './RolesPage';

// A query that finds nothing fails at once on its first line: printing this page's whole DOM in
// the message takes longer than the test's time limit, which then hides the assertion.
configure({
  getElementError: (message) => {
    const error = new Error(String(message ?? '').split('\n')[0]);
    error.name = 'TestingLibraryElementError';
    return error;
  },
});

const api = vi.hoisted(() => ({ get: vi.fn(), delete: vi.fn(), post: vi.fn(), put: vi.fn() }));
const roles = vi.hoisted(() => ({ items: [] as Array<Record<string, unknown>> }));
const i18nState = vi.hoisted(() => ({
  language: 'en',
  text: (_key: string): string | undefined => undefined,
  // Whether an admin key exists, read from the English locale file.
  exists: (_key: string): boolean => false,
}));
i18nState.exists = (key) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], enAdmin) !== undefined;

// `t` names the key and the values it was given, so the test reads which sentence is shown.
// In French, a built-in role key resolves to the locale file. Every other call keeps the key,
// including ones that pass a default, so the delete sentences stay comparable.
const t = vi.hoisted(() => (key: string, options?: Record<string, unknown>) => {
  if (options?.usages) return `${key} [${String(options.usages)}]`;
  if (i18nState.language !== 'en') {
    const translated = i18nState.text(key);
    if (translated) return translated;
  }
  return key;
});

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({
    t,
    i18n: {
      get language() { return i18nState.language; },
      get resolvedLanguage() { return i18nState.language; },
      exists: (key: string) => i18nState.exists(key),
    },
  }),
}));
// The reader's own rights: every level by default (an Administrator), or the levels listed.
const reader = vi.hoisted(() => ({ rights: null as null | Record<string, string>, dataAccess: null as null | { mode: string; nodes: unknown[] } }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    dataAccess: reader.dataAccess,
    hasLevel: (resource: string, level: string) => {
      if (!reader.rights) return true;
      const rank: Record<string, number> = { reader: 1, contributor: 2, member: 3, admin: 4 };
      return (rank[reader.rights[resource]] ?? 0) >= (rank[level] ?? 0);
    },
  }),
}));
vi.mock('../../api', () => ({ default: api }));
vi.mock('../../components/PageHeader', () => ({ default: ({ actions }: { actions?: React.ReactNode }) => <>{actions}</> }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}><KanapDialogProvider><RolesPage /></KanapDialogProvider></QueryClientProvider>
    </ThemeProvider>,
  );
}

/** A promise the test settles itself: a request still on its way. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** Every right of the screen at none, as `GET /roles/:id/permissions` answers for a new role. */
const EMPTY_MATRIX = Object.fromEntries([
  'ai_chat', 'ai_mcp', 'ai_agents', 'ai_settings', 'budget', 'budget_ops', 'contracts', 'analytics', 'reporting',
  'portfolio_requests', 'portfolio_projects', 'portfolio_planning', 'portfolio_reports', 'portfolio_settings',
  'applications', 'infrastructure', 'locations', 'incidents', 'settings', 'companies', 'departments', 'cost_centers',
  'working_day_profiles', 'suppliers', 'contacts', 'accounts', 'business_processes', 'tasks', 'knowledge', 'users',
  'organization', 'billing',
].map((resource) => [resource, null]));

/** The answer of `GET` for the roles and the rights given, in the shape of the API. */
function serve(matrices: Record<string, Record<string, string | null>>) {
  api.get.mockImplementation(async (url: string) => {
    if (url === '/roles') return { data: roles };
    const id = /^\/roles\/([^/]+)\/permissions$/.exec(url)?.[1];
    if (id) return { data: { ...EMPTY_MATRIX, ...(matrices[id] ?? {}) } };
    return { data: {} };
  });
}

const SHIPPED_BUDGET_ADMIN = {
  id: 'built-in',
  role_name: 'Budget Administrator',
  role_description: 'Full control over budget management including budget lines, contracts, and reporting',
  is_built_in: true,
  user_count: 0,
};

function frenchBuiltIn(key: string): string | undefined {
  const path = key.replace(/^admin:/, '').split('.');
  if (path[0] !== 'roles' || path[1] !== 'builtIn') return undefined;
  const entry = frAdmin.roles.builtIn[path[2] as keyof typeof frAdmin.roles.builtIn];
  const value = entry?.[path[3] as 'name' | 'description'];
  return typeof value === 'string' ? value : undefined;
}

// The tests of a saving rule get the time to fail on their assertion: on a page that breaks the
// rule, the waits that precede it run to their own limit first.
const RULE_TEST_TIMEOUT = 15_000;

const combobox = (resource: string) => screen.getByRole('combobox', { name: `roles.resources.${resource}` });

/** Whether the page's save state says a send is on its way. */
const savingShown = () => screen.getAllByRole('status').some((node) => node.textContent === 'common:status.saving');

async function choose(resource: string, level: string) {
  fireEvent.mouseDown(combobox(resource));
  const listbox = await screen.findByRole('listbox');
  fireEvent.click(within(listbox).getByRole('option', { name: level === '' ? 'roles.levels.none' : `roles.levels.${level}` }));
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
}

beforeEach(() => {
  i18nState.language = 'en';
  i18nState.text = () => undefined;
  reader.rights = null;
  reader.dataAccess = null;
  api.get.mockReset();
  api.delete.mockReset();
  api.post.mockReset();
  api.put.mockReset();
  serve({});
});

afterEach(() => {
  reader.rights = null;
  reader.dataAccess = null;
});

describe('RolesPage delete', () => {
  it('says why a role given to users is kept, with Close only and no call', async () => {
    roles.items = [{ id: 'r1', role_name: 'Buyers', role_description: null, user_count: 2 }];
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('errors:ROLE_IN_USE [common:delete.usages.users]')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'common:buttons.delete' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'buttons.cancel' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('deletes a free role once confirmed', async () => {
    roles.items = [
      { id: 'r2', role_name: 'Auditors', role_description: null, user_count: 0 },
      { id: 'r3', role_name: 'Buyers', role_description: null, user_count: 0 },
    ];
    api.delete.mockResolvedValueOnce({ data: { ok: true } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('roles.dialogs.deleteMessage')).toBeTruthy();
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/roles/r2'));
  });

  it('words a refused delete in the interface language', async () => {
    roles.items = [{ id: 'r2', role_name: 'Auditors', role_description: null, user_count: 0 }];
    api.delete.mockRejectedValueOnce({
      response: { status: 409, data: { code: 'ROLE_IN_USE', message: 'Cannot delete role "Auditors" with users assigned.', usages: [{ type: 'users', total: 1 }] } },
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.delete' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'common:buttons.delete' }));
    expect(await screen.findByText('errors:ROLE_IN_USE [common:delete.usages.users]')).toBeTruthy();
    expect(screen.queryByText(/Cannot delete role/)).toBeNull();
  });
});

describe('RolesPage built-in names', () => {
  beforeEach(() => {
    i18nState.language = 'fr';
    i18nState.text = frenchBuiltIn;
  });

  it('shows a built-in role in French and leaves a custom role as stored', async () => {
    roles.items = [
      SHIPPED_BUDGET_ADMIN,
      { id: 'custom', role_name: 'Acheteurs', role_description: 'Valide les achats', is_built_in: false, is_system: false, user_count: 0 },
    ];
    renderPage();
    expect((await screen.findAllByText('Administrateur budget')).length).toBeGreaterThan(0);
    expect(screen.getByText('Contrôle complet du budget, y compris les lignes budgétaires, les contrats et les rapports')).toBeTruthy();
    expect(screen.getAllByText('Acheteurs').length).toBeGreaterThan(0);
    expect(screen.getByText('Valide les achats')).toBeTruthy();
    expect(screen.queryByText('Budget Administrator')).toBeNull();
  });

  it('shows a renamed built-in role under its stored name', async () => {
    roles.items = [
      { id: 'renamed', role_name: 'Budget desk', role_description: 'Ancienne description', is_built_in: true, user_count: 0 },
    ];
    renderPage();
    expect((await screen.findAllByText('Budget desk')).length).toBeGreaterThan(0);
    expect(screen.getByText('Ancienne description')).toBeTruthy();
    expect(screen.queryByText('Administrateur budget')).toBeNull();
  });
});

describe('RolesPage new role', () => {
  beforeEach(() => {
    roles.items = [{ id: 'r1', role_name: 'Buyers', role_description: null, user_count: 0 }];
  });

  async function openDialog(first = 'Buyers') {
    renderPage();
    await screen.findAllByText(first);
    fireEvent.click(screen.getByRole('button', { name: 'roles.actions.newRole' }));
    return screen.findByRole('dialog');
  }

  it.each([['ROLE_NAME_RESERVED', 'Administrateur'], ['ROLE_NAME_TAKEN', 'Buyers']])('keeps the dialog open with %s under the name', async (code, name) => {
    api.post.mockRejectedValueOnce({ response: { status: 400, data: { code, message: 'An English sentence.' } } });
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText('roles.fields.roleName'), { target: { value: name } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.create' }));
    const refusal = await within(dialog).findByText(`errors:${code}`);
    expect(within(dialog).getByLabelText('roles.fields.roleName').getAttribute('aria-describedby')).toBe(refusal.id);
    expect(screen.queryByText(/English sentence/)).toBeNull();
  });

  it('creates with Enter, then shows the new role with every right at none', async () => {
    api.post.mockImplementationOnce(async () => {
      roles.items = [...roles.items, { id: 'r9', role_name: 'Auditors', role_description: 'Reads the log', user_count: 0 }];
      return { data: { id: 'r9', role_name: 'Auditors', role_description: 'Reads the log' } };
    });
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText('roles.fields.roleName'), { target: { value: ' Auditors ' } });
    fireEvent.change(within(dialog).getByLabelText('roles.fields.description'), { target: { value: 'Reads the log' } });
    fireEvent.keyDown(within(dialog).getByLabelText('roles.fields.roleName'), { key: 'Enter' });
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/roles', { role_name: 'Auditors', role_description: 'Reads the log' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect((screen.getByLabelText('roles.fields.roleName') as HTMLInputElement).value).toBe('Auditors'));
    await waitFor(() => expect(within(combobox('budget')).getByText('roles.levels.none')).toBeTruthy());
  });

  it('brings the new role into sight by scrolling the list alone', async () => {
    // A layout for jsdom: rows of 40 px, the list shows 480 px; the new role sorts last.
    const proto = HTMLElement.prototype;
    const saved = ['offsetTop', 'offsetHeight', 'clientHeight', 'scrollTop'].map((key) => [key, Object.getOwnPropertyDescriptor(proto, key)] as const);
    const scrollTops = new WeakMap<Element, number>();
    const isRow = (el: Element) => el.classList.contains('MuiListItemButton-root');
    const pageScrolls = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = pageScrolls;
    Object.defineProperty(proto, 'offsetTop', { configurable: true, get() { return isRow(this) ? Array.from(this.parentElement?.children ?? []).indexOf(this) * 40 : 0; } });
    Object.defineProperty(proto, 'offsetHeight', { configurable: true, get() { return isRow(this) ? 40 : 0; } });
    Object.defineProperty(proto, 'clientHeight', { configurable: true, get() { return this.tagName === 'UL' ? 480 : 0; } });
    Object.defineProperty(proto, 'scrollTop', { configurable: true, get() { return scrollTops.get(this) ?? 0; }, set(value: number) { scrollTops.set(this, value); } });
    try {
      roles.items = Array.from({ length: 20 }, (_, index) => ({ id: `r${index + 10}`, role_name: `Buyers ${String(index + 10)}`, role_description: null, user_count: 0 }));
      api.post.mockImplementationOnce(async () => {
        roles.items = [...roles.items, { id: 'r99', role_name: 'Zebra keepers', role_description: null, user_count: 0 }];
        return { data: { id: 'r99', role_name: 'Zebra keepers', role_description: null } };
      });
      const dialog = await openDialog('Buyers 10');
      fireEvent.change(within(dialog).getByLabelText('roles.fields.roleName'), { target: { value: 'Zebra keepers' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.create' }));
      await waitFor(() => expect((screen.getByLabelText('roles.fields.roleName') as HTMLInputElement).value).toBe('Zebra keepers'));
      const list = document.querySelector('ul.MuiList-root') as HTMLElement;
      // The 21st row (800 to 840 px) is in the 480 px the list shows.
      expect(list.scrollTop, 'the list scrolled to the new role').toBe(840 - 480);
      expect(pageScrolls, 'nothing else scrolled').not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
      for (const [key, descriptor] of saved) {
        if (descriptor) Object.defineProperty(proto, key, descriptor);
        else delete (proto as any)[key];
      }
    }
  }, RULE_TEST_TIMEOUT);

  it('sends nothing without a name, and Escape cancels', async () => {
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.create' }));
    expect(await within(dialog).findByText('common:enumEditor.nameRequired')).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe('RolesPage rights saved when chosen', () => {
  beforeEach(() => {
    roles.items = [{ id: 'r1', role_name: 'Buyers', role_description: null, user_count: 0 }];
    serve({ r1: { budget: 'reader', tasks: 'reader', suppliers: 'reader' } });
  });

  it('sends the right chosen alone, with tasks as shown, and shows the stored answer', async () => {
    // The answer of the server: the stored rights only, no null.
    api.put.mockResolvedValueOnce({ data: { budget: 'admin', tasks: 'reader', suppliers: 'reader' } });
    renderPage();
    await within(await screen.findByRole('combobox', { name: 'roles.resources.budget' })).findByText('roles.levels.reader');
    await choose('budget', 'admin');
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls, 'one request for one right').toEqual([['/roles/r1/permissions', { permissions: { budget: 'admin', tasks: 'reader' } }]]);
    await waitFor(() => expect(screen.getAllByRole('status').some((node) => node.textContent === 'common:status.saved')).toBe(true));
    expect(within(combobox('budget')).getByText('roles.levels.admin')).toBeTruthy();
    expect(within(combobox('contracts')).getByText('roles.levels.none')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
  }, RULE_TEST_TIMEOUT);

  it('sends three rights chosen quickly one after the other, in order', async () => {
    const first = deferred<{ data: Record<string, string> }>();
    api.put
      .mockImplementationOnce(() => first.promise)
      .mockResolvedValueOnce({ data: { budget: 'member', contracts: 'reader', tasks: 'reader', suppliers: 'reader' } })
      .mockResolvedValueOnce({ data: { budget: 'member', contracts: 'reader', tasks: 'reader', suppliers: 'member' } });
    renderPage();
    await within(await screen.findByRole('combobox', { name: 'roles.resources.budget' })).findByText('roles.levels.reader');
    await choose('budget', 'member');
    await choose('contracts', 'reader');
    await choose('suppliers', 'member');
    // The levels chosen show at once, the first request still on its way.
    expect(within(combobox('contracts')).getByText('roles.levels.reader')).toBeTruthy();
    expect(within(combobox('suppliers')).getByText('roles.levels.member')).toBeTruthy();
    expect(api.put).toHaveBeenCalledTimes(1);
    await act(async () => { first.resolve({ data: { budget: 'member', tasks: 'reader', suppliers: 'reader' } }); });
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(3));
    expect(api.put.mock.calls.map((call) => call[1])).toEqual([
      { permissions: { budget: 'member', tasks: 'reader' } },
      { permissions: { contracts: 'reader', tasks: 'reader' } },
      { permissions: { suppliers: 'member', tasks: 'reader' } },
    ]);
    await waitFor(() => expect(within(combobox('suppliers')).getByText('roles.levels.member')).toBeTruthy());
    expect(within(combobox('contracts')).getByText('roles.levels.reader')).toBeTruthy();
  });

  it('shows a refusal under the selector that caused it, with the stored level again', async () => {
    const second = deferred<{ data: Record<string, string> }>();
    api.put
      .mockRejectedValueOnce({ response: { status: 403, data: { code: 'administrator_required', message: 'Only an Administrator can do this.' } } })
      .mockImplementationOnce(() => second.promise);
    renderPage();
    await within(await screen.findByRole('combobox', { name: 'roles.resources.budget' })).findByText('roles.levels.reader');
    await choose('budget', 'admin');
    await choose('contracts', 'reader');
    // The second request leaves once the first one has answered: the refusal is on the page by then.
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    await act(async () => { second.resolve({ data: { budget: 'reader', contracts: 'reader', tasks: 'reader', suppliers: 'reader' } }); });
    const refusal = screen.queryByText('errors:administrator_required');
    expect(refusal, 'the refusal sentence on the page').not.toBeNull();
    expect(combobox('budget').getAttribute('aria-describedby'), 'the refusal under the budget selector').toBe(refusal?.id);
    expect(combobox('budget').getAttribute('aria-invalid')).toBe('true');
    expect(combobox('budget').textContent, 'the stored budget level shown again').toBe('roles.levels.reader');
    // The other right went through, without the refusal.
    expect(combobox('contracts').textContent).toBe('roles.levels.reader');
    expect(combobox('contracts').getAttribute('aria-invalid')).toBeNull();
    expect(screen.queryByText(/Only an Administrator/)).toBeNull();
    // The other right saved: the refusal still stands, the page still says it is not saved.
    await waitFor(() => expect(screen.getAllByRole('status').some((node) => node.textContent === 'common:status.notSaved')).toBe(true));
    expect(screen.getAllByRole('status').some((node) => node.textContent === 'common:status.saved')).toBe(false);
  }, RULE_TEST_TIMEOUT);

  it('offers no selector before the rights of the role are read, then sends the stored tasks right', async () => {
    serve({ r1: { budget: 'reader', tasks: 'member' } });
    const matrix = deferred<{ data: Record<string, string | null> }>();
    const served = api.get.getMockImplementation()!;
    api.get.mockImplementation((url: string) => (url === '/roles/r1/permissions' ? matrix.promise : served(url)));
    api.put.mockResolvedValue({ data: { budget: 'admin', tasks: 'member' } });
    renderPage();
    expect((await screen.findAllByText('Buyers')).length).toBeGreaterThan(0);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/roles/r1/permissions'));
    expect(screen.queryAllByRole('combobox'), 'no selector while the rights are read').toEqual([]);
    expect(screen.getByText('common:status.loading')).toBeTruthy();
    expect(api.put).not.toHaveBeenCalled();
    await act(async () => { matrix.resolve({ data: { ...EMPTY_MATRIX, budget: 'reader', tasks: 'member' } }); });
    await waitFor(() => expect(combobox('budget').textContent).toBe('roles.levels.reader'));
    await choose('budget', 'admin');
    await choose('tasks', '');
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    // Tasks goes at none only when the person chooses it.
    expect(api.put.mock.calls.map((call) => call[1])).toEqual([
      { permissions: { budget: 'admin', tasks: 'member' } },
      { permissions: { tasks: null } },
    ]);
  }, RULE_TEST_TIMEOUT);

  it('offers no selector when the rights of the role cannot be read, and says so once', async () => {
    const served = api.get.getMockImplementation()!;
    api.get.mockImplementation((url: string) => (url === '/roles/r1/permissions'
      ? Promise.reject({ response: { status: 500, data: {} } })
      : served(url)));
    renderPage();
    await waitFor(() => expect(screen.queryAllByRole('alert').length).toBe(1));
    expect(screen.getByText('roles.messages.loadFailed')).toBeTruthy();
    expect(screen.queryAllByRole('combobox')).toEqual([]);
    expect(screen.queryByLabelText('roles.fields.roleName')).toBeNull();
    expect(api.put).not.toHaveBeenCalled();
  }, RULE_TEST_TIMEOUT);

  it('does not offer None on Contacts while Suppliers gives Contributor or more', async () => {
    serve({ r1: { suppliers: 'contributor', contacts: 'reader' } });
    renderPage();
    const contacts = await screen.findByRole('combobox', { name: 'roles.resources.contacts' });
    await within(contacts).findByText('roles.levels.reader');
    fireEvent.mouseDown(contacts);
    const options = within(await screen.findByRole('listbox')).getAllByRole('option').map((option) => option.textContent);
    expect(options).not.toContain('roles.levels.none');
    expect(options).toContain('roles.levels.reader');
  });

  it('names the contributor level of the portfolio costs in its own words, and no other right\'s', async () => {
    serve({ r1: { portfolio_costs: 'contributor', portfolio_projects: 'contributor' } });
    renderPage();
    const costs = await screen.findByRole('combobox', { name: 'roles.resources.portfolio_costs' });
    await within(costs).findByText('roles.levelsByResource.portfolio_costs.contributor');
    expect(combobox('portfolio_projects').textContent).toBe('roles.levels.contributor');
    fireEvent.mouseDown(costs);
    const options = within(await screen.findByRole('listbox')).getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual([
      'roles.levels.none',
      'roles.levels.reader',
      'roles.levelsByResource.portfolio_costs.contributor',
      'roles.levels.member',
      'roles.levels.admin',
    ]);
  });

  it('puts a help icon on the portfolio costs right alone', async () => {
    serve({ r1: { portfolio_costs: 'reader' } });
    renderPage();
    await screen.findByRole('combobox', { name: 'roles.resources.portfolio_costs' });
    const hints = screen.queryAllByRole('img').map((icon) => icon.getAttribute('aria-label')).filter((name) => name?.startsWith('roles.resourceHints.'));
    expect(hints).toEqual(['roles.resourceHints.portfolio_costs']);
  });
});

describe('RolesPage name and description', () => {
  beforeEach(() => {
    roles.items = [
      { id: 'r1', role_name: 'Buyers', role_description: null, user_count: 0 },
      { id: 'r2', role_name: 'Readers', role_description: 'Read everything', user_count: 0 },
    ];
  });

  it('saves the name when the field is left, never after a pause', async () => {
    const save = deferred<{ data: { id: string; role_name: string; role_description: null } }>();
    api.put.mockImplementationOnce(() => save.promise);
    renderPage();
    const name = await screen.findByLabelText('roles.fields.roleName') as HTMLInputElement;
    await waitFor(() => expect(name.value).toBe('Buyers'));
    fireEvent.change(name, { target: { value: ' Purchasers ' } });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 800)); });
    expect(api.put).not.toHaveBeenCalled();
    // The text waits for its field's exit, nothing has gone: the header says nothing.
    expect(savingShown()).toBe(false);
    fireEvent.blur(name);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/roles/r1', { role_name: 'Purchasers' }));
    expect(api.put).toHaveBeenCalledTimes(1);
    // The send on its way says Saving, then Saved once the answer lands.
    expect(savingShown()).toBe(true);
    await act(async () => { save.resolve({ data: { id: 'r1', role_name: 'Purchasers', role_description: null } }); });
    await waitFor(() => expect(screen.getAllByRole('status').some((node) => node.textContent === 'common:status.saved')).toBe(true));
  });

  it('sends an emptied description as none, and nothing for the stored value', async () => {
    api.put.mockResolvedValue({ data: {} });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Readers/ }));
    await waitFor(() => expect((screen.getByLabelText('roles.fields.roleName') as HTMLInputElement).value).toBe('Readers'));
    const description = screen.getByLabelText('roles.fields.description') as HTMLInputElement;
    expect(description.value).toBe('Read everything');
    fireEvent.change(description, { target: { value: 'Read everything ' } });
    fireEvent.blur(description);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.change(description, { target: { value: '' } });
    fireEvent.blur(description);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/roles/r2', { role_description: null }));
  });

  it('refuses an empty name on the screen and sends nothing', async () => {
    renderPage();
    const name = await screen.findByLabelText('roles.fields.roleName') as HTMLInputElement;
    await waitFor(() => expect(name.value).toBe('Buyers'));
    fireEvent.change(name, { target: { value: '  ' } });
    fireEvent.blur(name);
    const error = await screen.findByText('common:enumEditor.nameRequired');
    expect(name.getAttribute('aria-describedby')).toBe(error.id);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(api.put).not.toHaveBeenCalled();
  });

  const notSaved = () => screen.getAllByRole('status').some((node) => node.textContent === 'common:status.notSaved');

  async function refuseName() {
    api.put.mockRejectedValueOnce({ response: { status: 400, data: { code: 'ROLE_NAME_RESERVED', message: 'Reserved.' } } });
    renderPage();
    const name = await screen.findByLabelText('roles.fields.roleName') as HTMLInputElement;
    await waitFor(() => expect(name.value).toBe('Buyers'));
    fireEvent.change(name, { target: { value: 'Lecteur budget' } });
    fireEvent.blur(name);
    expect(await screen.findByText('errors:ROLE_NAME_RESERVED')).toBeTruthy();
    expect(notSaved()).toBe(true);
  }

  it('says Not saved only while the refusal of a role shows: not on another role, again back on it', async () => {
    await refuseName();
    fireEvent.click(screen.getByRole('button', { name: /Readers/ }));
    await waitFor(() => expect((screen.getByLabelText('roles.fields.roleName') as HTMLInputElement).value).toBe('Readers'));
    expect(screen.queryByText('errors:ROLE_NAME_RESERVED')).toBeNull();
    expect(notSaved()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /Buyers/ }));
    await waitFor(() => expect((screen.getByLabelText('roles.fields.roleName') as HTMLInputElement).value).toBe('Buyers'));
    expect(screen.getByText('errors:ROLE_NAME_RESERVED')).toBeTruthy();
    expect(notSaved()).toBe(true);
  });

  it('no longer says Not saved once the role whose refusal showed is deleted', async () => {
    api.delete.mockResolvedValueOnce({ data: { ok: true } });
    await refuseName();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/roles/r1'));
    await waitFor(() => expect((screen.getByLabelText('roles.fields.roleName') as HTMLInputElement).value).toBe('Readers'));
    expect(screen.queryByText('errors:ROLE_NAME_RESERVED')).toBeNull();
    expect(notSaved()).toBe(false);
  });

  it('puts the stored name back when the server refuses it, the refusal under the field', async () => {
    api.put.mockRejectedValueOnce({ response: { status: 400, data: { code: 'ROLE_NAME_RESERVED', message: 'This name belongs to a system or built-in role.' } } });
    renderPage();
    const name = await screen.findByLabelText('roles.fields.roleName') as HTMLInputElement;
    await waitFor(() => expect(name.value).toBe('Buyers'));
    fireEvent.change(name, { target: { value: 'Lecteur budget' } });
    fireEvent.blur(name);
    expect(await screen.findByText('errors:ROLE_NAME_RESERVED')).toBeTruthy();
    expect(name.value).toBe('Buyers');
  });

  it('waits for the name to be saved before showing another role', async () => {
    const save = deferred<{ data: unknown }>();
    api.put.mockImplementationOnce(() => save.promise);
    renderPage();
    const name = await screen.findByLabelText('roles.fields.roleName') as HTMLInputElement;
    await waitFor(() => expect(name.value).toBe('Buyers'));
    fireEvent.change(name, { target: { value: 'Purchasers' } });
    fireEvent.click(screen.getByRole('button', { name: /Readers/ }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/roles/r1', { role_name: 'Purchasers' }));
    expect((screen.getByLabelText('roles.fields.roleName') as HTMLInputElement).value).toBe('Purchasers');
    await act(async () => { save.resolve({ data: {} }); });
    await waitFor(() => expect((screen.getByLabelText('roles.fields.roleName') as HTMLInputElement).value).toBe('Readers'));
  });

  it('stays on the role when the name is refused on the way out', async () => {
    api.put.mockRejectedValueOnce({ response: { status: 400, data: { code: 'ROLE_NAME_TAKEN', message: 'A role already has this name.' } } });
    renderPage();
    const name = await screen.findByLabelText('roles.fields.roleName') as HTMLInputElement;
    await waitFor(() => expect(name.value).toBe('Buyers'));
    fireEvent.change(name, { target: { value: 'Readers' } });
    fireEvent.click(screen.getByRole('button', { name: /Readers/ }));
    expect(await screen.findByText('errors:ROLE_NAME_TAKEN')).toBeTruthy();
    expect((screen.getByLabelText('roles.fields.roleName') as HTMLInputElement).value).toBe('Buyers');
  });
});

/** A right shown read-only: a read-only field with the level in words, no selector, no arrow. */
async function readOnlyRight(resource: string, level: string) {
  const field = await screen.findByLabelText(`roles.resources.${resource}`) as HTMLInputElement;
  expect(field.tagName, 'a read-only field, not a selector').toBe('INPUT');
  await waitFor(() => expect(field.value).toBe(level));
  expect(field.readOnly).toBe(true);
  return field;
}

/** No right can be chosen: no selector, no arrow, nothing opens on a click or a key. */
function expectNoChoice() {
  expect(screen.queryAllByRole('combobox'), 'no selector').toEqual([]);
  expect(document.querySelectorAll('.MuiSelect-icon').length, 'no arrow').toBe(0);
  for (const field of Array.from(document.querySelectorAll('input'))) {
    fireEvent.mouseDown(field);
    fireEvent.click(field);
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(field, { key: 'Enter' });
  }
  expect(screen.queryByRole('listbox'), 'nothing opens').toBeNull();
}

describe('RolesPage read-only', () => {
  it('shows a built-in role read-only: no name field, no delete, no choice', async () => {
    roles.items = [SHIPPED_BUDGET_ADMIN];
    serve({ 'built-in': { budget: 'admin' } });
    renderPage();
    await readOnlyRight('budget', 'roles.levels.admin');
    await readOnlyRight('contracts', 'roles.levels.none');
    expectNoChoice();
    expect(screen.queryByLabelText('roles.fields.roleName')).toBeNull();
    expect(screen.queryByRole('button', { name: 'common:buttons.delete' })).toBeNull();
    expect(screen.getByRole('button', { name: 'roles.actions.duplicate' })).toBeTruthy();
    expect(screen.getByText('roles.messages.builtInLocked')).toBeTruthy();
  }, RULE_TEST_TIMEOUT);

  it('opens read-only for a reader of the organization, with only the two reads', async () => {
    reader.rights = { organization: 'reader' };
    roles.items = [
      { id: 'r1', role_name: 'Buyers', role_description: 'Buy things', user_count: 1 },
      SHIPPED_BUDGET_ADMIN,
    ];
    serve({ r1: { budget: 'member' }, 'built-in': { budget: 'admin' } });
    renderPage();
    // The shipped role comes first: read-only, without the sentence that offers to duplicate it.
    await readOnlyRight('budget', 'roles.levels.admin');
    expect(screen.queryByText('roles.messages.builtInLocked')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Buyers/ }));
    await waitFor(() => expect((screen.getByLabelText('roles.fields.roleName') as HTMLInputElement).value).toBe('Buyers'));
    await readOnlyRight('budget', 'roles.levels.member');
    const name = screen.getByLabelText('roles.fields.roleName') as HTMLInputElement;
    expect(name.readOnly).toBe(true);
    expect((screen.getByLabelText('roles.fields.description') as HTMLInputElement).readOnly).toBe(true);
    expectNoChoice();
    expect(screen.queryByRole('status')).toBeNull();
    for (const action of ['roles.actions.newRole', 'roles.actions.duplicate', 'common:buttons.delete', 'admin:auditLogs.history.title']) {
      expect(screen.queryByRole('button', { name: action }), action).toBeNull();
    }
    expect(api.get.mock.calls.map((call) => call[0]).every((url: string) => url === '/roles' || /^\/roles\/[^/]+\/permissions$/.test(url))).toBe(true);
    expect(api.put).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.delete).not.toHaveBeenCalled();
  }, RULE_TEST_TIMEOUT);

  it('shows a failed read alone, with no list and no action', async () => {
    api.get.mockRejectedValue({ response: { status: 500, data: {} } });
    renderPage();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('roles.messages.loadFailed')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'roles.actions.newRole' })).toBeNull();
    expect(screen.queryByText('roles.empty')).toBeNull();
  });
});

describe('RolesPage levels above own rights', () => {
  beforeEach(() => {
    roles.items = [{ id: 'r1', role_name: 'Buyers', role_description: null, user_count: 0 }];
    serve({ r1: { budget: 'member' } });
  });

  async function budgetOptions() {
    const budget = await screen.findByRole('combobox', { name: 'roles.resources.budget' });
    await within(budget).findByText('roles.levels.member');
    fireEvent.mouseDown(budget);
    return (name: string) => screen.getByRole('option', { name: `roles.levels.${name}` });
  }

  it('greys out a level above the reader\'s own, unless the role already gives it', async () => {
    reader.rights = { users: 'admin', budget: 'reader' };
    renderPage();
    const option = await budgetOptions();
    expect(option('admin')).toHaveAttribute('aria-disabled', 'true');
    expect(option('member')).not.toHaveAttribute('aria-disabled', 'true');
    expect(option('contributor')).not.toHaveAttribute('aria-disabled', 'true');
    expect(option('reader')).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('offers every level to an Administrator', async () => {
    renderPage();
    const option = await budgetOptions();
    expect(option('admin')).not.toHaveAttribute('aria-disabled', 'true');
  });

  // Organization and the IT landscape settings have two levels: read or administer.
  it('offers reader and admin only for organization and the IT landscape settings', async () => {
    renderPage();
    await within(await screen.findByRole('combobox', { name: 'roles.resources.budget' })).findByText('roles.levels.member');
    for (const resource of ['organization', 'settings']) {
      fireEvent.mouseDown(combobox(resource));
      const listbox = await screen.findByRole('listbox');
      const levels = within(listbox).getAllByRole('option').map((option) => option.textContent);
      expect(levels, resource).toEqual(['roles.levels.none', 'roles.levels.reader', 'roles.levels.admin']);
      fireEvent.keyDown(listbox, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    }
  });

  it('shows organization in the Administration group, next to users', async () => {
    renderPage();
    const users = await screen.findByRole('combobox', { name: 'roles.resources.users' });
    const organization = screen.getByRole('combobox', { name: 'roles.resources.organization' });
    expect(users.compareDocumentPosition(organization) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('RolesPage history', () => {
  it('offers the history of a shipped role and of a custom one, before the delete action', async () => {
    roles.items = [
      SHIPPED_BUDGET_ADMIN,
      { id: 'custom', role_name: 'Buyers', role_description: '', is_built_in: false, user_count: 0 },
    ];
    renderPage();
    const history = await screen.findByRole('button', { name: 'admin:auditLogs.history.title' });
    expect(screen.queryByRole('button', { name: 'common:buttons.delete' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Buyers/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'common:buttons.delete' })).toBeTruthy());
    const custom = screen.getByRole('button', { name: 'admin:auditLogs.history.title' });
    expect(history).toBeTruthy();
    expect(custom.compareDocumentPosition(screen.getByRole('button', { name: 'common:buttons.delete' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('leaves the history out for a person limited to part of the data', async () => {
    reader.dataAccess = { mode: 'limited', nodes: [] };
    roles.items = [{ id: 'custom', role_name: 'Buyers', role_description: '', is_built_in: false, user_count: 0 }];
    renderPage();
    expect((await screen.findAllByText('Buyers')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'admin:auditLogs.history.title' })).toBeNull();
  });
});

describe('RolesPage duplicate', () => {
  it('asks the name of the copy, proposed in the language on screen, and sends it', async () => {
    roles.items = [{ id: 'r5', role_name: 'Acheteurs', role_description: null, user_count: 0 }];
    api.post.mockResolvedValueOnce({ data: { id: 'r6', role_name: 'Acheteurs bis', role_description: null } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'roles.actions.duplicate' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('roles.dialogs.duplicateTitle')).toBeTruthy();
    const name = within(dialog).getByRole('textbox') as HTMLInputElement;
    // The proposed name comes from the locale files (below), never an English suffix.
    expect(name.value).toBe('roles.dialogs.duplicateName');
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: 'Acheteurs bis' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'roles.actions.duplicate' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/roles/r5/duplicate', { role_name: 'Acheteurs bis' }));
  });

  it('does not offer to duplicate a role the reader may not give', async () => {
    roles.items = [
      { id: 'r7', role_name: 'Budget owners', role_description: '', user_count: 0, grantable: false },
      { id: 'r8', role_name: 'Readers', role_description: '', user_count: 0, grantable: true },
    ];
    renderPage();
    expect((await screen.findAllByText('Budget owners')).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'roles.actions.duplicate' })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /Readers/ }));
    expect(await screen.findByRole('button', { name: 'roles.actions.duplicate' })).toBeTruthy();
  });

  it('proposes the copy name in each language', () => {
    const names = [enAdmin, frAdmin, deAdmin, esAdmin].map((file) => file.roles.dialogs.duplicateName);
    expect(names).toEqual(['{{name}} (copy)', '{{name}} (copie)', '{{name}} (Kopie)', '{{name}} (copia)']);
  });

  it('shows a role without a description with no React warning', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      roles.items = [
        { id: 'r7', role_name: 'Acheteurs', role_description: 'Valide les achats', user_count: 0 },
        { id: 'r8', role_name: 'Auditeurs', role_description: null, user_count: 0 },
      ];
      renderPage();
      fireEvent.click(await screen.findByText('Auditeurs'));
      await waitFor(() => expect((screen.getByLabelText('roles.fields.description') as HTMLInputElement).value).toBe(''));
      const warnings = errors.mock.calls.map((call) => String(call[0])).filter((text) => /should not be null|uncontrolled|controlled|out-of-range/.test(text));
      expect(warnings).toEqual([]);
    } finally {
      errors.mockRestore();
    }
  });
});
