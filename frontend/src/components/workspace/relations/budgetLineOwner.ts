/**
 * The record a new budget line is linked to once written, as the creation page's address names it
 * (`?link=projects:<id>`): the record "New line" was opened from.
 */
const LINK_PATHS = {
  applications: (id: string) => `/applications/${id}/relations/budget_lines`,
  assets: (id: string) => `/assets/${id}/relations/budget_lines`,
  technologies: (id: string) => `/technologies/${id}/relations/budget_lines`,
  projects: (id: string) => `/portfolio/projects/${id}/relations/budget_lines`,
  requests: (id: string) => `/portfolio/requests/${id}/relations/budget_lines`,
  // The Costs tab links with its own right.
  'project-costs': (id: string) => `/portfolio/projects/${id}/costs/lines`,
  'request-costs': (id: string) => `/portfolio/requests/${id}/costs/lines`,
} as const;

export type BudgetLineOwner = { kind: keyof typeof LINK_PATHS; id: string };

export const OWNER_PARAM = 'link';

export const ownerParam = ({ kind, id }: BudgetLineOwner) => `${kind}:${id}`;

/** The route that links a line to the record the parameter names; null for anything else. */
export function ownerLinkPath(param: string | null): string | null {
  const match = param?.match(/^([a-z-]+):([\w-]+)$/);
  if (!match || !Object.prototype.hasOwnProperty.call(LINK_PATHS, match[1])) return null;
  return LINK_PATHS[match[1] as BudgetLineOwner['kind']](match[2]);
}
