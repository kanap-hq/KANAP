import { InstallationDomain } from './installation-settings';

/** What an NVD key may hold: visible ASCII, no space or line break (it travels in a header). */
export const NVD_KEY_PATTERN = /^[\x21-\x7e]+$/;

/**
 * The external feeds of the installation (table `installation_feed_settings`): the five switches
 * and the NVD key. In the cloud they hold for every workspace. The defaults are those the code read
 * from the file before the settings existed: the vulnerabilities and the living catalog on in the
 * cloud and off on-premise, the CVE.org list, the Kadratis feed and the Linux packages following the vulnerabilities. A switch is read from
 * the file as `parseBoolean` reads it. `NVD_API_BASE_URL`, the mirrors of the other sources and
 * `ENDOFLIFE_API_BASE_URL` stay in the file.
 *
 * A switch holds at once, in every process at its next refresh of the snapshot: the routes, the
 * pages, the columns, Kad's tools and `GET /config/public` read `Features` at each request, and the
 * scheduled tasks read it at the head of each run.
 */
export const FEEDS_INSTALLATION_DOMAIN: InstallationDomain = {
  name: 'feeds',
  table: 'installation_feed_settings',
  settings: [
    // The NVD feed and the exploitation signals (CISA, EU, EPSS, EUVD): one switch.
    {
      key: 'vulnerability_feed_enabled', column: 'vulnerability_feed_enabled', env: 'VULNERABILITY_FEED_ENABLED', type: 'boolean',
      default: (context) => !context.singleTenant,
    },
    // The CVE.org list, read by the vulnerability feed's task: without effect while the vulnerabilities are off.
    {
      key: 'cve_list_feed_enabled', column: 'cve_list_feed_enabled', env: 'CVE_LIST_FEED_ENABLED', type: 'boolean',
      default: (context) => context.value('vulnerability_feed_enabled') === true,
    },
    // The fixes announced by vendors, read from the Kadratis feed: as the CVE.org list.
    {
      key: 'kadratis_feed_enabled', column: 'kadratis_feed_enabled', env: 'KADRATIS_FEED_ENABLED', type: 'boolean',
      default: (context) => context.value('vulnerability_feed_enabled') === true,
    },
    // What the Linux distributions publish of their packages: as the CVE.org list.
    {
      key: 'linux_packages_feed_enabled', column: 'linux_packages_feed_enabled', env: 'LINUX_PACKAGES_FEED_ENABLED', type: 'boolean',
      default: (context) => context.value('vulnerability_feed_enabled') === true,
    },
    // The living catalog of technologies (endoflife.date).
    {
      key: 'technology_catalog_sync_enabled', column: 'technology_catalog_sync_enabled', env: 'TECHNOLOGY_CATALOG_SYNC_ENABLED', type: 'boolean',
      default: (context) => !context.singleTenant,
    },
    // Raises the NVD request rate from 5 to 50 requests per 30 seconds. Sent in the `apiKey` header:
    // visible ASCII only.
    {
      key: 'nvd_api_key', column: 'nvd_api_key_encrypted', env: 'NVD_API_KEY', type: 'secret', auditKey: 'nvd_api_key_set',
      maxLength: 256, pattern: NVD_KEY_PATTERN,
    },
  ],
  features: (value) => ({
    VULNERABILITY_FEED_ENABLED: value('vulnerability_feed_enabled') === true,
    CVE_LIST_FEED_ENABLED: value('cve_list_feed_enabled') === true,
    KADRATIS_FEED_ENABLED: value('kadratis_feed_enabled') === true,
    LINUX_PACKAGES_FEED_ENABLED: value('linux_packages_feed_enabled') === true,
    TECHNOLOGY_CATALOG_SYNC_ENABLED: value('technology_catalog_sync_enabled') === true,
  }),
};
