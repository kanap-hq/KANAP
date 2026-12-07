import { AiModelConfigService } from '../ai-model-config.service';
import { expectCodedRefusal } from '../../common/__tests__/coded-refusal';

// An AI model name the workspace already has (its unique index) is refused with a code and the
// name, which the AI models screen words in its language. The repository is an in-memory
// stand-in: no database.

async function testNameTaken() {
  const svc: any = Object.create(AiModelConfigService.prototype);
  const taken = Object.assign(new Error('duplicate key value violates unique constraint'), {
    code: '23505',
    constraint: 'uq_ai_model_configs_tenant_name',
  });
  const repo = { save: async () => { throw taken; } };
  await expectCodedRefusal({
    status: 409, code: 'AI_MODEL_NAME_TAKEN', message: 'An AI model with this name already exists.', params: { name: 'Haiku' },
  }, () => svc.saveHandlingConflicts(repo, { name: 'Haiku' }));
}

testNameTaken().then(() => {
  console.log('ai-model-name-taken.spec: ok');
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
