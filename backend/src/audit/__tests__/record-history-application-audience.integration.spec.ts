import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { AuditLog } from '../audit.entity';
import { AuditService } from '../audit.service';
import { RecordHistoryService, type RecordHistoryPage } from '../record-history.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { Application } from '../../applications/application.entity';
import { ApplicationsOwnersService } from '../../applications/services/applications-owners.service';
import { seedPerson, type Level } from './record-history.fixtures';

// The History tab of an application shows the changes of its companies, its departments and the
// whole group as the writer of the audience records them (`ApplicationsOwnersService`): each
// company and department by its name for a person who reads them, the whole group as a change of
// its own; never an identifier.

const READS: Record<string, Level> = { applications: 'reader', companies: 'reader', departments: 'reader' };

async function page(runner: QueryRunner, tenantId: string, userId: string, appId: string): Promise<RecordHistoryPage> {
  return new RecordHistoryService().list({ tenantId, userId, isAdmin: false, permissions: READS, manager: runner.manager }, 'applications', appId);
}

async function testAudienceInWords() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'history-audience');
    const person = await seedPerson(runner, tenantId, { first: 'Audience', last: 'Reader' }, READS);
    const company = async (name: string) => (await runner.query(
      `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Vannes') RETURNING id::text AS id`, [tenantId, name],
    ))[0].id as string;
    const north = await company('North Holding');
    await company('South Holding');
    const [{ id: sales }] = await runner.query(`INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, 'Sales desk') RETURNING id::text AS id`, [tenantId, north]);
    const [{ id: appId }] = await runner.query(
      `INSERT INTO applications (tenant_id, name, sequential_id, status) VALUES ($1, 'Ledger', 'APP-1', 'enabled') RETURNING id::text AS id`, [tenantId],
    );
    const owners = new ApplicationsOwnersService(runner.manager.getRepository(Application), new AuditService(runner.manager.getRepository(AuditLog)));
    await owners.replaceCompaniesAndDepartments(appId, { company_ids: [north], department_ids: [sales] }, person.id, { manager: runner.manager });
    await owners.replaceCompaniesAndDepartments(appId, { all_companies: true, department_ids: [sales] }, person.id, { manager: runner.manager });

    const history = await page(runner, tenantId, person.id, appId);
    const changes = history.items.flatMap((item) => item.changes);
    const labels = (field: string, event: 'added' | 'removed') => changes
      .filter((change) => change.field === field && change.event === event)
      .map((change: any) => change.after?.label ?? change.before?.label)
      .sort();
    assert.deepEqual(labels('company', 'added'), ['North Holding', 'South Holding'], 'each company added, by its name');
    assert.deepEqual(labels('department', 'added'), ['Sales desk'], 'the department added, by its name');
    const whole = changes.find((change) => change.field === 'all_companies') as any;
    assert.ok(whole, `the whole group is a change of its own: ${JSON.stringify(changes.map((change) => change.field))}`);
    assert.deepEqual([whole.before, whole.after], [false, true]);
    const serialized = JSON.stringify(history);
    assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(serialized.replace(/"(id|user_id|record_id|actor_id)":"[^"]*"/g, '')), 'no identifier in the words');
    // Each one shown by its name and its business reference; its id only links it.
    const references = changes.filter((change) => change.field === 'company' || change.field === 'department').map((change: any) => change.after?.reference).sort();
    assert.deepEqual(references, ['COMP-1', 'COMP-2', 'DEPT-1']);
  });
}

runSpecs('record-history-application-audience.integration.spec', [
  ['companies, departments and the whole group in words', testAudienceInWords],
]).catch((error) => {
  console.error(error);
  process.exit(1);
});
