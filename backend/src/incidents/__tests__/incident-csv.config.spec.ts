import * as assert from 'node:assert/strict';
import { CsvExportService, CsvImportContext, CsvImportRow, CsvResolverService } from '../../common/csv';
import {
  hasPendingIncidentReview,
  incidentCsvConfig,
  takePendingIncidentReview,
  takePreviousIncidentStatus,
} from '../incident-csv.config';

const TENANT = '11111111-1111-1111-1111-111111111111';
const HIDDEN_ID = '22222222-2222-2222-2222-222222222222';
const VISIBLE_ID = '33333333-3333-3333-3333-333333333333';
const READER = '44444444-4444-4444-4444-444444444444';
const OWNER = '55555555-5555-5555-5555-555555555555';

type ExistingIncidentRow = {
  id: string;
  item_number: number;
  status: string;
  confidential: boolean;
  reporter_user_id: string;
  owner_user_id: string | null;
};

const hiddenRow: ExistingIncidentRow = {
  id: HIDDEN_ID,
  item_number: 12,
  status: 'open',
  confidential: true,
  reporter_user_id: OWNER,
  owner_user_id: OWNER,
};

const visibleRestrictedRow: ExistingIncidentRow = {
  id: VISIBLE_ID,
  item_number: 13,
  status: 'open',
  confidential: true,
  reporter_user_id: READER,
  owner_user_id: null,
};

function mockContext(
  existing: Array<typeof hiddenRow>,
  viewer?: CsvImportContext['viewer'],
  sqlLog?: string[],
): CsvImportContext {
  return {
    tenantId: TENANT,
    manager: {
      query: async (sql: string, params: unknown[]) => {
        sqlLog?.push(sql);
        if (sql.includes('FROM tenants')) return [{ metadata: {} }];
        if (sql.includes('item_number = ANY')) {
          const wanted = params[1] as number[];
          return existing.filter((row) => wanted.includes(row.item_number));
        }
        if (sql.includes('id = ANY')) {
          const wanted = params[0] as string[];
          return existing.filter((row) => wanted.includes(row.id));
        }
        return [];
      },
    },
    params: { dryRun: true, operation: 'upsert' },
    resolverCache: new Map(),
    userId: READER,
    isAdmin: viewer?.isAdmin ?? false,
    viewer: viewer ?? { userId: READER, isAdmin: false },
    itOpsSettings: { incidentCategories: [] } as any,
  };
}

function importRow(ref: string): CsvImportRow {
  return {
    rowNumber: 2,
    raw: { ref },
    parsed: {},
    isInsert: true,
    errors: [],
    warnings: [],
  };
}

/** A matched row that carries a status cell (the config reads the pre-image on `existingEntity`). */
function updateStatusRow(itemNumber: number, from: string, to: string): CsvImportRow {
  return {
    rowNumber: 2,
    raw: { ref: `INC-${itemNumber}`, status: to },
    parsed: { status: to },
    existingEntity: { ...visibleRestrictedRow, item_number: itemNumber, status: from },
    isInsert: false,
    errors: [],
    warnings: [],
  };
}

/**
 * A confidential incident the person may not read is refused as a reference this workspace does
 * not hold (lot I6c of 26.12.1): the check reads the ref, `settleRows` answers with the one message
 * of an unknown reference, so the answer tells nothing of the incident.
 */
async function testHiddenRefIsUnknownOnValidate(): Promise<void> {
  const row = importRow('INC-12');
  const other = { ...importRow('INC-99'), rowNumber: 3 };
  const context = mockContext([hiddenRow]);
  await incidentCsvConfig.beforeValidate!([row, other], context);
  // Taken off the row on a read that locks nothing: the load neither finds nor locks the incident.
  assert.equal(row.raw.ref, '');
  assert.equal(other.raw.ref, '99');
  assert.equal(row.errors.length, 0);
  const [hidden, unknown] = await incidentCsvConfig.settleRows!([
    { raw: row.raw, rowNumber: 2, found: null },
    { raw: other.raw, rowNumber: 3, found: null },
  ], context);
  assert.equal(row.raw.ref, '12', 'the reference given back to the row');
  const answer = (settled: typeof hidden) => {
    assert.ok(!settled.leaveOut);
    assert.equal(settled.entity, null);
    assert.equal(settled.errors?.length, 1);
    const [error] = settled.errors!;
    return { column: error.column, code: error.code, message: error.message.replace(/INC-\d+/, 'INC-n'), params: Object.keys(error.params ?? {}) };
  };
  assert.deepEqual(answer(hidden), answer(unknown));
  assert.equal(hidden.leaveOut ? undefined : hidden.errors![0].code, 'CSV_RECORD_REFERENCE_NOT_FOUND');
  assert.deepEqual(hidden.leaveOut ? undefined : hidden.errors![0].params, { value: 'INC-12' });
  assert.match(hidden.leaveOut ? '' : hidden.errors![0].message, /"INC-12" is no reference in this workspace/);
}

/**
 * A reference `beforeValidate` took off a row comes back through `settleRows`; a row it never comes
 * back to stops the whole import before anything is written, never becomes a new incident.
 */
async function testTakenReferenceNeverBecomesACreation(): Promise<void> {
  const row = importRow('INC-12');
  const context = mockContext([hiddenRow]);
  await incidentCsvConfig.beforeValidate!([row], context);
  assert.equal(row.raw.ref, '');
  await assert.rejects(() => incidentCsvConfig.afterValidate!([row], context), /internal error.*settleRows/i);
}

async function testVisibleRestrictedRefIsAllowed(): Promise<void> {
  const row = importRow('INC-13');
  const context = mockContext([visibleRestrictedRow]);
  await incidentCsvConfig.beforeValidate!([row], context);
  assert.equal(row.errors.length, 0);
  assert.equal(row.raw.ref, '13', 'kept for the load, which finds and locks it');
  const [settled] = await incidentCsvConfig.settleRows!([{ raw: row.raw, rowNumber: 2, found: visibleRestrictedRow }], context);
  assert.ok(!settled.leaveOut);
  assert.equal(settled.entity, visibleRestrictedRow);
  assert.equal(settled.errors, undefined);
}

async function testEmptyConfidentialCellIsUnchangedOnUpdate(): Promise<void> {
  const entity = {
    id: VISIBLE_ID,
    item_number: 13,
    title: 'Mail outage',
    confidential: null,
    status: 'open',
    detected_at: new Date(),
  };
  await incidentCsvConfig.beforeCommit!([entity], mockContext([visibleRestrictedRow]));
  assert.equal(entity.confidential, true, 'empty confidential cell must not lift the restriction');
}

async function testHiddenUpdateIsRefusedOnCommit(): Promise<void> {
  const entity = {
    id: HIDDEN_ID,
    item_number: 12,
    title: 'Secret',
    confidential: true,
    status: 'open',
    detected_at: new Date(),
  };
  await assert.rejects(
    () => incidentCsvConfig.beforeCommit!([entity], mockContext([hiddenRow])),
    /Unknown incident reference\(s\): INC-12/,
  );
}

/**
 * §3.8: the existing rows are locked before any right is evaluated, and the
 * pre-image status is kept so the closure snapshot knows this is a transition.
 */
async function testUpdateRowsAreLockedAndPreImageKept(): Promise<void> {
  const sqlLog: string[] = [];
  const entity: any = {
    id: VISIBLE_ID,
    item_number: 13,
    title: 'Mail outage',
    status: 'open',
    detected_at: new Date(),
  };
  await incidentCsvConfig.beforeCommit!(
    [entity],
    mockContext([{ ...visibleRestrictedRow, status: 'in_progress' } as any], { userId: READER, isAdmin: true }, sqlLog),
  );
  const lockQuery = sqlLog.find((sql) => sql.includes('id = ANY'));
  assert.ok(lockQuery, 'the existing rows must be loaded');
  assert.match(lockQuery!, /FOR UPDATE/, 'the initial state must be read under a row lock');
  assert.match(lockQuery!, /status/, 'the pre-image status must be selected');
  assert.equal(takePreviousIncidentStatus(entity), 'in_progress');
}

/** A blank cell is recorded as pending-but-empty: the service leaves the review untouched. */
async function testBlankReviewCellIsRecordedAsEmpty(): Promise<void> {
  const entity: any = {
    id: VISIBLE_ID,
    item_number: 13,
    title: 'Mail outage',
    status: 'open',
    detected_at: new Date(),
    review: null,
  };
  await incidentCsvConfig.beforeCommit!([entity], mockContext([visibleRestrictedRow]));
  assert.equal('review' in entity, false);
  assert.equal(hasPendingIncidentReview(entity), true);
  assert.equal(takePendingIncidentReview(entity), null);
}

/** A contributor cannot import a status only Reopen or Cancel may reach (§ lifecycle guard). */
async function testContributorCannotImportStatusBackwardsOrCancelled(): Promise<void> {
  const labels = {
    en: { closed: 'Closed', open: 'Open', cancelled: 'Cancelled' },
    fr: { closed: 'Clôturé', open: 'Ouvert', cancelled: 'Annulé' },
  } as const;
  for (const language of ['en', 'fr'] as const) {
    for (const to of ['open', 'cancelled'] as const) {
      const row = updateStatusRow(13, 'closed', to);
      const context = mockContext([row.existingEntity]);
      context.language = language;
      await incidentCsvConfig.afterValidate!([row], context);
      assert.equal(row.errors.length, 1, `${language} ${to}: one row error`);
      assert.equal(row.errors[0].row, 2);
      assert.equal(row.errors[0].column, 'status');
      assert.equal(row.errors[0].code, 'CSV_INCIDENT_STATUS_RESERVED');
      assert.equal(row.errors[0].params?.from, labels[language].closed, `${language} from`);
      assert.equal(row.errors[0].params?.to, labels[language][to], `${language} to`);
      assert.match(
        row.errors[0].message,
        new RegExp(`INC-13: status cannot change from "${labels[language].closed}" to "${labels[language][to]}"`),
      );
    }
  }

  // No file language: the stored codes stay.
  const coded = updateStatusRow(13, 'closed', 'open');
  await incidentCsvConfig.afterValidate!([coded], mockContext([coded.existingEntity]));
  assert.deepEqual(coded.errors[0].params, { reference: 'INC-13', from: 'closed', to: 'open' });
}

/** An administrator may import the same moves; a forward move remains open to contributors. */
async function testAdministratorAndForwardStatusImportsAreAllowed(): Promise<void> {
  const admin = { userId: READER, isAdmin: true };
  for (const to of ['open', 'cancelled']) {
    const row = updateStatusRow(13, 'closed', to);
    await incidentCsvConfig.afterValidate!([row], mockContext([row.existingEntity], admin));
    assert.equal(row.errors.length, 0, `${to}: an administrator may import it`);
  }

  const forward = updateStatusRow(13, 'in_progress', 'closed');
  await incidentCsvConfig.afterValidate!([forward], mockContext([forward.existingEntity]));
  assert.equal(forward.errors.length, 0, 'a forward move keeps the current behaviour');
}

/** insert_only skips a matched row: its status cell is never written. */
async function testInsertOnlySkipsTheStatusGuard(): Promise<void> {
  const row = updateStatusRow(13, 'closed', 'open');
  const context = mockContext([row.existingEntity]);
  context.params.operation = 'insert_only';
  await incidentCsvConfig.afterValidate!([row], context);
  assert.equal(row.errors.length, 0);
}

/** The commit re-checks on the locked pre-image, in case the row changed after validation. */
async function testReservedStatusMoveIsRefusedUnderTheCommitLock(): Promise<void> {
  const entity: any = {
    id: VISIBLE_ID,
    item_number: 13,
    title: 'Mail outage',
    status: 'open',
    detected_at: new Date(),
  };
  await assert.rejects(
    () => incidentCsvConfig.beforeCommit!([entity], mockContext([{ ...visibleRestrictedRow, status: 'closed' }])),
    /INC-13: status cannot change from "closed" to "open" through import/,
  );

  const frenchContext = mockContext([{ ...visibleRestrictedRow, status: 'closed' }]);
  frenchContext.language = 'fr';
  await assert.rejects(
    () => incidentCsvConfig.beforeCommit!([{ ...entity }], frenchContext),
    /INC-13: status cannot change from "Clôturé" to "Ouvert" through import/,
  );
}

/**
 * `-` on a stored incident (D21 of 26.11.9): the review is refused here, as a row error naming it; a
 * yes/no column and the status are left cleared (null) for the shared import to refuse, never turned
 * into no, and the status guard does not read a cleared status as a move.
 */
async function testDashOnAStoredIncident(): Promise<void> {
  const row: CsvImportRow = {
    rowNumber: 2,
    raw: { ref: '13', status: '-', review: '-', personal_data_affected: '-', confidential: '-' },
    parsed: { status: null, review: null, personal_data_affected: null, confidential: null },
    existingEntity: { ...visibleRestrictedRow, status: 'closed', personal_data_affected: true },
    isInsert: false,
    errors: [],
    warnings: [],
  };
  await incidentCsvConfig.afterValidate!([row], mockContext([row.existingEntity]));
  assert.deepEqual(row.errors.map((error) => [error.column, error.code]), [['review', 'CSV_VALUE_CANNOT_BE_CLEARED']]);
  assert.deepEqual([row.parsed.personal_data_affected, row.parsed.confidential, row.parsed.status], [null, null, null]);

  // On a new incident, `-` is a blank cell: nothing refused.
  const created: CsvImportRow = { rowNumber: 3, raw: { review: '-' }, parsed: {}, isInsert: true, errors: [], warnings: [] };
  await incidentCsvConfig.afterValidate!([created], mockContext([]));
  assert.deepEqual(created.errors, []);
}

/**
 * The duration of the page, exported in the file's language right after the closing date, empty on an
 * open incident. It is computed: the example file for the import has no such column.
 */
async function testDurationIsExportedAndNotImported(): Promise<void> {
  const service = new CsvExportService(new CsvResolverService());
  const rows = [
    { id: 'i1', item_number: 'INC-1', title: 'Solved', detected_at: '2026-03-10T08:00:00Z', resolved_at: '2026-03-10T10:35:00Z' },
    { id: 'i2', item_number: 'INC-2', title: 'Running', detected_at: '2026-03-10T08:00:00Z', resolved_at: null },
  ];
  const expected = {
    en: ['Duration', '2h 35m'],
    fr: ['Durée', '2 h 35 min'],
    de: ['Dauer', '2 Std. 35 Min.'],
    es: ['Duración', '2 h 35 min'],
  } as const;
  for (const language of ['en', 'fr', 'de', 'es'] as const) {
    const [header, text] = expected[language];
    const options = { manager: { query: async () => [] } as any, tenantId: TENANT, language };
    const cells = async (more: object) => {
      const file = await service.export(incidentCsvConfig, rows, { ...options, ...more });
      return (file.content as string).replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/).map((line) => line.split(language === 'en' ? ',' : ';'));
    };
    const [headers, solved, running] = await cells({});
    const at = headers.indexOf(header);
    assert.ok(at > 0, `${language}: ${headers.join(' | ')}`);
    assert.ok(headers[at - 1].startsWith(incidentCsvConfig.headerLabels!.closed_at[language]!), `${language}: after the closing date`);
    assert.equal(solved[at], text, `${language}: a resolved incident`);
    assert.equal(running[at], '', `${language}: an open incident`);
    const [template] = await cells({ scope: 'template' });
    assert.ok(template.length > 1);
    assert.equal(template.includes(header), false, `${language}: not in the example file`);
  }
}

async function run(): Promise<void> {
  assert.ok(incidentCsvConfig.beforeValidate);
  assert.ok(incidentCsvConfig.beforeCommit);
  assert.ok(incidentCsvConfig.afterValidate);
  await testHiddenRefIsUnknownOnValidate();
  await testVisibleRestrictedRefIsAllowed();
  await testTakenReferenceNeverBecomesACreation();
  await testEmptyConfidentialCellIsUnchangedOnUpdate();
  await testHiddenUpdateIsRefusedOnCommit();
  await testUpdateRowsAreLockedAndPreImageKept();
  await testBlankReviewCellIsRecordedAsEmpty();
  await testContributorCannotImportStatusBackwardsOrCancelled();
  await testAdministratorAndForwardStatusImportsAreAllowed();
  await testInsertOnlySkipsTheStatusGuard();
  await testReservedStatusMoveIsRefusedUnderTheCommitLock();
  await testDashOnAStoredIncident();
  await testDurationIsExportedAndNotImported();
  console.log('incident-csv.config.spec.ts: ok');
}

void run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
