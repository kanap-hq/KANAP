import React from 'react';
import { Alert, TextField } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { inventoryApi, type InventoryNamedTarget, type InventorySoftware } from '../../../api/endpoints/inventory';
import { KanapDialog, PropertyRow } from '../../../components/design';
import MultiChoiceField from '../../../components/fields/MultiChoiceField';
import { drawerFieldValueSx } from '../../../theme/formSx';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { K } from './inventoryText';
import { ENVIRONMENTS } from './NewServersDialog';
import { INVENTORY_KEY } from './useInventoryDecisions';

/** The software read for their environments: a person rarely names more at once. */
const READ = 20;

/**
 * A software that is an application nobody has recorded: its record is created at once, with a
 * deployment in each environment its servers are in, so that Apply can assign them.
 */
export default function NewApplicationDialog({ rows, name: initial, editor, onCreated, onClose }: {
  rows: InventorySoftware[];
  name: string;
  editor: string | null;
  onCreated: (target: InventoryNamedTarget) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(['it', 'errors']);
  const queryClient = useQueryClient();
  const [name, setName] = React.useState(initial);
  const [chosen, setChosen] = React.useState<string[] | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // Kept when a deployment is refused: the next try goes on from there.
  const created = React.useRef<{ id: string; name: string; reference: string | null; environments: Set<string> } | null>(null);
  const ids = rows.slice(0, READ).map(({ id }) => id);
  const seen = useQuery({
    queryKey: [...INVENTORY_KEY, 'software-environments', ids],
    queryFn: async () => {
      const details = await Promise.all(ids.map((id) => inventoryApi.softwareDetail(id, { page: 1, limit: 50 })));
      const found = new Set(details.flatMap(({ installations }) => installations.items.map(({ server }) => server.environment)));
      return ENVIRONMENTS.map(({ value }) => value as string).filter((value) => found.has(value));
    },
  });
  const environments = chosen ?? (seen.data?.length ? seen.data : ['prod']);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      if (!created.current) {
        const { data } = await api.post<{ id: string; name: string; sequential_id?: string | null }>('/applications', { name: name.trim(), ...(editor ? { editor } : {}) });
        created.current = { id: data.id, name: data.name, reference: data.sequential_id ?? null, environments: new Set() };
      }
      const application = created.current;
      for (const environment of environments.filter((value) => !application.environments.has(value))) {
        await api.post(`/applications/${application.id}/deployments`, { environment });
        application.environments.add(environment);
      }
      void queryClient.invalidateQueries({ predicate: ({ queryKey }) => /^application/.test(String(queryKey[0])) });
      onCreated({ kind: 'application', id: application.id, reference: application.reference, name: application.name });
    } catch (failure) {
      setError(getApiErrorMessage(failure, t, t(`${K}newApplication.failed`)));
      setSaving(false);
    }
  };

  return (
    <KanapDialog
      open
      title={t(`${K}newApplication.title`)}
      onClose={onClose}
      onSave={save}
      saveLabel={t(`${K}newApplication.save`)}
      saveDisabled={!name.trim() || environments.length === 0 || seen.isLoading}
      saveLoading={saving}
    >
      {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
      <PropertyRow label={t(`${K}newApplication.name`)} required>
        <TextField
          variant="standard"
          fullWidth
          value={name}
          disabled={!!created.current}
          onChange={(event) => setName(event.target.value)}
          inputProps={{ 'aria-label': t(`${K}newApplication.name`), maxLength: 200 }}
        />
      </PropertyRow>
      <PropertyRow label={t(`${K}newApplication.environments`)} required hint={t(`${K}newApplication.environmentsHint`)}>
        <MultiChoiceField
          size="small"
          fullWidth
          sx={drawerFieldValueSx}
          options={ENVIRONMENTS}
          value={ENVIRONMENTS.filter(({ value }) => environments.includes(value))}
          onChange={(next) => setChosen(next.map(({ value }) => value))}
          getOptionLabel={({ labelKey }) => t(labelKey)}
          getOptionKey={({ value }) => value}
          ariaLabel={t(`${K}newApplication.environments`)}
        />
      </PropertyRow>
    </KanapDialog>
  );
}
