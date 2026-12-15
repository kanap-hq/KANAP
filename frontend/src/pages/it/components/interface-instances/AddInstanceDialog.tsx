import React from 'react';
import { Box, MenuItem, Select, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { InterfaceInstanceCommand } from '../../../../api/endpoints/interfaceChanges';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import InterfacePath from '../../../../components/interface-changes/InterfacePath';
import MultiChoiceField from '../../../../components/fields/MultiChoiceField';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { APPLICATION_ENVIRONMENTS, environmentLabel } from '../../../../utils/applicationEnvironments';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../../utils/catalogOffered';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import DeploymentPairFields, { useLegChoices } from './DeploymentPairFields';
import type { InterfaceLegRow } from './InterfaceInstancesMatrix';
import { pathOf } from './labels';
import type { BindingEnds, InterfaceInstancesRead } from './types';

type Company = { id: string; name: string };
const NONE: BindingEnds = { source: null, target: null };

export type AddInstanceDialogProps = {
  data: InterfaceInstancesRead;
  /** The route's legs in order. */
  legs: InterfaceLegRow[];
  /** The environment the gesture comes from (a group of the matrix); none from the tab's button. */
  environment: string | null;
  roleLabel: (role: string) => string;
  saving: boolean;
  onSave: (command: Extract<InterfaceInstanceCommand, { operation: 'create_instance' }>, ends: BindingEnds) => void;
  onClose: () => void;
};

/**
 * A new instance and its first binding, written together: its environment (one that already has an
 * instance included, its name then asked to tell them apart), its name, its lifecycle (the interface's
 * proposed), a restriction to some of the interface's companies, then a leg and its two deployments.
 */
export default function AddInstanceDialog({ data, legs, environment: from, roleLabel, saving, onSave, onClose }: AddInstanceDialogProps) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.instances';
  const { byField } = useItOpsEnumOptions();
  const [environment, setEnvironment] = React.useState(from ?? '');
  const [name, setName] = React.useState('');
  const [lifecycle, setLifecycle] = React.useState(data.lifecycle);
  const [companies, setCompanies] = React.useState<Company[]>([]);
  const [legId, setLegId] = React.useState('');
  const [ends, setEnds] = React.useState<BindingEnds>(NONE);
  const leg = legs.find((row) => row.id === legId);
  const choices = useLegChoices(data.id, legId || null, environment, null);
  const peers = data.instances.filter((row) => row.environment === environment);
  const nameRequired = peers.length > 0;
  const sameName = !!name.trim() && peers.some((row) => row.name?.trim().toLowerCase() === name.trim().toLowerCase());
  const shown = (text: string) => text || <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{t(`${base}.choose`)}</Box>;
  const legText = (row: InterfaceLegRow) => `${legTypeLabel(t, row.leg_type)} · ${roleLabel(row.from_role)} → ${roleLabel(row.to_role)}`;
  const ready = !!environment && !!leg && !!ends.source && !!ends.target && (!nameRequired || !!name.trim());

  const save = () => onSave({
    operation: 'create_instance', interface_id: data.id, environment, ...(name.trim() ? { name: name.trim() } : {}),
    // Sent only when chosen: the server proposes the interface's lifecycle and no restriction.
    ...(lifecycle !== data.lifecycle ? { lifecycle } : {}),
    ...(companies.length ? { company_ids: companies.map((company) => company.id) } : {}),
    bindings: [{ interface_leg_id: legId, source_instance_id: ends.source!.id, target_instance_id: ends.target!.id }],
  }, ends);

  return (
    <KanapDialog open title={t(`${base}.add`)} onClose={() => { if (!saving) onClose(); }} disableEscapeKeyDown={saving} onSave={save}
      saveLabel={t('common:buttons.add')} saveDisabled={!ready} saveLoading={saving}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <PropertyRow label={t(`${base}.attachment`)} required>
          <Select variant="standard" fullWidth displayEmpty value={environment} SelectDisplayProps={{ 'aria-label': t(`${base}.attachment`) }}
            renderValue={(code) => shown(code ? environmentLabel(t, code) : '')}
            onChange={(event) => { setEnvironment(String(event.target.value)); setEnds(NONE); }}>
            {APPLICATION_ENVIRONMENTS.map((env) => <MenuItem key={env.value} value={env.value}>{t(env.labelKey)}</MenuItem>)}
          </Select>
        </PropertyRow>
        <PropertyRow label={t('common.name')} required={nameRequired} helperText={sameName ? t(`${base}.sameName`) : undefined}>
          <TextField variant="standard" fullWidth value={name} onChange={(event) => setName(event.target.value)}
            placeholder={t(`${base}.namePlaceholder`)} />
        </PropertyRow>
        <PropertyRow label={t('common.lifecycle')}>
          <Select variant="standard" fullWidth value={lifecycle} SelectDisplayProps={{ 'aria-label': t('common.lifecycle') }}
            onChange={(event) => setLifecycle(String(event.target.value))}>
            {offeredCatalogOptions(byField.lifecycleStatus, data.lifecycle).map((option) => (
              <MenuItem key={option.code} value={option.code}>{catalogOptionLabel(option, t)}</MenuItem>
            ))}
          </Select>
        </PropertyRow>
        <PropertyRow label={t('workspace.interface.fields.companies')}>
          <MultiChoiceField<Company>
            size="small" options={data.effective_companies ?? []} value={companies} onChange={setCompanies}
            getOptionLabel={(company) => company.name} getOptionKey={(company) => company.id}
            isOptionEqualToValue={(a, b) => a.id === b.id} allLabel={t(`${base}.allCompanies`)}
            ariaLabel={t('workspace.interface.fields.companies')}
          />
        </PropertyRow>
        <PropertyRow label={t('workspace.interface.flow.leg')} required>
          <Select variant="standard" fullWidth displayEmpty value={legId} SelectDisplayProps={{ 'aria-label': t('workspace.interface.flow.leg') }}
            renderValue={() => shown(leg ? legText(leg) : '')}
            onChange={(event) => { setLegId(String(event.target.value)); setEnds(NONE); }}>
            {legs.map((row) => <MenuItem key={row.id} value={row.id}>{legText(row)}</MenuItem>)}
          </Select>
        </PropertyRow>
        {leg && environment && (
          <>
            <DeploymentPairFields choices={choices} leg={leg} environment={environment} value={ends} onChange={setEnds} roleLabel={roleLabel} />
            <InterfacePath {...pathOf(legs, (id) => (id === leg.id ? ends : null), environment)} />
          </>
        )}
      </Box>
    </KanapDialog>
  );
}
