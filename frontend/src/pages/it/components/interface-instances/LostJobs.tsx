import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { LostJob } from '../../../../api/endpoints/interfaceChanges';
import { form } from './model';

/** What a change takes for good from the jobs it removes: the job with its settings, or the messages linked to it here. */
export default function LostJobs({ jobs = [], fontSize = 13 }: { jobs?: LostJob[]; fontSize?: number | 'inherit' }) {
  const { t } = useTranslation('it');
  const line = (key: string, lost: LostJob[]) => lost.length > 0
    && <Box sx={{ fontSize }}>{t(form + key, { count: lost.length, names: lost.map((job) => job.name).join(', ') })}</Box>;
  return <>{line('jobsLost', jobs.filter((job) => !job.stays))}{line('jobsUnlinked', jobs.filter((job) => job.stays))}</>;
}
