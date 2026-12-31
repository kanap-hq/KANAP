import * as assert from 'node:assert/strict';
import { AdminCoaTemplatesService } from '../admin-coa-templates.service';

// The template export goes through the shared CSV writer: a text cell a spreadsheet would compute is
// written as text, and the file imported again gives the same accounts. No database.

const HEADER = 'account_number;account_name;native_name;description;consolidation_account_number;consolidation_account_name;consolidation_account_description;status';

function serviceWith(csvPayload: string | null) {
  const template: any = { id: 't1', template_code: 'TEST', version: '1.0', csv_payload: csvPayload };
  const repo: any = { manager: {}, findOne: async () => template, save: async (entity: any) => Object.assign(template, entity) };
  return { svc: new AdminCoaTemplatesService(repo, { log: async () => undefined } as any), template };
}

const accountsOf = async (svc: AdminCoaTemplatesService) => (await svc.listAccounts('t1', {}, { exportAll: true })).items;

async function roundTrip(payload: string) {
  const { svc } = serviceWith(payload);
  const { content } = await svc.exportCsv('t1');
  const again = serviceWith(null);
  const result = await again.svc.importCsv('t1', { buffer: Buffer.from(content, 'utf8') } as Express.Multer.File, false);
  assert.deepEqual([result.ok, result.errors], [true, []]);
  assert.deepEqual(await accountsOf(again.svc), await accountsOf(svc));
  assert.equal((await again.svc.exportCsv('t1')).content, content, 'a second export writes the same file');
  return { content, accounts: await accountsOf(again.svc) };
}

async function run() {
  const { content, accounts } = await roundTrip([
    `\uFEFF${HEADER};nature`,
    '1000;=1+1;@native;"Two; parts ""quoted""\nand a second line";1000;+Group;-Text;enabled;capex',
    // Uploaded from an export: the guard is already there, and stays single.
    "2000;'=1+1;;-12.5;;;;disabled;",
  ].join('\n'));
  const lines = content.split('\n');
  assert.equal(lines[0], `\uFEFF${HEADER};nature`);
  assert.match(lines[1], /^1000;'=1\+1;'@native;"Two; parts ""quoted""$/);
  assert.match(lines[2], /^and a second line";1000;'\+Group;'-Text;enabled;capex$/);
  assert.equal(lines[3], "2000;'=1+1;;-12.5;;;;disabled;");
  assert.deepEqual(accounts.map((row) => row.account_name), ['=1+1', '=1+1']);

  // A payload without the nature column, and one stored with commas.
  assert.equal((await roundTrip(`${HEADER}\n1000;Tangible;;;;;;enabled`)).accounts.length, 1);
  assert.match((await roundTrip(`${HEADER.replace(/;/g, ',')}\n1000,"A, b",,,,,,enabled`)).content, /\n1000;A, b;;;;;;enabled\n$/);
  // No payload: the header alone.
  assert.equal((await serviceWith(null).svc.exportCsv('t1')).content, `\uFEFF${HEADER};nature\n`);
}

run().then(() => console.log('admin-coa-templates-export: ok'), (error) => {
  console.error(error);
  process.exit(1);
});
