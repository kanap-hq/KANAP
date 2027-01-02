import { csvSeparatorOf, readImportText } from '../../common/csv-sheet/read';
import { escapeLikePattern } from '../../common/ag-grid-filtering';
import { BadRequestException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { takenRefusal } from '../../common/duplicate-name';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, ILike, Repository } from 'typeorm';
import { CoaTemplate } from './coa-template.entity';
import { parseString } from '@fast-csv/parse';
import { format } from '@fast-csv/format';
import { AuditService } from '../../audit/audit.service';
import { denormalizeCsvFormulaValue, denormalizeCsvRow } from '../../common/csv/csv-export.service';
import { writeCsvLine } from '../../common/csv-sheet/write';
import { headerMismatchError } from '../../common/csv-sheet';
import { CsvDecodeError } from '../../common/csv-sheet/decode';
import { ACCOUNT_NUMBER_MAX_DIGITS, ACCOUNT_NUMBER_RULE, parseAccountNumber, readAccountNumber } from '../../accounts/account-number';
import { uploadedBytes } from '../../common/upload';
import { assertNameGiven } from '../../common/required-name';

/** The OPEX/CAPEX nature of a template account (`nature` column, optional, empty = both). */
const NATURES = ['opex', 'capex'] as const;
/** Headers a payload may leave out: older payloads have no `nature` column. */
const OPTIONAL_HEADERS = ['nature'];

function natureOf(value: unknown): 'opex' | 'capex' | null | undefined {
  const text = (value ?? '').toString().trim().toLowerCase();
  if (text === '') return null;
  return (NATURES as readonly string[]).includes(text) ? (text as 'opex' | 'capex') : undefined;
}

function invalidNature(value: unknown): string {
  return `Invalid nature '${(value ?? '').toString().trim()}'. Use 'opex', 'capex' or leave it empty.`;
}

/** A version the template code already has for its country (or among the global templates). */
function templateVersionTaken(code: string, version: string) {
  return takenRefusal(HttpStatus.CONFLICT, 'Template version already exists for this country and code', {
    code: 'COA_TEMPLATE_VERSION_TAKEN', params: { code, version },
  });
}

/** An account number another account of the template has. */
function templateAccountNumberTaken(message: string, number: number) {
  return takenRefusal(HttpStatus.CONFLICT, message, { code: 'COA_TEMPLATE_ACCOUNT_NUMBER_TAKEN', params: { number } });
}

@Injectable()
export class AdminCoaTemplatesService {
  constructor(
    @InjectRepository(CoaTemplate) private readonly repo: Repository<CoaTemplate>,
    private readonly audit: AuditService,
  ) {}

  private getRepo(manager?: EntityManager) { return manager ? manager.getRepository(CoaTemplate) : this.repo; }

  private toTemplateAuditSnapshot(template: CoaTemplate | null) {
    if (!template) return null;
    const { csv_payload, ...rest } = template as any;
    return {
      ...rest,
      csv_payload_length: typeof csv_payload === 'string' ? csv_payload.length : 0,
    };
  }

  private csvHeaders(): string[] {
    return [
      'account_number',
      'account_name',
      'native_name',
      'description',
      'consolidation_account_number',
      'consolidation_account_name',
      'consolidation_account_description',
      'status',
      'nature',
    ];
  }

  private async parseTemplateRows(csv: string): Promise<Array<Record<string, any>>> {
    // A payload saved as uploaded may come from any export: its separator is read from the header.
    const delimiter = csvSeparatorOf(csv) ?? ';';
    const rows: Record<string, any>[] = [];
    await new Promise<void>((resolve, reject) => {
      parseString(csv, { headers: true, delimiter, ignoreEmpty: true, trim: true })
        .on('data', (rawRow: Record<string, string>) => {
          // A payload uploaded from a neutralised accounts export carries the protective
          // apostrophe; accounts.importCsv strips it too, so both readers agree.
          const row = denormalizeCsvRow(rawRow);
          // A number outside the accounts' bound (15 digits) reads as empty, like any other invalid value.
          const toInt = (v: any): number | null => parseAccountNumber((v ?? '').toString());
          const statusRaw = (row['status'] ?? 'enabled').toString().trim().toLowerCase();
          rows.push({
            account_number: toInt(row['account_number']) ?? 0,
            account_name: (row['account_name'] ?? '').toString().trim(),
            native_name: ((row['native_name'] ?? '').toString().trim()) || null,
            description: ((row['description'] ?? '').toString().trim()) || null,
            consolidation_account_number: toInt(row['consolidation_account_number']),
            consolidation_account_name: ((row['consolidation_account_name'] ?? '').toString().trim()) || null,
            consolidation_account_description: ((row['consolidation_account_description'] ?? '').toString().trim()) || null,
            status: statusRaw === 'disabled' ? 'disabled' : 'enabled',
            // A stored value outside the list reads as empty (the editors only write valid ones).
            nature: natureOf(row['nature']) ?? null,
          });
        })
        .on('end', () => resolve())
        .on('error', (err) => reject(err));
    });
    return rows;
  }

  private async encodeTemplateRows(rows: Array<Record<string, any>>): Promise<string> {
    const delimiter = ';';
    const headers = this.csvHeaders();
    // Ensure deterministic order: account_number ASC
    const sorted = [...rows].sort((a, b) => Number(a.account_number) - Number(b.account_number));
    const chunks: string[] = [];
    return await new Promise<string>((resolve, reject) => {
      try {
        // No formula neutralisation here: this encodes the payload stored in
        // coa_templates.csv_payload, which parseTemplateRows reads back. It is not an export.
        const stream = format({ headers, delimiter });
        stream.on('data', (chunk) => chunks.push(chunk.toString('utf8')));
        stream.on('end', () => resolve('\ufeff' + chunks.join('')));
        for (const r of sorted) {
          stream.write({
            account_number: r.account_number ?? '',
            account_name: r.account_name ?? '',
            native_name: r.native_name ?? '',
            description: r.description ?? '',
            consolidation_account_number: r.consolidation_account_number ?? '',
            consolidation_account_name: r.consolidation_account_name ?? '',
            consolidation_account_description: r.consolidation_account_description ?? '',
            status: r.status ?? 'enabled',
            nature: r.nature ?? '',
          });
        }
        stream.end();
      } catch (e) {
        reject(e);
      }
    });
  }

  private async getTemplateCsv(id: string, opts?: { manager?: EntityManager }): Promise<string> {
    const found = await this.get(id, opts);
    return found.csv_payload || ('\ufeff' + this.csvHeaders().join(';') + '\n');
  }

  private validateRowPayload(body: any) {
    const account_number = parseAccountNumber(body?.account_number);
    const account_name = (body?.account_name ?? '').toString().trim();
    const status = (body?.status ?? 'enabled').toString().trim().toLowerCase();
    if (account_number == null) throw new BadRequestException(`account_number ${ACCOUNT_NUMBER_RULE}`);
    const consolidationRaw = body?.consolidation_account_number;
    const consolidation_account_number = consolidationRaw === '' || consolidationRaw == null ? null : parseAccountNumber(consolidationRaw);
    if (consolidationRaw !== '' && consolidationRaw != null && consolidation_account_number == null) {
      throw new BadRequestException(`consolidation_account_number ${ACCOUNT_NUMBER_RULE}`);
    }
    if (!account_name) throw new BadRequestException('account_name is required');
    if (status && status !== 'enabled' && status !== 'disabled') throw new BadRequestException(`Invalid status '${status}'. Use 'enabled' or 'disabled'.`);
    const nature = natureOf(body?.nature);
    if (nature === undefined) throw new BadRequestException(invalidNature(body?.nature));
    return {
      account_number,
      account_name,
      native_name: ((body?.native_name ?? '').toString().trim()) || null,
      description: ((body?.description ?? '').toString().trim()) || null,
      consolidation_account_number,
      consolidation_account_name: ((body?.consolidation_account_name ?? '').toString().trim()) || null,
      consolidation_account_description: ((body?.consolidation_account_description ?? '').toString().trim()) || null,
      status: status === 'disabled' ? 'disabled' : 'enabled',
      nature,
    };
  }

  async list(query: any, opts?: { manager?: EntityManager }) {
    const repo = this.getRepo(opts?.manager);
    const page = Math.max(1, parseInt(query.page ?? '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? '20', 10) || 20));
    const skip = (page - 1) * limit;
    const sortParam: string = query.sort ?? 'updated_at:DESC';
    const [field, dir] = String(sortParam).split(':');
    const direction = (dir || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
    const q: string | undefined = query.q?.toString();
    const where: any = {};
    // The search reads the typed value as it is: `\`, `%` and `_` are characters of it, escaped
    // once here for the four columns it searches.
    const like = q ? ILike(`%${escapeLikePattern(q)}%`) : undefined;
    if (like) Object.assign(where, { template_name: like });
    const [items, total] = await repo.findAndCount({
      where: like ? [
        { template_name: like },
        { template_code: like },
        { country_iso: like },
        { version: like },
      ] : where,
      order: { [field]: direction as any },
      skip,
      take: limit,
      select: ['id','country_iso','template_code','template_name','version','is_global','loaded_by_default','created_at','updated_at'],
    });
    return { items, total, page, limit };
  }

  async get(id: string, opts?: { manager?: EntityManager }) {
    const repo = this.getRepo(opts?.manager);
    const found = await repo.findOne({ where: { id } });
    if (!found) throw new NotFoundException('Template not found');
    return found;
  }

  async create(
    body: { country_iso?: string; template_code?: string; template_name?: string; version?: string; is_global?: boolean; loaded_by_default?: boolean },
    userId?: string | null,
    opts?: { manager?: EntityManager },
  ) {
    const repo = this.getRepo(opts?.manager);
    const is_global = !!body.is_global;
    const country_iso_raw = (body.country_iso || '').toUpperCase();
    const country_iso = is_global ? null : country_iso_raw;
    const template_code = String(body.template_code || '').trim();
    const template_name = String(body.template_name || '').trim();
    const version = String(body.version || '').trim();
    if (!is_global) {
      if (!country_iso || country_iso.length !== 2) throw new BadRequestException('country_iso is required and must be 2 letters');
    }
    if (!template_code) throw new BadRequestException('template_code is required');
    assertNameGiven(template_name, 'create', 'template_name');
    if (!version) throw new BadRequestException('version is required');
    try {
      if (is_global && body.loaded_by_default) {
        await repo.manager.query(`UPDATE coa_templates SET loaded_by_default = false WHERE is_global = true AND loaded_by_default = true`);
      }
      const saved = await repo.save(repo.create({ country_iso, template_code, template_name, version, is_global, loaded_by_default: !!body.loaded_by_default }));
      await this.audit.log(
        {
          table: 'coa_templates',
          recordId: saved.id,
          action: 'create',
          before: null,
          after: this.toTemplateAuditSnapshot(saved),
          userId: userId ?? null,
        },
        { manager: opts?.manager ?? repo.manager },
      );
      return saved;
    } catch (e: any) {
      if (e?.code === '23505') throw templateVersionTaken(template_code, version);
      throw e;
    }
  }

  async update(
    id: string,
    body: Partial<{ country_iso: string | null; template_code: string; template_name: string; version: string; csv_payload: string | null; is_global: boolean; loaded_by_default: boolean }>,
    userId?: string | null,
    opts?: { manager?: EntityManager; skipAudit?: boolean },
  ) {
    const repo = this.getRepo(opts?.manager);
    const existing = await repo.findOne({ where: { id } });
    if (!existing) throw new NotFoundException('Template not found');
    assertNameGiven(body.template_name, 'update', 'template_name');
    const before = this.toTemplateAuditSnapshot(existing);
    if (body.is_global != null) {
      existing.is_global = !!body.is_global;
      if (existing.is_global) existing.country_iso = null;
    }
    if (body.country_iso !== undefined && !existing.is_global) existing.country_iso = (body.country_iso ?? '').toString().toUpperCase();
    if (body.template_code != null) existing.template_code = String(body.template_code);
    if (body.template_name !== undefined) existing.template_name = String(body.template_name);
    if (body.version != null) existing.version = String(body.version);
    if (body.csv_payload !== undefined) existing.csv_payload = body.csv_payload;
    if (body.loaded_by_default != null) {
      const nextLoaded = !!body.loaded_by_default;
      if (nextLoaded && existing.is_global) {
        await repo.manager.query(`UPDATE coa_templates SET loaded_by_default = false WHERE is_global = true AND loaded_by_default = true AND id <> $1`, [existing.id]);
      }
      existing.loaded_by_default = nextLoaded;
    }
    try {
      const saved = await repo.save(existing);
      if (!opts?.skipAudit) {
        await this.audit.log(
          {
            table: 'coa_templates',
            recordId: saved.id,
            action: 'update',
            before,
            after: this.toTemplateAuditSnapshot(saved),
            userId: userId ?? null,
          },
          { manager: opts?.manager ?? repo.manager },
        );
      }
      return saved;
    } catch (e: any) {
      if (e?.code === '23505') throw templateVersionTaken(existing.template_code, existing.version);
      throw e;
    }
  }

  async delete(id: string, userId?: string | null, opts?: { manager?: EntityManager }) {
    const repo = this.getRepo(opts?.manager);
    const existing = await repo.findOne({ where: { id } });
    if (!existing) throw new NotFoundException('Template not found');
    await repo.delete({ id });
    await this.audit.log(
      {
        table: 'coa_templates',
        recordId: id,
        action: 'delete',
        before: this.toTemplateAuditSnapshot(existing),
        after: null,
        userId: userId ?? null,
      },
      { manager: opts?.manager ?? repo.manager },
    );
  }

  /**
   * The template's file, its columns and rows as stored, written by the shared writer (separator `;`,
   * the one its import reads). The import and the accounts screen read back the same accounts.
   */
  async exportCsv(id: string) {
    const found = await this.get(id);
    const filename = `${found.template_code}_${found.version}.csv`;
    const [headers = this.csvHeaders(), ...rows] = await this.storedCells(found.csv_payload ?? '');
    const content = `\ufeff${[headers, ...rows].map((cells) => `${writeCsvLine('fr', cells)}\n`).join('')}`;
    return { filename, content };
  }

  /** The cells of a stored payload, line by line, header first; a cell uploaded with the writer's guard is read without it. */
  private async storedCells(csv: string): Promise<string[][]> {
    const lines: string[][] = [];
    await new Promise<void>((resolve, reject) => {
      parseString(csv.replace(/^\ufeff/, ''), { headers: false, delimiter: csvSeparatorOf(csv) ?? ';', ignoreEmpty: true })
        .on('data', (cells: string[]) => lines.push(cells.map(denormalizeCsvFormulaValue)))
        .on('end', () => resolve())
        .on('error', reject);
    });
    return lines;
  }

  async importCsv(id: string, file: Express.Multer.File, dryRun = true, userId?: string | null, opts?: { manager?: EntityManager }) {
    const buf = uploadedBytes(file);
    // A CSV file, or the first sheet of a workbook as CSV text: the template stores that text.
    let content: string;
    let firstSheetOnly: string | undefined;
    try {
      const read = await readImportText(buf);
      content = read.text;
      if (read.format === 'xlsx' && (read.sheetCount ?? 1) > 1) firstSheetOnly = read.sheetName;
    } catch (err) {
      if (err instanceof CsvDecodeError) throw new BadRequestException({ message: err.message, code: err.code });
      throw err;
    }
    // A workbook of several sheets: the name of the one read, with the other notices of a CSV import.
    const notices = firstSheetOnly !== undefined ? { notices: { dates: null, amounts: null, firstSheetOnly } } : {};
    const delimiter = ';';
    const expected = this.csvHeaders();
    let headerOk = false;
    let total = 0;
    const errors: Array<{ row: number; message: string; column?: string; code?: string; params?: Record<string, string | number> }> = [];
    await new Promise<void>((resolve, reject) => {
      parseString(content, { headers: true, delimiter, ignoreEmpty: true, trim: true })
        .on('headers', (headers: string[]) => {
          const missing = expected.filter((h) => !headers.includes(h) && !OPTIONAL_HEADERS.includes(h));
          const extras = headers.filter((h) => !expected.includes(h));
          headerOk = missing.length === 0 && extras.length === 0;
          if (!headerOk) reject(new BadRequestException(headerMismatchError(missing, extras)?.message));
        })
        .on('data', (row: Record<string, string>) => {
          total += 1;
          const cells = denormalizeCsvRow(row);
          const raw = cells['nature'];
          if (natureOf(raw) === undefined) errors.push({ row: total + 1, message: invalidNature(raw) });
          // Account numbers: whole numbers of at most 15 digits (`account-number.ts`); the consolidation number may be empty.
          for (const column of ['account_number', 'consolidation_account_number']) {
            const cell = (cells[column] ?? '').toString().trim();
            if (column === 'consolidation_account_number' && cell === '') continue;
            const reading = readAccountNumber(cell);
            if (reading.value == null) {
              errors.push(reading.problem === 'too_long'
                ? {
                  row: total + 1, column, code: 'CSV_ACCOUNT_NUMBER_TOO_LONG', params: { value: cell, max: ACCOUNT_NUMBER_MAX_DIGITS },
                  message: `${column} '${cell}' has more than ${ACCOUNT_NUMBER_MAX_DIGITS} digits. Use at most ${ACCOUNT_NUMBER_MAX_DIGITS} digits.`,
                }
                : { row: total + 1, column, message: `${column} ${ACCOUNT_NUMBER_RULE}` });
            }
          }
        })
        .on('end', () => resolve())
        .on('error', (err) => reject(err));
    });
    if (!headerOk) throw new BadRequestException('Invalid header');
    if (errors.length > 0) {
      return { ok: false, dryRun, total, inserted: 0, updated: 0, errors, ...notices };
    }
    if (dryRun) {
      return { ok: true, dryRun: true, total, inserted: total, updated: 0, errors: [], ...notices };
    }
    await this.update(id, { csv_payload: content }, userId, { manager: opts?.manager, skipAudit: false });
    return { ok: true, dryRun: false, total, inserted: total, updated: 0, processed: total, errors: [], ...notices };
  }

  // Accounts within a template
  async listAccounts(id: string, query: any, opts?: { manager?: EntityManager; exportAll?: boolean }) {
    const csv = await this.getTemplateCsv(id, opts);
    const rows = await this.parseTemplateRows(csv);
    // Basic search/sort/pagination
    const page = Math.max(1, parseInt(query.page ?? '1', 10) || 1);
    // 100 is the browsing page size. The "select all" path asks for every account, and this
    // inline cap used to truncate it to 100 rows without saying so.
    const maxLimit = opts?.exportAll ? 50_000 : 100;
    const limit = Math.min(maxLimit, Math.max(1, parseInt(query.limit ?? '20', 10) || 20));
    const sortParam: string = query.sort ?? 'account_number:ASC';
    const [field, dirRaw] = String(sortParam).split(':');
    const direction = (dirRaw || 'ASC').toUpperCase() === 'DESC' ? -1 : 1;
    const q = (query.q ?? '').toString().trim().toLowerCase();
    const filtered = q
      ? rows.filter((r) =>
          String(r.account_number ?? '').includes(q) ||
          (r.account_name ?? '').toString().toLowerCase().includes(q),
        )
      : rows;
    const sorted = [...filtered].sort((a, b) => {
      const av = a[field as keyof typeof a];
      const bv = b[field as keyof typeof b];
      if (av == null && bv == null) return 0;
      if (av == null) return -direction;
      if (bv == null) return direction;
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * direction;
      return String(av).localeCompare(String(bv)) * direction;
    });
    const start = (page - 1) * limit;
    const items = sorted.slice(start, start + limit);
    const total = sorted.length;
    return { items, total, page, limit };
  }

  async listAccountIds(id: string, query: any, opts?: { manager?: EntityManager }) {
    const { items } = await this.listAccounts(id, { ...query, page: 1, limit: 100000 }, { ...opts, exportAll: true });
    return { ids: items.map((r) => String(r.account_number)) };
  }

  async getAccount(id: string, accountNumber: string, opts?: { manager?: EntityManager }) {
    const csv = await this.getTemplateCsv(id, opts);
    const rows = await this.parseTemplateRows(csv);
    const num = Number(accountNumber);
    const found = rows.find((r) => Number(r.account_number) === num);
    if (!found) throw new NotFoundException('Account not found in template');
    return found;
  }

  async createAccount(id: string, body: any, userId?: string | null, opts?: { manager?: EntityManager }) {
    const csv = await this.getTemplateCsv(id, opts);
    const rows = await this.parseTemplateRows(csv);
    const payload = this.validateRowPayload(body);
    if (rows.some((r) => Number(r.account_number) === Number(payload.account_number))) {
      throw templateAccountNumberTaken('An account with this account_number already exists in the template', payload.account_number);
    }
    const next = [...rows, payload];
    const encoded = await this.encodeTemplateRows(next);
    await this.update(id, { csv_payload: encoded }, userId, { manager: opts?.manager, skipAudit: true });
    await this.audit.log(
      {
        table: 'coa_template_accounts',
        recordId: id,
        action: 'create',
        before: null,
        after: payload,
        userId: userId ?? null,
      },
      { manager: opts?.manager ?? this.repo.manager },
    );
    return { account_number: payload.account_number };
  }

  async updateAccount(id: string, accountNumber: string, body: any, userId?: string | null, opts?: { manager?: EntityManager }) {
    const csv = await this.getTemplateCsv(id, opts);
    const rows = await this.parseTemplateRows(csv);
    const current = Number(accountNumber);
    const idx = rows.findIndex((r) => Number(r.account_number) === current);
    if (idx < 0) throw new NotFoundException('Account not found in template');
    const before = { ...rows[idx] };
    const payload = this.validateRowPayload({ ...rows[idx], ...body });
    const newNum = Number(payload.account_number);
    if (newNum !== current && rows.some((r, i) => i !== idx && Number(r.account_number) === newNum)) {
      throw templateAccountNumberTaken('Another account with this account_number already exists', newNum);
    }
    rows[idx] = payload;
    const encoded = await this.encodeTemplateRows(rows);
    await this.update(id, { csv_payload: encoded }, userId, { manager: opts?.manager, skipAudit: true });
    await this.audit.log(
      {
        table: 'coa_template_accounts',
        recordId: id,
        action: 'update',
        before,
        after: payload,
        userId: userId ?? null,
      },
      { manager: opts?.manager ?? this.repo.manager },
    );
    return this.getAccount(id, String(payload.account_number), opts);
  }

  async deleteAccount(id: string, accountNumber: string, userId?: string | null, opts?: { manager?: EntityManager }) {
    const csv = await this.getTemplateCsv(id, opts);
    const rows = await this.parseTemplateRows(csv);
    const num = Number(accountNumber);
    const before = rows.find((r) => Number(r.account_number) === num) ?? null;
    const next = rows.filter((r) => Number(r.account_number) !== num);
    if (next.length === rows.length) throw new NotFoundException('Account not found in template');
    const encoded = await this.encodeTemplateRows(next);
    await this.update(id, { csv_payload: encoded }, userId, { manager: opts?.manager, skipAudit: true });
    await this.audit.log(
      {
        table: 'coa_template_accounts',
        recordId: id,
        action: 'delete',
        before,
        after: null,
        userId: userId ?? null,
      },
      { manager: opts?.manager ?? this.repo.manager },
    );
    return { ok: true };
  }

  async bulkDeleteAccounts(id: string, ids: string[], userId?: string | null, opts?: { manager?: EntityManager }) {
    const csv = await this.getTemplateCsv(id, opts);
    const rows = await this.parseTemplateRows(csv);
    const toDelete = new Set(ids.map((x) => Number(x)));
    const deleted: string[] = [];
    const failed: Array<{ id: string; reason: string; code?: string }> = [];
    const next: typeof rows = [];
    const removedRows: typeof rows = [];
    for (const r of rows) {
      const num = Number(r.account_number);
      if (toDelete.has(num)) {
        deleted.push(String(num));
        removedRows.push(r);
      } else {
        next.push(r);
      }
    }
    // Mark missing ones as failed
    for (const idNum of toDelete) {
      if (!deleted.includes(String(idNum))) failed.push({ id: String(idNum), reason: 'Not found', code: 'not_found' });
    }
    const encoded = await this.encodeTemplateRows(next);
    await this.update(id, { csv_payload: encoded }, userId, { manager: opts?.manager, skipAudit: true });
    if (removedRows.length > 0) {
      await this.audit.log(
        {
          table: 'coa_template_accounts',
          recordId: id,
          action: 'delete',
          before: removedRows,
          after: null,
          userId: userId ?? null,
        },
        { manager: opts?.manager ?? this.repo.manager },
      );
    }
    return { deleted, failed };
  }
}
