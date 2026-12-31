import React from 'react';
import { Box, TextField, Typography } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { KanapDialog } from '../../../components/design';
import useDebouncedValue from '../../../hooks/useDebouncedValue';
import { K } from './inventoryText';

export type Choice = { key: string; label: string; detail?: string; onPick: () => void };
export type ChoiceSection = { key: string; label: string; choices: Choice[] };

const optionSx = (active: boolean) => (theme: Theme) => ({
  px: 1, py: '7px', borderRadius: '6px', cursor: 'pointer', overflowWrap: 'anywhere',
  bgcolor: active ? theme.palette.kanap.bg.hover : 'transparent',
  '&:hover': { bgcolor: theme.palette.kanap.bg.hover },
});

/**
 * One choice among what the server proposes and what a search finds. The focus stays in the search:
 * the arrows move in the list, Enter takes the line in hand, a click takes any.
 */
export default function ChoiceDialog({ title, subtitle, searchLabel, sections, searching, failed, onSearch, onClose, notice }: {
  title: string;
  subtitle?: string;
  searchLabel: string;
  sections: ChoiceSection[];
  searching: boolean;
  failed: boolean;
  /** The words typed, after a pause; empty at first. */
  onSearch: (q: string) => void;
  onClose: () => void;
  notice?: React.ReactNode;
}) {
  const { t } = useTranslation('it');
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listId = React.useId();
  const [typed, setTyped] = React.useState('');
  const [active, setActive] = React.useState(0);
  const q = useDebouncedValue(typed.trim(), 250);
  React.useEffect(() => { onSearch(q); }, [onSearch, q]);
  React.useEffect(() => { setActive(0); }, [q]);

  const shown = sections.filter((section) => section.choices.length > 0);
  const choices = shown.flatMap((section) => section.choices);
  const at = Math.min(active, Math.max(0, choices.length - 1));
  const optionId = (index: number) => `${listId}-${index}`;
  // What is listed answers the words typed: Enter takes nothing before that.
  const settled = typed.trim() === q && !searching;

  React.useEffect(() => {
    document.getElementById(`${listId}-${at}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [at, listId]);

  return (
    <KanapDialog open title={title} subtitle={subtitle} onClose={onClose} onSave={onClose} showSave={false} initialFocusRef={inputRef} notice={notice} sx={{ maxWidth: 560 }}>
      <TextField
        variant="standard"
        fullWidth
        inputRef={inputRef}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        placeholder={searchLabel}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setActive(Math.max(0, Math.min(choices.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1))));
          } else if (event.key === 'Enter') {
            event.preventDefault();
            if (settled) choices[at]?.onPick();
          }
        }}
        inputProps={{
          'aria-label': searchLabel, role: 'combobox', 'aria-expanded': choices.length > 0, 'aria-controls': listId,
          'aria-activedescendant': choices.length > 0 ? optionId(at) : undefined, autoComplete: 'off',
        }}
      />
      <Box id={listId} role="listbox" aria-label={searchLabel} aria-busy={searching} sx={{ mt: 1, minHeight: 180 }}>
        {shown.map((section) => (
          <Box key={section.key} role="group" aria-label={section.label}>
            <Typography component="div" aria-hidden sx={{ px: 1, pt: 1.25, pb: 0.5, fontSize: 11, fontWeight: 500, color: 'kanap.text.tertiary' }}>
              {section.label}
            </Typography>
            {section.choices.map((choice) => {
              const index = choices.indexOf(choice);
              return (
                <Box key={choice.key} id={optionId(index)} role="option" aria-selected={index === at} onClick={choice.onPick} sx={optionSx(index === at)}>
                  <Box sx={{ fontSize: 13, color: 'kanap.text.primary' }}>{choice.label}</Box>
                  {choice.detail && <Box sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>{choice.detail}</Box>}
                </Box>
              );
            })}
          </Box>
        ))}
      </Box>
      <Typography role="status" sx={{ px: 1, fontSize: 12, minHeight: 18, color: 'kanap.text.tertiary' }}>
        {failed ? t(`${K}picker.failed`) : searching ? t(`${K}picker.searching`) : q && shown.every(({ key }) => key === 'new' || key === 'ignore') ? t(`${K}picker.none`) : ''}
      </Typography>
    </KanapDialog>
  );
}
