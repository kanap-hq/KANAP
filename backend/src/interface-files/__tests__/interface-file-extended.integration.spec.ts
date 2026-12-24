// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { readMasterDataFile } from '../../common/csv-sheet/master-data';
import { writeXlsx } from '../../common/xlsx/write';
import { writeCsv } from '../../common/csv-sheet/write';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { copyModel } from '../../interfaces/__tests__/interface-copy.fixtures';
import { giveJob } from '../../interfaces/__tests__/interface-jobs.fixtures';
import { seedRoute, services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { InterfacesService } from '../../interfaces/services/interfaces.service';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceFileExportService } from '../interface-file-export';
import { InterfaceFileLoadService } from '../interface-file-load';
import { EXTENDED_HEADERS } from '../interface-file-version';

async function roundTrip(runner: QueryRunner) {
  const { tenantId, server, people, extra, qa, direct, id } = await copyModel(runner);
  const mg = runner.manager;
  const permissions = { applications: 'member', infrastructure: 'reader' } as const;
  const user = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Example' }, permissions);
  const actor = { tenantId, permissions, userId: user.id, isAdmin: false };
  const { settings, bindings, list, crud, management } = services(mg);
  const interfaces = new InterfacesService(list, crud, management, {} as any);
  const exporter = new InterfaceFileExportService(interfaces);
  const isolated = new InterfaceFileLoadService(interfaces,
    new InterfaceInstanceCommandsService(settings), bindings, settings);
  const read = (content: Buffer | string, fingerprint?: string, loader = isolated, version = 'auto') =>
    loader.importFile(mg, actor, { buffer: Buffer.from(content) } as Express.Multer.File, 'en',
      { dryRun: !fingerprint, fingerprint, version });
  const state = async () => (await mg.query(`SELECT
      (SELECT jsonb_agg(b ORDER BY b.id) FROM interface_bindings b WHERE tenant_id=$1) usages,
      (SELECT jsonb_agg(s) FROM interface_binding_sources s WHERE tenant_id=$1) choices,
      (SELECT count(*) FROM audit_log WHERE tenant_id=$1) events`, [tenantId]))[0];
  const initial = await state();
  await assert.rejects(exporter.exportInterfaceFile(mg, actor, {}, 'en', 'csv'), { status: 409 });
  await assert.rejects(read('row_type,ref,name\ninterface,INT-49,Replaced\n', undefined, isolated), { status: 409 });
  const headers = EXTENDED_HEADERS;
  const data = async (format: 'csv' | 'xlsx', filters = {}) => {
    const { content, rows } = await exporter.exportInterfaceFile(mg, actor, { file_version: 'auto', ...filters }, 'en', format);
    const parsed = await readMasterDataFile({ file: Buffer.from(content), fields: headers, keys: [['row_type']], language: 'en' });
    assert.equal(parsed.rows.length, rows);
    const preview = await read(content);
    assert.deepEqual([preview.ok, preview.unchanged, preview.updated], [true, rows, 0]);
    assert.equal((await read(content, preview.fingerprint!)).unchanged, rows);
    return parsed.rows.map(row => row.cells);
  };
  const csv = await data('csv');
  assert.deepEqual(await data('xlsx'), csv);
  const type = (kind: string) => csv.filter(c => c.row_type === kind);
  assert.equal(type('usage').length, 5);
  assert.equal(type('leg').length, 4);
  assert.equal(type('step').length, 1);
  assert.equal(type('contribution').length, 1);
  assert.equal(type('exclusion')[0].leg, direct);
  assert.equal(type('exclusion')[0].instance, qa);
  assert.equal(type('source')[0].upstream_usage, extra);
  const first = type('usage').find(c => c.ref === people)!;
  const jobOf = (usage: typeof first) => type('job').find(c => c.ref === usage.jobs)!;
  assert.deepEqual([first.status, jobOf(first).name, jobOf(first).source_addresses, jobOf(first).target_addresses], ['active', 'Read', '/people', '/in']);
  assert.equal(jobOf(first).runs_on, first.target_deployment);
  const [{ asset_reference: serverRef }] = await mg.query('SELECT asset_reference FROM assets WHERE tenant_id=$1 AND id=$2', [tenantId, server]);
  assert.ok(type('job').some(c => c.runs_on === serverRef));
  assert.ok(type('link').some(c => c.usage === people));
  assert.ok(type('link').some(c => c.usage === type('usage').find(u => u.leg === direct)?.ref));
  assert.ok(!(await data('csv', { environment: 'prod' })).some(c => c.row_type === 'exclusion'));
  const encode = (rows: typeof csv) => writeCsv({ headers, language: 'en', rows: rows.map(c => headers.map(k => c[k])) });
  const change = (type: string, patch: Record<string, string>) => encode(csv.map(c => c.row_type === type ? { ...c, ...patch } : c));
  for (const bad of [change('source', { upstream_usage: randomUUID() }), change('source', { upstream_usage: '' }),
    change('step', { position: '7' }), change('leg', { file_version: '3' }), change('exclusion', { leg: randomUUID() }),
    encode(csv.slice(1)), encode([csv[0], ...csv.slice(0, -1)]), encode(csv).replace(',flow_label,', ',unknown,')]) {
    await assert.rejects(read(bad, 'invalid'), { status: 400 });
  }
  const workbook = writeXlsx({ language: 'en', sheets: [
    { name: 'Interfaces', headers, rows: csv.map(c => headers.map(k => c[k])) }, { name: 'Missing rows', headers, rows: [] },
  ] });
  await assert.rejects(read(workbook, 'invalid'), { status: 400 });
  await assert.rejects(read(encode(csv), undefined, isolated, '1'), { status: 409 });
  assert.equal((await read(encode([...csv].reverse()), undefined, isolated)).unchanged, csv.length);
  // The server a job runs on: read by its cell, changed on the screen, hidden from who cannot read the infrastructure.
  await assert.rejects(read(encode(csv.map(c => c.runs_on === serverRef ? { ...c, runs_on: 'AST-99999' } : c))), { status: 400 });
  const blind = { ...actor, permissions: { applications: 'member' as const } };
  const masked = await exporter.exportInterfaceFile(mg, blind, { file_version: 'auto' }, 'en', 'csv');
  assert.ok(!masked.content.toString().includes(serverRef));
  const kept = csv.filter(c => c.row_type !== 'link');
  const noLinks = encode(kept.map(c => c.row_count ? { ...c, row_count: String(kept.length) } : c));
  await assert.rejects(isolated.importFile(mg, blind, { buffer: Buffer.from(noLinks) } as Express.Multer.File, 'en', { dryRun: true, version: 'auto' }),
    (error: any) => error.getResponse().code === 'INTERFACE_FILE_LINK_RIGHT_REQUIRED');
  // A flow leaves a job that holds settings: the report says so, and the load follows once it is confirmed. So does one that takes another's.
  for (const jobs of ['-', type('usage').find(c => c.ref === extra)!.jobs]) {
    const left = encode(csv.map(c => c.ref === people ? { ...c, jobs } : c)).toString().replaceAll("'-", '-');
    const asked = await read(left);
    assert.deepEqual([asked.errors, asked.gaps?.map(gap => [gap.code, gap.jobs])], [[], [['INTERFACE_FILE_JOBS_LOST', ['Read']]]]);
    await mg.query('SAVEPOINT leaving');
    assert.equal((await read(left, asked.fingerprint!)).updated, 1);
    await mg.query('ROLLBACK TO SAVEPOINT leaving');
  }
  // A stale calculated cell is not an instruction to rewrite any usage.
  assert.equal((await read(change('instance', { lifecycle: 'retired' }))).unchanged, csv.length);
  const sourceOnly = await read(change('source', { upstream_usage: people }));
  assert.deepEqual([sourceOnly.updated, sourceOnly.errors], [1, []]);
  const changed = encode(csv.map(c => c.ref === people ? { ...c, status: 'retired' }
    : c.row_type === 'source' ? { ...c, upstream_usage: people } : c));
  const preview = await read(changed);
  assert.deepEqual([preview.updated, preview.errors], [2, []]);
  await assert.rejects(read(changed, 'stale'), { status: 409 });
  await assert.rejects(isolated.importFile(mg, actor, { buffer: Buffer.from(changed) } as Express.Multer.File, 'en',
    { version: '2', dryRun: false }), { status: 409 });
  await mg.query('SAVEPOINT grants');
  await mg.query(`DELETE FROM role_permissions p USING users u WHERE p.tenant_id=$1 AND u.tenant_id=$1
    AND u.id=$2 AND u.role_id=p.role_id AND p.resource='applications'`, [tenantId, actor.userId]);
  await assert.rejects(read(changed, preview.fingerprint!), { status: 403 });
  await mg.query('ROLLBACK TO SAVEPOINT grants');
  assert.deepEqual(await state(), initial);
  assert.equal((await read(changed, preview.fingerprint!)).updated, 2);
  const after = await state();
  assert.equal(after.usages.find((u: any) => u.id === people).status, 'retired');
  assert.equal(after.choices[0].upstream_binding_id, people);
  assert.ok(Number(after.events) > Number(initial.events));
  assert.equal((await read(changed)).updated, 0);
  assert.equal((await mg.query('SELECT count(*) FROM interface_legs WHERE tenant_id=$1 AND interface_id=$2', [tenantId, id]))[0].count, '4');

  // Two parallel instances currently differ by their private job. Applying
  // both rows as one batch must still reject a collision in the final state.
  await mg.query(`WITH peers AS (
    INSERT INTO interface_instances(tenant_id,interface_id,environment,name,lifecycle)
      VALUES ($1,$2,'prod','Morning','proposed'), ($1,$2,'prod','Evening','proposed')
      RETURNING id, name
    )
    INSERT INTO interface_bindings(tenant_id,interface_id,interface_instance_id,environment,interface_leg_id,
      source_instance_id,target_instance_id,status)
    SELECT $1,$2,p.id,'prod',$3,b.source_instance_id,b.target_instance_id,'proposed'
      FROM peers p CROSS JOIN interface_bindings b
      WHERE b.tenant_id=$1 AND b.interface_id=$2 AND b.interface_leg_id=$3`, [tenantId, id, direct]);
  for (const name of ['Morning', 'Evening']) {
    const [{ id: cell }] = await mg.query(`SELECT b.id FROM interface_bindings b JOIN interface_instances p ON p.tenant_id=b.tenant_id AND p.id=b.interface_instance_id
      WHERE b.tenant_id=$1 AND p.name=$2`, [tenantId, name]);
    await giveJob(mg, tenantId, cell, { name });
  }
  const peers = await data('csv');
  const same = encode(peers.map(c => c.row_type === 'job' && ['Morning', 'Evening'].includes(c.name) ? { ...c, name: 'Daily' } : c));
  const distinct = await state();
  const refused = await read(same);
  assert.deepEqual(refused.errors.map(e => e.code), ['INTERFACE_INSTANCE_DUPLICATE_PATH']);
  await assert.rejects(read(same, refused.fingerprint!), { status: 400 });
  assert.deepEqual(await state(), distinct);

  // An output that names two usages out of three has one row for each. Changing one keeps the other.
  const [{ id: third }] = await mg.query(`INSERT INTO interface_bindings(tenant_id,interface_id,interface_instance_id,environment,interface_leg_id,
      source_instance_id,target_instance_id,status)
    SELECT tenant_id,interface_id,interface_instance_id,environment,interface_leg_id,source_instance_id,target_instance_id,'active'
      FROM interface_bindings WHERE tenant_id=$1 AND id=$2 RETURNING id`, [tenantId, extra]);
  await giveJob(mg, tenantId, third, { name: 'Third' });
  await mg.query(`INSERT INTO interface_binding_sources(tenant_id,interface_id,interface_instance_id,output_leg_id,output_binding_id,upstream_leg_id,upstream_binding_id)
    SELECT tenant_id,interface_id,interface_instance_id,output_leg_id,output_binding_id,upstream_leg_id,$2
      FROM interface_binding_sources WHERE tenant_id=$1`, [tenantId, third]);
  const named = async () => (await state()).choices.map((c: any) => c.upstream_binding_id).sort();
  const two = await data('csv');
  assert.deepEqual(two.filter(c => c.row_type === 'source').map(c => c.upstream_usage).sort(), [people, third].sort());
  const swapped = encode(two.map(c => c.row_type === 'source' && c.upstream_usage === people ? { ...c, upstream_usage: extra } : c));
  const swap = await read(swapped);
  assert.deepEqual([swap.updated, swap.errors], [1, []]);
  assert.deepEqual(await named(), [people, third].sort());
  assert.equal((await read(swapped, swap.fingerprint!)).updated, 1);
  assert.deepEqual(await named(), [extra, third].sort());

  // A filtered original-format file can name a different interface with the
  // same title as a complex route. Only the exact reference is its parent.
  const simple = await seedRoute(runner, tenantId);
  await mg.query("UPDATE interfaces SET name='People' WHERE tenant_id=$1 AND id=$2", [tenantId, simple.id]);
  const [record] = await mg.query('SELECT interface_reference FROM interfaces WHERE tenant_id=$1 AND id=$2', [tenantId, simple.id]);
  const plain = await exporter.exportInterfaceFile(mg, actor, { q: record.interface_reference, file_version: 'auto' }, 'en', 'csv');
  assert.ok(!plain.content.toString().includes('file_version'));
  assert.equal(plain.rows, 3);
  assert.equal((await read(plain.content, undefined, isolated, '1')).unchanged, 3);
}
void runSpecs('Extended interface file', [['CSV and Excel preserve the selected graph', () => inRolledBackTransaction(roundTrip)]]);
