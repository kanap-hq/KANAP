import { moduleRightRequired } from '../../auth/module-right-required';
import { hasLevel } from '../../common/relations/relations-access';
import type { RoadmapAccess } from './portfolio-planning-reading';

/** Reading the roadmap needs the planning and the projects; the refusal names the right missing. */
export function assertCanReadRoadmap(access: RoadmapAccess): void {
  if (!hasLevel(access, 'portfolio_planning', 'reader')) {
    throw moduleRightRequired('portfolio_planning', 'reader', 'You cannot read the roadmap.');
  }
  if (!hasLevel(access, 'portfolio_projects', 'reader')) {
    throw moduleRightRequired('portfolio_projects', 'reader', 'You cannot read projects.');
  }
}
