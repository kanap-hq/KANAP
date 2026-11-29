import { describe, expect, it } from 'vitest';
import '../i18n';
import { employmentTypeLabel, keepsShippedEmploymentTypeName } from './employmentTypeLocalization';

describe('contract type localization', () => {
  const internal = { id: 'et-1', name: 'Internal', is_system: true };

  it('shows a built-in type that keeps its shipped name in the user\'s language', () => {
    expect(employmentTypeLabel(internal, 'fr')).toBe('Interne');
    expect(employmentTypeLabel(internal, 'de')).toBe('Intern');
    expect(employmentTypeLabel(internal, 'es')).toBe('Interno');
    expect(employmentTypeLabel(internal, 'en')).toBe('Internal');
    expect(employmentTypeLabel({ name: 'Apprentice', is_system: true }, 'fr')).toBe('Apprenti');
    expect(employmentTypeLabel({ name: 'Other', is_system: true }, 'es')).toBe('Otro');
    expect(keepsShippedEmploymentTypeName(internal)).toBe(true);
  });

  it('shows a renamed built-in type and a tenant\'s own type as they are stored', () => {
    expect(employmentTypeLabel({ ...internal, name: 'Staff' }, 'fr')).toBe('Staff');
    // A type the tenant created under a shipped name is its own: not translated.
    expect(employmentTypeLabel({ name: 'Internal', is_system: false }, 'fr')).toBe('Internal');
    expect(employmentTypeLabel({ name: 'Interne' }, 'en')).toBe('Interne');
    expect(keepsShippedEmploymentTypeName({ name: 'Internal', is_system: false })).toBe(false);
  });
});
