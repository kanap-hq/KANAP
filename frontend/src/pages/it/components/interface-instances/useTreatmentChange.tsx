import React from 'react';
import { Box, Stack } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { LostJob } from '../../../../api/endpoints/interfaceChanges';
import LostJobs from './LostJobs';
import { KanapDialog } from '../../../../components/design';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import type { EnvironmentGap } from '../../../../api/endpoints/interfaceChanges';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { applyChange, previewChange } from '../interface-flow/flow';
import type { Outcome } from '../interface-flow/useLiveSave';
import { deploymentText, endsText, gapKeys, instanceLabel, legText } from './labels';
import { form, ui } from './model';
import type { DiagramData, Edit, ScopeChange, SourceChoice } from './types';

type Effect = {
  gaps?: { created: EnvironmentGap[]; changed: EnvironmentGap[]; removed: EnvironmentGap[] };
  fingerprint: string;
  requires_confirmation?: boolean;
  scope?: ScopeChange[];
  blockers?: Array<{ code: string; params?: Record<string, unknown> }>;
  /** The jobs that go with their settings. */
  lost_jobs?: LostJob[];
  removes?: Array<{ table: string }>;
  mapping_rules?: { applicable: { title: string }[]; inapplicable: { title: string }[] };
};
type Pending = {
  command: { change: Edit; sources?: SourceChoice[]; scope?: ScopeChange[] };
  effect: Effect;
  settle?: (outcome: Outcome) => void;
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
    // A job is changed for itself, whatever the flows that have it.
    const asked = { change, sources, scope };
    const command = change.operation === 'edit_job' ? { ...change, interface_id: data!.id }
      : { operation: 'edit_instance', change, sources, ...(scope && { scope }) };
    try {
      const effect = confirmed ?? (await previewChange<Effect>(command));
      const blocker = effect.blockers?.[0];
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
      // Taking a job away, with the step of the middleware that ran it, asks only when something goes for good.
      const asks = settle && change.operation === 'delete_binding' ? !!effect.lost_jobs?.length || effect.removes?.some((item) => item.table !== 'interface_bindings')
        : effect.requires_confirmation || !!effect.lost_jobs?.length || change.operation.startsWith('delete_');
      if (!confirmed && asks) {
        setPending({ command: asked, effect, settle });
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
        setPending({ command: asked, effect: next, settle });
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
    new Promise<Outcome>((settle) => void submit(change, sources, undefined, undefined, settle));
  if (!data) return { submit, write, saving, dialog: null };
  const deployment = (id: string) => {
    const d = data.deployments.find((one) => one.id === id);
    return d ? deploymentText(t, d.application_name, d) : t('workspace.interface.exchange.unknown');
  };
  const effect = pending?.effect;
  const op = pending?.command.change.operation ?? '';
  const command = pending?.command.change;
  const instance = data.instances.find(
    (p) => p.id === command?.interface_instance_id || p.usages.some((u) => u.id === command?.interface_binding_id),
  );
  const local = effect?.removes?.filter((item) => item.table === 'interface_connection_links').length;
  const removed = effect?.removes?.filter((item) => item.table === 'interface_bindings').length;
  // The flow removed, by its two ends: a step of the middleware has one deployment, which the window behind names.
  const gone = op === 'delete_binding' ? instance?.usages.find((u) => u.id === command?.interface_binding_id && u.leg_type !== 'transform') : undefined;
  const decisions = effect?.scope ?? [];
  const remove = op.startsWith('delete_');
  const rules = effect?.mapping_rules;
  // Bringing a leg back into the instance changes nothing else: the window says that.
  const restores = op === 'update_instance' && decisions.length > 0 && decisions.every((d) => !d.excluded);
  const title = remove ? t('common:buttons.remove') : t(form + (restores ? 'restore' : 'review'));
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
        submit(pending.command.change, pending.command.sources, pending.command.scope, pending.effect, pending.settle)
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
        {!pending?.settle && !!removed && <Box>{t(ui + 'bindingsRemoved', { count: removed })}</Box>}
        {gone && <Box>{endsText(t, gone)}</Box>}
        <LostJobs jobs={effect?.lost_jobs} />
        {!!local && <Box>{t(ui + 'linksRemoved', { count: local })}</Box>}
        {!!effect?.removes?.some((r) => r.table === 'interface_instances') && <Box>{t(form + 'removeInstance')}</Box>}
        {(['created', 'changed', 'removed'] as const).map((key) => {
          const gaps = effect?.gaps?.[key];
          if (!gaps?.length) return null;
          return (
            <Box key={key}>
              {t(ui + 'gaps.' + key)}
              {gaps.map((gap) => {
                const leg = gap.after ?? gap.before!;
                const attachment = typeof command?.environment === 'string' && gap.after ? command.environment : instance?.environment;
                const notes = gapKeys(leg, attachment ?? 'prod').map((k) => t('components.interfacePath.gaps.' + k));
                return (
                  <Box key={gap.binding_id}>
                    {deployment(leg.source_instance_id)} →{' '}
                    {deployment(leg.target_instance_id)}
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
