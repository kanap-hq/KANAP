import React from 'react';
import { Box, MenuItem, Select, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { InterfaceInstanceCommand } from '../../../../api/endpoints/interfaceChanges';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import MultiChoiceField from '../../../../components/fields/MultiChoiceField';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../../utils/catalogOffered';
import type { InterfaceInstanceRow } from './types';

type Company = { id: string; name: string };

export type InstanceEditDialogProps = {
  instance: InterfaceInstanceRow;
  title: string;
  /** The interface's companies: an instance's restriction is chosen among them. */
  companies: Company[];
  saving: boolean;
  onSave: (command: Extract<InterfaceInstanceCommand, { operation: 'update_instance' }>) => void;
  onClose: () => void;
};

/** The name, the lifecycle and the companies of an instance; no company chosen means every company of the interface. */
export default function InstanceEditDialog({ instance, title, companies, saving, onSave, onClose }: InstanceEditDialogProps) {
  const { t } = useTranslation(['it', 'common']);
  const { byField } = useItOpsEnumOptions();
  const [name, setName] = React.useState(instance.name ?? '');
  const [lifecycle, setLifecycle] = React.useState(instance.lifecycle);
  const [chosen, setChosen] = React.useState<Company[]>(() => companies.filter((company) => instance.restriction.includes(company.id)));
  // The restriction is sent only once the field is changed: it may hold a company the list cannot show.
  const [companiesChanged, setCompaniesChanged] = React.useState(false);
  const lifecycles = offeredCatalogOptions(byField.lifecycleStatus, instance.lifecycle);

  const save = () => onSave({
    operation: 'update_instance', interface_instance_id: instance.id, name: name.trim() || null, lifecycle,
    ...(companiesChanged ? { company_ids: chosen.map((company) => company.id) } : {}),
  });

  return (
    <KanapDialog open title={title} onClose={() => { if (!saving) onClose(); }} disableEscapeKeyDown={saving} onSave={save} saveLabel={t('common:buttons.save')} saveLoading={saving}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <PropertyRow label={t('common.name')}>
          <TextField variant="standard" fullWidth value={name} onChange={(event) => setName(event.target.value)}
            placeholder={t('workspace.interface.instances.namePlaceholder')} />
        </PropertyRow>
        <PropertyRow label={t('common.lifecycle')}>
          <Select variant="standard" fullWidth value={lifecycle} onChange={(event) => setLifecycle(String(event.target.value))}>
            {lifecycles.map((option) => <MenuItem key={option.code} value={option.code}>{catalogOptionLabel(option, t)}</MenuItem>)}
          </Select>
        </PropertyRow>
        <PropertyRow label={t('workspace.interface.fields.companies')}>
          <MultiChoiceField<Company>
            size="small" options={companies} value={chosen} onChange={(next) => { setChosen(next); setCompaniesChanged(true); }}
            getOptionLabel={(company) => company.name} getOptionKey={(company) => company.id}
            isOptionEqualToValue={(a, b) => a.id === b.id} allLabel={t('workspace.interface.instances.allCompanies')}
            ariaLabel={t('workspace.interface.fields.companies')}
          />
        </PropertyRow>
      </Box>
    </KanapDialog>
  );
}
