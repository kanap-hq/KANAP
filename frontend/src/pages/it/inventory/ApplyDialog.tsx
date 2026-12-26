import React from 'react';
import { Alert, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { inventoryApi, type InventoryApplied, type InventoryPreview } from '../../../api/endpoints/inventory';
import { KanapDialog } from '../../../components/design';
import { getApiErrorCode, getApiErrorMessage } from '../../../utils/apiErrorMessage';
import ApplicationSummary, { writesOf } from './ApplicationSummary';
import { K } from './inventoryText';

/** `server`: the one whose record was refused, for a refusal of a record. */
type Refused = { response?: { data?: { preview?: InventoryPreview; server?: string } } };

/** What Apply will change, then what it changed. Nothing is written on a plan the person has not read. */
export default function ApplyDialog({ onApplied, onClose }: { onApplied: () => void; onClose: () => void }) {
  const { t } = useTranslation(['it', 'errors', 'common']);
  const [plan, setPlan] = React.useState<InventoryPreview | null>(null);
  const [report, setReport] = React.useState<InventoryApplied | null>(null);
  const [applying, setApplying] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const words = React.useRef(t);
  words.current = t;
  React.useEffect(() => {
    let alive = true;
    inventoryApi.preview().then(
      (preview) => { if (alive) setPlan(preview); },
      (failure) => { if (alive) setError(getApiErrorMessage(failure, words.current, words.current(`${K}apply.previewFailed`))); },
    );
    return () => { alive = false; };
  }, []);

  const apply = async () => {
    if (!plan) return;
    setApplying(true);
    setError(null);
    try {
      setReport(await inventoryApi.apply(plan.digest));
      onApplied();
    } catch (failure) {
      const { preview: next, server } = (failure as Refused).response?.data ?? {};
      if (getApiErrorCode(failure as Parameters<typeof getApiErrorCode>[0]) === 'inventory_changed' && next) {
        setPlan(next);
        setError(t(`${K}apply.changed`));
      } else {
        const message = getApiErrorMessage(failure, t, t(`${K}apply.failed`));
        setError(server ? t(`${K}apply.refused`, { server, message }) : message);
      }
    } finally {
      setApplying(false);
    }
  };

  return (
    <KanapDialog
      open
      title={t(report ? `${K}apply.reportTitle` : `${K}apply.title`)}
      onClose={onClose}
      closeDisabled={applying}
      disableEscapeKeyDown={applying}
      onSave={report ? onClose : apply}
      saveLabel={report ? t('common:buttons.close') : t(`${K}actions.applyNow`)}
      saveDisabled={!report && (!plan || writesOf(plan) === 0)}
      saveLoading={applying}
      showCancel={!report}
      notice={error ? <Alert severity={plan ? 'warning' : 'error'}>{error}</Alert> : undefined}
      sx={{ maxWidth: 620 }}
    >
      {report || plan ? <ApplicationSummary plan={(report ?? plan)!} /> : !error && (
        <Typography role="status" sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>{t(`${K}apply.calculating`)}</Typography>
      )}
    </KanapDialog>
  );
}
