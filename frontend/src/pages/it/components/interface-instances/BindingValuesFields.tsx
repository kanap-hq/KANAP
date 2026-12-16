import { Box, MenuItem, Select, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { InterfaceBindingValues } from '../../../../api/endpoints/interfaceChanges';
import { PropertyRow } from '../../../../components/design';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../../utils/catalogOffered';
import { DEFAULT_AUTH_OPTIONS } from '../../../../utils/interfaceBindingLabels';

type Field = keyof InterfaceBindingValues;
const TEXTS: Array<{ field: Field; label: string; placeholder?: string; multiline?: boolean }> = [
  { field: 'source_endpoint', label: 'sourceEndpoint', placeholder: 'endpointPlaceholder' },
  { field: 'target_endpoint', label: 'targetEndpoint', placeholder: 'endpointPlaceholder' },
  { field: 'trigger_details', label: 'triggerDetails', placeholder: 'triggerDetailsPlaceholder', multiline: true },
  { field: 'env_job_name', label: 'jobNameOverride' },
  { field: 'monitoring_url', label: 'monitoringUrl' },
  { field: 'env_notes', label: 'notes', placeholder: 'notesPlaceholder', multiline: true },
];

/**
 * The technical values of a private binding, the fields of the environments matrix: status,
 * authentication mode, endpoints, trigger details, job name, monitoring address and notes.
 * `held` is the binding's stored values; `value(field)` what is shown. The integration tool is asked
 * only among several middleware applications, as the environments matrix does, and is never chosen for the person.
 */
export default function BindingValuesFields({ held, value, onChange, jobName, tools, readOnly = false }: {
  held: InterfaceBindingValues;
  value: (field: Field) => string;
  onChange: (field: Field, next: string) => void;
  /** The leg's own job name, offered in place of an empty override. */
  jobName: string | null;
  /** The middleware applications of the cell: the integration tool is asked when there are several. */
  tools: Array<{ id: string; name: string }>;
  /** Shown to someone who may only read: every field disabled, the integration tool whenever one is set. */
  readOnly?: boolean;
}) {
  const { t } = useTranslation(['it', 'common']);
  const { byField, labelFor } = useItOpsEnumOptions();
  const base = 'workspace.interface.bindings';
  const statuses = offeredCatalogOptions(byField.lifecycleStatus || [], held.status ?? undefined);
  const authSource = (byField.interfaceAuthMode || []).length > 0 ? byField.interfaceAuthMode
    : DEFAULT_AUTH_OPTIONS.map((item) => ({ code: item.code, label: t(`${base}.auth.${item.labelKey}`) }));
  const auths = offeredCatalogOptions(authSource, held.authentication_mode ?? '', (code) => labelFor('interfaceAuthMode', code) || code);
  const select = (field: Field, label: string, options: ReadonlyArray<Parameters<typeof catalogOptionLabel>[0]>, empty?: string) => (
    <PropertyRow label={label}>
      <Select variant="standard" fullWidth disabled={readOnly} displayEmpty={!!empty} value={value(field)} onChange={(event) => onChange(field, String(event.target.value))}
        SelectDisplayProps={{ 'aria-label': label }}>
        {empty && <MenuItem value="">{empty}</MenuItem>}
        {options.map((option) => <MenuItem key={option.code} value={option.code}>{catalogOptionLabel(option, t)}</MenuItem>)}
      </Select>
    </PropertyRow>
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      {(tools.length > 1 || (readOnly && !!value('integration_tool_application_id'))) && select('integration_tool_application_id', t(`${base}.integrationTool`),
        tools.map((tool) => ({ code: tool.id, label: tool.name })), t('workspace.interface.instances.choose'))}
      {select('status', t(`${base}.status`), statuses)}
      {select('authentication_mode', t(`${base}.authMode`), auths, t(`${base}.notSpecified`))}
      {TEXTS.map(({ field, label, placeholder, multiline }) => (
        <PropertyRow key={field} label={t(`${base}.${label}`)}>
          <TextField variant="standard" fullWidth disabled={readOnly} multiline={multiline} minRows={multiline ? 3 : undefined}
            value={value(field)} onChange={(event) => onChange(field, event.target.value)}
            placeholder={readOnly ? undefined : field === 'env_job_name'
              ? (jobName ? t(`${base}.usesJobName`, { name: jobName }) : t(`${base}.usesFlowJobName`))
              : placeholder && t(`${base}.${placeholder}`)} />
        </PropertyRow>
      ))}
    </Box>
  );
}
