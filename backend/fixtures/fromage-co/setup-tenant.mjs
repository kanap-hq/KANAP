#!/usr/bin/env node
// Fromage & Co demo tenant setup — single idempotent runner.
//
// Creates the tenant (trial flow), seeds settings/classification, imports all
// CSVs, wires relations (suites, departments, instances, interfaces,
// connections, contracts↔spend, portfolio timeline/teams, allocations), sets
// demo user passwords, and provisions a demo AI agent on the mock ticketing
// provider.
//
// Usage (CLI mode, for the maintainer):
//   node backend/fixtures/fromage-co/setup-tenant.mjs \
//     --base-url https://fromage.dev.kanap.net \
//     --email <your email> --password '<admin password>' \
//     --demo-password '<private value>'
//
// --demo-password is required: it is the password every imported demo user
// gets. Use a private value on any tenant reachable from outside the machine,
// or pass --demo-password '' to create the users without a password.
//
// --language <en|fr|de|es>: the language of the dataset (default en). The French,
// German and Spanish sets are generated from the English files (tools/translate-dataset.mjs).
//
// --today <YYYY-MM-DD>: the day the portfolio is dated from (default: the day of the run). Its
// projects, requests, tasks and phases move by whole weeks from the week of 7 December 2026 to
// that day's week, so the roadmap tells the same story whatever the day; time is still booked in
// the past only. The rest of the dataset follows --shift-years.
//
// --contact-suppliers-only: on a tenant already loaded, only links the demo contacts
// to their suppliers (09b-contact-suppliers.csv), then stops. --demo-password is not needed.
//
// --accept-included-model: on a cloud tenant that falls back on the KANAP included
// model, confirms its provider and processing location as the tenant administrator
// (the account of --email), in the request that turns the assistant on. Without it,
// the assistant stays off and the demo agent has no demo run until an administrator
// confirms the included model in Admin > Plaid.
//
// Server mode (`--server-mode`, no other argument) is for the API, which runs
// the script on a tenant that was just activated. Its inputs come from the
// environment only:
//   KANAP_DEMO_API_URL           the API root, e.g. http://127.0.0.1:8080
//   KANAP_DEMO_HOST              the tenant's host name (the API resolves the tenant from it)
//   KANAP_DEMO_TOKEN             an access token of the tenant administrator
//   KANAP_DEMO_STARTING_COMPANY  the company the activation created, replaced by the dataset
//   KANAP_DEMO_YEAR              the year the dataset is moved to
//   KANAP_DEMO_LANGUAGE          the language of the dataset (en, fr, de, es; anything else: en)
// It skips the tenant bootstrap, the login, the demo passwords, the AI agent
// and the Netbox test cases. Each step starts with a `KANAP_DEMO_STEP <name>`
// line on stdout; the rest of the output goes to stderr. The exit code is not
// zero when a step failed or warned: a partial load is a failure.
//
// See SETUP-GUIDE.md for the full procedure per environment.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDemoAgent } from './sample-story.mjs';
import { buildLinesFile, buildMonthlyFile, loadBudgetFile } from '../../scripts/lib/budget-file.mjs';
import { DATASET_YEAR, parseCsv, portfolioWeekShift, shiftFixtureText, shiftIsoDate, shiftIsoDateByWeeks } from '../../scripts/lib/fixture-csv.mjs';
import { createHttpClient } from '../../scripts/lib/http-client.mjs';
import { listAllPages as paginatedList } from '../../scripts/lib/list-all-pages.mjs';
import { analyticsValuesText, fixtureDimensions, resolveFixtureLanguage, withFixtureDimensionValues } from './fixture-dimensions.mjs';
import { planDemandScores, planScores, sameCriteriaValues } from './demand-scores.mjs';
import { rewriteIncidentTaskLinks } from './incident-task-links.mjs';
import { CONTRACT_RATES, CONTRIBUTORS, PROJECT_DEPENDENCIES, PROJECT_SCORES, PROJECT_TEAMS, REQUEST_TEAMS, portfolioTeams, workdayReviews } from './portfolio-story.mjs';
import { CAVE_PROJECT, CONTRACT_APPLICATIONS, caveProjectPhases, serviceDeskAgentTexts } from './sample-story.mjs';
import { datasetTranslator, isTranslatedFile, resolveDatasetLanguage } from './translations/translate.mjs';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

const DEFAULTS = {
  baseUrl: 'http://fromage.lvh.me',
  org: 'Fromage & Co',
  countryIso: 'FR',
  year: DATASET_YEAR,
};

const argv = process.argv.slice(2);
const serverMode = argv.includes('--server-mode');
const options = {
  baseUrl: DEFAULTS.baseUrl,
  email: '',
  password: '',
  org: DEFAULTS.org,
  countryIso: DEFAULTS.countryIso,
  activationToken: '',
  demoPassword: null, // required: set by --demo-password ('' = no password)
  year: DEFAULTS.year,
  yearShift: null, // --shift-years; null = the dataset's dates as written
  today: null, // --today; null = the day of the run (the portfolio's dates)
  skipRelations: false,
  skipAgents: false,
  netboxTestCases: false,
  acceptIncludedModel: false,
  contactSuppliersOnly: false,
  language: 'en',
};

/** Stops before any request, with one line per problem. */
function refuseToStart(messages) {
  for (const message of messages) console.error(`[ERR]  ${message}`);
  process.exit(1);
}

let token = '';
let apiPrefix = '';
let tenantHost = '';
let publicBaseUrl = '';

if (serverMode) {
  if (argv.length !== 1) refuseToStart(['--server-mode takes no other argument: its inputs come from the KANAP_DEMO_* environment variables.']);
  const env = process.env;
  const problems = [];
  const apiUrl = String(env.KANAP_DEMO_API_URL ?? '').trim();
  try {
    if (!['http:', 'https:'].includes(new URL(apiUrl).protocol)) problems.push('KANAP_DEMO_API_URL must be an http(s) URL.');
  } catch {
    problems.push('KANAP_DEMO_API_URL must be an http(s) URL.');
  }
  const host = String(env.KANAP_DEMO_HOST ?? '').trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:\d+)?$/.test(host)) {
    problems.push('KANAP_DEMO_HOST must be the host name of the tenant.');
  }
  const accessToken = String(env.KANAP_DEMO_TOKEN ?? '').trim();
  if (!accessToken) problems.push('KANAP_DEMO_TOKEN is required.');
  const startingCompany = String(env.KANAP_DEMO_STARTING_COMPANY ?? '').trim();
  if (!startingCompany) problems.push('KANAP_DEMO_STARTING_COMPANY is required.');
  const year = Number(String(env.KANAP_DEMO_YEAR ?? '').trim());
  if (!Number.isInteger(year) || year < 2000 || year > 2100) problems.push('KANAP_DEMO_YEAR must be a year between 2000 and 2100.');
  if (problems.length) refuseToStart(problems);

  options.baseUrl = apiUrl.replace(/\/$/, '');
  options.org = startingCompany;
  options.demoPassword = '';
  options.yearShift = year - DATASET_YEAR;
  options.skipAgents = true;
  options.language = resolveDatasetLanguage(env.KANAP_DEMO_LANGUAGE);
  tenantHost = host;
  token = accessToken;
} else {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--base-url') options.baseUrl = argv[++i] ?? options.baseUrl;
    else if (arg === '--email') options.email = argv[++i] ?? options.email;
    else if (arg === '--password') options.password = argv[++i] ?? options.password;
    else if (arg === '--org') options.org = argv[++i] ?? options.org;
    else if (arg === '--country') options.countryIso = argv[++i] ?? options.countryIso;
    else if (arg === '--activation-token') {
      // Accepts either the bare token or the full activation link from the email.
      const raw = argv[++i] ?? '';
      options.activationToken = raw.includes('#token=') ? raw.split('#token=')[1] : raw;
    }
    else if (arg === '--demo-password') options.demoPassword = argv[++i] ?? '';
    else if (arg === '--year') options.year = Number(argv[++i] ?? options.year);
    // Moves every date of the dataset by N years (N = target year - 2026), as the server mode does.
    else if (arg === '--shift-years') options.yearShift = Number(argv[++i]);
    // The day the portfolio is dated from (see the header).
    else if (arg === '--today') options.today = argv[++i] ?? '';
    else if (arg === '--skip-relations') options.skipRelations = true;
    else if (arg === '--skip-agents') options.skipAgents = true;
    // Confirms the KANAP included model as the tenant administrator (see the header).
    else if (arg === '--accept-included-model') options.acceptIncludedModel = true;
    // Dev only: adds the deliberately duplicated asset used by the Netbox sync tests.
    else if (arg === '--netbox-test-cases') options.netboxTestCases = true;
    // Repair of a tenant already loaded: only links the demo contacts to their suppliers.
    else if (arg === '--contact-suppliers-only') options.contactSuppliersOnly = true;
    else if (arg === '--language') options.language = resolveDatasetLanguage(argv[++i]);
    else throw new Error(`Unknown argument: ${arg}`);
  }

  options.baseUrl = options.baseUrl.replace(/\/$/, '');
  const missingArgs = [];
  if (!options.email) {
    missingArgs.push('--email is required (the tenant administrator; also used when bootstrapping the tenant).');
  }
  if (!options.password) {
    missingArgs.push('--password is required (tenant admin password; also used when bootstrapping the tenant).');
  }
  if (options.demoPassword === null && !options.contactSuppliersOnly) {
    missingArgs.push(
      "--demo-password is required (password given to every imported demo user). "
      + "Pass --demo-password <value> with a private value, or --demo-password '' to create the users without a password.",
    );
  }
  if (options.yearShift !== null && !Number.isInteger(options.yearShift)) {
    missingArgs.push('--shift-years takes a whole number of years (target year - 2026).');
  }
  if (options.today !== null && shiftIsoDate(options.today, 0) === null) {
    missingArgs.push('--today takes a date YYYY-MM-DD.');
  }
  if (missingArgs.length > 0) refuseToStart(missingArgs);

  tenantHost = new URL(options.baseUrl).hostname;
  // Public (pre-tenant) routes are served on the marketing apex; unknown tenant
  // subdomains answer TENANT_NOT_FOUND for everything else.
  publicBaseUrl = options.baseUrl.replace(`//${tenantHost}`, `//${tenantHost.split('.').slice(1).join('.')}`);
}

const slug = tenantHost.split('.')[0];

/** Years added to every date of the dataset (0: the files as written). */
const YEAR_SHIFT = options.yearShift ?? 0;

// Server mode: steps on stdout, everything a person reads on stderr.
const say = serverMode ? (message) => process.stderr.write(`${message}\n`) : (message) => console.log(message);
let warnings = 0;
const info = (message) => say(`[INFO] ${message}`);
const ok = (message) => say(`[OK]   ${message}`);
const warn = (message) => {
  warnings += 1;
  if (serverMode) process.stderr.write(`[WARN] ${message}\n`);
  else console.warn(`[WARN] ${message}`);
};

/** Marks the start of a step (server mode: one `KANAP_DEMO_STEP <name>` line on stdout). */
function step(name) {
  if (serverMode) process.stdout.write(`KANAP_DEMO_STEP ${name}\n`);
}

/**
 * The dataset's texts in its language: the translation of an English text of this script, or
 * the text itself in English (translations/translate.mjs). Applied once, to English texts only.
 */
const t = datasetTranslator(options.language);

/** A file of the dataset, in its language when it has a translated version. */
function file(name) {
  return options.language !== 'en' && isTranslatedFile(name) ? path.join(ROOT_DIR, options.language, name) : path.join(ROOT_DIR, name);
}

function normalizeValue(value) {
  if (value == null) return '';
  return String(value).trim();
}

/** Today minus `days`, in local time, as YYYY-MM-DD. */
function localDay(days = 0) {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() - days)).toISOString().slice(0, 10);
}

// The incidents are past events: their register, journal and corrective tasks move together, one
// year less than the rest of the dataset while their last day (INCIDENTS_LAST_DAY, moved) is not
// yet past, so a load made before it does not date them in the future.
const INCIDENT_FILES = new Set(['19b-incident-tasks.csv', '31-incidents.csv', '32-incident-journal.csv']);
const INCIDENTS_LAST_DAY = '2026-10-19';
const INCIDENT_YEAR_SHIFT = shiftIsoDate(INCIDENTS_LAST_DAY, YEAR_SHIFT) < localDay() ? YEAR_SHIFT : YEAR_SHIFT - 1;

const PORTFOLIO_DAY = options.today ?? localDay();
/** Whole weeks the portfolio's dates move by: from the week of 7 December 2026 to the week of the load. */
const PORTFOLIO_WEEKS = portfolioWeekShift(PORTFOLIO_DAY);

/**
 * A dataset file as loaded: its dates moved by YEAR_SHIFT (INCIDENT_YEAR_SHIFT for the incidents),
 * the portfolio's by PORTFOLIO_WEEKS.
 */
function fixtureText(name) {
  const years = INCIDENT_FILES.has(name) ? INCIDENT_YEAR_SHIFT : YEAR_SHIFT;
  return shiftFixtureText(name, readFileSync(file(name), 'utf8'), { years, weeks: PORTFOLIO_WEEKS });
}

function readCsv(name) {
  return parseCsv(fixtureText(name));
}

/** A portfolio date written in this script (phases, the converted project), moved like the portfolio files. */
function portfolioDate(value) {
  return shiftIsoDateByWeeks(value, PORTFOLIO_WEEKS) ?? value;
}

function splitList(value) {
  return normalizeValue(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function boolValue(value) {
  return ['true', '1', 'yes', 'y'].includes(normalizeValue(value).toLowerCase());
}

function lower(value) {
  return normalizeValue(value).toLowerCase();
}

// The tenant's API (server mode: on 127.0.0.1 with the tenant's Host) and, in
// CLI mode, the public routes on the marketing apex.
// CLI mode follows one redirect to the same host (a proxy that sends http to https).
const tenantClient = createHttpClient({ baseUrl: options.baseUrl, host: serverMode ? tenantHost : null, followRedirect: !serverMode });
const publicClient = serverMode ? null : createHttpClient({ baseUrl: publicBaseUrl, followRedirect: true });

async function request(method, route, body, { uploadBytes, uploadName, uploadFields, noAuth, publicHost } = {}) {
  const headers = {};
  if (token && !noAuth) headers.Authorization = `Bearer ${token}`;
  const client = publicHost ? publicClient : tenantClient;
  const response = await client.request(method, `${apiPrefix}${route}`, {
    headers,
    ...(uploadBytes !== undefined
      ? { form: { bytes: uploadBytes, filename: uploadName, fields: uploadFields ?? {} } }
      : { json: body }),
  });
  const text = response.text;
  let payload = text;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }

  if (response.status < 200 || response.status >= 300) {
    const details = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
    const error = new Error(`${method} ${apiPrefix}${route} failed (${response.status})\n${details}`);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }

  return payload === '' ? null : payload;
}

async function apiGet(route) {
  return request('GET', route);
}

async function apiPost(route, body) {
  return request('POST', route, body);
}

async function apiPatch(route, body) {
  return request('PATCH', route, body);
}

async function apiPut(route, body) {
  return request('PUT', route, body);
}

async function apiDelete(route) {
  return request('DELETE', route);
}

/** Sends a dataset file as loaded (dates moved by YEAR_SHIFT). */
async function uploadCsv(route, name) {
  return request('POST', route, undefined, { uploadBytes: Buffer.from(fixtureText(name), 'utf8'), uploadName: name });
}

function items(payload) {
  if (Array.isArray(payload)) return payload;
  for (const key of ['items', 'agent_definitions', 'profiles', 'actions']) {
    if (Array.isArray(payload?.[key])) return payload[key];
  }
  return [];
}

async function getAll(route) {
  return items(await apiGet(route));
}

function firstBy(list, predicate) {
  return list.find(predicate)?.id ?? '';
}

async function idByName(route, name, field = 'name') {
  const needle = normalizeValue(name);
  return firstBy(await getAll(route), (item) => normalizeValue(item[field]) === needle);
}

// ── API prefix detection + tenant bootstrap ─────────────────────────────────

async function detectApiPrefix() {
  for (const prefix of ['/api', '']) {
    apiPrefix = prefix;
    try {
      const payload = await request('GET', '/health', undefined, { noAuth: true, publicHost: true });
      if (payload && typeof payload === 'object') {
        ok(`API reachable via ${prefix || '(root)'}`);
        return;
      }
    } catch {
      // try next prefix
    }
  }
  throw new Error(`Could not reach the API health endpoint at ${publicBaseUrl} (tried /api/health and /health)`);
}

async function tryLogin() {
  try {
    const payload = await apiPost('/auth/login', { email: options.email, password: options.password });
    token = payload.access_token;
    if (!token) throw new Error('No access_token in login response');
    ok(`Authenticated as ${options.email}`);
    return true;
  } catch (error) {
    if (error.status === 401 || error.status === 404 || error.status === 400) return false;
    throw error;
  }
}

async function ensureTenant() {
  info(`Trying to authenticate as ${options.email} on ${options.baseUrl}`);
  if (await tryLogin()) return;

  info(`Login failed — bootstrapping tenant '${slug}' via the trial flow`);
  let activationToken = options.activationToken;

  if (!activationToken) {
    let response;
    try {
      response = await request('POST', '/public/start-trial', {
        org: options.org,
        slug,
        email: options.email,
        country_iso: options.countryIso,
      }, { publicHost: true });
    } catch (error) {
      if (String(error.payload?.code) === 'SUBDOMAIN_NOT_AVAILABLE') {
        throw new Error(
          `Tenant '${slug}' already exists but the credentials were rejected. ` +
          'Fix --email/--password, or delete the tenant from platform-admin first.',
        );
      }
      if (error.status === 400 && /captcha/i.test(JSON.stringify(error.payload ?? ''))) {
        throw new Error(
          'Trial signup is CAPTCHA-protected on this environment. Sign up in the browser ' +
          `(slug '${slug}', email ${options.email}), then re-run with --activation-token <token from the activation link>.`,
        );
      }
      throw error;
    }

    const activationUrl = response?.activation_url;
    if (activationUrl) {
      activationToken = activationUrl.split('#token=')[1];
    } else {
      info(`Activation email sent to ${options.email}.`);
      info('Open the link, copy the token after "#token=", and re-run with --activation-token <token>.');
      process.exit(1);
    }
  }

  const activation = await request('POST', '/public/activate-trial', { token: activationToken }, { publicHost: true });
  ok(`Tenant activated: ${activation.tenant_url ?? options.baseUrl}`);
  await apiPost('/auth/password-reset/complete', { token: activation.reset_token, password: options.password });
  ok(`Admin password set for ${options.email}`);

  if (!(await tryLogin())) throw new Error('Login still failing after tenant activation');
}

// ── Lookups ──────────────────────────────────────────────────────────────────

async function companyIdByName(name) {
  return idByName('/companies?limit=500', name);
}

async function departmentIdByName(name, companyName = '') {
  const depts = await getAll('/departments?limit=1000');
  if (!companyName) return firstBy(depts, (item) => item.name === name);
  const companyId = await companyIdByName(companyName);
  return firstBy(depts, (item) => item.name === name && item.company_id === companyId);
}

async function userIdByEmail(email) {
  const needle = lower(email);
  return firstBy(await getAll('/users?limit=1000'), (item) => lower(item.email) === needle);
}

async function appIdByName(name) {
  return idByName('/applications?limit=1000', name);
}

async function projectIdByName(name) {
  const list = await getAll('/portfolio/projects?limit=1000');
  const project = list.find((item) => item.name === name);
  return project?.id ?? project?.project_id ?? '';
}

// Items whose end of validity has passed import as disabled, and the lists default to enabled
// items only: include the disabled ones so their links still resolve.
async function spendIdByName(name) {
  return idByName('/spend-items?limit=1000&includeDisabled=true', name, 'product_name');
}

async function capexIdByDescription(description) {
  return idByName('/budget-lines/summary?nature=capex&limit=500&includeDisabled=true', description, 'description');
}

async function contractIdByName(name) {
  return idByName('/contracts?limit=500', name);
}

async function locationIdByName(name) {
  return idByName('/locations?limit=500', name);
}

async function assetIdByName(name) {
  return idByName('/assets?limit=1000', name);
}

async function interfaceIdByCode(code) {
  return firstBy(await getAll('/interfaces?limit=1000'), (item) => item.interface_id === code);
}

async function connectionIdByName(name) {
  return idByName('/connections?limit=500', name);
}

async function portfolioTeamIdByName(name) {
  return idByName('/portfolio/teams', name);
}

async function appIdsFromNames(names) {
  const ids = [];
  for (const name of names) {
    const id = await appIdByName(name);
    if (id) ids.push(id);
    else warn(`Application '${name}' not found while resolving app IDs`);
  }
  return [...new Set(ids)];
}

// ── Settings ─────────────────────────────────────────────────────────────────

/**
 * EUR for one USD when a refresh leaves a sample year without a rate.
 * About 0.9, the order of magnitude of the euro-dollar rate. A manual rate
 * wins over a later automatic fetch, so the sample amounts stay convertible
 * on a machine that cannot reach the rate sources.
 */
const SAMPLE_USD_RATE_EUR = 0.9;

/** Currencies the sample spends, and the manual rate used when no source provides one. USD only. */
const SAMPLE_FX_FALLBACK = { USD: SAMPLE_USD_RATE_EUR };

function usableStoredRate(rates, currency) {
  if (!rates || typeof rates !== 'object') return null;
  for (const [key, value] of Object.entries(rates)) {
    if (key.toUpperCase() !== currency) continue;
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  }
  return null;
}

/**
 * The sample spends USD in years N-1, N and N+1. The settings save refreshes
 * the current year only, and the lines are imported later, so the refresh
 * answer's still-missing list cannot name those USD years yet. N+2 is included
 * as well: contract amounts are read through the year after next, and the USD
 * contract renews on, so that year would stay missing. Each of these years
 * without a usable USD rate, and each reported pair that has a documented
 * rate, gets that manual rate. A failed or still-running refresh is logged
 * with info: a warning would fail the load.
 */
async function ensureSampleExchangeRates() {
  const years = [BUDGET_YEAR - 1, BUDGET_YEAR, BUDGET_YEAR + 1, BUDGET_YEAR + 2];
  let reported = [];
  try {
    const refresh = await apiPost('/currency/rates/refresh', { years });
    reported = Array.isArray(refresh?.stillMissing) ? refresh.stillMissing : [];
    if (refresh?.completed === false) {
      info('Exchange-rate refresh is still running; years without a rate get the documented manual rate');
    } else if (refresh?.failed) {
      info('Exchange rates were not fetched; years without a rate get the documented manual rate');
    }
  } catch (error) {
    const reason = String(error?.message ?? error).split('\n')[0];
    info(`Exchange-rate refresh did not answer (${reason}); years without a rate get the documented manual rate`);
  }

  let matrix = { rates: [] };
  try {
    matrix = await apiGet('/currency/rates');
  } catch (error) {
    const reason = String(error?.message ?? error).split('\n')[0];
    info(`Exchange-rate list did not answer (${reason}); the documented manual rate is stored for each sample year`);
  }

  const rateFor = (year, currency) => {
    const row = (matrix?.rates ?? []).find((item) => Number(item?.fiscalYear) === year);
    return usableStoredRate(row?.rates, currency);
  };

  const pending = new Map();
  for (const pair of reported) {
    const currency = String(pair?.currency ?? '').trim().toUpperCase();
    const year = Number(pair?.year);
    if (!/^[A-Z]{3}$/.test(currency) || !Number.isInteger(year)) continue;
    pending.set(`${currency}:${year}`, { currency, year });
  }
  for (const year of years) {
    if (rateFor(year, 'USD') == null) pending.set(`USD:${year}`, { currency: 'USD', year });
  }

  const stored = [];
  for (const pair of [...pending.values()].sort((a, b) => a.year - b.year || a.currency.localeCompare(b.currency))) {
    if (rateFor(pair.year, pair.currency) != null) continue;
    const rate = SAMPLE_FX_FALLBACK[pair.currency];
    if (rate == null) {
      info(`No documented fallback rate for ${pair.currency} ${pair.year}`);
      continue;
    }
    await apiPut('/currency/rates/manual', { currency: pair.currency, year: pair.year, rate });
    stored.push(`${pair.currency} ${pair.year}`);
  }
  if (stored.length) info(`Manual exchange rate ${SAMPLE_USD_RATE_EUR} EUR stored for ${stored.join(', ')}`);
  else ok('Exchange rates cover USD for the sample years');
}

// Asset types the data set adds on top of the shipped catalog. 18-assets.csv names them in English
// (the kind column is a match key). The label stored on the tenant is in the dataset language.
const FIXTURE_ASSET_KINDS = [
  { code: 'storage', english: 'Storage', label: t('Storage') },
  { code: 'network_switch', english: 'Network Switch', label: t('Network Switch') },
  { code: 'iot_gateway', english: 'IoT Gateway', label: t('IoT Gateway') },
  { code: 'edge_node', english: 'Edge Node', label: t('Edge Node') },
  { code: 'cloud_instance', english: 'Cloud Instance', label: t('Cloud Instance') },
  { code: 'cloud_database', english: 'Cloud Database', label: t('Cloud Database') },
];

async function setupSettings() {
  info('Configuring base settings');
  await apiPatch('/currency/settings', {
    reportingCurrency: 'EUR',
    defaultSpendCurrency: 'EUR',
    allowedCurrencies: ['EUR', 'USD'],
  });
  await ensureSampleExchangeRates();

  const current = await apiGet('/it-ops/settings');
  const mergeByCode = (existing, additions) => {
    const map = new Map((existing ?? []).map((item) => [item.code, item]));
    for (const item of additions) map.set(item.code, { ...map.get(item.code), ...item });
    return [...map.values()];
  };
  await apiPatch('/it-ops/settings', {
    serverKinds: mergeByCode(current.serverKinds, FIXTURE_ASSET_KINDS.map(({ code, label }) => ({ code, label }))),
    domains: mergeByCode(current.domains, [
      { code: 'fromage-co-local', label: 'fromage-co.local', dns_suffix: 'fromage-co.local' },
      { code: 'kaasmeester-local', label: 'kaasmeester.local', dns_suffix: 'kaasmeester.local' },
      { code: 'formaggio-supremo-local', label: 'formaggio-supremo.local', dns_suffix: 'formaggio-supremo.local' },
    ]),
    entities: mergeByCode(current.entities, [
      { code: 'par_dc1', label: 'PAR-DC1' },
      { code: 'gou_dc1', label: 'GOU-DC1' },
      { code: 'prm_site', label: 'PRM-SITE' },
      { code: 'nyc_off', label: 'NYC-OFF' },
      { code: 'aws_eu', label: 'AWS-EU' },
    ]),
    serverProviders: mergeByCode(current.serverProviders, [
      { code: 'on_prem', label: 'On-premise' },
    ]),
  });
  ok('Base settings configured');
}

async function ensurePortfolioClassification() {
  info('Ensuring portfolio classification');
  const ensure = async (route, entries, extra = () => ({})) => {
    const existing = await getAll(route);
    for (const entry of entries) {
      if (existing.some((item) => lower(item.name) === lower(entry.name))) continue;
      await apiPost(route, { ...entry, ...(await extra(entry)) });
      ok(`Created ${route.split('/').pop()} '${entry.name}'`);
    }
  };

  await ensure('/portfolio/classification/sources', [
    { name: t('Strategic Plan'), description: t('Multi-year strategic roadmap initiatives') },
    { name: t('IT Modernization'), description: t('Technical debt reduction and platform upgrades') },
    { name: t('Business Request'), description: t('Ad-hoc requests from business stakeholders') },
    { name: t('Regulatory Compliance'), description: t('Regulatory and legal requirements') },
  ]);

  await ensure('/portfolio/classification/categories', [
    { name: t('Digital Transformation'), description: t('Innovation and digital business capabilities') },
    { name: t('Business Applications'), description: t('ERP, CRM, HR and core business systems') },
    { name: t('Infrastructure'), description: t('Servers, networks, cloud and datacenter') },
    { name: t('Security & Compliance'), description: t('Cybersecurity, identity and compliance') },
    { name: t('Data & Analytics'), description: t('BI, data platforms and advanced analytics') },
  ]);

  const categories = await getAll('/portfolio/classification/categories');
  const categoryId = (name) => firstBy(categories, (item) => lower(item.name) === lower(name));
  const streams = await getAll('/portfolio/classification/streams');
  for (const [name, description, category] of [
    [t('Cheese Production Excellence'), t('Optimize production, aging and quality'), t('Digital Transformation')],
    [t('Digital Commerce'), t('Online sales channels and the services behind them'), t('Digital Transformation')],
    [t('Customer Experience'), t('Improve B2B and B2C customer interactions'), t('Business Applications')],
    [t('Core Business Systems'), t('ERP, HR, finance and purchasing processes'), t('Business Applications')],
    [t('IT Foundation'), t('Core IT infrastructure and shared services'), t('Infrastructure')],
    [t('Cyber Resilience'), t('Network, identity and endpoint protection'), t('Security & Compliance')],
    [t('Data Platform'), t('Shared data, data contracts and analytics foundations'), t('Data & Analytics')],
  ]) {
    if (streams.some((item) => lower(item.name) === lower(name))) continue;
    const category_id = categoryId(category);
    if (!category_id) {
      warn(`Category '${category}' not found; skipping stream '${name}'`);
      continue;
    }
    await apiPost('/portfolio/classification/streams', { name, description, category_id });
    ok(`Created stream '${name}'`);
  }
}

// The recommended dimensions every tenant starts with (cost pool, IT tower, purpose, priority)
// and the optional recurrence pack come from the tenant's own seed, in its language: the runner
// adds the ones the tenant lacks (POST /analytics-axes/recommended, in the tenant's seed
// language). The budget files name their values in English, as an English tenant's seed
// does; GET /analytics-axes/recommended gives the tenant's value of each one ("Matériel" for
// "Hardware" on a French tenant), so the budget import never creates an English value next to
// the tenant's own.

/** The `analytics:<code>` columns of the budget files that hold a recommended dimension -> its key. */
const RECOMMENDED_COLUMNS = { cost_pool: 'cost_pool', it_tower: 'it_tower', purpose: 'purpose', priority: 'priority', recurrence: 'recurrence' };

/**
 * Adds the recommended dimensions the tenant lacks, in its seed language, and returns that
 * language. The data set's own dimensions are named in it too.
 */
async function ensureRecommendedDimensions() {
  info('Ensuring the recommended analytics dimensions');
  const state = await apiGet('/analytics-axes/recommended');
  const language = resolveFixtureLanguage(state.language);
  const missing = state.items.filter((item) => !item.present).map((item) => item.code);
  if (!missing.length) return language;
  const result = await apiPost('/analytics-axes/recommended', { codes: missing, language: state.language });
  for (const created of result.created) ok(`Created analytics dimension '${created.name}' (${created.values_created} values)`);
  return language;
}

/**
 * Per budget file column code, the tenant's dimension that stands for the recommended one (its
 * code, the nature it is restricted to) and its value name for each English seed name; and the
 * code of an older tenant's PP&E type dimension, if it has one.
 */
async function recommendedColumns() {
  const state = await apiGet('/analytics-axes/recommended');
  const axes = items(await apiGet('/analytics-axes'));
  const byKey = new Map(state.items.map((item) => [item.code, item]));
  const missingValues = [];
  const files = Object.entries(BUDGET_ITEM_FILES).map(([scope, file]) => ({ scope, rows: readCsv(file) }));
  const dimensions = {};
  for (const [column, key] of Object.entries(RECOMMENDED_COLUMNS)) {
    const item = byKey.get(key);
    if (!item?.present || !item.axis_code) throw new Error(`The tenant has no ${key} dimension`);
    const axis = axes.find((candidate) => candidate.id === item.axis_id);
    const names = new Map();
    for (const value of item.values) {
      // Older workspaces can have only part of a recommended list. Add just the values
      // used by the examples, through the dimension import before the budget file.
      if (!value.name && files.some(({ scope, rows }) =>
        (!axis?.applies_to || axis.applies_to === scope)
          && rows.some((row) => row[`analytics:${column}`] === value.english_name))) {
        missingValues.push([item.axis_code, value.english_name]);
      }
      names.set(lower(value.english_name), value.name ?? value.english_name);
    }
    dimensions[column] = { code: item.axis_code, name: item.name, appliesTo: axis?.applies_to ?? null, names };
  }
  const ppeType = axes.find((axis) => lower(axis.code) === 'ppe_type');
  if (ppeType) {
    const values = await listAllPages(`/analytics-categories?axis_id=${ppeType.id}&includeDisabled=true`);
    const existing = new Set(values.map((value) => lower(value.name)));
    const capex = files.find((file) => file.scope === 'capex');
    for (const name of new Set(capex.rows.map(ppeTypeValue))) {
      if (!existing.has(lower(name))) missingValues.push([ppeType.code, name]);
    }
    info(`${ppeType.name}: filled on the CAPEX lines from the cost pool (Hardware, else Software)`);
  }
  return { dimensions, ppeType: ppeType ? ppeType.code : null, missingValues };
}

function ppeTypeValue(row) {
  return lower(row['analytics:cost_pool']) === 'hardware' ? 'Hardware' : 'Software';
}

/**
 * The rows of a budget file with the recommended dimensions' columns renamed to the tenant's
 * dimension codes and their English values replaced by the tenant's. A value that is not in the
 * seed is a fixture error. A dimension restricted to the other nature (the investment type of an
 * older tenant standing for the purpose) leaves its column empty on these rows.
 *
 * A tenant created before the recommended dimensions still has the PP&E type dimension, required
 * on CAPEX lines (backend/src/analytics/capex-dimensions.seed.ts). The files carry no PP&E type:
 * it follows the cost pool there, Hardware for hardware and Software for the rest.
 */
function withTenantDimensions(rows, scope, { dimensions, ppeType }) {
  const skipped = new Set();
  const mapped = rows.map((row) => {
    const out = {};
    if (scope === 'capex' && ppeType) {
      out[`analytics:${ppeType}`] = ppeTypeValue(row);
    }
    for (const [column, value] of Object.entries(row)) {
      const dimension = column.startsWith('analytics:') ? dimensions[column.slice('analytics:'.length)] : null;
      if (!dimension) {
        out[column] = value;
        continue;
      }
      const text = normalizeValue(value);
      let name = '';
      if (text && dimension.appliesTo && dimension.appliesTo !== scope) skipped.add(dimension.name);
      else if (text) {
        name = dimension.names.get(lower(text));
        if (!name) throw new Error(`${BUDGET_ITEM_FILES[scope]}: '${text}' is no value of the recommended ${column}`);
      }
      out[`analytics:${dimension.code}`] = name;
    }
    return out;
  });
  for (const name of skipped) info(`${name} applies to ${scope === 'opex' ? 'CAPEX' : 'OPEX'} lines only: left empty on the ${scope === 'opex' ? 'OPEX' : 'CAPEX'} lines`);
  return mapped;
}

// ── Budget: analytics dimensions, costed lines, monthly rows ─────────────────
//
// The budget files (26-30) come from tools/generate-budget.mjs. Cost centres,
// dimension values and calendars import like any master data. The two item
// files (14, 15) and the monthly amounts (29) keep their old shape: they are
// converted at load time by backend/scripts/lib/budget-file.mjs and sent through the
// budget file routes (preflight, then import), one file per list. Costed lines
// (quantity × price, file 30) still go through the versions API. The item files
// and the monthly rows are keyed by item name, because item numbers only exist
// once the lines are imported: both steps resolve the names against the tenant
// first.

// The fixture's own dimensions, after the recommended ones, in the tenant's seed language
// (fixture-dimensions.mjs). The business domain says which part of the business a line serves
// (the IT tower says which part of IT); the budget reference groups the lines of one order or
// program. A dimension already there keeps its name: a sample data load creates these two.

async function ensureAnalyticsAxes(language) {
  info('Ensuring analytics dimensions');
  const existing = items(await apiGet('/analytics-axes'));
  for (const axis of fixtureDimensions(language)) {
    if (existing.some((item) => lower(item.code) === axis.code)) continue;
    await apiPost('/analytics-axes', { code: axis.code, name: axis.name, description: axis.description, sort_order: axis.sort_order });
    ok(`Created analytics dimension '${axis.name}'`);
  }
}

// Every page of a list (`page` and `limit`, with a page cap). See list-all-pages.mjs.
const listAllPages = paginatedList(apiGet);

async function budgetItemIndex() {
  // Items whose end of validity has passed list as disabled: fetch both statuses.
  const spend = [...(await listAllPages('/spend-items?status=enabled')), ...(await listAllPages('/spend-items?status=disabled'))];
  const capex = await listAllPages('/budget-lines/summary?nature=capex&includeDisabled=true');
  return {
    opex: new Map(spend.map((item) => [item.product_name, item])),
    capex: new Map(capex.map((item) => [item.description, item])),
  };
}

async function ensureCostedLines(index) {
  info('Writing costed lines (quantity × price)');
  const calendars = await listAllPages('/working-day-profiles');
  const calendarId = (code) => firstBy(calendars, (item) => lower(item.code) === lower(code));
  const groups = new Map();
  for (const row of readCsv('30-costed-lines.csv')) {
    const key = `${row.item_type}|${row.item_name}|${row.year}|${row.measure}`;
    if (!groups.has(key)) groups.set(key, { ...row, lines: [] });
    groups.get(key).lines.push(row);
  }
  let written = 0;
  // Keep the same calculation row across fiscal years, as a column copy does.
  const rowKeys = new Map();
  for (const group of groups.values()) {
    const item = index[group.item_type]?.get(group.item_name);
    if (!item) { warn(`Costed lines: ${group.item_type} '${group.item_name}' not found`); continue; }
    const year = Number(group.year);
    const versions = items(await apiGet(`/budget-lines/${item.id}/versions`));
    let version = versions.find((v) => Number(v.budget_year) === year);
    if (!version) version = await apiPost(`/budget-lines/${item.id}/versions`, { budget_year: year });
    const keyOf = (line) => JSON.stringify([item.id, group.measure, line.label]);
    const lines = group.lines.map((line) => {
      const calendar = line.calendar_code ? calendarId(line.calendar_code) : null;
      if (line.calendar_code && !calendar) throw new Error(`Costed lines: calendar '${line.calendar_code}' not found`);
      return {
        row_key: rowKeys.get(keyOf(line)),
        label: line.label,
        quantity_unit: line.quantity_unit,
        quantity: line.quantity,
        unit_price: line.unit_price,
        price_basis: line.price_basis,
        frequency: line.frequency,
        days_per_month: line.days_per_month || null,
        period_start: line.period_start,
        period_end: line.period_end,
        working_day_profile_id: calendar,
      };
    });
    const saved = await apiPost(`/budget-lines/versions/${version.id}/amounts/bulk-upsert`, { kind: 'lines', year, measure: group.measure, lines });
    const round = saved.round_inputs.find((input) => input.measure === group.measure);
    for (const line of round.lines) rowKeys.set(keyOf(line), line.row_key);
    written += 1;
  }
  ok(`Costed lines written on ${written} item columns`);
}

/**
 * The fixture's HTTP client, reduced to what the budget file helper needs:
 * `{ status, data }` for every answer. The fixture's `request` throws on a
 * non-2xx, so its status and payload are turned back into a result.
 */
async function budgetRequest(method, route, { bytes, filename, snapshot } = {}) {
  try {
    const data = await request(method, route, undefined, {
      uploadBytes: bytes,
      uploadName: filename,
      uploadFields: snapshot === undefined ? undefined : { snapshot: JSON.stringify(snapshot) },
    });
    return { status: 200, data };
  } catch (error) {
    return { status: error.status ?? 0, data: error.payload ?? null };
  }
}

/**
 * Y: the calendar year the source files' relative `y_*` columns are read against. The dataset's
 * year moved by the shift when one is given (server mode, --shift-years), else the current year.
 */
const BUDGET_YEAR = options.yearShift === null ? new Date().getFullYear() : DATASET_YEAR + YEAR_SHIFT;

const BUDGET_ITEM_FILES = { opex: '14-spend-items.csv', capex: '15-capex-items.csv' };

/**
 * Line name -> the line's reference (`BL-n`), for the lines that already exist in the tenant. A
 * budget file names a line by it; the CAPEX list's `item_number` is the line's CPX number, which a
 * bare number no longer names (a bare number is a BL number since lot C1b).
 */
function numbersByName(index, scope) {
  const field = scope === 'opex' ? 'product_name' : 'description';
  return new Map([...index[scope].values()].map((item) => [item[field], String(item.reference)]));
}

/** The rows the old files marked disabled without an end date. */
function disabledWithoutDate(rows) {
  return rows.filter((row) => lower(row.status) === 'disabled' && !normalizeValue(row.disabled_at));
}

/** One item file, converted to a lines file and loaded through the two routes. */
async function importBudgetLines(scope, tenantDimensions, existingNumbers, language) {
  const name = BUDGET_ITEM_FILES[scope];
  const rows = withFixtureDimensionValues(withTenantDimensions(readCsv(name), scope, tenantDimensions), language);
  const dated = disabledWithoutDate(rows);
  if (dated.length) {
    info(`${name}: ${dated.length} disabled rows without a date are written as ended on ${BUDGET_YEAR - 1}-12-31`);
  }
  info(`Importing ${name} as the ${scope === 'opex' ? 'OPEX' : 'CAPEX'} budget file`);
  const csvText = buildLinesFile(scope, rows, { year: BUDGET_YEAR, existingNumbers });
  const result = await loadBudgetFile({ request: budgetRequest, scope, csvText, filename: name });
  ok(`Imported ${name}: ${result.rows} rows, ${result.created} created, ${result.updated} updated, ${result.unchanged} unchanged ` +
    `(preflight ${(result.preflightMs / 1000).toFixed(1)} s, import ${(result.importMs / 1000).toFixed(1)} s)`);
  return result;
}

/** The OPEX and CAPEX lines through the budget file, then the refreshed index. */
async function importBudgetItems(language, tenantDimensions) {
  const before = await budgetItemIndex();
  for (const scope of ['opex', 'capex']) {
    await importBudgetLines(scope, tenantDimensions, numbersByName(before, scope), language);
  }
  return budgetItemIndex();
}

/** The monthly amounts (file 29), one budget file per scope. */
async function importMonthlyBudgetFiles(index) {
  info('Importing monthly budget rows');
  const rows = readCsv('29-budget-rows.csv');
  const partial = rows.filter((row) => !/^\d{4}-01-01$/.test(row.period_start) || !/^\d{4}-12-31$/.test(row.period_end));
  if (partial.length) {
    info(`${partial.length} of ${rows.length} budget rows cover part of the year only (the file has no period column)`);
  }
  const counts = {};
  for (const scope of ['opex', 'capex']) {
    const scopeRows = rows.filter((row) => row.item_type === scope);
    const missing = scopeRows.filter((row) => !index[scope].has(row.item_name));
    if (missing.length) warn(`Budget rows: ${missing.length} ${scope} rows without an item, skipped`);
    const csvText = buildMonthlyFile(scope, scopeRows, { numbersByName: numbersByName(index, scope) });
    const result = await loadBudgetFile({ request: budgetRequest, scope, csvText, filename: `29-budget-rows-${scope}.csv` });
    ok(`Imported monthly ${scope === 'opex' ? 'OPEX' : 'CAPEX'} rows: ${result.rows} rows, ${result.created} created, ` +
      `${result.updated} updated, ${result.unchanged} unchanged (preflight ${(result.preflightMs / 1000).toFixed(1)} s, ` +
      `import ${(result.importMs / 1000).toFixed(1)} s)`);
    counts[scope] = result;
  }
  return { rows: rows.length, partial: partial.length, ...counts };
}

async function runBudget(index) {
  await ensureCostedLines(index);
  await importMonthlyBudgetFiles(index);
}

// ── Chart of accounts ────────────────────────────────────────────────────────

async function ensureCoa(name, code, scope, countryIso = undefined) {
  const coas = await apiGet('/chart-of-accounts?limit=500');
  const existing = items(coas).find((coa) => coa.name === name);
  if (existing) return existing.id;
  await apiPost('/chart-of-accounts', {
    code,
    name,
    scope,
    ...(countryIso ? { country_iso: countryIso } : {}),
  });
  const refreshed = await apiGet('/chart-of-accounts?limit=500');
  const created = items(refreshed).find((coa) => coa.name === name);
  if (!created) throw new Error(`Failed to create CoA '${name}'`);
  return created.id;
}

async function importCsv(name, route, extraQuery = '') {
  info(`Importing ${name}`);
  const result = await uploadCsv(`${route}?dryRun=false${extraQuery}`, name);
  if (result?.ok === false) throw new Error(`${name} import returned ok=false:\n${JSON.stringify(result, null, 2)}`);
  ok(`Imported ${name}`);
  return result;
}

/**
 * Fills the default criteria of every demand, in the workspace language, so the list
 * shows distinct scores. The criterion ids belong to the tenant: they are resolved by
 * name and label. A tenant whose criteria are not that set is left as it is. A demand
 * that already holds these values is left as it is, so a re-run changes nothing.
 */
async function scoreRequests() {
  const payload = await apiGet('/portfolio/criteria');
  const criteria = Array.isArray(payload) ? payload : items(payload);
  const requests = await getAll('/portfolio/requests?limit=1000&status=all');
  const plan = planDemandScores(criteria, requests, t);
  if (plan.skipped) {
    info(`Demand scores left as they are: ${plan.reason}.`);
    return;
  }
  for (const name of plan.missing) warn(`Demand '${name}' not found; its score was not set`);
  let updated = 0;
  let unchanged = 0;
  for (const assignment of plan.assignments) {
    if (sameCriteriaValues(assignment.current, assignment.criteria_values)) {
      unchanged += 1;
      continue;
    }
    try {
      await apiPost(`/portfolio/criteria/requests/${assignment.requestId}/score`, {
        criteria_values: assignment.criteria_values,
      });
      updated += 1;
    } catch (error) {
      const payloadText = typeof error?.payload === 'string' ? error.payload : JSON.stringify(error?.payload ?? '');
      if (error?.status === 400 && /converted/i.test(`${error.message}\n${payloadText}`)) {
        warn(`Demand '${assignment.name}' is converted; its score was left as it is`);
        continue;
      }
      throw error;
    }
  }
  ok(`Demand scores: ${updated} set, ${unchanged} already set`);
}

/**
 * Fills the default criteria of every project the roadmap computes (PROJECT_SCORES), like
 * scoreRequests: a tenant whose criteria are not the default set is left as it is, and a project
 * that already holds these values is left as it is. The converted project keeps its demand's score.
 */
async function scoreProjects() {
  const payload = await apiGet('/portfolio/criteria');
  const criteria = Array.isArray(payload) ? payload : items(payload);
  const projects = await getAll('/portfolio/projects?limit=1000&status=all');
  const plan = planScores(criteria, projects, PROJECT_SCORES, t);
  if (plan.skipped) {
    info(`Project scores left as they are: ${plan.reason}.`);
    return;
  }
  for (const name of plan.missing) warn(`Project '${name}' not found; its score was not set`);
  let updated = 0;
  for (const assignment of plan.assignments) {
    if (sameCriteriaValues(assignment.current, assignment.criteria_values)) continue;
    await apiPost(`/portfolio/criteria/projects/${assignment.id}/score`, { criteria_values: assignment.criteria_values });
    updated += 1;
  }
  ok(`Project scores: ${updated} set, ${plan.assignments.length - updated} already set`);
}

/**
 * The best-scored demand (Cave Climate Digital Twin, already approved) becomes a project.
 * A re-run finds the link the conversion wrote. The requests file still says approved, so
 * a later import puts the status back: the link is kept and the status is set to converted
 * again, without a second project.
 */
const CAVE_REQUEST_NAME = t('Cave Climate Digital Twin');

async function caveProjectId() {
  const requests = await getAll('/portfolio/requests?limit=1000&status=all');
  const request = requests.find((item) => item.name === CAVE_REQUEST_NAME);
  if (!request?.id) return '';
  const detail = await apiGet(`/portfolio/requests/${request.id}?include=projects`);
  const linked = Array.isArray(detail?.resulting_projects) ? detail.resulting_projects : [];
  return linked[0]?.id ?? '';
}

async function ensureCaveRequestConverted() {
  const requests = await getAll('/portfolio/requests?limit=1000&status=all');
  const request = requests.find((item) => item.name === CAVE_REQUEST_NAME);
  if (!request?.id) {
    warn(`Demand '${CAVE_REQUEST_NAME}' not found; it was not converted`);
    return;
  }
  const projectId = await caveProjectId();
  // The conversion copies the demand's line. A project converted with --skip-relations still needs it.
  if (!options.skipRelations) {
    const id = await spendIdByName(t('CaveGuard IoT Platform'));
    await apiPost(`/portfolio/requests/${request.id}/costs/lines`, { id });
    if (projectId) await apiPost(`/portfolio/projects/${projectId}/costs/lines`, { id });
  }
  if (projectId) {
    if (request.status !== 'converted') {
      await apiPatch(`/portfolio/requests/${request.id}`, { status: 'converted' });
    }
    return;
  }
  if (request.status !== 'approved') {
    warn(`Demand '${CAVE_REQUEST_NAME}' is '${request.status}'; it was not converted`);
    return;
  }
  await apiPost(`/portfolio/requests/${request.id}/convert`, {
    planned_start: portfolioDate(CAVE_PROJECT.planned_start),
    planned_end: portfolioDate(CAVE_PROJECT.planned_end),
    estimated_effort_it: CAVE_PROJECT.estimated_effort_it,
    estimated_effort_business: CAVE_PROJECT.estimated_effort_business,
  });
  ok(`Converted '${CAVE_REQUEST_NAME}' into a project`);
}

/** The data set's own dimension values, named in the tenant's seed language. English sends the file as it is. */
async function importAnalyticsValues(language, missingValues) {
  const name = '27-analytics-values.csv';
  info(`Importing ${name}`);
  const text = analyticsValuesText(language, fixtureText(name), missingValues);
  const result = await request('POST', '/analytics-categories/import?dryRun=false', undefined, {
    uploadBytes: Buffer.from(text, 'utf8'),
    uploadName: name,
  });
  if (result?.ok === false) throw new Error(`${name} import returned ok=false:\n${JSON.stringify(result, null, 2)}`);
  ok(`Imported ${name}`);
  return result;
}

async function importAccounts(coaId, name) {
  info(`Importing ${name} into CoA ${coaId}`);
  const result = await uploadCsv(`/chart-of-accounts/${coaId}/accounts/import?dryRun=false`, name);
  if (result?.ok === false) throw new Error(`${name} import returned ok=false:\n${JSON.stringify(result, null, 2)}`);
  ok(`Imported ${name}`);
}

async function assignCompanyCoa(companyName, coaId) {
  const companyId = await companyIdByName(companyName);
  if (!companyId) {
    warn(`Company '${companyName}' not found; skipping CoA assignment`);
    return;
  }
  await apiPatch(`/companies/${companyId}`, { coa_id: coaId });
}

// Earlier versions of the fixture built their own group chart (accounts 6100-6400)
// and copied those accounts into every local chart. Group reporting now uses the
// IFRS chart the tenant is provisioned with: each local account maps to one of its
// 14 consolidation accounts. Remove the old group accounts on tenants built before.
const LEGACY_GROUP_COA = 'IFRS Group Chart';
const LEGACY_GROUP_ACCOUNTS = new Set(['6100', '6200', '6300', '6400']);

async function removeLegacyGroupAccounts(coaIds) {
  const accounts = await getAll('/accounts?limit=1000');
  const legacy = accounts.filter((account) => coaIds.includes(account.coa_id) && LEGACY_GROUP_ACCOUNTS.has(String(account.account_number)));
  for (const account of legacy) {
    try {
      await apiDelete(`/accounts/${account.id}`);
    } catch (error) {
      warn(`Could not remove legacy group account ${account.account_number}: ${error.message}`);
    }
  }
  if (legacy.length) ok(`Removed ${legacy.length} legacy group account(s) from the local charts`);

  const coas = items(await apiGet('/chart-of-accounts?limit=500'));
  const legacyCoa = coas.find((coa) => coa.name === LEGACY_GROUP_COA);
  if (legacyCoa) {
    try {
      await apiDelete(`/chart-of-accounts/${legacyCoa.id}`);
      ok(`Removed legacy chart '${LEGACY_GROUP_COA}'`);
    } catch (error) {
      warn(`Could not remove legacy chart '${LEGACY_GROUP_COA}': ${error.message}`);
    }
  }
}

// Chart roles: each local chart is its country's default chart, and the IFRS chart the
// tenant is provisioned with is both the default for other countries and the
// consolidation chart every local account maps to.
async function ensureChartRoles(localCharts) {
  let coas = items(await apiGet('/chart-of-accounts?limit=500'));
  for (const [country, coaId] of Object.entries(localCharts)) {
    const chart = coas.find((coa) => coa.id === coaId);
    if (chart?.is_default) continue;
    await apiPatch(`/chart-of-accounts/${coaId}`, { is_default: true });
    ok(`${chart?.code ?? coaId} is the default chart for ${country}`);
  }

  const ifrs = coas.find((coa) => coa.scope === 'GLOBAL' && coa.code === 'IFRS');
  if (!ifrs) {
    warn('No IFRS chart (GLOBAL scope, code IFRS): load the IFRS template, then re-run so the local accounts have a consolidation chart');
    return;
  }
  if (!ifrs.is_global_default) {
    await apiPatch(`/chart-of-accounts/${ifrs.id}/global-default`);
    ok('IFRS is the default chart for other countries');
  }
  // Always: the call is idempotent and resyncs the consolidation names of the local accounts
  // from IFRS (an import or an older tenant may hold names typed by hand).
  const result = await apiPatch(`/chart-of-accounts/${ifrs.id}/consolidation`);
  ok(`IFRS is the consolidation chart (${result?.resynced ?? 0} account(s) resynced, ${result?.outside ?? 0} outside it)`);

  coas = items(await apiGet('/chart-of-accounts?limit=500'));
  for (const coaId of Object.values(localCharts)) {
    const chart = coas.find((coa) => coa.id === coaId);
    const outside = chart?.accounts_outside_count ?? 0;
    const unmapped = chart?.accounts_unmapped_count ?? 0;
    if (outside || unmapped) {
      warn(`${chart?.code ?? coaId}: ${outside} account(s) outside the consolidation chart, ${unmapped} without consolidation account`);
    }
  }
}

async function setupCoas() {
  const fr = await ensureCoa('France PCG', 'FR-PCG', 'COUNTRY', 'FR');
  const nl = await ensureCoa('Netherlands RGS', 'NL-RGS', 'COUNTRY', 'NL');
  const it = await ensureCoa('Italy PDC', 'IT-PDC', 'COUNTRY', 'IT');
  const us = await ensureCoa('US GAAP', 'US-GAAP', 'COUNTRY', 'US');

  await removeLegacyGroupAccounts([fr, nl, it, us]);
  await importAccounts(fr, '03-accounts-fr.csv');
  await importAccounts(nl, '04-accounts-nl.csv');
  await importAccounts(it, '05-accounts-it.csv');
  await importAccounts(us, '06-accounts-us.csv');

  await assignCompanyCoa('Fromage & Co SA', fr);
  await assignCompanyCoa('Kaasmeester BV', nl);
  await assignCompanyCoa('Formaggio Supremo SRL', it);
  await assignCompanyCoa('Fromage & Co Inc.', us);
  await ensureChartRoles({ FR: fr, NL: nl, IT: it, US: us });
  ok('CoA setup complete');
}

// ── Companies / locations ────────────────────────────────────────────────────

async function cleanupBootstrapCompany() {
  // Trial activation seeds a company named after the org; the CSV import
  // brings the real legal entities, so drop the placeholder if both exist.
  const companies = await getAll('/companies?limit=500');
  const csvNames = new Set(readCsv('01-companies.csv').map((row) => row.name));
  const placeholder = companies.find((item) => item.name === options.org && !csvNames.has(item.name));
  if (!placeholder) return;
  try {
    await apiDelete(`/companies/${placeholder.id}`);
    ok(`Removed bootstrap placeholder company '${options.org}'`);
  } catch {
    try {
      await apiPatch(`/companies/${placeholder.id}`, { status: 'disabled' });
      warn(`Could not delete placeholder company '${options.org}'; disabled it instead`);
    } catch {
      warn(`Could not delete or disable placeholder company '${options.org}'`);
    }
  }
}

// Fixture site codes (used by 18-assets.csv and the connection entities) mapped
// to real locations. Location references are server-generated, so lookups are
// by name.
const LOCATIONS = {
  'PAR-DC1': { name: t('Paris Data Center'), hosting_type: 'on_prem', company: 'Fromage & Co SA', country_iso: 'FR', city: 'Paris' },
  'GOU-DC1': { name: t('Gouda Server Room'), hosting_type: 'on_prem', company: 'Kaasmeester BV', country_iso: 'NL', city: 'Gouda' },
  'PRM-SITE': { name: t('Parma Server Room'), hosting_type: 'on_prem', company: 'Formaggio Supremo SRL', country_iso: 'IT', city: 'Parma' },
  'PAR-CAVE': { name: t('Paris Cheese Caves'), hosting_type: 'on_prem', company: 'Fromage & Co SA', country_iso: 'FR', city: 'Paris' },
  'NYC-OFF': { name: t('New York Office'), hosting_type: 'on_prem', company: 'Fromage & Co Inc.', country_iso: 'US', city: 'New York' },
  'AWS-EU': { name: 'AWS eu-west-1', hosting_type: 'public_cloud', provider: 'aws', country_iso: 'IE', city: 'Dublin', region: 'eu-west-1', additional_info: t('AWS Ireland region') },
};

async function ensureLocations() {
  info('Ensuring locations');
  const locationIdByFixtureCode = new Map();
  for (const [code, def] of Object.entries(LOCATIONS)) {
    const { company, ...fields } = def;
    const body = { ...fields, operating_company_id: company ? await companyIdByName(company) : undefined };
    let id = await locationIdByName(def.name);
    if (id) {
      await apiPatch(`/locations/${id}`, body);
    } else {
      const created = await apiPost('/locations', body);
      id = created?.id ?? (await locationIdByName(def.name));
      ok(`Created location ${def.name}`);
    }
    locationIdByFixtureCode.set(code, id);
  }
  return locationIdByFixtureCode;
}

// Notes this fixture wrote before lot C3, replaced on a tenant loaded by an older fixture. A note
// someone edited by hand is never overwritten. The cluster note was written with two hosts before
// lot C3 and with the third host after the upgrade; both values are the fixture's own.
const REPLACED_ASSET_NOTES = {
  'PAR-VSPHERE-CL01': [
    'vSphere cluster of PAR-ESX-01 and PAR-ESX-02 — HA and DRS',
    'vSphere cluster of PAR-ESX-01, PAR-ESX-02 and PAR-ESX-05 — HA and DRS',
  ],
  'PAR-SAN-01': ['NetApp FAS2750 — 50TB usable, primary SAN for all VMs'],
};

// Assets are created through POST /assets (the CSV import resolves locations by
// their server-generated reference, which a fixture cannot know upfront).
async function ensureAssets(locationIdByFixtureCode) {
  info('Ensuring assets');
  const settings = await apiGet('/it-ops/settings');
  const codeByLabel = (list) => {
    const map = new Map();
    for (const item of list ?? []) {
      map.set(lower(item.code), item.code);
      map.set(lower(item.label), item.code);
    }
    return map;
  };
  const kindCodes = codeByLabel(settings.serverKinds);
  // The file still says "Network Switch" when the stored label is the dataset's translation.
  for (const item of FIXTURE_ASSET_KINDS) kindCodes.set(lower(item.english), item.code);
  const locations = await getAll('/locations?limit=500');
  const locationById = new Map(locations.map((item) => [item.id, item]));
  const existingAssets = await getAll('/assets?limit=1000');
  const existing = new Set(existingAssets.map((item) => item.name));
  // CSV hostnames are FQDNs; the API wants a bare hostname + a domain code.
  const domainBySuffix = new Map((settings.domains ?? []).filter((d) => d.dns_suffix).map((d) => [lower(d.dns_suffix), d.code]));
  const splitFqdn = (value) => {
    if (!value || !value.includes('.')) return { hostname: value || null, domain: null };
    const [hostname, ...rest] = value.split('.');
    const domain = domainBySuffix.get(lower(rest.join('.')));
    if (!domain) warn(`No DNS domain matches '${rest.join('.')}'; keeping bare hostname '${hostname}'`);
    return { hostname, domain: domain ?? null };
  };

  for (const row of readCsv('18-assets.csv')) {
    if (existing.has(row.name)) {
      const asset = existingAssets.find((item) => item.name === row.name);
      const replaced = REPLACED_ASSET_NOTES[row.name];
      if (asset && replaced) {
        const current = await apiGet(`/assets/${asset.id}`);
        if (replaced.includes(current?.notes)) {
          await apiPatch(`/assets/${asset.id}`, { notes: row.notes || null });
          ok(`Replaced the notes of '${row.name}'`);
        }
      }
      // Older fixtures marked the firewalls PAR-FW-01 and PAR-FW-02 as clusters (with no member):
      // an asset the file no longer calls a cluster becomes a plain asset again, unless someone
      // gave it members since (the server refuses the switch then).
      if (asset?.is_cluster && !boolValue(row.is_cluster)) {
        const members = items(await apiGet(`/assets/${asset.id}/members`));
        if (members.length > 0) warn(`'${row.name}' has members; it stays a cluster`);
        else await apiPatch(`/assets/${asset.id}`, { is_cluster: false });
      }
      continue;
    }
    const locationId = locationIdByFixtureCode.get(row.location_code);
    if (!locationId) {
      warn(`Unknown location code '${row.location_code}' for asset '${row.name}'`);
      continue;
    }
    const location = locationById.get(locationId);
    const kind = kindCodes.get(lower(row.kind));
    if (!kind) {
      warn(`Unknown asset kind '${row.kind}' for '${row.name}'`);
      continue;
    }
    const operating_system = row.operating_system?.trim() ? row.operating_system.trim() : null;
    await apiPost('/assets', {
      name: row.name,
      kind,
      environment: row.environment,
      provider: location?.hosting_type === 'public_cloud' ? (location?.provider || 'other') : 'on_prem',
      location_id: locationId,
      is_cluster: boolValue(row.is_cluster),
      status: lower(row.status) || 'active',
      go_live_date: row.go_live_date || null,
      end_of_life_date: row.end_of_life_date || null,
      ...splitFqdn(row.hostname),
      operating_system,
      notes: row.notes || null,
    });
  }
  ok('Assets ensured');
}

// Hardware info on a few physical assets. The Netbox test inventory
// (backend/fixtures/fromage-co/netbox) relies on these serials: GOU-NAS-01 carries the
// serial of the Netbox device GOU-SYNO-01, so the sync matches by serial and
// renames the asset. PAR-SAN-02 carries the serial Netbox already has, so
// nothing changes. PRM-ESX-01 carries a stale serial and model that Netbox
// overwrites.
const ASSET_HARDWARE = [
  { name: 'GOU-NAS-01', serial_number: 'SYN-GOU-NAS01', manufacturer: 'Synology', model: 'RS1221+' },
  { name: 'PAR-SAN-02', serial_number: 'NTAP-PAR-SAN02', manufacturer: 'NetApp', model: 'FAS2720' },
  { name: 'PRM-ESX-01', serial_number: 'OLD-PRM-ESX01', manufacturer: 'Dell', model: 'PowerEdge R640' },
];

async function ensureAssetHardwareInfo() {
  info('Ensuring asset hardware info');
  for (const { name, ...fields } of ASSET_HARDWARE) {
    const assetId = await assetIdByName(name);
    if (!assetId) {
      warn(`Asset '${name}' not found while setting hardware info`);
      continue;
    }
    const current = await apiGet(`/assets/${assetId}/hardware-info`);
    const unchanged = current && Object.entries(fields).every(([key, value]) => normalizeValue(current[key]) === value);
    if (unchanged) continue;
    await apiPost(`/assets/${assetId}/hardware-info`, fields);
    ok(`Hardware info set on ${name}`);
  }
}

// Two assets share the name NYC-SW-01 on purpose. The Netbox device of the same
// name then has two candidates at the same deduplication level, which the sync
// must report as ambiguous instead of merging.
async function ensureDuplicateAssetName() {
  info('Ensuring the duplicate asset name used by the Netbox ambiguity case');
  const duplicates = (await getAll('/assets?limit=1000')).filter((item) => normalizeValue(item.name) === 'NYC-SW-01');
  if (duplicates.length >= 2) return;
  if (duplicates.length === 0) {
    warn("Asset 'NYC-SW-01' not found; skipping the duplicate");
    return;
  }
  const template = await apiGet(`/assets/${duplicates[0].id}`);
  await apiPost('/assets', {
    name: 'NYC-SW-01',
    kind: template.kind,
    environment: template.environment,
    provider: template.provider,
    location_id: template.location_id,
    status: 'active',
    operating_system: template.operating_system ?? null,
    notes: 'Duplicate name kept on purpose for the Netbox sync ambiguity case',
  });
  ok('Created the second asset named NYC-SW-01');
}

// Two assets the Netbox inventory knows under another name. The first one
// shares its IP address with the Netbox device, the second shares nothing and
// can only be tied by hand in the preview.
async function ensureRenamedAssets() {
  info('Ensuring the renamed assets used by the Netbox address and manual link cases');
  const assets = await getAll('/assets?limit=1000');
  const template = assets.find((item) => normalizeValue(item.name) === 'PAR-ESX-01');
  if (!template) {
    warn("Asset 'PAR-ESX-01' not found; skipping the renamed assets");
    return;
  }
  const wanted = [
    { name: 'SRV-COMPTA-OLD', ip_addresses: [{ type: 'host', ip: '10.10.10.95', subnet_cidr: null }], notes: 'Netbox knows it as PAR-APP-09; only the IP address ties them' },
    { name: 'SRV-PAIE-OLD', ip_addresses: null, notes: 'Netbox knows it as PAR-APP-10; nothing ties them, link it by hand in the preview' },
  ];
  for (const entry of wanted) {
    if (assets.some((item) => normalizeValue(item.name) === entry.name)) continue;
    await apiPost('/assets', {
      ...entry,
      kind: template.kind,
      environment: template.environment,
      provider: template.provider,
      location_id: template.location_id,
      status: 'active',
    });
    ok(`Created asset ${entry.name}`);
  }
}

// ── Demo users ───────────────────────────────────────────────────────────────
// Created via POST /users (not the CSV import) because that is the only
// endpoint that accepts an initial password — the demo needs known logins.

async function ensureDemoUsers() {
  info('Ensuring demo users');
  const existing = await getAll('/users?limit=1000');
  const byEmail = new Map(existing.map((user) => [lower(user.email), user]));
  const companies = await getAll('/companies?limit=500');
  const departments = await getAll('/departments?limit=1000');
  const companyId = (name) => firstBy(companies, (item) => item.name === name);

  for (const row of readCsv('10-users.csv')) {
    const found = byEmail.get(lower(row.email));
    if (found) {
      if (options.demoPassword) warn(`User '${row.email}' already exists — password left unchanged (re-runs cannot set passwords)`);
      continue;
    }
    const cid = companyId(row.company_name);
    const did = firstBy(departments, (item) => item.name === row.department_name && item.company_id === cid);
    await apiPost('/users', {
      email: row.email,
      first_name: row.first_name,
      last_name: row.last_name,
      role_name: row.role,
      company_id: cid || null,
      department_id: did || null,
      status: row.status || 'enabled',
      ...(options.demoPassword ? { password: options.demoPassword } : {}),
    });
    ok(`Created user ${row.email}`);
  }
}

// ── App instances / interfaces ───────────────────────────────────────────────

// A deployment of 20-app-instances.csv is its application, environment, name and companies (`|`
// between them, none: shared, it serves every company of the application). Sage X3 shows the model:
// a production per subsidiary, a shared production named Consolidation and a shared QA; La Boutique
// du Fromage two productions of one company told apart by their names.
const deploymentKey = (environment, name, companyIds) =>
  `${environment}|${String(name ?? '').trim().toLowerCase()}|${[...companyIds].sort().join(',')}`;

async function ensureAppInstances() {
  info('Ensuring app instances');
  const companies = await getAll('/companies?limit=500');
  for (const row of readCsv('20-app-instances.csv')) {
    const appId = await appIdByName(row.application_name);
    if (!appId) {
      warn(`Skipping app instance for missing app '${row.application_name}'`);
      continue;
    }
    const companyIds = normalizeValue(row.companies).split('|').map((name) => name.trim()).filter(Boolean).map((name) => {
      const id = firstBy(companies, (item) => item.name === name);
      if (!id) warn(`Company '${name}' not found for a deployment of '${row.application_name}'`);
      return id;
    }).filter(Boolean);
    const key = deploymentKey(row.environment, row.name, companyIds);
    const existing = items(await apiGet(`/applications/${appId}/instances`))
      .find((instance) => deploymentKey(instance.environment, instance.name, (instance.companies ?? []).map((company) => company.id)) === key);
    const body = {
      environment: row.environment,
      name: row.name || null,
      lifecycle: lower(row.lifecycle) || 'active',
      region: row.region || null,
      zone: row.zone || null,
      base_url: row.base_url || null,
      sso_enabled: boolValue(row.sso_enabled),
      mfa_supported: boolValue(row.mfa_supported),
      notes: row.notes || null,
    };
    if (existing) await apiPatch(`/app-instances/${existing.id}`, body);
    else await apiPost(`/applications/${appId}/instances`, { ...body, company_ids: companyIds });
  }
  ok('App instances ensured');
}

async function ensureMiddlewareEtlEnabled() {
  const names = new Set();
  for (const row of readCsv('21-interfaces.csv')) {
    if (lower(row.integration_route_type) === 'via_middleware') {
      for (const name of splitList(row.middleware_application_names)) names.add(name);
    }
  }
  for (const name of names) {
    const id = await appIdByName(name);
    if (!id) warn(`Middleware app '${name}' not found; cannot set etl_enabled`);
    else await apiPatch(`/applications/${id}`, { etl_enabled: true });
  }
}

async function ensureInterfaces() {
  info('Ensuring interfaces');
  for (const row of readCsv('21-interfaces.csv')) {
    const sourceId = await appIdByName(row.source_application_name);
    const targetId = await appIdByName(row.target_application_name);
    if (!sourceId || !targetId) {
      warn(`Skipping interface '${row.interface_id}' because source or target app is missing`);
      continue;
    }
    const body = {
      interface_id: row.interface_id,
      name: row.name,
      business_purpose: row.business_purpose,
      source_application_id: sourceId,
      target_application_id: targetId,
      interface_type: lower(row.interface_type),
      data_category: lower(row.data_category),
      integration_route_type: lower(row.integration_route_type),
      data_class: lower(row.data_class),
      contains_pii: boolValue(row.contains_pii),
      lifecycle: lower(row.lifecycle),
      middleware_application_ids: await appIdsFromNames(splitList(row.middleware_application_names)),
    };
    const existingId = await interfaceIdByCode(row.interface_id);
    const id = existingId || (await apiPost('/interfaces', body)).id;
    if (existingId) await apiPatch(`/interfaces/${existingId}`, body);
    const legs = items(await apiGet(`/interfaces/${id}/legs`));
    await apiPatch(`/interfaces/${id}/legs`, { items: legs.map((leg) => ({
      id: leg.id, trigger_type: row.trigger_type, integration_pattern: row.integration_pattern, data_format: row.data_format,
    })) });
  }
  ok('Interfaces ensured');
}

/** The message of the first interface and its rules: what the Data mapping tab is for, on an interface people know. */
async function ensureCustomerMapping() {
  info('Ensuring the customer mapping');
  const interfaceId = await interfaceIdByCode('IF-FROMAGE-001');
  const name = t('Customer');
  if (!interfaceId || items(await apiGet(`/interfaces/${interfaceId}/mapping-sets`)).some((set) => set.name === name)) return;
  const change = async (command) => {
    const { fingerprint } = await apiPost('/interfaces/changes/preview', { command });
    return apiPost('/interfaces/changes/apply', { command, fingerprint });
  };
  const legs = items(await apiGet(`/interfaces/${interfaceId}/legs`));
  const [source, target] = ['extract', 'load'].map((type) => legs.find((leg) => leg.leg_type === type).id);
  await change({ operation: 'edit_message', interface_id: interfaceId,
    change: { action: 'create', name, route: { output_leg_id: target, interface_instance_id: null } } });
  const set = items(await apiGet(`/interfaces/${interfaceId}/mapping-sets`)).find((item) => item.name === name);
  const groups = items(await apiGet(`/interfaces/mapping-sets/${set.id}/groups`));
  const rules = [
    ['Head', t('Customer number'), 'direct', ['KNA1.KUNNR'], ['Account.AccountNumber'], null],
    ['Head', t('Customer name'), 'merge', ['KNA1.NAME1', 'KNA1.NAME2'], ['Account.Name'], t('Both names, separated by a space')],
    ['Head', t('Country'), 'lookup', ['KNA1.LAND1'], ['Account.BillingCountryCode'], t('ISO country code')],
    ['Head', t('Account owner'), 'default', [], ['Account.OwnerId'], t('The regional sales manager until a sales person is named')],
    ['Item', t('Price list'), 'lookup', ['KNVV.PLTYP'], ['PricebookEntry.Pricebook2Id'], t('One price book per SAP price list')],
    ['Item', t('Net price'), 'direct', ['KONP.KBETR'], ['PricebookEntry.UnitPrice'], null],
  ];
  for (const [index, [group, title, operation, from, to, remarks]] of rules.entries()) {
    const { revision_number: revision } = await apiGet(`/interfaces/mapping-sets/${set.id}`);
    await change({ operation: 'edit_mapping', interface_id: interfaceId, mapping_set_id: set.id, rule_id: null, revision,
      field_legs: { source: from.map(() => source), target: to.map(() => target), place: null },
      value: { title, rule_key: null, group_id: groups.find((item) => item.title === group)?.id ?? null, order_index: index + 1,
        lifecycle: 'active', applies_to_leg_id: null, environment_scope: null, operation_kind: operation,
        source_bindings: from.map((path) => ({ path })), target_bindings: to.map((path) => ({ path })),
        condition_text: null, business_rule_text: null, middleware_rule_text: null, remarks,
        example_input: null, example_output: null, implementation_status: null, test_status: null } });
  }
  ok('Customer mapping ensured');
}

// ── Connections (current model: entity endpoints + intermediary hops) ────────

async function ensureConnections() {
  info('Ensuring connections');
  const refToId = new Map();
  for (const row of readCsv('23-connections.csv')) {
    // A connection between two assets names them (the Veeam backup of the vSphere cluster); the four
    // site-to-site links keep their entity codes.
    const sourceAssetId = row.source_asset_name ? await assetIdByName(row.source_asset_name) : '';
    const destinationAssetId = row.destination_asset_name ? await assetIdByName(row.destination_asset_name) : '';
    if (row.source_asset_name && !sourceAssetId) {
      warn(`Asset '${row.source_asset_name}' not found for connection '${row.name}'`);
      continue;
    }
    if (row.destination_asset_name && !destinationAssetId) {
      warn(`Asset '${row.destination_asset_name}' not found for connection '${row.name}'`);
      continue;
    }
    const body = {
      name: row.name,
      description: row.description || null,
      topology: lower(row.topology) || 'server_to_server',
      source_entity_code: sourceAssetId ? null : lower(row.source_entity_code),
      destination_entity_code: destinationAssetId ? null : lower(row.destination_entity_code),
      ...(sourceAssetId ? { source_asset_id: sourceAssetId } : {}),
      ...(destinationAssetId ? { destination_asset_id: destinationAssetId } : {}),
      protocol_codes: splitList(row.protocol_codes).map(lower),
      lifecycle: lower(row.lifecycle) || 'active',
      criticality: lower(row.criticality) || 'medium',
      data_class: lower(row.data_class) || 'internal',
      contains_pii: boolValue(row.contains_pii),
    };
    const existingId = await connectionIdByName(row.name);
    if (existingId) {
      await apiPatch(`/connections/${existingId}`, body);
      refToId.set(row.ref, existingId);
    } else {
      const created = await apiPost('/connections', body);
      if (!created?.id) throw new Error(`Connection '${row.name}' creation returned no id`);
      refToId.set(row.ref, created.id);
    }
  }
  ok('Connections ensured');
  return refToId;
}

async function ensureConnectionLegs(refToId) {
  info('Ensuring connection legs (intermediary hops)');
  for (const row of readCsv('24-connection-legs.csv')) {
    const connectionId = refToId.get(row.connection_ref);
    if (!connectionId) {
      warn(`Skipping leg for unknown connection ref '${row.connection_ref}'`);
      continue;
    }
    const equipmentAssetId = row.equipment_asset_name ? await assetIdByName(row.equipment_asset_name) : '';
    if (row.equipment_asset_name && !equipmentAssetId) {
      warn(`Asset '${row.equipment_asset_name}' not found for leg on '${row.connection_ref}'`);
    }
    const body = {
      order_index: Number(row.order_index || 1),
      function_code: lower(row.function_code) || null,
      equipment_asset_id: equipmentAssetId || null,
      protocol_codes: splitList(row.protocol_codes).map(lower),
      port_override: row.port_override || null,
      notes: row.notes || null,
    };
    const legs = items(await apiGet(`/connections/${connectionId}/legs`));
    const existing = legs.find((leg) => Number(leg.order_index) === body.order_index);
    if (existing) await apiPatch(`/connections/${connectionId}/legs/${existing.id}`, body);
    else await apiPost(`/connections/${connectionId}/legs`, body);
  }
  ok('Connection legs ensured');
}

/**
 * The deployment of an application in an environment, as a row names it: by its name (`name`, as the
 * data set's language writes it), or by a company it serves (`company`: among those serving it, the
 * one of the fewest companies, a shared one last), else the only one of the environment.
 */
async function instanceIdByAppEnv(appName, environment, { name = '', company = '' } = {}) {
  const appId = await appIdByName(appName);
  if (!appId) return '';
  let found = items(await apiGet(`/applications/${appId}/instances`)).filter((item) => item.environment === environment);
  if (name) found = found.filter((item) => String(item.name ?? '').trim().toLowerCase() === name.trim().toLowerCase());
  if (company) {
    const size = (item) => (item.companies ?? []).length || Number.MAX_SAFE_INTEGER;
    const serving = found.filter((item) => (item.companies ?? []).length === 0 || item.companies.some((entry) => entry.name === company));
    const smallest = Math.min(...serving.map(size));
    found = serving.filter((item) => size(item) === smallest);
  }
  if (found.length > 1) warn(`Several '${appName}' deployments in ${environment}${name ? ` named '${name}'` : ''}${company ? ` for '${company}'` : ''}; the first is taken`);
  return found[0]?.id ?? '';
}

// The same SAP prices feed both production deployments of the shop. The interface file
// matches the business code, pair of deployments and instance names on a rerun.
async function ensureShopPrices() {
  const apps = await getAll('/applications?limit=1000&include_inactive=true');
  const reference = (name) => {
    const matches = apps.filter((app) => app.name === name);
    if (matches.length !== 1 || !matches[0].sequential_id) throw new Error(`Expected one application reference for ${name}`);
    return matches[0].sequential_id;
  };
  const shop = 'La Boutique du Fromage';
  const source = reference('SAP S/4HANA');
  const middleware = reference('Talend Data Integration');
  const target = reference(shop);
  const stores = readCsv('20-app-instances.csv').filter((row) => row.application_name === shop && row.environment === 'prod');
  const technical = { trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' };
  const rows = [
    { row_type: 'interface', ref: '#prices', business_code: 'IF-FROMAGE-014', name: t('Shop prices'),
      business_purpose: t('Publish the SAP price list to both storefronts'), interface_type: 'internal', data_category: 'master_data', lifecycle: 'active',
      source_application: source, target_application: target, route_type: 'via_middleware', middleware_applications: middleware },
    { row_type: 'leg', interface: '#prices', leg_type: 'extract', ...technical },
    { row_type: 'leg', interface: '#prices', leg_type: 'load', ...technical },
    { row_type: 'job', ref: '#extract', name: 'SAP_PRICES', runs_on: `${middleware} prod`, roles: 'extract', ...technical },
  ];
  for (const [index, store] of stores.entries()) {
    const instance = `#shop${index}`;
    rows.push(
      { row_type: 'instance', ref: instance, interface: '#prices', environment: 'prod', name: store.name, lifecycle: 'active' },
      { row_type: 'usage', instance, leg_type: 'extract', source_deployment: `${source} prod`,
        target_deployment: `${middleware} prod`, status: 'active', jobs: '#extract' },
      { row_type: 'usage', instance, leg_type: 'load', source_deployment: `${middleware} prod`,
        target_deployment: `${target} prod/${store.name}:${store.companies}`, status: 'active' },
    );
  }
  const columns = [...new Set(rows.flatMap(Object.keys))];
  const csv = [columns.join(';'), ...rows.map((row) => columns.map((key) => `"${String(row[key] ?? '').replaceAll('"', '""')}"`).join(';'))].join('\n');
  const upload = { uploadName: 'shop-prices.csv', uploadBytes: Buffer.from(csv) };
  const check = await request('POST', '/interface-files/import?dryRun=true', undefined, upload);
  if (!check.ok) throw new Error(`Shop price interface: ${JSON.stringify(check.errors)}`);
  if (check.inserted || check.updated) {
    await request('POST', '/interface-files/import?dryRun=false', undefined, { ...upload, uploadFields: { fingerprint: check.fingerprint } });
  }
  ok('Shop price interface ensured');
}

async function ensureInterfaceBindings() {
  info('Ensuring interface bindings');
  for (const row of readCsv('22-interface-bindings.csv')) {
    const interfaceId = await interfaceIdByCode(row.interface_id);
    if (!interfaceId) {
      warn(`Skipping binding for missing interface '${row.interface_id}'`);
      continue;
    }
    // The deployment of the company a row names (an interface restricted to one company, bound to the deployment of that company).
    const sourceInstanceId = await instanceIdByAppEnv(row.source_application_name, row.environment, { company: row.source_company });
    const targetInstanceId = await instanceIdByAppEnv(row.target_application_name, row.environment, { company: row.target_company });
    if (!sourceInstanceId || !targetInstanceId) {
      warn(`Skipping binding for missing instance '${row.source_application_name}' -> '${row.target_application_name}'/${row.environment}`);
      continue;
    }
    const legs = items(await apiGet(`/interfaces/${interfaceId}/legs`));
    const leg = legs.find((item) => Number(item.order_index ?? 1) === Number(row.leg_order || 1));
    if (!leg) {
      warn(`Skipping binding for '${row.interface_id}' because leg ${row.leg_order || 1} is missing`);
      continue;
    }
    const bindings = items(await apiGet(`/interfaces/${interfaceId}/bindings`));
    const existing = bindings.find((item) => item.interface_leg_id === leg.id && item.environment === row.environment);
    const body = {
      interface_leg_id: leg?.id ?? null,
      source_instance_id: sourceInstanceId,
      target_instance_id: targetInstanceId,
      status: lower(row.status) || 'active',
    };
    const binding = existing
      ? await apiPatch(`/interface-bindings/${existing.id}`, body)
      : await apiPost(`/interfaces/${interfaceId}/bindings`, body);
    if (!row.job_name || existing?.jobs?.some((job) => job.name === row.job_name)) continue;
    // Its job, and the deployment that runs it when the row names one. The values the row leaves empty come from the leg.
    const job = {
      name: row.job_name,
      runner_instance_id: row.job_application_name ? await instanceIdByAppEnv(row.job_application_name, row.environment) : null,
      ...Object.fromEntries(['source_addresses', 'target_addresses', 'trigger_details', 'authentication_mode', 'monitoring_url', 'notes']
        .flatMap((key) => (row[key] ? [[key, row[key]]] : []))),
    };
    const command = { operation: 'edit_instance', change: { operation: 'update_binding', interface_binding_id: binding.id, jobs: [job] } };
    const { fingerprint } = await apiPost('/interfaces/changes/preview', { command });
    await apiPost('/interfaces/changes/apply', { command, fingerprint });
  }
  ok('Interface bindings ensured');
}

async function ensureInterfaceConnectionLinks(refToId) {
  info('Ensuring interface connection links');
  for (const row of readCsv('25-interface-connection-links.csv')) {
    const interfaceId = await interfaceIdByCode(row.interface_id);
    const connectionId = refToId.get(row.connection_ref);
    if (!interfaceId || !connectionId) {
      warn(`Skipping interface/connection link '${row.interface_id}' -> '${row.connection_ref}'`);
      continue;
    }
    const bindings = items(await apiGet(`/interfaces/${interfaceId}/bindings`));
    const legs = items(await apiGet(`/interfaces/${interfaceId}/legs`));
    const leg = legs.find((item) => Number(item.order_index ?? 1) === Number(row.leg_order || 1));
    const binding = bindings.find((item) => item.environment === row.environment && item.interface_leg_id === leg?.id);
    if (!binding) {
      warn(`Skipping connection link for '${row.interface_id}' (${row.environment}); binding missing`);
      continue;
    }
    await apiPost(`/interface-bindings/${binding.id}/connection-links`, {
      connection_id: connectionId,
      notes: row.notes || null,
    });
  }
  ok('Interface connection links ensured');
}

// ── Business links ───────────────────────────────────────────────────────────

const SUITE_MEMBERS = {
  'Microsoft 365': ['Exchange Online', 'Microsoft Teams', 'SharePoint Online', 'OneDrive for Business'],
};

async function linkSuites() {
  info('Linking suite members');
  for (const [suiteName, componentNames] of Object.entries(SUITE_MEMBERS)) {
    const suiteId = await appIdByName(suiteName);
    if (!suiteId) {
      warn(`Suite '${suiteName}' not found`);
      continue;
    }
    for (const componentName of componentNames) {
      const componentId = await appIdByName(componentName);
      if (componentId) await apiPost(`/applications/${componentId}/suites/bulk-replace`, { suite_ids: [suiteId] });
      else warn(`Suite member '${componentName}' not found`);
    }
  }
  ok('Suites linked');
}

// The companies and departments of each application. Most applications are used by one or two
// whole companies (`APP_COMPANIES`, else the parent company alone), a few by some departments of
// their companies (`APP_DEPARTMENTS`, company::department pairs, with the companies used whole), a
// few by the whole group.
const PARENT_COMPANY = 'Fromage & Co SA';
const APP_WHOLE_GROUP = ['Microsoft 365', 'Okta Workforce Identity', 'Sophos Intercept X'];
const APP_COMPANIES = {
  'QuickBooks Online': ['Fromage & Co Inc.'],
  // The two subsidiaries' accounting, consolidated by the parent company.
  'Sage X3': ['Kaasmeester BV', 'Formaggio Supremo SRL', 'Fromage & Co SA'],
  'Coupa Procurement': ['Fromage & Co SA', 'Kaasmeester BV'],
  'Snowflake': ['Fromage & Co SA', 'Kaasmeester BV'],
  'SAP Concur': ['Fromage & Co SA', 'Fromage & Co Inc.'],
  'Zoom Workplace': ['Fromage & Co SA', 'Fromage & Co Inc.'],
};
const APP_DEPARTMENTS = {
  'SAP S/4HANA': ['Fromage & Co SA::Finance & Controlling', 'Fromage & Co SA::Production', 'Fromage & Co SA::Procurement', 'Fromage & Co SA::Logistics'],
  'Salesforce Sales Cloud': { companies: ['Kaasmeester BV', 'Fromage & Co Inc.'], departments: ['Fromage & Co SA::Sales & Marketing', 'Formaggio Supremo SRL::Commerciale'] },
  'Workday HCM': ['Fromage & Co SA::Human Resources'],
  'CheeseTrack': ['Fromage & Co SA::Production', 'Fromage & Co SA::Quality & R&D', 'Formaggio Supremo SRL::Produzione'],
  'Power BI': ['Fromage & Co SA::Finance & Controlling', 'Fromage & Co SA::Executive Management', 'Fromage & Co SA::Sales & Marketing'],
  'Fromage B2B Portal': ['Fromage & Co SA::Sales & Marketing', 'Fromage & Co SA::Logistics'],
};

async function linkApplicationCompaniesAndDepartments() {
  info('Linking applications to companies and departments');
  const departments = await getAll('/departments?limit=1000');
  const companies = await getAll('/companies?limit=500');
  const applications = await getAll('/applications?limit=1000&include_inactive=true');
  const companyId = (name) => {
    const id = firstBy(companies, (item) => item.name === name);
    if (!id) warn(`Company '${name}' not found`);
    return id;
  };
  const departmentId = (pair, appName) => {
    const [companyName, englishDepartment] = pair.split('::');
    const departmentName = t(englishDepartment);
    const cid = companyId(companyName);
    const id = firstBy(departments, (item) => item.name === departmentName && item.company_id === cid);
    if (!id) warn(`Department '${pair}' not found for '${appName}'`);
    return id;
  };
  for (const app of applications) {
    let body;
    if (APP_WHOLE_GROUP.includes(app.name)) {
      body = { all_companies: true, company_ids: [], department_ids: [] };
    } else if (APP_DEPARTMENTS[app.name]) {
      const entry = APP_DEPARTMENTS[app.name];
      const pairs = Array.isArray(entry) ? entry : entry.departments;
      const wholeCompanies = Array.isArray(entry) ? [] : entry.companies;
      const departmentIds = pairs.map((pair) => departmentId(pair, app.name)).filter(Boolean);
      const departmentCompanies = pairs.map((pair) => pair.split('::')[0]);
      const companyIds = [...new Set([...wholeCompanies, ...departmentCompanies])].map(companyId).filter(Boolean);
      body = { all_companies: false, company_ids: companyIds, department_ids: [...new Set(departmentIds)] };
    } else {
      const companyIds = (APP_COMPANIES[app.name] ?? [PARENT_COMPANY]).map(companyId).filter(Boolean);
      body = { all_companies: false, company_ids: companyIds, department_ids: [] };
    }
    await apiPut(`/applications/${app.id}/companies-and-departments`, body);
  }
  ok('Application companies and departments linked');
}

// The restriction of interfaces: two feeds between the same two applications, each restricted to
// one company (a subsidiary of Sage X3) and bound to that company's production
// (22-interface-bindings.csv); the others keep their computed companies (QuickBooks to SAP, of two
// different companies, has both: a flow between companies).
const INTERFACE_COMPANIES = {
  'IF-FROMAGE-011': ['Kaasmeester BV'],
  'IF-FROMAGE-012': ['Formaggio Supremo SRL'],
};

async function restrictInterfaceCompanies() {
  info('Restricting interfaces to companies');
  const companies = await getAll('/companies?limit=500');
  for (const [code, names] of Object.entries(INTERFACE_COMPANIES)) {
    const interfaceId = await interfaceIdByCode(code);
    if (!interfaceId) {
      warn(`Skipping companies of missing interface '${code}'`);
      continue;
    }
    const companyIds = names.map((name) => firstBy(companies, (item) => item.name === name)).filter(Boolean);
    await apiPost(`/interfaces/${interfaceId}/companies/bulk-replace`, { company_ids: companyIds });
  }
  ok('Interface companies restricted');
}

// Contracts link to their spend lines (the contract↔application relation no longer exists).
const CONTRACT_SPEND_ITEMS = {
  'Microsoft Enterprise Agreement': ['Microsoft Enterprise (M365 + Azure + GitHub)'],
  'SAP Maintenance & Support': ['SAP S/4HANA Maintenance', 'SAP BW/4HANA License'],
  'Salesforce Subscription': ['Salesforce (Sales + Service Cloud)'],
  'ServiceNow Platform': ['ServiceNow ITSM Platform'],
  'Workday HCM': ['Workday HCM'],
  'OVHcloud Infrastructure': ['OVHcloud Infrastructure'],
  'Okta Workforce Identity': ['Okta Workforce Identity'],
  'Sophos Enterprise Agreement': ['Sophos Enterprise Security'],
  'Broadcom VMware ELA': ['VMware vSphere Licensing'],
  'Schneider IoT Services': ['CaveGuard IoT Platform'],
  'Sage X3 Subscription': ['Sage X3 Licenties — Kaasmeester', 'Sage X3 Licenze — Formaggio Supremo'],
  'CheeseTrack SaaS': ['CheeseTrack SaaS'],
  'Fortinet FortiCare': ['Fortinet FortiCare & FortiGuard'],
  'Axians managed services': ['Managed services — Axians'],
  'US Managed IT Services': ['US Managed IT Services', 'US Office IT Services'],
};

async function linkContractsToSpend() {
  info('Linking contracts to spend items');
  for (const [contractName, spendNames] of Object.entries(CONTRACT_SPEND_ITEMS)) {
    const contractId = await contractIdByName(t(contractName));
    if (!contractId) {
      warn(`Contract '${contractName}' not found`);
      continue;
    }
    const ids = [];
    for (const name of spendNames) {
      const id = await spendIdByName(t(name));
      if (id) ids.push(id);
      else warn(`Spend item '${name}' not found for contract '${contractName}'`);
    }
    if (ids.length) await apiPost(`/contracts/${contractId}/spend-items/bulk-replace`, { spend_item_ids: ids });
  }
  ok('Contracts linked to spend items');
}

const SPEND_APPLICATIONS = {
  'Microsoft Enterprise (M365 + Azure + GitHub)': ['Microsoft 365', 'GitHub Enterprise'],
  'SAP S/4HANA Maintenance': ['SAP S/4HANA'],
  'SAP BW/4HANA License': ['SAP BW/4HANA'],
  'Salesforce (Sales + Service Cloud)': ['Salesforce Sales Cloud', 'Salesforce Service Cloud'],
  'ServiceNow ITSM Platform': ['ServiceNow ITSM'],
  'Workday HCM': ['Workday HCM'],
  'OVHcloud Infrastructure': ['VMware vSphere'],
  'AWS Cloud Hosting': ['La Boutique du Fromage'],
  'Datadog Monitoring': ['Datadog'],
  'Okta Workforce Identity': ['Okta Workforce Identity'],
  'Sophos Enterprise Security': ['Sophos Intercept X'],
  'VMware vSphere Licensing': ['VMware vSphere'],
  'CaveGuard IoT Platform': ['CaveGuard IoT'],
  'CheeseTrack SaaS': ['CheeseTrack'],
  'Various SaaS Bundle': ['HubSpot Marketing Hub', 'Zoom Workplace', 'Figma', 'Coupa Procurement', 'PagerDuty', 'Adobe Acrobat Pro'],
  'Fortinet FortiCare & FortiGuard': ['Fortinet FortiGate'],
};

async function linkSpendToApps() {
  info('Linking spend items to applications');
  for (const [spendName, appNames] of Object.entries(SPEND_APPLICATIONS)) {
    const spendId = await spendIdByName(t(spendName));
    if (!spendId) {
      warn(`Spend item '${spendName}' not found`);
      continue;
    }
    const appIds = await appIdsFromNames(appNames);
    if (appIds.length) await apiPost(`/spend-items/${spendId}/applications/bulk-replace`, { application_ids: appIds });
  }
  ok('Spend items linked to applications');
}

async function linkContractsToApplications() {
  info('Linking contracts to applications');
  for (const [contractName, appNames] of Object.entries(CONTRACT_APPLICATIONS)) {
    const contractId = await contractIdByName(t(contractName));
    if (!contractId) {
      warn(`Contract '${contractName}' not found`);
      continue;
    }
    const appIds = await appIdsFromNames(appNames);
    if (appIds.length) await apiPost(`/contracts/${contractId}/applications/bulk-replace`, { application_ids: appIds });
  }
  ok('Contracts linked to applications');
}

// ── Portfolio teams, timeline, allocations ───────────────────────────────────

const TEAMS = portfolioTeams(t);

// Every contributor card of the story (portfolio-story.mjs): her team and her project availability.
// The people named on the projects and requests all have one.
async function ensurePortfolioTeamsAndCapacity() {
  info('Ensuring portfolio teams and capacity');
  for (const { name, description } of TEAMS) {
    const existingId = await portfolioTeamIdByName(name);
    const body = { name, description, is_active: true };
    if (existingId) await apiPatch(`/portfolio/teams/${existingId}`, body);
    else await apiPost('/portfolio/teams', body);
  }
  const types = await getAll('/portfolio/employment-types');
  // An otherwise empty workspace can already have contract rates of its own.
  const rates = await apiGet('/portfolio/cost-rates');
  for (const type of types) {
    if (rates.employment_types.some((rate) => rate.employment_type_id === type.id)) continue;
    const daily_rate = CONTRACT_RATES[type.name];
    if (type.is_system && daily_rate != null) {
      await apiPut(`/portfolio/cost-rates/employment-types/${type.id}`, { daily_rate });
    }
  }
  for (const { email, team, availability, contract, dailyRate } of CONTRIBUTORS) {
    const userId = await userIdByEmail(email);
    if (!userId) {
      warn(`User '${email}' not found; no contributor card`);
      continue;
    }
    const teamName = team ? TEAMS.find((item) => item.key === team)?.name : null;
    const teamId = teamName ? await portfolioTeamIdByName(teamName) : null;
    if (team && !teamId) {
      warn(`Team '${team}' not found for '${email}'`);
      continue;
    }
    const card = await apiPost(`/portfolio/team-members/by-user/${userId}`, {
      team_id: teamId,
      project_availability: availability,
      employment_type_id: types.find((type) => type.name === contract)?.id,
    });
    if (dailyRate != null) await apiPut(`/portfolio/cost-rates/contributors/${card.id}`, { daily_rate: dailyRate });
  }
  ok('Portfolio teams and capacity ensured');
}

// Dates of the portfolio, moved by PORTFOLIO_WEEKS when they are sent.
const PROJECT_PHASES = {
  'Fromage-as-a-Service': [
    [t('Discovery & UX Design'), '2025-06-01', '2025-09-30', 'completed'],
    [t('MVP Development'), '2025-09-01', '2026-06-30', 'completed'],
    [t('Beta Testing'), '2026-06-01', '2026-12-31', 'in_progress'],
    [t('Launch & Scale'), '2026-12-01', '2027-01-29', 'pending'],
  ],
  'Zero Trust Fromage': [
    [t('Assessment & Architecture'), '2025-04-01', '2025-08-31', 'completed'],
    [t('Network Segmentation'), '2025-09-01', '2026-06-30', 'completed'],
    [t('Identity Hardening'), '2026-06-01', '2026-12-31', 'in_progress'],
    [t('Validation & Audit'), '2026-12-01', '2027-01-29', 'pending'],
  ],
  'Workday Global Rollout': [
    [t('France Go-Live'), '2025-04-01', '2025-07-31', 'completed'],
    [t('Netherlands Rollout'), '2025-09-01', '2026-03-31', 'completed'],
    [t('Italy Rollout'), '2026-03-01', '2026-12-31', 'in_progress'],
    [t('US Rollout'), '2026-12-01', '2027-01-29', 'pending'],
  ],
  'Cave Climate Digital Twin': caveProjectPhases(t),
};

async function ensureProjectPhases() {
  info('Ensuring project phases');
  for (const [projectName, phases] of Object.entries(PROJECT_PHASES)) {
    const projectId = await projectIdByName(t(projectName));
    if (!projectId) {
      warn(`Project '${projectName}' not found; skipping phases`);
      continue;
    }
    const existing = items(await apiGet(`/portfolio/projects/${projectId}/phases`));
    for (const [name, start, end, status] of phases) {
      const planned_start = portfolioDate(start);
      const planned_end = portfolioDate(end);
      const phase = existing.find((item) => item.name === name);
      if (phase) {
        await apiPatch(`/portfolio/projects/${projectId}/phases/${phase.id}`, { name, planned_start, planned_end, status });
      } else {
        const created = await apiPost(`/portfolio/projects/${projectId}/phases`, { name, planned_start, planned_end });
        await apiPatch(`/portfolio/projects/${projectId}/phases/${created.id}`, { status });
      }
    }
    ok(`Phases ensured for '${projectName}'`);
  }
}

/** Sends the people named on a project or a request, side by side; a side without anyone is left as it is. */
async function namePeople(route, label, sides) {
  for (const [side, emails] of [['it-team', sides.it], ['business-team', sides.business]]) {
    const ids = [];
    for (const email of emails) {
      const userId = await userIdByEmail(email);
      if (userId) ids.push(userId);
      else warn(`User '${email}' not found for '${label}'`);
    }
    if (ids.length) await apiPost(`${route}/${side}/bulk-replace`, { user_ids: [...new Set(ids)] });
  }
}

async function ensureProjectTeams() {
  info('Ensuring project team members');
  for (const [projectName, sides] of Object.entries(PROJECT_TEAMS)) {
    const projectId = await projectIdByName(t(projectName));
    if (!projectId) {
      warn(`Project '${projectName}' not found; skipping teams`);
      continue;
    }
    await namePeople(`/portfolio/projects/${projectId}`, projectName, sides);
  }
  ok('Project teams ensured');
}

/** The people named on two requests: a simulated request takes them along on the roadmap. */
async function ensureRequestTeams() {
  const requests = await getAll('/portfolio/requests?limit=1000&status=all');
  for (const [requestName, sides] of Object.entries(REQUEST_TEAMS)) {
    const request = requests.find((item) => item.name === t(requestName));
    if (!request?.id) {
      warn(`Demand '${requestName}' not found; nobody was named on it`);
      continue;
    }
    await namePeople(`/portfolio/requests/${request.id}`, requestName, sides);
  }
  ok('Request teams ensured');
}

/** The projects that wait for another one (a link already there is left as it is). */
async function ensureProjectDependencies() {
  for (const [dependent, blocker] of PROJECT_DEPENDENCIES) {
    const projectId = await projectIdByName(t(dependent));
    const blockerId = await projectIdByName(t(blocker));
    if (!projectId || !blockerId) {
      warn(`Dependency of '${dependent}' on '${blocker}' was not set: a project is missing`);
      continue;
    }
    await apiPost(`/portfolio/projects/${projectId}/dependencies`, { target_type: 'project', target_id: blockerId });
  }
  ok('Project dependencies ensured');
}

// Time booked on the converted project, after its tasks exist. The note is the
// identity of a row: a re-run that finds it adds nothing. The project route
// refuses a future day: see bookedDay.
const CAVE_TASK_TIME = [
  { title: 'Collect CaveGuard sensor history', email: 'marc.petit@fromage-co.example', category: 'it', hours: 16, day: '2026-06-12', notes: t('Sample data: CaveGuard history review') },
  { title: 'Model cave airflow and temperature', email: 'marc.petit@fromage-co.example', category: 'it', hours: 24, day: '2026-09-18', notes: t('Sample data: airflow model') },
  { title: 'Calibrate microbial activity with the cave masters', email: 'jacques.dubois@fromage-co.example', category: 'business', hours: 8, day: '2026-10-08', notes: t('Sample data: cave master calibration') },
];

const CAVE_PROJECT_TIME = [
  { email: 'marc.petit@fromage-co.example', category: 'it', hours: 8, day: '2026-10-16', notes: t('Sample data: twin steering') },
  { email: 'jacques.dubois@fromage-co.example', category: 'business', hours: 8, day: '2026-10-22', notes: t('Sample data: production workshop') },
];

const LAST_BOOKED_DAY = '2026-10-22';

function utcDay(ymd) {
  return Date.parse(`${ymd}T00:00:00.000Z`);
}

/**
 * The day a sample time entry is booked on: its day, moved like the portfolio. When the moved
 * LAST_BOOKED_DAY is not yet past (a --today in the future), every entry moves back by the same
 * number of days, so the last one lands on yesterday (local) and the gaps between entries stay
 * as written: the project route refuses a future day.
 */
function bookedDay(day) {
  const yesterday = utcDay(localDay(1));
  const last = utcDay(portfolioDate(LAST_BOOKED_DAY));
  const back = Math.max(0, last - yesterday);
  return new Date(utcDay(portfolioDate(day)) - back).toISOString().slice(0, 10);
}

async function ensureCaveProjectStory() {
  const projectId = await caveProjectId();
  if (!projectId) {
    warn(`Project of '${CAVE_REQUEST_NAME}' not found; its effort and links were not set`);
    return;
  }
  await apiPatch(`/portfolio/projects/${projectId}`, {
    status: 'in_progress',
    planned_start: portfolioDate(CAVE_PROJECT.planned_start),
    planned_end: portfolioDate(CAVE_PROJECT.planned_end),
    estimated_effort_it: CAVE_PROJECT.estimated_effort_it,
    estimated_effort_business: CAVE_PROJECT.estimated_effort_business,
    execution_progress: CAVE_PROJECT.execution_progress,
  });
  // Starting the project dates it on the day of the load. Its actual start is the start of its
  // first phase, set like the other projects' dates: by the projects import (upsert on the name,
  // a column left out is left as it is).
  const project = await apiGet(`/portfolio/projects/${projectId}`);
  const startCsv = `name;actual_start\n${csvCell(String(project?.name ?? ''))};${portfolioDate(CAVE_PROJECT.actual_start)}\n`;
  const started = await request('POST', '/portfolio/projects/import?dryRun=false', undefined, {
    uploadBytes: Buffer.from(startCsv, 'utf8'),
    uploadName: 'cave-project-start.csv',
  });
  if (started?.ok === false) throw new Error(`Actual start of '${CAVE_REQUEST_NAME}' returned ok=false:\n${JSON.stringify(started, null, 2)}`);

  const appId = await appIdByName('CaveGuard IoT');
  if (appId) await apiPost(`/portfolio/projects/${projectId}/applications/bulk-replace`, { application_ids: [appId] });
  else warn(`Application 'CaveGuard IoT' not found for '${CAVE_REQUEST_NAME}'`);

  const tasks = items(await apiGet(`/portfolio/projects/${projectId}/tasks`));
  const taskIdByTitle = new Map(tasks.map((task) => [task.title, task.id]));
  const userIds = new Map();
  const userOf = async (email) => {
    if (!userIds.has(email)) userIds.set(email, await userIdByEmail(email));
    return userIds.get(email);
  };

  let booked = 0;
  for (const entry of CAVE_TASK_TIME) {
    const taskId = taskIdByTitle.get(t(entry.title));
    const userId = await userOf(entry.email);
    if (!taskId || !userId) {
      warn(`Time entry '${entry.notes}' was not booked`);
      continue;
    }
    const existing = items(await apiGet(`/portfolio/projects/${projectId}/tasks/${taskId}/time-entries`));
    if (existing.some((row) => row.notes === entry.notes)) continue;
    await apiPost(`/portfolio/projects/${projectId}/tasks/${taskId}/time-entries`, {
      user_id: userId,
      hours: entry.hours,
      category: entry.category,
      notes: entry.notes,
      logged_at: bookedDay(entry.day),
    });
    booked += 1;
  }

  booked += await ensureProjectTime(projectId, CAVE_PROJECT_TIME.map((entry) => ({ ...entry, day: bookedDay(entry.day) })));
  ok(`'${CAVE_REQUEST_NAME}': effort and links ensured (${booked} time entries added)`);
}

async function ensureProjectTime(projectId, entries) {
  const route = `/portfolio/projects/${projectId}/time-entries`;
  const existing = await getAll(route);
  const users = await getAll('/users?limit=1000');
  let booked = 0;
  for (const entry of entries) {
    const userId = firstBy(users, (user) => lower(user.email) === entry.email);
    if (!userId) {
      warn(`Time entry '${entry.notes}' was not booked`);
      continue;
    }
    if (existing.some((row) => row.user_id === userId && row.notes === entry.notes)) continue;
    await apiPost(route, {
      user_id: userId,
      hours: entry.hours,
      category: entry.category,
      notes: entry.notes,
      logged_at: entry.day,
    });
    booked += 1;
  }
  return booked;
}

async function ensurePortfolioCosts() {
  const workdayId = await projectIdByName(t('Workday Global Rollout'));
  const storeId = await projectIdByName(t('Fromage-as-a-Service'));
  const gradingId = await idByName('/portfolio/requests?limit=1000&status=all', t('AI Cheese Grading'));
  const workday = `/portfolio/projects/${workdayId}/costs`;
  const staff = await spendIdByName(t('IT Staff Augmentation'));
  const year = BUDGET_YEAR;
  // The shared line has a part in both budget years. Without a share each project counts it whole.
  for (const [route, current, previous] of [
    [workday, 10, { amount: 30000 }],
    [`/portfolio/projects/${storeId}/costs`, 30, { pct: 25 }],
    [`/portfolio/requests/${gradingId}/costs`, 5, null],
  ]) {
    await apiPost(`${route}/lines`, { id: staff });
    await apiPut(`${route}/lines/${staff}/shares`, { year, pct: current });
    if (previous) await apiPut(`${route}/lines/${staff}/shares`, { year: year - 1, ...previous });
  }
  const licence = await spendIdByName(t('Workday HCM'));
  await apiPost(`${workday}/lines`, { id: licence });
  await apiPut(`${workday}/lines/${licence}/shares`, { year, pct: 100 });
  const costs = await apiGet(workday);
  for (const [name, email] of [
    [t('Contractor · Workday project manager · TRV-500'), 'jan.bakker@kaasmeester.example'],
    [t('Contractor · Workday payroll consultant · TRV-500'), 'luca.ferrari@formaggio-supremo.example'],
  ]) {
    const id = await spendIdByName(name);
    await apiPost(`${workday}/lines`, { id });
    // Both contractors have nine days on Workday. Set even the other project years: blank means 100%.
    const { dailyRate } = CONTRIBUTORS.find((person) => person.email === email);
    for (const fiscalYear of costs.years) {
      const days = fiscalYear === year - 1 ? 3 : fiscalYear === year ? 6 : 0;
      const share = days ? { amount: days * dailyRate } : { pct: 0 };
      await apiPut(`${workday}/lines/${id}/shares`, { year: fiscalYear, ...share });
    }
    await apiPut(`${workday}/lines/${id}/covered`, { user_ids: [await userIdByEmail(email)] });
  }

  // Workday was imported in progress. Freeze once, then add the training so the variance has a cause.
  if (costs.budget.can_freeze) await apiPost(`${workday}/baseline`, {});
  const label = t('Workday payroll training');
  if (!costs.items.some((item) => item.label === label)) {
    const recommended = await apiGet('/analytics-axes/recommended');
    const pool = recommended.items.find((axis) => axis.code === 'cost_pool');
    const services = pool.values.find((value) => value.key === 'outside_services');
    const category_id = firstBy(costs.nature_dimension.values, (value) => value.name === services.name);
    await apiPost(`${workday}/items`, { label, category_id: category_id || null, amounts: { [year]: 12000 } });
  }

  const today = localDay();
  const reviews = workdayReviews(PORTFOLIO_DAY < today ? PORTFOLIO_DAY : today, t);
  const booked = await ensureProjectTime(workdayId, reviews.flatMap((review, index) => [
    { ...review, email: index % 2 ? 'jan.bakker@kaasmeester.example' : 'luca.ferrari@formaggio-supremo.example', category: 'it', hours: 8 },
    { ...review, email: 'sophie.laurent@fromage-co.example', category: 'it', hours: 4 },
    { ...review, email: 'maria.casanova@fromage-co.example', category: 'business', hours: 4 },
  ]));
  ok(`Portfolio costs ensured (${booked} Workday time entries added)`);
}

const COMPANY_ALLOCATIONS = [
  ['spend', 'Microsoft Enterprise (M365 + Azure + GitHub)', ['Fromage & Co SA', 'Kaasmeester BV', 'Formaggio Supremo SRL', 'Fromage & Co Inc.']],
  ['spend', 'Okta Workforce Identity', ['Fromage & Co SA', 'Kaasmeester BV', 'Formaggio Supremo SRL', 'Fromage & Co Inc.']],
  ['spend', 'Sophos Enterprise Security', ['Fromage & Co SA', 'Kaasmeester BV', 'Formaggio Supremo SRL', 'Fromage & Co Inc.']],
  ['spend', 'Network & Telecom Services', ['Fromage & Co SA', 'Kaasmeester BV', 'Formaggio Supremo SRL', 'Fromage & Co Inc.']],
  ['capex', 'SAP Cheddar Migration — S/4HANA upgrade', ['Fromage & Co SA', 'Kaasmeester BV', 'Formaggio Supremo SRL']],
];

async function ensureCompanyAllocations() {
  info('Applying company allocations to spend/CAPEX versions');
  for (const [kind, name, companyNames] of COMPANY_ALLOCATIONS) {
    const itemId = kind === 'spend' ? await spendIdByName(t(name)) : await capexIdByDescription(t(name));
    if (!itemId) {
      warn(`Allocation target not found: [${kind}] ${name}`);
      continue;
    }
    const companyIds = [];
    for (const companyName of companyNames) {
      const id = await companyIdByName(companyName);
      if (id) companyIds.push(id);
      else warn(`Company '${companyName}' not found for [${kind}] ${name}`);
    }
    if (!companyIds.length) continue;

    const versions = items(await apiGet(`/budget-lines/${itemId}/versions`));
    if (!versions.length) {
      warn(`No versions found for [${kind}] ${name}`);
      continue;
    }
    for (const version of versions) {
      try {
        await apiPatch(`/budget-lines/${itemId}/versions`, {
          id: version.id,
          allocation_method: 'manual_company',
          allocation_driver: 'headcount',
        });
        await apiPost(`/budget-lines/versions/${version.id}/allocations/bulk-upsert`, {
          items: companyIds.map((company_id) => ({ company_id, department_id: null })),
        });
      } catch (error) {
        warn(`Allocation failed for [${kind}] ${name} version ${version.id}: ${error.message.split('\n')[0]}`);
      }
    }
    ok(`Allocations applied for [${kind}] ${name}`);
  }
}

// ── Service Desk Docs knowledge library ──────────────────────────────────────

const SERVICE_DESK_LIBRARY = t('Service Desk Docs');
const SERVICE_DESK_DOCS = [
  { title: t('VPN & Remote Access Guide'), file: 'docs/vpn-remote-access.md', summary: t('FortiClient VPN setup, Okta MFA, and the classic "credentials rejected" fix.') },
  { title: t('SAP Access Request Process'), file: 'docs/sap-access-request.md', summary: t('SAP role matrix, approvers, SLAs and the expedited month-end close path.') },
  { title: t('CaveGuard Alert Runbook — Cheese Cave Sensors'), file: 'docs/caveguard-alert-runbook.md', summary: t('Alert severities, humidity profiles per cheese family, and when to call the on-call affineur.') },
  { title: t('Guest Wi-Fi & Visitor Access'), file: 'docs/guest-wifi-visitors.md', summary: t('FromageGuest Wi-Fi codes, visitor badges, and how to book a cave visit.') },
  { title: t('Label Printer Troubleshooting (Zebra)'), file: 'docs/label-printer-troubleshooting.md', summary: t('Curled labels, humidity, calibration, and when to call Axians.') },
];

async function ensureServiceDeskDocs() {
  info('Ensuring Service Desk Docs knowledge library');
  const libraries = items(await apiGet('/knowledge-libraries'));
  let library = libraries.find((item) => item.name === SERVICE_DESK_LIBRARY);
  if (!library) {
    const created = await apiPost('/knowledge-libraries', { name: SERVICE_DESK_LIBRARY });
    library = created?.library ?? created;
    ok(`Created knowledge library '${SERVICE_DESK_LIBRARY}'`);
  }
  const existing = items(await apiGet('/knowledge?limit=500'));
  for (const doc of SERVICE_DESK_DOCS) {
    if (existing.some((item) => item.title === doc.title)) continue;
    await apiPost('/knowledge', {
      title: doc.title,
      library_id: library.id,
      summary: doc.summary,
      content_markdown: readFileSync(file(doc.file), 'utf8'),
      status: 'published',
    });
    ok(`Published '${doc.title}'`);
  }
  return library;
}

// ── Demo AI agent (mock ticketing provider) ──────────────────────────────────

const AGENT = serviceDeskAgentTexts(t);
const AGENT_NAME = AGENT.name;
const SHARED_CONTEXT_NAME = AGENT.sharedContext.name;

/** What the final summary says of the demo agent. */
let demoAgentOutcome = 'not created, the agents of this workspace could not be read';

async function ensureDemoAgent(serviceDeskLibrary) {
  info('Ensuring demo AI agent');
  const cp = '/ai/admin/control-plane';

  let profiles = [];
  try {
    profiles = items(await apiGet(`${cp}/shared-context-profiles`));
  } catch (error) {
    warn(`AI control plane unavailable (${error.message.split('\n')[0]}); skipping agent setup`);
    return;
  }

  let profile = profiles.find((item) => item.name === SHARED_CONTEXT_NAME);
  if (!profile) {
    const created = await apiPost(`${cp}/shared-context-profiles`, {
      name: SHARED_CONTEXT_NAME,
      description: AGENT.sharedContext.description,
      lines: AGENT.sharedContext.lines,
    });
    profile = created?.profile ?? created;
    ok(`Created shared context profile '${SHARED_CONTEXT_NAME}'`);
  }

  const agentBody = {
    name: AGENT_NAME,
    agent_type: 'helpdesk',
    description: AGENT.description,
    provider_bindings_json: { ticketing: { provider_kind: 'ticketing', provider_key: 'mock' } },
    // Scope follows the template shape: manual safe targets stay allowed (a
    // hard requirement of the triage runtime) and the bounded new-tickets
    // watcher is enabled for the fromage mock helpdesk entity.
    scope_policy_json: {
      mode: 'manual_safe_target',
      allowed_modes: ['manual_safe_target', 'new_tickets_only'],
      provider_kind: 'ticketing',
      provider_key: 'mock',
      target_kind: 'ticket',
      required_safe_target_effect: 'read',
      new_tickets_only: {
        enabled: true,
        entity_id: 'fromage-helpdesk',
        max_tickets_per_cycle: 5,
        max_provider_requests_per_cycle: 10,
        hard_backfill_horizon_hours: 24 * 30,
      },
      all_matching: { enabled: false },
      freeform_live_object_ids: false,
      // A new agent cites no library until one is opened: the demo agent answers from
      // the Service Desk Docs library.
      knowledge_sources: {
        knowledge: { enabled: true, all_libraries: false, library_ids: serviceDeskLibrary?.id ? [serviceDeskLibrary.id] : [] },
        web: { enabled: false },
        precedence: 'knowledge_first',
        internal_notes: 'used',
      },
    },
    trigger_policy_json: {
      manual_safe_target: { enabled: true },
      scheduled_poll: { enabled: true },
      saved_filter: { enabled: false },
      provider_webhook: { enabled: false },
      ticket_update: { enabled: false },
      production_polling_enabled: false,
      automatic_writes_enabled: false,
    },
    persona_json: {
      mission: AGENT.persona.mission,
      instructions: AGENT.persona.instructions,
      output_style: { tone: AGENT.persona.tone, language: options.language },
      escalation_guidance: AGENT.persona.escalationGuidance,
      shared_context: { enabled: true, profile_id: profile.id },
    },
  };

  const agents = items(await apiGet(`${cp}/agents`));
  let agent = agents.find((item) => item.name === AGENT_NAME);
  if (agent) {
    const updated = await apiPost(`${cp}/agents/${agent.id}`, agentBody);
    agent = updated?.agent_definition ?? agent;
    ok(`Updated agent '${AGENT_NAME}'`);
  } else {
    agent = await createDemoAgent(() => apiPost(`${cp}/agents`, agentBody));
    if (!agent) {
      info(`The mock ticketing tool is not connected in this workspace: '${AGENT_NAME}' is not created`);
      demoAgentOutcome = 'not created, the mock ticketing tool is not connected in this workspace';
      await turnAssistantOn();
      return;
    }
    ok(`Created agent '${AGENT_NAME}'`);
  }

  demoAgentOutcome = `'${AGENT_NAME}' (mock ticketing) — check the Agents pages`;
  if (agent.status !== 'enabled') {
    await apiPost(`${cp}/agents/${agent.id}/status`, { status: 'enabled' });
    ok(`Agent '${AGENT_NAME}' enabled`);
  }

  // Agent triage runs on the tenant AI surface, which is disabled by default.
  if (!(await turnAssistantOn())) return;

  try {
    await apiPost(`${cp}/helpdesk/ticketing-ingestion/poll`, {});
    ok('Ingestion poll ran — fromage demo tickets should appear in the agent work queue');
  } catch (error) {
    warn(`Ingestion poll failed (${error.message.split('\n')[0]}); trigger it from the agent cockpit instead`);
  }

  try {
    await apiPost(`${cp}/uat/mock-triage`, { provider_key: 'mock', ticket_id: 'FRO-2213' });
    ok('Ran a mock triage — a pending approval is now waiting on the Approvals page');
  } catch (error) {
    warn(`Mock triage failed (${error.message.split('\n')[0]}); the agent is created but has no demo run yet`);
  }
}

/**
 * Turns the assistant on. When the tenant falls back on the KANAP included model, an
 * administrator confirms its provider first: with --accept-included-model, the key the
 * API shows (GET /ai/settings) goes in the same request. Returns false when the
 * assistant stays off.
 */
async function turnAssistantOn() {
  const includedModelToConfirm = async () => {
    if (!options.acceptIncludedModel) return null;
    const provider = (await apiGet('/ai/settings'))?.settings?.builtin_provider;
    return provider?.in_use && !provider.accepted && provider.key ? provider : null;
  };

  let provider = await includedModelToConfirm();
  for (let attempt = 1; ; attempt += 1) {
    const body = provider ? { chat_enabled: true, accept_builtin_provider_key: provider.key } : { chat_enabled: true };
    try {
      await apiPatch('/ai/settings', body);
      if (provider) ok(`Confirmed the KANAP included model: ${provider.name}, processing location ${provider.location}`);
      return true;
    } catch (error) {
      const code = error.payload?.code;
      if (code === 'BUILTIN_PROVIDER_CHANGED' && attempt === 1) {
        // The platform changed the included model meanwhile: read it once more.
        provider = await includedModelToConfirm();
        continue;
      }
      if (code === 'BUILTIN_PROVIDER_CONFIRMATION_REQUIRED' || code === 'BUILTIN_PROVIDER_CHANGED') {
        const hint = !options.acceptIncludedModel
          ? ', or rerun with --accept-included-model'
          : code === 'BUILTIN_PROVIDER_CHANGED' ? ' (it changed again while the runner confirmed it)' : '';
        warn(`The assistant stays off and the demo agent has no demo run: confirm the KANAP included model in Admin > Plaid${hint}`);
        return false;
      }
      throw error;
    }
  }
}

// ── Contacts ↔ suppliers ─────────────────────────────────────────────────────

const CONTACT_SUPPLIER_ROLES = new Set(['commercial', 'technical', 'support', 'other']);

/**
 * Gives every demo contact its supplier and contact type (09b-contact-suppliers.csv). The contacts
 * import has no supplier column, so this goes through PATCH /contacts/:id, which links the contact
 * to the supplier and adds it to the supplier's contracts and budget lines: it runs once those
 * exist. Contacts are found by first and last name (their e-mail domain changed between versions
 * of the data set). A contact that already has a supplier is left as it is: a rerun changes
 * nothing, and a supplier or type someone chose on a loaded tenant stays.
 */
async function linkContactsToSuppliers() {
  const rows = readCsv('09b-contact-suppliers.csv');
  const suppliers = await getAll('/suppliers?limit=1000');
  const contacts = await getAll('/contacts?limit=1000');
  const key = (first, last) => `${lower(first)}|${lower(last)}`;
  let linked = 0;
  const kept = [];
  for (const row of rows) {
    const name = `${normalizeValue(row.first_name)} ${normalizeValue(row.last_name)}`;
    const role = lower(row.role);
    if (!CONTACT_SUPPLIER_ROLES.has(role)) throw new Error(`09b-contact-suppliers.csv: '${row.role}' is no contact type (${name})`);
    const supplierId = firstBy(suppliers, (item) => lower(item.name) === lower(row.supplier));
    if (!supplierId) throw new Error(`09b-contact-suppliers.csv: supplier '${row.supplier}' not found (${name})`);
    const matches = contacts.filter((item) => key(item.first_name, item.last_name) === key(row.first_name, row.last_name));
    if (matches.length !== 1) {
      throw new Error(`09b-contact-suppliers.csv: ${matches.length === 0 ? 'no contact' : `${matches.length} contacts`} named ${name}`);
    }
    const contact = await apiGet(`/contacts/${matches[0].id}`);
    if (contact.supplier_id) {
      if (contact.supplier_id !== supplierId || contact.supplier_role !== role) kept.push(name);
      continue;
    }
    // The update requires the e-mail: the contact's own, unchanged.
    await apiPatch(`/contacts/${contact.id}`, { email: contact.email, supplier_id: supplierId, supplier_role: role });
    linked += 1;
  }
  ok(`Contacts linked to their suppliers: ${linked} updated, ${rows.length - linked} already had one`);
  if (kept.length) info(`Kept the supplier or type already set on: ${kept.join(', ')}`);
}

// ── Orchestration ────────────────────────────────────────────────────────────

async function runImports(language) {
  step('companies');
  // The metric columns of 01-companies.csv (headcount_2025 ...) are read against this year.
  await importCsv('01-companies.csv', '/companies/import', `&year=${options.year + YEAR_SHIFT}`);
  await cleanupBootstrapCompany();
  step('charts-of-accounts');
  await setupCoas();
  step('master-data');
  await importCsv('07-suppliers.csv', '/suppliers/import');
  await importCsv('08-departments.csv', '/departments/import');
  await importCsv('09-contacts.csv', '/contacts/import');
  step('users');
  await ensureDemoUsers();
  step('budget-setup');
  await importCsv('26-cost-centers.csv', '/cost-centers/import');
  const tenantDimensions = await recommendedColumns();
  await importAnalyticsValues(language, tenantDimensions.missingValues);
  await importCsv('28-working-day-calendars.csv', '/working-day-profiles/import');
  step('applications');
  await importCsv('11-business-processes.csv', '/business-processes/import');
  await importCsv('12-applications.csv', '/applications/import');
  step('contracts');
  await importCsv('13-contracts.csv', '/contracts/import');
  step('budget');
  const budgetIndex = await importBudgetItems(language, tenantDimensions);
  await runBudget(budgetIndex);
  await linkContactsToSuppliers();
  step('portfolio');
  await importCsv('16-portfolio-projects.csv', '/portfolio/projects/import');
  await importCsv('17-portfolio-requests.csv', '/portfolio/requests/import');
  await scoreRequests();
  await ensureCaveRequestConverted();
  await scoreProjects();
  step('assets');
  const locationIdByFixtureCode = await ensureLocations();
  await ensureAssets(locationIdByFixtureCode);
  // The hardware info and the two cases below only serve the Netbox sync tests (dev).
  if (!serverMode) await ensureAssetHardwareInfo();
  if (options.netboxTestCases) await ensureDuplicateAssetName();
  if (options.netboxTestCases) await ensureRenamedAssets();
  step('tasks');
  await importCsv('19-tasks.csv', '/tasks/import');
}

// ── Technologies (lot S) ──────────────────────────────────────────────────────
//
// The examples of the technology layer: two domain controllers carry Active Directory; Entra ID is
// subscribed and declared by several applications; a vSphere cluster of three ESXi hosts contains the
// VMs, which belong to the cluster and can move between its hosts; its hosts depend on the shared
// storage array; a SQL Server cluster runs two versions; the application server carries Tomcat and a
// SQL Server Express; the RDS database carries PostgreSQL. With the hosting of applications on these
// servers, business processes linked to applications, an unknown version (Active Directory) and
// versions past their end of support (PostgreSQL 13, SQL Server 2017). The demo stories on top:
// the cave edge node and gateways carry CaveGuard and its dashboard; the IT tools (PRTG, Veeam,
// vSphere) run on their own servers, Veeam on the backup SAN that reaches end of life; a Veeam
// connection backs up the vSphere cluster; the two aging hosts carry Talend and the S/4HANA QA
// server; S/4HANA prod and QA run on separate servers.
// An application on a cluster is assigned to the cluster, and its members inherit it.
// Every step is idempotent, and brings a tenant built by an older fixture to the same state.

const ASSET_CLUSTERS = {
  'PAR-VSPHERE-CL01': ['PAR-ESX-01', 'PAR-ESX-02', 'PAR-ESX-05'],
  'PAR-SQL-CL01': ['PAR-SQL-01', 'PAR-SQL-02'],
};

/**
 * Each content sits in one container. A container visited here loses its `contains` relations to an
 * asset the map puts in another container: PAR-ESX-01 and PAR-ESX-02 held the VMs of the vSphere
 * cluster in older fixtures, and now contain nothing; PAR-ESX-05 joins the cluster with no VM of its
 * own. The cluster contains the VMs, and the two aging hosts keep their isolated server.
 */
const ASSET_CONTAINS = {
  'PAR-VSPHERE-CL01': [
    'PAR-ERP-01', 'PAR-ERP-02', 'PAR-AD-01', 'PAR-SQL-01', 'PAR-VCENTER-01',
    'PAR-DB-01', 'PAR-APP-01', 'PAR-WEB-01', 'PAR-AD-02', 'PAR-SQL-02',
    'PAR-MON-01', 'PAR-BKP-01',
  ],
  'PAR-ESX-01': [],
  'PAR-ESX-02': [],
  'PAR-ESX-05': [],
  // The aging hosts, scheduled for the DC refresh.
  'PAR-ESX-03': ['PAR-ETL-01'],
  'PAR-ESX-04': ['PAR-ERP-QA-01'],
};

/**
 * The storage each host depends on (`asset_id` the host, `related_asset_id` the array). The two
 * aging hosts keep local storage: they depend on no array.
 */
const ASSET_DEPENDS_ON = {
  'PAR-ESX-01': ['PAR-SAN-01'],
  'PAR-ESX-02': ['PAR-SAN-01'],
  'PAR-ESX-05': ['PAR-SAN-01'],
};

/**
 * [application, environment, server, role, deployment]: the instances of 20-app-instances.csv on their
 * servers; `deployment` names one of several in the environment (`{ company }` or `{ name }`). The
 * Sage X3 database cluster serves both subsidiaries' productions.
 */
const APP_SERVERS = [
  ['SAP S/4HANA', 'prod', 'PAR-ERP-01', 'app'],
  ['SAP S/4HANA', 'qa', 'PAR-ERP-QA-01', 'app'],
  ['SAP BW/4HANA', 'prod', 'PAR-ERP-02', 'app'],
  ['Fromage B2B Portal', 'prod', 'PAR-WEB-01', 'web'],
  ['Fromage B2B Portal', 'prod', 'PAR-APP-01', 'app'],
  ['Fromage B2B Portal', 'prod', 'PAR-DB-01', 'db'],
  ['QualityLab LIMS', 'prod', 'PAR-APP-01', 'app'],
  ['La Boutique du Fromage', 'prod', 'AWS-EC2-BOUTIQUE', 'web', { name: t('Retail') }],
  ['La Boutique du Fromage', 'prod', 'AWS-RDS-BOUTIQUE', 'db', { name: t('Retail') }],
  // On a cluster, the row of the cluster replaces those of its members (an older fixture's rows on
  // PAR-SQL-01, PAR-SQL-02, PAR-ESX-01 and PAR-ESX-02 are deleted when it is written).
  ['CheeseTrack', 'prod', 'PAR-SQL-CL01', 'db'],
  ['Sage X3', 'prod', 'GOU-SAGE-01', 'app', { company: 'Kaasmeester BV' }],
  ['Sage X3', 'prod', 'PRM-SAGE-01', 'app', { company: 'Formaggio Supremo SRL' }],
  ['Sage X3', 'prod', 'PAR-SQL-CL01', 'db', { company: 'Kaasmeester BV' }],
  ['Sage X3', 'prod', 'PAR-SQL-CL01', 'db', { company: 'Formaggio Supremo SRL' }],
  ['CaveGuard IoT', 'prod', 'CAVE-EDGE-01', 'app'],
  ['CaveGuard IoT', 'prod', 'CAVE-GW-01', 'proxy'],
  ['CaveGuard IoT', 'prod', 'CAVE-GW-02', 'proxy'],
  ['Cave Monitoring Dashboard', 'prod', 'CAVE-EDGE-01', 'web'],
  ['Talend Data Integration', 'prod', 'PAR-ETL-01', 'app'],
  ['PRTG Network Monitor', 'prod', 'PAR-MON-01', 'monitoring'],
  ['Veeam Backup & Replication', 'prod', 'PAR-BKP-01', 'backup'],
  ['Veeam Backup & Replication', 'prod', 'PAR-SAN-02', 'backup'],
  ['VMware vSphere', 'prod', 'PAR-VCENTER-01', 'app'],
  ['VMware vSphere', 'prod', 'PAR-VSPHERE-CL01', 'virtualization'],
  ['VMware vSphere', 'prod', 'PAR-ESX-03', 'virtualization'],
  ['VMware vSphere', 'prod', 'PAR-ESX-04', 'virtualization'],
];

/**
 * Technologies adopted from the shipped catalog (`catalog`) or typed (`create`), where they are
 * installed ([server, version label or null, notes]), the applications that declare them, their
 * contracts and their owners ([email, type]).
 */
const TECHNOLOGIES = [
  {
    catalog: 'active-directory',
    installed: [['PAR-AD-01', null, null], ['PAR-AD-02', null, null]],
    declaredBy: ['SAP S/4HANA', 'Sage X3', 'QualityLab LIMS', 'PRTG Network Monitor'],
    owners: [['sophie.laurent@fromage-co.example', 'it']],
  },
  {
    catalog: 'entra-id',
    declaredBy: ['Microsoft 365', 'Salesforce Sales Cloud', 'Workday HCM', 'ServiceNow ITSM', 'Jira Software', 'Confluence'],
    contracts: ['Microsoft Enterprise Agreement'],
    owners: [['sophie.laurent@fromage-co.example', 'it'], ['thomas.berger@fromage-co.example', 'business']],
  },
  {
    catalog: 'vcenter',
    installed: [['PAR-VCENTER-01', '8.0', null]],
    contracts: ['Broadcom VMware ELA'],
    owners: [['marc.petit@fromage-co.example', 'it']],
  },
  {
    catalog: 'mssqlserver',
    installed: [
      ['PAR-SQL-01', '2019', null],
      ['PAR-SQL-02', '2022', t('Upgraded first; PAR-SQL-01 follows in the next window')],
      ['PAR-APP-01', '2017', t('Express edition, embedded in QualityLab LIMS')],
    ],
  },
  { catalog: 'tomcat', installed: [['PAR-APP-01', '9.0', null]] },
  { catalog: 'postgresql', installed: [['AWS-RDS-BOUTIQUE', '16', t('Amazon RDS, Multi-AZ')], ['PAR-DB-01', '13', null]] },
  { catalog: 'veeam-backup-and-replication', installed: [['PAR-BKP-01', '12', null]] },
];

// Installations an older fixture wrote and the list above no longer declares, by the entry of their
// technology, removed when the setup runs again: an installation someone added by hand stays.
const REMOVED_INSTALLATIONS = {
  vsphere: ['PAR-ESX-01', 'PAR-ESX-02', 'PAR-ESX-05', 'PAR-VCENTER-01'],
};

const PROCESS_APPLICATIONS = {
  'Order-to-Cash': ['SAP S/4HANA', 'La Boutique du Fromage', 'Salesforce Sales Cloud', 'Fromage B2B Portal'],
  'Procure-to-Pay': ['SAP S/4HANA', 'Coupa Procurement'],
  'Quality Control & Certification': ['QualityLab LIMS'],
  'Cheese Aging & Maturation': ['CaveGuard IoT', 'CheeseTrack'],
};

async function ensureAssetGraph() {
  info('Linking assets: clusters, contained VMs and storage dependencies');
  const assets = await getAll('/assets?limit=1000');
  const idOf = (name) => assets.find((item) => item.name === name)?.id ?? '';
  for (const [cluster, members] of Object.entries(ASSET_CLUSTERS)) {
    const clusterId = idOf(cluster);
    const memberIds = members.map(idOf);
    if (!clusterId || memberIds.some((id) => !id)) {
      warn(`Cluster '${cluster}' or one of its members is missing`);
      continue;
    }
    // The route replaces every membership row and writes an audit entry on each pass: write only
    // when the set of members differs.
    const current = new Set(items(await apiGet(`/assets/${clusterId}/members`)).map((item) => item.id));
    const wanted = new Set(memberIds);
    if (current.size === wanted.size && [...wanted].every((id) => current.has(id))) continue;
    await apiPost(`/assets/${clusterId}/members`, { asset_ids: [...wanted] });
  }
  const containerOf = new Map();
  for (const [container, contents] of Object.entries(ASSET_CONTAINS)) {
    for (const name of contents) containerOf.set(idOf(name), container);
  }
  containerOf.delete('');
  // The cluster comes before its hosts (`ASSET_CONTAINS` order): a host's `contains` is refused once
  // the cluster holds the VM, and the cluster's write absorbs the host links of older fixtures.
  const containers = [...new Set([...Object.keys(ASSET_CONTAINS), ...Object.keys(ASSET_DEPENDS_ON)])];
  for (const container of containers) {
    const containerId = idOf(container);
    if (!containerId) {
      warn(`Asset '${container}' not found`);
      continue;
    }
    // The relations already there stay, except a `contains` of an asset placed in another container:
    // the route replaces the whole set.
    const current = (await apiGet(`/assets/${containerId}/relations`))?.outgoing ?? [];
    const currentKeys = new Set();
    const relations = new Map();
    for (const relation of current) {
      if (!relation?.related_asset_id || !relation?.relation_type) continue;
      currentKeys.add(`${relation.relation_type}:${relation.related_asset_id}`);
      const placedIn = containerOf.get(relation.related_asset_id);
      if (relation.relation_type === 'contains' && placedIn && placedIn !== container) continue;
      relations.set(`${relation.relation_type}:${relation.related_asset_id}`, relation);
    }
    for (const name of ASSET_CONTAINS[container] ?? []) {
      const id = idOf(name);
      if (!id) {
        warn(`Asset '${name}' not found`);
        continue;
      }
      relations.set(`contains:${id}`, { related_asset_id: id, relation_type: 'contains' });
    }
    for (const name of ASSET_DEPENDS_ON[container] ?? []) {
      const id = idOf(name);
      if (!id) {
        warn(`Asset '${name}' not found`);
        continue;
      }
      relations.set(`depends_on:${id}`, { related_asset_id: id, relation_type: 'depends_on' });
    }
    // The route replaces every relation and writes an audit entry on each pass: write only when
    // the set of `type:id` keys differs.
    if (relations.size === currentKeys.size && [...relations.keys()].every((key) => currentKeys.has(key))) continue;
    await apiPost(`/assets/${containerId}/relations`, {
      relations: [...relations.values()].map((r) => ({ related_asset_id: r.related_asset_id, relation_type: r.relation_type, notes: r.notes ?? undefined })),
    });
  }
  ok('Asset graph ensured');
}

async function ensureApplicationServers() {
  info('Assigning applications to their servers');
  const assets = await getAll('/assets?limit=1000');
  for (const [appName, environment, server, role, deployment] of APP_SERVERS) {
    const assetId = assets.find((item) => item.name === server)?.id;
    const instanceId = await instanceIdByAppEnv(appName, environment, deployment);
    if (!assetId || !instanceId) {
      warn(`Cannot assign '${appName}' (${environment}) to '${server}'`);
      continue;
    }
    const current = items(await apiGet(`/app-instances/${instanceId}/servers`));
    if (current.some((row) => (row.asset_id ?? row.server_id) === assetId && row.role === role)) continue;
    await apiPost(`/app-instances/${instanceId}/servers`, { asset_id: assetId, role });
  }
  ok('Applications assigned to servers');
}

async function ensureTechnologies() {
  info('Ensuring technologies');
  const assets = await getAll('/assets?limit=1000');
  const assetId = (name) => assets.find((item) => item.name === name)?.id ?? '';
  for (const spec of TECHNOLOGIES) {
    const adopted = await apiPost('/technologies/adopt', { catalog_key: spec.catalog, language: options.language });
    const technologyId = adopted?.technology?.id;
    if (!technologyId) {
      warn(`Catalog entry '${spec.catalog}' could not be adopted`);
      continue;
    }
    const installed = spec.installed ?? [];
    for (const [server, version, notes] of installed) {
      const id = assetId(server);
      if (!id) {
        warn(`Asset '${server}' not found for '${spec.catalog}'`);
        continue;
      }
      await apiPost(`/technologies/${technologyId}/assets`, { asset_id: id, version_label: version ?? undefined, notes: notes ?? undefined });
    }
    if (spec.declaredBy?.length) {
      const ids = await appIdsFromNames(spec.declaredBy);
      if (ids.length) await apiPost(`/technologies/${technologyId}/applications`, { application_ids: ids });
    }
    for (const contract of spec.contracts ?? []) {
      const contractId = await contractIdByName(t(contract));
      if (!contractId) {
        warn(`Contract '${contract}' not found`);
        continue;
      }
      await apiPost(`/technologies/${technologyId}/relations/contracts`, { id: contractId });
    }
    if (spec.owners?.length) {
      const owners = [];
      for (const [email, ownerType] of spec.owners) {
        const userId = await userIdByEmail(email);
        if (userId) owners.push({ user_id: userId, owner_type: ownerType });
        else warn(`User '${email}' not found`);
      }
      await apiPost(`/technologies/${technologyId}/owners/bulk-replace`, { owners });
    }
  }
  const technologies = await getAll('/technologies?limit=1000');
  for (const [catalog, servers] of Object.entries(REMOVED_INSTALLATIONS)) {
    const technologyId = technologies.find((item) => item.catalog_key === catalog)?.id;
    // A technology carried from another server is another row (`kind: carried`).
    for (const row of technologyId ? items(await apiGet(`/technologies/${technologyId}/assets`)) : []) {
      if (row.kind !== 'installed' || !row.link_id || !servers.includes(row.asset_name)) continue;
      await apiDelete(`/technologies/${technologyId}/assets/${row.link_id}`);
      ok(`Removed the installation of '${catalog}' on '${row.asset_name}'`);
    }
  }
  ok('Technologies ensured');
}

// ── Incidents ─────────────────────────────────────────────────────────────────
//
// The register of 31-incidents.csv, tied to the landscape: the cave gateway, the B2B portal
// database (PostgreSQL 13), the backup SAN near its end of life, the SQL Server cluster, the LIMS
// on SQL Server Express. One confidential incident, one with personal data notified to the
// authority, six with an incident review (five closed, the LIMS still in progress).
// 32-incident-journal.csv adds the human timeline of the B2B portal, the SAP close and the LIMS.
// 19b-incident-tasks.csv names those corrective tasks as INC-N. The import resolves that name as
// the tenant's own item number, which is a different incident once numbering has moved on, so the
// runner rewrites each row with the id of the incident whose title is row N of this register.

/** The incidents of 31-incidents.csv (by title) and what they affected. */
const INCIDENT_LINKS = {
  'Cave B humidity readings lost overnight': {
    applications: ['CaveGuard IoT', 'Cave Monitoring Dashboard'],
    assets: ['CAVE-GW-02', 'CAVE-SW-01'],
    technologies: ['Schneider EcoStruxure'],
  },
  'Phishing campaign against accounts payable': {
    applications: ['Okta Workforce Identity', 'Exchange Online'],
  },
  'SAP month-end close slowed down by host memory contention': {
    applications: ['SAP S/4HANA', 'SAP BW/4HANA'],
    assets: ['PAR-ESX-01', 'PAR-ERP-01', 'PAR-ERP-02'],
    technologies: ['VMware ESXi'],
  },
  'B2B portal down: database disk full': {
    applications: ['Fromage B2B Portal'],
    assets: ['PAR-DB-01'],
    technologies: ['PostgreSQL'],
  },
  'Order confirmations sent to the wrong customers': {
    applications: ['La Boutique du Fromage'],
  },
  'Veeam backup jobs failing on the backup SAN': {
    applications: ['Veeam Backup & Replication'],
    assets: ['PAR-SAN-02', 'PAR-BKP-01'],
  },
  'CheeseTrack offline during SQL Server cluster failover': {
    applications: ['CheeseTrack'],
    assets: ['PAR-SQL-01', 'PAR-SQL-02'],
    technologies: ['Microsoft SQL Server'],
  },
  'Microsoft Teams outage in Western Europe': {
    applications: ['Microsoft Teams'],
  },
  'Lab results cannot be saved in QualityLab LIMS': {
    applications: ['QualityLab LIMS'],
    assets: ['PAR-APP-01'],
    technologies: ['Microsoft SQL Server'],
  },
  'VPN to the Gouda site keeps dropping': {
    applications: ['Sage X3'],
    assets: ['GOU-FW-01', 'PAR-FW-01'],
    technologies: ['FortiOS'],
  },
};

const csvCell = (value) => (/[;"\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/** Imports CSV rows built here ([headers, ...rows]) into the incident register. */
async function importIncidentRows(table, label) {
  const text = table.map((cells) => cells.map((cell) => csvCell(cell ?? '')).join(';')).join('\n');
  const result = await request('POST', '/incidents/import?dryRun=false&mode=enrich', undefined, {
    uploadBytes: Buffer.from(text, 'utf8'),
    uploadName: '31-incidents.csv',
  });
  if (result?.ok === false) throw new Error(`Incident import (${label}) returned ok=false:\n${JSON.stringify(result, null, 2)}`);
}

/**
 * Creates the incidents of 31-incidents.csv that the register does not hold yet (a rerun creates
 * none) and links them. A closed incident refuses every change, so the new ones are imported as
 * resolved, linked, then closed by a second import that names them by reference.
 */
async function ensureIncidents() {
  const name = '31-incidents.csv';
  info(`Importing ${name}`);
  const existing = new Set((await getAll('/incidents?limit=1000')).map((item) => lower(item.title)));
  const rows = readCsv(name).filter((row) => !existing.has(lower(row.title)));
  if (rows.length === 0) {
    ok(`${name}: every incident is already there`);
    return;
  }
  const headers = Object.keys(rows[0]);
  const closedAt = headers.find((header) => header.startsWith('closed_at'));
  const isClosed = (row) => lower(row.status) === 'closed';
  await importIncidentRows([
    headers,
    ...rows.map((row) => headers.map((header) => {
      if (isClosed(row) && header === 'status') return 'resolved';
      if (isClosed(row) && header === closedAt) return '';
      return row[header];
    })),
  ], 'new incidents');

  info('Linking incidents to applications, assets and technologies');
  const incidents = await getAll('/incidents?limit=1000');
  const assets = await getAll('/assets?limit=1000');
  const technologies = await getAll('/technologies?limit=1000');
  const idsOf = (list, names, kind, title) => names.map((item) => {
    const id = list.find((candidate) => candidate.name === item)?.id;
    if (!id) warn(`${kind} '${item}' not found for incident '${title}'`);
    return id;
  }).filter(Boolean);
  const incidentOf = (title) => incidents.find((item) => item.title === title);
  const linksByTitle = new Map(Object.entries(INCIDENT_LINKS).map(([title, links]) => [t(title), links]));
  for (const row of rows) {
    const incident = incidentOf(row.title);
    if (!incident) {
      warn(`Incident '${row.title}' not found after the import`);
      continue;
    }
    const links = linksByTitle.get(row.title) ?? {};
    if (links.applications?.length) {
      await apiPost(`/incidents/${incident.id}/applications/bulk-replace`, { application_ids: await appIdsFromNames(links.applications) });
    }
    if (links.assets?.length) {
      await apiPost(`/incidents/${incident.id}/assets/bulk-replace`, { asset_ids: idsOf(assets, links.assets, 'Asset', row.title) });
    }
    if (links.technologies?.length) {
      await apiPost(`/incidents/${incident.id}/technologies/bulk-replace`, { technology_ids: idsOf(technologies, links.technologies, 'Technology', row.title) });
    }
  }

  const closing = rows.filter(isClosed).filter((row) => incidentOf(row.title)?.item_number);
  if (closing.length) {
    await importIncidentRows([
      ['ref', 'title', 'severity', 'status', closedAt],
      ...closing.map((row) => [`INC-${incidentOf(row.title).item_number}`, row.title, row.severity, 'closed', row[closedAt]]),
    ], 'closure');
  }
  ok(`Imported and linked ${rows.length} incident(s)`);
}

/**
 * Imports 19b-incident-tasks.csv with each INC-N replaced by the id of the incident whose title
 * is row N of 31-incidents.csv. The file on disk stays as INC-N. A title the tenant does not
 * hold is a warning, and the other tasks are still imported. A re-run sends the same ids: the
 * task import matches on the title and leaves an unchanged task as it is.
 */
async function importIncidentTasks() {
  const name = '19b-incident-tasks.csv';
  info(`Importing ${name}`);
  const tasks = readCsv(name);
  const titles = readCsv('31-incidents.csv').map((row) => row.title);
  const incidents = await getAll('/incidents?limit=1000');
  const linked = rewriteIncidentTaskLinks(tasks, titles, incidents);
  for (const message of linked.warnings) warn(message);
  if (linked.rows.length === 0) {
    if (linked.warnings.length === 0) warn(`${name}: no task to import`);
    return;
  }
  const headers = Object.keys(linked.rows[0]).filter((header) => header !== 'related_object_id');
  const nameAt = headers.indexOf('related_object_name');
  headers.splice(nameAt >= 0 ? nameAt : headers.length, 0, 'related_object_id');
  const table = [headers, ...linked.rows.map((row) => headers.map((header) => row[header] ?? ''))];
  const text = table.map((cells) => cells.map((cell) => csvCell(String(cell ?? ''))).join(';')).join('\n');
  const result = await request('POST', '/tasks/import?dryRun=false', undefined, {
    uploadBytes: Buffer.from(text, 'utf8'),
    uploadName: name,
  });
  if (result?.ok === false) throw new Error(`${name} import returned ok=false:\n${JSON.stringify(result, null, 2)}`);
  ok(`Imported ${name}`);
}

/**
 * Imports the human timeline of 32-incident-journal.csv. The server route takes the author and
 * the event time from each row, so the entries are signed by the incident people and backdated
 * to the facts; `created_at` stays the load time. A row already there is skipped, so a re-run
 * adds nothing. The route only accepts the file while the tenant's sample data is loading: a
 * manual run on the dev stack gets a 409 `SAMPLE_DATA_LOAD_ONLY` and continues without the
 * journal, which the lead then completes by hand.
 */
async function importIncidentJournal() {
  const name = '32-incident-journal.csv';
  info(`Importing ${name}`);
  try {
    const result = await uploadCsv('/incidents/import-journal', name);
    if (result?.ok === false) throw new Error(`${name} import returned ok=false:\n${JSON.stringify(result, null, 2)}`);
    const imported = Number(result?.imported ?? 0);
    const skipped = Number(result?.skipped ?? 0);
    ok(`Imported ${imported} journal entr${imported === 1 ? 'y' : 'ies'} (${skipped} already there)`);
  } catch (error) {
    if (error?.status === 409 && error?.payload?.code === 'SAMPLE_DATA_LOAD_ONLY') {
      info(`Skipped ${name}: the journal is imported only while the sample data of the tenant loads.`);
      return;
    }
    throw error;
  }
}

async function linkProcessesToApplications() {
  info('Linking business processes to applications');
  const processes = await getAll('/business-processes?limit=500');
  for (const [processName, appNames] of Object.entries(PROCESS_APPLICATIONS)) {
    const processId = processes.find((item) => item.name === t(processName))?.id;
    if (!processId) {
      warn(`Business process '${processName}' not found`);
      continue;
    }
    for (const applicationId of await appIdsFromNames(appNames)) {
      await apiPost(`/business-processes/${processId}/applications`, { application_id: applicationId });
    }
  }
  ok('Business processes linked to applications');
}

async function runRelations() {
  step('application-links');
  await linkSuites();
  await linkApplicationCompaniesAndDepartments();
  step('landscape');
  await ensureAppInstances();
  await ensureMiddlewareEtlEnabled();
  await ensureInterfaces();
  await restrictInterfaceCompanies();
  const refToId = await ensureConnections();
  await ensureConnectionLegs(refToId);
  await ensureInterfaceBindings();
  await ensureCustomerMapping();
  await ensureInterfaceConnectionLinks(refToId);
  await ensureShopPrices();
  await ensureAssetGraph();
  await ensureApplicationServers();
  await ensureTechnologies();
  await linkProcessesToApplications();
  await ensureIncidents();
  step('incident-tasks');
  await importIncidentTasks();
  step('incident-journal');
  await importIncidentJournal();
  step('budget-links');
  await linkContractsToSpend();
  await linkSpendToApps();
  await linkContractsToApplications();
  step('portfolio-teams');
  await ensurePortfolioTeamsAndCapacity();
  await ensureProjectPhases();
  await ensureProjectTeams();
  await ensureRequestTeams();
  await ensureProjectDependencies();
  await ensureCaveProjectStory();
  await ensurePortfolioCosts();
  step('allocations');
  await ensureCompanyAllocations();
}

async function main() {
  if (options.contactSuppliersOnly) {
    // An existing tenant only: no trial bootstrap when the login fails.
    await detectApiPrefix();
    info(`Trying to authenticate as ${options.email} on ${options.baseUrl}`);
    if (!(await tryLogin())) throw new Error(`Login failed as ${options.email}: --contact-suppliers-only needs an existing tenant`);
    await linkContactsToSuppliers();
    return;
  }
  if (!serverMode) {
    await detectApiPrefix();
    await ensureTenant();
  }
  step('settings');
  await setupSettings();
  step('classification');
  await ensurePortfolioClassification();
  const language = await ensureRecommendedDimensions();
  await ensureAnalyticsAxes(language);
  await runImports(language);
  if (!options.skipRelations) await runRelations();
  step('knowledge');
  const serviceDeskLibrary = await ensureServiceDeskDocs();
  if (!options.skipAgents) await ensureDemoAgent(serviceDeskLibrary);

  const users = readCsv('10-users.csv');
  const others = `${users[0]?.email} (and ${users.length - 1} others)`;
  if (serverMode) {
    if (warnings > 0) throw new Error(`The load is incomplete: ${warnings} warning(s) above.`);
    ok('Fromage & Co demo data loaded');
    say(`  Demo users:   ${others}, no password, no invitation`);
    return;
  }
  ok('Fromage & Co fixture setup complete');
  console.log('');
  console.log(`  App URL:      ${options.baseUrl}`);
  console.log(`  Tenant admin: ${options.email}`);
  console.log(options.demoPassword
    ? `  Demo users:   ${others}, password passed with --demo-password`
    : `  Demo users:   ${others}, no password set (--demo-password was empty)`);
  if (!options.skipAgents) {
    console.log(`  Demo agent:   ${demoAgentOutcome}`);
    console.log(`  Knowledge:    '${SERVICE_DESK_LIBRARY}' library — the answers to the demo tickets`);
  }
}

const startedAt = Date.now();
main()
  .catch((error) => {
    // The message names the route and the server's answer, never the request headers.
    if (serverMode) process.stderr.write(`[ERR]  ${error.message}\n`);
    else console.error(`[ERR]  ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => {
    const requests = tenantClient.stats.requests + (publicClient?.stats.requests ?? 0);
    const retries = tenantClient.stats.retries + (publicClient?.stats.retries ?? 0);
    info(`${requests} HTTP requests (${retries} retried) in ${((Date.now() - startedAt) / 1000).toFixed(1)} s`);
    tenantClient.close();
    publicClient?.close();
  });
