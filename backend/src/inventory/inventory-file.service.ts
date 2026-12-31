import { Injectable } from '@nestjs/common';
import { cellOf, readMasterDataFile, rowError, rowProblemErrors, type CsvDataRow, type CsvLanguage, type ImportReportError } from '../common/csv-sheet';
import { ListExportFile, writeListExport } from '../common/csv/list-export';
import { ATTACHMENT_MAX_BYTES, csvImportMulterOptions, fixMulterFilename, uploadedBytes } from '../common/upload';
import type { ExportFileFormat } from '../common/xlsx/format';
import { InventoryReadingService, noReading, type ReadingCounts } from './inventory-reading.service';
import { boundedText, INVENTORY_LIMITS, type InventoryHost, type InventoryOpts, type InventorySoftware, type SoftwareComponent } from './inventory.types';

/** One row per software and server: 500 servers with 300 software fit in one file. */
export const INVENTORY_FILE_ROWS = 200_000;
/** Its size follows, where the other imports stop at 1 MB; the front server lets no more through. */
export const inventoryFileMulterOptions = { ...csvImportMulterOptions, limits: { ...csvImportMulterOptions.limits, fileSize: ATTACHMENT_MAX_BYTES } };
const ERRORS_SHOWN = 200;

type Titles = Record<CsvLanguage, string>;
const titles = (en: string, fr: string, de: string, es: string): Titles => ({ en, fr, de, es });

export const INVENTORY_FILE_COLUMNS = {
  server: titles('Server', 'Serveur', 'Server', 'Servidor'),
  server_id: titles('Server ID', 'Identifiant du serveur', 'Server-ID', 'ID del servidor'),
  fqdn: titles('Full name (FQDN)', 'Nom complet (FQDN)', 'Vollständiger Name (FQDN)', 'Nombre completo (FQDN)'),
  serial: titles('Serial number', 'Numéro de série', 'Seriennummer', 'Número de serie'),
  server_type: titles('Machine type', 'Type de machine', 'Maschinentyp', 'Tipo de máquina'),
  site: titles('Location', 'Site', 'Standort', 'Ubicación'),
  operating_system: titles('Operating system', "Système d'exploitation", 'Betriebssystem', 'Sistema operativo'),
  os_version: titles('System version', 'Version du système', 'Systemversion', 'Versión del sistema'),
  os_build: titles('System build', 'Build du système', 'System-Build', 'Compilación del sistema'),
  publisher: titles('Publisher', 'Éditeur', 'Hersteller', 'Editor'),
  software: titles('Software', 'Logiciel', 'Software-Name', 'Software (nombre)'),
  version: titles('Version', 'Version', 'Version', 'Versión'),
  package_format: titles('Package format', 'Format du paquet', 'Paketformat', 'Formato del paquete'),
  component: titles('Component', 'Composant', 'Komponente', 'Componente'),
} as const;
type Column = keyof typeof INVENTORY_FILE_COLUMNS;
const COLUMNS = Object.keys(INVENTORY_FILE_COLUMNS) as Column[];

/** What marks a part of the system, in the four languages; an empty cell is a program. */
const COMPONENTS: Record<SoftwareComponent, readonly string[]> = {
  system: ['system', 'système', 'systeme', 'sistema'],
  built_in: ['built_in', 'built-in', 'built in', 'intégrée', 'integree', 'intégré', 'integre', 'integriert', 'integrada', 'integrado'],
  update: ['update', 'patch', 'mise à jour', 'mise a jour', 'aktualisierung', 'actualización', 'actualizacion'],
};

export interface InventoryFileResult {
  ok: boolean;
  dryRun: boolean;
  total: number;
  inserted: number;
  updated: number;
  unchanged: number;
  errors: ImportReportError[];
  warnings: ImportReportError[];
  ignoredColumns: string[];
  reading: ReadingCounts;
}

/**
 * The servers a file lists, built as its rows are read: a file of 150,000 rows is never held as rows, and
 * a software in one version is kept once for all the servers that have it.
 */
class ServersOfFile {
  readonly errors: ImportReportError[] = [];
  total = 0;
  private readonly byId = new Map<string, InventoryHost>();
  /** Servers whose rows gave only the name so far: another row may still give the identifier. */
  private readonly byName = new Map<string, InventoryHost>();
  private readonly ids = new Map<string, string>();
  private readonly software = new Map<string, InventorySoftware>();

  readonly take = (row: CsvDataRow): void => {
    this.total += 1;
    if (this.errors.length >= ERRORS_SHOWN) return;
    this.errors.push(...rowProblemErrors(row));
    const cell = (column: Column) => cellOf(row, column);
    const name = boundedText(cell('server'), INVENTORY_LIMITS.host);
    if (!name) { this.errors.push(rowError(row.line, 'server', 'CSV_SERVER_REQUIRED', 'Name the server.')); return; }
    const host = this.hostOf(name, (boundedText(cell('server_id'), INVENTORY_LIMITS.externalId) ?? boundedText(cell('fqdn'), INVENTORY_LIMITS.externalId))?.toLowerCase());
    // A server's own cells may stand on any of its rows: the first one filled counts.
    complete(host, { host: { external_id: '', name, fqdn: cell('fqdn'), serial: cell('serial'), kind: cell('server_type'), place: cell('site') }, os: { name: cell('operating_system'), version: cell('os_version'), build: cell('os_build') }, software: [] });
    const software = cell('software');
    if (!software) return;
    const said = cell('component').trim().toLowerCase();
    const component = said ? (Object.keys(COMPONENTS) as SoftwareComponent[]).find((key) => COMPONENTS[key].includes(said)) : null;
    if (component === undefined) {
      this.errors.push(rowError(row.line, 'component', 'CSV_COMPONENT_UNKNOWN', `"${said.slice(0, 50)}" is not one of: system, built_in, update.`, { value: said.slice(0, 50) }));
      return;
    }
    const item: InventorySoftware = { publisher: cell('publisher'), name: software, version: cell('version'), package_format: cell('package_format'), component };
    const key = JSON.stringify(Object.values(item));
    const known = this.software.get(key);
    if (!known) this.software.set(key, item);
    host.software.push(known ?? item);
  };

  /** A server is its identifier, else its full name, else its name; a row that gives only the name follows the other rows of that name. */
  private hostOf(name: string, own: string | undefined): InventoryHost {
    const key = name.toLowerCase();
    if (own && !this.ids.has(key)) this.ids.set(key, own);
    const id = own ?? this.ids.get(key);
    const [list, listed] = id ? [this.byId, id] : [this.byName, key];
    const host = list.get(listed) ?? { host: { external_id: listed, name }, os: {}, software: [] };
    list.set(listed, host);
    return host;
  }

  hosts(): InventoryHost[] {
    for (const [name, host] of this.byName) {
      const id = this.ids.get(name) ?? name;
      const known = this.byId.get(id);
      if (known) { complete(host, known); for (const item of known.software) host.software.push(item); }
      host.host.external_id = id;
      this.byId.set(id, host);
    }
    return Array.from(this.byId.values());
  }
}

/** Fills what a server's rows have not said yet. */
function complete({ host, os }: InventoryHost, more: InventoryHost): void {
  host.fqdn ||= more.host.fqdn;
  host.serial ||= more.host.serial;
  host.kind ||= more.host.kind;
  host.place ||= more.host.place;
  os!.name ||= more.os!.name;
  os!.version ||= more.os!.version;
  os!.build ||= more.os!.build;
}

/** An inventory in a file, CSV or Excel: the same reading as any other source (`InventoryReadingService`). */
@Injectable()
export class InventoryFileService {
  constructor(private readonly reading: InventoryReadingService) {}

  template<F extends ExportFileFormat>(language: CsvLanguage, format: F): ListExportFile<F> {
    return writeListExport({
      format, language, filename: 'software-inventory-template.csv',
      sheetNames: titles('Software inventory', 'Inventaire logiciel', 'Softwareinventar', 'Inventario de software'),
      headers: COLUMNS.map((column) => INVENTORY_FILE_COLUMNS[column][language]), rows: [],
    });
  }

  /** Checks a file, and loads it unless `dryRun`: the check is the same work, undone. */
  async import(request: { file: Express.Multer.File; dryRun: boolean; complete: boolean; language: CsvLanguage }, opts: InventoryOpts): Promise<InventoryFileResult> {
    const servers = new ServersOfFile();
    const read = await readMasterDataFile({
      file: uploadedBytes(request.file), fields: COLUMNS, fieldLabels: INVENTORY_FILE_COLUMNS, keys: [['server']], language: request.language, maxRows: INVENTORY_FILE_ROWS, onRow: servers.take, lenientHeaders: true,
    });
    const report = (errors: ImportReportError[], reading: ReadingCounts = noReading()): InventoryFileResult => ({
      ok: errors.length === 0, dryRun: request.dryRun, total: read.headerError ? 0 : servers.total,
      inserted: reading.added, updated: reading.updated, unchanged: Math.max(0, reading.installations - reading.added - reading.updated),
      errors: errors.slice(0, ERRORS_SHOWN), warnings: [], ignoredColumns: read.ignoredColumns, reading,
    });
    if (read.headerError) return report([read.headerError]);
    if (servers.errors.length > 0) return report(servers.errors);

    const hosts = servers.hosts();
    const load = () => this.reading.read('file', hosts, opts, { complete: request.complete, filename: fixMulterFilename(request.file.originalname) });
    if (!request.dryRun) return report([], await load());
    await opts.manager.query('SAVEPOINT inventory_check');
    try {
      return report([], await load());
    } finally {
      await opts.manager.query('ROLLBACK TO SAVEPOINT inventory_check');
      await opts.manager.query('RELEASE SAVEPOINT inventory_check');
    }
  }
}
