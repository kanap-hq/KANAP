import React from 'react';
import { useAuth } from '../auth/AuthContext';
import { useFeatures, type FeaturesConfig } from '../config/FeaturesContext';

type Features = FeaturesConfig['features'];

/**
 * The flags of the installation as the routes, the Administration menu and the registry of the
 * settings pages read them: `sso` is also on in a workspace connected to Microsoft whose
 * installation no longer has its Microsoft application, so that its Authentication page shows that
 * state and keeps Disconnect. The server reads the same (`workspaceSettingsFeatureFlags`).
 */
export function settingsPageFeatures(features: Features, sso_provider: string | null | undefined): Features {
  return !features.sso && sso_provider === 'entra' ? { ...features, sso: true } : features;
}

export function useSettingsPageFeatures(): Features {
  const { config } = useFeatures();
  const { tenantAuth } = useAuth();
  const provider = tenantAuth?.sso_provider ?? null;
  return React.useMemo(() => settingsPageFeatures(config.features, provider), [config.features, provider]);
}
