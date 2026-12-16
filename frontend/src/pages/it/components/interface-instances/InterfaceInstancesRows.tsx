import React from 'react';
import { Box, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import MultiChoiceField from '../../../../components/fields/MultiChoiceField';
import { compareEnvironments, environmentLabel } from '../../../../utils/applicationEnvironments';
import { getRoleLabel } from '../../../../utils/interfaceBindingLabels';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import InstanceSummary, { openedCellProps, openedCellSx, StatusText } from './InstanceSummary';
import { OutOfRuleMark } from './OutOfRule';
import UsageSummary from './UsageSummary';
import { LinksLine, MissingConnectionMark, type CellLinks } from './UsageLinks';
import type { InstanceUsage, InterfaceInstanceRow, InterfaceInstancesRead } from './types';

type Company = { id: string; name: string };
/** The filters of the rows, kept by the tab across a switch of view. */
export type InstanceRowFilters = { environments: string[]; companies: Company[] };
/** The gesture of one row (one binding). */
export type RenderRowAction = (instance: InterfaceInstanceRow, usage: InstanceUsage) => React.ReactNode;

const byName = (a: Company, b: Company) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
const filterSx = { width: 220 } as const;
const topSx = { verticalAlign: 'top' } as const;

/** The same instances as the matrix, one row per binding of the route, filtered by environment and by company. */
export default function InterfaceInstancesRows({ data, links = null, filters, onFiltersChange, renderInstanceActions, renderRowAction, openedInstanceId }: {
  data: InterfaceInstancesRead;
  /** The network links of the cells; null while read or when the read failed. */
  links?: CellLinks | null;
  filters: InstanceRowFilters;
  onFiltersChange: (next: InstanceRowFilters) => void;
  /** The gestures on one instance, in its cell. */
  renderInstanceActions?: (instance: InterfaceInstanceRow) => React.ReactNode;
  renderRowAction?: RenderRowAction;
  /** The instance the address opens on, marked and scrolled into view. */
  openedInstanceId?: string | null;
}) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.instances';
  const role = (code: string) => getRoleLabel(t, code, data.source_application_name, data.target_application_name);
  const environmentOptions = [...new Set(data.instances.map((row) => row.environment))].sort(compareEnvironments);
  const companyOptions = [...new Map(data.instances.flatMap((row) => row.effective_companies).map((company) => [company.id, company])).values()].sort(byName);
  const chosen = new Set(filters.companies.map((company) => company.id));
  const order = new Map((data.legs ?? []).map((leg) => [leg.id, leg.order_index]));
  const groups = data.instances
    .filter((row) => (filters.environments.length === 0 || filters.environments.includes(row.environment))
      && (chosen.size === 0 || row.effective_companies.some((company) => chosen.has(company.id))))
    .map((instance) => ({ instance, usages: instance.usages.filter((usage) => order.has(usage.interface_leg_id ?? ''))
      .sort((a, b) => order.get(a.interface_leg_id!)! - order.get(b.interface_leg_id!)!) }))
    .filter((group) => group.usages.length > 0);

  return (
    <Box>
      <Stack direction="row" spacing={1} sx={{ mb: 1 }}>
        <Box sx={filterSx}>
          <MultiChoiceField<string>
            size="small" options={environmentOptions} value={filters.environments}
            onChange={(environments) => onFiltersChange({ ...filters, environments })}
            getOptionLabel={(code) => environmentLabel(t, code)} allLabel={t('workspace.interface.mapping.allEnvironments')}
            ariaLabel={t('common.environment')}
          />
        </Box>
        <Box sx={filterSx}>
          <MultiChoiceField<Company>
            size="small" options={companyOptions} value={filters.companies} onChange={(companies) => onFiltersChange({ ...filters, companies })}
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
          {groups.flatMap(({ instance, usages }) => usages.map((usage, index) => (
            <TableRow key={usage.id}>
              {index === 0 && (
                <>
                  <TableCell rowSpan={usages.length} {...openedCellProps(instance.id === openedInstanceId)} sx={{ ...topSx, width: 220, ...openedCellSx }}>
                    <InstanceSummary instance={instance} all={data.instances} companies={data.effective_companies ?? []} actions={renderInstanceActions?.(instance)} />
                  </TableCell>
                  <TableCell rowSpan={usages.length} sx={topSx}>{environmentLabel(t, instance.environment)}</TableCell>
                </>
              )}
              <TableCell sx={topSx}>{legTypeLabel(t, usage.leg_type)}</TableCell>
              <TableCell sx={topSx}><UsageSummary usage={usage} attachment={instance.environment} /><LinksLine usage={usage} links={links} /></TableCell>
              <TableCell sx={topSx}>
                <Stack direction="row" spacing={0.5} alignItems="flex-start" justifyContent="space-between">
                  <Stack direction="row" spacing={0.5} alignItems="center" sx={{ minWidth: 0 }}><StatusText code={usage.status} /><OutOfRuleMark usage={usage} roleLabel={role} /><MissingConnectionMark usage={usage} links={links} /></Stack>
                  {renderRowAction?.(instance, usage)}
                </Stack>
              </TableCell>
            </TableRow>
          )))}
        </TableBody>
      </Table>
      {groups.length === 0 && <Typography sx={{ mt: 1, fontSize: 13, color: 'kanap.text.tertiary' }}>{t(`${base}.noMatch`)}</Typography>}
    </Box>
  );
}
