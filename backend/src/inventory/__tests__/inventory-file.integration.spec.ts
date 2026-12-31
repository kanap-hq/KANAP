// @database-spec
import * as assert from 'node:assert/strict';
import { writeXlsx } from '../../common/xlsx/write';
import type { CsvLanguage } from '../../common/csv-sheet';
import { INVENTORY_FILE_COLUMNS, InventoryFileService } from '../inventory-file.service';
import { asset, createHarness, names, rolledBack, rowsOf, serverNamed, type World } from './inventory.fixtures';

// An inventory in a file (lot V6a of 26.12.5): the template in four languages, checked then loaded, CSV or Excel.

const LANGUAGES: CsvLanguage[] = ['en', 'fr', 'de', 'es'];
const COLUMNS = Object.keys(INVENTORY_FILE_COLUMNS) as Array<keyof typeof INVENTORY_FILE_COLUMNS>;
const uploaded = (buffer: Buffer, originalname = 'inventory.csv') => ({ buffer, originalname }) as Express.Multer.File;
const csv = (language: CsvLanguage, rows: Array<Partial<Record<keyof typeof INVENTORY_FILE_COLUMNS, string>>>) => uploaded(Buffer.from([
  COLUMNS.map((column) => INVENTORY_FILE_COLUMNS[column][language]), ...rows.map((row) => COLUMNS.map((column) => row[column] ?? '')),
].map((cells) => cells.map((cell) => `"${cell}"`).join(language === 'en' ? ',' : ';')).join('\r\n'), 'utf8'));
const load = (world: World, file: Express.Multer.File, more: { dryRun?: string; complete?: string; language?: string } = {}) =>
  world.h.controller.import(file, more.dryRun, more.complete, more.language ?? 'en', world.ctx);

const ROWS: Array<Partial<Record<keyof typeof INVENTORY_FILE_COLUMNS, string>>> = [
  { server: 'Auray-1', serial: 'SN-7001', operating_system: 'Ubuntu 24.04.4 LTS', os_version: '24.04.4', publisher: 'Ubuntu', software: 'apache2', version: '2.4.58-1ubuntu8.21' },
  { server: 'auray-1', publisher: 'Ubuntu', software: 'adduser', version: '3.137ubuntu1' },
  { server: 'auray-2', server_type: 'QEMU', publisher: 'Contoso', software: 'Billing; "Pro"'.replace(/"/g, '""'), version: '4.2' },
  { server: 'auray-2', publisher: 'Microsoft Corporation', software: 'Narrator', component: 'system' },
];

async function testLanguages(world: World) {
  for (const language of LANGUAGES) {
    const titles = COLUMNS.map((column) => INVENTORY_FILE_COLUMNS[column][language]);
    assert.equal(new Set(titles.map((title) => title.toLowerCase())).size, titles.length, `${language}: every title is its own`);
    const checked = await load(world, csv(language, ROWS), { language });
    assert.deepEqual([checked.ok, checked.dryRun, checked.total, checked.reading.servers, checked.reading.software, checked.errors], [true, true, 4, 2, 4, []], language);
  }
  assert.equal((await world.h.controller.summary(world.ctx)).sources.length, 0, 'a check leaves nothing');
}

async function testLoad(world: World) {
  await asset(world, 'renamed', { serial: 'sn-7001' });
  const before = await rowsOf(world);
  await load(world, csv('fr', ROWS), { language: 'fr' });
  assert.deepEqual(await rowsOf(world), before, 'a check leaves nothing');
  const loaded = await load(world, csv('fr', ROWS), { dryRun: 'false', language: 'fr' });
  assert.deepEqual([loaded.ok, loaded.dryRun, loaded.inserted, loaded.updated, loaded.unchanged], [true, false, 4, 0, 0]);
  assert.equal((await serverNamed(world, 'Auray-1')).reason, 'serial');
  assert.deepEqual([await names(world, 'ready'), await names(world, 'to_decide')], [['apache2'], ['Billing; "Pro"']]);
  // The same in an Excel file: the same inventory, and nothing to write.
  const settled = await rowsOf(world);
  const workbook = writeXlsx({ language: 'en', sheets: [{ name: 'Inventory', headers: COLUMNS.map((column) => INVENTORY_FILE_COLUMNS[column].en), rows: ROWS.map((row) => COLUMNS.map((column) => row[column]?.replace(/""/g, '"') ?? null)), header: 'styled' }] });
  const again = await load(world, uploaded(workbook, 'inventory.xlsx'), { dryRun: 'false', complete: 'true' });
  assert.deepEqual([again.ok, again.inserted, again.updated, again.unchanged, again.errors], [true, 0, 0, 4, []]);
  assert.deepEqual(await rowsOf(world), settled);
  // A complete file without a server: nobody applied it, it leaves the list.
  await load(world, csv('en', ROWS.slice(0, 2)), { dryRun: 'false', complete: 'true' });
  assert.equal((await world.h.controller.summary(world.ctx)).sources[0].servers, 1);
  // A partial file adds to what is there: the source holds both, the last reading only what this file says.
  await load(world, csv('en', [{ server: 'only-here', software: 'Tool' }]), { dryRun: 'false' });
  const [source] = (await world.h.controller.summary(world.ctx)).sources;
  assert.deepEqual([source.servers, source.last_read], [2, { servers: 1, software: 1 }]);
}

async function testRefusals(world: World) {
  const bad = await load(world, csv('en', [{ software: 'x' }, { server: 'a', software: 'y', component: 'driver' }]), { dryRun: 'false' });
  assert.deepEqual([bad.ok, bad.errors.map(({ row, column, code }) => [row, column, code])], [false, [[2, 'server', 'CSV_SERVER_REQUIRED'], [3, 'component', 'CSV_COMPONENT_UNKNOWN']]]);
  assert.equal((await world.h.controller.summary(world.ctx)).sources.length, 0, 'a file with an error loads nothing');
  const minimal = await load(world, uploaded(Buffer.from('server,software\nsolo,Tool')));
  assert.equal(minimal.ok, true, 'the server and the software are enough');
  // The cells of a server stand on any of its rows.
  const spread = await load(world, uploaded(Buffer.from('server,fqdn,software\nbrest-1,,Tool\nBrest-1,brest-1.example.test,Tool two\nbrest-1,,Tool three')));
  assert.deepEqual([spread.reading.servers, spread.reading.installations], [1, 3]);
  // The first cell filled counts, whichever row says the identifier; a name of two identifiers is two servers.
  const said = await load(world, uploaded(Buffer.from('server,server id,serial,software\nredon,,SN-1,Tool\nREDON,77,SN-2,Tool\nredon,78,,Tool\nredon,,,Tool two')), { dryRun: 'false' });
  assert.deepEqual([said.total, said.reading.servers, said.reading.installations], [4, 2, 3]);
  const redon = (await Promise.all(['ready', 'to_decide'].map((state) => world.h.controller.servers({ state, q: 'redon', limit: 50 }, world.ctx)))).flatMap(({ items }) => items).map((row) => [row.external_id, row.name, row.serial, row.reason]).sort();
  assert.deepEqual(redon, [['77', 'redon', 'SN-1', 'unknown_server'], ['78', 'redon', null, 'same_name']]);
  // More rows than the other lists take; formulas and markup stay text.
  const many = Array.from({ length: 20_500 }, (_, index) => `srv-${index % 50},=HYPERLINK("x") ${index} <b>`);
  const large = await load(world, uploaded(Buffer.from(['server,software', ...many.map((row) => row.replace(/"/g, ''))].join('\n'))), { dryRun: 'false' });
  assert.deepEqual([large.ok, large.reading.installations], [true, 20_500], JSON.stringify(large.errors.slice(0, 2)));
  const page = await world.h.controller.software({ state: 'to_decide', q: ' 20499 ' }, world.ctx);
  assert.deepEqual([page.total, page.items[0].name], [1, '=HYPERLINK(x) 20499 <b>']);
}

/** What another tool exports: its columns too many are named and left out, its titles are read in any language, however they are written. */
async function testTitles(world: World) {
  const colour = await load(world, uploaded(Buffer.from('server,software,colour,,Software\na,b,c,d,e')));
  assert.deepEqual([colour.ok, colour.total, colour.reading.software, colour.ignoredColumns, colour.errors], [true, 1, 1, ['colour', '#4', 'Software'], []]);
  for (const language of LANGUAGES) {
    for (const written of [(title: string) => title.toUpperCase(), (title: string) => title.normalize('NFD').replace(/\p{M}/gu, ''), (title: string) => `  ${title.replace(/ /g, '   ')} `, (title: string) => title.replace(/ /g, '')]) {
      const text = [COLUMNS.map((column) => written(INVENTORY_FILE_COLUMNS[column][language])), COLUMNS.map((column) => (column === 'component' ? '' : 'x1'))].map((cells) => cells.join(';')).join('\n');
      // The screen may be in another language than the file.
      const found = await load(world, uploaded(Buffer.from(text)), { language: 'en' });
      assert.deepEqual([found.ok, found.ignoredColumns, found.errors], [true, [], []], `${language}: ${text}`);
    }
  }
  const nameless = await load(world, uploaded(Buffer.from('logiciel;couleur\nb;c')), { language: 'fr' });
  assert.deepEqual([nameless.ok, nameless.errors.map(({ code, params }) => [code, params])], [false, [['CSV_HEADER_MISSING_COLUMNS', { missing: 'Serveur', extra: '' }]]], 'only a column it cannot do without refuses it');
}

async function main() {
  const h = await createHarness();
  const failures: string[] = [];
  const template = new InventoryFileService(undefined as never).template('fr', 'csv');
  if (!String(template.content).includes('Identifiant du serveur')) failures.push('template');
  for (const test of [testLanguages, testLoad, testRefusals, testTitles]) {
    try { await rolledBack(h, test); } catch (error) { failures.push(`${test.name}: ${(error as Error).stack?.split('\n').slice(0, 14).join('\n')}`); }
  }
  await h.close();
  if (failures.length > 0) { console.error(`${failures.length} failing\n${failures.join('\n\n')}`); process.exit(1); }
  console.log('software inventory file: ok');
  process.exit(0);
}

void main();
