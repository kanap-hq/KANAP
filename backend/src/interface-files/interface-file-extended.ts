import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { readImportCell } from '../common/csv-sheet/clear';
import type { MasterDataFileRead } from '../common/csv-sheet/master-data';
import { treatmentAccess } from '../interface-bindings/interface-treatment-reuse';
import { lockInterfaceWriteScope } from '../interfaces/interface-companies';
import { readSharingReach } from '../interfaces/interface-composition';
import { lockInterfaceInstances } from '../interfaces/interface-instance-write';
import type { InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import { INTERFACE_FILE_TECHNICAL, type InterfaceFileRowResult } from './interface-file-classify';
import { readInterfaceTable } from './interface-file-export';
import { EXTENDED_HEADERS } from './interface-file-version';

type Cells = Record<string, string>;
const rowKey = (c: Cells) => JSON.stringify([c.row_type, c.ref, c.interface, c.instance, c.leg, c.usage, c.upstream_leg]);
const localFields = new Set(['status', 'trigger_type', 'integration_pattern']);
const privateFields = new Set<string>([...INTERFACE_FILE_TECHNICAL, ...localFields, 'result_name', 'job_runner_label', 'produced_format']);
const invalid = () => new BadRequestException({
  code: 'INTERFACE_FILE_STRUCTURE', message: 'Keep all rows and references of the export together.',
});

/**
 * Version 2 is an update of an existing selection, never a restore. Derive the
 * selection from stable ids, then compare the entire table under the same locks
 * as a load. An omitted association is not a request to delete it. No matching
 * by role, name, deployment pair or row order, even for a single occurrence.
 */
export async function extendedFilePlan(mg: EntityManager, actor: InterfaceUsageReader, read: MasterDataFileRead, editable: boolean) {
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
  const configurations = keys('configuration'), definitions = keys('definition');
  const reach = await readSharingReach(mg, tenantId, definitions, configurations);
  const scope = [...new Set([...ids, ...reach.interface_ids])].sort();
  await lockInterfaceWriteScope(mg, tenantId, scope, { deploymentIds: reach.deployment_ids });
  const locked = await lockInterfaceInstances(mg, tenantId, scope, {
    occurrences: true, sharing: { sharedLegIds: definitions, sharedConfigIds: configurations },
  });
  const network = await treatmentAccess(mg, actor, true);
  if (!network && read.rows.some(r => r.cells.row_type === 'link')) {
    throw new BadRequestException({ code: 'INTERFACE_FILE_LINK_RIGHT_REQUIRED', message: 'Network links need Infrastructure read access.' });
  }
  const table = await readInterfaceTable(mg, actor, { ids, kept, definitions, configurations, version: '2', network });
  if (table.rows.length !== read.rows.length) throw invalid();
  const expected = new Map<string, Cells>();
  const usages = new Map<string, Cells>();
  const parents = new Map<string, string>();
  for (const row of table.rows) {
    const c: Cells = Object.fromEntries(EXTENDED_HEADERS.map((key, index) => [key, row[index]?.trim() ?? '']));
    expected.set(rowKey(c), c);
    if (c.row_type === 'usage') usages.set(c.ref, c);
    if (c.row_type === 'interface') parents.set(c.ref, c.interface_key);
  }
  const results: InterfaceFileRowResult[] = read.rows.map(({ line, cells }) => {
    const key = rowKey(cells);
    const held = expected.get(key);
    if (!held) throw invalid();
    expected.delete(key);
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
        if (held.row_type !== 'usage' || (held.configuration ? !localFields.has(column) : !privateFields.has(column))) throw invalid();
        const next = readImportCell(value);
        if (next.kind === 'blank') continue;
        if (next.kind === 'clear' && ['status', 'produced_format'].includes(column)) throw invalid();
        values[column] = next.kind === 'clear' ? null : next.text;
      }
    }
    const fields = Object.keys(values);
    if (fields.length && !editable) throw new ConflictException({
      code: 'INTERFACE_FILE_READ_ONLY', message: 'Changes to this extended file are not enabled.',
    });
    const usage = source ? usages.get(held.usage) : held;
    if (source && !usage) throw invalid();
    return {
      row: line, type: fields.length ? 'usage' : null, outcome: fields.length ? 'update' : 'unchanged',
      handle: usage?.ref ?? null, name: null, ref: usage?.interface || null, fields, values, matched: false,
      of: { interface: parents.get(usage?.interface ?? '') ?? null, instance: held.instance, source: source ? held.usage : null },
    };
  });
  if (expected.size) throw invalid();
  return { scope, locked, table, results };
}
