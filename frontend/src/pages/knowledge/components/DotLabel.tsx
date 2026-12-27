import { Box } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { StatusDot } from '../../../components/design';
import { getDotColor } from '../../../utils/statusColors';

/** A state of a document or of its review: its dot and its word, at the size of the text around. */
export default function DotLabel({ color, label }: { color: Parameters<typeof getDotColor>[0]; label: string }) {
  const dotColor = getDotColor(color, useTheme().palette.mode);
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, color: dotColor, fontWeight: 500 }}>
      <StatusDot color={dotColor} />
      {label}
    </Box>
  );
}
