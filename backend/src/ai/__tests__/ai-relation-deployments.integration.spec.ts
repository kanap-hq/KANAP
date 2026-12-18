// @database-spec
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, EntityManager } from 'typeorm';

// The assistant writes an application's deployments as the Deployments tab does, through its
// service (`AppInstancesService`), after a card the person approves:
// - a creation, a change to notes and a deletion write the row the screen writes,
//   with the screen's audit row, by the card (`ai_chat`, the preview id), in the application's History;
// - the card names the deployment by its environment and each field it changes;
// - the service's refusals reach the card: an environment already taken, a deployment still used
//   by a server; nothing is written by the preview itself;
// - the Member level on applications is needed, as on the screen;
// - a deployment changed on the screen between the card and its approval: the approval waits for
//   the screen, then refuses;
// - a server assignment names its deployment by its id.
// The AI surface checks are not under test: stubbed open.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-at-least-32-characters';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-relation-deployments-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

const FULL = { applications: 'admin', infrastructure: 'admin', ai_chat: 'member' } as const;
const READER = { applications: 'reader', infrastructure: 'admin', ai_chat: 'member' } as const;

/** A deployment row as the screen reads it, without its ids and dates. */
const ROW_COLUMNS = 'environment, lifecycle, sso_enabled, mfa_supported, base_url, region, zone, notes, status';

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-relation-deployments.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiMutationPreviewService } = require('../ai-mutation-preview.service');
  const { AiPolicyService } = require('../ai-policy.service');
  const { AppInstancesService } = require('../../app-instances/app-instances.service');
  const { RecordHistoryService } = require('../../audit/record-history.service');
  const { purgeTenantTables } = require('../../admin/tenants/tenant-data-purge');
  const { TENANT_PURGE_TABLES } = require('../../admin/tenants/tenant-purge.inventory');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  app.get(AiPolicyService).assertSurfaceAccess = async () => undefined;
  const dataSource = app.get(DataSource);
  const previews: any = app.get(AiMutationPreviewService);
  const deployments: any = app.get(AppInstancesService);
  const tenantId = randomUUID();

  /** One transaction of the tenant on its own connection, committed when `fn` resolves. */
  const inTenant = async <T>(fn: (manager: EntityManager) => Promise<T>): Promise<T> => {
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
      const value = await fn(runner.manager);
      await runner.commitTransaction();
      return value;
    } catch (error) {
      await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  };
  const id = async (manager: EntityManager, sql: string, params: unknown[]): Promise<string> => (await manager.query(`${sql} RETURNING id`, params))[0].id;

  try {
    await dataSource.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenantId, `ai-deployments-${tenantId.slice(0, 8)}`, `ai-deployments-${tenantId.slice(0, 8)}`],
    );
    const seed = await inTenant(async (m) => {
      const user = async (key: string, permissions: Record<string, string>) => {
        const roleId = await id(m, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, $2)`, [tenantId, key]);
        for (const [resource, level] of Object.entries(permissions)) {
          await m.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, roleId, resource, level]);
        }
        const userId = await id(m,
          `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, $3, 'Tester', $4, 'enabled')`,
          [tenantId, `${key.toLowerCase()}-${tenantId.slice(0, 8)}@example.test`, key, roleId]);
        await m.query(`INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) VALUES ($1, $2, $3, true)`, [tenantId, userId, roleId]);
        return userId;
      };
      const writer = await user('Writer', FULL);
      const reader = await user('Reader', READER);
      const application = (name: string, ref: string) => id(m,
        `INSERT INTO applications (tenant_id, name, sequential_id, status) VALUES ($1, $2, $3, 'enabled')`, [tenantId, name, ref]);
      const appId = await application('Caisse', 'APP-1');
      const twinId = await application('Caisse bis', 'APP-2');
      const prodId = await id(m, `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod')`, [tenantId, appId]);
      const serverId = await id(m, `INSERT INTO assets (tenant_id, name, kind, environment) VALUES ($1, 'srv-caisse', 'server', 'prod')`, [tenantId]);
      return { writer, reader, appId, twinId, prodId, serverId };
    });
    const ctx = (manager: EntityManager, userId: string = seed.writer) => ({
      tenantId, userId, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const, manager, conversationId: null,
    });
    const card = (input: Record<string, unknown>, userId?: string): Promise<any> =>
      inTenant((m) => previews.createPreview(ctx(m, userId), 'update_entity_relations', { entity_type: 'applications', ref: 'APP-1', ...input }));
    const approve = (preview: any): Promise<any> => inTenant((m) => previews.executePreview(ctx(m), preview.preview_id));
    const refusal = async (fn: () => Promise<unknown>): Promise<any> => {
      const error = await fn().then(() => null, (caught: any) => caught);
      assert.ok(error, 'refused');
      return error;
    };
    const rows = (appId: string): Promise<any[]> => inTenant((m) => m.query(
      `SELECT id, ${ROW_COLUMNS} FROM app_instances WHERE tenant_id = $1 AND application_id = $2 ORDER BY environment`, [tenantId, appId]));
    const auditOf = (recordId: string): Promise<any[]> => inTenant((m) => m.query(
      `SELECT action, before_json, after_json, user_id::text, source, source_ref FROM audit_log
        WHERE tenant_id = $1 AND table_name = 'app_instances' AND record_id = $2 ORDER BY created_at, id`, [tenantId, recordId]));
    /** An audit value without what differs between two records (ids, dates). */
    const plain = (value: any) => value && Object.fromEntries(Object.entries(value)
      .filter(([key]) => !['id', 'application_id', 'created_at', 'updated_at', 'disabled_at'].includes(key)));
    const changed = (preview: any) => Object.fromEntries(Object.entries(preview.changes).map(([field, change]: [string, any]) => [field, [change.from, change.to]]));

    // A creation: the card names it, writes nothing; the approval writes the screen's row and audit row.
    const body = { environment: 'qa', base_url: 'https://qa.example.test', sso_enabled: true };
    const create = await card({ relation: 'deployments', add: [body] });
    assert.equal(create.status, 'pending');
    assert.deepEqual(changed(create), {
      environment: [null, 'QA'], lifecycle: [null, 'active'], sso_enabled: [null, 'Yes'], mfa_supported: [null, 'No'], base_url: [null, 'https://qa.example.test'],
    });
    assert.match(create.summary, /Create a deployment of application "APP-1 - Caisse" \(QA\)/);
    assert.equal((await rows(seed.appId)).length, 1, 'the card wrote no deployment');
    assert.equal((await approve(create)).status, 'executed');
    const qa = (await rows(seed.appId)).find((row: any) => row.environment === 'qa');
    assert.ok(qa, 'the deployment is created');
    // The screen's gesture on the twin application, with the same body.
    const twin: any = await inTenant((m) => deployments.create(seed.twinId, body, seed.writer, { manager: m, tenantId }));
    const [twinRow] = await rows(seed.twinId);
    assert.deepEqual(plain(qa), plain(twinRow), 'the row the screen writes');
    const [createdByKad] = await auditOf(qa.id);
    const [createdByScreen] = await auditOf(twin.id);
    assert.deepEqual(
      { ...createdByKad, after_json: plain(createdByKad.after_json), source: null, source_ref: null },
      { ...createdByScreen, after_json: plain(createdByScreen.after_json), source: null, source_ref: null },
      'the audit row the screen writes',
    );
    assert.equal(createdByKad.source, 'ai_chat');
    assert.equal(createdByKad.source_ref, create.preview_id);
    const history: any = await inTenant((m) => new RecordHistoryService().list(
      { tenantId, userId: seed.writer, isAdmin: false, permissions: FULL, manager: m }, 'applications', seed.appId, { limit: 50 }));
    assert.ok(history.items.some((item: any) => item.actor.kind === 'assistant'), 'the History tab holds the change by the assistant');
    console.log('  creation: the screen\'s row and audit row, by the card: OK');

    // The page locks the environment. Even an unoccupied destination needs the separate preview.
    for (const environment of ['test', 'prod']) {
      const error = await refusal(() => card({ relation: 'deployments', add: [{ deployment_id: qa.id, environment, notes: 'Refused' }] }));
      assert.match(error.message, /cannot change the environment of an existing deployment/);
    }
    assert.deepEqual((await rows(seed.appId)).find((row: any) => row.id === qa.id), qa);
    assert.equal((await auditOf(qa.id)).length, 1, 'a refusal leaves no update in the audit');
    const update = await card({ relation: 'deployments', add: [{ deployment_id: qa.id, notes: 'Recette' }] });
    assert.deepEqual(changed(update), { notes: [null, 'Recette'] });
    assert.equal((await approve(update)).status, 'executed');
    const edited = (await rows(seed.appId)).find((row: any) => row.id === qa.id);
    assert.equal(edited.environment, 'qa');
    assert.equal(edited.notes, 'Recette');
    const [, updated] = await auditOf(qa.id);
    assert.equal(updated.action, 'update');
    assert.equal(updated.before_json.environment, 'qa');
    assert.equal(updated.after_json.environment, 'qa');
    assert.equal(updated.after_json.notes, 'Recette');
    assert.equal(updated.source_ref, update.preview_id);
    console.log('  change: environment locked, notes audited by the card: OK');

    const duplicate = await refusal(() => card({ relation: 'deployments', add: [{ environment: 'prod' }] }));
    assert.match(duplicate.message, /Environment "prod" already exists/);
    assert.equal((await rows(seed.appId)).length, 2, 'nothing written');
    // The Member level on applications, as the screen's routes.
    const denied = await refusal(() => card({ relation: 'deployments', add: [{ environment: 'dev' }] }, seed.reader));
    assert.equal(denied.getStatus?.(), 403, denied.message);
    console.log('  refusals: environment taken, reader level: OK');

    // A server named on its deployment by the deployment's id.
    const assign = await card({ relation: 'asset_assignments', add: [{ deployment_id: seed.prodId, asset_ref: 'srv-caisse', role: 'web' }] });
    assert.equal((await approve(assign)).status, 'executed');
    const [assignment] = await inTenant((m) => m.query(
      `SELECT app_instance_id FROM app_asset_assignments WHERE tenant_id = $1 AND asset_id = $2`, [tenantId, seed.serverId]));
    assert.equal(assignment.app_instance_id, seed.prodId);
    console.log('  server assignment by deployment id: OK');

    // A deployment used by a server is not deleted: the service's refusal, at the card.
    const inUse = await refusal(() => card({ relation: 'deployments', remove: [{ deployment_id: seed.prodId }] }));
    assert.match(inUse.message, /^This shared deployment is still used by 1 server assignment\. Remove its servers/, inUse.message);
    // A deleted deployment: the card says what it takes away, the approval deletes it as the screen.
    const remove = await card({ relation: 'deployments', remove: [{ deployment_id: qa.id }] });
    // Only the deletion: no field of the deployment emptied one by one.
    assert.deepEqual(Object.keys(remove.changes), ['deployments_deleted_direct'], JSON.stringify(remove.changes));
    assert.deepEqual(changed(remove).deployments_deleted_direct, ['QA', null]);
    assert.equal((await approve(remove)).status, 'executed');
    assert.ok(!(await rows(seed.appId)).some((row: any) => row.id === qa.id), 'the deployment is deleted');
    const deleted = (await auditOf(qa.id)).at(-1);
    assert.equal(deleted.action, 'delete');
    assert.equal(deleted.source_ref, remove.preview_id);
    console.log('  deletion: refused while used, else audited by the card: OK');

    // Changed on the screen between the card and its approval: the approval waits for the screen's
    // transaction, then finds the deployment changed and refuses; the screen's change stays.
    const late = await card({ relation: 'deployments', add: [{ deployment_id: seed.prodId, notes: 'Par Kad' }] });
    let settled = false;
    let approval: Promise<any> | null = null;
    await inTenant(async (m) => {
      await deployments.update(seed.prodId, { notes: 'Par l\'écran' }, seed.writer, { manager: m, tenantId });
      approval = approve(late);
      approval.then(() => { settled = true; }, () => { settled = true; });
      await new Promise((resolve) => setTimeout(resolve, 400));
      assert.equal(settled, false, 'the approval waits for the screen to commit');
    });
    const outcome = await (approval as unknown as Promise<any>);
    assert.equal(outcome.status, 'failed');
    assert.match(String(outcome.error_message), /changed after the preview/);
    const prod = (await rows(seed.appId)).find((row: any) => row.id === seed.prodId);
    assert.equal(prod.notes, 'Par l\'écran');
    assert.ok(!(await auditOf(seed.prodId)).some((row: any) => row.source_ref === late.preview_id), 'no audit row by the refused card');
    console.log('  changed since the card: refused after the screen commits: OK');
    console.log('ai-relation-deployments.integration.spec: ok');
  } finally {
    await inTenant((m) => purgeTenantTables(m, TENANT_PURGE_TABLES)).catch((error) => console.error(`could not purge ${tenantId}:`, error));
    await dataSource.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]).catch((error) => console.error(`could not delete ${tenantId}:`, error));
    await app.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
