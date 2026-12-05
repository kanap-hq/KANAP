import 'dotenv/config';
// @throwaway-db-spec
import { EntityManager } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { PortfolioCriteriaService } from '../portfolio-criteria.service';
import { PortfolioPhaseTemplatesService } from '../portfolio-phase-templates.service';
import { PortfolioSettingsService } from '../portfolio-settings.service';
import { DEFAULT_PHASE_TEMPLATES } from '../portfolio-phase-template.entity';
import { defaultCriteriaIn } from '../default-criteria.seed';
import {
  assert,
  assertSucceeded,
  createRaceTenant,
  dropRaceTenant,
  inRequest,
  progress,
  Race,
  runRaceSpecs,
  settle,
  sql,
  withRace,
} from '../../spend/__tests__/race-harness';

// The portfolio settings page sends its reads together (settings, criteria, phase templates) and
// each of them writes the workspace defaults when it finds none. Two of the same read at once, in a
// workspace without them, both see an empty table: the first one inserts, the second one must wait
// for it and give back the same values, never stop on the unique key (`portfolio_settings_tenant_id_key`,
// `portfolio_criteria_tenant_name_unique`, `idx_portfolio_phase_templates_tenant_name`).
// Forced with a gate: the first read pauses right after its first INSERT, its transaction open,
// until the second one waits on its lock.

const SPEC = 'portfolio-defaults-first-read-race.integration.spec';

const audit = new AuditService(undefined as any);
const settingsService = () => new PortfolioSettingsService(undefined as any);
const criteriaService = () => new PortfolioCriteriaService(undefined as any, undefined as any, undefined as any, undefined as any, audit);
const templatesService = () => new PortfolioPhaseTemplatesService(undefined as any, undefined as any, audit);

type Read = { name: string; table: string; run: (manager: EntityManager, tenantId: string) => Promise<unknown> };

const READS: Read[] = [
  { name: 'settings', table: 'portfolio_settings', run: (manager, tenantId) => settingsService().get(tenantId, { manager }) },
  { name: 'criteria', table: 'portfolio_criteria', run: (manager, tenantId) => criteriaService().list(tenantId, { manager }) },
  { name: 'phase templates', table: 'portfolio_phase_templates', run: (manager, tenantId) => templatesService().list(tenantId, { manager }) },
];

const CRITERIA = defaultCriteriaIn('en');
const EXPECTED = {
  settings: 1,
  criteria: CRITERIA.length,
  values: CRITERIA.reduce((sum, criterion) => sum + criterion.values.length, 0),
  templates: DEFAULT_PHASE_TEMPLATES.length,
  items: DEFAULT_PHASE_TEMPLATES.reduce((sum, template) => sum + template.items.length, 0),
};

/** The defaults of the tenant, counted in its own transaction (RLS on) and by its tenant_id. */
async function countDefaults(race: Race, tenantId: string) {
  const own = race.tenantId === tenantId ? race : new Race(tenantId);
  const row = await own.readOne(
    `SELECT
       (SELECT count(*)::int FROM portfolio_settings WHERE tenant_id = $1) AS settings,
       (SELECT count(*)::int FROM portfolio_criteria WHERE tenant_id = $1) AS criteria,
       (SELECT count(*)::int FROM portfolio_criterion_values WHERE tenant_id = $1) AS values,
       (SELECT count(*)::int FROM portfolio_phase_templates WHERE tenant_id = $1) AS templates,
       (SELECT count(*)::int FROM portfolio_phase_template_items WHERE tenant_id = $1) AS items,
       (SELECT count(*)::int FROM portfolio_criterion_values v JOIN portfolio_criteria c ON c.id = v.criterion_id
         WHERE v.tenant_id = $1 AND c.tenant_id <> v.tenant_id) AS crossed_values,
       (SELECT count(*)::int FROM portfolio_phase_template_items i JOIN portfolio_phase_templates t ON t.id = i.template_id
         WHERE i.tenant_id = $1 AND t.tenant_id <> i.tenant_id) AS crossed_items`,
    [tenantId],
  );
  return row;
}

function assertOneSet(counts: any, who: string) {
  assert.deepEqual(counts, { ...EXPECTED, crossed_values: 0, crossed_items: 0 }, `${who}: one set of defaults, nothing missing`);
}

/** Two of the same read at once: the first pauses after its first INSERT, the second runs meanwhile. */
async function raceSameRead(race: Race, read: Read) {
  const a = await race.open(`${read.name} first`);
  const b = await race.open(`${read.name} second`);
  const gate = race.gate(a, { label: `after its first INSERT into ${read.table}`, when: 'after', match: sql.insertInto(read.table) });
  const firstWork = race.start(a, (manager) => read.run(manager, race.tenantId));
  assert.equal(await progress(firstWork, { party: a, gate }), 'gated', `the first ${read.name} read inserts the defaults`);
  const secondWork = race.start(b, (manager) => read.run(manager, race.tenantId));
  assert.equal(await progress(secondWork, { party: b }), 'blocked', `the second ${read.name} read waits on the first one`);
  gate.release();
  const first = await settle(firstWork);
  const second = await settle(secondWork);
  assertSucceeded(first, `the first ${read.name} read`);
  assertSucceeded(second, `the second ${read.name} read`);
  if (first.ok && second.ok) {
    assert.deepEqual(shape(second.value), shape(first.value), `both ${read.name} reads give back the same values`);
  }
}

/** What a read gives back, without timestamps: ids, names and order. */
function shape(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((row: any) => ({
      id: row.id,
      name: row.name,
      children: (row.values ?? row.items ?? []).map((child: any) => ({ id: child.id, label: child.label ?? child.name })),
    }));
  }
  const row = value as any;
  return { id: row?.id, tenant_id: row?.tenant_id, mandatory_bypass_enabled: row?.mandatory_bypass_enabled };
}

/** The stored defaults are the shipped ones, in their order, with their values and phases. */
async function assertShippedDefaults(race: Race) {
  const settings = await race.read(`SELECT mandatory_bypass_enabled FROM portfolio_settings WHERE tenant_id = $1`, [race.tenantId]);
  assert.deepEqual(settings, [{ mandatory_bypass_enabled: false }], 'the settings start with the mandatory bypass off');
  const criteria = await race.read(
    `SELECT c.name, c.system_key, c.enabled, c.inverted, c.weight::float AS weight, c.display_order,
            (SELECT json_agg(json_build_object('label', v.label, 'mandatory', v.triggers_mandatory_bypass) ORDER BY v.position)
               FROM portfolio_criterion_values v WHERE v.criterion_id = c.id AND v.tenant_id = $1) AS values
       FROM portfolio_criteria c WHERE c.tenant_id = $1 ORDER BY c.display_order`,
    [race.tenantId],
  );
  assert.deepEqual(criteria, CRITERIA.map((def, i) => ({
    name: def.name,
    system_key: def.system_key ?? null,
    enabled: true,
    inverted: def.inverted,
    weight: def.weight,
    display_order: i,
    values: def.values.map((value) => ({ label: value.label, mandatory: value.triggers_mandatory_bypass === true })),
  })), 'the shipped criteria');
  const templates = await race.read(
    `SELECT t.name, t.is_system, t.sequence,
            (SELECT json_agg(json_build_object('name', i.name, 'milestone', i.has_milestone, 'milestone_name', i.milestone_name) ORDER BY i.sequence)
               FROM portfolio_phase_template_items i WHERE i.template_id = t.id AND i.tenant_id = $1) AS items
       FROM portfolio_phase_templates t WHERE t.tenant_id = $1 ORDER BY t.sequence`,
    [race.tenantId],
  );
  assert.deepEqual(templates, DEFAULT_PHASE_TEMPLATES.map((def, seq) => ({
    name: def.name.en,
    is_system: true,
    sequence: seq,
    items: def.items.map((item) => ({ name: item.name.en, milestone: item.has_milestone, milestone_name: item.milestone_name.en })),
  })), 'the shipped phase templates');
}

/** In a workspace without defaults, `first` is raced against itself, then every other read is raced. */
function testEmptyWorkspace(first: Read) {
  return () => withRace('pf-defaults-empty', async (race) => {
    for (const read of [first, ...READS.filter((other) => other !== first)]) await raceSameRead(race, read);
    assertOneSet(await countDefaults(race, race.tenantId), 'a workspace without defaults');
    await assertShippedDefaults(race);
  });
}

async function testSomeDefaultsPresent() {
  await withRace('pf-defaults-partial', async (race) => {
    // Settings and phase templates exist already (a read went through), the criteria do not.
    const before = await race.seedWith(async (runner) => {
      const settings = await settingsService().get(race.tenantId, { manager: runner.manager });
      const templates = (await templatesService().list(race.tenantId, { manager: runner.manager })) as Array<{ id: string }>;
      return { settings: settings.id, templates: templates.map((t) => t.id) };
    });
    const criteria = READS.find((read) => read.name === 'criteria')!;
    const others = await race.open('settings and templates');
    const othersWork = race.start(others, async (manager) => ({
      settings: (await settingsService().get(race.tenantId, { manager })).id,
      templates: ((await templatesService().list(race.tenantId, { manager })) as Array<{ id: string }>).map((t) => t.id),
    }));
    await raceSameRead(race, criteria);
    const othersOutcome = await settle(othersWork);
    assertSucceeded(othersOutcome, 'the settings and phase templates reads');
    if (othersOutcome.ok) assert.deepEqual(othersOutcome.value, before, 'the existing settings and phase templates are kept as they were');
    assertOneSet(await countDefaults(race, race.tenantId), 'a workspace with some of its defaults');
  });
}

async function testTwoWorkspaces() {
  const other = await createRaceTenant('pf-defaults-other');
  try {
    await withRace('pf-defaults-two', async (race) => {
      for (const read of READS) {
        const a = await race.open(`${read.name} in the first workspace`);
        const b = await race.open(`${read.name} in the second workspace`);
        const gate = race.gate(a, { label: `after its first INSERT into ${read.table}`, when: 'after', match: sql.insertInto(read.table) });
        const firstWork = race.start(a, (manager) => read.run(manager, race.tenantId));
        assert.equal(await progress(firstWork, { party: a, gate }), 'gated', `the first workspace inserts its ${read.name}`);
        const secondWork = race.track(inRequest(b, other, (manager) => read.run(manager, other)));
        assert.equal(await progress(secondWork, { party: b }), 'settled', `the second workspace does not wait for the first one (${read.name})`);
        gate.release();
        assertSucceeded(await settle(firstWork), `the ${read.name} read of the first workspace`);
        assertSucceeded(await settle(secondWork), `the ${read.name} read of the second workspace`);
      }
      assertOneSet(await countDefaults(race, race.tenantId), 'the first workspace');
      assertOneSet(await countDefaults(race, other), 'the second workspace');
      const seenFromFirst = await race.readOne(
        `SELECT
           (SELECT count(*)::int FROM portfolio_settings WHERE tenant_id <> $1)
         + (SELECT count(*)::int FROM portfolio_criteria WHERE tenant_id <> $1)
         + (SELECT count(*)::int FROM portfolio_phase_templates WHERE tenant_id <> $1) AS n`,
        [race.tenantId],
      );
      assert.equal(seenFromFirst?.n, 0, 'the first workspace sees no default of the second one');
    });
  } finally {
    await dropRaceTenant(other);
  }
}

void runRaceSpecs(SPEC, [
  ...READS.map((read): [string, () => Promise<void>] => [
    `a workspace without defaults: two ${read.name} reads at once, then the others, one set of defaults`,
    testEmptyWorkspace(read),
  ]),
  ['some defaults already there: the missing ones are written once, the others kept', testSomeDefaultsPresent],
  ['two workspaces at once: each gets its own defaults, none in the other', testTwoWorkspaces],
]);
