import React from 'react';
import { Box, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { MONO_FONT_FAMILY } from '../../../config/ThemeContext';
import useDebouncedValue from '../../../hooks/useDebouncedValue';
import { LOOKUP_DEBOUNCE_MS } from '../../../hooks/useLookupPicker';
import { editorBeside, PRODUCT_SEARCH_MIN, searchKnownProducts, type KnownProductChoice } from './knownProducts';

const cutSx = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;

/**
 * The known products that answer to the title of a new utility, while it is typed: five at most. One click
 * creates the record from the product, or opens the one that has it. The title keeps the focus and its keys:
 * the rows are reached with the pointer only, and the record says the same once it is created.
 */
export default function KnownProductMatches({ text, disabled, onPick }: {
  text: string;
  disabled: boolean;
  onPick: (choice: KnownProductChoice) => void;
}) {
  const { t } = useTranslation('it');
  const typed = text.trim();
  const q = useDebouncedValue(typed, LOOKUP_DEBOUNCE_MS);
  const { data } = useQuery({
    queryKey: ['known-products', 'utility', q],
    queryFn: ({ signal }) => searchKnownProducts({ q, kind: 'utility', limit: 5 }, signal),
    enabled: q.length >= PRODUCT_SEARCH_MIN,
    placeholderData: (previous) => previous,
    retry: false,
  });
  if (typed.length < PRODUCT_SEARCH_MIN || !data?.length) return null;
  return (
    <Box sx={{ mb: 3, maxWidth: 560 }}>
      <Typography component="h2" sx={{ mb: 0.5, fontSize: 12, fontWeight: 400, color: 'kanap.text.tertiary' }}>{t('workspace.technology.suggestion.known')}</Typography>
      <Box component="ul" aria-label={t('workspace.technology.suggestion.known')} sx={{ m: 0, p: 0, listStyle: 'none', border: 1, borderColor: 'kanap.border.default', borderRadius: '8px', overflow: 'hidden' }}>
        {data.map((choice) => (
          <Box component="li" key={JSON.stringify(choice.target)} sx={{ '& + &': { borderTop: 1, borderColor: 'kanap.border.soft' } }}>
            <Box
              component="button"
              type="button"
              tabIndex={-1}
              disabled={disabled}
              // The press leaves the focus in the title.
              onMouseDown={(event: React.MouseEvent) => event.preventDefault()}
              onClick={() => onPick(choice)}
              sx={{
                display: 'flex', alignItems: 'baseline', gap: 1, width: '100%', minWidth: 0, minHeight: 32, px: 1.25, py: 0.75, border: 0, bgcolor: 'transparent',
                font: 'inherit', fontSize: 13, textAlign: 'left', color: 'kanap.text.primary', cursor: disabled ? 'default' : 'pointer', '&:hover': { bgcolor: 'kanap.bg.hover' },
              }}
            >
              <Box component="span" sx={cutSx}>{choice.name}</Box>
              {editorBeside(choice.name, choice.editor) && <Box component="span" sx={{ ...cutSx, flex: '1 1 0', fontSize: 12, color: 'kanap.text.tertiary' }}>{choice.editor}</Box>}
              {choice.record && <Box component="span" sx={{ ml: 'auto', flexShrink: 0, fontSize: 12, fontFamily: MONO_FONT_FAMILY, color: 'kanap.text.tertiary' }}>{choice.record.reference}</Box>}
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  );
}
