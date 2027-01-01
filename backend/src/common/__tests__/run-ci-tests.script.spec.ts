import * as assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { backendPath } from './backend-root';

// scripts/run-ci-tests.js (`npm run test:ci`) against a developer's `appdb`:
// the race specs refuse that database (their harness throws), so the runner
// leaves them out there, outside GitHub Actions, and says how to run them; so
// it does the specs marked `@throwaway-db-spec` (throwaway-database.ts).
// GitHub Actions' `appdb` is a throwaway service container: they run there.
// It runs each spec from the output of `tsc -p tsconfig.ci.json`: the path it
// computes must match that config's outDir and rootDir.
// With `--db-lanes N` each lane runs on `<db>_<n>`, a throwaway copy where the
// races run too, and the specs that touch the whole server run alone.

// eslint-disable-next-line @typescript-eslint/no-var-requires
const runner = require(backendPath('scripts', 'run-ci-tests.js')) as {
  databaseName: (url?: string) => string | null;
  racesRefused: (url?: string) => boolean;
  RACE_SPEC: RegExp;
  throwawayOnly: (file: string) => boolean;
  compiledPath: (file: string) => string;
  laneUrl: (url: string, n: number) => string;
  exclusiveReason: (file: string) => string | null;
  exclusiveMatch: (source: string) => string | null;
  failure: (result: { code: number | null; signal: string | null }) => string;
  lastLines: (output: string, count?: number) => string[];
  specEnv: (file: string, options?: { databaseUrl?: string }) => NodeJS.ProcessEnv;
  DEFAULT_SPEC_JWT_SECRET: string;
  discover: () => string[];
  parseShard: (value?: string) => { index: number; count: number };
  shardOf: (file: string, count: number) => number;
  selectShard: (files: string[], shard: { index: number; count: number } | null) => string[];
  slowestFirst: (files: string[]) => string[];
  SLOW_SPECS: Array<[string, number]>;
  DB_PATTERN: RegExp;
};

function withEnv<T>(env: Record<string, string | undefined>, fn: () => T): T {
  const saved = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function testDatabaseName() {
  assert.equal(runner.databaseName('postgres://app:app@localhost:5432/appdb'), 'appdb');
  assert.equal(runner.databaseName('postgres://app:app@localhost:5432/appdb_races?sslmode=disable'), 'appdb_races');
  assert.equal(runner.databaseName(''), null);
  assert.equal(runner.databaseName('not a url'), null);
}

function testRacesRefused() {
  const appdb = 'postgres://app:app@localhost:5432/appdb';
  assert.equal(withEnv({ DATABASE_URL: appdb, GITHUB_ACTIONS: undefined }, runner.racesRefused), true, 'a developer appdb: left out');
  assert.equal(withEnv({ DATABASE_URL: appdb, GITHUB_ACTIONS: 'true' }, runner.racesRefused), false, 'CI: they run');
  assert.equal(
    withEnv({ DATABASE_URL: 'postgres://app:app@localhost:5432/appdb_races', GITHUB_ACTIONS: undefined }, runner.racesRefused),
    false,
    'a dedicated database: they run',
  );
}

function testRaceSpecPattern() {
  assert.ok(runner.RACE_SPEC.test('src/spend/__tests__/spend-versions-race.integration.spec.ts'));
  assert.ok(runner.RACE_SPEC.test('src/common/__tests__/request-lock-timeout-race.integration.spec.ts'));
  assert.equal(runner.RACE_SPEC.test('src/spend/__tests__/version-totals.integration.spec.ts'), false);
  assert.equal(runner.RACE_SPEC.test('src/common/__tests__/request-transaction-bounds-http.integration.spec.ts'), false);
}

// The specs that refuse a developer's appdb: the race specs by name, the others by their marker.
function testThrowawayOnly() {
  assert.equal(runner.throwawayOnly('src/spend/__tests__/spend-versions-race.integration.spec.ts'), true, 'a race spec');
  const expectedMarked = [
    'src/applications/__tests__/application-classification.integration.spec.ts',
    'src/applications/__tests__/application-classification-concurrency.integration.spec.ts',
    'src/applications/__tests__/application-classification-http-permissions.integration.spec.ts',
    'src/it-ops-settings/__tests__/it-ops-settings.integration.spec.ts',
    'src/installation/__tests__/installation-settings.integration.spec.ts',
    'src/installation/__tests__/installation-email-settings.integration.spec.ts',
    'src/installation/__tests__/installation-security-settings.integration.spec.ts',
    'src/installation/__tests__/installation-feed-settings.integration.spec.ts',
    'src/common/__tests__/startup-migrations-concurrency.spec.ts',
    'src/common/__tests__/startup-migrations-lock-session.spec.ts',
    'src/migrations/__tests__/interface-instances-migration.integration.spec.ts',
    'src/migrations/__tests__/end-of-support-actions-migration.integration.spec.ts',
    'src/migrations/__tests__/interface-leg-routes.integration.spec.ts',
    'src/migrations/__tests__/interface-usage-status.integration.spec.ts',
    'src/migrations/__tests__/interface-treatment-owners.integration.spec.ts',
    'src/migrations/__tests__/interface-shared-definitions-removed.integration.spec.ts',
    'src/migrations/__tests__/interface-jobs.integration.spec.ts',
    'src/migrations/__tests__/interface-mapping-fields.integration.spec.ts',
    'src/interface-bindings/__tests__/interface-instance-scope.integration.spec.ts',
    'src/interface-bindings/__tests__/interface-occurrences.integration.spec.ts',
    'src/interface-files/__tests__/interface-tenant-transfer.integration.spec.ts',
    'src/ai/__tests__/ai-document-draft.integration.spec.ts',
    'src/knowledge/__tests__/document-draft-publish.integration.spec.ts',
    'src/inventory/__tests__/inventory-http.integration.spec.ts',
    'src/vulnerabilities/__tests__/vulnerability-mail-delivery.integration.spec.ts',
    'src/common/__tests__/outside-calls-http.integration.spec.ts',
    'src/common/__tests__/migration-rls.integration.spec.ts',
  ];
  for (const file of expectedMarked) {
    assert.equal(runner.throwawayOnly(file), true, `marked: ${file}`);
    const source = fs.readFileSync(backendPath(file), 'utf8');
    assert.match(source, /assertThrowawayDatabase\(/, `the marker goes with the guard: ${file}`);
    assert.doesNotMatch(source, /kanap_classification_v1_test/, `no database of its own: ${file}`);
  }
  assert.equal(runner.throwawayOnly('src/spend/__tests__/version-totals.integration.spec.ts'), false);
  // This spec names the marker in its comments: it is not marked, so it runs on appdb.
  assert.equal(runner.throwawayOnly('src/common/__tests__/run-ci-tests.script.spec.ts'), false, 'naming the marker is not carrying it');
  // Every spec that calls the guard carries the marker, so the runner leaves it out on appdb.
  // Outside the race specs, only the specs above carry the marker.
  const guarded: string[] = [];
  const marked: string[] = [];
  (function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.spec.ts')) {
        const file = path.relative(backendPath(), full);
        // The guard's own spec calls it on fakes, against no database.
        const ownSpec = file === path.join('src', 'common', '__tests__', 'throwaway-database.spec.ts');
        if (!ownSpec && /^\s*assertThrowawayDatabase\(/m.test(fs.readFileSync(full, 'utf8'))) guarded.push(file);
        if (!runner.RACE_SPEC.test(file) && runner.throwawayOnly(file)) marked.push(file);
      }
    }
  })(backendPath('src'));
  assert.equal(guarded.length, expectedMarked.length, guarded.join(', '));
  for (const file of guarded) assert.equal(runner.throwawayOnly(file), true, `guarded and marked: ${file}`);
  assert.deepEqual(marked.sort(), [...guarded].sort(), 'the marked specs are the guarded ones');
}

function testCompiledPath() {
  const config = JSON.parse(fs.readFileSync(backendPath('tsconfig.ci.json'), 'utf8'));
  assert.equal(config.compilerOptions.noEmit, false);
  assert.equal(config.compilerOptions.rootDir, '..', 'rootDir is the repository root: a spec imports a frontend module');
  const outDir = path.resolve(backendPath(), config.compilerOptions.outDir);
  const rootDir = path.resolve(backendPath(), config.compilerOptions.rootDir);
  for (const file of ['src/spend/__tests__/budget-summary.integration.spec.ts', 'scripts/rls-self-test.ts']) {
    const expected = path.join(outDir, path.relative(rootDir, backendPath(file))).replace(/\.ts$/, '.js');
    assert.equal(runner.compiledPath(file), expected, file);
  }
}

// Database lanes: each lane runs on `<db>_<n>`, a copy of the migrated database.
function testLaneUrl() {
  assert.equal(runner.laneUrl('postgres://app:app@127.0.0.1:5432/appdb', 2), 'postgres://app:app@127.0.0.1:5432/appdb_2');
  assert.equal(
    runner.laneUrl('postgres://app:app@localhost:5432/appdb_ci?sslmode=disable', 1),
    'postgres://app:app@localhost:5432/appdb_ci_1?sslmode=disable',
  );
  const lane = runner.laneUrl('postgres://app:app@localhost:5432/appdb', 1);
  assert.equal(withEnv({ GITHUB_ACTIONS: undefined }, () => runner.racesRefused(lane)), false, 'a lane copy is throwaway: the races run there');
  assert.equal(withEnv({ GITHUB_ACTIONS: undefined }, () => runner.racesRefused('postgres://app:app@localhost:5432/appdb')), true);
}

// The shared `runSpecs` helpers open the database: a spec that calls one runs on a lane, marker or not.
// (The call is never written out in this file, which is itself a unit spec.)
function testRunSpecsIsDatabase() {
  const callers = runner.discover().filter((file) => /\brunSpecs\(/.test(fs.readFileSync(backendPath(file), 'utf8')));
  assert.ok(callers.length > 0, 'specs call the helper');
  const unit = callers.filter((file) => !runner.DB_PATTERN.test(fs.readFileSync(backendPath(file), 'utf8')));
  assert.deepEqual(unit, [], `${unit.length} specs open the database and are taken for unit specs`);
  const own = fs.readFileSync(backendPath('src/common/__tests__/run-ci-tests.script.spec.ts'), 'utf8');
  assert.equal(runner.DB_PATTERN.test(own), false, 'this spec opens no database');
}

// Exclusive database specs: statements on state the whole server shares.
function testExclusivePatterns() {
  const exclusive = (source: string) => runner.exclusiveMatch(source) !== null;
  const tick = '`';
  for (const source of [
    `await client.query(${tick}DROP DATABASE IF EXISTS scratch${tick})`,
    `await q(${tick}create role reader login${tick})`,
    `await q(${tick}ALTER ROLE app NOSUPERUSER${tick})`,
    `await q(${tick}ALTER SYSTEM SET fsync = off${tick})`,
    `await q(${tick}SELECT pg_reload_conf()${tick})`,
    `await q(${tick}CHECKPOINT${tick})`,
    `await q(${tick}SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1${tick})`,
    `await q(${tick}SELECT pg_stat_reset()${tick})`,
    `await q(${tick}SELECT count(*) FROM pg_stat_activity WHERE state = 'active'${tick})`,
    `await q(${tick}SELECT count(*) FROM pg_locks WHERE locktype = 'advisory'${tick})`,
    `// @${'exclusive-db-spec'}: asserts on the load of the whole server`,
  ]) {
    assert.ok(exclusive(source), `exclusive: ${source}`);
  }
  for (const source of [
    `await q(${tick}SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1${tick})`,
    `await q(${tick}SELECT count(*) FROM pg_stat_activity\n WHERE datname = current_database() AND wait_event_type = 'Lock'${tick})`,
    `await q(${tick}SELECT count(*) FROM pg_locks WHERE locktype = 'advisory'\n AND database = (SELECT oid FROM pg_database WHERE datname = current_database())${tick})`,
    `await q(${tick}SELECT pg_try_advisory_xact_lock(hashtext($1))${tick})`,
    `await q(${tick}ALTER TABLE spend_amounts SET (autovacuum_vacuum_scale_factor = 0.02)${tick})`,
    `await q(${tick}ANALYZE spend_amounts${tick})`,
    '// the user creates a draft, then the checkpoint of the import is kept',
  ]) {
    assert.equal(exclusive(source), false, `parallel: ${source}`);
  }
}

// Comments are not read: a reserved word in a comment is no statement, the same word in a query is one.
// The marker is a comment and keeps its effect.
function testExclusiveIgnoresComments() {
  const exclusive = (source: string) => runner.exclusiveMatch(source) !== null;
  const tick = '`';
  const query = `await q(${tick}SELECT count(*) FROM pg_stat_activity a WHERE a.pid = b.pid${tick});`;
  for (const comment of [
    '// Its row in pg_stat_activity names no user.',
    '/**\n * Its row in pg_stat_activity names no user,\n * and the test may DROP DATABASE scratch.\n */',
  ]) {
    assert.equal(exclusive(`${comment}\n${query}`), false, `a word in a comment: ${comment}`);
  }
  assert.equal(exclusive(`// pg_stat_activity is read below.\n${query}`), false, 'a narrowed query after the comment');
  assert.equal(exclusive(`// Reads the sessions.\nawait q(${tick}SELECT count(*) FROM pg_stat_activity${tick});`), true, 'the same word in a query');
  assert.equal(exclusive(`// Scratch database.\nawait q(${tick}DROP DATABASE scratch${tick});`), true, 'a statement in a query');
  assert.equal(
    exclusive(`const url = 'postgres://app@localhost/x'; await q(${tick}DROP DATABASE scratch${tick});`),
    true,
    'a // in a string opens no comment',
  );
  assert.equal(exclusive(`// @${'exclusive-db-spec'}: asserts on the load of the whole server\n${query}`), true, 'the marker');
}

// A statement in a test helper (a `__tests__` file the spec imports) counts for the spec.
function testExclusiveReasonFollowsHelpers() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-ci-tests-'));
  try {
    const tests = path.join(dir, 'src', 'x', '__tests__');
    fs.mkdirSync(tests, { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'x', 'service.ts'), 'export const sql = `DROP DATABASE nope`;\n');
    fs.writeFileSync(path.join(tests, 'helper.ts'), 'export async function reset(q: any) { await q(`SELECT pg_stat_reset()`); }\n');
    fs.writeFileSync(path.join(tests, 'uses-helper.spec.ts'), "import { reset } from './helper';\n");
    fs.writeFileSync(path.join(tests, 'uses-service.spec.ts'), "import { sql } from '../service';\n");
    fs.writeFileSync(path.join(tests, 'commented.ts'), '/** Its row in pg_stat_activity names no user. */\nexport const n = 1;\n');
    fs.writeFileSync(path.join(tests, 'uses-commented.spec.ts'), "import { n } from './commented';\n");
    assert.match(runner.exclusiveReason(path.join(tests, 'uses-helper.spec.ts')) ?? '', /pg_stat_reset in .*helper\.ts$/);
    assert.equal(runner.exclusiveReason(path.join(tests, 'uses-service.spec.ts')), null, 'application code is not read: it takes the marker');
    assert.equal(runner.exclusiveReason(path.join(tests, 'uses-commented.spec.ts')), null, 'a helper comment is not a statement');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.match(runner.exclusiveReason('src/incidents/__tests__/incident-review-migration.spec.ts') ?? '', /DATABASE/);
  assert.equal(runner.exclusiveReason('src/admin/scheduled-tasks/__tests__/scheduled-tasks-lock.integration.spec.ts'), null);
  // The race harness narrows its read of pg_stat_activity to the blocking backends: the race specs run on the lanes.
  assert.equal(runner.exclusiveReason('src/spend/__tests__/spend-versions-race.integration.spec.ts'), null);
}

// A spec stopped by a signal says so (the runner sends none), with its last lines of output.
function testFailureReport() {
  assert.equal(runner.failure({ code: 1, signal: null }), 'exit 1');
  assert.equal(runner.failure({ code: null, signal: 'SIGKILL' }), 'killed by SIGKILL from outside the spec');
  assert.deepEqual(runner.lastLines('\x1b[32mok\x1b[39m one\n\nok two\nok three\n', 2), ['ok two', 'ok three']);
  assert.deepEqual(runner.lastLines(''), ['(no output)']);
}

// Creation routes sign a token from JWT_SECRET. CI sets none, so the runner
// gives each spec process a default. A shell or backend/.env value wins, and
// the runner process itself keeps whatever it started with.
function testSpecJwtSecret() {
  const file = 'src/common/__tests__/run-ci-tests.script.spec.ts';
  assert.ok(runner.DEFAULT_SPEC_JWT_SECRET.length >= 32, 'the default is 32 characters or more');
  withEnv({ JWT_SECRET: undefined }, () => {
    const env = runner.specEnv(file);
    assert.equal(process.env.JWT_SECRET, undefined, 'the default stays on the spec process');
    assert.equal(env.JWT_SECRET, runner.DEFAULT_SPEC_JWT_SECRET);
  });
  const fromEnv = 'shell-or-dotenv-jwt-secret-value';
  withEnv({ JWT_SECRET: fromEnv }, () => {
    assert.equal(runner.specEnv(file).JWT_SECRET, fromEnv, 'a shell or .env value wins');
  });
  withEnv({ JWT_SECRET: '   ' }, () => {
    assert.equal(runner.specEnv(file).JWT_SECRET, runner.DEFAULT_SPEC_JWT_SECRET, 'a blank value counts as unset');
  });
  withEnv({ JWT_SECRET: undefined, DEPLOYMENT_MODE: 'multi-tenant', DATABASE_URL: 'postgres://app:app@127.0.0.1:5432/appdb' }, () => {
    const env = runner.specEnv('src/ai/__tests__/glpi.service.spec.ts', {
      databaseUrl: 'postgres://app:app@127.0.0.1:5432/appdb_2',
    });
    assert.equal(env.DEPLOYMENT_MODE, 'single-tenant');
    assert.equal(env.DATABASE_URL, 'postgres://app:app@127.0.0.1:5432/appdb_2');
    assert.equal(env.JWT_SECRET, runner.DEFAULT_SPEC_JWT_SECRET);
  });
}

// `--shard i/n`: CI runs the specs in seven parts on seven runners. Every spec
// discovered today belongs to exactly one part, whatever the order of
// discovery; an empty part passes; anything but 1 <= i <= n is refused.
function runRunner(args: string[]) {
  return spawnSync(process.execPath, [backendPath('scripts', 'run-ci-tests.js'), ...args], {
    cwd: backendPath(),
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: 'postgres://nobody@127.0.0.1:1/no_database' },
  });
}

function testShards() {
  const specs = runner.discover();
  assert.ok(specs.length > 1000, `the real list of specs (${specs.length})`);
  for (const count of [2, 3, 7]) {
    const parts = Array.from({ length: count }, (_, i) => runner.selectShard(specs, { index: i + 1, count }));
    const joined = parts.flat();
    assert.equal(joined.length, specs.length, `n=${count}: no spec in two parts`);
    assert.deepEqual([...joined].sort(), [...specs].sort(), `n=${count}: every spec in a part`);
    for (const part of parts) assert.ok(part.length > 0, `n=${count}: no empty part on the real list`);
    const reversed = runner.selectShard([...specs].reverse(), { index: 2, count });
    assert.deepEqual([...reversed].sort(), [...parts[1]].sort(), `n=${count}: the order of discovery changes nothing`);
    // The slow specs, slowest first, each to the part with the least slow time: the slowest ones
    // open the parts in turn, and the parts' slow time differs by no more than the slowest spec.
    const dealt = runner.SLOW_SPECS.map(([file]) => runner.shardOf(file, count));
    assert.deepEqual(dealt.slice(0, count), Array.from({ length: count }, (_, i) => i + 1), `n=${count}: the slowest open the parts`);
    const sums = Array.from({ length: count }, (_, i) => runner.SLOW_SPECS.filter((_, j) => dealt[j] === i + 1).reduce((t, [, s]) => t + s, 0));
    assert.ok(Math.max(...sums) - Math.min(...sums) <= runner.SLOW_SPECS[0][1], `n=${count}: slow time per part ${sums.join(', ')}`);
  }
  // An example on three parts: 100, 60, 50, 40 and 30 s give 100 | 60 + 30 | 50 + 40.
  const own = runner.SLOW_SPECS.slice(0, 5).map(([file], i) => [file, [100, 60, 50, 40, 30][i]] as [string, number]);
  const saved = runner.SLOW_SPECS.splice(0, runner.SLOW_SPECS.length, ...own);
  try {
    assert.deepEqual(own.map(([file]) => runner.shardOf(file, 3)), [1, 2, 3, 3, 2]);
  } finally {
    runner.SLOW_SPECS.splice(0, runner.SLOW_SPECS.length, ...saved);
  }
  for (const [file, seconds] of runner.SLOW_SPECS) {
    assert.ok(specs.includes(file), `${file} is a discovered spec`);
    assert.ok(seconds >= 45, `${file}: 45 s or more`);
  }
  const listed = runner.SLOW_SPECS.map(([, seconds]) => seconds);
  assert.deepEqual(listed, [...listed].sort((a, b) => b - a), 'SLOW_SPECS lists the slowest first');
  assert.equal(runner.selectShard(specs, null), specs, 'without --shard every spec runs');
  const started = runner.slowestFirst(specs);
  assert.deepEqual(started.slice(0, listed.length).sort(), runner.SLOW_SPECS.map(([file]) => file).sort(), 'the slow specs start first');
  assert.equal(started[0], runner.SLOW_SPECS[0][0], 'the slowest one before the others');
  assert.deepEqual([...started].sort(), [...specs].sort(), 'the order drops no spec');

  assert.deepEqual(runner.parseShard('2/3'), { index: 2, count: 3 });
  assert.deepEqual(runner.parseShard('1/1'), { index: 1, count: 1 });
  for (const bad of ['0/3', '4/3', '1/0', '3', '-1/3', 'a/3', '1/3x', '', undefined]) {
    assert.throws(() => runner.parseShard(bad), /--shard takes i\/n/, `refused: ${bad}`);
  }
  for (const args of [['--shard', '4/3'], ['--shard']]) {
    const refused = runRunner(['--no-compile', ...args]);
    assert.equal(refused.status, 2, `${args.join(' ')} exits 2`);
    assert.match(refused.stdout, /--shard takes i\/n/);
  }

  const count = 100000;
  const used = new Set(specs.map((file) => runner.shardOf(file, count)));
  const empty = Array.from({ length: count }, (_, i) => i + 1).find((index) => !used.has(index));
  const run = runRunner(['--no-compile', '--shard', `${empty}/${count}`]);
  assert.equal(run.status, 0, `an empty part passes:\n${run.stdout}${run.stderr}`);
  assert.match(run.stdout, new RegExp(`Shard ${empty}/${count}: 0 of ${specs.length} discovered specs`));
  assert.match(run.stdout, new RegExp(`0/0 specs passed in \\d+s in shard ${empty}/${count}`));
}

testDatabaseName();
testSpecJwtSecret();
testFailureReport();
testRacesRefused();
testRaceSpecPattern();
testThrowawayOnly();
testShards();
testCompiledPath();
testLaneUrl();
testRunSpecsIsDatabase();
testExclusivePatterns();
testExclusiveIgnoresComments();
testExclusiveReasonFollowsHelpers();
console.log('run-ci-tests.script.spec: ok');
