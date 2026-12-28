import { TechnologyCpeEvents } from '../technologies/technology-cpe-events';
import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Raw, Repository } from 'typeorm';
import { Application } from './application.entity';
import { ApplicationAttachment } from './application-attachment.entity';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../common/storage/storage.service';
import { unreferencedPaths } from '../common/storage-path-refs';
import { BaseDeleteService } from '../common/base-delete.service';
import { BulkDeleteResult, DeleteOptions } from '../common/delete.types';
import { checkIds, RecordInUseException, refusalDetails, refusalsFrom, type DeleteRefusal, type UsageCount } from '../common/record-in-use';
import { withSavepoint } from '../common/savepoint.util';
import { IntegratedDocumentsService } from '../knowledge/integrated-documents.service';
import { assertNoHiddenLinks, hiddenLinksRefusals } from '../data-access/hidden-links';
import { APPLICATION_INTERFACE_USES } from './application-interface-uses';
import { deployedServers, dropUnusedSoftware, leaveServers, trackedSoftware } from './application-software';

@Injectable()
export class ApplicationsDeleteService extends BaseDeleteService<Application> {
  protected override readonly logger = new Logger(ApplicationsDeleteService.name);

  constructor(
    @InjectRepository(Application) repository: Repository<Application>,
    audit: AuditService,
    storage: StorageService,
    private readonly integratedDocuments: IntegratedDocumentsService,
    @Optional() private readonly cpeEvents?: TechnologyCpeEvents,
  ) {
    super(repository, storage, audit, {
      entityName: 'Application',
      auditTable: 'applications',
      storagePrefix: 'applications',
      cascadeRelations: [
        {
          repository: ApplicationAttachment,
          foreignKey: 'application_id',
          deleteStrategy: 'cascade',
          storagePathColumn: 'storage_path',
        },
      ],
    });
  }

  /** Count each interface once, even when several of its steps run on this application. */
  private refusalOf(app: { name: string; interfaces: number }): RecordInUseException | null {
    if (app.interfaces === 0) return null;
    return new RecordInUseException('APPLICATION_HAS_INTERFACES', 'application', app.name, [{ type: 'interfaces', total: app.interfaces }]);
  }

  /**
   * The asked applications of the tenant, with their interface, deployment and managed document
   * counts. The description (the overview slot, created when the page first opens) is no document of
   * its own: `description` is 1 when it holds text, in its document or, before that, in the column.
   */
  private async readCounts(ids: string[], manager: EntityManager): Promise<Array<{ id: string; name: string; interfaces: number; deployments: number; documents: number; description: number }>> {
    return manager.query(
      `SELECT a.id, a.name,
              (SELECT count(*)::int FROM (${APPLICATION_INTERFACE_USES}) used) AS interfaces,
              (SELECT count(*)::int FROM app_instances d WHERE d.tenant_id = a.tenant_id AND d.application_id = a.id) AS deployments,
              (SELECT count(*)::int FROM integrated_document_bindings b
                WHERE b.tenant_id = a.tenant_id AND b.source_entity_type = 'applications' AND b.source_entity_id = a.id
                  AND b.slot_key <> 'overview') AS documents,
              CASE WHEN EXISTS (
                     SELECT 1 FROM integrated_document_bindings b
                       JOIN documents d ON d.id = b.document_id AND d.tenant_id = b.tenant_id
                      WHERE b.tenant_id = a.tenant_id AND b.source_entity_type = 'applications' AND b.source_entity_id = a.id
                        AND b.slot_key = 'overview' AND coalesce(d.content_markdown, '') ~ '\\S')
                     OR (NOT EXISTS (
                           SELECT 1 FROM integrated_document_bindings b
                            WHERE b.tenant_id = a.tenant_id AND b.source_entity_type = 'applications' AND b.source_entity_id = a.id
                              AND b.slot_key = 'overview')
                         AND coalesce(a.description, '') ~ '\\S')
                   THEN 1 ELSE 0 END AS description
         FROM applications a
        WHERE a.tenant_id = app_current_tenant() AND a.id = ANY($1::uuid[])`,
      [ids],
    );
  }

  /**
   * The check before a delete (`POST /applications/delete-check`): the applications of `ids` with
   * interfaces, which the delete refuses, and what the others take with them (`removes`: their
   * descriptions when written, their deployments and other managed documents counted). A limited
   * person is also refused the applications linked to lines outside their access (spec §5.4), so
   * the refusal shows before the confirmation. Nothing is written.
   */
  async deleteCheck(ids: string[], opts?: { manager?: EntityManager }): Promise<{ refused: DeleteRefusal[]; removes: UsageCount[] }> {
    const manager = opts?.manager ?? this.repository.manager;
    const wanted = checkIds(ids);
    if (wanted.length === 0) return { refused: [], removes: [] };
    const rows = await this.readCounts(wanted, manager);
    const hidden = await hiddenLinksRefusals(manager, 'application', rows.map((row) => row.id));
    const { refused } = await refusalsFrom(wanted, rows, (row) => row.name, async (row) => this.refusalOf(row) ?? hidden.get(row.id) ?? null);
    const refusedIds = new Set(refused.map((refusal) => refusal.id));
    const deleted = rows.filter((row) => !refusedIds.has(row.id));
    const deployments = deleted.reduce((total, row) => total + row.deployments, 0);
    const documents = deleted.reduce((total, row) => total + row.documents, 0);
    const descriptions = deleted.reduce((total, row) => total + row.description, 0);
    const removes: UsageCount[] = [];
    if (descriptions > 0) removes.push({ type: 'descriptions', total: descriptions });
    if (deployments > 0) removes.push({ type: 'app_instances', total: deployments });
    if (documents > 0) removes.push({ type: 'documents', total: documents });
    return { refused, removes };
  }

  /**
   * Override delete to handle attachment cleanup before deletion
   */
  /**
   * `keepManagedDocuments`: its managed documents stay bound, for the caller to release them once
   * the application is gone (the conversion to a technology keeps their text and files).
   */
  override async delete(applicationId: string, opts?: DeleteOptions & { keepManagedDocuments?: boolean }): Promise<void> {
    const manager = opts?.manager ?? this.repository.manager;
    const appRepo = this.getRepo(manager);

    // The application first, as every writer of it and of its documents (`lockApplicationRow`): a
    // write of its description holds it, then writes its document; the delete below removes the
    // documents, then the application. Locked first, the two wait for each other, never deadlock.
    await lockApplications(manager, [applicationId]);
    const app = await appRepo.findOne({ where: { id: applicationId, tenant_id: Raw((column) => `${column} = app_current_tenant()`) } });
    if (!app) {
      throw new NotFoundException('Application not found');
    }
    const [counts] = await this.readCounts([applicationId], manager);
    const refusal = counts ? this.refusalOf(counts) : null;
    if (refusal) throw refusal;
    // Its cascade would drop links to lines the person cannot read (spec §5.4).
    await assertNoHiddenLinks(manager, 'application', applicationId);
    // Its technology declarations go with it: those technologies are matched again after the commit.
    if (this.cpeEvents) await this.cpeEvents.emitForSubjects(manager, (app as any).tenant_id, 'application', [applicationId]);

    // Attachment paths are read before the DB cascade removes their rows; the
    // files go only once the delete has gone through, so a failed delete keeps them.
    const attachments = await manager.getRepository(ApplicationAttachment).find({ where: { tenant_id: app.tenant_id, application_id: applicationId } as any });

    // Its managed documents (overview and the other integrated slots) name it without a foreign
    // key: they go here, as an interface's or a request's do, audited under the actor. The
    // application delete right covers them: the Knowledge library rights are not checked again.
    if (!opts?.keepManagedDocuments) {
      await this.integratedDocuments.deleteForEntity('applications', applicationId, opts?.userId ?? null, {
        manager,
        checkAccess: false,
      });
    }

    const software = await trackedSoftware(manager, app.tenant_id, applicationId);
    const servers = software ? await deployedServers(manager, app.tenant_id, applicationId) : [];
    // Delete the base application row (child rows cascade via FKs)
    await appRepo.delete({ id: applicationId, tenant_id: app.tenant_id });
    if (software) {
      const write = { audit: this.audit, userId: opts?.userId ?? null, cpeEvents: this.cpeEvents };
      await dropUnusedSoftware(manager, app.tenant_id, [software.id], write);
      // Another application is this software too: it stays where that one is deployed.
      await leaveServers(manager, app.tenant_id, servers, write);
    }

    // Audit
    if (!opts?.skipAudit) {
      await this.audit.log(
        {
          table: 'applications',
          recordId: applicationId,
          action: 'delete',
          before: app,
          after: null,
          userId: opts?.userId ?? null,
        },
        { manager }
      );
    }

    // Best effort, once the rows are gone; a file another row still names stays.
    const paths = await unreferencedPaths(manager, (app as any).tenant_id, [...new Set(attachments.map((a) => a.storage_path).filter(Boolean))]);
    for (const storagePath of paths) {
      try {
        await this.storage?.deleteObject(storagePath);
      } catch (err: any) {
        this.logger.warn(`Failed to delete attachment storage object: ${err?.message || 'Unknown error'}`);
      }
    }
  }

  /**
   * Bulk delete multiple applications
   */
  async bulkDelete(ids: string[], userId: string | null, opts?: { manager?: EntityManager }): Promise<BulkDeleteResult> {
    const manager = opts?.manager ?? this.repository.manager;
    const appRepo = this.getRepo(manager);
    const result: BulkDeleteResult = { deleted: [], failed: [] };

    // One transaction for them all: locked together in id order, as an import or a change in bulk
    // locks them, before the first delete.
    await lockApplications(manager, ids || []);
    for (const id of ids || []) {
      try {
        await withSavepoint(manager, () => this.delete(id, { manager, userId }));
        result.deleted.push(id);
      } catch (e: any) {
        let name = 'Unknown';
        try {
          const a = await withSavepoint(manager, () => appRepo.findOne({ where: { id, tenant_id: Raw((column) => `${column} = app_current_tenant()`) } }));
          if (a) name = a.name;
        } catch (err: any) {
          this.logger.warn(`Failed to fetch application name for error reporting: ${err?.message || 'Unknown error'}`);
        }
        result.failed.push({ id, name, reason: e?.message || 'Unknown error', ...refusalDetails(e) });
      }
    }

    return result;
  }
}

/** The applications of the tenant among `ids`, locked `FOR UPDATE` in id order (unknown ids ignored). */
export async function lockApplications(manager: EntityManager, ids: string[]): Promise<void> {
  const wanted = [...new Set(ids.filter((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)))].sort();
  if (wanted.length === 0) return;
  await manager.query(
    `SELECT id FROM applications WHERE tenant_id = app_current_tenant() AND id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
    [wanted],
  );
  // A binding can use an undeclared middleware deployment. Its FK takes the deployment's
  // key, so wait on every deployment before reading the counts that decide the cascade.
  await manager.query(
    `SELECT id FROM app_instances WHERE tenant_id = app_current_tenant() AND application_id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
    [wanted],
  );
}
