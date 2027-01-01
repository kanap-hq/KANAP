import React from 'react';
import { render } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import api from '../../api';
import CheckboxSetFilter from '../../components/CheckboxSetFilter';

const grid = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
const t = vi.hoisted(() => (key: string) => key);

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t, i18n: { language: 'fr', resolvedLanguage: 'fr' } }),
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: () => true }),
}));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'fr' }));
vi.mock('../../i18n/countries', () => ({
  useCountryName: () => (code: string) => ({ FR: 'France', DE: 'Allemagne' })[code] ?? code,
}));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({
    labelFor: (field: string, code?: string | null) => (field === 'hostingType' && code === 'on_prem' ? 'On-premises' : field === 'serverProvider' && code === 'aws' ? 'Amazon Web Services' : code || ''),
    settings: null,
    byField: { hostingType: [{ code: 'on_prem', label: 'On-premises' }, { code: 'saas', label: 'SaaS' }], serverProvider: [{ code: 'aws', label: 'Amazon Web Services' }] },
  }),
}));
vi.mock('../../api', () => ({ default: { get: vi.fn(async () => ({ data: {} })) } }));
vi.mock('../../components/ServerDataGrid', () => ({
  default: (props: Record<string, unknown>) => {
    grid.props = props;
    return null;
  },
}));
vi.mock('../../components/PageHeader', () => ({ default: () => null }));

import LocationsPage from './LocationsPage';

function columns() {
  grid.props = null;
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <MemoryRouter>
        <LocationsPage />
      </MemoryRouter>
    </ThemeProvider>,
  );
  return (grid.props as unknown as { columns: Array<Record<string, any>> }).columns;
}

function column(field: string) {
  return columns().find((candidate) => candidate.field === field)!;
}

describe('Locations list filters', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockClear();
    vi.mocked(api.get).mockImplementation(async () => ({ data: {} }));
  });

  it('filters the country by a checkbox set, labelled as the column shows it', async () => {
    const country = column('country_iso');
    expect(country.filter).toBe(CheckboxSetFilter);
    vi.mocked(api.get).mockImplementationOnce(async () => ({ data: { country_iso: ['DE', 'FR', null] } }) as any);
    const options = await country.filterParams.getValues({ context: { getQueryState: () => ({}) } });
    expect(vi.mocked(api.get)).toHaveBeenLastCalledWith('/locations/filter-values', expect.objectContaining({ params: expect.objectContaining({ fields: 'country_iso' }) }));
    expect(options).toEqual([
      { value: 'DE', label: 'Allemagne (DE)' },
      { value: null, label: 'common:filters.blank' },
      { value: 'FR', label: 'France (FR)' },
    ]);
    expect(country.filterParams.labelFormatter('FR')).toBe('France (FR)');
    expect(country.filterParams.labelFormatter(null)).toBe('common:filters.blank');
  });

  it('filters the provider by the displayed value: catalog label, operating company, blank', async () => {
    const provider = column('provider');
    expect(provider.filter).toBe(CheckboxSetFilter);
    vi.mocked(api.get).mockImplementationOnce(async () => ({ data: { provider: ['Acme', 'aws', null] } }) as any);
    const options = await provider.filterParams.getValues({ context: { getQueryState: () => ({}) } });
    expect(vi.mocked(api.get)).toHaveBeenLastCalledWith('/locations/filter-values', expect.objectContaining({ params: expect.objectContaining({ fields: 'provider' }) }));
    expect(options).toEqual([
      { value: 'Acme', label: 'Acme' },
      { value: 'aws', label: 'Amazon Web Services' },
      { value: null, label: 'common:filters.blank' },
    ]);
    expect(provider.filterParams.labelFormatter('aws')).toBe('Amazon Web Services');
    expect(provider.filterParams.labelFormatter('Acme')).toBe('Acme');
    expect(provider.filterParams.labelFormatter(null)).toBe('common:filters.blank');
  });

  it('offers the hosting types the other filters leave, and hands the server the language the countries sort in', async () => {
    const hosting = column('hosting_type');
    expect((grid.props as any).extraParams).toEqual({ lang: 'fr' });
    vi.mocked(api.get).mockImplementationOnce(async () => ({ data: { hosting_type: ['on_prem'] } }) as any);
    const filters = { country_iso: { filterType: 'set', values: ['FR'] }, hosting_type: { filterType: 'set', values: ['saas'] } };
    const options = await hosting.filterParams.getValues({ context: { getQueryState: () => ({ filters }) } });
    expect(vi.mocked(api.get)).toHaveBeenLastCalledWith('/locations/filter-values', expect.objectContaining({
      params: { fields: 'hosting_type', filters: JSON.stringify({ country_iso: filters.country_iso }) },
    }));
    expect(options).toEqual([{ value: 'on_prem', label: 'On-premises' }]);
  });
});
