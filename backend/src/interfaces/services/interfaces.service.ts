import type { DuplicateOptions } from './interfaces-crud.service';
import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { InterfaceDetailOptions, ServiceOpts } from './interfaces-base.service';
import { AuditSourceOptions } from '../../audit/audit.service';
import {
  InterfacesListService, type HistoricalApplicationInterfaces, type HistoricalInterfaceMap, type HistoricalListOptions,
  type InterfaceListOptions, type TargetListOptions,
} from './interfaces-list.service';
import type { readApplicationInterfaces } from '../interface-application-read';
import type { InterfaceMap } from '../interface-map-read';
import { InterfacesCrudService } from './interfaces-crud.service';
import {
  InterfaceBindingsManagementService, type InterfaceConnectionLinksHistorical, type InterfaceConnectionLinksTarget,
} from './interface-bindings.service';
import { InterfaceSyncService } from './interface-sync.service';
import { InterfaceLink } from '../interface-link.entity';
import type { InterfaceParents } from '../../applications/application-company-removal';

export type { ServiceOpts } from './interfaces-base.service';

/**
 * Main facade service for interfaces that delegates to specialized sub-services.
 * This maintains backward compatibility with the existing controller API.
 */
@Injectable()
export class InterfacesService {
  constructor(
    private readonly listService: InterfacesListService,
    private readonly crudService: InterfacesCrudService,
    private readonly bindingsService: InterfaceBindingsManagementService,
    private readonly syncService: InterfaceSyncService,
  ) {}

  // =========================================================================
  // List Operations (delegated to InterfacesListService)
  // =========================================================================

  list(query: any, opts?: InterfaceListOptions) {
    return this.listService.list(query, opts);
  }

  listIds(query: any, opts?: InterfaceListOptions) {
    return this.listService.listIds(query, opts);
  }

  halfInterfaces(query: any, opts: TargetListOptions & { limit: number; offset: number }) {
    return this.listService.halfInterfaces(query, opts);
  }

  businessProcessFilterValues(opts?: ServiceOpts) {
    return this.listService.businessProcessFilterValues(opts);
  }

  listByApplication(applicationId: string, tenantId: string, opts: TargetListOptions): ReturnType<typeof readApplicationInterfaces>;
  listByApplication(applicationId: string, tenantId: string, opts?: HistoricalListOptions): HistoricalApplicationInterfaces;
  listByApplication(applicationId: string, tenantId: string, opts?: InterfaceListOptions): ReturnType<InterfacesListService['listByApplication']>;
  listByApplication(applicationId: string, tenantId: string, opts?: InterfaceListOptions) {
    return this.listService.listByApplication(applicationId, tenantId, opts);
  }

  getMap(query: any, tenantId: string, opts: TargetListOptions): Promise<InterfaceMap>;
  getMap(query: any, tenantId: string, opts?: HistoricalListOptions): HistoricalInterfaceMap;
  getMap(query: any, tenantId: string, opts?: InterfaceListOptions): ReturnType<InterfacesListService['getMap']>;
  getMap(query: any, tenantId: string, opts?: InterfaceListOptions) {
    return this.listService.getMap(query, tenantId, opts);
  }

  // =========================================================================
  // CRUD Operations (delegated to InterfacesCrudService)
  // =========================================================================

  get(id: string, query: any, opts?: InterfaceDetailOptions) {
    return this.crudService.get(id, query, opts);
  }

  create(body: any, tenantId: string, userId: string | null, opts?: ServiceOpts & { audit?: AuditSourceOptions }) {
    return this.crudService.create(body, tenantId, userId, opts);
  }

  update(id: string, body: any, tenantId: string, userId: string | null, opts?: ServiceOpts & { audit?: AuditSourceOptions }) {
    return this.crudService.update(id, body, tenantId, userId, opts);
  }

  delete(id: string, userId: string | null, opts?: InterfaceDetailOptions & { creatorCancellation?: boolean; deleteRelatedBindings?: boolean; audit?: AuditSourceOptions }) {
    return this.crudService.delete(id, userId, opts);
  }

  deleteForCompanyRemoval(mg: EntityManager, ids: string[], userId: string | null, audit: AuditSourceOptions, parents: InterfaceParents) {
    return this.crudService.deleteForCompanyRemoval(mg, ids, userId, audit, parents);
  }

  deleteCheck(ids: string[], opts?: ServiceOpts) {
    return this.crudService.deleteCheck(ids, opts);
  }

  bulkDelete(ids: string[], userId: string | null, opts?: InterfaceDetailOptions & { deleteRelatedBindings?: boolean }) {
    return this.crudService.bulkDelete(ids, userId, opts);
  }

  previewCopy(id: string, opts: DuplicateOptions) {
    return this.crudService.previewCopy(id, opts);
  }

  duplicate(id: string, tenantId: string, userId: string | null, opts?: DuplicateOptions) {
    return this.crudService.duplicate(id, tenantId, userId, opts);
  }

  previewDuplicate(id: string, body: { company_id?: unknown; interface_instance_ids?: unknown }, opts?: InterfaceDetailOptions) {
    return this.crudService.previewDuplicate(id, body, opts);
  }

  shareInterface(id: string, body: any, tenantId: string, userId: string, opts?: ServiceOpts) {
    return this.crudService.shareInterface(id, body, tenantId, userId, opts);
  }

  // =========================================================================
  // Binding & Leg Operations (delegated to InterfaceBindingsManagementService)
  // =========================================================================

  listLegs(interfaceId: string, opts?: InterfaceDetailOptions) {
    return this.bindingsService.listLegs(interfaceId, opts);
  }

  updateLegs(
    interfaceId: string,
    body: any,
    tenantId: string,
    userId: string | null,
    opts?: ServiceOpts & { audit?: AuditSourceOptions },
  ) {
    return this.bindingsService.updateLegs(interfaceId, body, tenantId, userId, opts);
  }

  listConnectionLinksForInterface(interfaceId: string, tenantId: string, query: any, opts: TargetListOptions): InterfaceConnectionLinksTarget;
  listConnectionLinksForInterface(interfaceId: string, tenantId: string, query: any, opts?: HistoricalListOptions): InterfaceConnectionLinksHistorical;
  listConnectionLinksForInterface(interfaceId: string, tenantId: string, query: any, opts?: InterfaceListOptions):
    ReturnType<InterfaceBindingsManagementService['listConnectionLinksForInterface']>;
  listConnectionLinksForInterface(interfaceId: string, tenantId: string, query: any, opts?: InterfaceListOptions) {
    return this.bindingsService.listConnectionLinksForInterface(interfaceId, tenantId, query, opts);
  }

  // =========================================================================
  // Owner Operations (delegated to InterfaceBindingsManagementService)
  // =========================================================================

  listOwners(interfaceId: string, opts?: ServiceOpts) {
    return this.bindingsService.listOwners(interfaceId, opts);
  }

  bulkReplaceOwners(
    interfaceId: string,
    owners: Array<{ user_id: string; owner_type: 'business' | 'it' }>,
    userId?: string | null,
    opts?: ServiceOpts,
  ) {
    return this.bindingsService.bulkReplaceOwners(interfaceId, owners, userId, opts);
  }

  // =========================================================================
  // Company Operations (delegated to InterfaceBindingsManagementService)
  // =========================================================================

  listCompanies(interfaceId: string, opts?: ServiceOpts) {
    return this.bindingsService.listCompanies(interfaceId, opts);
  }

  bulkReplaceCompanies(interfaceId: string, companyIds: string[], userId?: string | null, opts?: ServiceOpts & { audit?: AuditSourceOptions; removalFingerprint?: string | null }) {
    return this.bindingsService.bulkReplaceCompanies(interfaceId, companyIds, userId, opts);
  }

  previewCompanies(interfaceId: string, companyIds: unknown, userId: string | null, opts?: ServiceOpts) {
    return this.bindingsService.previewCompanies(interfaceId, companyIds, userId, opts);
  }

  flowFilterValues(field: 'integration_pattern' | 'data_format', opts?: ServiceOpts) {
    return this.listService.flowFilterValues(field, opts);
  }

  middlewareFilterValues(opts?: ServiceOpts) {
    return this.listService.middlewareFilterValues(opts);
  }

  companyFilterValues(opts?: ServiceOpts) {
    return this.listService.companyFilterValues(opts);
  }

  // =========================================================================
  // Dependency Operations (delegated to InterfaceBindingsManagementService)
  // =========================================================================

  listDependencies(interfaceId: string, opts?: ServiceOpts) {
    return this.bindingsService.listDependencies(interfaceId, opts);
  }

  bulkReplaceDependencies(
    interfaceId: string,
    upstreamIds: string[],
    downstreamIds: string[],
    userId?: string | null,
    opts?: ServiceOpts,
  ) {
    return this.bindingsService.bulkReplaceDependencies(interfaceId, upstreamIds, downstreamIds, userId, opts);
  }

  relations(ref: string, opts?: ServiceOpts) {
    return this.bindingsService.relations(ref, opts);
  }

  setRelation(kind: string, ref: string, targetId: string, add: boolean, userId: string | null, opts?: ServiceOpts) {
    return this.bindingsService.setRelation(kind, ref, targetId, add, userId, opts);
  }

  // =========================================================================
  // Key Identifier Operations (delegated to InterfaceBindingsManagementService)
  // =========================================================================

  listKeyIdentifiers(interfaceId: string, opts?: ServiceOpts) {
    return this.bindingsService.listKeyIdentifiers(interfaceId, opts);
  }

  bulkReplaceKeyIdentifiers(
    interfaceId: string,
    items: Array<{ source_identifier: string; destination_identifier: string; identifier_notes?: string | null }>,
    userId?: string | null,
    opts?: ServiceOpts,
  ) {
    return this.bindingsService.bulkReplaceKeyIdentifiers(interfaceId, items, userId, opts);
  }

  // =========================================================================
  // Data Residency Operations (delegated to InterfaceBindingsManagementService)
  // =========================================================================

  listDataResidency(interfaceId: string, opts?: ServiceOpts) {
    return this.bindingsService.listDataResidency(interfaceId, opts);
  }

  bulkReplaceDataResidency(interfaceId: string, countryCodes: string[], userId?: string | null, opts?: ServiceOpts) {
    return this.bindingsService.bulkReplaceDataResidency(interfaceId, countryCodes, userId, opts);
  }

  // =========================================================================
  // Link Operations (delegated to InterfaceBindingsManagementService)
  // =========================================================================

  listLinks(interfaceId: string, opts?: ServiceOpts) {
    return this.bindingsService.listLinks(interfaceId, opts);
  }

  bulkReplaceLinks(
    interfaceId: string,
    links: Array<{ kind?: string; description?: string | null; url: string }>,
    userId?: string | null,
    opts?: ServiceOpts,
  ) {
    return this.bindingsService.bulkReplaceLinks(interfaceId, links, userId, opts);
  }

  createLink(
    interfaceId: string,
    body: Partial<InterfaceLink>,
    userId: string | null,
    opts?: ServiceOpts,
  ) {
    return this.bindingsService.createLink(interfaceId, body, userId, opts);
  }

  updateLink(
    interfaceId: string,
    linkId: string,
    body: Partial<InterfaceLink>,
    userId: string | null,
    opts?: ServiceOpts,
  ) {
    return this.bindingsService.updateLink(interfaceId, linkId, body, userId, opts);
  }

  deleteLink(
    interfaceId: string,
    linkId: string,
    userId: string | null,
    opts?: ServiceOpts,
  ) {
    return this.bindingsService.deleteLink(interfaceId, linkId, userId, opts);
  }

  // =========================================================================
  // Attachment Operations (delegated to InterfaceSyncService)
  // =========================================================================

  listAttachments(interfaceId: string, opts?: ServiceOpts) {
    return this.syncService.listAttachments(interfaceId, opts);
  }

  uploadAttachment(
    interfaceId: string,
    file: Express.Multer.File,
    body: any,
    userId: string | null,
    opts?: ServiceOpts,
  ) {
    return this.syncService.uploadAttachment(interfaceId, file, body, userId, opts);
  }

  downloadAttachment(attachmentId: string, opts?: ServiceOpts) {
    return this.syncService.downloadAttachment(attachmentId, opts);
  }

  deleteAttachment(attachmentId: string, userId: string | null, opts?: ServiceOpts) {
    return this.syncService.deleteAttachment(attachmentId, userId, opts);
  }
}
