import {
  ENV_LANGUAGES,
  ENV_REGISTRY,
  EnvDomain,
  EnvLanguage,
  EnvMode,
  EnvVariable,
  envDescription,
  envNamePattern,
} from '../config/env-registry';
import { INSTALLATION_DOMAINS } from './installation-domains';
import { InstallationSettingSource, InstallationSettingValue, ResolvedDomain, ResolvedSetting } from './installation-settings';

/**
 * The configuration file page of the installation (`GET admin/installation/configuration-file`):
 * for each variable of the registry (config/env-registry.ts) that the operator sets in the mode of
 * the installation, where its value comes from and, when it may be shown, the value. Read only.
 *
 * What never leaves the server, whatever the value looks like:
 * - a variable outside the registry: the list is built from the registry, never from the
 *   environment;
 * - the value of a `secret` or `credentialsInValue` variable, of a family of variables, and of a
 *   secret entered on the screen: only whether one applies (`masked`, `source`);
 * - in any other value, what comes before the last `@` once a `:` precedes it (the user and the
 *   password of an address, whatever its form).
 *
 * Shown: the `operator` variables of the mode, and a former name (`deprecated`) while the file
 * still sets it. The `build`, `tooling` and `internal` variables are left out: the operator does
 * not set them in the file of the API.
 */

export type ConfigurationFileVariable = {
  name: string;
  domain: EnvDomain;
  /** The description of the registry, in each language of the manual (English when one is missing). */
  description: Record<EnvLanguage, string>;
  /** `file`: set in the file; `database`: entered on the screen; `default`: neither. */
  source: InstallationSettingSource;
  /** The value is never shown: only whether one applies (`source` is not `default`). */
  masked: boolean;
  /** The value that applies, as text; always null when masked, null when unknown or unset. */
  value: string | null;
  /** What applies when the variable is unset, in the words of the registry (English); null when masked or when `value` says it. */
  default: string | null;
  /** The file sets a value the application cannot read: it is ignored. */
  file_unreadable: boolean;
  /** The page of the settings registry (frontend/src/settings/pages) that offers the setting. */
  screen: string | null;
  /** A former name: the variable it is a former name of. */
  former_name_of: string | null;
};

export type ConfigurationFileState = {
  mode: EnvMode;
  /** When this API started: the file values are those it read then. */
  started_at: string;
  variables: ConfigurationFileVariable[];
};

export type ConfigurationFileInput = {
  env: NodeJS.ProcessEnv;
  mode: EnvMode;
  /** Every installation settings domain, resolved as its page sees it, by domain name. */
  resolved: ReadonlyMap<string, ResolvedDomain>;
  startedAt: number;
};

/** The text of a variable the file sets, trimmed; an empty value counts as absent (installation-settings.ts). */
function fileText(env: NodeJS.ProcessEnv, name: string): string | null {
  const raw = env[name];
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  return value === '' ? null : value;
}

/** The first of the variable and its former names that the file sets, as the readers do. */
function firstFileText(env: NodeJS.ProcessEnv, variable: EnvVariable): string | null {
  for (const name of [variable.name, ...variable.aliases]) {
    const value = fileText(env, name);
    if (value !== null) return value;
  }
  return null;
}

/** Whether the file sets a variable of the family (`KANAP_TENANT_*`). Neither the names nor the values leave. */
function familySet(env: NodeJS.ProcessEnv, variable: EnvVariable): boolean {
  const pattern = envNamePattern(variable.name);
  return Object.keys(env).some((name) => pattern.test(name) && fileText(env, name) !== null);
}

/**
 * Hides the user and the password an address may carry: everything before the last `@`, once a
 * `:` comes before it (`https://user:pass@host`, `user:pass@host`, a list of addresses). Text
 * without both is returned as it is (an e-mail address, a sender `Name <a@b>`).
 */
export function withoutCredentials(text: string): string {
  const at = text.lastIndexOf('@');
  if (at <= 0 || !text.slice(0, at).includes(':')) return text;
  return `***${text.slice(at)}`;
}

const DURATION_UNITS: ReadonlyArray<[string, number]> = [['d', 86_400], ['h', 3_600], ['m', 60]];

/** Seconds as the file writes them: `4h`, `90m`, `45s`. */
function durationText(seconds: number): string {
  for (const [unit, size] of DURATION_UNITS) {
    if (seconds % size === 0) return `${seconds / size}${unit}`;
  }
  return `${seconds}s`;
}

function settingText(setting: ResolvedSetting, value: InstallationSettingValue | null): string | null {
  if (value === null) return null;
  if (setting.declaration.type === 'duration' && typeof value === 'number') return durationText(value);
  return String(value);
}

/** The installation setting each variable of the file sets, by variable name (former names included). */
function settingsByVariable(resolved: ReadonlyMap<string, ResolvedDomain>): Map<string, ResolvedSetting> {
  const settings = new Map<string, ResolvedSetting>();
  for (const domain of INSTALLATION_DOMAINS) {
    for (const setting of resolved.get(domain.name)?.values() ?? []) {
      const declaration = setting.declaration;
      for (const name of [declaration.env, ...(declaration.aliases ?? [])]) {
        if (typeof name === 'string') settings.set(name, setting);
      }
    }
  }
  return settings;
}

function descriptions(name: string): Record<EnvLanguage, string> {
  return Object.fromEntries(ENV_LANGUAGES.map((language) => [language, envDescription(name, language)])) as Record<EnvLanguage, string>;
}

/** The variable a former name stands for. */
function formerNameOf(name: string): string | null {
  return ENV_REGISTRY.find((variable) => variable.aliases.includes(name))?.name ?? null;
}

/** The one place that decides what a variable shows. */
function describe(variable: EnvVariable, input: ConfigurationFileInput, setting: ResolvedSetting | undefined): ConfigurationFileVariable {
  const masked = variable.secret || variable.credentialsInValue || variable.family || setting?.declaration.type === 'secret';
  const base = {
    name: variable.name,
    domain: variable.domain,
    description: descriptions(variable.name),
    masked,
    screen: variable.screen,
    former_name_of: variable.kind === 'deprecated' ? formerNameOf(variable.name) : null,
  };

  if (variable.family) {
    return { ...base, source: familySet(input.env, variable) ? 'file' : 'default', value: null, default: null, file_unreadable: false };
  }

  // A setting of the installation: the file, else the screen, else the default, as its page says.
  if (setting && variable.kind !== 'deprecated') {
    const value = masked ? null : settingText(setting, setting.value);
    return {
      ...base,
      source: setting.source,
      value: value === null ? null : withoutCredentials(value),
      default: null,
      file_unreadable: setting.fileUnreadable,
    };
  }

  const text = variable.kind === 'deprecated' ? fileText(input.env, variable.name) : firstFileText(input.env, variable);
  const source: InstallationSettingSource = text === null ? 'default' : 'file';
  if (masked) return { ...base, source, value: null, default: null, file_unreadable: false };
  return {
    ...base,
    source,
    value: text === null ? null : withoutCredentials(text),
    default: text === null ? variable.default : null,
    file_unreadable: false,
  };
}

/** The variables of the mode, in the order of the registry. */
export function configurationFileState(input: ConfigurationFileInput): ConfigurationFileState {
  const settings = settingsByVariable(input.resolved);
  const variables: ConfigurationFileVariable[] = [];
  for (const variable of ENV_REGISTRY) {
    if (!variable.modes.includes(input.mode)) continue;
    if (variable.kind === 'deprecated') {
      // A former name is shown only while the file still sets it.
      if (fileText(input.env, variable.name) === null) continue;
    } else if (variable.kind !== 'operator') {
      continue;
    }
    variables.push(describe(variable, input, settings.get(variable.name)));
  }
  return { mode: input.mode, started_at: new Date(input.startedAt).toISOString(), variables };
}
