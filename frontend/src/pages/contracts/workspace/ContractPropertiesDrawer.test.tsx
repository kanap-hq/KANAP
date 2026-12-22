import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

const apiGet = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => {
  // The start field's name is the English label; every other key stays itself, as the other tests read it.
  const t = (key: string) => (key === 'contracts.fields.startDate' ? 'Start' : key);
  return {
    initReactI18next: { type: '3rdParty', init: () => undefined },
    useTranslation: () => ({ t, i18n: { language: 'en', resolvedLanguage: 'en' } }),
  };
});
vi.mock('../../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: () => true, profile: { id: 'user-1' }, dataAccess: { mode: 'all', nodes: [] } }),
}));
vi.mock('../../../api', () => ({ default: { get: apiGet } }));
const supplierProps = vi.hoisted(() => ({ current: null as null | { selectedOption?: unknown } }));
vi.mock('../../../components/fields/SupplierSelect', () => ({
  default: (props: { selectedOption?: unknown }) => { supplierProps.current = props; return null; },
}));
vi.mock('../../../components/fields/CompanySelect', () => ({ default: () => null }));
vi.mock('../../../components/fields/CostCenterSelect', () => ({
  default: (p: { required?: boolean; disableClearable?: boolean }) => (
    <div data-testid="cost-center-select" data-required={String(!!p.required)} data-clearable={String(!p.disableClearable)} />
  ),
}));
vi.mock('../../../components/fields/StatusLifecycleField', () => ({ default: () => null }));
vi.mock('./ContractFields', () => ({ BillingField: () => null, CurrencyField: () => null, NumberField: () => null, RenewalField: () => null }));
vi.mock('../../../hooks/useCostCenterTree', () => ({ useCostCenterNode: () => null }));
const placement = vi.hoisted(() => ({ current: null as null | { companyIds: ReadonlySet<string>; isCostCenterAllowed: () => boolean; placeRequired: boolean } }));
vi.mock('../../../hooks/usePlacementOptions', () => ({ useContractPlacementFilter: () => placement.current }));

import ContractPropertiesDrawer, { type ContractFormValues } from './ContractPropertiesDrawer';

const VALUES: ContractFormValues = {
  supplier_id: 'supplier-1',
  company_id: 'company-1',
  cost_center_id: '',
  owner_user_id: 'user-7',
  start_date: '2026-01-01',
  duration_months: 12,
  notice_period_months: 3,
  auto_renewal: false,
  yearly_amount_at_signature: 1000,
  currency: 'EUR',
  billing_frequency: 'annual' as ContractFormValues['billing_frequency'],
  status: 'enabled',
  disabled_at: null,
  created_at: null,
  updated_at: null,
};

const SALESFORCE = { id: 'supplier-1', item_number: 3, name: 'Salesforce', erp_supplier_id: 'SUP-003', status: 'enabled' };

function renderDrawer(props: { disabled?: boolean; onPatch?: (patch: unknown) => void; supplierOption?: Record<string, unknown> | null } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <ContractPropertiesDrawer
          values={VALUES}
          names={{ supplier: SALESFORCE.name, company: null, owner: 'Luca Ferrari' }}
          supplierOption={props.supplierOption as never}
          disabled={props.disabled ?? false}
          onPatch={props.onPatch ?? vi.fn()}
          onTyped={vi.fn()}
          onCommit={vi.fn()}
        />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('ContractPropertiesDrawer start', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockResolvedValue({ data: { items: [] } });
  });

  it('names the start date after its label, not after the placeholder', () => {
    renderDrawer();
    const input = screen.getByLabelText('Start', { exact: true });
    expect(input).toHaveAttribute('placeholder', 'labels.datePlaceholder');
    // A required label holds its text in a span, apart from the asterisk.
    expect(screen.getByText('Start', { selector: '.kanap-field-label, .kanap-field-label > span' })).toBeInTheDocument();
  });
});

describe('ContractPropertiesDrawer owner', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockImplementation(async (_url: string, config?: { params?: { ids?: string } }) => (
      config?.params?.ids
        ? { data: { items: [] } }
        : { data: { items: [{ id: 'user-2', first_name: 'Marco', last_name: 'Rossi' }], hasMore: false } }
    ));
  });

  it('shows the owner as a field with the current name, and saves the person picked', async () => {
    const onPatch = vi.fn();
    renderDrawer({ onPatch });
    const field = screen.getByRole('combobox', { name: 'contracts.fields.owner' });
    expect(field).toHaveValue('Luca Ferrari');
    fireEvent.mouseDown(field);
    fireEvent.click(await screen.findByRole('option', { name: 'Marco Rossi' }));
    expect(onPatch).toHaveBeenCalledWith({ owner_user_id: 'user-2' });
  });

  it('shows the name in a disabled field to a reader', () => {
    renderDrawer({ disabled: true });
    const field = screen.getByRole('combobox', { name: 'contracts.fields.owner' });
    expect(field).toHaveValue('Luca Ferrari');
    expect(field).toBeDisabled();
  });
});

describe('ContractPropertiesDrawer supplier', () => {
  beforeEach(() => {
    supplierProps.current = null;
    apiGet.mockReset();
    apiGet.mockResolvedValue({ data: { items: [] } });
  });

  // The chosen supplier shows its reference (`SUP-3`) and its ERP ID in the list, as the others do.
  it('gives the picker the saved supplier as the detail returns it, reference included', () => {
    renderDrawer({ supplierOption: SALESFORCE });
    expect(supplierProps.current?.selectedOption).toEqual(SALESFORCE);
  });

  it('gives no label for a supplier the detail does not describe (a pick not saved yet)', () => {
    renderDrawer({ supplierOption: { ...SALESFORCE, id: 'supplier-9' } });
    expect(supplierProps.current?.selectedOption).toBeNull();
  });
});

describe('ContractPropertiesDrawer place', () => {
  beforeEach(() => {
    placement.current = null;
    apiGet.mockReset();
    apiGet.mockResolvedValue({ data: { items: [] } });
  });

  it('lets an unscoped person clear the place', () => {
    renderDrawer();
    const field = screen.getByTestId('cost-center-select');
    expect(field).toHaveAttribute('data-clearable', 'true');
    expect(field).toHaveAttribute('data-required', 'false');
  });

  // A contract held only through its place: the server refuses it without one.
  it('marks the place required and not clearable when the access needs it', () => {
    placement.current = { companyIds: new Set(['company-1']), isCostCenterAllowed: () => false, placeRequired: true };
    renderDrawer();
    const field = screen.getByTestId('cost-center-select');
    expect(field).toHaveAttribute('data-clearable', 'false');
    expect(field).toHaveAttribute('data-required', 'true');
  });

  // The requirement is about what this person may save: a contract she only reads shows no mark.
  it('does not mark the place required on a contract the person only reads', () => {
    placement.current = { companyIds: new Set(['company-1']), isCostCenterAllowed: () => false, placeRequired: true };
    renderDrawer({ disabled: true });
    expect(screen.getByTestId('cost-center-select')).toHaveAttribute('data-required', 'false');
  });
});
