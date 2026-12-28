import React from 'react';
import { Button } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useAiCapabilities } from '../../../ai/useAiCapabilities';
import { inventoryApi, type InventoryGlpi, type InventorySummary } from '../../../api/endpoints/inventory';
import { WorkingLabel } from '../../../components/design';
import { useFeatures } from '../../../config/FeaturesContext';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDateTime } from '../../../lib/dateFormat';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { SourceText } from './importParts';
import { K, sourceText } from './inventoryText';

const GLPI_KEY = ['glpi-inventory'] as const;
const POLL_MS = 3000;

/** Whether the inventory of GLPI is read, and its last reading, followed while one runs. */
export function useGlpiInventory() {
  return useQuery({
    queryKey: GLPI_KEY,
    queryFn: inventoryApi.glpi,
    refetchInterval: (query) => (query.state.data?.last.status === 'running' ? POLL_MS : false),
  });
}

/** Whether this person has the card of GLPI, where its reading is turned on: it goes with the AI settings. */
function useGlpiCard(): boolean {
  const { config } = useFeatures();
  const capabilities = useAiCapabilities();
  return config.features.aiSettings && capabilities.data?.surfaces.settings.available === true;
}

/** Why nothing is read: where to turn it on, or who can. */
export function GlpiOff() {
  const { t } = useTranslation('it');
  return <>{t(`${K}glpi.${useGlpiCard() ? 'off' : 'offForAdmin'}`)}</>;
}

/** Reads GLPI, or leads to the setting that turns its reading on. */
export function GlpiReadButton({ glpi, onRefused }: { glpi: InventoryGlpi; onRefused: (message: string | null) => void }) {
  const { t } = useTranslation(['it', 'errors']);
  const queryClient = useQueryClient();
  const [asking, setAsking] = React.useState(false);
  const hasCard = useGlpiCard();
  if (!glpi.enabled && !hasCard) return null;
  if (!glpi.enabled) return <Button variant="action" component={RouterLink} to="/admin/integrations">{t('pages.netbox.actions.openSettings')}</Button>;
  const read = async () => {
    setAsking(true);
    onRefused(null);
    try {
      queryClient.setQueryData(GLPI_KEY, await inventoryApi.readGlpi());
    } catch (error) {
      onRefused(getApiErrorMessage(error, t, t(`${K}glpi.readFailed`)));
      void queryClient.invalidateQueries({ queryKey: GLPI_KEY });
    } finally {
      setAsking(false);
    }
  };
  const busy = asking || glpi.last.status === 'running';
  return (
    <Button variant="action" disabled={busy} aria-busy={busy || undefined} onClick={() => { void read(); }}>
      <WorkingLabel working={busy}>{t(`${K}glpi.read`)}</WorkingLabel>
    </Button>
  );
}

/** When GLPI was last read, what it held, and what that reading could not say. */
export function GlpiSourceLine({ glpi, read, held, aside }: { /** The machines left aside, with the way to take them back. */ aside?: React.ReactNode; glpi: InventoryGlpi; read: InventorySummary['sources'][number] | undefined; held: { servers: number; software: number } }) {
  const { t } = useTranslation(['it', 'errors']);
  const locale = useLocale();
  const { last } = glpi;
  const source = t(`${K}sources.glpi`);
  const lines = [
    read?.last_read_at
      ? sourceText(t, { source, date: formatShortDateTime(read.last_read_at, locale), ...held })
      : t(`${K}source.neverRead`, { source }),
    last.status === 'running' && t(`${K}glpi.running`),
    last.status === 'failure' && t(`${K}glpi.failed`, {
      date: formatShortDateTime(last.finished_at ?? last.started_at ?? '', locale),
      cause: t(`errors:${last.error_code ?? 'glpi_inventory_failed'}`),
    }),
    (last.applied ?? 0) > 0 && t(`${K}glpi.applied`, { count: last.applied ?? 0 }),
    ...last.notices.map(({ code, count }) => t(`${K}glpi.notices.${code}`, { count: count ?? 0 })),
  ];
  return (
    <SourceText status>
      {lines.filter(Boolean).map((line, index) => <div key={String(line)}>{line}{index === 0 && aside}</div>)}
      {/* Without a server, the empty list says it. */}
      {!glpi.enabled && read && <div><GlpiOff /></div>}
    </SourceText>
  );
}
