import React from 'react';
import { Box, Stack } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { InterfaceInstanceCommand } from '../../../../api/endpoints/interfaceChanges';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import MultiChoiceField from '../../../../components/fields/MultiChoiceField';
import { form, ui } from './model';
import { TextValue } from './TreatmentFields';
import type { InterfaceInstanceRow } from './types';

type Company = { id: string; name: string };
export function CompanyScope({
  companies,
  ids,
  onChange,
}: {
  companies: Company[];
  ids: string[];
  onChange: (ids: string[]) => void;
}) {
  const { t } = useTranslation('it');
  const label = t(form + 'restrict');
  return (
    <PropertyRow label={label}>
      <MultiChoiceField<Company>
        size="small"
        options={companies}
        value={companies.filter((c) => ids.includes(c.id))}
        onChange={(next) => onChange(next.map((c) => c.id))}
        getOptionLabel={(company) => company.name}
        getOptionKey={(company) => company.id}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        allLabel={t(ui + 'allCompanies')}
        ariaLabel={label}
      />
    </PropertyRow>
  );
}

export default function InstanceEditDialog({
  instance,
  title,
  companies,
  saving,
  onSave,
  onClose,
}: {
  instance: InterfaceInstanceRow;
  title: string;
  companies: Company[];
  saving: boolean;
  onSave: (command: Extract<InterfaceInstanceCommand, { operation: 'update_instance' }>) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const [name, setName] = React.useState(instance.name ?? '');
  const [chosen, setChosen] = React.useState<string[]>();
  const save = () =>
    onSave({
      operation: 'update_instance',
      interface_instance_id: instance.id,
      name: name.trim() || null,
      ...(chosen ? { company_ids: chosen } : {}),
    });
  return (
    <KanapDialog
      open
      title={title}
      onClose={() => !saving && onClose()}
      onSave={save}
      saveLabel={t('common:buttons.save')}
      saveLoading={saving}
    >
      <Stack spacing={1.5}>
        <TextValue label={t('common.name')} value={name} onChange={setName} placeholder={t(ui + 'namePlaceholder')} />
        {!!instance.effective_companies.length && (
          <Box sx={{ fontSize: 13 }}>
            {t(form + 'coverage')} · {instance.effective_companies.map((c) => c.name).join(', ')}
          </Box>
        )}
        {!!companies.length && (
          <Box component="details" open={instance.restriction.length > 0 || chosen !== undefined}>
            <Box component="summary" sx={{ fontSize: 13, color: 'kanap.teal', cursor: 'pointer' }}>
              {t(form + 'restrictions')}
            </Box>
            <CompanyScope companies={companies} ids={chosen ?? instance.restriction} onChange={setChosen} />
          </Box>
        )}
      </Stack>
    </KanapDialog>
  );
}
