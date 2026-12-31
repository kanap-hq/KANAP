import api from '../../api';

/** Where an installation setting's value comes from. */
export type FeedSettingSource = 'file' | 'database' | 'default';

/** A switch of the page as `GET admin/installation/feeds` returns it. */
export type FeedSwitchSetting = {
  value: boolean;
  default: boolean;
  source: FeedSettingSource;
  /** Set in the configuration file: not changeable on the screen. */
  locked: boolean;
  file_unreadable: boolean;
};

/** The NVD key: never read back, only whether one applies. */
export type FeedSecretSetting = {
  has_value: boolean;
  /** The stored key cannot be decrypted (the encryption key is missing or another one): it does not apply. */
  stored_unreadable: boolean;
  source: FeedSettingSource;
  locked: boolean;
  file_unreadable: boolean;
  max_length?: number;
};

export type FeedSwitchKey = 'vulnerability_feed_enabled' | 'cve_list_feed_enabled' | 'kadratis_feed_enabled' | 'linux_packages_feed_enabled' | 'technology_catalog_sync_enabled';

export type InstallationFeedsState = {
  encryption_available: boolean;
  settings: Record<FeedSwitchKey, FeedSwitchSetting> & { nvd_api_key: FeedSecretSetting };
};

/** The reading of one feed (`GET admin/installation/feeds/status`), dates as ISO instants. */
export type FeedReadState = {
  last_success_at: string | null;
  last_failure_at: string | null;
  last_error: string | null;
  running: boolean;
  /** The feed's scheduled task is enabled; disabled, only the reads on demand run. */
  task_enabled: boolean;
  /** Its data is too old, by the rule of the vulnerabilities page. */
  stale?: boolean;
};

/** The Kadratis feed: when the file last read was written. */
export type KadratisReadState = FeedReadState & { generated_at: string | null };

export type WaitingEmails = { waiting: number; last_failure_at: string | null; last_error: string | null };

export type FeedReadStates = Record<'vulnerabilities' | 'cve_list' | 'technology_catalog', FeedReadState> & {
  /** Absent where the feed does not exist. */
  kadratis?: KadratisReadState;
  /** The vulnerability emails still to send, and why the last one failed (a code of `errors.json`). */
  emails?: WaitingEmails;
  /** The Linux distributions read: those of at least one server whose inventory lists its packages, or of one container. `undated`: from a mirror that does not date its files. */
  distributions?: Array<Pick<FeedReadState, 'last_success_at' | 'last_failure_at' | 'last_error' | 'stale'> & { source: 'ubuntu' | 'debian' | 'redhat' | 'almalinux' | 'suse' | 'alpine'; undated?: boolean }>;
};

export type NvdKeyTestResult = { ok: boolean; outcome: 'accepted' | 'refused' | 'unreachable'; tested_at: string };

/** The external feeds of the installation (its operator only). */
export const installationFeedsApi = {
  async get(): Promise<InstallationFeedsState> {
    const res = await api.get('/admin/installation/feeds');
    return res.data;
  },
  async status(): Promise<FeedReadStates> {
    const res = await api.get('/admin/installation/feeds/status');
    return res.data;
  },
  /** Sets the given settings: null clears one (the file or the default applies again). */
  async update(payload: Partial<Record<FeedSwitchKey, boolean | null>> & { nvd_api_key?: string | null }): Promise<InstallationFeedsState> {
    const res = await api.patch('/admin/installation/feeds', payload);
    return res.data;
  },
  /** One request to the NVD with the key typed, else the key that applies. */
  async testNvdKey(key: string | null): Promise<NvdKeyTestResult> {
    const res = await api.post('/admin/installation/feeds/test-nvd-key', key ? { nvd_api_key: key } : {});
    return res.data;
  },
};
