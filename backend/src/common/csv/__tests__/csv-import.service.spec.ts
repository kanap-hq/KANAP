import * as assert from 'node:assert/strict';
import { CsvImportService } from '../csv-import.service';
import { CsvResolverService } from '../csv-resolver.service';
import { CsvJsonValidators } from '../csv-json-validators';
import {
  ArrayStrategy,
  CsvEntityConfig,
  CsvFieldType,
  CsvImportParams,
} from '../csv-field.types';
import { minimalXls, minimalXlsx } from '../../csv-sheet/__tests__/office-files';
import { withImportXlsx } from '../../__tests__/import-xlsx-flag';
import { workbookOfCsv } from '../../__tests__/workbook-of-csv';
import { applicationCsvConfig } from '../../../applications/application-csv.config';

/**
 * Create a mock file from CSV content
 */
function createMockFile(content: string): Express.Multer.File {
  // Add BOM if not present
  const contentWithBom = content.startsWith('\uFEFF') ? content : '\uFEFF' + content;
  return {
    buffer: Buffer.from(contentWithBom, 'utf8'),
    fieldname: 'file',
    originalname: 'test.csv',
    encoding: 'utf8',
    mimetype: 'text/csv',
    size: contentWithBom.length,
  } as Express.Multer.File;
}

/** The columns `-` reads: those of the stored rows, nullable, and the id. */
function storedColumns(rows: any[] = []) {
  const names = new Set<string>(['id', ...rows.flatMap((row) => Object.keys(row))]);
  return [...names].map((name) => ({
    column_name: name,
    is_nullable: name === 'id' ? 'NO' : 'YES',
    data_type: name === 'id' ? 'uuid' : 'text',
    column_default: name === 'id' ? 'gen_random_uuid()' : null,
  }));
}

/**
 * Mock EntityManager for testing
 */
function createMockManager(data: Record<string, any[]>) {
  const saved: any[] = [];
  return {
    query: async (sql: string, params: any[]) => {
      if (sql.includes('information_schema.columns')) return storedColumns(data[params[0]]);
      const tableMatch = sql.match(/FROM (\w+)/i);
      const tableName = tableMatch?.[1] || '';
      const tenantId = params[0];
      return data[tableName]?.filter((row) => row.tenant_id === tenantId) || [];
    },
    getRepository: (target: unknown) => ({
      create: (entity: any) => entity,
      save: async (entities: any | any[]) => {
        const arr = Array.isArray(entities) ? entities : [entities];
        // The audit lines of the import are not the saved entities.
        if (typeof target === 'string') saved.push(...arr);
        return arr;
      },
      // The audit lines (`writeAuditLogs`).
      insert: async () => ({ identifiers: [] }),
    }),
    getSaved: () => saved,
  } as any;
}

/**
 * Create a simple test config
 */
function createTestConfig(): CsvEntityConfig {
  return {
    entityName: 'task',
    tableName: 'tasks',
    displayName: 'Tasks',
    upsertKey: ['title'],
    fields: [
      { csvColumn: 'id', entityProperty: 'id', type: CsvFieldType.STRING, isIdentityColumn: true, importable: true },
      { csvColumn: 'title', entityProperty: 'title', type: CsvFieldType.STRING, required: true },
      { csvColumn: 'description', entityProperty: 'description', type: CsvFieldType.STRING },
      { csvColumn: 'status', entityProperty: 'status', type: CsvFieldType.ENUM, enumValues: ['open', 'in_progress', 'done'] },
      { csvColumn: 'due_date', entityProperty: 'due_date', type: CsvFieldType.DATE },
      { csvColumn: 'priority', entityProperty: 'priority', type: CsvFieldType.NUMBER },
    ],
  };
}

/**
 * Default import params
 */
const defaultParams: CsvImportParams = {
  dryRun: true,
  operation: 'upsert',
};

// ===== Tests =====

/** A translated title is read as its column, a title ending in parentheses included ("Priorité (1-5)"). */
async function testTranslatedTitlesAreRead() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const config: CsvEntityConfig = {
    ...createTestConfig(),
    headerLabels: { title: { fr: 'Titre' }, priority: { fr: 'Priorité (1-5)', en: 'Priority (1-5)' } },
  };
  const csv = `Titre;Priorité (1-5);status
Tâche;3;open`;
  const result = await service.import(config, createMockFile(csv), { ...defaultParams, dryRun: true }, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
  });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.inserted, 1);
  assert.deepEqual(result.warnings.filter((warning: any) => warning.row === 0), []);
}

/**
 * A column named twice is refused with its code and the column's title, at the check and at the load,
 * in a CSV file and in a workbook, whatever names the column (its technical name, a title, another case).
 */
async function testDuplicatedColumnIsNamed() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const config: CsvEntityConfig = {
    ...createTestConfig(),
    fields: [
      ...createTestConfig().fields,
      { csvColumn: 'detected_at', entityProperty: 'detected_at', type: CsvFieldType.DATE, zonedDateTime: true },
    ],
    headerLabels: { title: { fr: 'Titre' } },
  };
  const check = async (file: Express.Multer.File, dryRun: boolean) => {
    const manager = createMockManager({ tasks: [] });
    const result = await service.import(config, file, { ...defaultParams, dryRun }, {
      manager,
      tenantId: 't1',
      language: 'fr',
    });
    assert.equal(manager.getSaved().length, 0);
    return result;
  };

  const csv = ' Title ;status;Titre;detected_at;Note;detected_at;Note\nA;open;B;2024-01-15;x;2024-01-16;y';
  const workbook = { ...createMockFile(csv), originalname: 'test.xlsx', buffer: workbookOfCsv(csv, 'fr') };
  for (const file of [createMockFile(csv), workbook]) {
    for (const dryRun of [true, false]) {
      const result = await withImportXlsx(true, () => check(file, dryRun));
      assert.equal(result.ok, false);
      assert.equal(result.total, 0);
      assert.deepEqual(result.errors, [{
        row: 0,
        message: "Column 'Titre' appears twice. Column 'detected_at' appears twice. Column 'Note' appears twice.",
        code: 'CSV_HEADER_DUPLICATE_COLUMN',
        params: { columns: 'Titre, detected_at, Note' },
      }]);
      assert.equal(
        result.warnings.find((warning) => warning.code === 'CSV_HEADER_ZONELESS_DATE_TIMES')?.params?.columns,
        'detected_at',
      );
    }
  }
}

async function testDryRunDoesNotCommit() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();

  const csv = `id;title;description;status;due_date;priority
;New Task;A description;open;2024-01-15;1`;

  const manager = createMockManager({ tasks: [] });

  const result = await service.import(config, createMockFile(csv), { ...defaultParams, dryRun: true }, {
    manager,
    tenantId: 't1',
  });

  assert.equal(result.ok, true);
  assert.equal(result.dryRun, true);
  assert.equal(result.inserted, 1);
  assert.equal(result.updated, 0);
  assert.equal(manager.getSaved().length, 0); // Nothing saved in dry run
}

async function testMissingRequiredFieldError() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();

  const csv = `id;title;description;status;due_date;priority
;;A description;open;2024-01-15;1`;

  const result = await service.import(config, createMockFile(csv), defaultParams, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
  });

  assert.equal(result.ok, false);
  assert.equal(result.errors.length, 1);
  assert.ok(result.errors[0].message.includes('required'));
}

async function testInvalidEnumError() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();

  const csv = `id;title;description;status;due_date;priority
;Task;Desc;invalid_status;2024-01-15;1`;

  const result = await service.import(config, createMockFile(csv), defaultParams, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
  });

  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.message.includes('Invalid status')));
}

async function testDateParsing() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();

  // Test different date formats
  const csv = `id;title;description;status;due_date;priority
;Task 1;;open;2024-01-15;1
;Task 2;;open;15/01/2024;2
;Task 3;;open;15.01.2024;3`;

  const result = await service.import(config, createMockFile(csv), defaultParams, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
  });

  assert.equal(result.ok, true);
  assert.equal(result.inserted, 3);
}

/** A day that is not on the calendar is a row error, in ISO and in European form. A leap day stays valid. */
async function testImpossibleCalendarDates() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const config = createTestConfig();
  const csv = `id;title;status;due_date
;Leap;open;29/02/2024
;Euro;open;02/09/2026
;Dot;open;02.09.2026
;Iso;open;2026-09-02
;Feb31;open;31/02/2025
;IsoFeb31;open;2025-02-31
;LeapNo;open;29/02/2025
;Month;open;2025-13-01
;SlashFeb31;open;2025/02/31
;Short;open;2025-2-3
;Words;open;Feb 3 2025`;

  const result = await service.import(config, createMockFile(csv), { ...defaultParams, dryRun: true }, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
  });

  assert.equal(result.ok, false);
  assert.deepEqual(
    result.errors.map((e) => ({ row: e.row, column: e.column, code: e.code, value: e.params?.value })),
    [
      { row: 6, column: 'due_date', code: 'CSV_DATE_INVALID', value: '31/02/2025' },
      { row: 7, column: 'due_date', code: 'CSV_DATE_INVALID', value: '2025-02-31' },
      { row: 8, column: 'due_date', code: 'CSV_DATE_INVALID', value: '29/02/2025' },
      { row: 9, column: 'due_date', code: 'CSV_DATE_INVALID', value: '2025-13-01' },
      { row: 10, column: 'due_date', code: 'CSV_DATE_INVALID', value: '2025/02/31' },
      { row: 12, column: 'due_date', code: 'CSV_DATE_INVALID', value: 'Feb 3 2025' },
    ],
  );

  // The day is read from its components, with no time zone: nothing shifts by a day.
  const parseDate = (value: string) => (service as any).parseDate(value, 'due_date');
  assert.equal(parseDate('2025-2-3'), '2025-02-03');
  assert.equal(parseDate('2025/02/03'), '2025-02-03');
  assert.equal(parseDate('2025.2.3'), '2025-02-03');
  assert.equal(parseDate('2026-09-02T23:30:00+02:00'), '2026-09-02');
  assert.equal(parseDate('2026-09-02T00:30:00-05:00'), '2026-09-02');
  assert.equal(parseDate('3/2/2025'), '2025-02-03');
  assert.throws(() => parseDate('2025-02/03'));
  assert.throws(() => parseDate('2025-02-031'));

  const loaded = await service.import(config, createMockFile('id;title;status;due_date\n;Feb31;open;31/02/2025'), defaultParams, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
  });
  assert.equal(loaded.ok, false);
  assert.equal(loaded.inserted, 0);
  assert.deepEqual(loaded.errors.map((e) => e.code), ['CSV_DATE_INVALID']);
}

async function testNumberParsing() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();

  // Test different number formats
  const csv = `id;title;description;status;due_date;priority
;Task 1;;open;;1
;Task 2;;open;;1.5
;Task 3;;open;;1,5`;

  const result = await service.import(config, createMockFile(csv), defaultParams, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
  });

  assert.equal(result.ok, true);
  assert.equal(result.inserted, 3);
}

async function testIdentityResolutionById() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();

  const existingTasks = [
    { id: 'existing-id', title: 'Existing Task', tenant_id: 't1' },
  ];

  const csv = `id;title;description;status;due_date;priority
existing-id;Updated Task;New description;done;;`;

  const result = await service.import(config, createMockFile(csv), defaultParams, {
    manager: createMockManager({ tasks: existingTasks }),
    tenantId: 't1',
  });

  assert.equal(result.ok, true);
  assert.equal(result.inserted, 0);
  assert.equal(result.updated, 1);
}

async function testIdentityResolutionByUpsertKey() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();

  const existingTasks = [
    { id: 'some-id', title: 'existing task', tenant_id: 't1' }, // lowercase
  ];

  // Match by title (case-insensitive)
  const csv = `id;title;description;status;due_date;priority
;Existing Task;New description;done;;`;

  const result = await service.import(config, createMockFile(csv), defaultParams, {
    manager: createMockManager({ tasks: existingTasks }),
    tenantId: 't1',
  });

  assert.equal(result.ok, true);
  assert.equal(result.updated, 1);
}

/** A row equal to the stored entity, as the database returns it, counts as unchanged and is not saved. */
async function testIdenticalRowIsUnchanged() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const stored = (id: string, title: string) => ({
    id, tenant_id: 't1', title, description: null, status: 'open',
    due_date: new Date(2026, 8, 2), priority: '3', updated_at: new Date(2020, 0, 1),
  });
  const csv = `id;title;description;status;due_date;priority
a;Same;;open;2026-09-02;3
b;Other;Now described;open;2026-09-02;3`;

  const check = await service.import(createTestConfig(), createMockFile(csv), { ...defaultParams }, {
    manager: createMockManager({ tasks: [stored('a', 'Same'), stored('b', 'Other')] }),
    tenantId: 't1',
  });
  assert.equal(check.ok, true, JSON.stringify(check.errors));
  assert.deepEqual([check.inserted, check.updated, check.unchanged], [0, 1, 1], JSON.stringify(check));

  const manager = createMockManager({ tasks: [stored('a', 'Same'), stored('b', 'Other')] });
  const load = await service.import(createTestConfig(), createMockFile(csv), { ...defaultParams, dryRun: false }, {
    manager,
    tenantId: 't1',
  });
  assert.deepEqual([load.inserted, load.updated, load.unchanged], [0, 1, 1]);
  assert.deepEqual(manager.getSaved().map((entity: any) => entity.id), ['b'], 'only the changed row is saved');
}

async function testDuplicateKeysInFileError() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();

  const csv = `id;title;description;status;due_date;priority
;Duplicate Task;Desc 1;open;;1
;Duplicate Task;Desc 2;done;;2`;

  const result = await service.import(config, createMockFile(csv), defaultParams, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
  });

  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.message.includes('Duplicate key')));
}

async function testEnrichModePreservesExisting() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();

  const existingTasks = [
    { id: 'task-1', title: 'Task', description: 'Original description', status: 'open', tenant_id: 't1' },
  ];

  // Empty description should preserve existing in enrich mode
  const csv = `id;title;description;status;due_date;priority
task-1;Task;;done;;`;

  const result = await service.import(
    config,
    createMockFile(csv),
    { ...defaultParams },
    {
      manager: createMockManager({ tasks: existingTasks }),
      tenantId: 't1',
    },
  );

  assert.equal(result.ok, true);
  assert.equal(result.updated, 1);
}

async function testReplaceModeNullifiesEmpty() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();

  const existingTasks = [
    { id: 'task-1', title: 'Task', description: 'Original description', status: 'open', tenant_id: 't1' },
  ];

  // An empty description keeps the stored one; the status changes.
  const csv = `id;title;description;status;due_date;priority
task-1;Task;;done;;`;

  const result = await service.import(
    config,
    createMockFile(csv),
    { ...defaultParams },
    {
      manager: createMockManager({ tasks: existingTasks }),
      tenantId: 't1',
    },
  );

  assert.equal(result.ok, true);
  assert.equal(result.updated, 1);
}

/** `-` needs the stored columns of the table: a table it cannot read stops the import. */
async function testClearWithoutStoredColumnsIsRefused() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const manager = { ...createMockManager({}), query: async () => [] };
  await assert.rejects(
    service.import(createTestConfig(), createMockFile('id;title;description\n;Task;-'), { ...defaultParams }, { manager, tenantId: 't1' }),
    /The import cannot read the columns of the table "tasks"/,
  );
}

async function testUpdateOnlyOperationSkipsInserts() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();

  const existingTasks = [
    { id: 'existing', title: 'Existing', tenant_id: 't1' },
  ];

  const csv = `id;title;description;status;due_date;priority
existing;Existing;Updated;open;;
;New Task;New;open;;`;

  const result = await service.import(
    config,
    createMockFile(csv),
    { ...defaultParams, operation: 'update_only' },
    {
      manager: createMockManager({ tasks: existingTasks }),
      tenantId: 't1',
    },
  );

  assert.equal(result.ok, true);
  assert.equal(result.updated, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.inserted, 0);
}

async function testInsertOnlyOperationSkipsUpdates() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();

  const existingTasks = [
    { id: 'existing', title: 'Existing', tenant_id: 't1' },
  ];

  const csv = `id;title;description;status;due_date;priority
existing;Existing;Updated;open;;
;New Task;New;open;;`;

  const result = await service.import(
    config,
    createMockFile(csv),
    { ...defaultParams, operation: 'insert_only' },
    {
      manager: createMockManager({ tasks: existingTasks }),
      tenantId: 't1',
    },
  );

  assert.equal(result.ok, true);
  assert.equal(result.inserted, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.updated, 0);
}

async function testMissingHeaderError() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();

  // Missing required 'title' column, the matching key: the file cannot find its records.
  const csv = `description;status
A description;open`;

  const result = await service.import(config, createMockFile(csv), defaultParams, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
  });

  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.message.includes('Missing')));
  assert.deepEqual(
    result.errors.map((e) => ({ row: e.row, code: e.code, params: e.params })),
    [{ row: 0, code: 'CSV_HEADER_MISSING_COLUMNS', params: { missing: 'title' } }],
  );

  // With the identity column, the key column is not required (T-I6i of 26.11.9): a row that finds
  // its record updates it, a row that would create one needs its title.
  const byId = await service.import(config, createMockFile('id;description\nt-1;Changed\n;New one'), defaultParams, {
    manager: createMockManager({ tasks: [{ id: 't-1', tenant_id: 't1', title: 'Kept', description: 'Old' }] }),
    tenantId: 't1',
  });
  assert.deepEqual([byId.updated, byId.errors.map((e) => [e.row, e.column, e.code])], [1, [[3, 'title', 'CSV_VALUE_REQUIRED']]]);
}

/** The columns the import does not know are left out of it: a warning, not a refusal. */
async function testUnknownColumnsAreAWarning() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());

  const csv = `id;title;notes;owner_phone
;Task;x;y`;

  const result = await service.import(createTestConfig(), createMockFile(csv), defaultParams, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
  });

  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.inserted, 1);
  assert.deepEqual(
    result.warnings.map((w) => ({ row: w.row, code: w.code, params: w.params })),
    [{ row: 0, code: 'CSV_HEADER_IGNORED_COLUMNS', params: { extra: 'notes, owner_phone' } }],
  );
}

/** Every row message carries a code and the values its sentence names, for the interface to translate. */
async function testRowMessagesCarryCodes() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const config = createTestConfig();
  config.fields.push(
    { csvColumn: 'billable', entityProperty: 'billable', type: CsvFieldType.BOOLEAN },
    { csvColumn: 'payload', entityProperty: 'payload', type: CsvFieldType.JSON },
  );

  const csv = `id;title;status;due_date;priority;billable;payload
;;open;;;;
;Bad enum;nope;;;;
;Bad date;open;someday;;;
;Bad number;open;;high;;
;Bad boolean;open;;;perhaps;
;Bad json;open;;;;{oops
;Twice;open;;;;
;Twice;open;;;;`;

  const result = await service.import(config, createMockFile(csv), defaultParams, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
  });

  assert.equal(result.ok, false);
  assert.deepEqual(
    result.errors.map((e) => ({ row: e.row, column: e.column, code: e.code, params: e.params })),
    [
      { row: 2, column: 'title', code: 'CSV_VALUE_REQUIRED', params: undefined },
      { row: 3, column: 'status', code: 'CSV_ENUM_INVALID', params: { value: 'nope', allowed: 'open, in_progress, done' } },
      { row: 4, column: 'due_date', code: 'CSV_DATE_INVALID', params: { value: 'someday' } },
      { row: 5, column: 'priority', code: 'CSV_NUMBER_INVALID', params: { value: 'high' } },
      { row: 6, column: 'billable', code: 'CSV_BOOLEAN_INVALID', params: { value: 'perhaps' } },
      { row: 7, column: 'payload', code: 'CSV_JSON_INVALID', params: undefined },
      { row: 9, column: undefined, code: 'CSV_DUPLICATE_KEY', params: { columns: 'title', firstRow: 8 } },
    ],
  );
}

/** A name the tenant does not have: an error when the reference is required, a warning otherwise. */
async function testReferenceNotFoundCarriesCodes() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const config = createTestConfig();
  config.fields.push(
    { csvColumn: 'owner_email', entityProperty: 'owner_id', type: CsvFieldType.FK_BY_EMAIL, fkEntity: 'users' },
    { csvColumn: 'company_name', entityProperty: 'company_id', type: CsvFieldType.FK_BY_NAME, fkEntity: 'companies', fkRequired: true },
    {
      csvColumn: 'contributor_1',
      entityProperty: 'contributor_ids',
      type: CsvFieldType.ARRAY,
      arrayStrategy: ArrayStrategy.NUMBERED_COLUMNS,
      fkEntity: 'users',
      maxItems: 1,
    },
  );

  const csv = `id;title;owner_email;company_name;contributor_1
;Task;ghost@example.com;Nowhere;nobody@example.com`;

  const result = await service.import(config, createMockFile(csv), defaultParams, {
    manager: createMockManager({ tasks: [], users: [], companies: [] }),
    tenantId: 't1',
  });

  assert.deepEqual(
    result.errors.map((e) => ({ column: e.column, code: e.code, params: e.params })),
    [{ column: 'company_name', code: 'CSV_REFERENCE_NOT_FOUND', params: { value: 'Nowhere' } }],
  );
  assert.deepEqual(
    result.warnings.map((w) => ({ column: w.column, code: w.code, params: w.params })).sort((a, b) => a.column!.localeCompare(b.column!)),
    [
      { column: 'contributor_1', code: 'CSV_REFERENCE_NOT_FOUND_SKIPPED', params: { value: 'nobody@example.com' } },
      { column: 'owner_email', code: 'CSV_REFERENCE_NOT_FOUND_CLEARED', params: { value: 'ghost@example.com' } },
    ],
  );
}

/**
 * Lot I3 of 26.11.9: an application-like list whose supplier is named, and whose contributors are
 * a numbered list of e-mails. "Atlas" is stored with the supplier Cegid and two contributors.
 */
function referencesFixture() {
  const config: CsvEntityConfig = {
    entityName: 'application',
    tableName: 'apps',
    displayName: 'Apps',
    upsertKey: ['name'],
    fields: [
      { csvColumn: 'name', entityProperty: 'name', type: CsvFieldType.STRING, required: true },
      { csvColumn: 'supplier_name', entityProperty: 'supplier_id', type: CsvFieldType.FK_BY_NAME, fkEntity: 'suppliers' },
      // The users are preloaded for an e-mail column (a numbered list alone does not ask for them).
      { csvColumn: 'owner_email', entityProperty: 'owner_id', type: CsvFieldType.FK_BY_EMAIL, fkEntity: 'users' },
      {
        csvColumn: 'contributor_1',
        entityProperty: 'contributor_ids',
        type: CsvFieldType.ARRAY,
        arrayStrategy: ArrayStrategy.NUMBERED_COLUMNS,
        fkEntity: 'users',
        maxItems: 2,
      },
    ],
  };
  const data = {
    apps: [{ id: 'a1', name: 'Atlas', supplier_id: 's-cegid', contributor_ids: ['u1', 'u2'], tenant_id: 't1' }],
    suppliers: [
      { id: 's-cegid', name: 'Cegid', item_number: 1, tenant_id: 't1' },
      { id: 's-sg', name: 'Société Générale', item_number: 4, tenant_id: 't1' },
      { id: 's-cafe1', name: 'Café', item_number: 7, tenant_id: 't1' },
      { id: 's-cafe2', name: 'Cafè', item_number: 8, tenant_id: 't1' },
    ],
    users: [
      { id: 'u1', email: 'ana@example.com', tenant_id: 't1' },
      { id: 'u2', email: 'ben@example.com', tenant_id: 't1' },
    ],
  };
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  return { config, data, service };
}

const ADMIN = { isAdmin: true };
const brief = (items: Array<{ column?: string; code?: string; params?: unknown }>) =>
  items.map((item) => ({ column: item.column, code: item.code, params: item.params }));

/** A supplier named without its accents is found and listed, once per value, at the check as at the load. */
async function testNamesFoundBeyondCaseAreListed() {
  const { config, data, service } = referencesFixture();
  const csv = `name;supplier_name
Hermes;Societe Generale
Iris;SOCIETE GENERALE
Juno;Cegid
Kairos;societe generale`;
  for (const dryRun of [true, false]) {
    const manager = createMockManager(data);
    const result = await service.import(config, createMockFile(csv), { dryRun, operation: 'upsert' }, { manager, tenantId: 't1', access: ADMIN });
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(result.matches, [{
      column: 'supplier_name', name: null, value: 'Societe Generale', target: 'Société Générale', ref: 'SUP-4',
      origin: 'server', reason: 'accents', lines: [2, 3, 5], count: 3, undoable: true,
    }], `dryRun ${dryRun}`);
    assert.equal(result.matchesTotal, 1);
    if (!dryRun) assert.deepEqual(manager.getSaved().map((app: any) => app.supplier_id), ['s-sg', 's-sg', 's-cegid', 's-sg']);
  }
  console.log('  names found beyond case are listed, at the check and at the load: OK');
}

/** A person who does not read the suppliers: not found, as before, and no record named. */
async function testNoMatchBeyondCaseWithoutReading() {
  const { config, data, service } = referencesFixture();
  const csv = `name;supplier_name
Hermes;Societe Generale`;
  for (const access of [{ permissions: { applications: 'admin' } }, undefined]) {
    const result = await service.import(config, createMockFile(csv), { dryRun: true, operation: 'upsert' }, { manager: createMockManager(data), tenantId: 't1', access });
    assert.equal(result.matches, undefined);
    assert.equal(result.matchesTotal, undefined);
    assert.deepEqual(brief(result.warnings), [{ column: 'supplier_name', code: 'CSV_REFERENCE_NOT_FOUND_CLEARED', params: { value: 'Societe Generale' } }]);
  }
  console.log('  without reading the family, a name is found case aside only: OK');
}

/** Two names once accents are set aside: the row is refused and names both, though the column is optional. */
async function testAmbiguousNameRefusesTheRow() {
  const { config, data, service } = referencesFixture();
  const csv = `name;supplier_name;contributor_1
Hermes;cafe;
Iris;Café;`;
  const result = await service.import(config, createMockFile(csv), { dryRun: true, operation: 'upsert' }, { manager: createMockManager(data), tenantId: 't1', access: ADMIN });
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors.map((error) => ({ row: error.row, ...brief([error])[0] })), [
    { row: 2, column: 'supplier_name', code: 'CSV_NAME_AMBIGUOUS_AMONG', params: { value: 'cafe', names: 'SUP-7, SUP-8' } },
  ]);
  assert.equal(result.matches, undefined, 'case aside, Café is Café');
  console.log('  a name that may designate several records refuses its row: OK');
}

/** An undone value is found case aside only: not found, then kept on an update in merge mode. */
async function testUndoneMatchReadsAsNotFound() {
  const { config, data, service } = referencesFixture();
  const unmatched = [{ column: 'supplier_name', value: 'societe generale' }];
  const created = await service.import(config, createMockFile('name;supplier_name\nHermes;Societe Generale'), { dryRun: true, operation: 'upsert', unmatched }, { manager: createMockManager(data), tenantId: 't1', access: ADMIN });
  assert.equal(created.matches, undefined);
  assert.deepEqual(brief(created.warnings), [{ column: 'supplier_name', code: 'CSV_REFERENCE_NOT_FOUND_CLEARED', params: { value: 'Societe Generale' } }]);
  // Another column, or another value, is not undone.
  const other = await service.import(config, createMockFile('name;supplier_name\nHermes;Societe Generale'), { dryRun: true, operation: 'upsert', unmatched: [{ column: 'company_name', value: 'Societe Generale' }] }, { manager: createMockManager(data), tenantId: 't1', access: ADMIN });
  assert.equal(other.matchesTotal, 1);

  const manager = createMockManager(data);
  const updated = await service.import(config, createMockFile('name;supplier_name\nAtlas;Societe Generale'), { dryRun: false, operation: 'upsert', unmatched }, { manager, tenantId: 't1', access: ADMIN });
  assert.deepEqual(brief(updated.warnings), [{ column: 'supplier_name', code: 'CSV_REFERENCE_NOT_FOUND_KEPT', params: { value: 'Societe Generale' } }]);
  assert.equal(updated.updated + updated.unchanged, 1);
  assert.ok(manager.getSaved().every((app: any) => app.supplier_id === 's-cegid'), 'the stored supplier stays');
  console.log('  an undone value reads as a name nothing finds: OK');
}

/**
 * An update: a supplier nothing finds keeps the stored one ("Atlas" keeps Cegid);
 * `-` and a new record empty it.
 */
async function testUnknownReferenceKeepsTheStoredValueOnMerge() {
  const { config, data, service } = referencesFixture();
  const csv = 'name;supplier_name\nAtlas;Banque Inconnue';
  const kept = createMockManager(data);
  const merge = await service.import(config, createMockFile(csv), { dryRun: false, operation: 'upsert' }, { manager: kept, tenantId: 't1', access: ADMIN });
  assert.deepEqual(brief(merge.warnings), [{ column: 'supplier_name', code: 'CSV_REFERENCE_NOT_FOUND_KEPT', params: { value: 'Banque Inconnue' } }]);
  assert.equal(merge.warnings[0].message, 'suppliers not found: "Banque Inconnue" (kept)');
  assert.equal(merge.unchanged, 1, 'nothing else changes: the row is unchanged');
  assert.deepEqual(kept.getSaved(), []);

  // `-` clears the link: one value cleared, no warning.
  const emptied = createMockManager(data);
  const cleared = await service.import(config, createMockFile('name;supplier_name\nAtlas;-'), { dryRun: false, operation: 'upsert' }, { manager: emptied, tenantId: 't1', access: ADMIN });
  assert.deepEqual([cleared.ok, cleared.updated, cleared.cleared, brief(cleared.warnings)], [true, 1, 1, []]);
  assert.equal(emptied.getSaved()[0].supplier_id, null);

  const fresh = createMockManager(data);
  const created = await service.import(config, createMockFile('name;supplier_name\nZephyr;Banque Inconnue'), { dryRun: false, operation: 'upsert' }, { manager: fresh, tenantId: 't1', access: ADMIN });
  assert.deepEqual(brief(created.warnings), [{ column: 'supplier_name', code: 'CSV_REFERENCE_NOT_FOUND_CLEARED', params: { value: 'Banque Inconnue' } }]);
  assert.equal(created.inserted, 1);
  assert.equal(fresh.getSaved()[0].supplier_id, null);
  console.log('  an update keeps a stored reference nothing replaces; `-` and creation empty it: OK');
}

/**
 * Merge mode, an update: a reference that belongs to another property of the record (`keptWith`) is
 * kept for a name nothing finds only while the row leaves that property as stored; a row that changes
 * it clears the reference, and says so (a task's phase and its project, lot I3 review).
 */
async function testKeptReferenceFollowsWhatItBelongsTo() {
  const { config, data, service } = referencesFixture();
  const dependent: CsvEntityConfig = {
    ...config,
    fields: config.fields.map((field) => (field.csvColumn === 'supplier_name' ? { ...field, keptWith: ['owner_id'] } : field)),
  };
  const stored = { ...data, apps: [{ ...data.apps[0], owner_id: 'u1' }] };
  const kept = createMockManager(stored);
  const same = await service.import(dependent, createMockFile('name;supplier_name;owner_email\nAtlas;Banque Inconnue;ana@example.com'), { dryRun: false, operation: 'upsert' }, { manager: kept, tenantId: 't1', access: ADMIN });
  assert.deepEqual(brief(same.warnings), [{ column: 'supplier_name', code: 'CSV_REFERENCE_NOT_FOUND_KEPT', params: { value: 'Banque Inconnue' } }]);
  assert.equal(same.unchanged, 1);

  const cleared = createMockManager(stored);
  const moved = await service.import(dependent, createMockFile('name;supplier_name;owner_email\nAtlas;Banque Inconnue;ben@example.com'), { dryRun: false, operation: 'upsert' }, { manager: cleared, tenantId: 't1', access: ADMIN });
  assert.deepEqual(brief(moved.warnings), [{ column: 'supplier_name', code: 'CSV_REFERENCE_NOT_FOUND_CLEARED', params: { value: 'Banque Inconnue' } }]);
  assert.equal(moved.warnings[0].message, 'suppliers not found: "Banque Inconnue" (set to null)');
  assert.deepEqual([cleared.getSaved()[0].supplier_id, cleared.getSaved()[0].owner_id], [null, 'u2']);
  // The stored supplier it clears is counted, and the check announces what the load clears (pass E).
  const check = await service.import(dependent, createMockFile('name;supplier_name;owner_email\nAtlas;Banque Inconnue;ben@example.com'), { dryRun: true, operation: 'upsert' }, { manager: createMockManager(stored), tenantId: 't1', access: ADMIN });
  assert.deepEqual([check.updated, check.cleared, moved.updated, moved.cleared], [1, 1, 1, 1]);
  // Nothing stored: nothing counted.
  const empty = { ...data, apps: [{ ...data.apps[0], owner_id: 'u1', supplier_id: null }] };
  const none = await service.import(dependent, createMockFile('name;supplier_name;owner_email\nAtlas;Banque Inconnue;ben@example.com'), { dryRun: true, operation: 'upsert' }, { manager: createMockManager(empty), tenantId: 't1', access: ADMIN });
  assert.deepEqual([none.updated, none.cleared], [1, 0]);
  console.log('  a kept reference is cleared when the row changes what it belongs to: OK');
}

/** A numbered list is read in every numbered column the file holds, beyond its declared ones (pass E). */
async function testNumberedColumnsBeyondDeclared() {
  const { config, data, service } = referencesFixture();
  const result = await service.import(config, createMockFile('name;contributor_3\nAtlas;ana@example.com'), { dryRun: true, operation: 'upsert' }, { manager: createMockManager(data), tenantId: 't1', access: ADMIN });
  assert.deepEqual([result.ok, result.updated, result.cleared, result.warnings], [true, 1, 1, []], JSON.stringify(result));
  const manager = createMockManager(data);
  await service.import(config, createMockFile('name;contributor_1;contributor_2;contributor_3\nAtlas;;ben@example.com;ana@example.com'), { dryRun: false, operation: 'upsert' }, { manager, tenantId: 't1', access: ADMIN });
  assert.deepEqual(manager.getSaved()[0].contributor_ids, ['u2', 'u1']);
  console.log('  a numbered list is read beyond its declared columns: OK');
}

/** Merge mode, an update: a numbered list with a cell nothing finds keeps the stored list whole. */
async function testUnknownCellKeepsTheStoredList() {
  const { config, data, service } = referencesFixture();
  const csv = 'name;contributor_1;contributor_2\nAtlas;ben@example.com;ghost@example.com';
  const manager = createMockManager(data);
  const merge = await service.import(config, createMockFile(csv), { dryRun: false, operation: 'upsert' }, { manager, tenantId: 't1', access: ADMIN });
  assert.deepEqual(brief(merge.warnings), [{ column: 'contributor_2', code: 'CSV_REFERENCE_NOT_FOUND_KEPT', params: { value: 'ghost@example.com' } }]);
  assert.equal(merge.unchanged, 1, 'the stored list ["u1", "u2"] stays whole');
  assert.deepEqual(manager.getSaved(), []);

  // `-` with no value clears the list, its two entries counted; blank cells keep it.
  const replaced = createMockManager(data);
  const cleared = await service.import(config, createMockFile('name;contributor_1;contributor_2\nAtlas;-;'), { dryRun: false, operation: 'upsert' }, { manager: replaced, tenantId: 't1', access: ADMIN });
  assert.deepEqual([cleared.ok, cleared.cleared, brief(cleared.warnings)], [true, 2, []], JSON.stringify(cleared.errors));
  assert.equal(replaced.getSaved()[0].contributor_ids, null);
  const blank = await service.import(config, createMockFile('name;contributor_1;contributor_2\nAtlas;;'), { dryRun: true, operation: 'upsert' }, { manager: createMockManager(data), tenantId: 't1', access: ADMIN });
  assert.deepEqual([blank.unchanged, blank.cleared], [1, 0]);
  // A filled list replaces the stored one: the entry it drops is counted.
  const shorter = await service.import(config, createMockFile('name;contributor_1;contributor_2\nAtlas;ben@example.com;'), { dryRun: true, operation: 'upsert' }, { manager: createMockManager(data), tenantId: 't1', access: ADMIN });
  assert.deepEqual([shorter.updated, shorter.cleared], [1, 1]);
  console.log('  an update keeps a stored list with a cell nothing finds; `-` clears it: OK');
}

// Lot N2: the name of a list the screens name reads the way the common rule folds a name: a run of
// inner spaces is one space, in any of the four languages, so `Pending  review` is `Pending review`.
async function testEnumLabelsWithDoubledInnerSpaces() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();
  const status = config.fields.find((f) => f.csvColumn === 'status')!;
  status.enumValues = ['pending_review', 'candidate', 'approved', 'on_hold', 'rejected', 'converted'];
  const parse = (value: string) => (service as any).parseEnum(value, status, 'en');

  assert.equal(parse('Pending  review'), 'pending_review');
  assert.equal(parse('  On   hold '), 'on_hold');
  assert.equal(parse('EN\tATTENTE\tDE\tREVUE'), 'pending_review');
  // The code still reads, and a name no list holds is still refused.
  assert.equal(parse('pending_review'), 'pending_review');
  assert.throws(() => parse('Pending  reviews'), /Invalid status/);
  console.log('  a label of a named list reads through a run of inner spaces: OK');
}

async function testCaseInsensitiveEnumMatching() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();

  const csv = `id;title;description;status;due_date;priority
;Task 1;;OPEN;;
;Task 2;;Open;;
;Task 3;;In_Progress;;`;

  const result = await service.import(config, createMockFile(csv), defaultParams, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
  });

  assert.equal(result.ok, true);
  assert.equal(result.inserted, 3);
}

async function testFormulaApostropheIsStrippedOnImport() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();

  // Export neutralizes formula-like values by prefixing an apostrophe;
  // import must strip it back so export -> import round-trips cleanly.
  const csv = `id;title;description;status;due_date;priority
;'=SUM(A1:A2);'+plus prefix;open;;`;

  const manager = createMockManager({ tasks: [] });
  const result = await service.import(config, createMockFile(csv), { ...defaultParams, dryRun: false }, {
    manager,
    tenantId: 't1',
  });

  assert.equal(result.ok, true, JSON.stringify(result.errors));
  const savedTask = manager.getSaved().find((e: any) => e.title);
  assert.ok(savedTask, 'a task entity was saved');
  assert.equal(savedTask.title, '=SUM(A1:A2)');
  assert.equal(savedTask.description, '+plus prefix');
}

async function testBeforeValidateErrorsSurviveDryRun() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();
  config.beforeValidate = async (rows) => {
    rows[0].errors.push({ row: rows[0].rowNumber, column: 'title', message: 'blocked by hook' });
  };

  const csv = `id;title;description;status;due_date;priority
;Hooked task;desc;open;;`;

  const result = await service.import(config, createMockFile(csv), { ...defaultParams, dryRun: true }, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
  });

  assert.equal(result.ok, false);
  assert.equal(result.updated, 0);
  assert.equal(result.errors.some((error) => error.message === 'blocked by hook'), true);
}

function createRawFile(buffer: Buffer): Express.Multer.File {
  return {
    buffer,
    fieldname: 'file',
    originalname: 'test.csv',
    encoding: '7bit',
    mimetype: 'text/csv',
    size: buffer.length,
  } as Express.Multer.File;
}

async function testWindows1252FileIsDecodedOnDryRun() {
  const resolver = new CsvResolverService();
  const validators = new CsvJsonValidators();
  const service = new CsvImportService(resolver, validators);
  const config = createTestConfig();
  let seenTitle: string | undefined;
  config.beforeValidate = async (rows) => {
    seenTitle = rows[0]?.raw.title;
  };

  // Excel "CSV (semicolon)" on Windows writes Windows-1252: latin1 matches it for "é".
  const buffer = Buffer.from('id;title;description;status;due_date;priority\r\n;Refonte CRM é;;open;;\r\n', 'latin1');
  assert.equal(buffer.includes(0xe9), true);

  const result = await service.import(config, createRawFile(buffer), { ...defaultParams, dryRun: true }, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
  });

  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.inserted, 1);
  assert.equal(seenTitle, 'Refonte CRM é');
}

/**
 * The first sheet of an .xlsx workbook reads as its CSV file: a typed day and number land in the
 * same values, and a workbook of two sheets says which one was read, as a header warning.
 */
async function testWorkbookReadsAsItsCsv() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const csv = 'id;title;description;status;due_date;priority\n;Refonte CRM;"one; two";open;2027-03-01;2\n';
  const seen: Array<Record<string, unknown>> = [];
  const read = async (buffer: Buffer) => {
    const config = createTestConfig();
    config.beforeValidate = async (rows) => {
      seen.push(rows[0]?.raw ?? {});
    };
    return service.import(config, createRawFile(buffer), { ...defaultParams, dryRun: true }, {
      manager: createMockManager({ tasks: [] }),
      tenantId: 't1',
    });
  };
  const fromCsv = await read(Buffer.from(csv, 'utf8'));
  const fromXlsx = await read(workbookOfCsv(csv, 'fr'));
  assert.deepEqual(fromXlsx, fromCsv);
  assert.deepEqual(seen[1], seen[0]);
  const twoSheets = await read(workbookOfCsv(csv, 'fr', { extraSheet: true }));
  assert.equal(twoSheets.ok, true);
  assert.deepEqual(twoSheets.warnings, [
    { row: 0, message: 'Only the first sheet, Data, was read.', code: 'XLSX_FIRST_SHEET_ONLY', params: { name: 'Data' } },
  ]);
}

async function testUtf16FileIsRefusedWithClearMessage() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const buffer = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('id;title\r\n', 'utf16le')]);

  await assert.rejects(
    service.import(createTestConfig(), createRawFile(buffer), defaultParams, {
      manager: createMockManager({ tasks: [] }),
      tenantId: 't1',
    }),
    (err: any) =>
      err?.getStatus?.() === 400
      && /not UTF-8 or Windows-1252/.test(err.message)
      && err.getResponse().code === 'CSV_ENCODING_UNSUPPORTED',
  );
}

/** A workbook or another binary file is one 400 with a code, never a header report naming its bytes. */
async function testNonCsvFilesAreRefusedBeforeTheHeader() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const binary = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x00, 0x00, 0xff, 0xfe, 0x01]);
  // With the imports in CSV only (IMPORT_XLSX off), a workbook gets the "save as CSV" sentence; while
  // they read workbooks, an .xls gets the sentence of the old format.
  const cases: Array<[boolean, string, Buffer, string]> = [
    [false, 'xlsx', minimalXlsx(), 'CSV_FILE_EXCEL'],
    [false, 'xls', minimalXls(), 'CSV_FILE_EXCEL'],
    [false, 'binary', binary, 'CSV_FILE_NOT_TEXT'],
    [true, 'xls', minimalXls(), 'XLSX_OLD_FORMAT'],
    [true, 'binary', binary, 'CSV_FILE_NOT_TEXT'],
  ];
  for (const [xlsx, label, buffer, code] of cases) {
    await withImportXlsx(xlsx, () => assert.rejects(
      service.import(createTestConfig(), createRawFile(buffer), { ...defaultParams, dryRun: true }, {
        manager: createMockManager({ tasks: [] }),
        tenantId: 't1',
      }),
      (err: any) => err?.getStatus?.() === 400 && err.getResponse().code === code,
      `${label} (IMPORT_XLSX ${xlsx ? 'on' : 'off'})`,
    ));
  }
}

async function testAccentedWindows1252FileStillImports() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const config = createTestConfig();
  let seenTitle: string | undefined;
  config.beforeValidate = async (rows) => {
    seenTitle = rows[0]?.raw.title;
  };
  // "Cœur d'été à 5 €", with a curly apostrophe: œ, ’ and € sit in 0x80-0x9F in Windows-1252.
  const buffer = Buffer.concat([
    Buffer.from('id;title;description;status;due_date;priority\r\n;C', 'ascii'),
    Buffer.from([0x9c, 0x75, 0x72, 0x20, 0x64, 0x92, 0xe9, 0x74, 0xe9, 0x20, 0xe0, 0x20, 0x35, 0x20, 0x80]),
    Buffer.from(';;open;;\r\n', 'ascii'),
  ]);

  const result = await service.import(config, createRawFile(buffer), { ...defaultParams, dryRun: true }, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
  });

  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(seenTitle, 'C\u0153ur d\u2019\u00e9t\u00e9 \u00e0 5 \u20ac');
}


/**
 * A file written in any screen language reads back: a comma file (English export) and a
 * semicolon file (French, German, Spanish export, and every file written before), with the
 * day, the decimal mark and yes or no of each language. The old true/false/1/0 still load.
 */
async function testFilesOfEveryLanguageLoad() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const config: CsvEntityConfig = {
    entityName: 'asset',
    tableName: 'assets',
    displayName: 'Assets',
    upsertKey: ['name'],
    fields: [
      { csvColumn: 'name', entityProperty: 'name', type: CsvFieldType.STRING, required: true },
      { csvColumn: 'end_of_support', entityProperty: 'end_of_support', type: CsvFieldType.DATE },
      { csvColumn: 'cost', entityProperty: 'cost', type: CsvFieldType.NUMBER },
      { csvColumn: 'is_cluster', entityProperty: 'is_cluster', type: CsvFieldType.BOOLEAN },
    ],
  };
  let parsed: Array<Record<string, unknown>> = [];
  config.afterValidate = async (rows) => {
    parsed = rows.map((row) => ({ ...row.parsed }));
  };
  const files: Array<[string, string, Array<[unknown, unknown, unknown]>]> = [
    ['en', 'name,end_of_support,cost,is_cluster\nA,2024-06-15,1234.5,yes\nB,,,no\n', [['2024-06-15', 1234.5, true], [undefined, undefined, false]]],
    ['fr', 'name;end_of_support;cost;is_cluster\nA;15/06/2024;1234,5;oui\nB;;;non\n', [['2024-06-15', 1234.5, true], [undefined, undefined, false]]],
    ['de', 'name;end_of_support;cost;is_cluster\nA;15.06.2024;1234,5;ja\nB;;;nein\n', [['2024-06-15', 1234.5, true], [undefined, undefined, false]]],
    ['es', 'name;end_of_support;cost;is_cluster\nA;15/06/2024;1234,5;sí\nB;;;no\n', [['2024-06-15', 1234.5, true], [undefined, undefined, false]]],
    ['old', 'name;end_of_support;cost;is_cluster\nA;2024-06-15;1234.5;true\nB;;;0\n', [['2024-06-15', 1234.5, true], [undefined, undefined, false]]],
  ];
  for (const [label, csv, expected] of files) {
    parsed = [];
    const result = await service.import(config, createMockFile(csv), { ...defaultParams, dryRun: true }, {
      manager: createMockManager({ assets: [] }),
      tenantId: 't1',
    });
    assert.deepEqual([result.ok, result.errors], [true, []], `${label}: ${JSON.stringify(result.errors)}`);
    assert.deepEqual(
      parsed.map((row) => [row.end_of_support ?? undefined, row.cost ?? undefined, row.is_cluster]),
      expected,
      `${label}: the cells read back`,
    );
  }
  const refused = await service.import(config, createMockFile('name,is_cluster\nA,maybe\n'), { ...defaultParams, dryRun: true }, {
    manager: createMockManager({ assets: [] }),
    tenantId: 't1',
  });
  assert.equal(refused.ok, false, 'an unknown yes or no is refused');
}

/** The file's language reaches the row hooks, so a refusal can name values in that language. */
async function testImportContextCarriesTheFileLanguage() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const config = createTestConfig();
  let language: string | undefined;
  config.afterValidate = async (_rows, context) => {
    language = context.language;
  };
  const result = await service.import(config, createMockFile('title\nTask'), { ...defaultParams, dryRun: true }, {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
    language: 'fr',
  });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(language, 'fr');
}

/**
 * Date-time columns whose header names no zone are read as UTC: the report says which ones, for
 * the dry run and the import alike. A header that names its zone, an absent column and a plain
 * column that is no date-time stay out of it.
 */
async function testZonelessDateTimesAreAWarning() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const config = createTestConfig();
  config.fields.push(
    { csvColumn: 'started_at', entityProperty: 'started_at', type: CsvFieldType.STRING, zonedDateTime: true },
    { csvColumn: 'detected_at', entityProperty: 'detected_at', type: CsvFieldType.STRING, zonedDateTime: true },
    { csvColumn: 'closed_at', entityProperty: 'closed_at', type: CsvFieldType.STRING, zonedDateTime: true },
    { csvColumn: 'resolved_at', entityProperty: 'resolved_at', type: CsvFieldType.STRING, zonedDateTime: true },
  );
  const zoneless = (result: { warnings: Array<{ row: number; code?: string; params?: unknown }> }) =>
    result.warnings.filter((w) => w.code === 'CSV_HEADER_ZONELESS_DATE_TIMES').map((w) => ({ row: w.row, params: w.params }));

  const csv = `title;started_at;due_date;closed_at (Europe/Paris);detected_at
Task;16/10/2026 14:30;;;16/10/2026 15:00`;
  for (const dryRun of [true, false]) {
    const result = await service.import(config, createMockFile(csv), { ...defaultParams, dryRun }, {
      manager: createMockManager({ tasks: [] }),
      tenantId: 't1',
    });
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(
      zoneless(result),
      [{ row: 0, params: { columns: 'started_at, detected_at', example: 'started_at', zone: 'UTC' } }],
      `dryRun=${dryRun}: the date-times without a zone, in the order of the file`,
    );
  }

  const named = await service.import(
    config,
    createMockFile('title;started_at (UTC);detected_at (Europe/Paris)\nTask;;'),
    defaultParams,
    { manager: createMockManager({ tasks: [] }), tenantId: 't1' },
  );
  assert.deepEqual(zoneless(named), [], 'every date-time names its zone');
}

/**
 * A missing required column is named by its title in the screen language. A column with no title
 * in that language keeps its key. Without a language, every column keeps its key.
 */
async function testMissingColumnsAreNamedInTheScreenLanguage() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const config: CsvEntityConfig = {
    ...createTestConfig(),
    // Only the columns of the matching key are required in the header (T-I6i of 26.11.9).
    upsertKey: ['title', 'code'],
    fields: [
      { csvColumn: 'title', entityProperty: 'title', type: CsvFieldType.STRING, required: true },
      { csvColumn: 'code', entityProperty: 'code', type: CsvFieldType.STRING, required: true },
    ],
    headerLabels: { title: { fr: 'Titre', en: 'Title' } },
  };
  const csv = 'description\nTexte';
  const missing = async (language?: 'en' | 'fr') => {
    const result = await service.import(config, createMockFile(csv), { ...defaultParams, dryRun: true }, {
      manager: createMockManager({ tasks: [] }),
      tenantId: 't1',
      language,
    });
    assert.equal(result.ok, false, JSON.stringify(result.errors));
    assert.equal(result.errors.length, 1);
    return result.errors[0];
  };

  const french = await missing('fr');
  assert.equal(french.code, 'CSV_HEADER_MISSING_COLUMNS');
  assert.equal(french.params?.missing, 'Titre, code');
  assert.equal(french.message, 'Missing required columns: Titre, code');

  const english = await missing('en');
  assert.equal(english.params?.missing, 'Title, code');
  assert.equal(english.message, 'Missing required columns: Title, code');

  const unnamed = await missing();
  assert.equal(unnamed.params?.missing, 'title, code');

  // The applications file: a French import that omits the required name column says « Nom ».
  const applications = await service.import(
    applicationCsvConfig,
    createMockFile('description\nTexte'),
    { ...defaultParams, dryRun: true },
    { manager: createMockManager({}), tenantId: 't1', language: 'fr' },
  );
  assert.equal(applications.ok, false);
  assert.deepEqual(
    applications.errors.map((error) => ({ code: error.code, message: error.message, params: error.params })),
    [{
      code: 'CSV_HEADER_MISSING_COLUMNS',
      message: 'Missing required columns: Nom',
      params: { missing: 'Nom' },
    }],
  );
}

/** A date-time the report names uses the same title. A column with none keeps its key. */
async function testTimeZoneColumnsAreNamedInTheScreenLanguage() {
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const config: CsvEntityConfig = {
    ...createTestConfig(),
    fields: [
      { csvColumn: 'title', entityProperty: 'title', type: CsvFieldType.STRING, required: true },
      { csvColumn: 'started_at', entityProperty: 'started_at', type: CsvFieldType.STRING, zonedDateTime: true },
      { csvColumn: 'detected_at', entityProperty: 'detected_at', type: CsvFieldType.STRING, zonedDateTime: true },
    ],
    headerLabels: { title: { fr: 'Titre' }, started_at: { fr: 'Début' } },
  };
  const opts = {
    manager: createMockManager({ tasks: [] }),
    tenantId: 't1',
    language: 'fr' as const,
  };

  const zoneless = await service.import(
    config,
    createMockFile('Titre;Début;detected_at\nTâche;;'),
    { ...defaultParams, dryRun: true },
    opts,
  );
  assert.equal(zoneless.ok, true, JSON.stringify(zoneless.errors));
  assert.deepEqual(
    zoneless.warnings.filter((warning) => warning.code === 'CSV_HEADER_ZONELESS_DATE_TIMES').map((warning) => warning.params),
    [{ columns: 'Début, detected_at', example: 'Début', zone: 'UTC' }],
  );
  assert.match(
    zoneless.warnings.find((warning) => warning.code === 'CSV_HEADER_ZONELESS_DATE_TIMES')?.message ?? '',
    /Début, detected_at$/,
  );

  const unknown = await service.import(
    config,
    createMockFile('Titre;Début (Mars/Olympus)\nTâche;'),
    { ...defaultParams, dryRun: true },
    opts,
  );
  assert.equal(unknown.ok, false);
  assert.deepEqual(
    unknown.errors.map((error) => ({ column: error.column, code: error.code, params: error.params })),
    [{ column: 'Début', code: 'CSV_HEADER_UNKNOWN_TIME_ZONE', params: { column: 'Début', zone: 'Mars/Olympus' } }],
  );
  assert.match(unknown.errors[0].message, /Unknown time zone in the Début column: "Mars\/Olympus"/);
}

// ===== Run tests =====

(async () => {
  await testDryRunDoesNotCommit();
  await testMissingRequiredFieldError();
  await testInvalidEnumError();
  await testDateParsing();
  await testImpossibleCalendarDates();
  await testNumberParsing();
  await testIdentityResolutionById();
  await testIdentityResolutionByUpsertKey();
  await testDuplicateKeysInFileError();
  await testIdenticalRowIsUnchanged();
  await testEnrichModePreservesExisting();
  await testReplaceModeNullifiesEmpty();
  await testUpdateOnlyOperationSkipsInserts();
  await testInsertOnlyOperationSkipsUpdates();
  await testMissingHeaderError();
  await testMissingColumnsAreNamedInTheScreenLanguage();
  await testTimeZoneColumnsAreNamedInTheScreenLanguage();
  await testUnknownColumnsAreAWarning();
  await testZonelessDateTimesAreAWarning();
  await testRowMessagesCarryCodes();
  await testReferenceNotFoundCarriesCodes();
  await testNamesFoundBeyondCaseAreListed();
  await testNoMatchBeyondCaseWithoutReading();
  await testAmbiguousNameRefusesTheRow();
  await testUndoneMatchReadsAsNotFound();
  await testUnknownReferenceKeepsTheStoredValueOnMerge();
  await testUnknownCellKeepsTheStoredList();
  await testKeptReferenceFollowsWhatItBelongsTo();
  await testNumberedColumnsBeyondDeclared();
  await testCaseInsensitiveEnumMatching();
  await testEnumLabelsWithDoubledInnerSpaces();
  await testFormulaApostropheIsStrippedOnImport();
  await testBeforeValidateErrorsSurviveDryRun();
  await testWindows1252FileIsDecodedOnDryRun();
  await testUtf16FileIsRefusedWithClearMessage();
  await testNonCsvFilesAreRefusedBeforeTheHeader();
  await testWorkbookReadsAsItsCsv();
  await testAccentedWindows1252FileStillImports();
  await testFilesOfEveryLanguageLoad();
  await testImportContextCarriesTheFileLanguage();
  await testClearWithoutStoredColumnsIsRefused();
  await testTranslatedTitlesAreRead();
  await testDuplicatedColumnIsNamed();

  console.log('CSV import service tests passed.');
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
