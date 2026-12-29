import React from 'react';
import { Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { inventoryApi, type InventoryPlace } from '../../api/endpoints/inventory';
import type { SettingsAutosave } from '../../components/settings';
import InfoHint from '../../components/workspace/InfoHint';
import { autosaveErrorMessage } from '../../hooks/useAutosave';
import { useLocationOptions } from '../../hooks/useLocationOptions';
import { formatCount } from '../../i18n/formatters';
import { useLocale } from '../../i18n/useLocale';
import { drawerMenuItemSx, pageSelectSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { GlpiOff, GlpiReadButton, useGlpiInventory } from './inventory/GlpiSource';
import { More } from './inventory/importParts';
import { K } from './inventory/inventoryText';
import { INVENTORY_KEY } from './inventory/useInventoryDecisions';
import { LastRunStrip, sourceSettingsSx } from './settings/sourceSettings';

const SHOWN = 50;
/** The value of a site to create with the next update: it has no id yet. */
const TO_CREATE = 'to-create';

/**
 * GLPI as the settings hold it, beside Netbox: what the last reading did, and the site each place of GLPI
 * is, found by its name or said here or in the import. Each choice saves through `autosave`, the page's.
 */
export function GlpiMatchesPanel({ autosave }: { autosave: SettingsAutosave }) {
  const { t } = useTranslation(['it', 'errors']);
  const [refusal, setRefusal] = React.useState<string | null>(null);
  const glpi = useGlpiInventory().data;
  const last = glpi?.last;
  // Read again at the end of each reading.
  const placesKey = [...INVENTORY_KEY, 'places', 'glpi', last?.finished_at ?? null];
  const places = useQuery({ queryKey: placesKey, queryFn: () => inventoryApi.places('glpi'), enabled: glpi?.enabled === true, placeholderData: keepPreviousData });
  if (!glpi || !last) return null;

  if (!glpi.enabled) {
    return (
      <Stack spacing={1.5} alignItems="flex-start">
        <Typography variant="body2" color="text.secondary"><GlpiOff /></Typography>
        <GlpiReadButton glpi={glpi} onRefused={setRefusal} />
      </Stack>
    );
  }
  const failure = refusal ?? (places.isError ? getApiErrorMessage(places.error, t, t(`${K}loadFailed`)) : null);
  const items = places.data?.items;
  const duration = last.started_at && last.finished_at ? Date.parse(last.finished_at) - Date.parse(last.started_at) : null;
  return (
    <Box sx={sourceSettingsSx}>
      <Stack spacing={2.5}>
        <LastRunStrip
          label={t('pages.settings.glpi.lastReading')}
          run={{ ...last, duration_ms: duration }}
          notes={[
            last.status === 'failure' ? t(`errors:${last.error_code ?? 'glpi_inventory_failed'}`) : null,
            ...last.notices.map(({ code, count }) => t(`${K}glpi.notices.${code}`, { count: count ?? 0 })),
          ]}
        />
        <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
          <GlpiReadButton glpi={glpi} onRefused={setRefusal} />
          <Button variant="action" component={RouterLink} to="/it/inventory?source=glpi">{t(`${K}title`)}</Button>
        </Stack>
        {failure && <Typography role="alert" sx={{ fontSize: 12, color: 'kanap.danger' }}>{failure}</Typography>}
        {items && (
          <Box>
            <Stack direction="row" spacing={0.75} alignItems="center" className="kanap-subhead">
              <Box component="span">{t('pages.settings.glpi.places')}</Box>
              <InfoHint text={t('pages.settings.glpi.placesHint')} />
            </Stack>
            {items.length > 0
              ? <PlacesTable items={items} placesKey={placesKey} autosave={autosave} />
              : <Box component="span" className="kanap-muted" sx={{ fontSize: 13 }}>{t(`pages.settings.glpi.${glpi.read_once ? 'noPlace' : 'notRead'}`)}</Box>}
          </Box>
        )}
      </Stack>
    </Box>
  );
}

function PlacesTable({ items, placesKey, autosave }: { items: readonly InventoryPlace[]; placesKey: readonly unknown[]; autosave: SettingsAutosave }) {
  const { t } = useTranslation(['it', 'common', 'errors']);
  const locale = useLocale();
  const queryClient = useQueryClient();
  const locations = useLocationOptions().data ?? [];
  const [shown, setShown] = React.useState(SHOWN);
  // The choices not saved yet, by place: shown over the stored match until their save ends.
  const [choices, setChoices] = React.useState<Readonly<Record<string, string>>>({});
  const choose = (place: string, site: string) => {
    setChoices((current) => ({ ...current, [place]: site }));
    autosave.choose(`place:${place}`, async () => {
      try {
        const answer = await inventoryApi.answerPlace(place, site ? { location_id: site } : null);
        queryClient.setQueryData(placesKey, answer);
        // The import shows the same servers.
        void queryClient.invalidateQueries({ queryKey: INVENTORY_KEY, predicate: ({ queryKey }) => queryKey[1] !== 'places' });
        return answer;
      } finally {
        setChoices(({ [place]: _saved, ...others }) => others);
      }
    });
  };
  const refusal = items.map(({ place }) => autosave.errorOf(`place:${place}`)).find(Boolean) ?? autosave.error;
  const found = ({ place, site }: InventoryPlace) => {
    if (!site || site.from === 'place' || place in choices) return null;
    if (site.from === 'above') return t('pages.settings.glpi.above', { place: site.at });
    return site.at === place ? t('pages.settings.glpi.sameName') : t('pages.settings.glpi.nameOf', { place: site.at });
  };
  return (
    <>
      {refusal ? <Typography role="alert" sx={{ mb: 1, fontSize: 12, color: 'kanap.danger' }}>{autosaveErrorMessage(refusal, t, t('pages.netbox.messages.mappingSaveFailed'))}</Typography> : null}
      <Box component="table" className="kanap-table kanap-map-table">
        <colgroup><col className="name" /><col className="count" /><col className="target" /></colgroup>
        <thead><tr><th>{t('pages.settings.glpi.place')}</th><th>{t('pages.settings.glpi.servers')}</th><th>{t('pages.netbox.mappings.columns.location')}</th></tr></thead>
        <tbody>
          {items.slice(0, shown).map((item) => {
            const { place, site } = item;
            const value = choices[place] ?? (site ? site.id ?? TO_CREATE : '');
            const how = found(item);
            return (
              <tr key={place}>
                <td>{place}</td>
                <td>{formatCount(item.servers, locale)}</td>
                <td>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <TextField
                      select
                      size="small"
                      variant="standard"
                      SelectProps={{ displayEmpty: true }}
                      inputProps={{ 'aria-label': place }}
                      value={value}
                      onChange={(event) => { if (event.target.value !== TO_CREATE) choose(place, event.target.value); }}
                      // The same width with or without the note beside it.
                      sx={{ ...pageSelectSx, flex: '0 0 208px' }}
                    >
                      {/* A site found by its name has no choice to take back. */}
                      {(!site || site.from === 'place' || !value) && <MenuItem value="" sx={drawerMenuItemSx}>{t('pages.netbox.mappings.noCluster')}</MenuItem>}
                      {/* To create with the next update, or no longer among the sites offered. */}
                      {site && !locations.some(({ id }) => id === site.id) && (
                        <MenuItem value={site.id ?? TO_CREATE} sx={drawerMenuItemSx}>{site.id ? site.name : t('workspace.location.toCreate', { name: site.name })}</MenuItem>
                      )}
                      {locations.map((location) => <MenuItem key={location.id} value={location.id} sx={drawerMenuItemSx}>{location.name}</MenuItem>)}
                    </TextField>
                    {how && <Box component="span" className="kanap-muted" sx={{ fontSize: 11 }}>{how}</Box>}
                  </Stack>
                </td>
              </tr>
            );
          })}
        </tbody>
      </Box>
      <More shown={Math.min(shown, items.length)} total={items.length} onMore={() => setShown(shown + SHOWN)} />
    </>
  );
}
