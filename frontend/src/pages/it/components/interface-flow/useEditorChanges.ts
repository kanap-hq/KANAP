import React from 'react';
import { useTranslation } from 'react-i18next';
import { useKanapDialogs } from '../../../../components/design';
import { useLeaveGuard } from '../../../../hooks/leaveGuard';
import { editor } from './flow';

export function useEditorChanges(dirty: boolean, busy: boolean) {
  const { t } = useTranslation(['it','common']);
  const dialogs = useKanapDialogs();
  const confirm = React.useCallback(async () => !busy && (!dirty || dialogs.confirm({
    title: t(editor + 'discard'), message: t(editor + 'discardText'),
    confirmLabel: t('common:buttons.discard'), intent: 'danger',
  })), [dirty, busy, dialogs, t]);
  useLeaveGuard(() => dirty || busy, confirm);
  React.useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, busy]);
  return confirm;
}
