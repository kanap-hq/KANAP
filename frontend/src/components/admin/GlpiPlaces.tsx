import React from 'react';
import { Box, Typography } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { inventoryApi, type InventoryPlace, type InventorySiteAnswer } from '../../api/endpoints/inventory';
import { formatCount } from '../../i18n/formatters';
import { useLocale } from '../../i18n/useLocale';
import { More } from '../../pages/it/inventory/importParts';
import { INVENTORY_KEY } from '../../pages/it/inventory/useInventoryDecisions';
import { autosaveErrorMessage } from '../../hooks/useAutosave';
import { SaveStatus } from '../design/SaveStatus';
import LocationSelect from '../fields/LocationSelect';
import { useSettingsAutosave } from '../settings';

export const GLPI_PLACES_KEY = [...INVENTORY_KEY, 'places', 'glpi'] as const;
const SHOWN = 50;

const tableSx = (theme: Theme) => ({
  width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed',
  '& th': { p: '6px 8px', textAlign: 'left', fontSize: 12, fontWeight: 500, color: theme.palette.kanap.text.tertiary, borderBottom: `1px solid ${theme.palette.kanap.border.default}` },
  '& td': { p: '6px 8px', fontSize: 13, color: theme.palette.kanap.text.primary, overflowWrap: 'anywhere', borderBottom: `1px solid ${theme.palette.kanap.border.soft}` },
});

/** Where GLPI says the servers are, and the site each place is: found by its name, or said here. Each choice is saved at once. */
export default function GlpiPlaces({ items }: { items: readonly InventoryPlace[] }) {
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const locale = useLocale();
  const queryClient = useQueryClient();
  const autosave = useSettingsAutosave();
  const [shown, setShown] = React.useState(SHOWN);
  const choose = (place: string, site: InventorySiteAnswer | null) => autosave.choose(place, async () => {
    const answer = await inventoryApi.answerPlace(place, site);
    queryClient.setQueryData(GLPI_PLACES_KEY, answer);
    // The import shows the same servers.
    void queryClient.invalidateQueries({ queryKey: INVENTORY_KEY, predicate: ({ queryKey }) => queryKey[1] !== GLPI_PLACES_KEY[1] });
    return answer;
  });
  const refusal = items.map(({ place }) => autosave.errorOf(place)).find(Boolean) ?? autosave.error;
  const found = ({ place, site }: InventoryPlace) => {
    if (!site || site.from === 'place') return null;
    if (site.from === 'above') return t('aiAdmin.glpi.places.above', { place: site.at });
    return site.at === place ? t('aiAdmin.glpi.places.sameName') : t('aiAdmin.glpi.places.nameOf', { place: site.at });
  };
  return (
    <>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}><SaveStatus status={autosave.status} /></Box>
      {refusal ? <Typography role="alert" sx={{ mb: 1, fontSize: 12, color: 'kanap.danger' }}>{autosaveErrorMessage(refusal, t, t('aiAdmin.messages.saveFailed'))}</Typography> : null}
      <Box component="table" sx={tableSx}>
        <colgroup><col style={{ width: '46%' }} /><col style={{ width: '12%' }} /><col /></colgroup>
        <thead><tr><th>{t('aiAdmin.glpi.places.place')}</th><th>{t('aiAdmin.glpi.places.servers')}</th><th>{t('aiAdmin.glpi.places.location')}</th></tr></thead>
        <tbody>
          {items.slice(0, shown).map((item) => (
            <tr key={item.place}>
              <td>{item.place}</td>
              <td>{formatCount(item.servers, locale)}</td>
              <td>
                <LocationSelect
                  hideLabel
                  label={`${t('aiAdmin.glpi.places.location')}: ${item.place}`}
                  value={item.site?.id ?? null}
                  pending={item.site?.new_location}
                  helperText={found(item)}
                  // Emptied, a place goes back to the site found for it, if there is one.
                  onChange={(location) => { if (location || item.site?.from === 'place') choose(item.place, location ? { location_id: location } : null); }}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </Box>
      <More shown={Math.min(shown, items.length)} total={items.length} onMore={() => setShown(shown + SHOWN)} />
    </>
  );
}

/** Nothing before a reading that has places, nor for whoever does not manage the inventory. */
export function useGlpiPlaces(enabled: boolean): readonly InventoryPlace[] {
  const { data } = useQuery({ queryKey: GLPI_PLACES_KEY, queryFn: () => inventoryApi.places('glpi'), enabled });
  return enabled ? data?.items ?? [] : [];
}
