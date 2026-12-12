import React from 'react';
import { Alert, Box, Checkbox, FormControlLabel, MenuItem, Select, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { KanapDialog, PropertyRow } from '../../../components/design';
import { fetchLookupByIds } from '../../../hooks/useLookupPicker';
import { drawerMenuItemSx, drawerSelectSx } from '../../../theme/formSx';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { environmentLabel } from '../../../utils/applicationEnvironments';
import { deploymentLabelFull, type DeploymentLabelPieces } from '../../../utils/deploymentLabel';
import { legTypeLabel } from '../../../utils/interfaceLegType';

type Company = { id: string; name: string };

/** One binding of the source as the copy for a company would take it (`POST /interfaces/:id/duplicate/preview`). */
export type DuplicatePreviewBinding = {
  binding_id: string;
  environment: string;
  leg_type: string;
  order_index: number;
  copied: boolean;
  reason: null | 'tie' | 'no_deployment';
  side: null | 'source' | 'target';
  source: DeploymentLabelPieces | null;
  target: DeploymentLabelPieces | null;
};

type InterfaceEnds = {
  source_application_id?: string | null;
  target_application_id?: string | null;
  source_application_name?: string | null;
  target_application_name?: string | null;
};

const byName = (a: Company, b: Company) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
const sectionTitleSx = { fontSize: 13, fontWeight: 500, mb: 0.5 } as const;
const listSx = { m: 0, pl: 2.5, fontSize: 13 } as const;

/**
 * The window that duplicates an interface: with its bindings or not, and for one company of its
 * source or target or not. With a company and the bindings, it lists the bindings the copy takes
 * with the deployment of that company they move onto, and those it leaves out, with the reason.
 */
export default function InterfaceDuplicateDialog({
  open,
  interfaceId,
  interfaceName,
  onClose,
  onDuplicated,
}: {
  open: boolean;
  interfaceId: string | null;
  interfaceName: string;
  onClose: () => void;
  onDuplicated: (copy: { id: string; name: string }) => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const [copyBindings, setCopyBindings] = React.useState(false);
  const [companyId, setCompanyId] = React.useState('');
  const [ends, setEnds] = React.useState<InterfaceEnds | null>(null);
  const [companies, setCompanies] = React.useState<Company[]>([]);
  const [preview, setPreview] = React.useState<DuplicatePreviewBinding[] | null>(null);
  const [duplicating, setDuplicating] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // A preview that failed, worded at the render (the effect does not follow the translation function).
  const [previewFailure, setPreviewFailure] = React.useState<unknown>(null);

  // Each opening starts afresh and reads the companies of the source and the target.
  React.useEffect(() => {
    if (!open || !interfaceId) return;
    setCopyBindings(false);
    setCompanyId('');
    setPreview(null);
    setError(null);
    setCompanies([]);
    let cancelled = false;
    void (async () => {
      try {
        const detail = (await api.get<InterfaceEnds>(`/interfaces/${interfaceId}`)).data;
        if (cancelled || !detail) return;
        setEnds(detail);
        const applicationIds = [detail.source_application_id, detail.target_application_id].filter((id): id is string => !!id);
        const rows = await Promise.all(applicationIds.map((id) => api.get<Array<{ company_id: string }>>(`/applications/${id}/companies`)));
        const ids = Array.from(new Set(rows.flatMap((row) => (Array.isArray(row.data) ? row.data : []).map((link) => link.company_id)))).sort();
        const named = await fetchLookupByIds<Company>('/companies/lookup', ids);
        if (!cancelled) setCompanies(named.map((company) => ({ id: company.id, name: company.name })).sort(byName));
      } catch {
        // Without the companies, the copy is offered whole.
      }
    })();
    return () => { cancelled = true; };
  }, [interfaceId, open]);

  // The preview of the copy for the company chosen, when the bindings go with it.
  React.useEffect(() => {
    setPreview(null);
    setPreviewFailure(null);
    if (!open || !interfaceId || !companyId || !copyBindings) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await api.post<{ bindings: DuplicatePreviewBinding[] }>(`/interfaces/${interfaceId}/duplicate/preview`, { company_id: companyId });
        if (!cancelled) setPreview(res.data?.bindings ?? []);
      } catch (previewError) {
        if (!cancelled) setPreviewFailure(previewError);
      }
    })();
    return () => { cancelled = true; };
  }, [companyId, copyBindings, interfaceId, open]);

  const confirm = async () => {
    if (!interfaceId) return;
    setDuplicating(true);
    setError(null);
    try {
      const response = await api.post<{ id: string; name: string }>(
        `/interfaces/${interfaceId}/duplicate`,
        companyId ? { copyBindings, company_id: companyId } : { copyBindings },
      );
      onDuplicated(response.data);
    } catch (duplicateError) {
      console.error('Duplicate error:', duplicateError);
      setError(getApiErrorMessage(duplicateError, t, t('messages.duplicateInterfaceFailed')));
    } finally {
      setDuplicating(false);
    }
  };

  const sideName = (side: 'source' | 'target' | null) => (side === 'target'
    ? ends?.target_application_name || t('it:workspace.interface.flow.target')
    : ends?.source_application_name || t('it:workspace.interface.flow.source'));
  const stepText = (binding: DuplicatePreviewBinding) => `${environmentLabel(t, binding.environment)} · ${legTypeLabel(t, binding.leg_type)}`;
  const deploymentText = (deployment: DeploymentLabelPieces | null) => (deployment ? deploymentLabelFull(t, deployment) : '—');
  const copied = (preview ?? []).filter((binding) => binding.copied);
  const leftOut = (preview ?? []).filter((binding) => !binding.copied);

  return (
    <KanapDialog
      open={open}
      title={t('it:pages.interfaces.duplicateDialogTitle')}
      onClose={() => { if (!duplicating) onClose(); }}
      onSave={() => { void confirm(); }}
      saveLabel={duplicating ? t('it:pages.interfaces.duplicating') : t('it:pages.interfaces.duplicate')}
      saveLoading={duplicating}
    >
      {(error || previewFailure != null) && (
        <Alert severity="error" sx={{ mb: 2 }}>{error ?? getApiErrorMessage(previewFailure, t, t('messages.duplicateInterfaceFailed'))}</Alert>
      )}
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {t('it:pages.interfaces.duplicateDescription', { name: interfaceName })}
      </Typography>
      {companies.length > 0 && (
        <PropertyRow label={t('it:pages.interfaces.duplicateCompany')} sx={{ mb: 1 }}>
          <Select
            value={companyId}
            onChange={(event) => setCompanyId(String(event.target.value))}
            variant="standard"
            displayEmpty
            disabled={duplicating}
            inputProps={{ 'aria-label': t('it:pages.interfaces.duplicateCompany') }}
            sx={drawerSelectSx}
          >
            <MenuItem value="" sx={drawerMenuItemSx}>{t('it:pages.interfaces.duplicateCompanyNone')}</MenuItem>
            {companies.map((company) => (
              <MenuItem key={company.id} value={company.id} sx={drawerMenuItemSx}>{company.name}</MenuItem>
            ))}
          </Select>
        </PropertyRow>
      )}
      <FormControlLabel
        control={
          <Checkbox
            checked={copyBindings}
            onChange={(e) => setCopyBindings(e.target.checked)}
            disabled={duplicating}
          />
        }
        label={t('it:pages.interfaces.copyEnvBindings')}
      />
      <Typography variant="caption" color="text.secondary" display="block" sx={{ ml: 4 }}>
        {t('it:pages.interfaces.copyEnvBindingsDescription')}
      </Typography>
      {preview && preview.length > 0 && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, mt: 2 }}>
          {copied.length > 0 && (
            <Box>
              <Typography sx={sectionTitleSx}>{t('it:pages.interfaces.duplicateCopied', { count: copied.length })}</Typography>
              <Box component="ul" sx={listSx}>
                {copied.map((binding) => (
                  <li key={binding.binding_id}>
                    {stepText(binding)}
                    <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{` · ${deploymentText(binding.source)} → ${deploymentText(binding.target)}`}</Box>
                  </li>
                ))}
              </Box>
            </Box>
          )}
          {leftOut.length > 0 && (
            <Box>
              <Typography sx={sectionTitleSx}>{t('it:pages.interfaces.duplicateLeftOut', { count: leftOut.length })}</Typography>
              <Box component="ul" sx={listSx}>
                {leftOut.map((binding) => (
                  <li key={binding.binding_id}>
                    {stepText(binding)}
                    <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>
                      {` · ${t(`it:pages.interfaces.duplicateReason.${binding.reason === 'tie' ? 'tie' : 'noDeployment'}`, { side: sideName(binding.side) })}`}
                    </Box>
                  </li>
                ))}
              </Box>
            </Box>
          )}
        </Box>
      )}
    </KanapDialog>
  );
}
