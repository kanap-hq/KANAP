import React from 'react';
import { Box, Button, Checkbox, CircularProgress, MenuItem, MenuList, Popover, TextField, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import useDebouncedValue from '../../hooks/useDebouncedValue';
import { LOOKUP_DEBOUNCE_MS } from '../../hooks/useLookupPicker';
import ContractLineMismatchMark, { type ContractLineMismatch } from '../finance/ContractLineMismatchMark';
import { fieldResetSx } from '../../theme/formSx';
import TextTooltip from './TextTooltip';

export type RelationOption = {
  id: string;
  label: string;
  ref?: string | null;
  hint?: string | null;
  /** Present when linking this row would disagree with the record the picker belongs to. */
  mismatches?: ContractLineMismatch[];
};

type Props = {
  /** The "Add" button: the picker opens under it, aligned on its left edge. */
  anchorEl: HTMLElement;
  /** Distinguishes the searches in the query cache. */
  searchKey: string;
  /** One page of matches for the text typed (blank: the most recent rows), read on the server. */
  search: (q: string, signal?: AbortSignal) => Promise<RelationOption[]>;
  /** Rows already linked: never offered. */
  excludeIds: ReadonlySet<string>;
  /** Before exclusions, with no search text. A failed read must never offer creation. */
  emptyList?: React.ReactNode;
  readError?: (error: unknown) => string;
  placeholder: string;
  ariaLabel: string;
  onPick: (option: RelationOption) => void;
  onClose: () => void;
  /**
   * Several rows at once: a choice ticks the row instead of linking it, and a footer button links
   * the ticked rows (kept across searches). `label` words that button for the count ticked.
   * `onConfirm` saves them and resolves to an error message, or null once saved (the caller then
   * closes the picker): until it answers the picker stays open, and on an error it says so and
   * keeps the rows ticked.
   */
  multiple?: { label: (count: number) => string; onConfirm: (options: RelationOption[]) => Promise<string | null> };
  /**
   * A last row after the matches, for an action on the text typed (create the record looked for).
   * `label` words it for the trimmed text and the matches shown, or returns null to leave it out.
   * It waits for the search of that text to answer, and shows when nothing matches too. Choosing it
   * calls `onChoose` with the trimmed text; the caller closes the picker.
   */
  action?: { label: (text: string, options: RelationOption[]) => string | null; onChoose: (text: string) => void };
  /**
   * Several last rows, when the record looked for can be created as one kind or another: `title`
   * names once, above them, what each would create for the trimmed text. Same timing as `action`;
   * Enter in the field with no match goes to the first of them, and chooses none.
   */
  creations?: { title: (text: string) => string; items: Array<{ key: string; label: string; onChoose: (text: string) => void }> };
};

/** One row of a dense picker list (32 px): this picker's, and the contact picker's list. */
export const pickerItemSx = { minHeight: 32, py: 0.75, fontSize: 13, color: 'kanap.text.primary' } as const;
const itemSx = pickerItemSx;

/**
 * The "Add" picker of a Relations section, anchored to the button that opens it (the pattern of
 * `MetadataUserPicker`): a search field, then a flat list of matches read on the server as the user
 * types. One choice links the row and closes the picker (with `multiple`, choices tick rows and a
 * footer button links them). Arrow down moves into the list, Enter in the field takes the first
 * match, Escape closes.
 */
export default function RelationAddPicker({ anchorEl, searchKey, search, excludeIds, placeholder, ariaLabel, onPick, onClose, multiple, action, creations, emptyList, readError }: Props) {
  const { t } = useTranslation('common');
  const [text, setText] = React.useState('');
  const [ticked, setTicked] = React.useState<Map<string, RelationOption>>(() => new Map());
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const confirm = async () => {
    if (!multiple) return;
    setSaving(true);
    setSaveError(null);
    const message = await multiple.onConfirm([...ticked.values()]);
    setSaving(false);
    if (message) setSaveError(message);
  };
  const choose = (option: RelationOption) => {
    if (!multiple) { onPick(option); return; }
    setTicked((prev) => {
      const next = new Map(prev);
      if (next.has(option.id)) next.delete(option.id);
      else next.set(option.id, option);
      return next;
    });
  };
  const listRef = React.useRef<HTMLUListElement | null>(null);
  const q = useDebouncedValue(text.trim(), LOOKUP_DEBOUNCE_MS);
  const { data, isFetching, error } = useQuery({
    queryKey: ['relation-add', searchKey, q],
    queryFn: ({ signal }) => search(q, signal),
    staleTime: emptyList ? 0 : 30_000,
    // The record created from `emptyList` in another tab is in the list on the way back.
    refetchOnWindowFocus: !!emptyList,
    ...(readError && { retry: false }),
    placeholderData: (previous) => previous,
  });
  const failed = !!readError && !!error;
  const options = React.useMemo(() => failed ? [] : (data ?? []).filter((option) => !excludeIds.has(option.id)), [data, excludeIds, failed]);
  const loading = !data && isFetching;
  // The one record there was to add was created from `emptyList`, and linked there: nothing is left to choose.
  const wasEmpty = React.useRef(false);
  const linkedMeanwhile = wasEmpty.current && !q && !!data?.length && options.length === 0;
  React.useEffect(() => {
    if (linkedMeanwhile) onClose();
    else if (emptyList && !q && data?.length === 0) wasEmpty.current = true;
  }, [linkedMeanwhile, onClose, emptyList, q, data]);
  const settled = !isFetching && q === text.trim();
  const actionLabel = action && settled && !failed ? action.label(q, options) : null;
  const createRows = creations && settled && !failed ? creations.items : [];

  const focusFirst = () => {
    const first = listRef.current?.querySelector<HTMLElement>('[role="option"]');
    first?.focus();
  };

  return (
    <Popover
      open
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      transformOrigin={{ vertical: 'top', horizontal: 'left' }}
      slotProps={{ paper: { sx: { p: 1, width: 380, mt: 0.5 } } }}
    >
      <TextField
        autoFocus
        fullWidth
        size="small"
        variant="standard"
        placeholder={placeholder}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') { event.preventDefault(); focusFirst(); }
          if (event.key === 'Enter' && options[0]) { event.preventDefault(); choose(options[0]); }
          else if (event.key === 'Enter' && actionLabel !== null) { event.preventDefault(); action?.onChoose(q); }
          else if (event.key === 'Enter' && createRows.length > 0) { event.preventDefault(); focusFirst(); }
        }}
        inputProps={{ 'aria-label': ariaLabel, role: 'combobox', 'aria-expanded': true }}
        InputProps={{ endAdornment: isFetching ? <CircularProgress color="inherit" size={14} /> : null }}
        sx={[fieldResetSx, (theme) => ({
          mb: 0.75,
          px: 0.75,
          py: 0.375,
          borderRadius: 0.75,
          bgcolor: theme.palette.kanap.bg.composer,
          '& input': { fontSize: 13, py: 0.25 },
        })]}
      />
      <Box sx={{ maxHeight: creations ? 440 : 300, overflowY: 'auto' }}>
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}><CircularProgress size={18} /></Box>
        ) : failed ? (
          <Typography role="alert" sx={{ p: 1, fontSize: 13, color: 'kanap.danger' }}>{readError(error)}</Typography>
        ) : emptyList && settled && !q && data?.length === 0 ? (
          emptyList
        ) : options.length === 0 && actionLabel === null && createRows.length === 0 ? (
          <Typography sx={{ px: 1, py: 1.25, fontSize: 13, color: 'kanap.text.secondary' }}>{t('filters.noResults')}</Typography>
        ) : (
          <MenuList ref={listRef} role="listbox" aria-label={ariaLabel} dense disablePadding sx={{ py: 0.25 }}>
            {options.map((option) => (
              <MenuItem key={option.id} role="option" aria-selected={multiple ? ticked.has(option.id) : false} onClick={() => choose(option)} sx={itemSx}>
                <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, width: '100%', minWidth: 0 }}>
                  {multiple && (
                    <Checkbox size="small" checked={ticked.has(option.id)} tabIndex={-1} disableRipple sx={{ p: 0, alignSelf: 'center' }} inputProps={{ 'aria-hidden': true }} />
                  )}
                  {option.ref && (
                    <Box component="span" sx={{ fontSize: 12, color: 'kanap.text.tertiary', flexShrink: 0 }}>{option.ref}</Box>
                  )}
                  {/* A long name is cut: the whole of it shows on hover. */}
                  <TextTooltip title={option.label} cutOnly sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {option.label}
                    {option.mismatches && option.mismatches.length > 0 ? <ContractLineMismatchMark mismatches={option.mismatches} /> : null}
                  </TextTooltip>
                  {option.hint && <Box component="span" sx={{ fontSize: 12, color: 'kanap.text.tertiary', flexShrink: 0 }}>{option.hint}</Box>}
                </Box>
              </MenuItem>
            ))}
            {actionLabel !== null && (
              <MenuItem key="__action__" role="option" aria-selected={false} onClick={() => action?.onChoose(q)} sx={{ ...itemSx, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                {actionLabel}
              </MenuItem>
            )}
            {createRows.length > 0 && (
              <Box
                component="li"
                role="presentation"
                sx={{ px: 2, pt: 1, pb: 0.25, mt: options.length > 0 ? 0.5 : 0, borderTop: options.length > 0 ? 1 : 0, borderColor: 'kanap.border.soft', fontSize: 12, color: 'kanap.text.tertiary', overflowWrap: 'anywhere' }}
              >
                {creations?.title(q)}
              </Box>
            )}
            {createRows.map((row) => (
              <MenuItem key={`__create__${row.key}`} role="option" aria-selected={false} onClick={() => row.onChoose(q)} sx={itemSx}>
                {row.label}
              </MenuItem>
            ))}
          </MenuList>
        )}
      </Box>
      {multiple && saveError && (
        <Typography role="alert" sx={{ px: 1, pt: 0.75, fontSize: 12, color: 'kanap.danger' }}>{saveError}</Typography>
      )}
      {multiple && (
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 1, pt: 0.75 }}>
          {saving && <CircularProgress size={14} />}
          <Button
            variant="action-primary"
            size="small"
            disabled={ticked.size === 0 || saving}
            onClick={() => { void confirm(); }}
          >
            {multiple.label(ticked.size)}
          </Button>
        </Box>
      )}
    </Popover>
  );
}
