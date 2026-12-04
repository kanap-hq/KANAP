// url.ts imports this module as well: only functions cross between the two, called after load.
import { resolveConfiguredAppBaseUrl } from './url';
import { parseDeploymentMode } from './deployment-mode';
import { PRODUCT_NAME } from '../config/product';
import { tokenDurationWarning } from '../auth/token-ttl.util';
import { apiWorkersConfigWarning } from './cluster/process-role';
import { settingsEncryptionSecret } from '../installation/settings-encryption-secret';
import { defaultEntraRedirectUri } from '../installation/entra-installation-settings.domain';

export function requireEnv(name: string, env: NodeJS.ProcessEnv = process.env): string {
  const value = env[name];
  if (!value || value.trim() === '') {
    throw new Error(`FATAL: ${name} environment variable is required`);
  }
  return value;
}

export function requireJwtSecret(env: NodeJS.ProcessEnv = process.env): string {
  return requireEnv('JWT_SECRET', env);
}

export function requireAppBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const value = env.APP_BASE_URL || env.PUBLIC_APP_URL;
  if (!value || value.trim() === '') {
    throw new Error('FATAL: APP_BASE_URL environment variable is required');
  }
  return value;
}

export function parseBoolean(raw: string | undefined): boolean {
  const value = (raw || '').trim().toLowerCase();
  return value === 'true' || value === '1' || value === 'yes' || value === 'y' || value === 'on';
}

export { parseDeploymentMode } from './deployment-mode';

/**
 * CORS pattern entry. Can be:
 * - Exact origin: "https://app.kanap.net"
 * - Wildcard subdomain: "https://*.kanap.net" (matches any subdomain)
 * - Wildcard port: "http://localhost:*" (matches any port)
 */
export interface CorsPattern {
  protocol: string;
  host: string; // may contain leading "*." for wildcard subdomain
  port: string; // may be "*" for wildcard port, or empty for default
}

function parseCorsPattern(value: string): CorsPattern | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  // Handle wildcard patterns that aren't valid URLs
  // e.g., "https://*.kanap.net" or "http://localhost:*"
  const wildcardMatch = trimmed.match(/^(https?):\/\/(\*\.[^:/]+|\*|[^:/]+)(?::(\*|\d+))?$/);
  if (wildcardMatch) {
    const [, protocol, host, port] = wildcardMatch;
    return { protocol: protocol + ':', host, port: port || '' };
  }

  // Try parsing as a standard URL for exact origins
  try {
    const url = new URL(trimmed);
    // Extract port, accounting for default ports
    let port = url.port;
    if (!port) {
      port = ''; // Use empty string for default port
    }
    return { protocol: url.protocol, host: url.hostname, port };
  } catch {
    return null;
  }
}

export function parseCorsPatterns(env: NodeJS.ProcessEnv = process.env): CorsPattern[] {
  const raw = env.CORS_ORIGINS;
  if (!raw) return [];
  const patterns: CorsPattern[] = [];
  const seen = new Set<string>();
  for (const entry of raw.split(',')) {
    const pattern = parseCorsPattern(entry);
    if (pattern) {
      const key = `${pattern.protocol}//${pattern.host}:${pattern.port}`;
      if (!seen.has(key)) {
        seen.add(key);
        patterns.push(pattern);
      }
    }
  }
  return patterns;
}

/**
 * Check if an origin matches any of the configured CORS patterns.
 * Supports:
 * - Exact match: "https://app.kanap.net"
 * - Wildcard subdomain: "https://*.kanap.net" matches "https://tenant.kanap.net"
 * - Wildcard port: "http://localhost:*" matches "http://localhost:5173"
 */
export function matchesCorsOrigin(origin: string, patterns: CorsPattern[]): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  const originProtocol = parsed.protocol;
  const originHost = parsed.hostname.toLowerCase();
  const originPort = parsed.port; // empty string if default port

  for (const pattern of patterns) {
    // Protocol must match exactly
    if (pattern.protocol !== originProtocol) continue;

    // Check port
    if (pattern.port !== '*' && pattern.port !== originPort) continue;

    // Check host
    if (pattern.host.startsWith('*.')) {
      // Wildcard subdomain: *.kanap.net matches foo.kanap.net and bar.kanap.net
      const domain = pattern.host.slice(2).toLowerCase();
      if (originHost === domain || originHost.endsWith('.' + domain)) {
        return true;
      }
    } else if (pattern.host === '*') {
      // Full wildcard host (rare, but supported)
      return true;
    } else {
      // Exact host match
      if (pattern.host.toLowerCase() === originHost) {
        return true;
      }
    }
  }

  return false;
}

// Legacy function for backward compatibility (deprecated)
export function parseCorsOrigins(): string[] {
  const patterns = parseCorsPatterns();
  // Return only exact origins (no wildcards) for backward compat
  return patterns
    .filter(p => !p.host.includes('*') && p.port !== '*')
    .map(p => {
      const portSuffix = p.port ? `:${p.port}` : '';
      return `${p.protocol}//${p.host}${portSuffix}`;
    });
}

/** A pattern with a `*` in its host or port (`https://*.kanap.net`, `http://localhost:*`). */
export function isWildcardCorsPattern(pattern: CorsPattern): boolean {
  return pattern.host.includes('*') || pattern.port === '*';
}

export function formatCorsPattern(pattern: CorsPattern): string {
  return `${pattern.protocol}//${pattern.host}${pattern.port ? `:${pattern.port}` : ''}`;
}

/** The run-mode value: `APP_ENV`, or `NODE_ENV` when `APP_ENV` is absent. */
export function getEnvMode(env: NodeJS.ProcessEnv = process.env): string {
  return (env.APP_ENV || env.NODE_ENV || '').trim().toLowerCase();
}

/**
 * The run mode the API applies:
 * - `development`: the run-mode value is explicitly development, dev, local or test. Only this
 *   mode turns on the workstation conveniences (links that follow a local development host,
 *   CORS open to every origin when `CORS_ORIGINS` is empty, the `*` platform-admin allowlist).
 * - `production`: the value is explicitly production or prod. Blocking start-up checks and the
 *   forced `Secure` cookie attribute apply.
 * - `unspecified`: any other value, or none (an installation that never set `APP_ENV`). The
 *   production rules apply to links, browser origins and platform administration; what could
 *   stop an installation from starting or from working over HTTP stays as it was or is a
 *   start-up warning.
 */
export type RuntimeMode = 'development' | 'production' | 'unspecified';

const DEVELOPMENT_MODE_VALUES = new Set(['development', 'dev', 'local', 'test']);
const PRODUCTION_MODE_VALUES = new Set(['production', 'prod']);

export function getRuntimeMode(env: NodeJS.ProcessEnv = process.env): RuntimeMode {
  const value = getEnvMode(env);
  if (PRODUCTION_MODE_VALUES.has(value)) return 'production';
  if (DEVELOPMENT_MODE_VALUES.has(value)) return 'development';
  return 'unspecified';
}

export function isProductionEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return getRuntimeMode(env) === 'production';
}

export function isDevelopmentEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return getRuntimeMode(env) === 'development';
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export type StartupEnvReport = {
  mode: RuntimeMode;
  /** One line each, to print as start-up warnings. */
  warnings: string[];
};

/**
 * Start-up checks of the environment. Throws only where the API refuses to start:
 * `DEPLOYMENT_MODE` outside `single-tenant`, `multi-tenant` or unset, `DATABASE_URL` or
 * `JWT_SECRET` missing, `SETTINGS_ENCRYPTION_SECRET` and `AI_SETTINGS_ENCRYPTION_SECRET` set to
 * different values, and in production mode `APP_BASE_URL` or `CORS_ORIGINS` missing.
 * Everything else is returned as a warning, including a token lifetime, `API_WORKERS`,
 * `S3_BUCKET` or a Microsoft Entra variable the API will not use as written. The lead process prints the lines once per start.
 */
export function validateStartupEnv(
  env: NodeJS.ProcessEnv = process.env,
  options: { singleTenant: boolean },
): StartupEnvReport {
  // Same check as config/features.ts, which reads the variable once at load. Repeated here so a
  // caller that validates an env object (and the start-up path) refuses a typo with this message.
  parseDeploymentMode(env.DEPLOYMENT_MODE);
  requireEnv('DATABASE_URL', env);
  requireEnv('JWT_SECRET', env);
  // SETTINGS_ENCRYPTION_SECRET and its former name AI_SETTINGS_ENCRYPTION_SECRET set to different
  // values: the stored secrets would become unreadable (installation/settings-encryption-secret.ts).
  settingsEncryptionSecret(env);
  const mode = getRuntimeMode(env);
  const warnings: string[] = [];

  if (mode === 'unspecified') {
    warnings.push(
      `[ENV] APP_ENV is ${env.APP_ENV ? `"${String(env.APP_ENV).trim()}"` : 'not set'}: production rules apply to links, browser origins and platform administration. Set APP_ENV=production (or development on a workstation).`,
    );
  }

  const appBaseUrl = String(env.APP_BASE_URL || env.PUBLIC_APP_URL || '').trim();
  // No application address for links and origins (multi-tenant also reads APP_URL). Same test
  // as the origin policy (common/cors-policy.ts).
  const noAppAddress = resolveConfiguredAppBaseUrl(null, env, options.singleTenant) === null;
  if (mode === 'production') {
    requireAppBaseUrl(env);
  } else if (noAppAddress && !appBaseUrl) {
    warnings.push(
      `[CONFIG] APP_BASE_URL is not set: password reset and invitation emails, notification links and sign-in redirects are refused. Set APP_BASE_URL to the address users open ${PRODUCT_NAME} at (for example https://kanap.example.com).`,
    );
  }
  if (appBaseUrl && !isHttpUrl(appBaseUrl)) {
    warnings.push(`[CONFIG] APP_BASE_URL is not a valid http(s) address: set it to the address users open ${PRODUCT_NAME} at (for example https://kanap.example.com).`);
  }
  // Trial sign-ups (multi-tenant only) link to the public website (public/public.controller.ts).
  if (!options.singleTenant && mode !== 'development' && !String(env.MARKETING_BASE_URL || '').trim()) {
    warnings.push(
      '[CONFIG] MARKETING_BASE_URL is not set: trial sign-ups are refused because the activation email has no link. Set MARKETING_BASE_URL to the address of the public website (for example https://www.example.com).',
    );
  }

  const patterns = parseCorsPatterns(env);
  if (patterns.length === 0) {
    if (mode === 'production') {
      throw new Error('FATAL: CORS_ORIGINS must be set in production. Example: CORS_ORIGINS=https://*.kanap.net');
    }
    if (mode === 'development') {
      warnings.push('[CORS] CORS_ORIGINS not set; allowing all origins (development only)');
    } else if (noAppAddress) {
      warnings.push(
        `[CORS] CORS_ORIGINS and APP_BASE_URL are not set: browsers are still allowed from every origin in this version; a later version allows only the configured addresses. Set CORS_ORIGINS and APP_BASE_URL to the exact address users open ${PRODUCT_NAME} at (for example https://kanap.example.com).`,
      );
    } else {
      warnings.push(
        `[CORS] CORS_ORIGINS is not set: browsers are allowed only from APP_BASE_URL and from the address of each request. Set CORS_ORIGINS to the exact address users open ${PRODUCT_NAME} at (for example https://kanap.example.com).`,
      );
    }
  } else if (options.singleTenant && mode !== 'development') {
    for (const pattern of patterns.filter(isWildcardCorsPattern)) {
      warnings.push(
        `[CORS] CORS_ORIGINS entry ${formatCorsPattern(pattern)} is a pattern: it is still accepted in this version. Replace it with the exact address users open ${PRODUCT_NAME} at (for example https://kanap.example.com); a later version accepts exact addresses only.`,
      );
    }
  }

  for (const warning of [
    // The refresh token and the two links are installation settings: their warnings come from
    // InstallationSettingsService at start (installation/security-installation-settings.domain.ts).
    tokenDurationWarning('JWT_ACCESS_TOKEN_TTL', env.JWT_ACCESS_TOKEN_TTL),
    apiWorkersConfigWarning(env.API_WORKERS),
    s3BucketWarning(env),
    entraConfigWarning(env, options),
  ]) {
    if (warning) warnings.push(warning);
  }

  return { mode, warnings };
}

/**
 * `S3StorageService` keeps an empty bucket and throws on the first storage call. The storage
 * module builds that service for `FILES_STORAGE=s3` and for every other value, including unset.
 */
function s3BucketWarning(env: NodeJS.ProcessEnv): string | null {
  const raw = env.S3_BUCKET;
  if (typeof raw === 'string' && raw.trim() !== '') return null;
  const named = typeof raw === 'string' && raw !== '' ? `is ${JSON.stringify(raw)}` : 'is not set';
  return `[CONFIG] S3_BUCKET ${named}: file storage fails at the first upload or download. Set S3_BUCKET to the name of the bucket.`;
}

const ENTRA_VARIABLES = ['ENTRA_CLIENT_ID', 'ENTRA_CLIENT_SECRET', 'ENTRA_AUTHORITY', 'ENTRA_REDIRECT_URI'] as const;

/**
 * The file sets the Microsoft application as a whole (installation/entra-installation-settings.domain.ts):
 * as soon as it sets one of the four variables, the screen cannot set the others, and without one
 * of them every Entra sign-in fails. On site the return address has a default, the address of the
 * installation followed by the callback path. Names the missing ones, never a value.
 */
export function entraConfigWarning(env: NodeJS.ProcessEnv, options: { singleTenant: boolean }): string | null {
  const set = (name: string) => !!String(env[name] ?? '').trim();
  const given = ENTRA_VARIABLES.filter(set);
  if (given.length === 0) return null;
  const missing = ENTRA_VARIABLES.filter((name) => !set(name)
    && !(name === 'ENTRA_REDIRECT_URI' && options.singleTenant && defaultEntraRedirectUri(env) !== null));
  if (missing.length === 0) return null;
  return `[CONFIG] ${given.join(', ')} ${given.length === 1 ? 'is' : 'are'} set without ${missing.join(', ')}: Microsoft Entra sign-in fails until the file sets them too (a file that sets part of the Microsoft application holds all of it).`;
}
