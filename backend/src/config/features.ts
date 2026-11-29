import { parseDeploymentMode } from '../common/deployment-mode';
import { parseBoolean } from '../common/env';
import { installationSettingsSnapshot } from '../installation/installation-settings.snapshot';

// Throws at load on any value other than single-tenant, multi-tenant or unset (unset is
// multi-tenant). validateStartupEnv repeats the check for an env object passed to it.
const deploymentMode = parseDeploymentMode(process.env.DEPLOYMENT_MODE);
const isSingleTenant = deploymentMode === 'single-tenant';
const vulnerabilityFeedEnabled = (process.env.VULNERABILITY_FEED_ENABLED ?? '').trim()
  ? parseBoolean(process.env.VULNERABILITY_FEED_ENABLED)
  : !isSingleTenant;
// The switches that follow an installation setting (installation/): here the value with an empty
// database (the file, else the default). InstallationSettingsService rewrites the field when the
// value stored in the database changes it, at each refresh.
const installationFeatures = installationSettingsSnapshot.featuresAtLoad();

export const Features = {
  DEPLOYMENT_MODE: deploymentMode,
  SINGLE_TENANT: isSingleTenant,
  STRIPE_BILLING: !isSingleTenant && !!process.env.STRIPE_SECRET_KEY,
  ENTRA_SSO: !!process.env.ENTRA_CLIENT_ID,
  // An e-mail transport with what it needs (the file, else the installation's Email page).
  EMAIL_ENABLED: installationFeatures.EMAIL_ENABLED === true,
  AI_CHAT_ENABLED: parseBoolean(process.env.AI_CHAT_ENABLED),
  AI_MCP_ENABLED: parseBoolean(process.env.AI_MCP_ENABLED),
  AI_SETTINGS_ENABLED: parseBoolean(process.env.AI_SETTINGS_ENABLED),
  // The web search key (BRAVE_SEARCH_API_KEY, else the one set on the installation's AI page).
  AI_WEB_SEARCH_READY: installationFeatures.AI_WEB_SEARCH_READY === true,
  // The living catalog of technologies reads endoflife.date (or ENDOFLIFE_API_BASE_URL): on by
  // default in the cloud, off by default on-premise, where the catalog shipped with each version is
  // synced at start. TECHNOLOGY_CATALOG_SYNC_ENABLED set either way wins.
  TECHNOLOGY_CATALOG_SYNC_ENABLED: (process.env.TECHNOLOGY_CATALOG_SYNC_ENABLED ?? '').trim()
    ? parseBoolean(process.env.TECHNOLOGY_CATALOG_SYNC_ENABLED)
    : !isSingleTenant,
  // The NVD feed needs the way out to the NVD or a mirror (NVD_API_BASE_URL): on by default in the
  // cloud, off by default on-premise. VULNERABILITY_FEED_ENABLED set either way wins.
  VULNERABILITY_FEED_ENABLED: vulnerabilityFeedEnabled,
  // The CVE.org list (cvelistV5). Defaults to the vulnerability feed; CVE_LIST_FEED_ENABLED set
  // either way wins. The collector also stays idle while the vulnerability feed itself is off.
  CVE_LIST_FEED_ENABLED: (process.env.CVE_LIST_FEED_ENABLED ?? '').trim()
    ? parseBoolean(process.env.CVE_LIST_FEED_ENABLED)
    : vulnerabilityFeedEnabled,
  // Data imports read an Excel workbook (.xlsx, its first sheet) as well as a CSV file: on by default.
  // IMPORT_XLSX=false brings back the CSV-only imports, a workbook refused with the "save as CSV" sentence.
  IMPORT_XLSX: (process.env.IMPORT_XLSX ?? '').trim() ? parseBoolean(process.env.IMPORT_XLSX) : true,
};
