import React from 'react';
import { useTranslation } from 'react-i18next';
import MultiChoiceField from '../../../components/fields/MultiChoiceField';
import { drawerFieldValueSx } from '../../../theme/formSx';

export type DeploymentCompany = { id: string; name: string };

/** The companies a deployment serves, as its dialog holds them: shared (every company of the application) or a list. */
export type DeploymentCompaniesValue = { shared: boolean; companies: DeploymentCompany[] };

/** The row "All companies of the application": a mode (shared), never an id sent to the server. */
const ALL_ID = '__all_application_companies__';

const byName = (a: DeploymentCompany, b: DeploymentCompany) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

/**
 * The "Companies" field of a deployment, on the model of an interface's. "All companies of the
 * application" leads the list and is ticked while the deployment is shared. Ticking a company
 * restricts the deployment to it (and to the next ones ticked); ticking "All companies" again, or
 * unticking the last company, makes it shared again. The companies offered are the application's.
 */
export default function DeploymentCompaniesField({
  offered,
  value,
  onChange,
  disabled = false,
}: {
  offered: DeploymentCompany[];
  value: DeploymentCompaniesValue;
  onChange: (next: DeploymentCompaniesValue) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation(['it']);
  const allOption = React.useMemo<DeploymentCompany>(
    () => ({ id: ALL_ID, name: t('workspace.application.deployments.allCompanies') }),
    [t],
  );
  const chosen = value.shared ? [] : [...value.companies].sort(byName);
  const chosenIds = new Set(chosen.map((company) => company.id));
  const options = [
    allOption,
    ...chosen,
    ...[...offered].sort(byName).filter((company) => !chosenIds.has(company.id)),
  ];

  const change = (next: DeploymentCompany[]) => {
    const companies = next.filter((option) => option.id !== ALL_ID);
    if (value.shared) {
      // A company ticked restricts the deployment; "All companies" unticked alone changes nothing.
      if (companies.length > 0) onChange({ shared: false, companies });
      return;
    }
    const backToAll = next.some((option) => option.id === ALL_ID) || companies.length === 0;
    onChange(backToAll ? { shared: true, companies: [] } : { shared: false, companies });
  };

  return (
    <MultiChoiceField<DeploymentCompany>
      size="small"
      options={options}
      value={value.shared ? [allOption] : chosen}
      onChange={change}
      getOptionLabel={(option) => option.name}
      getOptionKey={(option) => option.id}
      isOptionEqualToValue={(option, other) => option.id === other.id}
      getOptionFirst={(option) => option.id === ALL_ID}
      ariaLabel={t('workspace.application.deployments.companies')}
      sx={drawerFieldValueSx}
      disabled={disabled}
    />
  );
}
