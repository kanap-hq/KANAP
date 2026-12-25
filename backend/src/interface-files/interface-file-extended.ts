import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { readImportCell } from '../common/csv-sheet/clear';
import type { MasterDataFileRead } from '../common/csv-sheet/master-data';
import { treatmentAccess } from '../interface-bindings/interface-treatments';
import { lockInterfaceWriteScope } from '../interfaces/interface-companies';
import { groupBy } from '../interfaces/interface-deliveries';
import { lockInterfaceInstances } from '../interfaces/interface-instance-write';
import type { InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import { JOB_VALUES } from '../interfaces/interface-jobs';
import { type InterfaceFileRowResult, type InterfaceFileState } from './interface-file-classify';
import { readJobUses } from './interface-file-import';
import { readInterfaceTable } from './interface-file-export';
import { EXTENDED_HEADERS } from './interface-file-version';

type Cells = Record<string, string>;
const rowKey = (c: Cells) => JSON.stringify([c.row_type, c.ref, c.interface, c.instance, c.leg, c.usage, c.upstream_leg]);
const editable: Record<string, ReadonlySet<string>> = { usage: new Set(['status', 'jobs']), job: new Set(['name', 'roles', ...JOB_VALUES]) };
const invalid = () => new BadRequestException({
  code: 'INTERFACE_FILE_STRUCTURE', message: 'Keep all rows and references of the export together.',
});

/**
 * Version 2 is an update of an existing selection, never a restore. Derive the
 * selection from stable ids, then compare the entire table under the same locks
 * as a load. An omitted association is not a request to delete it. No matching
 * by role, name, deployment pair or row order, even for a single occurrence.
 */
export async function extendedFilePlan(mg: EntityManager, actor: InterfaceUsageReader, read: MasterDataFileRead) {
  const { tenantId } = actor;
  if (read.notices.firstSheetOnly !== undefined || EXTENDED_HEADERS.some(key => !read.present.includes(key))
    || read.rows.some(r => r.errors.length || r.cells.file_version !== '2' || r.cells.row_count !== String(read.rows.length))) throw invalid();
  const keys = (type: string, field = 'ref') => read.rows.filter(r => r.cells.row_type === type).map(r => {
    const id = r.cells[field];
    if (!isUuid(id)) throw invalid();
    return id;
  });
  const ids = keys('interface', 'interface_key');
  const kept = new Set(keys('instance'));
  // A job changes for every interface that has it: they are locked with those of the file.
  const jobIds = keys('job');
  const scope = [...new Set([...ids, ...(await readJobUses(mg, tenantId, jobIds)).map(use => use.interface_id)])].sort();
  await lockInterfaceWriteScope(mg, tenantId, scope);
  await lockInterfaceInstances(mg, tenantId, scope, { occurrences: true });
  const network = await treatmentAccess(mg, actor, true);
  if (!network && read.rows.some(r => r.cells.row_type === 'link' || /^AST-/i.test(r.cells.runs_on ?? ''))) {
    throw new BadRequestException({ code: 'INTERFACE_FILE_LINK_RIGHT_REQUIRED', message: 'Network links and the servers jobs run on need Infrastructure read access.' });
  }
  const table = await readInterfaceTable(mg, actor, { ids, kept, version: '2', network });
  if (table.rows.length !== read.rows.length) throw invalid();
  const expected = new Map<string, Cells[]>();
  const usages = new Map<string, Cells>();
  const parents = new Map<string, string>();
  for (const row of table.rows) {
    const c: Cells = Object.fromEntries(EXTENDED_HEADERS.map((key, index) => [key, row[index]?.trim() ?? '']));
    expected.set(rowKey(c), [...expected.get(rowKey(c)) ?? [], c]);
    if (c.row_type === 'usage') usages.set(c.ref, c);
    if (c.row_type === 'interface') parents.set(c.ref, c.interface_key);
  }
  // An output fed by several usages has one row for each: those left as they are first, then the changed ones.
  const pairs = new Map<Cells, Cells>();
  for (const same of [true, false]) {
    for (const { cells } of read.rows) {
      const rows = expected.get(rowKey(cells)) ?? [];
      const at = same ? rows.findIndex(row => row.upstream_usage === cells.upstream_usage) : 0;
      if (!pairs.has(cells) && rows[at]) pairs.set(cells, rows.splice(at, 1)[0]);
    }
  }
  const results: InterfaceFileRowResult[] = read.rows.map(({ line, cells }) => {
    const held = pairs.get(cells);
    if (!held) throw invalid();
    const values: Record<string, string | null> = {};
    const source = held.row_type === 'source';
    for (const column of EXTENDED_HEADERS) {
      const value = cells[column];
      // The instance state is an output. A usage update can invalidate it in the same file.
      if (held.row_type === 'instance' && column === 'lifecycle') continue;
      if (value === held[column] || (value === "'-" && held[column] === '-')) continue;
      if (source && column === 'upstream_usage') {
        const input = usages.get(value);
        if (!input || input.instance !== held.instance || input.leg !== held.upstream_leg) throw invalid();
        values[column] = value;
      } else {
        if (!editable[held.row_type]?.has(column)) throw invalid();
        const next = readImportCell(value);
        if (next.kind === 'blank') continue;
        if (next.kind === 'clear' && ['status', 'name'].includes(column)) throw invalid();
        values[column] = next.kind === 'clear' ? null : next.text;
        if (column === 'jobs' && next.kind !== 'clear' && next.text.split('|').some(job => !jobIds.includes(job.trim()))) throw invalid();
      }
    }
    const fields = Object.keys(values);
    const usage = source ? usages.get(held.usage) : held;
    if (source && !usage) throw invalid();
    return {
      row: line, type: fields.length ? (held.row_type === 'job' ? 'job' : 'usage') : null, outcome: fields.length ? 'update' : 'unchanged',
      handle: usage?.ref ?? null, name: held.row_type === 'job' ? held.name : null, ref: usage?.interface || null, fields, values, matched: false,
      of: { interface: parents.get(usage?.interface ?? '') ?? null, instance: held.instance, source: source ? held.usage : null },
    };
  });
  if ([...expected.values()].some(rows => rows.length)) throw invalid();
  const sources = groupBy(read.rows.map(({ cells }, i) => ({ cells, result: results[i] })).filter(r => r.cells.row_type === 'source'), r => rowKey(r.cells));
  for (const rows of sources.values()) {
    const changed = rows.find(r => r.result.fields.length);
    if (changed) changed.result.sources = rows.map(r => r.cells.upstream_usage);
  }
  const jobUses: InterfaceFileState['jobUses'] = await readJobUses(mg, tenantId, jobIds);
  return { scope, table, results, jobUses, ids };
}
