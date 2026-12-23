import 'dotenv/config';
import 'reflect-metadata';
import type { EntityManager } from 'typeorm';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { assert, assertSucceeded, progress, runRaceSpecs, settle, sql, withRace } from '../../spend/__tests__/race-harness';
import { CompaniesDeleteService } from '../../companies/companies-delete.service';
import { Company } from '../../companies/company.entity';
import { Application } from '../application.entity';
import { ApplicationsOwnersService } from '../services/applications-owners.service';

// An application comes to be used by the whole group (created so, or set by the writer of the
// audience) while a company is created: neither transaction sees the other's row, so both take the
// tenant's row first (migration 1856750000000). The second waits, and the application holds the new
// company whichever comes first. The same row orders an application that leaves the whole group for one
// company with the creation of another company (which does not join it) and with the deletion of that
// company (one of the two is refused: the application never ends without a company).

type Write = (manager: EntityManager) => Promise<unknown>;

async function bothOrders(label: string, seedApp: boolean, wholeGroup: (tenantId: string, appId: string | null) => Write, table: string) {
  for (const companyFirst of [false, true]) {
    await withRace(`${label}-${companyFirst ? 'company' : 'app'}`, async (race) => {
      const appId = await race.seedWith(async (runner) => {
        const [north] = await runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'North', 'FR', 'Brest') RETURNING id::text AS id`, [race.tenantId]);
        if (!seedApp) return null;
        const [app] = await runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Ledger') RETURNING id::text AS id`, [race.tenantId]);
        await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [race.tenantId, app.id, north.id]);
        return String(app.id);
      });
      const company: Write = (m) => m.query(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'South', 'FR', 'Brest')`, [race.tenantId]);
      const group = wholeGroup(race.tenantId, appId);
      const [firstWrite, secondWrite] = companyFirst ? [company, group] : [group, company];
      const first = await race.open('first');
      const second = await race.open('second');
      const gate = race.gate(first, { label: 'written, before its commit', when: 'after', match: sql.insertInto(companyFirst ? 'companies' : table) });
      const firstWork = race.start(first, firstWrite);
      assert.equal(await progress(firstWork, { party: first, gate }), 'gated');
      const secondWork = race.start(second, secondWrite);
      assert.equal(await progress(secondWork, { party: second }), 'blocked', 'the second one waits for the tenant\'s row');
      gate.release();
      assertSucceeded(await settle(firstWork), 'first');
      assertSucceeded(await settle(secondWork), 'second');
      const rows = await race.read(
        `SELECT c.name FROM applications a JOIN application_companies l ON l.application_id = a.id JOIN companies c ON c.id = l.company_id
          WHERE a.tenant_id = $1 AND a.all_companies ORDER BY c.name`, [race.tenantId]);
      assert.deepEqual(rows.map((row: any) => row.name), ['North', 'South'], 'the application holds every company');
    });
  }
}

const created = () => bothOrders('whole-create', false, (tenantId) => (m) => m.query(
  `INSERT INTO applications (tenant_id, name, all_companies) VALUES ($1, 'Ledger', true)`, [tenantId]), 'applications');

const set = () => bothOrders('whole-set', true, (_tenantId, appId) => (m) => new ApplicationsOwnersService(
  m.getRepository(Application), new AuditService(m.getRepository(AuditLog)),
).replaceCompaniesAndDepartments(appId!, { all_companies: true }, null, { manager: m }), 'audit_log');

const NORTH = `(SELECT id FROM companies WHERE tenant_id = $1 AND name = 'North')`;

/** The application of the whole group is moved to North alone while `other` runs; both orders. */
async function leavingTheGroup(label: string, otherTable: ReturnType<typeof sql.insertInto>, other: (tenantId: string, northId: string) => Write,
  check: (companyFirst: boolean, second: Awaited<ReturnType<typeof settle>>, names: string[], wholeGroup: boolean) => void) {
  for (const companyFirst of [false, true]) {
    await withRace(`${label}-${companyFirst ? 'company' : 'app'}`, async (race) => {
      const { appId, northId } = await race.seedWith(async (runner) => {
        for (const name of ['North', 'East']) await runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest')`, [race.tenantId, name]);
        const [app] = await runner.query(`INSERT INTO applications (tenant_id, name, all_companies) VALUES ($1, 'Ledger', true) RETURNING id::text AS id`, [race.tenantId]);
        const [north] = await runner.query(`SELECT id::text AS id FROM companies WHERE tenant_id = $1 AND id = ${NORTH}`, [race.tenantId]);
        return { appId: String(app.id), northId: String(north.id) };
      });
      const leave: Write = (m) => new ApplicationsOwnersService(m.getRepository(Application), new AuditService(m.getRepository(AuditLog)))
        .replaceCompaniesAndDepartments(appId, { all_companies: false, company_ids: [northId] }, null, { manager: m });
      const [firstWrite, secondWrite] = companyFirst ? [other(race.tenantId, northId), leave] : [leave, other(race.tenantId, northId)];
      const first = await race.open('first');
      const second = await race.open('second');
      const gate = race.gate(first, { label: 'written, before its commit', when: 'after', match: companyFirst ? otherTable : sql.insertInto('audit_log') });
      const firstWork = race.start(first, firstWrite);
      assert.equal(await progress(firstWork, { party: first, gate }), 'gated');
      const secondWork = race.start(second, secondWrite);
      assert.equal(await progress(secondWork, { party: second }), 'blocked', 'the second one waits for the tenant\'s row');
      gate.release();
      assertSucceeded(await settle(firstWork), 'first');
      const outcome = await settle(secondWork);
      const rows = await race.read(
        `SELECT a.all_companies, c.name FROM applications a LEFT JOIN application_companies l ON l.application_id = a.id LEFT JOIN companies c ON c.id = l.company_id
          WHERE a.tenant_id = $1 ORDER BY c.name`, [race.tenantId]);
      check(companyFirst, outcome, rows.map((row: any) => row.name).filter(Boolean), rows[0].all_companies);
    });
  }
}

const leftForACreation = () => leavingTheGroup('whole-left-create', sql.insertInto('companies'),
  (tenantId) => (m) => m.query(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'South', 'FR', 'Brest')`, [tenantId]),
  (_companyFirst, outcome, names, wholeGroup) => {
    assertSucceeded(outcome, 'second');
    assert.deepEqual([wholeGroup, names], [false, ['North']], 'the new company does not join an application that left the whole group');
  });

const leftForADeletion = () => leavingTheGroup('whole-left-delete', sql.deleteFrom('companies'),
  (_tenantId, northId) => (m) => new CompaniesDeleteService(m.getRepository(Company), new AuditService(m.getRepository(AuditLog))).delete(northId, { manager: m }),
  (companyFirst, outcome, names, wholeGroup) => {
    assert.ok(!outcome.ok, 'the second one is refused');
    assert.deepEqual([wholeGroup, names], companyFirst ? [true, ['East']] : [false, ['North']]);
  });

void runRaceSpecs('applications-whole-group-race', [
  ['an application of the whole group created with a company', created],
  ['an application set to the whole group with a company created', set],
  ['an application leaving the whole group with a company created', leftForACreation],
  ['an application leaving the whole group with the deletion of its company', leftForADeletion],
]);
