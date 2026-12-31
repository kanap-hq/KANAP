import 'reflect-metadata';
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { DataSource, type QueryRunner } from 'typeorm';

// The real application for the specs of the types of software: an application, its deployments and its
// software are written by several services at once. Files stay in memory, nothing is sent.

export type Space = { tenantId: string; userId: string };
export type Harness = {
  close(): Promise<void>;
  get(type: any): any;
  objects: Map<string, Buffer>;
  /** One workspace, in a transaction that is rolled back. */
  inSpace(test: (runner: QueryRunner, space: Space) => Promise<void>): Promise<void>;
};

export async function one(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  return String((await runner.query(sql, params))[0].id);
}

export async function seedSpace(runner: QueryRunner, seedAssets: (manager: any, tenantId: string) => Promise<unknown>): Promise<Space> {
  const tenantId = randomUUID();
  const tag = tenantId.slice(0, 8);
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{"reporting_currency":"EUR"}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `software-${tag}`, `Software ${tag}`]);
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const role = await one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Member') RETURNING id`, [tenantId]);
  const userId = await one(runner, `INSERT INTO users (tenant_id, email, role_id) VALUES ($1, $2, $3) RETURNING id`, [tenantId, `member-${tag}@example.invalid`, role]);
  await seedAssets(runner.manager, tenantId);
  return { tenantId, userId };
}

export async function boot(): Promise<Harness> {
  // The storage is replaced below, but its service wants an address to start. The CI gives none.
  process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
  process.env.S3_BUCKET ||= 'none';
  const { NestFactory } = require('@nestjs/core');
  const { AppModule } = require('../../app.module');
  const { StorageService } = require('../../common/storage/storage.service');
  const { seedManagedDocsKnowledgeAssets } = require('../../knowledge/integrated-document-seed');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  const get = (type: any) => app.get(type, { strict: false });
  const objects = new Map<string, Buffer>();
  Object.assign(get(StorageService), {
    async putObject({ key, body }: { key: string; body: Buffer | Readable }) {
      const chunks: Buffer[] = [];
      if (Buffer.isBuffer(body)) chunks.push(body);
      else for await (const chunk of body) chunks.push(Buffer.from(chunk));
      objects.set(key, Buffer.concat(chunks));
    },
    async headObject(key: string) { return objects.has(key) ? { contentLength: objects.get(key)!.length } : null; },
    async getObjectStream(key: string) {
      if (!objects.has(key)) throw new Error('NoSuchKey');
      return { stream: Readable.from([objects.get(key)!]), contentType: 'text/plain', contentLength: objects.get(key)!.length };
    },
    async deleteObject(key: string) { objects.delete(key); },
  });
  const dataSource: DataSource = app.get(DataSource);
  return {
    close: () => app.close(),
    get,
    objects,
    async inSpace(test) {
      const runner = dataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        await test(runner, await seedSpace(runner, seedManagedDocsKnowledgeAssets));
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
        objects.clear();
      }
    },
  };
}

export async function runOn(name: string, tests: Array<[string, (harness: Harness) => Promise<void>]>): Promise<void> {
  const harness = await boot();
  const failures: string[] = [];
  try {
    for (const [label, test] of tests) {
      try {
        await test(harness);
        console.log(`ok - ${label}`);
      } catch (error) {
        failures.push(`${label}: ${(error as Error).stack ?? (error as Error).message}`);
        console.log(`not ok - ${label}`);
      }
    }
  } finally {
    await harness.close();
  }
  if (failures.length) {
    console.error(failures.join('\n\n'));
    process.exit(1);
  }
  console.log(`${name}: ok`);
  process.exit(0);
}

export async function server(runner: QueryRunner, tenantId: string, name: string, environment = 'prod', cluster = false): Promise<string> {
  return one(runner, `INSERT INTO assets (tenant_id, name, kind, environment, is_cluster) VALUES ($1, $2, 'vm', $3, $4) RETURNING id`, [tenantId, name, environment, cluster]);
}

let numbers = 100;
export async function software(runner: QueryRunner, tenantId: string, name: string, values: Record<string, unknown> = {}): Promise<string> {
  const all = { tenant_id: tenantId, item_number: ++numbers, name, ...values };
  return one(runner, `INSERT INTO technologies (${Object.keys(all).join(', ')}) VALUES (${Object.keys(all).map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, Object.values(all));
}

export async function application(runner: QueryRunner, tenantId: string, name: string, values: Record<string, unknown> = {}): Promise<string> {
  const all = { tenant_id: tenantId, name, status: 'enabled', lifecycle: 'active', ...values };
  return one(runner, `INSERT INTO applications (${Object.keys(all).join(', ')}) VALUES (${Object.keys(all).map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, Object.values(all));
}

export async function version(runner: QueryRunner, tenantId: string, softwareId: string, label: string, end: string | null = null): Promise<string> {
  return one(runner, `INSERT INTO technology_versions (tenant_id, technology_id, label, standard_support_end) VALUES ($1, $2, $3, $4) RETURNING id`, [tenantId, softwareId, label, end]);
}

export async function install(runner: QueryRunner, tenantId: string, assetId: string, softwareId: string, versionId: string | null, number: string | null = null): Promise<string> {
  return one(runner, `INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, installed_version, source) VALUES ($1, $2, $3, $4, $5, 'manual') RETURNING id`,
    [tenantId, assetId, softwareId, versionId, number]);
}

export async function track(runner: QueryRunner, tenantId: string, applicationId: string, softwareId: string, versionId: string | null = null): Promise<string> {
  return one(runner, `INSERT INTO application_technologies (tenant_id, application_id, technology_id, technology_version_id) VALUES ($1, $2, $3, $4) RETURNING id`, [tenantId, applicationId, softwareId, versionId]);
}

/** A deployment of the application on these servers. */
export async function deploy(runner: QueryRunner, tenantId: string, applicationId: string, environment: string, servers: string[]): Promise<string> {
  const instance = await one(runner, `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id`, [tenantId, applicationId, environment]);
  for (const id of servers) await runner.query(`INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) VALUES ($1, $2, $3, 'app')`, [tenantId, instance, id]);
  return instance;
}

/** A vulnerability of this version, open or decided. */
export async function vulnerability(runner: QueryRunner, tenantId: string, softwareId: string, versionId: string, cve: string, state = 'to_review'): Promise<void> {
  await runner.query(
    `INSERT INTO vulnerability_cves (cve_id, summary, cvss_score, severity, cvss_version, published_at, nvd_status) VALUES ($1, 'A flaw', 9.8, 'critical', '3.1', now(), 'Analyzed') ON CONFLICT DO NOTHING`, [cve]);
  await runner.query(
    `INSERT INTO technology_vulnerabilities (tenant_id, technology_id, technology_version_id, cve_id, match_basis, state, note, detected_at) VALUES ($1, $2, $3, $4, 'version_in_range', $5, 'Seen by the team', now())`,
    [tenantId, softwareId, versionId, cve, state]);
}
