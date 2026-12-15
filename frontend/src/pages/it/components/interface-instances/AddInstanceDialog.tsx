import React from 'react';
import { Box, MenuItem, Select, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { InterfaceInstanceCommand } from '../../../../api/endpoints/interfaceChanges';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import InterfacePath from '../../../../components/interface-changes/InterfacePath';
import MultiChoiceField from '../../../../components/fields/MultiChoiceField';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { APPLICATION_ENVIRONMENTS } from '../../../../utils/applicationEnvironments';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../../utils/catalogOffered';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import DeploymentPairFields from './DeploymentPairFields';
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
  onSave: (command: Extract<InterfaceInstanceCommand, { operation: 'create_instance' }>) => void;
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
  const nameRequired = data.instances.some((row) => row.environment === environment);
  const ready = !!environment && !!leg && !!ends.source && !!ends.target && (!nameRequired || !!name.trim());

  const save = () => onSave({
    operation: 'create_instance', interface_id: data.id, environment, ...(name.trim() ? { name: name.trim() } : {}),
    // Sent only when chosen: the server proposes the interface's lifecycle and no restriction.
    ...(lifecycle !== data.lifecycle ? { lifecycle } : {}),
    ...(companies.length ? { company_ids: companies.map((company) => company.id) } : {}),
    bindings: [{ interface_leg_id: legId, source_instance_id: ends.source!.id, target_instance_id: ends.target!.id }],
  });

  return (
    <KanapDialog open title={t(`${base}.add`)} onClose={onClose} onSave={save} saveLabel={t('common:buttons.add')}
      saveDisabled={!ready} saveLoading={saving}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <PropertyRow label={t('common.environment')} required>
          <Select variant="standard" fullWidth displayEmpty value={environment} SelectDisplayProps={{ 'aria-label': t('common.environment') }}
            onChange={(event) => { setEnvironment(String(event.target.value)); setEnds(NONE); }}>
            {APPLICATION_ENVIRONMENTS.map((env) => <MenuItem key={env.value} value={env.value}>{t(env.labelKey)}</MenuItem>)}
          </Select>
        </PropertyRow>
        <PropertyRow label={t('common.name')} required={nameRequired}>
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
            onChange={(event) => { setLegId(String(event.target.value)); setEnds(NONE); }}>
            {legs.map((row) => (
              <MenuItem key={row.id} value={row.id}>{`${legTypeLabel(t, row.leg_type)} · ${roleLabel(row.from_role)} → ${roleLabel(row.to_role)}`}</MenuItem>
            ))}
          </Select>
        </PropertyRow>
        {leg && environment && (
          <>
            <DeploymentPairFields key={`${leg.id}-${environment}`} interfaceId={data.id} leg={leg} environment={environment} instanceId={null}
              value={ends} onChange={setEnds} roleLabel={roleLabel} />
            <InterfacePath {...pathOf(legs, (id) => (id === leg.id ? ends : null), environment)} />
          </>
        )}
      </Box>
    </KanapDialog>
  );
}
