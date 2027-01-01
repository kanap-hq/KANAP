import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { assert, progress, runRaceSpecs, sql, withRace } from '../../spend/__tests__/race-harness';
import { alignFunding, compareFunding } from '../funded-share';
import type { PortfolioCostsService } from '../portfolio-costs.service';
import { PortfolioCostWritesService } from '../portfolio-cost-writes.service';
import { effectiveAllocationPct } from '../utils/allocation-utils';
import { readEffortAllocations } from '../services/portfolio-effort-allocations';
import { fundedEffort } from '../funded-effort.service';
import { PortfolioWeeklyReportService } from '../services/portfolio-weekly-report.service';
import { todayIn } from '../services/portfolio-flow-report.service';

async function raceAdjustment() {
  await withRace('funded-effort', async race => {
    const tenantId = race.tenantId;
    const { userId, project, line, formerId } = await race.seedWith(async r => {
      const insert = async (q: string, values: unknown[] = []) => String((await r.query(q + ' RETURNING id', [tenantId, ...values]))[0].id);
      const role = await insert("INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1,'Team','Team')");
      const [jan, lead, luca, former] = await r.query(
        `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status)
         SELECT $1, n || '@example.invalid', n, 'Spec', $2, 'enabled' FROM unnest(ARRAY['Jan','Sophie','Luca','Former']) n RETURNING id`, [tenantId, role]);
      const project = await insert(
        `INSERT INTO portfolio_projects (tenant_id,item_number,name,status,planned_start,planned_end,estimated_effort_it,it_lead_id,execution_progress)
         VALUES ($1,1,'Workday','in_progress','2025-01-01','2026-12-31',30,$2,30)`, [lead.id]);
      await r.query(
        `INSERT INTO portfolio_project_team (tenant_id,project_id,user_id,role)
         SELECT $1,$2,u,'it_team' FROM unnest($3::uuid[]) u`, [tenantId, project, [jan.id, lead.id, luca.id]]);
      const line = await insert(
        `INSERT INTO spend_items (tenant_id,nature,product_name,currency,effective_start,item_number)
         VALUES ($1,'opex','Services','EUR','2025-01-01',1)`);
      await r.query(
        `INSERT INTO portfolio_project_opex (tenant_id,project_id,opex_id,covered_user_ids,shares)
         VALUES ($1,$2,$3,$4,'{"2025":{"amount":2640},"2026":{"pct":50}}')`,
        [tenantId, project, line, JSON.stringify([jan.id])]);
      const calendar = await insert("INSERT INTO working_day_profiles (tenant_id,code,name) VALUES ($1,'FR','France')");
      const key = randomUUID();
      for (const year of [2025, 2026]) {
        const start = year + '-01-01';
        const end = year + '-12-31';
        const version = await insert(
          `INSERT INTO spend_versions (tenant_id,spend_item_id,version_name,as_of_date,budget_year) VALUES ($1,$2,'Budget ' || $4::int,$3,$4)`,
          [line, start, year]);
        const calc = { kind: 'computed', lines: [{
          label: 'Contract', quantity_unit: 'days', quantity: '12', unit_price: '880', price_basis: 'per_day',
          frequency: 'once', period_start: start, period_end: end, working_day_profile_id: calendar,
          active_months: Array.from({ length: 12 }, (_, i) => i + 1), day_counts: Array(12).fill('18'),
        }] };
        const round = await insert(
          `INSERT INTO spend_round_inputs (tenant_id,version_id,measure,period_start,period_end,method,fte,last_calculation)
           VALUES ($1,$2,'planned',$3,$4,'computed',1,$5)`, [version, start, end, JSON.stringify(calc)]);
        await r.query(
          `INSERT INTO spend_round_input_lines (tenant_id,round_input_id,sort,label,quantity_unit,quantity,unit_price,
            price_basis,frequency,working_day_profile_id,period_start,period_end,row_key)
           VALUES ($1,$2,1,'Contract','days',12,880,'per_day','once',$3,$4,$5,$6)`, [tenantId, round, calendar, start, end, key]);
      }
      return { userId: jan.id, project, line, formerId: former.id };
    });
    const ctx = (manager: EntityManager) => ({ manager, userId, tenantId, isAdmin: true });
    const read = await race.open('preview');
    const before = await race.start(read, m => fundedEffort(ctx(m), project, line, { user_id: userId }));
    assert.equal(before.target_days, 9);
    assert.deepEqual(before.blockers, ['no_change']);
    const args = { user_id: userId, target_days: 14, effort_type: 'it' };
    const plan = await race.start(read, m => fundedEffort(ctx(m), project, line, args));
    assert.deepEqual(plan.blockers, []);
    assert.deepEqual(plan.years.map(y => y.funded_days), [3, 6]);
    assert.deepEqual(plan.members.map(m => m.after_days).sort(), [12,14,9]);
    assert.equal(plan.after_days, 35);
    assert.deepEqual(Object.fromEntries(plan.members.map(m => [m.name, m.remaining_delta_days])), {
      'Jan Spec': 3.5, 'Sophie Spec': 0, 'Luca Spec': 0,
    });
    const apply = (m: EntityManager) => fundedEffort(ctx(m), project, line, { ...args, revision: plan.revision }, true);
    const first = await race.open('first confirmation');
    const second = await race.open('second confirmation');
    const gate = race.gate(first, { label: 'new total', when: 'after', match: sql.update('portfolio_projects') });
    const one = race.start(first, apply);
    assert.equal(await progress(one, { party: first, gate }), 'gated');
    const two = race.start(second, apply);
    assert.equal(await progress(two, { party: second }), 'blocked');
    gate.release();
    assert.equal((await one).applied, true);
    const moved = await two;
    assert.equal(moved.applied, false);
    assert.equal(moved.before_days, 35);
    assert.ok(moved.blockers.includes('stale'));
    assert.equal((await race.read("SELECT id FROM audit_log WHERE tenant_id = $1 AND record_id = $2 AND table_name = 'portfolio_project_effort_allocations'", [tenantId, project])).length, 1);
    // The adjustment writes the mode on the project and on its allocations: the period review shows it once.
    const today = todayIn('UTC');
    const review = await race.start(read, manager => new PortfolioWeeklyReportService().list(
      { tenantId, timeZone: 'UTC', startDate: today, endDate: today, entities: ['project'] }, { manager }));
    assert.deepEqual(review.projects.modified.map(p => p.changes?.fields.map(f => [f.key, f.before, f.after])),
      [[['estimated_effort_it', '30.00', '35'], ['it_effort_allocation_mode', 'auto', 'manual']]]);

    assert.deepEqual(moved.members.map(m => m.before_days).sort(), [12, 14, 9]);
    assert.ok(moved.blockers.includes('no_change'));
    const weights = await race.read(
      `SELECT allocation_days::float8 AS days, ${effectiveAllocationPct}
         FROM portfolio_project_effort_allocations WHERE tenant_id = $1 AND project_id = $2 AND effort_type = 'it'`,
      [tenantId, project]);
    assert.equal(weights.length, 3);
    for (const weight of weights) assert.ok(Math.abs(weight.allocation_pct * 35 / 100 - weight.days) < 1e-8);
    // Exercise the real linked shares and transaction, keeping the annual time split fixed.
    const costs = { projectCosts: async () => ({
      blocks: [{ people: [{ user_id: userId, years: [{ year: 2026, estimate_days: 14, actual_days: 3 }] }] }],
      lines: [{ id: line, years: [{ year: 2026, amount: 5280, line_amount: 10560 }] }],
    }) } as unknown as PortfolioCostsService;
    const writes = new PortfolioCostWritesService();
    const snapshot = await race.start(read, m => compareFunding(ctx(m), costs, project, line, { user_id: userId }));
    const item = snapshot.annual.find(a => a.year === 2026)!;
    assert.deepEqual(item.options, { available: 10560, planned: null, actual: 2640 });
    const align = (m: EntityManager, basis = 'actual', amount = 2640) =>
      alignFunding(ctx(m), costs, writes, project, line, { user_id: userId, year: 2026, basis, revision: snapshot.revision, amount });
    await assert.rejects(race.start(read, m => align(m, 'planned', 12320)), { status: 409 });
    await assert.rejects(race.start(read, m => align(m, 'actual', 100)), { status: 409 });
    const result = await race.start(read, m => align(m));
    assert.deepEqual(result.shares, { 2025: { amount: 2640 }, 2026: { amount: 2640 } });
    await assert.rejects(race.start(read, m => align(m)), { status: 409 });
    const next = { ...args, target_days: 18 };
    const original = await race.start(read, m => fundedEffort(ctx(m), project, line, next));
    await race.seedWith(async r => {
      await r.query('UPDATE portfolio_projects SET execution_progress = 100 WHERE tenant_id = $1 AND id = $2', [tenantId, project]);
    });
    const completed = await race.start(read, m =>
      fundedEffort(ctx(m), project, line, { ...next, revision: original.revision }, true));
    assert.deepEqual(completed.blockers, ['stale']);
    assert.ok(completed.members.every(m => m.remaining_delta_days === 0));
    // A manual override keeps the old detail for reference. It can no longer supply days.
    const seen = await race.start(read, m => fundedEffort(ctx(m), project, line, next));
    await race.seedWith(async r => {
      await r.query(
        `UPDATE spend_round_inputs r SET method = 'manual' FROM spend_versions v
          WHERE r.tenant_id = $1 AND v.tenant_id = r.tenant_id AND r.version_id = v.id
            AND v.spend_item_id = $2 AND v.budget_year = 2026 AND r.measure = 'planned'`, [tenantId, line]);
    });
    const replaced = await race.start(read, m =>
      fundedEffort(ctx(m), project, line, { ...next, revision: seen.revision }, true));
    assert.deepEqual(replaced.years.map(y => y.funded_days), [3, null]);
    assert.equal(replaced.years[1].reason, 'indicative');
    assert.ok(replaced.blockers.includes('stale'));
    assert.equal(replaced.applied, false);
    const changeShares = (shares: Record<string, unknown>) => race.seedWith(async r => {
      await r.query('UPDATE portfolio_project_opex SET shares = $4 WHERE tenant_id = $1 AND project_id = $2 AND opex_id = $3',
        [tenantId, project, line, JSON.stringify(shares)]);
    });
    // A percentage counts for the years after it, on this project and on the others that hold the line.
    await race.seedWith(async r => {
      await r.query("UPDATE spend_round_inputs SET method = 'computed' WHERE tenant_id = $1", [tenantId]);
      const [other] = await r.query(
        `INSERT INTO portfolio_projects (tenant_id,item_number,name,status,planned_start,planned_end)
         VALUES ($1,2,'Other','in_progress','2025-01-01','2026-12-31') RETURNING id`, [tenantId]);
      await r.query(`INSERT INTO portfolio_project_opex (tenant_id,project_id,opex_id,shares) VALUES ($1,$2,$3,'{"2025":{"pct":20}}')`,
        [tenantId, other.id, line]);
    });
    await changeShares({ 2025: { pct: 50 } });
    const carried = await race.start(read, m => compareFunding(ctx(m), costs, project, line, { user_id: userId }));
    assert.deepEqual(carried.years.map(y => [y.funded_days, y.share]), [[6, { pct: 50 }], [6, { pct: 50 }]]);
    assert.ok(!carried.warnings.includes('default_share'));
    assert.deepEqual(carried.other_projects[0].years.map(y => y.share), [{ pct: 20 }, { pct: 20 }]);
    assert.equal(carried.annual.find(a => a.year === 2026)!.options!.available, 8448);
    // Adjusting the budget of 2025 writes an amount there: 2026 keeps the 50 % it took from it.
    const first2025 = { projectCosts: async () => ({
      blocks: [{ people: [{ user_id: userId, years: [{ year: 2025, estimate_days: 14, actual_days: 3 }] }] }],
      lines: [{ id: line, years: [{ year: 2025, amount: 5280, line_amount: 10560 }] }],
    }) } as unknown as PortfolioCostsService;
    const offer = await race.start(read, m => compareFunding(ctx(m), first2025, project, line, { user_id: userId }));
    const adjusted = await race.start(read, m => alignFunding(ctx(m), first2025, writes, project, line,
      { user_id: userId, year: 2025, basis: 'actual', revision: offer.revision, amount: 2640 }));
    assert.deepEqual(adjusted.shares, { 2025: { amount: 2640 }, 2026: { pct: 50 } });
    await race.seedWith(async r => {
      await r.query('DELETE FROM portfolio_project_opex WHERE tenant_id = $1 AND project_id <> $2', [tenantId, project]);
      await r.query(
        `UPDATE spend_round_inputs r SET method = 'manual' FROM spend_versions v
          WHERE r.tenant_id = $1 AND v.tenant_id = r.tenant_id AND r.version_id = v.id AND v.budget_year = 2026`, [tenantId]);
    });
    await changeShares({ 2025: { amount: 2640 }, 2026: { pct: 0 } });
    const neutral = await race.start(read, m => fundedEffort(ctx(m), project, line, { user_id: userId }));
    assert.equal(neutral.target_days, 3);
    // The line may also cover somebody who has left. The remaining member has no
    // automatic claim to the former contributor's funding.
    await race.seedWith(async r => {
      await r.query('UPDATE portfolio_project_opex SET covered_user_ids = $4 WHERE tenant_id = $1 AND project_id = $2 AND opex_id = $3',
        [tenantId, project, line, JSON.stringify([userId, formerId])]);
    });
    const shared = await race.start(read, m => fundedEffort(ctx(m), project, line, { user_id: userId }));
    assert.ok(shared.warnings.includes('shared'));
    assert.equal(shared.target_days, null);
    assert.ok(!JSON.stringify(shared).includes(formerId));
    await race.seedWith(async r => {
      await r.query('UPDATE portfolio_project_opex SET covered_user_ids = $4 WHERE tenant_id = $1 AND project_id = $2 AND opex_id = $3',
        [tenantId, project, line, JSON.stringify([userId])]);
    });
    await changeShares({ 2026: { pct: 0 } });
    await race.seedWith(async r => {
      await r.query("UPDATE portfolio_projects SET planned_start = '2026-01-01' WHERE tenant_id = $1 AND id = $2", [tenantId, project]);
    });
    const zero = await race.start(read, m => fundedEffort(ctx(m), project, line, { user_id: userId }));
    assert.equal(zero.funded_days, null);
    assert.equal(zero.target_days, null);
    assert.ok(zero.members.every(m => m.remaining_delta_days === null));
    assert.deepEqual(zero.blockers, ['target_required']);
    await race.seedWith(async r => {
      await r.query(
        `INSERT INTO portfolio_project_time_entries (tenant_id,project_id,user_id,category,hours,logged_at)
         VALUES ($1,$2,$3,'it',8,'2024-12-01')`, [tenantId, project, userId]);
    });
    const partial = await race.start(read, m => fundedEffort(ctx(m), project, line, { user_id: userId }));
    assert.ok(partial.warnings.includes('outside_period'));
    assert.equal(partial.logged_days, 1);
    assert.equal(partial.target_days, null);
    assert.deepEqual(partial.blockers, ['target_required']);

    // The total drops from 35 to 24 days. The present team logged only 8 hours, but
    // including the former member, unassigned work and a task gives 192.01 IT hours.
    await race.seedWith(async r => {
      await r.query(
        `INSERT INTO portfolio_project_time_entries (tenant_id,project_id,user_id,category,hours,logged_at)
         VALUES ($1,$2,$3,'it',64,'2026-03-01'), ($1,$2,NULL,'it',64,'2026-04-01'),
                ($1,$2,NULL,'business',8,'2026-04-02')`, [tenantId, project, formerId]);
      const [task] = await r.query(
        `INSERT INTO tasks (tenant_id,item_number,title,related_object_type,related_object_id)
         VALUES ($1,1,'External work','project',$2) RETURNING id`, [tenantId, project]);
      await r.query(
        `INSERT INTO task_time_entries (tenant_id,task_id,user_id,category,hours,logged_at)
         VALUES ($1,$2,$3,'it',56.01,'2026-05-01')`, [tenantId, task.id, formerId]);
    });
    const reduction = { ...args, target_days: 3 };
    const tooLow = await race.start(read, m => fundedEffort(ctx(m), project, line, reduction));
    assert.equal(tooLow.after_days, 24);
    assert.deepEqual(tooLow.blockers, ['below_logged']);
    const refused = await race.start(read, m =>
      fundedEffort(ctx(m), project, line, { ...reduction, revision: tooLow.revision }, true));
    assert.equal(refused.applied, false);
    assert.deepEqual(refused.blockers, ['below_logged']);
    const enough = await race.start(read, m =>
      fundedEffort(ctx(m), project, line, { ...args, target_days: 3.01 }));
    assert.equal(enough.before_days, 35);
    assert.equal(enough.after_days, 24.01);
    assert.deepEqual(enough.blockers, []);

    // A legacy allocation stores 40/34/26 percent of 35 days. Reopening the
    // effort tab after a reduction must preserve 11.9 and 9.1, even though
    // the nearest whole percentages of 30 days would give 12 and 9.
    await race.seedWith(async r => {
      await r.query(`UPDATE portfolio_project_effort_allocations SET allocation_days = NULL
        WHERE tenant_id = $1 AND project_id = $2 AND effort_type = 'it'`, [tenantId, project]);
    });
    const alignDays = { ...args, target_days: 9 };
    const legacy = await race.start(read, m => fundedEffort(ctx(m), project, line, alignDays));
    assert.deepEqual(Object.fromEntries(legacy.members.map(m => [m.name, m.before_days])), {
      'Jan Spec': 14, 'Sophie Spec': 11.9, 'Luca Spec': 9.1,
    });
    const aligned = await race.start(read, m =>
      fundedEffort(ctx(m), project, line, { ...alignDays, revision: legacy.revision }, true));
    assert.equal(aligned.applied, true);
    const reopened = await race.start(read, m => readEffortAllocations(m, project, 'it'));
    assert.equal(Number(reopened.estimated_effort), 30);
    assert.deepEqual(Object.fromEntries(reopened.allocations.map((a: any) => [a.first_name, a.allocation_days])), {
      Jan: 9, Sophie: 11.9, Luca: 9.1,
    });
  });
}

/** Two amounts at once, on 2026 and on 2027: the second write reads the first, and 2028 keeps its 5 %. */
async function raceShares() {
  await withRace('cost-shares', async race => {
    const tenantId = race.tenantId;
    const { project, line } = await race.seedWith(async r => {
      const [{ id: project }] = await r.query(
        `INSERT INTO portfolio_projects (tenant_id,item_number,name,planned_start,planned_end) VALUES ($1,1,'P','2026-01-01','2028-12-31') RETURNING id`, [tenantId]);
      const [{ id: line }] = await r.query(
        `INSERT INTO spend_items (tenant_id,nature,product_name,currency,effective_start,item_number) VALUES ($1,'opex','L','EUR','2026-01-01',1) RETURNING id`, [tenantId]);
      await r.query(`INSERT INTO portfolio_project_opex (tenant_id,project_id,opex_id,shares) VALUES ($1,$2,$3,'{"2026":{"pct":5}}')`, [tenantId, project, line]);
      return { project, line };
    });
    const write = (year: number, amount: number) => (m: EntityManager) =>
      new PortfolioCostWritesService().setShare('project', tenantId, project, line, { year, amount }, { manager: m, userId: null });
    const first = await race.open('2026');
    const second = await race.open('2027');
    const gate = race.gate(first, { label: 'share of 2026', when: 'after', match: sql.update('portfolio_project_opex') });
    const one = race.start(first, write(2026, 100));
    assert.equal(await progress(one, { party: first, gate }), 'gated');
    const two = race.start(second, write(2027, 200));
    assert.equal(await progress(two, { party: second }), 'blocked');
    gate.release();
    assert.deepEqual((await one).shares, { 2026: { amount: 100 }, 2027: { pct: 5 } });
    assert.deepEqual((await two).shares, { 2026: { amount: 100 }, 2027: { amount: 200 }, 2028: { pct: 5 } });
  });
}

void runRaceSpecs('funded-effort-race', [
  ['two approvals of the same funding preview apply once', raceAdjustment],
  ['two amounts on two years of a line keep the later years', raceShares],
]);
