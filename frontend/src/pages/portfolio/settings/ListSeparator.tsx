import { Typography } from '@mui/material';

/** The middle dot between the names of a short list drawn as one line (scale values, phases). */
export function ListSeparator() {
  return (
    <Typography component="span" variant="body2" sx={{ fontSize: '0.8125rem', color: 'kanap.text.tertiary' }}>
      ·
    </Typography>
  );
}
