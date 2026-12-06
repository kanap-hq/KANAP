import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { QueryRunner } from 'typeorm';
import { context as analyticsContext, runSpecs, services } from '../../analytics/__tests__/analytics-test-helpers';
import { AiBusinessRecordMutationSupportService } from '../mutation/ai-business-record-mutation-support.service';
import { AiExecutionContextWithManager } from '../ai.types';
import { budgetService } from '../../spend/__tests__/budget-lines.fixtures';
import { seedCompany } from '../../spend/__tests__/cost-center.fixtures';
import { inRolledBackTransaction, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// Kad's preview of a budget line write shows its linked fields (lot B3 of 26.12.2), as the write
// gate will decide them (`spend/item-linked-fill.ts`): a creation lists the fields it fills and
// those it gives otherwise than their value expects; an update lists the empty fields the new value
// fills and those that keep another value. The card words both in the person's language; the
// execution leaves the filling to the gate, which writes what the card said.

function mutationSupport(runner: QueryRunner): any {
  const none = {} as any;
  return new AiBusinessRecordMutationSupportService(
    none, none, budgetService(runner), none, none, none, none, none, none, none, none, none, none,
  );
}

function aiContext(runner: QueryRunner, tenantId: string): AiExecutionContextWithManager {
  return {
    tenantId, userId: null as any, isPlatformHost: false, surface: 'chat', authMethod: 'jwt', conversationId: 'linked-values-spec', manager: runner.manager,
  } as AiExecutionContextWithManager;
}

/** The card of a prepared preview, in `language`. */
function card(support: any, prepared: any, language: 'en' | 'fr') {
  return support.presentPreview({
    id: 'preview-linked', status: 'pending', tool_name: prepared.mutationInput.action === 'create' ? 'create_business_record' : 'update_business_record',
    target_entity_type: 'budget_lines', target_entity_id: prepared.targetEntityId,
    mutation_input: prepared.mutationInput, current_values: prepared.currentValues, error_message: null,
  }, language).changes;
}

async function testPreview() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'ai-linked');
    await seedCompany(runner, tenantId, 'Linked company');
    const { axes, values, linked } = services(runner.manager);
    const ctx = analyticsContext(runner.manager, tenantId);
    const orders = await axes.create({ code: 'orders', name: 'Orders' }, ctx);
    const activity = await axes.create({ code: 'activity', name: 'Activity' }, ctx);
    const projects = await values.create({ axis_id: activity.id, name: 'Projects' }, null, ctx);
    const operations = await values.create({ axis_id: activity.id, name: 'Operations' }, null, ctx);
    const order1 = await values.create({ axis_id: orders.id, name: 'OI-100' }, null, ctx);
    const runBuild = await linked.addField(orders.id, { field: 'run_build' }, ctx);
    const activityField = await linked.addField(orders.id, { field: 'dimension', target_axis_id: activity.id }, ctx);
    await linked.setValueLink(order1.id, runBuild.id, { run_build: 'run' }, ctx);
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: projects.id }, ctx);

    const support = mutationSupport(runner);
    const ai = aiContext(runner, tenantId);
    const fields = {
      nature: 'opex', product_name: 'Kad line', paying_company: 'Linked company', account: '6000', currency: 'EUR', effective_start: '2026-01-01',
    };

    // A creation on OI-100 that gives build: the activity is filled, run or build is a difference.
    const create = await support.prepareCreatePreview(ai, { entity_type: 'budget_lines', fields: { ...fields, 'analytics:orders': 'OI-100', run_build: 'build' } });
    assert.deepEqual(create.mutationInput.linked_values, {
      filled: [{ field: 'dimension', name: 'Activity', value: 'Projects', source: 'OI-100' }],
      different: [{ field: 'run_build', name: null, value: 'run', source: 'OI-100', actual: 'build' }],
    });
    const created = card(support, create, 'fr');
    assert.equal(created.linked_values_filled?.to, 'Activity: Projects');
    assert.equal(created.linked_values_different?.to, 'Run ou build: Build (OI-100 → Run)');

    // An update of a line on Operations without run or build to OI-100: run or build is filled, the activity kept.
    const line = await budgetService(runner).create(
      { nature: 'opex', product_name: 'Stored line', paying_company_id: (await runner.query(`SELECT id FROM companies WHERE tenant_id = $1`, [tenantId]))[0].id,
        account_id: (await runner.query(`SELECT id FROM accounts WHERE tenant_id = $1`, [tenantId]))[0].id, currency: 'EUR', effective_start: '2026-01-01',
        run_build: null, analytics_values: { [activity.id]: operations.id } },
      undefined, { manager: runner.manager },
    );
    const update = await support.prepareUpdatePreview(ai, { entity_type: 'budget_lines', ref: line.id, fields: { 'analytics:orders': 'OI-100' } });
    assert.deepEqual(update.mutationInput.linked_values, {
      filled: [{ field: 'run_build', name: null, value: 'run', source: 'OI-100' }],
      different: [{ field: 'dimension', name: 'Activity', value: 'Projects', source: 'OI-100', actual: 'Operations' }],
    });
    const updated = card(support, update, 'en');
    assert.equal(updated.linked_values_filled?.to, 'Run or build: Run');
    assert.equal(updated.linked_values_different?.to, 'Activity: Operations (OI-100 → Projects)');

    // A write that sets no value that fills says nothing.
    const plain = await support.prepareUpdatePreview(ai, { entity_type: 'budget_lines', ref: line.id, fields: { notes: 'Plain' } });
    assert.equal(plain.mutationInput.linked_values, undefined);
  });
}

runSpecs('ai-budget-line-linked-values.integration.spec', [testPreview]).catch((err) => {
  console.error(err);
  process.exit(1);
});
