import type { CsvLanguage } from '../common/csv-sheet';
import type { AuditSourceOptions } from '../audit/audit.service';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
import { PortfolioRequest } from './portfolio-request.entity';
import {
  CsvEntityConfig,
  CsvExportService,
  CsvImportService,
  CsvCallerAccess,
  CsvImportParams,
  CsvExportResult,
  CsvImportResult,
  CsvFieldInfo,
} from '../common/csv';
import type { ExportFileFormat } from '../common/xlsx';
import { portfolioRequestCsvConfig } from './portfolio-request-csv.config';
import { inIdOrder } from '../common/pagination';
import { IntegratedDocumentsService } from '../knowledge/integrated-documents.service';
import { loadLegacyColumnTexts, repairBeforeSlotWrite } from './portfolio-csv-document-slots';

/**
 * Service for importing and exporting Portfolio Requests via CSV
 */
@Injectable()
export class PortfolioRequestsCsvService {
  constructor(
    @InjectRepository(PortfolioRequest) private readonly requests: Repository<PortfolioRequest>,
    private readonly exportSvc: CsvExportService,
    private readonly importSvc: CsvImportService,
    private readonly integratedDocs: IntegratedDocumentsService,
  ) {}

  private buildCsvConfig(): CsvEntityConfig {
    const baseConfig = portfolioRequestCsvConfig;

    // The purpose and the risks are documents, written after the record (`afterCommit`). They stay on
    // the record as the properties the file gives (no columns: the save leaves them out), so the
    // record's history row holds the stored texts and the file's, and tells a change only when they
    // differ (Q1 of 26.11.9).
    return {
      ...baseConfig,
      afterCommit: async (entities: any[], context, written) => {
        const rowOf = new Map((written ?? []).map(({ row, entity }) => [entity, row]));
        for (const entity of entities) {
          const source = {
            id: entity.id,
            tenant_id: entity.tenant_id || context.tenantId,
            item_number: entity.item_number ?? null,
            name: entity.name || '',
          };

          // A request with no purpose or risks document yet gets it as its screen makes it, first.
          const row = rowOf.get(entity);
          const purpose = entity.purpose ?? null;
          const risks = entity.risks ?? null;
          const repairFirst = async (property: 'purpose' | 'risks', slot: 'purpose' | 'risks_mitigations') => {
            if (!Object.prototype.hasOwnProperty.call(entity, property)) return false;
            if (!row || row.isInsert) return true;
            return repairBeforeSlotWrite(
              this.integratedDocs, 'requests', String(entity.id), slot, entity[property], row.existingEntity?.[property], context,
            );
          };
          const writePurpose = await repairFirst('purpose', 'purpose');
          const writeRisks = await repairFirst('risks', 'risks_mitigations');

          await this.integratedDocs.provisionForRequest(
            source,
            {
              purpose,
              risks_mitigations: risks,
            },
            context.userId ?? null,
            { manager: context.manager, audit: context.audit },
          );

          if (writePurpose) {
            await this.integratedDocs.writeSourceSlotContent(
              'requests',
              source,
              'purpose',
              purpose,
              context.userId ?? null,
              { manager: context.manager, logSourceActivity: false, audit: context.audit },
            );
          }

          if (writeRisks) {
            await this.integratedDocs.writeSourceSlotContent(
              'requests',
              source,
              'risks_mitigations',
              risks,
              context.userId ?? null,
              { manager: context.manager, logSourceActivity: false, audit: context.audit },
            );
          }

          await this.integratedDocs.syncTitles(
            'requests',
            source,
            context.userId ?? null,
            { manager: context.manager, audit: context.audit },
          );
        }

        await baseConfig.afterCommit?.(entities, context);
      },
    };
  }

  private async hydrateManagedBodies(
    requests: PortfolioRequest[],
    manager: EntityManager,
    tenantId: string,
  ): Promise<void> {
    const requestIds = requests.map((request) => request.id).filter(Boolean);
    if (requestIds.length === 0) {
      return;
    }

    const rows = await manager.query<Array<{
      source_entity_id: string;
      slot_key: 'purpose' | 'risks_mitigations';
      content_markdown: string | null;
    }>>(
      `SELECT b.source_entity_id::text AS source_entity_id,
              b.slot_key,
              d.content_markdown
       FROM integrated_document_bindings b
       JOIN documents d ON d.id = b.document_id AND d.tenant_id = b.tenant_id
       WHERE b.tenant_id = $1
         AND b.source_entity_type = 'requests'
         AND b.source_entity_id = ANY($2::uuid[])
         AND b.slot_key IN ('purpose', 'risks_mitigations')`,
      [tenantId, requestIds],
    );

    const contentByRequestId = new Map<string, { purpose?: string | null; risks?: string | null }>();
    for (const row of rows) {
      const bucket = contentByRequestId.get(row.source_entity_id) || {};
      if (row.slot_key === 'purpose') {
        bucket.purpose = row.content_markdown ?? '';
      } else if (row.slot_key === 'risks_mitigations') {
        bucket.risks = row.content_markdown ?? '';
      }
      contentByRequestId.set(row.source_entity_id, bucket);
    }

    // A request with no document for one of its two texts keeps that text in the table's column the
    // documents replaced: the export gives it as the request's screen shows it, not an empty cell.
    const withoutDocument = new Map<string, string[]>();
    for (const request of requests) {
      const managed = contentByRequestId.get(request.id);
      const columns: string[] = [];
      if (managed?.purpose === undefined) columns.push('purpose');
      if (managed?.risks === undefined) columns.push('risks');
      if (columns.length > 0) withoutDocument.set(request.id, columns);
    }
    const legacy = await loadLegacyColumnTexts(manager, tenantId, 'portfolio_requests', withoutDocument);

    for (const request of requests) {
      const managed = contentByRequestId.get(request.id);
      const recovered = legacy.get(request.id);
      request.purpose = managed?.purpose ?? recovered?.purpose ?? '';
      request.risks = managed?.risks ?? recovered?.risks ?? '';
    }
  }

  /**
   * Export portfolio requests to CSV format.
   */
  async export<F extends ExportFileFormat = 'csv'>(opts: {
    manager: EntityManager;
    tenantId: string;
    /** The screen language: separator, days, decimal mark and yes or no (`csv-sheet`). */
    language: CsvLanguage;
    scope?: 'template' | 'data';
    fields?: string[];
    preset?: string;
    status?: string;
    /**
     * The rows of the list the screen shows, in its order (`listIds` of the list's query, every
     * page): only these, in this order. Absent: the whole register (API scripts).
     */
    ids?: string[];
    /** `csv` (default) or `xlsx` (data only: a template is CSV). */
    format?: F;
  }): Promise<CsvExportResult<F>> {
    const { manager, tenantId, scope, fields, preset, status, ids } = opts;

    // Build query for requests
    let queryBuilder = manager
      .getRepository(PortfolioRequest)
      .createQueryBuilder('request')
      .where('request.tenant_id = :tenantId', { tenantId });

    // Filter by status if specified (`all`, sent by the list's export, means every status)
    if (status && status !== 'all') {
      queryBuilder = queryBuilder.andWhere('request.status = :status', { status });
    }

    if (ids) queryBuilder = queryBuilder.andWhere(ids.length ? 'request.id = ANY(:ids)' : 'FALSE', { ids });
    queryBuilder = queryBuilder.orderBy('request.created_at', 'DESC');

    // Get requests (empty for template export), in the list's order when it gives them
    const read = scope === 'template' ? [] : await queryBuilder.getMany();
    const requests = ids ? inIdOrder(read, ids) : read;
    if (scope !== 'template' && requests.length > 0) {
      await this.hydrateManagedBodies(requests, manager, tenantId);
    }

    return this.exportSvc.export(this.buildCsvConfig(), requests, {
      manager,
      tenantId,
      scope,
      fields,
      preset,
      language: opts.language,
      format: opts.format,
    });
  }

  /**
   * Import portfolio requests from CSV file.
   */
  async import(
    file: Express.Multer.File,
    params: CsvImportParams,
    opts: {
      manager: EntityManager;
      tenantId: string;
      userId?: string | null;
      /** The source of each record's history row (Kad's card); without it, the person's. */
      audit?: AuditSourceOptions;
      /** The screen language: a status the file names wrongly is refused with the names of this language. */
      language?: CsvLanguage;
      /** The person's rights: a name is found beyond case in the families they read. */
      access?: CsvCallerAccess;
    },
  ): Promise<CsvImportResult> {
    return this.importSvc.import(this.buildCsvConfig(), file, params, opts);
  }

  /**
   * Get field metadata and presets for frontend display.
   */
  getFieldInfo(): { fields: CsvFieldInfo[]; presets: Array<{ name: string; label: string; fields: string[] }> } {
    const fields = portfolioRequestCsvConfig.fields
      .filter((f) => f.exportable !== false || f.importable !== false)
      .map((f) => ({
        csvColumn: f.csvColumn,
        label: f.label ?? f.csvColumn,
        type: f.type,
        exportable: f.exportable !== false,
        importable: f.importable !== false,
        required: f.required ?? false,
        group: f.group,
        enumValues: f.enumValues,
      }));

    const presets = (portfolioRequestCsvConfig.exportPresets ?? []).map((p) => ({
      name: p.name,
      label: p.label,
      fields: p.fields,
    }));

    return { fields, presets };
  }
}
