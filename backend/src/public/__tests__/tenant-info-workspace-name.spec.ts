import * as assert from 'node:assert/strict';
import 'reflect-metadata';
import { PublicController } from '../public.controller';

/**
 * `GET /public/tenant-info` tells the header and the sign-in page, before anyone signs in, whether
 * the workspace shows its name in place of a logo (`useWorkspaceName`): only when it was chosen, a
 * stored `true`. Every other value, or none (workspaces from before the choice existed), keeps the logo.
 */

function infoFor(branding: unknown): Promise<any> {
  const instance = Object.create(PublicController.prototype) as PublicController;
  (instance as any).tenants = { findById: async () => ({ name: 'Acme', branding }) };
  return instance.tenantInfo({ tenant: { id: 't1', slug: 'acme' } });
}

async function main() {
  assert.equal((await infoFor({ use_workspace_name: true })).useWorkspaceName, true, 'chosen');
  assert.equal((await infoFor({ use_workspace_name: false })).useWorkspaceName, false, 'not chosen');
  assert.equal((await infoFor({ logo_version: 0, use_logo_in_dark: true })).useWorkspaceName, false, 'a workspace from before the choice');
  assert.equal((await infoFor({ use_workspace_name: 'true' })).useWorkspaceName, false, 'only a stored true counts');
  assert.equal((await infoFor(null)).useWorkspaceName, false, 'no branding at all');
  console.log('tenant-info-workspace-name.spec: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
