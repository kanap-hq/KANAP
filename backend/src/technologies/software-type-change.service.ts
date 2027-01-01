import { BadRequestException, HttpException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AppAssetAssignmentsService } from '../app-asset-assignments/app-asset-assignments.service';
import { effectiveAssignmentsSql } from '../app-asset-assignments/effective-assignments';
import { AppInstancesService } from '../app-instances/app-instances.service';
import { applicationDescriptionSql } from '../applications/application-description';
import { softwareServersSql, trackedSoftware } from '../applications/application-software';
import { ApplicationsDeleteService } from '../applications/applications-delete.service';
import { ApplicationsService } from '../applications/services/applications.service';
import { AuditService, type AuditSourceOptions } from '../audit/audit.service';
import { withSavepoint } from '../common/savepoint.util';
import { unreferencedPaths } from '../common/storage-path-refs';
import { newStoredFile } from '../common/storage/storage-key';
import { StorageService } from '../common/storage/storage.service';
import { attachmentExtension } from '../common/upload-validation';
import { hiddenContractCounts, hiddenLineCount } from '../data-access/hidden-links';
import { incidentVisibilitySql, type IncidentViewer } from '../incidents/incident-visibility';
import { IncidentRelationsService } from '../incidents/services/incident-relations.service';
import { lockInventory } from '../inventory/inventory-memory';
import { carryToApplication, carryToRecord } from '../inventory/inventory-type-change';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { releaseOrphanedManagedDocuments } from '../knowledge/integrated-document-orphans';
import { BUDGET_NATURES, naturesAnd } from '../spend/budget-nature';
import { defaultVulnerabilityAlerts, OPERATING_SYSTEM_CATALOG_KEYS } from '../vulnerabilities/vulnerability-alerts';
import { readVulnerabilitySettings } from '../vulnerabilities/vulnerability-settings.service';
import { openRowSql, vulnerabilityCountsEnabled } from '../vulnerabilities/vulnerability-reach-counts';
import { catalogFamilyForTenant } from './catalog/catalog-releases';
import { TechnologyCatalogService } from './catalog/technology-catalog.service';
import { isActiveHostingType, isCloudHostingType, resolveHostingType } from './hosting-type';
import { everyKind, isSoftwareKind, kindAnd, namespaceOf, RECORD_KINDS, SOFTWARE_KINDS, softwareReference, type RecordKind, type SoftwareKind } from './software-kind';
import { sameProduct } from './same-product';
import { mergeSoftware, planMerge, takeRecord, takesAddress } from './software-merge';
import { TechnologiesService } from './technologies.service';
import { lockTechnologyMatching, TechnologyCpeEvents } from './technology-cpe-events';
import { assetInServiceSql } from './technology-reach.service';
import { readSoftware, resolveVersionLabel, UUID_RE, type TechnologyRow } from './technology-rows';

/** The modules whose counts the caller may read in the preview (`null` otherwise, as the Relations tab). */
export type TypeChangeAccess = { contracts: boolean; budget_lines: boolean; projects: boolean; incidents: boolean };

export type TypeChangeOpts = {
  manager: EntityManager;
  tenantId: string;
  userId?: string | null;
  access?: TypeChangeAccess;
  incidentViewer?: IncidentViewer;
  /** The caller may turn an application into something else: an application made here can be undone. Yes when left out. */
  mayDeleteApplications?: boolean;
  audit?: AuditSourceOptions;
};

/** A record to change: a technology or a utility by its id or reference, an application by its id or `APP-n`. */
export type TypeChangeItem = { kind: SoftwareKind; id: string };
/** A record to change, with its own family: the one it takes as a technology, or takes back as a utility. */
export type AskedItem = TypeChangeItem & { family?: string };
/** `application`: the one a record alone joins, which follows the same product already, whatever its name (the duplicate its page shows). */
export type TypeChangeBody = { to?: unknown; items?: unknown; family?: unknown; application?: unknown };
type Asked = { to: SoftwareKind; items: AskedItem[]; family: string | null; application: string | null };

/** Why a record keeps its type. */
export type TypeChangeRefusalReason =
  | 'not_found'
  | 'same_type'
  | 'operating_system'
  | 'declared_by'
  | 'name_taken'
  | 'application_follows'
  | 'catalog_taken'
  | 'interfaces'
  | 'middleware'
  | 'suite_components'
  | 'interface_bindings'
  | 'hidden_links'
  | 'invalid_fields'
  | 'missing_files'
  | 'family_required'
  | 'other';

export type TypeChangeRefusal = { reason: TypeChangeRefusalReason; count: number; fields?: string[]; files?: string[]; message?: string };

/** What a record holds beside its software, counted; `null` for a module the caller cannot read. */
type Counts = Record<string, number | null>;

export type TypeChangePreview = TypeChangeItem & {
  reference: string | null;
  name: string | null;
  /** The name of the new record, when it is another one: that of the software the application follows. */
  new_name: string | null;
  /** The application that is there already: the record becomes its software, or one with it, instead of a new application. */
  joins: { id: string; reference: string | null; name: string } | null;
  /** What the record adds to the software `joins` follows already, the same product; null when it follows none. */
  adds: { versions: number; servers: number } | null;
  /** The other applications of the selection that are the same software: they become one record together. */
  joined_with: Array<{ id: string; reference: string | null; name: string }>;
  /** Stays on the software, whatever its type. `applications`: the others that go on naming it. */
  kept: { versions: number; servers: number; vulnerabilities: number | null; applications: number };
  /** Stays in the database without showing on the new record, and comes back with the former type. */
  hidden: Counts;
  /** Goes to the new record. */
  moved: Counts;
  /**
   * Goes with the application. Of a technology that becomes one: `replacement_of`, the technologies it was to replace. Of one that
   * becomes one with the software of an application, too: `history`, `decisions` (the application had taken others) and `former_reference`
   * (its address leads nowhere any more, with what only the record said).
   */
  lost: Counts;
  /** Stays, without its application: its managed documents, released unfiled. */
  unlinked: { managed_documents: number };
  /** The deployments the application is created with. */
  deployments: number;
  to_complete: string[];
  /** The family the technology takes when none is given; null when one must be chosen. */
  family: string | null;
  /** Code of the tenant's hosting types the technology takes. */
  hosting_type: string | null;
  /** Null for a new application: its number is given when it is created. */
  new_reference: string | null;
  refusals: TypeChangeRefusal[];
  /** Changing back gives the record back. Not when an application goes. */
  undoable: boolean;
};

export type ChangedRecord = TypeChangeItem & {
  reference: string | null;
  name: string;
  from: TypeChangeItem & { reference: string | null };
};

/**
 * The storage keys of a change: the copies made under the new record, and the originals that no
 * other record names. Once the transaction has committed the originals go; otherwise the copies do.
 */
export type TypeChangeFiles = { copies: string[]; originals: string[] };

export type TypeChangeResult = {
  changed: ChangedRecord[];
  refused: Array<TypeChangeItem & { reference: string | null; name: string | null; refusals: TypeChangeRefusal[] }>;
  /** The bodies that take the change back, one per former type; empty when nothing can be undone. */
  undo: Array<{ to: SoftwareKind; items: AskedItem[] }>;
};

type ApplicationRow = {
  id: string; name: string; sequential_id: string | null; editor: string | null; description: string | null; notes: string | null;
  lifecycle: string | null; cyber_criticality: string | null; recovery_wave: string | null; rto_minutes: number | null;
  rpo_minutes: number | null; predecessor_id: string | null; support_notes: string | null; hosting_model: string | null; version: string | null;
};
/** The row of a software, with the reference its former record had. */
type SoftwareRow = TechnologyRow & { former_reference: string | null };
type ApplicationSubject = {
  kind: 'application'; app: ApplicationRow; software: SoftwareRow | null;
  /** The software is the record another application of the same change has just become: this one joins it. */
  joins?: true;
};
type Subject = ApplicationSubject | { kind: RecordKind; row: SoftwareRow };

/** A refusal found while writing. */
class TypeChangeRefused extends Error {
  constructor(readonly refusals: TypeChangeRefusal[]) {
    super(refusals.map(({ reason }) => reason).join(', '));
  }
}

const ITEMS_MAX = 200;
const FULL_ACCESS: TypeChangeAccess = { contracts: true, budget_lines: true, projects: true, incidents: true };
/** What a utility does not show of a technology (`/utilities`). */
const GOVERNANCE = ['owners', 'support_contacts', 'contracts', 'budget_lines', 'projects', 'links', 'attachments'] as const;
const APPLICATION_REFUSALS = ['interfaces', 'middleware', 'suite_components', 'interface_bindings', 'name_taken', 'catalog_taken'] as const;

/** A server assignment that becomes an installation: its instance is enabled (as the deductions of `technology-reach.service.ts`). */
const ACTIVE_INSTANCE = `i.status = 'enabled' AND (i.disabled_at IS NULL OR i.disabled_at > now())`;

/**
 * The servers of the application `$2` (tenant `$1`) its software is on: the effective servers
 * (`effectiveAssignmentsSql`) of its enabled instances (`active` true) or of the others, clusters
 * excluded. An application on a cluster gives its members in service, as a technology's servers are the
 * assets it is installed on, clusters excluded (`technology-reach.service.ts`). One row per server. The
 * installation, the preview counts and the hosting type read this set.
 */
const applicationServersSql = (active: boolean) => `SELECT DISTINCT ex.asset_id
    FROM (${effectiveAssignmentsSql({ tenant: '$1', applications: 'ARRAY[$2::uuid]' })}) ex
    JOIN app_instances i ON i.tenant_id = $1 AND i.id = ex.app_instance_id
    JOIN assets sa ON sa.tenant_id = $1 AND sa.id = ex.asset_id AND sa.is_cluster IS NOT TRUE
   WHERE ${active ? ACTIVE_INSTANCE : `NOT (${ACTIVE_INSTANCE})`}`;

/**
 * The support contacts a technology takes: one row per contact of the tenant (the composite key
 * of `technology_support_contacts` refuses another tenant's), the first role given kept, trimmed.
 * Parameters `$1` tenant, `$2` application.
 */
const SUPPORT_CONTACTS_KEPT = `SELECT DISTINCT ON (l.contact_id) l.contact_id, NULLIF(btrim(coalesce(l.role, '')), '') AS role, l.created_at
    FROM application_support_contacts l
    JOIN contacts c ON c.tenant_id = l.tenant_id AND c.id = l.contact_id
   WHERE l.tenant_id = $1 AND l.application_id = $2
   ORDER BY l.contact_id, l.created_at, l.id`;

/** The servers in service the software `$2` (tenant `$1`) is recorded on, clusters included: the deployments of its application. */
const SOFTWARE_SERVERS = `SELECT DISTINCT sa.id, sa.environment, sa.is_cluster
    FROM asset_technologies at JOIN assets sa ON sa.tenant_id = $1 AND sa.id = at.asset_id AND ${assetInServiceSql('sa')}
   WHERE at.tenant_id = $1 AND at.technology_id = $2`;

/**
 * Changes what a software is: a technology, a utility or an application (`software-kind.ts`), one or
 * several records at once.
 *
 * - Technology and utility: the same row, another `kind`. Nothing is erased: what a utility does not
 *   show stays and comes back.
 * - To an application: the application is created by its own service, the row becomes the software it
 *   follows with its versions, its servers, its vulnerabilities and their decisions, and the rest of
 *   the record moves to the application. One deployment per environment of its servers. An application
 *   that has its name already takes it instead: it keeps its own fields, and gains the deployments it
 *   lacks. When it follows the same product already, the two software become one (`software-merge.ts`).
 * - From an application (the former conversion): its tracked software becomes the record, or one is
 *   created; the links are copied to it, the servers of its enabled instances receive it, the
 *   application is deleted by its own service and its managed documents are released unfiled. Several
 *   applications that are one software become one record; one alone leaves it to the others, which
 *   declare it.
 *
 * What the import of the inventories holds of the software follows it (`inventory-type-change.ts`).
 *
 * The change runs in the caller's transaction, each record under its savepoint: a refused one says why
 * and does not stop the others. Undoing is the same change, the other way. Files are copied before; the
 * caller settles them after the transaction (`settleFiles`).
 */
@Injectable()
export class SoftwareTypeChangeService {
  private readonly logger = new Logger(SoftwareTypeChangeService.name);

  constructor(
    private readonly technologies: TechnologiesService,
    private readonly applications: ApplicationsService,
    private readonly applicationsDelete: ApplicationsDeleteService,
    private readonly deployments: AppInstancesService,
    private readonly assignments: AppAssetAssignmentsService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly itOps: ItOpsSettingsService,
    private readonly incidents: IncidentRelationsService,
    private readonly catalog: TechnologyCatalogService,
    @Optional() private readonly cpeEvents?: TechnologyCpeEvents,
  ) {}

  /** What the change does to each record: nothing is written. */
  async preview(body: TypeChangeBody, opts: TypeChangeOpts): Promise<{ to: SoftwareKind; items: TypeChangePreview[] }> {
    const asked = this.bodyOf(body);
    const { to, items } = asked;
    const previews: TypeChangePreview[] = [];
    const sharing = new Map<string, TypeChangePreview[]>();
    for (const item of items) {
      const subject = await this.subjectOf(item, opts, false);
      const preview = subject ? await this.previewOf(subject, askedFor(asked, item), opts) : this.notFound(item);
      previews.push(preview);
      if (subject?.kind !== 'application' || !subject.software || preview.refusals.length > 0) continue;
      sharing.set(subject.software.id, [...(sharing.get(subject.software.id) ?? []), preview]);
    }
    for (const together of sharing.values()) {
      for (const preview of together) {
        preview.joined_with = together.filter((other) => other !== preview).map(({ id, reference, name }) => ({ id, reference, name: name! }));
        preview.kept.applications -= preview.joined_with.length;
      }
    }
    return { to, items: previews };
  }

  /** Changes the records that can be, and says why the others cannot. */
  async change(body: TypeChangeBody, opts: TypeChangeOpts): Promise<TypeChangeResult & { files: TypeChangeFiles }> {
    const asked = this.bodyOf(body);
    const { to, items } = asked;
    const { manager: mg, tenantId } = opts;
    // What the import holds changes too: no reading runs meanwhile.
    await lockInventory(mg, tenantId);
    // The lock the creation of an application takes on the workspace: taken first, never raised later.
    await mg.query('SELECT id FROM tenants WHERE id = $1 FOR NO KEY UPDATE', [tenantId]);
    const shared = await this.lock(asked, opts);
    /** The records the software of this change have become. */
    const become = new Set<string>();
    const files: TypeChangeFiles = { copies: [], originals: [] };
    const result: TypeChangeResult = { changed: [], refused: [], undo: [] };
    for (const item of items) {
      const own: TypeChangeFiles = { copies: [], originals: [] };
      let subject: Subject | null = null;
      try {
        await withSavepoint(mg, async () => {
          subject = await this.subjectOf(item, opts, true);
          if (!subject) throw new TypeChangeRefused(this.notFound(item).refusals);
          const record = subject.kind === 'application' ? shared.get(subject.app.id) : undefined;
          if (subject.kind === 'application' && record && become.has(record)) subject = { ...subject, software: await this.readRow(record, [to], opts, true), joins: true };
          // Every count, whatever the caller reads: what moves is the whole set.
          const preview = await this.previewOf(subject, askedFor(asked, item), { ...opts, access: FULL_ACCESS, incidentViewer: { userId: null, isAdmin: true } });
          if (preview.to_complete.includes('family')) preview.refusals.push({ reason: 'family_required', count: 1 });
          if (preview.refusals.length) throw new TypeChangeRefused(preview.refusals);
          const changed = subject.kind === 'application'
            ? await this.fromApplication(subject, to as RecordKind, item.family ?? asked.family, preview, own, opts)
            : to === 'application'
              ? await this.toApplication(subject.row, preview, own, opts)
              : await this.withinRecords(subject.row, to, item.family ?? preview.family, opts);
          if (subject.kind === 'application') become.add(changed.id);
          result.changed.push(changed);
          if (preview.undoable) this.addUndo(result.undo, changed, subject.kind !== 'application' && to !== 'application' ? subject.row.family : null);
        });
        files.copies.push(...own.copies);
        files.originals.push(...own.originals);
      } catch (error) {
        // Back to before this record: its copies are unreferenced, its originals untouched.
        await this.removeKeys(own.copies);
        const refusals = refusalsOf(error);
        if (!refusals) {
          await this.removeKeys(files.copies);
          throw error;
        }
        result.refused.push({ kind: item.kind, id: item.id, ...labelOf(subject), refusals });
      }
    }
    return { ...result, files };
  }

  /**
   * After the transaction: the originals go once it has committed, the copies once it has not.
   * Best effort; whatever is left unreferenced is swept by the storage cleanup.
   */
  async settleFiles(files: TypeChangeFiles, committed: boolean): Promise<void> {
    await this.removeKeys(committed ? files.originals : files.copies);
  }

  // ==================== THE THREE WAYS ====================

  private async withinRecords(row: SoftwareRow, to: SoftwareKind, family: string | null, opts: TypeChangeOpts): Promise<ChangedRecord> {
    const after = await this.rewrite(row, to, { former_reference: row.former_reference, ...(family && family !== row.family ? { family } : {}) }, opts);
    return this.changedRecord({ kind: row.kind, id: row.id, reference: softwareReference(row.kind, row.item_number) }, after);
  }

  /** `joins`: the application that is there already; `adds`: it follows the same product, and the two become one. */
  private async toApplication(row: SoftwareRow, { joins, adds }: Pick<TypeChangePreview, 'joins' | 'adds'>, files: TypeChangeFiles, opts: TypeChangeOpts): Promise<ChangedRecord> {
    const { manager: mg, tenantId, userId = null, audit } = opts;
    const context = { manager: mg, tenantId, ...(audit ? { audit: { source: String(audit.source), sourceRef: audit.sourceRef ?? null } } : {}) };
    const reference = softwareReference(row.kind, row.item_number);
    const app = joins ? await this.readApplication(joins.id, opts, true) : await this.applications.create({
      name: row.name, editor: row.editor, description: row.description, notes: row.notes, support_notes: row.support_notes,
      lifecycle: row.lifecycle, cyber_criticality: row.cyber_criticality, recovery_wave: row.recovery_wave,
      rto_minutes: row.rto_minutes, rpo_minutes: row.rpo_minutes,
    } as Parameters<ApplicationsService['create']>[0], userId, context as Parameters<ApplicationsService['create']>[2]);
    const merge = { manager: mg, tenantId, userId, audit: this.audit, source: audit, cpeEvents: this.cpeEvents };
    const own = adds ? await this.readRow((await trackedSoftware(mg, tenantId, app.id))!.id, ['application'], opts, true) : null;
    // Its reference leads to the application from now on; one it had as an application before still does.
    if (!own) await this.rewrite(row, 'application', { former_reference: row.former_reference ?? reference }, opts);
    if (own) for (const id of [row.id, own.id].sort()) await lockTechnologyMatching(mg, tenantId, id);
    else if (joins) await this.followedBy(app as ApplicationRow, row.id, opts);
    else await mg.query(`INSERT INTO application_technologies (tenant_id, application_id, technology_id, source) VALUES ($1, $2, $3, 'manual')`, [tenantId, app.id, row.id]);
    await this.deploy(app.id, row.id, own?.id ?? null, opts);
    const catalogued = own ? await mergeSoftware(await planMerge(row, own, merge, true), row, own, app.id, merge) : false;
    await carryToApplication(mg, tenantId, row, app.id);
    await this.replacesNothing(row.id, opts);
    const params = [tenantId, app.id, row.id];
    const counts: Record<string, number> = {
      owners: await moved(mg, `INSERT INTO application_owners (tenant_id, application_id, user_id, owner_type)
         SELECT $1::uuid, $2::uuid, l.user_id, l.owner_type FROM technology_owners l WHERE l.tenant_id = $1 AND l.technology_id = $3 ON CONFLICT DO NOTHING`, params),
      support_contacts: await moved(mg, `INSERT INTO application_support_contacts (tenant_id, application_id, contact_id, role, created_at)
         SELECT $1::uuid, $2::uuid, l.contact_id, l.role, l.created_at FROM technology_support_contacts l WHERE l.tenant_id = $1 AND l.technology_id = $3 ON CONFLICT DO NOTHING`, params),
      contracts: await moved(mg, `INSERT INTO application_contracts (tenant_id, application_id, contract_id)
         SELECT $1::uuid, $2::uuid, l.contract_id FROM technology_contracts l WHERE l.tenant_id = $1 AND l.technology_id = $3 ON CONFLICT DO NOTHING`, params),
      budget_lines: await moved(mg, `INSERT INTO application_spend_items (tenant_id, application_id, spend_item_id)
         SELECT $1::uuid, $2::uuid, l.spend_item_id FROM technology_spend_items l
           JOIN spend_items s ON s.tenant_id = l.tenant_id AND s.id = l.spend_item_id${naturesAnd('s', BUDGET_NATURES)}
          WHERE l.tenant_id = $1 AND l.technology_id = $3 ON CONFLICT DO NOTHING`, params),
      projects: await moved(mg, `INSERT INTO application_projects (tenant_id, application_id, project_id)
         SELECT $1::uuid, $2::uuid, l.project_id FROM technology_projects l WHERE l.tenant_id = $1 AND l.technology_id = $3 ON CONFLICT DO NOTHING`, params),
      links: await moved(mg, `INSERT INTO application_links (tenant_id, application_id, description, url, created_at)
         SELECT $1::uuid, $2::uuid, l.description, l.url, l.created_at FROM technology_links l WHERE l.tenant_id = $1 AND l.technology_id = $3
            AND NOT EXISTS (SELECT 1 FROM application_links own WHERE own.tenant_id = $1 AND own.application_id = $2 AND own.url = l.url)`, params),
    };
    const incidentIds: Array<{ id: string }> = await mg.query(
      `INSERT INTO incident_applications (tenant_id, incident_id, application_id)
       SELECT $1::uuid, l.incident_id, $2::uuid FROM incident_technologies l WHERE l.tenant_id = $1 AND l.technology_id = $3
       ON CONFLICT DO NOTHING RETURNING incident_id AS id`, params);
    counts.incidents = incidentIds.length;
    counts.attachments = await this.moveAttachments('technology', row.id, 'application', app.id, files, opts);
    for (const table of ['owners', 'support_contacts', 'contracts', 'spend_items', 'projects', 'links']) {
      await mg.query(`DELETE FROM technology_${table} WHERE tenant_id = $1 AND technology_id = $2`, [tenantId, row.id]);
    }
    await mg.query(`DELETE FROM incident_technologies WHERE tenant_id = $1 AND technology_id = $2`, [tenantId, row.id]);
    if (own) await takeRecord(row, own, catalogued, merge);
    const created = { kind: 'application' as const, id: app.id, reference: app.sequential_id ?? null, name: app.name };
    await this.incidents.journalSoftwareTypeChange(
      incidentIds.map(({ id }) => id), { kind: row.kind, label: labelText(reference, row.name) }, { kind: 'application', label: labelText(created.reference, created.name) }, userId, { manager: mg, tenantId },
    );
    await this.audit.log(
      { table: 'applications', recordId: app.id, action: 'update', before: { kind: row.kind, reference }, after: { kind: 'application', reference: created.reference, moved: { ...counts, ...adds } }, userId, ...audit },
      { manager: mg },
    );
    return this.changedRecord({ kind: row.kind, id: row.id, reference }, { item_number: row.item_number, ...created });
  }

  /**
   * An application that was there takes the software: one line says so, where it declared it or not, and it is no longer said
   * to be developed in house. The version typed on it goes with the software when nothing else says one.
   */
  private async followedBy(app: ApplicationRow, softwareId: string, opts: TypeChangeOpts): Promise<void> {
    const { manager: mg, tenantId } = opts;
    const params = [tenantId, app.id, softwareId];
    await mg.query(
      `DELETE FROM application_technologies l WHERE l.tenant_id = $1 AND l.application_id = $2 AND l.technology_id = $3 AND l.id <> (
         SELECT f.id FROM application_technologies f WHERE f.tenant_id = $1 AND f.application_id = $2 AND f.technology_id = $3 ORDER BY f.created_at, f.id LIMIT 1)`, params);
    await mg.query(
      `INSERT INTO application_technologies (tenant_id, application_id, technology_id, source) SELECT $1::uuid, $2::uuid, $3::uuid, 'manual'
        WHERE NOT EXISTS (SELECT 1 FROM application_technologies l WHERE l.tenant_id = $1 AND l.application_id = $2 AND l.technology_id = $3)`, params);
    const inHouse: unknown[] = await mg.query(`WITH u AS (UPDATE applications SET in_house = false WHERE tenant_id = $1 AND id = $2 AND in_house RETURNING 1) SELECT * FROM u`, [tenantId, app.id]);
    if (inHouse.length > 0) {
      await this.audit.log({ table: 'applications', recordId: app.id, action: 'update', before: { in_house: true }, after: { in_house: false }, userId: opts.userId ?? null, ...opts.audit }, { manager: mg });
    }
    const said: unknown[] = await mg.query(
      `SELECT 1 FROM asset_technologies l WHERE l.tenant_id = $1 AND l.technology_id = $3 AND (l.technology_version_id IS NOT NULL OR l.installed_version IS NOT NULL)
       UNION ALL SELECT 1 FROM application_technologies l
        WHERE l.tenant_id = $1 AND l.application_id = $2 AND l.technology_id = $3 AND (l.technology_version_id IS NOT NULL OR l.installed_version IS NOT NULL) LIMIT 1`, params);
    if (said.length > 0 || !app.version?.trim()) return;
    const typed = await resolveVersionLabel(mg, tenantId, softwareId, app.version, { create: true, audit: { service: this.audit, userId: opts.userId ?? null, audit: opts.audit } });
    if (!typed) return;
    const onServers: unknown[] = await mg.query(
      `WITH u AS (UPDATE asset_technologies SET technology_version_id = $3 WHERE tenant_id = $1 AND technology_id = $2 RETURNING 1) SELECT * FROM u`, [tenantId, softwareId, typed.id]);
    if (onServers.length === 0) {
      await mg.query(`UPDATE application_technologies SET technology_version_id = $4 WHERE tenant_id = $1 AND application_id = $2 AND technology_id = $3`, [...params, typed.id]);
    }
  }

  private async fromApplication(
    { app, software, joins }: ApplicationSubject,
    to: RecordKind,
    family: string | null,
    preview: TypeChangePreview,
    files: TypeChangeFiles,
    opts: TypeChangeOpts,
  ): Promise<ChangedRecord> {
    const { manager: mg, tenantId, userId = null, audit } = opts;
    const reference = app.sequential_id || null;
    const own = {
      description: app.description, notes: app.notes, support_notes: app.support_notes, cyber_criticality: app.cyber_criticality,
      recovery_wave: app.recovery_wave, rto_minutes: app.rto_minutes, rpo_minutes: app.rpo_minutes,
    };
    const placed = { ...(family && to === 'technology' ? { family } : {}), hosting_type: preview.hosting_type! };
    const created = software ? null : await this.technologies.create({ name: app.name, editor: app.editor, ...own, lifecycle: app.lifecycle || undefined, ...placed },
      { manager: mg, tenantId, userId, audit, kind: to });
    const before = software ?? await this.readRow(created!.id, [to], opts);
    // The record says what the application said; what it is (name, published names) is the software's own,
    // and so is the description of the catalog when the application had none.
    const record = await this.rewrite(before, to, joins ? joinedValues(before, own)
      : { ...own, description: app.description?.trim() ? app.description : before.description, ...(app.lifecycle ? { lifecycle: app.lifecycle } : {}), ...placed, former_reference: reference ?? before.former_reference }, opts);
    // The version typed on the application is the only one known: it goes with the software, on its servers.
    const typed = await this.saysItsVersion(app, record.id, opts)
      ? await resolveVersionLabel(mg, tenantId, record.id, app.version!, { create: true, audit: { service: this.audit, userId, audit } })
      : null;
    if (typed && software) {
      await mg.query(
        `UPDATE asset_technologies l SET technology_version_id = $4 FROM (${applicationServersSql(true)}) s
          WHERE l.tenant_id = $1 AND l.technology_id = $3 AND l.asset_id = s.asset_id AND l.technology_version_id IS NULL AND l.installed_version IS NULL`, [tenantId, app.id, record.id, typed.id],
      );
    }

    const params = [tenantId, app.id, record.id];
    const counts = {
      owners: await moved(mg, `INSERT INTO technology_owners (tenant_id, technology_id, user_id, owner_type)
         SELECT DISTINCT $1::uuid, $3::uuid, o.user_id, o.owner_type FROM application_owners o
          WHERE o.tenant_id = $1 AND o.application_id = $2 AND o.owner_type IN ('business', 'it') ON CONFLICT DO NOTHING`, params),
      support_contacts: await moved(mg, `INSERT INTO technology_support_contacts (tenant_id, technology_id, contact_id, role, created_at)
         SELECT $1::uuid, $3::uuid, k.contact_id, k.role, k.created_at FROM (${SUPPORT_CONTACTS_KEPT}) k ON CONFLICT DO NOTHING`, params),
      contracts: await moved(mg, `INSERT INTO technology_contracts (tenant_id, technology_id, contract_id)
         SELECT DISTINCT $1::uuid, $3::uuid, l.contract_id FROM application_contracts l WHERE l.tenant_id = $1 AND l.application_id = $2 ON CONFLICT DO NOTHING`, params),
      // Both natures, as the technology's own links (`technologies-relations.service.ts`).
      budget_lines: await moved(mg, `INSERT INTO technology_spend_items (tenant_id, technology_id, spend_item_id)
         SELECT DISTINCT $1::uuid, $3::uuid, l.spend_item_id FROM application_spend_items l
           JOIN spend_items s ON s.tenant_id = l.tenant_id AND s.id = l.spend_item_id${naturesAnd('s', BUDGET_NATURES)}
          WHERE l.tenant_id = $1 AND l.application_id = $2 ON CONFLICT DO NOTHING`, params),
      projects: await moved(mg, `INSERT INTO technology_projects (tenant_id, technology_id, project_id)
         SELECT DISTINCT $1::uuid, $3::uuid, l.project_id FROM application_projects l WHERE l.tenant_id = $1 AND l.application_id = $2 ON CONFLICT DO NOTHING`, params),
      links: await moved(mg, `INSERT INTO technology_links (tenant_id, technology_id, description, url, created_at)
         SELECT $1::uuid, $3::uuid, l.description, l.url, l.created_at FROM application_links l
          WHERE l.tenant_id = $1 AND l.application_id = $2 AND btrim(coalesce(l.url, '')) <> ''`, params),
      attachments: 0,
      incidents: 0,
      // A server that has the software keeps its links; the others take the version the application says without a server.
      servers: await moved(mg, `INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, installed_version, notes, source)
         SELECT $1::uuid, s.asset_id, $3::uuid, COALESCE($5::uuid, l.technology_version_id), l.installed_version, $4::text, 'manual'
           FROM (${applicationServersSql(true)}) s
           LEFT JOIN application_technologies l ON l.tenant_id = $1 AND l.application_id = $2 AND l.technology_id = $3
          WHERE NOT EXISTS (SELECT 1 FROM asset_technologies held WHERE held.tenant_id = $1 AND held.asset_id = s.asset_id AND held.technology_id = $3)
         ON CONFLICT ON CONSTRAINT asset_technologies_key DO NOTHING`, [...params, `Converted from ${reference ?? app.name}`, typed?.id ?? null]),
      managed_documents: 0,
    };
    const incidentIds: Array<{ id: string }> = await mg.query(
      `INSERT INTO incident_technologies (tenant_id, incident_id, technology_id)
       SELECT DISTINCT $1::uuid, l.incident_id, $3::uuid FROM incident_applications l WHERE l.tenant_id = $1 AND l.application_id = $2
       ON CONFLICT DO NOTHING RETURNING incident_id AS id`, params);
    counts.incidents = incidentIds.length;
    counts.attachments = await this.moveAttachments('application', app.id, 'technology', record.id, files, opts);
    const newReference = softwareReference(to, record.item_number);
    await this.incidents.journalSoftwareTypeChange(
      incidentIds.map(({ id }) => id), { kind: 'application', label: labelText(reference, app.name) }, { kind: to, label: labelText(newReference, record.name) }, userId, { manager: mg, tenantId },
    );
    // The applications that go on declaring it follow no software any more: the lines of the import are the record's.
    const others: Array<{ id: string }> = await mg.query(
      `SELECT application_id AS id FROM application_technologies WHERE tenant_id = $1 AND technology_id = $2 AND application_id <> $3`, [tenantId, record.id, app.id],
    );
    await carryToRecord(mg, tenantId, record.id, [app.id, ...others.map(({ id }) => id)]);
    // Its attachment rows are gone already: the delete removes no file. Its managed documents stay,
    // released once the application is gone, unless the record holds all they said.
    const keepManagedDocuments = !(await this.holdsOnlyTheDescription(app.id, opts));
    await this.applicationsDelete.delete(app.id, { manager: mg, userId, keepManagedDocuments });
    if (keepManagedDocuments) {
      counts.managed_documents = (await releaseOrphanedManagedDocuments(mg, tenantId, {
        only: { type: 'applications', id: app.id }, userId, sourceRef: 'software-type-change',
      })).length;
    }
    await this.audit.log(
      { table: 'technologies', recordId: record.id, action: 'update', before: null, after: { converted_from_application: { id: app.id, reference, name: app.name }, moved: counts }, userId, ...audit },
      { manager: mg },
    );
    await this.audit.log(
      { table: 'applications', recordId: app.id, action: 'update', before: { kind: 'application', reference, name: app.name }, after: { kind: to, reference: newReference, name: record.name }, userId, ...audit },
      { manager: mg },
    );
    await this.cpeEvents?.emit({ manager: mg, tenantId, technologyId: record.id, products: [] });
    return this.changedRecord({ kind: 'application', id: app.id, reference }, record);
  }

  // ==================== WRITES ====================

  /**
   * The row under its new type, with the values given, its alerts at the default of the type unless a
   * person chose them, and one audit row that says both types and both references.
   */
  private async rewrite(row: SoftwareRow, kind: SoftwareKind, values: Record<string, unknown>, opts: TypeChangeOpts): Promise<SoftwareRow> {
    const { manager: mg, tenantId, userId = null, audit } = opts;
    if (typeof values.family === 'string') await this.assertFamily(values.family, opts);
    const { hostingTypes } = await this.itOps.getSettings(tenantId, { manager: mg });
    const next = { ...row, ...values } as SoftwareRow;
    const written: Record<string, unknown> = {
      ...values,
      kind,
      ...(row.vulnerability_alerts_chosen ? {} : {
        vulnerability_alerts: defaultVulnerabilityAlerts({
          kind, utilitiesAlert: kind === 'utility' && (await readVulnerabilitySettings(mg, tenantId)).utilities_alert,
          family: next.family, catalogKey: next.catalog_key, cloudService: isCloudHostingType(hostingTypes, next.hosting_type),
        }),
      }),
    };
    const columns = Object.keys(written);
    await mg.query(
      `UPDATE technologies SET ${columns.map((column, i) => `${column} = $${i + 3}`).join(', ')} WHERE tenant_id = $1${kindAnd(null, [row.kind])} AND id = $2`,
      [tenantId, row.id, ...Object.values(written)],
    );
    const after = await this.readRow(row.id, [kind], opts);
    const said = (value: SoftwareRow) => ({ ...value, reference: softwareReference(value.kind, value.item_number) });
    await this.audit.log({ table: 'technologies', recordId: row.id, action: 'update', before: said(row), after: said(after), userId, ...audit }, { manager: mg });
    // Which of its links count changes with the type: it is matched again.
    await this.cpeEvents?.emit({ manager: mg, tenantId, technologyId: row.id, products: [] });
    return after;
  }

  /** An application replaces no technology: those that named this one as their replacement name none. */
  private async replacesNothing(technologyId: string, { manager: mg, tenantId, userId = null, audit }: TypeChangeOpts): Promise<void> {
    const emptied: Array<{ id: string }> = await mg.query(
      `WITH u AS (UPDATE technologies SET replaced_by_id = NULL WHERE tenant_id = $1 AND replaced_by_id = $2${everyKind('no record names a replacement that has none')} RETURNING id) SELECT id FROM u ORDER BY id`,
      [tenantId, technologyId],
    );
    await this.audit.logMany(emptied.map(({ id }) => (
      { table: 'technologies', recordId: id, action: 'update', before: { replaced_by_id: technologyId }, after: { replaced_by_id: null }, userId, ...audit })), { manager: mg });
  }

  /**
   * The servers that carry the software and that the application is not on yet, the clusters first: their members in service come with
   * them. `followed`: the software it follows already; where another application that follows it too is, that one is meant.
   */
  private missingServers(applicationId: string | null, softwareId: string, followed: string | null, { manager: mg, tenantId }: TypeChangeOpts): Promise<Array<{ id: string; environment: string; is_cluster: boolean | null; instance_id: string | null }>> {
    return mg.query(
      `SELECT s.*, (SELECT i.id FROM app_instances i WHERE i.tenant_id = $1 AND i.application_id = $3::uuid AND i.environment = s.environment AND ${ACTIVE_INSTANCE}
                     ORDER BY i.created_at, i.id LIMIT 1) AS instance_id
         FROM (${SOFTWARE_SERVERS}) s WHERE s.id NOT IN (${softwareServersSql('$1',
           `ARRAY(SELECT $3::uuid UNION SELECT f.application_id FROM application_technologies f WHERE f.tenant_id = $1 AND f.technology_id = $4::uuid)`)})
        ORDER BY s.is_cluster DESC NULLS LAST, s.id`, [tenantId, softwareId, applicationId, followed]);
  }

  /**
   * One deployment per environment of the servers that carry the software, each on its servers, as the import writes them.
   * An application that was there keeps those it has: a server it is not on joins the one of its environment.
   */
  private async deploy(applicationId: string, softwareId: string, followed: string | null, opts: TypeChangeOpts): Promise<void> {
    const { manager: mg, tenantId, userId = null } = opts;
    const servers = await this.missingServers(applicationId, softwareId, followed, opts);
    if (servers.length === 0) return;
    const { serverRoles } = await this.itOps.getSettings(tenantId, { manager: mg });
    const role = (serverRoles.find(({ code }) => code === 'app') ?? serverRoles[0])?.code;
    if (!role) throw new BadRequestException('Add a server role in the settings first.');
    const instances = new Map<string, string>();
    for (const environment of Array.from(new Set(servers.map((server) => server.environment))).sort()) {
      const held = servers.find((server) => server.environment === environment)!.instance_id;
      instances.set(environment, held ?? (await this.deployments.create(applicationId, { environment }, userId, { manager: mg, tenantId })).id);
    }
    for (const server of servers) {
      const instanceId = instances.get(server.environment)!;
      const [held] = server.is_cluster ? [] : await mg.query(
        `SELECT 1 FROM (${effectiveAssignmentsSql({ tenant: '$1', instances: 'ARRAY[$2::uuid]', assets: 'ARRAY[$3::uuid]' })}) ex LIMIT 1`, [tenantId, instanceId, server.id]);
      if (!held) await this.assignments.create(instanceId, { asset_id: server.id, role }, userId, { manager: mg, tenantId } as Parameters<AppAssetAssignmentsService['create']>[3]);
    }
  }

  private attachmentsOf(mg: EntityManager, tenantId: string, side: 'application' | 'technology', id: string): Promise<Array<{
    id: string; original_filename: string; mime_type: string | null; size: number; storage_path: string; uploaded_at: Date;
  }>> {
    return mg.query(
      `SELECT id, original_filename, mime_type, size, storage_path, uploaded_at
         FROM ${side}_attachments WHERE tenant_id = $1 AND ${side}_id = $2 ORDER BY uploaded_at, id`,
      [tenantId, id],
    );
  }

  /**
   * Copies each attachment under the new record with a new stored name (as an upload), adds its row,
   * then removes the former rows. Keys are recorded in `files`: the copies, and the originals no
   * other record names. A file missing from storage refuses the change and names it.
   */
  private async moveAttachments(from: 'application' | 'technology', fromId: string, to: 'application' | 'technology', toId: string, files: TypeChangeFiles, opts: TypeChangeOpts): Promise<number> {
    const { manager: mg, tenantId } = opts;
    const rows = await this.attachmentsOf(mg, tenantId, from, fromId);
    for (const row of rows) {
      const { storedName, key } = newStoredFile([tenantId, to === 'application' ? 'applications' : 'technologies', toId], attachmentExtension(row.original_filename));
      const obj = await this.storage.getObjectStream(row.storage_path).catch((err: any) => {
        this.logger.warn(`Change of type: attachment ${row.id} unreadable: ${err?.message || 'Unknown error'}`);
        throw new TypeChangeRefused([{ reason: 'missing_files', count: 1, files: [row.original_filename] }]);
      });
      files.copies.push(key);
      await this.storage.putObject({
        key,
        body: obj.stream,
        contentType: obj.contentType || row.mime_type,
        contentLength: obj.contentLength ?? row.size,
        sse: 'AES256',
      });
      await mg.query(
        `INSERT INTO ${to}_attachments (tenant_id, ${to}_id, original_filename, stored_filename, mime_type, size, storage_path, uploaded_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [tenantId, toId, row.original_filename, storedName, row.mime_type, row.size ?? 0, key, row.uploaded_at],
      );
    }
    if (rows.length) {
      await mg.query(`DELETE FROM ${from}_attachments WHERE tenant_id = $1 AND ${from}_id = $2`, [tenantId, fromId]);
      // The rows first, then the check: a file another record names stays.
      files.originals.push(...await unreferencedPaths(mg, tenantId, [...new Set(rows.map((row) => row.storage_path))]));
    }
    return rows.length;
  }

  private async removeKeys(keys: string[]) {
    for (const key of keys) {
      try {
        await this.storage.deleteObject(key);
      } catch (err: any) {
        this.logger.warn(`Failed to delete storage object after a change of type: ${err?.message || 'Unknown error'}`);
      }
    }
  }

  /**
   * The application's only managed document is its description, never edited since it was created and
   * without a file: the new record holds its text, a copy left unfiled in Knowledge would say it twice.
   */
  private async holdsOnlyTheDescription(applicationId: string, opts: TypeChangeOpts): Promise<boolean> {
    const [row]: Array<{ only: boolean | null }> = await opts.manager.query(
      `SELECT bool_and(b.slot_key = 'overview' AND d.current_version_number <= 1 AND d.revision <= 1
                AND NOT EXISTS (SELECT 1 FROM document_attachments f WHERE f.tenant_id = $1 AND f.document_id = d.id)) AS only
         FROM integrated_document_bindings b JOIN documents d ON d.tenant_id = b.tenant_id AND d.id = b.document_id
        WHERE b.tenant_id = $1 AND b.source_entity_type = 'applications' AND b.source_entity_id = $2`,
      [opts.tenantId, applicationId],
    );
    return row?.only === true;
  }

  // ==================== READS ====================

  private bodyOf(body: TypeChangeBody): Asked {
    if (!isSoftwareKind(body?.to)) throw new BadRequestException(`to must be one of ${SOFTWARE_KINDS.join(', ')}.`);
    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) throw new BadRequestException('Choose at least one record.');
    if (items.length > ITEMS_MAX) throw new BadRequestException(`At most ${ITEMS_MAX} records at once.`);
    const seen = new Map<string, AskedItem>();
    const familyOf = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : null);
    for (const item of items) {
      if (!isSoftwareKind(item?.kind) || typeof item?.id !== 'string') throw new BadRequestException('Each record needs its kind and its id.');
      seen.set(`${item.kind}|${item.id.trim().toLowerCase()}`, { kind: item.kind, id: item.id.trim(), ...(familyOf(item.family) ? { family: familyOf(item.family)! } : {}) });
    }
    const family = familyOf(body.family);
    const application = typeof body.application === 'string' && body.application.trim() ? body.application.trim() : null;
    if (application && (body.to !== 'application' || seen.size !== 1)) throw new BadRequestException('Name an application for one record that becomes an application.');
    return { to: body.to, items: Array.from(seen.values()), family, application };
  }

  /** Every row the change writes, in one order: the applications, their instances, then the software. Returns the software each application follows. */
  private async lock({ items, to, application }: Asked, opts: TypeChangeOpts): Promise<Map<string, string>> {
    const { manager: mg, tenantId } = opts;
    const followed = new Map<string, string>();
    const applications: string[] = [];
    const software: string[] = [];
    for (const item of items) {
      const subject = await this.subjectOf(item, opts, false);
      if (subject?.kind === 'application') applications.push(subject.app.id);
      if (subject?.kind === 'application' && subject.software) followed.set(subject.app.id, subject.software.id);
      if (subject && subject.kind !== 'application' && to === 'application') applications.push(...(await this.applicationsOf(subject.row, application, opts)).map(({ id }) => id));
      if (subject) software.push(...(subject.kind === 'application' ? (subject.software ? [subject.software.id] : []) : [subject.row.id]));
    }
    await mg.query(`SELECT id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`, [tenantId, applications]);
    // Their instances too: an assignment or a binding written meanwhile waits, then fails on its key,
    // instead of going with the cascade unseen.
    await mg.query(`SELECT id FROM app_instances WHERE tenant_id = $1 AND application_id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`, [tenantId, applications]);
    // The software these applications follow is written too when a record becomes one with it: read now that they are held.
    await mg.query(
      `SELECT id FROM technologies WHERE tenant_id = $1${kindAnd(null, SOFTWARE_KINDS)} AND (id = ANY($2::uuid[]) OR kind = 'application' AND id IN (
         SELECT l.technology_id FROM application_technologies l WHERE l.tenant_id = $1 AND l.application_id = ANY($3::uuid[]))) ORDER BY id FOR NO KEY UPDATE`, [tenantId, software, applications]);
    return followed;
  }

  private async subjectOf(item: TypeChangeItem, opts: TypeChangeOpts, lock: boolean): Promise<Subject | null> {
    try {
      if (item.kind !== 'application') return { kind: item.kind, row: await this.readRow(item.id, [item.kind], opts, lock) };
      const app = await this.readApplication(item.id, opts, lock);
      const [tracked]: Array<{ id: string }> = await opts.manager.query(
        `SELECT t.id FROM application_technologies l JOIN technologies t ON t.tenant_id = l.tenant_id AND t.id = l.technology_id${kindAnd('t', ['application'])}
          WHERE l.tenant_id = $1 AND l.application_id = $2`, [opts.tenantId, app.id]);
      return { kind: 'application', app, software: tracked ? await this.readRow(tracked.id, ['application'], opts, lock) : null };
    } catch (error) {
      if (error instanceof NotFoundException) return null;
      throw error;
    }
  }

  private async readRow(id: string, kinds: readonly SoftwareKind[], opts: TypeChangeOpts, lock = false): Promise<SoftwareRow> {
    const row = await readSoftware(opts.manager, opts.tenantId, id, kinds, lock);
    const [{ former_reference }]: Array<{ former_reference: string | null }> = await opts.manager.query(
      `SELECT former_reference FROM technologies WHERE tenant_id = $1${kindAnd(null, kinds)} AND id = $2`, [opts.tenantId, row.id]);
    return { ...row, former_reference };
  }

  private async readApplication(idOrRef: string, opts: TypeChangeOpts, lock: boolean): Promise<ApplicationRow> {
    const id = String(idOrRef || '').trim();
    const by = UUID_RE.test(id) ? 'a.id = $2' : /^APP-\d+$/i.test(id) ? 'a.sequential_id = upper($2)' : null;
    if (!by) throw new NotFoundException('Application not found');
    const rows: ApplicationRow[] = await opts.manager.query(
      // The description is the application's document's text, else its seed (`application-description.ts`).
      `SELECT a.id, a.name, a.sequential_id, a.editor, ${applicationDescriptionSql('a')} AS description, a.notes, a.lifecycle, a.version,
              a.cyber_criticality, a.recovery_wave, a.rto_minutes, a.rpo_minutes, a.predecessor_id, a.support_notes, a.hosting_model
         FROM applications a WHERE a.tenant_id = $1 AND ${by}${lock ? ' FOR UPDATE OF a' : ''}`,
      [opts.tenantId, id],
    );
    if (!rows[0]) throw new NotFoundException('Application not found');
    return rows[0];
  }

  // ==================== PREVIEW ====================

  private notFound(item: TypeChangeItem): TypeChangePreview {
    return { ...emptyPreview({ kind: item.kind, id: item.id }), refusals: [{ reason: 'not_found', count: 1 }] };
  }

  private async previewOf(subject: Subject, { to, family, application }: Asked, opts: TypeChangeOpts): Promise<TypeChangePreview> {
    if (subject.kind === to) return { ...emptyPreview({ kind: subject.kind, id: idOf(subject) }), ...labelOf(subject), refusals: [{ reason: 'same_type', count: 1 }] };
    return subject.kind === 'application'
      ? this.previewOfApplication(subject, to as RecordKind, family, opts)
      : this.previewOfRecord(subject.row, to, family, application, opts);
  }

  /** A technology or a utility: every count in one statement. */
  private async previewOfRecord(row: SoftwareRow, to: SoftwareKind, family: string | null, application: string | null, opts: TypeChangeOpts): Promise<TypeChangePreview> {
    const { manager: mg, tenantId, access = FULL_ACCESS, incidentViewer = { userId: null, isAdmin: true } } = opts;
    const params: unknown[] = [tenantId, row.id];
    const visible = incidentVisibilitySql('inc', incidentViewer, params);
    const count = (table: string) => `(SELECT count(*)::int FROM ${table} l WHERE l.tenant_id = $1 AND l.technology_id = $2)`;
    const [found]: Array<Record<string, number>> = await mg.query(
      `SELECT ${count('technology_owners')} AS owners, ${count('technology_support_contacts')} AS support_contacts, ${count('technology_contracts')} AS contracts,
              ${count('technology_spend_items')} AS budget_lines, ${count('technology_projects')} AS projects, ${count('technology_links')} AS links,
              ${count('technology_attachments')} AS attachments,
              (SELECT count(*)::int FROM incident_technologies l JOIN incidents inc ON inc.tenant_id = l.tenant_id AND inc.id = l.incident_id
                WHERE l.tenant_id = $1 AND l.technology_id = $2${visible}) AS incidents,
              (SELECT count(*)::int FROM technologies r WHERE r.tenant_id = $1 AND r.replaced_by_id = $2${kindAnd('r', RECORD_KINDS)}) AS replacement_of`,
      params,
    );
    const n = (key: string) => Number(found?.[key] ?? 0);
    let kept = await this.keptOf(row.id, null, opts);
    const readable = this.readable(access, n);
    const links: Counts = Object.fromEntries(GOVERNANCE.map((key) => [key, readable(key)]));
    const familyTaken = to === 'technology' ? family ?? await this.familyOf(row, opts) : null;
    const refusals = await this.refusalsOfRow(row, to, row.name, opts);
    let joins: TypeChangePreview['joins'] = null;
    let adds: TypeChangePreview['adds'] = null;
    let own: SoftwareRow | null = null;
    const lost: Counts = to === 'application' && n('replacement_of') > 0 ? { replacement_of: n('replacement_of') } : {};
    let deployments = 0;
    if (to === 'application') {
      const [named, ...others] = await this.applicationsOf(row, application, opts);
      if (application && !named) {
        // Gone, or following nothing any more: the rest says nothing of it.
        refusals.splice(0, refusals.length, { reason: 'not_found', count: 1 });
      } else if (named && others.length > 0) {
        if (!refusals.some(({ reason }) => reason === 'name_taken')) refusals.push({ reason: 'name_taken', count: others.length + 1 });
      } else if (named?.follows) {
        // Said once: the name and the entry of the catalog are those of the software this application follows.
        refusals.splice(0, refusals.length, ...refusals.filter(({ reason }) => reason !== 'name_taken' && reason !== 'catalog_taken'));
        own = await this.readRow(named.follows, ['application'], opts);
        if (!sameProduct(row, own)) refusals.push({ reason: 'application_follows', count: 1 });
        else joins = { id: named.id, reference: named.reference, name: named.name };
      } else if (named) {
        joins = { id: named.id, reference: named.reference, name: named.name };
      }
      // It declared it: that line says which software it is from now on.
      if (joins && named.declares) kept.applications -= 1;
      if (kept.applications > 0 && (named || !application)) refusals.push({ reason: 'declared_by', count: kept.applications });
      if (joins && own) {
        const plan = await planMerge(row, own, { manager: mg, tenantId, userId: opts.userId ?? null });
        kept = { ...plan.kept, vulnerabilities: kept.vulnerabilities === null ? null : plan.kept.vulnerabilities, applications: kept.applications };
        adds = plan.added;
        Object.assign(lost, { history: 1, ...(plan.decisionsLost > 0 ? { decisions: plan.decisionsLost } : {}) },
          takesAddress(own) ? {} : { former_reference: 1, ...detailsOf(row), ...(row.notes?.trim() ? { notes: 1 } : {}) });
        if (plan.tooLong.length > 0) refusals.push({ reason: 'other', count: plan.tooLong.length, message: `The two notes of ${plan.tooLong.join(', ')} are too long together. Shorten one of them, then try again.` });
      }
      const servers = await this.missingServers(joins?.id ?? null, row.id, adds ? own!.id : null, opts);
      deployments = new Set(servers.filter(({ instance_id }) => !instance_id).map(({ environment }) => environment)).size;
      const hiddenLinks = await hiddenLineCount(mg, 'technology', row.id) + ((await hiddenContractCounts(mg, 'technology', [row.id])).get(row.id) ?? 0);
      if (hiddenLinks > 0) refusals.push({ reason: 'hidden_links', count: hiddenLinks });
      const missing = await this.missingFiles('technology', row.id, opts);
      if (missing.length) refusals.push({ reason: 'missing_files', count: missing.length, files: missing });
    }
    return {
      ...emptyPreview({ kind: row.kind, id: row.id }),
      reference: softwareReference(row.kind, row.item_number),
      name: row.name,
      joins,
      adds,
      kept,
      hidden: to === 'utility'
        ? { ...detailsOf(row), family: 1, hosting_type: 1, ...links }
        : to === 'application' && !lost.former_reference ? { ...(joins ? { ...detailsOf(row), ...(row.notes?.trim() ? { notes: 1 } : {}) } : {}), family: 1, hosting_type: 1, ...(row.replaced_by_id ? { replaced_by: 1 } : {}) } : {},
      moved: to === 'application' ? { ...links, incidents: readable('incidents') } : {},
      lost,
      deployments,
      to_complete: to === 'application' && !joins ? ['criticality', ...(n('owners') ? [] : ['owners']), 'companies'] : to === 'technology' && !familyTaken ? ['family'] : [],
      family: familyTaken,
      hosting_type: to === 'technology' ? row.hosting_type : null,
      new_reference: joins ? joins.reference : softwareReference(to, row.item_number),
      refusals,
      undoable: to !== 'application' || (!joins && opts.mayDeleteApplications !== false),
    };
  }

  /** An application: every count in one statement, each scoped by the tenant; incidents through the visibility rule. */
  private async previewOfApplication({ app, software }: ApplicationSubject, to: RecordKind, family: string | null, opts: TypeChangeOpts): Promise<TypeChangePreview> {
    const { manager: mg, tenantId, access = FULL_ACCESS, incidentViewer = { userId: null, isAdmin: true } } = opts;
    const name = software?.name ?? app.name;
    const params: unknown[] = [tenantId, app.id, name, app.predecessor_id, software?.id ?? null, software?.catalog_key ?? null];
    const visible = incidentVisibilitySql('inc', incidentViewer, params);
    const [row]: Array<Record<string, number>> = await mg.query(
      `WITH inst AS (SELECT id, status, disabled_at FROM app_instances WHERE tenant_id = $1 AND application_id = $2)
       SELECT
         (SELECT count(*)::int FROM interfaces i WHERE i.tenant_id = $1 AND (i.source_application_id = $2 OR i.target_application_id = $2)) AS interfaces,
         (SELECT count(DISTINCT m.interface_id)::int FROM interface_middleware_applications m WHERE m.tenant_id = $1 AND m.application_id = $2) AS middleware,
         (SELECT count(*)::int FROM application_suites s WHERE s.tenant_id = $1 AND s.suite_id = $2) AS suite_components,
         (SELECT count(*)::int FROM interface_bindings b
           WHERE b.tenant_id = $1 AND (b.source_instance_id IN (SELECT id FROM inst) OR b.target_instance_id IN (SELECT id FROM inst)
             OR b.id IN (SELECT c.binding_id FROM interface_jobs j JOIN interface_binding_jobs c ON c.tenant_id = j.tenant_id AND c.job_id = j.id
                          WHERE j.tenant_id = $1 AND j.runner_instance_id IN (SELECT id FROM inst)))) AS interface_bindings,
         (SELECT count(*)::int FROM technologies t WHERE t.tenant_id = $1${kindAnd('t', namespaceOf(to))} AND lower(btrim(t.name)) = lower(btrim($3)) AND t.id IS DISTINCT FROM $5::uuid) AS name_taken,
         (SELECT count(*)::int FROM technologies t WHERE t.tenant_id = $1${kindAnd('t', namespaceOf(to))} AND t.catalog_key = $6::text AND t.id IS DISTINCT FROM $5::uuid) AS catalog_taken,
         (SELECT count(DISTINCT (o.user_id, o.owner_type))::int FROM application_owners o
           WHERE o.tenant_id = $1 AND o.application_id = $2 AND o.owner_type IN ('business', 'it')) AS owners,
         (SELECT count(DISTINCT l.contract_id)::int FROM application_contracts l WHERE l.tenant_id = $1 AND l.application_id = $2) AS contracts,
         (SELECT count(DISTINCT l.spend_item_id)::int FROM application_spend_items l
            JOIN spend_items s ON s.tenant_id = l.tenant_id AND s.id = l.spend_item_id${naturesAnd('s', BUDGET_NATURES)}
           WHERE l.tenant_id = $1 AND l.application_id = $2) AS budget_lines,
         (SELECT count(DISTINCT l.project_id)::int FROM application_projects l WHERE l.tenant_id = $1 AND l.application_id = $2) AS projects,
         (SELECT count(*)::int FROM application_links l WHERE l.tenant_id = $1 AND l.application_id = $2 AND btrim(coalesce(l.url, '')) <> '') AS links,
         (SELECT count(*)::int FROM application_links l WHERE l.tenant_id = $1 AND l.application_id = $2 AND btrim(coalesce(l.url, '')) = '') AS links_without_url,
         (SELECT count(*)::int FROM application_attachments l WHERE l.tenant_id = $1 AND l.application_id = $2) AS attachments,
         (SELECT count(DISTINCT l.incident_id)::int FROM incident_applications l
            JOIN incidents inc ON inc.tenant_id = l.tenant_id AND inc.id = l.incident_id
           WHERE l.tenant_id = $1 AND l.application_id = $2${visible}) AS incidents,
         (SELECT count(*)::int FROM (${applicationServersSql(true)}) s) AS own_servers,
         (SELECT count(*)::int FROM (${applicationServersSql(false)} EXCEPT ${applicationServersSql(true)}) s
           WHERE NOT EXISTS (SELECT 1 FROM asset_technologies at WHERE at.tenant_id = $1 AND at.asset_id = s.asset_id AND at.technology_id = $5::uuid)) AS disabled_instance_servers,
         (SELECT count(*)::int FROM inst) AS instances,
         (SELECT count(*)::int FROM application_suites s WHERE s.tenant_id = $1 AND s.application_id = $2) AS suites,
         (SELECT count(*)::int FROM applications p WHERE p.tenant_id = $1 AND p.id = $4) AS predecessor,
         (SELECT count(*)::int FROM applications p WHERE p.tenant_id = $1 AND p.predecessor_id = $2) AS successors,
         (SELECT count(*)::int FROM application_data_residency l WHERE l.tenant_id = $1 AND l.application_id = $2) AS data_residency,
         (SELECT count(DISTINCT l.contact_id)::int FROM application_support_contacts l
            JOIN contacts c ON c.tenant_id = l.tenant_id AND c.id = l.contact_id
           WHERE l.tenant_id = $1 AND l.application_id = $2) AS support_contacts,
         (SELECT count(*)::int FROM application_companies l WHERE l.tenant_id = $1 AND l.application_id = $2
             AND NOT EXISTS (SELECT 1 FROM application_departments ad
               JOIN departments d ON d.tenant_id = ad.tenant_id AND d.id = ad.department_id
              WHERE ad.tenant_id = $1 AND ad.application_id = $2 AND d.company_id = l.company_id))
           + (SELECT count(*)::int FROM application_departments l WHERE l.tenant_id = $1 AND l.application_id = $2) AS audience,
         (SELECT count(*)::int FROM document_applications l WHERE l.tenant_id = $1 AND l.application_id = $2) AS knowledge_links,
         (SELECT count(*)::int FROM integrated_document_bindings b
           WHERE b.tenant_id = $1 AND b.source_entity_type = 'applications' AND b.source_entity_id = $2) AS managed_documents,
         (SELECT count(*)::int FROM task_applications l WHERE l.tenant_id = $1 AND l.application_id = $2) AS tasks,
         (SELECT count(*)::int FROM portfolio_request_applications l WHERE l.tenant_id = $1 AND l.application_id = $2) AS requests,
         (SELECT count(*)::int FROM application_business_processes l WHERE l.tenant_id = $1 AND l.application_id = $2) AS business_processes,
         (SELECT count(*)::int FROM application_sboms l WHERE l.tenant_id = $1 AND l.application_id = $2) AS containers,
         (SELECT count(*)::int FROM application_technologies l WHERE l.tenant_id = $1 AND l.application_id = $2 AND l.technology_id IS DISTINCT FROM $5::uuid) AS technologies`,
      params,
    );
    const n = (key: string) => Number(row?.[key] ?? 0);
    const refusals: TypeChangeRefusal[] = APPLICATION_REFUSALS.filter((reason) => n(reason) > 0).map((reason) => ({ reason, count: n(reason) }));
    if (software && to !== 'technology' && await this.isOperatingSystem(software, opts)) refusals.unshift({ reason: 'operating_system', count: 1 });
    // The delete of the application would drop the links to lines and contracts the person does not see.
    const hiddenLinks = await hiddenLineCount(mg, 'application', app.id) + ((await hiddenContractCounts(mg, 'application', [app.id])).get(app.id) ?? 0);
    if (hiddenLinks > 0) refusals.push({ reason: 'hidden_links', count: hiddenLinks });
    // A software that had a record keeps the family and the hosting type it had there.
    const placed = software?.former_reference ? software : null;
    const hostingType = placed ? placed.hosting_type : await this.hostingTypeOf(app, n('own_servers') > 0, opts);
    const fields = await this.invalidFields(app, name, opts, hostingType);
    if (fields.length) refusals.push({ reason: 'invalid_fields', count: fields.length, fields });
    const missing = await this.missingFiles('application', app.id, opts);
    if (missing.length) refusals.push({ reason: 'missing_files', count: missing.length, files: missing });
    const readable = this.readable(access, n);
    const own: Counts = Object.fromEntries(GOVERNANCE.map((key) => [key, readable(key)]));
    const familyTaken = family ?? placed?.family ?? null;
    const managed = n('managed_documents') > 0 && await this.holdsOnlyTheDescription(app.id, opts) ? 0 : n('managed_documents');
    return {
      ...emptyPreview({ kind: 'application', id: app.id }),
      reference: app.sequential_id || null,
      name: app.name,
      new_name: name === app.name ? null : name,
      kept: await this.keptOf(software?.id ?? null, app, opts),
      hidden: to === 'utility' ? { ...detailsOf(app), ...own } : {},
      moved: { ...(to === 'utility' ? {} : own), incidents: readable('incidents') },
      lost: Object.fromEntries(['instances', 'disabled_instance_servers', 'suites', 'predecessor', 'successors', 'data_residency', 'audience', 'links_without_url',
        'knowledge_links', 'tasks', 'requests', 'business_processes', 'containers', 'technologies'].map((key) => [key, n(key)])),
      unlinked: { managed_documents: managed },
      to_complete: to === 'technology' && !familyTaken ? ['family'] : [],
      family: to === 'technology' ? familyTaken : null,
      hosting_type: hostingType,
      new_reference: software ? softwareReference(to, software.item_number) : null,
      refusals,
      undoable: false,
    };
  }

  private readable(access: TypeChangeAccess, n: (key: string) => number) {
    return (key: string) => ((access as Record<string, boolean>)[key] === false ? null : n(key));
  }

  /** What stays on the software; `app`: the servers its application adds to it, and the version typed on it when nothing is tracked. */
  private async keptOf(softwareId: string | null, app: ApplicationRow | null, opts: TypeChangeOpts): Promise<TypeChangePreview['kept']> {
    const [row]: Array<Record<string, number>> = await opts.manager.query(
      `SELECT (SELECT count(*)::int FROM technology_versions v WHERE v.tenant_id = $1 AND v.technology_id = $3::uuid) AS versions,
              (SELECT count(DISTINCT x.asset_id)::int FROM (
                 SELECT at.asset_id FROM asset_technologies at WHERE at.tenant_id = $1 AND at.technology_id = $3::uuid
                 UNION ALL ${applicationServersSql(true)}) x) AS servers,
              (SELECT count(DISTINCT tv.cve_id)::int FROM technology_vulnerabilities tv WHERE tv.tenant_id = $1 AND tv.technology_id = $3::uuid AND ${openRowSql('tv')}) AS vulnerabilities,
              (SELECT count(DISTINCT l.application_id)::int FROM application_technologies l
                WHERE l.tenant_id = $1 AND l.technology_id = $3::uuid AND l.application_id IS DISTINCT FROM $2::uuid) AS applications,
              (SELECT count(*)::int FROM technology_versions v WHERE v.tenant_id = $1 AND v.technology_id = $3::uuid AND lower(v.label) = lower(btrim($4::text))) AS known`,
      [opts.tenantId, app?.id ?? null, softwareId, app?.version ?? null],
    );
    return {
      versions: Number(row.versions) + (app && Number(row.known) === 0 && await this.saysItsVersion(app, softwareId, opts) ? 1 : 0),
      servers: Number(row.servers),
      vulnerabilities: vulnerabilityCountsEnabled() ? Number(row.vulnerabilities) : null,
      applications: Number(row.applications),
    };
  }

  /** Whether the version typed on the application is the only one known: neither its servers nor the application itself say one of the software. */
  private async saysItsVersion(app: ApplicationRow, softwareId: string | null, opts: TypeChangeOpts): Promise<boolean> {
    if (!app.version?.trim()) return false;
    const said: unknown[] = await opts.manager.query(
      `SELECT 1 FROM asset_technologies l JOIN (${applicationServersSql(true)}) s ON s.asset_id = l.asset_id
        WHERE l.tenant_id = $1 AND l.technology_id = $3::uuid AND (l.technology_version_id IS NOT NULL OR l.installed_version IS NOT NULL)
       UNION ALL
       SELECT 1 FROM application_technologies l
        WHERE l.tenant_id = $1 AND l.application_id = $2 AND l.technology_id = $3::uuid AND (l.technology_version_id IS NOT NULL OR l.installed_version IS NOT NULL) LIMIT 1`,
      [opts.tenantId, app.id, softwareId],
    );
    return said.length === 0;
  }

  /** What refuses a technology or a utility whatever the way: an operating system, a name or a catalog entry taken where it goes. */
  private async refusalsOfRow(row: SoftwareRow, to: SoftwareKind, name: string, opts: TypeChangeOpts): Promise<TypeChangeRefusal[]> {
    const refusals: TypeChangeRefusal[] = [];
    if (to !== 'technology' && await this.isOperatingSystem(row, opts)) refusals.push({ reason: 'operating_system', count: 1 });
    const [taken]: Array<{ names: number; entries: number }> = await opts.manager.query(
      `SELECT count(*) FILTER (WHERE lower(btrim(name)) = lower(btrim($3)))::int AS names, count(*) FILTER (WHERE catalog_key = $4::text)::int AS entries
         FROM technologies WHERE tenant_id = $1${kindAnd(null, namespaceOf(to))} AND id <> $2`,
      [opts.tenantId, row.id, name, row.catalog_key],
    );
    if (Number(taken.names) > 0) refusals.push({ reason: 'name_taken', count: Number(taken.names) });
    else if (Number(taken.entries) > 0) refusals.push({ reason: 'catalog_taken', count: Number(taken.entries) });
    return refusals;
  }

  private async isOperatingSystem(row: SoftwareRow, opts: TypeChangeOpts): Promise<boolean> {
    if (row.family === 'operating_system' || (row.catalog_key && OPERATING_SYSTEM_CATALOG_KEYS.has(row.catalog_key))) return true;
    const marked: unknown[] = await opts.manager.query(
      `SELECT 1 FROM asset_technologies WHERE tenant_id = $1 AND technology_id = $2 AND is_operating_system LIMIT 1`, [opts.tenantId, row.id]);
    return marked.length > 0;
  }

  /**
   * The applications this record may join: `asked`, else those that have its name, else the only one that follows the software whose name
   * or entry of the catalog it has. `follows`: the software it follows; `declares`: this record, among its technologies.
   */
  private applicationsOf(row: SoftwareRow, asked: string | null, opts: TypeChangeOpts): Promise<Array<{ id: string; reference: string | null; name: string; follows: string | null; declares: boolean }>> {
    return opts.manager.query(
      `WITH known AS (
         SELECT a.id, a.sequential_id AS reference, a.name, lower(btrim(a.name)) = lower(btrim($2)) AS named, f.id AS follows,
                (lower(btrim(f.name)) = lower(btrim($2)) OR f.catalog_key = $4::text) IS TRUE AS same,
                EXISTS (SELECT 1 FROM application_technologies l WHERE l.tenant_id = $1 AND l.application_id = a.id AND l.technology_id = $3) AS declares
           FROM applications a
           LEFT JOIN LATERAL (SELECT t.id, t.name, t.catalog_key FROM application_technologies l
                                JOIN technologies t ON t.tenant_id = l.tenant_id AND t.id = l.technology_id${kindAnd('t', ['application'])}
                               WHERE l.tenant_id = $1 AND l.application_id = a.id ORDER BY l.created_at, l.id LIMIT 1) f ON true
          WHERE a.tenant_id = $1 AND (lower(btrim(a.name)) = lower(btrim($2)) OR a.id::text = lower($5::text) OR a.id IN (
                SELECT l.application_id FROM application_technologies l JOIN technologies t ON t.tenant_id = l.tenant_id AND t.id = l.technology_id${kindAnd('t', ['application'])}
                 WHERE l.tenant_id = $1 AND (lower(btrim(t.name)) = lower(btrim($2)) OR t.catalog_key = $4::text))))
       SELECT id, reference, name, follows, declares FROM known k
        WHERE CASE WHEN $5::text IS NOT NULL THEN k.id::text = lower($5::text) AND k.follows IS NOT NULL
                   ELSE k.named OR k.same AND NOT EXISTS (SELECT 1 FROM known o WHERE o.id <> k.id AND (o.named OR o.same)) END
        ORDER BY id`, [opts.tenantId, row.name, row.id, row.catalog_key, asked]);
  }

  /** The family of a utility: its own, else that of its entry of the catalog. Null when nobody gave it one: a record typed by hand starts with `other`. */
  private async familyOf(row: SoftwareRow, opts: TypeChangeOpts): Promise<string | null> {
    if (row.family && row.family !== 'other') return row.family;
    const entry = row.catalog_key ? this.catalog.shippedProduct(row.catalog_key) : undefined;
    return entry ? catalogFamilyForTenant(entry.family, (await this.itOps.getSettings(opts.tenantId, { manager: opts.manager })).technologyFamilies) : null;
  }

  private async assertFamily(family: string, opts: TypeChangeOpts): Promise<void> {
    const settings = await this.itOps.getSettings(opts.tenantId, { manager: opts.manager });
    if (!(settings.technologyFamilies ?? []).some((item) => item.code === family)) throw new TypeChangeRefused([{ reason: 'invalid_fields', count: 1, fields: ['family'] }]);
  }

  /**
   * The fields the technology would refuse (`TechnologiesService.validate`): lengths, catalog
   * codes that left the catalogs, recovery times out of range.
   */
  private async invalidFields(app: ApplicationRow, name: string, opts: TypeChangeOpts, hostingType: string): Promise<string[]> {
    const out: string[] = [];
    const tooLong = (value: string | null, max: number) => value != null && String(value).trim().length > max;
    if (!String(name ?? '').trim() || tooLong(name, 200)) out.push('name');
    if (tooLong(app.editor, 200)) out.push('editor');
    if (tooLong(app.description, 20000)) out.push('description');
    if (tooLong(app.notes, 20000)) out.push('notes');
    if (tooLong(app.support_notes, 20000)) out.push('support_notes');
    const [{ n: longRoles }]: Array<{ n: number }> = await opts.manager.query(
      `SELECT count(*)::int AS n FROM (${SUPPORT_CONTACTS_KEPT}) k WHERE char_length(k.role) > 200`,
      [opts.tenantId, app.id],
    );
    if (Number(longRoles) > 0) out.push('support_contact_roles');
    const settings: any = await this.itOps.getSettings(opts.tenantId, { manager: opts.manager });
    const known = (list: Array<{ code: string }> | undefined, value: string | null) =>
      value == null || value === '' || (list ?? []).some((item) => item.code === String(value).trim().toLowerCase());
    if (!known(settings.lifecycleStates, app.lifecycle)) out.push('lifecycle');
    if (!known(settings.cyberCriticalityLevels, app.cyber_criticality)) out.push('cyber_criticality');
    if (!known(settings.recoveryWaves, app.recovery_wave)) out.push('recovery_wave');
    // A catalog without any hosting type in use leaves none to give (`resolveHostingType`).
    if (!isActiveHostingType(settings.hostingTypes, hostingType)) out.push('hosting_type');
    const inRange = (value: number | null, min: number) => value == null || (Number.isInteger(Number(value)) && Number(value) >= min && Number(value) <= 5256000);
    if (!inRange(app.rto_minutes, 1)) out.push('rto_minutes');
    if (!inRange(app.rpo_minutes, 0)) out.push('rpo_minutes');
    return out;
  }

  /** The attachments whose object is missing from storage, by file name. */
  private async missingFiles(side: 'application' | 'technology', id: string, opts: TypeChangeOpts): Promise<string[]> {
    const missing: string[] = [];
    for (const row of await this.attachmentsOf(opts.manager, opts.tenantId, side, id)) {
      const head = await this.storage.headObject(row.storage_path).catch(() => null);
      if (!head) missing.push(row.original_filename);
    }
    return missing;
  }

  /**
   * The hosting type the record takes. With servers (`applicationServersSql`, which it will carry):
   * the type of their sites the tenant's catalog has (the one with the most servers), else on
   * premises. Without: the application's hosting model when the catalog has it (`on_premise` is
   * `on_prem`; a deprecated field no screen shows, so it never overrides the servers), else SaaS.
   * Only types in use count; the fallbacks go through `resolveHostingType`.
   */
  private async hostingTypeOf(app: ApplicationRow, hasServers: boolean, opts: TypeChangeOpts): Promise<string> {
    const { manager: mg, tenantId } = opts;
    const settings = await this.itOps.getSettings(tenantId, { manager: mg });
    if (hasServers) {
      const sites: Array<{ code: string }> = await mg.query(
        `SELECT l.hosting_type AS code
           FROM (${applicationServersSql(true)}) s
           JOIN assets a ON a.tenant_id = $1 AND a.id = s.asset_id
           JOIN locations l ON l.tenant_id = $1 AND l.id = a.location_id
          GROUP BY l.hosting_type
          ORDER BY count(DISTINCT a.id) DESC, l.hosting_type`,
        [tenantId, app.id],
      );
      const site = sites.find((row) => isActiveHostingType(settings.hostingTypes, row.code));
      return site ? site.code : resolveHostingType(settings.hostingTypes, 'on_prem');
    }
    const model = app.hosting_model === 'on_premise' ? 'on_prem' : app.hosting_model;
    if (isActiveHostingType(settings.hostingTypes, model)) return model!;
    return resolveHostingType(settings.hostingTypes, 'saas');
  }

  private changedRecord(from: ChangedRecord['from'], after: { kind: SoftwareKind; id: string; name: string; item_number: number; reference?: string | null }): ChangedRecord {
    return { kind: after.kind, id: after.id, reference: after.kind === 'application' ? after.reference ?? null : softwareReference(after.kind, after.item_number), name: after.name, from };
  }

  /** `family`: the one the record had, which it takes back. */
  private addUndo(undo: TypeChangeResult['undo'], changed: ChangedRecord, family: string | null) {
    const item: AskedItem = { kind: changed.kind, id: changed.id, ...(family ? { family } : {}) };
    const group = undo.find(({ to }) => to === changed.from.kind);
    if (group) group.items.push(item);
    else undo.push({ to: changed.from.kind, items: [item] });
  }
}

/** What is asked of one record: its own family before the one given for all. */
const askedFor = (asked: Asked, { family }: AskedItem): Asked => (family ? { ...asked, family } : asked);

const idOf = (subject: Subject) => (subject.kind === 'application' ? subject.app.id : subject.row.id);

function labelOf(subject: Subject | null): { reference: string | null; name: string | null } {
  if (!subject) return { reference: null, name: null };
  return subject.kind === 'application'
    ? { reference: subject.app.sequential_id, name: subject.app.name }
    : { reference: softwareReference(subject.kind, subject.row.item_number), name: subject.row.name };
}

/** What an application adds to the record another one has just become: its texts after those there, and the rest where the record says nothing. */
function joinedValues(record: SoftwareRow, own: Pick<ApplicationRow, 'description' | 'notes' | 'support_notes' | 'cyber_criticality' | 'recovery_wave' | 'rto_minutes' | 'rpo_minutes'>): Record<string, unknown> {
  const text = (key: 'description' | 'notes' | 'support_notes') => {
    const [there, added] = [record[key]?.trim() ?? '', own[key]?.trim() ?? ''];
    const both = !added || there.includes(added) ? there : there ? `${there}\n\n${added}` : added;
    if (both.length > 20000) throw new TypeChangeRefused([{ reason: 'invalid_fields', count: 1, fields: [key] }]);
    return both || null;
  };
  return {
    former_reference: record.former_reference, description: text('description'), notes: text('notes'), support_notes: text('support_notes'),
    cyber_criticality: record.cyber_criticality ?? own.cyber_criticality, recovery_wave: record.recovery_wave ?? own.recovery_wave,
    rto_minutes: record.rto_minutes ?? own.rto_minutes, rpo_minutes: record.rpo_minutes ?? own.rpo_minutes,
  };
}

const labelText = (reference: string | null, name: string) => (reference ? `${reference} ${name}` : name);

/** The fields a technology shows and a utility does not, for those that hold something. */
function detailsOf(row: Pick<ApplicationRow, 'description' | 'cyber_criticality' | 'recovery_wave' | 'rto_minutes' | 'rpo_minutes' | 'support_notes'>): Counts {
  return {
    ...(row.description?.trim() ? { description: 1 } : {}),
    ...(row.cyber_criticality ? { criticality: 1 } : {}),
    ...(row.recovery_wave || row.rto_minutes != null || row.rpo_minutes != null ? { recovery: 1 } : {}),
    ...(row.support_notes?.trim() ? { support_notes: 1 } : {}),
  };
}

function emptyPreview(item: TypeChangeItem): TypeChangePreview {
  return {
    ...item, reference: null, name: null, new_name: null, joins: null, adds: null, joined_with: [], kept: { versions: 0, servers: 0, vulnerabilities: null, applications: 0 }, hidden: {}, moved: {}, lost: {},
    unlinked: { managed_documents: 0 }, deployments: 0, to_complete: [], family: null, hosting_type: null, new_reference: null, refusals: [], undoable: false,
  };
}

/** What a record that could not change answers; null for a failure of ours, which stops the whole change. */
function refusalsOf(error: unknown): TypeChangeRefusal[] | null {
  if (error instanceof TypeChangeRefused) return error.refusals;
  if (!(error instanceof HttpException) || error.getStatus() >= 500) return null;
  const body = error.getResponse();
  const said = typeof body === 'string' ? body : (body as { message?: unknown }).message;
  return [{ reason: 'other', count: 1, message: String(said ?? error.message) }];
}

/** The rows an INSERT … SELECT wrote. */
async function moved(mg: EntityManager, insert: string, params: unknown[]): Promise<number> {
  const [{ n }]: Array<{ n: number }> = await mg.query(`WITH c AS (${insert} RETURNING 1) SELECT count(*)::int AS n FROM c`, params);
  return Number(n) || 0;
}
