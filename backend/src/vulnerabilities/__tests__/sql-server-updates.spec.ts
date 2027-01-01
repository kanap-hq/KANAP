import * as assert from 'node:assert/strict';
import type { ParsedAffectedVersion } from '../cve-record';
import { arbitrate, nvdReading, type SourceReading } from '../vulnerability-arbitration';
import { isSqlServer, sqlServerUpdates } from '../sql-server-updates';
import { cumulativeReading, type MicrosoftStatement } from '../windows-cumulative-updates';

/** The two tracks of updates of a release of SQL Server, and a vulnerability of a year before with no bound. */
const CVE = 'CVE-2021-1636';
const says = (cve_id: string, month: string, product_key: string, version: string, lessThan: string | null = null): MicrosoftStatement => ({
  cve_id, month, product_key,
  versions: [{ version, status: 'affected', lessThan, lessThanOrEqual: null, versionType: 'custom', changes: [] } as ParsedAffectedVersion],
});
/** July 2024: five vulnerabilities bounded on each track of 2017. */
const JULY = Array.from({ length: 5 }, (_, i) => [
  says(`CVE-2024-${i}`, '2024-07', 'microsoft sql server 2017 cu 31', '14.0.0', '14.0.3471.2'),
  says(`CVE-2024-${i}`, '2024-07', 'microsoft sql server 2017 gdr', '14.0.0', '14.0.2056.2'),
]).flat();
const UNBOUNDED = [says(CVE, '2021-01', 'microsoft sql server 2017 gdr', '14.0.0', 'publication'), says(CVE, '2021-01', 'microsoft sql server 2017 cu 22', '14.0.0', 'publication')];
const NAMED = { cve_id: CVE, product: 'a:microsoft:sql_server', criteria: '', version_exact: '2017', version_start: null, start_including: null, version_end: null, end_including: null };
const judge = (build: string | null, rows: MicrosoftStatement[], named: Array<{ cve_id: string; month: string; product: string; version: string }> = [], label = '2017') => {
  const version = { label, cpe_version: build };
  const readings = [nvdReading(version, [NAMED as any]), cumulativeReading(version, sqlServerUpdates([...JULY, ...rows], named).get(CVE))];
  return arbitrate(readings.filter((reading): reading is SourceReading => reading != null)).basis;
};

// Each track has its own numbers: a build is compared with the fixes of its track.
assert.equal(judge('14.0.3580.5', UNBOUNDED), null, 'a later cumulative update');
assert.equal(judge('14.0.2160.6', UNBOUNDED), null, 'a later security update');
assert.notEqual(judge('14.0.3456.2', UNBOUNDED), null, 'a cumulative update before the fixes known: above every security update, and older');
assert.notEqual(judge('14.0.2052.1', UNBOUNDED), null, 'a security update before them');
assert.notEqual(judge(null, UNBOUNDED), null, 'no exact number');
// The margin: a vulnerability of the same year is not set aside by this month.
assert.equal(sqlServerUpdates([...JULY, says(CVE, '2023-10', 'microsoft sql server 2017 gdr', '14.0.0', 'publication')]).get(CVE), undefined);
// A bound of Microsoft on the release speaks alone.
assert.equal(sqlServerUpdates([...JULY, ...UNBOUNDED, says(CVE, '2021-01', 'microsoft sql server 2017 gdr', '14.0.0', '14.0.2037.2')]).get(CVE), undefined);
// Named by the NVD alone (the drivers that come with SQL Server, CVE-2023-29349), and not when Microsoft speaks of the release.
const byNvd = [{ cve_id: CVE, month: '2021-01', product: 'a:microsoft:sql_server', version: '2017' }];
assert.equal(judge('14.0.3580.5', [], byNvd), null);
assert.notEqual(judge('14.0.3580.5', [says(CVE, '2021-01', 'microsoft sql server 2017 gdr', '14.0.0', '14.0.9999.1')], byNvd), null);
// Bounded on the cumulative updates alone (CVE-2023-38169): the security updates follow the same rule, and the bound keeps its say on the others.
const CUMULATIVE_ALONE = [says(CVE, '2021-01', 'microsoft sql server 2017 cu 22', '14.0.0', '14.0.3370.1')];
assert.deepEqual([judge('14.0.2160.6', CUMULATIVE_ALONE, byNvd), sqlServerUpdates([...JULY, ...CUMULATIVE_ALONE], byNvd).get(CVE)], [null, [{ release: '2017', build: '14.0.2056.2' }]]);
// 2014 numbers both tracks alike, and another release says nothing of this one.
assert.equal(sqlServerUpdates([...JULY, says(CVE, '2021-01', 'microsoft sql server 2014 service pack 3 gdr', '12.0.0', 'publication')]).get(CVE), undefined);
assert.equal(isSqlServer({ products: ['a:microsoft:sql_server_2017'], names: [] }), true);
assert.equal(isSqlServer({ products: ['a:microsoft:sql_server_management_studio'], names: [{ vendor: 'Microsoft', product: 'SQL Server Management Studio' }] }), false);
console.log('sql server updates: ok');
