import React from 'react';
import { useTranslation } from 'react-i18next';
import MultiChoiceField from '../../../components/fields/MultiChoiceField';
import {
  Box,
  Link,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import api from '../../../api';
import ApplicationSelect from '../../../components/fields/ApplicationSelect';
import { PropertyRow } from '../../../components/design';
import useItOpsEnumOptions from '../../../hooks/useItOpsEnumOptions';
import { drawerFieldValueSx, drawerMenuItemSx, drawerSelectSx } from '../../../theme/formSx';
import type {
  ApplicationOption,
  InterfaceDetail,
  InterfaceLeg,
} from '../components/interface-workspace/types';
import { legTypeLabel } from '../../../utils/interfaceLegType';
import { catalogOptionLabel } from '../../../utils/catalogOffered';
import { useInterfaceTargetModel } from '../../../config/useInterfaceTargetModel';
import LegSharingActions, { ReuseSuggestions, candidateFilters } from '../components/interface-sharing/LegSharingActions';
import SharedLegDialog from '../components/interface-sharing/SharedLegDialog';
import type { CandidateFilters, SharingLeg } from '../components/interface-sharing/sharedLegs';
import { visuallyHiddenSx } from '../../../components/design/FieldLabel';

type Props = {
  canManage: boolean;
  data: InterfaceDetail | null;
  onPatch: (patch: Partial<InterfaceDetail>) => Promise<void>;
  onReplaceLegs: (legs: InterfaceLeg[]) => Promise<void>;
  /** Fields Create found missing (`source`, `target` here): their labels turn red. */
  missingFields?: ReadonlySet<string>;
  /** Reads the interface again, after a sharing change. */
  onReload?: () => void;
};

function SectionHeader({ children }: { children: React.ReactNode }) {
  return (
    <Typography
      component="h2"
      sx={(theme) => ({
        m: 0,
        mb: 1,
        fontSize: 14,
        fontWeight: 500,
        color: theme.palette.kanap.text.primary,
      })}
    >
      {children}
    </Typography>
  );
}

export default function InterfaceFlowTab({
  canManage,
  data,
  onPatch,
  onReplaceLegs,
  missingFields,
  onReload,
}: Props) {
  const { t } = useTranslation(['it', 'common']);
  const { byField } = useItOpsEnumOptions();
  const disabled = !canManage;
  const legs = React.useMemo(() => (data?.legs || []) as SharingLeg[], [data?.legs]);
  // With the interface model, a leg may be shared: read only here, changed through its gestures.
  const sharing = useInterfaceTargetModel();
  const [openSharedLeg, setOpenSharedLeg] = React.useState<string | null>(null);
  const [reuse, setReuse] = React.useState<{ legId: string; filters: CandidateFilters } | null>(null);
  const gestures = sharing && canManage && !!data?.id;
  const sharedNameSx = { display: 'block', fontSize: 12, fontWeight: 400, textAlign: 'left', color: 'kanap.text.secondary', '&:hover': { color: 'kanap.teal' } } as const;
  const optionLabel = (options: Array<{ label: string; value: string }>, code: string) => options.find((item) => item.value === code)?.label ?? code;

  const { data: etlAppsData, isLoading: loadingEtlApps } = useQuery({
    queryKey: ['applications', 'select', 'etl-middleware'],
    queryFn: async () => {
      const params: Record<string, any> = { limit: 500, sort: 'name:ASC' };
      params.filters = JSON.stringify({ etl_enabled: { type: 'equals', filter: true } });
      const res = await api.get<{ items: ApplicationOption[] }>('/applications', { params });
      return res.data.items || [];
    },
  });

  const etlApps = React.useMemo(() => (etlAppsData || []) as ApplicationOption[], [etlAppsData]);

  const triggerTypeOptions = React.useMemo(() => {
    const list = byField.interfaceTriggerType || [];
    const base = list.filter((item) => !item.deprecated).map((item) => ({ label: item.label, value: item.code }));
    const usedCodes = new Set<string>(legs.map((leg) => leg.trigger_type).filter(Boolean) as string[]);
    const existing = new Set(base.map((item) => item.value));
    const extras: Array<{ label: string; value: string }> = [];
    for (const code of usedCodes) {
      if (!existing.has(code)) {
        const ref = list.find((item) => item.code === code);
        extras.push({ label: ref ? catalogOptionLabel(ref, t) : code, value: code });
      }
    }
    return [...base, ...extras];
  }, [byField.interfaceTriggerType, legs, t]);

  const patternOptions = React.useMemo(() => {
    const list = byField.interfacePattern || [];
    const base = list.filter((item) => !item.deprecated).map((item) => ({ label: item.label, value: item.code }));
    const usedCodes = new Set<string>(legs.map((leg) => leg.integration_pattern).filter(Boolean) as string[]);
    const existing = new Set(base.map((item) => item.value));
    const extras: Array<{ label: string; value: string }> = [];
    for (const code of usedCodes) {
      if (!existing.has(code)) {
        const ref = list.find((item) => item.code === code);
        extras.push({ label: ref ? catalogOptionLabel(ref, t) : code, value: code });
      }
    }
    return [...base, ...extras];
  }, [byField.interfacePattern, legs, t]);

  const formatOptions = React.useMemo(() => {
    const list = byField.interfaceFormat || [];
    const base = list.filter((item) => !item.deprecated).map((item) => ({ label: item.label, value: item.code }));
    const usedCodes = new Set<string>(legs.map((leg) => leg.data_format).filter(Boolean) as string[]);
    const existing = new Set(base.map((item) => item.value));
    const extras: Array<{ label: string; value: string }> = [];
    for (const code of usedCodes) {
      if (!existing.has(code)) {
        const ref = list.find((item) => item.code === code);
        extras.push({ label: ref ? catalogOptionLabel(ref, t) : code, value: code });
      }
    }
    return [...base, ...extras];
  }, [byField.interfaceFormat, legs, t]);

  const routeOptions = React.useMemo(() => [
    { label: t('it:enums.routeType.direct'), value: 'direct' },
    { label: t('it:enums.routeType.viaMiddleware'), value: 'via_middleware' },
  ], [t]);

  const getRoleLabel = (role: string) => {
    const normalized = String(role || '').toLowerCase();
    if (normalized === 'source') return data?.source_application_name || t('it:workspace.interface.flow.source');
    if (normalized === 'target') return data?.target_application_name || t('it:workspace.interface.flow.target');
    if (normalized === 'middleware') return t('it:workspace.interface.flow.middleware');
    return role || '';
  };

  const sharingCell = (leg: SharingLeg) => sharing && canManage && (
    <TableCell sx={{ whiteSpace: 'nowrap', width: 0 }}>
      {gestures && data && (
        <LegSharingActions
          leg={leg}
          intf={data}
          middlewareName={(id) => etlApps.find((app) => app.id === id)?.name}
          reuse={reuse?.legId === leg.id ? reuse.filters : null}
          onReuseClose={() => setReuse(null)}
          onApplied={() => onReload?.()}
        />
      )}
    </TableCell>
  );
  const filtersOf = (leg: SharingLeg) => (gestures && data ? candidateFilters(leg, data) : null);

  const handleLegChange = (legId: string, patch: Partial<InterfaceLeg>) => {
    const next = legs.map((leg) => (leg.id === legId ? { ...leg, ...patch } : leg));
    void onReplaceLegs(next);
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <Box sx={{ maxWidth: 820 }}>
        <SectionHeader>{t('it:workspace.interface.flow.logicalFlow')}</SectionHeader>
        <Stack spacing={1.25}>
          <PropertyRow label={t('it:workspace.interface.fields.sourceApplication')} required missing={!!missingFields?.has('source')} valueSx={{ maxWidth: 560 }}>
            <Box data-creation-field="source">
              <ApplicationSelect
                value={data?.source_application_id || null}
                onChange={(value) => void onPatch({ source_application_id: value || '' })}
                hideLabel
                label={t('it:workspace.interface.fields.sourceApplication')}
                textFieldSx={drawerFieldValueSx}
                placeholder={t('it:workspace.interface.fields.selectSource')}
                disabled={disabled}
              />
            </Box>
          </PropertyRow>
          <PropertyRow label={t('it:workspace.interface.fields.targetApplication')} required missing={!!missingFields?.has('target')} valueSx={{ maxWidth: 560 }}>
            <Box data-creation-field="target">
              <ApplicationSelect
                value={data?.target_application_id || null}
                onChange={(value) => void onPatch({ target_application_id: value || '' })}
                hideLabel
                label={t('it:workspace.interface.fields.targetApplication')}
                textFieldSx={drawerFieldValueSx}
                placeholder={t('it:workspace.interface.fields.selectTarget')}
                disabled={disabled}
              />
            </Box>
          </PropertyRow>
          <PropertyRow label={t('it:workspace.interface.fields.routeType')} valueSx={{ maxWidth: 280 }}>
            <TextField
              select
              value={data?.integration_route_type || 'direct'}
              onChange={(event) => {
                const value = event.target.value as 'direct' | 'via_middleware';
                void onPatch({
                  integration_route_type: value,
                  ...(value === 'direct' ? { middleware_application_ids: [] } : {}),
                });
              }}
              variant="standard"
              sx={drawerSelectSx}
              disabled={disabled}
            >
              {routeOptions.map((option) => (
                <MenuItem key={option.value} value={option.value} sx={drawerMenuItemSx}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
          </PropertyRow>
          {data?.integration_route_type === 'via_middleware' && (
            <PropertyRow label={t('it:workspace.interface.fields.middlewareApplications')} valueSx={{ maxWidth: 560 }}>
              <MultiChoiceField<(typeof etlApps)[number]>
                size="small"
                options={etlApps}
                value={etlApps.filter((app) => (data?.middleware_application_ids || []).includes(app.id))}
                onChange={(value) => {
                  void onPatch({ middleware_application_ids: value.map((item) => item.id) });
                }}
                getOptionLabel={(option) => option.name}
                getOptionKey={(option) => option.id}
                isOptionEqualToValue={(option, value) => option.id === value.id}
                loading={loadingEtlApps}
                sx={drawerFieldValueSx}
                placeholder={t('it:workspace.interface.fields.addMiddleware')}
                disabled={disabled}
              />
            </PropertyRow>
          )}
        </Stack>
      </Box>

      <Box>
        <SectionHeader>{t('it:workspace.interface.flow.legTemplate')}</SectionHeader>
        {legs.length === 0 ? (
          <Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>
            {t('it:workspace.interface.flow.noLegs')}
          </Typography>
        ) : (
          <Table size="small" sx={{ maxWidth: 1100 }}>
            <TableHead>
              <TableRow>
                <TableCell>{t('it:workspace.interface.flow.leg')}</TableCell>
                <TableCell>{t('it:workspace.interface.flow.fromTo')}</TableCell>
                <TableCell>{t('it:workspace.interface.flow.triggerType')}</TableCell>
                <TableCell>{t('it:workspace.interface.flow.pattern')}</TableCell>
                <TableCell>{t('it:workspace.interface.flow.format')}</TableCell>
                <TableCell>{t('it:workspace.interface.flow.jobName')}</TableCell>
                {sharing && canManage && <TableCell><Box component="span" sx={visuallyHiddenSx}>{t('it:components.interfaceSharing.actionsHeader')}</Box></TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {legs.map((leg) => sharing && leg.shared_leg_id ? (
                <TableRow key={leg.id}>
                  <TableCell sx={{ fontWeight: 500 }}>
                    {legTypeLabel(t, leg.leg_type)}
                    <Link component="button" type="button" underline="hover" onClick={() => setOpenSharedLeg(leg.shared_leg_id!)} sx={sharedNameSx}>
                      {t('it:components.interfaceSharing.halfInterfaceNamed', { name: leg.shared_leg_name })}
                    </Link>
                  </TableCell>
                  <TableCell>
                    {getRoleLabel(leg.from_role)} / {getRoleLabel(leg.to_role)}
                  </TableCell>
                  <TableCell>{optionLabel(triggerTypeOptions, leg.trigger_type)}</TableCell>
                  <TableCell>{optionLabel(patternOptions, leg.integration_pattern)}</TableCell>
                  <TableCell>{optionLabel(formatOptions, leg.data_format)}</TableCell>
                  <TableCell>{leg.job_name || t('common:selects.notSet')}</TableCell>
                  {sharingCell(leg)}
                </TableRow>
              ) : (
                <TableRow key={leg.id}>
                  <TableCell sx={{ fontWeight: 500 }}>
                    {legTypeLabel(t, leg.leg_type)}
                    {filtersOf(leg) && <ReuseSuggestions filters={filtersOf(leg)!} onOpen={(filters) => setReuse({ legId: leg.id, filters })} />}
                  </TableCell>
                  <TableCell>
                    {getRoleLabel(leg.from_role)} / {getRoleLabel(leg.to_role)}
                  </TableCell>
                  <TableCell>
                    <TextField
                      select
                      value={leg.trigger_type || ''}
                      onChange={(event) => handleLegChange(leg.id, { trigger_type: event.target.value })}
                      variant="standard"
                      sx={drawerSelectSx}
                      disabled={disabled}
                    >
                      {triggerTypeOptions.map((option) => (
                        <MenuItem key={option.value} value={option.value} sx={drawerMenuItemSx}>
                          {option.label}
                        </MenuItem>
                      ))}
                    </TextField>
                  </TableCell>
                  <TableCell>
                    <TextField
                      select
                      value={leg.integration_pattern || ''}
                      onChange={(event) => handleLegChange(leg.id, { integration_pattern: event.target.value })}
                      variant="standard"
                      sx={drawerSelectSx}
                      disabled={disabled}
                    >
                      {patternOptions.map((option) => (
                        <MenuItem key={option.value} value={option.value} sx={drawerMenuItemSx}>
                          {option.label}
                        </MenuItem>
                      ))}
                    </TextField>
                  </TableCell>
                  <TableCell>
                    <TextField
                      select
                      value={leg.data_format || ''}
                      onChange={(event) => handleLegChange(leg.id, { data_format: event.target.value })}
                      variant="standard"
                      sx={drawerSelectSx}
                      disabled={disabled}
                    >
                      {formatOptions.map((option) => (
                        <MenuItem key={option.value} value={option.value} sx={drawerMenuItemSx}>
                          {option.label}
                        </MenuItem>
                      ))}
                    </TextField>
                  </TableCell>
                  <TableCell>
                    <TextField
                      key={`${leg.id}:${leg.job_name || ''}`}
                      defaultValue={leg.job_name || ''}
                      onBlur={(event) => handleLegChange(leg.id, { job_name: event.target.value || null })}
                      variant="standard"
                      sx={drawerFieldValueSx}
                      placeholder={t('it:workspace.interface.flow.optional')}
                      disabled={disabled}
                    />
                  </TableCell>
                  {sharingCell(leg)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Box>
      {sharing && <SharedLegDialog id={openSharedLeg} onClose={() => setOpenSharedLeg(null)} onDeleted={() => onReload?.()} />}
    </Box>
  );
}
