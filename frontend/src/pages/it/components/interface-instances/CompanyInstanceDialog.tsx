import React from 'react';
import { Box, MenuItem, Select, TextField, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { InterfaceInstanceCommand } from '../../../../api/endpoints/interfaceChanges';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import CopyPlanSummary from './CopyPlanSummary';
import { applicationNames, readCopyPlan } from './copyPlan';
import { instanceLabel } from './labels';
import type { InterfaceInstanceRow, InterfaceInstancesRead } from './types';
import { drawerMenuItemSx } from '../../../../theme/formSx';

type CreateInstance = Extract<InterfaceInstanceCommand, { operation: 'create_instance' }>;
const noteSx = { fontSize: 13, color: 'kanap.text.secondary' } as const;
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

export type CompanyInstanceDialogProps = {
  data: InterfaceInstancesRead;
  /** The instance the new one starts from. */
  instance: InterfaceInstanceRow;
  /** False while the change's own preview is shown: the window keeps its choices under it. */
  open: boolean;
  title: string;
  onContinue: (command: CreateInstance) => void;
  onClose: () => void;
};

/**
 * A new instance of the interface for one of its companies, built from an existing one: same
 * environment, restricted to that company, with the bindings the copy for that company takes from the
 * instance (`POST /interfaces/:id/duplicate/preview` limited to it, read afresh for each company). What
 * the copy leaves out is said with its reason; with nothing to take, no instance is offered. A company
 * the instance is already restricted to is not offered; another instance of its environment already
 * restricted to the one chosen is named. The new bindings are private, as a copy's: a shared
 * configuration they start from is said to stay with the others. The command then goes through the
 * change's own preview.
 */
export default function CompanyInstanceDialog({ data, instance, open, title, onContinue, onClose }: CompanyInstanceDialogProps) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.instances';
  const [companyId, setCompanyId] = React.useState('');
  const [name, setName] = React.useState('');
  const companies = (data.effective_companies ?? []).filter((company) => !instance.restriction.includes(company.id)).sort(byName);
  const twins = data.instances.filter((row) => row.id !== instance.id && row.environment === instance.environment && row.restriction.includes(companyId));
  const plan = useQuery({
    queryKey: ['interface-copy-plan', data.id, instance.id, companyId],
    queryFn: ({ signal }) => readCopyPlan(data.id, companyId, [instance.id], signal),
    enabled: !!companyId,
    staleTime: 0,
    gcTime: 0,
  });
  const copied = (plan.data?.bindings ?? []).filter((entry) => entry.copied && entry.source && entry.target);
  const sameName = !!name.trim() && data.instances.some((row) => row.environment === instance.environment
    && row.name?.trim().toLowerCase() === name.trim().toLowerCase());
  const sideName = (side: 'source' | 'target' | null) => (side === 'target'
    ? data.target_application_name || t('workspace.interface.flow.target')
    : data.source_application_name || t('workspace.interface.flow.source'));
  const shared = [...new Set(copied.flatMap((entry) => instance.usages.filter((usage) => usage.id === entry.binding_id && usage.shared_config_id))
    .map((usage) => t(`${base}.sharedConfiguration`, { name: usage.shared_leg_name })))];
  const ready = !!plan.data && !plan.isFetching && copied.length > 0 && !!name.trim();

  const proceed = () => {
    // The tool of the binding it starts from goes with it, as a copy keeps it.
    const tool = (bindingId: string) => instance.usages.find((usage) => usage.id === bindingId)?.integration_tool_application_id;
    onContinue({
      operation: 'create_instance', interface_id: data.id, environment: instance.environment, name: name.trim(), company_ids: [companyId],
      bindings: copied.map((entry) => ({
        interface_leg_id: entry.interface_leg_id, source_instance_id: entry.source!.id, target_instance_id: entry.target!.id,
        ...(tool(entry.binding_id) ? { integration_tool_application_id: tool(entry.binding_id) } : {}),
      })),
    });
  };

  return (
    <KanapDialog open={open} title={title} onClose={onClose} onSave={proceed} saveLabel={t('common:buttons.continue')} saveDisabled={!ready}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <PropertyRow label={t(`${base}.forCompany.company`)} required>
          <Select variant="standard" fullWidth displayEmpty value={companyId} SelectDisplayProps={{ 'aria-label': t(`${base}.forCompany.company`) }}
            renderValue={(id) => companies.find((company) => company.id === id)?.name
              || <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{t(`${base}.choose`)}</Box>}
            onChange={(event) => setCompanyId(String(event.target.value))}>
            {companies.map((company) => <MenuItem sx={drawerMenuItemSx} key={company.id} value={company.id}>{company.name}</MenuItem>)}
          </Select>
        </PropertyRow>
        <PropertyRow label={t('common.name')} required helperText={sameName ? t(`${base}.sameName`) : undefined}>
          <TextField variant="standard" fullWidth value={name} onChange={(event) => setName(event.target.value)}
            placeholder={t(`${base}.namePlaceholder`)} />
        </PropertyRow>
        {twins.length > 0 && (
          <Typography sx={noteSx}>
            {t(`${base}.forCompany.twin`, { count: twins.length, names: twins.map((row) => instanceLabel(t, row, data.instances)).join(', ') })}
          </Typography>
        )}
        {plan.isFetching && <Typography role="status" sx={noteSx}>{t('common:status.loading')}</Typography>}
        {plan.isError && !plan.isFetching && (
          <Typography role="alert" sx={{ ...noteSx, color: 'kanap.danger' }}>
            {(plan.error as { response?: { data?: { code?: string } } })?.response?.data?.code === 'INTERFACE_INSTANCE_SELECTION_INVALID'
              ? t('pages.interfaces.duplicateInstancesChanged') : getApiErrorMessage(plan.error, t, t('components.interfaceChanges.failed'))}
          </Typography>
        )}
        {plan.data && !plan.isFetching && (
          <CopyPlanSummary plan={plan.data} appName={applicationNames(data)} sideName={sideName} />
        )}
        {plan.data && !plan.isFetching && shared.length > 0 && (
          <Typography sx={noteSx}>{t(`${base}.forCompany.private`, { count: shared.length, names: shared.join(', ') })}</Typography>
        )}
      </Box>
    </KanapDialog>
  );
}
