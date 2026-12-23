import React from 'react';
import { Box, Stack } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { KanapDialog } from '../../../../components/design';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import type { EnvironmentGap, InterfaceSharingChangePreview } from '../../../../api/endpoints/interfaceChanges';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { applyChange, previewChange } from '../interface-flow/flow';
import type { Outcome } from '../interface-flow/useLiveSave';
import { deploymentText, gapKeys, instanceLabel, legText, runnerText } from './labels';
import { binding, form, ownerKey, ui } from './model';
import { TreatmentDetails } from './TreatmentFields';
import type { DiagramData, Edit, Runner, ScopeChange, SourceChoice, Treatment } from './types';

type Effect = {
  gaps?:
    | { created: EnvironmentGap[]; changed: EnvironmentGap[]; removed: EnvironmentGap[] }
    | Array<{ interface_instance_id: string; gaps: EnvironmentGap[] }>;
  fingerprint: string;
  requires_confirmation: boolean;
  scope?: ScopeChange[] | InterfaceSharingChangePreview['scope'];
  blockers: Array<{ code: string; params?: Record<string, unknown> }>;
  treatments?: Treatment[];
  removed_treatments?: Treatment[];
  reuses?: Array<{ before?: Treatment; after: Treatment }>;
  differences?: Array<{ field: string; before: string | null; after: string | null }>;
  /** The places of a job the differences name, by id. */
  runners?: Record<string, Runner>;
  removes: Array<{ table: string }>;
  links_to_check?: unknown[];
  mapping_rules?: { applicable: { title: string }[]; inapplicable: { title: string }[] };
};
type Pending = {
  command: { operation: string; change: Edit; sources: SourceChoice[]; scope?: ScopeChange[] };
  effect: Effect;
  connection?: string;
  settle?: (outcome: Outcome) => void;
};
const names: Record<string, string> = {
  source_endpoint: binding + 'sourceEndpoint',
  target_endpoint: binding + 'targetEndpoint',
  env_job_name: form + 'job',
  job_runner: form + 'runner',
  produced_format: form + 'format',
  result_name: form + 'result',
  authentication_mode: binding + 'authMode',
  env_notes: binding + 'notes',
  monitoring_url: binding + 'monitoringUrl',
  trigger_details: binding + 'triggerDetails',
  source_instance_id: form + 'source',
  target_instance_id: form + 'target',
  integration_tool_application_id: binding + 'integrationTool',
};

export function useTreatmentChange(
  data: DiagramData | undefined,
  onDone: (id?: string) => void,
  blockers: Record<string, string>,
  /** Reads again after a change of a window that stays open. */
  onWritten?: () => Promise<unknown>,
) {
  const { t } = useTranslation(['it', 'common', 'errors']);
  const [pending, setPending] = React.useState<Pending>();
  const [error, setError] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const locked = React.useRef(false);
  /** The two instances a change would leave alike: the one being edited or added, then the others by name. */
  const duplicated = (change: Edit, params: Record<string, unknown> = {}) => {
    const [first, second] = [params.instance, params.twin].map((id) => {
      const row = data?.instances.find((one) => one.id === id);
      const edited = row ? row.id === change.interface_instance_id || row.usages.some((u) => u.id === change.interface_binding_id)
        : !!id && change.operation === 'create_instance';
      return { edited, name: edited ? t(ui + 'thisInstance') : row && instanceLabel(t, row, data!.instances) };
    }).sort((a, b) => Number(b.edited) - Number(a.edited));
    return first.name && second.name ? { first: first.name, second: second.name } : null;
  };
  const submit = async (
    change: Edit,
    sources: SourceChoice[] = [],
    connection?: string,
    scope?: ScopeChange[],
    confirmed?: Effect,
    settle?: (outcome: Outcome) => void,
  ) => {
    const refuse = (message: string) => (settle ? settle({ error: message }) : setError(message));
    if (locked.current) {
      settle?.({ error: t('components.interfaceChanges.failed') });
      return;
    }
    locked.current = true;
    // A window that stays open shows its own state and locks nothing.
    setSaving(!settle || !!confirmed);
    setError('');
    const command = { operation: 'edit_instance', change, sources, ...(scope && { scope }) };
    try {
      const effect = confirmed ?? (await previewChange<Effect>(command));
      const blocker = effect.blockers[0];
      if (blocker) {
        setPending(undefined);
        const pair = blocker.code === 'INTERFACE_INSTANCE_DUPLICATE_PATH' && duplicated(change, blocker.params);
        refuse(
          pair ? t(ui + 'blockers.duplicatePair', pair) : t(blockers[blocker.code] ? ui + 'blockers.' + blockers[blocker.code] : 'errors:' + blocker.code, {
            defaultValue: t('components.interfaceChanges.failed'),
          }),
        );
        return;
      }
      // Choosing a known result explicitly confirms a new use. Ask again only
      // if the server found other effects or the result has changed meanwhile.
      const reviewed =
        !(Array.isArray(effect.scope) && effect.scope.length) &&
        change.operation === 'create_instance' &&
        effect.reuses?.length &&
        !Array.isArray(effect.gaps) &&
        !effect.gaps?.created.length &&
        !effect.gaps?.changed.length &&
        effect.reuses.every(
          (r) =>
            !r.before &&
            data?.treatments.some((o) => ownerKey(o) === ownerKey(r.after) && JSON.stringify(o) === JSON.stringify(r.after)),
        );
      if (!confirmed && !reviewed && (effect.requires_confirmation || change.operation.startsWith('delete_'))) {
        setPending({ command, effect, connection, settle });
        return;
      }
      const result = await applyChange(command, effect.fingerprint);
      setPending(undefined);
      if (settle) {
        await onWritten?.();
        settle('saved');
      } else onDone(change.operation === 'create_instance' ? result.data?.id : undefined);
    } catch (failure) {
      const current = (failure as { response?: { status?: number; data?: { preview?: Effect } } }).response;
      const next = current?.data?.preview;
      if (current?.status === 409 && next?.fingerprint && !next.blockers?.length) {
        setPending({ command, effect: next, connection, settle });
        setError(t(ui + 'changedMeanwhile'));
        return;
      }
      setPending(undefined);
      refuse(getApiErrorMessage(failure, t, t('components.interfaceChanges.failed')));
    } finally {
      locked.current = false;
      setSaving(false);
    }
  };
  /** A change of a window that stays open: its outcome goes back to it, after the confirmation when there is one. */
  const write = (change: Edit, sources: SourceChoice[] = []) =>
    new Promise<Outcome>((settle) => void submit(change, sources, undefined, undefined, undefined, settle));
  if (!data) return { submit, write, saving, dialog: null };
  const display = (field: string, value: string | null) => {
    if (!value) return '∅';
    if (field === 'job_runner') return effect?.runners?.[value] ? runnerText(t, effect.runners[value]) : t('workspace.interface.exchange.unknown');
    if (!field.endsWith('_id')) return value;
    const d = data.deployments.find((d) => d.id === value);
    return d
      ? deploymentText(t, d.application_name, d)
      : data.middleware.find((a) => a.id === value)?.name || t('workspace.interface.exchange.unknown');
  };
  const effect = pending?.effect;
  const op = pending?.command.change.operation ?? '';
  const command = pending?.command.change;
  const instance = data.instances.find(
    (p) => p.id === command?.interface_instance_id || p.usages.some((u) => u.id === command?.interface_binding_id),
  );
  const local = effect?.removes.filter((item) => item.table === 'interface_connection_links').length;
  // Sharing reports affected owners in an object. Only instance edits return branch decisions.
  const decisions = Array.isArray(effect?.scope) ? effect.scope : [];
  const scope = effect?.gaps;
  const gapsFor = (key: EnvironmentGap['change']) =>
    Array.isArray(scope) ? scope.flatMap((group) => group.gaps.filter((g) => g.change === key)) : scope?.[key];
  const remove = op.startsWith('delete_');
  const rules = effect?.mapping_rules;
  // Bringing a leg back into the instance changes nothing else: the window says that.
  const restores = op === 'update_instance' && decisions.length > 0 && decisions.every((d) => !d.excluded);
  const title = op === 'detach_binding' ? t(form + 'detach') : remove ? t('common:buttons.remove') : t(form + (restores ? 'restore' : 'review'));
  const reset = () => {
    if (!saving) {
      pending?.settle?.('dropped');
      setPending(undefined);
      setError('');
    }
  };
  const dialog = (effect || error) && (
    <KanapDialog
      open
      title={title}
      onClose={reset}
      onSave={() =>
        pending &&
        submit(pending.command.change, pending.command.sources, pending.connection, pending.command.scope, pending.effect, pending.settle)
      }
      showSave={!!effect}
      saveLabel={t(remove ? 'common:buttons.remove' : 'common:buttons.save')}
      saveVariant={remove ? 'action-danger' : 'action-primary'}
      saveLoading={saving}
      cancelLabel={t('common:buttons.back')}
    >
      <Stack spacing={1.5} sx={{ fontSize: 13, overflowWrap: 'anywhere' }}>
        {instance && <Box>{instanceLabel(t, instance, data.instances)}</Box>}
        {instance && op === 'reclassify_instance' && (
          <Box>
            {t(ui + 'environmentChange', {
              from: environmentLabel(t, instance.environment),
              to: environmentLabel(t, String(command?.environment)),
            })}
          </Box>
        )}
        {decisions.length > 0 && op === 'create_instance' && (
          <Box>{[environmentLabel(t, String(command?.environment)), command?.name].filter(Boolean).join(' · ')}</Box>
        )}
        {decisions.map(({ leg_id, excluded }) => {
          const leg = data.legs.find((l) => l.id === leg_id);
          return (
            <Box key={leg_id}>
              {[leg && legText(t, leg), t(form + (excluded ? 'outOfScope' : 'later'))].filter(Boolean).join(' · ')}
            </Box>
          );
        })}
        {error && <Box role="alert">{error}</Box>}
        {effect?.differences
          ?.filter((d, i, a) => a.findIndex((v) => v.field === d.field) === i)
          .map((d) => (
            <Box key={d.field}>
              {t(names[d.field] ?? form + 'processing')} · {display(d.field, d.before)} → {display(d.field, d.after)}
            </Box>
          ))}
        {op === 'detach_binding' && <Box>{t(form + 'detached')}</Box>}
        {op === 'create_shared_link' && (
          <Box>
            {t(form + 'addLink')} · {pending?.connection}
          </Box>
        )}
        {op === 'delete_shared_link' && (
          <Box>
            {t(form + 'removeLink')} · {pending?.connection}
          </Box>
        )}
        {effect?.treatments?.map((o, i) => (
          <TreatmentDetails key={i} data={data} owner={o} />
        ))}
        {effect?.reuses?.map((r, i) => (
          <Stack key={i} spacing={0.75}>
            {r.before && (
              <>
                <Box>{t(form + 'replaced')}</Box>
                <TreatmentDetails data={data} owner={r.before} />
              </>
            )}
            <Box>{t(form + 'reused')}</Box>
            <TreatmentDetails data={data} owner={r.after} />
          </Stack>
        ))}
        {!!effect?.removes.some((r) => r.table === 'interface_bindings') && (
          <Box>{t(ui + 'bindingsRemoved', { count: effect.removes.filter((r) => r.table === 'interface_bindings').length })}</Box>
        )}
        {effect?.removed_treatments?.map((o, i) => (
          <TreatmentDetails key={i} data={data} owner={o} />
        ))}
        {!!local && <Box>{t(ui + 'linksRemoved', { count: local })}</Box>}
        {!!effect?.removes.some((r) => r.table === 'interface_instances') && <Box>{t(form + 'removeInstance')}</Box>}
        {!!effect?.links_to_check?.length && <Box>{t(form + 'reviewLinks')}</Box>}
        {(['created', 'changed', 'removed'] as const).map((key) => {
          const gaps = gapsFor(key);
          if (!gaps?.length) return null;
          return (
            <Box key={key}>
              {t(ui + 'gaps.' + key)}
              {gaps.map((gap) => {
                const leg = gap.after ?? gap.before!;
                const usage = effect?.treatments?.flatMap((o) => o.usages).find((u) => u.id === gap.binding_id);
                const attachment =
                  gap.after && typeof command?.environment === 'string'
                    ? command.environment
                    : (usage?.environment ?? instance?.environment);
                const notes = gapKeys(leg, attachment ?? 'prod').map((k) => t('components.interfacePath.gaps.' + k));
                return (
                  <Box key={gap.binding_id}>
                    {usage &&
                      [usage.interface_reference, usage.interface_name, usage.instance_name].filter(Boolean).join(' · ') + ' · '}
                    {display('source_instance_id', leg.source_instance_id)} →{' '}
                    {display('target_instance_id', leg.target_instance_id)}
                    {notes.length > 0 && ' · ' + notes.join(' · ')}
                  </Box>
                );
              })}
            </Box>
          );
        })}
        {!!rules?.applicable.length && (
          <Box>{t(ui + 'rulesApplicable', { names: rules.applicable.map((r) => r.title).join(', ') })}</Box>
        )}
        {!!rules?.inapplicable.length && (
          <Box>{t(ui + 'rulesInapplicable', { names: rules.inapplicable.map((r) => r.title).join(', ') })}</Box>
        )}
      </Stack>
    </KanapDialog>
  );
  return { submit, write, saving, dialog };
}
