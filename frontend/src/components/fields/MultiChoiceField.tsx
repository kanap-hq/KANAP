import React from 'react';
import {
  Autocomplete,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Divider,
  Popover,
  Stack,
  TextField,
  Tooltip,
  type AutocompleteChangeDetails,
  type AutocompleteChangeReason,
  type AutocompleteInputChangeReason,
  type FilterOptionsState,
  type PaperProps,
  type PopoverActions,
  type PopperProps,
  type TextFieldProps,
} from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { COMPACT_SELECT_MAX_WIDTH, drawerAutocompleteListboxSx, drawerFieldValueSx } from '../../theme/formSx';
import { foldText } from '../../utils/foldText';
import { summarizeMultiChoice } from './multiChoiceSummary';
import { OPTION_HINT_DELAY_MS } from './OptionWithHint';
import WindowedListbox, { WINDOW_ROW_HEIGHT, WindowedListContext, createHighlightStore, type WindowedListLayout } from './WindowedListbox';

/**
 * The one field for a choice of several values.
 *
 * Closed, it is one line high, like a single choice: the chosen values read as text ("EUR, USD"),
 * and what does not fit is summed up as "+N", with every value in a tooltip. Open, it is a list
 * of check boxes under a search field: the values chosen when the list opened come first, checked,
 * then a separator, then the others. Each tick calls `onChange` and leaves the list open; Escape,
 * Tab or a click outside closes it. A value the person cannot remove is checked and inactive, with
 * its reason on the right (`getOptionDisabled` + `getOptionNote`).
 *
 * The closed field is a select (its box, its arrow, its read-only look); the list is an
 * Autocomplete kept open inside a popover, so a field in a dialog keeps the focus.
 */

/** The group of the chosen rows, when the others are grouped: it has no header. */
const CHOSEN_GROUP = '\u0000chosen';

/**
 * The text box of the closed field is as high as the input of a single-choice field: 1.4375em of
 * its own font. Without it the select takes the line height inherited from the field's root
 * (1.4375em of the root's 14px), a pixel more where the field text is 13px (a property row).
 */
const closedTextSx = {
  '& .MuiSelect-select.MuiSelect-select': { height: '1.4375em', minHeight: 0, lineHeight: '1.4375em' },
} as const;

/** The gap between the last name shown and "+N", in pixels. */
const MORE_GAP = 4;
/** The open list: never narrower than this nor than its field; at most the compact menu width. */
const LIST_MIN_WIDTH = 240;
const LIST_MAX_WIDTH = COMPACT_SELECT_MAX_WIDTH;
// The gap before a row's note.
const NOTE_GAP_PX = 12;
const SEPARATOR = ', ';

/** In a windowed list, the height of a separator and of a group header, in pixels. */
const WINDOW_SEPARATOR_HEIGHT = 9;
const WINDOW_HEADER_HEIGHT = 24;

/** The row that adds the typed text, in a field that takes new values. */
class CreateRow {
  constructor(readonly text: string, readonly label: string) {}
}

/** The row "All …" of a field where nothing chosen means every value (`allLabel`). */
class AllRow {
  constructor(readonly label: string) {}
}

type Row<T> = T | CreateRow | AllRow;

const isValueRow = <T,>(row: Row<T> | string): row is T => !(row instanceof CreateRow) && !(row instanceof AllRow);

/** What a windowed list draws around a row: separators before it, a group header, a separator after. */
type Decor = { separators: number; header: string; after: boolean };

export type MultiChoiceFieldProps<T> = {
  options: readonly T[];
  value: readonly T[];
  /** Called on every tick with the whole new value. */
  onChange: (value: T[]) => void;
  /** The row of the list, also what the search matches. */
  getOptionLabel: (option: T) => string;
  /**
   * The short label of a chosen value in the closed field (a code, a name). Defaults to
   * `getOptionLabel`. Several names (a mode, then the values it stands for) read as several values.
   */
  getValueLabel?: (option: T) => string | string[];
  getOptionKey?: (option: T) => string;
  isOptionEqualToValue?: (option: T, value: T) => boolean;
  /** The content of a row after its check box. Defaults to `getOptionLabel`. */
  renderOption?: (option: T, state: { selected: boolean }) => React.ReactNode;
  /** A row that cannot be ticked or unticked (a locked value stays checked). */
  getOptionDisabled?: (option: T) => boolean;
  /** A short grey note at the right of a row (the reason a value is locked). */
  getOptionNote?: (option: T) => React.ReactNode;
  /** The indent in pixels `renderOption` draws before a row's text (a tree's depth): a windowed list counts it in its width. */
  getOptionInset?: (option: T) => number;
  /**
   * A row ticked without being in the value: someone who has it anyway (the owner among the
   * readers). Shown ticked, inactive and first; never added to what `onChange` receives.
   */
  getOptionImplied?: (option: T) => boolean;
  /**
   * A row always listed first, above the chosen values, ticked or not: a mode rather than a value
   * ("every currency"). A search hides it unless its label matches.
   */
  getOptionFirst?: (option: T) => boolean;
  /**
   * The order of the options carries meaning (a tree): the chosen values keep their place instead
   * of leading the list.
   */
  keepOrder?: boolean;
  /**
   * A row that stands for chosen values while their options load (`useHeldChoices`): once it is
   * no longer chosen, it leaves the open list and the values it stood for take its place.
   */
  getOptionWaiting?: (option: T) => boolean;
  /** A description of a row: a delayed tooltip, and the row's accessible description. */
  getOptionHint?: (option: T) => string | null | undefined;
  /** Groups the rows that were not chosen under headers (sorted by group already). */
  groupBy?: (option: T) => string;
  /** A separator after this row (among the rows that were not chosen). */
  separatorAfter?: (option: T) => boolean;
  /** Narrows the rows that were not chosen (a server search returns its own matches). */
  filterOptions?: (options: T[], state: FilterOptionsState<T>) => T[];
  onInputChange?: (event: React.SyntheticEvent | null, value: string, reason: AutocompleteInputChangeReason) => void;
  onOpen?: () => void;
  onClose?: () => void;
  /**
   * "All" and "None" under the open list, as in the lists' filters. They act on every value, not on
   * the rows a search shows, so they leave while text is typed. Tab reaches them.
   */
  onChooseAll?: () => void;
  onChooseNone?: () => void;
  loading?: boolean;
  /**
   * The options could not be read: the closed field reads this text, the open list says it once
   * (under its rows, or alone when it has none), and nothing waits.
   */
  loadError?: string;
  noOptionsText?: React.ReactNode;
  loadingText?: React.ReactNode;
  /** The list's surface (a lookup's "type to narrow down" line). */
  PaperComponent?: React.JSXElementConstructor<React.HTMLAttributes<HTMLElement>>;
  slotProps?: { paper?: Partial<PaperProps> };
  /** While text is typed, the first row is highlighted: Enter picks it. */
  autoHighlight?: boolean;
  /**
   * The field takes new values: the typed text becomes the value this returns, and null refuses
   * it (no add row). Called while rendering too, so it must not change anything.
   */
  createOption?: (text: string) => T | null | undefined;
  /** The text of the closed field while nothing is chosen. */
  placeholder?: string;
  /**
   * Nothing chosen means every value (a filter): a row with this text leads the list, ticked and
   * inactive while nothing is chosen; ticking it clears the value. Closed and empty, the field
   * reads this text in the normal text colour, as a value.
   */
  allLabel?: string;
  /**
   * Closed, the field reads this text when every option is chosen (a filter where everything
   * ticked means every value). The list and what `onChange` receives do not change.
   */
  allChosenLabel?: string;
  /**
   * A long list (more than 100 rows) draws only the rows in view. Each row is then one line of
   * fixed height, its full text in a tooltip of the browser.
   */
  windowed?: boolean;
  searchPlaceholder?: string;
  ariaLabel?: string;
  /** Ids of the lines that describe the field (its error line, for one). */
  describedBy?: string;
  disabled?: boolean;
  readOnly?: boolean;
  error?: boolean;
  required?: boolean;
  helperText?: React.ReactNode;
  label?: React.ReactNode;
  InputLabelProps?: TextFieldProps['InputLabelProps'];
  size?: 'small' | 'medium';
  fullWidth?: boolean;
  sx?: SxProps<Theme>;
  id?: string;
  name?: string;
};

const flatPaperSx = {
  boxShadow: 'none',
  border: 0,
  borderRadius: 0,
  backgroundColor: 'transparent',
  backgroundImage: 'none',
  m: 0,
} as const;

const listboxSx = {
  ...drawerAutocompleteListboxSx,
  // A locked row reads normally; only its check box is inactive. It still takes the pointer, so its
  // reason shows on hover; a click on it changes nothing (`isDisabled`).
  '& .MuiAutocomplete-option[aria-disabled="true"]': { opacity: 1, pointerEvents: 'auto', cursor: 'default' },
} as const;

/**
 * A row's hint: a delayed tooltip on hover; on a row that cannot be ticked, also open at once while
 * the arrows highlight it (they reach it, so its reason can be read).
 */
function RowHint({ hint, keyboard, children }: { hint: string; keyboard: boolean; children: React.ReactElement }) {
  const [hovered, setHovered] = React.useState(false);
  return (
    <Tooltip
      title={<span>{hint}</span>}
      aria-description={hint}
      placement="left"
      enterDelay={OPTION_HINT_DELAY_MS}
      enterNextDelay={OPTION_HINT_DELAY_MS}
      open={hovered || keyboard}
      onOpen={() => setHovered(true)}
      onClose={() => setHovered(false)}
      describeChild
      disableInteractive
    >
      {children}
    </Tooltip>
  );
}

/** A row of a windowed list: one line of fixed height. */
const windowedListboxSx = {
  ...listboxSx,
  '& .MuiAutocomplete-option': {
    ...drawerAutocompleteListboxSx['& .MuiAutocomplete-option'],
    height: WINDOW_ROW_HEIGHT,
    py: 0,
  },
} as const;

/** A separator of a windowed list: a row of fixed height holding the rule. */
function WindowSeparator() {
  return (
    <li role="presentation" data-multi-choice-separator="" style={{ height: WINDOW_SEPARATOR_HEIGHT, display: 'flex', alignItems: 'center' }}>
      <Divider sx={{ flex: 1 }} />
    </li>
  );
}

/** The list of the inner Autocomplete renders in place, inside the popover. */
const InlineList = React.forwardRef<HTMLDivElement, Record<string, unknown>>(function InlineList(props, ref) {
  const { anchorEl: _anchorEl, open: _open, disablePortal: _disablePortal, style: _style, popperRef: _popperRef, ...other } = props;
  return <div ref={ref} {...(other as React.HTMLAttributes<HTMLDivElement>)} />;
});

/** The closed field is a select without options of its own: the list lives in the popover. */
const NO_MENU_ITEMS: React.ReactNode[] = [];

function NoIcon() {
  return null;
}

type Measured = { key: string; shown: number; cut: boolean };

/**
 * The closed field's text on one line: the chosen names that fit, then "+N", or a single text
 * (a failure, "All …", a placeholder). Whatever is cut or summed up is given whole in a tooltip.
 */
function SummaryText({ labels, quiet, muted = false }: { labels: string[]; quiet: boolean; muted?: boolean }) {
  const boxRef = React.useRef<HTMLSpanElement>(null);
  const probeRef = React.useRef<HTMLSpanElement>(null);
  const key = labels.join('\u0000');
  const [measured, setMeasured] = React.useState<Measured | null>(null);

  // Each name is measured in the field's own font, in a hidden probe whose text is drawn by CSS
  // (`::before`), so the probe adds nothing to the field's text. A browser without layout (tests)
  // measures zero: every name is shown.
  const measure = React.useCallback(() => {
    const box = boxRef.current;
    const probe = probeRef.current;
    if (!box || !probe) return;
    const parts = Array.from(probe.children) as HTMLElement[];
    const count = parts.length - 2;
    const width = (el: HTMLElement | undefined) => (el ? el.getBoundingClientRect().width : 0);
    const more = width(parts[count + 1]) + MORE_GAP;
    const summary = summarizeMultiChoice({
      widths: parts.slice(0, count).map(width),
      available: width(box),
      separator: width(parts[count]),
      more: () => more,
    });
    setMeasured((prev) => (prev && prev.key === key && prev.shown === summary.shown && prev.cut === summary.cut
      ? prev
      : { key, shown: summary.shown, cut: summary.cut }));
  }, [key]);

  React.useLayoutEffect(() => {
    measure();
  }, [measure]);

  React.useEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => measure());
      observer.observe(box);
    }
    let live = true;
    const fonts = (typeof document !== 'undefined' ? (document as Document & { fonts?: FontFaceSet }).fonts : undefined);
    fonts?.ready?.then(() => { if (live) measure(); }).catch(() => undefined);
    return () => {
      live = false;
      observer?.disconnect();
    };
  }, [measure]);

  const current = measured && measured.key === key ? measured : null;
  const shown = current ? Math.min(current.shown, labels.length) : labels.length;
  const hidden = labels.length - shown;
  const summed = hidden > 0 || !!current?.cut;

  return (
    <Tooltip title={summed && !quiet ? labels.join(SEPARATOR) : ''} placement="bottom-start" disableInteractive>
      <Box
        component="span"
        ref={boxRef}
        data-multi-choice-text=""
        sx={{ position: 'relative', display: 'flex', alignItems: 'baseline', minWidth: 0, width: '100%', overflow: 'hidden' }}
      >
        <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ...(muted ? { color: 'kanap.text.tertiary' } : null) }}>
          {labels.slice(0, shown).join(SEPARATOR)}
        </Box>
        {hidden > 0 ? (
          <Box component="span" sx={{ flex: 'none', ml: `${MORE_GAP}px`, color: 'kanap.text.secondary', whiteSpace: 'nowrap' }}>
            +{hidden}
          </Box>
        ) : null}
        <Box
          component="span"
          ref={probeRef}
          aria-hidden="true"
          sx={{
            position: 'absolute',
            left: 0,
            top: 0,
            height: 0,
            overflow: 'hidden',
            visibility: 'hidden',
            whiteSpace: 'pre',
            pointerEvents: 'none',
            '& > span::before': { content: 'attr(data-text)' },
          }}
        >
          {labels.map((label, index) => <span key={index} data-text={label} />)}
          <span data-text={SEPARATOR} />
          <span data-text={`+${Math.max(1, labels.length - 1)}`} />
        </Box>
      </Box>
    </Tooltip>
  );
}

/**
 * What a lookup picker (`useLookupPicker().autocomplete`) hands the field: its search, its list
 * surface and its matching, all but `open`, which the field holds (it calls `onOpen` and `onClose`).
 */
export function lookupFieldProps<A extends { open?: boolean }>(autocomplete: A): Omit<A, 'open'> {
  const { open: _open, ...rest } = autocomplete;
  return rest;
}

export default function MultiChoiceField<T>({
  options,
  value,
  onChange,
  getOptionLabel,
  getValueLabel,
  getOptionKey,
  isOptionEqualToValue,
  renderOption,
  getOptionDisabled,
  getOptionNote,
  getOptionInset,
  getOptionImplied,
  getOptionFirst,
  keepOrder = false,
  getOptionWaiting,
  getOptionHint,
  groupBy,
  separatorAfter,
  filterOptions,
  onInputChange,
  onOpen,
  onClose,
  onChooseAll,
  onChooseNone,
  loading = false,
  loadError,
  noOptionsText,
  loadingText,
  PaperComponent,
  slotProps,
  createOption,
  autoHighlight = false,
  placeholder,
  allLabel,
  allChosenLabel,
  windowed = false,
  searchPlaceholder,
  ariaLabel,
  describedBy,
  disabled = false,
  readOnly = false,
  error,
  required,
  helperText,
  label,
  InputLabelProps,
  size,
  fullWidth = true,
  sx,
  id,
  name,
}: MultiChoiceFieldProps<T>) {
  const { t } = useTranslation('common');
  const listId = React.useId();
  const anchorRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<{ focus: () => void } | null>(null);
  const refocusRef = React.useRef(false);
  const popoverActions = React.useRef<PopoverActions | null>(null);
  const [open, setOpen] = React.useState(false);
  // Each opening draws a new list, scrolled to its top, even while the last one is still fading out.
  const [openings, setOpenings] = React.useState(0);
  const [paperWidth, setPaperWidth] = React.useState<number | undefined>(undefined);
  const [inputValue, setInputValue] = React.useState('');
  // The values chosen when the list opened: they lead the list until it closes, so a tick never
  // moves a row under the pointer.
  const [pinned, setPinned] = React.useState<T[]>([]);
  const highlightedRef = React.useRef<Row<T> | null>(null);
  // The row the arrows highlight, for its hint.
  const [keyboardRow, setKeyboardRow] = React.useState<Row<T> | null>(null);
  const arrowsRef = React.useRef(false);
  const firstOtherRef = React.useRef<Row<T> | null>(null);
  // The first chosen row, when rows listed first come before it: a separator sets them apart.
  const afterFirstRowsRef = React.useRef<Row<T> | null>(null);
  const headCountRef = React.useRef(0);
  // A windowed list: the listed index of each row, the decoration of each row, the highlight.
  const indexRef = React.useRef(new Map<Row<T>, number>());
  const decorRef = React.useRef<Decor[]>([]);
  const pinRef = React.useRef({ head: 1, tail: 1 });
  const [highlight] = React.useState(createHighlightStore);
  const windowLayout = React.useMemo<WindowedListLayout>(() => ({
    highlight,
    before: (index) => {
      const decor = decorRef.current[index];
      return decor ? decor.separators * WINDOW_SEPARATOR_HEIGHT + (decor.header ? WINDOW_HEADER_HEIGHT : 0) : 0;
    },
    after: (index) => (decorRef.current[index]?.after ? WINDOW_SEPARATOR_HEIGHT : 0),
    pinned: () => pinRef.current,
  }), [highlight]);
  const allRow = React.useMemo(() => (allLabel ? new AllRow(allLabel) : null), [allLabel]);
  // A windowed list draws its group headers among the rows, so the list stays one flat sequence.
  const listGroupBy = windowed ? undefined : groupBy;

  const same = React.useCallback(
    (a: T, b: T) => (isOptionEqualToValue ? isOptionEqualToValue(a, b) : a === b),
    [isOptionEqualToValue],
  );
  const labelOf = getValueLabel ?? getOptionLabel;
  const valueLabels = value.flatMap((item) => labelOf(item));

  const typed = inputValue.trim();
  const showsActions = !typed && !!(onChooseAll || onChooseNone);
  // The add row shows only for a text the field would take.
  const addLabel = createOption && typed && createOption(typed) !== null && createOption(typed) !== undefined ? t('selects.multiChoiceAdd', { value: typed }) : '';
  const searchText = searchPlaceholder ?? t('selects.multiChoiceSearch');

  // The rows listed first whatever is chosen, then the chosen values (as they are now, so a label
  // that loaded shows), then a value added meanwhile that no option holds, then the other options.
  // A waiting row kept from the opening that is no longer chosen (its values have loaded) leaves
  // the list, and the chosen values it stood for take its place. Any other row kept from the
  // opening stays, chosen or not, so nothing moves under the pointer.
  if (open && getOptionWaiting) {
    const gone = (item: T) => getOptionWaiting(item) && !value.some((chosen) => same(item, chosen));
    if (pinned.some(gone)) {
      const kept = pinned.filter((item) => !gone(item));
      setPinned([...kept, ...value.filter((chosen) => !kept.some((item) => same(item, chosen)))]);
    }
  }
  const firstRows = React.useMemo(
    () => (getOptionFirst ? options.filter((option) => getOptionFirst(option)) : []),
    [options, getOptionFirst],
  );
  const leading = React.useMemo(() => {
    const isFirst = (item: T) => firstRows.some((row) => same(row, item));
    const fromPin = pinned.filter((item) => !isFirst(item)).map((item) => value.find((chosen) => same(item, chosen)) ?? item);
    const extra = value.filter((chosen) => !isFirst(chosen) && !fromPin.some((item) => same(item, chosen)) && !options.some((option) => same(option, chosen)));
    return [...firstRows, ...fromPin, ...extra];
  }, [firstRows, pinned, value, options, same]);
  const rows = React.useMemo<T[]>(
    () => [...leading, ...options.filter((option) => !leading.some((item) => same(option, item)))],
    [leading, options, same],
  );

  // The check box, the gaps and the padding of a row around its label.
  // A row's width: its text and note in characters, its indent and the note's gap in pixels. Per
  // pixel amount the longest text; the widest of them, in CSS, bounded by the list's ceiling.
  const windowedListWidth = React.useMemo(() => {
    if (!windowed) return undefined;
    const longest = new Map<number, number>();
    for (const option of options) {
      const note = getOptionNote?.(option);
      const chars = (getOptionLabel(option) ?? '').length + (typeof note === 'string' ? note.length : 0);
      const pixels = (getOptionInset?.(option) ?? 0) + (note ? NOTE_GAP_PX : 0);
      longest.set(pixels, Math.max(longest.get(pixels) ?? 0, chars));
    }
    const widths = [...longest].map(([pixels, chars]) => (pixels > 0 ? `${chars}ch + ${pixels}px` : `${chars}ch`));
    if (widths.length === 0) return 'calc(0ch + 72px)';
    return widths.length === 1 ? `calc(${widths[0]} + 72px)` : `calc(max(${widths.join(', ')}) + 72px)`;
  }, [windowed, options, getOptionLabel, getOptionNote, getOptionInset]);

  const matches = React.useCallback(
    (list: T[], text: string) => {
      const needle = foldText(text.trim());
      if (!needle) return list;
      return list.filter((option) => foldText(getOptionLabel(option) ?? '').includes(needle));
    },
    [getOptionLabel],
  );

  const filterRows = (list: Row<T>[], state: FilterOptionsState<Row<T>>): Row<T>[] => {
    const real = list.filter(isValueRow);
    const needle = foldText(state.inputValue.trim());
    const allShown = allRow && (!needle || foldText(allRow.label).includes(needle)) ? [allRow] : [];
    const head: Row<T>[] = [...allShown, ...matches(real.slice(0, leading.length), state.inputValue)];
    const tail = real.slice(leading.length);
    const others = filterOptions
      ? filterOptions(tail, state as unknown as FilterOptionsState<T>)
      : matches(tail, state.inputValue);
    firstOtherRef.current = head.length > 0 && others.length > 0 ? others[0] : null;
    const firstCount = allShown.length + head.filter((row) => isValueRow(row) && firstRows.some((first) => same(first, row))).length;
    afterFirstRowsRef.current = firstCount > 0 && head.length > firstCount ? head[firstCount] : null;
    headCountRef.current = head.length;
    const out: Row<T>[] = [...head, ...others];
    if (addLabel) {
      const typedNeedle = foldText(typed);
      const known = [...out, ...value].some((row) => isValueRow(row) && foldText((getOptionLabel(row) ?? '').trim()) === typedNeedle);
      if (!known) out.push(new CreateRow(typed, addLabel));
    }
    if (windowed) {
      indexRef.current = new Map(out.map((row, index) => [row, index]));
      // Home and End reach the first and the last row that can be ticked: they stay drawn.
      const firstOpen = out.findIndex((row) => !isDisabled(row));
      let lastOpen = out.length - 1;
      while (lastOpen > 0 && isDisabled(out[lastOpen])) lastOpen -= 1;
      pinRef.current = { head: firstOpen + 1, tail: out.length - lastOpen };
      decorRef.current = out.map((row, index) => {
        const separators = (row === afterFirstRowsRef.current ? 1 : 0) + (row === firstOtherRef.current ? 1 : 0);
        const isOther = index >= head.length && isValueRow(row);
        const group = isOther && groupBy ? groupBy(row) : '';
        const previous = index > head.length ? out[index - 1] : null;
        const header = group && !(previous && isValueRow(previous) && groupBy?.(previous) === group) ? group : '';
        return { separators, header, after: isOther && !!separatorAfter?.(row) };
      });
    }
    return out;
  };

  const resetSearch = () => {
    arrowsRef.current = false;
    highlightedRef.current = null;
    if (inputValue !== '') {
      setInputValue('');
      onInputChange?.(null, '', 'clear');
    }
  };

  const close = () => {
    if (!open) return;
    // The list opens again from its top, not on the row last highlighted.
    highlight.set(null);
    setKeyboardRow(null);
    refocusRef.current = true;
    setOpen(false);
    resetSearch();
    onClose?.();
  };

  const handleOpen = () => {
    if (disabled || readOnly || open) return;
    setPinned(keepOrder ? [] : [...value, ...options.filter((option) => getOptionImplied?.(option) && !value.some((chosen) => same(option, chosen)))]);
    const width = anchorRef.current?.getBoundingClientRect().width ?? 0;
    setPaperWidth(Math.max(width, LIST_MIN_WIDTH));
    setOpenings((count) => count + 1);
    setOpen(true);
    onOpen?.();
  };

  const add = (text: string) => {
    const created = createOption?.(text.trim());
    if (created !== null && created !== undefined && !value.some((chosen) => same(created, chosen))) onChange([...value, created]);
    setInputValue('');
    onInputChange?.(null, '', 'clear');
  };

  const isImplied = (row: Row<T>) => isValueRow(row) && !!getOptionImplied?.(row);
  const isDisabled = (row: Row<T>) => (row instanceof AllRow
    ? value.length === 0
    : isValueRow(row) && (!!getOptionDisabled?.(row) || isImplied(row)));

  const toggle = (row: Row<T>) => {
    if (row instanceof CreateRow) {
      add(row.text);
      return;
    }
    if (row instanceof AllRow) {
      if (value.length > 0) onChange([]);
      return;
    }
    if (isDisabled(row)) return;
    if (value.some((chosen) => same(row, chosen))) onChange(value.filter((chosen) => !same(row, chosen)));
    else onChange([...value, row]);
  };

  const handleChange = (
    _event: React.SyntheticEvent,
    next: Array<Row<T> | string>,
    reason: AutocompleteChangeReason,
    details?: AutocompleteChangeDetails<Row<T> | string>,
  ) => {
    const option = details?.option;
    if (reason === 'createOption') {
      if (typeof option === 'string' && createOption) add(option);
      return;
    }
    if (option instanceof CreateRow) {
      add(option.text);
      return;
    }
    if (option instanceof AllRow) {
      if (value.length > 0) onChange([]);
      return;
    }
    // An inactive row never changes the value; a text is a row only in a field that takes no new values.
    if (option !== undefined && (typeof option !== 'string' || !createOption) && isDisabled(option as Row<T>)) return;
    // A typed text reaches here only in a field that takes new values (`createOption`), where it is
    // a value; otherwise a text is one of the options (a field of plain strings).
    onChange(next.filter(isValueRow) as T[]);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement> & { defaultMuiPrevented?: boolean }) => {
    if (event.key === 'Tab') {
      // The focus goes on to "All" and "None", and stays in the open list.
      if (showsActions) return;
      event.preventDefault();
      event.defaultMuiPrevented = true;
      close();
      return;
    }
    if (event.key === 'Backspace' && inputValue === '') {
      // An Autocomplete drops its last value on Backspace: here a value is removed by unticking it.
      event.defaultMuiPrevented = true;
      return;
    }
    if (event.key === ' ' && arrowsRef.current && highlightedRef.current) {
      event.preventDefault();
      event.defaultMuiPrevented = true;
      toggle(highlightedRef.current);
    }
  };

  // Closed, the focus is back on the field, once the popover has let it go.
  React.useEffect(() => {
    if (open || !refocusRef.current) return;
    refocusRef.current = false;
    triggerRef.current?.focus();
  }, [open]);

  // The popover keeps its place under the field while the list grows or shrinks.
  React.useEffect(() => {
    if (open) popoverActions.current?.updatePosition();
  }, [open, inputValue, options.length, loading]);

  const keys = value.map((item, index) => (getOptionKey ? getOptionKey(item) : [labelOf(item)].flat().join(SEPARATOR)) || String(index));
  const listboxId = `${listId}-listbox`;
  const paperSlot = slotProps?.paper;
  const paperSx = paperSlot?.sx ? [flatPaperSx, ...(Array.isArray(paperSlot.sx) ? paperSlot.sx : [paperSlot.sx])] : flatPaperSx;

  return (
    <>
      <TextField
        select
        id={id}
        name={name}
        value={keys}
        disabled={disabled}
        error={error}
        required={required}
        helperText={helperText}
        label={label}
        InputLabelProps={InputLabelProps}
        size={size}
        fullWidth={fullWidth}
        sx={sx}
        focused={open ? true : undefined}
        inputRef={triggerRef}
        InputProps={{ readOnly, ref: anchorRef, sx: closedTextSx }}
        SelectProps={{
          multiple: true,
          open: false,
          onOpen: handleOpen,
          displayEmpty: true,
          IconComponent: readOnly ? NoIcon : undefined,
          renderValue: () => {
            if (loadError) return <SummaryText labels={[loadError]} quiet={open} />;
            if (value.length > 0) {
              // Exactly the options: none missing, none twice, none outside the list. Two rows may
              // stand for one value (a status shared by two groups): equal rows count once.
              const everyChosen = !!allChosenLabel && options.length > 0
                && options.every((option) => value.some((chosen) => same(option, chosen)))
                && value.every((chosen, index) => options.some((option) => same(option, chosen))
                  && value.findIndex((other) => same(other, chosen)) === index);
              return <SummaryText labels={everyChosen && allChosenLabel ? [allChosenLabel] : valueLabels} quiet={open} />;
            }
            if (allLabel) return <SummaryText labels={[allLabel]} quiet={open} />;
            return placeholder ? <SummaryText labels={[placeholder]} quiet={open} muted /> : null;
          },
          SelectDisplayProps: {
            'aria-expanded': open ? 'true' : 'false',
            'aria-controls': open ? listboxId : undefined,
            'aria-label': ariaLabel,
            'aria-describedby': describedBy,
            'aria-invalid': error ? 'true' : undefined,
            'aria-readonly': readOnly ? 'true' : undefined,
          } as React.HTMLAttributes<HTMLDivElement>,
        }}
      >
        {NO_MENU_ITEMS}
      </TextField>
      <Popover
        open={open}
        anchorEl={anchorRef.current}
        action={popoverActions}
        onClose={close}
        disableRestoreFocus
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        // As wide as its rows, never narrower than the field, up to a ceiling where a label is cut
        // (a windowed list draws some rows only: its longest label, counted in characters, decides).
        slotProps={{ paper: { sx: { width: windowed ? windowedListWidth : 'max-content', minWidth: paperWidth, maxWidth: LIST_MAX_WIDTH, mt: '4px', pt: '8px', pb: '4px' } } }}
      >
        <WindowedListContext.Provider value={windowLayout}>
        <Autocomplete<Row<T>, true, true, boolean>
          key={openings}
          id={listId}
          open
          multiple
          disableCloseOnSelect
          disableClearable
          autoHighlight={autoHighlight && typed !== ''}
          forcePopupIcon={false}
          freeSolo={!!createOption}
          options={allRow ? [allRow, ...rows] : rows}
          value={value as Row<T>[]}
          inputValue={inputValue}
          onInputChange={(event, next, reason) => {
            // The search stays while ticking: the Autocomplete would clear it after each pick.
            if (reason !== 'input') return;
            arrowsRef.current = false;
            setInputValue(next);
            onInputChange?.(event, next, reason);
          }}
          onChange={handleChange}
          onClose={(_event, reason) => {
            if (reason === 'escape') close();
          }}
          onHighlightChange={(_event, option, reason) => {
            highlightedRef.current = option;
            if (windowed) highlight.set(option ? indexRef.current.get(option) ?? null : null);
            if (reason === 'keyboard') arrowsRef.current = true;
            else if (reason === 'mouse') arrowsRef.current = false;
            // Only a locked row with a hint reads it under the arrows: any other row keeps the
            // state as it is, so an arrow key does not render the field and its thousands of rows.
            const hinted = reason === 'keyboard' && option && isValueRow(option) && isDisabled(option) && !!getOptionHint?.(option)?.trim();
            setKeyboardRow(hinted ? option : null);
          }}
          onKeyDown={handleKeyDown}
          filterOptions={filterRows}
          getOptionLabel={(row) => (typeof row === 'string' ? row : row instanceof CreateRow || row instanceof AllRow ? row.label : getOptionLabel(row))}
          getOptionKey={(row) => (typeof row === 'string' ? row : row instanceof CreateRow ? '\u0000create' : row instanceof AllRow ? '\u0000all' : getOptionKey ? getOptionKey(row) : getOptionLabel(row))}
          isOptionEqualToValue={(row, chosen) => isValueRow(row) && isValueRow(chosen) && same(row, chosen)}
          getOptionDisabled={isDisabled}
          // Where rows carry hints, the arrows reach an inactive row too: its reason is read there,
          // and nothing ticks it. Elsewhere they skip it (Home lands on the first row that can be ticked).
          disabledItemsFocusable={!!getOptionHint}
          loading={loading}
          loadingText={loadingText ?? t('selects.loading')}
          // On a load error, an empty list reads the error alone.
          noOptionsText={loadError ?? noOptionsText}
          renderTags={() => null}
          groupBy={listGroupBy ? (row) => {
            if (row instanceof AllRow) return CHOSEN_GROUP;
            if (row instanceof CreateRow || typeof row === 'string') return '';
            return leading.some((item) => same(item, row)) ? CHOSEN_GROUP : listGroupBy(row);
          } : undefined}
          renderGroup={listGroupBy ? (params) => (
            <li key={params.key}>
              {params.group !== CHOSEN_GROUP && headCountRef.current > 0 && Number(params.key) === headCountRef.current ? (
                <Divider role="presentation" data-multi-choice-separator="" sx={{ my: '4px' }} />
              ) : null}
              {params.group !== CHOSEN_GROUP && params.group ? (
                <Box className="MuiAutocomplete-groupLabel" sx={{ px: '14px', pt: '6px', pb: '2px' }}>{params.group}</Box>
              ) : null}
              <ul style={{ margin: 0, padding: 0 }}>{params.children}</ul>
            </li>
          ) : undefined}
          PopperComponent={InlineList as unknown as React.JSXElementConstructor<PopperProps>}
          PaperComponent={PaperComponent}
          slotProps={{ paper: { ...paperSlot, sx: paperSx } as PaperProps }}
          ListboxComponent={windowed ? WindowedListbox : undefined}
          // A browser stops on a list that scrolls: Tab goes straight to "All" and "None".
          ListboxProps={{ sx: windowed ? windowedListboxSx : listboxSx, 'aria-multiselectable': true, ...(showsActions ? { tabIndex: -1 } : null) } as React.HTMLAttributes<HTMLUListElement>}
          sx={{ px: '8px', pb: '4px' }}
          renderOption={(props, row, state) => {
            const { key, ...optionProps } = props as React.HTMLAttributes<HTMLLIElement> & { key: React.Key };
            if (row instanceof CreateRow) {
              return <li key={key} {...optionProps}>{row.label}</li>;
            }
            const all = row instanceof AllRow;
            const note = all ? null : getOptionNote?.(row);
            const locked = isDisabled(row);
            const ticked = all ? value.length === 0 : state.selected || isImplied(row);
            const hint = all ? '' : getOptionHint?.(row)?.trim() || '';
            const hintId = hint ? `${listId}-hint-${String(optionProps.id ?? key)}` : undefined;
            const text = all ? row.label : renderOption ? renderOption(row, { selected: state.selected }) : getOptionLabel(row);
            // A row that cannot be ticked reads inactive; a locked chosen value reads normally.
            const textSx = locked && !ticked ? { color: 'text.disabled' } : null;
            const fullText = all ? row.label : getOptionLabel(row);
            const line = (
              <li
                {...optionProps}
                aria-selected={ticked}
                aria-describedby={hintId}
                // A windowed list draws a few rows: a screen reader still hears where a row sits.
                aria-setsize={windowed ? indexRef.current.size : undefined}
                aria-posinset={windowed ? (indexRef.current.get(row) ?? 0) + 1 : undefined}
              >
                <Checkbox
                  size="small"
                  checked={ticked}
                  disabled={locked}
                  disableRipple
                  tabIndex={-1}
                  inputProps={{ 'aria-hidden': true, tabIndex: -1 }}
                  sx={{ p: 0, mr: 1, flex: 'none', '& .MuiSvgIcon-root': { fontSize: 18 } }}
                />
                {note && !windowed ? (
                  // A row with a note: the note on the right of its label when the row holds both, else under
                  // it. The label takes the rest of its line and breaks a word too long for the list.
                  <Box component="span" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: '12px', minWidth: 0, flex: '1 1 auto' }}>
                    <Box component="span" sx={{ minWidth: 0, flex: '1 1 auto', overflowWrap: 'anywhere', ...textSx }}>{text}</Box>
                    <Box component="span" sx={{ minWidth: 0, flex: '0 1 auto', fontSize: 12, color: 'kanap.text.tertiary' }}>{note}</Box>
                  </Box>
                ) : (
                  <>
                    <Box
                      component="span"
                      sx={windowed
                        ? { minWidth: 0, flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ...textSx }
                        : { minWidth: 0, flex: '1 1 auto', ...textSx }}
                    >
                      {text}
                    </Box>
                    {note ? (
                      <Box component="span" sx={{ flex: 'none', ml: 'auto', pl: `${NOTE_GAP_PX}px`, fontSize: 12, color: 'kanap.text.tertiary' }}>
                        {note}
                      </Box>
                    ) : null}
                  </>
                )}
                {hint ? <span id={hintId} hidden>{hint}</span> : null}
              </li>
            );
            if (windowed) {
              const decor = decorRef.current[indexRef.current.get(row) ?? -1];
              return (
                <React.Fragment key={key}>
                  {row === afterFirstRowsRef.current ? <WindowSeparator /> : null}
                  {row === firstOtherRef.current ? <WindowSeparator /> : null}
                  {decor?.header ? (
                    <li role="presentation" className="MuiAutocomplete-groupLabel" style={{ height: WINDOW_HEADER_HEIGHT, boxSizing: 'border-box', padding: '6px 14px 2px' }}>
                      {decor.header}
                    </li>
                  ) : null}
                  <RowHint hint={hint || fullText} keyboard={locked && keyboardRow === row}>{line}</RowHint>
                  {decor?.after ? <WindowSeparator /> : null}
                </React.Fragment>
              );
            }
            return (
              <React.Fragment key={key}>
                {row === afterFirstRowsRef.current ? (
                  <Divider component="li" role="presentation" data-multi-choice-separator="" sx={{ my: '4px' }} />
                ) : null}
                {row === firstOtherRef.current && !groupBy ? (
                  <Divider component="li" role="presentation" data-multi-choice-separator="" sx={{ my: '4px' }} />
                ) : null}
                {hint ? <RowHint hint={hint} keyboard={locked && keyboardRow === row}>{line}</RowHint> : line}
                {isValueRow(row) && separatorAfter?.(row) && !leading.some((item) => same(item, row)) ? (
                  <Divider component="li" role="presentation" sx={{ my: '4px' }} />
                ) : null}
              </React.Fragment>
            );
          }}
          renderInput={(params) => (
            <TextField
              {...params}
              autoFocus
              size="small"
              variant="standard"
              placeholder={searchText}
              sx={drawerFieldValueSx}
              inputProps={{ ...params.inputProps, 'aria-label': searchText }}
              InputProps={{
                ...params.InputProps,
                endAdornment: loading ? <CircularProgress color="inherit" size={14} /> : null,
              }}
            />
          )}
        />
        {loadError && (rows.length > 0 || allRow) ? (
          <Box data-multi-choice-error="" sx={{ px: '14px', pt: '4px', pb: '4px', fontSize: 13, color: 'kanap.text.secondary' }}>
            {loadError}
          </Box>
        ) : null}
        {showsActions ? (
          // A click leaves the focus in the search field, so the arrows still move in the list.
          <Stack direction="row" spacing={1} justifyContent="space-between" onMouseDown={(event) => event.preventDefault()} sx={{ px: '8px', pt: '4px' }}>
            {onChooseAll ? <Button size="small" onClick={onChooseAll}>{t('labels.all')}</Button> : <span />}
            {onChooseNone ? <Button size="small" onClick={onChooseNone}>{t('labels.none')}</Button> : null}
          </Stack>
        ) : null}
        </WindowedListContext.Provider>
      </Popover>
    </>
  );
}
