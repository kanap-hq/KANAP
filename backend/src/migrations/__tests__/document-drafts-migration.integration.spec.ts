// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { DocumentDrafts1856780000000 as Migration } from '../1856780000000-document-drafts';

const migration = new Migration();
const code = (expected: string) => (error: any) => (error.driverError ?? error).code === expected;

/** Twice is once and rewrites nothing; the way back removes what the previous schema cannot hold, under forced policies. */
async function run(runner: QueryRunner) {
  const tenantId = await seedTenant(runner, 'document-drafts');
  const [library] = await runner.query(
    `INSERT INTO document_libraries (tenant_id, name, slug) VALUES ($1, 'Drafts', 'drafts-spec') RETURNING id`, [tenantId],
  );
  const [document] = await runner.query(
    `INSERT INTO documents (tenant_id, library_id, title, item_number, status) VALUES ($1, $2, 'Drafts', 1, 'published') RETURNING id`,
    [tenantId, library.id],
  );
  const version = (number: number | null) => runner.query(
    `INSERT INTO document_versions (tenant_id, document_id, version_number, title, content_markdown, content_plain) VALUES ($1, $2, $3, 'v', '', '')`,
    [tenantId, document.id, number],
  );
  const draft = () => runner.query('INSERT INTO document_drafts (tenant_id, document_id, title) VALUES ($1, $2, $3)', [tenantId, document.id, 'Draft']);
  const review = (status: string) => runner.query(
    'INSERT INTO document_workflows (id, tenant_id, document_id, status, requested_revision) VALUES ($1, $2, $3, $4, 1)',
    [randomUUID(), tenantId, document.id, status],
  );
  const numbers = async () => (await runner.query(
    'SELECT version_number AS n FROM document_versions WHERE tenant_id = $1 ORDER BY 1 NULLS LAST', [tenantId],
  )).map((row: any) => row.n);
  const reviews = async () => (await runner.query(
    'SELECT status FROM document_workflows WHERE tenant_id = $1 ORDER BY 1', [tenantId],
  )).map((row: any) => row.status);
  const forced = async () => (await runner.query(
    `SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relrowsecurity AND relforcerowsecurity
        AND relname IN ('document_drafts', 'document_versions', 'document_workflows') ORDER BY 1`,
  )).map((row: any) => row.relname);
  const asMigrations = async (way: 'up' | 'down') => {
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    try { await migration[way](runner); } finally { await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]); }
  };

  await asMigrations('up');
  await version(1);
  await version(null);
  await version(null);
  await draft();
  await assert.rejects(underSavepoint(runner, draft), code('23505'), 'one draft per document');
  await review('approved');
  await review('reviewed');
  await asMigrations('up');
  assert.deepEqual(await numbers(), [1, null, null], 'run again, it touches no row');
  assert.equal((await runner.query('SELECT 1 FROM document_drafts WHERE tenant_id = $1', [tenantId])).length, 1);
  assert.deepEqual(await forced(), ['document_drafts', 'document_versions', 'document_workflows']);

  await asMigrations('down');
  assert.deepEqual(await numbers(), [1], 'the automatic versions go');
  assert.deepEqual(await reviews(), ['approved', 'cancelled']);
  assert.deepEqual(await forced(), ['document_versions', 'document_workflows'], 'the policies are forced again');
  await assert.rejects(underSavepoint(runner, () => version(null)), code('23502'));
  await assert.rejects(underSavepoint(runner, () => review('reviewed')), code('23514'));

  await asMigrations('up');
  await version(null);
  await draft();
  await review('reviewed');
}

void runSpecs('document-drafts-migration.integration.spec', [
  ['up twice, down, up', () => inRolledBackTransaction(run)],
]);
