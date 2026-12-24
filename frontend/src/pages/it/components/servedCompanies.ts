import type { TFunction } from 'i18next';

type Company = { id: string; name: string };

/** The companies the instances of an interface run for, when they are not all those the interface could serve. */
export function servedApart(served: readonly Company[] = [], effective: readonly Company[] = []): readonly Company[] {
  const held = new Set(served.map((company) => company.id));
  return served.length > 0 && (effective.length !== held.size || effective.some((company) => !held.has(company.id))) ? served : [];
}

/** The companies by name, or "Whole group" when they are all those of the workspace (`group`, as the server gives them). */
export function companyLabels(t: TFunction, companies: readonly Company[], group: readonly string[] = []): string[] {
  const held = new Set(companies.map((company) => company.id));
  return group.length > 0 && group.every((id) => held.has(id))
    ? [t('it:workspace.application.ownership.wholeGroup')] : companies.map((company) => company.name);
}
