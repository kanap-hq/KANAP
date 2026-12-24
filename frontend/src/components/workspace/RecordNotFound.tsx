import { Alert, Box, Link } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';

/** The address leads to no record: it never existed, it was cancelled or deleted (404), or it is no reference of this kind (400). */
export function isNotFound(error: unknown): boolean {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  return status === 404 || status === 400;
}

/** The page of a record that does not exist: it says so and leads back to the list. */
export default function RecordNotFound({ message, listPath, listLabel }: { message?: string; listPath: string; listLabel?: string }) {
  const { t } = useTranslation('common');
  return (
    <Box sx={{ p: 2 }}>
      <Alert severity="error">{message ?? t('recordNotFound.message')}</Alert>
      <Link component={RouterLink} to={listPath} sx={{ display: 'inline-block', mt: 2, fontSize: 13, fontWeight: 400, color: 'kanap.teal' }}>
        {listLabel ?? t('recordNotFound.backToList')}
      </Link>
    </Box>
  );
}
