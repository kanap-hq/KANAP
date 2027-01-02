import React from 'react';
import { Box, FormHelperText, Typography } from '@mui/material';
import { alpha, type Theme } from '@mui/material/styles';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { useTranslation } from 'react-i18next';
import { taskDetailTypography } from '../../pages/tasks/theme/taskDetailTokens';
import { isCreationWriting } from './creation/CreationActions';

/** Marks the pencil so the resting and hover rules can show or hide it. */
const CUE_CLASS = 'editable-title-cue';

/** Font of the resting title and of the field. Defaults to the workspace title. */
export type EditableTitleTypography = {
  fontSize: NonNullable<React.CSSProperties['fontSize']>;
  fontWeight?: React.CSSProperties['fontWeight'];
  lineHeight?: React.CSSProperties['lineHeight'];
  letterSpacing?: React.CSSProperties['letterSpacing'];
};

const workspaceTitleTypography: EditableTitleTypography = taskDetailTypography.title;

type EditableTitleDisplayProps = {
  canEdit: boolean;
  /** The text is the empty-title placeholder: dashed underline and pencil stay visible. */
  placeholder?: boolean;
  /** A stand-in title (a contact shown by its email): secondary color, no empty-title cue. */
  muted?: boolean;
  onEdit: () => void;
  buttonRef?: React.RefObject<HTMLButtonElement | null>;
  /** The message under the title (its id), for a screen reader. */
  describedBy?: string;
  /** Resting size. Callers on a page header pass that header's type scale. */
  typography?: EditableTitleTypography;
  children: React.ReactNode;
};

/** Strength of the light blue of an empty title to give, fill and border. */
function emptyTint(theme: Theme) {
  return theme.palette.mode === 'dark' ? { fill: 0.16, border: 0.4 } : { fill: 0.08, border: 0.25 };
}

/**
 * The field of a title still to give: light blue while `empty`, plain once a character is typed
 * (the look of a task title still to give, TaskWorkspacePage `titleBarSx`). The box keeps its
 * size, so the text does not move. On the dark background the same blue needs about twice the
 * strength to show.
 */
export function titleToGiveSx(theme: Theme, empty: boolean) {
  return {
    bgcolor: empty ? alpha(theme.palette.info.main, emptyTint(theme).fill) : 'transparent',
    border: `1px solid ${empty ? alpha(theme.palette.info.main, emptyTint(theme).border) : 'transparent'}`,
    borderBottomColor: empty ? alpha(theme.palette.info.main, emptyTint(theme).border) : theme.palette.kanap.border.default,
    borderRadius: empty ? '6px' : 0,
    px: 1,
    py: 0.25,
    // The padding and border spill over the line: the title line keeps its height, so the header
    // does not move and the actions stay centred on it.
    my: '-3px',
    boxSizing: 'border-box',
    transition: 'border-color 120ms ease, background-color 120ms ease',
  } as const;
}

/**
 * The message under a title (`FormHelperText error`). `kanap.danger` follows the mode (a lighter red
 * on the dark page); `error.main` stays #DC2626 and fails 4.5:1 there. `.Mui-error` outranks MUI's own rule.
 */
export const titleMessageSx = (theme: Theme) => ({
  mt: 0.5,
  '&.Mui-error': { color: theme.palette.kanap.danger },
});

function titleColor(theme: Theme, placeholder: boolean, muted: boolean) {
  if (placeholder) return theme.palette.kanap.text.tertiary;
  if (muted) return theme.palette.kanap.text.secondary;
  return 'inherit';
}

/**
 * The resting record title. Read only, it is plain text. An empty title keeps a dashed
 * underline and a pencil. A saved title shows that pencil, and a hover background, only
 * while the pointer is over it or the keyboard is on it.
 */
export function EditableTitleDisplay({
  canEdit,
  placeholder = false,
  muted = false,
  onEdit,
  buttonRef,
  describedBy,
  typography = workspaceTitleTypography,
  children,
}: EditableTitleDisplayProps) {
  const { t } = useTranslation();
  const text = (
    <Box
      component="span"
      sx={(theme) => ({
        // The saved title keeps a transparent border so naming an empty record does not shift the line.
        borderBottom: !canEdit
          ? undefined
          : `1px ${placeholder ? 'dashed' : 'solid'} ${placeholder ? theme.palette.kanap.border.default : 'transparent'}`,
      })}
    >
      {children}
    </Box>
  );

  if (!canEdit) {
    return (
      <Typography
        component="span"
        sx={(theme) => ({
          ...typography,
          display: 'inline',
          color: titleColor(theme, placeholder, muted),
        })}
      >
        {text}
      </Typography>
    );
  }

  return (
    <Box
      component="button"
      type="button"
      ref={buttonRef}
      tabIndex={0}
      aria-label={t('common:buttons.editTitle')}
      aria-describedby={describedBy}
      onClick={onEdit}
      onKeyDown={(event: React.KeyboardEvent<HTMLButtonElement>) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          onEdit();
        } else if (event.key === ' ') {
          // Space activates on keyup, like a button: opening on keydown would type the space into the field.
          event.preventDefault();
        }
      }}
      onKeyUp={(event: React.KeyboardEvent<HTMLButtonElement>) => {
        if (event.key === ' ') {
          event.preventDefault();
          onEdit();
        }
      }}
      sx={(theme) => ({
        ...typography,
        display: 'inline-block',
        maxWidth: '100%',
        boxSizing: 'border-box',
        fontFamily: 'inherit',
        color: titleColor(theme, placeholder, muted),
        textAlign: 'left',
        whiteSpace: 'normal',
        overflowWrap: 'anywhere',
        verticalAlign: 'baseline',
        cursor: 'text',
        appearance: 'none',
        bgcolor: 'transparent',
        border: 0,
        outline: 'none',
        borderRadius: '4px',
        px: '4px',
        py: '1px',
        mx: '-4px',
        my: '-1px',
        transition: 'background-color 120ms ease',
        '&:hover, &:focus': {
          bgcolor: theme.palette.kanap.bg.hover,
          outline: 'none',
        },
        '& .editable-title-cue': {
          display: placeholder ? 'inline-block' : 'none',
          marginLeft: '6px',
          verticalAlign: 'middle',
          position: 'relative',
          top: '-1px',
        },
        '&:hover .editable-title-cue, &:focus .editable-title-cue': {
          display: 'inline-block',
        },
      })}
    >
      {text}
      <EditOutlinedIcon className={CUE_CLASS} sx={{ fontSize: '14px !important', color: 'kanap.text.tertiary' }} />
    </Box>
  );
}

export type EditableTitleProps = {
  /**
   * Opens in typing state at mount: the title is the field the person came to fill (a new record).
   * While the title is still empty, a name is sent by Enter or Tab only, and stays in the field until
   * the caller's `value` arrives (the record is created), or a refusal comes back under it. Its blur
   * sends nothing, wherever the focus goes: the name stays in the field (`onBlurDraft` aside).
   */
  autoEdit?: boolean;
  /**
   * The blur of a title still to give, on a record that has other fields to give (a draft,
   * `useCreationTitle`): the typed name goes to the draft, which decides whether the blur gives it.
   */
  onBlurDraft?: (name: string) => void;
  canEdit: boolean;
  /** While typing an empty title: the light blue field of a title still to give. */
  emphasizeEmpty?: boolean;
  /** A refusal shown under the title. Hidden while a non-empty replacement is being typed. */
  error?: string | null;
  fallback: string;
  /** Each new value moves the focus to the title (its field while typing): a page's Create on an empty title. */
  focusRequest?: number;
  /** Each new seed (its `n`) puts its value in the field being typed, as if typed: a name prefilled by the page. */
  draftSeed?: { value: string; n: number };
  maxLength?: number;
  /** Fired on each keystroke, so the caller can drop a refusal that the draft has answered. */
  onDraftChange?: (draft: string) => void;
  /**
   * Escape in the field of a title still to give (`autoEdit`): the person leaves without creating
   * anything, a name typed or not, in one press. The blur that follows sends nothing. While the
   * record is being written (`CreationActions` `writing`), Escape waits as Cancel does.
   */
  onCancel?: () => void;
  onSave?: (nextTitle: string) => void;
  /**
   * Tab in the field with a title typed: the title is committed as on Enter, and the caller moves
   * the focus to what follows the title (the document's text). The title does not take it back
   * when a title still to give is created.
   */
  onTab?: () => void;
  requiredMessage?: string;
  /** Resting size. Callers on a page header pass that header's type scale. */
  typography?: EditableTitleTypography;
  value: string;
};

/** Click-to-edit record title used by the workspace shell and the task header. */
export default function EditableTitle({
  autoEdit = false,
  canEdit,
  emphasizeEmpty = false,
  error,
  fallback,
  focusRequest = 0,
  draftSeed,
  maxLength,
  onDraftChange,
  onCancel,
  onSave,
  onBlurDraft,
  onTab,
  requiredMessage,
  typography = workspaceTitleTypography,
  value,
}: EditableTitleProps) {
  const { t } = useTranslation();
  const [editing, setEditing] = React.useState(() => autoEdit && canEdit);
  const [draft, setDraft] = React.useState(value);
  const [emptyError, setEmptyError] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const buttonRef = React.useRef<HTMLButtonElement | null>(null);
  // Enter, Escape and the blur that follows all end the edit: only the first one counts.
  const closing = React.useRef(false);
  const pendingFocus = React.useRef(false);
  // A title still to give (`autoEdit` on an empty value): the name sent to the caller, kept in the
  // field until the value arrives.
  const pendingTitle = autoEdit && !value;
  const submitted = React.useRef<string | null>(null);
  // The name was sent by Tab: the focus has gone on (`onTab`, or the record's creation), the title does not take it back.
  const tabbed = React.useRef(false);
  // The name was sent by Enter: the focus comes back to the title once it rests. Sent by Tab, the focus is elsewhere and stays there.
  const sentByEnter = React.useRef(false);
  // The name was typed over after it was sent: the record being created does not have it.
  const retyped = React.useRef(false);

  React.useEffect(() => {
    // Refused: nothing was created, the next name given is the one sent.
    if (!error) return;
    if (retyped.current) submitted.current = null;
    retyped.current = false;
  }, [error]);

  React.useEffect(() => {
    if (!editing || !value) return;
    // A name given, or left in the field, while the record was written is saved on it, as a rename;
    // emptied, it is asked for. A draft saves its own title (`onBlurDraft`), and a field still being
    // typed is saved when the person leaves it.
    if (retyped.current) {
      retyped.current = false;
      const given = submitted.current ?? draft.trim();
      if (submitted.current !== null || document.activeElement !== inputRef.current) {
        if (!given) {
          setEmptyError(true);
          return;
        }
        if (given !== value) onSave?.(given);
        submitted.current = given;
      }
    }
    // The caller's value arrived for the name sent: the title rests, and the focus goes to it after an Enter.
    if (submitted.current === null) return;
    submitted.current = null;
    closing.current = true;
    // Only while the focus is still in the title or nowhere: a person who went on to another field keeps it.
    const active = document.activeElement;
    const focusLeft = !!active && active !== document.body && active !== inputRef.current;
    pendingFocus.current = sentByEnter.current && !tabbed.current && !focusLeft;
    sentByEnter.current = false;
    tabbed.current = false;
    setEditing(false);
    // What the field holds and the handler are read when the value arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, value]);

  React.useEffect(() => {
    if (!editing) setDraft(value);
  }, [editing, value]);

  React.useEffect(() => {
    if (editing || !pendingFocus.current) return;
    pendingFocus.current = false;
    buttonRef.current?.focus();
  }, [editing]);

  React.useEffect(() => {
    if (!draftSeed) return;
    submitted.current = null;
    setDraft(draftSeed.value);
    // Only the seed's number says it is new.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftSeed?.n]);

  React.useEffect(() => {
    if (!focusRequest) return;
    (inputRef.current ?? buttonRef.current)?.focus();
  }, [focusRequest]);

  const open = () => {
    closing.current = false;
    pendingFocus.current = false;
    setDraft(value);
    setEmptyError(false);
    setEditing(true);
  };

  const finish = (focusButton: boolean) => {
    if (closing.current) return;
    const trimmed = draft.trim();
    if (pendingTitle) {
      // Nothing to send while empty: the field stays open for the name.
      if (trimmed && trimmed !== submitted.current) {
        submitted.current = trimmed;
        sentByEnter.current = focusButton;
        onSave?.(trimmed);
      }
      return;
    }
    if (!trimmed && requiredMessage) {
      setEmptyError(true);
      requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    if (trimmed && trimmed !== value) onSave?.(trimmed);
    setEmptyError(false);
    closing.current = true;
    pendingFocus.current = focusButton;
    setEditing(false);
  };

  const cancel = () => {
    if (pendingTitle) {
      // The record is being written: the page will open it, Escape waits as Cancel does.
      if (onCancel && isCreationWriting(inputRef.current)) return;
      if (onCancel) {
        closing.current = true;
        onCancel();
      } else {
        submitted.current = null;
        setDraft('');
        onDraftChange?.('');
      }
      return;
    }
    closing.current = true;
    pendingFocus.current = true;
    setDraft(value);
    setEmptyError(false);
    setEditing(false);
  };

  // The field's own empty-commit message wins, so a refusal left over from Create is not repeated under it.
  const ownMessage = editing && emptyError && requiredMessage ? requiredMessage : null;
  // A refusal of a title still to give stays under the name it refused, until the person types.
  const externalMessage = error && (pendingTitle || !(editing && draft.trim())) ? error : null;
  const message = ownMessage || externalMessage;
  // Any message under the title is announced and tied to the field, which says it is invalid while it shows.
  const messageId = React.useId();
  const messageNode = message
    ? <FormHelperText error id={messageId} role="alert" sx={titleMessageSx}>{message}</FormHelperText>
    : null;

  if (!editing) {
    return (
      <>
        <EditableTitleDisplay
          canEdit={canEdit}
          placeholder={!value}
          onEdit={open}
          buttonRef={buttonRef}
          describedBy={message ? messageId : undefined}
          typography={typography}
        >
          {value || fallback}
        </EditableTitleDisplay>
        {messageNode}
      </>
    );
  }

  return (
    <>
      <Box
        component="input"
        ref={inputRef}
        value={draft}
        // A title still to give is named by its prompt ("New application"), and is required.
        aria-label={pendingTitle ? fallback : t('common:buttons.editTitle')}
        aria-required={pendingTitle ? true : undefined}
        aria-invalid={emptyError || message ? true : undefined}
        aria-describedby={message ? messageId : undefined}
        {...(maxLength ? { maxLength } : {})}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
          const next = event.target.value;
          setDraft(next);
          setEmptyError(false);
          // Typing again after an Escape that did not leave: the field counts again.
          closing.current = false;
          if (pendingTitle && !onBlurDraft && (submitted.current !== null || isCreationWriting(inputRef.current))) retyped.current = true;
          submitted.current = null;
          onDraftChange?.(next);
        }}
        onBlur={() => {
          if (!pendingTitle) {
            finish(false);
            return;
          }
          // A title still to give: leaving it creates nothing, the name stays in the field.
          const typed = draft.trim();
          if (typed && !closing.current) onBlurDraft?.(typed);
        }}
        onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            finish(true);
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            cancel();
          }
          // A record being created moved the focus on (`followCreationFields`): the name is committed.
          if (event.key === 'Tab' && !event.shiftKey && event.defaultPrevented) {
            tabbed.current = pendingTitle;
            finish(false);
            return;
          }
          // An empty title still to give, or required, keeps the browser's Tab: nothing to commit.
          if (event.key === 'Tab' && !event.shiftKey && onTab && (draft.trim() || (!pendingTitle && !requiredMessage))) {
            event.preventDefault();
            tabbed.current = pendingTitle;
            finish(false);
            onTab();
          }
        }}
        placeholder={pendingTitle ? fallback : undefined}
        autoFocus
        sx={(theme) => ({
          font: 'inherit',
          fontSize: typography.fontSize,
          fontWeight: typography.fontWeight,
          lineHeight: typography.lineHeight,
          letterSpacing: typography.letterSpacing,
          color: 'inherit',
          bgcolor: 'transparent',
          border: 'none',
          borderBottom: `1px solid ${theme.palette.kanap.border.default}`,
          outline: 'none',
          p: 0,
          m: 0,
          // The underline spills below the line, which keeps the height of the resting title.
          mb: '-1px',
          width: '100%',
          '&::placeholder': { color: theme.palette.kanap.text.tertiary, opacity: 1 },
          ...(emphasizeEmpty ? titleToGiveSx(theme, !draft) : {}),
        })}
      />
      {messageNode}
    </>
  );
}
