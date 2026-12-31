import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { NestFactory } from '@nestjs/core';

// The input schema of every tool, as the application registers them, goes through the validator the
// dispatcher compiles before it reads a call: a schema it cannot compile refuses every call of its
// tool, whatever the arguments, and only the running application shows it. The same schema goes to
// the model's provider: `nullable` stands beside a `type` there too.
// @database-spec: the application context opens the data source.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-tool-input-schemas-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

function nullableWithoutType(value: unknown, path = ''): string[] {
  if (!value || typeof value !== 'object') return [];
  const record = value as Record<string, unknown>;
  return [
    ...(record.nullable === true && record.type === undefined ? [path || '/'] : []),
    ...Object.entries(record).flatMap(([key, entry]) => nullableWithoutType(entry, `${path}/${key}`)),
  ];
}

async function run() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-tool-input-schemas.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiMutationOperationRegistry } = require('../mutation/ai-mutation-operation.registry');
  const { AiCapabilityDispatcherService } = require('../control-plane/dispatcher/ai-capability-dispatcher.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  try {
    const registry = app.get(AiToolRegistry);
    const dispatcher: any = app.get(AiCapabilityDispatcherService);
    const schemas = registry.toToolJsonSchemas(registry.listRegisteredTools());
    const names = new Set(schemas.map((schema: any) => schema.name));
    const operations = app.get(AiMutationOperationRegistry).listOperations().map((operation: any) => operation.toolName);
    assert.ok(operations.length > 0);
    assert.deepEqual(operations.filter((name: string) => !names.has(name)), [], 'every write operation is a registered tool');

    const refused = schemas.flatMap(({ name, parameters }: any) => {
      const paths = nullableWithoutType(parameters).map((path) => `${name}: nullable without type at ${path}`);
      try {
        dispatcher.validatorFor({ name, version: '1.0.0', input_schema: parameters });
      } catch (error: any) {
        return [`${name}: ${error.message}`, ...paths];
      }
      return paths;
    });
    assert.deepEqual(refused, []);
    console.log(`  the input schemas of ${schemas.length} tools compile, ${operations.length} write operations included: OK`);
  } finally {
    await app.close();
  }
  console.log('ai-tool-input-schemas.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
