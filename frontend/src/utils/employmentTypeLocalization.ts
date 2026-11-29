// The app's i18next instance (initialised in ../i18n), read without importing that module.
import i18n from 'i18next';
import type { CatalogLocale } from '../services/itOpsSettings';

// The contract types every tenant starts with, as the backend seeds them (DEFAULT_EMPLOYMENT_TYPES
// in backend/src/portfolio/portfolio-employment-type.entity.ts). A type still built in and named
// as shipped is shown in the user's language (`common:employmentTypes`); a renamed or added type
// shows its own name. The backend holds the same words for its exports
// (backend/src/it-ops-settings/shipped-catalog-labels.json, checked by catalogShippedLabels.sync.test.ts).
export const EMPLOYMENT_TYPE_SOURCE: Record<string, string> = {
  internal: 'Internal',
  external: 'External',
  apprentice: 'Apprentice',
  other: 'Other',
};

export type EmploymentTypeLike = { name: string; is_system?: boolean | null };

function shippedKey(type: EmploymentTypeLike): string | undefined {
  if (!type.is_system) return undefined;
  return Object.keys(EMPLOYMENT_TYPE_SOURCE).find((key) => EMPLOYMENT_TYPE_SOURCE[key] === type.name);
}

/** Whether the type is built in and keeps its shipped English name: the name is then shown in each user's language. */
export function keepsShippedEmploymentTypeName(type: EmploymentTypeLike): boolean {
  return shippedKey(type) !== undefined;
}

/** The name of a contract type as shown in `locale`. */
export function employmentTypeLabel(type: EmploymentTypeLike, locale: CatalogLocale): string {
  const key = shippedKey(type);
  if (!key) return type.name;
  const value = i18n.getResource(locale, 'common', `employmentTypes.${key}`);
  return typeof value === 'string' && value ? value : type.name;
}
