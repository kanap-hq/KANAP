import 'dotenv/config';
import 'reflect-metadata';
import type { EntityManager } from 'typeorm';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { ItemNumberService } from '../../common/item-number.service';
import { managedDocumentServices } from '../../common/creation/__tests__/creation-cancel.fixtures';
import { assert, assertSucceeded, progress, Race, runRaceSpecs, settle, sql, withRace } from '../../spend/__tests__/race-harness';
import type { PlanningRoadmapResponse } from '../dto/planning-roadmap.dto';
import { PortfolioProject } from '../portfolio-project.entity';
import { PortfolioRequest } from '../portfolio-request.entity';
import { PortfolioProjectsCrudService } from '../services/portfolio-projects-crud.service';
import { proposeRoadmap, validateRoadmap } from '../services/portfolio-planning-versions';

// Two administrators validate the same proposal at the same moment. The validation takes a lock of
// the workspace before it reads the version in force: the second waits for the first, then finds
// the version the first wrote and is refused (409 `roadmap_version_moved`). One version is created.

const ADMIN = { isAdmin: false, permissions: { portfolio_planning: 'admin', portfolio_projects: 'admin' } };
const quiet = { notifyTeamAdded: () => undefined, notifyItLeadOfTeamChange: () => undefined, getProjectRecipients: async () => [], notifyStatusChange: () => undefined };

async function seedPortfolio(race: Race): Promise<{ users: string[] }> {
  return race.seedWith(async (runner) => {
    const tenant = race.tenantId;
    const [role] = await runner.query(
      `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, 'Portfolio Administrator', 'Portfolio Administrator') RETURNING id`,
      [tenant],
    );
    const users: string[] = [];
    for (const name of ['premiere', 'seconde', 'personne']) {
      const [user] = await runner.query(
        `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, $3, 'Race', $4, 'enabled') RETURNING id`,
        [tenant, `race-roadmap-${name}@example.com`, name, role.id],
      );
      users.push(user.id);
    }
    await runner.query(`INSERT INTO portfolio_team_member_configs (tenant_id, user_id, project_availability, item_number) VALUES ($1, $2, 10, 1)`, [tenant, users[2]]);
    for (const item of [1, 2]) {
      await runner.query(
        `INSERT INTO portfolio_projects (tenant_id, item_number, name, status, scheduling_mode, estimated_effort_it, it_lead_id)
         VALUES ($1, $2, $3, 'planned', 'collaborative', 3, $4)`,
        [tenant, item, `Projet ${item}`, users[2]],
      );
    }
    return { users };
  });
}

function writers(manager: EntityManager) {
  const audit = new AuditService(manager.getRepository(AuditLog));
  const projects = new PortfolioProjectsCrudService(
    manager.getRepository(PortfolioProject), manager.getRepository(PortfolioRequest), audit,
    { calculateEffortFromCriteria: async () => ({ estimated_effort_it: null, estimated_effort_business: null }) } as any,
    quiet as any, new ItemNumberService(), managedDocumentServices(manager),
    undefined as any,
  );
  return { projects, audit };
}

async function twoValidationsAtOnce() {
  await withRace('roadmap-validation', async (race) => {
    const { users } = await seedPortfolio(race);
    const reader = (manager: EntityManager, userId: string) => ({ tenantId: race.tenantId, manager, userId, access: ADMIN, tz: 'Europe/Paris' });
    const proposer = await race.open('the proposal');
    const proposed: PlanningRoadmapResponse = await race.start(proposer, (manager) => proposeRoadmap(reader(manager, users[0]), {}));
    const body = { proposal: proposed.projects.map((p) => ({ projectId: p.id, start: p.start, end: p.end })), basedOnVersion: null, weekZero: proposed.weekZero };

    const first = await race.open('the first administrator');
    const second = await race.open('the second administrator');
    const written = race.gate(first, { label: 'its version written', when: 'after', match: sql.insertInto('portfolio_roadmap_versions'), nth: 2 });
    const one = race.start(first, (manager) => validateRoadmap(reader(manager, users[0]), body, writers(manager)));
    assert.equal(await progress(one, { party: first, gate: written }), 'gated', 'harness: the first validation pauses after its version');
    const two = race.start(second, (manager) => validateRoadmap(reader(manager, users[1]), body, writers(manager)));
    assert.equal(await progress(two, { party: second }), 'blocked', 'the second validation waits for the first');
    written.release();
    assertSucceeded(await settle(one), 'the first validation');
    const refused = await settle(two);
    assert.ok(!refused.ok, 'the second validation is refused');
    assert.equal((refused.error as any)?.getResponse?.().code, 'roadmap_version_moved', 'refused: another version was validated');
    const numbers = await race.read<{ number: number; created_by: string }>(`SELECT number, created_by FROM portfolio_roadmap_versions WHERE tenant_id = $1 ORDER BY number`, [race.tenantId]);
    assert.deepEqual(numbers, [{ number: 0, created_by: users[0] }, { number: 1, created_by: users[0] }], 'one version, by the first administrator');
  });
}

void runRaceSpecs('planning-roadmap-validation-race', [
  ['two administrators validate the same proposal at the same moment', twoValidationsAtOnce],
]);
