import React from 'react';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { AssetExternalLink } from '../../../api/endpoints/assets';
import { K, sourceName } from './inventoryText';

/** What an inventory says otherwise than the record of a server: both values, the person settles it. */
export default function AssetInventoryDifferences({ links }: { links: readonly AssetExternalLink[] | null | undefined }) {
  const { t } = useTranslation('it');
  const found = (links ?? []).flatMap((link) => (link.differs ?? []).map((difference) => ({ ...difference, source: link.source })));
  if (found.length === 0) return null;
  return (
    <Box component="ul" aria-label={t(`${K}asset.label`)} sx={{ listStyle: 'none', m: 0, p: 0, fontSize: 13, color: 'kanap.text.secondary', overflowWrap: 'anywhere' }}>
      {found.map(({ source, field, recorded, read }) => (
        <li key={`${source}:${field}`}>{t(`${K}asset.differs`, { field: t(`${K}fields.${field}`), source: sourceName(t, source), read, recorded })}</li>
      ))}
    </Box>
  );
}
