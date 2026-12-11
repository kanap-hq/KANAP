import React from 'react';
import { Box, Tooltip } from '@mui/material';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import MultiChoiceField from '../../../components/fields/MultiChoiceField';
import { fetchLookupByIds } from '../../../hooks/useLookupPicker';
import { drawerFieldValueSx } from '../../../theme/formSx';
import type { InterfaceDetail } from '../components/interface-workspace/types';

type CompanyOption = { id: string; name: string; outOfRule: boolean };

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });

/**
 * The "Companies" field of an interface. Without a restriction it shows the companies the server
 * computes from the two applications, quietly, as a default; ticking companies restricts the
 * interface to them, and clearing the field goes back to the calculation. A restriction offers only
 * the companies of the source and of the target; a company it holds that is neither (stored before
 * the rule) carries a warning and is removed by unticking it.
 */
export default function InterfaceCompaniesField({
  data,
  canManage,
  onReplace,
}: {
  data: InterfaceDetail | null;
  canManage: boolean;
  onReplace: (companyIds: string[]) => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const applicationIds = [data?.source_application_id, data?.target_application_id].filter((id): id is string => !!id);
  const offered = useQuery({
    queryKey: ['interface-company-options', ...applicationIds],
    queryFn: async ({ signal }) => {
      const rows = await Promise.all(applicationIds.map((id) => api.get<Array<{ company_id: string }>>(`/applications/${id}/companies`, { signal })));
      const ids = Array.from(new Set(rows.flatMap((row) => (row.data ?? []).map((link) => link.company_id)))).sort();
      return fetchLookupByIds<{ id: string; name: string }>('/companies/lookup', ids, signal);
    },
    enabled: !!data?.id && applicationIds.length > 0,
  });

  const links = data?.companies ?? [];
  const names = new Map((offered.data ?? []).map((company) => [company.id, company.name]));
  // In alphabetical order, as the lists show companies.
  const chosen: CompanyOption[] = links.map((link) => ({
    id: link.company_id,
    name: link.name ?? names.get(link.company_id) ?? '…',
    outOfRule: link.out_of_rule === true,
  })).sort((a, b) => byName(a.name, b.name));
  const chosenIds = new Set(chosen.map((option) => option.id));
  const options: CompanyOption[] = [
    ...chosen,
    ...(offered.data ?? []).filter((company) => !chosenIds.has(company.id)).map((company) => ({ id: company.id, name: company.name, outOfRule: false })),
  ];
  const computed = (data?.effective_companies ?? []).map((company) => company.name).sort(byName).join(', ');
  const outOfRule = chosen.filter((option) => option.outOfRule);
  const warning = (names: string) => t('it:workspace.interface.fields.companyOutOfRule', { names });

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <MultiChoiceField<CompanyOption>
          size="small"
          options={options}
          value={chosen}
          onChange={(next) => onReplace(next.map((option) => option.id))}
          getOptionLabel={(option) => option.name}
          getOptionKey={(option) => option.id}
          renderOption={(option) => (
            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
              {option.name}
              {option.outOfRule && (
                <Tooltip title={warning(option.name)}>
                  <WarningAmberOutlinedIcon aria-label={warning(option.name)} sx={{ fontSize: 15, color: 'kanap.orange' }} />
                </Tooltip>
              )}
            </Box>
          )}
          placeholder={computed || t('common:selects.notSet')}
          ariaLabel={t('it:workspace.interface.fields.companies')}
          sx={drawerFieldValueSx}
          disabled={!canManage}
        />
      </Box>
      {outOfRule.length > 0 && (
        <Tooltip title={warning(outOfRule.map((option) => option.name).join(', '))}>
          <WarningAmberOutlinedIcon data-testid="company-out-of-rule" sx={{ fontSize: 16, color: 'kanap.orange', flexShrink: 0 }} />
        </Tooltip>
      )}
    </Box>
  );
}
