import { Injectable } from '@nestjs/common';
import { ApplicationSoftwareService } from '../applications/services';
import { TechnologyCatalogService } from '../technologies/catalog/technology-catalog.service';
import { everyKind, type RecordKind, type SoftwareKind } from '../technologies/software-kind';
import { TechnologiesService } from '../technologies/technologies.service';
import { InventoryNamesService, isProduct } from './inventory-names.service';
import type { InventoryOpts, SoftwareProduct } from './inventory.types';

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
    const context = { ...opts, kind: technology ? await this.kindOf(technology, opts) : kind };
    if (product.kind === 'catalog') return (await this.catalog.adopt(product.key, context)).technology.id;
    return (await this.technologies.create({ name, editor: product.editor, ...(cveNames ? { cve_names: cveNames } : {}) } as Parameters<TechnologiesService['create']>[0], context)).id;
  }

  /** The software an application follows: the one it has, the one another application follows for this product, or a new one. */
  async follow(applicationId: string, product: SoftwareProduct, cveNames: readonly CveName[] | null, opts: InventoryOpts): Promise<string> {
    const shared = (await this.names.tracked(opts.manager, opts.tenantId)).find((row) => isProduct(row, product));
    return this.applications.followRead(applicationId, shared ? { kind: 'software', id: shared.id } : product, cveNames, opts);
  }

  /** A version of any of the three kinds. */
  async version(softwareId: string, label: string, opts: InventoryOpts): Promise<string> {
    return (await this.technologies.createVersion(softwareId, { label }, { ...opts, kind: await this.kindOf(softwareId, opts) })).id;
  }

  private async kindOf(id: string, { manager, tenantId }: InventoryOpts): Promise<SoftwareKind | undefined> {
    const [row]: Array<{ kind: SoftwareKind }> = await manager.query(`SELECT kind FROM technologies WHERE tenant_id = $1 AND id = $2${everyKind('it is written as what it is')}`, [tenantId, id]);
    return row?.kind;
  }
}
