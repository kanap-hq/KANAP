import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  BULK_MAX_ROWS,
  BulkEditList,
  bulkFingerprint,
  parseBulkChanges,
  parseBulkConfirmation,
  parseBulkSelection,
  runBulkEdit,
} from '../bulk-edit';

// The common contract of a change in bulk (`bulk-edit.ts`), without a database: a fake manager
// records the statements, a fake list writes rows in memory.

function fakeManager() {
  const statements: string[] = [];
  const manager = {
    queryRunner: { isTransactionActive: true },
    query: async (sql: string) => {
      statements.push(sql);
      return sql.startsWith('SELECT clock_timestamp()') ? [{ now: new Date('2026-11-12T10:00:00Z') }] : [];
    },
  };
  return { manager: manager as any, statements };
}

type Row = { id: string; value: string | null };

function fakeList(rows: Row[], refuse: Record<string, string> = {}, fail?: string): BulkEditList<Row> & { written: string[] } {
  const written: string[] = [];
  return {
    written,
    reach: async (selection) => (selection.all ? rows : rows.filter((row) => selection.ids.includes(row.id))),
    apply: async (row) => {
      if (row.id === fail) throw new Error('boom');
      if (refuse[row.id]) throw new BadRequestException(refuse[row.id]);
      if (row.value === 'x') return 'unchanged';
      written.push(row.id);
      return 'changed';
    },
    refusal: (error) => (error instanceof BadRequestException ? error.message : null),
  };
}

const ids = (n: number) => Array.from({ length: n }, () => randomUUID());

async function main() {
  // Selection: ids, or all with exclude_ids; never both.
  const [a, b] = ids(2);
  assert.deepEqual(parseBulkSelection({ ids: [a.toUpperCase(), a, b] }), { all: false, ids: [a, b], excluded: [], filters: {} });
  assert.deepEqual(parseBulkSelection({ all: true, filters: { q: 'x' }, exclude_ids: [b] }), { all: true, ids: [], excluded: [b], filters: { q: 'x' } });
  assert.throws(() => parseBulkSelection({ all: true, ids: [a] }), /not both/);
  assert.throws(() => parseBulkSelection({ exclude_ids: [a] }), /goes with all/);
  assert.throws(() => parseBulkSelection({}), /Choose the rows/);
  assert.throws(() => parseBulkSelection({ ids: ['BL-4'] }), /must be row ids/);
  assert.throws(() => parseBulkSelection({ ids: ids(BULK_MAX_ROWS + 1) }), (err: any) => err.getResponse().code === 'bulk_too_many');

  // Confirmation: as_of and expected_rows required with all, outside the dry run.
  assert.deepEqual(parseBulkConfirmation({ dry_run: true }, true), { dryRun: true, asOf: null, expectedRows: null, fingerprint: null });
  assert.throws(() => parseBulkConfirmation({ expected_rows: 3 }, true), /as_of is required/);
  assert.throws(() => parseBulkConfirmation({ as_of: '2026-11-12T10:00:00Z' }, true), /expected_rows is required/);
  assert.throws(() => parseBulkConfirmation({ as_of: 'soon', expected_rows: 1 }, true), /as_of must be/);
  assert.throws(() => parseBulkConfirmation({ as_of: '2026-11-12T10:00:00Z', expected_rows: -1 }, true), /expected_rows must be/);
  assert.deepEqual(parseBulkConfirmation({}, false), { dryRun: false, asOf: null, expectedRows: null, fingerprint: null });
  assert.deepEqual(parseBulkConfirmation({ dry_run: false }, false), { dryRun: false, asOf: null, expectedRows: null, fingerprint: null });
  // dry_run, when given, is a boolean: "true" or 1 would otherwise write without a count. Refused by
  // the first parse a route makes, before it reads anything.
  for (const dryRun of ['true', 'false', 1, 0, {}]) {
    const isBadRequest = (err: unknown) => err instanceof BadRequestException && /dry_run must be true or false/.test((err as Error).message);
    assert.throws(() => parseBulkSelection({ ids: [a], dry_run: dryRun }), isBadRequest, String(dryRun));
    assert.throws(() => parseBulkConfirmation({ dry_run: dryRun }, false), isBadRequest, String(dryRun));
  }

  // Changes: declared fields only, their type, null only when optional; map entries lower-cased.
  const fields = [
    { name: 'owner', value: 'id', optional: true },
    { name: 'company', value: 'id', optional: false },
    { name: 'kind', value: 'enum', values: ['run', 'build'], optional: true },
    { name: 'dims', value: 'id_map', optional: true },
    { name: 'people', value: 'id_list', optional: true },
    { name: 'members', value: 'id_list', optional: false },
  ] as const;
  // A list of ids replaces the row's: lower case, without repeats; null or [] empties an optional one.
  assert.deepEqual(parseBulkChanges({ people: [a.toUpperCase(), a, b] }, fields), { people: [a, b] });
  assert.deepEqual(parseBulkChanges({ people: [] }, fields), { people: [] });
  assert.deepEqual(parseBulkChanges({ people: null }, fields), { people: null });
  assert.throws(() => parseBulkChanges({ members: [] }, fields), /members cannot be emptied/);
  assert.throws(() => parseBulkChanges({ members: null }, fields), /members cannot be emptied/);
  assert.throws(() => parseBulkChanges({ people: a }, fields), /must be a list of ids/);
  assert.throws(() => parseBulkChanges({ people: [null] }, fields), /must be a list of ids/);
  assert.throws(() => parseBulkChanges({ people: ['APP-3'] }, fields), /must be an id or null/);
  assert.deepEqual(parseBulkChanges({ owner: null, kind: 'run', dims: { [a.toUpperCase()]: null } }, fields), { owner: null, kind: 'run', dims: { [a]: null } });
  assert.throws(() => parseBulkChanges({ company: null }, fields), /cannot be emptied/);
  assert.throws(() => parseBulkChanges({ other: a }, fields), /cannot be changed in bulk/);
  assert.throws(() => parseBulkChanges({ kind: 'other' }, fields), /must be one of run, build or null/);
  assert.throws(() => parseBulkChanges({ owner: 'BL-3' }, fields), /must be an id or null/);
  assert.throws(() => parseBulkChanges({ dims: {} }, fields), /at least one field/);
  assert.throws(() => parseBulkChanges(null, fields), /at least one field/);

  // The change every run below counts or writes.
  const change = parseBulkChanges({ kind: 'run' }, fields);

  // The dry run: counted under a savepoint rolled back, nothing kept; the write: refusals counted, the rest written.
  const rows: Row[] = ids(5).sort().map((id, i) => ({ id, value: i === 0 ? 'x' : null }));
  const refuse = { [rows[1].id]: 'read_only', [rows[2].id]: 'read_only' };
  {
    const { manager, statements } = fakeManager();
    const list = fakeList(rows, refuse);
    const dry = await runBulkEdit(manager, list, parseBulkSelection({ all: true }), parseBulkConfirmation({ dry_run: true }, true), change);
    assert.deepEqual(dry, { dry_run: true, rows: 5, changes: 2, unchanged: 1, refused: { read_only: 2 }, as_of: '2026-11-12T10:00:00.000Z', fingerprint: bulkFingerprint(rows.map((row) => row.id), change) });
    assert.equal(bulkFingerprint([...rows].reverse().map((row) => row.id.toUpperCase()), change), dry.fingerprint, 'the same rows, whatever their order and case');
    assert.equal(statements[1], 'SAVEPOINT bulk_edit_dry_run');
    assert.deepEqual(statements.slice(-2), ['ROLLBACK TO SAVEPOINT bulk_edit_dry_run', 'RELEASE SAVEPOINT bulk_edit_dry_run']);
    assert.equal(statements.filter((s) => s === 'ROLLBACK TO SAVEPOINT bulk_edit_row').length, 2, 'each refused row rolled back alone');
  }
  {
    const { manager, statements } = fakeManager();
    const list = fakeList(rows, refuse);
    const done = await runBulkEdit(manager, list, parseBulkSelection({ all: true }), parseBulkConfirmation({ as_of: '2026-11-12T10:00:00Z', expected_rows: 5, fingerprint: bulkFingerprint(rows.map((row) => row.id), change) }, true), change);
    assert.deepEqual(done, { dry_run: false, rows: 5, changed: 2, unchanged: 1, refused: { read_only: 2 } });
    assert.deepEqual(list.written, [rows[3].id, rows[4].id]);
    assert.ok(!statements.some((s) => s.includes('bulk_edit_dry_run')));
  }
  // A list with a "To check" column (budget lines): asked for the rows written, the dry run's
  // inside its savepoint (the writes are still there), and answered under `to_check`. A list without
  // one (the applications) answers as before, without the field (the blocks above).
  for (const dryRun of [true, false]) {
    const { manager, statements } = fakeManager();
    const asked: Array<{ ids: string[]; at: number }> = [];
    const list: BulkEditList<Row> = {
      ...fakeList(rows, refuse),
      toCheck: async (changed) => {
        asked.push({ ids: changed, at: statements.length });
        return { rows: 1, checks: { quantity_price: 1 } };
      },
    };
    const confirmation = dryRun
      ? parseBulkConfirmation({ dry_run: true }, true)
      : parseBulkConfirmation({ as_of: '2026-11-12T10:00:00Z', expected_rows: 5, fingerprint: bulkFingerprint(rows.map((row) => row.id), change) }, true);
    const result = await runBulkEdit(manager, list, parseBulkSelection({ all: true }), confirmation, change);
    assert.deepEqual(result.to_check, { rows: 1, checks: { quantity_price: 1 } }, `${dryRun ? 'dry run' : 'write'}: answered`);
    assert.deepEqual(asked.map((call) => call.ids), [[rows[3].id, rows[4].id]], `${dryRun ? 'dry run' : 'write'}: the written rows only`);
    if (dryRun) assert.ok(!statements.slice(0, asked[0].at).includes('ROLLBACK TO SAVEPOINT bulk_edit_dry_run'), 'asked before the dry run rolls back');
  }
  // Kad's card (lot K2e of 26.12.1): the rows that change, as `reach` read them (their value before),
  // in the write order, for the dry run and for the write; neither the unchanged nor the refused.
  {
    const { manager } = fakeManager();
    const dry = await runBulkEdit(manager, fakeList(rows, refuse), parseBulkSelection({ all: true }), parseBulkConfirmation({ dry_run: true }, true), change, { changedIds: true, changedRows: true });
    assert.deepEqual(dry.changed_ids, [rows[3].id, rows[4].id]);
    assert.deepEqual(dry.changed_rows, [rows[3], rows[4]], 'the rows as reach read them');
    const written = await runBulkEdit(manager, fakeList(rows, refuse), parseBulkSelection({ all: true }), parseBulkConfirmation({ as_of: dry.as_of, expected_rows: dry.rows, fingerprint: dry.fingerprint }, true), change, { changedIds: true });
    assert.deepEqual(written.changed_ids, [rows[3].id, rows[4].id], 'the write names the rows it changed');
    assert.equal(written.changed_rows, undefined, 'only what was asked');
  }
  // More rows than counted: 409, nothing written.
  {
    const { manager } = fakeManager();
    const list = fakeList(rows);
    await assert.rejects(
      runBulkEdit(manager, list, parseBulkSelection({ all: true }), parseBulkConfirmation({ as_of: '2026-11-12T10:00:00Z', expected_rows: 4, fingerprint: bulkFingerprint(rows.slice(0, 4).map((row) => row.id), change) }, true), change),
      (err: any) => err.status === 409 && err.getResponse().code === 'bulk_list_changed',
    );
    assert.deepEqual(list.written, []);
  }
  // As many rows as counted, not the same ones (one swapped for another): 409, nothing written.
  {
    const { manager } = fakeManager();
    const list = fakeList(rows);
    const counted = bulkFingerprint([...rows.slice(0, 4), { id: randomUUID() }].map((row) => row.id), change);
    await assert.rejects(
      runBulkEdit(manager, list, parseBulkSelection({ all: true }), parseBulkConfirmation({ as_of: '2026-11-12T10:00:00Z', expected_rows: 5, fingerprint: counted }, true), change),
      (err: any) => err.status === 409 && err.getResponse().code === 'bulk_list_changed',
    );
    assert.deepEqual(list.written, []);
  }
  // The same rows, another change than the one counted: 409, nothing written. The fingerprint names
  // the change as parsed: the people of a list in another order are the same change.
  {
    const { manager } = fakeManager();
    const list = fakeList(rows);
    await assert.rejects(
      runBulkEdit(manager, list, parseBulkSelection({ all: true }), parseBulkConfirmation({ as_of: '2026-11-12T10:00:00Z', expected_rows: 5, fingerprint: bulkFingerprint(rows.map((row) => row.id), change) }, true), parseBulkChanges({ kind: 'build' }, fields)),
      (err: any) => err.status === 409 && err.getResponse().code === 'bulk_list_changed',
    );
    assert.deepEqual(list.written, []);
    const [a, b] = ids(2);
    const ids3 = rows.map((row) => row.id);
    assert.equal(
      bulkFingerprint(ids3, parseBulkChanges({ people: [a, b], kind: 'run' }, fields)),
      bulkFingerprint(ids3, parseBulkChanges({ kind: 'run', people: [b.toUpperCase(), a] }, fields)),
    );
    assert.notEqual(bulkFingerprint(ids3, parseBulkChanges({ kind: 'run' }, fields)), bulkFingerprint(ids3, parseBulkChanges({ kind: null }, fields)));
  }
  // With all, the write sends the count's fingerprint back; a fingerprint is the dry run's or a 400.
  {
    const { manager } = fakeManager();
    const list = fakeList(rows);
    await assert.rejects(
      runBulkEdit(manager, list, parseBulkSelection({ all: true }), parseBulkConfirmation({ as_of: '2026-11-12T10:00:00Z', expected_rows: 5 }, true), change),
      (err: any) => err.status === 400 && /fingerprint is required/.test(err.message),
    );
    assert.deepEqual(list.written, []);
    assert.throws(() => parseBulkConfirmation({ fingerprint: 'abc' }, false), /fingerprint must be/);
    assert.throws(() => parseBulkConfirmation({ fingerprint: 42 }, false), /fingerprint must be/);
  }
  // Chosen rows the list does not return: not_found, without saying why.
  {
    const { manager } = fakeManager();
    const done = await runBulkEdit(manager, fakeList(rows), parseBulkSelection({ ids: [rows[3].id, randomUUID()] }), parseBulkConfirmation({}, false), change);
    assert.deepEqual(done, { dry_run: false, rows: 2, changed: 1, unchanged: 0, refused: { not_found: 1 } });
  }
  // A filter over the cap: 400 bulk_too_many, before any write.
  {
    const { manager } = fakeManager();
    const many: Row[] = ids(BULK_MAX_ROWS + 1).map((id) => ({ id, value: null }));
    const list = fakeList(many);
    await assert.rejects(
      runBulkEdit(manager, list, parseBulkSelection({ all: true }), parseBulkConfirmation({ dry_run: true }, true), change),
      (err: any) => err.status === 400 && err.getResponse().code === 'bulk_too_many',
    );
    assert.deepEqual(list.written, []);
  }
  // An error that is no refusal of the row fails the whole change.
  {
    const { manager } = fakeManager();
    await assert.rejects(runBulkEdit(manager, fakeList(rows, {}, rows[2].id), parseBulkSelection({ all: true }), parseBulkConfirmation({ dry_run: true }, true), change), /boom/);
  }
  // A list whose change depends on the row (`rowChange`): the fingerprint holds each row's change,
  // so the same rows taking another change since the count refuse the write; without it, unchanged.
  {
    const { manager } = fakeManager();
    const perRow = new Map(rows.map((row) => [row.id, 'run']));
    const list = { ...fakeList(rows), rowChange: (row: Row) => perRow.get(row.id)! };
    const dry = await runBulkEdit(manager, list, parseBulkSelection({ all: true }), parseBulkConfirmation({ dry_run: true }, true), change);
    assert.notEqual(dry.fingerprint, bulkFingerprint(rows.map((row) => row.id), change), 'each row\'s change is part of the fingerprint');
    assert.equal(dry.fingerprint, bulkFingerprint([...rows].reverse().map((row) => row.id), change, new Map([...perRow].reverse())), 'whatever the order');
    perRow.set(rows[3].id, 'build');
    const confirm = parseBulkConfirmation({ as_of: dry.as_of, expected_rows: dry.rows, fingerprint: dry.fingerprint }, true);
    await assert.rejects(
      runBulkEdit(manager, list, parseBulkSelection({ all: true }), confirm, change),
      (err: any) => err.status === 409 && err.getResponse().code === 'bulk_list_changed',
    );
  }
  // Outside a transaction: refused (the dry run could not roll back).
  {
    const manager = { queryRunner: { isTransactionActive: false }, query: async () => [] } as any;
    await assert.rejects(runBulkEdit(manager, fakeList(rows), parseBulkSelection({ all: true }), parseBulkConfirmation({ dry_run: true }, true), change), /request transaction/);
  }
  console.log('bulk-edit: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
