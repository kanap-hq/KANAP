// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import type { QueryRunner } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { CsvImportService } from '../../common/csv/csv-import.service';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import { CsvJsonValidators } from '../../common/csv/csv-json-validators';
import type { CsvImportResult } from '../../common/csv';
import { PortfolioCriteriaService, recalculatePortfolioScores } from '../portfolio-criteria.service';
import { PortfolioPhaseTemplatesService } from '../portfolio-phase-templates.service';
import { portfolioProjectCsvConfig } from '../portfolio-project-csv.config';
import { PortfolioSettingsService } from '../portfolio-settings.service';
import { PortfolioSkillsService } from '../portfolio-skills.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';

// A change of the evaluation criteria reaches the requests and the projects alike. Deleting a
// criterion takes its key out of every evaluation; removing a value of its scale moves every
// evaluation on it to the same neighbour; then the computed score of every open request (not
// converted) and every open project (neither done nor cancelled) is computed again, a forced score
// kept. A change of weight, direction or activation, a new active criterion and the mandatory
// setting count for every evaluation, as a criterion left empty counts in the average. No
// evaluation of another tenant moves, and the criterion's own audit row is the only one written.

type Evaluation = Record<string, string>;

function services(runner: QueryRunner) {
  const audit = new AuditService({ manager: runner.manager } as any);
  return {
    criteria: new PortfolioCriteriaService({ manager: runner.manager } as any, null as any, null as any, null as any, audit),
    settings: new PortfolioSettingsService({ manager: runner.manager } as any),
    skills: new PortfolioSkillsService({ manager: runner.manager } as any, audit),
    templates: new PortfolioPhaseTemplatesService({ manager: runner.manager } as any, null as any, audit),
  };
}

const opts = (runner: QueryRunner) => ({ manager: runner.manager });

/** A criterion of the tenant with its scale, its value ids by label. */
async function criterion(
  runner: QueryRunner,
  tenantId: string,
  name: string,
  labels: string[],
  extra: { inverted?: boolean; weight?: number; enabled?: boolean; mandatory?: string } = {},
) {
  const created = await services(runner).criteria.create(
    {
      name,
      inverted: extra.inverted,
      weight: extra.weight,
      enabled: extra.enabled,
      values: labels.map((label) => ({ label, triggers_mandatory_bypass: label === extra.mandatory })),
    },
    tenantId,
    null,
    opts(runner),
  );
  const value = Object.fromEntries(created.values.map((entry) => [entry.label, entry.id])) as Record<string, string>;
  return { id: created.id, value, values: created.values };
}

let itemNumber = 1;

/** A request or a project stored with a score that no longer matches its evaluation, dated in 2020. */
async function record(
  runner: QueryRunner,
  table: 'portfolio_requests' | 'portfolio_projects',
  tenantId: string,
  status: string,
  evaluation: Evaluation | null,
  forced?: number,
): Promise<string> {
  const [row] = await runner.query(
    `INSERT INTO ${table} (tenant_id, item_number, name, status, criteria_values, priority_score, priority_override, override_value, updated_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, '2020-01-01T00:00:00Z') RETURNING id`,
    [tenantId, itemNumber, `Record ${itemNumber}`, status, evaluation == null ? null : JSON.stringify(evaluation), forced ?? 11, forced != null, forced ?? null],
  );
  itemNumber += 1;
  return row.id;
}

const request = (runner: QueryRunner, tenantId: string, evaluation: Evaluation, status = 'pending_review') =>
  record(runner, 'portfolio_requests', tenantId, status, evaluation);
const project = (runner: QueryRunner, tenantId: string, evaluation: Evaluation | null, status = 'in_progress', forced?: number) =>
  record(runner, 'portfolio_projects', tenantId, status, evaluation, forced);

async function stored(runner: QueryRunner, table: string, id: string) {
  const [row] = await runner.query(
    `SELECT criteria_values, priority_score::float8 AS score, updated_at > '2020-01-02' AS dated FROM ${table} WHERE id = $1`,
    [id],
  );
  return row as { criteria_values: Evaluation | null; score: number | null; dated: boolean };
}

const requestOf = (runner: QueryRunner, id: string) => stored(runner, 'portfolio_requests', id);
const projectOf = (runner: QueryRunner, id: string) => stored(runner, 'portfolio_projects', id);

async function count(runner: QueryRunner, sql: string, params: unknown[]): Promise<number> {
  const [row] = await runner.query(`SELECT count(*)::int AS n FROM (${sql}) AS rows`, params);
  return row.n;
}

/** Deleting a criterion: its key leaves every request and project, the open ones are scored again. */
async function testDeleteCriterion() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'crit-delete');
    const impact = await criterion(runner, tenantId, 'Impact', ['Low', 'Mid', 'High']);
    const urgent = await criterion(runner, tenantId, 'Urgency', ['No', 'Yes']);

    const pending = await request(runner, tenantId, { [impact.id]: impact.value.High, [urgent.id]: urgent.value.No });
    const open = await project(runner, tenantId, { [impact.id]: impact.value.High, [urgent.id]: urgent.value.Yes });
    const done = await project(runner, tenantId, { [impact.id]: impact.value.High, [urgent.id]: urgent.value.Yes }, 'done');
    const cancelled = await project(runner, tenantId, { [impact.id]: impact.value.Low }, 'cancelled');
    const forced = await project(runner, tenantId, { [impact.id]: impact.value.High }, 'in_progress', 77);
    const without = await project(runner, tenantId, { [urgent.id]: urgent.value.No });
    await runner.query(`UPDATE portfolio_projects SET priority_score = 42 WHERE id = ANY($1)`, [[done, cancelled]]);

    // Another tenant whose evaluation names the same key keeps it, and its score.
    const otherTenant = await seedTenant(runner, 'crit-delete-other');
    const elsewhere = await project(runner, otherTenant, { [impact.id]: impact.value.High });
    await setTenant(runner, tenantId);

    await services(runner).criteria.delete(impact.id, null, opts(runner));

    assert.deepEqual(await requestOf(runner, pending), { criteria_values: { [urgent.id]: urgent.value.No }, score: 0, dated: true });
    assert.deepEqual(await projectOf(runner, open), { criteria_values: { [urgent.id]: urgent.value.Yes }, score: 100, dated: true }, 'an open project: cleaned and scored again');
    assert.deepEqual(await projectOf(runner, done), { criteria_values: { [urgent.id]: urgent.value.Yes }, score: 42, dated: true }, 'a done project: cleaned, its score kept');
    assert.deepEqual(await projectOf(runner, cancelled), { criteria_values: {}, score: 42, dated: true }, 'a cancelled project: cleaned, its score kept');
    assert.deepEqual(await projectOf(runner, forced), { criteria_values: {}, score: 77, dated: true }, 'a forced score is kept');
    assert.deepEqual(await projectOf(runner, without), { criteria_values: { [urgent.id]: urgent.value.No }, score: 0, dated: false }, 'a score computed again alone does not date the project');

    const auditRows = await runner.query(
      `SELECT table_name, action FROM audit_log WHERE tenant_id = $1 AND table_name <> 'portfolio_settings' ORDER BY created_at, id`,
      [tenantId],
    );
    assert.deepEqual(auditRows.filter((row: any) => row.action !== 'create'), [{ table_name: 'portfolio_criteria', action: 'delete' }], 'one audit row: the criterion');
    assert.equal(await count(runner, `SELECT 1 FROM portfolio_activities WHERE tenant_id = $1`, [tenantId]), 0, 'no activity on the records');

    await setTenant(runner, otherTenant);
    assert.deepEqual(await projectOf(runner, elsewhere), { criteria_values: { [impact.id]: impact.value.High }, score: 11, dated: false }, 'another tenant is untouched');
  });
}

/** Removing a value: requests and projects move to the same neighbour, on a reversed scale as well. */
async function testValueRemoved() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'crit-value');
    const impact = await criterion(runner, tenantId, 'Impact', ['Low', 'Mid', 'High']);
    const cost = await criterion(runner, tenantId, 'Cost', ['Small', 'Medium', 'Large'], { inverted: true });
    const evaluation = { [impact.id]: impact.value.Mid, [cost.id]: cost.value.Medium };
    const pending = await request(runner, tenantId, evaluation);
    const converted = await request(runner, tenantId, evaluation, 'converted');
    const open = await project(runner, tenantId, evaluation);
    const done = await project(runner, tenantId, evaluation, 'done');
    await runner.query(`UPDATE portfolio_projects SET priority_score = 42 WHERE id = $1`, [done]);

    const svc = services(runner).criteria;
    const keep = (entry: { values: Array<{ id: string; label: string }> }, labels: string[]) =>
      entry.values.filter((value) => labels.includes(value.label)).map((value) => ({ id: value.id, label: value.label }));
    await svc.update(impact.id, { values: keep(impact, ['Low', 'High']) }, tenantId, null, opts(runner));
    await svc.update(cost.id, { values: keep(cost, ['Small', 'Large']) }, tenantId, null, opts(runner));

    // Mid goes down to Low; on the reversed scale Medium goes to Large, its lower score.
    const moved = { [impact.id]: impact.value.Low, [cost.id]: cost.value.Large };
    assert.deepEqual(await requestOf(runner, pending), { criteria_values: moved, score: 0, dated: true }, 'a request');
    assert.deepEqual((await requestOf(runner, converted)).criteria_values, moved, 'a converted request moves too');
    assert.equal((await requestOf(runner, converted)).score, 11, 'a converted request keeps its score');
    assert.deepEqual(await projectOf(runner, open), { criteria_values: moved, score: 0, dated: true }, 'an open project, as the request');
    assert.deepEqual(await projectOf(runner, done), { criteria_values: moved, score: 42, dated: true }, 'a done project moves, its score kept');

    const [update] = await runner.query(
      `SELECT before_json, after_json FROM audit_log WHERE tenant_id = $1 AND table_name = 'portfolio_criteria' AND action = 'update' AND record_id = $2`,
      [tenantId, impact.id],
    );
    assert.deepEqual(update.before_json.values.map((value: any) => value.label), ['Low', 'Mid', 'High'], 'the scale before');
    assert.deepEqual(update.after_json.values.map((value: any) => value.label), ['Low', 'High'], 'the scale after');
  });
}

/** Weight, direction and activation count for every evaluation, the criterion given or not. */
async function testWeightDirectionActivation() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'crit-weight');
    const impact = await criterion(runner, tenantId, 'Impact', ['No', 'Yes']);
    const urgent = await criterion(runner, tenantId, 'Urgency', ['No', 'Yes']);
    // Neither names Impact: it counts at the bottom of its scale.
    const pending = await request(runner, tenantId, { [urgent.id]: urgent.value.Yes });
    const open = await project(runner, tenantId, { [urgent.id]: urgent.value.Yes });
    const done = await project(runner, tenantId, { [urgent.id]: urgent.value.Yes }, 'done');
    const svc = services(runner).criteria;
    const scores = async () => [(await requestOf(runner, pending)).score, (await projectOf(runner, open)).score, (await projectOf(runner, done)).score];

    await svc.update(impact.id, { weight: 3 }, tenantId, null, opts(runner));
    assert.deepEqual(await scores(), [25, 25, 11], 'weight 3: (0 x 3 + 100) / 4');
    await svc.update(impact.id, { enabled: false }, tenantId, null, opts(runner));
    assert.deepEqual(await scores(), [100, 100, 11], 'switched off: Urgency alone');
    await svc.update(impact.id, { enabled: true }, tenantId, null, opts(runner));
    assert.deepEqual(await scores(), [25, 25, 11], 'switched on again');
    await svc.update(impact.id, { inverted: true }, tenantId, null, opts(runner));
    assert.deepEqual(await scores(), [100, 100, 11], 'reversed: an empty Impact counts at the top');
    assert.equal((await projectOf(runner, open)).dated, false, 'a score computed again alone does not date the project');
  });
}

/** A new active criterion counts at the bottom of its scale for every evaluation; a switched-off one does not count. */
async function testNewCriterion() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'crit-new');
    const impact = await criterion(runner, tenantId, 'Impact', ['No', 'Yes']);
    const pending = await request(runner, tenantId, { [impact.id]: impact.value.Yes });
    const open = await project(runner, tenantId, { [impact.id]: impact.value.Yes });
    await criterion(runner, tenantId, 'Dormant', ['No', 'Yes'], { enabled: false });
    assert.deepEqual([(await requestOf(runner, pending)).score, (await projectOf(runner, open)).score], [11, 11], 'a switched-off criterion changes no score');
    await criterion(runner, tenantId, 'Urgency', ['No', 'Yes']);
    assert.deepEqual([(await requestOf(runner, pending)).score, (await projectOf(runner, open)).score], [50, 50], '(100 + 0) / 2');
  });
}

/** The mandatory setting: an evaluation on the mandatory value scores 100 once it is on. */
async function testMandatorySetting() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'crit-mandatory');
    const legal = await criterion(runner, tenantId, 'Legal duty', ['No', 'Yes'], { mandatory: 'Yes' });
    const urgent = await criterion(runner, tenantId, 'Urgency', ['No', 'Yes']);
    const evaluation = { [legal.id]: legal.value.Yes, [urgent.id]: urgent.value.No };
    const pending = await request(runner, tenantId, evaluation);
    const open = await project(runner, tenantId, evaluation);
    const forced = await project(runner, tenantId, evaluation, 'in_progress', 30);
    const { settings } = services(runner);
    const scores = async () => [(await requestOf(runner, pending)).score, (await projectOf(runner, open)).score, (await projectOf(runner, forced)).score];

    await settings.update(tenantId, { mandatory_bypass_enabled: true }, { manager: runner.manager, userId: null });
    assert.deepEqual(await scores(), [100, 100, 30], 'on: 100, a forced score kept');
    await settings.update(tenantId, { mandatory_bypass_enabled: false }, { manager: runner.manager, userId: null });
    assert.deepEqual(await scores(), [50, 50, 30], 'off: the average again');
  });
}

/**
 * Removing values: each evaluation on a removed value goes to the nearest value kept, by former
 * place, on the side of the lower score, else on the other side; with no value kept, the criterion
 * leaves the evaluation. No request or project keeps the identifier of a value that is gone.
 */
async function testNeighbourOfRemovedValues() {
  const scenarios: Array<{ label: string; scale: string[]; inverted?: boolean; keep: string[]; add?: string[]; expected: Record<string, string | null> }> = [
    { label: 'reversed scale of four, one removed', scale: ['V0', 'V1', 'V2', 'V3'], inverted: true, keep: ['V0', 'V2', 'V3'], expected: { V1: 'V2' } },
    { label: 'reversed scale of six, one removed', scale: ['V0', 'V1', 'V2', 'V3', 'V4', 'V5'], inverted: true, keep: ['V0', 'V2', 'V3', 'V4', 'V5'], expected: { V1: 'V2' } },
    { label: 'the last two removed', scale: ['A', 'B', 'C', 'D'], keep: ['A', 'B'], expected: { C: 'B', D: 'B' } },
    { label: 'two values apart removed', scale: ['A', 'B', 'C', 'D', 'E'], keep: ['A', 'C', 'E'], expected: { B: 'A', D: 'C' } },
    { label: 'all but one removed', scale: ['A', 'B', 'C'], keep: ['B'], add: ['X'], expected: { A: 'B', C: 'B' } },
    { label: 'all but one removed, reversed', scale: ['A', 'B', 'C'], inverted: true, keep: ['B'], add: ['X'], expected: { A: 'B', C: 'B' } },
    { label: 'none kept', scale: ['A', 'B'], keep: [], add: ['X', 'Y'], expected: { A: null, B: null } },
  ];
  for (const scenario of scenarios) {
    await inRolledBackTransaction(async (runner) => {
      const tenantId = await seedTenant(runner, 'crit-neighbour');
      const scale = await criterion(runner, tenantId, 'Scale', scenario.scale, { inverted: scenario.inverted });
      const records: Array<{ removed: string; request: string; project: string }> = [];
      for (const removed of Object.keys(scenario.expected)) {
        records.push({
          removed,
          request: await request(runner, tenantId, { [scale.id]: scale.value[removed] }),
          project: await project(runner, tenantId, { [scale.id]: scale.value[removed] }, 'done'),
        });
      }
      const values = [
        ...scale.values.filter((value) => scenario.keep.includes(value.label)).map((value) => ({ id: value.id, label: value.label })),
        ...(scenario.add ?? []).map((label) => ({ label })),
      ];
      await services(runner).criteria.update(scale.id, { values }, tenantId, null, opts(runner));

      for (const { removed, request: requestId, project: projectId } of records) {
        const target = scenario.expected[removed];
        const expected = target ? { [scale.id]: scale.value[target] } : {};
        assert.deepEqual((await requestOf(runner, requestId)).criteria_values, expected, `${scenario.label}: a request on ${removed}`);
        assert.deepEqual((await projectOf(runner, projectId)).criteria_values, expected, `${scenario.label}: a project on ${removed}`);
      }
      const orphans = await count(runner, `
        SELECT 1 FROM (
          SELECT criteria_values FROM portfolio_requests WHERE tenant_id = $1
          UNION ALL SELECT criteria_values FROM portfolio_projects WHERE tenant_id = $1
        ) AS r, jsonb_each_text(r.criteria_values) AS e(criterion_id, value_id)
        WHERE NOT EXISTS (SELECT 1 FROM portfolio_criterion_values v WHERE v.tenant_id = $1 AND v.id::text = e.value_id)`, [tenantId]);
      assert.equal(orphans, 0, `${scenario.label}: no value that is gone`);
    });
  }
}

/** The mandatory value of a switched-off criterion counts nowhere: saving an evaluation scores as the recompute does. */
async function testMandatoryValueOfASwitchedOffCriterion() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'crit-mandatory-off');
    const legal = await criterion(runner, tenantId, 'Legal duty', ['No', 'Yes'], { mandatory: 'Yes' });
    const urgent = await criterion(runner, tenantId, 'Urgency', ['No', 'Yes']);
    const value = await criterion(runner, tenantId, 'Value', ['No', 'Yes']);
    const { criteria, settings } = services(runner);
    await settings.update(tenantId, { mandatory_bypass_enabled: true }, { manager: runner.manager, userId: null });
    const evaluation = { [legal.id]: legal.value.Yes, [urgent.id]: urgent.value.No, [value.id]: value.value.No };
    const pending = await request(runner, tenantId, evaluation);
    const open = await project(runner, tenantId, evaluation);
    await criteria.update(legal.id, { enabled: false }, tenantId, null, opts(runner));
    assert.deepEqual([(await requestOf(runner, pending)).score, (await projectOf(runner, open)).score], [0, 0], 'the recompute: Urgency and Value only');

    const changed = { ...evaluation, [value.id]: value.value.Yes };
    await criteria.updateRequestCriteria(pending, changed, tenantId, null, opts(runner));
    await criteria.updateProjectCriteria(open, changed, tenantId, null, opts(runner));
    assert.deepEqual([(await requestOf(runner, pending)).score, (await projectOf(runner, open)).score], [50, 50], 'saving the evaluation: the same rule');
  });
}

/** The default criteria given back to an empty list count in every open score; a record not evaluated stays without one. */
async function testDefaultCriteriaScore() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'crit-defaults');
    const pending = await request(runner, tenantId, {});
    const open = await project(runner, tenantId, null);
    const { criteria } = services(runner);
    const given = await criteria.list(tenantId, opts(runner));
    assert.ok(given.length > 0, 'the defaults are given back');
    assert.deepEqual([(await requestOf(runner, pending)).score, (await projectOf(runner, open)).score], [null, null], 'not evaluated: the score 11 taken away');
  });
}

/**
 * A record whose evaluation chooses no value of an enabled criterion has no score: a recompute gives
 * none and takes away a computed one, a forced score kept; a value of a switched-off or deleted
 * criterion counts as no value. Saving an emptied evaluation gives no score either.
 */
async function testNoEvaluationNoScore() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'crit-no-evaluation');
    const impact = await criterion(runner, tenantId, 'Impact', ['No', 'Yes']);
    const urgent = await criterion(runner, tenantId, 'Urgency', ['No', 'Yes'], { mandatory: 'Yes' });
    const dormant = await criterion(runner, tenantId, 'Dormant', ['No', 'Yes'], { enabled: false });
    const old = await criterion(runner, tenantId, 'Old', ['No', 'Yes']);

    // Each one starts with the computed score 11, which no evaluation gives. A request's
    // evaluation is never null: an empty one stands for none.
    const unevaluated = {
      'a request with an empty evaluation': await request(runner, tenantId, {}),
      'a project with no evaluation': await project(runner, tenantId, null),
      'a project with an empty evaluation': await project(runner, tenantId, {}),
      'a request on a switched-off criterion only': await request(runner, tenantId, { [dormant.id]: dormant.value.Yes }),
      'a project on a criterion gone': await project(runner, tenantId, { [randomUUID()]: randomUUID() }),
      'a project on a value gone': await project(runner, tenantId, { [impact.id]: randomUUID() }),
      'a project on a criterion deleted later': await project(runner, tenantId, { [old.id]: old.value.Yes }),
    };
    const forced = await project(runner, tenantId, {}, 'in_progress', 60);
    const done = await project(runner, tenantId, {}, 'done');
    const converted = await request(runner, tenantId, {}, 'converted');
    const witness = await project(runner, tenantId, { [urgent.id]: urgent.value.Yes });

    const { criteria, settings } = services(runner);
    await criteria.delete(old.id, null, opts(runner));
    const check = async (step: string, witnessScore: number) => {
      for (const [label, id] of Object.entries(unevaluated)) {
        const table = label.startsWith('a request') ? 'portfolio_requests' : 'portfolio_projects';
        assert.equal((await stored(runner, table, id)).score, null, `${step}: ${label} has no score`);
      }
      assert.equal((await projectOf(runner, forced)).score, 60, `${step}: a forced score is kept`);
      assert.equal((await projectOf(runner, done)).score, 11, `${step}: a done project does not move`);
      assert.equal((await requestOf(runner, converted)).score, 11, `${step}: a converted request does not move`);
      assert.equal((await projectOf(runner, witness)).score, witnessScore, `${step}: an evaluated project is scored`);
    };
    await check('a deleted criterion', 50);
    await criteria.update(impact.id, { weight: 3 }, tenantId, null, opts(runner));
    await check('a weight change', 25);
    await criterion(runner, tenantId, 'Value', ['No', 'Yes']);
    await check('a new active criterion', 20);
    await settings.update(tenantId, { mandatory_bypass_enabled: true }, { manager: runner.manager, userId: null });
    await check('the mandatory setting on', 100);
    await settings.update(tenantId, { mandatory_bypass_enabled: false }, { manager: runner.manager, userId: null });
    await check('the mandatory setting off', 20);
    assert.equal((await projectOf(runner, unevaluated['a project with no evaluation'])).dated, false, 'a score taken away alone does not date the project');
  });
}

/** Saving an evaluation emptied of its values gives no score; a forced score stays. */
async function testEmptiedEvaluationSaves() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'crit-emptied');
    const impact = await criterion(runner, tenantId, 'Impact', ['No', 'Yes']);
    const dormant = await criterion(runner, tenantId, 'Dormant', ['No', 'Yes'], { enabled: false });
    const pending = await request(runner, tenantId, { [impact.id]: impact.value.Yes });
    const open = await project(runner, tenantId, { [impact.id]: impact.value.Yes });
    const forced = await project(runner, tenantId, { [impact.id]: impact.value.Yes }, 'in_progress', 60);
    const { criteria } = services(runner);

    await criteria.updateRequestCriteria(pending, { [impact.id]: impact.value.Yes }, tenantId, null, opts(runner));
    await criteria.updateProjectCriteria(open, { [impact.id]: impact.value.Yes }, tenantId, null, opts(runner));
    assert.deepEqual([(await requestOf(runner, pending)).score, (await projectOf(runner, open)).score], [100, 100], 'evaluated: scored');

    await criteria.updateRequestCriteria(pending, {}, tenantId, null, opts(runner));
    await criteria.updateProjectCriteria(open, {}, tenantId, null, opts(runner));
    await criteria.updateProjectCriteria(forced, {}, tenantId, null, opts(runner));
    assert.deepEqual(await requestOf(runner, pending), { criteria_values: {}, score: null, dated: true }, 'a request emptied: no score');
    assert.deepEqual(await projectOf(runner, open), { criteria_values: {}, score: null, dated: true }, 'a project emptied: no score');
    assert.equal((await projectOf(runner, forced)).score, 60, 'a forced score is kept');

    await criteria.updateProjectCriteria(open, { [impact.id]: impact.value.Yes }, tenantId, null, opts(runner));
    await criteria.updateProjectCriteria(open, { [dormant.id]: dormant.value.Yes }, tenantId, null, opts(runner));
    assert.equal((await projectOf(runner, open)).score, null, 'a value of a switched-off criterion only: no score');
  });
}

/** An evaluation saved between the reading and the writing of a recompute keeps the score of its own save. */
async function testRecomputeKeepsANewerEvaluation() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'crit-newer');
    const impact = await criterion(runner, tenantId, 'Impact', ['No', 'Yes']);
    const pending = await request(runner, tenantId, { [impact.id]: impact.value.No });
    const manager = {
      query: async (sql: string, params?: unknown[]) => {
        const rows = await runner.manager.query(sql, params);
        if (/^\s*SELECT id, criteria_values FROM portfolio_requests/.test(sql)) {
          // Another person saves the request meanwhile.
          await runner.query(
            `UPDATE portfolio_requests SET criteria_values = $2::jsonb, priority_score = 100 WHERE id = $1`,
            [pending, JSON.stringify({ [impact.id]: impact.value.Yes })],
          );
        }
        return rows;
      },
    };
    await recalculatePortfolioScores(manager as any, tenantId);
    assert.equal((await requestOf(runner, pending)).score, 100, 'the newer evaluation keeps its score');
  });
}

/** Renaming from the dialog sends the whole criterion: no score is computed again. */
async function testRenameScoresNothing() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'crit-rename');
    const impact = await criterion(runner, tenantId, 'Impact', ['No', 'Yes'], { weight: 2 });
    const pending = await request(runner, tenantId, { [impact.id]: impact.value.No });
    await services(runner).criteria.update(impact.id, {
      name: 'Business impact',
      weight: 2,
      inverted: false,
      enabled: true,
      values: impact.values.map((value) => ({ id: value.id, label: value.label, triggers_mandatory_bypass: false })),
    }, tenantId, null, opts(runner));
    assert.equal((await requestOf(runner, pending)).score, 11, 'the stored score stays');
  });
}

async function expectDuplicate(label: string, run: () => Promise<unknown>) {
  await assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof ConflictException, `${label}: a conflict`);
    assert.equal(error.getStatus(), 409, `${label}: 409`);
    assert.equal((error.getResponse() as { code?: string }).code, 'duplicate', `${label}: code`);
    return true;
  }, label);
}

/** A name another value of the family has: 409 `duplicate`, on create and on rename, for the three families. */
async function testDuplicateNames() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'crit-duplicate');
    const { criteria, skills, templates } = services(runner);
    const values = [{ label: 'No' }, { label: 'Yes' }];
    await criteria.create({ name: 'Impact', values }, tenantId, null, opts(runner));
    const cost = await criteria.create({ name: 'Cost', values }, tenantId, null, opts(runner));
    await expectDuplicate('criterion created', () => criteria.create({ name: 'Impact', values }, tenantId, null, opts(runner)));
    await expectDuplicate('criterion renamed', () => criteria.update(cost.id, { name: 'Impact' }, tenantId, null, opts(runner)));
    // The comparison keeps the case, as the unique key does.
    await criteria.update(cost.id, { name: 'impact' }, tenantId, null, opts(runner));

    await skills.create({ category: 'Data', name: 'SQL' }, tenantId, null, opts(runner));
    const python = await skills.create({ category: 'Data', name: 'Python' }, tenantId, null, opts(runner));
    await skills.create({ category: 'Web', name: 'SQL' }, tenantId, null, opts(runner));
    await expectDuplicate('skill created', () => skills.create({ category: 'Data', name: 'SQL' }, tenantId, null, opts(runner)));
    await expectDuplicate('skill renamed', () => skills.update(python.id, { name: 'SQL' }, null, opts(runner)));
    await expectDuplicate('skill moved', () => skills.update(python.id, { category: 'Web', name: 'SQL' }, null, opts(runner)));

    const items = [{ name: 'Build', has_milestone: false }];
    await templates.create({ name: 'Agile', items }, tenantId, null, opts(runner));
    const lean = await templates.create({ name: 'Lean', items }, tenantId, null, opts(runner));
    await expectDuplicate('template created', () => templates.create({ name: 'Agile', items }, tenantId, null, opts(runner)));
    await expectDuplicate('template renamed', () => templates.update(lean.id, { name: 'Agile' }, tenantId, null, opts(runner)));

    // The phases of a template are in its audit rows.
    await templates.update(lean.id, { items: [...items, { name: 'Run', has_milestone: true, milestone_name: 'Live' }] }, tenantId, null, opts(runner));
    const [update] = await runner.query(
      `SELECT before_json, after_json FROM audit_log WHERE tenant_id = $1 AND table_name = 'portfolio_phase_templates' AND action = 'update' AND record_id = $2`,
      [tenantId, lean.id],
    );
    assert.deepEqual(update.before_json.items.map((item: any) => item.name), ['Build'], 'the phases before');
    assert.deepEqual(update.after_json.items.map((item: any) => [item.name, item.milestone_name]), [['Build', null], ['Run', 'Live']], 'the phases after');
  });
}

const importer = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());

async function importProjects(runner: QueryRunner, tenantId: string, csv: string, dryRun: boolean): Promise<CsvImportResult> {
  const content = '﻿' + csv;
  return importer.import(
    portfolioProjectCsvConfig,
    { buffer: Buffer.from(content, 'utf8'), originalname: 'projects.csv', mimetype: 'text/csv', size: content.length } as Express.Multer.File,
    { dryRun, operation: 'upsert' },
    { manager: runner.manager, tenantId, userId: null, isAdmin: true },
  );
}

const codes = (result: CsvImportResult) => result.errors.map((error) => [error.row, error.column, error.code]);

/**
 * A project that still holds a criterion deleted before projects were cleaned: a row that brings no
 * evaluation updates it, the stored identifiers neither checked nor changed. An evaluation the row
 * brings is checked as before.
 */
async function testImportOfAnOrphanedProject() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'crit-import');
    const impact = await criterion(runner, tenantId, 'Impact', ['Low', 'High']);
    const gone = randomUUID();
    const evaluation = { [impact.id]: impact.value.High, [gone]: randomUUID() };
    const id = await project(runner, tenantId, evaluation, 'planned');
    const name = (await runner.query(`SELECT name FROM portfolio_projects WHERE id = $1`, [id]))[0].name;

    const check = await importProjects(runner, tenantId, `name;status\n${name};in_progress`, true);
    assert.deepEqual(codes(check), [], 'the check accepts a row that brings no evaluation');
    const load = await importProjects(runner, tenantId, `name;status\n${name};in_progress`, false);
    assert.equal(load.ok, true, JSON.stringify(load.errors));
    const [row] = await runner.query(`SELECT status, criteria_values FROM portfolio_projects WHERE id = $1`, [id]);
    assert.deepEqual(row, { status: 'in_progress', criteria_values: evaluation }, 'the stored evaluation is kept as it was');

    const brought = JSON.stringify({ [gone]: impact.value.High }).replace(/"/g, '""');
    const refused = await importProjects(runner, tenantId, `name;criteria_values\n${name};"${brought}"`, true);
    assert.deepEqual(codes(refused), [
      [2, 'criteria_values', 'CSV_CRITERION_UNKNOWN'],
      [2, 'criteria_values', 'CSV_CRITERION_VALUE_UNKNOWN'],
    ], 'an evaluation the row brings is checked');
  });
}

void runSpecs('portfolio-criteria-projects.integration.spec', [
  ['deleting a criterion', testDeleteCriterion],
  ['removing a value', testValueRemoved],
  ['weight, direction and activation', testWeightDirectionActivation],
  ['a new criterion', testNewCriterion],
  ['the mandatory setting', testMandatorySetting],
  ['the neighbour of removed values', testNeighbourOfRemovedValues],
  ['the mandatory value of a switched-off criterion', testMandatoryValueOfASwitchedOffCriterion],
  ['the default criteria', testDefaultCriteriaScore],
  ['no evaluation, no score', testNoEvaluationNoScore],
  ['an emptied evaluation saved', testEmptiedEvaluationSaves],
  ['a newer evaluation', testRecomputeKeepsANewerEvaluation],
  ['a rename', testRenameScoresNothing],
  ['duplicate names', testDuplicateNames],
  ['importing an orphaned project', testImportOfAnOrphanedProject],
]);
