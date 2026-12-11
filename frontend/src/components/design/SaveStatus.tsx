import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { AutosaveStatus } from '../../hooks/useAutosave';

/**
 * The save state of a page or a record, in one place: "Saving…" while a request is on its way (what
 * waits behind it included), then "Saved", grey 12 px. Nothing while a typed value waits and nothing
 * goes (`pending`): a text held by its field goes only once the field is left, a text being typed
 * only after its pause, and the last "Saved" no longer says what is on screen. The element stays,
 * live and empty. "Not saved" in the danger colour while a refusal shows under its field (a text
 * waiting elsewhere does not clear it), or while the busy server keeps a save, which goes again with
 * the next change.
 *
 * It always keeps the width of its longest word in the language shown, said or not: nothing beside
 * it moves when it appears, changes or goes. A line of no height under the state holds the three
 * words, drawn by the style sheet and hidden, so they are neither text of the page nor read aloud.
 * A record page shows it in its top bar (`PortfolioDetailWorkspaceShell` `saveStatus`), never
 * beside its title or in its metadata.
 */
export function SaveStatus({ status }: { status?: AutosaveStatus }) {
  const { t } = useTranslation(['common']);
  const words = [t('common:status.saving'), t('common:status.saved'), t('common:status.notSaved')];
  const text = status === 'saving' ? words[0]
    : status === 'saved' ? words[1]
      : status === 'error' ? words[2] : '';
  return (
    <Typography
      component="span"
      role="status"
      aria-live="polite"
      data-save-status=""
      sx={{
        display: 'inline-flex',
        flexDirection: 'column',
        alignItems: 'flex-end',
        flexShrink: 0,
        fontSize: 12,
        whiteSpace: 'nowrap',
        color: status === 'error' ? 'kanap.danger' : 'kanap.text.tertiary',
      }}
    >
      {text}
      <Box
        component="span"
        aria-hidden
        data-save-status-width=""
        sx={{ display: 'grid', height: 0, overflow: 'hidden', visibility: 'hidden', '& > *': { gridArea: '1 / 1' } }}
      >
        {words.map((word, index) => (
          <Box key={index} component="span" data-word={word} sx={{ '&::before': { content: 'attr(data-word)' } }} />
        ))}
      </Box>
    </Typography>
  );
}
