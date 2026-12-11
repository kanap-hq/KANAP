import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const translation = vi.hoisted(() => ({ t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } }));
vi.mock('react-i18next', () => ({ useTranslation: () => translation, initReactI18next: { type: '3rdParty', init: () => {} } }));
vi.mock('../../utils/applicationClassification', () => ({ classificationText: (source: string) => source }));
vi.mock('../../components/fields/UserMultiSelect', () => ({ default: () => null }));
vi.mock('../../hooks/useLookupPicker', () => ({ useLookupPicker: () => lookup.picker }));
vi.mock('../../components/fields/MultiChoiceField', () => ({
  lookupFieldProps: () => ({}),
  default: (props: any) => (
    <div role="group" aria-label={props.ariaLabel}>
      {props.options.map((option: { id: string; name: string }) => (
        <button key={option.id} type="button" onClick={() => props.onChange([...props.value, option])}>{option.name}</button>
      ))}
      <span data-testid="chosen">{props.value.map((option: { name: string }) => option.name).join(', ')}</span>
    </div>
  ),
}));

const lookup = vi.hoisted(() => ({
  picker: {
    autocomplete: {},
    options: [{ id: 'c-1', name: 'Fromage SA' }, { id: 'c-2', name: 'Kaas BV' }],
    selected: [] as Array<{ id: string; name: string }>,
    hydrating: false,
    remember: () => {},
    label: (option: { name: string }) => option.name,
  },
}));
const options = vi.hoisted(() => ({
  byField: {
    lifecycleStatus: [{ code: 'active', label: 'Active' }, { code: 'frozen', label: 'Gelé', deprecated: true }],
    applicationCategory: [
      { code: 'analytics', label: 'Analytique' },
      { code: 'infrastructure', label: 'Infrastructure' },
      { code: 'legacy_tools', label: 'Outils anciens', deprecated: true },
      { code: 'atelier', label: 'Atelier' },
    ],
  },
}));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({ default: () => options }));
const catalog = vi.hoisted(() => ({
  data: {
    businessCriticalityLevels: [{ code: 'high', label: 'Élevée' }],
    cyberCriticalityLevels: [
      { code: 'critical', label: 'Critique' },
      { code: 'high', label: 'Élevée' },
      { code: 'old', label: 'Ancien niveau', deprecated: true },
    ],
  },
}));
vi.mock('../../hooks/useApplicationClassificationCatalog', () => ({ default: () => catalog }));

import { useApplicationBulkFields } from './applicationBulkFields';

/** The names a field's select offers, opened as a person would. */
function offered(field: { render: (props: any) => React.ReactNode }): string[] {
  const { unmount } = render(<>{field.render({ value: null, onChange: () => {}, label: 'field', disabled: false })}</>);
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'field' }));
  const names = within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent ?? '');
  unmount();
  return names;
}

describe('useApplicationBulkFields', () => {
  it('offers the category and the cyber criticality, with the values the workspace still offers', () => {
    const { result } = renderHook(() => useApplicationBulkFields());
    const fields = result.current;
    expect(fields.map((field) => field.key)).toEqual(['owners_business', 'owners_it', 'companies', 'category', 'lifecycle', 'criticality', 'cyber_criticality']);
    const category = fields.find((field) => field.key === 'category')!;
    expect(category.label).toBe('pages.applications.columns.category');
    expect(category.optional).toBe(false);
    expect(offered(category)).toEqual(['Analytique', 'Infrastructure', 'Atelier']);
    expect(category.changes('infrastructure', null)).toEqual({ category: 'infrastructure' });
    const cyber = fields.find((field) => field.key === 'cyber_criticality')!;
    expect(cyber.label).toBe('Cyber criticality');
    expect(cyber.optional).toBe(true);
    expect(offered(cyber)).toEqual(['Critique', 'Élevée']);
    expect(cyber.changes(null, null)).toEqual({ cyber_criticality: null });
  });

  it('offers the lifecycles still offered: a retired one goes to no record of a selection', () => {
    const { result } = renderHook(() => useApplicationBulkFields());
    expect(offered(result.current.find((field) => field.key === 'lifecycle')!)).toEqual(['Active']);
  });

  it('takes the companies picked in place of the applications\' own, none when emptied', () => {
    const { result } = renderHook(() => useApplicationBulkFields());
    const companies = result.current.find((field) => field.key === 'companies')!;
    expect(companies.label).toBe('pages.applications.columns.companies');
    expect(companies.optional).toBe(true);
    expect(companies.changes('c-1,c-2', null)).toEqual({ companies: ['c-1', 'c-2'] });
    expect(companies.changes(null, null)).toEqual({ companies: [] });
    // The picker offers the companies the lookup offers (the active ones) and hands the ids joined by commas.
    let picked: string | null = 'unset';
    render(<>{companies.render({ value: null, onChange: (value: string | null) => { picked = value; }, label: 'field', disabled: false, first: null })}</>);
    expect(within(screen.getByRole('group', { name: 'field' })).getAllByRole('button').map((button) => button.textContent)).toEqual(['Fromage SA', 'Kaas BV']);
    fireEvent.click(screen.getByRole('button', { name: 'Kaas BV' }));
    expect(picked).toBe('c-2');
  });
});
