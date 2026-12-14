import TextTooltip from './workspace/TextTooltip';
import { AppBar, Box, IconButton, Toolbar, Tooltip, Typography } from '@mui/material';
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined';
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined';
import BrightnessAutoIcon from '@mui/icons-material/BrightnessAuto';
import { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useThemeMode } from '../config/ThemeContext';
import { useTenant } from '../tenant/TenantContext';
import { headerLogo } from '../tenant/headerLogo';
import { PRODUCT_LOGO_RATIO, PRODUCT_NAME, productSymbolUrl } from '../config/product';

interface AuthFrameProps {
  children: ReactNode;
}

export default function AuthFrame({ children }: AuthFrameProps) {
  const { t } = useTranslation(['nav', 'settings']);
  const { mode, resolvedMode, setMode } = useThemeMode();
  const tenant = useTenant();
  const { organisationName } = tenant;

  const themeModeLabel = t(`settings:appearance.${mode === 'system' ? 'system' : mode === 'dark' ? 'dark' : 'light'}`);
  const themeModeIcon = mode === 'dark'
    ? <DarkModeOutlinedIcon />
    : mode === 'light'
      ? <LightModeOutlinedIcon />
      : <BrightnessAutoIcon />;
  // The workspace's logo, else the product's; the name in their place when the workspace chose it.
  const logo = headerLogo(tenant, resolvedMode);
  const showLogo = !!logo;

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        minHeight: '100vh',
        bgcolor: 'background.default',
      }}
    >
      <AppBar position="static">
        <Toolbar
          sx={{
            px: { xs: 2, sm: 3 },
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
            {showLogo ? (
              <Box
                component="img"
                src={logo?.url}
                alt={logo?.product ? PRODUCT_NAME : organisationName}
                // The product logo takes a fixed box in its proportions, as high as a workspace logo.
                sx={logo?.product
                  ? { height: 32, width: 32 * PRODUCT_LOGO_RATIO, objectFit: 'contain' }
                  : { height: 32, maxWidth: 140, objectFit: 'contain' }}
              />
            ) : (
              <>
                <Box
                  component="img"
                  src={productSymbolUrl(resolvedMode)}
                  alt={PRODUCT_NAME}
                  sx={{ width: 32, height: 32, flexShrink: 0 }}
                />
                <TextTooltip asChild title={organisationName}>
                  <Typography variant="h6" fontWeight={500} color="inherit" noWrap>
                    {organisationName}
                  </Typography>
                </TextTooltip>
              </>
            )}
          </Box>

          <Tooltip title={t('nav:topBar.themeTooltip', { mode: themeModeLabel })}>
            <IconButton
              size="small"
              color="inherit"
              onClick={() => setMode(mode === 'light' ? 'dark' : mode === 'dark' ? 'system' : 'light')}
              aria-label={t('nav:topBar.themeLabel', { mode: themeModeLabel })}
            >
              {themeModeIcon}
            </IconButton>
          </Tooltip>
        </Toolbar>
      </AppBar>

      <Box
        sx={{
          flexGrow: 1,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'center',
          px: 2,
          pt: 'calc(25vh - 60px)',
          pb: { xs: 4, md: 6 },
        }}
      >
        {children}
      </Box>
    </Box>
  );
}
