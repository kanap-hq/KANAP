import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { AuditService, type AuditSourceOptions } from '../../audit/audit.service';
import { applicationParticipantCondition, type ParticipationAccessScope } from '../../auth/business-contributor-scope';
import { forgetApplicationVersions, lockInventory } from '../../inventory/inventory-memory';
import { InventoryNamesService } from '../../inventory/inventory-names.service';
import { branchOf, type PlanVersion } from '../../inventory/inventory-plan';
import type { SoftwareTarget } from '../../inventory/inventory.types';
import { softwareIdentity } from '../../inventory/software-name';
import { NameIndex, productOf, recognize } from '../../inventory/software-recognition';
import { closeProductsFor, type CloseProductChoice } from '../../vulnerabilities/close-products';
import { entryOfShortName } from '../../technologies/catalog/catalog-suggestion';
import { TechnologyCatalogService } from '../../technologies/catalog/technology-catalog.service';
import { INSTALLED_VERSION_MAX, installedVersionOf } from '../../technologies/installed-version';
import { findProducts } from '../../technologies/known-products.service';
import { sameProductRecord, type SameProductRecord } from '../../technologies/same-product';
import { everyKind, kindAnd } from '../../technologies/software-kind';
import { TechnologiesService } from '../../technologies/technologies.service';
import { TechnologyCpeEvents } from '../../technologies/technology-cpe-events';
import { TechnologyLinksService, type LinkOpts } from '../../technologies/technology-links.service';
import { optionalText, readSoftware, UUID_RE } from '../../technologies/technology-rows';
import { compareVersionLabels, versionOrderSql } from '../../technologies/version-order';
import { cveListEnabled } from '../../vulnerabilities/cve-list-feed.service';
import { CveNamesService, type CveNameDirectoryItem, type CveNameSuggestion } from '../../vulnerabilities/cve-names.service';
import { mayBeFixedLinkSql } from '../../vulnerabilities/exact-number';
import { countColumnsSql, countingLinkSql, linkNamesRowSql, rowJoinsSql, vulnerabilityCountsEnabled } from '../../vulnerabilities/vulnerability-reach-counts';
import { Application } from '../application.entity';
import { applicationSoftwareServersSql, deployedServers, dropUnusedSoftware, leaveServers, trackedSoftware, type TrackedSoftware } from '../application-software';
import { lockApplications } from '../applications-delete.service';
import { ApplicationsBaseService } from './applications-base.service';

/** What an application may follow: an entry of the catalog, a name published on CVE.org, a name typed, or the software another application already follows. */
export type ApplicationSoftwareTarget =
  | { kind: 'catalog'; key: string }
  | { kind: 'cve_name'; vendor: string; product: string; name?: string; editor?: string | null }
  | { kind: 'new'; name: string; editor?: string | null }
  | { kind: 'software'; id: string };

type ApplicationName = { id: string; reference: string | null; name: string };

export type ApplicationSoftwareVersion = {
  link_id: string;
  /** Null for the version the application itself says, without a server. */
  asset: { id: string; reference: string | null; name: string } | null;
  technology_version_id: string | null;
  label: string | null;
  installed_version: string | null;
  source: string;
  source_ref: string | null;
  observed_at: string | null;
  standard_support_end: string | null;
  extended_support_end: string | null;
  /** `may_be_fixed`: of `open`, those the missing exact number may settle (`exact-number.ts`). */
  vulnerabilities: { open: number; severe: number; may_be_fixed: number } | null;
};

export type ApplicationSoftware = {
  state: 'tracked' | 'suggested' | 'untracked' | 'in_house';
  /** `shared_with`: the other applications that are this software and that the person sees; `shared_with_hidden`: how many more there are. */
  software: Pick<TrackedSoftware, 'id' | 'name' | 'editor' | 'catalog_key' | 'cpe_products' | 'cve_names' | 'vulnerability_alerts'> & { shared_with: ApplicationName[]; shared_with_hidden: number } | null;
  suggestion: { target: ApplicationSoftwareTarget; name: string; editor: string | null } | null;
  versions: ApplicationSoftwareVersion[];
  /** Its deployment servers, where a version is added; empty without a tracked software. */
  servers: Array<{ id: string; reference: string | null; name: string }>;
  /** The technology or the utility that is the same product: the two can become one (`/software-types`). Null without one, and for who does not read them. */
  same_product: SameProductRecord | null;
  /** The products it may be, while nothing identifies it. */
  close_products: CloseProductChoice[];
};

export type ApplicationSoftwareChoice = { target: ApplicationSoftwareTarget; name: string; editor: string | null; applications: ApplicationName[] };

export type ApplicationSoftwareOpts = { manager: EntityManager; tenantId: string; userId?: string | null; accessScope?: ParticipationAccessScope; /** The person reads the technologies and the utilities. */ readsInfrastructure?: boolean; /** The source an import names; the screen leaves it out. */ audit?: AuditSourceOptions };

/** Of each kind, in one answer. */
const CHOICES = 10;

/**
 * The software an application is (`application-software.ts`): which one, its versions on the servers of
 * the application, and what is known of their vulnerabilities. The rights are the application's: the
 * software has no record of its own.
 */
@Injectable()
export class ApplicationSoftwareService extends ApplicationsBaseService {
  constructor(
    @InjectRepository(Application) appRepo: Repository<Application>,
    private readonly audit: AuditService,
    private readonly technologies: TechnologiesService,
    private readonly links: TechnologyLinksService,
    private readonly catalog: TechnologyCatalogService,
    private readonly cveNames: CveNamesService,
    private readonly names: InventoryNamesService,
    @Optional() private readonly cpeEvents?: TechnologyCpeEvents,
  ) {
    super(appRepo);
  }

  async get(idOrRef: string, opts: ApplicationSoftwareOpts): Promise<ApplicationSoftware> {
    return this.read(await this.ensureApp(idOrRef, opts.manager, opts.accessScope), opts);
  }

  /**
   * `{ target }`, `{ in_house: true }` or `{ none: true }`: one of them. What the import wrote was for the former
   * software: it writes the versions it reads on the new one, and none while the application follows nothing.
   */
  async set(idOrRef: string, body: { target?: unknown; in_house?: unknown; none?: unknown }, opts: ApplicationSoftwareOpts): Promise<ApplicationSoftware> {
    const { manager: mg, tenantId } = opts;
    if ([body?.target !== undefined, body?.in_house === true, body?.none === true].filter(Boolean).length !== 1) {
      throw new BadRequestException('Give a target, in_house or none.');
    }
    const app = await this.hold(idOrRef, opts);
    const before = await trackedSoftware(mg, tenantId, app.id);
    const wanted = body.target === undefined ? null : await this.softwareOf(body.target, app, opts);
    if (before && before.id !== wanted) await this.stopFollowing(app.id, before, opts);
    if (!wanted || before?.id !== wanted) await forgetApplicationVersions(mg, tenantId, app.id, body.none === true);
    await this.setInHouse(app.id, body.in_house === true, opts);
    if (wanted && before?.id !== wanted) await this.follow(app, wanted, opts);
    return this.read(app, opts);
  }

  /**
   * The software an import read for this application, which keeps the one it follows already. The import then
   * writes the versions it read; the one a person had typed is not carried to the servers.
   */
  async followRead(idOrRef: string, target: ApplicationSoftwareTarget, cveNames: ReadonlyArray<{ vendor: string; product: string }> | null, opts: ApplicationSoftwareOpts): Promise<string> {
    const app = await this.lock(idOrRef, opts);
    const own = await trackedSoftware(opts.manager, opts.tenantId, app.id);
    if (own) return own.id;
    const id = await this.softwareOf(target, app, opts, cveNames);
    await this.links.setApplicationTechnology(app.id, id, true, {}, this.linkOpts(opts));
    return id;
  }

  async setAlerts(idOrRef: string, enabled: unknown, opts: ApplicationSoftwareOpts): Promise<ApplicationSoftware> {
    const app = await this.lock(idOrRef, opts);
    const { id } = await this.requireSoftware(app.id, opts);
    await this.technologies.setVulnerabilityAlerts(id, enabled, this.linkOpts(opts));
    return this.read(app, opts);
  }

  /** What its vulnerabilities are searched on: the CPE products and the CVE.org names, each list whole. The software is one for every application that follows it. */
  async setIdentifiers(idOrRef: string, body: { cpe_products?: unknown; cve_names?: unknown }, opts: ApplicationSoftwareOpts): Promise<ApplicationSoftware> {
    const { cpe_products, cve_names } = body ?? {};
    if (cpe_products === undefined && cve_names === undefined) throw new BadRequestException('Give cpe_products or cve_names.');
    const app = await this.lock(idOrRef, opts);
    const { id } = await this.requireSoftware(app.id, opts);
    await this.technologies.update(id, { ...(cpe_products === undefined ? {} : { cpe_products }), ...(cve_names === undefined ? {} : { cve_names }) }, this.linkOpts(opts));
    return this.read(app, opts);
  }

  /** The names published on CVE.org for these words, whichever publisher writes them. */
  async cveNameDirectory(idOrRef: string, q: unknown, opts: ApplicationSoftwareOpts): Promise<{ items: CveNameDirectoryItem[] }> {
    await this.ensureApp(idOrRef, opts.manager, opts.accessScope);
    return this.cveNames.directory(opts.manager, q, undefined);
  }

  /** The CVE.org names seen on the vulnerabilities of its CPE products. */
  async cveNameSuggestions(idOrRef: string, opts: ApplicationSoftwareOpts): Promise<{ items: CveNameSuggestion[] }> {
    const app = await this.ensureApp(idOrRef, opts.manager, opts.accessScope);
    return this.cveNames.suggestions(opts.manager, opts.tenantId, (await this.requireSoftware(app.id, opts)).id);
  }

  /** The versions known of it, newest first: those it has (its catalog entry gives them), and those the published vulnerabilities cite. */
  async knownVersions(idOrRef: string, opts: ApplicationSoftwareOpts): Promise<{ versions: Array<{ label: string }> }> {
    const { manager: mg, tenantId } = opts;
    const app = await this.ensureApp(idOrRef, mg, opts.accessScope);
    const software = await this.requireSoftware(app.id, opts);
    const recorded: Array<{ label: string }> = await mg.query(
      `SELECT label FROM technology_versions WHERE tenant_id = $1 AND technology_id = $2`, [tenantId, software.id],
    );
    const { versions: cited } = await this.technologies.citedVersions(software.id, this.linkOpts(opts));
    return { versions: [...recorded, ...cited].sort((a, b) => compareVersionLabels(a.label, b.label)) };
  }

  /** A version on a server of the application, or on the application itself without `asset_id`: one, which takes the place of the former. */
  async addVersion(idOrRef: string, body: { asset_id?: unknown; version?: unknown }, opts: ApplicationSoftwareOpts): Promise<ApplicationSoftware> {
    const app = await this.lock(idOrRef, opts);
    const software = await this.requireSoftware(app.id, opts);
    const version = await this.versionBody(software.id, app, body?.version, opts);
    if (!version) throw new BadRequestException('Give a version.');
    if (body.asset_id === undefined || body.asset_id === null) {
      await this.links.updateApplicationLink(software.id, software.link_id, version, this.linkOpts(opts));
    } else {
      const server = (await this.links.deploymentServersOfApplication(app.id, this.linkOpts(opts))).find((row) => row.asset_id === body.asset_id);
      if (!server) throw new BadRequestException('This server is not a deployment server of this application.');
      await this.links.addAssetLink(software.id, server.asset_id, version, this.linkOpts(opts));
    }
    return this.read(app, opts);
  }

  async updateVersion(idOrRef: string, linkId: string, body: { version?: unknown }, opts: ApplicationSoftwareOpts): Promise<ApplicationSoftware> {
    const app = await this.lock(idOrRef, opts);
    const software = await this.requireSoftware(app.id, opts);
    const link = await this.requireVersion(app.id, software, linkId, opts);
    const version = await this.versionBody(software.id, app, body?.version, opts);
    if (!version) throw new BadRequestException('Give a version.');
    if (link.asset) await this.links.updateAssetLink(software.id, link.link_id, version, this.linkOpts(opts));
    else await this.links.updateApplicationLink(software.id, link.link_id, version, this.linkOpts(opts));
    return this.read(app, opts);
  }

  async removeVersion(idOrRef: string, linkId: string, opts: ApplicationSoftwareOpts): Promise<ApplicationSoftware> {
    const app = await this.lock(idOrRef, opts);
    const software = await this.requireSoftware(app.id, opts);
    const link = await this.requireVersion(app.id, software, linkId, opts);
    if (link.asset) await this.links.removeAssetLink(software.id, link.link_id, this.linkOpts(opts));
    // The line stays: it says which software the application is.
    else await this.links.updateApplicationLink(software.id, link.link_id, { technology_version_id: null, installed_version: null }, this.linkOpts(opts));
    return this.read(app, opts);
  }

  /** What « Autre logiciel » offers for these words: the software other applications follow, the catalog, then the names published on CVE.org. */
  async choices(idOrRef: string, q: unknown, opts: ApplicationSoftwareOpts): Promise<{ items: ApplicationSoftwareChoice[] }> {
    const { manager: mg, tenantId } = opts;
    await this.ensureApp(idOrRef, mg, opts.accessScope);
    const words = String(q ?? '').trim().toLowerCase();
    if (words.length < 2) return { items: [] };
    const has = (...texts: Array<string | null>) => texts.some((text) => text?.toLowerCase().includes(words));
    const { entries, published } = await findProducts(this.catalog, this.cveNames, mg, tenantId, words);
    const followed: Array<{ id: string; name: string; editor: string | null; catalog_key: string | null }> = await mg.query(
      `SELECT id, name, editor, catalog_key FROM technologies WHERE tenant_id = $1${kindAnd(null, ['application'])} ORDER BY lower(name), id`, [tenantId],
    );
    const applications = await this.applicationsOf(followed.map(({ id }) => id), opts);
    const items: ApplicationSoftwareChoice[] = followed.filter((row) => applications.has(row.id) && has(row.name, row.editor)).slice(0, CHOICES)
      .map((row) => ({ target: { kind: 'software', id: row.id }, name: row.name, editor: row.editor, applications: applications.get(row.id)! }));
    const offered = new Set(items.map((item) => item.name.toLowerCase()));
    const held = new Set(followed.filter((row) => applications.has(row.id)).map((row) => row.catalog_key));
    for (const { key, name, editor } of entries.filter((entry) => entry.family !== 'operating_system' && !held.has(entry.key)).slice(0, CHOICES)) {
      items.push({ target: { kind: 'catalog', key }, name, editor, applications: [] });
    }
    for (const { vendor, product, name, editor } of published.filter((row) => !offered.has(row.name.toLowerCase())).slice(0, CHOICES)) {
      items.push({ target: { kind: 'cve_name', vendor, product, name, editor }, name, editor, applications: [] });
    }
    return { items };
  }

  // ==================== WHAT THE APPLICATION IS ====================

  private linkOpts({ manager, tenantId, userId, audit }: ApplicationSoftwareOpts): LinkOpts {
    return { manager, tenantId, userId: userId ?? null, audit, kind: 'application' };
  }

  /** The application, held for a change of its software (`set`), what the import holds of it included: before any other lock. */
  async hold(idOrRef: string, opts: ApplicationSoftwareOpts): Promise<Application> {
    await lockInventory(opts.manager, opts.tenantId);
    return this.lock(idOrRef, opts);
  }

  /**
   * The application, held for the time of the write: one tracked software at most. The workspace first, as the creation
   * of an application and the change of type: a software this write creates takes it too.
   */
  private async lock(idOrRef: string, opts: ApplicationSoftwareOpts): Promise<Application> {
    const { id } = await this.ensureApp(idOrRef, opts.manager, opts.accessScope);
    await opts.manager.query('SELECT id FROM tenants WHERE id = $1 FOR NO KEY UPDATE', [opts.tenantId]);
    await lockApplications(opts.manager, [id]);
    return this.ensureApp(id, opts.manager, opts.accessScope);
  }

  private async requireSoftware(applicationId: string, { manager, tenantId }: ApplicationSoftwareOpts): Promise<TrackedSoftware> {
    const software = await trackedSoftware(manager, tenantId, applicationId);
    if (!software) throw new BadRequestException('This application follows no software.');
    return software;
  }

  private async requireVersion(applicationId: string, software: TrackedSoftware, linkId: string, opts: ApplicationSoftwareOpts): Promise<ApplicationSoftwareVersion> {
    const link = (await this.versionsOf(applicationId, software, opts)).find((row) => row.link_id === String(linkId).toLowerCase());
    if (!link) throw new NotFoundException('Version not found');
    return link;
  }

  private async setInHouse(applicationId: string, inHouse: boolean, { manager: mg, tenantId, userId, audit }: ApplicationSoftwareOpts): Promise<void> {
    const changed: unknown[] = await mg.query(
      `WITH u AS (UPDATE applications SET in_house = $3 WHERE tenant_id = $1 AND id = $2 AND in_house <> $3 RETURNING 1) SELECT * FROM u`, [tenantId, applicationId, inHouse],
    );
    if (changed.length > 0) {
      await this.audit.log({ table: 'applications', recordId: applicationId, action: 'update', before: { in_house: !inHouse }, after: { in_house: inHouse }, userId: userId ?? null, ...audit }, { manager: mg });
    }
  }

  /** The software a target is, created when no application follows it yet. `cveNames`: the spellings of a published name, when the caller has them. */
  private async softwareOf(raw: unknown, app: Application, opts: ApplicationSoftwareOpts, cveNames: ReadonlyArray<{ vendor: string; product: string }> | null = null): Promise<string> {
    const { manager: mg, tenantId } = opts;
    const target = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    if (target.kind === 'software') {
      if (!UUID_RE.test(String(target.id))) throw new BadRequestException('Software not found.');
      const software = await readSoftware(mg, tenantId, String(target.id), ['application'], true);
      if (!(await this.applicationsOf([software.id], opts)).has(software.id)) throw new NotFoundException('Software not found');
      return software.id;
    }
    if (target.kind === 'catalog') {
      if (this.catalog.shippedProduct(String(target.key))?.family === 'operating_system') throw new BadRequestException('An operating system is not the software of an application.');
      return (await this.catalog.adopt(String(target.key ?? ''), this.linkOpts(opts))).technology.id;
    }
    if (target.kind !== 'cve_name' && target.kind !== 'new') throw new BadRequestException('Unknown target.');
    const vendor = optionalText(target.vendor, 'Vendor', 200);
    const product = optionalText(target.product, 'Product', 200);
    if (target.kind === 'cve_name' && (!vendor || !product)) throw new BadRequestException('A published name needs a vendor and a product.');
    const name = optionalText(target.name, 'Name', 200) ?? product;
    if (!name) throw new BadRequestException('Name is required.');
    // One name is one software among the applications: they share it.
    const [same]: Array<{ id: string }> = await mg.query(
      `SELECT id FROM technologies WHERE tenant_id = $1${kindAnd(null, ['application'])} AND lower(name) = lower($2) FOR NO KEY UPDATE`, [tenantId, name],
    );
    if (same) return same.id;
    const editor = target.editor === undefined ? app.editor : optionalText(target.editor, 'Editor', 200);
    const cve_names = target.kind === 'cve_name' ? cveNames ?? await this.names.spellings(mg, { vendor: vendor!, product: product! }, [app.editor]) : [];
    return (await this.technologies.create({ name, editor, cve_names } as Parameters<TechnologiesService['create']>[0], this.linkOpts(opts))).id;
  }

  /** The application is this software: the version a person had typed goes on its servers, or on the line itself without any. */
  private async follow(app: Application, softwareId: string, opts: ApplicationSoftwareOpts): Promise<void> {
    const { manager: mg, tenantId } = opts;
    const typed = String(app.version ?? '').trim();
    const version = typed.length <= INSTALLED_VERSION_MAX ? await this.versionBody(softwareId, app, typed, opts) : null;
    // The servers themselves, not the clusters they form; one that has the software already says its own version.
    const servers: Array<{ asset_id: string; installed: boolean }> = await mg.query(
      `SELECT s.asset_id, EXISTS (SELECT 1 FROM asset_technologies l WHERE l.tenant_id = $1 AND l.asset_id = s.asset_id AND l.technology_id = $3) AS installed
         FROM (${applicationSoftwareServersSql('$1', '$2::uuid')}) s JOIN assets a ON a.tenant_id = $1 AND a.id = s.asset_id AND a.is_cluster IS NOT TRUE ORDER BY s.asset_id`,
      [tenantId, app.id, softwareId],
    );
    await this.links.setApplicationTechnology(app.id, softwareId, true, servers.length === 0 && version ? version : {}, this.linkOpts(opts));
    if (!version) return;
    for (const server of servers) if (!server.installed) await this.links.addAssetLink(softwareId, server.asset_id, version, this.linkOpts(opts));
  }

  /** The application is that software no longer: it leaves the servers no other application has it on, and goes when nobody follows it. */
  private async stopFollowing(applicationId: string, software: TrackedSoftware, opts: ApplicationSoftwareOpts): Promise<void> {
    const { manager: mg, tenantId, userId } = opts;
    const write = { audit: this.audit, userId: userId ?? null, cpeEvents: this.cpeEvents, source: opts.audit };
    await this.links.setApplicationTechnology(applicationId, software.id, false, {}, this.linkOpts(opts));
    await dropUnusedSoftware(mg, tenantId, [software.id], write);
    await leaveServers(mg, tenantId, await deployedServers(mg, tenantId, applicationId), write);
  }

  /** `6.5.2` on a software whose versions are 6.4 and 6.5: the version 6.5, and the exact number. Null without a version. */
  private async versionBody(softwareId: string, app: Application, raw: unknown, { manager: mg, tenantId }: ApplicationSoftwareOpts) {
    const text = installedVersionOf(raw);
    if (!text) return null;
    const versions: PlanVersion[] = await mg.query(
      `SELECT id, label, cpe_version, build_prefixes FROM technology_versions WHERE tenant_id = $1 AND technology_id = $2 ORDER BY id`, [tenantId, softwareId],
    );
    const label = branchOf(versions, text, app.name)?.label ?? text;
    return { version_label: label, version_label_as_written: true, installed_version: label.toLowerCase() === text.toLowerCase() ? null : text };
  }

  // ==================== READING ====================

  private async read(app: Application, opts: ApplicationSoftwareOpts): Promise<ApplicationSoftware> {
    const { manager: mg, tenantId } = opts;
    const software = await trackedSoftware(mg, tenantId, app.id);
    if (!software) {
      const [{ in_house }]: Array<{ in_house: boolean }> = await mg.query(`SELECT in_house FROM applications WHERE tenant_id = $1 AND id = $2`, [tenantId, app.id]);
      const suggestion = in_house ? null : await this.suggestion(app, opts);
      return { state: in_house ? 'in_house' : suggestion ? 'suggested' : 'untracked', software: null, suggestion, versions: [], servers: [], same_product: null, close_products: [] };
    }
    const { id, name, editor, catalog_key, cpe_products, cve_names, vulnerability_alerts } = software;
    const shared_with = ((await this.applicationsOf([id], opts)).get(id) ?? []).filter((other) => other.id !== app.id);
    // The alerts are the software's: whoever turns them off knows how many other applications they are for.
    const [{ others }]: Array<{ others: number }> = await mg.query(
      `SELECT count(DISTINCT application_id)::int AS others FROM application_technologies WHERE tenant_id = $1 AND technology_id = $2 AND application_id <> $3`, [tenantId, id, app.id],
    );
    const servers = (await this.links.deploymentServersOfApplication(app.id, this.linkOpts(opts))).map(({ asset_id, name: server, asset_reference }) => ({ id: asset_id, reference: asset_reference, name: server }));
    return { state: 'tracked', software: { id, name, editor, catalog_key, cpe_products, cve_names, vulnerability_alerts, shared_with, shared_with_hidden: others - shared_with.length }, suggestion: null, versions: await this.versionsOf(app.id, software, opts), servers,
      same_product: opts.readsInfrastructure ? await sameProductRecord(mg, tenantId, software, app.id) : null,
      close_products: cpe_products.length > 0 || cve_names.length > 0 ? []
        : await closeProductsFor(mg, tenantId, software, this.catalog.all().filter((entry) => entry.family !== 'operating_system'), !!opts.readsInfrastructure) };
  }

  /** The applications that follow each of these software, among those the person sees. */
  private async applicationsOf(ids: readonly string[], { manager, tenantId, accessScope }: ApplicationSoftwareOpts): Promise<Map<string, ApplicationName[]>> {
    const rows: Array<ApplicationName & { technology_id: string }> = await manager.query(
      `SELECT l.technology_id, a.id, a.sequential_id AS reference, a.name FROM application_technologies l
         JOIN applications a ON a.tenant_id = l.tenant_id AND a.id = l.application_id
        WHERE l.tenant_id = $1 AND l.technology_id = ANY($2::uuid[])${accessScope ? ` AND ${applicationParticipantCondition('a', '$3')}` : ''} ORDER BY lower(a.name), a.id`,
      [tenantId, ids, ...(accessScope ? [accessScope.userId] : [])],
    );
    const found = new Map<string, ApplicationName[]>();
    for (const { technology_id, ...application } of rows) found.set(technology_id, [...(found.get(technology_id) ?? []), application]);
    return found;
  }

  private async versionsOf(applicationId: string, software: TrackedSoftware, { manager: mg, tenantId }: ApplicationSoftwareOpts): Promise<ApplicationSoftwareVersion[]> {
    const rows: Array<Omit<ApplicationSoftwareVersion, 'asset' | 'vulnerabilities'> & { asset_id: string | null; asset_name: string; asset_reference: string | null; open: number; severe: number; may_be_fixed: number }> = await mg.query(
      `WITH l AS (
         SELECT x.tenant_id, x.id, x.technology_id, x.technology_version_id, x.installed_version, x.source, x.source_ref, x.observed_at, x.asset_id
           FROM asset_technologies x WHERE x.tenant_id = $1 AND x.technology_id = $3 AND x.asset_id IN (${applicationSoftwareServersSql('$1', '$2::uuid')})
         UNION ALL
         SELECT x.tenant_id, x.id, x.technology_id, x.technology_version_id, x.installed_version, x.source, x.source_ref, x.observed_at, NULL
           FROM application_technologies x WHERE x.tenant_id = $1 AND x.id = $4 AND (x.technology_version_id IS NOT NULL OR x.installed_version IS NOT NULL)
       ), counts AS (
         SELECT l.id, ${countColumnsSql()}, count(DISTINCT tv.cve_id) FILTER (WHERE ${mayBeFixedLinkSql('l.installed_version')})::int AS may_be_fixed FROM l JOIN technology_vulnerabilities tv ON ${linkNamesRowSql('l')} ${rowJoinsSql()}
          WHERE ${countingLinkSql('l.installed_version')} GROUP BY l.id
       )
       SELECT l.id AS link_id, l.asset_id, sa.name AS asset_name, sa.asset_reference, l.technology_version_id, lv.label, l.installed_version, l.source, l.source_ref, l.observed_at,
              to_char(lv.standard_support_end, 'YYYY-MM-DD') AS standard_support_end, to_char(lv.extended_support_end, 'YYYY-MM-DD') AS extended_support_end,
              COALESCE(n.open, 0) AS open, COALESCE(n.severe, 0) AS severe, COALESCE(n.may_be_fixed, 0) AS may_be_fixed
         FROM l LEFT JOIN assets sa ON sa.tenant_id = $1 AND sa.id = l.asset_id
         LEFT JOIN technology_versions lv ON lv.tenant_id = $1 AND lv.id = l.technology_version_id
         LEFT JOIN counts n ON n.id = l.id
        ORDER BY ${versionOrderSql('COALESCE(l.installed_version, lv.label)')}, lower(sa.name), l.id`,
      [tenantId, applicationId, software.id, software.link_id],
    );
    return rows.map(({ asset_id, asset_name, asset_reference, open, severe, may_be_fixed, ...row }) => ({
      ...row,
      asset: asset_id ? { id: asset_id, reference: asset_reference, name: asset_name } : null,
      vulnerabilities: vulnerabilityCountsEnabled() ? { open, severe, may_be_fixed } : null,
    }));
  }

  /**
   * The product the name and the publisher of the application say, by the rules an inventory is read
   * with. It is asked, never written: a software the workspace has as a technology is still the product
   * this application may be.
   */
  private async suggestion(app: Application, { manager: mg, tenantId }: ApplicationSoftwareOpts): Promise<ApplicationSoftware['suggestion']> {
    const software = softwareIdentity({ name: app.name, publisher: app.editor, version: app.version } as Parameters<typeof softwareIdentity>[0]);
    if (!software) return null;
    const nobody = new NameIndex([]);
    const { reason, target, candidates } = recognize(software, { ...(await this.names.load(mg, tenantId, [software])), technologies: nobody, applications: nobody, followers: () => [], application: () => null });
    const named = (found: SoftwareTarget) => 'name' in found && found.name.toLowerCase() === software.name.toLowerCase();
    const found = target ?? (['publisher_missing', 'publisher_differs', 'several_candidates'].includes(reason) ? candidates[0] : reason === 'name_close' ? candidates.find(named) : undefined);
    if (found) return this.asked(found, mg, tenantId);
    const entry = entryOfShortName({ name: app.name, editor: app.editor }, this.catalog.all());
    return entry ? this.asked({ kind: 'catalog', key: entry.key, name: entry.name, editor: entry.editor }, mg, tenantId) : null;
  }

  private async asked(found: SoftwareTarget, mg: EntityManager, tenantId: string): Promise<ApplicationSoftware['suggestion']> {
    const published = productOf(found);
    if (published?.kind === 'cve_name') return { target: published, name: published.name, editor: published.editor };
    let key = found.kind === 'catalog' ? found.key : null;
    if (found.kind === 'technology') {
      const [row]: Array<{ name: string; editor: string | null; catalog_key: string | null; cve_names: Array<{ vendor: string; product: string }> }> = await mg.query(
        `SELECT name, editor, catalog_key, cve_names FROM technologies WHERE tenant_id = $1 AND id = $2${everyKind('a product is the same one whatever the workspace has it as')}`, [tenantId, found.id],
      );
      key = row?.catalog_key ?? null;
      const [cve] = row?.cve_names ?? [];
      if (row && !key) {
        const { name, editor } = row;
        return { target: cve ? { kind: 'cve_name', vendor: cve.vendor, product: cve.product, name, editor } : { kind: 'new', name, editor }, name, editor };
      }
    }
    const product = key ? this.catalog.shippedProduct(key) : undefined;
    return product && product.family !== 'operating_system' ? { target: { kind: 'catalog', key: product.key }, name: product.name, editor: product.editor } : null;
  }
}
