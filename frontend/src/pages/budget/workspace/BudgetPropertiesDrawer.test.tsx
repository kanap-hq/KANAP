import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../../hooks/useCurrencySettings', () => ({ default: () => ({ data: null }) }));
// The pickers load their options from the API; they only report the props this file checks.
vi.mock('../../../components/fields/SupplierSelect', () => ({
  default: (p: { required?: boolean; hideLabel?: boolean; label?: string }) => (
    <div data-testid="supplier-select" data-required={String(!!p.required)} data-hide-label={String(!!p.hideLabel)} data-label={p.label ?? ''} />
  ),
}));
vi.mock('../../../components/fields/CompanySelect', () => ({
  default: (p: { disableClearable?: boolean; hideLabel?: boolean; label?: string; allowedCompanyIds?: ReadonlySet<string> | null }) => (
    <div
      data-testid="company-select"
      data-clearable={String(!p.disableClearable)}
      data-hide-label={String(!!p.hideLabel)}
      data-label={p.label ?? ''}
      data-allowed={p.allowedCompanyIds ? [...p.allowedCompanyIds].sort().join(',') : 'all'}
    />
  ),
}));
// The placements a limited data access allows (null: unscoped, no filter).
const placement = vi.hoisted(() => ({
  filter: null as null | {
    companyIds: ReadonlySet<string>;
    isCostCenterAllowed: (node: { id: string; company_id: string | null }) => boolean;
    costCenterRequired: boolean;
  },
  companies: [] as Array<string | null>,
}));
vi.mock('../../../hooks/usePlacementOptions', () => ({
  useLinePlacementFilter: (companyId: string | null) => {
    placement.companies.push(companyId);
    return placement.filter;
  },
}));
vi.mock('../../../components/fields/AccountSelect', () => ({
  default: (p: { disableClearable?: boolean; required?: boolean; nature?: string; hideLabel?: boolean; label?: string }) => (
    <div data-testid="account-select" data-clearable={String(!p.disableClearable)} data-required={String(!!p.required)} data-nature={p.nature ?? ''} data-hide-label={String(!!p.hideLabel)} data-label={p.label ?? ''} />
  ),
}));
vi.mock('../../../components/fields/AnalyticsCategorySelect', () => ({
  default: (p: { axisId: string; label?: string; lineType?: string; disableClearable?: boolean; value: string | null; onChange: (v: string | null) => void }) => (
    <div data-testid={`analytics-select-${p.axisId}`} data-label={p.label} data-line-type={p.lineType ?? ''} data-clearable={String(!p.disableClearable)}>
      {p.value ?? ''}
      <button type="button" onClick={() => p.onChange(`value-${p.axisId}`)}>{`pick ${p.axisId}`}</button>
      <button type="button" onClick={() => p.onChange(null)}>{`clear ${p.axisId}`}</button>
    </div>
  ),
}));
// The tenant's dimensions, set per test; the hook's own core orders them and names the default.
const dimensions = vi.hoisted(() => ({ list: [] as unknown[], isError: false }));
vi.mock('../../../hooks/useAnalyticsAxes', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../../hooks/useAnalyticsAxes')>();
  const t = ((key: string) => key) as unknown as Parameters<typeof mod.buildAnalyticsAxes>[1];
  return {
    ...mod,
    useAnalyticsAxes: (options?: { scope?: 'opex' | 'capex' | null }) => (
      mod.buildAnalyticsAxes(dimensions.list as never, t, true, dimensions.isError, undefined, options?.scope)
    ),
  };
});
// The person picker reads its group from the API; here it only reports the props this file checks.
vi.mock('../../../components/fields/UserSelect', () => ({
  default: (p: { label?: string; suggestedFirst?: { costCenterId: string | null } | null }) => (
    <div
      data-testid={`user-select-${p.label ?? ''}`}
      data-suggested-center={p.suggestedFirst?.costCenterId ?? 'none'}
    />
  ),
}));
vi.mock('../../../components/fields/CostCenterSelect', () => ({
  default: (p: {
    value: string | null;
    selectable?: string;
    companyId?: string | null;
    selectedOption?: { code: string } | null;
    isAllowed?: ((node: { id: string; company_id: string | null }) => boolean) | null;
    required?: boolean;
    disableClearable?: boolean;
    onChange: (v: string | null, node: unknown) => void;
  }) => (
    <div
      data-testid="cost-center-select"
      data-required={String(!!p.required)}
      data-clearable={String(!p.disableClearable)}
      data-selectable={p.selectable}
      data-company={p.companyId ?? ''}
      data-known={p.selectedOption?.code ?? ''}
      data-allowed={p.isAllowed ? [{ id: 'cc-1', company_id: 'company-1' }, { id: 'cc-2', company_id: 'company-2' }].filter((n) => p.isAllowed!(n)).map((n) => n.id).join(',') : 'all'}
    >
      {p.value ?? ''}
      <button type="button" onClick={() => p.onChange('cc-2', { id: 'cc-2', company_id: 'company-2' })}>pick cost center</button>
      <button type="button" onClick={() => p.onChange(null, null)}>clear cost center</button>
    </div>
  ),
}));
// Two cost centers, one per company. The node hook as the drawer calls it: the detail's node when it
// names the id, otherwise the tree's (each such read recorded: it would load the tree).
const treeReads = vi.hoisted(() => ({ ids: [] as string[] }));
vi.mock('../../../hooks/useCostCenterTree', () => {
  const node = (id: string, company_id: string, company_name: string) => ({
    id, code: id.toUpperCase(), name: id, kind: 'cost_center', parent_id: null, company_id, company_name,
    owner_user_id: null, owner_name: null, status: 'enabled', disabled_at: null, sort_order: 0, depth: 0, path: id, path_ids: [id],
  });
  const byId = new Map([node('cc-1', 'company-1', 'First company'), node('cc-2', 'company-2', 'Second company')].map((n) => [n.id, n]));
  return {
    useCostCenterNode: (id: string | null, known?: { id: string } | null) => {
      if (!id) return null;
      if (known?.id === id) return known;
      treeReads.ids.push(id);
      return byId.get(id) ?? null;
    },
  };
});

import { BUDGET_NATURE_CONFIG } from '../natureConfig';
import BudgetPropertiesDrawer from './BudgetPropertiesDrawer';

let nature: 'opex' | 'capex' = 'opex';
const otherNature = () => BUDGET_NATURE_CONFIG[nature].otherNature;

const noop = () => undefined;

const dimension = (id: string, name: string | null, sort_order: number, extra: Record<string, unknown> = {}) => ({
  id, code: id, name, description: null, sort_order, is_default: false, status: 'enabled', disabled_at: null, ...extra,
});
// Out of order on purpose; the default has no name, one dimension is disabled.
const DIMENSIONS = [
  dimension('activity', 'Activity', 3),
  dimension('old', 'Old', 2, { status: 'disabled', disabled_at: '2020-01-01T00:00:00.000Z' }),
  dimension('nature', 'Nature', 1),
  dimension('default', null, 0, { is_default: true }),
];

function renderDrawer(props: Partial<React.ComponentProps<typeof BudgetPropertiesDrawer>>) {
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <BudgetPropertiesDrawer
        nature={nature}
        supplierId=""
        payingCompanyId=""
        accountId=""
        currency="EUR"
        analyticsValues={{}}
        costCenterId=""
        runBuild=""
        effectiveStart="2026-01-01"
        onSupplierChange={noop}
        onPayingCompanyChange={noop}
        onAccountChange={noop}
        onCurrencyChange={noop}
        onAnalyticsValueChange={noop}
        onCostCenterChange={noop}
        onRunBuildChange={noop}
        onEffectiveStartChange={noop}
        {...props}
      />
    </ThemeProvider>,
  );
}

describe.each(['opex', 'capex'] as const)('BudgetPropertiesDrawer %s', (lineNature) => {
  beforeEach(() => { nature = lineNature; });
describe('BudgetPropertiesDrawer required pickers', () => {
  it('leaves the supplier optional and lets company and account be cleared only on create', () => {
    const { unmount } = renderDrawer({ mode: 'create' });
    expect(screen.getByTestId('supplier-select')).toHaveAttribute('data-required', 'false');
    expect(screen.getByTestId('account-select')).toHaveAttribute('data-required', 'true');
    expect(screen.getByTestId('company-select')).toHaveAttribute('data-clearable', 'true');
    expect(screen.getByTestId('account-select')).toHaveAttribute('data-clearable', 'true');
    unmount();

    renderDrawer({ mode: 'edit' });
    expect(screen.getByTestId('company-select')).toHaveAttribute('data-clearable', 'false');
    expect(screen.getByTestId('account-select')).toHaveAttribute('data-clearable', 'false');
  });
});

describe('BudgetPropertiesDrawer account', () => {
  it.each(['create', 'edit'] as const)('offers only the accounts OPEX lines may use in %s mode', (mode) => {
    renderDrawer({ mode });
    expect(screen.getByTestId('account-select')).toHaveAttribute('data-nature', nature);
  });

  it('shows supplier, company and account in the drawer list style, as the dimension pickers', () => {
    renderDrawer({ mode: 'edit' });
    for (const id of ['supplier-select', 'company-select', 'account-select']) {
      expect(screen.getByTestId(id)).toHaveAttribute('data-hide-label', 'true');
    }
  });

  it('names the hidden-label pickers after their row, for assistive technology', () => {
    renderDrawer({ mode: 'edit' });
    expect(screen.getByTestId('supplier-select')).toHaveAttribute('data-label', 'opex.fields.supplier');
    expect(screen.getByTestId('company-select')).toHaveAttribute('data-label', 'opex.fields.payingCompany');
    expect(screen.getByTestId('account-select')).toHaveAttribute('data-label', 'opex.fields.account');
  });
});

describe('BudgetPropertiesDrawer end of validity', () => {
  it('offers one optional end date on create, as the local end of that day', () => {
    const onDisabledAtChange = vi.fn();
    renderDrawer({ mode: 'create', disabledAt: null, onDisabledAtChange });

    expect(screen.getByText('opex.fields.endOfValidity')).toBeTruthy();
    expect(screen.queryByText('opex.fields.endOfValidityHint')).toBeNull();
    expect(screen.queryByText('opex.fields.effectiveEnd')).toBeNull();

    // Two date fields in the dates group: effective start, then end of validity.
    // The date placeholder is translated; the mocked `t` returns its key.
    const inputs = screen.getAllByPlaceholderText('labels.datePlaceholder');
    expect(inputs).toHaveLength(2);
    fireEvent.focus(inputs[1]);
    fireEvent.change(inputs[1], { target: { value: '31/12/2027' } });
    expect(onDisabledAtChange).not.toHaveBeenCalled();
    fireEvent.blur(inputs[1]);

    expect(onDisabledAtChange.mock.calls).toEqual([[new Date(2027, 11, 31, 23, 59, 0, 0).toISOString()]]);
  });

  // The line page saves the effective start at once (one PATCH per value): a day typed over the
  // saved one ("1", then "5") is one write, when the field is left.
  it('writes a retyped effective start once, when the field is left', async () => {
    const user = userEvent.setup();
    const onEffectiveStartChange = vi.fn();
    renderDrawer({ mode: 'edit', effectiveStart: '2026-01-21', onEffectiveStartChange });
    const start = screen.getAllByPlaceholderText('labels.datePlaceholder')[0] as HTMLInputElement;
    await user.click(start);
    start.setSelectionRange(0, 2);
    await user.keyboard('15');
    expect(start.value).toBe('15/01/2026');
    expect(onEffectiveStartChange).not.toHaveBeenCalled();
    await user.tab();
    expect(onEffectiveStartChange.mock.calls).toEqual([['2026-01-15']]);
  });

  it('keeps the end of validity inside the lifecycle group when editing', () => {
    renderDrawer({ mode: 'edit', disabledAt: null, onDisabledAtChange: noop, onDisableNow: noop });

    expect(screen.getAllByText('opex.fields.endOfValidity')).toHaveLength(1);
    expect(screen.queryByText('opex.fields.endOfValidityHint')).toBeNull();
    expect(screen.queryByText('opex.fields.effectiveEnd')).toBeNull();
  });

  // Regression: the page saves the date and its derived status in one write. A second, status-only
  // write from the same pick raced it and could clear the date just picked.
  it('reports a picked end date once when editing, and no status change beside it', () => {
    const onDisabledAtChange = vi.fn();
    const onStatusChange = vi.fn();
    // A caller still wiring a status handler must not get a second write from the same pick.
    const legacy = { onStatusChange } as Partial<React.ComponentProps<typeof BudgetPropertiesDrawer>>;
    renderDrawer({ mode: 'edit', status: 'enabled', disabledAt: null, onDisabledAtChange, onDisableNow: noop, ...legacy });

    // The calendar inside the lifecycle group (the dates group has its own), picking today.
    const lifecycle = screen.getByText('opex.fields.lifecycle').parentElement as HTMLElement;
    fireEvent.click(within(lifecycle).getByRole('button', { name: 'labels.openCalendar' }));
    fireEvent.click(screen.getByRole('button', { name: 'calendar.today' }));

    const now = new Date();
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 0, 0);
    expect(onDisabledAtChange.mock.calls).toEqual([[endOfToday.toISOString()]]);
    expect(onStatusChange).not.toHaveBeenCalled();
  });

  // The server sets the end of validity from its own clock: no browser time leaves the drawer.
  it('asks the page to disable now when the switch is turned off', () => {
    const onDisabledAtChange = vi.fn();
    const onDisableNow = vi.fn();
    renderDrawer({ mode: 'edit', status: 'enabled', disabledAt: null, onDisabledAtChange, onDisableNow });
    const lifecycle = screen.getByText('opex.fields.lifecycle').parentElement as HTMLElement;
    fireEvent.click(within(lifecycle).getByRole('checkbox'));
    expect(onDisableNow).toHaveBeenCalledTimes(1);
    expect(onDisabledAtChange).not.toHaveBeenCalled();
  });
});

describe('BudgetPropertiesDrawer created and updated', () => {
  // The default year mode drops the current year ("9 Nov"). Both dates keep it, as on a contract.
  it('shows the year on both dates, including a date of the current year', () => {
    const year = new Date().getFullYear();
    const createdAt = `${year}-11-09T08:00:00.000Z`;
    const updatedAt = `${year}-03-04T18:30:00.000Z`;
    renderDrawer({ mode: 'edit', createdAt, updatedAt });

    const valueOf = (label: string) => {
      const row = screen.getByText(label).closest('.kanap-field-label')?.parentElement;
      expect(row).toBeTruthy();
      return row?.textContent ?? '';
    };

    expect(valueOf('opex.fields.created')).toContain(`${year}`);
    expect(valueOf('opex.fields.updated')).toContain(`${year}`);
    expect(valueOf('opex.fields.created')).toContain(`9 Nov ${year}`);
    expect(valueOf('opex.fields.updated')).toContain(`4 Mar ${year}`);
  });
});

describe('BudgetPropertiesDrawer linked value marks', () => {
  it('puts an orange dot beside the label of a field a check marks, its sentence in the name and tooltip', () => {
    dimensions.list = [dimension('nature', 'Nature', 1), dimension('activity', 'Activity', 2)];
    renderDrawer({ fieldMarks: { run_build: 'Order OI-1 expects build', 'dimension:activity': 'Order OI-1 expects Operations' } });
    expect(screen.getByRole('img', { name: 'Order OI-1 expects build' })).toHaveAttribute('data-testid', 'field-mark-run_build');
    expect(screen.getByRole('img', { name: 'Order OI-1 expects Operations' })).toHaveAttribute('data-testid', 'field-mark-dimension:activity');
    expect(screen.queryByTestId('field-mark-dimension:nature')).toBeNull();
    // Beside the label of its own field: the label holds the field's name and the dot, nothing else.
    const labelOf = (testId: string) => screen.getByTestId(testId).parentElement!.parentElement!;
    expect(labelOf('field-mark-run_build')).toHaveTextContent(/^opex\.fields\.runBuild$/);
    expect(labelOf('field-mark-dimension:activity')).toHaveTextContent(/^Activity$/);
    expect(screen.getByText('Nature')).toBeInTheDocument();
  });

  // A text field answers `:focus-visible` to a click as well as to Tab: the browser's answer is stood in for, always true.
  // What tells a click from the keyboard is the panel's own memory of the last press.
  afterEach(() => { vi.restoreAllMocks(); });
  const focusVisible = () => {
    const matches = Element.prototype.matches;
    return vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      return selector === ':focus-visible' ? this === document.activeElement : matches.call(this, selector);
    });
  };
  const markedActivity = () => {
    dimensions.list = [dimension('nature', 'Nature', 1), dimension('activity', 'Activity', 2)];
    renderDrawer({ fieldMarks: { 'dimension:activity': 'Order OI-1 expects Operations' } });
    return {
      nature: within(screen.getByTestId('analytics-select-nature')).getByRole('button', { name: 'pick nature' }),
      marked: within(screen.getByTestId('analytics-select-activity')).getByRole('button', { name: 'pick activity' }),
    };
  };
  // The keyboard reaches the marked field: Tab from the field above it.
  const tabToMarked = async (user: ReturnType<typeof userEvent.setup>, nature: HTMLElement, marked: HTMLElement) => {
    act(() => nature.focus());
    await user.tab();
    await user.tab();
    expect(marked).toHaveFocus();
  };

  it('opens the sentence when Tab reaches the marked field and closes it when the next Tab leaves', async () => {
    focusVisible();
    const user = userEvent.setup();
    const { nature, marked } = markedActivity();
    // An unmarked field opens nothing.
    await user.tab();
    expect(screen.queryByRole('tooltip')).toBeNull();
    await tabToMarked(user, nature, marked);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Order OI-1 expects Operations');
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  });

  it('opens no sentence when a click focuses the marked field, nor when the focus comes back by program after it', async () => {
    focusVisible();
    const user = userEvent.setup();
    const { nature, marked } = markedActivity();
    await user.click(marked);
    expect(screen.queryByRole('tooltip')).toBeNull();
    await user.click(nature);
    act(() => marked.focus());
    expect(marked).toHaveFocus();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('opens the sentence again for Tab after a click', async () => {
    focusVisible();
    const user = userEvent.setup();
    const { nature, marked } = markedActivity();
    await user.click(nature);
    await user.tab();
    await user.tab();
    expect(marked).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Order OI-1 expects Operations');
  });

  it('closes the open sentence on a press of the mouse in the panel, and on Escape', async () => {
    focusVisible();
    const user = userEvent.setup();
    const { nature, marked } = markedActivity();
    await tabToMarked(user, nature, marked);
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    await user.pointer({ keys: '[MouseLeft>]', target: screen.getByText('opex.fields.supplier') });
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    await user.pointer({ keys: '[/MouseLeft]' });

    await tabToMarked(user, nature, marked);
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  });

  it('marks nothing without a check', () => {
    dimensions.list = [dimension('activity', 'Activity', 2)];
    renderDrawer({});
    expect(document.querySelector('[data-testid^="field-mark-"]')).toBeNull();
  });
});

describe('BudgetPropertiesDrawer cost center and run or build', () => {
  it.each(['create', 'edit'] as const)('shows both rows in %s mode, the cost center picking cost centers only', (mode) => {
    renderDrawer({ mode, costCenterId: 'cc-1', payingCompanyId: 'company-1' });
    expect(screen.getByText('opex.fields.costCenter')).toBeInTheDocument();
    expect(screen.getByText('opex.fields.runBuild')).toBeInTheDocument();
    expect(screen.getByTestId('cost-center-select')).toHaveAttribute('data-selectable', 'cost_centers');
    expect(screen.getByTestId('cost-center-select')).toHaveTextContent('cc-1');
  });

  it('gives both owner pickers the line cost centre, and none when the line has none', () => {
    const first = renderDrawer({
      mode: 'create',
      costCenterId: 'cc-1',
      onOwnerItChange: noop,
      onOwnerBusinessChange: noop,
    });
    expect(screen.getByTestId('user-select-opex.metadata.itOwner')).toHaveAttribute('data-suggested-center', 'cc-1');
    expect(screen.getByTestId('user-select-opex.metadata.businessOwner')).toHaveAttribute('data-suggested-center', 'cc-1');
    first.unmount();

    renderDrawer({
      mode: 'create',
      costCenterId: '',
      onOwnerItChange: noop,
      onOwnerBusinessChange: noop,
    });
    expect(screen.getByTestId('user-select-opex.metadata.itOwner')).toHaveAttribute('data-suggested-center', 'none');
    expect(screen.getByTestId('user-select-opex.metadata.businessOwner')).toHaveAttribute('data-suggested-center', 'none');
  });

  it('narrows the cost centers to the paying company, unless that company follows the cost center', () => {
    const { unmount } = renderDrawer({ mode: 'edit', costCenterId: 'cc-1', payingCompanyId: 'company-2' });
    expect(screen.getByTestId('cost-center-select')).toHaveAttribute('data-company', 'company-2');
    unmount();

    const second = renderDrawer({ mode: 'create', payingCompanyId: '' });
    expect(screen.getByTestId('cost-center-select')).toHaveAttribute('data-company', '');
    second.unmount();

    renderDrawer({ mode: 'create', costCenterId: 'cc-2', payingCompanyId: 'company-2', companyFollowsCostCenter: true });
    expect(screen.getByTestId('cost-center-select')).toHaveAttribute('data-company', '');
  });

  it('reports a picked cost center, and a cleared one as empty', () => {
    const onCostCenterChange = vi.fn();
    renderDrawer({ mode: 'edit', onCostCenterChange });
    fireEvent.click(screen.getByRole('button', { name: 'pick cost center' }));
    fireEvent.click(screen.getByRole('button', { name: 'clear cost center' }));
    expect(onCostCenterChange.mock.calls).toEqual([['cc-2', { id: 'cc-2', company_id: 'company-2' }], ['', null]]);
  });

  it("reads the line's cost center from the detail: label and company without the tree", () => {
    treeReads.ids = [];
    const detail = {
      id: 'cc-9', code: 'CC-9', name: 'From the detail', kind: 'cost_center' as const, status: 'enabled' as const,
      company_id: 'company-9', company_name: 'Detail company', owner_user_id: null, owner_name: null,
    };
    const { unmount } = renderDrawer({ mode: 'edit', costCenterId: 'cc-9', payingCompanyId: 'company-1', references: { cost_center: detail } });
    expect(screen.getByTestId('cost-center-select')).toHaveAttribute('data-known', 'CC-9');
    expect(screen.getByText('opex.fields.costCenterCompanyHint')).toBeInTheDocument();
    expect(treeReads.ids).toEqual([]);
    unmount();

    // A pick the detail does not name yet: the picker gets no label, the hint reads the tree.
    renderDrawer({ mode: 'edit', costCenterId: 'cc-1', payingCompanyId: 'company-2', references: { cost_center: detail } });
    expect(screen.getByTestId('cost-center-select')).toHaveAttribute('data-known', '');
    expect(screen.getByText('opex.fields.costCenterCompanyHint')).toBeInTheDocument();
    expect(treeReads.ids).toContain('cc-1');
  });

  it('says whose cost center it is when the paying company differs, and only then', () => {
    const { unmount } = renderDrawer({ mode: 'edit', costCenterId: 'cc-1', payingCompanyId: 'company-2' });
    expect(screen.getByText('opex.fields.costCenterCompanyHint')).toBeInTheDocument();
    unmount();

    renderDrawer({ mode: 'edit', costCenterId: 'cc-1', payingCompanyId: 'company-1' });
    expect(screen.queryByText('opex.fields.costCenterCompanyHint')).toBeNull();
  });

  it('offers run, build and nothing', () => {
    const onRunBuildChange = vi.fn();
    const { unmount } = renderDrawer({ mode: 'edit', runBuild: '', onRunBuildChange });
    // The select is named after its row.
    expect(screen.getByRole('combobox', { name: 'opex.fields.runBuild' })).toHaveTextContent('common:selects.notSet');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'opex.fields.runBuild' }));
    const listbox = within(screen.getByRole('listbox'));
    expect(listbox.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'common:selects.notSet', 'opex.runBuild.run', 'opex.runBuild.build',
    ]);
    fireEvent.click(listbox.getByText('opex.runBuild.build'));
    expect(onRunBuildChange).toHaveBeenLastCalledWith('build');
    unmount();

    renderDrawer({ mode: 'edit', runBuild: 'run', onRunBuildChange });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'opex.fields.runBuild' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByText('common:selects.notSet'));
    expect(onRunBuildChange).toHaveBeenLastCalledWith('');
  });
});

describe('BudgetPropertiesDrawer analytics dimensions', () => {
  beforeEach(() => {
    dimensions.list = DIMENSIONS;
    dimensions.isError = false;
  });

  it.each(['create', 'edit'] as const)('shows one select per enabled dimension, in dimension order, named after it (%s)', (mode) => {
    renderDrawer({ mode, analyticsValues: { default: 'value-1', old: 'value-9' } });
    const selects = screen.getAllByTestId(/^analytics-select-/);
    expect(selects.map((el) => el.getAttribute('data-testid'))).toEqual([
      'analytics-select-default', 'analytics-select-nature', 'analytics-select-activity',
    ]);
    // The default dimension has no name yet: the translated default label names it.
    expect(selects.map((el) => el.getAttribute('data-label'))).toEqual([
      'master-data:analytics.analyticsCategoryFallback', 'Nature', 'Activity',
    ]);
    expect(screen.getByText('master-data:analytics.analyticsCategoryFallback')).toBeInTheDocument();
    expect(screen.getByText('Nature')).toBeInTheDocument();
    expect(screen.queryByText('Old')).toBeNull();
    expect(screen.getByTestId('analytics-select-default')).toHaveTextContent('value-1');
    expect(screen.getByTestId('analytics-select-nature')).not.toHaveTextContent('value');
    // Each select offers only the values OPEX lines may use.
    expect(selects.map((el) => el.getAttribute('data-line-type'))).toEqual([nature, nature, nature]);
  });

  it.each(['create', 'edit'] as const)('shows no select for a dimension used for CAPEX lines only, even with a held value (%s)', (mode) => {
    dimensions.list = [
      ...DIMENSIONS,
      dimension('investment', 'Investment type', 4, { applies_to: lineNature === 'opex' ? 'capex' : 'opex' }),
      dimension('licence', 'Licence model', 5, { applies_to: lineNature }),
    ];
    renderDrawer({ mode, analyticsValues: { default: 'value-1', investment: 'value-7' } });
    expect(screen.getAllByTestId(/^analytics-select-/).map((el) => el.getAttribute('data-testid'))).toEqual([
      'analytics-select-default', 'analytics-select-nature', 'analytics-select-activity', 'analytics-select-licence',
    ]);
    expect(screen.queryByText('Investment type')).toBeNull();
  });

  it('names the default dimension once it has a name', () => {
    dimensions.list = [dimension('default', 'Cost type', 0, { is_default: true })];
    renderDrawer({ mode: 'edit' });
    expect(screen.getByTestId('analytics-select-default')).toHaveAttribute('data-label', 'Cost type');
    expect(screen.getByText('Cost type')).toBeInTheDocument();
  });

  it('reports a picked value and a cleared one with their dimension', () => {
    const onAnalyticsValueChange = vi.fn();
    renderDrawer({ mode: 'edit', analyticsValues: { default: 'value-1' }, onAnalyticsValueChange });
    fireEvent.click(screen.getByRole('button', { name: 'pick nature' }));
    fireEvent.click(screen.getByRole('button', { name: 'clear default' }));
    expect(onAnalyticsValueChange.mock.calls).toEqual([['nature', 'value-nature'], ['default', null]]);
  });

  it.each(['create', 'edit'] as const)('says so in one line when the dimensions cannot be loaded (%s)', (mode) => {
    dimensions.list = [];
    dimensions.isError = true;
    renderDrawer({ mode });
    expect(screen.getByText('shared.dimensionsLoadFailed')).toBeInTheDocument();
    expect(screen.queryAllByTestId(/^analytics-select-/)).toHaveLength(0);
    // The rest of the drawer is still there.
    expect(screen.getByText('opex.fields.runBuild')).toBeInTheDocument();
  });

  it('marks the dimensions required for OPEX lines, and only those', () => {
    dimensions.list = [
      ...DIMENSIONS.map((entry) => (entry.id === 'nature' ? { ...entry, required: true } : entry)),
      // Required for CAPEX lines only: no select here at all.
      dimension('investment', 'Investment type', 4, { applies_to: lineNature === 'opex' ? 'capex' : 'opex', required: true }),
    ];
    renderDrawer({ mode: 'edit' });
    const label = (name: string) => screen.getByText(name).closest('.kanap-field-label');
    expect(label('Nature')).toHaveTextContent('Nature*');
    expect(label('Activity')).toHaveTextContent(/^Activity$/);
    expect(label('master-data:analytics.analyticsCategoryFallback')).not.toHaveTextContent('*');
    expect(screen.queryByText('Investment type')).toBeNull();
  });

  it('keeps a held value on a required dimension from being cleared, and nothing else', () => {
    dimensions.list = DIMENSIONS.map((entry) => (entry.id === 'nature' || entry.id === 'activity' ? { ...entry, required: true } : entry));
    const { unmount } = renderDrawer({ mode: 'edit', analyticsValues: { default: 'value-1', nature: 'value-2' } });
    // Required and held: replaced, never removed.
    expect(screen.getByTestId('analytics-select-nature')).toHaveAttribute('data-clearable', 'false');
    // Required with no value yet, or held on an optional dimension: as before.
    expect(screen.getByTestId('analytics-select-activity')).toHaveAttribute('data-clearable', 'true');
    expect(screen.getByTestId('analytics-select-default')).toHaveAttribute('data-clearable', 'true');
    unmount();

    // A new line: everything can still be cleared before it is created.
    renderDrawer({ mode: 'create', analyticsValues: { nature: 'value-2' } });
    expect(screen.getByTestId('analytics-select-nature')).toHaveAttribute('data-clearable', 'true');
  });

  it('shows no such line when the dimensions load', () => {
    renderDrawer({ mode: 'edit' });
    expect(screen.queryByText('shared.dimensionsLoadFailed')).toBeNull();
  });

  it('names each currency with its code and name, without a dash', () => {
    renderDrawer({ mode: 'edit', currency: 'EUR' });
    expect(screen.getByDisplayValue(/^EUR · /)).toBeInTheDocument();
  });
});

  it('shows Type first, with a neutral badge and an optional change action', () => {
    const onChangeType = vi.fn();
    renderDrawer({ onChangeType });
    const labels = screen.getAllByText('budget.type');
    expect(labels).toHaveLength(1);
    expect(labels[0].compareDocumentPosition(screen.getByText('opex.fields.supplier')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(BUDGET_NATURE_CONFIG[nature].typeLabel)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'budget.changeType' }));
    expect(onChangeType).toHaveBeenCalledOnce();
  });

  it.each(['create', 'edit'] as const)('offers both Types as a menu when the type may be picked (%s), and reports the selected nature', (mode) => {
    const onNatureChange = vi.fn();
    renderDrawer({ mode, onNatureChange, onChangeType: vi.fn() });
    const select = screen.getByRole('combobox', { name: 'budget.type' });
    expect(select).toHaveTextContent(BUDGET_NATURE_CONFIG[nature].typeLabel);
    // A menu, not the badge with its dialog.
    expect(screen.queryByRole('button', { name: 'budget.changeType' })).toBeNull();
    fireEvent.mouseDown(select);
    fireEvent.click(screen.getByRole('option', { name: BUDGET_NATURE_CONFIG[otherNature()].typeLabel }));
    expect(onNatureChange).toHaveBeenCalledWith(otherNature());
  });

  it('draws a new line\'s draft with the rows it is written with live and the others dimmed, in their place', () => {
    dimensions.list = [
      dimension('menu', 'Menu', 1, { required: true }),
      dimension('tag', 'Tag', 2),
    ];
    renderDrawer({ mode: 'edit', draft: true, onNatureChange: vi.fn(), onDisabledAtChange: vi.fn(), onDisableNow: vi.fn() });
    const dimmed = (text: string) => {
      const label = [...document.querySelectorAll('.kanap-field-label')].find((el) => el.textContent?.startsWith(text));
      if (!label) throw new Error(`no label ${text}`);
      return !!label.closest('[data-testid="creation-preview"]');
    };
    expect(screen.getByRole('combobox', { name: 'budget.type' }).closest('[data-testid="creation-preview"]')).toBeNull();
    // Every dimension and Run or build are live: a value fills its linked fields before the line is written.
    for (const label of ['opex.fields.costCenter', 'opex.fields.payingCompany', 'opex.fields.account', 'opex.fields.currency', 'Menu', 'Tag', 'opex.fields.runBuild', 'opex.fields.effectiveStart']) {
      expect(dimmed(label), label).toBe(false);
    }
    expect(screen.getByText('opex.fields.lifecycle').closest('[data-testid="creation-preview"]')).not.toBeNull();
    for (const label of ['opex.fields.supplier', 'opex.fields.created', 'opex.fields.updated']) {
      expect(dimmed(label), label).toBe(true);
    }
    // The panel's order is kept: the supplier between the type and the cost center.
    const labels = [...document.querySelectorAll('.kanap-field-label')].map((el) => el.textContent);
    expect(labels.findIndex((text) => text?.startsWith('opex.fields.supplier'))).toBeLessThan(labels.findIndex((text) => text?.startsWith('opex.fields.costCenter')));
    // A draft's company and account may still be emptied.
    expect(screen.getByTestId('company-select')).toHaveAttribute('data-clearable', 'true');
    expect(screen.getByTestId('account-select')).toHaveAttribute('data-clearable', 'true');
  });

  it('says a refusal under its field, with the mark', () => {
    renderDrawer({ mode: 'edit', draft: true, payingCompanyId: 'company-1', fieldErrors: { account: 'Selected account does not belong' } });
    const label = [...document.querySelectorAll('.kanap-field-label')].find((el) => el.textContent?.startsWith('opex.fields.account'))!;
    expect(label).toHaveAttribute('data-missing');
    expect(label.parentElement).toHaveTextContent('Selected account does not belong');
  });

  it('marks the label of a missing field and its control', () => {
    renderDrawer({ mode: 'edit', missingFields: new Set(['account']) });
    const label = (text: string) => [...document.querySelectorAll('.kanap-field-label')].find((el) => el.textContent?.startsWith(text))!;
    expect(label('opex.fields.account')).toHaveAttribute('data-missing');
    expect(label('opex.fields.payingCompany')).not.toHaveAttribute('data-missing');
  });

});

describe('BudgetPropertiesDrawer limited data access', () => {
  beforeEach(() => {
    nature = 'opex';
    placement.filter = null;
    placement.companies = [];
  });

  it('offers every company and cost center to an unscoped person', () => {
    renderDrawer({ payingCompanyId: 'company-1' });
    expect(screen.getByTestId('company-select')).toHaveAttribute('data-allowed', 'all');
    expect(screen.getByTestId('cost-center-select')).toHaveAttribute('data-allowed', 'all');
  });

  it('offers only the placements of a limited access, for the chosen paying company', () => {
    placement.filter = {
      companyIds: new Set(['company-2']),
      isCostCenterAllowed: (node) => node.id === 'cc-2',
      costCenterRequired: false,
    };
    renderDrawer({ payingCompanyId: 'company-2', mode: 'create' });
    expect(screen.getByTestId('company-select')).toHaveAttribute('data-allowed', 'company-2');
    expect(screen.getByTestId('cost-center-select')).toHaveAttribute('data-allowed', 'cc-2');
    expect(screen.getByTestId('cost-center-select')).toHaveAttribute('data-required', 'false');
    expect(placement.companies).toContain('company-2');
  });

  it('requires a cost center when the paying company is allowed only through one', () => {
    placement.filter = {
      companyIds: new Set(['company-2']),
      isCostCenterAllowed: (node) => node.id === 'cc-2',
      costCenterRequired: true,
    };
    renderDrawer({ payingCompanyId: 'company-2', costCenterId: 'cc-2', mode: 'edit' });
    const picker = screen.getByTestId('cost-center-select');
    expect(picker).toHaveAttribute('data-required', 'true');
    expect(picker).toHaveAttribute('data-clearable', 'false');
  });

  // The requirement is about what this person may save: a line she only reads shows no mark.
  it('does not mark the cost center required on a line the person only reads', () => {
    placement.filter = {
      companyIds: new Set(['company-2']),
      isCostCenterAllowed: (node) => node.id === 'cc-2',
      costCenterRequired: true,
    };
    renderDrawer({ payingCompanyId: 'company-2', mode: 'edit', disabled: true });
    expect(screen.getByTestId('cost-center-select')).toHaveAttribute('data-required', 'false');
  });

  it('asks the filter for no paying company while the company follows the cost center', () => {
    placement.filter = {
      companyIds: new Set(['company-2']),
      isCostCenterAllowed: () => true,
      costCenterRequired: false,
    };
    renderDrawer({ payingCompanyId: 'company-2', costCenterId: 'cc-2', mode: 'create', companyFollowsCostCenter: true });
    expect(placement.companies).toEqual([null]);
  });
});
