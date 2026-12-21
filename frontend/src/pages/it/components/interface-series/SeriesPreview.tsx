import React from 'react';
import { Box, Typography } from '@mui/material';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import { useTranslation } from 'react-i18next';
import type { InterfaceChangeBlocker, InterfaceSeriesPreview, InterfaceSeriesRowOutcome } from '../../../../api/endpoints/interfaceChanges';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { gapKeys, instanceLabel } from '../interface-instances/labels';
import type { InterfaceInstanceRow } from '../interface-instances/types';

/** A row of the series as the screen names it: its two applications and its interface. */
export type SeriesRowNames = { source: string; target: string; interface: string };

export type SeriesPreviewProps = {
  preview: InterfaceSeriesPreview;
  rows: SeriesRowNames[];
  modelInstances: InterfaceInstanceRow[];
  blockerText: (blocker: InterfaceChangeBlocker) => React.ReactNode;
};

const textSx = { fontSize: 13 } as const;
const listSx = { m: 0, pl: 2.5, fontSize: 13 } as const;
const gapSx = { display: 'flex', alignItems: 'center', gap: 0.5, color: 'kanap.text.secondary' } as const;
/** The leg properties a completed interface takes from the half-interface, with the catalog that names their values. */
const LEG_FIELDS: Record<string, [string, Parameters<ReturnType<typeof useItOpsEnumOptions>['labelFor']>[0] | null]> = {
  trigger_type: ['triggerType', 'interfaceTriggerType'], integration_pattern: ['pattern', 'interfacePattern'],
  data_format: ['format', 'interfaceFormat'], job_name: ['jobName', null],
};
const NOT_COPIED = ['endpoints', 'transformation', 'mapping', 'network_links', 'dependencies'];
const SIGNALS: Record<string, string> = { INTERFACE_PATH_MISSING_RELAY: 'missingRelay', INTERFACE_INSTANCE_LABEL_AMBIGUOUS: 'sameName' };

/**
 * The preview of a series, row by row: what each row creates or completes, the real environments of
 * each binding and their gaps in words, what is left to complete, what is not copied, what changes on
 * an interface completed, and the row's blockers; then what the shared leg reaches. Counts come from
 * the preview; names from the screen's reads.
 */
export default function SeriesPreview({ preview, rows, modelInstances, blockerText }: SeriesPreviewProps) {
  const { t } = useTranslation(['it', 'common']);
  const { labelFor } = useItOpsEnumOptions();
  const base = 'workspace.interface.series.preview';
  const env = (value: string | null) => (value ? environmentLabel(t, value) : t('components.interfacePath.unknownEnvironment'));
  const keptLeg = legTypeLabel(t, preview.command.side === 'targets' ? 'extract' : 'load');
  const value = (field: string, raw: string | null) => {
    const catalog = LEG_FIELDS[field]?.[1];
    return raw == null ? t('common:selects.notSet') : (catalog && labelFor(catalog, raw)) || raw;
  };
  const items = (list: React.ReactNode[]) => list.length > 0 && <Box component="ul" sx={listSx}>{list}</Box>;

  const row = (outcome: InterfaceSeriesRowOutcome) => {
    const names = rows[outcome.row];
    if (!names) return null;
    const blockers = preview.blockers.filter((blocker) => blocker.params.row === outcome.row);
    const change = outcome.shared_leg_change;
    const notCopied = outcome.not_copied.filter((item) => NOT_COPIED.includes(item)).map((item) => t(`${base}.notCopiedItems.${item}`));
    return (
      <Box key={outcome.row} data-testid="series-preview-row" sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Typography sx={{ ...textSx, fontWeight: 500 }}>{t('workspace.interface.series.pair', names)}</Typography>
        <Typography sx={textSx}>{t(`${base}.${outcome.interface.created ? 'creates' : 'completes'}`, { name: names.interface })}</Typography>
        {outcome.instances.map((instance, k) => (
          <Box key={k}>
            <Typography sx={textSx}>
              {t(`${base}.${instance.created ? 'newInstance' : 'completedInstance'}`, { instance: [env(instance.environment), instance.name].filter(Boolean).join(' · ') })}
            </Typography>
            {items([
              ...instance.bindings.map((binding, n) => {
                const from = [binding.source_application_name, env(binding.source_environment)].filter(Boolean).join(' ');
                const to = [binding.target_application_name, env(binding.target_environment)].filter(Boolean).join(' ');
                const path = `${from} → ${to}`;
                return (
                  <li key={`b${n}`}>
                    {t(`${base}.binding`, { leg: legTypeLabel(t, binding.leg_type), path })}
                    {binding.treatment && ` · ${binding.treatment}`}
                    {binding.shared && ` · ${t(`${base}.shared`)}`}
                    {gapKeys(binding, instance.environment).map((key) => (
                      <Box key={key} sx={gapSx}><WarningAmberRoundedIcon aria-hidden sx={{ fontSize: 14, color: 'kanap.orange' }} />{t(`components.interfacePath.gaps.${key}`)}</Box>
                    ))}
                  </li>
                );
              }),
              ...(instance.excluded ?? []).map((name, n) => <li key={`e${n}`}>{t(`${base}.excluded`, {
                name: ['extract', 'load', 'direct', 'transform'].includes(name) ? legTypeLabel(t, name) : name,
              })}</li>),
              ...instance.signals.map((code) => <li key={code}>{t(`${base}.signals.${SIGNALS[code] ?? 'other'}`)}</li>),
            ])}
          </Box>
        ))}
        {change && change.differences.length > 0 && (
          <>
            <Typography sx={textSx}>{t(`${base}.replaced`, { leg: keptLeg, name: names.interface })}</Typography>
            {items(change.differences.map((item) => (
              <li key={item.field}>{t(`${base}.difference`, {
                field: LEG_FIELDS[item.field] ? t(`workspace.interface.flow.${LEG_FIELDS[item.field][0]}`) : t(`${base}.otherProperty`),
                before: value(item.field, item.before), after: value(item.field, item.after),
              })}</li>
            )))}
          </>
        )}
        {change && change.interface_instances.length > 0 && (
          <Typography sx={textSx}>{t(`${base}.instancesReached`, {
            count: change.interface_instances.length, name: names.interface, environments: [...new Set(change.interface_instances.map((item) => env(item.environment)))].join(', '),
          })}</Typography>
        )}
        {outcome.to_complete.length > 0 && <Typography sx={textSx}>{t(`${base}.toComplete`)}</Typography>}
        {items(outcome.to_complete.map((item, n) => (
          <li key={n}>{item.environment
            ? t(`${base}.toBind`, { instance: env(item.environment), leg: legTypeLabel(t, item.leg_type) })
            : t(`${base}.toDescribe`, { leg: legTypeLabel(t, item.leg_type) })}</li>
        )))}
        {notCopied.length > 0 && <Typography sx={{ ...textSx, color: 'kanap.text.secondary' }}>{t(`${base}.notCopied`, { items: notCopied.join(', ') })}</Typography>}
        {blockers.length > 0 && (
          <Box component="ul" role="alert" sx={{ ...listSx, color: 'kanap.danger' }}>
            {blockers.map((blocker, n) => <li key={n}>{blockerText(blocker)}</li>)}
          </Box>
        )}
      </Box>
    );
  };

  const shared = preview.shared_leg;
  const links = shared?.links_moved.reduce((sum, item) => sum + item.link_count, 0) ?? 0;
  const reached = (shared?.interface_instances ?? []).map((ref) => {
    const instance = modelInstances.find((item) => item.id === ref.id);
    return instance ? instanceLabel(t, instance, modelInstances) : env(ref.environment);
  });
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {shared && (
        <Box>
          <Typography sx={textSx}>{t(`${base}.${shared.promoted ? 'sharePromoted' : 'shareReused'}`, { leg: keptLeg })}</Typography>
          {items([
            shared.model_binding_ids.length > 0 && <li key="c">{t(`${base}.configurationsShared`, { count: shared.model_binding_ids.length })}</li>,
            reached.length > 0 && <li key="i">{t(`${base}.modelInstancesReached`, { count: reached.length, names: reached.join(', ') })}</li>,
            links > 0 && <li key="l">{t(`${base}.linksMoved`, { count: links })}</li>,
          ].filter(Boolean))}
        </Box>
      )}
      {preview.rows.map(row)}
    </Box>
  );
}
