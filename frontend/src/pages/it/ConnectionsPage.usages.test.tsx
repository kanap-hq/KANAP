import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../i18n', () => ({ default: { t: (key: string) => key, language: 'en', resolvedLanguage: 'en' }, resolveSupportedLocale: () => 'en' }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));
vi.mock('../../components/PageHeader', () => ({ default: () => null }));
vi.mock('../../components/DeleteSelectedButton', () => ({ default: () => null }));
vi.mock('../../hooks/useApplicationClassificationCatalog', () => ({ default: () => ({ data: undefined }) }));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({ byField: { lifecycleStatus: [] }, labelFor: (_field: string, code: string) => code }),
}));
const features = vi.hoisted(() => ({ interfaceTargetModel: false }));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features }, isLoading: false }) }));
const grid = vi.fn();
vi.mock('../../components/ServerDataGrid', () => ({
  default: (props: unknown) => {
    grid(props);
    return null;
  },
}));

import ConnectionsPage from './ConnectionsPage';

type Props = { extraParams?: Record<string, unknown>; columns: Array<{ field?: string; valueFormatter?: (p: unknown) => string }> };
const ROW_ID = '3f1c9a52-7d4e-4b8a-9c21-5e6f7a8b9c01';

function shown() {
  render(<MemoryRouter><ConnectionsPage /></MemoryRouter>);
  const props = grid.mock.calls[grid.mock.calls.length - 1][0] as Props;
  const column = props.columns.find((c) => c.field === 'linked_interface_count')!;
  return { props, cell: (data: Record<string, unknown>) => column.valueFormatter!({ value: data.linked_interface_count, data }) };
}

describe('ConnectionsPage, linked interfaces by usage', () => {
  beforeEach(() => {
    grid.mockReset();
  });

  it('model closed: no parameter added, the count of today', () => {
    features.interfaceTargetModel = false;
    const { props, cell } = shown();
    expect(props.extraParams).toBeUndefined();
    expect(cell({ id: ROW_ID, linked_interface_count: 3 })).toBe('3');
    expect(cell({ id: ROW_ID })).toBe(cell({ id: ROW_ID, linked_interface_count: 0 }));
  });

  it('model open: the list reads the derived count, and a withheld one is not readable, never 0', () => {
    features.interfaceTargetModel = true;
    const { props, cell } = shown();
    expect(props.extraParams).toEqual({ view: 'usages' });
    expect(cell({ id: ROW_ID, linked_interface_count: 2, derived_interface_count: 2, derived_counts_withheld: false })).toBe('2');
    expect(cell({ id: ROW_ID, linked_interface_count: null, derived_interface_count: null, derived_counts_withheld: true }))
      .toBe('pages.connections.notReadable');
  });
});
