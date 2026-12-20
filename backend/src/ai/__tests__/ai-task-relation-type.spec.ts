import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { CreateTaskAiMutationOperation } from '../mutation/operations/create-task.ai-mutation-operation';
import { UpdateTaskFieldsAiMutationOperation } from '../mutation/operations/update-task-fields.ai-mutation-operation';

// Kad names a task's budget line `budget_line`. `capex_item`, the label of a CAPEX line's tasks
// before one label covered both natures, is refused as any unknown relation type.

function testCreateRefusesFormerCapexType() {
  const schema = new (CreateTaskAiMutationOperation as any)().inputSchema;
  const renewal = { title: 'Renew subscription', description: 'CTR-1 expires on 2027-10-13' };
  const linked = { ...renewal, relation_type: 'contract', relation_ref: 'CTR-1' };
  assert.equal(schema.safeParse(renewal).success, false);
  assert.equal(schema.safeParse(linked).success, false);
  assert.equal(schema.safeParse({ ...linked, due_date: '2027-09-10' }).success, true);
  assert.equal(schema.safeParse({ title: 'Order', relation_type: 'budget_line', relation_ref: 'BL-1' }).success, true);
  assert.equal(schema.safeParse({ title: 'Order', relation_type: 'capex_item', relation_ref: 'BL-1' }).success, false, 'create_task refuses capex_item');
}

async function testUpdateRefusesFormerCapexType() {
  const operation = new (UpdateTaskFieldsAiMutationOperation as any)();
  await assert.rejects(
    () => operation.normalizeFields({}, { related_object_type: 'spend_item', related_object_id: null }, { relation_type: 'capex_item', relation_ref: 'BL-1' }),
    (error: any) => error instanceof BadRequestException && /relation_type must be one of/.test(error.message),
    'update_task_fields refuses capex_item',
  );
}

async function main() {
  testCreateRefusesFormerCapexType();
  await testUpdateRefusesFormerCapexType();
  console.log('ai-task-relation-type.spec: ok');
}

main().catch((error) => {
  console.error(`ai-task-relation-type.spec: ${(error as Error).message}`);
  process.exit(1);
});
