import React from 'react';
import { Box, Button, CircularProgress, FormControlLabel, IconButton, MenuItem, Stack, Switch, TextField, Tooltip, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import PlayCircleOutlineIcon from '@mui/icons-material/PlayCircleOutline';
import PauseCircleOutlineIcon from '@mui/icons-material/PauseCircleOutline';
import CenterFocusStrongIcon from '@mui/icons-material/CenterFocusStrong';
import ZoomInIcon from '@mui/icons-material/ZoomIn';
import ZoomOutIcon from '@mui/icons-material/ZoomOut';
import GridOnIcon from '@mui/icons-material/GridOn';
import { useTranslation } from 'react-i18next';
import { useKanapDialogs } from '../design';
import MultiChoiceField from '../fields/MultiChoiceField';
import { STEP_LINE_HEIGHT } from '../onboarding/stepLineHeight';
import { ReportFilter, reportFilterMenuProps, reportFilterSelectSx } from '../reports/ReportLayout';
import TextTooltip from '../workspace/TextTooltip';
import useItOpsEnumOptions from '../../hooks/useItOpsEnumOptions';
import { drawerMenuItemSx } from '../../theme/formSx';
import { catalogOptionLabel } from '../../utils/catalogOffered';
import type { GraphControlsApi, MapViewProps } from './MapGraph';

/** The values an address lists under `key`. */
export function addressList(params: URLSearchParams, key: string): string[] {
  return (params.get(key) ?? '').split(',').map((value) => value.trim()).filter(Boolean);
}

/** Writes values in an address, an empty one leaving it. */
export function withAddress(params: URLSearchParams, values: Record<string, string | null | undefined>): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const [key, value] of Object.entries(values)) {
    if (value) next.set(key, value); else next.delete(key);
  }
  return next;
}

/** Steps around the chosen starts; `all` draws the whole map. */
export type MapDepth = 'all' | number;

export function addressDepth(params: URLSearchParams, choices: readonly MapDepth[]): MapDepth {
  const raw = params.get('depth')?.trim();
  return choices.find((choice) => String(choice) === raw) ?? 'all';
}

/** The settings of a map: what it keeps, then how it draws it. They fill each row from the left, whatever the width. */
export function MapSettingsBar({ filters, drawing }: { filters: React.ReactNode; drawing: React.ReactNode }) {
  return (
    <Stack
      direction="row"
      useFlexGap
      alignItems="flex-end"
      sx={{ flexWrap: 'wrap', rowGap: 1.5, columnGap: 1.5, mb: 2, px: 2, py: 1.5, bgcolor: 'kanap.bg.drawer', border: '1px solid', borderColor: 'kanap.border.soft', borderRadius: '8px' }}
    >
      {filters}
      {drawing}
    </Stack>
  );
}

/** Settings that go to the next row together: the starts of a map, and the depth counted from them. */
export function MapSettingsGroup({ children }: { children: React.ReactNode }) {
  return <Stack direction="row" useFlexGap alignItems="flex-end" columnGap={1.5}>{children}</Stack>;
}

/** One choice among a few. */
export function MapSelect<V extends string | number>({ label, width, value, options, onChange, disabled }: {
  label: string;
  width: number;
  value: V;
  options: ReadonlyArray<{ value: V; label: string }>;
  onChange: (value: V) => void;
  disabled?: boolean;
}) {
  return (
    <ReportFilter label={label} width={width} fixedWidth>
      <TextField
        select
        variant="standard"
        size="small"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(options.find((option) => String(option.value) === String(event.target.value))!.value)}
        sx={reportFilterSelectSx}
        SelectProps={{ MenuProps: reportFilterMenuProps, inputProps: { 'aria-label': label } }}
      >
        {options.map((option) => <MenuItem key={option.value} value={option.value} sx={drawerMenuItemSx}>{option.label}</MenuItem>)}
      </TextField>
    </ReportFilter>
  );
}

/** The depth counts from the starts chosen: without one, there is nothing to count from. */
export function MapDepthField({ value, choices, onChange, needs }: {
  value: MapDepth;
  choices: readonly MapDepth[];
  onChange: (value: MapDepth) => void;
  /** Said while no start is chosen. */
  needs: string | null;
}) {
  const { t } = useTranslation(['it']);
  return (
    <TextTooltip asChild title={needs}>
      <Box>
        <MapSelect
          label={t('pages.maps.depth')}
          width={90}
          value={value}
          options={choices.map((choice) => ({ value: choice, label: choice === 'all' ? t('pages.maps.all') : String(choice) }))}
          onChange={onChange}
          disabled={!!needs}
        />
      </Box>
    </TextTooltip>
  );
}

/** The lifecycles kept: nothing ticked falls back on the active records. */
export function MapLifecycleField({ value, onChange }: { value: string[]; onChange: (codes: string[]) => void }) {
  const { t } = useTranslation(['it', 'common']);
  const { byField, labelFor } = useItOpsEnumOptions();
  const options = React.useMemo(() => {
    const list = byField.lifecycleStatus || [];
    if (list.length === 0) return [{ label: t('pages.maps.active'), value: 'active' }];
    return list.map((item) => ({ value: item.code, label: catalogOptionLabel(item, t) }));
  }, [byField.lifecycleStatus, t]);
  return (
    <ReportFilter label={t('common.lifecycle')} width={150} fixedWidth>
      <MultiChoiceField
        size="small"
        options={options}
        getOptionLabel={(option) => option.label}
        getOptionKey={(option) => option.value}
        isOptionEqualToValue={(a, b) => a.value === b.value}
        value={value.map((code) => options.find((option) => option.value === code) ?? { value: code, label: labelFor('lifecycleStatus', code) || code })}
        onChange={(chosen) => onChange(chosen.length > 0 ? chosen.map((option) => option.value) : ['active'])}
        ariaLabel={t('common.lifecycle')}
      />
    </ReportFilter>
  );
}

export function MapSwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <FormControlLabel
      sx={{ mx: 0, height: 32 }}
      control={<Switch size="small" checked={checked} onChange={(event) => onChange(event.target.checked)} />}
      label={<Typography sx={{ fontSize: 13 }}>{label}</Typography>}
    />
  );
}

export function MapLoading({ children }: { children: React.ReactNode }) {
  return (
    <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Stack spacing={2} alignItems="center">
        <CircularProgress size={32} />
        <Typography variant="body2" color="text.secondary">{children}</Typography>
      </Stack>
    </Box>
  );
}

/** The tools of a map. The page keeps them, so a filter that draws the map again leaves them alone. */
export function useMapTools() {
  const [frozen, setFrozen] = React.useState(false);
  const [autoCenter, setAutoCenter] = React.useState(true);
  const controls = React.useRef<GraphControlsApi | null>(null);
  return { frozen, setFrozen, autoCenter, setAutoCenter, controls };
}

function MapToolbar({ tools }: { tools: ReturnType<typeof useMapTools> }) {
  const { t } = useTranslation(['it', 'common']);
  const dialogs = useKanapDialogs();
  const { frozen, setFrozen, autoCenter, setAutoCenter, controls } = tools;
  const exportPng = async () => {
    try {
      await controls.current?.exportPng();
    } catch {
      await dialogs.alert({ message: t('common:messages.exportFailed'), intent: 'danger' });
    }
  };
  const tool = (title: string, icon: React.ReactNode, onClick: () => void, on = false) => (
    <Tooltip placement="right" title={title}>
      <IconButton size="small" onClick={onClick} color={on ? 'primary' : 'default'}>{icon}</IconButton>
    </Tooltip>
  );
  const word = (text: string) => (
    <Typography variant="caption" sx={{ fontWeight: 500, fontSize: '0.65rem', height: 20, display: 'flex', alignItems: 'center' }}>{text}</Typography>
  );
  return (
    <Box sx={{ position: 'absolute', left: 12, top: 12, zIndex: 2, bgcolor: (theme) => alpha(theme.palette.background.paper, 0.9), borderRadius: 2, boxShadow: 1, p: 0.5 }}>
      <Stack spacing={0.5}>
        {tool(frozen ? t('pages.maps.unfreeze') : t('pages.maps.freeze'),
          frozen ? <PlayCircleOutlineIcon fontSize="small" /> : <PauseCircleOutlineIcon fontSize="small" />, () => setFrozen((prev) => !prev), frozen)}
        {tool(autoCenter ? t('pages.maps.autoCenterOff') : t('pages.maps.autoCenterOn'),
          <CenterFocusStrongIcon fontSize="small" />, () => setAutoCenter((prev) => !prev), autoCenter)}
        {tool(t('pages.maps.zoomIn'), <ZoomInIcon fontSize="small" />, () => controls.current?.zoomIn())}
        {tool(t('pages.maps.zoomOut'), <ZoomOutIcon fontSize="small" />, () => controls.current?.zoomOut())}
        <Box sx={{ borderTop: '1px solid', borderColor: 'divider', my: 0.5 }} />
        {tool(t('pages.maps.snapToGrid'), <GridOnIcon fontSize="small" />, () => controls.current?.snapToGrid())}
        {tool(t('pages.maps.exportSvg'), word('SVG'), () => controls.current?.exportSvg())}
        {tool(t('pages.maps.exportPng'), word('PNG'), () => { void exportPng(); })}
      </Stack>
    </Box>
  );
}

/** The frame of a map: its tools, its drawing, and the panel of what is selected. */
export default function MapFrame({ tools, graph, panel }: {
  tools: ReturnType<typeof useMapTools>;
  graph: (view: MapViewProps) => React.ReactNode;
  panel?: { title: string; onClose: () => void; content: React.ReactNode } | null;
}) {
  const { t } = useTranslation(['common']);
  return (
    <Box
      sx={{
        height: `calc(100vh - 220px - ${STEP_LINE_HEIGHT})`,
        minHeight: 400,
        borderRadius: 2,
        bgcolor: 'background.default',
        border: '1px solid',
        borderColor: 'divider',
        overflow: 'hidden',
        position: 'relative',
        display: 'flex',
      }}
    >
      <MapToolbar tools={tools} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        {graph({
          frozen: tools.frozen,
          autoCenter: tools.autoCenter,
          onRegisterGraphControls: (api) => { tools.controls.current = api; },
        })}
      </Box>
      {panel && (
        <Box
          data-map-panel
          sx={{
            width: 360,
            maxWidth: '80%',
            overflowWrap: 'anywhere',
            borderLeft: '1px solid',
            borderColor: 'divider',
            bgcolor: 'background.paper',
            p: 2,
            display: 'flex',
            flexDirection: 'column',
            gap: 1.5,
            minHeight: 0,
            overflowY: 'auto',
          }}
        >
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="subtitle1">{panel.title}</Typography>
            <Button size="small" onClick={panel.onClose}>{t('common:buttons.close')}</Button>
          </Stack>
          {panel.content}
        </Box>
      )}
    </Box>
  );
}
