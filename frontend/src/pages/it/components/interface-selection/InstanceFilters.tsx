import { MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { ReportFilter, reportFilterMenuProps, reportFilterSelectSx } from '../../../../components/reports/ReportLayout';
import { drawerMenuItemSx, inlineControlSx } from '../../../../theme/formSx';
import { APPLICATION_ENVIRONMENTS } from '../../../../utils/applicationEnvironments';
import type { InstanceSelection } from './instanceSelection';

const base = 'components.interfaceSelection.';
const OUTSIDE = 'outside';
const CROSSING = 'crossing';
const SEVERAL = 'several';

/**
 * The two instance filters of an interface read: the environment of the instances, and where their deployments are
 * (outside that environment, across two of them, or one in a given environment). The page keeps the selection (its
 * address) and sends it to the server. `inline` puts each label beside its field, for the toolbar of a list.
 */
export default function InstanceFilters({ value, onChange, inline }: {
  value: InstanceSelection;
  onChange: (next: InstanceSelection) => void;
  inline?: boolean;
}) {
  const { t } = useTranslation(['it']);
  const environments = APPLICATION_ENVIRONMENTS.map((env) => ({ value: env.value as string, label: t(env.labelKey) }));
  const deployments = [
    { value: OUTSIDE, label: t(base + 'outside') },
    { value: CROSSING, label: t(base + 'crossing') },
    ...environments.map((env) => ({ value: env.value, label: t(base + 'usedIn', { env: env.label }) })),
  ];
  const chosen = deployments.filter((option) => option.value === (value.outside_interface_instance_environment && OUTSIDE)
    || option.value === (value.cross_environment && CROSSING) || option.value === value.used_environment);
  // An address may hold several conditions: they read as one choice, which another choice replaces.
  const several = chosen.length > 1 ? [{ value: SEVERAL, label: chosen.map((option) => option.label).join(', ') }] : [];
  const environment = environments.some((env) => env.value === value.environment) ? value.environment! : '';

  const field = (label: string, width: number, current: string, all: string, options: typeof deployments, choose: (next: string) => void) => {
    const select = (
      <TextField
        select
        variant="standard"
        size="small"
        value={current}
        onChange={(event) => choose(event.target.value)}
        sx={inline ? inlineControlSx : reportFilterSelectSx}
        SelectProps={{ displayEmpty: true, MenuProps: reportFilterMenuProps, inputProps: { 'aria-label': label } }}
      >
        <MenuItem value="" sx={drawerMenuItemSx}>{all}</MenuItem>
        {options.map((option) => <MenuItem key={option.value} value={option.value} sx={drawerMenuItemSx}>{option.label}</MenuItem>)}
      </TextField>
    );
    return inline ? (
      <Stack direction="row" spacing={0.75} alignItems="center">
        <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{label}</Typography>
        {select}
      </Stack>
    ) : <ReportFilter label={label} width={width} fixedWidth>{select}</ReportFilter>;
  };

  return (
    <>
      {field(t(base + 'environment'), 120, environment, t(base + 'allEnvironments'), environments,
        (next) => onChange({ ...value, environment: next || undefined }))}
      {field(t(base + 'deployments'), 200, several.length ? SEVERAL : chosen[0]?.value ?? '', t(base + 'allDeployments'), [...several, ...deployments],
        (next) => onChange({
          ...(value.environment && { environment: value.environment }),
          ...(next === OUTSIDE ? { outside_interface_instance_environment: 'true' }
            : next === CROSSING ? { cross_environment: 'true' } : next ? { used_environment: next } : {}),
        }))}
    </>
  );
}
