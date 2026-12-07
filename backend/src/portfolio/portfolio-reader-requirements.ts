import type { RequireAnyLevelMeta } from '../auth/require-level.decorator';

/**
 * A reader of any part of the portfolio: the right that opens a person's own contributor page
 * (`/portfolio/contributors/me`, `GET /portfolio/team-members/me`) and its History tab
 * (`record-history/records/portfolio_team_member_configs.ts`). It also opens the two lists of
 * values the portfolio keeps: the classification lists (`GET /portfolio/classification/all`) and
 * the skills and their categories (`GET /portfolio/skills`, `GET /portfolio/skills/categories`).
 * The three read them from here; no controller keeps its own copy.
 */
export const PORTFOLIO_READER_REQUIREMENTS: RequireAnyLevelMeta = [
  { resource: 'tasks', level: 'reader' },
  { resource: 'portfolio_requests', level: 'reader' },
  { resource: 'portfolio_projects', level: 'reader' },
  { resource: 'portfolio_planning', level: 'reader' },
  { resource: 'portfolio_reports', level: 'reader' },
  { resource: 'portfolio_settings', level: 'reader' },
];
