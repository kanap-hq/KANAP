import * as assert from 'node:assert/strict';
import 'reflect-metadata';
import { PublicController } from '../public.controller';
import { Features } from '../../config/features';
import { ENTRA_INSTALLATION_DOMAIN } from '../../installation/entra-installation-settings.domain';
import { installationSettingsSnapshot } from '../../installation/installation-settings.snapshot';

/**
 * `GET /public/tenant-info` tells the sign-in page whether "Sign in with Microsoft" works for the
 * workspace (`microsoftSignIn`): only when the installation has Microsoft sign-in and the workspace
 * is connected to a directory. Nothing more about the connection: no directory id, no name.
 */

function controller(tenantRow: Record<string, unknown>) {
  const instance = Object.create(PublicController.prototype) as PublicController;
  (instance as any).tenants = { findById: async () => ({ name: 'Acme', branding: {}, ...tenantRow }) };
  return instance;
}

const CONNECTED = { sso_provider: 'entra', sso_enabled: true, entra_tenant_id: 'directory-id', entra_metadata: { display_name: 'Acme directory' } };
const NOT_CONNECTED = { sso_provider: 'none', sso_enabled: false, entra_tenant_id: null, entra_metadata: null };

async function infoFor(tenantRow: Record<string, unknown>, featureOn: boolean): Promise<any> {
  const flags = Features as { ENTRA_SSO: boolean };
  const previous = flags.ENTRA_SSO;
  flags.ENTRA_SSO = featureOn;
  try {
    return await controller(tenantRow).tenantInfo({ tenant: { id: 't1', slug: 'acme' } });
  } finally {
    flags.ENTRA_SSO = previous;
  }
}

async function main() {
  const connected = await infoFor(CONNECTED, true);
  assert.equal(connected.microsoftSignIn, true, 'a connected workspace');
  assert.equal(JSON.stringify(connected).includes('directory-id'), false, 'the directory id is not given');
  assert.equal(JSON.stringify(connected).includes('Acme directory'), false, 'nor its name');

  assert.equal((await infoFor(NOT_CONNECTED, true)).microsoftSignIn, false, 'a workspace not connected');
  assert.equal((await infoFor(CONNECTED, false)).microsoftSignIn, false, 'an installation without Microsoft sign-in');

  // The application saved on the installation's Authentication page turns the button on without a
  // restart, as the snapshot of the process follows it; removed, the button goes.
  for (const name of ['ENTRA_CLIENT_ID', 'ENTRA_CLIENT_SECRET', 'ENTRA_AUTHORITY', 'ENTRA_REDIRECT_URI']) delete process.env[name];
  // On site: in the cloud a stored application is ignored, and the button stays off.
  process.env.DEPLOYMENT_MODE = 'single-tenant';
  const apply = (row: Record<string, unknown> | null) => {
    installationSettingsSnapshot.setRow('entra', row);
    installationSettingsSnapshot.applyFeatures(ENTRA_INSTALLATION_DOMAIN, Features as unknown as Record<string, unknown>);
  };
  apply({
    client_id: 'screen-id', client_secret: 'screen-secret', authority: 'https://login.microsoftonline.com/organizations',
    redirect_uri: 'https://kadratis.example.com/api/auth/entra/callback',
  });
  assert.equal((await controller(CONNECTED).tenantInfo({ tenant: { id: 't1', slug: 'acme' } })).microsoftSignIn, true, 'saved on the screen');
  apply({ client_id: 'screen-id', client_secret: null, authority: 'https://login.microsoftonline.com/organizations', redirect_uri: 'https://kadratis.example.com/cb' });
  assert.equal((await controller(CONNECTED).tenantInfo({ tenant: { id: 't1', slug: 'acme' } })).microsoftSignIn, false, 'an application without its secret');
  process.env.DEPLOYMENT_MODE = 'multi-tenant';
  apply({
    client_id: 'screen-id', client_secret: 'screen-secret', authority: 'https://login.microsoftonline.com/organizations',
    redirect_uri: 'https://kadratis.example.com/api/auth/entra/callback',
  });
  assert.equal((await controller(CONNECTED).tenantInfo({ tenant: { id: 't1', slug: 'acme' } })).microsoftSignIn, false, 'a row stored in the cloud');
  console.log('tenant-info-microsoft-sign-in.spec: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
