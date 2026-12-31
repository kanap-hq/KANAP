import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { ForbiddenException, RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { ENV_REGISTRY, EnvMode, EnvVariable } from '../../config/env-registry';
import { Features } from '../../config/features';
import { RESERVED_TO_UNSCOPED_DATA_ACCESS_KEY } from '../../data-access/reserved-operations';
import { User } from '../../users/user.entity';
import { ConfigurationFileState, configurationFileState, withoutCredentials } from '../configuration-file';
import { InstallationAdminGuard } from '../installation-admin.guard';
import { INSTALLATION_DOMAINS } from '../installation-domains';
import { ResolvedDomain, resolveDomain } from '../installation-settings';
import { InstallationSettingsController } from '../installation-settings.controller';

// The configuration file page (configuration-file.ts), without a database:
// - no value of a secret, of an address with credentials, of a family or of a secret entered on
//   the screen leaves the server, on every variable of the registry and in both modes, whatever
//   the form of the value; in the other values the user and password of an address are hidden;
// - only variables of the registry, in its order, of the mode of the installation; operator
//   variables, and a former name only while the file sets it;
// - the three origins: the file, the screen, the default;
// - the route: GET, behind the installation operator's guard, closed to an organisation
//   administrator of the cloud and to a person without the Administrator role on site.

const STARTED_AT = Date.UTC(2026, 10, 30, 8, 15);
const DEPLOYMENT: Record<EnvMode, string> = { onprem: 'single-tenant', cloud: 'multi-tenant' };

function resolvedFor(env: NodeJS.ProcessEnv, rows: Record<string, Record<string, unknown>> = {}): Map<string, ResolvedDomain> {
  return new Map(INSTALLATION_DOMAINS.map((domain) => [domain.name, resolveDomain(domain, rows[domain.name] ?? null, env)] as const));
}

function stateOf(mode: EnvMode, env: NodeJS.ProcessEnv, rows: Record<string, Record<string, unknown>> = {}): ConfigurationFileState {
  const full = { ...env, DEPLOYMENT_MODE: DEPLOYMENT[mode] };
  return configurationFileState({ env: full, mode, resolved: resolvedFor(full, rows), startedAt: STARTED_AT });
}

const isMaskedByTheRegistry = (variable: EnvVariable) => variable.secret || variable.credentialsInValue || variable.family;

/** A name the family stands for (`KANAP_TENANT_*` → `KANAP_TENANT_X7`). */
const familyMember = (variable: EnvVariable, tag: string) => variable.name.replace(/\*/g, `X${tag}`);

/** Values of unexpected forms, each carrying `tag` in its user and password, `host` after its last `@`. */
const FORMS: ReadonlyArray<(tag: string, host: string) => string> = [
  (tag, host) => `postgres://u${tag}:p${tag}@${host}:5432/kanap?sslmode=require`,
  (tag, host) => `u${tag}:p${tag}@${host}`,
  (tag, host) => `https://u${tag}:p w${tag}@${host}/x`,
  (tag, host) => `https:\\\\u${tag}:p${tag}@${host}`,
  (tag, host) => `https://u${tag}:p/${tag}@${host}`,
  (tag, host) => `  postgres://u${tag}:p${tag}@a@${host}  `,
  (tag, host) => `https://a.internal,https://u${tag}:p${tag}@${host}`,
  (tag, host) => `{"user":"u${tag}","password":"p${tag}","host":"${host}"}`,
];

/** The variables of the installation settings that are not text: the file value is read, not shown as written. */
const READ_AS_TYPED = new Set(INSTALLATION_DOMAINS.flatMap((domain) => domain.settings)
  .filter((setting) => setting.type !== 'string' && setting.type !== 'secret')
  .flatMap((setting) => [setting.env, ...(setting.aliases ?? [])]));

function testNoSecretLeaves() {
  for (const mode of ['onprem', 'cloud'] as const) {
    for (const [formIndex, form] of FORMS.entries()) {
      const env: NodeJS.ProcessEnv = {};
      const tags = new Map<string, { tag: string; host: string }>();
      ENV_REGISTRY.forEach((variable, index) => {
        if (variable.name === 'DEPLOYMENT_MODE') return;
        const marks = { tag: `Z${formIndex}V${index}Q`, host: `h${formIndex}v${index}w.internal` };
        tags.set(variable.name, marks);
        env[variable.family ? familyMember(variable, marks.tag) : variable.name] = form(marks.tag, marks.host);
      });
      // Secrets entered on the screen, stored for the installation (decrypted in the snapshot).
      const rows = {
        ai: { web_search_api_key: 'screen-brave-ZSCREEN1Q' },
        email: { smtp_password: 'screen-smtp-ZSCREEN2Q', resend_api_key: 'screen-resend-ZSCREEN3Q' },
        entra: { client_secret: 'screen-entra-ZSCREEN4Q' },
      };
      const state = stateOf(mode, env, rows);
      const json = JSON.stringify(state);
      const credentialsBeforeAt = form('', '').includes('@');
      for (const variable of ENV_REGISTRY) {
        const marks = tags.get(variable.name);
        if (!marks) continue;
        if (isMaskedByTheRegistry(variable)) {
          // A masked value: nothing of it, not even its host or a family member's name.
          assert.ok(!json.includes(marks.tag) && !json.includes(marks.host), `${mode}, form ${formIndex}: nothing of ${variable.name} leaves`);
        } else if (credentialsBeforeAt) {
          // Another value: what comes before its last @ never leaves.
          assert.ok(!json.includes(marks.tag), `${mode}, form ${formIndex}: nothing of ${variable.name} before its @ leaves`);
        }
      }
      for (const variable of state.variables) {
        const entry = ENV_REGISTRY.find((candidate) => candidate.name === variable.name)!;
        if (!isMaskedByTheRegistry(entry)) continue;
        assert.deepEqual([variable.masked, variable.value, variable.default, variable.default_text], [true, null, null, null], `${mode}: ${variable.name} only says whether it is set`);
        assert.equal(variable.source, 'file', `${mode}: ${variable.name} is said set`);
      }
      const masked = state.variables.filter((variable) => variable.masked).map((variable) => variable.name);
      assert.ok(masked.includes('DATABASE_URL') && masked.includes('JWT_SECRET'), `${mode}: the database address and the token key are masked`);
      assert.ok(masked.includes('AWS_ACCESS_KEY_ID') && masked.includes('AWS_SECRET_ACCESS_KEY'), `${mode}: both halves of the storage credentials are masked`);
      for (const secret of ['ZSCREEN1Q', 'ZSCREEN2Q', 'ZSCREEN3Q', 'ZSCREEN4Q']) assert.ok(!json.includes(secret), `${mode}: a secret entered on the screen never leaves`);
    }

    // Plain values: every masked variable says only whether it is set, the others show theirs.
    const env: NodeJS.ProcessEnv = {};
    ENV_REGISTRY.forEach((variable, index) => {
      if (variable.name !== 'DEPLOYMENT_MODE') env[variable.family ? familyMember(variable, `${index}`) : variable.name] = `plain-Z${index}Q`;
    });
    const state = stateOf(mode, env);
    const json = JSON.stringify(state);
    ENV_REGISTRY.forEach((variable, index) => {
      const shown = state.variables.find((candidate) => candidate.name === variable.name);
      if (isMaskedByTheRegistry(variable)) {
        assert.ok(!json.includes(`plain-Z${index}Q`), `${mode}: the value of ${variable.name} never leaves`);
        if (shown) assert.equal(shown.source, 'file', `${mode}: ${variable.name} is said set`);
      } else if (shown && variable.name !== 'DEPLOYMENT_MODE' && !READ_AS_TYPED.has(variable.name)) {
        assert.equal(shown.value, `plain-Z${index}Q`, `${mode}: the value of ${variable.name} is shown`);
      }
    });
  }

}

function testAnAddressShowsItsOriginOnly() {
  const env: NodeJS.ProcessEnv = {
    KEV_FEED_URL: 'https://mirror.example.com/kev.json?token=ZLEAK1Q',
    CVE_LIST_EXPORT_URL: 'https://bucket.s3.example.com/cve.zip?X-Amz-Credential=ZLEAK2Q&X-Amz-Signature=ZLEAK3Q',
    WB_CSV_URL: 'https://api.example.com/csv?format=csv&apikey=ZLEAK4Q',
    EPSS_FEED_URL: 'https://mirror.example.com/ZLEAK5Q/epss.csv.gz',
    CORS_ORIGINS: 'https://a.example.com/x?k=ZLEAK6Q, https://b.example.com:8443/y',
    S3_ENDPOINT: 'ZLEAK7Q@s3.internal:9000',
    ENDOFLIFE_API_BASE_URL: 'see https://mirror.example.com/?t=ZLEAK8Q',
    NVD_API_BASE_URL: 'https:\\\\mirror.example.com\\ZLEAK9Q',
    EUVD_BASE_URL: 'https://user:1234/ZLEAK10Q@mirror.example.com',
    CVE_LIST_RELEASES_URL: 'https://[ZLEAK11Q',
    APP_BASE_URL: 'https://kadratis.example.com',
    S3_BUCKET: 'files',
    JWT_LEGACY_ACCESS_TOKEN_DEADLINE: '2026-01-01T00:00:00Z',
  };
  const state = stateOf('onprem', env);
  assert.ok(!JSON.stringify(state).includes('ZLEAK'), 'no key, signature or token of an address leaves');
  const value = (name: string) => state.variables.find((variable) => variable.name === name)!.value;
  assert.equal(value('KEV_FEED_URL'), 'https://mirror.example.com');
  assert.equal(value('CVE_LIST_EXPORT_URL'), 'https://bucket.s3.example.com');
  assert.equal(value('WB_CSV_URL'), 'https://api.example.com');
  assert.equal(value('EPSS_FEED_URL'), 'https://mirror.example.com');
  assert.equal(value('CORS_ORIGINS'), 'https://a.example.com, https://b.example.com:8443', 'a list, element by element');
  assert.equal(value('S3_ENDPOINT'), '***', 'an address without a scheme carrying @');
  assert.equal(value('ENDOFLIFE_API_BASE_URL'), '***', 'an address inside a text');
  assert.equal(value('NVD_API_BASE_URL'), 'https://mirror.example.com', 'a form the parser still reads');
  assert.equal(value('EUVD_BASE_URL'), '***', 'a user the parser would read as the host');
  assert.equal(value('CVE_LIST_RELEASES_URL'), '***', 'an address that cannot be read');
  assert.equal(value('APP_BASE_URL'), 'https://kadratis.example.com');
  assert.equal(value('S3_BUCKET'), 'files');
  assert.equal(value('JWT_LEGACY_ACCESS_TOKEN_DEADLINE'), '2026-01-01T00:00:00Z');
  assert.equal(withoutCredentials('postgres://db.internal:5432/kanap?password=ZLEAK12Q'), 'postgres://db.internal:5432');
}

function testATextThatIsNotAnAddressIsLeftAsItIs() {
  const onprem = stateOf('onprem', {
    SMTP_FROM: '"IT: support" <it@x.example>',
    SMTP_HOST: 'smtp.x.example',
    RESEND_FROM_EMAIL: 'Kadratis <noreply@x.example>',
    ADMIN_EMAIL: 'admin@x.example',
  });
  const value = (state: ConfigurationFileState, name: string) => state.variables.find((variable) => variable.name === name)!.value;
  assert.equal(value(onprem, 'SMTP_FROM'), '"IT: support" <it@x.example>', 'a sender with a colon in its name');
  assert.equal(value(onprem, 'RESEND_FROM_EMAIL'), 'Kadratis <noreply@x.example>');
  assert.equal(value(onprem, 'ADMIN_EMAIL'), 'admin@x.example');
  const cloud = stateOf('cloud', { PLATFORM_ADMIN_EMAILS: 'a@x.example, b@y.example', RESEND_FROM_EMAIL: '"Support, IT" <it@x.example>' });
  assert.equal(value(cloud, 'PLATFORM_ADMIN_EMAILS'), 'a@x.example, b@y.example', 'a list of addresses');
  assert.equal(value(cloud, 'RESEND_FROM_EMAIL'), '"Support, IT" <it@x.example>', 'a comma in the name');
  // An address is still not a sender.
  for (const text of ['ZT1Q@s3.internal:9000', 'u:ZT2Q@host.example', 'ZT3Q@host.example/path', 'Name <u:ZT4Q@host.example>']) {
    assert.equal(withoutCredentials(text), '***', text);
  }
}

function testOnlyTheRegistry() {
  const names = new Set(ENV_REGISTRY.map((variable) => variable.name));
  const order = ENV_REGISTRY.map((variable) => variable.name);
  const env: NodeJS.ProcessEnv = {
    HOME: '/home/ZHOME1Q',
    SOME_TOKEN: 'ZOTHER1Q',
    KANAP_TENANT_ACME_OPENAI_KEY: 'ZFAMILY1Q',
    PUBLIC_APP_URL: 'https://old.example.com',
    INTEGRATED_DOCS_TENANT_ID: 'ZTOOLING1Q',
    KANAP_WORKER_ID: '3',
    NODE_ENV: 'production',
  };
  for (const mode of ['onprem', 'cloud'] as const) {
    const state = stateOf(mode, env);
    const json = JSON.stringify(state);
    for (const marker of ['ZHOME1Q', 'ZOTHER1Q', 'ZFAMILY1Q', 'ACME', 'ZTOOLING1Q', 'SOME_TOKEN']) {
      assert.ok(!json.includes(marker), `${mode}: ${marker} is not in the answer`);
    }
    const shown = state.variables.map((variable) => variable.name);
    for (const name of shown) assert.ok(names.has(name), `${mode}: ${name} is a variable of the registry`);
    assert.deepEqual(shown, order.filter((name) => shown.includes(name)), `${mode}: in the order of the registry`);
    for (const variable of state.variables) {
      const entry = ENV_REGISTRY.find((candidate) => candidate.name === variable.name)!;
      assert.ok(entry.modes.includes(mode), `${mode}: ${variable.name} exists in the mode`);
      assert.ok(entry.kind === 'operator' || entry.kind === 'deprecated', `${mode}: ${variable.name} is set by the operator`);
    }
    assert.ok(!shown.includes('NODE_ENV') && !shown.includes('KANAP_WORKER_*') && !shown.includes('INTEGRATED_DOCS_TENANT_ID'), 'no build, internal or tooling variable');
    const family = state.variables.find((variable) => variable.name === 'KANAP_TENANT_*')!;
    assert.deepEqual([family.source, family.masked, family.value], ['file', true, null], 'a family is said set, nothing more');
    const former = state.variables.find((variable) => variable.name === 'PUBLIC_APP_URL')!;
    assert.deepEqual([former.former_name_of, former.source, former.value], ['APP_BASE_URL', 'file', 'https://old.example.com'], 'a former name the file sets');
    assert.equal(state.variables.find((variable) => variable.name === 'APP_BASE_URL')!.value, 'https://old.example.com', 'read through its former name');
    assert.ok(!stateOf(mode, {}).variables.some((variable) => variable.name === 'PUBLIC_APP_URL'), 'a former name the file does not set is left out');
    assert.equal(state.started_at, '2026-11-30T08:15:00.000Z');
    assert.equal(state.mode, mode);
  }

  const onprem = stateOf('onprem', {}).variables.map((variable) => variable.name);
  const cloud = stateOf('cloud', {}).variables.map((variable) => variable.name);
  for (const name of ['SMTP_HOST', 'SMTP_PASSWORD', 'DEFAULT_TENANT_NAME']) {
    assert.ok(onprem.includes(name) && !cloud.includes(name), `${name}: on site only`);
  }
  for (const name of ['STRIPE_SECRET_KEY', 'PLATFORM_ADMIN_HOST', 'TURNSTILE_SECRET_KEY']) {
    assert.ok(cloud.includes(name) && !onprem.includes(name), `${name}: in the cloud only`);
  }
  for (const name of ['DATABASE_URL', 'JWT_SECRET', 'APP_BASE_URL']) assert.ok(onprem.includes(name) && cloud.includes(name), `${name}: both modes`);
}

function testTheThreeOrigins() {
  const env: NodeJS.ProcessEnv = { SMTP_HOST: ' smtp.example.com ', SMTP_PORT: '2525', JWT_REFRESH_TOKEN_TTL: '2h', S3_BUCKET: 'files', PASSWORD_RESET_TTL: 'soon' };
  const rows = {
    ai: { web_search_api_key: 'brave-ZSTORED1Q', chat_max_tokens: 4096 },
    email: { smtp_host: 'ignored.example.com', resend_from_email: 'Ops <ops@example.com>' },
    security: { invitation_link_seconds: 2 * 86_400 },
    entra: { client_id: 'screen-client-id', client_secret: 'entra-ZSTORED2Q', authority: 'https://login.microsoftonline.com/organizations' },
  };
  const variables = new Map(stateOf('onprem', env, rows).variables.map((variable) => [variable.name, variable] as const));
  const shown = (name: string) => {
    const variable = variables.get(name)!;
    return { source: variable.source, value: variable.value, masked: variable.masked, default: variable.default };
  };

  // The file.
  assert.deepEqual(shown('SMTP_HOST'), { source: 'file', value: 'smtp.example.com', masked: false, default: null }, 'the file wins over the screen');
  assert.deepEqual(shown('SMTP_PORT'), { source: 'file', value: '2525', masked: false, default: null });
  assert.deepEqual(shown('JWT_REFRESH_TOKEN_TTL'), { source: 'file', value: '2h', masked: false, default: null });
  assert.deepEqual(shown('S3_BUCKET'), { source: 'file', value: 'files', masked: false, default: null });
  // The file sets the SMTP group: its password is read from the file only (here: none).
  assert.deepEqual(shown('SMTP_PASSWORD'), { source: 'default', value: null, masked: true, default: null });

  // The screen.
  assert.deepEqual(shown('BRAVE_SEARCH_API_KEY'), { source: 'database', value: null, masked: true, default: null }, 'a key entered on the screen: set, never shown');
  assert.deepEqual(shown('AI_CHAT_MAX_TOKENS'), { source: 'database', value: '4096', masked: false, default: null });
  assert.deepEqual(shown('INVITE_LINK_TTL'), { source: 'database', value: '2d', masked: false, default: null });
  assert.deepEqual(shown('RESEND_FROM_EMAIL'), { source: 'database', value: 'Ops <ops@example.com>', masked: false, default: null });

  // The default: the value of the setting, else the words of the registry.
  assert.deepEqual(shown('AI_AGENT_VISION_MAX_IMAGES'), { source: 'default', value: '5', masked: false, default: null });
  assert.deepEqual(shown('S3_REGION'), { source: 'default', value: null, masked: false, default: 'nbg1' });
  assert.equal(variables.get('S3_REGION')!.default_text, null, 'a literal default is the same in every language');
  // A default written as a phrase: in each language, never as a literal.
  const phrase = variables.get('EMAIL_QUEUE_MIN_INTERVAL_MS')!;
  assert.equal(phrase.default, null);
  assert.deepEqual(phrase.default_text, {
    en: '700 with Resend, 2100 with SMTP', fr: '700 avec Resend, 2100 avec SMTP', de: '700 mit Resend, 2100 mit SMTP', es: '700 con Resend, 2100 con SMTP',
  });
  for (const name of ['KEV_FEED_URL', 'WB_CSV_URL', 'WB_CACHE_DIR', 'AI_CHAT_REASONING_MAX_TOKENS', 'EXPORT_MEDIA_BASE_URL']) {
    const variable = variables.get(name)!;
    assert.equal(variable.default, null, `${name}: no English phrase as a value`);
    assert.ok(variable.default_text && variable.default_text.fr !== variable.default_text.en, `${name}: the phrase in French`);
  }
  // The switches of the external feeds are settings of the installation: the value in use, here the on-premise default.
  for (const name of ['VULNERABILITY_FEED_ENABLED', 'CVE_LIST_FEED_ENABLED', 'KADRATIS_FEED_ENABLED', 'LINUX_PACKAGES_FEED_ENABLED', 'TECHNOLOGY_CATALOG_SYNC_ENABLED']) {
    assert.deepEqual(shown(name), { source: 'default', value: 'false', masked: false, default: null }, name);
    assert.equal(variables.get(name)!.screen, 'ops.feeds', `${name}: its page`);
  }
  assert.deepEqual(shown('NVD_API_KEY'), { source: 'default', value: null, masked: true, default: null });
  assert.deepEqual(shown('RESEND_API_KEY'), { source: 'default', value: null, masked: true, default: null });
  assert.deepEqual(shown('JWT_SECRET'), { source: 'default', value: null, masked: true, default: null });
  // A value of the file the application cannot read: ignored, said.
  assert.deepEqual(shown('PASSWORD_RESET_TTL'), { source: 'default', value: '1h', masked: false, default: null });
  assert.equal(variables.get('PASSWORD_RESET_TTL')!.file_unreadable, true);
  assert.equal(variables.get('JWT_REFRESH_TOKEN_TTL')!.screen, 'ops.security', 'the page that sets it');
  assert.equal(variables.get('S3_BUCKET')!.screen, null);
  // The Microsoft application set on the Authentication page: its values, the secret masked.
  assert.deepEqual(shown('ENTRA_CLIENT_ID'), { source: 'database', value: 'screen-client-id', masked: false, default: null });
  assert.deepEqual(shown('ENTRA_CLIENT_SECRET'), { source: 'database', value: null, masked: true, default: null });
  assert.deepEqual(shown('ENTRA_REDIRECT_URI').source, 'default');
  for (const name of ['ENTRA_CLIENT_ID', 'ENTRA_CLIENT_SECRET', 'ENTRA_AUTHORITY', 'ENTRA_REDIRECT_URI']) {
    assert.equal(variables.get(name)!.screen, 'org.auth', `${name}: its page`);
  }
  assert.ok(!JSON.stringify([...variables.values()]).includes('ZSTORED2Q'), 'the secret entered on the screen never leaves');
  assert.equal(variables.get('S3_BUCKET')!.description.fr.length > 0, true, 'the description in each language');
}

function requestOf(req: Record<string, unknown>): any {
  return { switchToHttp: () => ({ getRequest: () => req }) };
}

function inTransaction(person: { email?: string; status: string; role?: { role_name: string } | null }, extraRoles: string[] = []) {
  return {
    manager: {
      getRepository: (entity: unknown) => entity === User
        ? { findOne: async () => ({ id: 'u', role_id: null, role: null, ...person }) }
        : { find: async () => extraRoles.map((role_name) => ({ role: { role_name } })) },
    },
  };
}

async function refusalCode(guard: InstallationAdminGuard, req: Record<string, unknown>): Promise<string> {
  try {
    await guard.canActivate(requestOf(req));
  } catch (error) {
    assert.ok(error instanceof ForbiddenException, 'a 403');
    return (error.getResponse() as Record<string, unknown>).code as string;
  }
  return 'allowed';
}

async function testTheRoute() {
  const handler = InstallationSettingsController.prototype.getConfigurationFile;
  assert.equal(Reflect.getMetadata(PATH_METADATA, handler), 'configuration-file');
  assert.equal(Reflect.getMetadata(METHOD_METADATA, handler), RequestMethod.GET);
  const classGuards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, InstallationSettingsController) ?? [];
  assert.ok(classGuards.includes(JwtAuthGuard) && classGuards.includes(InstallationAdminGuard), 'behind the installation operator guard');
  assert.equal(Reflect.getMetadata(RESERVED_TO_UNSCOPED_DATA_ACCESS_KEY, InstallationSettingsController), true, 'reserved to access to all data');

  const previousSingleTenant = Features.SINGLE_TENANT;
  const previousAllowlist = process.env.PLATFORM_ADMIN_EMAILS;
  process.env.PLATFORM_ADMIN_EMAILS = 'platform@example.com';
  const guard = new InstallationAdminGuard({} as any);
  try {
    Features.SINGLE_TENANT = false;
    const organisationAdministrator = inTransaction({ email: 'admin@acme.example', status: 'enabled', role: { role_name: 'Administrator' } });
    assert.equal(
      await refusalCode(guard, { user: { sub: 'u' }, isPlatformHost: false, queryRunner: organisationAdministrator }),
      'platform_admin_required',
      'cloud: an organisation administrator on the host of the organisation',
    );
    assert.equal(
      await refusalCode(guard, { user: { sub: 'u' }, isPlatformHost: true, queryRunner: organisationAdministrator }),
      'platform_admin_required',
      'cloud: an organisation administrator on the platform host',
    );
    Features.SINGLE_TENANT = true;
    assert.equal(
      await refusalCode(guard, { user: { sub: 'u' }, queryRunner: inTransaction({ status: 'enabled', role: { role_name: 'Budget Administrator' } }, ['IT Landscape Administrator']) }),
      'administrator_required',
      'on site: a person without the Administrator role',
    );
  } finally {
    Features.SINGLE_TENANT = previousSingleTenant;
    if (previousAllowlist === undefined) delete process.env.PLATFORM_ADMIN_EMAILS;
    else process.env.PLATFORM_ADMIN_EMAILS = previousAllowlist;
  }

  // The answer of the route: the variables of the mode of the installation, from the domains as
  // the request's transaction reads them.
  const previousMode = process.env.DEPLOYMENT_MODE;
  try {
    process.env.DEPLOYMENT_MODE = 'single-tenant';
    Features.SINGLE_TENANT = true;
    const settings = { resolveAll: async () => resolvedFor(process.env, { ai: { web_search_api_key: 'brave-ZROUTE1Q' } }) };
    const controller = new InstallationSettingsController(settings as any, {} as any, {} as any);
    const answer = await controller.getConfigurationFile({ manager: {} } as any);
    assert.equal(answer.mode, 'onprem');
    assert.ok(answer.variables.some((variable) => variable.name === 'SMTP_HOST'));
    assert.equal(answer.variables.find((variable) => variable.name === 'BRAVE_SEARCH_API_KEY')!.source, 'database');
    assert.ok(!JSON.stringify(answer).includes('ZROUTE1Q'));
  } finally {
    Features.SINGLE_TENANT = previousSingleTenant;
    if (previousMode === undefined) delete process.env.DEPLOYMENT_MODE;
    else process.env.DEPLOYMENT_MODE = previousMode;
  }
}

async function run() {
  testNoSecretLeaves();
  testAnAddressShowsItsOriginOnly();
  testATextThatIsNotAnAddressIsLeftAsItIs();
  testOnlyTheRegistry();
  testTheThreeOrigins();
  await testTheRoute();
  console.log('configuration-file: masked values, registry only, the three origins, the route: OK');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
