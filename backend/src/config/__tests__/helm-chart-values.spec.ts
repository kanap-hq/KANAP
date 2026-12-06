import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ENV_REGISTRY, findEnvVariable } from '../env-registry';
import { backendPath } from '../../common/__tests__/backend-root';

// The values of the Kubernetes chart (infra/helm/kadratis/values.yaml) against the registry of
// environment variables: each required variable has its own entry, under `secrets` when its value
// is a secret or holds credentials, under `config` otherwise. No database.

const VALUES_FILE = 'infra/helm/kadratis/values.yaml';
const values = fs.readFileSync(path.join(path.dirname(backendPath()), VALUES_FILE), 'utf8');

/** The keys written directly under a top-level block of the values file (`config:`, `env:`). */
function blockKeys(block: string): string[] {
  const lines = values.split('\n');
  const start = lines.findIndex((line) => line === `${block}:` || line === `${block}: {}`);
  assert.ok(start >= 0, `${VALUES_FILE} has no top-level ${block}: block`);
  const keys: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^[^\s#]/.test(line)) break;
    const key = /^ {2}([A-Za-z0-9_]+):/.exec(line)?.[1];
    if (key) keys.push(key);
  }
  return keys;
}

function testRequiredVariables() {
  const required = ENV_REGISTRY.filter((variable) => variable.required);
  const expected = {
    secrets: required.filter((v) => v.secret || v.credentialsInValue).map((v) => v.name).sort(),
    config: required.filter((v) => !v.secret && !v.credentialsInValue).map((v) => v.name).sort(),
  };
  for (const block of ['config', 'secrets'] as const) {
    assert.deepEqual(blockKeys(block).sort(), expected[block], `${VALUES_FILE}, ${block}: one entry per required variable of env-registry.ts`);
  }
}

function testFreeTableNames() {
  for (const block of ['env', 'secretEnv']) {
    const unknown = blockKeys(block).filter((name) => !findEnvVariable(name));
    assert.deepEqual(unknown, [], `${VALUES_FILE}, ${block}: names that env-registry.ts does not know`);
  }
}

function run(): void {
  const failures: string[] = [];
  for (const test of [testRequiredVariables, testFreeTableNames]) {
    try {
      test();
    } catch (error) {
      failures.push(`${test.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failures.length) {
    console.error(failures.join('\n\n'));
    throw new Error(`helm-chart-values.spec: ${failures.length} failing`);
  }
  console.log('helm-chart-values.spec: ok');
}

run();
