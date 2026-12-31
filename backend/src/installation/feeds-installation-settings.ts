import { Features } from '../config/features';
import { FEEDS_INSTALLATION_DOMAIN } from './feeds-installation-settings.domain';
import { installationSettingsSnapshot } from './installation-settings.snapshot';
import type { InstallationSettingsService } from './installation-settings.service';

// The reading site of the NVD key: the file, else the database, else none (installation-settings.ts),
// resolved at each call against this process's snapshot. The switches are read through `Features`,
// except by the feeds' own passes (`feedSwitchNow`).

/** The switches a feed's pass reads again before it calls out. */
export type FeedPassSwitch = 'vulnerability_feed_enabled' | 'kadratis_feed_enabled' | 'linux_packages_feed_enabled' | 'technology_catalog_sync_enabled';

const SNAPSHOT_SWITCH: Record<FeedPassSwitch, () => boolean> = {
  vulnerability_feed_enabled: () => Features.VULNERABILITY_FEED_ENABLED,
  kadratis_feed_enabled: () => Features.KADRATIS_FEED_ENABLED,
  linux_packages_feed_enabled: () => Features.LINUX_PACKAGES_FEED_ENABLED,
  technology_catalog_sync_enabled: () => Features.TECHNOLOGY_CATALOG_SYNC_ENABLED,
};

/**
 * A feed's switch as it applies now (the file, else the database, else the default), read again
 * from the database: a pass that runs in a process whose snapshot has not followed yet (up to 30
 * seconds) still sees a change another process stored, at its head and before each product. Without
 * the service (a spec that builds the pass by hand), or when the row cannot be read, this process's
 * snapshot (`Features`).
 */
export async function feedSwitchNow(
  settings: Pick<InstallationSettingsService, 'currentValue'> | undefined,
  key: FeedPassSwitch,
): Promise<boolean> {
  if (settings) {
    try {
      return (await settings.currentValue('feeds', key)) === true;
    } catch {
      // The database cannot be read: the snapshot decides, and the pass meets the failure on its own.
    }
  }
  return SNAPSHOT_SWITCH[key]();
}

/** The NVD API key, or null when none is set. */
export function nvdApiKey(): string | null {
  const value = installationSettingsSnapshot.value(FEEDS_INSTALLATION_DOMAIN, 'nvd_api_key');
  return typeof value === 'string' && value !== '' ? value : null;
}
