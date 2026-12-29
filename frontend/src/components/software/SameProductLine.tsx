import React from 'react';
import { Box, Button, Link, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { softwarePath, type SoftwareKind } from '../../utils/softwareKind';
import ChangeTypeDialog from './ChangeTypeDialog';
import { invalidateSoftware } from './changeType';

/** A technology or a utility that is the software an application follows. `servers`: how many it is on. */
export type SameProduct = { kind: SoftwareKind; id: string; reference: string | null; name: string; servers: number };

/**
 * On an application: the record that is the same product, and « Réunir », which opens the "Change type" window
 * on it. Shown to whoever may do it: the infrastructure and the applications at member level.
 */
export default function SameProductLine({ record, applicationId }: { record: SameProduct; applicationId: string }) {
  const { t } = useTranslation('it');
  const { hasLevel } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const items = React.useMemo(() => [record], [record]);
  if (!hasLevel('infrastructure', 'member') || !hasLevel('applications', 'member')) return null;
  return (
    <Box data-testid="same-product" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 1, mb: 0.75 }}>
      <Typography component="span" sx={{ fontSize: 13 }}>
        <Link component={RouterLink} to={softwarePath(record.kind, record.reference ?? record.id)} underline="hover" sx={{ color: 'kanap.text.primary', '&:hover': { color: 'primary.main' } }}>
          {[record.reference, record.name].filter(Boolean).join(' ')}
        </Link>
        {' '}{t('applicationSoftware.sameProduct', { count: record.servers })}
      </Typography>
      <Button variant="action" size="small" onClick={() => setOpen(true)}>{t('applicationSoftware.merge')}</Button>
      <ChangeTypeDialog
        items={items}
        initialType="application"
        application={applicationId}
        open={open}
        onClose={() => setOpen(false)}
        onChanged={() => { void invalidateSoftware(queryClient, 'active'); }}
      />
    </Box>
  );
}
