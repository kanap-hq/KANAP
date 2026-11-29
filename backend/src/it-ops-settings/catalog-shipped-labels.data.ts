/**
 * The catalog values KANAP ships, by list and code: the English label stored for a tenant
 * (`source`) and the label the app shows in each language while the tenant keeps it. The text
 * lives in `shipped-catalog-labels.json`. The frontend holds the same text for display
 * (`frontend/src/utils/itOpsCatalogDefaults.ts` and the `it:catalogDefaults`, `common:statuses`,
 * `common:taskTypes`, `common:employmentTypes` and `classification-catalog` locale keys);
 * `frontend/src/utils/catalogShippedLabels.sync.test.ts` reads the JSON file and fails when the two differ.
 * A value may also list `former` labels a tenant still stores after a rename. Those are recognized
 * the same way while the stored label equals the former source. They are not part of the defaults.
 *
 * Imports use it so that a value typed as the user sees it ("Serveur physique") resolves to its code.
 */
// The JSON file has its own name: under ts-node, Node resolves `./x` to `x.json` before `x.ts`.
import * as shipped from './shipped-catalog-labels.json';

export type ShippedLabelText = { source: string; en: string; fr: string; de: string; es: string };
/** A shipped value. `former` holds labels a tenant may still store after a rename; they are not defaults. */
export type ShippedLabels = ShippedLabelText & { former?: readonly ShippedLabelText[] };

export const SHIPPED_CATALOG_LABELS: Record<string, Record<string, ShippedLabels>> = shipped.catalog;

/**
 * The task types KANAP ships, by code (`DEFAULT_TASK_TYPES`): the English name stored for a tenant
 * and the name the app shows in each language while the tenant keeps it (`common:taskTypes`).
 */
export const SHIPPED_TASK_TYPE_LABELS: Record<string, ShippedLabels> = shipped.taskTypes;

/**
 * The contract types KANAP ships (`DEFAULT_EMPLOYMENT_TYPES`), by key: the English name stored for
 * a tenant and the name the app shows in each language while the type is still built in and keeps
 * that name (`common:employmentTypes`).
 */
export const SHIPPED_EMPLOYMENT_TYPE_LABELS: Record<string, ShippedLabelText> = shipped.employmentTypes;

const nameKey = (name: string) => name.trim().toLocaleLowerCase();

/** Whether two names are the same for a person: trimmed, whatever their case. The one comparison of the rules below. */
export function sameName(a: string, b: string): boolean {
  return nameKey(a) === nameKey(b);
}

/** Whether `name`, trimmed and whatever its case, is one of the names a shipped value shows in a language. */
export function isShippedLabelOf(labels: ShippedLabelText, name: string): boolean {
  return [labels.source, labels.en, labels.fr, labels.de, labels.es].some((label) => sameName(label, name));
}

/**
 * Whether a seed must skip the shipped value `labels`: a value of the list already holds one of its
 * shipped names (`names`, the stored names of the list), so creating it would show the same name twice.
 */
export function shippedValueTaken(labels: ShippedLabelText | undefined, names: readonly string[]): boolean {
  return !!labels && names.some((name) => isShippedLabelOf(labels, name));
}

/** The shipped labels of the contract type stored as `name`, if it is one of the four. */
export function shippedEmploymentTypeLabels(name: string): ShippedLabelText | undefined {
  return Object.values(SHIPPED_EMPLOYMENT_TYPE_LABELS).find((entry) => entry.source === name);
}

/**
 * The name of a contract type in `language`: translated while it is a built-in type that keeps its
 * shipped English name, unless another type of the list (`otherNames`) already holds that name;
 * then its stored name, so that two types never show the same name.
 */
export function employmentTypeLabel(
  type: { name: string; is_system?: boolean | null },
  language: 'en' | 'fr' | 'de' | 'es',
  otherNames: readonly string[],
): string {
  if (!type.is_system) return type.name;
  const shown = shippedEmploymentTypeLabels(type.name)?.[language];
  if (!shown || otherNames.some((name) => sameName(name, shown))) return type.name;
  return shown;
}
