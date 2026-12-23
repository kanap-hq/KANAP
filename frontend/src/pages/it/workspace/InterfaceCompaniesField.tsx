import React from 'react';
import { Box, Tooltip } from '@mui/material';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import MultiChoiceField from '../../../components/fields/MultiChoiceField';
import { fetchLookupByIds } from '../../../hooks/useLookupPicker';
import { drawerFieldValueSx } from '../../../theme/formSx';
import { companyLabels } from '../components/servedCompanies';
import type { InterfaceDetail } from '../components/interface-workspace/types';

type CompanyOption = { id: string; name: string; outOfRule: boolean };

/** The row "Automatic" of the list: a mode (no restriction), never an id sent to the server. */
const AUTO_ID = '__automatic__';

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });

/**
 * The "Companies" field of an interface. "Automatic" leads the list and is ticked while the
 * interface has no restriction: its companies are then computed by the server from the two
 * applications, and the closed field names them after the word. Ticking a company restricts the
 * interface to it (and to the next ones ticked); ticking "Automatic" again, or unticking the last
 * company, goes back to the calculation. "Automatic" cannot be unticked alone: an empty restriction
 * does not exist. A restriction offers only the companies of the sources and targets; a company it
 * holds that is of none of them (stored before the rule) carries a warning and is removed by
 * unticking it.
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
  // With several inputs or outputs the header names no application: each leg names its own.
  const applicationIds = [...new Set([data, ...(data?.legs ?? [])].flatMap((end) => [end?.source_application_id, end?.target_application_id])
    .filter((id): id is string => !!id))];
  const offered = useQuery({
    queryKey: ['interface-company-options', ...applicationIds],
    queryFn: async ({ signal }) => {
      const rows = await Promise.all(applicationIds.map((id) => api.get<Array<{ company_id: string }>>(`/applications/${id}/companies`, { signal })));
      const ids = Array.from(new Set(rows.flatMap((row) => (row.data ?? []).map((link) => link.company_id)))).sort();
      return fetchLookupByIds<{ id: string; name: string }>('/companies/lookup', ids, signal);
    },
    enabled: !!data?.id && applicationIds.length > 0,
  });

  const autoOption = React.useMemo<CompanyOption>(
    () => ({ id: AUTO_ID, name: t('it:workspace.interface.fields.companiesAutomatic'), outOfRule: false }),
    [t],
  );
  const links = data?.companies ?? [];
  const automatic = links.length === 0;
  const names = new Map((offered.data ?? []).map((company) => [company.id, company.name]));
  // In alphabetical order, as the lists show companies.
  const chosen: CompanyOption[] = links.map((link) => ({
    id: link.company_id,
    name: link.name ?? names.get(link.company_id) ?? '…',
    outOfRule: link.out_of_rule === true,
  })).sort((a, b) => byName(a.name, b.name));
  const chosenIds = new Set(chosen.map((option) => option.id));
  const options: CompanyOption[] = [
    autoOption,
    ...chosen,
    ...(offered.data ?? []).filter((company) => !chosenIds.has(company.id)).map((company) => ({ id: company.id, name: company.name, outOfRule: false })),
  ];
  // "Automatic · Fromage & Co SA, Kaasmeester BV": the word, then the computed companies by name.
  const computed = companyLabels(t, data?.effective_companies ?? [], data?.group_company_ids).sort(byName);
  const automaticLabels = computed.length > 0 ? [`${autoOption.name} · ${computed[0]}`, ...computed.slice(1)] : [autoOption.name];
  const outOfRule = chosen.filter((option) => option.outOfRule);
  const warning = (names: string) => t('it:workspace.interface.fields.companyOutOfRule', { names });

  const change = (next: CompanyOption[]) => {
    const companies = next.filter((option) => option.id !== AUTO_ID).map((option) => option.id);
    if (automatic) {
      // A company ticked restricts the interface to it; "Automatic" unticked alone writes nothing.
      if (companies.length > 0) onReplace(companies);
      return;
    }
    // "Automatic" ticked again, or the last company unticked: back to the calculation.
    onReplace(next.some((option) => option.id === AUTO_ID) ? [] : companies);
  };

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <MultiChoiceField<CompanyOption>
          size="small"
          options={options}
          value={automatic ? [autoOption] : chosen}
          onChange={change}
          getOptionLabel={(option) => option.name}
          getValueLabel={(option) => (option.id === AUTO_ID ? automaticLabels : option.name)}
          getOptionKey={(option) => option.id}
          isOptionEqualToValue={(option, chosenOption) => option.id === chosenOption.id}
          getOptionFirst={(option) => option.id === AUTO_ID}
          getOptionHint={(option) => (option.id === AUTO_ID ? t('it:workspace.interface.fields.companiesAutomaticHint') : null)}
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
