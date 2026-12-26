// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { services, technology } from './technologies.fixtures';

// The technology list's "Without identifier" filter (lot V1 of 26.12.5), on the Vulnerabilities
// column: neither a CPE product nor a CVE.org name. The page, the previous and next band (`listIds`)
// and the filter in the address share it.

async function testFilter() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'vident');
    const { technologies } = services();
    const opts = { manager: runner.manager, tenantId };
    let number = 0;
    const make = async (name: string, cpe: string[], names: unknown[]) => {
      const id = await technology(runner, tenantId, ++number, name);
      await runner.query(`UPDATE technologies SET cpe_products = $3::text[], cve_names = $4::jsonb WHERE tenant_id = $1 AND id = $2`, [tenantId, id, cpe, JSON.stringify(names)]);
    };
    await make('Bare', [], []);
    await make('With CPE', ['a:kanap:widget'], []);
    await make('With a CVE.org name', [], [{ vendor: 'Kanap', product: 'Widget' }]);

    const filtered = async (values: string[]) => {
      const filters = JSON.stringify({ vulnerabilities_to_review: { filterType: 'set', values } });
      const page = await technologies.list({ filters }, opts);
      const band = await technologies.listIds({ filters }, opts);
      assert.equal(band.total, page.total, 'the previous and next band follows the list');
      return page.items.map((item) => item.name).sort();
    };
    assert.deepEqual(await filtered(['none']), ['Bare']);
    assert.deepEqual(await filtered(['some']), ['With CPE', 'With a CVE.org name']);
    assert.deepEqual(await filtered(['none', 'some']), ['Bare', 'With CPE', 'With a CVE.org name']);
    assert.deepEqual(await filtered(['other']), []);
    assert.equal((await technologies.list({}, opts)).total, 3, 'no filter');
  });
}

runSpecs('technology-identifier-filter.integration.spec', [['without identifier', testFilter]])
  .catch((error) => { console.error(error); process.exit(1); });
