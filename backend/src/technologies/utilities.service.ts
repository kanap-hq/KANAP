import { BadRequestException, Injectable } from '@nestjs/common';
import type { ListExportFile } from '../common/csv/list-export';
import { typedTextRows, writeListExport } from '../common/csv/list-export';
import { languageOf } from '../common/csv-sheet';
import type { ExportFileFormat } from '../common/xlsx/format';
import { TechnologiesService, type Opts } from './technologies.service';
import { TechnologyReachService } from './technology-reach.service';
import { sortVersions } from './version-order';

/** A version of a utility and the servers in service it is on. */
export type UtilityVersion = { id: string; label: string; servers: number };

const PAGE = 500;
const EXPORT_LIMIT = 10_000;

/**
 * The list of the utilities: the technologies' own list, filters and counts, with what a utility is
 * read by, its versions. Everything else is `TechnologiesService` asked for the kind `utility`.
 */
@Injectable()
export class UtilitiesService {
  constructor(
    private readonly technologies: TechnologiesService,
    private readonly reach: TechnologyReachService,
  ) {}

  /** `editor`, `q`, the grid's `filters` and the paging: a utility has nothing else to filter on. */
  async list(query: Record<string, any>, opts: Opts) {
    const { q, editor, filters, sort, direction, limit, offset, page: at } = query;
    const { items, ...page } = await this.technologies.list({ q, editor, filters, sort, direction, limit, offset, page: at }, { ...opts, kind: 'utility' });
    const versions = await this.versionsOf(items.map((item) => item.id), opts);
    return {
      ...page,
      items: items.map((item) => ({
        id: item.id,
        kind: item.kind,
        reference: item.reference,
        name: item.name,
        editor: item.editor,
        versions: versions.get(item.id) ?? [],
        servers: item.servers,
        cpe_products: item.cpe_products,
        cve_names: item.cve_names,
        vulnerabilities_to_review: item.vulnerabilities_to_review,
        vulnerabilities_severe: item.vulnerabilities_severe,
        vulnerability_alerts: item.vulnerability_alerts,
        created_at: item.created_at,
        updated_at: item.updated_at,
      })),
    };
  }

  /** The versions of each utility, newest first, with their servers as the list counts them. */
  private async versionsOf(ids: string[], { manager, tenantId }: Opts): Promise<Map<string, UtilityVersion[]>> {
    const out = new Map<string, UtilityVersion[]>();
    if (ids.length === 0) return out;
    const servers = new Map<string, Set<string>>();
    for (const row of await this.reach.serversOfTechnologies(manager, tenantId, ids)) {
      if (!row.technology_version_id) continue;
      if (!servers.has(row.technology_version_id)) servers.set(row.technology_version_id, new Set());
      servers.get(row.technology_version_id)!.add(row.asset_id);
    }
    const rows: Array<{ id: string; technology_id: string; label: string }> = await manager.query(
      `SELECT id, technology_id, label FROM technology_versions WHERE tenant_id = $1 AND technology_id = ANY($2::uuid[]) ORDER BY id`,
      [tenantId, ids],
    );
    for (const { id, technology_id, label } of rows) {
      out.set(technology_id, [...(out.get(technology_id) ?? []), { id, label, servers: servers.get(id)?.size ?? 0 }]);
    }
    for (const [id, versions] of out) out.set(id, sortVersions(versions));
    return out;
  }

  /** The list under its search, filters and sort, as a CSV file or a workbook. */
  async exportList<F extends ExportFileFormat>(query: Record<string, any>, language: unknown, opts: Opts, format: F): Promise<ListExportFile<F>> {
    const lines: string[][] = [];
    for (let offset = 0; ; offset += PAGE) {
      const { items, total } = await this.list({ ...query, limit: PAGE, offset }, opts);
      if (total > EXPORT_LIMIT) throw new BadRequestException(`More than ${EXPORT_LIMIT} rows match: narrow the filters to export them.`);
      lines.push(...items.map((item) => [
        item.reference ?? '', item.name, item.editor ?? '', item.versions.map((version) => version.label).join('; '), String(item.servers),
        item.vulnerabilities_to_review == null ? '' : String(item.vulnerabilities_to_review), item.vulnerability_alerts ? 'Yes' : 'No',
      ]));
      if (items.length < PAGE) break;
    }
    return writeListExport({
      format,
      language: await languageOf(opts.manager, opts.tenantId, opts.userId ?? null, language),
      filename: 'utilities.csv',
      sheetNames: { en: 'Utilities', fr: 'Utilitaires', de: 'Dienstprogramme', es: 'Utilidades' },
      headers: ['Reference', 'Name', 'Editor', 'Versions', 'Servers', 'Vulnerabilities to review', 'In the vulnerability alerts'],
      rows: typedTextRows(format, lines, { 4: 'number', 5: 'number' }),
    });
  }
}
