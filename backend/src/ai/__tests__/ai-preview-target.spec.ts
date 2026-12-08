import * as assert from 'node:assert/strict';
import { AiMutationPreview } from '../ai-mutation-preview.entity';
import { previewTarget } from '../mutation/ai-preview-target';

/**
 * The target of an approval card, built the same way by every operation: the record's id from the
 * preview, its reference and its title from the values read before the change, as strings only.
 */
function preview(overrides: Partial<AiMutationPreview>): AiMutationPreview {
  return {
    id: 'preview-1',
    tool_name: 'update_task_status',
    status: 'pending',
    target_entity_type: 'tasks',
    target_entity_id: null,
    mutation_input: {},
    current_values: null,
    error_message: null,
    ...overrides,
  } as AiMutationPreview;
}

function testNoCurrentValue() {
  assert.deepEqual(previewTarget(preview({}), 'tasks'), {
    entity_type: 'tasks',
    entity_id: null,
    ref: null,
    title: null,
  });
}

function testStringsKept() {
  assert.deepEqual(
    previewTarget(
      preview({
        target_entity_id: 'task-1',
        current_values: { target_ref: 'T-4', target_title: 'Refroidir la salle' },
      }),
      'tasks',
    ),
    { entity_type: 'tasks', entity_id: 'task-1', ref: 'T-4', title: 'Refroidir la salle' },
  );
}

function testValueThatIsNotAStringIsNull() {
  const target = previewTarget(
    preview({
      target_entity_id: 'incident-1',
      current_values: { target_ref: 7, target_title: { label: 'Perte de froid' } },
    }),
    'incidents',
  );
  assert.equal(target.entity_type, 'incidents');
  assert.equal(target.entity_id, 'incident-1');
  assert.equal(target.ref, null);
  assert.equal(target.title, null);
}

testNoCurrentValue();
testStringsKept();
testValueThatIsNotAStringIsNull();
console.log('ai-preview-target.spec: ok');