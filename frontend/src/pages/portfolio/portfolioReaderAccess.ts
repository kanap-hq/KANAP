/**
 * The rights that open a person's own contributor page (`/portfolio/contributors/me`) and its
 * History tab: any part of the portfolio at reader level. The server holds the same list
 * (`PORTFOLIO_READER_REQUIREMENTS`, `backend/src/portfolio/portfolio-reader-requirements.ts`).
 * Another person's page asks for the portfolio settings at reader level.
 */
const PORTFOLIO_READER_RESOURCES = [
  'tasks',
  'portfolio_requests',
  'portfolio_projects',
  'portfolio_planning',
  'portfolio_reports',
  'portfolio_settings',
] as const;

export function hasAnyPortfolioReader(hasLevel: (resource: string, level: 'reader') => boolean): boolean {
  return PORTFOLIO_READER_RESOURCES.some((resource) => hasLevel(resource, 'reader'));
}
