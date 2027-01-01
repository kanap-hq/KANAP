import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditService, type AuditSourceOptions } from '../audit/audit.service';
import { clustersWithMembers, osClusterWithMembersRefusal } from '../assets/asset-rules';
import { allocateItemNumbers } from '../common/item-number.service';
import { linkProvenance, numberFromInventory, provenanceParams, type LinkSource } from '../common/link-provenance';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { resolveHostingType } from './hosting-type';
import { TechnologyCatalogService, type CatalogProduct, type CatalogVersion } from './catalog/technology-catalog.service';
import { TechnologyCpeEvents } from './technology-cpe-events';
import { installedVersionFollows, installedVersionKept, installedVersionNeedsSystem, installedVersionOf, versionChangeLabels, type VersionPrefixes } from './installed-version';
import {
  operatingSystemLabel,
  shippedOperatingSystemCode,
  splitOperatingSystemLabel,
  type OperatingSystemCode,
} from './operating-system-codes';
import { defaultVulnerabilityAlerts } from '../vulnerabilities/vulnerability-alerts';
import { readTechnology, resolveVersionLabel, UUID_RE } from './technology-rows';
import { matchVersionLabel } from './version-label-match';
import { everyKind, kindAnd, RECORD_KINDS } from './software-kind';

/**
 * The operating system of a server is one technology link marked `is_operating_system`
 * (lot T3). One mark per server: the partial unique index `uq_asset_technologies_one_os`.
 * A technology of family `operating_system` takes the mark when the server has none
 * (`onAssetLinkAdded`). When that marked link is removed, the oldest remaining link of
 * the same family takes it (`onInstalledLinkRemoved`). A cluster is never marked automatically;
 * `setOperatingSystem` marks a cluster with no member and refuses one that has members
 * (`os_cluster_with_members`). Clearing is always accepted.
 *
 * `resolve` turns a label, or one of the 19 old shipped codes, into a technology and an
 * optional version. `setOperatingSystem` writes the mark from that label. The CSV, the
 * assistant, Netbox and PUT `/assets/:id/operating-system` all write through it, so a
 * label can still mark a technology of another family (ESXi, for instance).
 */

export type ResolvedOperatingSystem = {
  technology_id: string;
  technology_version_id: string | null;
  /** The exact number (`installed-version.ts`): null clears it, left out it follows the version. */
  installed_version?: string | null;
};

export type ResolveOptions = {
  /**
   * Gates step 6 only (a technology that is not in the tenant and not in the shipped catalog).
   * A missing version of a technology already matched is created either way. A shipped code
   * adopts its product either way.
   */
  create: boolean;
  /** Recorded on the link by `setOperatingSystem`, not on the technology. */
  source?: LinkSource;
  /**
   * The version is found by its label, case aside, and never by a prefix (`matchVersionLabel`): an
   * import whose version match the person undid (lot I3 of 26.11.9). Missing, it is created as written.
   */
  exactVersion?: boolean;
  /**
   * Whose write it is, and its source (Kad's card; left out on the screen): the history rows of a
   * technology or a version created on the way (adopted from the catalog, or new) carry them.
   */
  userId?: string | null;
  audit?: AuditSourceOptions;
};

/**
 * What `resolve` would do with a label, without writing (lot I3 of 26.11.9): the label the server
 * would show, the version the label writes, and how that version is found: as written (case
 * aside), by a prefix rule (`22.04` for `22.04 LTS`, a match the imports list), or created.
 */
export type OperatingSystemPreview = {
  label: string;
  /** Where the technology comes from: the tenant's, a shipped product to adopt, or a new one. */
  technology: 'tenant' | 'catalog' | 'created';
  written: string | null;
  version: { how: 'exact' | 'prefix' | 'created'; label: string } | null;
};

type Dates = { standard: string | null; extended: string | null };

const EMPTY_DATES: Dates = { standard: null, extended: null };

@Injectable()
export class OperatingSystemService {
  constructor(
    private readonly audit: AuditService,
    private readonly itOps: ItOpsSettingsService,
    private readonly catalog: TechnologyCatalogService,
    @Optional() private readonly cpeEvents?: TechnologyCpeEvents,
  ) {}

  /**
   * The operating system of one asset: `Windows Server 2019`, `Cisco Meraki` when the link
   * has no version, null when the server has none. Prefer `labelsOf` for a list.
   */
  async labelOf(mg: EntityManager, tenantId: string, assetId: string): Promise<string | null> {
    const labels = await this.labelsOf(mg, tenantId, [assetId]);
    return labels.get(assetId) ?? null;
  }

  /**
   * The operating system of each asset, in one query. Assets with no marked link are absent
   * from the map. Never one query per asset.
   */
  async labelsOf(mg: EntityManager, tenantId: string, assetIds: readonly string[]): Promise<Map<string, string>> {
    const ids = Array.from(new Set(assetIds.filter((id) => UUID_RE.test(id))));
    if (ids.length === 0) return new Map();
    const rows: Array<{ asset_id: string; name: string; version: string | null }> = await mg.query(
      `SELECT at.asset_id, t.name, v.label AS version
         FROM asset_technologies at
         JOIN technologies t ON t.tenant_id = at.tenant_id AND t.id = at.technology_id${everyKind('the system the server is marked with')}
         LEFT JOIN technology_versions v ON v.tenant_id = at.tenant_id AND v.id = at.technology_version_id
        WHERE at.tenant_id = $1 AND at.is_operating_system AND at.asset_id = ANY($2::uuid[])`,
      [tenantId, ids],
    );
    return new Map(rows.map((row) => [row.asset_id, operatingSystemLabel(row.name, row.version)]));
  }

  /**
   * Choices a Netbox platform can be matched to. `code` and `label` are the same readable text,
   * which is what the map stores and what the resolver writes. Tenant technologies of family
   * `operating_system` come first (the name, then each version), then shipped operating-system
   * products the tenant has not adopted. A technology of another family is not offered here.
   */
  async mappingChoices(mg: EntityManager, tenantId: string): Promise<Array<{ code: string; label: string }>> {
    const choices: Array<{ code: string; label: string }> = [];
    const seen = new Set<string>();
    const push = (label: string | null | undefined) => {
      const text = String(label ?? '').trim();
      const key = text.toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      choices.push({ code: text, label: text });
    };

    const rows: Array<{ name: string; version: string | null }> = await mg.query(
      `SELECT t.name, v.label AS version
         FROM technologies t
         LEFT JOIN technology_versions v ON v.tenant_id = t.tenant_id AND v.technology_id = t.id
        WHERE t.tenant_id = $1 AND t.family = 'operating_system'${kindAnd('t', ['technology'])}
        ORDER BY lower(t.name), lower(v.label) NULLS FIRST`,
      [tenantId],
    );
    let lastName: string | null = null;
    for (const row of rows) {
      if (row.name !== lastName) {
        push(row.name);
        lastName = row.name;
      }
      if (row.version?.trim()) push(operatingSystemLabel(row.name, row.version));
    }

    const adopted: Array<{ catalog_key: string }> = await mg.query(
      `SELECT catalog_key FROM technologies WHERE tenant_id = $1 AND catalog_key IS NOT NULL${kindAnd(null, RECORD_KINDS)}`,
      [tenantId],
    );
    const adoptedKeys = new Set(adopted.map((row) => row.catalog_key));
    for (const product of this.catalog.all()) {
      if (product.family !== 'operating_system' || adoptedKeys.has(product.key)) continue;
      push(product.name);
      for (const version of product.versions) push(operatingSystemLabel(product.name, version.label));
    }
    return choices;
  }

  /**
   * A label or an old shipped code, as a technology of the tenant:
   * 1. empty → null;
   * 2. a shipped code (`windows_server_2019`) → that catalog product and its version;
   * 3. a technology whose name is the whole label → it, with no version;
   * 4. the longest technology name that prefixes the label, then a space → it, and the
   *    remainder is the version (found without case, created when missing);
   * 5. the same two steps against the shipped catalog, adopting the product; between 4 and 5
   *    the longer name wins, the tenant's technology on a tie;
   * 6. with `create`, a new technology of family `operating_system` (or `other` when the
   *    tenant's catalog no longer has that family, the same rule as adoption). A last token
   *    that starts with a digit becomes the version.
   */
  async resolve(
    mg: EntityManager,
    tenantId: string,
    label: string | null | undefined,
    opts: ResolveOptions,
  ): Promise<ResolvedOperatingSystem | null> {
    const text = String(label ?? '').trim().replace(/\s+/g, ' ');
    if (!text) return null;

    const shipped = shippedOperatingSystemCode(text);
    if (shipped) return this.resolveShipped(mg, tenantId, shipped, opts);

    const exact: Array<{ id: string }> = await mg.query(
      `SELECT id FROM technologies WHERE tenant_id = $1 AND lower(name) = lower($2)${kindAnd(null, RECORD_KINDS)} LIMIT 1`,
      [tenantId, text],
    );
    if (exact[0]) return { technology_id: exact[0].id, technology_version_id: null };

    // The longest name wins between the tenant's technologies and the shipped products, the
    // tenant on a tie: with a technology "Oracle", "Oracle Linux 9" adopts Oracle Linux.
    const prefixed = await this.prefixTechnology(mg, tenantId, text);
    const fromCatalog = this.prefixProduct(text);
    if (prefixed && (!fromCatalog || prefixed.length >= fromCatalog.length)) {
      const versionId = await this.ensureVersion(mg, tenantId, prefixed.id, prefixed.remainder, true, EMPTY_DATES, undefined, !opts.exactVersion, opts);
      return { technology_id: prefixed.id, technology_version_id: versionId };
    }

    if (fromCatalog) {
      const technologyId = await this.adopt(mg, tenantId, fromCatalog.product.key, opts);
      if (!fromCatalog.remainder) return { technology_id: technologyId, technology_version_id: null };
      const versionId = await this.ensureVersion(mg, tenantId, technologyId, fromCatalog.remainder, true, EMPTY_DATES, undefined, !opts.exactVersion, opts);
      return { technology_id: technologyId, technology_version_id: versionId };
    }

    if (!opts.create) return null;
    const split = splitOperatingSystemLabel(text);
    if (!split.name) return null;
    const technologyId = await this.createTechnology(mg, tenantId, split.name, opts);
    const versionId = split.version
      ? await this.ensureVersion(mg, tenantId, technologyId, split.version, true, EMPTY_DATES, undefined, true, opts)
      : null;
    return { technology_id: technologyId, technology_version_id: versionId };
  }

  /**
   * What `resolve` (with `create`) would do with `label`, by the same steps, writing nothing: the
   * import of servers says it at the check (lot I3 of 26.11.9). A shipped product the tenant has not
   * adopted is previewed on its catalog versions, as its adoption would write them. Null for an
   * empty label, or a shipped code of no product.
   */
  async preview(
    mg: EntityManager,
    tenantId: string,
    label: string | null | undefined,
    opts: { exactVersion?: boolean } = {},
  ): Promise<OperatingSystemPreview | null> {
    return (await this.find(mg, tenantId, label, opts))?.preview ?? null;
  }

  /**
   * Whether two labels name one system: the same text, or the same branch of the shipped catalog, whatever
   * versions the technology has (`Ubuntu 22.04` typed by hand beside the catalog's `Ubuntu 22.04 LTS`).
   */
  sameBranch(one: string, other: string): boolean {
    const [a, b] = [one, other].map((label) => label.trim().replace(/\s+/g, ' '));
    if (a.toLowerCase() === b.toLowerCase()) return true;
    const [first, second] = [this.prefixProduct(a), this.prefixProduct(b)];
    if (!first?.remainder || !second?.remainder || first.product.key !== second.product.key) return false;
    const [found, also] = [first, second].map(({ remainder }) => matchVersionLabel(first.product.versions, remainder!));
    return found.kind !== 'none' && also.kind !== 'none' && found.row === also.row;
  }

  /** The version the label finds, as an exact number is compared with it (`ofAnotherVersion`); null when it names none. */
  async versionFound(mg: EntityManager, tenantId: string, label: string, opts: { exactVersion?: boolean } = {}): Promise<VersionPrefixes | null> {
    return (await this.find(mg, tenantId, label, opts))?.version ?? null;
  }

  private async find(mg: EntityManager, tenantId: string, label: string | null | undefined, opts: { exactVersion?: boolean }): Promise<Found | null> {
    const text = String(label ?? '').trim().replace(/\s+/g, ' ');
    if (!text) return null;
    const prefix = !opts.exactVersion;

    const shipped = shippedOperatingSystemCode(text);
    if (shipped) {
      const product = this.catalog.shippedProduct(shipped.product);
      if (!product) return null;
      const version = product.versions.find((item) => item.label.toLowerCase() === shipped.version.toLowerCase());
      const adopted = await this.adoptedProduct(mg, tenantId, product);
      return previewVersion(adopted, version?.label ?? shipped.version, false);
    }

    const exact: Array<{ name: string }> = await mg.query(
      `SELECT name FROM technologies WHERE tenant_id = $1 AND lower(name) = lower($2)${kindAnd(null, RECORD_KINDS)} LIMIT 1`,
      [tenantId, text],
    );
    if (exact[0]) return previewVersion({ name: exact[0].name, technology: 'tenant', versions: [] }, null, prefix);

    const prefixed = await this.prefixTechnology(mg, tenantId, text);
    const fromCatalog = this.prefixProduct(text);
    if (prefixed && (!fromCatalog || prefixed.length >= fromCatalog.length)) {
      return previewVersion({ name: prefixed.name, technology: 'tenant', versions: await this.versionLabels(mg, tenantId, prefixed.id) }, prefixed.remainder, prefix);
    }
    if (fromCatalog) {
      const adopted = await this.adoptedProduct(mg, tenantId, fromCatalog.product);
      return previewVersion(adopted, fromCatalog.remainder, prefix);
    }

    const split = splitOperatingSystemLabel(text);
    if (!split.name) return null;
    return previewVersion({ name: split.name, technology: 'created', versions: [] }, split.version, prefix);
  }

  /**
   * The technology a shipped product's adoption lands on, and the version labels it would then have:
   * a product not adopted yet gets the catalog's versions; one adopted already keeps the workspace's,
   * as its adoption adds none back (`TechnologyCatalogService.adopt`), so the check says what the load does.
   */
  private async adoptedProduct(mg: EntityManager, tenantId: string, product: CatalogProduct): Promise<PreviewTechnology> {
    const existing: Array<{ id: string; name: string }> = await mg.query(
      `SELECT id, name FROM technologies
        WHERE tenant_id = $1 AND (catalog_key = $2 OR lower(name) = lower($3))${kindAnd(null, RECORD_KINDS)}
        ORDER BY (catalog_key = $2) DESC NULLS LAST LIMIT 1`,
      [tenantId, product.key, product.name],
    );
    if (!existing[0]) return { name: product.name, technology: 'catalog', versions: product.versions };
    return { name: existing[0].name, technology: 'tenant', versions: await this.versionLabels(mg, tenantId, existing[0].id) };
  }

  private async versionLabels(mg: EntityManager, tenantId: string, technologyId: string): Promise<VersionPrefixes[]> {
    return mg.query(
      `SELECT label, cpe_version, build_prefixes FROM technology_versions WHERE tenant_id = $1 AND technology_id = $2 ORDER BY lower(label), id`,
      [tenantId, technologyId],
    );
  }

  /**
   * Mark `resolved` as the asset's operating system, or clear it when `resolved` is null.
   * The asset row is locked first (`SELECT … FOR UPDATE`), so two writes on one server run
   * one after the other and the partial unique index never sees two marks.
   *
   * The target link: a link of the same technology whose version is the one asked (null
   * included). Otherwise, when a version is asked, a link of that technology with no version,
   * which takes the version. Otherwise the marked link when it is of that technology: it takes the
   * version too (Windows Server 2016 then 2019 leaves 2019 only), and the history says both.
   * Otherwise a new link. Another link that already names another version is left as it is.
   *
   * The previous mark: the link that loses it is deleted, whatever its technology, unless it is
   * the target link itself. Netbox, the CSV, the assistant and the screen all write through here,
   * so an upgrade never piles up old versions on the server.
   *
   * The exact number: the one given (null clears it), else the one the server had, while it is a
   * number of the version written.
   *
   * `audit`: the source of the link's history rows (Kad's card); without it, the person's.
   */
  async setOperatingSystem(
    mg: EntityManager,
    tenantId: string,
    assetId: string,
    resolved: ResolvedOperatingSystem | null,
    source: LinkSource,
    userId?: string | null,
    audit?: AuditSourceOptions,
    sourceRef?: string | null,
  ): Promise<{ ok: true; link_id: string | null; changed: boolean }> {
    const { id, is_cluster } = await this.lockAsset(mg, tenantId, assetId);
    // A cluster with no declared member keeps its operating system; one with members has none.
    if (resolved && is_cluster && (await clustersWithMembers(mg, tenantId, [id])).size > 0) {
      throw osClusterWithMembersRefusal();
    }
    const provenance = linkProvenance(source, sourceRef);
    const [marked]: Array<LinkRow> = await mg.query(
      `SELECT id, asset_id, technology_id, technology_version_id, installed_version, is_operating_system, source, source_ref, notes
         FROM asset_technologies
        WHERE tenant_id = $1 AND asset_id = $2 AND is_operating_system`,
      [tenantId, id],
    );
    const versionId = resolved?.technology_version_id ?? null;
    const given = resolved?.installed_version;

    if (!resolved) {
      if (!marked) return { ok: true, link_id: null, changed: false };
      await this.deleteLink(mg, tenantId, marked, userId, audit);
      await this.cpeEvents?.emitForSubjects(mg, tenantId, 'asset', [id]);
      return { ok: true, link_id: null, changed: true };
    }

    if (
      marked
      && marked.technology_id === resolved.technology_id
      && marked.technology_version_id === versionId
      && marked.source === provenance.source
      // An exact number an inventory filled stays its own as long as nobody writes another one.
      && (marked.source_ref === provenance.source_ref || (!provenance.source_ref && numberFromInventory(marked)))
      && (given === undefined || given === marked.installed_version)
    ) {
      return { ok: true, link_id: marked.id, changed: false };
    }

    const [same]: Array<LinkRow> = await mg.query(
      `SELECT id, asset_id, technology_id, technology_version_id, installed_version, is_operating_system, source, source_ref, notes
         FROM asset_technologies
        WHERE tenant_id = $1 AND asset_id = $2 AND technology_id = $3
          AND technology_version_id IS NOT DISTINCT FROM $4`,
      [tenantId, id, resolved.technology_id, versionId],
    );
    let blank: LinkRow | undefined;
    if (!same && versionId) {
      [blank] = await mg.query(
        `SELECT id, asset_id, technology_id, technology_version_id, installed_version, is_operating_system, source, source_ref, notes
           FROM asset_technologies
          WHERE tenant_id = $1 AND asset_id = $2 AND technology_id = $3 AND technology_version_id IS NULL
          ORDER BY is_operating_system DESC, created_at, id
          LIMIT 1`,
        [tenantId, id, resolved.technology_id],
      );
    }
    const target = same ?? blank ?? (marked?.technology_id === resolved.technology_id ? marked : undefined);
    const previous = blank?.installed_version ?? (marked?.technology_id === resolved.technology_id ? marked.installed_version : null);
    const installedVersion = given !== undefined
      ? given
      : same?.installed_version ?? await installedVersionKept(mg, tenantId, previous, versionId, !!blank?.installed_version || marked?.technology_version_id === null);
    if (marked && marked.id !== target?.id) await this.deleteLink(mg, tenantId, marked, userId, audit);
    // Some flaws of its other software hold on one system alone (`distribution-platforms.ts`): they are judged again under the new one.
    // A first system only takes some away, which the next run of the feed does.
    const another = !!marked && (marked.technology_id !== resolved.technology_id || marked.technology_version_id !== versionId);

    if (target) {
      await this.markLink(mg, tenantId, target, versionId, installedVersion, provenance, userId, audit);
      if (another) await this.cpeEvents?.emitForSubjects(mg, tenantId, 'asset', [id]);
      else if (target.technology_version_id !== versionId || target.installed_version !== installedVersion) {
        await this.cpeEvents?.emit({ manager: mg, tenantId, technologyId: resolved.technology_id, products: [] });
      }
      return { ok: true, link_id: target.id, changed: true };
    }

    const [inserted]: Array<{ id: string }> = await mg.query(
      `INSERT INTO asset_technologies (
         tenant_id, asset_id, technology_id, technology_version_id, is_operating_system, source, source_ref, observed_at, installed_version
       ) VALUES ($1, $2, $3, $4, true, $5, $6, $7, $8)
       ON CONFLICT ON CONSTRAINT asset_technologies_key DO UPDATE
         SET is_operating_system = true, source = EXCLUDED.source, source_ref = EXCLUDED.source_ref,
             observed_at = EXCLUDED.observed_at, installed_version = EXCLUDED.installed_version, updated_at = now()
       RETURNING id`,
      [tenantId, id, resolved.technology_id, versionId, ...provenanceParams(provenance), installedVersion],
    );
    await this.audit.log({
      table: 'asset_technologies', recordId: resolved.technology_id, action: 'create', before: null,
      after: {
        id: inserted.id, asset_id: id, technology_version_id: versionId, installed_version: installedVersion,
        is_operating_system: true, source: provenance.source,
      },
      userId: userId ?? null,
      ...auditSource(audit),
    }, { manager: mg });
    if (another) await this.cpeEvents?.emitForSubjects(mg, tenantId, 'asset', [id]);
    else await this.cpeEvents?.emit({ manager: mg, tenantId, technologyId: resolved.technology_id, products: [] });
    return { ok: true, link_id: inserted.id, changed: true };
  }

  /**
   * After POST `/assets/:id/technologies`: mark the new link when the asset is not a cluster,
   * has no marked link yet, and the technology is of family `operating_system`. An explicit
   * `is_operating_system` still goes through `markLinkById` (the previous marked link is deleted).
   */
  async onAssetLinkAdded(
    mg: EntityManager,
    tenantId: string,
    assetId: string,
    linkId: string,
    source: LinkSource,
    userId?: string | null,
    requested?: boolean,
    audit?: AuditSourceOptions,
  ): Promise<{ ok: true; link_id: string | null; changed: boolean }> {
    if (requested) return this.markLinkById(mg, tenantId, linkId, source, userId, audit);
    return this.maybeMarkAddedLink(mg, tenantId, assetId, linkId, userId, audit);
  }

  /**
   * Around DELETE `/assets/:id/technologies/:linkId`. The asset row is locked first
   * (`SELECT … FOR UPDATE`), then `remove` deletes the link. When that link was the
   * operating system and the asset is not a cluster, the mark passes to the oldest
   * remaining link of family `operating_system` (`created_at`, then `id`). A cluster,
   * or a server with no such link left, simply loses the mark.
   */
  async onInstalledLinkRemoved(
    mg: EntityManager,
    tenantId: string,
    assetId: string,
    linkId: string,
    remove: () => Promise<{ ok: boolean; changed: boolean }>,
    userId?: string | null,
  ): Promise<{ ok: boolean; changed: boolean }> {
    const { id: lockedId, is_cluster } = await this.lockAsset(mg, tenantId, assetId);
    const id = String(linkId || '').trim().toLowerCase();
    let wasMarked = false;
    if (UUID_RE.test(id)) {
      const [row]: Array<{ is_operating_system: boolean }> = await mg.query(
        `SELECT is_operating_system FROM asset_technologies
          WHERE tenant_id = $1 AND asset_id = $2 AND id = $3`,
        [tenantId, lockedId, id],
      );
      wasMarked = row?.is_operating_system === true;
    }
    const result = await remove();
    if (!result.changed || !wasMarked || is_cluster) return result;
    await this.cpeEvents?.emitForSubjects(mg, tenantId, 'asset', [lockedId]);
    const [next]: Array<LinkRow> = await mg.query(
      `SELECT at.id, at.asset_id, at.technology_id, at.technology_version_id, at.installed_version, at.is_operating_system, at.source, at.source_ref, at.notes
         FROM asset_technologies at
         JOIN technologies t ON t.tenant_id = at.tenant_id AND t.id = at.technology_id
        WHERE at.tenant_id = $1 AND at.asset_id = $2 AND t.family = 'operating_system'${kindAnd('t', ['technology'])}
        ORDER BY at.created_at, at.id
        LIMIT 1`,
      [tenantId, lockedId],
    );
    if (next) await this.writeMark(mg, tenantId, next, true, userId);
    return result;
  }

  /**
   * Mark the link `linkId` (already installed on the asset) as the operating system.
   * The previous marked link is deleted, the rule of `setOperatingSystem`.
   */
  async markLinkById(
    mg: EntityManager,
    tenantId: string,
    linkId: string,
    source: LinkSource,
    userId?: string | null,
    audit?: AuditSourceOptions,
  ): Promise<{ ok: true; link_id: string | null; changed: boolean }> {
    const id = String(linkId || '').trim().toLowerCase();
    if (!UUID_RE.test(id)) throw new NotFoundException('Link not found');
    const [row]: Array<{ asset_id: string; technology_id: string; technology_version_id: string | null }> = await mg.query(
      `SELECT asset_id, technology_id, technology_version_id FROM asset_technologies WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id],
    );
    if (!row) throw new NotFoundException('Link not found');
    return this.setOperatingSystem(
      mg, tenantId, row.asset_id,
      { technology_id: row.technology_id, technology_version_id: row.technology_version_id },
      source, userId, audit,
    );
  }

  /**
   * The exact number of the server's operating system alone (a file's column, Kad): null clears it.
   * Refused on a server without an operating system, which has nothing to number.
   */
  async setInstalledVersion(
    mg: EntityManager,
    tenantId: string,
    assetId: string,
    installedVersion: string | null,
    source: LinkSource,
    userId?: string | null,
    audit?: AuditSourceOptions,
  ): Promise<{ ok: true; link_id: string | null; changed: boolean }> {
    const { id } = await this.lockAsset(mg, tenantId, assetId);
    const [marked]: Array<ResolvedOperatingSystem & { id: string; installed_version: string | null }> = await mg.query(
      `SELECT id, technology_id, technology_version_id, installed_version FROM asset_technologies
        WHERE tenant_id = $1 AND asset_id = $2 AND is_operating_system`,
      [tenantId, id],
    );
    if (!marked && installedVersion) throw installedVersionNeedsSystem();
    if (!marked || marked.installed_version === installedVersion) return { ok: true, link_id: marked?.id ?? null, changed: false };
    return this.setOperatingSystem(
      mg, tenantId, id,
      { technology_id: marked.technology_id, technology_version_id: marked.technology_version_id, installed_version: installedVersion },
      source, userId, audit,
    );
  }

  /** Whether the server keeps its exact number once its operating system is `label`, writing nothing (Kad's card). */
  async keepsInstalledVersion(mg: EntityManager, tenantId: string, assetId: string, label: string): Promise<boolean> {
    const next = await this.preview(mg, tenantId, label);
    if (!next) return false;
    const versions: Array<VersionPrefixes & { name: string; installed_version: string; from_unknown: boolean }> = await mg.query(
      `SELECT t.name, at.technology_version_id IS NULL AS from_unknown, v.label, v.cpe_version, v.build_prefixes, at.installed_version
         FROM asset_technologies at
         JOIN technologies t ON t.tenant_id = at.tenant_id AND t.id = at.technology_id
         JOIN technology_versions v ON v.tenant_id = at.tenant_id AND v.technology_id = at.technology_id
        WHERE at.tenant_id = $1 AND at.asset_id = $2 AND at.is_operating_system AND at.installed_version IS NOT NULL${everyKind('the system the server is marked with')}`,
      [tenantId, assetId],
    );
    return versions.some((version) => operatingSystemLabel(version.name, version.label) === next.label
      && installedVersionFollows(version.installed_version, version.from_unknown, version));
  }

  /**
   * `technology_id` plus a version id or a label, and an exact number (`installed_version`, left out:
   * the stored one follows the version), the body of PUT `/assets/:id/operating-system`.
   */
  async setFromBody(
    mg: EntityManager,
    tenantId: string,
    assetId: string,
    body: { technology_id?: unknown; technology_version_id?: unknown; version_label?: unknown; installed_version?: unknown } | null,
    source: LinkSource,
    userId?: string | null,
  ): Promise<{ ok: true; link_id: string | null; changed: boolean }> {
    const technologyId = String(body?.technology_id ?? '').trim();
    if (!technologyId) return this.setOperatingSystem(mg, tenantId, assetId, null, source, userId);
    const tech = await readTechnology(mg, tenantId, technologyId);
    const versionId = await this.versionFromBody(mg, tenantId, tech.id, body ?? {}, userId);
    return this.setOperatingSystem(
      mg, tenantId, assetId,
      {
        technology_id: tech.id,
        technology_version_id: versionId,
        ...(body && 'installed_version' in body ? { installed_version: installedVersionOf(body.installed_version) } : {}),
      },
      source, userId,
    );
  }

  private async resolveShipped(
    mg: EntityManager,
    tenantId: string,
    shipped: OperatingSystemCode,
    opts: ResolveOptions,
  ): Promise<ResolvedOperatingSystem> {
    const product = this.catalog.shippedProduct(shipped.product);
    if (!product) throw new BadRequestException(`Unknown operating system product: ${shipped.product}.`);
    const technologyId = await this.adopt(mg, tenantId, product.key, opts);
    const version = product.versions.find((item) => item.label.toLowerCase() === shipped.version.toLowerCase());
    const dates = this.datesOf(version, shipped);
    const versionId = await this.ensureVersion(
      mg, tenantId, technologyId, version?.label ?? shipped.version, true, dates,
      version ? { ...version, catalog_key: `${product.key}:${version.key}` } : undefined,
      true,
      opts,
    );
    return { technology_id: technologyId, technology_version_id: versionId };
  }

  /** Shipped dates first; the old catalog fills a side the shipped version leaves empty. */
  private datesOf(version: CatalogVersion | undefined, shipped: OperatingSystemCode): Dates {
    return {
      standard: version?.standard_support_end || shipped.standardSupportEnd || null,
      extended: version?.extended_support_end || shipped.extendedSupportEnd || null,
    };
  }

  /** The product adopted as the screen adopts it, by the person (and Kad's card), in their language; by a synchronisation, in the workspace's. */
  private async adopt(mg: EntityManager, tenantId: string, key: string, by: WrittenBy): Promise<string> {
    const result = await this.catalog.adopt(key, { manager: mg, tenantId, userId: by.userId ?? null, audit: by.audit });
    return result.technology.id;
  }

  private async prefixTechnology(
    mg: EntityManager,
    tenantId: string,
    label: string,
  ): Promise<{ id: string; name: string; remainder: string; length: number } | null> {
    const rows: Array<{ id: string; name: string }> = await mg.query(
      `SELECT id, name FROM technologies
        WHERE tenant_id = $1${kindAnd(null, RECORD_KINDS)}
          AND char_length($2) > char_length(name)
          AND lower(left($2, char_length(name))) = lower(name)
          AND substr($2, char_length(name) + 1, 1) = ' '
        ORDER BY char_length(name) DESC
        LIMIT 1`,
      [tenantId, label],
    );
    if (!rows[0]) return null;
    return { id: rows[0].id, name: rows[0].name, remainder: label.slice(rows[0].name.length).trim(), length: rows[0].name.length };
  }

  private prefixProduct(label: string): { product: CatalogProduct; remainder: string | null; length: number } | null {
    const products = this.catalog.all();
    const exact = products.find((product) => product.name.toLowerCase() === label.toLowerCase());
    if (exact) return { product: exact, remainder: null, length: exact.name.length };
    const matches = products.filter((product) => {
      if (label.length <= product.name.length) return false;
      return label.slice(0, product.name.length).toLowerCase() === product.name.toLowerCase()
        && label[product.name.length] === ' ';
    });
    matches.sort((a, b) => b.name.length - a.name.length);
    if (!matches[0]) return null;
    return { product: matches[0], remainder: label.slice(matches[0].name.length).trim(), length: matches[0].name.length };
  }

  private async createTechnology(mg: EntityManager, tenantId: string, name: string, by: WrittenBy): Promise<string> {
    if (name.length > 200) throw new BadRequestException('Name is longer than 200 characters.');
    const settings = await this.itOps.getSettings(tenantId, { manager: mg });
    const family = (settings.technologyFamilies ?? []).some((item) => item.code === 'operating_system')
      ? 'operating_system'
      : 'other';
    const hostingType = resolveHostingType(settings.hostingTypes, 'on_prem');
    const itemNumber = await allocateItemNumbers('technology', tenantId, 1, mg);
    const inserted: Array<{ id: string }> = await mg.query(
      `INSERT INTO technologies (tenant_id, item_number, kind, name, family, hosting_type, vulnerability_alerts)
       VALUES ($1, $2, 'technology', $3, $4, $5, $6)
       ON CONFLICT (tenant_id, lower(name)) WHERE kind <> 'application' DO NOTHING
       RETURNING id`,
      [tenantId, itemNumber, name, family, hostingType, defaultVulnerabilityAlerts({ family })],
    );
    const id = inserted[0]?.id ?? (await mg.query(
      `SELECT id FROM technologies WHERE tenant_id = $1 AND lower(name) = lower($2)${kindAnd(null, RECORD_KINDS)}`,
      [tenantId, name],
    ))[0]?.id;
    if (!id) throw new BadRequestException('The operating system could not be created.');
    if (inserted[0]) {
      const after = await readTechnology(mg, tenantId, id);
      await this.audit.log({
        table: 'technologies', recordId: id, action: 'create', before: null, after, userId: by.userId ?? null, ...auditSource(by.audit),
      }, { manager: mg });
    }
    return id;
  }

  /**
   * The version `label` of the technology: by its label, case aside, else (with `prefix`, never
   * for a shipped version) the only version a prefix rule finds (`matchVersionLabel`, lot I3 of
   * 26.11.9: `22.04` finds `22.04 LTS`). Created as written when missing and `create` is set.
   * Empty date columns take `dates` (never a date already set). A shipped version also
   * receives its `cpe_version`, build prefixes and catalog key when the row is created.
   */
  private async ensureVersion(
    mg: EntityManager,
    tenantId: string,
    technologyId: string,
    label: string,
    create: boolean,
    dates: Dates,
    shipped?: CatalogVersion & { catalog_key: string },
    prefix = true,
    by: WrittenBy = {},
  ): Promise<string | null> {
    const text = shipped?.label ?? label.trim();
    if (!text) return null;
    if (text.length > 100) throw new BadRequestException('Version is longer than 100 characters.');
    const versions: Array<{ id: string; label: string; standard_support_end: string | null; extended_support_end: string | null }> = await mg.query(
      `SELECT id, label, to_char(standard_support_end, 'YYYY-MM-DD') AS standard_support_end,
              to_char(extended_support_end, 'YYYY-MM-DD') AS extended_support_end
         FROM technology_versions
        WHERE tenant_id = $1 AND technology_id = $2
        ORDER BY lower(label), id`,
      [tenantId, technologyId],
    );
    const found = matchVersionLabel(versions, text, { prefix: prefix && !shipped });
    if (found.kind !== 'none') {
      await this.fillEmptyDates(mg, tenantId, found.row, dates);
      return found.row.id;
    }
    if (!create) return null;
    const standard = dates.standard;
    const extended = dates.extended && (!standard || dates.extended >= standard) ? dates.extended : null;
    const inserted: Array<{ id: string }> = await mg.query(
      `INSERT INTO technology_versions (
         tenant_id, technology_id, label, cpe_version, build_prefixes, standard_support_end, extended_support_end, catalog_key
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (tenant_id, technology_id, lower(label)) DO NOTHING
       RETURNING id`,
      [
        tenantId, technologyId, text,
        shipped?.cpe_version ?? null,
        shipped?.build_prefixes ?? [],
        standard, extended,
        shipped?.catalog_key ?? null,
      ],
    );
    if (inserted[0]) {
      // Its own history row, `recordId` the technology, as the Versions tab writes it.
      await this.audit.log({
        table: 'technology_versions', recordId: technologyId, action: 'create', before: null,
        after: { id: inserted[0].id, technology_id: technologyId, label: text },
        userId: by.userId ?? null, ...auditSource(by.audit),
      }, { manager: mg });
      return inserted[0].id;
    }
    const resolved = await resolveVersionLabel(mg, tenantId, technologyId, text, { create: false, prefix: false });
    return resolved?.id ?? null;
  }

  private async fillEmptyDates(
    mg: EntityManager,
    tenantId: string,
    row: { id: string; standard_support_end: string | null; extended_support_end: string | null },
    dates: Dates,
  ) {
    const standard = row.standard_support_end || dates.standard || null;
    let extended = row.extended_support_end || dates.extended || null;
    if (standard && extended && extended < standard) extended = row.extended_support_end;
    if (standard === row.standard_support_end && extended === row.extended_support_end) return;
    await mg.query(
      `UPDATE technology_versions
          SET standard_support_end = $3, extended_support_end = $4
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, row.id, standard, extended],
    );
  }

  private async versionFromBody(
    mg: EntityManager,
    tenantId: string,
    technologyId: string,
    body: { technology_version_id?: unknown; version_label?: unknown },
    userId?: string | null,
  ): Promise<string | null> {
    const rawId = body.technology_version_id;
    if (rawId !== undefined && rawId !== null && String(rawId).trim() !== '') {
      const id = String(rawId).trim().toLowerCase();
      if (!UUID_RE.test(id)) throw new BadRequestException('Version not found.');
      const rows = await mg.query(
        `SELECT 1 FROM technology_versions WHERE tenant_id = $1 AND technology_id = $2 AND id = $3`,
        [tenantId, technologyId, id],
      );
      if (rows.length === 0) throw new BadRequestException('Version not found.');
      return id;
    }
    const versionLabel = body.version_label;
    if (versionLabel !== undefined && versionLabel !== null && String(versionLabel).trim() !== '') {
      return this.ensureVersion(mg, tenantId, technologyId, String(versionLabel), true, EMPTY_DATES, undefined, true, { userId });
    }
    return null;
  }

  private async lockAsset(
    mg: EntityManager,
    tenantId: string,
    assetId: string,
  ): Promise<{ id: string; is_cluster: boolean }> {
    const raw = String(assetId || '').trim();
    const rows: Array<{ id: string; is_cluster: boolean }> = UUID_RE.test(raw)
      ? await mg.query(
        `SELECT id, COALESCE(is_cluster, false) AS is_cluster FROM assets WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [tenantId, raw.toLowerCase()],
      )
      : await mg.query(
        `SELECT id, COALESCE(is_cluster, false) AS is_cluster FROM assets
          WHERE tenant_id = $1 AND upper(asset_reference) = upper($2) FOR UPDATE`,
        [tenantId, raw],
      );
    if (!rows[0]) throw new NotFoundException('Asset not found');
    return rows[0];
  }

  /**
   * Mark the newly installed link when nothing else is the OS yet and the technology is an
   * operating system. Runs under the asset row lock. A cluster, another family, or an existing
   * mark leave the link as a regular installation.
   */
  private async maybeMarkAddedLink(
    mg: EntityManager,
    tenantId: string,
    assetId: string,
    linkId: string,
    userId?: string | null,
    audit?: AuditSourceOptions,
  ): Promise<{ ok: true; link_id: string | null; changed: boolean }> {
    const id = String(linkId || '').trim().toLowerCase();
    if (!UUID_RE.test(id)) return { ok: true, link_id: null, changed: false };
    const { id: lockedId, is_cluster } = await this.lockAsset(mg, tenantId, assetId);
    if (is_cluster) return { ok: true, link_id: id, changed: false };
    const [marked]: Array<{ id: string }> = await mg.query(
      `SELECT id FROM asset_technologies WHERE tenant_id = $1 AND asset_id = $2 AND is_operating_system`,
      [tenantId, lockedId],
    );
    if (marked) return { ok: true, link_id: marked.id, changed: false };
    const [row]: Array<LinkRow & { family: string }> = await mg.query(
      `SELECT at.id, at.asset_id, at.technology_id, at.technology_version_id, at.installed_version, at.is_operating_system, at.source, at.source_ref, at.notes, t.family
         FROM asset_technologies at
         JOIN technologies t ON t.tenant_id = at.tenant_id AND t.id = at.technology_id
        WHERE at.tenant_id = $1 AND at.asset_id = $2 AND at.id = $3${kindAnd('t', ['technology'])}`,
      [tenantId, lockedId, id],
    );
    if (!row || row.family !== 'operating_system') return { ok: true, link_id: id, changed: false };
    await this.writeMark(mg, tenantId, row, true, userId, audit);
    return { ok: true, link_id: row.id, changed: true };
  }

  private async writeMark(
    mg: EntityManager,
    tenantId: string,
    row: LinkRow,
    marked: boolean,
    userId?: string | null,
    audit?: AuditSourceOptions,
  ) {
    await mg.query(
      `UPDATE asset_technologies SET is_operating_system = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
      [tenantId, row.id, marked],
    );
    await this.audit.log({
      table: 'asset_technologies', recordId: row.technology_id, action: 'update',
      before: { id: row.id, asset_id: row.asset_id, is_operating_system: !marked },
      after: { id: row.id, asset_id: row.asset_id, is_operating_system: marked },
      userId: userId ?? null,
      ...auditSource(audit),
    }, { manager: mg });
  }

  private async markLink(
    mg: EntityManager,
    tenantId: string,
    row: LinkRow,
    versionId: string | null,
    installedVersion: string | null,
    provenance: ReturnType<typeof linkProvenance>,
    userId?: string | null,
    audit?: AuditSourceOptions,
  ) {
    await mg.query(
      `UPDATE asset_technologies
          SET technology_version_id = $3, installed_version = $7, is_operating_system = true,
              source = $4, source_ref = $5, observed_at = $6, updated_at = now()
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, row.id, versionId, ...provenanceParams(provenance), installedVersion],
    );
    const [labelBefore, labelAfter] = await versionChangeLabels(mg, tenantId, row.technology_version_id, versionId);
    await this.audit.log({
      table: 'asset_technologies', recordId: row.technology_id, action: 'update',
      before: {
        id: row.id, asset_id: row.asset_id, technology_version_id: row.technology_version_id, ...labelBefore, installed_version: row.installed_version,
        source: row.source, is_operating_system: row.is_operating_system,
      },
      after: {
        id: row.id, asset_id: row.asset_id, technology_version_id: versionId, ...labelAfter, installed_version: installedVersion,
        source: provenance.source, is_operating_system: true,
      },
      userId: userId ?? null,
      ...auditSource(audit),
    }, { manager: mg });
  }

  private async deleteLink(mg: EntityManager, tenantId: string, row: LinkRow, userId?: string | null, audit?: AuditSourceOptions) {
    const removed: Array<Record<string, unknown>> = await mg.query(
      `WITH d AS (
         DELETE FROM asset_technologies WHERE tenant_id = $1 AND id = $2 RETURNING *
       ) SELECT * FROM d`,
      [tenantId, row.id],
    );
    if (removed[0]) {
      await this.audit.log({
        table: 'asset_technologies', recordId: row.technology_id, action: 'delete',
        before: removed[0], after: null, userId: userId ?? null, ...auditSource(audit),
      }, { manager: mg });
      await this.cpeEvents?.emit({ manager: mg, tenantId, technologyId: row.technology_id, products: [] });
    }
  }
}

/** Who writes a technology or a version created on the way, and its source (`ResolveOptions`). */
type WrittenBy = { userId?: string | null; audit?: AuditSourceOptions };

/** The source of a link's history row: Kad's card, or nothing (the person's, `user`). */
function auditSource(audit?: AuditSourceOptions): AuditSourceOptions {
  return audit?.source ? { source: audit.source, sourceRef: audit.sourceRef ?? null } : {};
}

type LinkRow = {
  id: string;
  asset_id: string;
  technology_id: string;
  technology_version_id: string | null;
  installed_version: string | null;
  is_operating_system: boolean;
  source: string;
  source_ref: string | null;
  notes: string | null;
};

/** A technology as `preview` sees it: its name, where it comes from, the version labels it has (or would have). */
type PreviewTechnology = { name: string; technology: OperatingSystemPreview['technology']; versions: VersionPrefixes[] };
type Found = { preview: OperatingSystemPreview; version: VersionPrefixes | null };

/** The preview of a technology and the version `written` against the labels it has (or would have). */
function previewVersion(tech: PreviewTechnology, written: string | null, prefix: boolean): Found {
  const text = written?.trim() ?? '';
  if (!text) return { preview: { label: tech.name, technology: tech.technology, written: null, version: null }, version: null };
  const found = matchVersionLabel(tech.versions, text, { prefix });
  const version = found.kind === 'none' ? { how: 'created' as const, label: text } : { how: found.kind, label: found.row.label };
  return {
    preview: { label: operatingSystemLabel(tech.name, version.label), technology: tech.technology, written: text, version },
    version: found.kind === 'none' ? { label: text, cpe_version: null, build_prefixes: null } : found.row,
  };
}
