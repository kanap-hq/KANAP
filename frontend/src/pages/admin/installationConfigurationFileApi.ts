import api from '../../api';

/** Where the value of a variable comes from: the configuration file, the screen, or neither. */
export type ConfigurationSource = 'file' | 'database' | 'default';

/** A variable of the configuration file as `GET admin/installation/configuration-file` returns it. */
export type ConfigurationVariable = {
  name: string;
  /** The subject of the variable, in the order of the server's registry. */
  domain: string;
  /** The description in each language of the application. */
  description: Record<'en' | 'fr' | 'de' | 'es', string>;
  source: ConfigurationSource;
  /** A secret or an address with credentials: the server says only whether one applies. */
  masked: boolean;
  /** The value that applies, as text; null when masked, unknown or unset. */
  value: string | null;
  /** What applies when unset and `value` does not say it: a literal value (`true`, `5`, an address)... */
  default: string | null;
  /** ...or a phrase, in each language of the application. */
  default_text: Record<'en' | 'fr' | 'de' | 'es', string> | null;
  /** The file sets a value the application cannot read: it is ignored. */
  file_unreadable: boolean;
  /** The id of the settings page that offers the setting (`frontend/src/settings/pages`). */
  screen: string | null;
  /** A former name: the variable it stands for. */
  former_name_of: string | null;
};

export type ConfigurationFileState = {
  mode: 'onprem' | 'cloud';
  /** When the application started: the file values are those it read then. */
  started_at: string;
  variables: ConfigurationVariable[];
};

/** The configuration file of the installation, read only (its operator only). */
export const installationConfigurationFileApi = {
  async get(): Promise<ConfigurationFileState> {
    const res = await api.get('/admin/installation/configuration-file');
    return res.data;
  },
};
