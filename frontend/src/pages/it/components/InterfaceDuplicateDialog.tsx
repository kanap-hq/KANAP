import React from 'react';
import { Alert, Box, Checkbox, FormControlLabel, MenuItem, Select, Typography } from '@mui/material';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { KanapDialog, PropertyRow } from '../../../components/design';
import useItOpsEnumOptions from '../../../hooks/useItOpsEnumOptions';
import { drawerMenuItemSx, drawerSelectSx } from '../../../theme/formSx';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { environmentLabel } from '../../../utils/applicationEnvironments';
import CopyPlanSummary from './interface-instances/CopyPlanSummary';
import { applicationNames, readCopyPlan, type CopyPlan } from './interface-instances/copyPlan';
import { instanceLabel, restrictionText } from './interface-instances/labels';
import type { InterfaceInstanceRow } from './interface-instances/types';
import { companyLabels } from './servedCompanies';

type Company = { id: string; name: string };

type CopyOptions = { fingerprint: string; companies: Company[] };

type InterfaceEnds = {
  source_application_id?: string | null;
  target_application_id?: string | null;
  source_application_name?: string | null;
  target_application_name?: string | null;
  instances?: InterfaceInstanceRow[];
  effective_companies?: Company[];
  group_company_ids?: string[];
};

const byName = (a: Company, b: Company) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
/** Beyond, the names of the companies would not fit in the field. */
const NAMED_COMPANIES = 3;
const sectionTitleSx = { fontSize: 13, fontWeight: 500, mb: 0.5 } as const;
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
  : codeOf(error) === 'edit_conflict' ? t('it:pages.interfaces.copyUnavailable')
  : codeOf(error) === 'INTERFACE_CHANGE_PREVIEW_CHANGED' ? t('it:components.interfaceChanges.changed')
  : getApiErrorMessage(error, t, t('messages.duplicateInterfaceFailed')));

/**
 * The window that duplicates an interface: with its bindings or not, and for one company of its
 * source or target or not. With a company and the bindings, it lists the bindings the copy takes
 * with the deployment of that company they move onto, and those it leaves out, with the reason.
 * A copy for a company also chooses the instances it starts from,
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
  const [copyBindings, setCopyBindings] = React.useState(false);
  const [companyId, setCompanyId] = React.useState('');
  const [ends, setEnds] = React.useState<InterfaceEnds | null>(null);
  const [options, setOptions] = React.useState<CopyOptions | null>(null);
  const companies = options?.companies ?? [];
  const [revision, setRevision] = React.useState(0);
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
    setRevision(0);
    setCompanyId('');
    setPlan(null);
    setError(null);
    setOptions(null);
    setEnds(null);
    setInstances([]);
    setSelected([]);
  }, [interfaceId, open]);

  React.useEffect(() => {
    if (!open || !interfaceId) return;
    let cancelled = false;
    void (async () => {
      try {
        const url = `/interfaces/${interfaceId}`;
        const choices = (await api.get<CopyOptions>(`${url}/duplicate/options`)).data;
        if (cancelled) return;
        const detail: InterfaceEnds = choices.companies.length
          ? (await api.get<InterfaceEnds>(url, { params: { include: 'instances' } })).data : {};
        if (cancelled) return;
        if (revision) setCompanyId(previous => choices.companies.some(c => c.id === previous) ? previous : '');
        setEnds(detail);
        setInstances(detail.instances ?? []);
        setSelected(previous => (detail.instances ?? []).map(row => row.id).filter(id => !revision || previous.includes(id)));
        setOptions({ ...choices, companies: [...choices.companies].sort(byName) });
      } catch (failure) {
        if (!cancelled) setError(failureText(t, failure));
      }
    })();
    return () => { cancelled = true; };
  }, [interfaceId, open, revision]);

  // Omit the selection when every instance is included.
  const choosing = copyBindings && !!companyId && instances.length > 0;
  const selection = choosing && instances.some((row) => !selected.includes(row.id)) ? selected : null;
  const selectionKey = selection?.join(',') ?? null;
  const waiting = !options || (copyBindings && !!companyId && (!plan || previewFailure != null));

  // The preview of the copy for the company chosen, when the bindings go with it.
  React.useEffect(() => {
    setPlan(null);
    setPreviewFailure(null);
    if (!open || !interfaceId || !companyId || !copyBindings || selectionKey === '') return;
    let cancelled = false;
    void (async () => {
      try {
        const next = await readCopyPlan(interfaceId, companyId, selectionKey ? selectionKey.split(',') : undefined);
        if (!cancelled) setPlan(next ?? null);
      } catch (previewError) {
        if (!cancelled) setPreviewFailure(previewError);
      }
    })();
    return () => { cancelled = true; };
  }, [companyId, copyBindings, interfaceId, open, revision, selectionKey]);

  const confirm = async () => {
    if (!interfaceId || waiting) return;
    setDuplicating(true);
    setError(null);
    try {
      const response = await api.post<{ id: string; name: string }>(
        `/interfaces/${interfaceId}/duplicate`,
        { copyBindings, fingerprint: plan?.fingerprint ?? options?.fingerprint,
          ...(companyId ? { company_id: companyId } : {}), ...(selection ? { interface_instance_ids: selection } : {}) },
      );
      onDuplicated(response.data);
    } catch (duplicateError) {
      if (codeOf(duplicateError) === 'INTERFACE_CHANGE_PREVIEW_CHANGED') {
        setOptions(null);
        setRevision(n => n + 1);
      }
      setError(failureText(t, duplicateError));
    } finally {
      setDuplicating(false);
    }
  };

  // The companies of the original, by name while they are few.
  const kept = companyLabels(t, ends?.effective_companies ?? [], ends?.group_company_ids);
  const same = kept.length > 0 && kept.length <= NAMED_COMPANIES
    ? t('it:pages.interfaces.duplicateCompaniesNamed', { names: kept.join(', ') }) : t('it:pages.interfaces.duplicateCompanyNone');
  const company = companies.find((one) => one.id === companyId);

  const sideName = (side: 'source' | 'target' | null) => (side === 'target'
    ? ends?.target_application_name || t('it:workspace.interface.flow.target')
    : ends?.source_application_name || t('it:workspace.interface.flow.source'));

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
            <MenuItem value="" sx={drawerMenuItemSx}>{same}</MenuItem>
            {companies.map((company) => (
              <MenuItem key={company.id} value={company.id} sx={drawerMenuItemSx}>{t('it:pages.interfaces.duplicateCompanyOnly', { name: company.name })}</MenuItem>
            ))}
          </Select>
        </PropertyRow>
      )}
      {options && (
        <>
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
            {company ? t('it:pages.interfaces.completeCopyCompany', { name: company.name }) : t('it:pages.interfaces.completeCopy')}
          </Typography>
        </>
      )}
      {choosing && (
        <InstanceChoice instances={instances} companies={ends?.effective_companies ?? []} selected={selected} onChange={setSelected} disabled={duplicating} />
      )}
      {plan && plan.bindings.length > 0 && (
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
    </KanapDialog>
  );
}
