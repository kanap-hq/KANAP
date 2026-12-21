import React from 'react';
import { Box, Button, Stack } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { KanapDialog } from '../../../../components/design';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../../utils/catalogOffered';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import MessagePanel from '../interface-flow/MessagePanel';
import TechnicalDetails from './TechnicalDetails';
import BindingValuesFields from './BindingValuesFields';
import ConfigurationChoice from './ConfigurationChoice';
import { deploymentText, instanceLabel, stepLabel, usageText } from './labels';
import { binding, candidates, ends, form, ownerOf, suggest } from './model';
import SharedConfigLinks, { BindingLinks } from './SharedConfigLinks';
import { Choice, Deployment, StatusField, TextValue } from './TreatmentFields';
import type { Cell, DiagramData, SourceChoice, Submit } from './types';

export default function TreatmentDialog({
  data,
  cell,
  onSave,
  onClose,
  saving,
  readOnly,
  onMapping,
  network,
  refresh,
}: {
  data: DiagramData;
  cell: Cell;
  onSave: Submit;
  onClose: () => void;
  saving: boolean;
  readOnly: boolean;
  onMapping?: (messageId: string) => void;
  network: boolean;
  refresh: () => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const { byField } = useItOpsEnumOptions();
  const { instance, usage, leg } = cell;
  const shared = usage?.shared_config_id;
  const held = usage && ownerOf(data, usage);
  // A copy can hold a shared configuration that nothing else uses yet: there is nothing to share or to part from.
  const several = !!shared && (held?.usages.length ?? 1) > 1;
  const local = leg.leg_type === 'transform';
  const options = (side: 'source' | 'target') => {
    const list = ends(data, leg, side, instance.environment, instance.restriction);
    const current = usage?.[`${side}_deployment`];
    if (current && !list.some((d) => d.id === current.id))
      list.unshift({
        ...current,
        application_name: side === 'source' ? usage!.source_application_name : usage!.target_application_name,
      });
    return list;
  };
  const [source, setSource] = React.useState(usage?.source_deployment?.id ?? suggest(options('source'), instance.environment));
  const [target, setTarget] = React.useState(usage?.target_deployment?.id ?? suggest(options('target'), instance.environment));
  const [status, setStatus] = React.useState(usage ? (usage.status ?? '') : 'active');
  const [patch, set] = React.useState<Record<string, string | null>>({});
  const [reuse, setReuse] = React.useState(false);
  const [linking, setLinking] = React.useState(false);
  const [choices, choose] = React.useState<Record<string, string>>({});
  const [external, setExternal] = React.useState(!!usage?.job_runner_label);
  const value = (key: string) =>
    key in patch ? (patch[key] ?? '') : ((usage?.[key as keyof typeof usage] as string | null) ?? '');
  const update = (key: string, next: string) => set({ ...patch, [key]: next || null });
  const selected = new Set([source, target, value('job_runner_instance_id')]);
  const runnerOptions = data.deployments
    .filter((d) => selected.has(d.id))
    .map((d) => ({ id: d.id, name: deploymentText(t, d.application_name, d) }));
  if (held?.runner && held.job_runner_instance_id && !runnerOptions.some((d) => d.id === held.job_runner_instance_id)) {
    runnerOptions.push({ id: held.job_runner_instance_id, name: held.runner.application_name });
  }
  const sources: SourceChoice[] = Object.values(choices)
    .filter(Boolean)
    .map((upstream_binding_id) => ({
      upstream_binding_id,
      output_binding_id: usage?.id ?? 'new:0',
    }));
  // These two choices stay local even when the job has been explicitly shared.
  const { trigger_type, integration_pattern, ...job } = patch;
  const settings = { ...(trigger_type && { trigger_type }), ...(integration_pattern && { integration_pattern }) };
  const technical = {
    ...job,
    ...(usage?.source_deployment?.id === source ? {} : { source_instance_id: source }),
    ...(usage?.target_deployment?.id === target ? {} : { target_instance_id: target }),
  };
  const changed = Object.keys(technical).length > 0;
  const localChange = !!usage && (!!trigger_type || !!integration_pattern || (usage.status ?? '') !== status || sources.length > 0);
  const locked = !!shared && localChange;
  const blocked = readOnly || linking || saving;
  const offers = candidates(data, leg, source, target, instance.id);
  const save = () => {
    if (!usage) {
      onSave(
        { operation: 'create_binding', interface_instance_id: instance.id, interface_leg_id: leg.id, ...technical, ...settings, status },
        sources,
      );
    } else if (shared && changed) {
      onSave({ operation: 'update_shared_config', shared_config_id: shared, ...technical });
    } else {
      onSave({ operation: 'update_binding', interface_binding_id: usage.id, ...technical, ...settings, ...(status && { status }) }, sources);
    }
  };
  const coverage = instance.coverage?.find((c) => c.output_binding_id === usage?.id);
  const branch = instance.deliveries?.find((d) => d.output_leg_id === leg.id && d.route !== 'direct');
  const from = instance.branches?.filter((b) => b.output_binding_id === usage?.id) ?? [];
  const title = [legTypeLabel(t, leg.leg_type), stepLabel(leg), instanceLabel(t, instance, data.instances)]
    .filter(Boolean)
    .join(' · ');
  const destinations = instance.usages.filter((row) =>
    instance.branches?.some(
      (b) =>
        b.output_binding_id === row.id && usage && (b.input_binding_id === usage.id || b.step_binding_ids.includes(usage.id)),
    ),
  );
  const busy = saving || linking;
  const disable = blocked || locked;
  return (
    <>
      <KanapDialog
        open
        title={title}
        subtitle={usage?.result_name || undefined}
        onClose={() => !busy && onClose()}
        onSave={save}
        cancelLabel={usage && leg.leg_type === 'direct' && data.messages && !localChange && !changed ? t('common:buttons.close') : undefined}
        showSave={!readOnly}
        saveLabel={t('common:buttons.save')}
        saveDisabled={
          !source || !target || (!localChange && !changed) || linking || (external && !value('job_runner_label').trim())
        }
        saveLoading={saving}
        footerLeft={
          !readOnly &&
          !usage &&
          !local &&
          !instance.usages.some((u) => u.interface_leg_id === leg.id) &&
          (leg.leg_type !== 'direct' || data.deliveries.length > 1) ? (
            <Button
              variant="action"
              disabled={busy}
              onClick={() =>
                onSave({ operation: 'update_instance', interface_instance_id: instance.id }, [], undefined, [
                  { leg_id: leg.id, excluded: true },
                ])
              }
            >
              {t(form + 'exclude')}
            </Button>
          ) : (
            usage &&
            !readOnly && (
              <Button
                variant="action-danger"
                disabled={busy || localChange || changed}
                onClick={() => onSave({ operation: 'delete_binding', interface_binding_id: usage.id })}
              >
                {t('common:buttons.remove')}
              </Button>
            )
          )
        }
      >
        <Stack spacing={1.5} sx={{ fontSize: 13 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} sx={{ '& > *': { flex: 1, minWidth: 0 } }}>
            <Deployment
              label={t(form + 'source')}
              value={source}
              options={options('source')}
              onChange={setSource}
              disabled={disable}
            />
            <Deployment
              label={t(form + 'target')}
              value={target}
              options={options('target')}
              onChange={setTarget}
              disabled={disable}
            />
          </Stack>
          {several && <Box sx={{ color: 'kanap.text.secondary' }}>{t(form + 'statusScope')}</Box>}
          <StatusField
            label={t(binding + 'status')}
            value={status}
            onChange={setStatus}
            disabled={blocked || (!!shared && changed)}
          />
          {branch &&
            [...branch.input_leg_ids, ...branch.step_leg_ids].map((id) => {
              const options = instance.usages.filter((u) => u.interface_leg_id === id);
              const current = from
                .flatMap((b) => [b.input_binding_id, ...b.step_binding_ids])
                .find((key) => options.some((o) => o.id === key));
              if (!options.length || (options.length === 1 && (current || !usage))) return null;
              return (
                <Choice
                  key={id}
                  label={t(form + 'fedBy')}
                  value={choices[id] ?? current ?? ''}
                  disabled={blocked || (!!shared && changed)}
                  options={options.map((u, i) => ({
                    id: u.id,
                    name: [u.effective_job_name, usageText(t, u), i + 1].filter(Boolean).join(' · '),
                  }))}
                  empty={!current ? t(form + 'later') : undefined}
                  onChange={(v) => choose({ ...choices, [id]: v })}
                />
              );
            })}
          {destinations.length > 1 && (
            <Box>
              {t(form + 'target')} ·{' '}
              {destinations.map((u) => deploymentText(t, u.target_application_name, u.target_deployment)).join(', ')}
            </Box>
          )}
          {coverage && !!coverage.companies.length && (
            <Box>
              {t(form + 'coverage')} · {coverage.companies.map((c) => c.name).join(', ')}
            </Box>
          )}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} sx={{ '& > *': { flex: 1, minWidth: 0 } }}>
            <TextValue
              label={t(form + 'job')}
              value={value('env_job_name')}
              placeholder={usage?.effective_job_name || leg.job_name || ''}
              disabled={disable}
              onChange={(v) => update('env_job_name', v)}
            />
            <Choice
              label={t(form + 'runner')}
              options={[...runnerOptions, { id: 'other', name: t(form + 'other') }]}
              value={external ? 'other' : value('job_runner_instance_id')}
              empty={t('workspace.interface.exchange.unknown')}
              disabled={disable}
              onChange={(v) => {
                setExternal(v === 'other');
                set({ ...patch, job_runner_instance_id: v && v !== 'other' ? v : null, job_runner_label: null });
              }}
            />
          </Stack>
          {external && (
            <TextValue
              label={t(form + 'executor')}
              value={value('job_runner_label')}
              disabled={disable}
              onChange={(v) => update('job_runner_label', v)}
            />
          )}
          {usage && leg.leg_type === 'direct' && data.messages &&
            <MessagePanel catalog={data.messages} interfaceId={data.id} outputId={leg.id} instanceId={instance.id}
              canManage={!readOnly} disabled={busy || changed || localChange}
              onOpen={onMapping && (id => { onClose(); onMapping(id); })} />}
          <TechnicalDetails network={network}>
            <Stack spacing={1} sx={{ pt: 1 }}>
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(150px,100%),1fr))', gap: 1 }}>
                <Choice label={t('workspace.interface.flow.triggerType')}
                  disabled={blocked || (!!shared && changed)}
                  value={value('trigger_type') || leg.trigger_type || ''}
                  options={offeredCatalogOptions(byField.interfaceTriggerType ?? [], usage?.trigger_type || leg.trigger_type)
                    .map(o => ({ id: o.code, name: catalogOptionLabel(o, t) }))}
                  onChange={v => update('trigger_type', v)} />
                {(!local || source !== target) && <>
                  <Choice label={t('workspace.interface.flow.pattern')}
                    disabled={blocked || (!!shared && changed)}
                    value={value('integration_pattern') || leg.integration_pattern || ''}
                    options={offeredCatalogOptions(byField.interfacePattern ?? [], usage?.integration_pattern || leg.integration_pattern)
                      .map(o => ({ id: o.code, name: catalogOptionLabel(o, t) }))}
                    onChange={v => update('integration_pattern', v)} />
                  <Choice label={t(form + 'format')}
                    disabled={disable}
                    value={value('produced_format') || leg.data_format}
                    options={offeredCatalogOptions(byField.interfaceFormat, usage?.data_format || leg.data_format)
                      .map(o => ({ id: o.code, name: catalogOptionLabel(o, t) }))}
                    onChange={v => set({
                      ...patch, produced_format: v,
                      env_job_name: value('env_job_name') || usage?.effective_job_name || leg.job_name || null,
                    })} />
                </>}
              </Box>
              <BindingValuesFields
                held={usage ?? {}}
                readOnly={disable}
                detailOnly
                hideAddresses={local && source === target}
                value={value}
                onChange={update}
                jobName={leg.job_name}
                tools={data.middleware}
              />
              {usage &&
                (readOnly || shared ? (
                  <SharedConfigLinks
                    bindingId={usage.id}
                    owner={shared ? 'shared_config' : 'binding'}
                    busy={busy || changed || localChange}
                    onAdd={
                      shared && !readOnly
                        ? (o) =>
                            onSave({ operation: 'create_shared_link', shared_config_id: shared, connection_id: o.id }, [], o.name)
                        : undefined
                    }
                    onRemove={
                      shared && !readOnly
                        ? (l) =>
                            onSave({ operation: 'delete_shared_link', interface_connection_link_id: l.id }, [], l.connection.name)
                        : undefined
                    }
                  />
                ) : (
                  <BindingLinks bindingId={usage.id} busy={linking} setBusy={setLinking} onGone={refresh} />
                ))}
            </Stack>
          </TechnicalDetails>
          {several && (
            <Stack direction="row" alignItems="center" spacing={1}>
              <span>{t(form + 'uses', { count: held!.usages.length })}</span>
              {!readOnly && (
                <Button
                  variant="action"
                  disabled={busy || changed || localChange}
                  onClick={() => onSave({ operation: 'detach_binding', interface_binding_id: usage!.id })}
                >
                  {t(form + 'detach')}
                </Button>
              )}
            </Stack>
          )}
          {!!offers.length && !readOnly && (
            <Box>
              <Button variant="action" disabled={busy || (!!usage && (changed || localChange))} onClick={() => setReuse(true)}>
                {t(form + 'reuseAction')}
              </Button>
            </Box>
          )}
        </Stack>
      </KanapDialog>
      {reuse && (
        <ConfigurationChoice
          data={data}
          saving={saving}
          replace
          suggestions={[{ key: 0, title, options: offers }]}
          onBack={() => setReuse(false)}
          onChoose={(answers) => {
            const owner = answers.get(0)!;
            const ref = owner.shared_config_id
              ? { shared_config_id: owner.shared_config_id }
              : { source_binding_id: owner.source_binding_id };
            onSave(
              usage
                ? { operation: 'update_binding', interface_binding_id: usage.id, ...ref }
                : {
                    operation: 'create_binding',
                    interface_leg_id: leg.id,
                    interface_instance_id: instance.id,
                    status,
                    ...ref,
                  },
              sources,
            );
          }}
        />
      )}
    </>
  );
}
