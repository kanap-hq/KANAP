import { Box, Link, Typography } from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import InfoHint from '../../../components/workspace/InfoHint';
import TextTooltip from '../../../components/workspace/TextTooltip';

/** The title of one kind of identifier: what it is on hover, and the site where it is found. */
export function IdentifierTitle({ id, title, hint, href, site }: { id?: string; title: string; hint: string; href: string; site: string }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 1 }}>
      <Typography id={id} component="h3" sx={{ m: 0, mr: 0.25, fontSize: 13, fontWeight: 500, lineHeight: 1.4, color: 'kanap.text.primary' }}>{title}</Typography>
      <InfoHint text={hint} />
      <TextTooltip asChild title={site}>
        <Link href={href} target="_blank" rel="noreferrer" aria-label={site} sx={{ display: 'inline-flex', color: 'kanap.text.tertiary', '&:hover': { color: 'primary.main' } }}>
          <OpenInNewIcon aria-hidden sx={{ fontSize: 13 }} />
        </Link>
      </TextTooltip>
    </Box>
  );
}
