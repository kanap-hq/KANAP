import api from '../../api';

/** Where an installation setting's value comes from. */
export type EmailSettingSource = 'file' | 'database' | 'default';

/** A value of the e-mail settings as `GET admin/installation/email` returns it. */
export type EmailValueSetting<T> = {
  value: T | null;
  default: T | null;
  source: EmailSettingSource;
  /** Set in the configuration file (its group is): not changeable on the screen. */
  locked: boolean;
  file_unreadable: boolean;
  min?: number;
  max?: number;
  max_length?: number;
  values?: readonly string[];
};

/** A secret: whether one applies, never its value. */
export type EmailSecretSetting = {
  has_value: boolean;
  /** A stored secret cannot be decrypted: it does not apply. */
  stored_unreadable: boolean;
  source: EmailSettingSource;
  locked: boolean;
  file_unreadable: boolean;
  max_length?: number;
};

/**
 * The e-mail settings of the installation. The SMTP server and the choice of provider exist on
 * site only: in the cloud the state holds Resend alone.
 */
export type InstallationEmailState = {
  /** A secret can be stored (the encryption key is set). */
  encryption_available: boolean;
  settings: {
    provider?: EmailValueSetting<string>;
    smtp_host?: EmailValueSetting<string>;
    smtp_port?: EmailValueSetting<number>;
    smtp_secure?: EmailValueSetting<boolean>;
    smtp_user?: EmailValueSetting<string>;
    smtp_password?: EmailSecretSetting;
    smtp_from?: EmailValueSetting<string>;
    resend_api_key: EmailSecretSetting;
    resend_from_email: EmailValueSetting<string>;
  };
};

export type EmailSettingKey = keyof InstallationEmailState['settings'];

/**
 * The answer of a test: a code on a failure, never what the mail server or Resend said;
 * `redirected` when EMAIL_OVERRIDE sent the message to its address instead (never named).
 */
export type EmailTestResult = { ok: boolean; code?: string; redirected?: boolean; tested_at: string };

export type EmailSettingsPayload = Partial<Record<EmailSettingKey, string | number | boolean | null>>;

/** The e-mail settings of the installation (its operator only). */
export const installationEmailApi = {
  async get(): Promise<InstallationEmailState> {
    const res = await api.get('/admin/installation/email');
    return res.data;
  },
  /**
   * Sets the given settings: null clears one (the file or the default applies again); an absent
   * secret keeps the saved one. A new password comes with the server address, port and TLS mode.
   */
  async update(payload: EmailSettingsPayload): Promise<InstallationEmailState> {
    const res = await api.patch('/admin/installation/email', payload);
    return res.data;
  },
  /** Sends one test message to the person who asks, with the values on screen. Nothing is written. */
  async test(payload: EmailSettingsPayload): Promise<EmailTestResult> {
    const res = await api.post('/admin/installation/email/test', payload);
    return res.data;
  },
};
