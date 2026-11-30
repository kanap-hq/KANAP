import api from '../../api';

/** Where an installation setting's value comes from. */
export type SecuritySettingSource = 'file' | 'database' | 'default';

/** A setting of the security page as `GET admin/installation/security` returns it: durations in seconds, the retention in days. */
export type SecuritySetting = {
  value: number;
  default: number;
  source: SecuritySettingSource;
  /** Set in the configuration file: not changeable on the screen. */
  locked: boolean;
  /** The configuration file sets a value that cannot be read: it is ignored. */
  file_unreadable: boolean;
  min: number;
  max: number;
};

export type SecuritySettingKey =
  | 'session_idle_seconds'
  | 'password_reset_link_seconds'
  | 'invitation_link_seconds'
  | 'sign_in_event_retention_days';

/** The security settings of the installation: the same in both modes. */
export type InstallationSecurityState = {
  encryption_available: boolean;
  settings: Record<SecuritySettingKey, SecuritySetting>;
};

export type SecuritySettingsPayload = Partial<Record<SecuritySettingKey, number | null>>;

/** The security settings of the installation (its operator only). */
export const installationSecurityApi = {
  async get(): Promise<InstallationSecurityState> {
    const res = await api.get('/admin/installation/security');
    return res.data;
  },
  /** Sets the given settings: null clears one (the file or the default applies again). */
  async update(payload: SecuritySettingsPayload): Promise<InstallationSecurityState> {
    const res = await api.patch('/admin/installation/security', payload);
    return res.data;
  },
};
