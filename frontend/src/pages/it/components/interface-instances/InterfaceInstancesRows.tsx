import React from 'react';
import { Box, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import MultiChoiceField from '../../../../components/fields/MultiChoiceField';
import { compareEnvironments, environmentLabel } from '../../../../utils/applicationEnvironments';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { StatusText } from './InterfaceInstancesMatrix';
import { instanceName } from './labels';
import UsageSummary from './UsageSummary';
import type { InterfaceInstanceRow, InterfaceInstancesRead } from './types';

type Company = { id: string; name: string };
const byName = (a: Company, b: Company) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
const filterSx = { width: 220 } as const;

/** The same instances as the matrix, one row per binding, filtered by environment and by company. */
export default function InterfaceInstancesRows({ data, renderInstanceActions }: {
  data: InterfaceInstancesRead;
  /** The gestures on one instance, on its first row. */
  renderInstanceActions?: (instance: InterfaceInstanceRow) => React.ReactNode;
}) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.instances';
  const [environments, setEnvironments] = React.useState<string[]>([]);
  const [companies, setCompanies] = React.useState<Company[]>([]);
  const environmentOptions = [...new Set(data.instances.map((row) => row.environment))].sort(compareEnvironments);
  const companyOptions = [...new Map(data.instances.flatMap((row) => row.effective_companies).map((company) => [company.id, company])).values()].sort(byName);
  const chosen = new Set(companies.map((company) => company.id));
  const instances = data.instances.filter((row) => (environments.length === 0 || environments.includes(row.environment))
    && (chosen.size === 0 || row.effective_companies.some((company) => chosen.has(company.id))));
  const order = new Map((data.legs ?? []).map((leg) => [leg.id, leg.order_index]));
  const rows = instances.flatMap((instance) => [...instance.usages]
    .sort((a, b) => (order.get(a.interface_leg_id ?? '') ?? 0) - (order.get(b.interface_leg_id ?? '') ?? 0))
    .map((usage, index) => ({ instance, usage, first: index === 0 })));

  return (
    <Box>
      <Stack direction="row" spacing={1} sx={{ mb: 1 }}>
        <Box sx={filterSx}>
          <MultiChoiceField<string>
            size="small" options={environmentOptions} value={environments} onChange={setEnvironments}
            getOptionLabel={(code) => environmentLabel(t, code)} allLabel={t('workspace.interface.mapping.allEnvironments')}
            ariaLabel={t('common.environment')}
          />
        </Box>
        <Box sx={filterSx}>
          <MultiChoiceField<Company>
            size="small" options={companyOptions} value={companies} onChange={setCompanies}
            getOptionLabel={(company) => company.name} getOptionKey={(company) => company.id}
            isOptionEqualToValue={(a, b) => a.id === b.id} allLabel={t(`${base}.allCompanies`)}
            ariaLabel={t('workspace.interface.fields.companies')}
          />
        </Box>
      </Stack>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>{t(`${base}.instance`)}</TableCell>
            <TableCell>{t('common.environment')}</TableCell>
            <TableCell>{t('workspace.interface.flow.leg')}</TableCell>
            <TableCell>{t(`${base}.deployments`)}</TableCell>
            <TableCell>{t('workspace.interface.bindings.status')}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map(({ instance, usage, first }) => (
            <TableRow key={usage.id} sx={{ verticalAlign: 'top' }}>
              <TableCell>
                <Stack direction="row" spacing={0.5} alignItems="flex-start" justifyContent="space-between">
                  <span>{instanceName(t, instance, data.instances)}</span>
                  {first && renderInstanceActions?.(instance)}
                </Stack>
              </TableCell>
              <TableCell>{environmentLabel(t, instance.environment)}</TableCell>
              <TableCell>{legTypeLabel(t, usage.leg_type)}</TableCell>
              <TableCell><UsageSummary usage={usage} attachment={instance.environment} /></TableCell>
              <TableCell><StatusText code={usage.status} /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rows.length === 0 && <Typography sx={{ mt: 1, fontSize: 13, color: 'kanap.text.tertiary' }}>{t(`${base}.noMatch`)}</Typography>}
    </Box>
  );
}
