import { Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';

/** In place of the tasks of a report, for a person who does not read them: never "no task". */
export default function TasksDenied() {
  const { t } = useTranslation('portfolio');
  return (
    <Typography sx={{ fontSize: 13, fontWeight: 400, color: 'kanap.text.secondary' }}>
      {t('reports.tasksDenied')}
    </Typography>
  );
}
