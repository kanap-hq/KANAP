import { Injectable, NotFoundException } from '@nestjs/common';
import { codedForbidden } from '../../auth/module-right-required';
import type { EntityManager } from 'typeorm';
import { Features } from '../../config/features';
import { AiPolicyService } from '../../ai/ai-policy.service';
import {
  SETTINGS_PAGES_MIRROR,
  isSettingsPageAvailable,
  readSettingsAccessSources,
  settingsAccessAnswer,
  settingsAccessContext,
  settingsFeatureFlags,
  type SettingsAccessContext,
  type SettingsAccessRule,
  type SettingsPageMirror,
} from '../../ai/ai-settings-pages';
import { incidentViewerFromContext } from '../../incidents/incident-visibility';
import { loadAuditReferences, type AuditReferencedRecord } from '../audit-references';
import { loadReferences, readableFamilies, type FamilyKey, type ReferenceReader } from '../record-history/families';
import { actorOf, type AuditRow, type RecordHistoryActor } from '../record-history/presenters';
import { assertPayloadKey } from '../record-history.inventory';
import { decodeCursor, encodeCursor, parseLimit } from '../record-history.service';
import { settingsHistorySources, type SettingsHistorySource } from './registry';

/**
 * The history of one settings page (`GET /settings/pages/:id/history`, and for the pages of the
 * installation and of the platform `GET /admin/installation/pages/:id/history`): the audit rows of
 * its sources (`registry.ts`), newest first, each cut to the keys the page shows.
 *
 * Who reads it is who opens the page: the page's `open` rule of the settings page registry,
 * evaluated as the screen evaluates it (`ai-settings-pages.ts`), and the rule of a card for the
 * sources of that card. The installation and platform pages are read under the installation guard,
 * in the tenant of the request (the single tenant on site, the platform host in the cloud), where
 * their writes put their rows. Every read carries the tenant.
 */

export type SettingsHistoryItem = {
  id: string;
  at: string;
  action: string;
  actor: RecordHistoryActor;
  /** The audit label: the words of a field follow it, as in the audit log detail. */
  table: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  /** The records the entry names, under the reader's rights (the audit log detail's `referenced_records`). */
  records?: Record<string, AuditReferencedRecord>;
};

export type SettingsHistoryResponse = { items: SettingsHistoryItem[]; nextCursor: string | null };

export type SettingsHistoryContext = {
  tenantId: string;
  userId: string;
  manager?: EntityManager;
  isPlatformHost?: boolean;
};

/** Which route serves the page: the organisation's, or the installation's (under its guard). */
export type SettingsHistoryRoute = 'organization' | 'installation';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function containsUuid(value: unknown): boolean {
  if (typeof value === 'string') return UUID_PATTERN.test(value);
  if (Array.isArray(value)) return value.some(containsUuid);
  if (isPlainObject(value)) return Object.entries(value).some(([key, item]) => UUID_PATTERN.test(key) || containsUuid(item));
  return false;
}

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

/** The keys of a side the source allows, or null for a side absent or not an object. */
function project(side: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (!isPlainObject(side)) return null;
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(side, key)) out[key] = side[key];
  }
  return out;
}

/** The mode and host the request runs on, for the availability of a page. */
function environment(route: SettingsHistoryRoute) {
  const mode = Features.SINGLE_TENANT ? 'onprem' as const : 'cloud' as const;
  const host = route === 'installation' && mode === 'cloud' ? 'platform' as const : 'organization' as const;
  return { mode, host, features: settingsFeatureFlags() };
}

/** A page whose scope is the installation or the platform, in this mode, is read under the installation guard. */
function isInstallationPage(page: SettingsPageMirror, mode: 'cloud' | 'onprem'): boolean {
  return page.scope[mode] === 'installation' || page.scope[mode] === 'platform';
}

/** The rule of the card that holds a setting of the page, or null when the setting is the page's own. */
function cardRule(page: SettingsPageMirror, settingKey: string): SettingsAccessRule | null {
  return page.settings.find((setting) => setting.key === settingKey)?.open ?? null;
}

/** One source as SQL: its label, the keys one side must hold, and the payload value it requires. */
function sourcePredicate(source: SettingsHistorySource, params: unknown[]): string {
  params.push(source.label);
  const label = `$${params.length}`;
  params.push([...source.keys]);
  const keys = `$${params.length}::text[]`;
  const parts = [`a.table_name = ${label}`, `(a.before_json ?| ${keys} OR a.after_json ?| ${keys})`];
  if (source.where) {
    assertPayloadKey(source.where.key);
    params.push([...source.where.values]);
    parts.push(`COALESCE(a.after_json, a.before_json) ->> '${source.where.key}' = ANY($${params.length}::text[])`);
  }
  return `(${parts.join(' AND ')})`;
}

@Injectable()
export class SettingsHistoryService {
  constructor(private readonly policy: AiPolicyService) {}

  /** The sources of the page this person reads on this route; a 404 for a page without history here, a 403 for a page they do not open. */
  private async readableSources(
    ctx: SettingsHistoryContext,
    manager: EntityManager,
    pageId: string,
    route: SettingsHistoryRoute,
  ): Promise<{ sources: SettingsHistorySource[]; access: { isAdmin: boolean; permissions: Record<string, string> } }> {
    const sources = settingsHistorySources(pageId);
    const page = SETTINGS_PAGES_MIRROR.pages.find((entry) => entry.id === pageId);
    const env = environment(route);
    if (!sources || !page || !isSettingsPageAvailable(page, env) || isInstallationPage(page, env.mode) !== (route === 'installation')) {
      throw new NotFoundException('Settings page not found');
    }
    // The installation guard let the operator of the installation in: every source of the page is theirs.
    if (route === 'installation') return { sources: [...sources], access: { isAdmin: true, permissions: {} } };
    if (ctx.isPlatformHost) throw new NotFoundException('Settings page not found');

    const access = await readSettingsAccessSources(this.policy, { tenantId: ctx.tenantId, userId: ctx.userId, isPlatformHost: false, manager });
    const context = settingsAccessContext(access);
    if (settingsAccessAnswer(page.open, context) !== true) {
      throw codedForbidden('forbidden', 'You cannot open this settings page.');
    }
    const operator = (rules: SettingsAccessContext) => rules.mode === 'onprem' && settingsAccessAnswer(SETTINGS_PAGES_MIRROR.installation_operator, rules) === true;
    const readable = sources.filter((source) => {
      if (source.installation && !operator(context)) return false;
      const rule = source.card ? cardRule(page, source.card) : null;
      return !rule || settingsAccessAnswer(rule, context) === true;
    });
    return { sources: readable, access: access.access };
  }

  async list(
    ctx: SettingsHistoryContext,
    pageId: string,
    route: SettingsHistoryRoute,
    options: { cursor?: unknown; limit?: unknown } = {},
  ): Promise<SettingsHistoryResponse> {
    const manager = ctx.manager;
    if (!manager) throw new Error('SettingsHistoryService.list needs the request transaction (ctx.manager).');
    const { sources, access } = await this.readableSources(ctx, manager, String(pageId ?? ''), route);
    if (sources.length === 0) return { items: [], nextCursor: null };

    const limit = parseLimit(options.limit);
    const cursor = decodeCursor(options.cursor);
    const params: unknown[] = [ctx.tenantId, cursor?.at ?? null, cursor?.id ?? null, limit + 1];
    const predicates = sources.map((source) => sourcePredicate(source, params));
    const rows: AuditRow[] = await manager.query(
      `SELECT a.id, a.table_name, a.record_id, a.action, a.before_json, a.after_json,
              a.user_id, a.source, a.created_at, a.created_at::text AS created_at_text
         FROM audit_log a
        WHERE a.tenant_id = $1
          AND (${predicates.join(' OR ')})
          AND ($2::timestamptz IS NULL OR (a.created_at, a.id) < ($2::timestamptz, $3::uuid))
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT $4`,
      params,
    );
    const page = rows.slice(0, limit);

    const reader: ReferenceReader = {
      manager,
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      isAdmin: access.isAdmin,
      viewer: incidentViewerFromContext({ userId: ctx.userId, ...access }),
    };
    const readable = readableFamilies(access);
    const userIds = new Set(page.map((row) => row.user_id?.toLowerCase()).filter((id): id is string => !!id));
    const users = userIds.size > 0
      ? (await loadReferences(reader, new Map<FamilyKey, Set<string>>([['user', userIds]]), readable)).get('user') ?? new Map()
      : new Map();

    const items: SettingsHistoryItem[] = [];
    for (const row of page) {
      const source = sources.find((candidate) => candidate.label === row.table_name
        && (!candidate.where || candidate.where.values.includes(String((isPlainObject(row.after_json) ? row.after_json : isPlainObject(row.before_json) ? row.before_json : {})[candidate.where.key] ?? ''))));
      if (!source) continue;
      const before = project(row.before_json, source.keys);
      const after = project(row.after_json, source.keys);
      // A write that changed nothing this page shows is not an entry of its history.
      if (row.action === 'update' && sameValue(before, after)) continue;
      const item: SettingsHistoryItem = {
        id: row.id,
        at: new Date(row.created_at).toISOString(),
        action: row.action,
        actor: actorOf(row, users),
        table: row.table_name,
        before,
        after,
      };
      // The ids an entry holds are named under the reader's rights, as in the audit log detail;
      // most settings name none, and the read stops before any query then.
      if (containsUuid(before) || containsUuid(after)) {
        const references = await loadAuditReferences(reader, { table_name: row.table_name, record_id: null, before_json: before, after_json: after }, readable);
        if (references.records) item.records = references.records;
      }
      items.push(item);
    }
    return { items, nextCursor: rows.length > limit ? encodeCursor(page[page.length - 1]) : null };
  }
}
