import React from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import type { InterfaceSharingChangePreview, InterfaceSharingCommand } from '../../../../api/endpoints/interfaceChanges';
import { useAuth } from '../../../../auth/AuthContext';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import RecordHistoryButton from '../../../../components/history/RecordHistoryButton';
import InterfaceChangeDialog from '../../../../components/interface-changes/InterfaceChangeDialog';
import { useInterfaceChange } from '../../../../components/interface-changes/useInterfaceChange';
import { deploymentLabelFull } from '../../../../utils/deploymentLabel';
import { ScopeList, lineSx, listSx, usageGroups } from './SharingScope';
import {
  LEG_PROPERTIES, SHARED_LEGS_KEY, useSharedLeg, useSharedLegConfigurations, useSharedLegUsages, useSharingWords, type SharedLeg,
} from './sharedLegs';

/** The unused configurations a deletion removes, each by its two deployments, and their network links. */
function DeletedConfigurations({ definition, preview }: { definition: SharedLeg; preview: InterfaceSharingChangePreview }) {
  const words = useSharingWords();
  const { data = [] } = useSharedLegConfigurations(definition.id);
  const removed = new Set(preview.removes.filter((item) => item.table === 'interface_shared_configs').map((item) => item.id));
  const links = preview.removes.filter((item) => item.table === 'interface_connection_links').length;
  const [from, to] = definition.side === 'source'
    ? [definition.business_application, definition.middleware_application] : [definition.middleware_application, definition.business_application];
  const end = (deployment: (typeof data)[number]['source_deployment']) => (deployment ? deploymentLabelFull(words.t, deployment) : words.t('common:selects.notSet'));
  const rows = data.filter((row) => removed.has(row.id));
  return (
    <Stack spacing={1}>
      <Typography sx={lineSx}>{words.text('delete.deletes', { name: definition.name })}</Typography>
      {removed.size > 0 && (
        <Box>
          <Typography sx={{ ...lineSx, fontWeight: 500, mb: 0.5 }}>{words.text('delete.configurations', { count: removed.size })}</Typography>
          <Box component="ul" sx={listSx}>
            {rows.map((row) => (
              <li key={row.id}>
                {words.text('configurationPath', {
                  source: from.name, sourceDeployment: end(row.source_deployment), target: to.name, targetDeployment: end(row.target_deployment),
                })}
              </li>
            ))}
          </Box>
        </Box>
      )}
      {links > 0 && <Typography sx={lineSx}>{words.text('delete.links', { count: links })}</Typography>}
    </Stack>
  );
}

/**
 * The card of a half-interface, in a dialog: its side, applications and four properties, the
 * interfaces and instances that use it, its history, and its deletion for an administrator of the
 * module, offered only while no leg uses it. Readable by every reader of the interface. `onDeleted` also follows a
 * half-interface found gone or in use meanwhile: the caller reads again what it shows.
 */
export default function SharedLegDialog({ id, onClose, onDeleted }: { id: string | null; onClose: () => void; onDeleted: () => void }) {
  const words = useSharingWords();
  const { t, text } = words;
  const canDelete = useAuth().hasLevel('applications', 'admin');
  const queryClient = useQueryClient();
  const read = useSharedLeg(id);
  const definition = read.data;
  const usages = useSharedLegUsages(id);
  // A read still running or refused is said so: it never reads as "none".
  const gone = (read.error as { response?: { status?: number } } | null)?.response?.status === 404;
  const pending = (query: { isError: boolean }) => (gone && query === read
    ? <Typography role="status" sx={{ ...lineSx, color: 'kanap.text.secondary' }}>{text('gone')}</Typography>
    : query.isError
    ? <Typography role="alert" sx={{ ...lineSx, color: 'kanap.danger' }}>{t('common:messages.loadFailed')}</Typography>
    : <Typography role="status" sx={{ ...lineSx, color: 'kanap.text.secondary' }}>{t('common:status.loading')}</Typography>);
  const change = useInterfaceChange<InterfaceSharingCommand>(() => {
    onClose();
    onDeleted();
    // The card is still mounted until React commits the close. Don't refetch the deleted record or its children.
    queryClient.removeQueries({ queryKey: [SHARED_LEGS_KEY, id] });
    void queryClient.invalidateQueries({ queryKey: [SHARED_LEGS_KEY] });
  });
  // Gone, or used meanwhile: the card and its caller read again, once each time it is found.
  const inUse = change.blockers.some((blocker) => blocker.code === 'INTERFACE_SHARED_LEG_IN_USE');
  const deleted = React.useRef(onDeleted);
  React.useEffect(() => { deleted.current = onDeleted; });
  React.useEffect(() => {
    if (!gone && !inUse) return;
    if (inUse) void queryClient.invalidateQueries({ queryKey: [SHARED_LEGS_KEY, id] });
    deleted.current();
  }, [gone, inUse, id, queryClient]);

  return (
    <>
      <KanapDialog
        open={!!id}
        title={definition?.name ?? text('halfInterface')}
        subtitle={text('halfInterface')}
        titleAdornment={id && <RecordHistoryButton table="interface_shared_legs" recordId={id} />}
        onClose={onClose}
        onSave={onClose}
        showSave={false}
        cancelLabel={t('common:buttons.close')}
        secondaryActions={canDelete && definition?.leg_count === 0 && (
          <Button variant="action-danger" onClick={() => change.requestPreview({ operation: 'delete_shared_leg', shared_leg_id: definition.id })}>
            {t('common:buttons.delete')}
          </Button>
        )}
      >
        {!definition && pending(read)}
        {definition && (
          <Stack spacing={1.25}>
            <PropertyRow label={text('side')}>
              <Typography sx={lineSx}>{t(`it:workspace.interface.flow.${definition.side}`)}</Typography>
            </PropertyRow>
            <PropertyRow label={text('application')}>
              <Typography sx={lineSx}>{definition.business_application.name}</Typography>
            </PropertyRow>
            <PropertyRow label={t('it:workspace.interface.flow.middleware')}>
              <Typography sx={lineSx}>{definition.middleware_application.name}</Typography>
            </PropertyRow>
            {LEG_PROPERTIES.map(({ field }) => (
              <PropertyRow key={field} label={words.fieldName(field)}>
                <Typography sx={lineSx}>{words.value(field, definition[field])}</Typography>
              </PropertyRow>
            ))}
            <PropertyRow label={text('usages')}>
              {usages.data ? <ScopeList groups={usageGroups(words, usages.data)} empty={text('noUsage')} /> : pending(usages)}
            </PropertyRow>
          </Stack>
        )}
      </KanapDialog>
      {definition && (
        <InterfaceChangeDialog
          change={change}
          title={text('delete.title')}
          confirmLabel={t('common:buttons.delete')}
          confirmVariant="action-danger"
          renderEffects={(preview) => <DeletedConfigurations definition={definition} preview={preview} />}
          renderBlocker={words.blocker}
        />
      )}
    </>
  );
}
