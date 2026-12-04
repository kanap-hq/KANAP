import { InstallationDomain, InstallationSettingValue } from './installation-settings';

/** The path Microsoft returns to after a sign-in (`auth/entra/callback`). */
export const ENTRA_CALLBACK_PATH = '/api/auth/entra/callback';

/** The authorities that name no directory: any work account, any personal account, both. */
const SHARED_AUTHORITIES = new Set(['common', 'organizations', 'consumers']);

/**
 * The return address when none is set, on site: the address of the installation (`APP_BASE_URL`,
 * else `PUBLIC_APP_URL`, its origin, as `resolveConfiguredAppBaseUrl` reads it on site) followed by
 * the callback path. Null without a readable address. Not imported from common/url.ts, which loads
 * config/features.ts, which loads the installation domains.
 */
export function defaultEntraRedirectUri(env: NodeJS.ProcessEnv): string | null {
  for (const name of ['APP_BASE_URL', 'PUBLIC_APP_URL']) {
    const raw = String(env[name] ?? '').trim();
    if (!raw) continue;
    try {
      const url = new URL(raw);
      if (url.protocol === 'http:' || url.protocol === 'https:') return `${url.origin}${ENTRA_CALLBACK_PATH}`;
    } catch {
      // Not an address: the next name, else none.
    }
  }
  return null;
}

/** An address of the right shape: the scheme, a host, no user or password in it. */
function isAddress(value: string, schemes: readonly string[]): boolean {
  try {
    const url = new URL(value);
    return schemes.includes(url.protocol) && !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}

/**
 * The directory an authority names (`https://login.microsoftonline.com/<directory>`), or null for
 * an authority shared by every directory (`common`, `organizations`, `consumers`) or one that
 * cannot be read.
 */
export function entraAuthorityDirectory(authority: string): string | null {
  try {
    const [segment] = new URL(authority).pathname.split('/').filter(Boolean);
    if (!segment || SHARED_AUTHORITIES.has(segment.toLowerCase())) return null;
    return segment;
  } catch {
    return null;
  }
}

/** The Microsoft application has what a sign-in needs: its id, its secret, the authority and the return address. */
export function entraApplicationComplete(value: (key: string) => InstallationSettingValue | null): boolean {
  return ['client_id', 'client_secret', 'authority', 'redirect_uri'].every((key) => value(key) !== null);
}

/**
 * The Microsoft Entra application of the installation (table `installation_entra_settings`): its
 * id, its secret, the sign-in authority and the return address. One group: as soon as the file
 * sets one of the four variables, the four are read from the file only (the missing ones stay
 * missing). Set on the screen on site only (the routes answer 404 in the cloud, where the file
 * holds it, and a row stored there is ignored: `storedModes`). The secret goes only to the
 * authority it was entered for. `ENTRA_STATE_SECRET` and `ENTRA_ENRICH_PROFILE` stay in the file.
 */
export const ENTRA_INSTALLATION_DOMAIN: InstallationDomain = {
  name: 'entra',
  table: 'installation_entra_settings',
  // In the cloud the file alone holds the application: a stored row is ignored.
  storedModes: ['single-tenant'],
  settings: [
    { key: 'client_id', column: 'client_id', env: 'ENTRA_CLIENT_ID', type: 'string', maxLength: 200, default: null, group: 'entra' },
    {
      key: 'client_secret', column: 'client_secret_encrypted', env: 'ENTRA_CLIENT_SECRET', type: 'secret', auditKey: 'client_secret_set',
      maxLength: 1024, destination: ['authority'], group: 'entra',
    },
    { key: 'authority', column: 'authority', env: 'ENTRA_AUTHORITY', type: 'string', maxLength: 400, default: null, group: 'entra' },
    {
      key: 'redirect_uri', column: 'redirect_uri', env: 'ENTRA_REDIRECT_URI', type: 'string', maxLength: 400, group: 'entra',
      // On site the address of the installation gives it; in the cloud the file sets it.
      default: (context) => (context.singleTenant ? defaultEntraRedirectUri(context.env) : null),
    },
  ],
  features: (value) => ({ ENTRA_SSO: entraApplicationComplete(value) }),
  validate: (after) => {
    // A group the file sets is the file's business.
    if (after.locked('authority')) return null;
    const authority = after.value('authority');
    if (after.written('authority') && typeof authority === 'string' && !isAddress(authority, ['https:'])) {
      return { code: 'entra_authority_invalid', setting: 'authority', message: 'The authority must be an https address.' };
    }
    const redirect = after.value('redirect_uri');
    if (after.written('redirect_uri') && typeof redirect === 'string' && !isAddress(redirect, ['https:', 'http:'])) {
      return { code: 'entra_redirect_uri_invalid', setting: 'redirect_uri', message: 'The return address must be an http or https address.' };
    }
    return null;
  },
};
