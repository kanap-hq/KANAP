import { BadRequestException, Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AiSecretCipherService } from '../ai/ai-secret-cipher.service';
import { runOutsideRequest } from '../common/tenancy/request-tenant-context';
import { Features } from '../config/features';
import { INSTALLATION_DOMAINS, installationDomain } from './installation-domains';
import {
  domainState,
  InstallationDomain,
  InstallationSettingDeclaration,
  InstallationSettingValue,
  InstallationSettingWriteError,
  ResolvedDomain,
  resolveDomain,
  resolveWrite,
  validateWrite,
} from './installation-settings';
import { INSTALLATION_SETTINGS_SNAPSHOT, installationSettingsSnapshot, InstallationSettingsSnapshot } from './installation-settings.snapshot';

export { INSTALLATION_SETTINGS_SNAPSHOT };
export const INSTALLATION_SETTINGS_REFRESH_MS = 30_000;
/** The first load is tried this many times, a second apart, before the API listens without it. */
export const INSTALLATION_SETTINGS_START_ATTEMPTS = 3;
export const INSTALLATION_SETTINGS_START_RETRY_MS = 1_000;

export type InstallationSettingsState = {
  /** Whether a secret can be stored (the encryption key is set). */
  encryption_available: boolean;
  settings: ReturnType<typeof domainState>;
};

/**
 * The installation settings (installation-settings.ts): loads each domain's row into the
 * process's snapshot before the API listens, refreshes it every 30 seconds, and serves the AI page
 * of the installation (`admin/installation/<domain>`). Writes go through the request's transaction
 * with their audit entry; a refresh or the start writes nothing. The snapshot only reads outside
 * any transaction, so it holds committed rows only: the state of a page is resolved from the
 * request's transaction without touching it, and the controller refreshes it once the response of
 * a write is sent.
 */
@Injectable()
export class InstallationSettingsService implements OnModuleDestroy {
  private readonly logger = new Logger(InstallationSettingsService.name);
  private readonly snapshot: InstallationSettingsSnapshot;
  private timer: NodeJS.Timeout | null = null;
  private readonly unreadableSecrets = new Set<string>();

  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly cipher: AiSecretCipherService,
    @Optional() @Inject(INSTALLATION_SETTINGS_SNAPSHOT) snapshot?: InstallationSettingsSnapshot,
  ) {
    this.snapshot = snapshot ?? installationSettingsSnapshot;
  }

  /**
   * Before the API listens (main.ts): the first load, tried three times a second apart, the file
   * values that cannot be read (one warning each, when `warn`), then a refresh every 30 seconds.
   * A load that fails every time leaves the database empty for this process until a refresh
   * succeeds (the file, then the default), with a warning.
   */
  async start(options: { warn: boolean }): Promise<void> {
    for (let attempt = 1; attempt <= INSTALLATION_SETTINGS_START_ATTEMPTS; attempt += 1) {
      try {
        await this.refresh();
        break;
      } catch (error) {
        if (attempt === INSTALLATION_SETTINGS_START_ATTEMPTS) {
          this.logger.warn(`Installation settings could not be read, the configuration file and the defaults apply: ${messageOf(error)}`);
        } else {
          await new Promise((resolve) => setTimeout(resolve, INSTALLATION_SETTINGS_START_RETRY_MS));
        }
      }
    }
    if (options.warn) {
      for (const warning of this.fileWarnings()) this.logger.warn(warning);
    }
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.refresh().catch((error) => this.logger.warn(`Installation settings refresh failed: ${messageOf(error)}`));
    }, INSTALLATION_SETTINGS_REFRESH_MS);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  onModuleDestroy(): void {
    this.stop();
  }

  /** One line per variable the file sets to a value that cannot be read (never the value). */
  fileWarnings(): string[] {
    const lines: string[] = [];
    for (const domain of INSTALLATION_DOMAINS) {
      for (const setting of this.snapshot.resolve(domain).values()) {
        if (!setting.fileUnreadable) continue;
        lines.push(
          `[CONFIG] ${setting.declaration.env} cannot be read (${expected(setting.declaration)}): it is ignored, `
          // A setting of a group the file sets is read from the file only (installation-settings.ts, `group`).
          + (setting.locked ? 'the default applies.' : 'the value set on the screen or the default applies.'),
        );
      }
    }
    return lines;
  }

  /** What a switch moved on the screen sets going, by its key (a feed read or let go at once). */
  private readonly followers = new Map<string, () => Promise<void>>();

  /** `follow` runs in the background, in this process, each time the screen moves this switch, once its write is committed. It never rejects. */
  onSwitched(key: string, follow: () => Promise<void>): void {
    this.followers.set(key, follow);
  }

  switched(key: string): void {
    const follow = this.followers.get(key);
    if (follow) void runOutsideRequest(follow);
  }

  /**
   * Reads every domain's committed row into the snapshot and updates the switches of `Features`.
   * A refresh that ends after one begun later keeps nothing (installation-settings.snapshot.ts).
   */
  async refresh(): Promise<void> {
    const read = this.snapshot.beginRead();
    for (const domain of INSTALLATION_DOMAINS) {
      const row = await this.readRow(domain, this.dataSource.manager);
      if (this.snapshot.setRow(domain.name, row ? this.decryptRow(domain, row).values : null, read)) {
        this.snapshot.applyFeatures(domain, Features as unknown as Record<string, unknown>);
      }
    }
  }

  /**
   * A domain's row read in the given transaction and resolved there: the snapshot does not move.
   * `values` is the row by setting key, a secret decrypted (never sent out).
   */
  private async resolveIn(
    domain: InstallationDomain,
    manager: EntityManager,
  ): Promise<{ row: Record<string, unknown> | null; values: Record<string, unknown> | null; resolved: ResolvedDomain }> {
    const row = await this.readRow(domain, manager);
    const stored = row ? this.decryptRow(domain, row) : null;
    return { row, values: stored?.values ?? null, resolved: resolveDomain(domain, stored?.values ?? null, process.env, stored?.unreadable) };
  }

  private async readRow(domain: InstallationDomain, manager: EntityManager): Promise<Record<string, unknown> | null> {
    const columns = ['id', ...domain.settings.map((setting) => setting.column)];
    const [row] = await manager.query(`SELECT ${columns.join(', ')} FROM ${domain.table} WHERE singleton = true`);
    return row ?? null;
  }

  /**
   * The row by setting key, a secret decrypted; one that cannot be decrypted counts as absent,
   * with a warning, and its key is in `unreadable`.
   */
  private decryptRow(domain: InstallationDomain, row: Record<string, unknown>): { values: Record<string, unknown>; unreadable: Set<string> } {
    const values: Record<string, unknown> = {};
    const unreadable = new Set<string>();
    for (const setting of domain.settings) {
      const stored = row[setting.column];
      if (setting.type !== 'secret' || stored == null) {
        values[setting.key] = stored ?? null;
        continue;
      }
      try {
        values[setting.key] = this.cipher.decrypt(String(stored));
        this.unreadableSecrets.delete(setting.column);
      } catch {
        values[setting.key] = null;
        unreadable.add(setting.key);
        if (!this.unreadableSecrets.has(setting.column)) {
          this.unreadableSecrets.add(setting.column);
          this.logger.warn(`[SECRETS] ${domain.table}.${setting.column} cannot be decrypted (the encryption key is missing or is another one): it is ignored.`);
        }
      }
    }
    return { values, unreadable };
  }

  private domainOf(name: string): InstallationDomain {
    const domain = installationDomain(name);
    if (!domain) throw new NotFoundException('Unknown installation settings page.');
    return domain;
  }

  private stateOf(resolved: ResolvedDomain): InstallationSettingsState {
    return { encryption_available: this.cipher.canEncrypt(), settings: domainState(resolved) };
  }

  /**
   * A setting as it applies now, read from the database (in `manager`, else outside any
   * transaction) and resolved there: the file, else the stored value, else the default. The
   * snapshot does not move. Rejects when the row cannot be read.
   */
  async currentValue(name: string, key: string, manager: EntityManager = this.dataSource.manager): Promise<InstallationSettingValue | null> {
    const domain = this.domainOf(name);
    const setting = (await this.resolveIn(domain, manager)).resolved.get(key);
    if (!setting) throw new NotFoundException('Unknown installation setting.');
    return setting.value;
  }

  /**
   * Every domain resolved as its page sees it, by domain name, read from the database in the
   * request's transaction. A secret's resolved value is its plain text: never sent out as it is.
   */
  async resolveAll(manager: EntityManager): Promise<Map<string, ResolvedDomain>> {
    const resolved = new Map<string, ResolvedDomain>();
    for (const domain of INSTALLATION_DOMAINS) resolved.set(domain.name, (await this.resolveIn(domain, manager)).resolved);
    return resolved;
  }

  /** The state of a domain, read from the database in the request's transaction. */
  async getState(name: string, manager: EntityManager): Promise<InstallationSettingsState> {
    const domain = this.domainOf(name);
    return this.stateOf((await this.resolveIn(domain, manager)).resolved);
  }

  /**
   * The settings of a domain as a test of the values on the screen sees them, saved or not: the
   * values of `body` over those stored, read in the request's transaction. A setting the file
   * gives keeps the file's value (its value in `body` is left out); a secret typed is used without
   * an encryption key, since nothing is stored. Refused as a write would be (400 with its code),
   * the stored secret included: it never goes to another destination than its own. Writes nothing.
   */
  async resolveForTest(name: string, body: unknown, manager: EntityManager): Promise<ResolvedDomain> {
    const domain = this.domainOf(name);
    const { values: stored, resolved } = await this.resolveIn(domain, manager);
    const values = asBadRequest(() => validateWrite(domain, body ?? {}, resolved, { canEncrypt: true, row: stored, ignoreLocked: true }));
    return resolveWrite(domain, values, stored);
  }

  /**
   * Sets the given settings (null clears one), in the request's transaction, under a lock that
   * serialises the writes of the installation; one audit entry with the changed settings only (a
   * secret as a boolean). A write that changes nothing writes nothing. Returns the state read in
   * the transaction; the snapshot waits for the commit (the controller refreshes it).
   */
  async update(
    name: string,
    body: unknown,
    context: { manager: EntityManager; userId: string | null },
  ): Promise<InstallationSettingsState> {
    return (await this.updateFrom(name, body, context)).state;
  }

  /**
   * As `update`, with the state the write started from, read under the same lock: two writes at
   * once see each other's result, so a switch turned on by both counts once (`before` off, `state`
   * on, for the first only).
   */
  async updateFrom(
    name: string,
    body: unknown,
    context: { manager: EntityManager; userId: string | null },
  ): Promise<{ before: InstallationSettingsState; state: InstallationSettingsState }> {
    const domain = this.domainOf(name);
    const { manager, userId } = context;
    await manager.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [domain.table]);
    const { row: existing, values: stored, resolved } = await this.resolveIn(domain, manager);
    const initial = this.stateOf(resolved);
    const values = asBadRequest(() => validateWrite(domain, body, resolved, { canEncrypt: this.cipher.canEncrypt(), row: stored }));

    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const writes: Array<{ declaration: InstallationSettingDeclaration; stored: unknown }> = [];
    for (const declaration of domain.settings) {
      if (!values.has(declaration.key)) continue;
      const next = values.get(declaration.key) ?? null;
      const current = existing?.[declaration.column] ?? null;
      if (declaration.type === 'secret') {
        // A new key always counts as a change (the stored one is not compared); clearing an absent one does not.
        if (next === null && current === null) continue;
        before[declaration.auditKey] = current !== null;
        after[declaration.auditKey] = next !== null;
        // A key replaced by another leaves both sides alike: the entry says it was replaced.
        if (current !== null && next !== null) after[secretReplacedKey(declaration.auditKey)] = true;
        writes.push({ declaration, stored: next === null ? null : this.cipher.encrypt(String(next)) });
        continue;
      }
      if (next === current) continue;
      before[declaration.key] = current;
      after[declaration.key] = next;
      writes.push({ declaration, stored: next });
    }
    if (writes.length === 0) return { before: initial, state: initial };

    const columns = writes.map((write) => write.declaration.column);
    const [saved] = await manager.query(
      `
        INSERT INTO ${domain.table} (singleton, ${columns.join(', ')}, updated_at)
        VALUES (true, ${columns.map((_, index) => `$${index + 1}`).join(', ')}, now())
        ON CONFLICT (singleton) DO UPDATE SET
          ${columns.map((column) => `${column} = EXCLUDED.${column}`).join(', ')},
          updated_at = now()
        RETURNING id
      `,
      writes.map((write) => write.stored),
    );

    await this.audit.log(
      // The table of the domain (installation_ai_settings, ...): each has its label in the audit log
      // (frontend/src/lib/audit/__fixtures__/audit-tables.json).
      { table: domain.table, recordId: saved.id, action: existing ? 'update' : 'create', before: existing ? before : null, after, userId },
      { manager },
    );
    return { before: initial, state: this.stateOf((await this.resolveIn(domain, manager)).resolved) };
  }
}

/** A refusal of the rule as a 400 with its code, the setting it is about and its details. */
export function asBadRequest<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof InstallationSettingWriteError) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: error.code,
        setting: error.setting,
        message: error.message,
        ...error.details,
      });
    }
    throw error;
  }
}

/** The flag of a secret replaced by another, next to its presence (`web_search_key_set` → `web_search_key_replaced`). */
function secretReplacedKey(auditKey: string): string {
  return `${auditKey.replace(/_set$/, '')}_replaced`;
}

function expected(declaration: InstallationSettingDeclaration): string {
  if (declaration.type === 'duration') {
    return declaration.file === 'token'
      ? 'a duration of at least 1 second, a whole number followed by s, m, h or d such as 4h, is expected'
      : 'a duration of at least 1 second, a number of seconds or a duration such as 30m or 2h, is expected';
  }
  if (declaration.type !== 'integer') return 'a value is expected';
  if (declaration.file) return `a whole number of at least ${declaration.file.min} is expected`;
  return `a whole number from ${declaration.min} to ${declaration.max} is expected`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
