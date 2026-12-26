import React from 'react';
import { Alert, Box, Link, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { NetboxPreviewResult, NetboxSubLocationsView } from '../../../api/endpoints/netbox';
import { KanapDialog } from '../../../components/design';
import { K } from '../inventory/inventoryText';
import { DECISION_NOTICE_CODES, useNoticeText } from './netboxText';

const N = 'pages.netbox.';
const WARNINGS_SHOWN = 20;

function Heading({ children }: { children: React.ReactNode }) {
  return <Typography component="h3" sx={{ mb: 0.5, fontSize: 12, fontWeight: 500, color: 'kanap.text.tertiary' }}>{children}</Typography>;
}

/** The sub-locations a run touches, once each: a rename changes one shared row, not every asset in it. */
function SubLocations({ view }: { view: NetboxSubLocationsView }) {
  const { t } = useTranslation('it');
  if (!view.available) return <Alert severity="info">{t(`${N}previewNotices.locations_unavailable`)}</Alert>;
  if (view.changes.length === 0) return null;
  return (
    <div>
      <Heading>{t(`${N}preview.sections.subLocations`, { n: view.changes.length })}</Heading>
      {view.changes.map((change) => (
        <Box key={`${change.action}:${change.external_id}`} sx={{ py: 0.5, fontSize: 13 }}>
          <Link href={change.external_url} target="_blank" rel="noopener noreferrer" underline="hover" color="inherit">
            {change.action === 'rename' && change.previous_name ? `${change.previous_name} → ${change.name}` : change.name}
          </Link>
          <Box sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>
            <span>{t(`${N}preview.subLocations.${change.action}`)}</span>
            {' · '}
            <span>{change.location_name}</span>
            {change.asset_count > 0 && <>{' · '}<span>{t(`${N}preview.subLocations.assets`, { count: change.asset_count })}</span></>}
          </Box>
        </Box>
      ))}
    </div>
  );
}

/** What Apply will write, exactly: what the plan lists, and nothing else. */
export default function NetboxApplyDialog({ preview, retried, updating, applying, error, blocked, onApply, onClose }: {
  preview: NetboxPreviewResult;
  /** The objects of the plan the last run could not save. */
  retried: number;
  updating: boolean;
  applying: boolean;
  error: string | null;
  /** The plan on screen may not be what Apply would do. */
  blocked: boolean;
  onApply: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const notice = useNoticeText();
  const writes = preview.rows.filter(({ action }) => action === 'create' || action === 'update').length;
  const remaining = preview.batch?.remaining ?? 0;
  const warnings = Array.from(new Set(
    [...(preview.notices ?? []), ...preview.rows.flatMap((row) => row.warnings)]
      .filter(({ code }) => !DECISION_NOTICE_CODES.includes(code))
      .map((warning) => notice(warning, { preview: true }))
      .filter(Boolean),
  ));
  const beyond = warnings.length - WARNINGS_SHOWN;
  return (
    <KanapDialog
      open
      title={t(`${K}apply.title`)}
      onClose={onClose}
      closeDisabled={applying}
      disableEscapeKeyDown={applying}
      onSave={onApply}
      saveLabel={t(remaining > 0 ? `${N}preview.applyBatch` : `${N}preview.apply`)}
      saveLoading={applying}
      saveDisabled={updating || blocked}
      notice={error ? <Alert severity="error">{error}</Alert> : undefined}
      sx={{ maxWidth: 620 }}
    >
      <Stack spacing={2} sx={{ fontSize: 13 }}>
        <div>
          <div>{writes === 0 ? t(`${N}preview.scopeNone`) : t(`${N}preview.scope`, { count: writes })}</div>
          {retried > 0 && <div>{t(`${N}review.retried`, { count: retried })}</div>}
          <Box sx={{ mt: 0.5, color: 'kanap.text.secondary' }}>
            {t(`${N}preview.summary`, { created: preview.counts.create, updated: preview.counts.update, unchanged: preview.counts.unchanged })}
          </Box>
          {updating && <Box role="status" sx={{ color: 'kanap.text.tertiary' }}>{t(`${N}preview.updating`)}</Box>}
        </div>
        {remaining > 0 && <Alert severity="info">{t(`${N}preview.batch`, { count: remaining })}</Alert>}
        {preview.sub_locations && <SubLocations view={preview.sub_locations} />}
        {warnings.length > 0 && (
          <div>
            <Heading>{t(`${N}preview.sections.warnings`)}</Heading>
            {warnings.slice(0, WARNINGS_SHOWN).map((warning) => <Box key={warning} sx={{ py: 0.25, color: 'kanap.text.secondary' }}>{warning}</Box>)}
            {beyond > 0 && <Box sx={{ py: 0.25, color: 'kanap.text.tertiary' }}>{t(`${K}apply.andMore`, { count: beyond })}</Box>}
          </div>
        )}
      </Stack>
    </KanapDialog>
  );
}
