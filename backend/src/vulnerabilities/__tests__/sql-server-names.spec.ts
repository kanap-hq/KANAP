import * as assert from 'node:assert/strict';
import { withSqlServerUpdates } from '../sql-server-names';

// The names Microsoft gives the cumulative updates of a declared release of SQL Server.

const name = (product: string, version = '2022', vendor = 'Microsoft') => ({ vendor, product, version });

async function main() {
  let asked = 0;
  const published = [
    'microsoft sql server 2019 for x64 based systems cu 32', 'microsoft sql server 2022 for cu 8', 'microsoft sql server 2022 for x64 based systems cu 28',
    'microsoft sql server 2022 gdr', 'microsoft sql server 2022 service pack 1', 'microsoft sql server 2016 service pack 3 gdr',
  ];
  const mg: any = { query: async () => { asked += 1; return published.map((product_key) => ({ product_key })); } };
  const declared = [name('Microsoft SQL Server 2022 (GDR)'), name('SQL Server Management Studio', '')];
  const found = await withSqlServerUpdates(mg, declared);
  assert.deepEqual(found.slice(0, 2), declared, 'those it declares stay');
  assert.deepEqual(found.slice(2).map((one) => [one.product, one.version]), [
    ['microsoft sql server 2022 for cu 8', '2022'], ['microsoft sql server 2022 for x64 based systems cu 28', '2022'],
  ], 'of its releases alone, each once, without the service packs');
  assert.equal(asked, 1);

  // Nothing is read for another software, nor for another publisher.
  for (const other of [[name('Windows Server 2022')], [name('Microsoft SQL Server 2022 (GDR)', '2022', 'Contoso')], []]) assert.deepEqual(await withSqlServerUpdates(mg, other), other);
  assert.equal(asked, 1);
  console.log('sql-server-names.spec: OK');
}
void main().catch((error) => { console.error(error); process.exit(1); });
