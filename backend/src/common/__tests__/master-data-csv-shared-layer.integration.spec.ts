import 'dotenv/config';
import { BadRequestException } from '@nestjs/common';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EntityManager, QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { Company } from '../../companies/company.entity';
import { CompaniesService } from '../../companies/companies.service';
import { CompanyMetricsService } from '../../companies/company-metrics.service';
import { Department } from '../../departments/department.entity';
import { DepartmentsService } from '../../departments/departments.service';
import { Role } from '../../roles/role.entity';
import { RolePermission } from '../../permissions/role-permission.entity';
import { RolesService } from '../../roles/roles.service';
import { User } from '../../users/user.entity';
import { UsersService } from '../../users/users.service';
import { SuppliersService } from '../../suppliers/suppliers.service';
import { AccountsService } from '../../accounts/accounts.service';
import { CostCentersService } from '../../cost-centers/cost-centers.service';
import { CostCentersCsvService } from '../../cost-centers/cost-centers-csv.service';
import { AnalyticsCategory } from '../../analytics/analytics-category.entity';
import { AnalyticsCategoriesService } from '../../analytics/analytics-categories.service';
import { AnalyticsCategoriesCsvService } from '../../analytics/analytics-categories-csv.service';
import { AnalyticsLinkedValuesService } from '../../analytics/analytics-linked-values.service';
import {
  CALENDAR_MONTH_HEADERS,
  WorkingDayProfilesCsvService,
} from '../../working-day-profiles/working-day-profiles-csv.service';
import { WorkingDayProfilesService } from '../../working-day-profiles/working-day-profiles.service';
import { CsvLanguage } from '../csv-sheet';
import { ContactsService } from '../../contacts/contacts.service';
import { ContractsService } from '../../contracts/contracts.service';
import { CONTRACT_CSV_HEADERS } from '../../contracts/contract-csv-headers';
import { SUPPLIER_CSV_HEADERS } from '../../suppliers/supplier-csv-headers';
import { BusinessProcessesService } from '../../business-processes/business-processes.service';
import { BusinessProcess } from '../../business-processes/business-process.entity';
import { withImportXlsx } from './import-xlsx-flag';
import { hasLibreOffice, throughLibreOffice, workbookOfCsv } from './workbook-of-csv';

// The master-data files (companies, departments, users, suppliers, accounts,
// cost centers, analytics values, calendars, contacts, contracts, business
// processes) all read through
// `readMasterDataFile` and write through `writeCsv`. This spec is the table of
// what that shared layer promises them:
//
//  - a French export (BOM, `;`, day-first dates) reads back on an English
//    screen: the file's own evidence settles the date order, and only a file
//    with no evidence at all falls back to the screen's language, with a
//    notice;
//  - both separators load, and a Windows-1252 file keeps its accents;
//  - a local `31/12/2027` under day-first is the day it spells, stored at noon
//    UTC;
//  - row errors name the physical line, so a quoted cell spanning two lines
//    shifts the next row to line 4;
//  - a French round trip changes nothing;
//  - re-importing an export counts every row as unchanged and writes nothing;
//  - an end of validity with a time of day exports as its day, and that day
//    read back keeps the stored instant;
//  - an extra cell and an unreadable file are refused;
//  - the accounts file's optional `nature` column: absent, it leaves the
//    stored natures alone; an invalid value is a row error;
//  - an .xlsx workbook made of a file (numbers and days as typed cells)
//    checks and loads with the same counts, errors and stored rows as that
//    file, and so does the workbook of an export and its LibreOffice copy; a
//    workbook of several sheets is read on its first, and with the imports in
//    CSV only (IMPORT_XLSX off) a workbook is refused as before.
//
// Every case runs inside one transaction, rolled back at the end, like
// `master-data-csv-lifecycle.integration.spec.ts`.

const COMPANY = 'Shared layer company';
const DEPARTMENT = 'Shared layer department';
const ROLE = 'Shared layer role';
const SUPPLIER = 'Shared layer supplier';
/** A day above 12: the file itself then settles day-first, on every screen. */
const SETTLED_DAY = '2031-12-31';
const AMBIGUOUS = '01/03/2027';
const MONTH_FIRST_NOTICE = 'Dates read month first: 01/03/2027 is January 3.';
const DAY_FIRST_NOTICE = 'Dates read day first: 01/03/2027 is March 1.';
const EXTRA_CELLS = 'This row has more cells than the header.';
/** A year the companies file carries metric columns for. */
const METRIC_YEAR = new Date().getFullYear();

type Result = {
  ok: boolean;
  inserted?: number;
  updated?: number;
  unchanged?: number;
  errors: Array<{ row: number; message: string }>;
  ignoredColumns: string[];
  notices: { dates: string | null; amounts: string | null; firstSheetOnly?: string };
};

type ImportOptions = { dryRun?: boolean; language?: CsvLanguage };

type Row = Record<string, string>;

type Importer = {
  label: string;
  table: string;
  /** The column a case uses to find the row it wrote. */
  nameColumn: string;
  /** The column read as a date, or null when the file carries none. */
  dateField: string | null;
  /** The free-text cell: the Windows-1252 accent and the quoted newline go here. */
  text: { header: string; column: string; accented: string };
  /** The column that takes a line break: some names refuse control characters, their description does not. */
  wrapped: string;
  /** The value the row's name column takes: the users file names a user by email. */
  key(label: string): string;
  headers(language?: CsvLanguage): Promise<string[]>;
  /** The titles a file writes for its columns, in each language, when they are not the technical names. */
  titles?: Readonly<Record<string, Partial<Record<CsvLanguage, string>>>>;
  base(key: string): Row;
  /** Two meaningful rows for the round trip (distinct codes and numbers). */
  samples(): Row[];
  /** A row this importer must refuse, to place an error on a known line. */
  broken(key: string): Row;
  brokenMessage: RegExp;
  importCsv(content: string | Buffer, options?: ImportOptions): Promise<Result>;
  exportCsv(language?: CsvLanguage): Promise<string>;
  /** The tenant's rows in the meaningful columns only (never `updated_at`). */
  snapshot(runner: QueryRunner, tenantId: string): Promise<Array<Record<string, any>>>;
};

type Seeds = { companyId: string; departmentId: string; coaId: string; axisId: string; supplierId: string };

/** The separator the writer picks for a language: English uses `,`, the others `;`. */
const separatorOf = (language: CsvLanguage = 'en') => (language === 'en' ? ',' : ';');

/** A code from a row key, in the shape the cost-center and calendar files demand. */
const codeOf = (prefix: string, key: string) => `${prefix}-${key.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

const calendarMonths = (value: string) => Object.fromEntries(CALENDAR_MONTH_HEADERS.map((month) => [month, value]));

/** One cell as a spreadsheet writes it: quoted when it holds the separator, a quote or a line break. */
function csvCell(value: string, separator: string): string {
  if (value.includes('"') || value.includes(separator) || value.includes('\n') || value.includes('\r')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** One file: the importer's own headers, then the rows, cells matched by header. */
/** The technical column a header names: its title in `language`, or the column itself. */
function columnOf(importer: Importer, header: string, language: CsvLanguage = 'en'): string {
  const titles = importer.titles ?? {};
  return Object.keys(titles).find((column) => titles[column][language] === header) ?? header;
}

async function fileFor(
  importer: Importer,
  rows: readonly Row[],
  options: { separator?: string; language?: CsvLanguage; bom?: boolean } = {},
): Promise<string> {
  const headers = await importer.headers(options.language);
  const separator = options.separator ?? separatorOf(options.language);
  const lines = [
    headers.join(separator),
    ...rows.map((row) => headers.map((header) => csvCell(row[columnOf(importer, header, options.language)] ?? '', separator)).join(separator)),
  ];
  return `${options.bom ? '\uFEFF' : ''}${lines.join('\n')}\n`;
}

/** The bytes of a text whose `é` is written the Windows-1252 way (0xE9), with no BOM. */
function windows1252(text: string): Buffer {
  const parts: Buffer[] = [];
  text.split('é').forEach((part, index) => {
    if (index > 0) parts.push(Buffer.from([0xe9]));
    parts.push(Buffer.from(part, 'latin1'));
  });
  return Buffer.concat(parts);
}

const headersOf = (content: string, language: CsvLanguage = 'en') =>
  content.replace(/^\uFEFF/, '').split('\n')[0].split(separatorOf(language));

function auditService(manager: EntityManager) {
  return new AuditService(manager.getRepository(AuditLog));
}

/**
 * The eight importers, built on the transaction's manager the way the
 * lifecycle spec builds its four. Each entry owns the cells its file needs and
 * the SQL that reads back what the shared layer stored.
 */
function importers(manager: EntityManager, tenantId: string, seeds: Seeds): Importer[] {
  const audit = auditService(manager);
  const ctx = { manager, tenantId, userId: null };
  const upload = (content: string | Buffer): Express.Multer.File =>
    ({ buffer: typeof content === 'string' ? Buffer.from(content, 'utf8') : content }) as Express.Multer.File;

  // No metrics in these files: the companies export reads none.
  // The real yearly metrics, with no year frozen.
  const metrics = new CompanyMetricsService(undefined as any, audit, { assertNotFrozen: async () => undefined } as any);
  const companies = new CompaniesService(undefined as any, audit, metrics);
  const companyBase = (key: string): Row => ({
    name: key,
    country_iso: 'FR',
    city: 'Lyon',
    base_currency: 'EUR',
    notes: 'Shared layer note',
  });

  const departments = new DepartmentsService(undefined as any, undefined as any, audit);
  const departmentBase = (key: string): Row => ({
    company_name: COMPANY,
    name: key,
    description: 'Shared layer department',
  });

  const users = new UsersService(
    manager.getRepository(User),
    manager.getRepository(Company),
    manager.getRepository(Department),
    new RolesService(manager.getRepository(Role), manager.getRepository(RolePermission)),
    undefined as any,
    undefined as any,
    audit,
  );
  const userBase = (key: string): Row => ({
    email: key,
    first_name: 'Shared',
    last_name: 'Layer',
    role: ROLE,
    company_name: COMPANY,
    department_name: DEPARTMENT,
    status: 'enabled',
  });

  const suppliers = new SuppliersService(undefined as any, audit);
  const supplierBase = (key: string, index = 0): Row => ({
    name: key,
    erp_supplier_id: `ERP-${index + 1}`,
    notes: 'Shared layer note',
  });

  const accounts = new AccountsService(undefined as any, audit);
  const accountBase = (key: string, index = 0): Row => ({
    account_number: String(6100 + index),
    account_name: key,
    native_name: 'Fournisseurs',
    description: 'Shared layer account',
    consolidation_account_number: '4000',
    consolidation_account_name: 'Consolidated',
    consolidation_account_description: 'Shared layer consolidation',
  });

  const costCenters = new CostCentersCsvService(new CostCentersService(audit));
  const costCenterBase = (key: string): Row => ({
    code: codeOf('CC', key),
    kind: 'group',
    name: key,
    description: 'Shared layer cost center',
  });

  const analytics = new AnalyticsCategoriesCsvService(
    new AnalyticsCategoriesService(manager.getRepository(AnalyticsCategory), audit),
    new AnalyticsLinkedValuesService(audit),
  );
  const analyticsBase = (key: string): Row => ({
    axis_code: 'nature',
    name: key,
    description: 'Shared layer value',
  });

  const calendars = new WorkingDayProfilesCsvService(new WorkingDayProfilesService(audit));
  const calendarBase = (key: string): Row => ({
    code: codeOf('CAL', key),
    name: key,
    description: 'Shared layer calendar',
    ...calendarMonths('20'),
    year: '2026',
  });

  const contacts = new ContactsService(undefined as any, undefined as any, undefined as any, undefined as any, audit);
  const contactBase = (key: string): Row => ({
    email: key,
    first_name: 'Shared',
    last_name: 'Layer',
    country: 'FR',
    notes: 'Shared layer contact',
    active: 'true',
  });

  const contractArgs: any[] = Array.from({ length: 10 }, () => undefined);
  contractArgs[4] = audit;
  contractArgs[7] = { syncFromSupplier: async () => undefined };
  const contracts = new (ContractsService as any)(...contractArgs) as ContractsService;
  const contractBase = (key: string): Row => ({
    name: key,
    company_name: COMPANY,
    supplier_name: SUPPLIER,
    start_date: '2026-01-15',
    duration_months: '12',
    auto_renewal: 'yes',
    notice_period_months: '1',
    yearly_amount_at_signature: '1200',
    currency: 'EUR',
    billing_frequency: 'annual',
    notes: 'Shared layer contract',
  });

  const processes = new BusinessProcessesService(
    manager.getRepository(BusinessProcess),
    manager.getRepository(User),
    audit,
  );
  const processBase = (key: string): Row => ({
    name: key,
    process_type: '',
    parent_name: '',
    description: 'Shared layer process',
    notes: '',
  });

  return [
    {
      label: 'companies',
      table: 'companies',
      nameColumn: 'name',
      dateField: 'disabled_at',
      text: { header: 'name', column: 'name', accented: 'Café Léman' },
      wrapped: 'name',
      key: (label) => label,
      headers: async (language) => headersOf((await companies.exportCsv('template', { manager, language })).content, language),
      base: companyBase,
      samples: () => [
        // A yearly metric with a decimal turnover: stored as numeric(18,3), read back as '1250.500'.
        {
          ...companyBase('Round trip company A'),
          status: 'enabled',
          [`headcount_${METRIC_YEAR}`]: '10',
          [`turnover_${METRIC_YEAR}`]: '1250,5',
        },
        { ...companyBase('Round trip company B'), status: 'disabled', disabled_at: '2020-03-31' },
      ],
      broken: (key) => ({ ...companyBase(key), name: '' }),
      brokenMessage: /^name is required$/,
      importCsv: (content, options) =>
        companies.importCsv(
          { file: upload(content), dryRun: !!options?.dryRun, userId: null, language: options?.language },
          { manager },
        ) as Promise<Result>,
      exportCsv: async (language) => (await companies.exportCsv('data', { manager, language })).content,
      snapshot: (runner, id) =>
        runner.query(
          `SELECT name, country_iso, city, base_currency, status::text AS status, disabled_at
             FROM companies WHERE tenant_id = $1 ORDER BY name`,
          [id],
        ),
    },
    {
      label: 'departments',
      table: 'departments',
      nameColumn: 'name',
      dateField: 'disabled_at',
      text: { header: 'name', column: 'name', accented: 'Café Léman' },
      wrapped: 'name',
      key: (label) => label,
      headers: async (language) => headersOf((await departments.exportCsv('template', { manager, language })).content, language),
      base: departmentBase,
      samples: () => [
        { ...departmentBase('Round trip department A'), status: 'enabled' },
        { ...departmentBase('Round trip department B'), status: 'disabled', disabled_at: '2020-03-31' },
      ],
      broken: (key) => ({ ...departmentBase(key), name: '' }),
      brokenMessage: /^name is required$/,
      importCsv: (content, options) =>
        departments.importCsv(
          { file: upload(content), dryRun: !!options?.dryRun, userId: null, language: options?.language },
          { manager },
        ) as Promise<Result>,
      exportCsv: async (language) => (await departments.exportCsv('data', { manager, language })).content,
      snapshot: (runner, id) =>
        runner.query(
          `SELECT company_id, name, description, status::text AS status, disabled_at
             FROM departments WHERE tenant_id = $1 ORDER BY name`,
          [id],
        ),
    },
    {
      label: 'users',
      table: 'users',
      nameColumn: 'email',
      // The users file has no end of validity: the status column carries it.
      dateField: null,
      text: { header: 'first_name', column: 'first_name', accented: 'Café Léman' },
      wrapped: 'first_name',
      key: (label) => `${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}@example.test`,
      headers: async (language) => headersOf((await users.exportCsv('template', { manager, language })).content, language),
      base: userBase,
      samples: () => [
        userBase('round-trip-a@example.test'),
        { ...userBase('round-trip-b@example.test'), company_name: '', department_name: '', status: 'contact' },
      ],
      broken: (key) => ({ ...userBase(key), email: 'not-an-email' }),
      brokenMessage: /^email must be valid$/,
      importCsv: (content, options) =>
        users.importCsv(
          { file: upload(content), dryRun: !!options?.dryRun, userId: null, language: options?.language },
          { manager },
        ) as Promise<Result>,
      exportCsv: async (language) => (await users.exportCsv('data', { manager, language })).content,
      snapshot: (runner, id) =>
        runner.query(
          `SELECT email, first_name, last_name, role_id, company_id, department_id, status::text AS status
             FROM users WHERE tenant_id = $1 ORDER BY email`,
          [id],
        ),
    },
    {
      label: 'suppliers',
      table: 'suppliers',
      nameColumn: 'name',
      dateField: 'disabled_at',
      text: { header: 'name', column: 'name', accented: 'Café Léman' },
      wrapped: 'name',
      key: (label) => label,
      headers: async (language) => headersOf((await suppliers.exportCsv('template', { manager, language })).content, language),
      titles: SUPPLIER_CSV_HEADERS,
      base: supplierBase,
      samples: () => [
        { ...supplierBase('Round trip supplier A', 0), status: 'enabled' },
        { ...supplierBase('Round trip supplier B', 1), status: 'disabled' },
      ],
      broken: (key) => ({ ...supplierBase(key), name: '' }),
      brokenMessage: /^Name is required$/,
      importCsv: (content, options) =>
        suppliers.importCsv(
          { file: upload(content), dryRun: !!options?.dryRun, userId: null, language: options?.language },
          { manager },
        ) as Promise<Result>,
      exportCsv: async (language) => (await suppliers.exportCsv('data', { manager, language })).content,
      snapshot: (runner, id) =>
        runner.query(
          `SELECT name, erp_supplier_id, notes, status::text AS status, disabled_at
             FROM suppliers WHERE tenant_id = $1 ORDER BY name`,
          [id],
        ),
    },
    {
      label: 'accounts',
      table: 'accounts',
      nameColumn: 'account_name',
      dateField: null,
      text: { header: 'account_name', column: 'account_name', accented: 'Café Léman' },
      wrapped: 'account_name',
      key: (label) => label,
      headers: async (language) =>
        headersOf(
          (await accounts.exportCsv('template', { manager, coaId: seeds.coaId, includeCoaCode: false, language })).content,
          language,
        ),
      base: accountBase,
      samples: () => [
        { ...accountBase('Round trip account A', 0), status: 'enabled', nature: 'opex' },
        { ...accountBase('Round trip account B', 1), status: 'disabled', nature: 'capex' },
        { ...accountBase('Round trip account C', 2), status: 'enabled', nature: '' },
      ],
      broken: (key) => ({ ...accountBase(key), account_number: 'not-a-number' }),
      brokenMessage: /^account_number is required and must be an integer$/,
      importCsv: (content, options) =>
        accounts.importCsv(
          { file: upload(content), dryRun: !!options?.dryRun, userId: null, language: options?.language },
          { manager, targetCoaId: seeds.coaId, allowCoaCodeColumn: false },
        ) as Promise<Result>,
      exportCsv: async (language) =>
        (await accounts.exportCsv('data', { manager, coaId: seeds.coaId, includeCoaCode: false, language })).content,
      snapshot: (runner, id) =>
        runner.query(
          `SELECT account_number, account_name, native_name, description, consolidation_account_number,
                  consolidation_account_name, consolidation_account_description, status::text AS status, nature, coa_id
             FROM accounts WHERE tenant_id = $1 ORDER BY account_number`,
          [id],
        ),
    },
    {
      label: 'cost centers',
      table: 'cost_centers',
      nameColumn: 'name',
      dateField: 'disabled_at',
      text: { header: 'name', column: 'name', accented: 'Café Léman' },
      wrapped: 'name',
      key: (label) => label,
      headers: async (language) => headersOf((await costCenters.exportCsv('template', ctx, language)).content, language),
      base: costCenterBase,
      samples: () => [
        { ...costCenterBase('Round trip group A') },
        {
          ...costCenterBase('Round trip center B'),
          kind: 'cost_center',
          company_name: COMPANY,
          parent_code: codeOf('CC', 'Round trip group A'),
          owner_user_id: '',
          description: 'Shared layer cost center with a company',
        },
      ],
      broken: (key) => ({ ...costCenterBase(key), code: '' }),
      brokenMessage: /^Code is required\.$/,
      importCsv: (content, options) =>
        costCenters.importCsv(
          { file: upload(content), dryRun: !!options?.dryRun, language: options?.language },
          ctx,
        ) as Promise<Result>,
      exportCsv: async (language) => (await costCenters.exportCsv('data', ctx, language)).content,
      snapshot: (runner, id) =>
        runner.query(
          `SELECT code, kind, name, parent_id, company_id, owner_user_id, description, status::text AS status, disabled_at
             FROM cost_centers WHERE tenant_id = $1 ORDER BY code`,
          [id],
        ),
    },
    {
      label: 'analytics values',
      table: 'analytics_categories',
      nameColumn: 'name',
      dateField: 'disabled_at',
      text: { header: 'name', column: 'name', accented: 'Café Léman' },
      wrapped: 'description',
      key: (label) => label,
      headers: async (language) => headersOf((await analytics.exportCsv('template', ctx, language)).content, language),
      base: analyticsBase,
      samples: () => [
        { ...analyticsBase('Round trip value A'), status: 'enabled' },
        { ...analyticsBase('Round trip value B'), status: 'disabled', disabled_at: '2020-03-31' },
      ],
      broken: (key) => ({ ...analyticsBase(key), name: '' }),
      brokenMessage: /^Name is required\.$/,
      importCsv: (content, options) =>
        analytics.importCsv(
          { file: upload(content), dryRun: !!options?.dryRun, language: options?.language },
          ctx,
        ) as Promise<Result>,
      exportCsv: async (language) => (await analytics.exportCsv('data', ctx, language)).content,
      snapshot: (runner, id) =>
        runner.query(
          `SELECT axis_id, name, description, status::text AS status, disabled_at
             FROM analytics_categories WHERE tenant_id = $1 ORDER BY name`,
          [id],
        ),
    },
    {
      label: 'calendars',
      table: 'working_day_profiles',
      nameColumn: 'name',
      dateField: 'disabled_at',
      text: { header: 'name', column: 'name', accented: 'Café Léman' },
      wrapped: 'description',
      key: (label) => label,
      headers: async (language) => headersOf((await calendars.exportCsv('template', ctx, language)).content, language),
      base: calendarBase,
      samples: () => [
        { ...calendarBase('Round trip calendar A'), status: 'enabled' },
        { ...calendarBase('Round trip calendar B'), status: 'disabled', disabled_at: '2020-03-31' },
      ],
      broken: (key) => ({ ...calendarBase(key), code: '' }),
      brokenMessage: /^Code is required\.$/,
      importCsv: (content, options) =>
        calendars.importCsv(
          { file: upload(content), dryRun: !!options?.dryRun, language: options?.language },
          ctx,
        ) as Promise<Result>,
      exportCsv: async (language) => (await calendars.exportCsv('data', ctx, language)).content,
      snapshot: (runner, id) =>
        runner.query(
          `SELECT code, name, description, days_by_year, country_iso, region_code, status::text AS status, disabled_at
             FROM working_day_profiles WHERE tenant_id = $1 ORDER BY code`,
          [id],
        ),
    },
    {
      label: 'contacts',
      table: 'contacts',
      nameColumn: 'email',
      // The contacts file has no end of validity: `active` says whether a contact is in use.
      dateField: null,
      text: { header: 'notes', column: 'notes', accented: 'Café Léman' },
      wrapped: 'notes',
      key: (label) => `${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}@contact.test`,
      headers: async (language) => headersOf((await contacts.exportCsv('template', { manager, tenantId, language })).content, language),
      base: contactBase,
      samples: () => [
        { ...contactBase('round-trip-a@contact.test'), job_title: 'Buyer', phone: '+33 1 23 45 67 89' },
        { ...contactBase('round-trip-b@contact.test'), active: 'false', country: '' },
      ],
      broken: (key) => ({ ...contactBase(key), email: '' }),
      brokenMessage: /^email is required$/,
      importCsv: (content, options) =>
        contacts.importCsv(
          { file: upload(content), dryRun: !!options?.dryRun, language: options?.language },
          { manager, tenantId },
        ) as Promise<Result>,
      exportCsv: async (language) => (await contacts.exportCsv('data', { manager, tenantId, language })).content,
      snapshot: (runner, id) =>
        runner.query(
          `SELECT email, first_name, last_name, job_title, phone, mobile, country, notes, active
             FROM contacts WHERE tenant_id = $1 ORDER BY email`,
          [id],
        ),
    },
    {
      label: 'contracts',
      table: 'contracts',
      nameColumn: 'name',
      // The contracts file has no end of validity column: the status column carries it.
      dateField: null,
      text: { header: 'notes', column: 'notes', accented: 'Café Léman' },
      wrapped: 'notes',
      key: (label) => label,
      headers: async (language) => headersOf((await contracts.exportCsv('template', { manager, language })).content, language),
      titles: CONTRACT_CSV_HEADERS,
      base: contractBase,
      samples: () => [
        // A local start date and a decimal comma: the French way, read back unchanged.
        { ...contractBase('Round trip contract A'), start_date: '31/12/2025', yearly_amount_at_signature: '1250,5', status: 'enabled' },
        { ...contractBase('Round trip contract B'), auto_renewal: 'no', status: 'disabled' },
      ],
      broken: (key) => ({ ...contractBase(key), name: '' }),
      brokenMessage: /^name is required$/,
      importCsv: (content, options) =>
        contracts.importCsv(
          { file: upload(content), dryRun: !!options?.dryRun, userId: null, language: options?.language },
          { manager },
        ) as Promise<Result>,
      exportCsv: async (language) => (await contracts.exportCsv('data', { manager, language })).content,
      snapshot: (runner, id) =>
        runner.query(
          `SELECT name, company_id, supplier_id, start_date::text AS start_date, duration_months, auto_renewal,
                  notice_period_months, yearly_amount_at_signature::text AS amount, currency, billing_frequency,
                  status::text AS status, disabled_at, notes
             FROM contracts WHERE tenant_id = $1 ORDER BY name`,
          [id],
        ),
    },
    {
      label: 'business processes',
      table: 'business_processes',
      nameColumn: 'name',
      // The business processes file has no end of validity column: the status column carries it.
      dateField: null,
      text: { header: 'description', column: 'description', accented: 'Café Léman' },
      wrapped: 'description',
      key: (label) => label,
      headers: async (language) => headersOf((await processes.exportCsv('template', { manager, language })).content, language),
      base: processBase,
      samples: () => [
        { ...processBase('Round trip process A'), process_type: 'core', status: 'enabled' },
        { ...processBase('Round trip process B'), notes: 'Retired', status: 'disabled' },
      ],
      broken: (key) => ({ ...processBase(key), name: '' }),
      brokenMessage: /^Name is required$/,
      importCsv: (content, options) =>
        processes.importCsv(
          { file: upload(content), dryRun: !!options?.dryRun, userId: null, language: options?.language },
          { manager },
        ) as Promise<Result>,
      exportCsv: async (language) => (await processes.exportCsv('data', { manager, language })).content,
      snapshot: (runner, id) =>
        runner.query(
          `SELECT p.name, p.process_type, par.name AS parent_name, p.description, p.notes, p.status::text AS status, p.disabled_at
             FROM business_processes p LEFT JOIN business_processes par ON par.id = p.parent_id
            WHERE p.tenant_id = $1 ORDER BY p.name`,
          [id],
        ),
    },
  ];
}

/**
 * Contracts write their start date and their amount at signature the language's way, and read
 * both back in either language: `31/12/2025` and `1250,5` in French, `2025-12-31` and `1250.5`
 * in English. A file with the old English layout (`;`, ISO date, decimal dot) still loads.
 */
async function testContractDatesAndAmounts() {
  await withTenant('contract-values', async (runner, tenantId, seeds) => {
    const [importer] = importers(runner.manager, tenantId, seeds).filter((entry) => entry.label === 'contracts');
    const row = { ...importer.base('Contract values'), start_date: '31/12/2025', yearly_amount_at_signature: '1250,5', status: 'enabled' };
    const seeded = await importer.importCsv(await fileFor(importer, [row], { language: 'fr' }), { language: 'fr' });
    assert.deepEqual([seeded.ok, seeded.errors], [true, []], JSON.stringify(seeded.errors));
    const [stored] = await importer.snapshot(runner, tenantId);
    assert.deepEqual([stored.start_date, stored.amount], ['2025-12-31', '1250.50'], 'the French cells are the day and the amount they spell');

    const line = (content: string) => content.replace(/^\uFEFF/, '').split('\n')[1];
    assert.match(line(await importer.exportCsv('fr')), /;31\/12\/2025;.*;1250,5;EUR;/, 'French: local date, decimal comma');
    assert.match(line(await importer.exportCsv('en')), /,2025-12-31,.*,1250\.5,EUR,/, 'English: ISO date, decimal dot');

    // The file the import has always taken: semicolons, an ISO date and a decimal dot, on an English screen.
    const legacy = await fileFor(importer, [{ ...row, start_date: '2025-12-31', yearly_amount_at_signature: '1250.5' }], { separator: ';' });
    const again = await importer.importCsv(legacy, { language: 'en', dryRun: true });
    assert.deepEqual([again.ok, again.errors, again.unchanged], [true, [], 1], `the old layout still loads: ${JSON.stringify(again.errors)}`);
  });
}

/** One transaction with one tenant, its prerequisites and its service table; rolled back at the end. */
async function withTenant(tag: string, fn: (runner: QueryRunner, tenantId: string, seeds: Seeds) => Promise<void>) {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = randomUUID();
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, 'Master data shared layer test', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenantId, `md-shared-${tag}-${tenantId.slice(0, 8)}`],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    // The prerequisites the importers resolve by name: a company, a department,
    // a chart of accounts and one dimension. Only the files that need them use them.
    const [company] = await runner.query(
      `INSERT INTO companies (tenant_id, name, country_iso, city, base_currency)
       VALUES ($1, $2, 'FR', 'Lyon', 'EUR') RETURNING id`,
      [tenantId, COMPANY],
    );
    const [department] = await runner.query(
      `INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, $3) RETURNING id`,
      [tenantId, company.id, DEPARTMENT],
    );
    const [coa] = await runner.query(
      `INSERT INTO chart_of_accounts (tenant_id, code, name, country_iso)
       VALUES ($1, 'SHARED', 'Shared layer chart', 'FR') RETURNING id`,
      [tenantId],
    );
    const [axis] = await runner.query(
      `INSERT INTO analytics_axes (tenant_id, code, name) VALUES ($1, 'nature', 'Nature') RETURNING id`,
      [tenantId],
    );
    const [supplier] = await runner.query(
      `INSERT INTO suppliers (tenant_id, name) VALUES ($1, $2) RETURNING id`,
      [tenantId, SUPPLIER],
    );
    await fn(runner, tenantId, { companyId: company.id, departmentId: department.id, coaId: coa.id, axisId: axis.id, supplierId: supplier.id });
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

/** Every importer in turn, with its label on any failure. */
async function each(tag: string, fn: (importer: Importer, runner: QueryRunner, tenantId: string) => Promise<void>) {
  await withTenant(tag, async (runner, tenantId, seeds) => {
    for (const importer of importers(runner.manager, tenantId, seeds)) {
      try {
        await fn(importer, runner, tenantId);
      } catch (err) {
        (err as Error).message = `${importer.label}: ${(err as Error).message}`;
        throw err;
      }
    }
  });
}

/** The stored end of validity of one row, ISO, or null. */
async function storedDate(importer: Importer, runner: QueryRunner, tenantId: string, key: string): Promise<string | null> {
  const rows = await importer.snapshot(runner, tenantId);
  const row = rows.find((entry) => entry[importer.nameColumn] === key);
  assert.ok(row, `${importer.label}: ${key} exists`);
  return row.disabled_at ? new Date(row.disabled_at).toISOString() : null;
}

/**
 * A French export read on an English screen. The export is the file's own
 * evidence: a BOM, `;` and day-first dates. A date above 12 settles the order
 * by itself, so the screen's language is never asked and no notice is raised.
 * A single ambiguous `01/03/2027` is the other half: English reads it
 * month-first, French day-first, and each says so in `notices.dates`.
 */
async function testForeignExportReadsBack() {
  await each('foreign', async (importer, runner, tenantId) => {
    const key = importer.key(`${importer.label} settled`);
    const cells: Row = { ...importer.base(key), status: 'enabled' };
    if (importer.dateField) cells[importer.dateField] = SETTLED_DAY;
    const seeded = await importer.importCsv(await fileFor(importer, [cells], { language: 'fr' }), { language: 'fr' });
    assert.equal(seeded.ok, true, `${importer.label} seed: ${JSON.stringify(seeded.errors)}`);

    const before = await importer.snapshot(runner, tenantId);
    const exported = await importer.exportCsv('fr');
    assert.ok(exported.startsWith('\uFEFF'), `${importer.label}: a French export starts with a BOM`);
    const [header] = exported.replace(/^\uFEFF/, '').split('\n');
    assert.equal(header, (await importer.headers('fr')).join(';'), `${importer.label}: a French export uses ';'`);

    const dry = await importer.importCsv(exported, { language: 'en', dryRun: true });
    assert.deepEqual([dry.ok, dry.errors], [true, []], `${importer.label} on an English screen: ${JSON.stringify(dry.errors)}`);
    assert.equal(dry.notices.dates, null, `${importer.label}: the file settles its date order, so no notice`);
    assert.equal(dry.notices.amounts, null, `${importer.label}: no amount needs a convention`);
    assert.deepEqual(await importer.snapshot(runner, tenantId), before, `${importer.label}: a dry run writes nothing`);

    if (!importer.dateField) return;
    // The file that shows nothing: only the screen's language decides.
    const ambiguousKey = importer.key(`${importer.label} ambiguous`);
    const ambiguous = await fileFor(
      importer,
      [{ ...importer.base(ambiguousKey), [importer.dateField]: AMBIGUOUS }],
      { language: 'fr' },
    );
    const onEnglish = await importer.importCsv(ambiguous, { language: 'en' });
    assert.deepEqual(
      [onEnglish.ok, onEnglish.errors, onEnglish.notices.dates],
      [true, [], MONTH_FIRST_NOTICE],
      `${importer.label}: an English screen reads 01/03/2027 month first`,
    );
    assert.equal(await storedDate(importer, runner, tenantId, ambiguousKey), '2027-01-03T12:00:00.000Z', `${importer.label}: January 3`);

    const onFrench = await importer.importCsv(ambiguous, { language: 'fr' });
    assert.deepEqual(
      [onFrench.ok, onFrench.errors, onFrench.notices.dates],
      [true, [], DAY_FIRST_NOTICE],
      `${importer.label}: a French screen reads 01/03/2027 day first`,
    );
    assert.equal(await storedDate(importer, runner, tenantId, ambiguousKey), '2027-03-01T12:00:00.000Z', `${importer.label}: March 1`);

    const afterFrench = await importer.snapshot(runner, tenantId);
    const again = await importer.importCsv(ambiguous, { language: 'fr' });
    assert.deepEqual(
      [again.ok, again.errors, await importer.snapshot(runner, tenantId)],
      [true, [], afterFrench],
      `${importer.label}: reading that file again in French changes nothing`,
    );
  });
}

/** The same row written twice, once with each separator; English reads both. */
async function testBothSeparatorsLoad() {
  await each('separators', async (importer) => {
    for (const separator of [',', ';']) {
      const cells: Row = { ...importer.base(importer.key(`${importer.label} ${separator}`)) };
      if (importer.dateField) cells[importer.dateField] = '2027-12-31';
      const result = await importer.importCsv(await fileFor(importer, [cells], { separator }), { language: 'en', dryRun: true });
      assert.deepEqual([result.ok, result.errors], [true, []], `${importer.label}: a '${separator}' file loads (${JSON.stringify(result.errors)})`);
    }
  });
}

/** Excel on Windows writes Windows-1252: no BOM, one byte per accent. */
async function testWindows1252Accent() {
  await each('windows-1252', async (importer, runner, tenantId) => {
    const key = importer.key(`Accent ${importer.label}`);
    const cells: Row = { ...importer.base(key), [importer.text.header]: importer.text.accented };
    const text = await fileFor(importer, [cells], { separator: ';' });
    assert.ok(text.includes('é'), 'the file really carries a Latin-1 byte to decode');
    const result = await importer.importCsv(windows1252(text), { language: 'fr' });
    assert.deepEqual([result.ok, result.errors], [true, []], `${importer.label}: ${JSON.stringify(result.errors)}`);
    // The accented value is the text cell, which for most of these files is the
    // name itself: find the row by the accented value, not by the ASCII key.
    const [row] = await runner.query(
      `SELECT ${importer.text.column} AS value FROM ${importer.table} WHERE tenant_id = $1 AND ${importer.text.column} = $2`,
      [tenantId, importer.text.accented],
    );
    assert.equal(row.value, importer.text.accented, `${importer.label}: the accent survives the round trip through the file`);
  });
}

/** A local day under the file's order: `31/12/2027` is the day France reads, stored at noon UTC. */
async function testLocalEndOfValidity() {
  await each('local-date', async (importer, runner, tenantId) => {
    if (!importer.dateField) return;
    const key = importer.key(`${importer.label} day first`);
    const cells: Row = { ...importer.base(key), status: '', [importer.dateField]: '31/12/2027' };
    const result = await importer.importCsv(await fileFor(importer, [cells], { language: 'fr' }), { language: 'fr' });
    assert.deepEqual([result.ok, result.errors], [true, []], `${importer.label}: ${JSON.stringify(result.errors)}`);
    assert.equal(
      await storedDate(importer, runner, tenantId, key),
      '2027-12-31T12:00:00.000Z',
      `${importer.label}: a bare local day is noon UTC`,
    );
  });
}

/**
 * Physical lines. A quoted cell that spans two lines is one row, so the row
 * after it starts on line 4: that is the number the report must carry.
 */
async function testPhysicalLineWithQuotedNewline() {
  await each('quoted', async (importer) => {
    const good: Row = {
      ...importer.base(importer.key(`${importer.label} quoted`)),
      [importer.wrapped]: 'Line one\nLine two',
    };
    const bad = importer.broken(importer.key(`${importer.label} broken`));
    const content = await fileFor(importer, [good, bad], { language: 'en' });
    assert.match(content, /"Line one\nLine two"/, 'the quoted cell really spans two lines');

    const result = await importer.importCsv(content, { language: 'en' });
    assert.equal(result.ok, false, `${importer.label}: the file is refused`);
    assert.deepEqual(result.errors.map((error) => error.row), [4], `${importer.label}: the error names the physical line`);
    assert.match(result.errors[0].message, importer.brokenMessage, `${importer.label}: the message is the row's own`);
  });
}

/** A French round trip: export, dry run, import; nothing moves. */
async function testFrenchRoundTripChangesNothing() {
  await each('round-trip', async (importer, runner, tenantId) => {
    const rows = importer.samples();
    const seeded = await importer.importCsv(await fileFor(importer, rows, { language: 'fr' }), { language: 'fr' });
    assert.equal(seeded.ok, true, `${importer.label} seed: ${JSON.stringify(seeded.errors)}`);
    const before = await importer.snapshot(runner, tenantId);
    // The companies file also lists the tenant's prerequisite company, so the seed is a lower bound.
    assert.ok(before.length >= rows.length, `${importer.label}: every seeded row is stored`);

    const exported = await importer.exportCsv('fr');
    const dry = await importer.importCsv(exported, { language: 'fr', dryRun: true });
    assert.deepEqual([dry.ok, dry.errors], [true, []], `${importer.label} dry run: ${JSON.stringify(dry.errors)}`);
    const loaded = await importer.importCsv(exported, { language: 'fr' });
    assert.deepEqual([loaded.ok, loaded.errors], [true, []], `${importer.label} load: ${JSON.stringify(loaded.errors)}`);
    assert.deepEqual(await importer.snapshot(runner, tenantId), before, `${importer.label}: the stored rows are unchanged`);
  });
}

/**
 * Re-importing an export: every row equals what is stored, so the dry run and the load both
 * count it as unchanged, nothing as an update, and the load writes no audit line.
 */
async function testIdenticalExportCountsUnchanged() {
  await each('unchanged', async (importer, runner, tenantId) => {
    const seeded = await importer.importCsv(await fileFor(importer, importer.samples(), { language: 'fr' }), { language: 'fr' });
    assert.equal(seeded.ok, true, `${importer.label} seed: ${JSON.stringify(seeded.errors)}`);
    const stored = (await importer.snapshot(runner, tenantId)).length;
    const audits = async () => Number((await runner.query(`SELECT count(*)::int AS n FROM audit_log`))[0].n);
    const auditsBefore = await audits();

    const exported = await importer.exportCsv('fr');
    for (const dryRun of [true, false]) {
      const result = await importer.importCsv(exported, { language: 'fr', dryRun });
      assert.equal(result.ok, true, `${importer.label}: ${JSON.stringify(result.errors)}`);
      assert.deepEqual(
        [result.inserted, result.updated, result.unchanged],
        [0, 0, stored],
        `${importer.label} ${dryRun ? 'dry run' : 'load'}: every exported row is unchanged`,
      );
    }
    assert.equal(await audits(), auditsBefore, `${importer.label}: the load writes no audit line`);
  });
}

/** The column an import edits, per table: a free text that is not the row's key. */
const EDITED_BY_IMPORT: Record<string, string> = {
  companies: 'notes',
  departments: 'description',
  users: 'first_name',
  suppliers: 'notes',
  accounts: 'description',
  analytics_categories: 'description',
  working_day_profiles: 'description',
  contacts: 'notes',
  contracts: 'notes',
  business_processes: 'description',
};

/**
 * The modification date through the import (migration 1856270000000): re-importing the export
 * leaves every row's date; a file that changes one row dates that row only. Cost centers keep
 * their date by hand, out of this list.
 */
async function testImportDatesItsChanges() {
  const OLD_DATE = '2020-01-02T03:04:05.000Z';
  await each('updated-at', async (importer, runner, tenantId) => {
    const column = EDITED_BY_IMPORT[importer.table];
    if (!column) return;
    const edited = importer.key(`${importer.label} edited`);
    const kept = importer.key(`${importer.label} kept`);
    // An account is found by its number: the second one takes its own.
    const keptRow = importer.table === 'accounts' ? { ...importer.base(kept), account_number: '6101' } : importer.base(kept);
    const seeded = await importer.importCsv(await fileFor(importer, [importer.base(edited), keptRow]));
    assert.deepEqual([seeded.ok, seeded.errors], [true, []], `${importer.label} seed: ${JSON.stringify(seeded.errors)}`);
    await runner.query(`UPDATE ${importer.table} SET updated_at = $1 WHERE tenant_id = $2`, [OLD_DATE, tenantId]);
    const dates = async () => {
      const rows: Array<{ key: string; updated_at: Date }> = await runner.query(
        `SELECT ${importer.nameColumn} AS key, updated_at FROM ${importer.table} WHERE tenant_id = $1 AND ${importer.nameColumn} = ANY($2)`,
        [tenantId, [edited, kept]],
      );
      return Object.fromEntries(rows.map((row) => [row.key, row.updated_at.toISOString()]));
    };

    const same = await importer.importCsv(await importer.exportCsv('en'), { language: 'en' });
    assert.deepEqual([same.ok, same.errors, same.updated], [true, [], 0], `${importer.label} same file: ${JSON.stringify(same.errors)}`);
    assert.deepEqual(await dates(), { [edited]: OLD_DATE, [kept]: OLD_DATE }, `${importer.label}: identical rows keep their date`);

    const changed = await importer.importCsv(await fileFor(importer, [{ ...importer.base(edited), [column]: 'Changed by the import' }]));
    assert.deepEqual([changed.ok, changed.errors, changed.updated], [true, [], 1], `${importer.label} changed row: ${JSON.stringify(changed.errors)}`);
    const [{ now }] = await runner.query(`SELECT now() AS now`);
    assert.deepEqual(
      await dates(),
      { [edited]: (now as Date).toISOString(), [kept]: OLD_DATE },
      `${importer.label}: the changed row takes the date of the import, the other keeps its own`,
    );
  });
}

/**
 * An end of validity with a time of day (the switch disables at the server's clock). The export
 * writes the day only, the language's way. Re-importing that day keeps the stored instant: the
 * rows count as unchanged, nothing is written and no audit line appears. Another day in the file
 * is an update to that day, at noon UTC.
 */
async function testPreciseEndOfValidityRoundTrip() {
  const PASSED = '2025-10-16T14:37:12.000Z';
  const TO_COME = '2031-10-16T14:37:12.000Z';
  await each('precise-end', async (importer, runner, tenantId) => {
    if (!importer.dateField) return;
    const passed = importer.key(`${importer.label} precise passed`);
    const toCome = importer.key(`${importer.label} precise to come`);
    const seeded = await importer.importCsv(
      await fileFor(importer, [importer.base(passed), importer.base(toCome)], { language: 'fr' }),
      { language: 'fr' },
    );
    assert.deepEqual([seeded.ok, seeded.errors], [true, []], `${importer.label} seed: ${JSON.stringify(seeded.errors)}`);
    for (const [key, instant, status] of [[passed, PASSED, 'disabled'], [toCome, TO_COME, 'enabled']]) {
      await runner.query(
        `UPDATE ${importer.table} SET disabled_at = $1, status = $2 WHERE tenant_id = $3 AND ${importer.nameColumn} = $4`,
        [instant, status, tenantId, key],
      );
    }
    const stored = (await importer.snapshot(runner, tenantId)).length;
    const audits = async () => Number((await runner.query(`SELECT count(*)::int AS n FROM audit_log`))[0].n);
    const auditsBefore = await audits();

    const french = await importer.exportCsv('fr');
    assert.match(french, /;16\/10\/2025(;|\r?\n)/, `${importer.label}: the French export writes the day`);
    assert.match(french, /;16\/10\/2031(;|\r?\n)/, `${importer.label}: the French export writes the day to come`);
    assert.doesNotMatch(french, /14:37/, `${importer.label}: the export writes no time of day`);
    assert.match(await importer.exportCsv('en'), /,2025-10-16(,|\r?\n)/, `${importer.label}: the English export writes the ISO day`);

    for (const dryRun of [true, false]) {
      const result = await importer.importCsv(french, { language: 'fr', dryRun });
      assert.deepEqual([result.ok, result.errors], [true, []], `${importer.label}: ${JSON.stringify(result.errors)}`);
      assert.deepEqual(
        [result.inserted, result.updated, result.unchanged],
        [0, 0, stored],
        `${importer.label} ${dryRun ? 'dry run' : 'load'}: the day of the stored instant is unchanged`,
      );
    }
    assert.equal(await audits(), auditsBefore, `${importer.label}: the load writes no audit line`);
    assert.equal(await storedDate(importer, runner, tenantId, passed), PASSED, `${importer.label}: the stored time stays`);
    assert.equal(await storedDate(importer, runner, tenantId, toCome), TO_COME, `${importer.label}: the stored time to come stays`);

    const moved = await importer.importCsv(french.replace('16/10/2031', '17/10/2031'), { language: 'fr' });
    assert.deepEqual([moved.ok, moved.errors, moved.updated], [true, [], 1], `${importer.label} other day: ${JSON.stringify(moved.errors)}`);
    assert.equal(
      await storedDate(importer, runner, tenantId, toCome),
      '2031-10-17T12:00:00.000Z',
      `${importer.label}: another day is that day at noon UTC`,
    );
  });
}


/**
 * Yes and no follow the language, as in every other file: the contacts' `active` and the
 * contracts' `auto_renewal`. A file of another language, or an older one with true or false,
 * reads back unchanged.
 */
async function testYesNoFollowTheLanguage() {
  await withTenant('yes-no', async (runner, tenantId, seeds) => {
    // A contract still in its first term: one already renewed refuses to lose its renewal.
    const cases: Array<[string, string, Row]> = [['contacts', 'active', {}], ['contracts', 'auto_renewal', { start_date: '2098-01-15' }]];
    for (const [label, column, values] of cases) {
      const [importer] = importers(runner.manager, tenantId, seeds).filter((entry) => entry.label === label);
      const key = importer.key(`${label} yes no`);
      const seeded = await importer.importCsv(await fileFor(importer, [{ ...importer.base(key), ...values, [column]: 'yes' }], { language: 'en' }), { language: 'en' });
      assert.deepEqual([seeded.ok, seeded.errors], [true, []], `${label} seed: ${JSON.stringify(seeded.errors)}`);
      const cellIn = (content: string, language: CsvLanguage) => {
        const lines = content.replace(/^﻿/, '').split('\n');
        const index = lines[0].split(separatorOf(language)).findIndex((header) => columnOf(importer, header, language) === column);
        const line = lines.find((entry) => entry.includes(key)) ?? '';
        return line.split(separatorOf(language))[index];
      };
      const expected: Array<[CsvLanguage, string]> = [['en', 'yes'], ['fr', 'oui'], ['de', 'ja'], ['es', 'sí']];
      for (const [language, word] of expected) {
        assert.equal(cellIn(await importer.exportCsv(language), language), word, `${label} ${language}: yes is written ${word}`);
      }
      const german = await importer.exportCsv('de');
      const again = await importer.importCsv(german, { language: 'fr', dryRun: true });
      assert.deepEqual([again.ok, again.errors, again.updated], [true, [], 0], `${label}: a German file reads back unchanged`);
      const old = await importer.importCsv(german.replace(/;ja(;|\r?\n)/, ';true$1'), { language: 'fr', dryRun: true });
      assert.deepEqual([old.ok, old.errors, old.updated], [true, [], 0], `${label}: true still reads as yes`);
      const off = await importer.importCsv(german.replace(/;ja(;|\r?\n)/, ';nein$1'), { language: 'de', dryRun: true });
      assert.deepEqual([off.ok, off.errors, off.updated], [true, [], 1], `${label}: nein is no`);
      const unknown = await importer.importCsv(german.replace(/;ja(;|\r?\n)/, ';maybe$1'), { language: 'de', dryRun: true });
      assert.equal(unknown.ok, false, `${label}: a cell that is neither yes nor no is refused`);
    }
  });
}

/** A non-empty cell past the header's last column is a row error, not a silently dropped value. */
async function testMoreCellsThanTheHeader() {
  await each('extra-cell', async (importer) => {
    const headers = await importer.headers('en');
    const cells = importer.base(importer.key(`${importer.label} extra cell`));
    const line = [...headers.map((header) => csvCell(cells[columnOf(importer, header)] ?? '', ',')), 'extra'].join(',');
    const result = await importer.importCsv(`${headers.join(',')}\n${line}\n`, { language: 'en' });
    assert.equal(result.ok, false, `${importer.label}: the file is refused`);
    assert.deepEqual(result.errors, [{ row: 2, message: EXTRA_CELLS, code: 'CSV_ROW_TOO_MANY_CELLS' }], `${importer.label}: ${JSON.stringify(result.errors)}`);
  });
}

/** A file the shared layer cannot read at all is a 400, with its own sentence. */
async function testUnreadableFileIsRefused() {
  await each('unreadable', async (importer) => {
    const refused = async (bytes: Buffer, expected: RegExp) => {
      let caught: unknown = null;
      try {
        await importer.importCsv(bytes, { language: 'en', dryRun: true });
      } catch (err) {
        caught = err;
      }
      assert.ok(caught instanceof BadRequestException, `${importer.label}: ${expected} is a 400`);
      assert.match(String((caught as Error).message), expected, `${importer.label}: ${expected}`);
    };

    // A UTF-16 BOM is neither encoding, and a file with nothing in it is not a file.
    await refused(Buffer.from([0xff, 0xfe, 0x3c, 0x00]), /not UTF-8 or Windows-1252/);
    await refused(Buffer.alloc(0), /The file is empty/);
    const headers = await importer.headers('en');
    await refused(Buffer.from(`${headers.join(',')}\n"never closed\n`, 'utf8'), /A quoted cell is not closed/);
    const overCap = [headers.join(','), ...Array.from({ length: 20_001 }, (_unused, index) => String(index))].join('\n');
    await refused(Buffer.from(`${overCap}\n`, 'utf8'), /more than 20,000 rows/);
  });
}

/**
 * The accounts file's `nature` column is optional: a file without it (written before the
 * column existed) leaves the stored natures alone and creates accounts for both types; a
 * value other than opex, capex or empty is a row error.
 */
async function testAccountNatureColumn() {
  await withTenant('nature', async (runner, tenantId, seeds) => {
    const importer = importers(runner.manager, tenantId, seeds).find((entry) => entry.label === 'accounts');
    assert.ok(importer, 'the accounts importer');
    const headers = await importer.headers('en');
    // Each optional column added since goes after the one before it: nature, then the
    // quantity and price entry, then its expected units.
    assert.deepEqual(headers.slice(-3), ['nature', 'quantity_price_expected', 'expected_units'], 'the export writes nature, the quantity and price entry, then its units, last');
    const natures = async () => Object.fromEntries(
      (await importer.snapshot(runner, tenantId)).map((row) => [row.account_name, [row.nature, row.description]]),
    );

    const seeded = await importer.importCsv(await fileFor(importer, importer.samples(), { language: 'en' }), { language: 'en' });
    assert.deepEqual([seeded.ok, seeded.errors], [true, []], `seed: ${JSON.stringify(seeded.errors)}`);
    assert.deepEqual(await natures(), {
      'Round trip account A': ['opex', 'Shared layer account'],
      'Round trip account B': ['capex', 'Shared layer account'],
      'Round trip account C': [null, 'Shared layer account'],
    }, 'the nature cells are stored, empty as null');

    // The same accounts and a new one, without the column: natures kept, other cells applied.
    const withoutNature = headers.filter((header) => header !== 'nature');
    const rows = [...importer.samples(), { ...importer.base('Round trip account D'), account_number: '6103' }]
      .map((row): Row => ({ ...row, description: 'Edited without nature' }));
    const content = [
      withoutNature.join(','),
      ...rows.map((row) => withoutNature.map((header) => csvCell(row[header] ?? '', ',')).join(',')),
    ].join('\n') + '\n';
    const loaded = await importer.importCsv(content, { language: 'en' });
    assert.deepEqual([loaded.ok, loaded.errors, loaded.ignoredColumns], [true, [], []], `without nature: ${JSON.stringify(loaded.errors)}`);
    assert.deepEqual(await natures(), {
      'Round trip account A': ['opex', 'Edited without nature'],
      'Round trip account B': ['capex', 'Edited without nature'],
      'Round trip account C': [null, 'Edited without nature'],
      'Round trip account D': [null, 'Edited without nature'],
    }, 'a file without nature keeps the stored natures');

    // The column present: an empty cell clears, an invalid value is refused.
    const cleared = await importer.importCsv(
      await fileFor(importer, [{ ...importer.samples()[0], nature: '' }], { language: 'en' }),
      { language: 'en' },
    );
    assert.deepEqual([cleared.ok, cleared.errors], [true, []]);
    assert.equal((await natures())['Round trip account A'][0], null, 'an empty nature cell clears it');
    const before = await importer.snapshot(runner, tenantId);
    const invalid = await importer.importCsv(
      await fileFor(importer, [{ ...importer.samples()[1], nature: 'both' }], { language: 'en' }),
      { language: 'en' },
    );
    assert.equal(invalid.ok, false, 'an invalid nature is refused');
    assert.deepEqual(invalid.errors, [{
      row: 2,
      message: "Invalid nature 'both'. Use 'opex', 'capex' or leave it empty.",
      code: 'CSV_ACCOUNT_NATURE_INVALID',
      params: { value: 'both' },
    }]);
    assert.deepEqual(await importer.snapshot(runner, tenantId), before, 'nothing is written');
  });
}

/** What a check or a load reports, but the notices: typed cells settle no date order or decimal mark. */
const outcome = (result: Result) => ({
  ok: result.ok,
  inserted: result.inserted,
  updated: result.updated,
  unchanged: result.unchanged,
  errors: result.errors,
  ignoredColumns: result.ignoredColumns,
});

/**
 * Stored rows with their ids numbered by first appearance (a row the import creates beside them, such
 * as the role of the users file, gets a new id after a rollback to a savepoint) and their instants as
 * their day (a status disabled without a date takes the clock's time).
 */
function canonicalIds(rows: Array<Record<string, any>>): Array<Record<string, any>> {
  const seen = new Map<string, string>();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => {
    if (value instanceof Date) return [key, value.toISOString().slice(0, 10)];
    if (typeof value !== 'string' || !uuid.test(value)) return [key, value];
    if (!seen.has(value)) seen.set(value, `id#${seen.size + 1}`);
    return [key, seen.get(value)];
  })));
}

/**
 * The workbook of a file imports as the file: new rows (checked, then loaded, the stored rows
 * compared after a rollback to a savepoint), then the importer's own export, which counts every row
 * unchanged. The suppliers file also goes through LibreOffice, a workbook of two sheets, and the
 * switch off.
 */
async function testWorkbookImportsAsItsCsv() {
  await each('xlsx', async (importer, runner, tenantId) => {
    const csv = await fileFor(importer, importer.samples(), { language: 'fr' });
    const workbook = workbookOfCsv(csv, 'fr');
    await runner.query('SAVEPOINT xlsx_case');
    const csvDry = await importer.importCsv(csv, { language: 'fr', dryRun: true });
    const csvLoad = await importer.importCsv(csv, { language: 'fr' });
    assert.equal(csvLoad.ok, true, `${importer.label} CSV load: ${JSON.stringify(csvLoad.errors)}`);
    const csvRows = await importer.snapshot(runner, tenantId);
    await runner.query('ROLLBACK TO SAVEPOINT xlsx_case');
    const xlsxDry = await importer.importCsv(workbook, { language: 'fr', dryRun: true });
    assert.deepEqual(outcome(xlsxDry), outcome(csvDry), `${importer.label}: the check of the workbook`);
    assert.equal(xlsxDry.notices.firstSheetOnly, undefined, `${importer.label}: one sheet`);
    const xlsxLoad = await importer.importCsv(workbook, { language: 'fr' });
    assert.deepEqual(outcome(xlsxLoad), outcome(csvLoad), `${importer.label}: the load of the workbook`);
    assert.deepEqual(canonicalIds(await importer.snapshot(runner, tenantId)), canonicalIds(csvRows), `${importer.label}: the stored rows`);

    const exported = await importer.exportCsv('fr');
    const copies: Array<[string, Buffer]> = [['writer', workbookOfCsv(exported, 'fr')]];
    if (importer.label === 'suppliers' && hasLibreOffice()) copies.push(['LibreOffice', throughLibreOffice(copies[0][1])]);
    for (const [maker, copy] of copies) {
      for (const dryRun of [true, false]) {
        const fromCsv = await importer.importCsv(exported, { language: 'fr', dryRun });
        const fromXlsx = await importer.importCsv(copy, { language: 'fr', dryRun });
        assert.deepEqual(outcome(fromXlsx), outcome(fromCsv), `${importer.label}: the ${maker} workbook of the export, ${dryRun ? 'check' : 'load'}`);
      }
    }
    assert.deepEqual(canonicalIds(await importer.snapshot(runner, tenantId)), canonicalIds(csvRows), `${importer.label}: the exports change nothing`);

    if (importer.label !== 'suppliers') return;
    const twoSheets = await importer.importCsv(workbookOfCsv(exported, 'fr', { extraSheet: true }), { language: 'fr', dryRun: true });
    assert.equal(twoSheets.notices.firstSheetOnly, 'Data');
    assert.deepEqual(outcome(twoSheets), outcome(await importer.importCsv(exported, { language: 'fr', dryRun: true })));
    await withImportXlsx(false, () => assert.rejects(
      importer.importCsv(workbook, { language: 'fr', dryRun: true }),
      (err: any) => err?.getStatus?.() === 400 && err.getResponse().code === 'CSV_FILE_EXCEL',
    ));
  });
}

async function main() {
  await dataSource.initialize();
  let failed = 0;
  const tests: Array<[string, () => Promise<void>]> = [
    ['testForeignExportReadsBack', testForeignExportReadsBack],
    ['testBothSeparatorsLoad', testBothSeparatorsLoad],
    ['testWindows1252Accent', testWindows1252Accent],
    ['testLocalEndOfValidity', testLocalEndOfValidity],
    ['testPhysicalLineWithQuotedNewline', testPhysicalLineWithQuotedNewline],
    ['testFrenchRoundTripChangesNothing', testFrenchRoundTripChangesNothing],
    ['testIdenticalExportCountsUnchanged', testIdenticalExportCountsUnchanged],
    ['testPreciseEndOfValidityRoundTrip', testPreciseEndOfValidityRoundTrip],
    ['testImportDatesItsChanges', testImportDatesItsChanges],
    ['testMoreCellsThanTheHeader', testMoreCellsThanTheHeader],
    ['testUnreadableFileIsRefused', testUnreadableFileIsRefused],
    ['testAccountNatureColumn', testAccountNatureColumn],
    ['testContractDatesAndAmounts', testContractDatesAndAmounts],
    ['testYesNoFollowTheLanguage', testYesNoFollowTheLanguage],
    ['testWorkbookImportsAsItsCsv', testWorkbookImportsAsItsCsv],
  ];
  try {
    for (const [name, test] of tests) {
      try {
        await test();
        console.log(`ok - ${name}`);
      } catch (err) {
        failed += 1;
        console.error(`not ok - ${name}`);
        console.error(err);
      }
    }
  } finally {
    await dataSource.destroy();
  }
  if (failed > 0) {
    console.error(`master-data-csv-shared-layer.integration.spec: ${failed} failed`);
    process.exit(1);
  }
  console.log('master-data-csv-shared-layer.integration.spec: ok');
}

void main();
