import { Injectable } from '@nestjs/common';
import { cellOf, readMasterDataFile, rowError, rowProblemErrors, type CsvLanguage, type ImportReportError } from '../common/csv-sheet';
import { ListExportFile, writeListExport } from '../common/csv/list-export';
import { ATTACHMENT_MAX_BYTES, csvImportMulterOptions, fixMulterFilename, uploadedBytes } from '../common/upload';
import type { ExportFileFormat } from '../common/xlsx/format';
import { InventoryReadingService, noReading, type ReadingCounts } from './inventory-reading.service';
import { boundedText, INVENTORY_LIMITS, type InventoryHost, type InventoryOpts, type SoftwareComponent } from './inventory.types';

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
    const read = await readMasterDataFile({
      file: uploadedBytes(request.file), fields: COLUMNS, fieldLabels: INVENTORY_FILE_COLUMNS, keys: [['server']], language: request.language, maxRows: INVENTORY_FILE_ROWS,
    });
    const report = (errors: ImportReportError[], reading: ReadingCounts = noReading()): InventoryFileResult => ({
      ok: errors.length === 0, dryRun: request.dryRun, total: read.rows.length,
      inserted: reading.added, updated: reading.updated, unchanged: Math.max(0, reading.installations - reading.added - reading.updated),
      errors: errors.slice(0, ERRORS_SHOWN), warnings: [], ignoredColumns: read.ignoredColumns, reading,
    });
    if (read.headerError) return report([read.headerError]);

    const errors: ImportReportError[] = [];
    const hosts = new Map<string, InventoryHost>();
    // A server is its identifier, else its full name, else its name; a row that gives only the name follows the other rows of that name.
    type Row = (typeof read.rows)[number];
    const nameOf = (row: Row) => boundedText(cellOf(row, 'server'), INVENTORY_LIMITS.host);
    const idOf = (row: Row) => (boundedText(cellOf(row, 'server_id'), INVENTORY_LIMITS.externalId) ?? boundedText(cellOf(row, 'fqdn'), INVENTORY_LIMITS.externalId))?.toLowerCase();
    const byName = new Map<string, string>();
    for (const row of read.rows) {
      const [name, id] = [nameOf(row)?.toLowerCase(), idOf(row)];
      if (name && id && !byName.has(name)) byName.set(name, id);
    }
    for (const row of read.rows) {
      errors.push(...rowProblemErrors(row));
      const cell = (column: Column) => cellOf(row, column);
      const name = nameOf(row);
      if (!name) { errors.push(rowError(row.line, 'server', 'CSV_SERVER_REQUIRED', 'Name the server.')); continue; }
      const id = idOf(row) ?? byName.get(name.toLowerCase()) ?? name.toLowerCase();
      const host = hosts.get(id) ?? { host: { external_id: id, name }, os: {}, software: [] };
      hosts.set(id, host);
      // A server's own cells may stand on any of its rows: the first one filled counts.
      host.host.fqdn ||= cell('fqdn');
      host.host.serial ||= cell('serial');
      host.host.kind ||= cell('server_type');
      host.os!.name ||= cell('operating_system');
      host.os!.version ||= cell('os_version');
      host.os!.build ||= cell('os_build');
      const software = cell('software');
      if (!software) continue;
      const said = cell('component').trim().toLowerCase();
      const component = said ? (Object.keys(COMPONENTS) as SoftwareComponent[]).find((key) => COMPONENTS[key].includes(said)) : null;
      if (component === undefined) {
        errors.push(rowError(row.line, 'component', 'CSV_COMPONENT_UNKNOWN', `"${said.slice(0, 50)}" is not one of: system, built_in, update.`, { value: said.slice(0, 50) }));
        continue;
      }
      host.software.push({ publisher: cell('publisher'), name: software, version: cell('version'), package_format: cell('package_format'), component });
    }
    if (errors.length > 0) return report(errors);

    const load = () => this.reading.read('file', Array.from(hosts.values()), opts, { complete: request.complete, filename: fixMulterFilename(request.file.originalname) });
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
