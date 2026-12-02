import React from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  IconButton,
  Paper,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { getContrastRatio, useTheme } from '@mui/material/styles';
import ColorLensIcon from '@mui/icons-material/ColorLens';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { useTenant } from '../../tenant/TenantContext';
import ForbiddenPage from '../ForbiddenPage';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { useKanapDialogs } from '../../components/design';
import { useNotify } from '../../components/notify/NotifyProvider';
import { SettingsPage } from '../../components/settings/SettingsPage';
import { SettingsHistoryButton } from '../../components/history/SettingsHistoryButton';
import { SettingsSection } from '../../components/settings/SettingsSection';
import { SettingField } from '../../components/settings/SettingField';
import { useSettingsAutosave, type SettingSave } from '../../components/settings/useSettingsAutosave';
import { isTransientSaveFailure } from '../../hooks/useAutosave';
import { formatDecimal } from '../../i18n/formatters';
import { useLocale } from '../../i18n/useLocale';
import { headerLogo } from '../../tenant/headerLogo';
import { PRODUCT_NAME, productLogoUrl } from '../../config/product';
import InfoHint from '../../components/workspace/InfoHint';

const ORGANIZATION_NAME_MAX = 120;
/** The server's limit for an image (`ATTACHMENT_MAX_BYTES`): a larger file is refused before it is sent. */
const LOGO_MAX_BYTES = 20 * 1024 * 1024;
const SETTINGS_URL = '/admin/branding/settings';

type LogoVariant = 'light' | 'dark';
type ColorField = 'primary_color_light' | 'primary_color_dark';
/** The fields of the page's autosave: each one keeps its own refusal. */
const FIELDS = ['name', 'logo_light', 'logo_dark', 'use_logo_in_dark', 'use_workspace_name', 'primary_color_light', 'primary_color_dark'] as const;

type BrandingSettings = {
  name: string;
  has_logo: boolean;
  has_dark_logo: boolean;
  logo_version: number;
  use_logo_in_dark: boolean;
  /** The workspace name in place of any logo. */
  use_workspace_name: boolean;
  primary_color_light: string | null;
  primary_color_dark: string | null;
};

/** What the text fields show: the stored value, or what is being typed. */
type Drafts = { name: string } & Record<ColorField, string>;

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const LIGHT_COLOR_PRESETS = ['#0D47A1', '#1A6B7A', '#1E88E5', '#00897B', '#2E7D32', '#F57C00', '#EF6C00', '#D32F2F', '#6A1B9A', '#37474F'];
const DARK_COLOR_PRESETS = ['#90CAF9', '#64B5F6', '#4DD0E1', '#80CBC4', '#81C784', '#FFCC80', '#FFAB91', '#EF9A9A', '#CE93D8', '#B0BEC5'];

const pairSx = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  columnGap: 2,
  '@media (max-width: 760px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
} as const;

function normalizeServerHex(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!HEX_COLOR_RE.test(text)) return null;
  return text.toUpperCase();
}

/** A typed colour: empty is no colour; anything but `#RRGGBB` is refused. */
function parseColor(text: string): { ok: true; value: string | null } | { ok: false } {
  const trimmed = text.trim();
  if (!trimmed) return { ok: true, value: null };
  return HEX_COLOR_RE.test(trimmed) ? { ok: true, value: trimmed.toUpperCase() } : { ok: false };
}

function validName(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= ORGANIZATION_NAME_MAX;
}

function pickerValue(value: string, fallback: string): string {
  const parsed = parseColor(value);
  return parsed.ok && parsed.value ? parsed.value : fallback;
}

function describeTextTone(color: string): 'white' | 'dark' {
  const vsWhite = getContrastRatio(color, '#FFFFFF');
  const vsBlack = getContrastRatio(color, '#000000');
  return vsWhite > vsBlack ? 'dark' : 'white';
}

function normalizeSettings(data: any): BrandingSettings {
  const logoVersion = Number(data?.logo_version);
  return {
    name: typeof data?.name === 'string' ? data.name : '',
    has_logo: !!data?.has_logo,
    has_dark_logo: !!data?.has_dark_logo,
    logo_version: Number.isFinite(logoVersion) && logoVersion >= 0 ? logoVersion : 0,
    use_logo_in_dark: data?.use_logo_in_dark !== false,
    use_workspace_name: data?.use_workspace_name === true,
    primary_color_light: normalizeServerHex(data?.primary_color_light),
    primary_color_dark: normalizeServerHex(data?.primary_color_dark),
  };
}

/** The stored settings after a save: the keys the answer carries (a logo's answer has no name or colour). */
function mergeSettings(current: BrandingSettings, data: any): BrandingSettings {
  const next = { ...current };
  if (!data || typeof data !== 'object') return next;
  if (typeof data.name === 'string') next.name = data.name;
  for (const key of ['has_logo', 'has_dark_logo', 'use_logo_in_dark', 'use_workspace_name'] as const) {
    if (typeof data[key] === 'boolean') next[key] = data[key];
  }
  const version = Number(data.logo_version);
  if ('logo_version' in data && Number.isFinite(version)) next.logo_version = version;
  for (const key of ['primary_color_light', 'primary_color_dark'] as const) {
    if (key in data) next[key] = normalizeServerHex(data[key]);
  }
  return next;
}

function draftsOf(settings: BrandingSettings): Drafts {
  return {
    name: settings.name,
    primary_color_light: settings.primary_color_light ?? '',
    primary_color_dark: settings.primary_color_dark ?? '',
  };
}

type HeaderPreviewProps = {
  label: string;
  logoAlt: string;
  dark?: boolean;
  /** The logo the header shows in the preview's mode: the workspace's, else the product's. */
  logoUrl: string;
};

function HeaderPreview({ label, logoAlt, dark = false, logoUrl }: HeaderPreviewProps) {
  return (
    <Paper
      variant="outlined"
      sx={{
        px: 2,
        py: 1,
        bgcolor: dark ? '#0F1117' : '#FAFAFA',
        borderColor: dark ? 'rgba(255,255,255,0.16)' : 'divider',
      }}
    >
      {/* Fixed colours: each preview keeps its own background whatever the page's mode. */}
      <Typography variant="caption" sx={{ color: dark ? 'rgba(255,255,255,0.76)' : 'rgba(17,24,39,0.64)' }}>
        {label}
      </Typography>
      <Box sx={{ minHeight: 42, mt: 0.5, display: 'flex', alignItems: 'center' }}>
        <Box component="img" src={logoUrl} alt={logoAlt} sx={{ maxHeight: 32, maxWidth: 180, objectFit: 'contain' }} />
      </Box>
    </Paper>
  );
}

export default function AdminBrandingPage() {
  const theme = useTheme();
  const { hasLevel } = useAuth();
  const { t } = useTranslation(['admin', 'common']);
  const locale = useLocale();
  const dialogs = useKanapDialogs();
  const notify = useNotify();
  const {
    isPlatformHost,
    logoUrl,
    darkLogoUrl,
    refreshTenantInfo,
  } = useTenant();
  const canRead = !isPlatformHost && hasLevel('organization', 'reader');
  // An organisation reader sees the same fields, read-only, and no action.
  const canEdit = hasLevel('organization', 'admin');
  const readOnly = !canEdit;
  const autosave = useSettingsAutosave();

  const [settings, setSettings] = React.useState<BrandingSettings | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [drafts, setDrafts] = React.useState<Drafts>({ name: '', primary_color_light: '', primary_color_dark: '' });
  const [useLogoInDark, setUseLogoInDark] = React.useState(true);
  const [useWorkspaceName, setUseWorkspaceName] = React.useState(false);
  const [tooLarge, setTooLarge] = React.useState<Record<LogoVariant, boolean>>({ light: false, dark: false });
  const [restoring, setRestoring] = React.useState(false);
  const [restoreError, setRestoreError] = React.useState<string | null>(null);
  // Read when the server answers: the stored settings at that moment.
  const settingsRef = React.useRef(settings);
  settingsRef.current = settings;
  const lightPickerRef = React.useRef<HTMLInputElement | null>(null);
  const darkPickerRef = React.useRef<HTMLInputElement | null>(null);

  const load = React.useCallback(async () => {
    try {
      const res = await api.get(SETTINGS_URL);
      const normalized = normalizeSettings(res.data);
      setSettings(normalized);
      setDrafts(draftsOf(normalized));
      setUseLogoInDark(normalized.use_logo_in_dark);
      setUseWorkspaceName(normalized.use_workspace_name);
      setLoadError(null);
    } catch (e: any) {
      setLoadError(getApiErrorMessage(e, t, t('branding.messages.loadFailed')));
    }
  }, [t]);

  React.useEffect(() => {
    if (canRead) void load();
  }, [canRead, load]);

  /** A save landed: the page keeps what is stored, and the header and the colours of the app follow. */
  const saved = (data: unknown) => {
    setSettings((current) => (current ? mergeSettings(current, data) : current));
    void Promise.resolve(refreshTenantInfo()).catch(() => undefined);
  };

  // A reader's page sends nothing, whatever reaches its fields; nor does any page while it restores.
  // Every gesture is sent, even one back to the stored value: a save still on its way may change
  // that value, and the server records nothing when nothing changes.
  const busy = readOnly || restoring;
  // The name in place of the logos: the logo fields and their dark mode switch have no effect.
  const logosOff = busy || useWorkspaceName;
  const onName = (value: string) => {
    if (busy) return;
    setDrafts((current) => ({ ...current, name: value }));
    const name = value.trim();
    // A refused name is not sent: the stored name stays.
    autosave.type('name', !validName(value) ? null : async () => {
      try {
        const res = await api.patch(SETTINGS_URL, { name });
        saved(res.data);
      } catch (failure) {
        // Refused by the server: the stored name shows again, unless something else was typed since.
        if (!isTransientSaveFailure(failure)) {
          setDrafts((current) => (current.name === value ? { ...current, name: settingsRef.current?.name ?? '' } : current));
        }
        throw failure;
      }
    });
  };

  const colorSave = (field: ColorField, value: string | null, shown: string): SettingSave => async () => {
    try {
      const res = await api.patch(SETTINGS_URL, { [field]: value });
      saved(res.data);
      // The stored form (capitals), unless something else was typed since.
      setDrafts((current) => (current[field] === shown ? { ...current, [field]: value ?? '' } : current));
    } catch (failure) {
      if (!isTransientSaveFailure(failure)) {
        setDrafts((current) => (current[field] === shown ? { ...current, [field]: settingsRef.current?.[field] ?? '' } : current));
      }
      throw failure;
    }
  };

  /** A typed colour waits for the field's exit; a value that is not `#RRGGBB` is not sent. */
  const onColorTyped = (field: ColorField, text: string) => {
    if (busy) return;
    setDrafts((current) => ({ ...current, [field]: text }));
    const parsed = parseColor(text);
    autosave.hold(field, parsed.ok ? colorSave(field, parsed.value, text) : null);
  };

  /** A swatch, Clear or the closed native picker: sent at once. */
  const onColorChosen = (field: ColorField, value: string | null) => {
    if (busy) return;
    const shown = value ?? '';
    setDrafts((current) => ({ ...current, [field]: shown }));
    autosave.choose(field, colorSave(field, value, shown));
  };

  // The native picker sends once it closes (its `change` event); React's `onChange` follows every
  // move of the picker and only updates the preview.
  const colorChosenRef = React.useRef(onColorChosen);
  colorChosenRef.current = onColorChosen;
  const pickersShown = !!settings && !loadError && canEdit;
  React.useEffect(() => {
    if (!pickersShown) return undefined;
    const pickers: Array<[HTMLInputElement | null, ColorField]> = [
      [lightPickerRef.current, 'primary_color_light'],
      [darkPickerRef.current, 'primary_color_dark'],
    ];
    const detach = pickers.map(([node, field]) => {
      if (!node) return () => undefined;
      const onClose = (event: Event) => colorChosenRef.current(field, (event.target as HTMLInputElement).value.toUpperCase());
      node.addEventListener('change', onClose);
      return () => node.removeEventListener('change', onClose);
    });
    return () => detach.forEach((off) => off());
  }, [pickersShown]);

  const onLogoFile = (variant: LogoVariant, file: File | null) => {
    if (!file || logosOff) return;
    const field = `logo_${variant}`;
    if (file.size > LOGO_MAX_BYTES) {
      setTooLarge((current) => ({ ...current, [variant]: true }));
      autosave.choose(field, null);
      return;
    }
    setTooLarge((current) => ({ ...current, [variant]: false }));
    autosave.choose(field, async () => {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.post('/admin/branding/logo', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        params: variant === 'dark' ? { variant } : undefined,
      });
      saved(res.data);
    });
  };

  const onLogoRemove = (variant: LogoVariant) => {
    if (logosOff) return;
    setTooLarge((current) => ({ ...current, [variant]: false }));
    autosave.choose(`logo_${variant}`, async () => {
      const res = await api.delete('/admin/branding/logo', { params: variant === 'dark' ? { variant } : undefined });
      saved(res.data);
    });
  };

  const onUseLogoInDark = (checked: boolean) => {
    if (logosOff) return;
    setUseLogoInDark(checked);
    autosave.choose('use_logo_in_dark', async () => {
      try {
        const res = await api.patch(SETTINGS_URL, { use_logo_in_dark: checked });
        saved(res.data);
      } catch (failure) {
        if (!isTransientSaveFailure(failure)) setUseLogoInDark(settingsRef.current?.use_logo_in_dark ?? true);
        throw failure;
      }
    });
  };

  const onUseWorkspaceName = (checked: boolean) => {
    if (busy) return;
    setUseWorkspaceName(checked);
    autosave.choose('use_workspace_name', async () => {
      try {
        const res = await api.patch(SETTINGS_URL, { use_workspace_name: checked });
        saved(res.data);
      } catch (failure) {
        if (!isTransientSaveFailure(failure)) setUseWorkspaceName(settingsRef.current?.use_workspace_name ?? false);
        throw failure;
      }
    });
  };

  const restore = async () => {
    const confirmed = await dialogs.confirm({
      title: t('branding.restore.title'),
      message: t('branding.restore.message'),
      confirmLabel: t('branding.restore.confirm'),
      intent: 'danger',
    });
    if (!confirmed) return;
    setRestoring(true);
    setRestoreError(null);
    try {
      // What waits is sent first; then the page shows what is stored.
      await autosave.flush();
      await api.post('/admin/branding/reset', {});
      await load();
      void Promise.resolve(refreshTenantInfo()).catch(() => undefined);
      // A refusal kept from before the restore no longer applies.
      for (const field of FIELDS) autosave.choose(field, null);
      setTooLarge({ light: false, dark: false });
      notify({ message: t('branding.restore.done'), tone: 'success' });
    } catch (error) {
      setRestoreError(getApiErrorMessage(error, t, t('branding.restore.failed')));
    } finally {
      setRestoring(false);
    }
  };

  if (!canRead) {
    return <ForbiddenPage />;
  }

  const refusalOf = (field: string): string | null => {
    const refusal = autosave.errorOf(field);
    return refusal ? getApiErrorMessage(refusal, t, t('branding.messages.saveFailed')) : null;
  };

  const nameError = !validName(drafts.name) ? t('branding.validation.organizationNameLength') : refusalOf('name');
  const colorError = (field: ColorField) => (parseColor(drafts[field]).ok ? refusalOf(field) : t('branding.validation.hexColorFormat'));
  const logoError = (variant: LogoVariant) => (tooLarge[variant] ? t('branding.validation.fileTooLarge') : refusalOf(`logo_${variant}`));

  const lightParsed = parseColor(drafts.primary_color_light);
  const darkParsed = parseColor(drafts.primary_color_dark);
  const lightColor = lightParsed.ok ? lightParsed.value : null;
  const darkColor = darkParsed.ok ? darkParsed.value : null;
  // Each mode takes the other one's colour when it has none, as the theme does.
  const effectiveLightColor = lightColor || darkColor;
  const effectiveDarkColor = darkColor || lightColor;
  const contrastOf = (color: string | null) => {
    if (!color) return null;
    const text = theme.palette.getContrastText(color);
    return { ratio: getContrastRatio(text, color), tone: describeTextTone(text) };
  };
  const lightContrast = contrastOf(effectiveLightColor);
  const darkContrast = contrastOf(effectiveDarkColor);
  const lowLightContrast = !!lightContrast && lightContrast.ratio < 4.5;
  const lowDarkContrast = !!darkContrast && darkContrast.ratio < 4.5;

  // Each preview shows the logo the header takes in its mode: the workspace's (dark mode takes its
  // own, else the light one when the switch allows it), else the product's of that mode. Ticking the
  // name greys them; they keep showing the logos, which stay stored.
  const previewLogo = (mode: LogoVariant) => headerLogo({ logoUrl, darkLogoUrl, useLogoInDark }, mode)
    ?? { url: productLogoUrl(mode), product: true };
  const lightPreview = previewLogo('light');
  const darkPreview = previewLogo('dark');
  const canRestore = !!settings && (
    settings.use_workspace_name
    || settings.has_logo
    || settings.has_dark_logo
    || !!settings.primary_color_light
    || !!settings.primary_color_dark
    // The switch counts only where it shows: a light logo and no dark one.
    || (settings.has_logo && !settings.has_dark_logo && !settings.use_logo_in_dark)
  );

  const renderLogo = (variant: LogoVariant) => {
    const stored = variant === 'dark' ? settings?.has_dark_logo : settings?.has_logo;
    const label = variant === 'dark' ? t('branding.logo.uploadDark') : t('branding.logo.uploadLight');
    return (
      <SettingField label={label} error={logoError(variant)}>
        <Stack spacing={1}>
          <Box data-logo-previews sx={{ opacity: useWorkspaceName ? 0.5 : 1 }}>
            {variant === 'dark' ? (
              <HeaderPreview
                label={t('branding.logo.previews.dark')}
                logoAlt={darkPreview.product ? PRODUCT_NAME : t('branding.logo.darkAlt')}
                dark
                logoUrl={darkPreview.url}
              />
            ) : (
              <HeaderPreview
                label={t('branding.logo.previews.light')}
                logoAlt={lightPreview.product ? PRODUCT_NAME : t('branding.logo.alt')}
                logoUrl={lightPreview.url}
              />
            )}
          </Box>
          {!readOnly && (
            <Stack direction="row" spacing={1}>
              <Button variant="action" component="label" disabled={restoring || useWorkspaceName}>
                {t('branding.actions.uploadLogo')}
                <input
                  hidden
                  type="file"
                  disabled={restoring || useWorkspaceName}
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  aria-label={label}
                  onChange={(event) => {
                    onLogoFile(variant, event.target.files?.[0] ?? null);
                    // The same file chosen again is sent again.
                    event.target.value = '';
                  }}
                />
              </Button>
              <Button variant="action" onClick={() => onLogoRemove(variant)} disabled={!stored || restoring || useWorkspaceName}>
                {t('branding.actions.removeLogo')}
              </Button>
            </Stack>
          )}
        </Stack>
      </SettingField>
    );
  };

  const renderColor = (field: ColorField) => {
    const light = field === 'primary_color_light';
    const label = light ? t('branding.colors.lightModePrimary') : t('branding.colors.darkModePrimary');
    const current = light ? lightColor : darkColor;
    const presets = light ? LIGHT_COLOR_PRESETS : DARK_COLOR_PRESETS;
    const pickerRef = light ? lightPickerRef : darkPickerRef;
    return (
      <SettingField label={label} error={colorError(field)}>
        {({ readOnly: locked, error, aria }) => (
          <Box>
            <Stack direction="row" alignItems="center" spacing={1} sx={{ position: 'relative' }}>
              <TextField
                variant="standard"
                fullWidth
                placeholder={light ? '#1F3A5F' : '#9BC1FF'}
                value={drafts[field]}
                onChange={(event) => onColorTyped(field, event.target.value)}
                onBlur={() => autosave.commit()}
                error={error}
                InputProps={{ readOnly: locked || restoring }}
                inputProps={{ 'aria-label': label, ...aria }}
              />
              <Box
                aria-hidden
                sx={{
                  flex: '0 0 auto',
                  width: 28,
                  height: 18,
                  borderRadius: 0.75,
                  border: '1px solid',
                  borderColor: 'divider',
                  bgcolor: current || 'transparent',
                }}
              />
              {!locked && (
                <>
                  <input
                    ref={pickerRef}
                    type="color"
                    data-mode={light ? 'light' : 'dark'}
                    tabIndex={-1}
                    aria-hidden
                    value={pickerValue(drafts[field], light ? '#1A6B7A' : '#90CAF9')}
                    style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }}
                    onChange={(event) => setDrafts((prev) => ({ ...prev, [field]: event.target.value.toUpperCase() }))}
                  />
                  <Tooltip title={light ? t('branding.colors.openLightPicker') : t('branding.colors.openDarkPicker')}>
                    <IconButton
                      size="small"
                      aria-label={light ? t('branding.colors.openLightPicker') : t('branding.colors.openDarkPicker')}
                      onClick={() => pickerRef.current?.click()}
                      disabled={restoring}
                    >
                      <ColorLensIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </>
              )}
            </Stack>
            {!locked && (
              <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mt: 1, flexWrap: 'wrap', rowGap: 0.75 }}>
                {presets.map((color) => (
                  <Tooltip key={color} title={color}>
                    <Box
                      component="button"
                      type="button"
                      onClick={() => onColorChosen(field, color)}
                      disabled={restoring}
                      sx={{
                        width: 20,
                        height: 20,
                        borderRadius: 999,
                        border: current === color ? '2px solid' : '1px solid',
                        borderColor: current === color ? 'text.primary' : 'divider',
                        bgcolor: color,
                        cursor: 'pointer',
                        p: 0,
                      }}
                    />
                  </Tooltip>
                ))}
                <Button
                  size="small"
                  variant="text"
                  aria-label={light ? t('branding.colors.clearLight') : t('branding.colors.clearDark')}
                  onClick={() => onColorChosen(field, null)}
                  disabled={restoring}
                >
                  {t('branding.actions.clear')}
                </Button>
              </Stack>
            )}
          </Box>
        )}
      </SettingField>
    );
  };

  return (
    <SettingsPage
      title={t('branding.title')}
      status={autosave.status}
      history={<SettingsHistoryButton pageId="org.branding" />}
      readOnly={readOnly}
      loading={!settings && !loadError}
      error={loadError ?? undefined}
      actions={canRestore ? (
        <Button variant="action" onClick={() => void restore()} disabled={restoring}>
          {t('branding.actions.restoreDefault')}
        </Button>
      ) : undefined}
    >
      {restoreError && <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger', mb: 1 }}>{restoreError}</Typography>}

      <SettingField label={t('branding.fields.organizationName')} hint={t('branding.fields.organizationNameHelper')} error={nameError}>
        {({ readOnly: locked, error, aria }) => (
          <TextField
            variant="standard"
            fullWidth
            value={drafts.name}
            onChange={(event) => onName(event.target.value)}
            onBlur={() => autosave.commit()}
            placeholder={t('branding.fields.organizationNamePlaceholder')}
            error={error}
            InputProps={{ readOnly: locked || restoring }}
            inputProps={{ 'aria-label': t('branding.fields.organizationName'), 'aria-required': true, ...aria }}
          />
        )}
      </SettingField>

      <SettingsSection variant="flat" title={t('branding.logo.title')} hint={t('branding.logo.hint')}>
        <Box sx={{ mb: 1 }}>
          {/* Ticked, the logo fields and their switch are greyed: the hint beside the box says why. */}
          <Stack direction="row" alignItems="center" spacing={0.5}>
            <FormControlLabel
              control={(
                <Checkbox
                  checked={useWorkspaceName}
                  onChange={(event) => onUseWorkspaceName(event.target.checked)}
                  disabled={readOnly || restoring}
                  inputProps={refusalOf('use_workspace_name')
                    ? { 'aria-invalid': true, 'aria-describedby': 'branding-workspace-name-error' }
                    : undefined}
                />
              )}
              label={t('branding.fields.useWorkspaceName')}
              sx={{ mr: 0 }}
            />
            {useWorkspaceName && <InfoHint text={t('branding.fields.useWorkspaceNameHint')} placement="right" />}
          </Stack>
          {refusalOf('use_workspace_name') && (
            <Typography id="branding-workspace-name-error" sx={{ fontSize: 12, color: 'kanap.danger' }}>
              {refusalOf('use_workspace_name')}
            </Typography>
          )}
        </Box>
        <Box sx={pairSx}>
          {renderLogo('light')}
          <Box>
            {renderLogo('dark')}
            {/* Without a dark logo, dark mode shows the light one or the dark product logo: a switch only when it can change something. */}
            {settings?.has_logo && !settings.has_dark_logo && (
              <Box sx={{ mt: -0.5 }}>
                <FormControlLabel
                  control={(
                    <Switch
                      checked={useLogoInDark}
                      onChange={(event) => onUseLogoInDark(event.target.checked)}
                      disabled={readOnly || restoring || useWorkspaceName}
                    />
                  )}
                  label={t('branding.fields.useLightLogoInDark')}
                />
                {refusalOf('use_logo_in_dark') && (
                  <Typography sx={{ fontSize: 12, color: 'kanap.danger' }}>{refusalOf('use_logo_in_dark')}</Typography>
                )}
              </Box>
            )}
          </Box>
        </Box>
      </SettingsSection>

      <SettingsSection variant="flat" title={t('branding.colors.title')} hint={t('branding.colors.hint')}>
        <Box sx={pairSx}>
          {renderColor('primary_color_light')}
          {renderColor('primary_color_dark')}
        </Box>
        {(lowLightContrast || lowDarkContrast) && (
          <Alert severity="warning" sx={{ mt: 1 }}>
            {lowLightContrast && lightContrast && (
              <Box component="span" sx={{ display: 'block' }}>
                {t('branding.colors.lowLightContrast', {
                  ratio: formatDecimal(lightContrast.ratio, locale, 2),
                  text: t(`branding.colors.textTone.${lightContrast.tone}`),
                  fallback: !lightColor ? t('branding.colors.usingDarkFallback') : '',
                })}
              </Box>
            )}
            {lowDarkContrast && darkContrast && (
              <Box component="span" sx={{ display: 'block' }}>
                {t('branding.colors.lowDarkContrast', {
                  ratio: formatDecimal(darkContrast.ratio, locale, 2),
                  text: t(`branding.colors.textTone.${darkContrast.tone}`),
                  fallback: !darkColor ? t('branding.colors.usingLightFallback') : '',
                })}
              </Box>
            )}
          </Alert>
        )}
      </SettingsSection>
    </SettingsPage>
  );
}
