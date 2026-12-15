import React from 'react';
import { Box, CircularProgress, Typography, type ButtonProps } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { KanapDialog } from '../design';
import type { InterfaceChangeBlocker, InterfaceChangeCommand, InterfaceChangePreviewOf } from '../../api/endpoints/interfaceChanges';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import type { InterfaceChange } from './useInterfaceChange';

export type InterfaceChangeDialogProps<C extends InterfaceChangeCommand> = {
  change: InterfaceChange<C>;
  title: string;
  confirmLabel: string;
  /** `action-danger` for a removal; the main action's default otherwise. */
  confirmVariant?: ButtonProps['variant'];
  /** Quiet line under the title. */
  subtitle?: React.ReactNode;
  /** Largest width of the window, in pixels (480 by default). */
  width?: number;
  /** What the change creates, changes and removes, named by the caller. */
  renderEffects?: (preview: InterfaceChangePreviewOf<C>) => React.ReactNode;
  /** The environment gaps the change creates, changes or removes, in words. */
  renderGaps?: (preview: InterfaceChangePreviewOf<C>) => React.ReactNode;
  /** A blocker in the screen's words; null leaves it to the shared fallback of API errors. */
  renderBlocker?: (blocker: InterfaceChangeBlocker) => React.ReactNode;
};

const headingSx = { fontSize: 13, fontWeight: 500, mb: 0.5 } as const;
const listSx = { m: 0, pl: 2.5, fontSize: 13 } as const;

function Zone({ title, children }: { title: string; children: React.ReactNode }) {
  if (children == null || children === false) return null;
  return (
    <Box>
      <Typography sx={headingSx}>{title}</Typography>
      {children}
    </Box>
  );
}

/**
 * The preview of a change of the interface model and its confirmation. The confirmation stays off
 * while a blocker stands or a call runs; Escape and Cancel close without writing, and do nothing
 * while a write runs. A new preview sent by the server says so, and its confirmation is to give again.
 */
export default function InterfaceChangeDialog<C extends InterfaceChangeCommand>({
  change, title, confirmLabel, confirmVariant, subtitle, width, renderEffects, renderGaps, renderBlocker,
}: InterfaceChangeDialogProps<C>) {
  const { t } = useTranslation(['it', 'errors', 'common']);
  const { preview, blockers } = change;
  const base = 'components.interfaceChanges';
  const blockerText = (blocker: InterfaceChangeBlocker) => renderBlocker?.(blocker)
    ?? getApiErrorMessage({ response: { status: 400, data: blocker } }, t, blocker.message);

  return (
    <KanapDialog
      open={change.open}
      title={title}
      subtitle={subtitle}
      onClose={change.close}
      disableEscapeKeyDown={change.applying}
      onSave={() => { void change.confirm(); }}
      saveLabel={confirmLabel}
      saveVariant={confirmVariant}
      saveDisabled={!preview || blockers.length > 0}
      saveLoading={change.loading || change.applying}
      sx={width ? { maxWidth: width } : undefined}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {change.loading && (
          <Box role="status" aria-busy sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <CircularProgress size={12} />
            <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('common:status.loading')}</Typography>
          </Box>
        )}
        {change.changed && <Typography role="status" sx={{ fontSize: 13 }}>{t(`${base}.changed`)}</Typography>}
        {change.error && <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger' }}>{change.error}</Typography>}
        <Zone title={t(`${base}.zones.effects`)}>{preview && renderEffects?.(preview)}</Zone>
        <Zone title={t(`${base}.zones.gaps`)}>{preview && renderGaps?.(preview)}</Zone>
        {blockers.length > 0 && (
          <Zone title={t(`${base}.zones.blockers`)}>
            <Box component="ul" role="alert" sx={listSx}>
              {blockers.map((blocker, index) => <li key={`${blocker.code}-${index}`}>{blockerText(blocker)}</li>)}
            </Box>
          </Zone>
        )}
      </Box>
    </KanapDialog>
  );
}
