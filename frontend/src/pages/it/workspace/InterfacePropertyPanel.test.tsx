import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation, initReactI18next: { type: '3rdParty', init: () => {} } };
});
vi.mock('../../../api', () => ({ default: { get: vi.fn() } }));
const auth = vi.hoisted(() => ({ processes: true }));
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ profile: { id: 'me' }, hasLevel: (module: string) => module !== 'business_processes' || auth.processes }) }));
vi.mock('../../../hooks/useApplicationClassificationCatalog', () => ({
  default: () => ({ data: { dataClasses: [], businessCriticalityLevels: [] } }),
}));
const enumOptions = vi.hoisted(() => ({
  byField: {} as {
    lifecycleStatus?: Array<{ code: string; label: string; deprecated?: boolean }>;
    interfaceType?: Array<{ code: string; label: string }>;
    interfaceDataCategory?: Array<{ code: string; label: string }>;
  },
}));
vi.mock('../../../hooks/useItOpsEnumOptions', () => ({
  default: () => enumOptions,
  useItOpsEnumOptions: () => enumOptions,
}));
vi.mock('../../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../../components/fields/BusinessProcessSelect', () => ({ default: () => <div data-testid="process-picker" /> }));
// The owners picker stands for itself: it shows the names it is given.
vi.mock('../../../components/fields/TeamMemberMultiSelect', () => ({
  default: ({ label, value }: { label: string; value: Array<{ user_display_name?: string }> }) => (
    <div data-testid={label}>{value.map((member) => member.user_display_name).join(' | ')}</div>
  ),
}));

import api from '../../../api';
import InterfacePropertyPanel from './InterfacePropertyPanel';

const apiGet = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;
const PEOPLE: Record<string, { id: string; first_name: string; last_name: string }> = {
  'u-1': { id: 'u-1', first_name: 'Hélène', last_name: 'Dupré' },
  'u-2': { id: 'u-2', first_name: 'Marc', last_name: 'Zola' },
};

function panel(owners: Array<{ user_id: string; owner_type: 'business' | 'it' }>, extra: Record<string, unknown> = {}) {
  return (
    <InterfacePropertyPanel
      canManage
      isCreate={false}
      data={{ id: 'int-1', owners, companies: [], data_residency: [], ...extra } as never}
      onPatch={async () => undefined}
      onReplaceCompanies={async () => undefined}
      onReplaceDataResidency={async () => undefined}
      onReplaceOwners={async () => undefined}
    />
  );
}

describe('InterfacePropertyPanel', () => {
  beforeEach(() => {
    auth.processes = true;
    enumOptions.byField = {};
    apiGet.mockReset();
    apiGet.mockImplementation(async (url: string, config?: { params?: Record<string, unknown> }) => {
      if (url !== '/users/lookup') return { data: { items: [], has_more: false } };
      const ids = String(config?.params?.ids ?? '').split(',').filter(Boolean);
      return { data: { items: ids.map((id) => PEOPLE[id]).filter(Boolean), has_more: false } };
    });
  });

  it('adding an owner reads only the new one; the names already shown never flash', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = (ui: React.ReactElement) => (
      <QueryClientProvider client={client}><ThemeProvider theme={createAppTheme('light')}>{ui}</ThemeProvider></QueryClientProvider>
    );
    const view = render(wrap(panel([{ user_id: 'u-1', owner_type: 'business' }])));
    await waitFor(() => expect(screen.getByTestId('it:workspace.interface.fields.businessOwners')).toHaveTextContent('Hélène Dupré'));

    view.rerender(wrap(panel([{ user_id: 'u-1', owner_type: 'business' }, { user_id: 'u-2', owner_type: 'business' }])));
    // At once: the known name stays, the new one loads.
    expect(screen.getByTestId('it:workspace.interface.fields.businessOwners')).toHaveTextContent('Hélène Dupré | …');
    await waitFor(() => expect(screen.getByTestId('it:workspace.interface.fields.businessOwners')).toHaveTextContent('Hélène Dupré | Marc Zola'));
    const reads = apiGet.mock.calls.filter(([url]) => url === '/users/lookup').map(([, config]) => config.params.ids);
    expect(reads).toEqual(['u-1', 'u-2']);

    // Removing one: nothing to read, nothing flashes.
    view.rerender(wrap(panel([{ user_id: 'u-2', owner_type: 'business' }])));
    expect(screen.getByTestId('it:workspace.interface.fields.businessOwners')).toHaveTextContent('Marc Zola');
    expect(apiGet.mock.calls.filter(([url]) => url === '/users/lookup')).toHaveLength(2);
  });

  it('offers the business process to its readers, and only says that one is set to the others', () => {
    const wrap = (ui: React.ReactElement) => (
      <QueryClientProvider client={new QueryClient()}><ThemeProvider theme={createAppTheme('light')}>{ui}</ThemeProvider></QueryClientProvider>
    );
    const view = render(wrap(panel([])));
    expect(screen.getByTestId('process-picker')).toBeInTheDocument();
    auth.processes = false;
    view.rerender(wrap(panel([], { business_process_hidden: true })));
    expect(screen.queryByTestId('process-picker')).toBeNull();
    expect(screen.getByText('common:selects.valueUnavailable')).toBeInTheDocument();
    view.rerender(wrap(panel([])));
    expect(screen.queryByText('common:selects.valueUnavailable')).toBeNull();
    expect(screen.getByText('common:selects.notSet')).toBeInTheDocument();
  });

  it('an owner who can no longer be read says so instead of loading for ever', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>{panel([{ user_id: 'u-gone', owner_type: 'it' }])}</ThemeProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('it:workspace.interface.fields.itOwners')).toHaveTextContent('common:selects.valueUnavailable'));
  });

  it('shows the companies right under the interface code, before the other fields', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={client}><ThemeProvider theme={createAppTheme('light')}>{panel([])}</ThemeProvider></QueryClientProvider>,
    );
    const text = container.textContent ?? '';
    const at = (field: string) => text.indexOf(`it:workspace.interface.fields.${field}`);
    expect(at('interfaceCode')).toBeGreaterThanOrEqual(0);
    expect(at('companies')).toBeGreaterThan(at('interfaceCode'));
    expect(at('businessProcess')).toBeGreaterThan(at('companies'));
    expect(at('businessOwners')).toBeGreaterThan(at('companies'));
  });

  it('shows the type, the data category, the criticality then the data class, and clears the two first', async () => {
    enumOptions.byField = {
      interfaceType: [{ code: 'partner', label: 'Partner' }],
      interfaceDataCategory: [{ code: 'master_data', label: 'Master data' }],
    };
    const onPatch = vi.fn(async () => undefined);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>
          <InterfacePropertyPanel
            canManage
            isCreate={false}
            data={{ id: 'int-1', interface_type: 'partner', data_category: 'master_data', owners: [], companies: [], data_residency: [] } as never}
            onPatch={onPatch}
            onReplaceCompanies={async () => undefined}
            onReplaceDataResidency={async () => undefined}
            onReplaceOwners={async () => undefined}
          />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    const text = container.textContent ?? '';
    const places = ['interface.fields.interfaceType', 'interface.fields.dataCategory', 'connection.compliance.criticality',
      'connection.compliance.dataClass', 'connection.compliance.containsPii'].map((key) => text.indexOf(`it:workspace.${key}`));
    expect(places.every((place) => place >= 0)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    // Neither is required.
    expect(text).not.toContain('*');

    for (const [label, field] of [['Partner', 'interface_type'], ['Master data', 'data_category']]) {
      fireEvent.mouseDown(screen.getByDisplayValue(label));
      fireEvent.click(await screen.findByRole('option', { name: 'Not set' }));
      await waitFor(() => expect(onPatch).toHaveBeenLastCalledWith({ [field]: null }));
    }
  });

  it('shows the translated suffix on the current deprecated lifecycle', async () => {
    enumOptions.byField = {
      lifecycleStatus: [
        { code: 'active', label: 'Active' },
        { code: 'legacy', label: 'Legacy', deprecated: true },
      ],
    };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>
          <InterfacePropertyPanel
            canManage
            isCreate={false}
            data={{ id: 'int-1', lifecycle: 'legacy', owners: [], companies: [], data_residency: [] } as never}
            onPatch={async () => undefined}
            onReplaceCompanies={async () => undefined}
            onReplaceDataResidency={async () => undefined}
            onReplaceOwners={async () => undefined}
          />
        </ThemeProvider>
      </QueryClientProvider>,
    );

    const field = screen.getByDisplayValue('Legacy (common:enumEditor.retiredSuffix)');
    fireEvent.mouseDown(field);
    expect(await screen.findByRole('option', { name: 'Legacy (common:enumEditor.retiredSuffix)' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Legacy (deprecated)' })).toBeNull();
    expect(screen.getByRole('option', { name: 'Active' })).toBeInTheDocument();
  });

  it('does not offer a retired lifecycle to an interface that does not hold it (rule P7)', async () => {
    enumOptions.byField = {
      lifecycleStatus: [
        { code: 'active', label: 'Active' },
        { code: 'legacy', label: 'Legacy', deprecated: true },
      ],
    };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>
          <InterfacePropertyPanel
            canManage
            isCreate={false}
            data={{ id: 'int-1', lifecycle: 'active', owners: [], companies: [], data_residency: [] } as never}
            onPatch={async () => undefined}
            onReplaceCompanies={async () => undefined}
            onReplaceDataResidency={async () => undefined}
            onReplaceOwners={async () => undefined}
          />
        </ThemeProvider>
      </QueryClientProvider>,
    );

    fireEvent.mouseDown(screen.getByDisplayValue('Active'));
    expect(await screen.findByRole('option', { name: 'Active' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Legacy/ })).toBeNull();
  });

  it('names the companies its instances run for only when they are not all those the field gives', () => {
    const show = (served: string[]) => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const named = (ids: string[]) => ids.map((id) => ({ id, name: id }));
      return render(
        <QueryClientProvider client={client}><ThemeProvider theme={createAppTheme('light')}>
          <InterfacePropertyPanel canManage isCreate={false}
            data={{ id: 'int-1', owners: [], companies: [], effective_companies: named(['A', 'B']), served_companies: named(served), data_residency: [] } as never}
            onPatch={async () => undefined} onReplaceCompanies={async () => undefined}
            onReplaceDataResidency={async () => undefined} onReplaceOwners={async () => undefined} />
        </ThemeProvider></QueryClientProvider>,
      );
    };
    const hint = () => screen.queryByRole('img', { name: 'it:workspace.interface.fields.companiesServed' });
    const same = show(['B', 'A']);
    expect(hint()).toBeNull();
    same.unmount();
    show(['B']);
    expect(hint()).toBeInTheDocument();
  });

  it('tells a refused restriction by its own message and keeps the companies saved', async () => {
    apiGet.mockImplementation(async (url: string, config?: { params?: { ids?: string } }) => {
      if (url === '/applications/app-s/companies') return { data: [{ company_id: 'c-1' }] };
      if (url === '/companies/lookup') return { data: { items: [{ id: 'c-1', name: 'Fromage SA' }], has_more: false } };
      return { data: { items: [], has_more: false } };
    });
    const refusal = Object.assign(new Error('refused'), {
      response: { status: 400, data: { code: 'INTERFACE_COMPANY_OUTSIDE_APPLICATIONS', params: { name: 'Fromage SA' } } },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>
          <InterfacePropertyPanel
            canManage
            isCreate={false}
            data={{ id: 'int-1', source_application_id: 'app-s', owners: [], companies: [], effective_companies: [{ id: 'c-9', name: 'Kaas BV' }], data_residency: [] } as never}
            onPatch={async () => undefined}
            onReplaceCompanies={async () => { throw refusal; }}
            onReplaceDataResidency={async () => undefined}
            onReplaceOwners={async () => undefined}
          />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    const field = screen.getByRole('combobox', { name: 'it:workspace.interface.fields.companies' });
    expect(field.textContent).toBe('it:workspace.interface.fields.companiesAutomatic · Kaas BV');
    fireEvent.mouseDown(field);
    fireEvent.click(await screen.findByRole('option', { name: 'Fromage SA' }));
    expect(await screen.findByText(/INTERFACE_COMPANY_OUTSIDE_APPLICATIONS/)).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'selects.multiChoiceSearch' }), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(screen.getByRole('combobox', { name: 'it:workspace.interface.fields.companies' }).textContent).toBe('it:workspace.interface.fields.companiesAutomatic · Kaas BV');
  });

  it('keeps the code of a draft the interface refused, with the reason under it', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = (isCreate: boolean, code: string) => (
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>
          <InterfacePropertyPanel
            canManage
            isCreate={isCreate}
            refusals={{ interface_id: 'This code is taken' }}
            data={{ id: isCreate ? '' : 'int-1', interface_id: code, owners: [], companies: [], data_residency: [] } as never}
            onPatch={async () => undefined}
            onReplaceCompanies={async () => undefined}
            onReplaceDataResidency={async () => undefined}
            onReplaceOwners={async () => undefined}
          />
        </ThemeProvider>
      </QueryClientProvider>
    );
    const page = render(view(true, 'INT-X'));
    page.rerender(view(false, ''));
    expect(screen.getByDisplayValue('INT-X')).toBeInvalid();
    expect(screen.getByText('This code is taken')).toBeTruthy();
  });

  it('says that another interface has the code given to this one', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>
          <InterfacePropertyPanel
            canManage
            isCreate={false}
            data={{ id: 'int-1', interface_id: 'INT-X', owners: [], companies: [], data_residency: [] } as never}
            onPatch={async () => { throw { response: { status: 409, data: { code: 'duplicate', message: 'This record already exists.' } } }; }}
            onReplaceCompanies={async () => undefined}
            onReplaceDataResidency={async () => undefined}
            onReplaceOwners={async () => undefined}
          />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    const code = screen.getByDisplayValue('INT-X');
    fireEvent.focus(code);
    fireEvent.change(code, { target: { value: 'INT-Y' } });
    fireEvent.blur(code);
    expect(await screen.findByText('it:messages.interfaceCodeTaken')).toBeTruthy();
  });
});
