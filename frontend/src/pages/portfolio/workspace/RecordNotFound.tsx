import { Alert, Box, Link } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';

/** The API answers 404: the record does not exist, or no longer (cancelled, deleted). */
export function isNotFound(error: unknown): boolean {
  return (error as { response?: { status?: number } } | null)?.response?.status === 404;
}

/** The page of a record that does not exist: it says so and leads back to the list. */
export default function RecordNotFound({ message, listPath, listLabel }: { message: string; listPath: string; listLabel: string }) {
  return (
    <Box sx={{ p: 2 }}>
      <Alert severity="error">{message}</Alert>
      <Link component={RouterLink} to={listPath} sx={{ display: 'inline-block', mt: 2, fontSize: 13, fontWeight: 400, color: 'kanap.teal' }}>
        {listLabel}
      </Link>
    </Box>
  );
}
