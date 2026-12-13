import { Link as RouterLink } from 'react-router-dom';
import { Button, Tooltip } from '@mui/material';
import ViewTimelineOutlinedIcon from '@mui/icons-material/ViewTimelineOutlined';
import { useTranslation } from 'react-i18next';

/** Statuses the roadmap reads (`READ_STATUSES` of the server): done and cancelled are not on it. */
export const ROADMAP_STATUSES = ['waiting_list', 'planned', 'in_progress', 'in_testing', 'on_hold'];

/** The address of the roadmap with a project or a contributor selected, by reference. */
export function roadmapHref(kind: 'project' | 'contributor' | 'request', ref: string): string {
  return `/portfolio/planning?view=board&${kind}=${encodeURIComponent(ref)}`;
}

/**
 * "See in the roadmap" on a project or contributor page: an icon pill with its tooltip, a real
 * link. The page decides whether it shows (the rights and, for a project, its status).
 */
export default function RoadmapLinkButton({ kind, reference }: { kind: 'project' | 'contributor' | 'request'; reference: string }) {
  const { t } = useTranslation('portfolio');
  const label = t(kind === 'request' ? 'planning.board.request.add' : 'planning.board.seeInRoadmap');
  return (
    <Tooltip title={label}>
      <Button variant="action" component={RouterLink} to={roadmapHref(kind, reference)} aria-label={label} sx={{ px: '8px' }}>
        <ViewTimelineOutlinedIcon sx={{ fontSize: '16px !important' }} />
      </Button>
    </Tooltip>
  );
}
