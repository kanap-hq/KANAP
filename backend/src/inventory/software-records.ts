import { Injectable } from '@nestjs/common';
import { ApplicationSoftwareService } from '../applications/services';
import { TechnologyCatalogService } from '../technologies/catalog/technology-catalog.service';
import { SOFTWARE_KINDS, type RecordKind } from '../technologies/software-kind';
import { TechnologiesService } from '../technologies/technologies.service';
import { readSoftware } from '../technologies/technology-rows';
import { InventoryNamesService, isProduct } from './inventory-names.service';
import type { InventoryOpts, SoftwareProduct } from './inventory.types';
import type { RecordToComplete } from './record-completion';

type CveName = { vendor: string; product: string };

/**
 * The software an import creates: a technology or a utility, and the software an application follows,
 * each by the service its own screen writes with.
 */
@Injectable()
export class SoftwareRecords {
  constructor(
    private readonly names: InventoryNamesService,
    private readonly technologies: TechnologiesService,
    private readonly catalog: TechnologyCatalogService,
    private readonly applications: ApplicationSoftwareService,
  ) {}

  /** The record of a product, technology or utility; one the workspace already has keeps its kind. `cveNames`: every spelling of a published product. */
  async record(product: SoftwareProduct, kind: RecordKind, cveNames: readonly CveName[] | null, opts: InventoryOpts): Promise<string> {
    // Two names may lead to one record, the second once the first is there.
    const { technology, completes, name } = (await this.names.resolver(opts.manager, opts.tenantId))(product);
    if (technology && !completes) return technology;
    const context = { ...opts, kind };
    if (product.kind === 'catalog') return (await this.catalog.adopt(product.key, context)).technology.id;
    return (await this.technologies.create({ name, editor: product.editor, ...(cveNames ? { cve_names: cveNames } : {}) } as Parameters<TechnologiesService['create']>[0], context)).id;
  }

  /** Gives a record typed by hand its entry of the catalog, or its names on CVE.org, and its publisher when it has none. Its name stays. */
  async complete({ id, kind, product }: RecordToComplete, cveNames: readonly CveName[] | null, opts: InventoryOpts): Promise<void> {
    const context = { ...opts, kind };
    const held = await readSoftware(opts.manager, opts.tenantId, id, [kind], true);
    if (held.catalog_key || held.cpe_products.length > 0 || held.cve_names.length > 0) return;
    if (product.kind === 'catalog') await this.catalog.adopt(product.key, { ...context, into: id });
    else await this.technologies.update(id, { cve_names: cveNames, ...(held.editor || !product.editor ? {} : { editor: product.editor }) } as Parameters<TechnologiesService['update']>[1], context);
  }

  /** The software an application follows: the one it has, the one another application follows for this product, or a new one. */
  async follow(applicationId: string, product: SoftwareProduct, cveNames: readonly CveName[] | null, opts: InventoryOpts): Promise<string> {
    const shared = (await this.names.tracked(opts.manager, opts.tenantId)).find((row) => isProduct(row, product));
    return this.applications.followRead(applicationId, shared ? { kind: 'software', id: shared.id } : product, cveNames, opts);
  }

  /** A version of any of the three kinds. */
  async version(softwareId: string, label: string, opts: InventoryOpts): Promise<string> {
    const { kind } = await readSoftware(opts.manager, opts.tenantId, softwareId, SOFTWARE_KINDS);
    return (await this.technologies.createVersion(softwareId, { label }, { ...opts, kind })).id;
  }
}
