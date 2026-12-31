import { linkTtlSeconds, parseDurationMs, parseLinkTtl } from '../auth/token-ttl.util';
import { parseDeploymentMode } from '../common/deployment-mode';

/**
 * Installation settings: "the file is master". Each setting takes the
 * value of the configuration file when the file gives a readable one, otherwise the value stored
 * in the database (set on the screen), otherwise the default of the code. A value that is empty or
 * made of spaces counts as absent; a value the reading of today replaces with the default (not a
 * number, zero, negative) is unreadable, counts as absent, and is said in the state. The
 * application never writes the file.
 *
 * A domain is one table of one row (`singleton`), without `tenant_id` or row level security,
 * whose columns stay null until something is set. Its declaration below is all a new domain
 * writes: the service reads, resolves, validates, stores and audits from it.
 */

export type InstallationSettingSource = 'file' | 'database' | 'default';
export type InstallationSettingValue = number | string | boolean;
/** The fields of `Features` (config/features.ts) a domain may set: a new switch is named here. */
export type InstallationFeature =
  | 'AI_WEB_SEARCH_READY'
  | 'EMAIL_ENABLED'
  | 'VULNERABILITY_FEED_ENABLED'
  | 'CVE_LIST_FEED_ENABLED'
  | 'KADRATIS_FEED_ENABLED'
  | 'LINUX_PACKAGES_FEED_ENABLED'
  | 'TECHNOLOGY_CATALOG_SYNC_ENABLED'
  | 'ENTRA_SSO';
/** The deployment modes a setting may exist in (`modes`). */
export type InstallationModeName = 'single-tenant' | 'multi-tenant';

/** What a default may depend on: the mode, and the settings declared before it in the domain. */
export type InstallationDefaultContext = {
  singleTenant: boolean;
  value(key: string): InstallationSettingValue | null;
  /** Whether the file sets a variable of the group, readable or not (`group`). */
  groupInFile(group: string): boolean;
  /** The environment the domain is resolved with: a default derived from a variable outside the domain. */
  env: NodeJS.ProcessEnv;
};

type Default<T> = T | ((context: InstallationDefaultContext) => T);

/** The deployment mode a domain's switches may depend on. */
export type InstallationDeploymentMode = { singleTenant: boolean };

export function installationDeploymentMode(env: NodeJS.ProcessEnv = process.env): InstallationDeploymentMode {
  return { singleTenant: parseDeploymentMode(env.DEPLOYMENT_MODE) === 'single-tenant' };
}

type DeclarationBase = {
  /** The name in the API and in the audit entry. */
  key: string;
  /** The column of the domain table. */
  column: string;
  /** The variable of the configuration file, then the former names it still accepts. */
  env: string;
  aliases?: readonly string[];
  /**
   * The group, or groups, of the setting. As soon as the file sets a variable of a group (readable
   * or not), every setting of that group is locked and takes the file value or its default, never
   * the database: a group the file sets is read from the file only.
   */
  group?: string | readonly string[];
  /** The modes the setting exists in (all when absent): elsewhere it is not in the state, and a write of it is unknown. */
  modes?: readonly InstallationModeName[];
};

/** An integer may have no variable of its own: the screen alone sets it. */
export type IntegerSettingDeclaration = Omit<DeclarationBase, 'env'> & {
  env?: string;
  type: 'integer';
  /**
   * The bounds of a value: the route writes nothing outside them, the database value and, unless
   * `file` says otherwise, the file value are read within them (outside, they count as absent).
   */
  min: number;
  max: number;
  /**
   * The reading of a variable older than the setting, kept as the code read it before so that an
   * installation does not change behaviour on update: below `min` the value cannot be read, above
   * `ceiling` it is read as `ceiling`, and it has no other upper bound.
   */
  file?: { min: number; ceiling?: number };
  default: Default<number>;
};

/**
 * A duration, in seconds: the value the API takes and returns, the bounds, the stored column and
 * the audit entry. The file is read as the code read the variable before the setting existed,
 * `token` as the session tokens (`parseDurationMs`: a whole number followed by s, m, h or d),
 * `link` as the links that set a password (`parseLinkTtl`: a positive whole number of seconds, or
 * a timespan such as `30m`, `2 days`, `1.5h`). The spaces around the value are read. What these
 * readings replace with the default cannot be read, and neither can a duration under one second
 * (`0`, `0m`, a negative one): it counts as absent. The file has no other bound.
 */
export type DurationSettingDeclaration = DeclarationBase & {
  type: 'duration';
  /** The bounds of a value set on the screen, in seconds; the database value is read within them. */
  min: number;
  max: number;
  /**
   * A value set on the screen is a multiple of it, in seconds (60: whole minutes, as the screen
   * offers them and as an e-mail states a link's lifetime). The file is not held to it.
   */
  step?: number;
  file: 'token' | 'link';
  /** In seconds. */
  default: Default<number>;
};

export type SecretSettingDeclaration = DeclarationBase & {
  type: 'secret';
  /** Encrypted in the database; the API and the audit say only whether one is set, under this name. */
  auditKey: string;
  /** The longest value a write accepts. */
  maxLength?: number;
  /**
   * The characters a written value may hold (a key sent in an HTTP header: a line break or a
   * character outside visible ASCII would make every request fail with a message that cites it).
   */
  pattern?: RegExp;
  /**
   * The settings the secret is entered for (an address, a port): a write that changes the resolved
   * value of one of them without bringing a new secret clears the stored one, readable or not, so
   * that it never goes to another destination than the one it was entered for. A write that brings
   * a new secret gives every setting of the destination (`installation_setting_destination_required`).
   */
  destination?: readonly string[];
};

export type StringSettingDeclaration = DeclarationBase & {
  type: 'string';
  maxLength: number;
  default: Default<string | null>;
};

export type BooleanSettingDeclaration = DeclarationBase & {
  type: 'boolean';
  default: Default<boolean>;
};

/** One of a list of values. It may have no variable of its own (a choice the file makes through its group's default). */
export type ChoiceSettingDeclaration = Omit<DeclarationBase, 'env'> & {
  type: 'choice';
  env?: string;
  values: readonly string[];
  default: Default<string | null>;
};

export type InstallationSettingDeclaration =
  | IntegerSettingDeclaration
  | DurationSettingDeclaration
  | SecretSettingDeclaration
  | StringSettingDeclaration
  | BooleanSettingDeclaration
  | ChoiceSettingDeclaration;

/** What a domain's rule reads of a write: the settings as they resolve once it is stored. */
export type InstallationWriteCheck = {
  value(key: string): InstallationSettingValue | null;
  locked(key: string): boolean;
  /** Whether the write sets this setting (given in the body, or a secret cleared with its destination). */
  written(key: string): boolean;
};

/** A domain's refusal of a write: a code of its own, the setting the screen shows it under. */
export type InstallationDomainRefusal = { code: string; setting: string; message: string };

export type InstallationDomain = {
  /** The route segment (`admin/installation/<name>`) and the snapshot key. */
  name: string;
  /** The table, also the audit table name. */
  table: string;
  settings: readonly InstallationSettingDeclaration[];
  /** The modes where a value stored in the database applies (all when absent): elsewhere only the file and the default count. */
  storedModes?: readonly InstallationModeName[];
  /** The switches of `Features` the domain sets, from its resolved values and the deployment mode. */
  features?: (
    value: (key: string) => InstallationSettingValue | null,
    mode: InstallationDeploymentMode,
  ) => Partial<Record<InstallationFeature, boolean>>;
  /**
   * The rule between settings a write must keep (two settings that go together), read on the
   * settings as they resolve once the write is stored; null when it holds.
   */
  validate?: (after: InstallationWriteCheck, mode: InstallationDeploymentMode) => InstallationDomainRefusal | null;
};

export type ResolvedSetting = {
  declaration: InstallationSettingDeclaration;
  /** The resolved value; for a secret, its plain text, never sent out. */
  value: InstallationSettingValue | null;
  source: InstallationSettingSource;
  /** The file gives the value: it cannot be set on the screen. */
  locked: boolean;
  /** The file sets the variable to a value that cannot be read: it counts as absent. */
  fileUnreadable: boolean;
  /**
   * A secret only: the database stores one that cannot be decrypted (the encryption key is
   * missing or another one). It counts as absent; a new value or a clear replaces it.
   */
  storedUnreadable: boolean;
  /** The value without the file and the database. */
  defaultValue: InstallationSettingValue | null;
};

export type ResolvedDomain = Map<string, ResolvedSetting>;

type FileValue = { present: false } | { present: true; readable: false } | { present: true; readable: true; value: InstallationSettingValue };

/**
 * A switch as `parseBoolean` (common/env.ts) reads it. Not imported: common/env.ts loads
 * common/url.ts, which loads config/features.ts, which loads this module.
 */
function parseBoolean(raw: string): boolean {
  const value = raw.trim().toLowerCase();
  return value === 'true' || value === '1' || value === 'yes' || value === 'y' || value === 'on';
}

/** The positive integer the code read before the settings existed: `'12abc'` is 12, `'1.9'` is 1. */
export function parsePositiveInteger(raw: string): number | null {
  const parsed = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * The seconds of a duration of the file (DurationSettingDeclaration), or null when it cannot be
 * read. `token`: as `parseDurationMs`; `link`: as `parseLinkTtl`, then as `jwt.sign` reads it.
 */
export function fileDurationSeconds(raw: string, reading: 'token' | 'link'): number | null {
  const value = raw.trim();
  let seconds: number;
  if (reading === 'token') {
    seconds = Math.floor(parseDurationMs(value, Number.NaN) / 1000);
  } else {
    // `parseLinkTtl` gives its fallback back for what it cannot read: here none, the empty text.
    const ttl = parseLinkTtl(value, '');
    seconds = ttl === '' ? Number.NaN : linkTtlSeconds(ttl);
  }
  return Number.isFinite(seconds) && seconds >= 1 ? seconds : null;
}

function fileValue(declaration: InstallationSettingDeclaration, env: NodeJS.ProcessEnv): FileValue {
  const raw = [declaration.env, ...(declaration.aliases ?? [])]
    .filter((name): name is string => typeof name === 'string')
    .map((name) => env[name])
    .find((value): value is string => typeof value === 'string' && value.trim() !== '');
  if (raw === undefined) return { present: false };
  switch (declaration.type) {
    case 'integer': {
      // As the code read the variables before the settings: `'12abc'` is 12, `'1.9'` is 1.
      const parsed = Number.parseInt(raw.trim(), 10);
      const reading = declaration.file;
      if (!Number.isFinite(parsed) || parsed < (reading ? reading.min : declaration.min)) return { present: true, readable: false };
      if (reading) {
        return { present: true, readable: true, value: reading.ceiling !== undefined ? Math.min(parsed, reading.ceiling) : parsed };
      }
      if (parsed > declaration.max) return { present: true, readable: false };
      return { present: true, readable: true, value: parsed };
    }
    case 'duration': {
      const seconds = fileDurationSeconds(raw, declaration.file);
      return seconds === null ? { present: true, readable: false } : { present: true, readable: true, value: seconds };
    }
    case 'boolean':
      return { present: true, readable: true, value: parseBoolean(raw) };
    case 'choice': {
      const value = raw.trim();
      return declaration.values.includes(value) ? { present: true, readable: true, value } : { present: true, readable: false };
    }
    case 'secret':
    case 'string':
      // Trimmed, as the code read a text of the file before the settings existed.
      return { present: true, readable: true, value: raw.trim() };
  }
}

function databaseValue(declaration: InstallationSettingDeclaration, row: Record<string, unknown> | null): InstallationSettingValue | null {
  const value = row?.[declaration.key];
  if (value === null || value === undefined) return null;
  switch (declaration.type) {
    case 'integer':
    case 'duration': {
      const number = typeof value === 'number' ? value : Number(value);
      return Number.isInteger(number) && number >= declaration.min && number <= declaration.max ? number : null;
    }
    case 'boolean':
      return typeof value === 'boolean' ? value : null;
    case 'choice':
      return typeof value === 'string' && declaration.values.includes(value) ? value : null;
    case 'secret':
    case 'string':
      return typeof value === 'string' && value.trim() !== '' ? value : null;
  }
}

function groupsOf(declaration: InstallationSettingDeclaration): readonly string[] {
  if (declaration.group === undefined) return [];
  return typeof declaration.group === 'string' ? [declaration.group] : declaration.group;
}

/** The settings of the domain that exist in the mode (`modes`). */
function declarationsIn(domain: InstallationDomain, singleTenant: boolean): InstallationSettingDeclaration[] {
  const mode: InstallationModeName = singleTenant ? 'single-tenant' : 'multi-tenant';
  return domain.settings.filter((declaration) => !declaration.modes || declaration.modes.includes(mode));
}

function defaultValue(declaration: InstallationSettingDeclaration, context: InstallationDefaultContext): InstallationSettingValue | null {
  if (declaration.type === 'secret') return null;
  const value = declaration.default;
  return typeof value === 'function' ? value(context) : value;
}

/**
 * Resolves each setting of a domain that exists in the mode, in the order of its declaration.
 * `row` holds the values stored in the database by setting key (a secret already decrypted), or
 * null without a row; `storedUnreadable` the keys of the secrets stored that cannot be decrypted.
 */
export function resolveDomain(
  domain: InstallationDomain,
  row: Record<string, unknown> | null,
  env: NodeJS.ProcessEnv = process.env,
  storedUnreadable: ReadonlySet<string> = new Set(),
): ResolvedDomain {
  const resolved: ResolvedDomain = new Map();
  const singleTenant = installationDeploymentMode(env).singleTenant;
  const declarations = declarationsIn(domain, singleTenant);
  const storedApplies = !domain.storedModes || domain.storedModes.includes(singleTenant ? 'single-tenant' : 'multi-tenant');
  const files = new Map(declarations.map((declaration) => [declaration.key, fileValue(declaration, env)] as const));
  const groupsInFile = new Set(declarations.filter((declaration) => files.get(declaration.key)!.present).flatMap(groupsOf));
  const context: InstallationDefaultContext = {
    singleTenant,
    value: (key) => resolved.get(key)?.value ?? null,
    groupInFile: (group) => groupsInFile.has(group),
    env,
  };
  for (const declaration of declarations) {
    const file = files.get(declaration.key)!;
    const fallback = defaultValue(declaration, context);
    const stored = storedApplies ? databaseValue(declaration, row) : null;
    const base = {
      declaration,
      defaultValue: fallback,
      fileUnreadable: file.present && !file.readable,
      storedUnreadable: storedApplies && declaration.type === 'secret' && storedUnreadable.has(declaration.key),
    };
    if (file.present && file.readable) {
      resolved.set(declaration.key, { ...base, value: file.value, source: 'file', locked: true });
    } else if (groupsOf(declaration).some((group) => groupsInFile.has(group))) {
      // The file sets the group: its settings are read from the file only.
      resolved.set(declaration.key, { ...base, value: fallback, source: 'default', locked: true });
    } else if (stored !== null) {
      resolved.set(declaration.key, { ...base, value: stored, source: 'database', locked: false });
    } else {
      resolved.set(declaration.key, { ...base, value: fallback, source: 'default', locked: false });
    }
  }
  return resolved;
}

/**
 * A secret: whether one applies (`has_value`, never the value), and `stored_unreadable` when the
 * database stores one that cannot be decrypted (the encryption key is missing or another one): it
 * does not apply, a new value or a clear replaces it.
 */
export type SecretSettingState = {
  has_value: boolean;
  stored_unreadable: boolean;
  source: InstallationSettingSource;
  locked: boolean;
  file_unreadable: boolean;
  max_length?: number;
};
export type ValueSettingState = {
  value: InstallationSettingValue | null;
  default: InstallationSettingValue | null;
  source: InstallationSettingSource;
  locked: boolean;
  file_unreadable: boolean;
  min?: number;
  max?: number;
  max_length?: number;
  values?: readonly string[];
};

/** The state the API returns: never a secret, only whether one is set. */
export function domainState(resolved: ResolvedDomain): Record<string, SecretSettingState | ValueSettingState> {
  const state: Record<string, SecretSettingState | ValueSettingState> = {};
  for (const [key, setting] of resolved) {
    const common = { source: setting.source, locked: setting.locked, file_unreadable: setting.fileUnreadable };
    const declaration = setting.declaration;
    if (declaration.type === 'secret') {
      state[key] = {
        has_value: setting.value !== null,
        stored_unreadable: setting.storedUnreadable,
        ...common,
        ...(declaration.maxLength !== undefined ? { max_length: declaration.maxLength } : {}),
      };
      continue;
    }
    state[key] = {
      value: setting.value,
      default: setting.defaultValue,
      ...common,
      ...(declaration.type === 'integer' || declaration.type === 'duration' ? { min: declaration.min, max: declaration.max } : {}),
      ...(declaration.type === 'string' ? { max_length: declaration.maxLength } : {}),
      ...(declaration.type === 'choice' ? { values: [...declaration.values] } : {}),
    };
  }
  return state;
}

export type InstallationSettingWriteErrorCode =
  | 'installation_setting_unknown'
  | 'installation_setting_locked'
  | 'installation_setting_invalid'
  | 'installation_setting_destination_required'
  | 'settings_encryption_unavailable';

export class InstallationSettingWriteError extends Error {
  constructor(
    /** One of the codes above, or the code of a domain's rule (`validate`). */
    readonly code: InstallationSettingWriteErrorCode | InstallationDomainRefusal['code'],
    readonly setting: string | null,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'InstallationSettingWriteError';
  }
}

export type WriteOptions = {
  /** Whether a secret can be stored (the encryption key is set). */
  canEncrypt: boolean;
  /** The values stored by setting key (a secret decrypted), or null without a row. */
  row?: Record<string, unknown> | null;
  env?: NodeJS.ProcessEnv;
  /** A setting the file gives is left out of the write instead of refused (a test of the values on the screen). */
  ignoreLocked?: boolean;
};

/**
 * The values a write sets, by setting key: null clears the stored value (the file or the default
 * applies again). Refuses an unknown setting, a setting the file gives, a value outside its type
 * or its bounds, a secret while no encryption key is set, and a new secret without every setting
 * of its destination in the body (null: the default). Then a stored secret whose
 * destination the write changes, without a new one, is cleared (`destination`), and the domain's
 * rule is read on the settings as they resolve once the write is stored (`validate`).
 */
export function validateWrite(
  domain: InstallationDomain,
  body: unknown,
  resolved: ResolvedDomain,
  options: WriteOptions,
): Map<string, InstallationSettingValue | null> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new InstallationSettingWriteError('installation_setting_invalid', null, 'The body must be an object of settings.');
  }
  const values = new Map<string, InstallationSettingValue | null>();
  for (const [key, raw] of Object.entries(body as Record<string, unknown>)) {
    const setting = resolved.get(key);
    if (!setting) throw new InstallationSettingWriteError('installation_setting_unknown', key, `${key} is not a setting of this page.`);
    if (setting.locked) {
      if (options.ignoreLocked) continue;
      throw new InstallationSettingWriteError('installation_setting_locked', key, `${key} is set in the configuration file.`);
    }
    values.set(key, validateValue(setting.declaration, raw, options));
  }

  // A new secret comes with every setting of its destination (null: the default), so that it is
  // stored for the destination the person saw, not one another write set in between. A setting of
  // the destination the file gives is not asked for.
  for (const declaration of domain.settings) {
    if (declaration.type !== 'secret' || !declaration.destination || values.get(declaration.key) == null) continue;
    const missing = declaration.destination.filter((key) => {
      const target = resolved.get(key);
      return target !== undefined && !target.locked && !Object.prototype.hasOwnProperty.call(body, key);
    });
    if (missing.length > 0) {
      throw new InstallationSettingWriteError(
        'installation_setting_destination_required',
        declaration.key,
        `${declaration.key} must be sent with ${missing.join(', ')}.`,
        { missing },
      );
    }
  }

  const row = options.row ?? null;
  const env = options.env ?? process.env;
  let after = resolveWrite(domain, values, row, env);
  let cleared = false;
  for (const setting of resolved.values()) {
    const declaration = setting.declaration;
    // A stored secret that cannot be decrypted counts too: once the key is back, it would be read again.
    if (declaration.type !== 'secret' || !declaration.destination || setting.locked) continue;
    if (setting.value === null && !setting.storedUnreadable) continue;
    if (values.get(declaration.key) != null) continue; // A new secret comes with the new destination.
    const moved = declaration.destination.some((key) => !sameDestinationValue(resolved.get(key)?.value ?? null, after.get(key)?.value ?? null));
    if (moved) {
      values.set(declaration.key, null);
      cleared = true;
    }
  }
  if (cleared) after = resolveWrite(domain, values, row, env);

  const refusal = domain.validate?.(
    { value: (key) => after.get(key)?.value ?? null, locked: (key) => after.get(key)?.locked ?? false, written: (key) => values.has(key) },
    installationDeploymentMode(env),
  );
  if (refusal) throw new InstallationSettingWriteError(refusal.code, refusal.setting, refusal.message);
  return values;
}

/** The settings as they resolve once the values of a write are stored over `row`. */
export function resolveWrite(
  domain: InstallationDomain,
  values: ReadonlyMap<string, InstallationSettingValue | null>,
  row: Record<string, unknown> | null,
  env: NodeJS.ProcessEnv = process.env,
): ResolvedDomain {
  const merged: Record<string, unknown> = { ...(row ?? {}) };
  for (const [key, value] of values) merged[key] = value;
  return resolveDomain(domain, merged, env);
}

/** Two values of a destination: a text compared without case or surrounding spaces (a host name). */
function sameDestinationValue(a: InstallationSettingValue | null, b: InstallationSettingValue | null): boolean {
  const key = (value: InstallationSettingValue | null) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
  return key(a) === key(b);
}

function validateValue(
  declaration: InstallationSettingDeclaration,
  raw: unknown,
  options: { canEncrypt: boolean },
): InstallationSettingValue | null {
  if (raw === null) return null;
  const invalid = (message: string, details: Record<string, unknown> = {}) =>
    new InstallationSettingWriteError('installation_setting_invalid', declaration.key, message, details);
  switch (declaration.type) {
    case 'integer':
    case 'duration': {
      const step = declaration.type === 'duration' ? declaration.step : undefined;
      const details = { min: declaration.min, max: declaration.max, ...(step ? { step } : {}) };
      if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < declaration.min || raw > declaration.max) {
        const unit = declaration.type === 'duration' ? ' seconds' : '';
        throw invalid(`${declaration.key} must be a whole number from ${declaration.min} to ${declaration.max}${unit}.`, details);
      }
      if (step && raw % step !== 0) {
        throw invalid(`${declaration.key} must be a multiple of ${step} seconds.`, details);
      }
      return raw;
    }
    case 'boolean':
      if (typeof raw !== 'boolean') throw invalid(`${declaration.key} must be true or false.`);
      return raw;
    case 'choice': {
      const value = typeof raw === 'string' ? raw.trim() : null;
      if (value === '') return null;
      if (value === null || !declaration.values.includes(value)) {
        throw invalid(`${declaration.key} must be one of ${declaration.values.join(', ')}.`, { values: [...declaration.values] });
      }
      return value;
    }
    case 'string': {
      if (typeof raw !== 'string') throw invalid(`${declaration.key} must be text.`);
      const value = raw.trim();
      if (value.length > declaration.maxLength) {
        throw invalid(`${declaration.key} must be at most ${declaration.maxLength} characters.`, { max_length: declaration.maxLength });
      }
      return value === '' ? null : value;
    }
    case 'secret': {
      if (typeof raw !== 'string') throw invalid(`${declaration.key} must be text.`);
      const value = raw.trim();
      if (value === '') return null;
      if (declaration.maxLength !== undefined && value.length > declaration.maxLength) {
        throw invalid(`${declaration.key} must be at most ${declaration.maxLength} characters.`, { max_length: declaration.maxLength });
      }
      // The message never cites the value: it is a secret.
      if (declaration.pattern && !declaration.pattern.test(value)) {
        throw invalid(`${declaration.key} holds a character it cannot contain.`);
      }
      if (!options.canEncrypt) {
        throw new InstallationSettingWriteError(
          'settings_encryption_unavailable',
          declaration.key,
          'Secrets cannot be stored on this installation: the encryption key is not set.',
        );
      }
      return value;
    }
  }
}
