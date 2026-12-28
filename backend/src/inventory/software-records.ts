import { BadRequestException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { writeAuditLog } from '../audit/audit.service';
import { allocateItemNumbers } from '../common/item-number.service';
import { TechnologyCatalogService } from '../technologies/catalog/technology-catalog.service';
import { everyKind, kindAnd, type RecordKind, type SoftwareKind } from '../technologies/software-kind';
import { TechnologiesService } from '../technologies/technologies.service';
import { InventoryNamesService, isProduct } from './inventory-names.service';
import type { InventoryOpts, SoftwareProduct } from './inventory.types';

type CreateOpts = Parameters<TechnologiesService['create']>[1];
type CveName = { vendor: string; product: string };

/**
 * The software an import creates: a technology or a utility, and the software an application follows.
 * Everything an import writes on `technologies` and `application_technologies` goes through here.
 */
@Injectable()
export class SoftwareRecords {
  constructor(private readonly names: InventoryNamesService, private readonly technologies: TechnologiesService, private readonly catalog: TechnologyCatalogService) {}

  /** The record of a product, technology or utility; one the workspace already has keeps its kind. `cveNames`: every spelling of a published product. */
  async record(product: SoftwareProduct, kind: RecordKind, cveNames: readonly CveName[] | null, opts: InventoryOpts): Promise<string> {
    const { manager: mg, tenantId } = opts;
    // Two names may lead to one record, the second once the first is there.
    const { technology, completes, name } = (await this.names.resolver(mg, tenantId))(product);
    if (technology && !completes) return technology;
    const context = { ...opts, kind } as CreateOpts;
    const id = product.kind === 'catalog'
      ? (await this.catalog.adopt(product.key, context as Parameters<TechnologyCatalogService['adopt']>[1])).technology.id
      : (await this.technologies.create({ name, editor: product.editor, ...(cveNames ? { cve_names: cveNames } : {}) } as Parameters<TechnologiesService['create']>[0], context)).id;
    if (kind === 'utility' && !technology) {
      await mg.query(`UPDATE technologies SET kind = 'utility', vulnerability_alerts = false WHERE tenant_id = $1 AND id = $2${kindAnd(null, ['technology'])}`, [tenantId, id]);
    }
    return id;
  }

  /** The software an application follows, made from the product when it has none: one at most, whoever asks at once. */
  async follow(applicationId: string, product: SoftwareProduct, cveNames: readonly CveName[] | null, opts: InventoryOpts): Promise<string> {
    const { manager: mg, tenantId, userId = null } = opts;
    await mg.query(`SELECT pg_advisory_xact_lock(hashtext('application-software:' || $1))`, [tenantId]);
    const [application]: Array<{ id: string }> = await mg.query(`SELECT id FROM applications WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE`, [tenantId, applicationId]);
    if (!application) throw new BadRequestException('Application not found');
    const tracked = await this.names.tracked(mg, tenantId);
    const own = tracked.find(({ application_id }) => application_id === applicationId);
    if (own) return own.id;
    const id = tracked.find((row) => isProduct(row, product))?.id ?? await this.createFollowed(product, cveNames, opts);
    await mg.query(`INSERT INTO application_technologies (tenant_id, application_id, technology_id) VALUES ($1, $2, $3)`, [tenantId, applicationId, id]);
    await writeAuditLog(mg, {
      table: 'application_technologies', recordId: id, action: 'create', before: null, after: { application_id: applicationId, technology_id: id, technology_version_id: null, installed_version: null }, userId, ...opts.audit,
    });
    return id;
  }

  /** A version of any of the three kinds. */
  async version(softwareId: string, label: string, opts: InventoryOpts): Promise<string> {
    const [row]: Array<{ kind: SoftwareKind }> = await opts.manager.query(`SELECT kind FROM technologies WHERE tenant_id = $1 AND id = $2${everyKind('its version is written whatever it is')}`, [opts.tenantId, softwareId]);
    return (await this.technologies.createVersion(softwareId, { label }, { ...opts, kind: row?.kind })).id;
  }

  private async createFollowed(product: SoftwareProduct, cveNames: readonly CveName[] | null, { manager: mg, tenantId, userId = null, audit }: InventoryOpts): Promise<string> {
    const entry = product.kind === 'catalog' ? (await this.catalog.effectiveProducts(mg, [product.key])).get(product.key) : null;
    const [same]: Array<{ id: string }> = await mg.query(
      `SELECT id FROM technologies WHERE tenant_id = $1${kindAnd(null, ['application'])} AND (lower(name) = lower($2) OR catalog_key = $3)`, [tenantId, product.name, entry?.key ?? null],
    );
    if (same) return same.id;
    const [created]: Array<{ id: string }> = await mg.query(
      `INSERT INTO technologies (tenant_id, item_number, kind, name, editor, catalog_key, cpe_products, cve_names) VALUES ($1, $2, 'application', $3, $4, $5, $6, $7::jsonb) RETURNING id`,
      [tenantId, await allocateItemNumbers('technology', tenantId, 1, mg), product.name, product.editor, entry?.key ?? null, entry?.cpe_products ?? [], JSON.stringify(cveNames ?? entry?.cve_names ?? [])],
    );
    const [after]: Array<Record<string, unknown>> = await mg.query(`SELECT * FROM technologies WHERE tenant_id = $1 AND id = $2${everyKind('the row just written')}`, [tenantId, created.id]);
    await writeAuditLog(mg, { table: 'technologies', recordId: created.id, action: 'create', before: null, after, userId, ...audit });
    return created.id;
  }
}
