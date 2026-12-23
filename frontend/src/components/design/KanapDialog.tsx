import React from 'react';
import { useTranslation } from 'react-i18next';
import CloseIcon from '@mui/icons-material/Close';
import {
  Box,
  Button,
  type ButtonProps,
  Dialog,
  IconButton,
  Typography,
} from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { WorkingLabel } from './WorkingLabel';

export type KanapDialogProps = {
  open: boolean;
  title: string;
  /** Drawn after the title, inside its heading (an `InfoHint`, for example). */
  titleAdornment?: React.ReactNode;
  /** Quiet line under the title (13px, secondary text). */
  subtitle?: React.ReactNode;
  onClose: () => void;
  /** Called once the dialog has finished closing. */
  onExited?: () => void;
  children: React.ReactNode;
  /** A refusal, always in view above the footer: it comes and goes without moving the fields. */
  notice?: React.ReactNode;
  footerLeft?: React.ReactNode;
  /** Extra footer buttons, rendered between Cancel and the main action. */
  secondaryActions?: React.ReactNode;
  onSave: () => void | Promise<void>;
  /** Keep this action name stable while saving. The spinner and aria-busy convey progress. */
  saveLabel?: string;
  saveVariant?: ButtonProps['variant'];
  saveDisabled?: boolean;
  saveLoading?: boolean;
  /** The main action takes the focus when the dialog opens (its answer is the safe one). */
  saveAutoFocus?: boolean;
  /** The browser's own field validation does not gate the main action (the screen shows its refusals). */
  noValidate?: boolean;
  /** A field that takes the focus once the dialog is shown (the modal takes it back from `autoFocus`). */
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  /** Defaults to the localized "Cancel"; pass one only for a non-standard label. */
  cancelLabel?: string;
  showCancel?: boolean;
  /** Cancel and the cross are off (a write the dialog cannot stop is running). */
  closeDisabled?: boolean;
  /** False for a dialog that only shows (a record the person may only read): no main action. */
  showSave?: boolean;
  /** Escape does not close the dialog (while it means something inside it, such as cancelling a drag). */
  disableEscapeKeyDown?: boolean;
  /** False for a dialog that only shows (an information window): no footer at all, the cross closes it. */
  showFooter?: boolean;
  /** The content stays mounted while the dialog is closed (a question opened from it outlives it). */
  keepMounted?: boolean;
  /** Focus may leave the dialog (a rich text editor's menus and popovers drawn outside it). */
  disableEnforceFocus?: boolean;
  /** The dialog does not take the focus when it opens (a field or an editor keeps it). */
  disableAutoFocus?: boolean;
  /** The focus is not given back to the opener on close (an editor puts its own caret back). */
  disableRestoreFocus?: boolean;
  sx?: SxProps<Theme>;
};

/**
 * The top edge has a place of its own, whatever the height: a window that gains or loses a row grows
 * or shrinks downwards, and nothing slides under the pointer. Centred, it moved by half of the change.
 */
const TOP = 'max(16px, 10vh)';

/** Inputs whose Enter means "submit the form" (implicit submission): one-line text entries. */
const NON_TEXT_INPUT_TYPES = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);

/**
 * Enter submits the dialog only from a one-line text input, and only when nothing handled it
 * first. A select, a menu option (its portal bubbles to the form), an autocomplete choosing an
 * option, a button or a textarea keeps its own Enter.
 */
function isSubmitEnter(event: React.KeyboardEvent<HTMLElement>) {
  if (event.key !== 'Enter' || event.shiftKey || event.defaultPrevented || event.nativeEvent.isComposing) return false;
  const target = event.target;
  return target instanceof HTMLInputElement && !NON_TEXT_INPUT_TYPES.has(target.type);
}

export default function KanapDialog({
  open,
  title,
  titleAdornment,
  subtitle,
  onClose,
  onExited,
  children,
  notice,
  footerLeft,
  secondaryActions,
  onSave,
  saveLabel: saveLabelProp,
  saveVariant = 'action-primary',
  saveDisabled = false,
  saveLoading = false,
  saveAutoFocus = false,
  noValidate = false,
  initialFocusRef,
  cancelLabel,
  showCancel = true,
  closeDisabled = false,
  showSave = true,
  disableEscapeKeyDown = false,
  showFooter = true,
  keepMounted = false,
  disableEnforceFocus = false,
  disableAutoFocus = false,
  disableRestoreFocus = false,
  sx,
}: KanapDialogProps) {
  const { t } = useTranslation('common');
  const saveLabel = saveLabelProp ?? t('buttons.save');
  const resolvedCancelLabel = cancelLabel ?? t('buttons.cancel');
  const saveButtonRef = React.useRef<HTMLButtonElement>(null);
  // The title names the dialog for assistive technologies.
  const titleId = React.useId();
  const handleSubmit = React.useCallback((event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // A dialog opened from inside another one is its React child: its submit must not reach the outer form.
    event.stopPropagation();
    if (!showFooter || !showSave || saveDisabled || saveLoading) return;
    void onSave();
  }, [onSave, saveDisabled, saveLoading, showFooter, showSave]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      aria-labelledby={titleId}
      disableEscapeKeyDown={disableEscapeKeyDown}
      keepMounted={keepMounted}
      disableEnforceFocus={disableEnforceFocus}
      disableAutoFocus={disableAutoFocus}
      disableRestoreFocus={disableRestoreFocus}
      fullWidth
      maxWidth={false}
      sx={{ '& > .MuiDialog-container': { alignItems: 'flex-start' } }}
      TransitionProps={onExited || saveAutoFocus || initialFocusRef ? {
        ...(onExited ? { onExited } : {}),
        // The modal's focus trap takes the focus back to the dialog itself
        // when it opens, after an autoFocus: focus the field or the button once shown.
        ...(initialFocusRef || saveAutoFocus
          ? { onEntered: () => (initialFocusRef?.current ?? saveButtonRef.current)?.focus() }
          : {}),
      } : undefined}
      BackdropProps={{
        sx: (theme: Theme) => ({
          bgcolor: theme.palette.mode === 'dark' ? 'rgba(0, 0, 0, 0.65)' : 'rgba(15, 17, 23, 0.45)',
        }),
      }}
      PaperProps={{
        sx: [
          (theme: Theme) => ({
            width: '100%',
            maxWidth: 480,
            m: 2,
            mt: TOP,
            maxHeight: `calc(100% - ${TOP} - 32px)`,
            bgcolor: theme.palette.kanap.bg.primary,
            borderRadius: '8px',
            border: `0.5px solid ${theme.palette.kanap.border.default}`,
            boxShadow: 'none',
            backgroundImage: 'none',
          }),
          ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
        ],
      }}
    >
      {/* The Paper of a MUI dialog in `scroll="paper"` (its default) is a flex column capped at
          `maxHeight`. The form fills it and never exceeds it, the body takes what is left
          and scrolls, so the title and the footer stay in view when the content is taller than the
          window. A dialog whose content fits keeps its own height and draws no scrollbar. */}
      <Box
        component="form"
        noValidate={noValidate}
        onSubmit={handleSubmit}
        sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 }}
        onKeyDown={(event: React.KeyboardEvent<HTMLFormElement>) => {
          if (isSubmitEnter(event)) {
            event.preventDefault();
            if (showFooter && showSave && !saveDisabled && !saveLoading) void onSave();
          }
        }}
      >
        <Box
          sx={(theme) => ({
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            flexShrink: 0,
            px: '20px',
            py: '16px',
            borderBottom: `1px solid ${theme.palette.kanap.border.default}`,
          })}
        >
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography
              id={titleId}
              component="h2"
              sx={(theme) => ({
                fontSize: 16,
                fontWeight: 500,
                color: theme.palette.kanap.text.primary,
                m: 0,
                ...(titleAdornment ? { display: 'flex', alignItems: 'center', gap: 0.75 } : {}),
              })}
            >
              {title}
              {titleAdornment}
            </Typography>
            {subtitle ? (
              <Typography
                sx={(theme) => ({
                  mt: '2px',
                  fontSize: 13,
                  lineHeight: 1.4,
                  color: theme.palette.kanap.text.secondary,
                })}
              >
                {subtitle}
              </Typography>
            ) : null}
          </Box>
          <IconButton aria-label={t('labels.closeDialog')} onClick={onClose} size="small" disabled={closeDisabled}>
            <CloseIcon sx={{ fontSize: 18 }} />
          </IconButton>
        </Box>

        {/* scrollPaddingBlock = the body's vertical padding: a field brought into view by Tab keeps its
            whole box (border, focus ring) inside the body, not only its input.
            The bar the theme draws (10px, `::-webkit-scrollbar`) has its room in the right padding:
            the fields keep their width when the content starts to scroll. */}
        <Box
          sx={{
            px: '20px',
            py: '18px',
            flex: '1 1 auto',
            minHeight: 0,
            overflowY: 'auto',
            scrollPaddingBlock: '18px',
            '@supports selector(::-webkit-scrollbar)': { scrollbarGutter: 'stable', pr: '10px' },
          }}
        >
          {children}
        </Box>

        {notice ? <Box sx={{ flexShrink: 0, px: '20px', pb: '14px' }}>{notice}</Box> : null}

        {showFooter ? (
          <Box
            sx={(theme) => ({
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              flexShrink: 0,
              px: '20px',
              py: '14px',
              borderTop: `1px solid ${theme.palette.kanap.border.soft}`,
            })}
          >
            <Box sx={{ flex: 1, minWidth: 0 }}>
              {footerLeft}
            </Box>
            {showCancel ? (
              <Button variant="action" onClick={onClose} disabled={closeDisabled}>
                {resolvedCancelLabel}
              </Button>
            ) : null}
            {secondaryActions}
            {showSave ? (
              <Button
                ref={saveButtonRef}
                type="submit"
                autoFocus={saveAutoFocus}
                variant={saveVariant}
                disabled={saveDisabled || saveLoading}
                aria-busy={saveLoading || undefined}
              >
                {/* The spinner sits over the label, which keeps its place: the button neither
                    grows nor changes its name while it works (like every other working button). */}
                <WorkingLabel working={saveLoading}>{saveLabel}</WorkingLabel>
              </Button>
            ) : null}
          </Box>
        ) : null}
      </Box>
    </Dialog>
  );
}
