import { BadRequestException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { AuditSourceOptions } from '../../audit/audit.service';
import {
  ConnectionsListService, type ConnectionListItem, type ConnectionPage, type HistoricalConnectionMap,
  type HistoricalInterfaceLinks, type HistoricalLinkOptions, type TargetConnectionListItem, type TargetConnectionMap,
  type TargetEffectiveRisk, type TargetInterfaceLinks, type TargetLinkOptions,
} from './connections-list.service';
import { ConnectionsCrudService, type ConnectionDetail } from './connections-crud.service';
import type {
  ConnectionHistoricalOptions as Historical, ConnectionReadOptions as Read, ConnectionTargetOptions as Target,
  EffectiveRisk, WithDerivedCounts,
} from './connections-base.service';
import { ConnectionsLegsService } from './connections-legs.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { ShareItemDto } from '../../notifications/dto/share-item.dto';
import { shareRecipientsOf } from '../../notifications/share-recipients';
import { displayName } from '../../common/display-name';

/**
 * Options for service methods.
 */
export interface ServiceOpts {
  manager?: EntityManager;
}

/**
 * Main facade service for connections that delegates to specialized sub-services.
 */
@Injectable()
export class ConnectionsService {
  constructor(
    private readonly listService: ConnectionsListService,
    private readonly crudService: ConnectionsCrudService,
    private readonly legsService: ConnectionsLegsService,
    private readonly notifications: NotificationsService,
  ) {}

  // List Operations. A usage reader (server-side only) asks for the target projection.
  list(tenantId: string, query: any, opts: Target): Promise<ConnectionPage<TargetConnectionListItem>>;
  list(tenantId: string, query: any, opts?: Historical): Promise<ConnectionPage<ConnectionListItem>>;
  list(tenantId: string, query: any, opts?: Read): ReturnType<ConnectionsListService['list']>;
  list(tenantId: string, query: any, opts?: Read) {
    return this.listService.list(tenantId, query, opts);
  }

  listIds(tenantId: string, query: any, opts?: ServiceOpts) {
    return this.listService.listIds(tenantId, query, opts);
  }

  effectiveRiskByIds(tenantId: string, ids: string[], opts: Target): Promise<Map<string, TargetEffectiveRisk>>;
  effectiveRiskByIds(tenantId: string, ids: string[], opts?: Historical): Promise<Map<string, EffectiveRisk>>;
  effectiveRiskByIds(tenantId: string, ids: string[], opts?: Read) {
    return this.listService.effectiveRiskByIds(tenantId, ids, opts);
  }

  listFilterValues(tenantId: string, query: { fields?: string }, opts?: ServiceOpts) {
    return this.listService.listFilterValues(tenantId, query, opts);
  }

  listByAsset(assetId: string, tenantId: string, opts: Target): Promise<{ items: TargetConnectionListItem[]; total: number }>;
  listByAsset(assetId: string, tenantId: string, opts?: Historical): Promise<{ items: ConnectionListItem[]; total: number }>;
  listByAsset(assetId: string, tenantId: string, opts?: Read) {
    return this.listService.listByAsset(assetId, tenantId, opts);
  }

  listByServer(serverId: string, tenantId: string, opts?: Read) {
    return this.listService.listByServer(serverId, tenantId, opts);
  }

  listInterfaceLinks(connectionId: string, tenantId: string, opts: Target): Promise<TargetInterfaceLinks>;
  listInterfaceLinks(connectionId: string, tenantId: string, opts?: Historical): Promise<HistoricalInterfaceLinks>;
  listInterfaceLinks(connectionId: string, tenantId: string, opts?: Read): ReturnType<ConnectionsListService['listInterfaceLinks']>;
  listInterfaceLinks(connectionId: string, tenantId: string, opts?: Read) {
    return this.listService.listInterfaceLinks(connectionId, tenantId, opts);
  }

  listInterfaceLinkOptions(connectionId: string, tenantId: string, query: any, opts: Target): Promise<TargetLinkOptions>;
  listInterfaceLinkOptions(connectionId: string, tenantId: string, query: any, opts?: Historical): Promise<HistoricalLinkOptions>;
  listInterfaceLinkOptions(connectionId: string, tenantId: string, query: any, opts?: Read): ReturnType<ConnectionsListService['listInterfaceLinkOptions']>;
  listInterfaceLinkOptions(connectionId: string, tenantId: string, query: any, opts?: Read) {
    return this.listService.listInterfaceLinkOptions(connectionId, tenantId, query, opts);
  }

  bulkLinkInterfaceBindings(
    connectionId: string,
    tenantId: string,
    bindingIds: string[],
    userId: string | null,
    opts?: ServiceOpts,
  ) {
    return this.listService.bulkLinkInterfaceBindings(connectionId, tenantId, bindingIds, userId, opts);
  }

  map(tenantId: string, query: any, opts: Target): Promise<TargetConnectionMap>;
  map(tenantId: string, query: any, opts?: Historical): Promise<HistoricalConnectionMap>;
  map(tenantId: string, query: any, opts?: Read): ReturnType<ConnectionsListService['map']>;
  map(tenantId: string, query: any, opts?: Read) {
    return this.listService.map(tenantId, query, opts);
  }

  // CRUD Operations
  get(id: string, tenantId: string, opts: Target & { includeLegs?: boolean }): Promise<WithDerivedCounts<ConnectionDetail>>;
  get(id: string, tenantId: string, opts?: Historical & { includeLegs?: boolean }): Promise<ConnectionDetail>;
  get(id: string, tenantId: string, opts?: Read & { includeLegs?: boolean }): ReturnType<ConnectionsCrudService['get']>;
  get(id: string, tenantId: string, opts?: Read & { includeLegs?: boolean }) {
    return this.crudService.get(id, tenantId, opts);
  }

  create(body: any, tenantId: string, userId: string | null, opts?: ServiceOpts & { audit?: AuditSourceOptions }) {
    return this.crudService.create(body, tenantId, userId, opts);
  }

  update(id: string, body: any, tenantId: string, userId: string | null, opts?: ServiceOpts & Pick<Read, 'historicalReader'> & { audit?: AuditSourceOptions }) {
    return this.crudService.update(id, body, tenantId, userId, opts);
  }

  delete(id: string, userId: string | null, opts?: ServiceOpts & { audit?: AuditSourceOptions }) {
    return this.crudService.delete(id, userId, opts);
  }

  bulkDelete(ids: string[], userId: string | null, opts?: ServiceOpts) {
    return this.crudService.bulkDelete(ids, userId, opts);
  }

  // Per-leg CRUD
  listLegs(connectionId: string, tenantId: string, opts?: ServiceOpts) {
    return this.legsService.listLegs(connectionId, tenantId, opts);
  }

  createLeg(connectionId: string, tenantId: string, body: any, userId: string | null, opts?: ServiceOpts) {
    return this.legsService.createLeg(connectionId, tenantId, body, userId, opts);
  }

  updateLeg(
    connectionId: string,
    legId: string,
    tenantId: string,
    body: any,
    userId: string | null,
    opts?: ServiceOpts,
  ) {
    return this.legsService.updateLeg(connectionId, legId, tenantId, body, userId, opts);
  }

  deleteLeg(
    connectionId: string,
    legId: string,
    tenantId: string,
    userId: string | null,
    opts?: ServiceOpts,
  ) {
    return this.legsService.deleteLeg(connectionId, legId, tenantId, userId, opts);
  }

  reorderLegSwap(
    connectionId: string,
    legId: string,
    swapWithLegId: string,
    tenantId: string,
    userId: string | null,
    opts?: ServiceOpts,
  ) {
    return this.legsService.reorderLegSwap(connectionId, legId, swapWithLegId, tenantId, userId, opts);
  }

  deleteLegsForConnection(connectionId: string, opts?: ServiceOpts) {
    return this.legsService.deleteLegsForConnection(connectionId, opts);
  }

  /**
   * Share a connection by email to a list of users and/or external addresses.
   */
  async shareConnection(
    connectionId: string,
    dto: ShareItemDto,
    tenantId: string,
    userId: string,
    opts?: ServiceOpts,
  ) {
    const tenant = String(tenantId || '').trim();
    if (!tenant) throw new BadRequestException('Tenant context is required');
    const { userIds, rawEmails } = shareRecipientsOf(dto);
    const conn: any = await this.get(connectionId, tenant, opts);
    if (!conn) throw new BadRequestException('Connection not found');
    const mg = opts?.manager ?? (this.crudService as any).connRepo.manager;

    const senderRows = await mg.query('SELECT first_name, last_name, email FROM users WHERE id = $1', [userId]);
    const senderName = displayName(senderRows[0], 'Someone');

    const recipientRows = userIds.length > 0
      ? await mg.query(
          `SELECT u.id AS "userId", u.email, u.first_name AS "firstName", u.last_name AS "lastName", u.locale
           FROM users u
           JOIN roles ro ON ro.id = u.role_id
           WHERE u.id = ANY($1) AND u.status = 'enabled'
             AND (ro.is_system = false OR LOWER(ro.role_name) = 'administrator')`,
          [userIds],
        )
      : [];

    if (recipientRows.length > 0 || rawEmails.length > 0) {
      this.notifications.notifyShare({
        itemType: 'connection',
        itemId: conn.id,
        itemName: conn.name,
        senderName,
        senderEmail: senderRows[0]?.email ?? null,
        message: dto.message,
        recipients: recipientRows,
        rawEmails,
        tenantId: tenant,
        itemRef: conn.connection_reference ?? undefined,
      });
    }

    // The record and the number of people the mail went to: the route's audit row (share-events.interceptor.ts).
    return { ok: true, record_id: conn.id, mailed_to: recipientRows.length + rawEmails.length };
  }
}
