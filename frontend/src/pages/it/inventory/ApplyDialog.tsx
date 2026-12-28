import React from 'react';
import { Alert, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { inventoryApi, type InventoryApplied, type InventoryPreview, type InventoryScope } from '../../../api/endpoints/inventory';
import { KanapDialog } from '../../../components/design';
import { getApiErrorCode, getApiErrorMessage } from '../../../utils/apiErrorMessage';
import ApplicationSummary from './ApplicationSummary';
import { K } from './inventoryText';

type Changed = { response?: { data?: { preview?: InventoryPreview } } };

/** What Apply will change, then what it changed. Nothing is written on a plan the person has not read. */
export default function ApplyDialog({ source, differences, onApplied, onClose }: { /** One source alone. */ source?: string; /** Some differences alone: the records take what the inventory says. */ differences?: string[]; onApplied: () => void; onClose: () => void }) {
  const { t } = useTranslation(['it', 'errors', 'common']);
  const [plan, setPlan] = React.useState<InventoryPreview | null>(null);
  const [report, setReport] = React.useState<InventoryApplied | null>(null);
  const [applying, setApplying] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [scope] = React.useState<InventoryScope>(() => (differences ? { differences } : source ? { source } : {}));
  const words = React.useRef(t);
  words.current = t;
  React.useEffect(() => {
    let alive = true;
    inventoryApi.preview(scope).then(
      (preview) => { if (alive) setPlan(preview); },
      (failure) => { if (alive) setError(getApiErrorMessage(failure, words.current, words.current(`${K}apply.previewFailed`))); },
    );
    return () => { alive = false; };
  }, [scope]);

  const apply = async () => {
    if (!plan) return;
    setApplying(true);
    setError(null);
    try {
      setReport(await inventoryApi.apply(plan.digest, scope));
      onApplied();
    } catch (failure) {
      const next = (failure as Changed).response?.data?.preview;
      if (getApiErrorCode(failure as Parameters<typeof getApiErrorCode>[0]) === 'inventory_changed' && next) {
        setPlan(next);
        setError(t(`${K}apply.changed`));
      } else setError(getApiErrorMessage(failure, t, t(`${K}apply.failed`)));
    } finally {
      setApplying(false);
    }
  };

  return (
    <KanapDialog
      open
      title={t(`${K}apply.${!report ? 'title' : differences ? 'updatedTitle' : 'reportTitle'}`)}
      onClose={onClose}
      closeDisabled={applying}
      disableEscapeKeyDown={applying}
      onSave={report ? onClose : apply}
      saveLabel={report ? t('common:buttons.close') : t(`${K}actions.${differences ? 'update' : 'applyNow'}`)}
      saveDisabled={!report && !plan}
      saveLoading={applying}
      showCancel={!report}
      notice={error ? <Alert severity={plan ? 'warning' : 'error'}>{error}</Alert> : undefined}
      sx={{ maxWidth: 620 }}
    >
      {report || plan ? <ApplicationSummary plan={(report ?? plan)!} ahead={!report} /> : !error && (
        <Typography role="status" sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>{t(`${K}apply.calculating`)}</Typography>
      )}
    </KanapDialog>
  );
}
