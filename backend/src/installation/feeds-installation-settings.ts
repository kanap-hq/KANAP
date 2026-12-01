import { FEEDS_INSTALLATION_DOMAIN } from './feeds-installation-settings.domain';
import { installationSettingsSnapshot } from './installation-settings.snapshot';

// The reading site of the NVD key: the file, else the database, else none (installation-settings.ts),
// resolved at each call against this process's snapshot. The switches are read through `Features`.

/** The NVD API key, or null when none is set. */
export function nvdApiKey(): string | null {
  const value = installationSettingsSnapshot.value(FEEDS_INSTALLATION_DOMAIN, 'nvd_api_key');
  return typeof value === 'string' && value !== '' ? value : null;
}
