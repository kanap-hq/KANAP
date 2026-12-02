import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Button,
  Checkbox,
  FormControlLabel,
  FormGroup,
  MenuItem,
  TextField,
} from '@mui/material';
import { useAuth } from '../../../auth/AuthContext';
import { FreezeScope, FreezeTarget, freezeTargets, unfreezeTargets, FreezeStateResponse } from '../../../services/freeze';
import { useFreezeState } from '../../../hooks/useFreezeState';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDate } from '../../../lib/dateFormat';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { SettingsPage } from '../../../components/settings/SettingsPage';
import { SettingsHistoryButton } from '../../../components/history/SettingsHistoryButton';
import { OperationPanel } from '../../../components/settings/OperationPanel';
import { ReportFilter, reportFilterMenuProps, reportFilterSelectSx } from '../../../components/reports/ReportLayout';
import { drawerMenuItemSx } from '../../../theme/formSx';

const YEAR_RANGE = 6;
const MASTER_SCOPES: FreezeScope[] = ['companies', 'departments'];

type ScopeState = { frozen: boolean; frozenAt: string | null; frozenByName?: string | null } | undefined;

function useYearOptions() {
  const currentYear = new Date().getFullYear();
  return React.useMemo(() => Array.from({ length: YEAR_RANGE }, (_, i) => currentYear - 1 + i), [currentYear]);
}

/**
 * Freeze master data: the year and the scopes, the state of each scope with who froze it and when,
 * then "Freeze", confirmed first, and "Unfreeze", at once. The route opens to the administrators of
 * a scope (`masterDataAdmin`); each acts on the scopes they administer.
 */
export default function MasterDataFreezePage() {
  const years = useYearOptions();
  const { t } = useTranslation(['master-data', 'common']);
  const locale = useLocale();
  const { hasLevel } = useAuth();
  const canFreezeCompanies = hasLevel('budget_ops', 'admin') || hasLevel('companies', 'admin');
  const canFreezeDepartments = hasLevel('budget_ops', 'admin') || hasLevel('departments', 'admin');
  const [year, setYear] = React.useState<number>(years[1] ?? years[0] ?? new Date().getFullYear());
  const [selectedScopes, setSelectedScopes] = React.useState<FreezeScope[]>([]);
  const [result, setResult] = React.useState<{ ok: boolean; message: string } | null>(null);
  const queryClient = useQueryClient();

  const { data, isLoading, isFetching, error } = useFreezeState(year);

  const onDone = (message: string) => (res: FreezeStateResponse) => {
    queryClient.setQueryData(['freeze-state', year], res);
    setResult({ ok: true, message });
  };
  const freezeMutation = useMutation({
    mutationFn: async (targets: FreezeTarget[]) => freezeTargets(year, targets),
    onSuccess: onDone(t('admin.freeze.frozenSuccessfully')),
    onError: (err: unknown) => setResult({ ok: false, message: getApiErrorMessage(err, t, t('admin.freeze.unableToFreeze')) }),
  });
  const unfreezeMutation = useMutation({
    mutationFn: async (targets: FreezeTarget[]) => unfreezeTargets(year, targets),
    onSuccess: onDone(t('admin.freeze.unfrozenSuccessfully')),
    onError: (err: unknown) => setResult({ ok: false, message: getApiErrorMessage(err, t, t('admin.freeze.unableToUnfreeze')) }),
  });

  const toggleScope = (scope: FreezeScope) => (event: React.ChangeEvent<HTMLInputElement>) => {
    setResult(null);
    setSelectedScopes((prev) => {
      if (event.target.checked) {
        return prev.includes(scope) ? prev : [...prev, scope];
      }
      return prev.filter((s) => s !== scope);
    });
  };

  const scopes = data?.summary?.scopes;
  // A freeze sends the checked scopes still open, an unfreeze those still frozen: the others stay as they are.
  const isFrozen = (scope: FreezeScope) => (scope === 'companies' ? scopes?.companies : scopes?.departments)?.frozen === true;
  const toFreeze = selectedScopes.filter((scope) => !isFrozen(scope));
  const toUnfreeze = selectedScopes.filter(isFrozen);
  const targets = (list: FreezeScope[]): FreezeTarget[] => list.map((scope) => ({ scope }));
  // The refusal is written beside the pill by `onError`: the promise is not left rejected.
  const run = (mutation: typeof freezeMutation, list: FreezeScope[]) => () => mutation.mutateAsync(targets(list)).then(() => undefined, () => undefined);

  const statusOf = (info: ScopeState) => {
    if (!info?.frozen) return t('admin.freeze.editable');
    if (info.frozenByName && info.frozenAt) {
      return t('admin.freeze.frozenBy', {
        name: info.frozenByName,
        date: formatShortDate(info.frozenAt, locale, { year: 'always' }),
      });
    }
    return t('admin.freeze.frozen');
  };

  const busy = freezeMutation.isPending || unfreezeMutation.isPending;
  const unavailable = busy || isLoading || isFetching || !data;
  const canFreeze: Record<string, boolean> = { companies: canFreezeCompanies, departments: canFreezeDepartments };
  const both = toFreeze.length === 2;
  const confirmTitle = both
    ? t('admin.freeze.confirmBoth', { year })
    : toFreeze[0] === 'departments'
      ? t('admin.freeze.confirmDepartments', { year })
      : t('admin.freeze.confirmCompanies', { year });

  return (
    <SettingsPage title={t('admin.freeze.title')} history={<SettingsHistoryButton pageId="budget.master-data-freeze" />}>
      <OperationPanel
        options={
          <>
            <ReportFilter label={t('shared.fields.year')} width={120}>
              <TextField
                select
                size="small"
                value={year}
                onChange={(e) => { setYear(Number(e.target.value)); setResult(null); }}
                SelectProps={{ MenuProps: reportFilterMenuProps }}
                inputProps={{ 'aria-label': t('shared.fields.year') }}
                sx={reportFilterSelectSx}
              >
                {years.map((y) => (
                  <MenuItem key={y} value={y} sx={drawerMenuItemSx}>{y}</MenuItem>
                ))}
              </TextField>
            </ReportFilter>
            <ReportFilter label={t('admin.copy.dataSources')} width={0}>
              <FormGroup row>
                {MASTER_SCOPES.map((scope) => (
                  <FormControlLabel
                    key={scope}
                    control={(
                      <Checkbox
                        size="small"
                        checked={selectedScopes.includes(scope)}
                        onChange={toggleScope(scope)}
                        disabled={!canFreeze[scope]}
                      />
                    )}
                    label={scope === 'companies' ? t('admin.freeze.scopeCompanies') : t('admin.freeze.scopeDepartments')}
                    sx={{ '& .MuiFormControlLabel-label': { fontSize: 13 } }}
                  />
                ))}
              </FormGroup>
            </ReportFilter>
          </>
        }
        // Another year may load: the options stay.
        notices={error ? <Alert severity="error">{t('admin.freeze.loadError')}</Alert> : undefined}
        stats={scopes ? [
          { label: t('admin.freeze.companiesMetrics'), value: statusOf(scopes.companies) },
          { label: t('admin.freeze.departmentsMetrics'), value: statusOf(scopes.departments) },
        ] : undefined}
        secondaryActions={(
          <Button variant="action" onClick={run(unfreezeMutation, toUnfreeze)} disabled={unavailable || toUnfreeze.length === 0}>
            {unfreezeMutation.isPending ? t('admin.freeze.unfreezingBtn') : t('admin.freeze.unfreezeBtn')}
          </Button>
        )}
        action={{
          label: t('admin.freeze.freezeBtn'),
          busyLabel: t('admin.freeze.freezingBtn'),
          // Reversible: the unfreeze puts it back.
          intent: 'primary',
          busy: freezeMutation.isPending,
          disabled: unavailable || toFreeze.length === 0,
          confirm: {
            title: confirmTitle,
            message: t('admin.freeze.confirmMessage'),
            cancelLabel: t('common:buttons.cancel'),
          },
          onRun: run(freezeMutation, toFreeze),
        }}
        result={result}
      />
    </SettingsPage>
  );
}
