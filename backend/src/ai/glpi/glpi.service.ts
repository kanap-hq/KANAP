import { BadRequestException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { TenantRun } from '../../common/tenant-runner';
import { EntityManager } from 'typeorm';
import { decodeHtmlEntities, decodeNumericHtmlEntities } from '../../common/html-entities';
import { markdownWorkBudget, resolveHtmlContentSource, resolveHtmlContentSources } from '../../common/markdown-worker';
import { isRedirectStatus, sameOriginRedirectFetch } from '../../common/outbound-redirects';
import { openValidatedFetch } from '../../common/pinned-fetch';
import { sameSecretDestination } from '../../common/secret-destination';
import { textOrNull } from '../../common/text-or-null';
import { AiSecretCipherService } from '../ai-secret-cipher.service';
import { AiSettings } from '../ai-settings.entity';
import { AiSettingsService } from '../ai-settings.service';
import { normalizeGlpiPathname } from './glpi-url';
import { GLPI_DOCUMENT_EMPTY, GLPI_DOCUMENT_TOO_LARGE, glpiApiErrorCode, glpiBadRequest, glpiItemRefusal, glpiTestFailureCode, type GlpiErrorCode } from './glpi-errors';
import {
  GlpiConnectionOverrides,
  GlpiDocument,
  GlpiReferenceItem,
  GlpiSession,
  GlpiTestResult,
  GlpiTicket,
  GlpiTicketFollowup,
  GlpiTicketFollowupWriteResult,
  GlpiTicketListScope,
  GlpiTicketUpdateFields,
  GlpiTicketUpdateResult,
  GlpiTicketUserAssociation,
  GlpiTicketGroupAssociation,
  GlpiAssignableGroup,
  GlpiCategory,
  GlpiTechnician,
} from './glpi.types';
import { findImgSourceValues, hasHtmlTag } from '../../common/text-scan';

const GLPI_TIMEOUT_MS = 10_000;
const GLPI_MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
// A JSON answer is one page of at most GLPI_TREE_PAGE_SIZE records: a page of 200
// tickets or followups of 20 KB each is 4 MB. Same bound as the Netbox client.
const GLPI_MAX_JSON_BYTES = 16 * 1024 * 1024;
const GLPI_JSON_TOO_LARGE = 'GLPI response exceeds the 16 MB limit.';
const GLPI_PAGE_SIZE = 50;
// The items of a ticket that can hold a document, besides the ticket itself.
const GLPI_TICKET_CHILD_TYPES = new Set(['ITILFollowup', 'TicketTask', 'ITILSolution']);
// Tree catalogs (categories/entities) are fetched via the plain item-list endpoint
// (no search engine), so larger pages are cheap; the row cap bounds pathological trees.
const GLPI_TREE_PAGE_SIZE = 200;
const GLPI_TREE_CACHE_TTL_MS = 10 * 60 * 1000;
const GLPI_TREE_MAX_ROWS = 20_000;
// Assignable-group catalogue handed to the desk agent as routing targets: bounded so the
// planner prompt stays small, refreshed lazily.
const GLPI_ASSIGNABLE_GROUPS_MAX = 200;
const GLPI_ASSIGNABLE_GROUPS_CACHE_TTL_MS = 5 * 60 * 1000;
// Technician catalogue handed to the desk agent as named routing targets: the active
// members of the assignable groups, bounded the same way as the group catalogue.
const GLPI_TECHNICIANS_MAX = 200;
const GLPI_MAX_INTERNAL_NOTE_CHARS = 4000;
const GLPI_MAX_PUBLIC_REPLY_CHARS = 12000;

// A table of the inventory is read whole: 1000 rows a page, about 300 KB for the installations.
const GLPI_TABLE_PAGE_SIZE = 1000;
const GLPI_TABLE_MAX_PAGES = 5000;
/** `READ` in the rights of a GLPI profile; without it, an account may still read what is assigned to it. */
const GLPI_RIGHT_READ = 1;

type GlpiReferenceCatalogKind = 'category' | 'entity' | 'group' | 'technician';

/** Where a session is opened, and with what. */
export type GlpiConnection = {
  baseUrl: string;
  userToken: string;
  appToken: string | null;
};

/** What one reading of the inventory takes of a GLPI, whatever it answers: beyond, the reading fails and nothing is written. */
export const GLPI_READING_LIMITS = { rowsPerTable: 300_000, bytes: 200 * 1024 * 1024, minutes: 20 };

/** A session kept for a whole reading of the inventory. GLPI closes one it thinks idle: it is opened again, once. */
export type GlpiReadingSession = GlpiSession & { connection: GlpiConnection; received: number; until: number; reopened: boolean };

function decodeGlpiPlainTextField(value: string | null): string | null {
  return value == null ? null : decodeNumericHtmlEntities(value);
}

function normalizeBaseUrl(value: string | null | undefined): string | null {
  const normalized = textOrNull(value);
  if (!normalized) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw glpiBadRequest('glpi_url_invalid', 'GLPI URL must be a valid HTTP(S) URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw glpiBadRequest('glpi_url_invalid', 'GLPI URL must use http:// or https://.');
  }
  if (parsed.username || parsed.password) {
    throw glpiBadRequest('glpi_url_invalid', 'GLPI URL must not include embedded credentials.');
  }

  parsed.search = '';
  parsed.hash = '';
  const normalizedPath = normalizeGlpiPathname(parsed.pathname);
  parsed.pathname = normalizedPath === '/' ? '/' : `${normalizedPath}/`;
  return parsed.toString();
}

function stringifyGlpiValue(value: unknown): string | null {
  if (value == null) {
    return null;
  }
  if (typeof value === 'string') {
    return textOrNull(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    const items = value
      .map((item) => stringifyGlpiValue(item))
      .filter((item): item is string => !!item);
    return items.length > 0 ? items.join(', ') : null;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return textOrNull(record.completename)
      ?? textOrNull(record.name)
      ?? textOrNull(record.label)
      ?? textOrNull(record.value)
      ?? null;
  }
  return null;
}

function parseNumericGlpiValue(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number.parseInt(value.trim(), 10);
  }
  if (typeof value === 'object' && value) {
    const record = value as Record<string, unknown>;
    return parseNumericGlpiValue(record.id ?? record.value ?? null);
  }
  return null;
}

/**
 * Whether a follow-up is private. Only an explicit "not private" (0, false) makes it public: a
 * missing or unrecognised value keeps it internal.
 */
function parseGlpiPrivateFlag(value: unknown): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return value !== 0;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return !(normalized === '0' || normalized === 'false' || normalized === 'no');
  }
  if (typeof value === 'object' && value) {
    const record = value as Record<string, unknown>;
    return parseGlpiPrivateFlag(record.id ?? record.value ?? record.name ?? null);
  }
  return true;
}

function parseBooleanGlpiValue(value: unknown): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return value !== 0;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return normalized === '1' || normalized === 'true' || normalized === 'yes';
  }
  if (typeof value === 'object' && value) {
    const record = value as Record<string, unknown>;
    return parseBooleanGlpiValue(record.id ?? record.value ?? record.name ?? null);
  }
  return false;
}

function referenceSearchItemType(kind: GlpiReferenceCatalogKind): 'ITILCategory' | 'Entity' | 'Group' {
  switch (kind) {
    case 'category':
      return 'ITILCategory';
    case 'group':
      return 'Group';
    default:
      return 'Entity';
  }
}

function normalizePlainTicketFollowup(value: string, opts?: { maxChars?: number; label?: string }): string {
  const maxChars = opts?.maxChars ?? GLPI_MAX_INTERNAL_NOTE_CHARS;
  const label = opts?.label ?? 'GLPI followup';
  const normalized = String(value || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    throw new BadRequestException(`${label} content is required.`);
  }
  if (normalized.length > maxChars) {
    throw new BadRequestException(`${label} content exceeds the allowed length.`);
  }
  if (hasHtmlTag(normalized) || /javascript:/i.test(normalized)) {
    throw new BadRequestException(`${label} content must be plain text and cannot contain HTML or scripts.`);
  }
  return normalized;
}

function decodeFilenameComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const HTML_ATTRIBUTE_ENTITIES = {
  amp: '&',
  quot: '"',
  '#39': '\'',
  '#38': '&',
  '#34': '"',
  '#60': '<',
  '#62': '>',
  lt: '<',
  gt: '>',
};

function decodeHtmlAttribute(value: string): string {
  return decodeHtmlEntities(String(value || ''), { entities: HTML_ATTRIBUTE_ENTITIES, ignoreCase: true });
}

function extractImageTargets(html: string | null): string[] {
  if (!html) {
    return [];
  }

  const seen = new Set<string>();
  const results: string[] = [];
  for (const value of findImgSourceValues(html)) {
    const rawTarget = decodeHtmlAttribute(value.trim());
    if (!rawTarget || seen.has(rawTarget)) {
      continue;
    }
    seen.add(rawTarget);
    results.push(rawTarget);
  }
  return results;
}

function parseContentRangeTotal(value: string | null): number | null {
  const match = String(value || '').match(/\/(\d+)\s*$/);
  if (!match?.[1]) {
    return null;
  }
  const total = Number.parseInt(match[1], 10);
  return Number.isFinite(total) ? total : null;
}

function normalizeGlpiDate(value: unknown): string | null {
  return textOrNull(value);
}

function parseGlpiDateMs(value: unknown): number | null {
  const text = textOrNull(value);
  if (!text) {
    return null;
  }
  const direct = Date.parse(text);
  if (Number.isFinite(direct)) {
    return direct;
  }
  const normalized = Date.parse(text.replace(' ', 'T'));
  return Number.isFinite(normalized) ? normalized : null;
}

function formatGlpiSearchDate(value: string): string {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new BadRequestException('GLPI ticket list horizon must be a valid timestamp.');
  }
  return new Date(parsed).toISOString().slice(0, 19).replace('T', ' ');
}

function parsePositiveInteger(value: unknown): number | null {
  const parsed = parseNumericGlpiValue(value);
  return parsed && parsed > 0 ? parsed : null;
}

function glpiTicketUserRole(value: unknown): GlpiTicketUserAssociation['role'] {
  const numeric = parseNumericGlpiValue(value);
  if (numeric === 1) {
    return 'requester';
  }
  if (numeric === 2) {
    return 'assigned';
  }
  if (numeric === 3) {
    return 'observer';
  }
  const label = stringifyGlpiValue(value)?.toLowerCase() ?? '';
  if (label.includes('requester') || label.includes('demandeur')) {
    return 'requester';
  }
  if (label.includes('assign') || label.includes('technician') || label.includes('attrib')) {
    return 'assigned';
  }
  if (label.includes('observer') || label.includes('watcher') || label.includes('observateur')) {
    return 'observer';
  }
  return 'unknown';
}

function compareGlpiDatesDesc(a: GlpiTicketFollowup, b: GlpiTicketFollowup): number {
  const aTime = a.date ? Date.parse(a.date.replace(' ', 'T')) : Number.NaN;
  const bTime = b.date ? Date.parse(b.date.replace(' ', 'T')) : Number.NaN;
  const aValue = Number.isFinite(aTime) ? aTime : 0;
  const bValue = Number.isFinite(bTime) ? bTime : 0;
  if (bValue !== aValue) {
    return bValue - aValue;
  }
  return b.id - a.id;
}

function isLikelyJsonPayload(contentType: string | null, raw: string): boolean {
  const normalized = String(contentType || '').toLowerCase();
  const text = String(raw || '').trim();
  return normalized.includes('application/json') || text.startsWith('{') || text.startsWith('[');
}

/** The roots a ticket search is bounded under: the one id, else every root chosen. */
function scopeRoots(id: number | null | undefined, rootIds: number[] | null | undefined): number[] {
  if (id) return [id];
  return (rootIds ?? []).filter((root) => Number.isInteger(root) && root > 0);
}

@Injectable()
export class GlpiService {
  private readonly logger = new Logger(GlpiService.name);
  // Parent maps of tree catalogs, keyed by GLPI instance + acting account (visibility
  // is account-scoped) + itemtype. Refreshed lazily every GLPI_TREE_CACHE_TTL_MS.
  private readonly treeParentCache = new Map<string, { expiresAt: number; parents: Map<number, number | null> }>();
  private readonly assignableGroupsCache = new Map<string, { expiresAt: number; groups: GlpiAssignableGroup[] }>();
  private readonly categoriesCache = new Map<string, { expiresAt: number; categories: GlpiCategory[] }>();
  private readonly techniciansCache = new Map<string, { expiresAt: number; technicians: GlpiTechnician[]; truncated: boolean }>();

  constructor(
    private readonly settingsService: AiSettingsService,
    private readonly cipher: AiSecretCipherService,
  ) {}

  /** @param source a connection of the workspace, or how to take one for the settings alone: none is then held while GLPI answers */
  async initSession(
    tenantId: string,
    source: EntityManager | TenantRun,
    overrides?: GlpiConnectionOverrides,
  ): Promise<GlpiSession> {
    const read = (manager: EntityManager) => this.connection(tenantId, manager, overrides);
    return this.startSession(await (typeof source === 'function' ? source(read) : read(source)));
  }

  private async startSession(connection: GlpiConnection): Promise<GlpiSession> {
    const baseSession = await this.openSession(connection);
    return { ...baseSession, agentUserId: await this.resolveSessionUserId(baseSession) };
  }

  private async openSession(settings: GlpiConnection): Promise<GlpiSession> {
    const payload = await this.requestJson(
      this.buildUrl(settings.baseUrl, 'apirest.php/initSession'),
      {
        headers: this.buildInitHeaders(settings.userToken, settings.appToken),
      },
    );
    const sessionToken = textOrNull((payload as Record<string, unknown>)?.session_token);
    if (!sessionToken) {
      throw glpiBadRequest('glpi_invalid_response', 'GLPI did not return a session token.');
    }

    return {
      baseUrl: settings.baseUrl,
      sessionToken,
      appToken: settings.appToken,
      agentUserId: null,
    };
  }

  /** Opens the session of a reading of the inventory. `connection` is read before: nothing here holds the database. */
  async openReading(connection: GlpiConnection): Promise<GlpiReadingSession> {
    const until = Date.now() + GLPI_READING_LIMITS.minutes * 60_000;
    return { ...await this.openSession(connection), connection, received: 0, until, reopened: false };
  }

  // The GLPI users_id behind the user token, used so the agent can add ITSELF (and only
  // itself) as a ticket actor. Best-effort: a failure leaves agentUserId null and the
  // actor-add is simply skipped — it must never break a session or a note/reply write.
  private async resolveSessionUserId(session: GlpiSession): Promise<number | null> {
    try {
      const payload = await this.requestJson(
        this.buildUrl(session.baseUrl, 'apirest.php/getFullSession'),
        { headers: this.buildSessionHeaders(session) },
      );
      const sessionObject = payload && typeof payload === 'object' && !Array.isArray(payload)
        ? (payload as Record<string, unknown>).session
        : null;
      const glpiId = sessionObject && typeof sessionObject === 'object'
        ? parseNumericGlpiValue((sessionObject as Record<string, unknown>).glpiID)
        : null;
      return glpiId && glpiId > 0 ? glpiId : null;
    } catch {
      return null;
    }
  }

  // Adds the agent's own GLPI user as a ticket actor — assignee (type 2) for a public
  // reply, observer (type 3) for an internal note. Own-user-only and additive (never
  // replaces a human actor); idempotent via a pre-check against existing actors.
  async addTicketUser(
    session: GlpiSession,
    ticketId: number,
    usersId: number,
    type: 2 | 3,
  ): Promise<{ added: boolean; alreadyPresent: boolean }> {
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      throw new BadRequestException('GLPI ticket id must be a positive integer.');
    }
    if (!Number.isInteger(usersId) || usersId <= 0) {
      throw new BadRequestException('GLPI ticket actor user id must be a positive integer.');
    }
    if (usersId !== session.agentUserId) {
      throw new BadRequestException('GLPI ticket actor writes are restricted to the agent\'s own user.');
    }
    if (type !== 2 && type !== 3) {
      throw new BadRequestException('GLPI ticket actor type must be assignee (2) or observer (3).');
    }
    const role = type === 2 ? 'assigned' : 'observer';
    const existing = await this.getTicketUsers(session, ticketId);
    if (existing.some((association) => association.user_id === usersId && association.role === role)) {
      return { added: false, alreadyPresent: true };
    }
    await this.requestJson(
      this.buildUrl(session.baseUrl, 'apirest.php/Ticket_User'),
      {
        method: 'POST',
        headers: this.buildSessionHeaders(session),
        body: JSON.stringify({ input: { tickets_id: ticketId, users_id: usersId, type } }),
      },
    );
    return { added: true, alreadyPresent: false };
  }

  // Adds a technician group as ASSIGNED on a ticket (Group_Ticket type 2). Additive:
  // existing technicians and groups are never removed. Restricted to groups that GLPI
  // flags as assignable, idempotent on the (ticket, group, assigned) triple.
  async addTicketGroup(
    session: GlpiSession,
    ticketId: number,
    groupsId: number,
  ): Promise<{ added: boolean; alreadyPresent: boolean; group: GlpiAssignableGroup }> {
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      throw new BadRequestException('GLPI ticket id must be a positive integer.');
    }
    if (!Number.isInteger(groupsId) || groupsId <= 0) {
      throw new BadRequestException('GLPI ticket group id must be a positive integer.');
    }
    const group = (await this.listAssignableGroups(session)).find((candidate) => candidate.id === groupsId);
    if (!group) {
      throw new BadRequestException('GLPI ticket group writes are restricted to assignable groups.');
    }
    const existing = await this.getTicketGroups(session, ticketId);
    if (existing.some((association) => association.group_id === groupsId && association.role === 'assigned')) {
      return { added: false, alreadyPresent: true, group };
    }
    await this.requestJson(
      this.buildUrl(session.baseUrl, 'apirest.php/Group_Ticket'),
      {
        method: 'POST',
        headers: this.buildSessionHeaders(session),
        body: JSON.stringify({ input: { tickets_id: ticketId, groups_id: groupsId, type: 2 } }),
      },
    );
    return { added: true, alreadyPresent: false, group };
  }

  // Adds a technician group as OBSERVER on a ticket (Group_Ticket type 3). Additive:
  // existing technicians, groups and observers are never removed. Same catalogue and
  // idempotency rules as addTicketGroup, on the (ticket, group, observer) triple.
  async addTicketGroupObserver(
    session: GlpiSession,
    ticketId: number,
    groupsId: number,
  ): Promise<{ added: boolean; alreadyPresent: boolean; group: GlpiAssignableGroup }> {
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      throw new BadRequestException('GLPI ticket id must be a positive integer.');
    }
    if (!Number.isInteger(groupsId) || groupsId <= 0) {
      throw new BadRequestException('GLPI ticket group id must be a positive integer.');
    }
    const group = (await this.listAssignableGroups(session)).find((candidate) => candidate.id === groupsId);
    if (!group) {
      throw new BadRequestException('GLPI ticket group writes are restricted to assignable groups.');
    }
    const existing = await this.getTicketGroups(session, ticketId);
    if (existing.some((association) => association.group_id === groupsId && association.role === 'observer')) {
      return { added: false, alreadyPresent: true, group };
    }
    await this.requestJson(
      this.buildUrl(session.baseUrl, 'apirest.php/Group_Ticket'),
      {
        method: 'POST',
        headers: this.buildSessionHeaders(session),
        body: JSON.stringify({ input: { tickets_id: ticketId, groups_id: groupsId, type: 3 } }),
      },
    );
    return { added: true, alreadyPresent: false, group };
  }

  // Groups a ticket can be assigned to (Group.is_assign = 1), sorted by full name and
  // bounded to GLPI_ASSIGNABLE_GROUPS_MAX. Cached per GLPI instance + acting account.
  async listAssignableGroups(session: GlpiSession): Promise<GlpiAssignableGroup[]> {
    return (await this.listAssignableGroupCatalogue(session)).slice(0, GLPI_ASSIGNABLE_GROUPS_MAX);
  }

  // Keep all assignable groups in the cache: the group prompt cap must not exclude
  // technicians whose only membership is in a group beyond that cap.
  private async listAssignableGroupCatalogue(session: GlpiSession): Promise<GlpiAssignableGroup[]> {
    const cacheKey = `${session.baseUrl}|${session.agentUserId ?? 'anon'}`;
    const now = Date.now();
    const cached = this.assignableGroupsCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.groups;
    }
    const rows = await this.listItemTypeRows(session, 'Group', GLPI_TREE_MAX_ROWS);
    const groups: GlpiAssignableGroup[] = [];
    for (const record of rows) {
      const id = parsePositiveInteger(record.id);
      if (!id || !parseBooleanGlpiValue(record.is_assign)) {
        continue;
      }
      const name = decodeGlpiPlainTextField(stringifyGlpiValue(record.name));
      const completename = decodeGlpiPlainTextField(stringifyGlpiValue(record.completename)) ?? name;
      groups.push({ id, name, completename });
    }
    groups.sort((left, right) => (left.completename ?? '').localeCompare(right.completename ?? '', undefined, { sensitivity: 'base' }));
    if (groups.length > GLPI_ASSIGNABLE_GROUPS_MAX) {
      this.logger.warn(`GLPI exposes ${groups.length} assignable groups; the agent routing catalogue keeps the first ${GLPI_ASSIGNABLE_GROUPS_MAX}.`);
    }
    this.assignableGroupsCache.set(cacheKey, { expiresAt: now + GLPI_ASSIGNABLE_GROUPS_CACHE_TTL_MS, groups });
    return groups;
  }

  // Keep the complete tree here: prompt limits apply after narrowing to the agent scope.
  async listCategories(session: GlpiSession): Promise<GlpiCategory[]> {
    const cacheKey = `${session.baseUrl}|${session.agentUserId ?? 'anon'}`;
    const cached = this.categoriesCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.categories;
    const rows = await this.listItemTypeRows(session, 'ITILCategory', GLPI_TREE_MAX_ROWS);
    const categories = rows.flatMap((record): GlpiCategory[] => {
      const id = parsePositiveInteger(record.id);
      if (!id) return [];
      const name = decodeGlpiPlainTextField(stringifyGlpiValue(record.name));
      return [{
        id, name,
        completename: decodeGlpiPlainTextField(stringifyGlpiValue(record.completename)) ?? name,
        parentId: parsePositiveInteger(record.itilcategories_id) ?? null,
      }];
    });
    categories.sort((left, right) => (left.completename ?? '').localeCompare(right.completename ?? '', undefined, { sensitivity: 'base' }) || left.id - right.id);
    this.categoriesCache.set(cacheKey, { expiresAt: Date.now() + GLPI_ASSIGNABLE_GROUPS_CACHE_TTL_MS, categories });
    return categories;
  }

  // Adds a named technician as ASSIGNED on a ticket (Ticket_User type 2). Additive:
  // existing technicians and groups are never removed. Restricted to the technician
  // catalogue (active members of an assignable group), idempotent on the
  // (ticket, user, assigned) triple. Distinct from addTicketUser, which stays restricted
  // to the agent's own account for the ticket-actor feature.
  async addTicketTechnician(
    session: GlpiSession,
    ticketId: number,
    usersId: number,
  ): Promise<{ added: boolean; alreadyPresent: boolean; technician: GlpiTechnician }> {
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      throw new BadRequestException('GLPI ticket id must be a positive integer.');
    }
    if (!Number.isInteger(usersId) || usersId <= 0) {
      throw new BadRequestException('GLPI ticket technician id must be a positive integer.');
    }
    const catalogue = await this.listTechnicians(session);
    const technician = catalogue.technicians.find((candidate) => candidate.id === usersId);
    if (!technician) {
      throw new BadRequestException('GLPI ticket technician writes are restricted to technicians of an assignable group.');
    }
    const existing = await this.getTicketUsers(session, ticketId);
    if (existing.some((association) => association.user_id === usersId && association.role === 'assigned')) {
      return { added: false, alreadyPresent: true, technician };
    }
    await this.requestJson(
      this.buildUrl(session.baseUrl, 'apirest.php/Ticket_User'),
      {
        method: 'POST',
        headers: this.buildSessionHeaders(session),
        body: JSON.stringify({ input: { tickets_id: ticketId, users_id: usersId, type: 2 } }),
      },
    );
    return { added: true, alreadyPresent: false, technician };
  }

  // Adds a named technician as OBSERVER on a ticket (Ticket_User type 3). Additive:
  // existing technicians, groups and observers are never removed. Same catalogue and
  // idempotency rules as addTicketTechnician, on the (ticket, user, observer) triple.
  // An assignee is not already an observer: the two roles are separate GLPI rows.
  async addTicketTechnicianObserver(
    session: GlpiSession,
    ticketId: number,
    usersId: number,
  ): Promise<{ added: boolean; alreadyPresent: boolean; technician: GlpiTechnician }> {
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      throw new BadRequestException('GLPI ticket id must be a positive integer.');
    }
    if (!Number.isInteger(usersId) || usersId <= 0) {
      throw new BadRequestException('GLPI ticket technician id must be a positive integer.');
    }
    const catalogue = await this.listTechnicians(session);
    const technician = catalogue.technicians.find((candidate) => candidate.id === usersId);
    if (!technician) {
      throw new BadRequestException('GLPI ticket technician writes are restricted to technicians of an assignable group.');
    }
    const existing = await this.getTicketUsers(session, ticketId);
    if (existing.some((association) => association.user_id === usersId && association.role === 'observer')) {
      return { added: false, alreadyPresent: true, technician };
    }
    await this.requestJson(
      this.buildUrl(session.baseUrl, 'apirest.php/Ticket_User'),
      {
        method: 'POST',
        headers: this.buildSessionHeaders(session),
        body: JSON.stringify({ input: { tickets_id: ticketId, users_id: usersId, type: 3 } }),
      },
    );
    return { added: true, alreadyPresent: false, technician };
  }

  // Users a ticket can be assigned to by name: the active, non-deleted members of the
  // assignable groups, excluding the agent's own account. Bounding the catalogue to real
  // technicians this way avoids depending on GLPI profile rights, and keeps the planner
  // prompt small. Cached per GLPI instance + acting account, like the group catalogue.
  async listTechnicians(session: GlpiSession): Promise<{ technicians: GlpiTechnician[]; truncated: boolean }> {
    const cacheKey = `${session.baseUrl}|${session.agentUserId ?? 'anon'}`;
    const now = Date.now();
    const cached = this.techniciansCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return { technicians: cached.technicians, truncated: cached.truncated };
    }
    const groupIds = new Set((await this.listAssignableGroupCatalogue(session)).map((group) => group.id));
    if (groupIds.size === 0) {
      this.techniciansCache.set(cacheKey, { expiresAt: now + GLPI_ASSIGNABLE_GROUPS_CACHE_TTL_MS, technicians: [], truncated: false });
      return { technicians: [], truncated: false };
    }
    const memberIds = await this.listGroupMemberUserIds(session, groupIds);
    const technicians: GlpiTechnician[] = [];
    if (memberIds.size > 0) {
      for (const record of await this.listItemTypeRows(session, 'User', GLPI_TREE_MAX_ROWS)) {
        const id = parsePositiveInteger(record.id);
        if (!id || !memberIds.has(id)) {
          continue;
        }
        // The agent's own account is never a routing target: it registers itself as a
        // ticket actor through the ticket_actor_role feature, which is a different thing.
        if (session.agentUserId != null && id === session.agentUserId) {
          continue;
        }
        // Absent flags mean "active" / "not deleted": only an explicit value excludes.
        if (record.is_active != null && !parseBooleanGlpiValue(record.is_active)) {
          continue;
        }
        if (record.is_deleted != null && parseBooleanGlpiValue(record.is_deleted)) {
          continue;
        }
        const name = decodeGlpiPlainTextField(stringifyGlpiValue(record.name));
        const realname = decodeGlpiPlainTextField(stringifyGlpiValue(record.realname));
        const firstname = decodeGlpiPlainTextField(stringifyGlpiValue(record.firstname));
        const label = [realname, firstname].filter((part) => !!part && part.trim()).join(' ').trim() || (name ?? '').trim();
        if (!label) {
          continue;
        }
        technicians.push({ id, name, label });
      }
    }
    technicians.sort((left, right) => left.label.localeCompare(right.label, undefined, { sensitivity: 'base' }) || left.id - right.id);
    let truncated = false;
    if (technicians.length > GLPI_TECHNICIANS_MAX) {
      this.logger.warn(`GLPI exposes ${technicians.length} technicians in assignable groups; the agent routing catalogue keeps the first ${GLPI_TECHNICIANS_MAX}.`);
      technicians.length = GLPI_TECHNICIANS_MAX;
      truncated = true;
    }
    this.techniciansCache.set(cacheKey, { expiresAt: now + GLPI_ASSIGNABLE_GROUPS_CACHE_TTL_MS, technicians, truncated });
    return { technicians, truncated };
  }

  // Members of the given groups. The bare Group_User collection is the cheap path but a
  // restricted GLPI API profile often refuses it; the per-group sub-item endpoint (same
  // shape as Ticket/<id>/Group_Ticket) is the fallback. A failure of the fallback
  // propagates: the provider degrades to groups-only routing with an explicit warning.
  private async listGroupMemberUserIds(
    session: GlpiSession,
    groupIds: Set<number>,
  ): Promise<Set<number>> {
    const memberIds = new Set<number>();
    try {
      for (const record of await this.listItemTypeRows(session, 'Group_User', GLPI_TREE_MAX_ROWS)) {
        const groupId = parsePositiveInteger(record.groups_id);
        const userId = parsePositiveInteger(record.users_id);
        if (groupId && userId && groupIds.has(groupId)) {
          memberIds.add(userId);
        }
      }
      return memberIds;
    } catch (error: any) {
      this.logger.warn(`GLPI refused the Group_User listing (${String(error?.message ?? error)}); falling back to per-group membership reads.`);
    }
    for (const groupId of groupIds) {
      for (const row of await this.listItemTypeRows(session, `Group/${groupId}/Group_User`, GLPI_TREE_MAX_ROWS)) {
        const userId = parsePositiveInteger(row.users_id);
        if (userId) {
          memberIds.add(userId);
        }
      }
    }
    return memberIds;
  }

  async getTicketGroups(
    session: GlpiSession,
    ticketId: number,
  ): Promise<GlpiTicketGroupAssociation[]> {
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      throw new BadRequestException('GLPI ticket id must be a positive integer.');
    }
    // Raw ids only: labels come from the assignable-group catalogue, which is stable
    // regardless of how the GLPI version renders expanded dropdowns.
    const pageUrl = new URL(this.buildUrl(session.baseUrl, `apirest.php/Ticket/${ticketId}/Group_Ticket`));
    pageUrl.searchParams.set('expand_dropdowns', 'false');
    pageUrl.searchParams.set('get_hateoas', 'false');

    const payload = await this.requestJson(
      pageUrl.toString(),
      { headers: this.buildSessionHeaders(session) },
      { notFoundMessage: `GLPI ticket #${ticketId} groups were not found.` },
    );
    if (!Array.isArray(payload)) {
      throw new BadRequestException('GLPI ticket groups response was malformed.');
    }
    const seen = new Set<string>();
    return payload
      .map((item) => this.normalizeTicketGroupAssociation(item))
      .filter((item): item is GlpiTicketGroupAssociation => !!item)
      .filter((association) => {
        const key = `${association.group_id}:${association.role}`;
        if (seen.has(key)) {
          return false;
        }
        seen.add(key);
        return true;
      });
  }

  async getTicket(
    session: GlpiSession,
    ticketId: number,
  ): Promise<GlpiTicket> {
    const payload = await this.requestJson(
      this.buildUrl(session.baseUrl, `apirest.php/Ticket/${ticketId}`),
      {
        headers: this.buildSessionHeaders(session),
      },
      { notFoundMessage: `GLPI ticket #${ticketId} was not found.` },
    );

    const record = this.expectRecord(payload, 'GLPI ticket');
    const resolvedTicketId = parseNumericGlpiValue(record.id) ?? ticketId;
    // Read in the Markdown workers (markdown-worker.ts).
    const contentHtml = textOrNull(await resolveHtmlContentSource(String(record.content ?? ''), { fieldName: 'description' }));
    const name = textOrNull(record.name);
    return {
      id: resolvedTicketId,
      name: decodeGlpiPlainTextField(name),
      content_html: contentHtml,
      status: stringifyGlpiValue(record.status),
      priority: parseNumericGlpiValue(record.priority),
      urgency: stringifyGlpiValue(record.urgency),
      type: parseNumericGlpiValue(record.type),
      entity_id: parsePositiveInteger(record.entities_id),
      category_id: parsePositiveInteger(record.itilcategories_id),
      date: normalizeGlpiDate(record.date ?? record.date_creation ?? null),
      updated_date: normalizeGlpiDate(record.date_mod ?? record.date ?? record.date_creation ?? null),
      glpi_url: this.buildUrl(session.baseUrl, `front/ticket.form.php?id=${resolvedTicketId}`),
      image_targets: extractImageTargets(contentHtml),
    };
  }

  async searchTicketsForScope(
    session: GlpiSession,
    scope: GlpiTicketListScope,
  ): Promise<GlpiTicket[]> {
    const maxResults = Math.max(1, Math.min(Math.floor(scope.maxResults), 20));
    const isAllOpen = scope.mode === 'all_open';
    // new_tickets_only: created-after horizon is the scope bound and must be valid.
    const horizonMs = isAllOpen ? null : Date.parse(scope.createdAfter);
    if (!isAllOpen && (horizonMs == null || !Number.isFinite(horizonMs))) {
      throw new BadRequestException('GLPI ticket list requires a valid created-after horizon.');
    }
    // all_open: optional last-changed (date_mod, field 19) window bounds.
    const lastChangedBeforeMs = isAllOpen && scope.lastChangedBefore ? Date.parse(scope.lastChangedBefore) : null;
    const lastChangedAfterMs = isAllOpen && scope.lastChangedAfter ? Date.parse(scope.lastChangedAfter) : null;
    const searchUrl = new URL(this.buildUrl(session.baseUrl, 'apirest.php/search/Ticket'));
    searchUrl.searchParams.set('range', `0-${maxResults - 1}`);
    searchUrl.searchParams.set('get_hateoas', 'false');
    let criteriaIndex = 0;
    if (isAllOpen) {
      // Oldest-changed first so a cleanup agent sees the stalest tickets; field 19 = date_mod.
      searchUrl.searchParams.set('sort', '19');
      searchUrl.searchParams.set('order', 'ASC');
      // Open tickets only — GLPI's status field (12) uses the "notold" meta value
      // (not solved nor closed = New/Assigned/Planned/Pending); numeric comparisons
      // don't work on this dropdown. Status is revalidated per ticket after fetch.
      searchUrl.searchParams.set(`criteria[${criteriaIndex}][field]`, '12');
      searchUrl.searchParams.set(`criteria[${criteriaIndex}][searchtype]`, 'equals');
      searchUrl.searchParams.set(`criteria[${criteriaIndex}][value]`, 'notold');
      criteriaIndex += 1;
      if (lastChangedBeforeMs != null && Number.isFinite(lastChangedBeforeMs)) {
        searchUrl.searchParams.set(`criteria[${criteriaIndex}][link]`, 'AND');
        searchUrl.searchParams.set(`criteria[${criteriaIndex}][field]`, '19');
        searchUrl.searchParams.set(`criteria[${criteriaIndex}][searchtype]`, 'lessthan');
        searchUrl.searchParams.set(`criteria[${criteriaIndex}][value]`, formatGlpiSearchDate(scope.lastChangedBefore as string));
        criteriaIndex += 1;
      }
      if (lastChangedAfterMs != null && Number.isFinite(lastChangedAfterMs)) {
        searchUrl.searchParams.set(`criteria[${criteriaIndex}][link]`, 'AND');
        searchUrl.searchParams.set(`criteria[${criteriaIndex}][field]`, '19');
        searchUrl.searchParams.set(`criteria[${criteriaIndex}][searchtype]`, 'morethan');
        searchUrl.searchParams.set(`criteria[${criteriaIndex}][value]`, formatGlpiSearchDate(scope.lastChangedAfter as string));
        criteriaIndex += 1;
      }
    } else {
      const horizon = formatGlpiSearchDate(scope.createdAfter);
      searchUrl.searchParams.set('sort', '15');
      searchUrl.searchParams.set('order', 'DESC');
      // New-ticket polling is still bounded to currently open tickets. Exact
      // status subsets are rechecked after fetch until GLPI criteria pushdown is
      // widened beyond the portable open-status bound.
      searchUrl.searchParams.set(`criteria[${criteriaIndex}][field]`, '12');
      searchUrl.searchParams.set(`criteria[${criteriaIndex}][searchtype]`, 'equals');
      searchUrl.searchParams.set(`criteria[${criteriaIndex}][value]`, 'notold');
      criteriaIndex += 1;
      searchUrl.searchParams.set(`criteria[${criteriaIndex}][link]`, 'AND');
      searchUrl.searchParams.set(`criteria[${criteriaIndex}][field]`, '15');
      searchUrl.searchParams.set(`criteria[${criteriaIndex}][searchtype]`, 'morethan');
      searchUrl.searchParams.set(`criteria[${criteriaIndex}][value]`, horizon);
      criteriaIndex += 1;
    }
    // Recursive selection: when the expanded id set is provided, push down GLPI's
    // 'under' searchtype (root + descendants) and revalidate by set membership after
    // fetch; without a set, keep the historical exact-id behavior.
    // Several roots (entityRootIds / categoryRootIds) push one group of criteria joined by OR,
    // one per root, so the query stays bounded to them.
    const entityIdSet = scope.entityIds && scope.entityIds.length > 0 ? new Set(scope.entityIds) : null;
    const categoryIdSet = scope.categoryIds && scope.categoryIds.length > 0 ? new Set(scope.categoryIds) : null;
    const entityRoots = scopeRoots(scope.entityId, scope.entityRootIds);
    const categoryRoots = scopeRoots(scope.categoryId, scope.categoryRootIds);
    const pushScope = (field: string, roots: number[], under: boolean) => {
      if (roots.length === 0) return;
      const searchtype = under ? 'under' : 'equals';
      searchUrl.searchParams.set(`criteria[${criteriaIndex}][link]`, 'AND');
      if (roots.length === 1) {
        searchUrl.searchParams.set(`criteria[${criteriaIndex}][field]`, field);
        searchUrl.searchParams.set(`criteria[${criteriaIndex}][searchtype]`, searchtype);
        searchUrl.searchParams.set(`criteria[${criteriaIndex}][value]`, String(roots[0]));
      } else {
        roots.forEach((root, position) => {
          const prefix = `criteria[${criteriaIndex}][criteria][${position}]`;
          if (position > 0) searchUrl.searchParams.set(`${prefix}[link]`, 'OR');
          searchUrl.searchParams.set(`${prefix}[field]`, field);
          searchUrl.searchParams.set(`${prefix}[searchtype]`, searchtype);
          searchUrl.searchParams.set(`${prefix}[value]`, String(root));
        });
      }
      criteriaIndex += 1;
    };
    pushScope('80', entityRoots, !!entityIdSet);
    pushScope('7', categoryRoots, !!categoryIdSet);
    ['2', '1', '12', '15', '19', '80', '7'].forEach((field, index) => {
      searchUrl.searchParams.set(`forcedisplay[${index}]`, field);
    });

    const payload = await this.requestJson(
      searchUrl.toString(),
      {
        headers: this.buildSessionHeaders(session),
      },
    );
    const record = this.expectRecord(payload, 'GLPI ticket search');
    // GLPI omits the data key entirely when a search matches zero rows;
    // that is an empty result, not a malformed response.
    const totalCount = typeof record.totalcount === 'number' ? record.totalcount : Number(record.totalcount ?? Number.NaN);
    if (record.data == null && (totalCount === 0 || record.count === 0)) {
      return [];
    }
    if (!Array.isArray(record.data)) {
      throw new BadRequestException('GLPI ticket search response was malformed.');
    }

    const ticketIds = record.data.map((row, index) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw new BadRequestException(`GLPI ticket search row ${index + 1} was malformed.`);
      }
      const rowRecord = row as Record<string, unknown>;
      const ticketId = parsePositiveInteger(rowRecord.id ?? rowRecord['2']);
      if (!ticketId) {
        throw new BadRequestException(`GLPI ticket search row ${index + 1} did not include a ticket id.`);
      }
      return ticketId;
    });

    const tickets: GlpiTicket[] = [];
    const seen = new Set<number>();
    for (const ticketId of ticketIds) {
      if (seen.has(ticketId)) {
        continue;
      }
      seen.add(ticketId);
      const ticket = await this.getTicket(session, ticketId);
      if (isAllOpen) {
        // Revalidate the full ticket after fetch: still open, and within the
        // last-changed window (the search index can lag the live record).
        const statusCode = Number(String(ticket.status ?? '').trim());
        if (!Number.isFinite(statusCode) || statusCode < 1 || statusCode >= 5) {
          continue;
        }
        const modMs = parseGlpiDateMs(ticket.updated_date ?? ticket.date);
        if (lastChangedBeforeMs != null && (modMs == null || modMs >= lastChangedBeforeMs)) {
          continue;
        }
        if (lastChangedAfterMs != null && (modMs == null || modMs <= lastChangedAfterMs)) {
          continue;
        }
      } else {
        const createdMs = parseGlpiDateMs(ticket.date);
        if (createdMs == null || horizonMs == null || createdMs < horizonMs) {
          continue;
        }
      }
      if (entityRoots.length > 0) {
        const allowed = entityIdSet ?? new Set(entityRoots);
        if (ticket.entity_id == null || !allowed.has(ticket.entity_id)) {
          continue;
        }
      }
      if (categoryRoots.length > 0) {
        const allowed = categoryIdSet ?? new Set(categoryRoots);
        if (ticket.category_id == null || !allowed.has(ticket.category_id)) {
          continue;
        }
      }
      tickets.push(ticket);
      if (tickets.length >= maxResults) {
        break;
      }
    }
    return tickets;
  }

  async searchReferenceCatalog(
    session: GlpiSession,
    input: { kind: GlpiReferenceCatalogKind; query?: string | null; limit: number },
  ): Promise<GlpiReferenceItem[]> {
    return (await this.searchReferenceCatalogPage(session, input)).items;
  }

  // Same search, plus the catalogue size when GLPI already knows it: the cached
  // group/technician catalogues count their own matches, and the GLPI search API
  // returns `totalcount`. Callers that only need the page use
  // `searchReferenceCatalog` above.
  async searchReferenceCatalogPage(
    session: GlpiSession,
    input: { kind: GlpiReferenceCatalogKind; query?: string | null; limit: number },
  ): Promise<{ items: GlpiReferenceItem[]; total?: number }> {
    const limit = Math.max(1, Math.min(Math.floor(input.limit), 50));
    const query = textOrNull(input.query);
    if (input.kind === 'group') {
      // Only groups a ticket can be assigned to; served from the bounded cached catalogue
      // so the picker and the agent see the same list.
      const needle = query?.toLowerCase() ?? null;
      const matches = (await this.listAssignableGroups(session))
        .filter((group) => !needle
          || String(group.id) === needle
          || (group.completename ?? group.name ?? '').toLowerCase().includes(needle));
      return {
        total: matches.length,
        items: matches
          .slice(0, limit)
          .map((group) => ({ id: group.id, name: group.name, completename: group.completename })),
      };
    }
    if (input.kind === 'technician') {
      // Named technicians: served from the same bounded cached catalogue the agent sees,
      // so the picker and the planner never disagree. No GLPI user search is issued.
      const needle = query?.toLowerCase() ?? null;
      const matches = (await this.listTechnicians(session)).technicians
        .filter((technician) => !needle
          || String(technician.id) === needle
          || technician.label.toLowerCase().includes(needle));
      return {
        total: matches.length,
        items: matches
          .slice(0, limit)
          .map((technician) => ({ id: technician.id, name: technician.name, completename: technician.label })),
      };
    }
    const itemType = referenceSearchItemType(input.kind);
    const searchUrl = new URL(this.buildUrl(session.baseUrl, `apirest.php/search/${itemType}`));
    searchUrl.searchParams.set('range', `0-${limit - 1}`);
    searchUrl.searchParams.set('get_hateoas', 'false');
    searchUrl.searchParams.set('sort', '1');
    searchUrl.searchParams.set('order', 'ASC');
    // Common GLPI search fields: 2=id, 1=name. Some versions expose
    // completename as a named field; the normalizer accepts both shapes.
    ['2', '1', 'completename'].forEach((field, index) => {
      searchUrl.searchParams.set(`forcedisplay[${index}]`, field);
    });
    if (query) {
      const numericQuery = /^\d+$/.test(query);
      searchUrl.searchParams.set('criteria[0][field]', numericQuery ? '2' : '1');
      searchUrl.searchParams.set('criteria[0][searchtype]', numericQuery ? 'equals' : 'contains');
      searchUrl.searchParams.set('criteria[0][value]', query);
    }

    const payload = await this.requestJson(
      searchUrl.toString(),
      { headers: this.buildSessionHeaders(session) },
    );
    const record = this.expectRecord(payload, `GLPI ${itemType} search`);
    const totalCount = typeof record.totalcount === 'number' ? record.totalcount : Number(record.totalcount ?? Number.NaN);
    const total = Number.isFinite(totalCount) && totalCount >= 0 ? Math.floor(totalCount) : undefined;
    if (record.data == null && (totalCount === 0 || record.count === 0)) {
      return { items: [], ...(total === undefined ? {} : { total }) };
    }
    if (!Array.isArray(record.data)) {
      throw new BadRequestException(`GLPI ${itemType} search response was malformed.`);
    }
    const seen = new Set<number>();
    const items: GlpiReferenceItem[] = [];
    for (const row of record.data) {
      const item = this.normalizeReferenceCatalogItem(row);
      if (!item || seen.has(item.id)) {
        continue;
      }
      seen.add(item.id);
      items.push(item);
      if (items.length >= limit) {
        break;
      }
    }
    return { items, ...(total === undefined ? {} : { total }) };
  }

  // Expand tree-catalog root ids to root + all descendants, roots first. Backs
  // recursive category/entity targeting.
  async listReferenceSubtreeIds(
    session: GlpiSession,
    kind: GlpiReferenceCatalogKind,
    rootIds: number[],
  ): Promise<number[]> {
    const roots = Array.from(new Set(rootIds.filter((id) => Number.isFinite(id) && id > 0)));
    if (roots.length === 0) {
      return [];
    }
    // Technicians are a flat catalogue: there is no subtree to expand.
    if (kind === 'technician') {
      return roots;
    }
    const parents = await this.treeParentMap(session, kind);
    const childrenByParent = new Map<number, number[]>();
    for (const [id, parentId] of parents) {
      if (parentId == null) {
        continue;
      }
      const list = childrenByParent.get(parentId);
      if (list) {
        list.push(id);
      } else {
        childrenByParent.set(parentId, [id]);
      }
    }
    const ids: number[] = [];
    const visited = new Set<number>();
    const queue = [...roots];
    while (queue.length > 0) {
      const id = queue.shift() as number;
      if (visited.has(id)) {
        continue;
      }
      visited.add(id);
      ids.push(id);
      const children = childrenByParent.get(id);
      if (children) {
        queue.push(...children);
      }
    }
    return ids;
  }

  private async treeParentMap(
    session: GlpiSession,
    kind: GlpiReferenceCatalogKind,
  ): Promise<Map<number, number | null>> {
    const itemType = referenceSearchItemType(kind);
    const cacheKey = `${session.baseUrl}|${session.agentUserId ?? 'anon'}|${itemType}`;
    const now = Date.now();
    const cached = this.treeParentCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.parents;
    }
    const parentField = itemType === 'ITILCategory' ? 'itilcategories_id' : itemType === 'Group' ? 'groups_id' : 'entities_id';
    const parents = new Map<number, number | null>();
    for (const record of await this.listItemTypeRows(session, itemType, GLPI_TREE_MAX_ROWS)) {
      const id = parsePositiveInteger(record.id);
      if (!id || parents.has(id)) {
        continue;
      }
      parents.set(id, parsePositiveInteger(record[parentField]) ?? null);
    }
    this.treeParentCache.set(cacheKey, { expiresAt: now + GLPI_TREE_CACHE_TTL_MS, parents });
    return parents;
  }

  // Pages through an item type or sub-item path under apirest.php, returning raw rows
  // deduplicated by id and bounded to maxRows. Also used for group memberships.
  private async listItemTypeRows(
    session: GlpiSession,
    itemType: string,
    maxRows: number,
  ): Promise<Array<Record<string, unknown>>> {
    const rows: Array<Record<string, unknown>> = [];
    const seen = new Set<number>();
    let offset = 0;
    let total: number | null = null;
    while ((total == null || offset < total) && rows.length < maxRows) {
      const end = offset + GLPI_TREE_PAGE_SIZE - 1;
      const pageUrl = new URL(this.buildUrl(session.baseUrl, `apirest.php/${itemType}`));
      pageUrl.searchParams.set('range', `${offset}-${end}`);
      pageUrl.searchParams.set('get_hateoas', 'false');
      pageUrl.searchParams.set('expand_dropdowns', 'false');

      const { response, raw } = await this.requestText(
        pageUrl.toString(),
        {
          headers: this.buildSessionHeaders(session),
        },
      );
      const payload = this.safeParseJson(raw, {
        requestUrl: pageUrl.toString(),
        responseUrl: response.url || pageUrl.toString(),
        contentType: response.headers.get('content-type'),
        status: response.status,
      });
      const mappedError = this.extractGlpiError(payload);
      if (!response.ok) {
        throw this.createHttpError(response.status, mappedError, `Unable to list the GLPI ${itemType} tree.`);
      }
      if (mappedError) {
        throw new BadRequestException(mappedError);
      }
      if (!Array.isArray(payload)) {
        throw new BadRequestException(`GLPI ${itemType} list response was malformed.`);
      }

      let newRows = 0;
      for (const row of payload) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) {
          continue;
        }
        const record = row as Record<string, unknown>;
        const id = parsePositiveInteger(record.id);
        if (!id || seen.has(id)) {
          continue;
        }
        seen.add(id);
        rows.push(record);
        newRows += 1;
      }

      total = parseContentRangeTotal(response.headers.get('content-range'));
      if (payload.length === 0 || newRows === 0 || (total == null && payload.length < GLPI_TREE_PAGE_SIZE)) {
        break;
      }
      offset += payload.length;
    }
    if (total != null && total > maxRows) {
      this.logger.warn(`GLPI ${itemType} list has ${total} rows; only the first ${maxRows} were read.`);
    }
    return rows;
  }

  /**
   * Whether the account sees every computer of GLPI: all the entities, and the right to read them all,
   * not only those assigned to it. What cannot be told is no: what is not seen is never taken for gone.
   */
  async seesAllComputers(session: GlpiReadingSession): Promise<boolean> {
    const { response, payload } = await this.requestReading(session, this.buildUrl(session.baseUrl, 'apirest.php/getFullSession'));
    const refused = this.extractGlpiErrorKey(payload);
    if (refused || !response.ok) throw this.tableError('getFullSession', refused, this.extractGlpiError(payload), response.status);
    const found = (payload as { session?: { glpishowallentities?: unknown; glpiactiveprofile?: { computer?: unknown } } } | null)?.session;
    return parseNumericGlpiValue(found?.glpishowallentities) === 1
      && ((parseNumericGlpiValue(found?.glpiactiveprofile?.computer) ?? 0) & GLPI_RIGHT_READ) === GLPI_RIGHT_READ;
  }

  /**
   * Reads every row of a table, `take` getting each one once, by ascending id. GLPI pages by position: a
   * row deleted meanwhile moves the next ones up, and a page would miss as many. So each page begins with
   * the last row of the one before; when it does not, the reading steps back. A table that cannot be read
   * to its end is an error, never a shorter table: GLPI says how many rows there are with every page.
   */
  async readTable(session: GlpiReadingSession, itemType: string, take: (row: Record<string, unknown>) => void, opts: { trash?: boolean; pageSize?: number } = {}): Promise<void> {
    const size = opts.pageSize ?? GLPI_TABLE_PAGE_SIZE;
    let start = 0;
    let last = 0;
    let rows = 0;
    for (let pages = 0; pages < GLPI_TABLE_MAX_PAGES; pages += 1) {
      const url = new URL(this.buildUrl(session.baseUrl, `apirest.php/${itemType}`));
      const params = { range: `${start}-${start + size - 1}`, sort: 'id', order: 'ASC', get_hateoas: 'false', expand_dropdowns: 'false', ...(opts.trash ? { is_deleted: '1' } : {}) };
      for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
      const { response, payload } = await this.requestReading(session, url.toString());
      const refused = this.extractGlpiErrorKey(payload);
      if (refused === 'ERROR_RANGE_EXCEED_TOTAL' && start > 0) { start = Math.max(0, start - size); continue; }
      if (refused || !response.ok) throw this.tableError(itemType, refused, this.extractGlpiError(payload), response.status);
      if (!Array.isArray(payload)) throw glpiBadRequest('glpi_invalid_response', `GLPI did not answer the list of ${itemType}.`);
      const total = parseContentRangeTotal(response.headers.get('content-range'));
      if (total == null && (payload.length > 0 || response.status === 206)) throw glpiBadRequest('glpi_invalid_response', `GLPI did not say how long the list of ${itemType} is.`);
      if ((total ?? 0) > GLPI_READING_LIMITS.rowsPerTable) throw this.tooLarge(`${itemType} has ${total} rows.`);

      const ids = payload.map((row) => parsePositiveInteger((row as Record<string, unknown> | null)?.id) ?? 0);
      if (ids.some((id, index) => id <= (index > 0 ? ids[index - 1] : 0))) throw glpiBadRequest('glpi_invalid_response', `GLPI did not sort the list of ${itemType}.`);
      if (start > 0 && !(ids[0] <= last)) { start = Math.max(0, start - size); continue; }
      payload.forEach((row, index) => { if (ids[index] > last) { rows += 1; take(row as Record<string, unknown>); } });
      if (rows > GLPI_READING_LIMITS.rowsPerTable) throw this.tooLarge(`${itemType} has more than ${GLPI_READING_LIMITS.rowsPerTable} rows.`);
      last = Math.max(last, ids[ids.length - 1] ?? 0);
      if (total == null || start + payload.length >= total) return;
      if (payload.length < 2) break;
      start += payload.length - 1;
    }
    throw glpiBadRequest('glpi_invalid_response', `The list of ${itemType} could not be read to its end.`);
  }

  /** One answer of a reading, within what it may take (`GLPI_READING_LIMITS`). */
  private async requestReading(session: GlpiReadingSession, url: string): Promise<{ response: Response; payload: unknown }> {
    for (;;) {
      if (Date.now() >= session.until) throw glpiBadRequest('glpi_inventory_too_long', `The reading of GLPI took more than ${GLPI_READING_LIMITS.minutes} minutes.`);
      const { response, raw } = await this.requestText(url, { headers: this.buildSessionHeaders(session) });
      session.received += Buffer.byteLength(raw);
      if (session.received > GLPI_READING_LIMITS.bytes) throw this.tooLarge('It sent more than 200 MB.');
      const payload = this.safeParseJson(raw, { requestUrl: url, responseUrl: response.url || url, contentType: response.headers.get('content-type'), status: response.status });
      if (this.extractGlpiErrorKey(payload) !== 'ERROR_SESSION_TOKEN_INVALID') return { response, payload };
      if (session.reopened) throw glpiBadRequest('glpi_inventory_interrupted', 'GLPI closed the session twice during the reading.');
      session.reopened = true;
      session.sessionToken = (await this.openSession(session.connection)).sessionToken;
    }
  }

  private tooLarge(detail: string): Error {
    return glpiBadRequest('glpi_inventory_too_large', `The inventory of GLPI is larger than one reading takes. ${detail}`);
  }

  private tableError(itemType: string, key: string | null, message: string | null, status: number): Error {
    const code: GlpiErrorCode = key === 'ERROR_RIGHT_MISSING' ? 'glpi_inventory_right_missing'
      : key === 'ERROR_RESOURCE_NOT_FOUND_NOR_COMMONDBTM' ? 'glpi_inventory_unsupported'
        : glpiApiErrorCode(key, status) ?? 'glpi_connection_failed';
    return glpiBadRequest(code, `${itemType}: ${message ?? `GLPI request failed with HTTP ${status}.`}`);
  }

  async getTicketFollowups(
    session: GlpiSession,
    ticketId: number,
  ): Promise<GlpiTicketFollowup[]> {
    const results: GlpiTicketFollowup[] = [];
    const seenIds = new Set<number>();
    const followupBudget = markdownWorkBudget();
    let offset = 0;
    let total: number | null = null;

    while (total == null || offset < total) {
      const end = offset + GLPI_PAGE_SIZE - 1;
      const pageUrl = new URL(this.buildUrl(session.baseUrl, `apirest.php/Ticket/${ticketId}/ITILFollowup`));
      pageUrl.searchParams.set('range', `${offset}-${end}`);
      pageUrl.searchParams.set('expand_dropdowns', 'true');
      pageUrl.searchParams.set('get_hateoas', 'false');
      pageUrl.searchParams.set('order', 'DESC');

      const { response, raw } = await this.requestText(
        pageUrl.toString(),
        {
          headers: this.buildSessionHeaders(session),
        },
      );
      const payload = this.safeParseJson(raw, {
        requestUrl: pageUrl.toString(),
        responseUrl: response.url || pageUrl.toString(),
        contentType: response.headers.get('content-type'),
        status: response.status,
      });
      const mappedError = this.extractGlpiError(payload);
      if (!response.ok) {
        throw this.createHttpError(response.status, mappedError, `Unable to fetch GLPI ticket #${ticketId} followups.`);
      }
      if (mappedError) {
        throw new BadRequestException(mappedError);
      }
      if (!Array.isArray(payload)) {
        throw new BadRequestException('GLPI ticket followups response was malformed.');
      }

      // The follow-up texts of the page are read in the Markdown workers in one call, within
      // the time budget of all the follow-ups of the ticket.
      const contents = await resolveHtmlContentSources(
        payload.map((item) => String(
          (item && typeof item === 'object' && !Array.isArray(item) ? (item as Record<string, unknown>).content : null) ?? '',
        )),
        { fieldName: 'content', budget: followupBudget },
      );
      const pageItems = payload
        .map((item, index) => this.normalizeFollowup(item, contents[index]))
        .filter((item): item is GlpiTicketFollowup => !!item);
      let newItemCount = 0;
      for (const item of pageItems) {
        if (seenIds.has(item.id)) {
          continue;
        }
        seenIds.add(item.id);
        results.push(item);
        newItemCount += 1;
      }

      total = parseContentRangeTotal(response.headers.get('content-range'));
      if (payload.length === 0 || newItemCount === 0 || (total == null && payload.length < GLPI_PAGE_SIZE)) {
        break;
      }
      offset += payload.length;
    }

    return results.sort(compareGlpiDatesDesc);
  }

  async getTicketUsers(
    session: GlpiSession,
    ticketId: number,
  ): Promise<GlpiTicketUserAssociation[]> {
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      throw new BadRequestException('GLPI ticket id must be a positive integer.');
    }
    // Raw ids first: with expand_dropdowns=true GLPI replaces users_id by the login
    // string, so the numeric user id is simply not in that response and every row
    // would be dropped. The expanded read is a second, best-effort pass used only to
    // put a human label on each association row (joined on the association id).
    const payload = await this.requestTicketUserRows(session, ticketId, false);
    if (!Array.isArray(payload)) {
      throw new BadRequestException('GLPI ticket users response was malformed.');
    }
    const labelsByAssociationId = await this.readTicketUserLabels(session, ticketId);
    const associations = payload
      .map((item) => this.normalizeTicketUserAssociation(item, labelsByAssociationId))
      .filter((item): item is GlpiTicketUserAssociation => !!item);
    const seen = new Set<string>();
    return associations.filter((association) => {
      const key = `${association.user_id}:${association.role}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
  }

  private async requestTicketUserRows(
    session: GlpiSession,
    ticketId: number,
    expandDropdowns: boolean,
  ): Promise<unknown> {
    const pageUrl = new URL(this.buildUrl(session.baseUrl, `apirest.php/Ticket/${ticketId}/Ticket_User`));
    pageUrl.searchParams.set('expand_dropdowns', expandDropdowns ? 'true' : 'false');
    pageUrl.searchParams.set('get_hateoas', 'false');
    return this.requestJson(
      pageUrl.toString(),
      { headers: this.buildSessionHeaders(session) },
      { notFoundMessage: `GLPI ticket #${ticketId} users were not found.` },
    );
  }

  // Best effort: a missing or unreadable expanded response just means null labels, and
  // the callers already fall back to "GLPI user <id>". Never fails the association read.
  private async readTicketUserLabels(
    session: GlpiSession,
    ticketId: number,
  ): Promise<Map<number, string>> {
    const labels = new Map<number, string>();
    let expanded: unknown;
    try {
      expanded = await this.requestTicketUserRows(session, ticketId, true);
    } catch {
      return labels;
    }
    if (!Array.isArray(expanded)) {
      return labels;
    }
    for (const item of expanded) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        continue;
      }
      const record = item as Record<string, unknown>;
      const associationId = parseNumericGlpiValue(record.id);
      if (!associationId) {
        continue;
      }
      const label = decodeGlpiPlainTextField(stringifyGlpiValue(record.users_id));
      // A GLPI version that did not expand the dropdown gives back the bare id: that is
      // not a label, so leave the row unlabelled rather than showing a number twice.
      if (!label || /^\d+$/.test(label)) {
        continue;
      }
      labels.set(associationId, label);
    }
    return labels;
  }

  async addTicketFollowup(
    session: GlpiSession,
    ticketId: number,
    content: string,
    opts?: { isPrivate?: boolean; allowPublic?: boolean },
  ): Promise<GlpiTicketFollowupWriteResult> {
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      throw new BadRequestException('GLPI ticket id must be a positive integer.');
    }
    const isPrivate = opts?.isPrivate !== false;
    if (!isPrivate && opts?.allowPublic !== true) {
      throw new BadRequestException('Only private/internal GLPI followups are allowed for agentic triage.');
    }
    const body = normalizePlainTicketFollowup(content, {
      maxChars: isPrivate ? GLPI_MAX_INTERNAL_NOTE_CHARS : GLPI_MAX_PUBLIC_REPLY_CHARS,
      label: isPrivate ? 'GLPI internal note' : 'GLPI public reply',
    });

    const payload = await this.requestJson(
      this.buildUrl(session.baseUrl, 'apirest.php/ITILFollowup'),
      {
        method: 'POST',
        headers: this.buildSessionHeaders(session),
        body: JSON.stringify({
          input: {
            itemtype: 'Ticket',
            items_id: ticketId,
            content: body,
            is_private: isPrivate ? 1 : 0,
          },
        }),
      },
    );

    const record = this.expectRecord(payload, 'GLPI followup creation');
    const id = parseNumericGlpiValue(record.id)
      ?? parseNumericGlpiValue((record as Record<string, unknown>).items_id)
      ?? null;
    if (!id) {
      throw new BadRequestException('GLPI followup creation response was malformed.');
    }
    return {
      id,
      ticket_id: ticketId,
      is_private: isPrivate,
      content_html: body,
    };
  }

  async updateTicketFields(
    session: GlpiSession,
    ticketId: number,
    fields: GlpiTicketUpdateFields,
  ): Promise<GlpiTicketUpdateResult> {
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      throw new BadRequestException('GLPI ticket id must be a positive integer.');
    }
    const input: Record<string, number> = {};
    const allowedFields: Array<keyof GlpiTicketUpdateFields> = ['type', 'priority', 'urgency', 'status', 'itilcategories_id'];
    for (const field of allowedFields) {
      const value = fields[field];
      if (value == null) {
        continue;
      }
      if (!Number.isInteger(value) || value <= 0) {
        throw new BadRequestException(`GLPI ticket field ${field} must be a positive integer.`);
      }
      input[field] = value;
    }
    const updatedFields = Object.keys(input);
    if (updatedFields.length === 0) {
      throw new BadRequestException('No supported GLPI ticket fields were provided for update.');
    }

    await this.requestJson(
      this.buildUrl(session.baseUrl, `apirest.php/Ticket/${ticketId}`),
      {
        method: 'PUT',
        headers: this.buildSessionHeaders(session),
        body: JSON.stringify({ input }),
      },
      { notFoundMessage: `GLPI ticket #${ticketId} was not found.` },
    );

    return {
      ticket_id: ticketId,
      updated_fields: updatedFields,
    };
  }

  /**
   * Whether the document an image address names belongs to a ticket: linked to the ticket itself,
   * or to one of its follow-ups, tasks or solutions that the account of the connection can read.
   * The links are read from the document (`Document_Item`), so the cost follows the images cited,
   * whatever the number of follow-ups. GLPI keeps one document per identical file, so a signature
   * logo has a link per message: the newest links are read. `citedByFollowup` is the follow-up of
   * this ticket that shows the image, already read by the caller: its link is enough, private or
   * not. Any other private item gives no access. An address without a document number belongs to
   * no ticket.
   */
  async documentBelongsToTicket(
    session: GlpiSession,
    sourceUrl: string,
    ticketId: number,
    citedByFollowup: number | null = null,
  ): Promise<boolean> {
    let address: URL;
    try {
      address = this.resolveSameOriginUrl(session.baseUrl, sourceUrl);
    } catch {
      return false; // not an address of this GLPI
    }
    const documentId = this.documentIdFromUrl(address);
    if (!documentId) return false;
    const url = new URL(this.buildUrl(session.baseUrl, `apirest.php/Document/${documentId}/Document_Item`));
    url.searchParams.set('range', `0-${GLPI_PAGE_SIZE - 1}`);
    url.searchParams.set('order', 'DESC');
    url.searchParams.set('expand_dropdowns', 'false');
    url.searchParams.set('get_hateoas', 'false');
    const links = await this.requestJson(url.toString(), { headers: this.buildSessionHeaders(session) });
    if (!Array.isArray(links)) {
      throw new BadRequestException('GLPI document links response was malformed.');
    }
    const items = links.map((link) => {
      const record = link && typeof link === 'object' && !Array.isArray(link) ? link as Record<string, unknown> : {};
      return { type: String(record.itemtype ?? ''), id: parsePositiveInteger(record.items_id) };
    });
    if (items.some((item) => item.type === 'Ticket' && item.id === ticketId)) return true;
    if (citedByFollowup && items.some((item) => item.type === 'ITILFollowup' && item.id === citedByFollowup)) return true;
    let failure: unknown = null;
    for (const { type, id } of items) {
      if (!id || !GLPI_TICKET_CHILD_TYPES.has(type)) continue;
      let child: Record<string, unknown>;
      try {
        child = this.expectRecord(await this.requestJson(
          this.buildUrl(session.baseUrl, `apirest.php/${type}/${id}`),
          { headers: this.buildSessionHeaders(session) },
        ), `GLPI ${type}`);
      } catch (error) {
        // The account cannot read this item: it gives no access to the document.
        if (!glpiItemRefusal(error)) failure ??= error;
        continue;
      }
      const parentId = type === 'TicketTask'
        ? parsePositiveInteger(child.tickets_id)
        : child.itemtype === 'Ticket' ? parsePositiveInteger(child.items_id) : null;
      // A solution has no private mark.
      if (parentId === ticketId && (type === 'ITILSolution' || !parseGlpiPrivateFlag(child.is_private))) return true;
    }
    // Without an answer of GLPI, nothing says that the document belongs elsewhere.
    if (failure) throw failure;
    return false;
  }

  async fetchDocument(
    session: GlpiSession,
    sourceUrl: string,
  ): Promise<GlpiDocument> {
    const resolvedUrl = this.resolveSameOriginUrl(session.baseUrl, sourceUrl);
    const requestUrl = this.resolveDocumentDownloadUrl(session.baseUrl, resolvedUrl) ?? resolvedUrl.toString();
    // The body is read inside the request, before its connection is released.
    return this.request(
      requestUrl,
      {
        headers: this.buildBinarySessionHeaders(session),
      },
      (response) => this.readDocumentResponse(response, requestUrl, resolvedUrl),
    );
  }

  private async readDocumentResponse(response: Response, requestUrl: string, resolvedUrl: URL): Promise<GlpiDocument> {
    const contentType = textOrNull(response.headers.get('content-type'));
    if (!response.ok) {
      const raw = await this.readResponseText(response);
      const payload = isLikelyJsonPayload(contentType, raw)
        ? this.safeParseJson(raw, {
            requestUrl,
            responseUrl: response.url || requestUrl,
            contentType,
            status: response.status,
          })
        : null;
      const mappedError = payload ? this.extractGlpiError(payload) : null;
      throw this.createHttpError(response.status, mappedError, `Unable to fetch GLPI image ${resolvedUrl.toString()}.`);
    }

    if (contentType?.toLowerCase().includes('text/html')) {
      throw new BadRequestException(
        `GLPI document download returned HTML instead of a file.`,
      );
    }

    if (isLikelyJsonPayload(contentType, '')) {
      const raw = await this.readResponseText(response);
      const payload = this.safeParseJson(raw, {
        requestUrl,
        responseUrl: response.url || requestUrl,
        contentType,
        status: response.status,
      });
      const mappedError = this.extractGlpiError(payload);
      if (mappedError) {
        throw new BadRequestException(mappedError);
      }
      throw new BadRequestException('GLPI document download returned JSON instead of a file.');
    }

    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (Number.isFinite(declaredLength) && declaredLength > GLPI_MAX_DOCUMENT_BYTES) {
      throw new BadRequestException(GLPI_DOCUMENT_TOO_LARGE);
    }

    const buffer = await this.readResponseBuffer(response, GLPI_MAX_DOCUMENT_BYTES, GLPI_DOCUMENT_TOO_LARGE);
    if (buffer.length === 0) {
      throw new BadRequestException(GLPI_DOCUMENT_EMPTY);
    }

    const mimeType = textOrNull(response.headers.get('content-type'))?.split(';')[0]?.trim().toLowerCase()
      || 'application/octet-stream';

    return {
      buffer,
      mimeType,
      filename: this.resolveFilename(response, resolvedUrl),
    };
  }

  async killSession(session: GlpiSession): Promise<void> {
    try {
      await this.request(
        this.buildUrl(session.baseUrl, 'apirest.php/killSession'),
        {
          headers: this.buildSessionHeaders(session),
        },
        async () => undefined,
      );
    } catch (error: any) {
      this.logger.debug(`Failed to close GLPI session: ${String(error?.message || error || 'unknown error')}`);
    }
  }

  /**
   * Admin "Test". Values typed on the card win over the stored ones, so an address can be checked
   * before it is saved. Never throws for a connection problem: `code` names the cause, which the
   * card translates. The outcome is kept on the settings only when the test used the saved address
   * and tokens, and only if they are still saved when it ends.
   * `source`: as `initSession`, the settings are read before the calls and the outcome kept after.
   */
  async testConnection(
    tenantId: string,
    overrides: GlpiConnectionOverrides | undefined,
    source: EntityManager | TenantRun,
  ): Promise<GlpiTestResult> {
    const run: TenantRun = typeof source === 'function' ? source : (fn) => fn(source);
    const startedAt = Date.now();
    let session: GlpiSession | null = null;
    let result: Omit<GlpiTestResult, 'tested_at' | 'persisted'>;
    const { stored, connection } = await run(async (manager) => ({
      stored: await this.storedSettingsTested(tenantId, manager, overrides),
      connection: await this.connection(tenantId, manager, overrides).catch((error: unknown) => {
        // Settings that cannot be used are the outcome of the test; a failure of the database is not.
        if (error instanceof HttpException) return error;
        throw error;
      }),
    }));

    try {
      if (connection instanceof HttpException) throw connection;
      session = await this.startSession(connection);
      result = {
        ok: true,
        message: 'GLPI connection succeeded.',
        latency_ms: Date.now() - startedAt,
      };
    } catch (error: any) {
      result = {
        ok: false,
        code: glpiTestFailureCode(error),
        message: this.getErrorMessage(error),
        latency_ms: Date.now() - startedAt,
      };
    } finally {
      if (session) {
        await this.killSession(session);
      }
    }

    const testedAt = new Date().toISOString();
    let persisted = false;
    if (stored) {
      try {
        persisted = await run((manager) => this.settingsService.recordGlpiTest(manager, stored, {
          ok: result.ok,
          tested_at: testedAt,
          ...(result.code ? { code: result.code } : {}),
          ...(result.latency_ms != null ? { latency_ms: result.latency_ms } : {}),
        }));
      } catch (error: any) {
        this.logger.warn(`GLPI last test could not be saved: ${String(error?.message || error || 'unknown error')}`);
      }
    }
    return { ...result, tested_at: testedAt, persisted };
  }

  /**
   * The saved settings when the test runs on them: no token typed, and no address typed or the
   * saved one again. Null otherwise: a test of typed values is shown for the session only.
   */
  private async storedSettingsTested(
    tenantId: string,
    manager: EntityManager,
    overrides?: GlpiConnectionOverrides,
  ): Promise<AiSettings | null> {
    if (textOrNull(overrides?.glpi_user_token) || textOrNull(overrides?.glpi_app_token)) return null;
    const settings = await this.settingsService.find(tenantId, { manager });
    if (!settings?.glpi_url) return null;
    const typedUrl = textOrNull(overrides?.glpi_url);
    if (!typedUrl) return settings;
    let typed: string | null;
    let saved: string | null;
    try {
      typed = normalizeBaseUrl(typedUrl);
      saved = normalizeBaseUrl(settings.glpi_url);
    } catch {
      return null;
    }
    return typed === saved ? settings : null;
  }

  /** Where GLPI is and the tokens it takes, from the settings of the tenant. */
  async connection(
    tenantId: string,
    manager: EntityManager,
    overrides?: GlpiConnectionOverrides,
  ): Promise<GlpiConnection> {
    const settings = await this.settingsService.find(tenantId, { manager });
    const baseUrl = normalizeBaseUrl(overrides?.glpi_url ?? settings?.glpi_url ?? null);
    // The stored tokens are only sent to the stored address: another address needs
    // its tokens in the request.
    const storedTokensApply = sameSecretDestination(baseUrl, normalizeBaseUrl(settings?.glpi_url ?? null));

    let userToken = textOrNull(overrides?.glpi_user_token);
    if (!userToken && storedTokensApply && settings?.glpi_user_token_encrypted) {
      try {
        userToken = this.cipher.decrypt(settings.glpi_user_token_encrypted);
      } catch (error: any) {
        throw glpiBadRequest(
          'glpi_token_unreadable',
          `Stored GLPI user token cannot be decrypted: ${String(error?.message || error || 'unknown error')}`,
        );
      }
    }

    let appToken = textOrNull(overrides?.glpi_app_token);
    if (!appToken && storedTokensApply && settings?.glpi_app_token_encrypted) {
      try {
        appToken = this.cipher.decrypt(settings.glpi_app_token_encrypted);
      } catch (error: any) {
        throw glpiBadRequest(
          'glpi_token_unreadable',
          `Stored GLPI app token cannot be decrypted: ${String(error?.message || error || 'unknown error')}`,
        );
      }
    }

    if (!baseUrl) {
      throw glpiBadRequest('glpi_url_missing', 'GLPI URL is required.');
    }
    if (!userToken) {
      throw !storedTokensApply && settings?.glpi_user_token_encrypted
        ? glpiBadRequest('glpi_token_needed_for_address', 'Enter the GLPI user token to connect to an address other than the saved one.')
        : glpiBadRequest('glpi_user_token_missing', 'GLPI user token is required.');
    }

    return { baseUrl, userToken, appToken };
  }

  /** @param resolvedContent the text of the follow-up as `resolveHtmlContentSource` reads it */
  private normalizeFollowup(payload: unknown, resolvedContent: string): GlpiTicketFollowup | null {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return null;
    }

    const record = payload as Record<string, unknown>;
    const id = parseNumericGlpiValue(record.id);
    if (!id) {
      return null;
    }

    const contentHtml = textOrNull(resolvedContent);
    const authorId = parseNumericGlpiValue(record.users_id);
    const editorId = parseNumericGlpiValue(record.users_id_editor);
    const authorLabel = decodeGlpiPlainTextField(textOrNull(record.user_name)
      ?? stringifyGlpiValue(record.users_id)
      ?? stringifyGlpiValue(record.users_id_editor)
      ?? null);

    return {
      id,
      content_html: contentHtml,
      author_id: authorId,
      author_label: authorLabel,
      editor_id: editorId,
      date: normalizeGlpiDate(record.date ?? record.date_creation ?? record.date_mod),
      updated_date: normalizeGlpiDate(record.date_mod ?? record.date ?? record.date_creation),
      is_private: parseGlpiPrivateFlag(record.is_private),
      image_targets: extractImageTargets(contentHtml),
    };
  }

  private normalizeReferenceCatalogItem(payload: unknown): GlpiReferenceItem | null {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return null;
    }
    const record = payload as Record<string, unknown>;
    const id = parsePositiveInteger(record.id ?? record['2']);
    if (!id) {
      return null;
    }
    const name = decodeGlpiPlainTextField(textOrNull(record.name ?? record['1'])
      ?? stringifyGlpiValue(record.name ?? record['1'])
      ?? null);
    const completename = decodeGlpiPlainTextField(textOrNull(record.completename)
      ?? textOrNull(record['completename'])
      ?? stringifyGlpiValue(record.completename ?? record['completename'])
      ?? null)
      ?? name;
    const parentId = parsePositiveInteger(
      record.parent_id
        ?? record.parentId
        ?? record.itilcategories_id
        ?? record.entities_id
        ?? null,
    );
    return {
      id,
      name,
      completename,
      parent_id: parentId,
    };
  }

  private normalizeTicketGroupAssociation(payload: unknown): GlpiTicketGroupAssociation | null {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return null;
    }
    const record = payload as Record<string, unknown>;
    const id = parseNumericGlpiValue(record.id);
    const groupId = parseNumericGlpiValue(record.groups_id);
    if (!id || !groupId) {
      return null;
    }
    const rawLabel = typeof record.groups_id === 'object' ? stringifyGlpiValue(record.groups_id) : null;
    return {
      id,
      group_id: groupId,
      group_label: decodeGlpiPlainTextField(rawLabel),
      role: glpiTicketUserRole(record.type),
    };
  }

  private normalizeTicketUserAssociation(
    payload: unknown,
    labelsByAssociationId?: Map<number, string>,
  ): GlpiTicketUserAssociation | null {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return null;
    }
    const record = payload as Record<string, unknown>;
    const id = parseNumericGlpiValue(record.id);
    const userId = parseNumericGlpiValue(record.users_id);
    if (!id || !userId) {
      return null;
    }
    const inlineLabel = decodeGlpiPlainTextField(stringifyGlpiValue(record.users_id));
    return {
      id,
      user_id: userId,
      user_label: labelsByAssociationId?.get(id)
        ?? (inlineLabel && !/^\d+$/.test(inlineLabel) ? inlineLabel : null),
      role: glpiTicketUserRole(record.type),
    };
  }

  private buildInitHeaders(
    userToken: string,
    appToken: string | null,
  ): Record<string, string> {
    return {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `user_token ${userToken}`,
      ...(appToken ? { 'App-Token': appToken } : {}),
    };
  }

  private buildSessionHeaders(
    session: GlpiSession,
  ): Record<string, string> {
    return {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'Session-Token': session.sessionToken,
      ...(session.appToken ? { 'App-Token': session.appToken } : {}),
    };
  }

  private buildBinarySessionHeaders(
    session: GlpiSession,
  ): Record<string, string> {
    return {
      Accept: 'application/octet-stream',
      'Session-Token': session.sessionToken,
      ...(session.appToken ? { 'App-Token': session.appToken } : {}),
    };
  }

  private buildUrl(baseUrl: string, pathOrUrl: string): string {
    return new URL(pathOrUrl, baseUrl).toString();
  }

  private resolveSameOriginUrl(baseUrl: string, candidate: string): URL {
    const normalized = textOrNull(candidate);
    if (!normalized) {
      throw new BadRequestException('GLPI image URL is missing.');
    }

    const resolved = new URL(normalized, baseUrl);
    const base = new URL(baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      throw new BadRequestException('GLPI image URL must use http:// or https://.');
    }
    if (resolved.origin !== base.origin) {
      throw new BadRequestException('GLPI image URL must stay on the configured GLPI origin.');
    }
    if (resolved.username || resolved.password) {
      throw new BadRequestException('GLPI image URL must not include embedded credentials.');
    }

    return resolved;
  }

  private documentIdFromUrl(sourceUrl: URL): number | null {
    const pathname = sourceUrl.pathname.toLowerCase();
    let documentId: number | null = null;

    if (pathname.endsWith('/front/document.send.php') || pathname.endsWith('/document.send.php')) {
      documentId = parseNumericGlpiValue(sourceUrl.searchParams.get('docid'));
    } else {
      const apiMatch = sourceUrl.pathname.match(/\/apirest\.php\/Document\/(\d+)(?:\/)?$/i);
      if (apiMatch?.[1]) {
        documentId = Number.parseInt(apiMatch[1], 10);
      }
    }

    return documentId && Number.isFinite(documentId) && documentId > 0 ? documentId : null;
  }

  private resolveDocumentDownloadUrl(baseUrl: string, sourceUrl: URL): string | null {
    const documentId = this.documentIdFromUrl(sourceUrl);
    if (!documentId) {
      return null;
    }

    const downloadUrl = new URL(this.buildUrl(baseUrl, `apirest.php/Document/${documentId}`));
    downloadUrl.searchParams.set('alt', 'media');
    return downloadUrl.toString();
  }

  private expectRecord(payload: unknown, label: string): Record<string, unknown> {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new BadRequestException(`${label} response was malformed.`);
    }
    return payload as Record<string, unknown>;
  }

  private async requestJson(
    url: string,
    init: RequestInit,
    opts?: { notFoundMessage?: string },
  ): Promise<unknown> {
    const { response, raw } = await this.requestText(url, init);
    const payload = this.safeParseJson(raw, {
      requestUrl: url,
      responseUrl: response.url || url,
      contentType: response.headers.get('content-type'),
      status: response.status,
    });

    const mappedError = this.extractGlpiError(payload);
    const code = glpiApiErrorCode(this.extractGlpiErrorKey(payload), response.ok ? undefined : response.status);
    if (!response.ok) {
      const error = this.createHttpError(response.status, mappedError, opts?.notFoundMessage);
      throw code && !(error instanceof NotFoundException) ? glpiBadRequest(code, error.message) : error;
    }
    if (mappedError) {
      throw code ? glpiBadRequest(code, mappedError) : new BadRequestException(mappedError);
    }

    return payload;
  }

  private async requestText(url: string, init: RequestInit): Promise<{ response: Response; raw: string }> {
    return this.request(url, init, async (response) => ({ response, raw: await this.readResponseText(response) }));
  }

  // The text of a JSON answer, read up to GLPI_MAX_JSON_BYTES. Decoded as
  // `response.text()` does (UTF-8, byte order mark dropped).
  private async readResponseText(response: Response): Promise<string> {
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (Number.isFinite(declaredLength) && declaredLength > GLPI_MAX_JSON_BYTES) {
      await response.body?.cancel().catch(() => undefined);
      throw new BadRequestException(GLPI_JSON_TOO_LARGE);
    }
    const buffer = await this.readResponseBuffer(response, GLPI_MAX_JSON_BYTES, GLPI_JSON_TOO_LARGE);
    return new TextDecoder().decode(buffer);
  }

  // `read` gets the response and reads its body: the connection is released
  // once it has finished, or failed.
  private async request<T>(url: string, init: RequestInit, read: (response: Response) => Promise<T>): Promise<T> {
    // SSRF guard: block internal targets in multi-tenant cloud (no-op on-prem where
    // a private GLPI base URL is legitimate), then connect to the validated
    // addresses only. A redirect is followed on-prem only when it stays on the same
    // origin, so the tokens never leave for another address (outbound-redirects.ts).
    const target = await openValidatedFetch(url);
    try {
      let response: Response;
      try {
        response = await sameOriginRedirectFetch(target.fetch)(url, {
          ...init,
          signal: AbortSignal.timeout(GLPI_TIMEOUT_MS),
        });
      } catch (error: any) {
        const name = String(error?.name || '');
        throw glpiBadRequest(
          name === 'TimeoutError' ? 'glpi_timeout' : 'glpi_unreachable',
          `GLPI request failed: ${String(error?.message || error || 'request failed')}`,
        );
      }
      if (isRedirectStatus(response.status)) {
        await response.body?.cancel().catch(() => undefined);
        throw glpiBadRequest(
          'glpi_redirect',
          `GLPI answered with a redirect (HTTP ${response.status}), which is not followed.`
          + ' Enter the address GLPI is actually served on.',
        );
      }
      return await read(response);
    } finally {
      await target.close();
    }
  }

  private safeParseJson(
    raw: string,
    meta?: {
      requestUrl?: string | null;
      responseUrl?: string | null;
      contentType?: string | null;
      status?: number | null;
    },
  ): unknown {
    const text = String(raw || '').trim();
    if (!text) {
      return {};
    }
    try {
      return JSON.parse(text);
    } catch {
      const contentType = textOrNull(meta?.contentType);
      const redirected = meta?.responseUrl && meta.requestUrl && meta.responseUrl !== meta.requestUrl
        ? ` Redirected to ${meta.responseUrl}.`
        : '';
      const status = meta?.status ? ` HTTP ${meta.status}.` : '';

      this.logger.warn(
        `GLPI returned non-JSON content for ${meta?.requestUrl || 'unknown request'}`
        + `${meta?.responseUrl && meta?.responseUrl !== meta?.requestUrl ? ` -> ${meta.responseUrl}` : ''}`
        + `${contentType ? ` [${contentType}]` : ''}`,
      );

      if (contentType?.toLowerCase().includes('text/html') || text.startsWith('<!DOCTYPE html') || text.startsWith('<html')) {
        throw glpiBadRequest(
          'glpi_invalid_response',
          `GLPI returned HTML instead of JSON.${status}`
          + ` Check that the GLPI URL is the base GLPI URL and that the REST API is enabled.`
          + redirected,
        );
      }

      throw glpiBadRequest(
        'glpi_invalid_response',
        `GLPI returned a non-JSON response.${status}`
        + `${contentType ? ` Content-Type: ${contentType}.` : ''}`
        + redirected,
      );
    }
  }

  /** The raw `ERROR_…` code of a GLPI refusal, as `extractGlpiError` reads it. */
  private extractGlpiErrorKey(payload: unknown): string | null {
    if (Array.isArray(payload) && payload.length > 0) {
      const code = textOrNull(payload[0]);
      return code?.startsWith('ERROR_') ? code : null;
    }
    if (payload && typeof payload === 'object') {
      const record = payload as Record<string, unknown>;
      const code = textOrNull(record.code ?? record.error ?? null);
      return code?.startsWith('ERROR_') ? code : null;
    }
    return null;
  }

  private extractGlpiError(payload: unknown): string | null {
    if (Array.isArray(payload) && payload.length > 0) {
      const code = textOrNull(payload[0]);
      const detail = textOrNull(payload[1]);
      if (code?.startsWith('ERROR_')) {
        return this.mapGlpiError(code, detail);
      }
    }
    if (payload && typeof payload === 'object') {
      const record = payload as Record<string, unknown>;
      const code = textOrNull(record.code ?? record.error ?? null);
      const detail = textOrNull(record.message ?? record.error_message ?? null);
      if (code?.startsWith('ERROR_')) {
        return this.mapGlpiError(code, detail);
      }
      if (record.success === false && detail) {
        return detail;
      }
    }
    return null;
  }

  private mapGlpiError(code: string, detail: string | null): string {
    const suffix = detail ? ` ${detail}` : '';
    switch (code) {
      case 'ERROR_SESSION_TOKEN_INVALID':
        return `GLPI session token is invalid.${suffix}`.trim();
      case 'ERROR_GLPI_LOGIN_USER_TOKEN':
        return `GLPI user token is invalid.${suffix}`.trim();
      case 'ERROR_APP_TOKEN_PARAMETERS_MISSING':
      case 'ERROR_WRONG_APP_TOKEN_PARAMETER':
        return `GLPI app token is invalid.${suffix}`.trim();
      case 'ERROR_NOT_FOUND':
        return `GLPI resource was not found.${suffix}`.trim();
      default:
        return `GLPI request failed (${code}).${suffix}`.trim();
    }
  }

  private createHttpError(
    status: number,
    message: string | null,
    notFoundMessage?: string,
  ): Error {
    if (status === 404 && notFoundMessage) {
      return new NotFoundException(notFoundMessage);
    }
    return new BadRequestException(message || `GLPI request failed with HTTP ${status}.`);
  }

  private resolveFilename(response: Response, url: URL): string {
    const contentDisposition = response.headers.get('content-disposition') || '';
    const utf8Match = contentDisposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
    if (utf8Match?.[1]) {
      return decodeFilenameComponent(utf8Match[1]);
    }

    const quotedMatch = contentDisposition.match(/filename\s*=\s*"([^"]+)"/i);
    if (quotedMatch?.[1]) {
      return quotedMatch[1];
    }

    const bareMatch = contentDisposition.match(/filename\s*=\s*([^;]+)/i);
    if (bareMatch?.[1]) {
      return bareMatch[1].trim();
    }

    const fallback = decodeFilenameComponent(url.pathname.split('/').pop() || '').trim();
    return fallback || 'glpi-image';
  }

  private async readResponseBuffer(response: Response, maxBytes: number, tooLargeMessage: string): Promise<Buffer> {
    if (!response.body) {
      return Buffer.alloc(0);
    }

    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        total += value.byteLength;
        if (total > maxBytes) {
          try {
            await reader.cancel();
          } catch {
            // Ignore cancellation failures when enforcing the size limit.
          }
          throw new BadRequestException(tooLargeMessage);
        }

        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }

    return Buffer.concat(chunks, total);
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof Error && error.message.trim()) {
      return error.message;
    }
    return 'GLPI connection failed.';
  }
}
