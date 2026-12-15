import React from 'react';
import { Alert, Box, Checkbox, FormControlLabel, MenuItem, Select, Typography } from '@mui/material';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { KanapDialog, PropertyRow } from '../../../components/design';
import { useInterfaceTargetModel } from '../../../config/useInterfaceTargetModel';
import { fetchLookupByIds } from '../../../hooks/useLookupPicker';
import useItOpsEnumOptions from '../../../hooks/useItOpsEnumOptions';
import { drawerMenuItemSx, drawerSelectSx } from '../../../theme/formSx';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { environmentLabel } from '../../../utils/applicationEnvironments';
import { deploymentLabelFull, type DeploymentLabelPieces } from '../../../utils/deploymentLabel';
import { legTypeLabel } from '../../../utils/interfaceLegType';
import CopyPlanSummary from './interface-instances/CopyPlanSummary';
import { applicationNames, readCopyPlan, type CopyPlan } from './interface-instances/copyPlan';
import { instanceLabel, restrictionText } from './interface-instances/labels';
import type { InterfaceInstanceRow } from './interface-instances/types';

type Company = { id: string; name: string };

/** One binding of the source as the copy for a company would take it (`POST /interfaces/:id/duplicate/preview`). */
export type DuplicatePreviewBinding = CopyPlan['bindings'][number];

type InterfaceEnds = {
  source_application_id?: string | null;
  target_application_id?: string | null;
  source_application_name?: string | null;
  target_application_name?: string | null;
  /** With the interface model open: its instances and its companies. */
  instances?: InterfaceInstanceRow[];
  effective_companies?: Company[];
};

const byName = (a: Company, b: Company) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
const sectionTitleSx = { fontSize: 13, fontWeight: 500, mb: 0.5 } as const;
const listSx = { m: 0, pl: 2.5, fontSize: 13 } as const;
const SELECTION_REFUSED = 'INTERFACE_INSTANCE_SELECTION_INVALID';
const codeOf = (error: unknown) => (error as { response?: { data?: { code?: string } } } | null)?.response?.data?.code;

/** The instances a copy for a company starts from: each with its lifecycle and its restriction, all ticked at first. */
function InstanceChoice({ instances, companies, selected, onChange, disabled }: {
  instances: InterfaceInstanceRow[]; companies: Company[]; selected: string[]; onChange: (next: string[]) => void; disabled: boolean;
}) {
  const { t } = useTranslation(['it', 'common']);
  const { labelFor } = useItOpsEnumOptions();
  const detail = (row: InterfaceInstanceRow) => [labelFor('lifecycleStatus', row.lifecycle) || row.lifecycle, restrictionText(t, row, companies)].filter(Boolean).join(' · ');
  return (
    <Box sx={{ mt: 2 }}>
      <Typography sx={sectionTitleSx}>{t('it:pages.interfaces.duplicateInstances')}</Typography>
      {instances.map((row) => (
        <FormControlLabel
          key={row.id}
          sx={{ display: 'flex', alignItems: 'flex-start', ml: 0 }}
          control={(
            <Checkbox size="small" sx={{ p: 0.5 }} checked={selected.includes(row.id)} disabled={disabled}
              onChange={(event) => onChange(event.target.checked ? [...selected, row.id] : selected.filter((id) => id !== row.id))} />
          )}
          label={(
            <Box sx={{ pt: 0.5 }}>
              <Typography sx={{ fontSize: 13 }}>{instanceLabel(t, row, instances)}</Typography>
              <Typography sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{detail(row)}</Typography>
            </Box>
          )}
        />
      ))}
    </Box>
  );
}

/** A refused copy or preview in the screen's words; a selection refused means the instances changed meanwhile. */
const failureText = (t: TFunction, error: unknown) => (codeOf(error) === SELECTION_REFUSED
  ? t('it:pages.interfaces.duplicateInstancesChanged')
  : getApiErrorMessage(error, t, t('messages.duplicateInterfaceFailed')));

/**
 * The window that duplicates an interface: with its bindings or not, and for one company of its
 * source or target or not. With a company and the bindings, it lists the bindings the copy takes
 * with the deployment of that company they move onto, and those it leaves out, with the reason.
 * With the interface model open, a copy for a company also chooses the instances it starts from,
 * and its preview goes instance by instance.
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
  const model = useInterfaceTargetModel();
  const [copyBindings, setCopyBindings] = React.useState(false);
  const [companyId, setCompanyId] = React.useState('');
  const [ends, setEnds] = React.useState<InterfaceEnds | null>(null);
  const [companies, setCompanies] = React.useState<Company[]>([]);
  const [plan, setPlan] = React.useState<CopyPlan | null>(null);
  const [instances, setInstances] = React.useState<InterfaceInstanceRow[]>([]);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [duplicating, setDuplicating] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // A preview that failed, worded at the render (the effect does not follow the translation function).
  const [previewFailure, setPreviewFailure] = React.useState<unknown>(null);

  // Each opening starts afresh.
  React.useEffect(() => {
    if (!open || !interfaceId) return;
    setCopyBindings(false);
    setCompanyId('');
    setPlan(null);
    setError(null);
    setCompanies([]);
    setInstances([]);
    setSelected([]);
  }, [interfaceId, open]);

  // It reads the companies of the source and the target, again when the model opens meanwhile (the choices made stay).
  React.useEffect(() => {
    if (!open || !interfaceId) return;
    let cancelled = false;
    void (async () => {
      try {
        const url = `/interfaces/${interfaceId}`;
        const detail = (await (model ? api.get<InterfaceEnds>(url, { params: { include: 'instances' } }) : api.get<InterfaceEnds>(url))).data;
        if (cancelled || !detail) return;
        setEnds(detail);
        if (model) {
          setInstances(detail.instances ?? []);
          setSelected((detail.instances ?? []).map((row) => row.id));
        }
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
  }, [interfaceId, open, model]);

  // The instances a copy of the bindings for a company starts from (model open, the interface having some). All of
  // them ticked is the copy of before, which takes the bindings without an instance too: the field is not sent.
  const choosing = model && copyBindings && !!companyId && instances.length > 0;
  const selection = choosing && instances.some((row) => !selected.includes(row.id)) ? selected : null;
  const selectionKey = selection?.join(',') ?? null;
  // With the model open, nothing is copied before its preview is read.
  const waiting = model && copyBindings && !!companyId && (!plan || previewFailure != null);

  // The preview of the copy for the company chosen, when the bindings go with it.
  React.useEffect(() => {
    setPlan(null);
    setPreviewFailure(null);
    if (!open || !interfaceId || !companyId || !copyBindings || selectionKey === '') return;
    let cancelled = false;
    void (async () => {
      try {
        const next = model
          ? await readCopyPlan(interfaceId, companyId, selectionKey ? selectionKey.split(',') : undefined)
          : (await api.post<CopyPlan>(`/interfaces/${interfaceId}/duplicate/preview`, { company_id: companyId })).data;
        if (!cancelled) setPlan(next ?? null);
      } catch (previewError) {
        if (!cancelled) setPreviewFailure(previewError);
      }
    })();
    return () => { cancelled = true; };
  }, [companyId, copyBindings, interfaceId, open, model, selectionKey]);

  const confirm = async () => {
    if (!interfaceId) return;
    setDuplicating(true);
    setError(null);
    try {
      const response = await api.post<{ id: string; name: string }>(
        `/interfaces/${interfaceId}/duplicate`,
        companyId ? { copyBindings, company_id: companyId, ...(selection ? { interface_instance_ids: selection } : {}) } : { copyBindings },
      );
      onDuplicated(response.data);
    } catch (duplicateError) {
      console.error('Duplicate error:', duplicateError);
      setError(failureText(t, duplicateError));
    } finally {
      setDuplicating(false);
    }
  };

  const sideName = (side: 'source' | 'target' | null) => (side === 'target'
    ? ends?.target_application_name || t('it:workspace.interface.flow.target')
    : ends?.source_application_name || t('it:workspace.interface.flow.source'));
  const preview = plan?.bindings ?? null;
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
      saveLabel={t('it:pages.interfaces.duplicate')}
      saveLoading={duplicating}
      saveDisabled={waiting}
    >
      {(error || previewFailure != null) && (
        <Alert severity="error" sx={{ mb: 2 }}>{error ?? failureText(t, previewFailure)}</Alert>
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
      {choosing && (
        <InstanceChoice instances={instances} companies={ends?.effective_companies ?? []} selected={selected} onChange={setSelected} disabled={duplicating} />
      )}
      {model && plan && plan.bindings.length > 0 && (
        <Box sx={{ mt: 2 }}>
          <CopyPlanSummary
            plan={plan}
            groupTitle={(id, environment) => {
              const row = instances.find((instance) => instance.id === id);
              const named = plan.interface_instances.find((instance) => instance.id === id);
              return row ? instanceLabel(t, row, instances) : [environmentLabel(t, environment), named?.name].filter(Boolean).join(' · ');
            }}
            appName={applicationNames(ends ?? {})}
            sideName={sideName}
          />
        </Box>
      )}
      {!model && preview && preview.length > 0 && (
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
