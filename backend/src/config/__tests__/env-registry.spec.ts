import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  ENV_EXAMPLE_SECTIONS,
  ENV_EXAMPLE_SECTION_IDS,
  ENV_LABELS,
  ENV_LANGUAGES,
  ENV_REGISTRY,
  envNamePattern,
  findEnvVariable,
} from '../env-registry';
import {
  MANUAL_BLOCK_END,
  MANUAL_BLOCK_START,
  ONPREM_EXAMPLE_FILE,
  manualConfigurationFile,
  manualReferenceFile,
  referenceDescription,
  referenceFormerNames,
  referenceSections,
  renderConfigurationReference,
  renderEnvReferenceFiles,
  renderManualBlock,
  renderOnPremExample,
  runEnvReferenceCommand,
  sectionVariables,
} from '../env-registry-render';
import { markdownTable, tableCell } from '../markdown-table';
import {
  SETTINGS_PAGES,
  describeRuleForManual,
  manualLink,
  manualSettingsMapFile,
  pageScope,
  renderSettingsMap,
  pageCell,
  settingsPagePath,
} from '../settings-map-render';
import { parseHelpPage } from '../../ai/ai-help-manual.service';
import { backendPath } from '../../common/__tests__/backend-root';
import { INSTALLATION_DOMAINS } from '../../installation/installation-domains';
import { SETTINGS_ENCRYPTION_SECRET_FORMER_VARIABLE, SETTINGS_ENCRYPTION_SECRET_VARIABLE } from '../../installation/settings-encryption-secret';

// The registry of environment variables (config/env-registry.ts) against the code that reads
// them and the files it produces. No database.

const REPO_ROOT = path.dirname(backendPath());
const readRepo = (file: string) => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');

/**
 * Path 4: reads with a variable name (`process.env[name]`, `env[key]`, `process.env as ...`).
 * Each file that holds one is declared with the names it reads. `builtFrom` is the literal the
 * file builds its names from, when they are not written whole anywhere.
 */
const DYNAMIC_READERS: Record<string, { names: readonly string[]; builtFrom?: string; why?: string }> = {
  'src/common/env.ts': { names: ['ADMIN_EMAIL', 'ADMIN_PASSWORD', 'DEFAULT_TENANT_SLUG', 'JWT_SECRET', 'DATABASE_URL', 'ENTRA_CLIENT_ID', 'ENTRA_CLIENT_SECRET', 'ENTRA_AUTHORITY', 'ENTRA_REDIRECT_URI'] },
  'src/installation/entra-installation-settings.domain.ts': { names: ['APP_BASE_URL', 'PUBLIC_APP_URL'] },
  'src/common/url.ts': { names: ['APP_BASE_URL', 'PUBLIC_APP_URL', 'APP_URL'] },
  'src/common/request-db-timeouts.ts': { names: ['DB_LOCK_TIMEOUT_MS', 'DB_STATEMENT_TIMEOUT_MS', 'DB_IDLE_IN_TRANSACTION_TIMEOUT_MS'] },
  'src/auth/token-secret.util.ts': {
    names: ['PASSWORD_RESET_SECRET', 'PROVISIONING_TOKEN_SECRET', 'MCP_OAUTH_CODE_SECRET', 'MCP_ACCESS_TOKEN_SECRET', 'CREATION_TOKEN_SECRET', 'ENTRA_STATE_SECRET'],
  },
  'src/auth/access-token.util.ts': { names: ['JWT_LEGACY_ACCESS_TOKEN_DEADLINE'] },
  'src/email/email-config.ts': {
    names: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_PASS', 'SMTP_FROM', 'RESEND_API_KEY', 'RESEND_FROM_EMAIL'],
  },
  'src/email/email.service.ts': {
    names: ['EMAIL_QUEUE_MIN_INTERVAL_MS', 'EMAIL_RATE_LIMIT_MAX_RETRIES', 'EMAIL_RATE_LIMIT_RETRY_BASE_MS', 'EMAIL_RATE_LIMIT_RETRY_MAX_MS', 'EMAIL_RATE_LIMIT_RETRY_JITTER_MS'],
  },
  'src/vulnerabilities/cve-list-feed.service.ts': { names: ['CVE_LIST_RELEASES_URL', 'CVE_LIST_DOWNLOAD_URL', 'CVE_LIST_EXPORT_URL'] },
  'src/vulnerabilities/vulnerability-signals.service.ts': { names: ['KEV_FEED_URL', 'EPSS_FEED_URL', 'EUVD_BASE_URL'] },
  // The callers pass `timeoutEnvName` and `maxTokensEnvName`.
  'src/ai/control-plane/agent-control/ai-agent-llm-client.ts': {
    names: [
      'AI_AGENT_NEED_BUILDER_MAX_TOKENS', 'AI_AGENT_KNOWLEDGE_PLANNER_MAX_TOKENS', 'AI_AGENT_KNOWLEDGE_INTERPRETER_MAX_TOKENS',
      'AI_AGENT_ACTION_PLANNER_MAX_TOKENS', 'AI_AGENT_SYNTHESIS_MAX_TOKENS', 'AI_AGENT_DIAGNOSTIC_BRIEF_MAX_TOKENS', 'AI_AGENT_VISION_EXTRACTION_MAX_TOKENS',
      'AI_AGENT_ACTION_PLANNER_TIMEOUT_MS', 'AI_AGENT_DIAGNOSTIC_BRIEF_TIMEOUT_MS', 'AI_AGENT_KNOWLEDGE_LLM_TIMEOUT_MS',
      'AI_AGENT_REPLY_SYNTHESIS_TIMEOUT_MS', 'AI_AGENT_VISION_EXTRACTION_TIMEOUT_MS',
    ],
  },
  'src/ai/control-plane/agent-control/ai-agent-action-planner.service.ts': { names: ['AI_AGENT_ADMINISTRATIVE_REPLY_MAX_TOKENS'] },
  'src/ai/control-plane/agent-control/ai-reply-synthesis.service.ts': { names: ['AI_AGENT_TECHNICIAN_BRIEF_MAX_TOKENS'] },
  'src/billing/plans.config.ts': { names: ['STRIPE_PRICE_MAX_MONTHLY', 'STRIPE_PRICE_MAX_ANNUAL'], builtFrom: 'STRIPE_PRICE_' },
  'src/billing/stripe/stripe.config.ts': { names: ['STRIPE_PRICE_MAX_MONTHLY', 'STRIPE_PRICE_MAX_ANNUAL'], builtFrom: 'STRIPE_PRICE_' },
  'src/ai/control-plane/providers/tenant-secret-resolver.service.ts': { names: ['KANAP_TENANT_*', 'KANAP_SECRET_REF_*'] },
  'src/ai/control-plane/live-readiness/ai-live-contract-harness.service.ts': {
    names: [
      'KANAP_LIVE_TENANT_SLUG', 'KANAP_TICKETING_LIVE_READ', 'KANAP_GLPI_LIVE_READ', 'KANAP_MONITORING_LIVE_READ', 'KANAP_PRTG_LIVE_READ',
      'KANAP_NUTANIX_LIVE_READ', 'KANAP_AD_LIVE_READ', 'KANAP_AWX_LIVE_DRY_RUN', 'KANAP_TICKETING_LIVE_SANDBOX_WRITE', 'KANAP_GLPI_LIVE_SANDBOX_WRITE',
    ],
  },
  // The installation settings read the variable of each setting their domains declare, and its former names.
  'src/installation/installation-settings.ts': {
    names: INSTALLATION_DOMAINS.flatMap((domain) => domain.settings.flatMap((setting) => [setting.env, ...(setting.aliases ?? [])]))
      .filter((name): name is string => typeof name === 'string'),
  },
  'src/installation/settings-encryption-secret.ts': { names: [SETTINGS_ENCRYPTION_SECRET_VARIABLE, SETTINGS_ENCRYPTION_SECRET_FORMER_VARIABLE] },
  'src/installation/configuration-file.ts': { names: [], why: 'shows on the configuration file page whether each variable of the registry is set, and never reads another' },
  'src/common/converter-env.ts': { names: [], why:'copies the system variables (PATH, HOME, LANG, ...) into the environment of the converter it starts' },
  'src/demo-data/demo-data.service.ts': { names: [], why: 'writes the KANAP_DEMO_* variables of the loader it starts' },
};

/**
 * String literals shaped like a variable name (`'A_B'`) in the files of DYNAMIC_READERS that name
 * no variable. Every other such literal there is in the registry: a name passed to a reader
 * helper (`readPositiveIntEnv('...')`, `configured('...')`) or written in a table is seen this way.
 */
const NOT_VARIABLES: Record<string, string> = {
  APP_URL_NOT_CONFIGURED: 'error code of a link asked while no application address is set (common/url.ts)',
  AGENT_CREDENTIAL_UNAVAILABLE: 'error code of the secret resolver of the agents',
  CREDENTIAL_STORAGE_NOT_CONFIGURED: 'error code of the secret resolver of the agents',
  AGENT_NOT_AVAILABLE_YET: 'error code of the secret resolver of the agents',
  LIVE_TEST_NOT_READY: 'error code of the live contract harness',
  AGENT_PROVIDER_UNAVAILABLE: 'error code of the live contract harness',
  AGENT_ACTION_INCOMPLETE: 'error code of the live contract harness',
  SUBSCRIPTION_FROZEN: 'error code of the sample data loader',
  TRIAL_EXPIRED: 'error code of the sample data loader',
  LC_ALL: 'system variable copied into the environment of the document converter',
  LC_COLLATE: 'system variable copied into the environment of the document converter',
  XDG_CACHE_HOME: 'system variable copied into the environment of the document converter',
  XDG_CONFIG_HOME: 'system variable copied into the environment of the document converter',
  AI_WEB_SEARCH_READY: 'switch of Features that the installation settings recompute (installation/installation-settings.ts)',
  EMAIL_ENABLED: 'switch of Features that the installation settings recompute (installation/installation-settings.ts)',
  ENTRA_SSO: 'switch of Features that the installation settings recompute (installation/installation-settings.ts)',
};

const VARIABLE_LITERAL = /['"]([A-Z][A-Z0-9]*_[A-Z0-9_]+)['"]/g;

/** `timeoutEnvName: 'NAME'` or `maxTokensEnvName: CONSTANT`: names the agents' model client reads. */
const LLM_ENV_NAME_FIELD = /\b(?:timeoutEnvName|maxTokensEnvName)\s*:\s*(?:['"]([A-Z][A-Z0-9_]*)['"]|([A-Z][A-Z0-9_]*)\b)/g;

/** The scripts of backend/scripts that read the environment, other than the entrypoint: tooling, declared by file. */
const TOOLING_SCRIPTS = [
  'scripts/ai-live-contract-harness.ts',
  'scripts/ai-mcp-eval.mjs',
  'scripts/csv-import-smoke.ts',
  'scripts/document-export-inline-images-check.js',
  'scripts/document-export-security-e2e.js',
  'scripts/glpi-adapter-config-readiness.ts',
  'scripts/glpi-adapter-config-upsert.ts',
  'scripts/glpi-import-preview-backfill.ts',
  'scripts/glpi-targeting-status-backfill.ts',
  'scripts/glpi-triage-discriminator-backfill.ts',
  'scripts/glpi-triage-rename-readiness.ts',
  'scripts/knowledge-bench/bench.mjs',
  'scripts/migrate-content-dryrun.ts',
  'scripts/migrate-content-execute.ts',
  'scripts/perf/vulnerability-reach-counts-perf.ts',
  'scripts/prtg-adapter-config-upsert.ts',
  'scripts/rls-self-test.ts',
  'scripts/run-ci-tests.js',
  'scripts/run-race-specs.js',
  'scripts/search-index-parity.ts',
  'scripts/tenant-isolation-audit.ts',
  'scripts/verify-analytics-axes.ts',
  'scripts/verify-inline-base64-images.ts',
  'scripts/verify-rich-text-markdown.ts',
  'scripts/verify-version-totals.ts',
];

/**
 * The files of infra/ the reverse check reads, named one by one: a walk of the folder would also
 * read what a workstation adds there (a local docker-compose.yml), and the compiled spec runs
 * where git may be absent. The generated example is left out: it is the registry's output.
 */
const INFRA_FILES = [
  'infra/compose.onprem.yml',
  'infra/compose.onprem.build.yml',
  'infra/compose.qa.yml',
  'infra/compose.prod.yml',
  'infra/docker-compose.example.yml',
];

/** The 17 active lines of the on-premise example, unchanged since before the registry. */
const ACTIVE_EXAMPLE_LINES = [
  'DEPLOYMENT_MODE=single-tenant',
  'DEFAULT_TENANT_SLUG=default',
  'DEFAULT_TENANT_NAME=My Organization',
  'DEFAULT_TENANT_LANGUAGE=en',
  'ADMIN_EMAIL=admin@company.com',
  'ADMIN_PASSWORD=ChangeThisPassword123!',
  'JWT_SECRET=',
  'APP_BASE_URL=https://kadratis.your-domain.com',
  'CORS_ORIGINS=https://kadratis.your-domain.com',
  'RATE_LIMIT_TRUST_PROXY=true',
  'DATABASE_URL=postgres://kanap:password@your-postgres:5432/kanap?sslmode=require',
  'S3_ENDPOINT=https://s3.amazonaws.com',
  'S3_BUCKET=kanap-files',
  'S3_REGION=us-east-1',
  'AWS_ACCESS_KEY_ID=',
  'AWS_SECRET_ACCESS_KEY=',
  'S3_FORCE_PATH_STYLE=false',
];

/** Values a secret may carry in the example: obvious placeholders. */
const SECRET_PLACEHOLDERS = new Set(['', 'ChangeThisPassword123!', 're_xxxxx']);

const RUN_MODE_SENTENCE = 'Set APP_ENV=production as soon as users reach Kadratis over HTTPS.';

function walk(dir: string, accept: (file: string) => boolean, out: string[] = []): string[] {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) {
      if (item.name === '__tests__' || item.name === 'node_modules') continue;
      walk(full, accept, out);
    } else if (accept(full)) {
      out.push(full);
    }
  }
  return out;
}

const isSource = (file: string) => /\.(ts|js|mjs|cjs)$/.test(file) && !/\.(spec|test)\.(ts|js|mjs|cjs)$/.test(file);

/** The registry and its renderer write every name: they read none, and would make every entry look read. */
const isRegistryFile = (file: string) => file.startsWith('src/config/env-registry');

/** The code of the API: backend/src without its tests and the registry, and the entrypoint. Paths from backend/. */
function apiCode(): { file: string; text: string }[] {
  const files = walk(backendPath('src'), isSource).map((full) => path.relative(backendPath(), full)).filter((file) => !isRegistryFile(file));
  files.push('scripts/migrate-and-start.js');
  return files.sort().map((file) => ({ file, text: fs.readFileSync(backendPath(file), 'utf8') }));
}

const PATH_1 = [/process\.env\??\.([A-Z][A-Z0-9_]*)\b/g, /process\.env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g];
const PATH_2 = [/(?<![\w.$])env\??\.([A-Z][A-Z0-9_]*)\b/g, /(?<![\w.$])env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g, /\brequireEnv\(\s*['"]([A-Z][A-Z0-9_]*)['"]/g];
const PATH_3 = [/\.get(?:<[^>]*>)?\(\s*['"]([A-Z][A-Z0-9_]*)['"]/g];
const DYNAMIC = [
  /process\.env\s*\[\s*(?!['"][A-Z0-9_]+['"]\s*\])/,
  /(?<![\w.$])env\s*\[\s*(?!['"][A-Z0-9_]+['"]\s*\])/,
  /process\.env\s+as\b/,
];

function matches(text: string, patterns: RegExp[]): string[] {
  return patterns.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1]));
}

/** Every name the API reads, with the files that read it. */
function namesReadByTheApi(): Map<string, Set<string>> {
  const read = new Map<string, Set<string>>();
  const add = (name: string, file: string) => (read.get(name) ?? read.set(name, new Set()).get(name)!).add(file);
  for (const { file, text } of apiCode()) {
    const paths = [...PATH_1, ...PATH_2, ...(/\bConfigService\b/.test(text) ? PATH_3 : [])];
    for (const name of matches(text, paths)) add(name, file);
  }
  for (const [file, reader] of Object.entries(DYNAMIC_READERS)) for (const name of reader.names) add(name, file);
  return read;
}

function assignedNames(text: string): string[] {
  return text.split('\n').map((line) => /^\s*#?\s*([A-Z][A-Z0-9_]*)=/.exec(line)?.[1]).filter((name): name is string => !!name);
}

function exampleNamesOf(file: string): string[] {
  return assignedNames(readRepo(file));
}

/** The names of the generated block of a page of the manual. */
function blockNamesOf(file: string): string[] {
  const page = readRepo(file);
  const start = page.indexOf(MANUAL_BLOCK_START);
  const end = page.indexOf(MANUAL_BLOCK_END);
  assert.ok(start >= 0 && end > start, `${file} has the generated block`);
  return assignedNames(page.slice(start, end));
}

function testCoverage() {
  const code = apiCode();

  // Path 4: every read with a variable name sits in a declared file, and every declared file has one.
  const dynamicFiles = code.filter(({ text }) => DYNAMIC.some((pattern) => pattern.test(text))).map(({ file }) => file);
  for (const file of dynamicFiles) assert.ok(DYNAMIC_READERS[file], `${file} reads a variable by a computed name: declare it in DYNAMIC_READERS with the names it reads`);
  for (const file of Object.keys(DYNAMIC_READERS)) assert.ok(dynamicFiles.includes(file), `${file} no longer reads a variable by a computed name: remove it from DYNAMIC_READERS`);
  const allCode = code.map(({ text }) => text).join('\n');
  for (const [file, reader] of Object.entries(DYNAMIC_READERS)) {
    if (reader.builtFrom) assert.ok(readRepo(path.join('backend', file)).includes(reader.builtFrom), `${file} builds its names from ${reader.builtFrom}`);
    for (const name of reader.names.filter((entry) => !entry.includes('*'))) {
      assert.ok(reader.builtFrom || new RegExp(`['"\`]${name}['"\`]`).test(allCode), `${name}, declared for ${file}, is written in the code`);
    }
    if (reader.names.length === 0) assert.ok(reader.why, `${file}: say why it reads no setting`);
  }

  // In a file that reads by a computed name, every literal shaped like a variable name is in the registry.
  const literals = new Set<string>();
  const unknownLiterals = new Set<string>();
  for (const file of Object.keys(DYNAMIC_READERS)) {
    for (const [, name] of readRepo(path.join('backend', file)).matchAll(VARIABLE_LITERAL)) {
      literals.add(name);
      if (!findEnvVariable(name) && !NOT_VARIABLES[name]) unknownLiterals.add(`${name} (${file})`);
    }
  }
  assert.deepEqual([...unknownLiterals], [], 'every name written in a file of DYNAMIC_READERS is in the registry, or in NOT_VARIABLES with its reason');
  for (const name of Object.keys(NOT_VARIABLES)) {
    assert.ok(literals.has(name) && !findEnvVariable(name), `${name}: remove it from NOT_VARIABLES`);
  }

  // Every name given to the agents' model client (timeoutEnvName, maxTokensEnvName) is in the registry.
  const llmNames: string[] = [];
  for (const { file, text } of code) {
    for (const [, literal, constant] of text.matchAll(LLM_ENV_NAME_FIELD)) {
      const name = literal ?? new RegExp(`\\b${constant}\\s*=\\s*['"]([A-Z][A-Z0-9_]*)['"]`).exec(text)?.[1];
      assert.ok(name, `${file}: the constant ${constant} given to the model client is written in the same file`);
      llmNames.push(name);
      assert.ok(findEnvVariable(name), `${name} (${file}), given to the model client, has its entry in config/env-registry.ts`);
    }
  }
  assert.ok(llmNames.length >= 15, `the model client names are found (${llmNames.length})`);

  // Every name read by the API has its entry.
  const read = namesReadByTheApi();
  assert.ok(read.size > 150, `the scan finds the names (${read.size})`);
  assert.ok(read.has('SSRF_ALLOWED_HOSTS') && read.has('SKIP_MIGRATIONS') && read.has('ENTRA_AUTHORITY'), 'paths 1 to 3 are read');
  const missing = [...read.keys()].filter((name) => !findEnvVariable(name)).map((name) => `${name} (${[...read.get(name)!].join(', ')})`);
  assert.deepEqual(missing, [], 'every variable the API reads has its entry in config/env-registry.ts');

  // The other scripts of backend/scripts that read the environment are tooling, declared by file.
  const scripts = walk(backendPath('scripts'), isSource)
    .map((full) => path.relative(backendPath(), full))
    .filter((file) => file !== 'scripts/migrate-and-start.js' && fs.readFileSync(backendPath(file), 'utf8').includes('process.env'))
    .sort();
  assert.deepEqual(scripts, [...TOOLING_SCRIPTS].sort(), 'the scripts that read the environment are declared in TOOLING_SCRIPTS');

  // Every name of backend/.env.example has its entry.
  const devExample = exampleNamesOf('backend/.env.example');
  assert.ok(devExample.length > 50);
  assert.deepEqual(devExample.filter((name) => !findEnvVariable(name)), [], 'every name of backend/.env.example is in the registry');

  // The other way: each entry is read in the code, infra/, a Dockerfile, or by the place it names.
  const corpus = [
    allCode,
    ...INFRA_FILES.map(readRepo),
    ...['backend/Dockerfile', 'frontend/Dockerfile', 'frontend/Dockerfile.dev', 'marketing/Dockerfile'].map(readRepo),
  ].join('\n');
  const declared = new Set(Object.values(DYNAMIC_READERS).flatMap((reader) => reader.names));
  // Names a declared reader builds from a prefix (its builtFrom, checked above): written whole nowhere.
  const built = new Set(Object.values(DYNAMIC_READERS).filter((reader) => reader.builtFrom).flatMap((reader) => reader.names));
  const backendPackage = JSON.parse(readRepo('backend/package.json')) as { dependencies?: Record<string, string> };
  for (const variable of ENV_REGISTRY) {
    if (variable.readBy?.startsWith('npm:')) {
      const library = variable.readBy.slice('npm:'.length);
      assert.ok(backendPackage.dependencies?.[library], `${variable.name} is read by ${library}, a dependency of backend/`);
    } else if (variable.readBy && /\//.test(variable.readBy)) {
      assert.ok(readRepo(variable.readBy).includes(variable.name), `${variable.name} is read by ${variable.readBy}`);
    } else if (variable.family) {
      const pattern = new RegExp(envNamePattern(variable.name).source.slice(1, -1), 'g');
      assert.ok(declared.has(variable.name) || pattern.test(allCode), `the family ${variable.name} is read by the code`);
    } else if (built.has(variable.name)) {
      continue;
    } else {
      assert.ok(new RegExp(`\\b${variable.name}\\b`).test(corpus), `${variable.name} is read in the code, infra/ or a Dockerfile: remove its entry, or name the place that reads it (readBy)`);
    }
  }
}

const AI_INSTALLATION_SCREEN = new Set(['BRAVE_SEARCH_API_KEY', 'AI_CHAT_MAX_TOKENS', 'AI_AGENT_VISION_MAX_IMAGES', 'AI_AGENT_VISION_MAX_IMAGE_BYTES']);
const SECURITY_INSTALLATION_SCREEN = new Set(['JWT_REFRESH_TOKEN_TTL', 'PASSWORD_RESET_TTL', 'INVITE_LINK_TTL']);
const FEEDS_INSTALLATION_SCREEN = new Set(['VULNERABILITY_FEED_ENABLED', 'CVE_LIST_FEED_ENABLED', 'TECHNOLOGY_CATALOG_SYNC_ENABLED', 'NVD_API_KEY']);
const ENTRA_INSTALLATION_SCREEN = new Set(['ENTRA_CLIENT_ID', 'ENTRA_CLIENT_SECRET', 'ENTRA_AUTHORITY', 'ENTRA_REDIRECT_URI']);
const EMAIL_INSTALLATION_SCREEN = new Set([
  'RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_PASS', 'SMTP_FROM',
]);

function testRegistryShape() {
  const names = ENV_REGISTRY.map((variable) => variable.name);
  assert.equal(new Set(names).size, names.length, 'one entry per name');
  for (const variable of ENV_REGISTRY) {
    const label = variable.name;
    assert.match(label, /^[A-Z][A-Z0-9_]*(\*[A-Z0-9_]*)*$/, label);
    assert.equal(variable.family, label.includes('*'), label);
    assert.ok(variable.modes.length > 0, `${label}: modes`);
    // The installation's settings set on a screen: AI on the Kad page, e-mail on the Email page, the
    // session and link durations on the Security page, the feeds' switches and key on the External feeds page,
    // the Microsoft application on the Authentication page (on site).
    const screen = AI_INSTALLATION_SCREEN.has(label)
      ? 'org.ai'
      : EMAIL_INSTALLATION_SCREEN.has(label) ? 'ops.email'
        : SECURITY_INSTALLATION_SCREEN.has(label) ? 'ops.security'
          : FEEDS_INSTALLATION_SCREEN.has(label) ? 'ops.feeds'
            : ENTRA_INSTALLATION_SCREEN.has(label) ? 'org.auth' : null;
    assert.equal(variable.screen, screen, `${label}: screen`);
    if (!variable.family) {
      const families = ENV_REGISTRY.filter((other) => other.family && envNamePattern(other.name).test(label)).map((other) => other.name);
      assert.deepEqual(families, [], `${label} is not also a member of a family`);
    }
    if (variable.kind === 'build') assert.ok(variable.readBy && variable.reason === 'outside-node', `${label}: a build variable names the place that reads it`);
    if (variable.kind === 'internal') assert.ok(variable.reason === null && variable.takesEffect === null, `${label}: an internal variable is no setting`);
    if (variable.kind === 'tooling' || variable.kind === 'deprecated') assert.equal(variable.reason, 'tooling', label);
    if (variable.kind !== 'operator' && variable.kind !== 'build') assert.equal(variable.example.state, 'absent', `${label}: only settings of an installation are in the example`);
    if (variable.example.state !== 'absent') {
      assert.ok(variable.modes.includes('onprem'), `${label}: the on-premise example holds on-premise variables only`);
      if (variable.secret) assert.ok(SECRET_PLACEHOLDERS.has(variable.example.value), `${label}: a secret has no value in the example`);
      assert.ok(!/\s#/.test(variable.example.value), `${label}: no comment at the end of a value line`);
    } else if (variable.kind === 'operator' && variable.modes.includes('onprem') && !variable.family) {
      assert.ok(variable.example.why, `${label}: an on-premise setting is in the example, or says why not`);
    }
  }
  // Older names: each deprecated entry is the alias of exactly one entry, and the reverse.
  const aliases = ENV_REGISTRY.flatMap((variable) => variable.aliases.map((alias) => ({ alias, of: variable.name })));
  for (const { alias, of } of aliases) assert.equal(findEnvVariable(alias)?.kind, 'deprecated', `${alias}, alias of ${of}, is a deprecated entry`);
  for (const variable of ENV_REGISTRY.filter((entry) => entry.kind === 'deprecated')) {
    assert.equal(aliases.filter(({ alias }) => alias === variable.name).length, 1, `${variable.name} is the alias of one entry`);
  }
  // Sections: each declared once, each with variables.
  assert.deepEqual(ENV_EXAMPLE_SECTIONS.map((section) => section.id), [...ENV_EXAMPLE_SECTION_IDS]);
  for (const section of ENV_EXAMPLE_SECTIONS) assert.ok(sectionVariables(section).length > 0, `section ${section.id} has variables`);
}

function testProducedFiles() {
  for (const { file, content } of renderEnvReferenceFiles(readRepo)) {
    assert.equal(readRepo(file), content, `${file} is the output of the registry: run "npm run env:generate" in backend/`);
  }

  const example = renderOnPremExample();
  const lines = example.split('\n');
  assert.deepEqual(lines.filter((line) => /^[A-Z][A-Z0-9_]*=/.test(line)), ACTIVE_EXAMPLE_LINES, 'the active lines of the example');
  const assigned = exampleNamesOf(ONPREM_EXAMPLE_FILE);
  assert.equal(new Set(assigned).size, assigned.length, 'each variable once in the example');
  for (const name of assigned) {
    const variable = findEnvVariable(name);
    assert.ok(variable, `${name} is in the registry`);
    assert.ok(variable.modes.includes('onprem'), `${name}: no cloud variable in the on-premise example`);
  }
  for (const name of ['STRIPE_SECRET_KEY', 'PLATFORM_ADMIN_EMAILS', 'TURNSTILE_SECRET_KEY', 'TENANT_BASE_DOMAINS', 'DISCOVERY_CALL_URL']) {
    assert.ok(!assigned.includes(name), `${name} is not in the on-premise example`);
  }
  for (const name of ['SSRF_ALLOWED_HOSTS', 'BRAVE_SEARCH_API_KEY', 'CVE_LIST_FEED_ENABLED', 'NODE_EXTRA_CA_CERTS']) assert.ok(assigned.includes(name), `${name} is in the example`);

  // Run mode: the example and the manual say the same thing.
  assert.ok(lines.includes(`# ${RUN_MODE_SENTENCE}`) && lines.includes('# APP_ENV=production'), 'run mode in the example');
  const block = renderManualBlock('en').split('\n');
  assert.ok(block.includes(`# ${RUN_MODE_SENTENCE}`) && block.includes('# APP_ENV=production'), 'run mode in the manual');
  assert.ok(!block.includes('APP_ENV=production'), 'APP_ENV stays commented in the manual');
  assert.ok(example.includes('citext, pgcrypto, uuid-ossp, pg_trgm and unaccent'), 'the five extensions');

  // The blocks hold the variables of the example, in each language.
  for (const language of ENV_LANGUAGES) {
    assert.deepEqual(blockNamesOf(manualConfigurationFile(language)), assigned, `${language}: the block holds the variables of the example`);
  }
}

/** The command, on files read and written in memory: a page without its markers is one line naming it. */
function testCommand() {
  const run = (check: boolean, read: (file: string) => string) => {
    const out = { written: [] as string[], logged: [] as string[], errors: [] as string[] };
    const code = runEnvReferenceCommand(check, {
      read,
      write: (file) => out.written.push(file),
      log: (line) => out.logged.push(line),
      error: (line) => out.errors.push(line),
    });
    return { code, ...out };
  };
  const clean = run(true, readRepo);
  assert.deepEqual([clean.code, clean.errors, clean.written], [0, [], []], 'the committed files match');

  const broken = manualConfigurationFile('fr');
  const withoutEnd = (file: string) => (file === broken ? readRepo(file).replace(MANUAL_BLOCK_END, '') : readRepo(file));
  for (const check of [true, false]) {
    const result = run(check, withoutEnd);
    assert.equal(result.code, 1, `a missing marker fails the command (check: ${check})`);
    assert.deepEqual(result.written, [], 'nothing is written');
    assert.equal(result.errors.length, 1, 'one line');
    assert.ok(result.errors[0].includes(broken) && !result.errors[0].includes('\n'), `the line names the page: ${result.errors[0]}`);
  }
}

/** The first cell of each row of the tables of a page, under the `## ` heading it sits in. */
function tableRows(page: string): { heading: string; first: string; cells: string[] }[] {
  let heading = '';
  const rows: { heading: string; first: string; cells: string[] }[] = [];
  for (const line of page.split('\n')) {
    if (line.startsWith('## ')) heading = line.slice(3);
    if (!line.startsWith('| ') || /^\|---/.test(line)) continue;
    const cells = line.slice(2, -2).split(/(?<!\\) \| /);
    rows.push({ heading, first: cells[0], cells });
  }
  return rows;
}

/** A Markdown table cell holds one line, with its column separators escaped. */
function testTableCells() {
  assert.equal(tableCell('a | b\nc'), 'a \\| b c');
  assert.equal(tableCell('already \\| escaped'), 'already \\| escaped');
  assert.deepEqual(markdownTable(['A', 'B'], [['x|y', 'two\nlines']]), ['| A | B |', '|---|---|', '| x\\|y | two lines |']);
}

/** The configuration reference: each variable of the example once, each former name once, no secret value. */
function testConfigurationReference() {
  const example = referenceSections().flatMap(({ variables }) => variables);
  const former = referenceFormerNames().map(({ variable }) => variable.name);
  assert.deepEqual(former.sort(), ['AI_SETTINGS_ENCRYPTION_SECRET', 'PUBLIC_APP_URL', 'SMTP_PASS'], 'the former names an installation on your own servers may use');
  for (const { variable, replacedBy } of referenceFormerNames()) assert.ok(replacedBy?.aliases.includes(variable.name), `${variable.name} names what replaces it`);
  // Every variable an operator of an installation sets is on the page, or the registry says why the example leaves it out.
  for (const variable of ENV_REGISTRY.filter((entry) => entry.kind === 'operator' && entry.modes.includes('onprem') && !entry.family)) {
    assert.ok(example.includes(variable) || (variable.example.state === 'absent' && variable.example.why), `${variable.name} is on the reference page`);
  }
  for (const language of ENV_LANGUAGES) {
    const page = renderConfigurationReference(language);
    const rows = tableRows(page);
    const names = rows.map(({ first }) => /^`([A-Z][A-Z0-9_*]*)`/.exec(first)?.[1]).filter((name): name is string => !!name);
    assert.deepEqual(names, [...example.map((variable) => variable.name), ...referenceFormerNames().map(({ variable }) => variable.name)], `${language}: each variable once, in the order of the example, then the former names`);
    const headings = page.split('\n').filter((line) => line.startsWith('## ')).map((line) => line.slice(3));
    assert.deepEqual(headings, [...referenceSections().map(({ section }) => ENV_LABELS.pages.reference.sections[section.id][language]), ENV_LABELS.pages.reference.deprecated.title[language]], `${language}: the sections of the example, in their order`);
    for (const variable of ENV_REGISTRY.filter((entry) => entry.secret || entry.credentialsInValue)) {
      const value = variable.example.state === 'absent' ? '' : variable.example.value;
      if (value) assert.ok(!page.includes(value), `${language}: no value of ${variable.name}`);
      const row = rows.find(({ first }) => first.startsWith(`\`${variable.name}\``));
      if (!row || variable.kind === 'deprecated') continue;
      assert.ok(row.first.endsWith(`(${ENV_LABELS.pages.reference.secret[language]})`), `${language}: ${variable.name} is marked secret`);
      assert.ok(!row.cells[2].includes('`'), `${language}: ${variable.name} shows no literal default`);
    }
    assert.ok(rows.every(({ cells }) => cells.length === 3), `${language}: three columns`);
    for (const variable of example) {
      const row = rows.find(({ first }) => first.startsWith(`\`${variable.name}\``))!;
      assert.equal(row.cells[1], referenceDescription(variable, language).replace(/\|/g, '\\|'), `${language}: ${variable.name} description`);
      if (variable.screen) assert.ok(row.cells[1].includes(`**${settingsPagePath(variable.screen, language)}**`), `${language}: ${variable.name} names its page`);
      if (variable.takesEffect === 'immediate' || variable.takesEffect === 'next-run') {
        assert.ok(row.cells[1].includes(ENV_LABELS.pages.reference.takesEffect[variable.takesEffect][language]!), `${language}: ${variable.name} says when a change applies`);
      }
      if (variable.takesEffect === 'first-start' && language === 'en') assert.match(row.cells[1], /first start/, `${variable.name}: its description says it is read at the first start`);
    }
    assert.ok(page.includes(ENV_LABELS.pages.reference.takesEffect.restart[language]!), `${language}: the page states the usual moment once`);
  }
}

/** "Where each setting lives": each page of the registry but the platform's once, under its scope, with a link that leads somewhere. */
function testSettingsMap() {
  const listed = SETTINGS_PAGES.pages.filter((page) => pageScope(page) !== null);
  assert.deepEqual(SETTINGS_PAGES.pages.filter((page) => pageScope(page) === null).map((page) => page.id).sort(), SETTINGS_PAGES.pages.filter((page) => page.id.startsWith('platform.')).map((page) => page.id).sort(), 'only the platform pages are left out');
  for (const language of ENV_LANGUAGES) {
    const words = ENV_LABELS.pages.settingsMap;
    const rows = tableRows(renderSettingsMap(language, readRepo));
    assert.equal(rows.filter(({ first }) => first !== words.columns.page[language]).length, listed.length, `${language}: one row per page`);
    for (const page of listed) {
      const scope = pageScope(page)!;
      const mine = rows.filter(({ first }) => first === pageCell(page, language).replace(/\|/g, '\\|'));
      assert.equal(mine.length, 1, `${language}: ${page.id} once`);
      assert.equal(mine[0].cells.length, 4, `${language}: four columns`);
      assert.ok(mine[0].first.includes(`**${page.label[language]}**`) && page.menu[language].every((item) => mine[0].first.includes(item)), `${language}: ${page.id} with its menu path in one cell`);
      assert.equal(mine[0].heading, words.scopes[scope][language], `${language}: ${page.id} under its scope`);
      const link = /\]\(([^)#]+)(?:#([^)]+))?\)$/.exec(mine[0].cells[3]);
      assert.ok(link, `${language}: ${page.id} links to the manual`);
      const target = `doc/help/docs/${language}/${link[1]}`;
      assert.ok(fs.existsSync(path.join(REPO_ROOT, target)), `${language}: ${page.id} links to ${target}, which exists`);
      if (link[2]) {
        const sections = parseHelpPage(language, link[1].replace(/\.md$/, ''), readRepo(target)).sections.map((section) => section.id);
        assert.ok(sections.includes(link[2]), `${language}: ${page.id} links to the section ${link[2]} of ${target}`);
      }
    }
  }
  // A section the page does not have stops the command, naming the page.
  assert.throws(() => manualLink({ page: 'my-account', section: 'No such section' }, 'fr', readRepo), /doc\/help\/docs\/en\/my-account\.md has no section/);
  // A change of the registry the page was not written from makes it differ.
  const renamed: typeof SETTINGS_PAGES = { ...SETTINGS_PAGES, pages: SETTINGS_PAGES.pages.map((page) => (page.id === 'org.users' ? { ...page, label: { ...page.label, en: 'People' } } : page)) };
  assert.notEqual(renderSettingsMap('en', readRepo, renamed), readRepo(manualSettingsMapFile('en')), 'a change of the registry makes the page differ');
  // The words of a rule, nested groups in parentheses, access to all data last.
  assert.equal(
    describeRuleForManual({ kind: 'allOf', rules: [{ kind: 'fullDataAccess' }, { kind: 'anyOf', rules: [{ kind: 'level', resource: 'budget', level: 'admin' }, { kind: 'administrator' }] }] }, 'onprem', 'en'),
    '(Budget: Admin or the Administrator role) and access to all data',
  );
}

const FORBIDDEN: [RegExp, string][] = [
  [/Plaid/, 'Plaid (the assistant is Kad)'],
  [/\bKANAP\b/, 'KANAP outside an identifier (the product is Kadratis)'],
  [/Admin\s*>/, 'Admin > (say the page of the administration)'],
  [/[—–]/, 'a long dash'],
];

function assertCleanText(text: string, where: string) {
  for (const [pattern, what] of FORBIDDEN) assert.ok(!pattern.test(text), `${where}: ${what}: ${text.split('\n').find((line) => pattern.test(line))}`);
}

function testTexts() {
  const missing: string[] = [];
  const need = (text: Partial<Record<string, string>> | undefined, what: string) => {
    for (const language of ENV_LANGUAGES) if (!(text?.[language] ?? '').trim()) missing.push(`${what} (${language})`);
  };
  for (const variable of ENV_REGISTRY) {
    need(ENV_LABELS.entries[variable.name], variable.name);
    if (variable.example.state !== 'absent') assertCleanText((variable.example.comment ?? []).join('\n'), variable.name);
    assertCleanText(variable.default ?? '', `${variable.name} default`);
  }
  assert.deepEqual(Object.keys(ENV_LABELS.entries).filter((name) => !ENV_REGISTRY.some((variable) => variable.name === name)), [], 'no description without its entry');
  // A default written as a phrase reads in the language of the person (the configuration file
  // page); a literal one (`true`, `5`, an address, a name) is the same in every language.
  const literalWithSpaces = new Set(['DEFAULT_TENANT_NAME']); // A workspace name: `My Organization`.
  for (const variable of ENV_REGISTRY) {
    const label = ENV_LABELS.defaults[variable.name];
    const phrase = variable.default !== null && /\s/.test(variable.default) && !literalWithSpaces.has(variable.name);
    if (!phrase) {
      assert.equal(label, undefined, `${variable.name}: a literal default or none has no translation`);
      continue;
    }
    need(label, `${variable.name} default`);
    if (label) assert.equal(label.en, variable.default, `${variable.name}: the English default is the registry's`);
  }
  assert.deepEqual(Object.keys(ENV_LABELS.defaults).filter((name) => !ENV_REGISTRY.some((variable) => variable.name === name)), [], 'no default without its entry');
  assert.deepEqual(Object.keys(ENV_LABELS.sections).sort(), [...ENV_EXAMPLE_SECTION_IDS].sort(), 'one label per section');
  need(ENV_LABELS.block.header, 'block header');
  for (const section of ENV_EXAMPLE_SECTIONS) {
    const labels = ENV_LABELS.sections[section.id];
    need(labels.title, `${section.id} title`);
    if (labels.note) need(labels.note, `${section.id} note`);
  }
  for (const section of ENV_EXAMPLE_SECTIONS) assertCleanText(section.comment.join('\n'), `section ${section.id}`);
  assertCleanText(JSON.stringify(ENV_LABELS), 'env-registry.labels.json');
  assertCleanText(renderOnPremExample(), ONPREM_EXAMPLE_FILE);
  for (const language of ENV_LANGUAGES) assertCleanText(renderManualBlock(language), `block ${language}`);
  assertCleanText(readRepo('backend/.env.example'), 'backend/.env.example');
  // The fixed texts of the two manual pages: every leaf in the four languages.
  const pageTexts = (node: unknown, where: string): void => {
    if (node && typeof node === 'object' && 'en' in node) need(node as Partial<Record<string, string>>, where);
    else for (const [key, child] of Object.entries(node as Record<string, unknown>)) pageTexts(child, `${where}.${key}`);
  };
  pageTexts(ENV_LABELS.pages, 'pages');
  for (const section of ENV_EXAMPLE_SECTIONS) need(ENV_LABELS.pages.reference.sections[section.id], `pages.reference.sections.${section.id}`);
  for (const language of ENV_LANGUAGES) {
    assertCleanText(renderConfigurationReference(language), manualReferenceFile(language));
    assertCleanText(renderSettingsMap(language, readRepo), manualSettingsMapFile(language));
  }
  // Last, so that the checks above run while translations are pending.
  assert.equal(missing.length, 0, `${missing.length} texts of env-registry.labels.json lack a language, first: ${missing.slice(0, 5).join(', ')}`);
}

function run(): void {
  const failures: string[] = [];
  for (const test of [testCoverage, testRegistryShape, testProducedFiles, testCommand, testTableCells, testConfigurationReference, testSettingsMap, testTexts]) {
    try {
      test();
    } catch (error) {
      failures.push(`${test.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failures.length) {
    console.error(failures.join('\n\n'));
    throw new Error(`env-registry.spec: ${failures.length} failing`);
  }
  console.log('env-registry.spec: ok');
}

run();

