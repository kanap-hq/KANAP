import React from 'react';
import { Alert, MenuItem, Select, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { InventoryDeploymentChoice, InventoryDifference } from '../../../api/endpoints/inventory';
import { KanapDialog, PropertyRow } from '../../../components/design';
import MultiChoiceField from '../../../components/fields/MultiChoiceField';
import { drawerFieldValueSx, drawerMenuItemSx, drawerSelectSx } from '../../../theme/formSx';
import { APPLICATION_ENVIRONMENTS } from '../../../utils/applicationEnvironments';
import { deploymentLabelFull } from '../../../utils/deploymentLabel';
import DeploymentCompaniesField, { type DeploymentCompaniesValue } from '../components/DeploymentCompaniesField';
import { K } from './inventoryText';

const D = 'workspace.application.deployments.';
/** The longest name of a deployment (the API's `DEPLOYMENT_NAME_MAX`). */
const NAME_MAX = 200;
const NEW = 'new';

const serverOf = ({ server }: InventoryDifference) => server.asset?.name ?? server.name;
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id) => b.includes(id));

/**
 * Another deployment for servers of an application: a new one beside those it has, for some companies or under a name.
 * With several servers, those that go there are chosen too, and may go to a deployment that exists.
 */
export default function DeploymentDialog({ name, rows, onSave, onClose }: {
  /** The application. */
  name: string;
  /** One for each server, all of the same application. */
  rows: InventoryDifference[];
  onSave: (rows: InventoryDifference[], choice: InventoryDeploymentChoice) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(['it', 'errors']);
  const { environment: own, in_service, companies: offered } = rows[0].deployments!;
  const [servers, setServers] = React.useState(rows);
  const [target, setTarget] = React.useState(NEW);
  const [environment, setEnvironment] = React.useState(own ?? 'prod');
  const [label, setLabel] = React.useState('');
  const [companies, setCompanies] = React.useState<DeploymentCompaniesValue>({ shared: true, companies: [] });
  const creates = target === NEW;
  const company_ids = companies.companies.map(({ id }) => id);
  const taken = creates && in_service.some((one) => (
    one.environment === environment && (one.name ?? '').trim().toLowerCase() === label.trim().toLowerCase()
    // Without the companies, only the server can tell.
    && !!one.companies && same(one.companies.flatMap(({ id }) => id ?? []), company_ids)));
  const environments = APPLICATION_ENVIRONMENTS.map(({ value, labelKey }) => ({ value: value as string, label: t(labelKey) }));
  return (
    <KanapDialog
      open
      title={t(`${K}differences.otherTitle`, { name })}
      onClose={onClose}
      onSave={() => onSave(servers, creates ? { environment, name: label.trim() || null, company_ids } : { id: target })}
      saveLabel={t(`${K}differences.choose`)}
      saveDisabled={servers.length === 0 || taken}
      notice={taken ? <Alert severity="info">{t('errors:deployment_environment_taken', { environment: environments.find(({ value }) => value === environment)?.label })}</Alert> : null}
    >
      {rows.length > 1 && (
        <>
          <PropertyRow label={t('pages.inventory.detail.installations')} required>
            <MultiChoiceField<InventoryDifference>
              size="small"
              options={rows}
              value={servers}
              onChange={setServers}
              getOptionLabel={serverOf}
              getOptionKey={({ key }) => key}
              isOptionEqualToValue={(one, other) => one.key === other.key}
              ariaLabel={t('pages.inventory.detail.installations')}
              sx={drawerFieldValueSx}
            />
          </PropertyRow>
          <PropertyRow label={t(`${K}differences.deployment`)} required>
            <Select variant="standard" value={target} onChange={(event) => setTarget(event.target.value)} SelectDisplayProps={{ 'aria-label': t(`${K}differences.deployment`) } as React.HTMLAttributes<HTMLDivElement>} sx={drawerSelectSx}>
              {in_service.map((one) => <MenuItem key={one.id} value={one.id} sx={drawerMenuItemSx}>{deploymentLabelFull(t, one)}</MenuItem>)}
              <MenuItem value={NEW} sx={drawerMenuItemSx}>{t(`${D}newDeployment`)}</MenuItem>
            </Select>
          </PropertyRow>
        </>
      )}
      {creates && (
        <>
          <PropertyRow label={t('common.environment')} required>
            <Select variant="standard" value={environment} onChange={(event) => setEnvironment(event.target.value)} SelectDisplayProps={{ 'aria-label': t('common.environment') } as React.HTMLAttributes<HTMLDivElement>} sx={drawerSelectSx}>
              {environments.map((option) => <MenuItem key={option.value} value={option.value} sx={drawerMenuItemSx}>{option.label}</MenuItem>)}
            </Select>
          </PropertyRow>
          <PropertyRow label={t(`${D}name`)}>
            <TextField
              variant="standard"
              fullWidth
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder={t(`${D}namePlaceholder`)}
              inputProps={{ 'aria-label': t(`${D}name`), maxLength: NAME_MAX }}
              sx={drawerFieldValueSx}
            />
          </PropertyRow>
          {!!offered?.length && (
            <PropertyRow label={t(`${D}companies`)}>
              <DeploymentCompaniesField offered={offered} value={companies} onChange={setCompanies} />
            </PropertyRow>
          )}
        </>
      )}
    </KanapDialog>
  );
}
