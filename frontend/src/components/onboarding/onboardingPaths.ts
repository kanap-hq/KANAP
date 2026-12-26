import { workspaceOfPath, type WorkspaceKey } from '../navigation/workspaces';
import type { PermissionLevel } from '../../auth/AuthContext';
import type { OnboardingAngle, OnboardingState } from './onboardingApi';

/**
 * `opensRecord`: the step opens one record of its list rather than the list (the largest budget
 * line of the year, the first of the most critical applications, the best-scored request on its
 * scoring tab, the project resulting from the best-scored converted request), the list when there
 * is none.
 */
export type OpenedRecord = 'topBudgetLine' | 'mostCriticalApplication' | 'topScoredRequest' | 'projectFromRequest';

/**
 * Where each step opens. The step keys and their order come from the API
 * (`backend/src/onboarding/onboarding-paths.ts`); a key missing here is left out of the list.
 * `tab`: the tab (or the properties panel section, `team`) the opened project shows; its summary by default.
 * `alsoIn`: the other modules the sentence of the step sends the person to. The hint keeps its
 * sentence there as in the module of `to`; in every other module it shrinks to the step's title.
 */
export type StepScreen = { to: string; opensRecord?: OpenedRecord; tab?: string; alsoIn?: WorkspaceKey[] };

export const STEP_SCREENS: Record<string, StepScreen> = {
  budget_overview: { to: '/ops/budget' },
  budget_line: { to: '/ops/budget', opensRecord: 'topBudgetLine' },
  budget_report: { to: '/ops/reports/top-opex' },
  budget_plaid: { to: '/ai' },
  // Kad can convert an existing file.
  budget_import: { to: '/ops/budget', alsoIn: ['ai'] },
  own_company: { to: '/master-data/companies' },
  own_budget_lines: { to: '/ops/budget' },
  own_contract: { to: '/ops/contracts' },
  own_report: { to: '/ops/reports/top-opex' },
  own_invite: { to: '/admin/users' },
  map_applications: { to: '/it/applications' },
  map_application: { to: '/it/applications', opensRecord: 'mostCriticalApplication' },
  map_assets: { to: '/it/assets' },
  map_technologies: { to: '/it/technologies/end-of-support' },
  map_import: { to: '/it/applications' },
  own_sites: { to: '/it/locations' },
  own_applications: { to: '/it/applications' },
  own_technologies: { to: '/it/technologies' },
  own_assets: { to: '/it/assets' },
  portfolio_request: { to: '/portfolio/requests', opensRecord: 'topScoredRequest' },
  portfolio_project: { to: '/portfolio/projects', opensRecord: 'projectFromRequest' },
  portfolio_tasks: { to: '/portfolio/tasks' },
  // The key stays (it is stored): the step now shows the portfolio reports.
  portfolio_time: { to: '/portfolio/reports' },
  portfolio_import: { to: '/portfolio/projects' },
  own_request: { to: '/portfolio/requests' },
  own_projects: { to: '/portfolio/projects', opensRecord: 'projectFromRequest' },
  own_tasks: { to: '/portfolio/tasks' },
  // A line that does not exist yet is created in Budget.
  own_project_budget: { to: '/portfolio/projects', opensRecord: 'projectFromRequest', tab: 'relations', alsoIn: ['ops'] },
};

/** The screens a step opens on one path only: on the portfolio, the person sets up their own contributor profile. */
const ANGLE_SCREENS: Record<string, Partial<Record<OnboardingAngle, StepScreen>>> = {
  own_invite: { portfolio: { to: '/portfolio/contributors/me' } },
};

export function stepScreen(key: string, angle: OnboardingAngle | null): StepScreen | null {
  return (angle ? ANGLE_SCREENS[key]?.[angle] : undefined) ?? STEP_SCREENS[key] ?? null;
}

/** The modules where the hint of a step shows its sentence: the one of its screen, and `alsoIn`. */
export function stepModules(key: string, angle: OnboardingAngle | null): Array<WorkspaceKey | 'home'> {
  const screen = stepScreen(key, angle);
  return screen ? [workspaceOfPath(screen.to), ...(screen.alsoIn ?? [])] : [];
}

/**
 * The right a step asks of the person: its screen opens with it, and what its sentence sends them to
 * do is offered (the imports are their administrator's). A step without a line is open to everyone.
 */
const STEP_RIGHTS: Record<string, { resource: string; level: PermissionLevel }> = {
  budget_overview: { resource: 'budget', level: 'reader' },
  budget_line: { resource: 'budget', level: 'reader' },
  budget_report: { resource: 'reporting', level: 'reader' },
  budget_plaid: { resource: 'ai_chat', level: 'reader' },
  budget_import: { resource: 'budget', level: 'admin' },
  own_company: { resource: 'companies', level: 'reader' },
  own_budget_lines: { resource: 'budget', level: 'member' },
  own_contract: { resource: 'contracts', level: 'member' },
  own_report: { resource: 'reporting', level: 'reader' },
  map_applications: { resource: 'applications', level: 'reader' },
  map_application: { resource: 'applications', level: 'reader' },
  map_assets: { resource: 'infrastructure', level: 'reader' },
  map_technologies: { resource: 'infrastructure', level: 'reader' },
  map_import: { resource: 'applications', level: 'admin' },
  own_sites: { resource: 'locations', level: 'member' },
  own_applications: { resource: 'applications', level: 'member' },
  own_technologies: { resource: 'infrastructure', level: 'member' },
  own_assets: { resource: 'infrastructure', level: 'member' },
  portfolio_request: { resource: 'portfolio_requests', level: 'reader' },
  portfolio_project: { resource: 'portfolio_projects', level: 'reader' },
  portfolio_tasks: { resource: 'tasks', level: 'reader' },
  portfolio_time: { resource: 'portfolio_reports', level: 'reader' },
  portfolio_import: { resource: 'portfolio_projects', level: 'admin' },
  own_request: { resource: 'portfolio_requests', level: 'member' },
  own_projects: { resource: 'portfolio_projects', level: 'reader' },
  own_tasks: { resource: 'tasks', level: 'member' },
  own_project_budget: { resource: 'portfolio_projects', level: 'member' },
};

/**
 * The first steps as the person can follow them: a step they have no right for is left out, and the
 * next step and the end of the path are read on the steps left.
 */
export function stepsWithinRights(
  state: OnboardingState,
  hasLevel: (resource: string, level: PermissionLevel) => boolean,
): OnboardingState {
  const steps = state.steps.filter((step) => {
    // Colleagues are invited by who administers users; the portfolio path opens the person's own profile.
    if (step.key === 'own_invite') return state.angle === 'portfolio' || hasLevel('users', 'admin');
    const right = STEP_RIGHTS[step.key];
    return !right || hasLevel(right.resource, right.level);
  });
  if (steps.length === state.steps.length) return state;
  const next = steps.find((step) => !step.done_at)?.key ?? null;
  return { ...state, steps, next_step: next, completed: steps.length > 0 && next === null };
}

/** The query parameter that carries a step to its screen. */
export const STEP_PARAM = 'step';

/**
 * Names the path when `own_invite` opens the users list. That screen ends the IT budget path
 * and the IT landscape map path. The portfolio path opens the contributor profile, whose address
 * already names its guide.
 */
export const STEP_ANGLE_PARAM = 'angle';

export function stepHref(key: string, angle: OnboardingAngle | null = null): string | null {
  const screen = stepScreen(key, angle);
  if (!screen) return null;
  const search = `${STEP_PARAM}=${encodeURIComponent(key)}`;
  if (key === 'own_invite' && (angle === 'budget' || angle === 'cartography')) {
    return `${screen.to}?${search}&${STEP_ANGLE_PARAM}=${encodeURIComponent(angle)}`;
  }
  return `${screen.to}?${search}`;
}

/** The steps the first steps list, in their order: those with a screen here. */
export function listedSteps<T extends { key: string }>(steps: T[]): T[] {
  return steps.filter((step) => stepHref(step.key) !== null);
}

/** The title of a step: on the portfolio, the last one is the person's own contributor profile. */
export function stepTitleKey(key: string, angle: OnboardingAngle | null): string {
  return key === 'own_invite' && angle === 'portfolio'
    ? 'onboarding.firstSteps.steps.own_invite.portfolioTitle'
    : `onboarding.firstSteps.steps.${key}.title`;
}

/** The hint of a step: `own_invite` names a different colleague for each angle. */
export function stepHintKey(key: string, angle: OnboardingAngle | null): string {
  return key === 'own_invite' && angle
    ? `onboarding.firstSteps.steps.own_invite.hint.${angle}`
    : `onboarding.firstSteps.steps.${key}.hint`;
}

/** What the hint of a record opened by its step names: carried in the navigation state. */
export type StepLocationState = {
  onboardingRecord?: string;
  /** The step opens a record and there is none to open: its hint does not speak of one. */
  onboardingEmpty?: boolean;
};
