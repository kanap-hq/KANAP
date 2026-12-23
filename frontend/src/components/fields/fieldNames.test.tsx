import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import AssetMultiSelect from './AssetMultiSelect';
import BusinessProcessMultiSelect from './BusinessProcessMultiSelect';
import BusinessProcessSelect from './BusinessProcessSelect';
import DateEUField from './DateEUField';
import DepartmentMultiSelect from './DepartmentMultiSelect';
import DepartmentSelect from './DepartmentSelect';
import EnumAutocomplete from './EnumAutocomplete';
import ServerSelect from './ServerSelect';
import UserMultiSelect from './UserMultiSelect';

vi.mock('../../api', () => ({ default: { get: vi.fn(async () => ({ data: { items: [] } })) } }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ profile: null }) }));

const noop = () => undefined;

type Case = [string, 'textbox' | 'combobox', (hideLabel: boolean) => React.ReactElement];

const FIELDS: Case[] = [
  ['DateEUField', 'textbox', (hideLabel) => <DateEUField label="Name" hideLabel={hideLabel} onChangeYmd={noop} />],
  ['AssetMultiSelect', 'combobox', (hideLabel) => <AssetMultiSelect label="Name" hideLabel={hideLabel} value={[]} onChange={noop} />],
  ['BusinessProcessMultiSelect', 'combobox', (hideLabel) => <BusinessProcessMultiSelect label="Name" hideLabel={hideLabel} value={[]} onChange={noop} />],
  ['BusinessProcessSelect', 'combobox', (hideLabel) => <BusinessProcessSelect label="Name" hideLabel={hideLabel} value={null} onChange={noop} />],
  ['DepartmentMultiSelect', 'combobox', (hideLabel) => <DepartmentMultiSelect label="Name" hideLabel={hideLabel} companyId="c-1" value={[]} onChange={noop} />],
  ['DepartmentSelect', 'combobox', (hideLabel) => <DepartmentSelect label="Name" hideLabel={hideLabel} companyId="c-1" value={null} onChange={noop} />],
  ['EnumAutocomplete', 'combobox', (hideLabel) => <EnumAutocomplete label="Name" hideLabel={hideLabel} value="" options={['a']} onChange={noop} />],
  ['ServerSelect', 'combobox', (hideLabel) => <ServerSelect label="Name" hideLabel={hideLabel} value={null} onChange={noop} />],
  ['UserMultiSelect', 'combobox', (hideLabel) => <UserMultiSelect label="Name" hideLabel={hideLabel} value={[]} onChange={noop} />],
];

function renderField(ui: React.ReactElement) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>{ui}</ThemeProvider>
    </QueryClientProvider>,
  );
}

describe.each(FIELDS)('%s accessible name', (_component, role, field) => {
  it.each([
    ['visible', false],
    ['hidden', true],
  ])('is the label when the label is %s', (_mode, hideLabel) => {
    renderField(field(hideLabel));
    expect(screen.getByRole(role, { name: 'Name' })).toBeInTheDocument();
  });
});
