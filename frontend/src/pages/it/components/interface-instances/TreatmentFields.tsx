import React from 'react';
import { Box, IconButton, MenuItem, Select, Stack, TextField } from '@mui/material';
import ChevronRight from '@mui/icons-material/ChevronRight';
import Close from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { PropertyRow } from '../../../../components/design';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../../utils/catalogOffered';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { instanceLabel, deploymentText, runnerText } from './labels';
import { form, outside, ui, binding } from './model';
import RunnerSelect from './RunnerSelect';
import type { BindingEnd, DiagramData, Place, Treatment } from './types';
import { drawerMenuItemSx } from '../../../../theme/formSx';

export function Choice({
  label,
  value,
  options,
  onChange,
  empty,
  disabled,
}: {
  label: string;
  value: string;
  options: { id: string; name: string }[];
  onChange: (value: string) => void;
  empty?: string;
  disabled?: boolean;
}) {
  return (
    <PropertyRow label={label}>
      <Select
        fullWidth
        variant="standard"
        displayEmpty
        value={value}
        disabled={disabled}
        SelectDisplayProps={{ 'aria-label': label }}
        onChange={(event) => onChange(String(event.target.value))}
      >
        {empty && <MenuItem sx={drawerMenuItemSx} value="">{empty}</MenuItem>}
        {options.map((o) => (
          <MenuItem sx={drawerMenuItemSx} key={o.id} value={o.id}>
            {o.name}
          </MenuItem>
        ))}
      </Select>
    </PropertyRow>
  );
}

const NEW = 'new';

export function Deployment({
  label,
  value,
  options,
  onChange,
  optional,
  allowExclusion,
  creation,
  disabled,
}: {
  label: string;
  value: string;
  options: BindingEnd[];
  onChange: (value: string) => void;
  /** The deployment the application lacks in this environment, created from the list. */
  creation?: { environment: string; run: () => void };
  optional?: boolean;
  allowExclusion?: boolean;
  disabled?: boolean;
}) {
  const { t } = useTranslation('it');
  return (
    <Choice
      {...{ label, value, disabled }}
      onChange={(next) => (creation && next === NEW ? creation.run() : onChange(next))}
      empty={t(!options.length ? form + 'noDeployment' : optional ? form + 'later' : ui + 'path.choose')}
      options={[
        ...options.map((o) => ({ id: o.id, name: deploymentText(t, o.application_name, o) })),
        ...(creation ? [{ id: NEW, name: t('workspace.asset.assignments.createDeployment', { environment: environmentLabel(t, creation.environment) }) }] : []),
        ...(allowExclusion ? [{ id: outside, name: t(form + 'outOfScope') }] : []),
      ]}
    />
  );
}

export function StatusField({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation('it');
  const { byField } = useItOpsEnumOptions();
  return (
    <Choice
      {...{ label, value, onChange, disabled }}
      options={offeredCatalogOptions(byField.lifecycleStatus ?? [], value).map((o) => ({
        id: o.code,
        name: catalogOptionLabel(o, t),
      }))}
    />
  );
}

export function TextValue({
  label,
  value,
  onChange,
  placeholder,
  disabled,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  return (
    // On one line: a job named after a long application stays level with its place.
    <PropertyRow
      label={<TextTooltip cutOnly title={label} sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</TextTooltip>}
      labelSx={{ minWidth: 0, maxWidth: '100%' }}
    >
      <TextField
        variant="standard"
        fullWidth
        autoFocus={autoFocus}
        inputProps={{ 'aria-label': label }}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </PropertyRow>
  );
}

/** A job: its name and the place that runs it. */
export function JobFields({ label, name, placeholder, disabled, fixed, added, onChange, ...runner }: {
  label?: string; name: string; placeholder?: string; disabled?: boolean;
  /** The place is that of the window until the job is written. */
  fixed?: boolean;
  /** Just added: its name takes the cursor. */
  added?: boolean;
  onChange: (change: { name?: string; runner?: Place | null }) => void;
} & Omit<React.ComponentProps<typeof RunnerSelect>, 'onChange'>) {
  const { t } = useTranslation('it');
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} sx={{ '& > *': { flex: 1, minWidth: 0 } }}>
      <TextValue label={label ?? t(form + 'job')} value={name} placeholder={placeholder} disabled={disabled} autoFocus={added}
        onChange={(v) => onChange({ name: v })} />
      <RunnerSelect {...runner} disabled={disabled || fixed} onChange={(place) => onChange({ runner: place })} />
    </Stack>
  );
}

/** One job among those of a box: its fields, then what removes it and what opens its own window. */
export function JobRow({ onRemove, onOpen, ...job }: React.ComponentProps<typeof JobFields> & { onRemove?: () => void; onOpen?: () => void }) {
  const { t } = useTranslation(['it', 'common']);
  const action = (label: string, icon: React.ReactNode, onClick: () => void) => (
    <TextTooltip asChild title={label}>
      <IconButton size="small" aria-label={[label, job.name].filter(Boolean).join(' · ')} onClick={onClick}>{icon}</IconButton>
    </TextTooltip>
  );
  return (
    <Stack direction="row" alignItems="end" gap={0.5}>
      <Box sx={{ flex: 1, minWidth: 0 }}><JobFields {...job} /></Box>
      {/* Each button has its place, there or not: a job just written gains the second one. */}
      <Box sx={{ display: 'grid', gridTemplateColumns: '30px 30px', pb: '5px' }}>
        <Box>{onRemove && action(t('common:buttons.remove'), <Close fontSize="small" />, onRemove)}</Box>
        <Box>{onOpen && action(t(form + 'details'), <ChevronRight fontSize="small" />, onOpen)}</Box>
      </Box>
    </Stack>
  );
}

export function TreatmentDetails({ owner, data }: { owner: Treatment; data: DiagramData }) {
  const { t } = useTranslation('it');
  const { labelFor } = useItOpsEnumOptions();
  const runner = owner.runner;
  const pair = [owner.source_instance_id, owner.target_instance_id].map((id) => {
    const d = data.deployments.find((d) => d.id === id);
    return d && deploymentText(t, d.application_name, d);
  });
  const job = owner.env_job_name || owner.usages[0]?.leg_label || t(form + 'processing');
  const place = runner && runnerText(t, runner);
  return (
    <Box sx={{ fontSize: 13, overflowWrap: 'anywhere' }}>
      <Box sx={{ fontWeight: 500 }}>
        {[job, owner.result_name, labelFor('interfaceFormat', owner.produced_format) || owner.produced_format]
          .filter(Boolean)
          .join(' · ')}
      </Box>
      <Stack spacing={0.25} sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>
        {pair.every(Boolean) && <span>{pair.join(' → ')}</span>}
        {place && (
          <span>
            {t(form + 'runner')} · {place}
          </span>
        )}
        {owner.usages.map((u) => {
          const p = data.instances.find((i) => i.id === u.interface_instance_id);
          return (
            <span key={u.id}>
              {[
                u.interface_reference,
                u.interface_name,
                p
                  ? instanceLabel(t, p, data.instances)
                  : [environmentLabel(t, u.environment), u.instance_name].filter(Boolean).join(' · '),
                u.status && labelFor('lifecycleStatus', u.status),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          );
        })}
        {owner.source_endpoint && (
          <span>
            {t(binding + 'sourceEndpoint')} · {owner.source_endpoint}
          </span>
        )}
        {owner.target_endpoint && (
          <span>
            {t(binding + 'targetEndpoint')} · {owner.target_endpoint}
          </span>
        )}
        {owner.env_notes && <span>{owner.env_notes}</span>}
        {owner.connections === null ? (
          <span>{t(ui + 'sharedConfig.links.withheld')}</span>
        ) : (
          owner.connections.map((link) => (
            <span key={link.connection_reference + link.name}>
              {[link.connection_reference, link.name, link.notes].filter(Boolean).join(' · ')}
            </span>
          ))
        )}
      </Stack>
    </Box>
  );
}
