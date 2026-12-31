import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { lockTechnologyMatching, TechnologyCpeEvents } from './technology-cpe-events';
import type { EntityManager } from 'typeorm';
import { effectiveAssignmentsSql } from '../app-asset-assignments/effective-assignments';
import { AuditService, type AuditEntry, type AuditSourceOptions } from '../audit/audit.service';
import { applicationParticipantCondition, type ParticipationAccessScope } from '../auth/business-contributor-scope';
import { businessProcessDescendantsSql, businessProcessPathSql } from '../business-processes/business-process-tree';
import { languageOf, type CsvLanguage } from '../common/csv-sheet';
import { writeListExport, type ListExportFile } from '../common/csv/list-export';
import type { ExportFileFormat } from '../common/xlsx/format';
import { MANUAL_PROVENANCE, numberFromInventory, provenanceParams, type LinkProvenance } from '../common/link-provenance';
import { textSortKey } from '../common/list-sort';
import { withSavepoint } from '../common/savepoint.util';
import { shippedLabelIn } from '../it-ops-settings/catalog-shipped-labels';
import type { CatalogTranslations } from '../it-ops-settings/catalog-codes';
import { catalogFromMetadata } from '../it-ops-settings/classification-catalog';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { installedVersionFollows, installedVersionKept, installedVersionOf, versionChangeLabels, type VersionPrefixes } from './installed-version';
import { operatingSystemLabelSql } from './operating-system-codes';
import { assetInServiceSql, inServiceSql, TechnologyReachService, type ReachDeployment, type ReachedAsset, type ReachingTechnology } from './technology-reach.service';
import { deploymentLabelText, deploymentRefs, readDeploymentDesignations, type DeploymentRef } from '../app-instances/deployment-designation';
import { matchVersionLabel } from './version-label-match';
import { versionOrderSql } from './version-order';
import { readSoftware, readTechnology, resolveVersionLabel, UUID_RE, versionOfInput, type VersionAuditOptions } from './technology-rows';
import { everyKind, RECORD_KINDS, softwareReference, SOFTWARE_KINDS, type SoftwareKind } from './software-kind';
import { applicationsOfSoftware } from './software-applications';

export type LinkOpts = {
  manager: EntityManager;
  tenantId: string;
  userId?: string | null;
  /** The audit row's source: the screen leaves it out (`user`), Plaid names its preview. */
  audit?: AuditSourceOptions;
  /** What the links are of: a technology or a utility when left out. The software of an application is always named. */
  kind?: SoftwareKind;
};

const trackedKinds = (opts: Pick<LinkOpts, 'kind'>): readonly SoftwareKind[] => (opts.kind ? [opts.kind] : RECORD_KINDS);

/**
 * `keepExistingProvenance`: an existing link keeps its source, reference and observation date.
 * The link-file import sets it. The screens omit it, so rewriting a link there still makes it manual.
 * The provenance says who gave the exact number: a number written on a link no person wrote
 * (another source than `manual`) takes the provenance of the write all the same.
 */
/**
 * `clearNotes`, `clearInstalledVersion`: the existing link's notes, or its exact number, are cleared
 * (an import's `-`, D21 of 26.11.9), the value given being none.
 */
export type LinkWriteOptions = { keepExistingProvenance?: boolean; clearNotes?: boolean; clearInstalledVersion?: boolean };

/**
 * What a caller may see of the applications: none (`null`: no `applications` read right), or all
 * of them, or, for a Business Contributor, those of its participation scope.
 */
export type ApplicationsReach = { scope?: ParticipationAccessScope } | null;

/** What a person types for a link. The provenance is not in it: the routes write manual links. */
export type LinkInput = {
  technology_version_id?: unknown;
  version_label?: unknown;
  /** The label is found case aside only, never by a prefix (`versionOfInput`): an import's own say. */
  version_label_as_written?: unknown;
  /** The exact number installed (`13.2.9`), the version being a branch (`13.2`): `installed-version.ts`. */
  installed_version?: unknown;
  notes?: unknown;
};

/** What a link write puts on the row beside its version. */
type LinkValues = { notes: string | null; installedVersion: string | null };

type LinkSide = 'asset' | 'application';

/**
 * A server an application is deployed on (the effective assignments of its instances,
 * `effectiveAssignmentsSql`: a cluster and its members in service), in service, with the
 * environments of those instances and the roles it holds there.
 */
export type DeploymentServer = {
  asset_id: string;
  name: string;
  asset_reference: string | null;
  environments: string[];
  /** The deployments it runs, production first, each with its label's pieces (an environment may hold several). */
  deployments: DeploymentRef[];
  roles: string[];
};

/** A declaration of an application removed by a link write, with what an undo puts back. */
export type RemovedDeclaration = {
  id: string;
  application_id: string;
  technology_version_id: string | null;
  installed_version: string | null;
  notes: string | null;
  source: string;
  source_ref: string | null;
};

/** At most this many servers in one declaration (the deployments of one application). */
const SERVERS_MAX = 200;

export const NOTES_MAX = 2000;
/** The note of a vulnerability row (`VulnerabilitiesService`). */
export const FINDING_NOTE_MAX = 4000;

type ApplicationsCsvCopy = {
  headers: string[];
  declared: string;
  hosted: string;
  unknown: string;
  yes: string;
  no: string;
  /** Application environments (`app_instances.environment`), as the screen writes them (`it:enums.environment`). */
  environments: Record<string, string>;
  /** A shared deployment in its label, when its environment holds several. */
  allCompanies: string;
};

/** The environment cell of a hosted row: the environment, or the deployment's label when its environment holds several. */
function deploymentCell(item: { deployment: ReachDeployment | null; environment: string | null }, environment: string, allCompanies: string): string {
  return item.deployment ? deploymentLabelText({ ...item.deployment, environment: item.environment ?? '' }, environment, allCompanies) : environment;
}

/** The words of the Applications export, the screen's (`workspace.technology.applications` in the `it` locale files). */
/** The sheet of the Applications tab's workbook. */
const APPLICATIONS_SHEET: Record<CsvLanguage, string> = { en: 'Applications', fr: 'Applications', de: 'Anwendungen', es: 'Aplicaciones' };

const APPLICATIONS_CSV_COPY: Record<CsvLanguage, ApplicationsCsvCopy> = {
  en: {
    headers: ['Reference', 'Application', 'Link', 'Environment', 'Server', 'Installed on', 'Version', 'Exact version', 'Criticality', 'External', 'IT owners', 'Notes'],
    declared: 'Declared', hosted: 'Hosted', unknown: 'Version unknown', yes: 'Yes', no: 'No',
    environments: { prod: 'Prod', pre_prod: 'Pre-prod', qa: 'QA', test: 'Test', dev: 'Dev', sandbox: 'Sandbox' },
    allCompanies: 'all companies',
  },
  fr: {
    headers: ['Référence', 'Application', 'Lien', 'Environnement', 'Serveur', 'Installée sur', 'Version', 'Version exacte', 'Criticité', 'Externe', 'Responsables IT', 'Notes'],
    declared: 'Déclarée', hosted: 'Hébergée', unknown: 'Version inconnue', yes: 'Oui', no: 'Non',
    environments: { prod: 'Prod', pre_prod: 'Pré-prod', qa: 'QA', test: 'Test', dev: 'Dev', sandbox: 'Bac à sable' },
    allCompanies: 'toutes les sociétés',
  },
  de: {
    headers: ['Referenz', 'Anwendung', 'Verknüpfung', 'Umgebung', 'Server', 'Installiert auf', 'Version', 'Genaue Version', 'Kritikalität', 'Extern', 'IT-Verantwortliche', 'Notizen'],
    declared: 'Deklariert', hosted: 'Gehostet', unknown: 'Version unbekannt', yes: 'Ja', no: 'Nein',
    environments: { prod: 'Prod', pre_prod: 'Pre-Prod', qa: 'QA', test: 'Test', dev: 'Dev', sandbox: 'Sandbox' },
    allCompanies: 'alle Unternehmen',
  },
  es: {
    headers: ['Referencia', 'Aplicación', 'Vínculo', 'Entorno', 'Servidor', 'Instalada en', 'Versión', 'Versión exacta', 'Criticidad', 'Externa', 'Responsables de TI', 'Notas'],
    declared: 'Declarada', hosted: 'Alojada', unknown: 'Versión desconocida', yes: 'Sí', no: 'No',
    environments: { prod: 'Prod', pre_prod: 'Pre-prod', qa: 'QA', test: 'Test', dev: 'Dev', sandbox: 'Sandbox' },
    allCompanies: 'todas las empresas',
  },
};

/**
 * A catalog value as the screen shows it in `language`: the tenant's translation, else the shipped
 * translation while the tenant keeps the shipped label or a former shipped label, else the tenant's label.
 */
function catalogLabelIn(list: string, option: { code: string; label: string; translations?: CatalogTranslations }, language: CsvLanguage): string {
  const translated = option.translations?.[language]?.label;
  if (translated) return translated;
  return shippedLabelIn(list, option, language) ?? option.label;
}

function notesOf(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (text.length > NOTES_MAX) throw new BadRequestException(`Notes are longer than ${NOTES_MAX} characters.`);
  return text || null;
}

/**
 * The notes of two links that become one: the kept link's, then the moved one's, the same text once.
 * The separator is one a one-line field keeps.
 */
export function mergedNotes(kept: string | null, moved: string | null): string | null {
  const texts = [kept, moved].map((text) => text?.trim()).filter((text): text is string => !!text);
  return Array.from(new Set(texts)).join(' · ') || null;
}

/** Introduces, in the notes, the exact number the kept link of two does not take. */
export const OTHER_EXACT_VERSION: Record<CsvLanguage, string> = {
  en: 'Other exact version:', fr: 'Autre version exacte :', de: 'Weitere genaue Version:', es: 'Otra versión exacta:',
};

type MergedSide = { notes: string | null; installed_version: string | null };

/**
 * The notes of the link kept of two: both notes, then, when the two say different exact numbers, the
 * one that leaves with its link (`said` introduces it): the field of the link holds one.
 */
export function notesKept(kept: MergedSide, moved: MergedSide, said: string): string | null {
  const other = kept.installed_version && moved.installed_version && kept.installed_version !== moved.installed_version
    ? `${said} ${moved.installed_version}`
    : null;
  return mergedNotes(mergedNotes(kept.notes, moved.notes), other);
}

/** What a body gives a link beside its version. */
function linkValuesOf(body: LinkInput | undefined): LinkValues {
  return { notes: notesOf(body?.notes), installedVersion: installedVersionOf(body?.installed_version) };
}

/** The exact numbers of several carriers, each once (a cluster whose members differ), null without one. */
function numbersOf(rows: Array<{ installed_version: string | null }>): string | null {
  return Array.from(new Set(rows.map((row) => row.installed_version).filter((number): number is string => !!number)))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).join(', ') || null;
}

function uuidOrThrow(value: unknown, message: string): string {
  const id = String(value ?? '').trim().toLowerCase();
  if (!UUID_RE.test(id)) throw new BadRequestException(message);
  return id;
}

/**
 * The links of the technology layer: technologies installed on assets (`asset_technologies`),
 * technologies an application depends on (`application_technologies`) and business processes of
 * an application (`application_business_processes`). Read from either side, with what the graph
 * deduces (`TechnologyReachService`). A write locks the technology's row first (FOR NO KEY UPDATE),
 * so two writes on one technology run one after the other; it is idempotent (ON CONFLICT on the
 * NULLS NOT DISTINCT key) and audited on the link table, `recordId` the technology. The routes write
 * manual links; another provenance (`common/link-provenance.ts`) is a parameter of the services, for
 * imports, the assistant and agents. A manual write of an existing link makes it manual again.
 * Applications show only to a caller who reads them, within a Business Contributor's scope.
 */
@Injectable()
export class TechnologyLinksService {
  constructor(
    private readonly audit: AuditService,
    private readonly reach: TechnologyReachService,
    private readonly itOps: ItOpsSettingsService,
    @Optional() private readonly cpeEvents?: TechnologyCpeEvents,
  ) {}

  /** A link changed: the technology is matched again with the vulnerabilities, after the commit (lot T6b). */
  private linksChanged(mg: EntityManager, tenantId: string, technologyId: string) {
    return this.cpeEvents?.emit({ manager: mg, tenantId, technologyId, products: [] });
  }

  /** The audit row of a link write, with the source Plaid names and the screen leaves out. */
  private auditEntry<T extends AuditEntry>(entry: T, opts: LinkOpts): T {
    return opts.audit
      ? { ...entry, source: opts.audit.source, sourceRef: opts.audit.sourceRef ?? null }
      : entry;
  }

  /** The audit options of a version created on the way (`resolveVersionLabel`). */
  private versionAudit(opts: LinkOpts): VersionAuditOptions {
    return { service: this.audit, userId: opts.userId ?? null, audit: opts.audit };
  }

  // ==================== ASSETS ====================

  /**
   * The servers of a technology: installed (with the link, one row per link) and carried through
   * the graph, one row per asset and version with every asset that carries it (`via_assets`, by
   * name; `via_asset_id` and `via_asset_name` the first): a cluster is one row per version, whatever
   * the number of its members that carry it (K2-1). Clusters stay listed here, with `is_cluster`;
   * the counters leave them out. `through_host`: a carried row every path of which crosses a
   * `contains` edge (the VMs of a host the technology is installed on), shown apart. A link to a
   * retired asset stays listed, to be seen and removed, with `asset_status`; it takes no part in the
   * deductions.
   */
  async assetsOfTechnology(idOrRef: string, opts: LinkOpts) {
    const { manager: mg, tenantId } = opts;
    const tech = await readSoftware(mg, tenantId, idOrRef, trackedKinds(opts));
    const retired: ReachedAsset[] = await mg.query(
      `SELECT at.technology_id, at.asset_id, NULL::uuid AS via_asset_id, at.technology_version_id, at.installed_version, at.id AS link_id, at.source, 0 AS depth,
              false AS through_host
         FROM asset_technologies at
         JOIN assets a ON a.tenant_id = $1 AND a.id = at.asset_id AND NOT (${assetInServiceSql('a')})
        WHERE at.tenant_id = $1 AND at.technology_id = $2`,
      [tenantId, tech.id],
    );
    const all = [...await this.reach.assetsOfTechnologies(mg, tenantId, [tech.id]), ...retired.map((r) => ({ ...r, depth: 0 }))];
    const assets = await this.assetLabels(mg, tenantId, all.flatMap((r) => [r.asset_id, r.via_asset_id]));
    const versions = await this.versionLabels(mg, tenantId, all.map((r) => r.technology_version_id));
    const notes = await this.linkNotes(mg, tenantId, 'asset', all.map((r) => r.link_id));
    // The carried rows of one asset and version become one, with their carriers by name.
    const installed = all.filter((r) => !r.via_asset_id).map((r) => ({ ...r, via: [] as ReachedAsset[] }));
    const carried = new Map<string, ReachedAsset & { via: ReachedAsset[] }>();
    for (const r of all.filter((row) => !!row.via_asset_id)) {
      const key = `${r.asset_id}|${r.technology_version_id ?? ''}`;
      const entry = carried.get(key);
      if (!entry) carried.set(key, { ...r, via: [r] });
      else {
        entry.via.push(r);
        entry.depth = Math.min(entry.depth, r.depth);
        // A path without `contains` from any carrier makes the row plain.
        entry.through_host = entry.through_host && r.through_host;
      }
    }
    const viaRef = (id: string) => ({ id, name: assets.get(id)?.name ?? null, reference: assets.get(id)?.asset_reference ?? null });
    const byName = (a: { id: string; name: string | null }, b: { id: string; name: string | null }) =>
      String(a.name ?? '').localeCompare(String(b.name ?? ''), 'en', { sensitivity: 'base' }) || a.id.localeCompare(b.id);
    const reached = [...installed, ...Array.from(carried.values())].map((r) => {
      const viaAssets = r.via.map((v) => viaRef(v.via_asset_id!)).sort(byName);
      // The first carrier names the provenance of the row, as `via`.
      const first = r.via.find((v) => v.via_asset_id === viaAssets[0]?.id);
      return {
        ...r, via_asset_id: viaAssets[0]?.id ?? null, via_assets: viaAssets, source: first?.source ?? r.source,
        installed_version: r.via.length ? numbersOf(r.via) : r.installed_version,
      };
    });
    const items = reached.map((r) => {
      const asset = assets.get(r.asset_id);
      return {
        link_id: r.link_id,
        kind: r.via_asset_id ? 'carried' as const : 'installed' as const,
        asset_id: r.asset_id,
        asset_name: asset?.name ?? null,
        asset_reference: asset?.asset_reference ?? null,
        asset_kind: asset?.kind ?? null,
        asset_status: asset?.status ?? null,
        is_cluster: asset?.is_cluster ?? false,
        environment: asset?.environment ?? null,
        operating_system: asset?.operating_system ?? null,
        operating_system_label: asset?.operating_system ?? null,
        via_asset_id: r.via_asset_id,
        via_asset_name: r.via_asset_id ? assets.get(r.via_asset_id)?.name ?? null : null,
        via_assets: r.via_assets,
        technology_version_id: r.technology_version_id,
        version_label: r.technology_version_id ? versions.get(r.technology_version_id) ?? null : null,
        installed_version: r.installed_version,
        notes: r.link_id ? notes.get(r.link_id) ?? null : null,
        source: r.source,
        depth: r.depth,
        through_host: !!r.via_asset_id && r.through_host === true,
      };
    });
    items.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'installed' ? -1 : 1)
      || String(a.asset_name ?? '').localeCompare(String(b.asset_name ?? ''), 'en', { sensitivity: 'base' })
      || String(a.version_label ?? '').localeCompare(String(b.version_label ?? '')));
    return { items };
  }

  /**
   * The technologies of an asset: installed on it (removable) and carried to it (with `via`). A
   * retired asset carries nothing: it lists its own links only, to be seen and removed. The utilities
   * and the software of the applications are there too: `technology.kind` tells them, and `software_of`
   * names the applications a software is there, among those `applications` lets the caller read.
   */
  async technologiesOfAsset(assetId: string, opts: LinkOpts, applications: ApplicationsReach = null) {
    const { manager: mg, tenantId } = opts;
    const asset = await this.readAsset(mg, tenantId, assetId);
    const retired: ReachingTechnology[] = await mg.query(
      `SELECT at.asset_id AS subject_id, at.technology_id, 'installed' AS kind, at.technology_version_id, at.installed_version,
              NULL::text AS environment, NULL::uuid AS asset_id, NULL::uuid AS via_asset_id, at.id AS link_id, at.source,
              at.is_operating_system
         FROM asset_technologies at
         JOIN assets a ON a.tenant_id = $1 AND a.id = at.asset_id AND NOT (${assetInServiceSql('a')})
        WHERE at.tenant_id = $1 AND at.asset_id = $2`,
      [tenantId, asset.id],
    );
    const rows = [...await this.reach.technologiesOfAssets(mg, tenantId, [asset.id]), ...retired];
    const items = await this.presentReaching(mg, tenantId, rows, 'asset');
    const softwareOf = await applicationsOfSoftware(mg, tenantId, items.map((item) => (
      { software: item.technology_id, servers: item.kind === 'installed' ? [asset.id] : (item.via_assets ?? []).map(({ id }) => id) })), applications);
    return { items: items.map((item, at) => ({ ...item, software_of: softwareOf[at] })) };
  }

  /**
   * Install the technology on an asset, with a version (id, or a label resolved and created when
   * missing) or none. Writing an existing link changes its notes, its exact number and its
   * provenance only. `keepExistingProvenance` leaves that provenance: omitted or equal values write
   * nothing, and different ones replace those values only.
   */
  async addAssetLink(
    idOrRef: string,
    assetId: string,
    body: LinkInput,
    opts: LinkOpts,
    provenance: LinkProvenance = MANUAL_PROVENANCE,
    write: LinkWriteOptions = {},
  ) {
    const { manager: mg, tenantId } = opts;
    const tech = await readSoftware(mg, tenantId, idOrRef, trackedKinds(opts), true);
    const asset = await this.readAsset(mg, tenantId, assetId);
    const versionId = await versionOfInput(mg, tenantId, tech.id, body ?? {}, this.versionAudit(opts));
    return this.upsertLink('asset', tech.id, asset.id, versionId, linkValuesOf(body), provenance, opts, write);
  }

  /** Change the version, the exact number or the notes of an installed link: a person wrote it, it becomes manual. */
  async updateAssetLink(idOrRef: string, linkId: string, body: LinkInput, opts: LinkOpts) {
    return this.updateLink('asset', idOrRef, linkId, body, opts);
  }

  async removeAssetLink(idOrRef: string, linkId: string, opts: LinkOpts) {
    const { manager: mg, tenantId } = opts;
    const tech = await readSoftware(mg, tenantId, idOrRef, trackedKinds(opts), true);
    return this.deleteLinkRow('asset', tech.id, linkId, opts);
  }

  /** From the asset's side: the link must be one of this asset. */
  async removeAssetLinkOfAsset(assetId: string, linkId: string, opts: LinkOpts) {
    const { manager: mg, tenantId } = opts;
    const asset = await this.readAsset(mg, tenantId, assetId);
    const id = uuidOrThrow(linkId, 'Link not found.');
    const rows: Array<{ technology_id: string }> = await mg.query(
      `SELECT technology_id FROM asset_technologies WHERE tenant_id = $1 AND asset_id = $2 AND id = $3`,
      [tenantId, asset.id, id],
    );
    if (!rows[0]) return { ok: true, changed: false };
    await readSoftware(mg, tenantId, rows[0].technology_id, SOFTWARE_KINDS, true);
    return this.deleteLinkRow('asset', rows[0].technology_id, id, opts);
  }

  // ==================== APPLICATIONS ====================

  /**
   * The applications of a technology: hosted on a server that carries it (per environment, server
   * and version, with `via` when the server only carries it) and declared. With the application's
   * reference, criticality, external exposure and IT owners; `items` is null for a caller who
   * cannot read applications, and holds a Business Contributor's applications only.
   */
  async applicationsOfTechnology(idOrRef: string, opts: LinkOpts, applications: ApplicationsReach) {
    const { manager: mg, tenantId } = opts;
    const tech = await readSoftware(mg, tenantId, idOrRef, trackedKinds(opts));
    const technology = { id: tech.id, name: tech.name, reference: softwareReference(tech.kind, tech.item_number) };
    if (!applications) return { technology, items: null };
    const all = await this.reach.applicationsOfTechnologies(mg, tenantId, [tech.id]);
    const visible = await this.visibleApplicationIds(mg, tenantId, all.map((r) => r.application_id), applications.scope);
    const rows = all.filter((r) => visible.has(r.application_id));
    const apps = await this.applicationLabels(mg, tenantId, rows.map((r) => r.application_id));
    const assets = await this.assetLabels(mg, tenantId, rows.flatMap((r) => [r.asset_id, r.via_asset_id]));
    const versions = await this.versionLabels(mg, tenantId, rows.map((r) => r.technology_version_id));
    const notes = await this.linkNotes(mg, tenantId, 'application', rows.map((r) => r.link_id));
    const items = rows.map((r) => {
      const app = apps.get(r.application_id);
      return {
        kind: r.kind,
        link_id: r.link_id,
        application_id: r.application_id,
        application_name: app?.name ?? null,
        application_reference: app?.sequential_id ?? null,
        criticality: app?.criticality ?? null,
        external_facing: app?.external_facing ?? false,
        lifecycle: app?.lifecycle ?? null,
        it_owner_names: app?.it_owner_names ?? [],
        environment: r.environment,
        // Hosted: the deployment, its label's pieces beside the environment (an environment may hold several).
        app_instance_id: r.app_instance_id,
        deployment: r.deployment,
        asset_id: r.asset_id,
        asset_name: r.asset_id ? assets.get(r.asset_id)?.name ?? null : null,
        via_asset_id: r.via_asset_id,
        via_asset_name: r.via_asset_id ? assets.get(r.via_asset_id)?.name ?? null : null,
        technology_version_id: r.technology_version_id,
        version_label: r.technology_version_id ? versions.get(r.technology_version_id) ?? null : null,
        installed_version: r.installed_version,
        notes: r.link_id ? notes.get(r.link_id) ?? null : null,
        source: r.source,
      };
    });
    items.sort((a, b) => String(a.application_name ?? '').localeCompare(String(b.application_name ?? ''), 'en', { sensitivity: 'base' })
      || (a.kind === b.kind ? 0 : a.kind === 'declared' ? 1 : -1)
      || String(a.environment ?? '').localeCompare(String(b.environment ?? ''))
      || String(a.asset_name ?? '').localeCompare(String(b.asset_name ?? '')));
    return { technology, items };
  }

  /**
   * The Applications tab as a file to send to the teams: one line per row of the tab, in the
   * language asked (headers, words, environments, and the criticality as the tenant's catalog
   * names it in that language). CSV, or a workbook of one sheet with the same text cells.
   */
  async applicationsCsv<F extends ExportFileFormat = 'csv'>(
    idOrRef: string,
    language: unknown,
    opts: LinkOpts,
    applications: { scope?: ParticipationAccessScope },
    format?: F,
  ): Promise<ListExportFile<F>> {
    const lang = await languageOf(opts.manager, opts.tenantId, opts.userId ?? null, language);
    const { technology, items } = await this.applicationsOfTechnology(idOrRef, opts, applications);
    const copy = APPLICATIONS_CSV_COPY[lang];
    const [settings]: Array<{ it_ops: Record<string, any> | null }> = await opts.manager.query(
      `SELECT metadata->'it_ops' AS it_ops FROM tenants WHERE id = $1`,
      [opts.tenantId],
    );
    const criticality = new Map(catalogFromMetadata(settings?.it_ops ?? {}).businessCriticalityLevels
      .map((level) => [level.code, catalogLabelIn('businessCriticalityLevels', level, lang)]));
    const rows = (items ?? []).map((item) => [
      item.application_reference ?? '',
      item.application_name ?? '',
      item.kind === 'declared' ? copy.declared : copy.hosted,
      // The environment, or the deployment's label when its environment holds several.
      item.environment ? deploymentCell(item, copy.environments[item.environment] ?? item.environment, copy.allCompanies) : '',
      item.asset_name ?? '',
      item.via_asset_name ?? '',
      item.version_label ?? copy.unknown,
      item.installed_version ?? '',
      item.criticality ? criticality.get(item.criticality) ?? item.criticality : '',
      item.external_facing ? copy.yes : copy.no,
      item.it_owner_names.join(', '),
      item.notes ?? '',
    ]);
    const safeName = String(technology.reference ?? 'technology').replace(/[^A-Za-z0-9_-]/g, '_');
    return writeListExport({
      format: format ?? ('csv' as F),
      language: lang,
      filename: `${safeName}_applications.csv`,
      sheetNames: APPLICATIONS_SHEET,
      headers: copy.headers,
      rows,
    });
  }

  /**
   * Declare the technology on several applications at once (manual), all at one version: `version`
   * names it as the other link writes do (an existing version, a label resolved or created, or none
   * for "version unknown"), with its exact number when known. An application already linked at that
   * version takes the number given, and keeps its own without one. Idempotent. Every id must name an
   * application the caller reads (400 otherwise), checked before a label creates a version.
   */
  async addApplications(
    idOrRef: string,
    applicationIds: unknown,
    opts: LinkOpts,
    applications: { scope?: ParticipationAccessScope },
    version: LinkInput = {},
  ) {
    const { manager: mg, tenantId } = opts;
    const tech = await readTechnology(mg, tenantId, idOrRef, true);
    const ids = Array.from(new Set((Array.isArray(applicationIds) ? applicationIds : []).map((id) => uuidOrThrow(id, 'One or more applications not found.'))));
    if (ids.length === 0) return { ok: true, added: 0, updated: 0 };
    if (ids.length > 500) throw new BadRequestException('At most 500 applications at once.');
    const visible = await this.visibleApplicationIds(mg, tenantId, ids, applications.scope);
    if (visible.size !== ids.length) throw new BadRequestException('One or more applications not found.');
    const versionId = await versionOfInput(mg, tenantId, tech.id, version ?? {}, this.versionAudit(opts));
    const installedVersion = installedVersionOf(version?.installed_version);
    const [{ added }]: Array<{ added: string[] }> = await mg.query(
      `WITH ins AS (
         INSERT INTO application_technologies (tenant_id, application_id, technology_id, technology_version_id, installed_version)
         SELECT $1, a, $2, $4, $5 FROM unnest($3::uuid[]) AS a
         ON CONFLICT ON CONSTRAINT application_technologies_key DO NOTHING
         RETURNING application_id
       )
       SELECT COALESCE(array_agg(application_id::text ORDER BY application_id), '{}') AS added FROM ins`,
      [tenantId, tech.id, ids, versionId, installedVersion],
    );
    const updated: Array<{ id: string; application_id: string; installed_version: string | null }> = installedVersion ? await mg.query(
      `WITH held AS (
         SELECT id, installed_version FROM application_technologies
          WHERE tenant_id = $1 AND technology_id = $2 AND application_id = ANY($3::uuid[])
            AND technology_version_id IS NOT DISTINCT FROM $4 AND installed_version IS DISTINCT FROM $5
       ), written AS (
         UPDATE application_technologies l
            SET installed_version = $5, source = 'manual', source_ref = NULL, observed_at = NULL, updated_at = now()
           FROM held WHERE l.tenant_id = $1 AND l.id = held.id
         RETURNING l.id, l.application_id, held.installed_version
       )
       SELECT * FROM written ORDER BY application_id`,
      [tenantId, tech.id, ids, versionId, installedVersion],
    ) : [];
    for (const { id, application_id, installed_version } of updated) {
      const link = { id, application_id, technology_version_id: versionId };
      await this.audit.log(this.auditEntry({
        table: 'application_technologies', recordId: tech.id, action: 'update',
        before: { ...link, installed_version }, after: { ...link, installed_version: installedVersion },
        userId: opts.userId ?? null,
      }, opts), { manager: mg });
    }
    if (added.length) {
      // One audit row per application, the application in the payload: the technology's history
      // reads each as one link added, and the application's history finds it by its key.
      for (const applicationId of added) {
        await this.audit.log(this.auditEntry({
          table: 'application_technologies', recordId: tech.id, action: 'update',
          before: null,
          after: {
            application_id: applicationId,
            ...(versionId ? { technology_version_id: versionId } : {}),
            ...(installedVersion ? { installed_version: installedVersion } : {}),
          },
          userId: opts.userId ?? null,
        }, opts), { manager: mg });
      }
    }
    if (added.length || updated.length) await this.linksChanged(mg, tenantId, tech.id);
    return { ok: true, added: added.length, updated: updated.length };
  }

  /** Remove every declaration of the technology by the application (all versions). */
  async removeApplication(idOrRef: string, applicationId: string, opts: LinkOpts, applications: { scope?: ParticipationAccessScope }) {
    const removed = await this.removeApplicationDeclaration(idOrRef, applicationId, { all: true }, opts, applications);
    return { ok: true, removed: removed.removed.length };
  }

  /**
   * Remove declarations of the technology by one application, exactly: all of them (`all`, as the
   * screen's "remove" does), the one of a version label, or the one of a version id (`null` is the
   * version-unknown row). The technology's row is locked first, as every link write; the removed
   * rows come back with their version and notes, so the assistant can put exactly them back on an
   * undo. Audited on the link table, `recordId` the technology, with the caller's source.
   */
  async removeApplicationDeclaration(
    idOrRef: string,
    applicationId: string,
    selector: { all: true } | { version_label: string } | { version_id: string | null },
    opts: LinkOpts,
    applications: { scope?: ParticipationAccessScope },
  ): Promise<{ ok: true; changed: boolean; removed: RemovedDeclaration[] }> {
    const { manager: mg, tenantId } = opts;
    const tech = await readSoftware(mg, tenantId, idOrRef, trackedKinds(opts), true);
    const appId = uuidOrThrow(applicationId, 'Application not found.');
    const visible = await this.visibleApplicationIds(mg, tenantId, [appId], applications.scope);
    if (!visible.has(appId)) throw new BadRequestException('Application not found.');
    let versionId: string | null | undefined;
    if ('version_label' in selector) {
      const resolved = await resolveVersionLabel(mg, tenantId, tech.id, selector.version_label, { create: false });
      if (!resolved) return { ok: true, changed: false, removed: [] };
      versionId = resolved.id;
    } else if ('version_id' in selector) {
      versionId = selector.version_id;
    }
    const removed = await this.deleteDeclarations(mg, tenantId, tech.id, appId, versionId);
    if (removed.length) {
      // One audit row for the application that loses the technology, the application in the
      // payload, as for an addition. The caller gets the full rows (version, notes, provenance)
      // for its undo.
      await this.audit.log(this.auditEntry({
        table: 'application_technologies', recordId: tech.id, action: 'update',
        before: { application_id: appId }, after: null, userId: opts.userId ?? null,
      }, opts), { manager: mg });
      await this.linksChanged(mg, tenantId, tech.id);
    }
    return { ok: true, changed: removed.length > 0, removed };
  }

  async updateApplicationLink(idOrRef: string, linkId: string, body: LinkInput, opts: LinkOpts) {
    return this.updateLink('application', idOrRef, linkId, body, opts);
  }

  // ==================== APPLICATION SIDE (for lot T2) ====================

  /**
   * The technologies of an application, for its Relations tab: declared (removable, with the link)
   * and hosted (through a server, "via" the asset that carries it; not removable). The application
   * must exist in the tenant; its visibility (participation scope) is the caller's check. A utility
   * it declares is listed; the software it is has its own place on the record, and is not.
   */
  async technologiesOfApplication(applicationId: string, opts: LinkOpts) {
    const { manager: mg, tenantId } = opts;
    const appId = await this.readApplicationId(mg, tenantId, applicationId);
    const rows = await this.reach.technologiesOfApplications(mg, tenantId, [appId]);
    const items = await this.presentReaching(mg, tenantId, rows, 'application');
    return { items: items.filter((item) => item.technology.kind !== 'application') };
  }

  /**
   * Declare (`add`) or withdraw a technology for an application, from the application's side. A
   * declaration names a version or none; withdrawing removes every declaration of the technology
   * by the application. Locks the technology's row like every other write of these links. The
   * application's visibility is the caller's check. `write` as for `addAssetLink`.
   */
  async setApplicationTechnology(
    applicationId: string,
    technologyIdOrRef: string,
    add: boolean,
    body: LinkInput,
    opts: LinkOpts,
    provenance: LinkProvenance = MANUAL_PROVENANCE,
    write: LinkWriteOptions = {},
  ): Promise<{ ok: true; changed: boolean; link_id?: string | null }> {
    const { manager: mg, tenantId } = opts;
    const appId = await this.readApplicationId(mg, tenantId, applicationId);
    const tech = await readSoftware(mg, tenantId, technologyIdOrRef, add ? [opts.kind ?? 'technology'] : trackedKinds(opts), true);
    if (!add) {
      const removed = await this.deleteDeclarations(mg, tenantId, tech.id, appId);
      if (removed.length) {
        // One audit row for the application, the application in the payload.
        await this.audit.log(this.auditEntry({
          table: 'application_technologies', recordId: tech.id, action: 'update',
          before: { application_id: appId }, after: null, userId: opts.userId ?? null,
        }, opts), { manager: mg });
        await this.linksChanged(mg, tenantId, tech.id);
      }
      return { ok: true, changed: removed.length > 0 };
    }
    const versionId = await versionOfInput(mg, tenantId, tech.id, body ?? {}, this.versionAudit(opts));
    const res = await this.upsertLink('application', tech.id, appId, versionId, linkValuesOf(body), provenance, opts, write);
    return { ok: true, changed: res.changed, link_id: res.link_id };
  }

  /**
   * Declare a technology for an application, from the application's side, and record it at the
   * same version, and exact number, on some of its deployment servers (`asset_ids`, optional): the declaration as
   * `setApplicationTechnology`, then one installed link per server, in the caller's transaction.
   * Every server must be a deployment server of the application in service
   * (`deploymentServersOfApplication`), else nothing is written (400). A server that already has
   * the technology installed, at any version, keeps its links and counts as `skipped`: the server's
   * page stays the place to change them. An operating system is not recorded this way (400): the
   * server's page marks it. The new links carry `provenance` (manual for the screens, `ai` for
   * Plaid) and are audited like the asset side's.
   */
  async declareApplicationTechnology(
    applicationId: string,
    technologyIdOrRef: string,
    body: LinkInput & { asset_ids?: unknown },
    opts: LinkOpts,
    provenance: LinkProvenance = MANUAL_PROVENANCE,
    write: LinkWriteOptions = {},
  ): Promise<{ ok: true; changed: boolean; created: boolean; link_id: string | null; servers?: { added: number; skipped: number } }> {
    const { manager: mg, tenantId } = opts;
    const appId = await this.readApplicationId(mg, tenantId, applicationId);
    const tech = await readSoftware(mg, tenantId, technologyIdOrRef, [opts.kind ?? 'technology'], true);
    const serverIds = await this.deploymentServerIdsOf(mg, tenantId, appId, body?.asset_ids);
    if (serverIds.length > 0 && tech.family === 'operating_system') {
      throw new BadRequestException("An operating system is recorded from the server's page.");
    }
    const versionId = await versionOfInput(mg, tenantId, tech.id, body ?? {}, this.versionAudit(opts));
    const res = await this.upsertLink('application', tech.id, appId, versionId, linkValuesOf(body), provenance, opts, write);
    if (serverIds.length === 0) return { ok: true, changed: res.changed, created: res.created, link_id: res.link_id };
    const servers = await this.installOnServers(tech.id, versionId, installedVersionOf(body?.installed_version), serverIds, opts, provenance);
    return { ok: true, changed: res.changed || servers.added > 0, created: res.created, link_id: res.link_id, servers };
  }

  /** The deployment servers of an application, in service, by name (`DeploymentServer`). */
  async deploymentServersOfApplication(applicationId: string, opts: LinkOpts): Promise<DeploymentServer[]> {
    const { manager: mg, tenantId } = opts;
    const appId = await this.readApplicationId(mg, tenantId, applicationId);
    return this.deploymentServers(mg, tenantId, appId);
  }

  private async deploymentServers(mg: EntityManager, tenantId: string, appId: string, only?: string[]): Promise<DeploymentServer[]> {
    // The hostings the reach counts: an instance and its application in service, a server in service.
    const rows: Array<Omit<DeploymentServer, 'deployments'> & { instance_ids: string[] }> = await mg.query(
      `SELECT a.id AS asset_id, a.name, a.asset_reference,
              COALESCE(array_agg(DISTINCT i.environment) FILTER (WHERE i.environment IS NOT NULL), '{}') AS environments,
              array_agg(DISTINCT i.id::text) AS instance_ids,
              COALESCE(array_agg(DISTINCT x.role) FILTER (WHERE x.role IS NOT NULL), '{}') AS roles
         FROM app_instances i
         JOIN applications ap ON ap.tenant_id = $1 AND ap.id = i.application_id AND ${inServiceSql('ap', 'i')}
         JOIN (${effectiveAssignmentsSql({ tenant: '$1', applications: 'ARRAY[$2::uuid]' })}) x ON x.tenant_id = $1 AND x.app_instance_id = i.id
         JOIN assets a ON a.tenant_id = $1 AND a.id = x.asset_id AND ${assetInServiceSql('a')}
        WHERE i.tenant_id = $1 AND i.application_id = $2${only ? ' AND x.asset_id = ANY($3::uuid[])' : ''}
        GROUP BY a.id, a.name, a.asset_reference
        ORDER BY lower(a.name), a.id`,
      only ? [tenantId, appId, only] : [tenantId, appId],
    );
    const designations = await readDeploymentDesignations(mg, tenantId, rows.flatMap((row) => row.instance_ids));
    return rows.map(({ instance_ids, ...row }) => ({ ...row, deployments: deploymentRefs(designations, instance_ids) }));
  }

  /** The servers asked (`raw`), checked in one query: each one a deployment server of the application. */
  private async deploymentServerIdsOf(mg: EntityManager, tenantId: string, appId: string, raw: unknown): Promise<string[]> {
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw)) throw new BadRequestException('asset_ids must be a list.');
    const ids = Array.from(new Set(raw.map((id) => uuidOrThrow(id, 'One or more servers are not deployment servers of this application.'))));
    if (ids.length === 0) return [];
    if (ids.length > SERVERS_MAX) throw new BadRequestException(`At most ${SERVERS_MAX} servers at once.`);
    const found = await this.deploymentServers(mg, tenantId, appId, ids);
    if (found.length !== ids.length) throw new BadRequestException('One or more servers are not deployment servers of this application.');
    return ids.sort();
  }

  /**
   * Install the technology at `versionId` on the servers that do not have it yet, in one statement;
   * the others are left as they are. One audit row per new link, as `upsertLink` writes it.
   */
  private async installOnServers(
    technologyId: string,
    versionId: string | null,
    installedVersion: string | null,
    assetIds: string[],
    opts: LinkOpts,
    provenance: LinkProvenance = MANUAL_PROVENANCE,
  ) {
    const { manager: mg, tenantId } = opts;
    const added: Array<{ id: string; asset_id: string; source: string; source_ref: string | null }> = await mg.query(
      `WITH ins AS (
         INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, installed_version, notes, source, source_ref, observed_at)
         SELECT $1, s.asset_id, $2, $3, $8, NULL, $5, $6, $7
           FROM unnest($4::uuid[]) AS s(asset_id)
          WHERE NOT EXISTS (
            SELECT 1 FROM asset_technologies at WHERE at.tenant_id = $1 AND at.asset_id = s.asset_id AND at.technology_id = $2
          )
         ON CONFLICT ON CONSTRAINT asset_technologies_key DO NOTHING
         RETURNING id, asset_id, source, source_ref
       )
       SELECT id::text AS id, asset_id::text AS asset_id, source, source_ref FROM ins ORDER BY asset_id`,
      [tenantId, technologyId, versionId, assetIds, ...provenanceParams(provenance), installedVersion],
    );
    for (const row of added) {
      await this.audit.log(this.auditEntry({
        table: 'asset_technologies', recordId: technologyId, action: 'create', before: null,
        after: { id: row.id, asset_id: row.asset_id, technology_version_id: versionId, installed_version: installedVersion, notes: null, source: row.source, source_ref: row.source_ref },
        userId: opts.userId ?? null,
      }, opts), { manager: mg });
    }
    if (added.length > 0) await this.linksChanged(mg, tenantId, technologyId);
    return { added: added.length, skipped: assetIds.length - added.length };
  }

  // ==================== BUSINESS PROCESSES ====================

  /** The business processes of an application, with their business owner (lot T2: its Relations tab). */
  async processesOfApplication(applicationId: string, opts: LinkOpts) {
    const { manager: mg, tenantId } = opts;
    const appId = await this.readApplicationId(mg, tenantId, applicationId);
    const items = await mg.query(
      `SELECT bp.id, bp.name, ${businessProcessPathSql('bp')} AS path, bp.status::text AS status,
              NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '') AS owner_name, l.created_at
         FROM application_business_processes l
         JOIN business_processes bp ON bp.id = l.business_process_id AND bp.tenant_id = l.tenant_id
         LEFT JOIN users u ON u.id = bp.owner_user_id AND u.tenant_id = bp.tenant_id
        WHERE l.tenant_id = $1 AND l.application_id = $2
        ORDER BY lower(bp.name), bp.id`,
      [tenantId, appId],
    );
    return { items };
  }

  /**
   * The applications of a business process the caller reads, with their IT owners; `items` null
   * without the right. A process shows what it carries and what its sub-processes carry, at every
   * level: an application of a sub-process comes out once too, `via` naming that sub-process
   * (`null` on a link of the process itself). An application linked twice comes out once, as direct
   * when it is linked to the process, and otherwise by the sub-process that comes first in the tree.
   * The direct links lead the list, then the others, each by name.
   */
  async applicationsOfProcess(processId: string, opts: LinkOpts, applications: ApplicationsReach) {
    const { manager: mg, tenantId } = opts;
    const process = await this.readProcessId(mg, tenantId, processId, false);
    if (!applications) return { items: null };
    const params: unknown[] = [tenantId, process];
    const scopeSql = applications.scope ? applicationParticipantCondition('a', `$${params.push(applications.scope.userId)}`) : '';
    const textKey = await textSortKey(mg);
    const rows: Array<{
      id: string; name: string; reference: string | null; criticality: string | null; lifecycle: string | null;
      created_at: Date; direct: boolean; via_id: string | null; via_name: string | null; via_path: string | null;
    }> = await mg.query(
      `WITH reach AS (
         SELECT l.application_id, l.created_at, true AS direct,
                NULL::uuid AS via_id, NULL::text AS via_name, NULL::text AS via_path, NULL::text[] AS via_tree
           FROM application_business_processes l
          WHERE l.tenant_id = $1 AND l.business_process_id = $2
         UNION ALL
         SELECT l.application_id, l.created_at, false, sub.id, sub.name, sub.path, sub.tree
           FROM application_business_processes l
           JOIN ${businessProcessDescendantsSql('$1', '$2', textKey)} sub ON sub.id = l.business_process_id
          WHERE l.tenant_id = $1
       )
       SELECT a.id, a.name, a.sequential_id AS reference, a.criticality, a.lifecycle,
              r.created_at, r.direct, r.via_id, r.via_name, r.via_path
         FROM (SELECT DISTINCT ON (application_id) *
                 FROM reach
                ORDER BY application_id, direct DESC, via_tree) r
         JOIN applications a ON a.id = r.application_id AND a.tenant_id = $1
        WHERE ${scopeSql || 'true'}
        ORDER BY r.direct DESC, lower(a.name), a.id`,
      params,
    );
    const labels = await this.applicationLabels(mg, tenantId, rows.map((row) => row.id));
    return {
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        reference: row.reference,
        criticality: row.criticality,
        lifecycle: row.lifecycle,
        created_at: row.created_at,
        via: row.direct ? null : { id: row.via_id, name: row.via_name, path: row.via_path },
        it_owner_names: labels.get(row.id)?.it_owner_names ?? [],
      })),
    };
  }

  /**
   * Link (`add`) or unlink an application and a business process. The process's row is locked
   * first; idempotent; audited on the link table, `recordId` the process. The application must be
   * one the caller reads (400 otherwise).
   */
  async setProcessApplication(
    processId: string,
    applicationId: string,
    add: boolean,
    opts: LinkOpts,
    applications: { scope?: ParticipationAccessScope },
  ): Promise<{ ok: true; changed: boolean }> {
    const { manager: mg, tenantId } = opts;
    const process = await this.readProcessId(mg, tenantId, processId, true);
    const appId = uuidOrThrow(applicationId, 'Application not found.');
    const visible = await this.visibleApplicationIds(mg, tenantId, [appId], applications.scope);
    if (!visible.has(appId)) throw new BadRequestException('Application not found.');
    const [{ n }]: Array<{ n: number }> = await mg.query(
      add
        ? `WITH c AS (
             INSERT INTO application_business_processes (tenant_id, application_id, business_process_id) VALUES ($1, $2, $3)
             ON CONFLICT ON CONSTRAINT application_business_processes_key DO NOTHING RETURNING 1)
           SELECT count(*)::int AS n FROM c`
        : `WITH c AS (
             DELETE FROM application_business_processes WHERE tenant_id = $1 AND application_id = $2 AND business_process_id = $3 RETURNING 1)
           SELECT count(*)::int AS n FROM c`,
      [tenantId, appId, process],
    );
    const changed = Number(n) > 0;
    if (changed) {
      await this.audit.log(this.auditEntry({
        table: 'application_business_processes', recordId: process, action: 'update',
        before: add ? null : { application_id: appId }, after: add ? { application_id: appId } : null, userId: opts.userId ?? null,
      }, opts), { manager: mg });
    }
    return { ok: true, changed };
  }

  // ==================== SHARED ====================

  /**
   * Insert a link, or, when the same (subject, technology, version) is linked already, write its
   * notes and its exact number (each when given) and its provenance. Audited: `create` for a new
   * link, `update` when an existing one changes (observation dates aside). With
   * `keepExistingProvenance`, an existing link whose notes and number are omitted or unchanged is
   * left as stored (no `updated_at`, no audit), and different ones replace those values only.
   */
  private async upsertLink(
    side: LinkSide,
    technologyId: string,
    subjectId: string,
    versionId: string | null,
    values: LinkValues,
    provenance: LinkProvenance,
    opts: LinkOpts,
    write: LinkWriteOptions = {},
  ): Promise<{ ok: true; link_id: string | null; created: boolean; changed: boolean }> {
    const { manager: mg, tenantId } = opts;
    const table = `${side}_technologies`;
    type Stored = { id: string; installed_version: string | null; notes: string | null; source: string; source_ref: string | null };
    const [before]: Stored[] = await mg.query(
      `SELECT id, installed_version, notes, source, source_ref FROM ${table}
        WHERE tenant_id = $1 AND ${side}_id = $2 AND technology_id = $3 AND technology_version_id IS NOT DISTINCT FROM $4`,
      [tenantId, subjectId, technologyId, versionId],
    );
    const keep = write.keepExistingProvenance === true;
    const unchanged = (stored: string | null, given: string | null, clear?: boolean) => (clear ? stored === null : given === null || given === stored);
    if (before && keep && unchanged(before.notes, values.notes, write.clearNotes)
      && unchanged(before.installed_version, values.installedVersion, write.clearInstalledVersion)) {
      return { ok: true, link_id: before.id, created: false, changed: false };
    }
    // INSERT … ON CONFLICT returns rows directly. A bare UPDATE would come back as [rows, count].
    const set = (column: 'notes' | 'installed_version', clear?: boolean) => (clear ? `${column} = NULL` : `${column} = COALESCE(EXCLUDED.${column}, ${table}.${column})`);
    const numbered = !!before && !unchanged(before.installed_version, values.installedVersion, write.clearInstalledVersion);
    const keepProvenance = keep && !(numbered && (before.source !== 'manual' || numberFromInventory(before)));
    const valuesSet = `${set('notes', write.clearNotes)}, ${set('installed_version', write.clearInstalledVersion)}`;
    const assignments = keepProvenance
      ? `${valuesSet}, updated_at = now()`
      : `${valuesSet}, source = EXCLUDED.source, source_ref = EXCLUDED.source_ref, observed_at = EXCLUDED.observed_at, updated_at = now()`;
    const [row]: Stored[] = await mg.query(
      `INSERT INTO ${table} (tenant_id, ${side}_id, technology_id, technology_version_id, notes, source, source_ref, observed_at, installed_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT ON CONSTRAINT ${table}_key DO UPDATE
         SET ${assignments}
       RETURNING id, installed_version, notes, source, source_ref`,
      [tenantId, subjectId, technologyId, versionId, values.notes, ...provenanceParams(provenance), values.installedVersion],
    );
    const after = { id: row.id, [`${side}_id`]: subjectId, technology_version_id: versionId, installed_version: row.installed_version, notes: row.notes, source: row.source, source_ref: row.source_ref };
    const changed = !before || before.notes !== row.notes || before.installed_version !== row.installed_version
      || before.source !== row.source || before.source_ref !== row.source_ref;
    if (changed) {
      await this.audit.log(this.auditEntry({
        table, recordId: technologyId, action: before ? 'update' : 'create',
        before: before ? { ...before, [`${side}_id`]: subjectId, technology_version_id: versionId } : null, after, userId: opts.userId ?? null,
      }, opts), { manager: mg });
    }
    if (changed) await this.linksChanged(mg, tenantId, technologyId);
    return { ok: true, link_id: row.id, created: !before, changed };
  }

  // ==================== VERSION MOVES ====================

  /**
   * The versions typed by hand that the catalog holds under another writing ("22.04" beside
   * "22.04 LTS", `matchVersionLabel`), with what is linked to each: what a person may move to the
   * catalog version, and nothing moves without that gesture. `applications`: the declarations within
   * the caller's reach; `applications_hidden` says that others exist, which stay where they are.
   */
  async versionMoves(idOrRef: string, opts: LinkOpts, applications: ApplicationsReach) {
    const tech = await readSoftware(opts.manager, opts.tenantId, idOrRef, trackedKinds(opts));
    return { moves: await this.pendingVersionMoves(opts.manager, opts.tenantId, tech.id, applications) };
  }

  /**
   * Moves the links of one typed version to its catalog version. Each link keeps its provenance, so
   * an import or NetBox goes on managing it. A server or an application already linked to the catalog
   * version keeps that link, which then holds both notes and takes the operating system mark. Each
   * link is audited as moved, with both labels (the record history names them), and the technology is
   * matched again.
   * The decisions and notes on the vulnerabilities of the typed version follow (`carryDecisions`).
   */
  async moveToVersion(idOrRef: string, body: { from_version_id?: unknown; to_version_id?: unknown }, opts: LinkOpts, applications: ApplicationsReach) {
    const { manager: mg, tenantId } = opts;
    const tech = await readSoftware(mg, tenantId, idOrRef, trackedKinds(opts), true);
    // Before the rows, as the deletion of a version: not while a matching writes vulnerability rows.
    await lockTechnologyMatching(mg, tenantId, tech.id);
    const move = (await this.pendingVersionMoves(mg, tenantId, tech.id, applications))
      .find((item) => item.from.id === body?.from_version_id && item.to.id === body?.to_version_id);
    if (!move) throw new ConflictException('This move no longer applies. Reload the page.');
    await this.assertMergedNotesFit(tech.id, move, opts, applications);
    const servers = await this.moveSide('asset', tech.id, move, opts, null);
    const declared = applications ? await this.moveSide('application', tech.id, move, opts, applications) : 0;
    if (servers + declared > 0) {
      await this.carryDecisions(tech.id, move, opts);
      await this.linksChanged(mg, tenantId, tech.id);
    }
    return { ok: true, servers, applications: declared };
  }

  /**
   * A server or an application linked to both versions keeps one link with both notes: a move whose
   * two notes are too long together for the field is refused, naming where, before anything is
   * written. Declarations out of the caller's applications reach do not move and are not read.
   */
  async assertMergedNotesFit(
    technologyId: string,
    move: { from: { id: string }; to: { id: string } },
    opts: LinkOpts,
    applications: ApplicationsReach,
  ) {
    const { manager: mg, tenantId } = opts;
    const said = OTHER_EXACT_VERSION[await languageOf(mg, tenantId, opts.userId ?? null, undefined)];
    const long: string[] = [];
    for (const [side, subjects] of [['asset', 'assets'], ['application', 'applications']] as const) {
      if (side === 'application' && !applications) continue;
      type Pair = MergedSide & { subject_id: string; name: string; target_notes: string | null; target_number: string | null };
      const rows: Pair[] = await mg.query(
        `SELECT s.${side}_id::text AS subject_id, x.name, s.notes, t.notes AS target_notes,
                s.installed_version, t.installed_version AS target_number
           FROM ${side}_technologies s
           JOIN ${side}_technologies t ON t.tenant_id = s.tenant_id AND t.${side}_id = s.${side}_id
            AND t.technology_id = s.technology_id AND t.technology_version_id = $4
           JOIN ${subjects} x ON x.tenant_id = s.tenant_id AND x.id = s.${side}_id
          WHERE s.tenant_id = $1 AND s.technology_id = $2 AND s.technology_version_id = $3
            AND (s.notes IS NOT NULL OR t.notes IS NOT NULL)
          ORDER BY x.name`,
        [tenantId, technologyId, move.from.id, move.to.id],
      );
      const visible = side === 'application' && applications
        ? await this.visibleApplicationIds(mg, tenantId, rows.map((row) => row.subject_id), applications.scope)
        : null;
      for (const row of rows) {
        if (visible && !visible.has(row.subject_id)) continue;
        const notes = notesKept({ notes: row.target_notes, installed_version: row.target_number }, row, said);
        if ((notes?.length ?? 0) > NOTES_MAX) long.push(row.name);
      }
    }
    if (long.length > 0) {
      throw new BadRequestException(
        `The two notes of ${long.join(', ')} are longer than ${NOTES_MAX} characters together. Shorten one of them, then move.`,
      );
    }
  }

  /**
   * The two writings are one release: what a person decided or noted on a vulnerability of the typed
   * version holds on the catalog version. Its row there takes the state when it is still to review and
   * holds both notes (never cut: too long together, the move is refused), as the links do; a row it
   * does not have yet is created with its detection date, so that
   * the matching does not find it as new. The rows of the typed version are left to the matching,
   * which keeps a decided one as a trace once nothing uses the version.
   */
  private async carryDecisions(technologyId: string, move: { from: { id: string }; to: { id: string } }, opts: LinkOpts): Promise<void> {
    const { manager: mg, tenantId } = opts;
    type Row = Record<string, any>;
    const columns = 'id, technology_id, technology_version_id, cve_id, state, note, state_changed_by, state_changed_at';
    // Locked in the matching's order, as a change of state locks them.
    const rows: Row[] = await mg.query(
      `SELECT ${columns} FROM technology_vulnerabilities
        WHERE tenant_id = $1 AND technology_id = $2 AND technology_version_id = ANY($3::uuid[])
        ORDER BY technology_version_id NULLS LAST, cve_id FOR UPDATE`,
      [tenantId, technologyId, [move.from.id, move.to.id]],
    );
    const onTarget = new Map(rows.filter((row) => row.technology_version_id === move.to.id).map((row) => [row.cve_id, row]));
    const log = (action: 'create' | 'update', before: Row | null, after: Row) => this.audit.log(this.auditEntry(
      { table: 'technology_vulnerabilities', recordId: String(after.id), action, before, after, userId: opts.userId ?? null }, opts,
    ), { manager: mg });
    for (const row of rows) {
      if (row.technology_version_id !== move.from.id || (row.state === 'to_review' && !row.note)) continue;
      const target = onTarget.get(row.cve_id);
      if (!target) {
        const [created] = await mg.query(
          `INSERT INTO technology_vulnerabilities
             (tenant_id, technology_id, technology_version_id, cve_id, match_basis, match_sources, matching, detected_at,
              state, note, state_changed_by, state_changed_at)
           SELECT tenant_id, technology_id, $3, cve_id, match_basis, match_sources, matching, detected_at,
                  state, note, state_changed_by, state_changed_at
             FROM technology_vulnerabilities WHERE tenant_id = $1 AND id = $2
           RETURNING ${columns}`,
          [tenantId, row.id, move.to.id],
        );
        await log('create', null, created);
        continue;
      }
      const decides = target.state === 'to_review' && row.state !== 'to_review';
      const note = row.note ? mergedNotes(target.note, row.note) : target.note;
      if (note && note.length > FINDING_NOTE_MAX) {
        // Thrown after the links: the request's transaction takes them back.
        throw new BadRequestException(
          `The two notes of ${row.cve_id} are longer than ${FINDING_NOTE_MAX} characters together. Shorten one of them, then move.`,
        );
      }
      if (!decides && note === target.note) continue;
      // An UPDATE answers [rows, rowCount], RETURNING included.
      const [[after]] = await mg.query(
        `UPDATE technology_vulnerabilities t
            SET state = CASE WHEN $4::boolean THEN s.state ELSE t.state END,
                state_changed_by = CASE WHEN $4::boolean THEN s.state_changed_by ELSE t.state_changed_by END,
                state_changed_at = CASE WHEN $4::boolean THEN s.state_changed_at ELSE t.state_changed_at END,
                note = $5
           FROM technology_vulnerabilities s
          WHERE t.tenant_id = $1 AND t.id = $2 AND s.tenant_id = $1 AND s.id = $3
          RETURNING ${columns.split(', ').map((column) => `t.${column}`).join(', ')}`,
        [tenantId, target.id, row.id, decides, note],
      );
      await log('update', target, after);
    }
  }

  private async pendingVersionMoves(mg: EntityManager, tenantId: string, technologyId: string, applications: ApplicationsReach) {
    const versions: Array<{ id: string; label: string; catalog_key: string | null }> = await mg.query(
      `SELECT v.id, v.label, v.catalog_key FROM technology_versions v
        WHERE v.tenant_id = $1 AND v.technology_id = $2 ORDER BY ${versionOrderSql('v.label')}`,
      [tenantId, technologyId],
    );
    const catalog = versions.filter((version) => version.catalog_key);
    const pairs = versions.filter((version) => !version.catalog_key).flatMap((from) => {
      const match = matchVersionLabel(catalog, from.label);
      return match.kind === 'none' ? [] : [{ from: { id: from.id, label: from.label }, to: { id: match.row.id, label: match.row.label } }];
    });
    if (pairs.length === 0) return [];
    const fromIds = pairs.map((pair) => pair.from.id);
    const installedRows: Array<{ technology_version_id: string; n: number }> = await mg.query(
      `SELECT technology_version_id, count(*)::int AS n FROM asset_technologies
        WHERE tenant_id = $1 AND technology_id = $2 AND technology_version_id = ANY($3::uuid[])
        GROUP BY technology_version_id`,
      [tenantId, technologyId, fromIds],
    );
    const declaredRows: Array<{ technology_version_id: string; application_id: string }> = await mg.query(
      `SELECT technology_version_id, application_id::text AS application_id FROM application_technologies
        WHERE tenant_id = $1 AND technology_id = $2 AND technology_version_id = ANY($3::uuid[])`,
      [tenantId, technologyId, fromIds],
    );
    const visible = applications
      ? await this.visibleApplicationIds(mg, tenantId, declaredRows.map((row) => row.application_id), applications.scope)
      : new Set<string>();
    const servers = new Map(installedRows.map((row) => [row.technology_version_id, Number(row.n)]));
    return pairs.map((pair) => {
      const declared = declaredRows.filter((row) => row.technology_version_id === pair.from.id);
      const shown = declared.filter((row) => visible.has(row.application_id)).length;
      return { ...pair, servers: servers.get(pair.from.id) ?? 0, applications: shown, applications_hidden: declared.length > shown };
    }).filter((move) => move.servers + move.applications > 0);
  }

  /** The links of one side moved; the number of subjects. */
  private async moveSide(
    side: 'asset' | 'application',
    technologyId: string,
    move: { from: { id: string; label: string }; to: { id: string; label: string } },
    opts: LinkOpts,
    applications: ApplicationsReach,
  ): Promise<number> {
    const { manager: mg, tenantId } = opts;
    const table = `${side}_technologies`;
    const os = side === 'asset';
    type Row = {
      id: string; subject_id: string; installed_version: string | null; notes: string | null; source: string; os: boolean;
      target_id: string | null; target_number: string | null; target_notes: string | null; target_source: string | null; target_os: boolean | null;
    };
    const all: Row[] = await mg.query(
      `SELECT s.id, s.${side}_id::text AS subject_id, s.installed_version, s.notes, s.source, ${os ? 's.is_operating_system' : 'false'} AS os,
              t.id AS target_id, t.installed_version AS target_number, t.notes AS target_notes, t.source AS target_source, ${os ? 't.is_operating_system' : 'false'} AS target_os
         FROM ${table} s
         LEFT JOIN ${table} t ON t.tenant_id = s.tenant_id AND t.${side}_id = s.${side}_id
          AND t.technology_id = s.technology_id AND t.technology_version_id = $4
        WHERE s.tenant_id = $1 AND s.technology_id = $2 AND s.technology_version_id = $3
        ORDER BY s.id
          FOR UPDATE OF s`,
      [tenantId, technologyId, move.from.id, move.to.id],
    );
    const visible = applications
      ? await this.visibleApplicationIds(mg, tenantId, all.map((row) => row.subject_id), applications.scope)
      : null;
    const rows = visible ? all.filter((row) => visible.has(row.subject_id)) : all;
    if (rows.length === 0) return 0;
    const moved = rows.filter((row) => !row.target_id);
    const merged = rows.filter((row) => row.target_id);
    // A number goes with its link when it is one of the catalog version, as a change of version keeps
    // it (`installedVersionKept`, read here once for all the links). The kept link of two keeps its own.
    const [target]: VersionPrefixes[] = await mg.query(
      `SELECT label, cpe_version, build_prefixes FROM technology_versions WHERE tenant_id = $1 AND id = $2`,
      [tenantId, move.to.id],
    );
    const follows = (number: string | null) => (number && installedVersionFollows(number, false, target) ? number : null);
    const numberAfter = (row: Row) => (row.target_id ? row.target_number ?? follows(row.installed_version) : follows(row.installed_version));
    if (moved.length > 0) {
      await mg.query(
        `UPDATE ${table} l SET technology_version_id = $3, installed_version = n.number, updated_at = now()
           FROM unnest($2::uuid[], $4::text[]) AS n(id, number)
          WHERE l.tenant_id = $1 AND l.id = n.id`,
        [tenantId, moved.map((row) => row.id), move.to.id, moved.map(numberAfter)],
      );
    }
    if (merged.length > 0) {
      // The old links go first: a server holds one operating system mark at a time.
      await mg.query(`DELETE FROM ${table} WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, merged.map((row) => row.id)]);
    }
    const snapshot = (id: string, row: Row, version: { id: string; label: string }, number: string | null, notes: string | null, source: string | null, mark: boolean) => ({
      id, [`${side}_id`]: row.subject_id, technology_version_id: version.id, version_label: version.label, installed_version: number, notes, source,
      ...(os ? { is_operating_system: mark } : {}),
    });
    const log = (before: unknown, after: unknown) => this.audit.log(this.auditEntry(
      { table, recordId: technologyId, action: 'update', before, after, userId: opts.userId ?? null }, opts,
    ), { manager: mg });
    // A link merged into the one on the catalog version is said as moved too: nothing was removed.
    for (const row of [...moved, ...merged]) {
      await log(
        snapshot(row.id, row, move.from, row.installed_version, row.notes, row.source, row.os),
        snapshot(row.id, row, move.to, numberAfter(row), row.notes, row.source, row.os));
    }
    const said = OTHER_EXACT_VERSION[await languageOf(mg, tenantId, opts.userId ?? null, undefined)];
    for (const row of merged) {
      const notes = notesKept({ notes: row.target_notes, installed_version: row.target_number }, row, said);
      const number = numberAfter(row);
      const mark = row.target_os === true || row.os;
      if (notes === row.target_notes && number === row.target_number && mark === (row.target_os === true)) continue;
      await mg.query(
        `UPDATE ${table} SET notes = $3, installed_version = $4${os ? ', is_operating_system = $5' : ''}, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
        os ? [tenantId, row.target_id, notes, number, mark] : [tenantId, row.target_id, notes, number],
      );
      await log(
        snapshot(row.target_id!, row, move.to, row.target_number, row.target_notes, row.target_source, row.target_os === true),
        snapshot(row.target_id!, row, move.to, number, notes, row.target_source, mark));
    }
    return rows.length;
  }

  /**
   * Change a link in place: only the values the body names. A link that takes another version
   * without a number keeps its exact number when it goes with that version (`installedVersionFollows`).
   */
  private async updateLink(side: LinkSide, idOrRef: string, linkId: string, body: LinkInput, opts: LinkOpts) {
    const { manager: mg, tenantId } = opts;
    const tech = await readSoftware(mg, tenantId, idOrRef, trackedKinds(opts), true);
    const id = uuidOrThrow(linkId, 'Link not found.');
    const table = `${side}_technologies`;
    const rows: Array<{ id: string; [key: string]: unknown }> = await mg.query(
      `SELECT id, ${side}_id, technology_version_id, installed_version, notes, source, source_ref FROM ${table} WHERE tenant_id = $1 AND technology_id = $2 AND id = $3`,
      [tenantId, tech.id, id],
    );
    if (!rows[0]) throw new NotFoundException('Link not found');
    const { source_ref, ...before } = rows[0];
    const subjectId = before[`${side}_id`] as string;
    const versionGiven = body && ('technology_version_id' in body || 'version_label' in body);
    const versionId = versionGiven ? await versionOfInput(mg, tenantId, tech.id, body, this.versionAudit(opts)) : before.technology_version_id as string | null;
    const stored = before.installed_version as string | null;
    const installedVersion = body && 'installed_version' in body
      ? installedVersionOf(body.installed_version)
      : versionId === before.technology_version_id ? stored : await installedVersionKept(mg, tenantId, stored, versionId, before.technology_version_id === null);
    const notes = body && 'notes' in body ? notesOf(body.notes) : before.notes;
    // A number an inventory filled stays its own as long as the person writes neither it nor the version.
    const kept = versionId === before.technology_version_id && installedVersion === stored && numberFromInventory({ source: String(before.source), source_ref: source_ref as string | null });
    try {
      await withSavepoint(mg, () => mg.query(
        `UPDATE ${table} SET technology_version_id = $4, notes = $5, installed_version = $6, source = 'manual', source_ref = CASE WHEN $7 THEN source_ref END, observed_at = CASE WHEN $7 THEN observed_at END, updated_at = now()
          WHERE tenant_id = $1 AND technology_id = $2 AND id = $3`,
        [tenantId, tech.id, id, versionId, notes, installedVersion, kept],
      ));
    } catch (error: any) {
      if ((error?.code ?? error?.driverError?.code) === '23505') throw new BadRequestException('This version is already linked.');
      throw error;
    }
    const [labelBefore, labelAfter] = await versionChangeLabels(mg, tenantId, before.technology_version_id as string | null, versionId);
    await this.audit.log(this.auditEntry({
      table, recordId: tech.id, action: 'update', before: { ...before, ...labelBefore },
      after: { id, [`${side}_id`]: subjectId, technology_version_id: versionId, ...labelAfter, installed_version: installedVersion, notes, source: 'manual' },
      userId: opts.userId ?? null,
    }, opts), { manager: mg });
    if (versionId !== before.technology_version_id || installedVersion !== stored) await this.linksChanged(mg, tenantId, tech.id);
    return { ok: true };
  }

  /** Delete one link row; `changed` false (and no audit) when it was not there. */
  private async deleteLinkRow(side: LinkSide, technologyId: string, linkId: string, opts: LinkOpts) {
    const { manager: mg, tenantId } = opts;
    const id = uuidOrThrow(linkId, 'Link not found.');
    const table = `${side}_technologies`;
    // A DELETE through the query runner returns [rows, count]: the rows come through a CTE.
    const removed: Array<Record<string, unknown>> = await mg.query(
      `WITH d AS (
         DELETE FROM ${table} WHERE tenant_id = $1 AND technology_id = $2 AND id = $3
         RETURNING id, ${side}_id, technology_version_id, installed_version, notes, source, source_ref
       )
       SELECT * FROM d`,
      [tenantId, technologyId, id],
    );
    if (removed[0]) {
      await this.audit.log(this.auditEntry({ table, recordId: technologyId, action: 'delete', before: removed[0], after: null, userId: opts.userId ?? null }, opts), { manager: mg });
      await this.linksChanged(mg, tenantId, technologyId);
    }
    return { ok: true, changed: removed.length > 0 };
  }

  /**
   * Delete the declarations of a technology by an application; the removed rows. No version id
   * (`undefined`) removes every version; `null` removes the version-unknown row only.
   */
  private async deleteDeclarations(
    mg: EntityManager,
    tenantId: string,
    technologyId: string,
    applicationId: string,
    versionId?: string | null,
  ): Promise<RemovedDeclaration[]> {
    const params: unknown[] = [tenantId, technologyId, applicationId];
    if (versionId !== undefined) params.push(versionId);
    const rows: RemovedDeclaration[] = await mg.query(
      `WITH d AS (
         DELETE FROM application_technologies
          WHERE tenant_id = $1 AND technology_id = $2 AND application_id = $3
            ${versionId === undefined ? '' : `AND technology_version_id IS NOT DISTINCT FROM $4`}
          RETURNING id, application_id, technology_version_id, installed_version, notes, source, source_ref
       )
       SELECT id::text AS id, application_id::text AS application_id,
              technology_version_id::text AS technology_version_id, installed_version, notes, source, source_ref
         FROM d ORDER BY id`,
      params,
    );
    return rows;
  }

  /** The applications of `ids` that exist in the tenant and, under a scope, that the caller takes part in. */
  private async visibleApplicationIds(mg: EntityManager, tenantId: string, ids: string[], scope?: ParticipationAccessScope): Promise<Set<string>> {
    const wanted = Array.from(new Set(ids));
    if (wanted.length === 0) return new Set();
    const params: unknown[] = [tenantId, wanted];
    const scopeSql = scope ? (params.push(scope.userId), `AND ${applicationParticipantCondition('a', `$${params.length}`)}`) : '';
    const rows: Array<{ id: string }> = await mg.query(
      `SELECT a.id::text AS id FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[]) ${scopeSql}`,
      params,
    );
    return new Set(rows.map((row) => row.id));
  }

  private async presentReaching(mg: EntityManager, tenantId: string, rows: ReachingTechnology[], subject: LinkSide) {
    const techIds = Array.from(new Set(rows.map((r) => r.technology_id)));
    const techs: Array<{ id: string; kind: SoftwareKind; name: string; item_number: number; family: string; editor: string | null; hosting_type: string }> = techIds.length
      ? await mg.query(`SELECT id, kind, name, item_number, family, editor, hosting_type FROM technologies WHERE tenant_id = $1 AND id = ANY($2::uuid[])${everyKind('each line says its kind')}`, [tenantId, techIds])
      : [];
    const byId = new Map(techs.map((t) => [t.id, t]));
    const assets = await this.assetLabels(mg, tenantId, rows.flatMap((r) => [r.asset_id, r.via_asset_id, ...(r.via_asset_ids ?? [])]));
    const versions = await this.versionLabels(mg, tenantId, rows.map((r) => r.technology_version_id));
    const versionDates = await this.versionDates(mg, tenantId, rows.map((r) => r.technology_version_id));
    const notes = await this.linkNotes(mg, tenantId, subject, rows.map((r) => (r.kind === 'installed' || r.kind === 'declared' ? r.link_id : null)));
    const items = rows.map((r) => {
      const tech = byId.get(r.technology_id);
      const kind = tech?.kind ?? 'technology';
      const reference = softwareReference(kind, tech?.item_number);
      const removable = (subject === 'asset' && r.kind === 'installed') || (subject === 'application' && r.kind === 'declared');
      return {
        kind: r.kind,
        removable,
        link_id: removable ? r.link_id : null,
        technology_id: r.technology_id,
        technology_name: tech?.name ?? null,
        technology_reference: reference,
        // `kind` above is the kind of link: the software says its own here.
        technology: { id: r.technology_id, kind, reference, name: tech?.name ?? null },
        family: tech?.family ?? null,
        editor: tech?.editor ?? null,
        hosting_type: tech?.hosting_type ?? null,
        technology_version_id: r.technology_version_id,
        version_label: r.technology_version_id ? versions.get(r.technology_version_id) ?? null : null,
        installed_version: r.installed_version,
        standard_support_end: r.technology_version_id ? versionDates.get(r.technology_version_id)?.standard ?? null : null,
        extended_support_end: r.technology_version_id ? versionDates.get(r.technology_version_id)?.extended ?? null : null,
        environment: r.environment,
        // Hosted: the deployment, its label's pieces beside the environment (an environment may hold several).
        app_instance_id: r.app_instance_id,
        deployment: r.deployment,
        asset_id: r.asset_id,
        asset_name: r.asset_id ? assets.get(r.asset_id)?.name ?? null : null,
        // The server's SRV-n, from the labels already read: the address of its page.
        asset_reference: r.asset_id ? assets.get(r.asset_id)?.asset_reference ?? null : null,
        via_asset_id: r.via_asset_id,
        via_asset_name: r.via_asset_id ? assets.get(r.via_asset_id)?.name ?? null : null,
        // Every asset that carries it (a host, a cluster's members), by name; the one `via` otherwise.
        via_assets: (r.via_asset_ids ?? (r.via_asset_id ? [r.via_asset_id] : []))
          .map((id) => ({ id, name: assets.get(id)?.name ?? null, reference: assets.get(id)?.asset_reference ?? null })),
        notes: removable && r.link_id ? notes.get(r.link_id) ?? null : null,
        source: r.source,
        is_operating_system: subject === 'asset' && r.kind === 'installed' && r.is_operating_system === true,
        // Carried through a host only (its hypervisor): the platform underneath, shown apart.
        through_host: r.kind === 'carried' && r.through_host === true,
      };
    });
    const order: Record<string, number> = { installed: 0, declared: 0, carried: 1, hosted: 1 };
    // The marked operating system leads the installed links.
    items.sort((a, b) => Number(b.is_operating_system) - Number(a.is_operating_system)
      || order[a.kind] - order[b.kind]
      || String(a.technology_name ?? '').localeCompare(String(b.technology_name ?? ''), 'en', { sensitivity: 'base' })
      || String(a.environment ?? '').localeCompare(String(b.environment ?? ''))
      || String(a.asset_name ?? '').localeCompare(String(b.asset_name ?? '')));
    return items;
  }

  private async readAsset(mg: EntityManager, tenantId: string, assetId: string) {
    const id = String(assetId || '').trim().toLowerCase();
    const rows: Array<{ id: string }> = UUID_RE.test(id)
      ? await mg.query(`SELECT id FROM assets WHERE tenant_id = $1 AND id = $2`, [tenantId, id])
      : await mg.query(`SELECT id FROM assets WHERE tenant_id = $1 AND upper(asset_reference) = upper($2)`, [tenantId, String(assetId || '').trim()]);
    if (!rows[0]) throw new NotFoundException('Asset not found');
    return rows[0];
  }

  private async readApplicationId(mg: EntityManager, tenantId: string, applicationId: string): Promise<string> {
    const raw = String(applicationId || '').trim();
    const rows: Array<{ id: string }> = UUID_RE.test(raw)
      ? await mg.query(`SELECT id FROM applications WHERE tenant_id = $1 AND id = $2`, [tenantId, raw.toLowerCase()])
      : /^APP-\d+$/i.test(raw)
        ? await mg.query(`SELECT id FROM applications WHERE tenant_id = $1 AND upper(sequential_id) = upper($2)`, [tenantId, raw])
        : [];
    if (!rows[0]) throw new NotFoundException('Application not found');
    return rows[0].id;
  }

  private async readProcessId(mg: EntityManager, tenantId: string, processId: string, lock: boolean): Promise<string> {
    const id = String(processId || '').trim().toLowerCase();
    if (!UUID_RE.test(id)) throw new NotFoundException('Business process not found');
    const rows = await mg.query(
      `SELECT id FROM business_processes WHERE tenant_id = $1 AND id = $2${lock ? ' FOR NO KEY UPDATE' : ''}`,
      [tenantId, id],
    );
    if (!rows[0]) throw new NotFoundException('Business process not found');
    return rows[0].id;
  }

  private async assetLabels(mg: EntityManager, tenantId: string, ids: Array<string | null>) {
    const wanted = Array.from(new Set(ids.filter((id): id is string => !!id)));
    const rows: Array<{ id: string; name: string; asset_reference: string | null; kind: string; status: string | null; environment: string | null; operating_system: string | null; is_cluster: boolean }> = wanted.length
      ? await mg.query(
        `SELECT a.id, a.name, a.asset_reference, a.kind, a.status, a.environment,
                ${operatingSystemLabelSql('a')} AS operating_system, COALESCE(a.is_cluster, false) AS is_cluster
           FROM assets a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])`,
        [tenantId, wanted],
      )
      : [];
    return new Map(rows.map((row) => [row.id, row]));
  }

  private async applicationLabels(mg: EntityManager, tenantId: string, ids: string[]) {
    const wanted = Array.from(new Set(ids));
    const rows: Array<{ id: string; name: string; sequential_id: string | null; criticality: string | null; external_facing: boolean; lifecycle: string | null; it_owner_names: string[] }> = wanted.length
      ? await mg.query(
        `SELECT a.id, a.name, a.sequential_id, a.criticality, COALESCE(a.external_facing, false) AS external_facing, a.lifecycle,
                ARRAY(
                  SELECT NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '')
                    FROM application_owners o JOIN users u ON u.id = o.user_id AND u.tenant_id = o.tenant_id
                   WHERE o.tenant_id = a.tenant_id AND o.application_id = a.id AND o.owner_type = 'it'
                   ORDER BY lower(u.last_name), lower(u.first_name), u.id
                ) AS it_owner_names
           FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])`,
        [tenantId, wanted],
      )
      : [];
    return new Map(rows.map((row) => [row.id, { ...row, it_owner_names: (row.it_owner_names ?? []).filter(Boolean) }]));
  }

  private async versionLabels(mg: EntityManager, tenantId: string, ids: Array<string | null>) {
    const wanted = Array.from(new Set(ids.filter((id): id is string => !!id)));
    const rows: Array<{ id: string; label: string }> = wanted.length
      ? await mg.query(`SELECT id, label FROM technology_versions WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, wanted])
      : [];
    return new Map(rows.map((row) => [row.id, row.label]));
  }

  private async versionDates(mg: EntityManager, tenantId: string, ids: Array<string | null>) {
    const wanted = Array.from(new Set(ids.filter((id): id is string => !!id)));
    const rows: Array<{ id: string; standard: string | null; extended: string | null }> = wanted.length
      ? await mg.query(
        `SELECT id, to_char(standard_support_end, 'YYYY-MM-DD') AS standard,
                to_char(extended_support_end, 'YYYY-MM-DD') AS extended
           FROM technology_versions WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
        [tenantId, wanted],
      )
      : [];
    return new Map(rows.map((row) => [row.id, { standard: row.standard, extended: row.extended }]));
  }

  private async linkNotes(mg: EntityManager, tenantId: string, side: LinkSide, ids: Array<string | null>) {
    const wanted = Array.from(new Set(ids.filter((id): id is string => !!id)));
    const rows: Array<{ id: string; notes: string | null }> = wanted.length
      ? await mg.query(`SELECT id, notes FROM ${side}_technologies WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, wanted])
      : [];
    return new Map(rows.map((row) => [row.id, row.notes]));
  }
}
