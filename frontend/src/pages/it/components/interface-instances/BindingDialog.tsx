import React from 'react';
import { Box, Button } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { InterfaceBindingValues, InterfaceInstanceCommand } from '../../../../api/endpoints/interfaceChanges';
import { KanapDialog } from '../../../../components/design';
import InterfacePath from '../../../../components/interface-changes/InterfacePath';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { offeredCatalogOptions } from '../../../../utils/catalogOffered';
import BindingValuesFields from './BindingValuesFields';
import DeploymentPairFields, { useLegChoices } from './DeploymentPairFields';
import { StatusText } from './InstanceSummary';
import type { InterfaceLegRow } from './InterfaceInstancesMatrix';
import { pathOf, usageEnds } from './labels';
import UsageSummary from './UsageSummary';
import type { BindingEnds, InstanceUsage, InterfaceInstanceRow } from './types';

type Field = keyof InterfaceBindingValues;
export type BindingCommand = Extract<InterfaceInstanceCommand, { operation: 'create_binding' | 'update_binding' | 'delete_binding' }>;

export type BindingDialogProps = {
  interfaceId: string;
  instance: InterfaceInstanceRow;
  leg: InterfaceLegRow;
  /** The route's legs in order: the path shown runs through them. */
  legs: InterfaceLegRow[];
  /** The cell's binding; null for an empty cell. */
  usage: InstanceUsage | null;
  title: string;
  roleLabel: (role: string) => string;
  saving: boolean;
  /** A binding written at once, with the ends it names; `delete_binding` goes through its preview. */
  onSave: (command: BindingCommand, ends: BindingEnds) => void;
  onRemove: (command: BindingCommand) => void;
  onClose: () => void;
  /** The sharing gestures of the cell, beside its own: an action at the left of the footer, a section of a shared cell's view. */
  extraActions?: React.ReactNode;
  extraContent?: React.ReactNode;
};

/**
 * One cell of an instance: an empty one gets its binding, a private one its deployments and technical
 * values (only the fields changed are sent) or its removal, a shared one is only shown, with what it shares.
 * Nothing closes it while its write runs; a refusal or a preview leaves it as it was.
 */
export default function BindingDialog({ interfaceId, instance, leg, legs, usage, title, roleLabel, saving, onSave, onRemove, onClose, extraActions, extraContent }: BindingDialogProps) {
  const { t } = useTranslation(['it', 'common']);
  const { byField } = useItOpsEnumOptions();
  const statuses = offeredCatalogOptions(byField.lifecycleStatus || []);
  // A new binding shows the status it is written with.
  const held: InterfaceBindingValues = usage ?? { status: (statuses.find((option) => option.code === 'proposed') ?? statuses[0])?.code };
  const stored = usage ? usageEnds(usage) : { source: null, target: null };
  const [ends, setEnds] = React.useState<BindingEnds>(stored);
  const [changes, setChanges] = React.useState<Partial<Record<Field, string>>>({});
  const shared = !!usage?.shared_config_id;
  const choices = useLegChoices(interfaceId, shared ? null : leg.id, instance.environment, instance.id);
  const value = (field: Field) => changes[field] ?? held[field] ?? '';
  const values = Object.fromEntries(Object.entries(changes)
    .filter(([field, next]) => (next || null) !== (held[field as Field] ?? null)).map(([field, next]) => [field, next || null]));
  const moved = (['source', 'target'] as const).filter((side) => ends[side] && ends[side]!.id !== stored[side]?.id);
  const path = pathOf(legs, (legId) => (legId === leg.id ? ends : (() => {
    const other = instance.usages.find((row) => row.interface_leg_id === legId);
    return other ? usageEnds(other) : null;
  })()), instance.environment);
  // The middleware applications the cell may use: the integration tool is one of them.
  const relays = [...(leg.from_role === 'middleware' ? choices.query.data?.source ?? [] : []), ...(leg.to_role === 'middleware' ? choices.query.data?.target ?? [] : [])];
  const tools = new Map(relays.map((end) => [end.application_id, end.application_name ?? '']));
  if (usage?.integration_tool_application_id && !tools.has(usage.integration_tool_application_id)) {
    tools.set(usage.integration_tool_application_id, usage.integration_tool_application_name ?? '');
  }

  const save = () => {
    if (!usage) {
      onSave({ operation: 'create_binding', interface_instance_id: instance.id, interface_leg_id: leg.id,
        source_instance_id: ends.source!.id, target_instance_id: ends.target!.id, ...values, ...(held.status ? { status: value('status') } : {}) }, ends);
      return;
    }
    onSave({ operation: 'update_binding', interface_binding_id: usage.id, ...values,
      ...Object.fromEntries(moved.map((side) => [`${side}_instance_id`, ends[side]!.id])) }, ends);
  };
  const unchanged = usage ? moved.length === 0 && Object.keys(values).length === 0 : !ends.source || !ends.target;

  return (
    <KanapDialog
      open title={title} onClose={() => { if (!saving) onClose(); }} disableEscapeKeyDown={saving} onSave={save}
      saveLabel={t('common:buttons.save')} saveDisabled={unchanged}
      saveLoading={saving} showSave={!shared} cancelLabel={shared ? t('common:buttons.close') : undefined}
      footerLeft={extraActions}
      secondaryActions={usage && !shared ? (
        <Button variant="action-danger" disabled={saving} onClick={() => onRemove({ operation: 'delete_binding', interface_binding_id: usage.id })}>
          {t('common:buttons.remove')}
        </Button>
      ) : undefined}
    >
      {shared ? (
        <Box>
          <StatusText code={usage!.status} />
          <UsageSummary usage={usage!} attachment={instance.environment} />
          {extraContent}
        </Box>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <DeploymentPairFields choices={choices} leg={leg} environment={instance.environment} value={ends} onChange={setEnds} roleLabel={roleLabel} />
          <InterfacePath {...path} />
          <BindingValuesFields held={held} value={value} jobName={leg.job_name}
            tools={[...tools].map(([id, name]) => ({ id, name }))}
            onChange={(field, next) => setChanges((prev) => ({ ...prev, [field]: next }))} />
        </Box>
      )}
    </KanapDialog>
  );
}
