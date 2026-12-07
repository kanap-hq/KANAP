import { MigrationInterface, QueryRunner } from 'typeorm';
import { withUpdatedAtTriggersDisabled } from '../common/updated-at-trigger';

const LOG = '[Migration] TaskBudgetLineSingleType:';
const LIMITED_ROLE = 'kanap_data_limited';

/** The label a task of a CAPEX line carried until this migration. */
const FORMER = 'capex_item';

/**
 * Refuses the former label on `tasks` once every task is relabelled: the functions and policies of
 * step 1 read any label other than `spend_item` and `contract` as an object out of the data-access
 * scope, so a task written `capex_item` afterwards (old code still serving, a write queued behind
 * the migration's lock, direct SQL) would be open to every limited person.
 */
const NO_FORMER_LABEL = 'tasks_related_object_type_not_capex_item';

/*
 * A task of a budget line carries one label, `spend_item`, for a line of either nature (the nature
 * is the line's, `spend_items.nature`).
 *
 * 1. The nine functions whose body named `capex_item` are redefined, complete, without it:
 *    search_index_refresh_tasks (last defined by 1853960000000), data_access_task_visible and
 *    data_access_searchable_task_ids (1854500000000), data_access_reference (1854800000000, which
 *    also gains `task_nature`), data_access_can_read (1855400000000), data_access_task_modifiable,
 *    data_access_tasks_placement, data_access_expected_policies and data_access_sync_policies
 *    (1856250000000, rule `centre`). The data-access policies are then synchronised: the four
 *    policies of `tasks` are recreated with the same meaning (they never read the nature: a task of
 *    a line follows the line under its own policy). Afterwards no function and no policy names
 *    `capex_item`.
 * 2. `tasks.related_object_type` goes from `capex_item` to `spend_item`, tenant by tenant under row
 *    level security, with the modification date trigger of `tasks` disabled (the date stays) and no
 *    audit or history row. The search index trigger refreshes each relabelled task with the
 *    function of step 1; the tasks labelled `spend_item` on a CAPEX line, which the previous joins
 *    left unlinked, are refreshed as well. Logged per tenant and in total: the tasks relabelled, and
 *    the tasks whose label contradicted their line's nature before (hidden from the lists and the
 *    line's page until now, linked again from now on).
 * 3. A check on `tasks` refuses `capex_item` from then on (`NO_FORMER_LABEL`). Old code that still
 *    writes the former label while or after the migration runs gets a refusal (SQLSTATE 23514, an
 *    error 500 for its request) instead of a task out of the data-access scope.
 *
 * The TS builders below are a copy of those of the migrations named in step 1 (a migration never
 * imports another one, and exports nothing but its class). Only the lists of task labels change, by
 * `Labels`: `single` is the state of this migration, `both` the state before it, which down()
 * writes back (complete bodies too). The rule of 1856250000000 is kept whole with its `Rule`; this
 * migration builds the rule `centre` only. `CREATE OR REPLACE` keeps the owner and the grants of
 * each function; each definition states its security mode and search path as they were.
 *
 * Rerun-safe: a second run writes the same bodies, finds every policy in place, no task to relabel
 * and the check in place. down() drops the check, writes the previous bodies, synchronises, and
 * labels `capex_item` again the tasks of the CAPEX lines (a task whose label contradicted its line
 * before comes back with its line's label). Old code still serving while up() runs: see the
 * delivery notes of lot S4c in the PR.
 */

/** `single`: one label for the tasks of a line (this migration). `both`: the two labels, before it (down()). */
type Labels = 'single' | 'both';

/*
 * The settings of data_access_apply() (spec §6.3), each read once per statement through an
 * uncorrelated scalar subquery (an InitPlan); the forms are the measured ones of 1854500000000.
 */
const setting = (name: string) => `NULLIF(current_setting('app.da_${name}', true), '')`;
/** The guard of every policy, true in mode limited, never NULL (estimated at 99.5 %, see 1855400000000). */
const MODE_LIMITED = `(SELECT 1 WHERE current_setting('app.da_mode', true) = 'limited') IS NOT NULL`;
/** The limited role taken without data_access_apply() (mode not limited): the access functions refuse. */
const ROLE_TAKEN = `coalesce(current_setting('role', true), '') = '${LIMITED_ROLE}'`;
const USER = `(SELECT ${setting('user')}::uuid)`;
const READ_ALL = `coalesce((SELECT ${setting('read_all')}::boolean), false)`;
const EDIT_ALL = `coalesce((SELECT ${setting('edit_all')}::boolean), false)`;
const uuidList = (name: string) => `(SELECT ${setting(name)}::uuid[])::uuid[]`;
const READ_COMPANIES = uuidList('read_companies');
const EDIT_COMPANIES = uuidList('edit_companies');
const READ_NODES = uuidList('read_nodes');
const EDIT_NODES = uuidList('edit_nodes');

/** The tenant of the transaction, on a table read by a SECURITY DEFINER function (`p`: its alias with the dot). */
const IN_TENANT = (p: string) => `${p}tenant_id = app_current_tenant()`;

/** `centre`: the rule of 1856250000000, the one this migration builds. `placement`: the rule before it, kept with the copy. */
type Rule = 'centre' | 'placement';

/** lisible_ligne (spec §6.4) on the line `p` (a column prefix: `spend_items.` or `i.`). */
const readableLine = (p: string) => `(${READ_ALL}
      OR ${p}paying_company_id = ANY (${READ_COMPANIES})
      OR ${p}cost_center_id = ANY (${READ_NODES})
      OR ${p}owner_it_id = ${USER}
      OR ${p}owner_business_id = ${USER})`;

/**
 * placable_ligne (spec §6.4), unchanged. data_access_placable_line() is its single definition; the
 * policies test the cheap necessary conditions first and call it only for a centre in the edit nodes.
 */
const placableLine = (company: string, centre: string) => `(${EDIT_ALL}
      OR ${company} = ANY (${EDIT_COMPANIES})
      OR (${centre} = ANY (${EDIT_NODES}) AND data_access_placable_line(${company}, ${centre})))`;

/**
 * modifiable_ligne (spec §6.4). `centre`: an edit node covers the line by its company or by its
 * cost center, or the person is responsible; no table read, no function call per row. `placement`:
 * the text of 1855400000000, where the cost center counted only with the centre's own company.
 */
const modifiableLine = (p: string, rule: Rule) => (rule === 'centre'
  ? `(${EDIT_ALL}
      OR ${p}paying_company_id = ANY (${EDIT_COMPANIES})
      OR ${p}cost_center_id = ANY (${EDIT_NODES})
      OR ${p}owner_it_id = ${USER}
      OR ${p}owner_business_id = ${USER})`
  : `(${EDIT_ALL}
      OR ${p}paying_company_id = ANY (${EDIT_COMPANIES})
      OR ${p}owner_it_id = ${USER}
      OR ${p}owner_business_id = ${USER}
      OR (${p}cost_center_id = ANY (${EDIT_NODES})
          AND data_access_placable_line(${p}paying_company_id, ${p}cost_center_id)))`);

/**
 * How a table that follows a line reaches its line id. A child names it in a column; a grandchild
 * names its version (or its round input), and a SECURITY DEFINER helper returns the line of that
 * version without reading `spend_versions` under its policy (spec §6.4, "profondeur").
 */
type LineReach =
  | { kind: 'column'; column: string }
  | { kind: 'version'; column: string }
  | { kind: 'round_input'; column: string };

function lineRef(table: string, reach: LineReach): string {
  const col = `${table}.${reach.column}`;
  if (reach.kind === 'column') return col;
  if (reach.kind === 'version') return `data_access_line_of_version(${col})`;
  return `data_access_line_of_round_input(${col})`;
}

/** Parent line readable: the subquery reads spend_items under its own SELECT policy. */
const parentLineReadable = (ref: string) => `(${READ_ALL}
      OR EXISTS (SELECT 1 FROM public.spend_items i WHERE i.id = ${ref}))`;

/** Parent line modifiable: readable by its SELECT policy, and modifiable_ligne. */
const parentLineModifiable = (ref: string, rule: Rule) => `(${EDIT_ALL}
      OR EXISTS (SELECT 1 FROM public.spend_items i WHERE i.id = ${ref} AND ${modifiableLine('i.', rule)}))`;

type Command = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';
type PolicyRow = { table: string; command: Command; using: string | null; check: string | null };

/** Every policy starts with the refusal of the role taken without context (spec §6.4). */
const guarded = (expr: string) => `${MODE_LIMITED} AND ${expr}`;

/** The tables that follow a line (data-access-tables.inventory.ts, class follows_line). */
const FOLLOWS_LINE: Array<{ table: string; reach: LineReach }> = [
  { table: 'spend_versions', reach: { kind: 'column', column: 'spend_item_id' } },
  { table: 'spend_item_analytics_values', reach: { kind: 'column', column: 'item_id' } },
  { table: 'spend_item_contacts', reach: { kind: 'column', column: 'spend_item_id' } },
  { table: 'spend_links', reach: { kind: 'column', column: 'spend_item_id' } },
  { table: 'spend_attachments', reach: { kind: 'column', column: 'spend_item_id' } },
  { table: 'spend_tasks', reach: { kind: 'column', column: 'item_id' } },
  { table: 'spend_amounts', reach: { kind: 'version', column: 'version_id' } },
  { table: 'spend_allocations', reach: { kind: 'version', column: 'version_id' } },
  { table: 'spend_round_inputs', reach: { kind: 'version', column: 'version_id' } },
  { table: 'spend_version_totals', reach: { kind: 'version', column: 'version_id' } },
  { table: 'spend_round_input_lines', reach: { kind: 'round_input', column: 'round_input_id' } },
];

function linePolicies(rule: Rule): PolicyRow[] {
  const t = 'spend_items';
  return [
    { table: t, command: 'SELECT', using: guarded(readableLine(`${t}.`)), check: null },
    {
      table: t,
      command: 'INSERT',
      using: null,
      check: guarded(placableLine(`${t}.paying_company_id`, `${t}.cost_center_id`)),
    },
    {
      table: t,
      command: 'UPDATE',
      using: guarded(modifiableLine(`${t}.`, rule)),
      check: guarded(modifiableLine(`${t}.`, rule)),
    },
    // Deleting a line is reserved to unscoped persons (spec §2.7, §4.1).
    { table: t, command: 'DELETE', using: 'false', check: null },
  ];
}

function followsLinePolicies(rule: Rule): PolicyRow[] {
  const rows: PolicyRow[] = [];
  for (const { table, reach } of FOLLOWS_LINE) {
    const ref = lineRef(table, reach);
    const readable = guarded(parentLineReadable(ref));
    const modifiable = guarded(parentLineModifiable(ref, rule));
    rows.push(
      { table, command: 'SELECT', using: readable, check: null },
      { table, command: 'INSERT', using: null, check: modifiable },
      { table, command: 'UPDATE', using: modifiable, check: modifiable },
      { table, command: 'DELETE', using: modifiable, check: null },
    );
  }
  return rows;
}

/** Links from other objects to a line (class link_to_line): the line readable for every command. */
const LINKS_TO_LINE: Array<{ table: string; column: string }> = [
  { table: 'application_spend_items', column: 'spend_item_id' },
  { table: 'asset_spend_items', column: 'spend_item_id' },
  { table: 'technology_spend_items', column: 'spend_item_id' },
  { table: 'portfolio_project_opex', column: 'opex_id' },
  { table: 'portfolio_request_opex', column: 'opex_id' },
];

/** The same predicate for the four commands. */
function samePredicatePolicies(table: string, predicate: string): PolicyRow[] {
  return [
    { table, command: 'SELECT', using: predicate, check: null },
    { table, command: 'INSERT', using: null, check: predicate },
    { table, command: 'UPDATE', using: predicate, check: predicate },
    { table, command: 'DELETE', using: predicate, check: null },
  ];
}

function linkToLinePolicies(): PolicyRow[] {
  return LINKS_TO_LINE.flatMap(({ table, column }) =>
    samePredicatePolicies(table, guarded(parentLineReadable(`${table}.${column}`))));
}

/*
 * Tasks (spec §4.4, §6.4). `filtered`: inline in the policies of `tasks`, spend_items read under its
 * own SELECT policy. `definer`: in the SECURITY DEFINER depth functions, which read without
 * policies and so apply lisible_ligne themselves.
 */
type Reach = 'filtered' | 'definer';
/** `id`: the per-id depth function; `set`: membership of the set of visible contracts. */
type ContractForm = 'id' | 'set';

/** The labels of a task whose object is a line; with `contract`, the labels of a scoped task. */
const LINE_TASK_TYPES: Record<Labels, string> = { single: `('spend_item')`, both: `('spend_item', 'capex_item')` };
const SCOPED_TASK_TYPES: Record<Labels, string> = { single: `('spend_item', 'contract')`, both: `('spend_item', 'capex_item', 'contract')` };
/** The person as text, for the jsonb arrays of user ids (`owner_ids ? ...`). */
const USER_TEXT = `(SELECT ${setting('user')})`;

/** lisible_contrat_direct (spec §6.4) on the contract `p`. */
const readableContractDirect = (p: string) => `(${READ_ALL}
      OR ${p}company_id = ANY (${READ_COMPANIES})
      OR ${p}cost_center_id = ANY (${READ_NODES})
      OR ${p}owner_user_id = ${USER})`;

/**
 * modifiable_contrat (spec §6.4). `centre`: an edit node covers the contract by its company or by
 * its place in the tree, or the person owns it; no table read, no function call per row.
 * `placement`: the text of 1855400000000, where the place counted only with a company of the edit
 * nodes (data_access_placable_contract).
 */
const modifiableContract = (p: string, rule: Rule) => (rule === 'centre'
  ? `(${EDIT_ALL}
      OR ${p}company_id = ANY (${EDIT_COMPANIES})
      OR ${p}cost_center_id = ANY (${EDIT_NODES})
      OR ${p}owner_user_id = ${USER})`
  : `(${EDIT_ALL}
      OR ${p}company_id = ANY (${EDIT_COMPANIES})
      OR ${p}owner_user_id = ${USER}
      OR (${p}cost_center_id = ANY (${EDIT_NODES})
          AND data_access_placable_contract(${p}company_id, ${p}cost_center_id)))`);

/** placable_contrat (spec §6.4, §2.3), unchanged: an owner may modify a contract but never move it. */
const placableContract = (company: string, place: string) => `(${EDIT_ALL}
      OR ${company} = ANY (${EDIT_COMPANIES})
      OR (${place} = ANY (${EDIT_NODES}) AND data_access_placable_contract(${company}, ${place})))`;

/**
 * lisible_contrat (spec §6.4) on the contract `p`: direct, or through a readable line that names it.
 * In the filtered form the line is filtered by the SELECT policy of `spend_items`; in the definer
 * form the predicate applies lisible_ligne itself.
 */
const readableContract = (p: string, reach: Reach) => `(${readableContractDirect(p)}
      OR EXISTS (SELECT 1 FROM public.contract_spend_items l JOIN public.spend_items i ON i.id = l.spend_item_id
                 WHERE l.contract_id = ${p}id${reach === 'definer' ? ` AND ${IN_TENANT('l.')} AND ${IN_TENANT('i.')} AND ${readableLine('i.')}` : ''})
      OR EXISTS (SELECT 1 FROM public.spend_items i
                 WHERE i.contract_id = ${p}id${reach === 'definer' ? ` AND ${IN_TENANT('i.')} AND ${readableLine('i.')}` : ''}))`;

/** A line, named by `ref`, readable. */
const lineReadableById = (ref: string, reach: Reach) => reach === 'filtered'
  ? `EXISTS (SELECT 1 FROM public.spend_items i WHERE i.id = ${ref})`
  : `EXISTS (SELECT 1 FROM public.spend_items i WHERE i.id = ${ref} AND ${IN_TENANT('i.')} AND ${readableLine('i.')})`;

/** A line, named by `ref`, modifiable (and so readable). */
const lineModifiableById = (ref: string, reach: Reach, rule: Rule) => reach === 'filtered'
  ? `EXISTS (SELECT 1 FROM public.spend_items i WHERE i.id = ${ref} AND ${modifiableLine('i.', rule)})`
  : `EXISTS (SELECT 1 FROM public.spend_items i WHERE i.id = ${ref} AND ${IN_TENANT('i.')} AND ${readableLine('i.')} AND ${modifiableLine('i.', rule)})`;

/** A contract, named by `ref`, modifiable: through the depth function, which follows the rule by itself. */
const contractModifiableById = (ref: string) => `data_access_contract_modifiable(${ref})`;

/** Participant of the task `p` (spec §4.4): assignee, owner or observer. The creator is not one. */
const taskParticipant = (p: string) => `(${p}assignee_user_id = ${USER}
      OR ${p}owner_ids ? ${USER_TEXT}
      OR ${p}viewer_ids ? ${USER_TEXT})`;

/** Responsible for the task `p` (spec §4.4): assignee or owner. */
const taskResponsible = (p: string) => `(${p}assignee_user_id = ${USER}
      OR ${p}owner_ids ? ${USER_TEXT})`;

/** A task whose object is neither a line nor a contract: not scoped. */
const taskNotScoped = (p: string, labels: Labels) =>
  `(${p}related_object_type IS NULL OR ${p}related_object_type NOT IN ${SCOPED_TASK_TYPES[labels]})`;

/** A contract, named by `ref`, visible: through a depth function, never by reading `contracts`. */
const contractVisible = (ref: string, form: ContractForm) => form === 'set'
  ? `${ref} IN (SELECT data_access_visible_contract_ids())`
  : `data_access_contract_visible(${ref})`;

/** Task visible: object readable, or participant. Without `participants`, the object alone. */
const taskReadable = (p: string, labels: Labels, reach: Reach, form: ContractForm = 'id', participants = true) => `(${READ_ALL}
      OR ${taskNotScoped(p, labels)}${participants ? `
      OR ${taskParticipant(p)}` : ''}
      OR (${p}related_object_type IN ${LINE_TASK_TYPES[labels]} AND ${lineReadableById(`${p}related_object_id`, reach)})
      OR (${p}related_object_type = 'contract' AND ${contractVisible(`${p}related_object_id`, form)}))`;

/** The task's object modifiable (creation and deletion of a task). */
const taskObjectModifiable = (p: string, labels: Labels, reach: Reach, rule: Rule) => `(${EDIT_ALL}
      OR ${taskNotScoped(p, labels)}
      OR (${p}related_object_type IN ${LINE_TASK_TYPES[labels]} AND ${lineModifiableById(`${p}related_object_id`, reach, rule)})
      OR (${p}related_object_type = 'contract' AND ${contractModifiableById(`${p}related_object_id`)}))`;

/** Task modifiable: object modifiable, or responsible (assignee or owner). */
const taskModifiable = (p: string, labels: Labels, reach: Reach, rule: Rule) =>
  `(${taskObjectModifiable(p, labels, reach, rule)} OR ${taskResponsible(p)})`;

function taskPolicies(labels: Labels, rule: Rule): PolicyRow[] {
  const t = 'tasks';
  const p = `${t}.`;
  return [
    { table: t, command: 'SELECT', using: guarded(taskReadable(p, labels, 'filtered')), check: null },
    { table: t, command: 'INSERT', using: null, check: guarded(taskObjectModifiable(p, labels, 'filtered', rule)) },
    // WITH CHECK: the old row passed USING, and a new object that is a line or a contract is
    // checked by the placement trigger of the tasks (spec §4.4).
    { table: t, command: 'UPDATE', using: guarded(taskModifiable(p, labels, 'filtered', rule)), check: guarded('true') },
    // Today's deletion rule stays in the service (route permission); the database adds the object.
    { table: t, command: 'DELETE', using: guarded(taskObjectModifiable(p, labels, 'filtered', rule)), check: null },
  ];
}

/** Elements of a task (class task_element): through the depth functions, which follow the rule by themselves. */
const TASK_ELEMENTS = ['task_attachments', 'task_time_entries', 'task_applications', 'task_assets'];

/** Links from other objects to a task (class link_to_task). */
const LINKS_TO_TASK = ['document_tasks'];

function taskElementPolicies(): PolicyRow[] {
  const rows: PolicyRow[] = [];
  for (const table of TASK_ELEMENTS) {
    const visible = guarded(`(${READ_ALL} OR data_access_task_visible(${table}.task_id))`);
    const modifiable = guarded(`(${EDIT_ALL} OR data_access_task_modifiable(${table}.task_id))`);
    rows.push(
      { table, command: 'SELECT', using: visible, check: null },
      { table, command: 'INSERT', using: null, check: modifiable },
      { table, command: 'UPDATE', using: modifiable, check: modifiable },
      { table, command: 'DELETE', using: modifiable, check: null },
    );
  }
  for (const table of LINKS_TO_TASK) {
    rows.push(...samePredicatePolicies(table, guarded(`(${READ_ALL} OR data_access_task_visible(${table}.task_id))`)));
  }
  return rows;
}

/** The search index (spec §6.4): unchanged, it reads only. */
const SEARCH_LINE_TYPES = `('spend_items', 'capex_items')`;
const SEARCH_SCOPED_TYPES = `('spend_items', 'capex_items', 'contracts', 'tasks')`;

function searchIndexPolicies(): PolicyRow[] {
  const s = 'search_index.';
  const predicate = guarded(`(${READ_ALL}
      OR ${s}entity_type NOT IN ${SEARCH_SCOPED_TYPES}
      OR (${s}entity_type IN ${SEARCH_LINE_TYPES} AND ${lineReadableById(`${s}entity_id`, 'filtered')})
      OR (${s}entity_type = 'contracts' AND ${contractVisible(`${s}entity_id`, 'set')})
      OR (${s}entity_type = 'tasks' AND ${s}entity_id IN (SELECT data_access_searchable_task_ids())))`);
  return samePredicatePolicies('search_index', predicate);
}

/** Contracts (spec §4.3, §5.4, §6.4). */
function contractPolicies(rule: Rule): PolicyRow[] {
  const t = 'contracts';
  return [
    { table: t, command: 'SELECT', using: guarded(readableContract(`${t}.`, 'filtered')), check: null },
    {
      table: t,
      command: 'INSERT',
      using: null,
      check: guarded(placableContract(`${t}.company_id`, `${t}.cost_center_id`)),
    },
    {
      table: t,
      command: 'UPDATE',
      using: guarded(modifiableContract(`${t}.`, rule)),
      check: guarded(modifiableContract(`${t}.`, rule)),
    },
    // Deleting a contract is reserved to unscoped persons (spec §2.7, §4.3).
    { table: t, command: 'DELETE', using: guarded('false'), check: null },
  ];
}

/** Contacts, compliance items and legacy tasks: the parent contract readable to read, modifiable to write. */
const FOLLOWS_CONTRACT = ['contract_contacts', 'contract_compliance_items', 'contract_tasks'];

function followsContractPolicies(rule: Rule): PolicyRow[] {
  const rows: PolicyRow[] = [];
  for (const table of FOLLOWS_CONTRACT) {
    const ref = `${table}.contract_id`;
    const readable = guarded(`(${READ_ALL}
      OR EXISTS (SELECT 1 FROM public.contracts c WHERE c.id = ${ref}))`);
    const modifiable = guarded(`(${EDIT_ALL}
      OR EXISTS (SELECT 1 FROM public.contracts c WHERE c.id = ${ref} AND ${modifiableContract('c.', rule)}))`);
    rows.push(
      { table, command: 'SELECT', using: readable, check: null },
      { table, command: 'INSERT', using: null, check: modifiable },
      { table, command: 'UPDATE', using: modifiable, check: modifiable },
      { table, command: 'DELETE', using: modifiable, check: null },
    );
  }
  return rows;
}

/** Attachments and document links: read when the contract is directly readable, written when it is modifiable. */
const CONTRACT_DOCUMENTS = ['contract_attachments', 'contract_links'];

function contractDocumentPolicies(rule: Rule): PolicyRow[] {
  const rows: PolicyRow[] = [];
  for (const table of CONTRACT_DOCUMENTS) {
    const ref = `${table}.contract_id`;
    const readable = guarded(`(${READ_ALL}
      OR EXISTS (SELECT 1 FROM public.contracts c WHERE c.id = ${ref} AND ${readableContractDirect('c.')}))`);
    const modifiable = guarded(`(${EDIT_ALL}
      OR EXISTS (SELECT 1 FROM public.contracts c WHERE c.id = ${ref} AND ${modifiableContract('c.', rule)}))`);
    rows.push(
      { table, command: 'SELECT', using: readable, check: null },
      { table, command: 'INSERT', using: null, check: modifiable },
      { table, command: 'UPDATE', using: modifiable, check: modifiable },
      { table, command: 'DELETE', using: modifiable, check: null },
    );
  }
  return rows;
}

/** Links from other objects to a contract (spec §5.4, §6.4): the contract readable for every command. */
const LINKS_TO_CONTRACT = ['application_contracts', 'asset_contracts', 'technology_contracts'];

function linkToContractPolicies(): PolicyRow[] {
  return LINKS_TO_CONTRACT.flatMap((table) => samePredicatePolicies(table, guarded(`(${READ_ALL}
      OR EXISTS (SELECT 1 FROM public.contracts c WHERE c.id = ${table}.contract_id))`)));
}

/** The whole expected set, in the order of 1855400000000. Not exported: TypeORM instantiates every export. */
function dataAccessPolicyRows(labels: Labels, rule: Rule): PolicyRow[] {
  return [
    ...linePolicies(rule),
    ...followsLinePolicies(rule),
    ...linkToLinePolicies(),
    ...taskPolicies(labels, rule),
    ...taskElementPolicies(),
    ...searchIndexPolicies(),
    ...contractPolicies(rule),
    ...followsContractPolicies(rule),
    ...contractDocumentPolicies(rule),
    ...linkToContractPolicies(),
  ];
}

function dataAccessPolicyName(row: Pick<PolicyRow, 'table' | 'command'>): string {
  return `${row.table}_data_access_${row.command.toLowerCase()}`;
}

/** A dollar-quoted SQL literal whose tag cannot occur in the text. */
function literal(text: string | null): string {
  if (text === null) return 'NULL::text';
  if (text.includes('$p$')) throw new Error('policy text contains the quote tag $p$');
  return `$p$${text}$p$`;
}

/** The helpers the sync grants EXECUTE on to the limited role, as in 1855400000000. */
const LINE_HELPER_SIGNATURES = ['data_access_line_of_version(uuid)', 'data_access_line_of_round_input(uuid)'];
const CONTRACT_HELPER_SIGNATURES = ['data_access_line_visible(uuid)'];
const ACCESS_DEFINER_SIGNATURES = [
  'data_access_contract_visible(uuid)',
  'data_access_contract_modifiable(uuid)',
  'data_access_task_visible(uuid)',
  'data_access_task_modifiable(uuid)',
  'data_access_visible_contract_ids()',
  'data_access_searchable_task_ids()',
  'data_access_hidden_count(text, uuid)',
  'data_access_reference(text, uuid)',
];

/** The security mode and search path of the depth functions (1854500000000). */
const DEFINER = `STABLE
    SECURITY DEFINER
    SET search_path = public, pg_temp`;

/* ---- data_access_can_read (1855400000000), with the person's values ---- */

/**
 * `data_access_can_read(p_user, p_type, p_id)` tests another person's access without changing role.
 * Its predicates take that person's values instead of the settings (`Who`).
 */
type Who = { readAll: string; readCompanies: string; readNodes: string; user: string; userText: string };

/** The caller, from the settings of the transaction (as the policies read them). */
const CALLER: Who = {
  readAll: READ_ALL,
  readCompanies: READ_COMPANIES,
  readNodes: READ_NODES,
  user: USER,
  userText: USER_TEXT,
};

/** The person asked about, from the variables the function computes. */
const PERSON: Who = {
  readAll: 'v_read_all',
  readCompanies: 'v_read_companies',
  readNodes: 'v_read_nodes',
  user: 'p_user',
  userText: 'p_user::text',
};

/** lisible_ligne (spec §6.4) on the line `p`, with the values of `w`. */
const readableLineFor = (p: string, w: Who) => `(${w.readAll}
        OR ${p}paying_company_id = ANY (${w.readCompanies})
        OR ${p}cost_center_id = ANY (${w.readNodes})
        OR ${p}owner_it_id = ${w.user}
        OR ${p}owner_business_id = ${w.user})`;

/** lisible_contrat (spec §6.4) on the contract `p`, with the values of `w` (SECURITY DEFINER: tenant filtered). */
const readableContractFor = (p: string, w: Who) => `(${w.readAll}
        OR ${p}company_id = ANY (${w.readCompanies})
        OR ${p}cost_center_id = ANY (${w.readNodes})
        OR ${p}owner_user_id = ${w.user}
        OR EXISTS (SELECT 1 FROM public.contract_spend_items l JOIN public.spend_items i ON i.id = l.spend_item_id
                   WHERE l.contract_id = ${p}id AND ${IN_TENANT('l.')} AND ${IN_TENANT('i.')} AND ${readableLineFor('i.', w)})
        OR EXISTS (SELECT 1 FROM public.spend_items i
                   WHERE i.contract_id = ${p}id AND ${IN_TENANT('i.')} AND ${readableLineFor('i.', w)}))`;

/** Participant of the task `p` (spec §2.5, §4.4), with the values of `w`. */
const taskParticipantFor = (p: string, w: Who) => `(${p}assignee_user_id = ${w.user}
        OR ${p}owner_ids ? ${w.userText}
        OR ${p}viewer_ids ? ${w.userText})`;

/** Task visible (spec §4.4), with the values of `w`. */
const readableTaskFor = (p: string, w: Who, labels: Labels) => `(${w.readAll}
        OR ${p}related_object_type IS NULL OR ${p}related_object_type NOT IN ${SCOPED_TASK_TYPES[labels]}
        OR ${taskParticipantFor(p, w)}
        OR (${p}related_object_type IN ${LINE_TASK_TYPES[labels]} AND EXISTS (
              SELECT 1 FROM public.spend_items i
              WHERE i.id = ${p}related_object_id AND ${IN_TENANT('i.')} AND ${readableLineFor('i.', w)}))
        OR (${p}related_object_type = 'contract' AND EXISTS (
              SELECT 1 FROM public.contracts c
              WHERE c.id = ${p}related_object_id AND ${IN_TENANT('c.')} AND ${readableContractFor('c.', w)})))`;

/**
 * Step 5 of data_access_apply (1854400000000): the person's nodes, the tree unfolded, kept to the
 * read lists (every edit node is also a read node). A company node brings the company and the
 * centres whose company it is; a group brings itself, its subgroups and their centres; a centre
 * brings itself; disabled nodes count.
 */
const UNFOLD_NODES = `
      WITH RECURSIVE seeds AS (
        SELECT n.node_type, n.company_id, n.cost_center_id, n.access
        FROM public.user_data_access_nodes n
        WHERE n.tenant_id = v_tenant AND n.user_id = p_user
      ),
      subtree (id, company_id, access) AS (
        SELECT c.id, c.company_id, s.access
        FROM seeds s
        JOIN public.cost_centers c ON c.tenant_id = v_tenant AND c.id = s.cost_center_id
        WHERE s.node_type = 'cost_center'
        UNION
        SELECT ch.id, ch.company_id, t.access
        FROM subtree t
        JOIN public.cost_centers ch ON ch.tenant_id = v_tenant AND ch.parent_id = t.id
      ),
      tree (id, company_id, access) AS (
        SELECT id, company_id, access FROM subtree
        UNION
        SELECT c.id, c.company_id, s.access
        FROM seeds s
        JOIN public.cost_centers c ON c.tenant_id = v_tenant AND c.company_id = s.company_id
        WHERE s.node_type = 'company'
      )
      SELECT
        EXISTS (SELECT 1 FROM seeds WHERE node_type = 'all'),
        coalesce((SELECT array_agg(DISTINCT company_id ORDER BY company_id) FROM seeds
                  WHERE node_type = 'company'), '{}'::uuid[]),
        coalesce((SELECT array_agg(DISTINCT id ORDER BY id) FROM tree), '{}'::uuid[])
      INTO v_read_all, v_read_companies, v_read_nodes`;

/** The scoped-contracts form of 1855400000000 (its lot 5 rule). */
const canReadSql = (labels: Labels) => `
    CREATE OR REPLACE FUNCTION data_access_can_read(p_user uuid, p_type text, p_id uuid)
    RETURNS boolean
    LANGUAGE plpgsql
    STABLE
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $fn$
    DECLARE
      v_tenant uuid := app_current_tenant();
      v_mode text;
      v_read_all boolean;
      v_read_companies uuid[];
      v_read_nodes uuid[];
    BEGIN
      IF p_type IS NULL OR p_type NOT IN ('spend_item', 'task', 'contract') THEN
        RAISE EXCEPTION 'data_access_can_read: unknown type %', p_type USING ERRCODE = '22023';
      END IF;
      IF NOT (${MODE_LIMITED}) AND ${ROLE_TAKEN} THEN
        RETURN NULL;
      END IF;

      -- The starting object: in the tenant, and visible to a limited caller.
      IF p_type = 'spend_item' THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.spend_items i
          WHERE i.id = p_id AND ${IN_TENANT('i.')}
            AND (NOT (${MODE_LIMITED}) OR ${readableLineFor('i.', CALLER)})
        ) THEN
          RETURN NULL;
        END IF;
      ELSIF p_type = 'task' THEN
        IF NOT EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = p_id AND ${IN_TENANT('t.')})
           OR ((${MODE_LIMITED}) AND NOT data_access_task_visible(p_id)) THEN
          RETURN NULL;
        END IF;
      ELSE
        IF NOT EXISTS (SELECT 1 FROM public.contracts c WHERE c.id = p_id AND ${IN_TENANT('c.')})
           OR ((${MODE_LIMITED}) AND NOT data_access_contract_visible(p_id)) THEN
          RETURN NULL;
        END IF;
      END IF;

      -- The person: unknown, refused; all data or Administrator, everything (data_access_apply, steps 1-3).
      SELECT u.data_access_mode INTO v_mode
      FROM public.users u
      WHERE u.id = p_user AND u.tenant_id = v_tenant;
      IF NOT FOUND THEN
        RETURN false;
      END IF;
      IF v_mode = 'all' OR EXISTS (
        SELECT 1
        FROM (
          SELECT u.role_id FROM public.users u WHERE u.id = p_user AND u.tenant_id = v_tenant
          UNION
          SELECT ur.role_id FROM public.user_roles ur WHERE ur.user_id = p_user AND ur.tenant_id = v_tenant
        ) assigned
        JOIN public.roles r ON r.id = assigned.role_id AND r.tenant_id = v_tenant
        WHERE lower(trim(r.role_name)) = 'administrator'
      ) THEN
        RETURN true;
      END IF;

      -- Limited: the nodes unfolded (data_access_apply, step 5).
${UNFOLD_NODES};

      IF p_type = 'spend_item' THEN
        RETURN EXISTS (
          SELECT 1 FROM public.spend_items i
          WHERE i.id = p_id AND ${IN_TENANT('i.')} AND ${readableLineFor('i.', PERSON)});
      ELSIF p_type = 'task' THEN
        RETURN EXISTS (
          SELECT 1 FROM public.tasks t
          WHERE t.id = p_id AND ${IN_TENANT('t.')} AND ${readableTaskFor('t.', PERSON, labels)});
      END IF;
      RETURN EXISTS (
          SELECT 1 FROM public.contracts c
          WHERE c.id = p_id AND ${IN_TENANT('c.')} AND ${readableContractFor('c.', PERSON)});
    END
    $fn$
  `;

/* ---- data_access_reference (1854800000000) ---- */

/**
 * The business reference of the line a visible task names (`task`), or of a line's lineage. `single`
 * adds `task_nature`: the nature of the line a visible task names, read like its reference without
 * reading the line, so the tasks list shows OPEX or CAPEX for a line the person cannot read, as the
 * label did before.
 */
const referenceSql = (labels: Labels) => `
    CREATE OR REPLACE FUNCTION data_access_reference(p_type text, p_id uuid)
    RETURNS text
    LANGUAGE plpgsql
    ${DEFINER}
    AS $fn$
    DECLARE
      v_type text;
      v_object uuid;
      v_reference text;
    BEGIN
      IF p_type IS NULL OR p_type NOT IN (${labels === 'single' ? `'task', 'task_nature'` : `'task'`}, 'line_predecessor', 'line_successor') THEN
        RAISE EXCEPTION 'data_access_reference: unknown type %', p_type USING ERRCODE = '22023';
      END IF;
      IF NOT (${MODE_LIMITED}) AND ${ROLE_TAKEN} THEN
        RETURN NULL;
      END IF;
      IF ${labels === 'single' ? `p_type IN ('task', 'task_nature')` : `p_type = 'task'`} THEN
        SELECT t.related_object_type, t.related_object_id INTO v_type, v_object
        FROM public.tasks t WHERE t.id = p_id AND ${IN_TENANT('t.')};
        IF NOT FOUND THEN
          RETURN NULL;
        END IF;
        IF (${MODE_LIMITED}) AND NOT data_access_task_visible(p_id) THEN
          RETURN NULL;
        END IF;
        IF ${labels === 'single' ? `v_type = 'spend_item'` : `v_type IN ${LINE_TASK_TYPES.both}`} THEN
          SELECT ${labels === 'single' ? `CASE WHEN p_type = 'task_nature' THEN i.nature ELSE 'BL-' || i.item_number END` : `'BL-' || i.item_number`} INTO v_reference
          FROM public.spend_items i WHERE i.id = v_object AND ${IN_TENANT('i.')};
          RETURN v_reference;
        END IF;
        RETURN NULL;
      END IF;
      -- A line's lineage: the line must be readable.
      IF NOT EXISTS (
        SELECT 1 FROM public.spend_items i
        WHERE i.id = p_id AND ${IN_TENANT('i.')}
          AND (NOT (${MODE_LIMITED}) OR ${readableLine('i.')})
      ) THEN
        RETURN NULL;
      END IF;
      IF p_type = 'line_predecessor' THEN
        SELECT 'BL-' || p.item_number INTO v_reference
        FROM public.spend_items i
        JOIN public.spend_items p ON p.tenant_id = i.tenant_id AND p.id = i.predecessor_id
        WHERE i.id = p_id AND ${IN_TENANT('i.')};
        RETURN v_reference;
      END IF;
      SELECT 'BL-' || s.item_number INTO v_reference
      FROM public.spend_items s
      WHERE s.predecessor_id = p_id AND ${IN_TENANT('s.')};
      RETURN v_reference;
    END
    $fn$
  `;

/* ---- search_index_refresh_tasks (1853960000000) ---- */

const REL_CT_JOIN = `LEFT JOIN contracts rel_ct ON rel_ct.id = t.related_object_id AND t.related_object_type = 'contract' AND rel_ct.tenant_id = t.tenant_id`;

/**
 * The task entry of the search index; the label of a task's line is its title. `single`: one join,
 * the line of either nature. `both`: the join of each label, on the line of the nature it names.
 * SECURITY DEFINER and search_path as 1854500000000 set them (CREATE OR REPLACE would drop both).
 */
const tasksRefreshSql = (labels: Labels) => `
  CREATE OR REPLACE FUNCTION search_index_refresh_tasks(p_tenant uuid, p_ids uuid[] DEFAULT NULL)
  RETURNS void AS $fn$
    DELETE FROM search_index si_del
    WHERE si_del.tenant_id = p_tenant
      AND si_del.entity_type = 'tasks'
      AND (p_ids IS NULL OR si_del.entity_id = ANY(p_ids))
      AND NOT EXISTS (
        SELECT 1 FROM tasks src
        WHERE src.id = si_del.entity_id AND src.tenant_id = p_tenant
      );
    INSERT INTO search_index (
      tenant_id, entity_type, entity_id, ref_prefix, ref_number,
      label, summary, status, extra_json, search_vector, source_updated_at, indexed_at
    )
    SELECT t.tenant_id,
           'tasks',
           t.id,
           'T',
           t.item_number,
           COALESCE(t.title, 'Untitled task'),
           t.description,
           t.status::text,
           jsonb_build_object(
      'assignee', NULLIF(COALESCE(NULLIF(TRIM(CONCAT(u_assign.first_name, ' ', u_assign.last_name)), ''), u_assign.email), ''),
      'creator', NULLIF(COALESCE(NULLIF(TRIM(CONCAT(u_creator.first_name, ' ', u_creator.last_name)), ''), u_creator.email), '')
    ),
           search_index_tsv('A', CONCAT_WS(' ', 'T-' || t.item_number::text, t.title))
             || search_index_tsv('B', CONCAT_WS(' ', t.status::text, t.priority_level, t.related_object_type, tt.name, pc.name, ps.name))
             || search_index_tsv('C', CONCAT_WS(' ', t.description, COALESCE(NULLIF(TRIM(CONCAT(u_assign.first_name, ' ', u_assign.last_name)), ''), u_assign.email), COALESCE(NULLIF(TRIM(CONCAT(u_creator.first_name, ' ', u_creator.last_name)), ''), u_creator.email), co.name, rel_proj.name, rel_si.product_name, rel_ct.name, ${labels === 'single' ? '' : 'rel_cx.product_name, '}CASE WHEN rel_inc.confidential THEN NULL ELSE rel_inc.title END, (
        SELECT string_agg(lbl, ' ')
        FROM jsonb_array_elements_text(COALESCE(t.labels, '[]'::jsonb)) lbl
      ))),
           t.updated_at,
           now()
    FROM tasks t
    LEFT JOIN users u_assign ON u_assign.id = t.assignee_user_id AND u_assign.tenant_id = t.tenant_id
     LEFT JOIN users u_creator ON u_creator.id = t.creator_id AND u_creator.tenant_id = t.tenant_id
     LEFT JOIN portfolio_task_types tt ON tt.id = t.task_type_id AND tt.tenant_id = t.tenant_id
     LEFT JOIN companies co ON co.id = t.company_id AND co.tenant_id = t.tenant_id
     LEFT JOIN portfolio_categories pc ON pc.id = t.category_id AND pc.tenant_id = t.tenant_id
     LEFT JOIN portfolio_streams ps ON ps.id = t.stream_id AND ps.tenant_id = t.tenant_id
     LEFT JOIN portfolio_projects rel_proj ON rel_proj.id = t.related_object_id AND t.related_object_type = 'project' AND rel_proj.tenant_id = t.tenant_id
     LEFT JOIN spend_items rel_si ON rel_si.id = t.related_object_id AND t.related_object_type = 'spend_item' AND rel_si.tenant_id = t.tenant_id${labels === 'single' ? '' : ` AND rel_si.nature = 'opex'`}
     ${REL_CT_JOIN}${labels === 'single' ? '' : `
     LEFT JOIN spend_items rel_cx ON rel_cx.id = t.related_object_id AND t.related_object_type = 'capex_item' AND rel_cx.tenant_id = t.tenant_id AND rel_cx.nature = 'capex'`}
     LEFT JOIN incidents rel_inc ON rel_inc.id = t.related_object_id AND t.related_object_type = 'incident' AND rel_inc.tenant_id = t.tenant_id
    WHERE t.tenant_id = p_tenant
      AND (p_ids IS NULL OR t.id = ANY(p_ids))
    ON CONFLICT (tenant_id, entity_type, entity_id) DO UPDATE SET
      ref_prefix = EXCLUDED.ref_prefix,
      ref_number = EXCLUDED.ref_number,
      label = EXCLUDED.label,
      summary = EXCLUDED.summary,
      status = EXCLUDED.status,
      extra_json = EXCLUDED.extra_json,
      search_vector = EXCLUDED.search_vector,
      source_updated_at = EXCLUDED.source_updated_at,
      indexed_at = EXCLUDED.indexed_at;
  $fn$ LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp;
`;

export class TaskBudgetLineSingleType1856480000000 implements MigrationInterface {
  name = 'TaskBudgetLineSingleType1856480000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // The first run (or the first after down()) counts the labels that contradicted their line.
    const firstRun = !(await hasFormerLabelCheck(queryRunner));
    await writeFunctions(queryRunner, 'single');
    await syncPolicies(queryRunner);
    await relabel(queryRunner, false, firstRun);
    if (firstRun) await refuseFormerLabel(queryRunner);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE tasks DROP CONSTRAINT IF EXISTS ${NO_FORMER_LABEL}`);
    await writeFunctions(queryRunner, 'both');
    await syncPolicies(queryRunner);
    await relabel(queryRunner, true, false);
  }
}

/** The nine functions, complete, with the labels given (rule `centre`). */
async function writeFunctions(queryRunner: QueryRunner, labels: Labels): Promise<void> {
  const rule: Rule = 'centre';
  await queryRunner.query(tasksRefreshSql(labels));

  await queryRunner.query(`
    CREATE OR REPLACE FUNCTION data_access_task_visible(p_task uuid)
    RETURNS boolean
    LANGUAGE sql
    ${DEFINER}
    AS $fn$
      SELECT CASE WHEN NOT (${MODE_LIMITED}) THEN NOT (${ROLE_TAKEN}) ELSE coalesce((
        SELECT ${taskReadable('t.', labels, 'definer')}
        FROM public.tasks t WHERE t.id = p_task AND ${IN_TENANT('t.')}), false) END
    $fn$
  `);

  await queryRunner.query(`
    CREATE OR REPLACE FUNCTION data_access_task_modifiable(p_task uuid)
    RETURNS boolean
    LANGUAGE sql
    ${DEFINER}
    AS $fn$
      SELECT CASE WHEN NOT (${MODE_LIMITED}) THEN NOT (${ROLE_TAKEN}) ELSE coalesce((
        SELECT ${taskModifiable('t.', labels, 'definer', rule)}
        FROM public.tasks t WHERE t.id = p_task AND ${IN_TENANT('t.')}), false) END
    $fn$
  `);

  // The set form, for the search index: every task whose object is readable (the participants'
  // tasks out of access are left out: their vector names the hidden line or contract).
  await queryRunner.query(`
    CREATE OR REPLACE FUNCTION data_access_searchable_task_ids()
    RETURNS SETOF uuid
    LANGUAGE sql
    ${DEFINER}
    AS $fn$
      SELECT t.id FROM public.tasks t
      WHERE ${IN_TENANT('t.')}
        AND CASE WHEN ${MODE_LIMITED} THEN ${taskReadable('t.', labels, 'definer', 'set', false)} ELSE NOT (${ROLE_TAKEN}) END
    $fn$
  `);

  await queryRunner.query(referenceSql(labels));
  await queryRunner.query(canReadSql(labels));

  // The task's new object must be modifiable by the person (spec §2.5, §4.4): modifiable_ligne for
  // a line (read under its SELECT policy), modifiable_contrat for a contract (the depth function).
  await queryRunner.query(`
    CREATE OR REPLACE FUNCTION data_access_tasks_placement()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY INVOKER
    SET search_path = public, pg_temp
    AS $fn$
    BEGIN
      IF NULLIF(current_setting('app.da_mode', true), '') IS DISTINCT FROM 'limited' THEN
        RETURN NEW;
      END IF;
      IF NEW.related_object_type IS NOT DISTINCT FROM OLD.related_object_type
         AND NEW.related_object_id IS NOT DISTINCT FROM OLD.related_object_id THEN
        RETURN NEW;
      END IF;
      IF NEW.related_object_type IN ${LINE_TASK_TYPES[labels]}
         AND NOT ${lineModifiableById('NEW.related_object_id', 'filtered', rule)} THEN
        RAISE EXCEPTION 'permission denied: this line is outside your data access'
          USING ERRCODE = '42501';
      END IF;
      IF NEW.related_object_type = 'contract'
         AND NOT coalesce(${contractModifiableById('NEW.related_object_id')}, false) THEN
        RAISE EXCEPTION 'permission denied: this contract is outside your data access'
          USING ERRCODE = '42501';
      END IF;
      RETURN NEW;
    END
    $fn$
  `);

  await createPolicyFunctions(queryRunner, labels, rule);
  console.log(`${LOG} 9 functions written (${labels === 'single' ? 'one label for the tasks of a line' : `labels spend_item and ${FORMER}`})`);
}

/**
 * data_access_expected_policies() and data_access_sync_policies() (1856250000000), with the complete
 * list of rows; the return types are unchanged, so CREATE OR REPLACE keeps both functions and their
 * grants.
 */
async function createPolicyFunctions(queryRunner: QueryRunner, labels: Labels, rule: Rule): Promise<void> {
  const rows = dataAccessPolicyRows(labels, rule);
  const expectedValues = rows
    .map((r) => `('${dataAccessPolicyName(r)}', '${r.table}', '${r.command}', ${literal(r.using)}, ${literal(r.check)})`)
    .join(',\n        ');
  const definitionValues = rows
    .map((r) => `('${r.table}', '${r.command}', ${literal(r.using)}, ${literal(r.check)})`)
    .join(',\n          ');

  await queryRunner.query(`
    CREATE OR REPLACE FUNCTION data_access_expected_policies()
    RETURNS TABLE (policy_name text, table_name text, command text, fingerprint text)
    LANGUAGE sql
    STABLE
    SET search_path = public, pg_temp
    AS $fn$
      SELECT v.policy_name, v.table_name, v.command,
             md5(v.command || '|' || coalesce(v.using_expr, '') || '|' || coalesce(v.check_expr, '')) AS fingerprint
      FROM (VALUES
        ${expectedValues}
      ) AS v(policy_name, table_name, command, using_expr, check_expr)
    $fn$
  `);

  // Grants as in lot 1, the stray policies dropped, then each missing or different expected policy
  // recreated (source fingerprint and deparsed md5 in `COMMENT ON POLICY`, review notes M4 and M5).
  // The others keep their oid. Policy DDL takes an exclusive lock on its table: callers set
  // lock_timeout, the function does not.
  await queryRunner.query(`
    CREATE OR REPLACE FUNCTION data_access_sync_policies()
    RETURNS void
    LANGUAGE plpgsql
    SET search_path = public, pg_temp
    AS $fn$
    DECLARE
      v_role oid := to_regrole('${LIMITED_ROLE}');
      r record;
      v_name text;
      v_cmd text;
      v_expected int;
      v_defined int := 0;
      v_created int := 0;
      v_inherits boolean;
      v_dropped int := 0;
      v_fingerprint text;
      v_definition_fingerprint text;
      v_comment text;
      v_deparsed text;
      v_permissive boolean;
      v_role_ok boolean;
      v_polcmd text;
    BEGIN
      IF v_role IS NULL THEN
        RETURN;
      END IF;
      -- The session role inherits the limited role (a misconfigured membership, spec §10.6): every
      -- policy on the limited role would then apply to the session role itself, without context,
      -- and refuse everything to everyone (migrations included). The policies go and none is
      -- created; data_access_apply() refuses a limited person (KDA01), unscoped persons are served.
      v_inherits := current_user <> '${LIMITED_ROLE}' AND pg_has_role(current_user, v_role, 'USAGE');

      IF NOT has_schema_privilege(v_role, 'public', 'USAGE') THEN
        GRANT USAGE ON SCHEMA public TO ${LIMITED_ROLE};
      END IF;
      FOR r IN SELECT t.relname, t.is_sequence FROM data_access_grant_targets() t LOOP
        IF r.is_sequence THEN
          EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE public.%I TO ${LIMITED_ROLE}', r.relname);
        ELSE
          EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO ${LIMITED_ROLE}', r.relname);
        END IF;
      END LOOP;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${LIMITED_ROLE};
      ALTER DEFAULT PRIVILEGES IN SCHEMA public
        GRANT USAGE, SELECT ON SEQUENCES TO ${LIMITED_ROLE};
      -- The SECURITY DEFINER access functions the policies and the triggers call (EXECUTE revoked
      -- from PUBLIC).
${[...LINE_HELPER_SIGNATURES, ...ACCESS_DEFINER_SIGNATURES, ...CONTRACT_HELPER_SIGNATURES].map((sig) => `      GRANT EXECUTE ON FUNCTION ${sig} TO ${LIMITED_ROLE};`).join('\n')}

      -- Every policy that targets the role and is not expected goes; every one under inheritance.
      FOR r IN
        SELECT p.polname, c.relname
        FROM pg_policy p
        JOIN pg_class c ON c.oid = p.polrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND v_role = ANY (p.polroles)
          AND (v_inherits OR NOT EXISTS (
            SELECT 1 FROM data_access_expected_policies() e
            WHERE e.policy_name = p.polname AND e.table_name = c.relname
          ))
      LOOP
        EXECUTE format('DROP POLICY %I ON public.%I', r.polname, r.relname);
        v_dropped := v_dropped + 1;
      END LOOP;
      IF v_inherits THEN
        RAISE WARNING 'data access: role % inherits ${LIMITED_ROLE}; % data-access policies dropped, none created (limited persons are refused until the membership is fixed)',
          current_user, v_dropped;
        RETURN;
      END IF;

      -- The definitions and data_access_expected_policies() are written from one list: a pair
      -- that drifted apart is refused (the whole sync rolls back) rather than leave a limited
      -- person refused or uncovered.
      SELECT count(*) INTO v_expected FROM data_access_expected_policies();
      FOR r IN
        SELECT d.table_name, d.command, d.using_expr, d.check_expr
        FROM (VALUES
          ${definitionValues}
        ) AS d(table_name, command, using_expr, check_expr)
      LOOP
        v_name := r.table_name || '_data_access_' || lower(r.command);
        -- The source fingerprint comes from data_access_expected_policies(), the single source
        -- read by the availability check; it must be the md5 of the definition this loop creates.
        SELECT e.fingerprint INTO v_fingerprint
        FROM data_access_expected_policies() e
        WHERE e.policy_name = v_name AND e.table_name = r.table_name AND e.command = r.command;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'data access: policy % is defined but not expected', v_name;
        END IF;
        v_definition_fingerprint := md5(r.command || '|' || coalesce(r.using_expr, '') || '|' || coalesce(r.check_expr, ''));
        IF v_fingerprint IS DISTINCT FROM v_definition_fingerprint THEN
          RAISE EXCEPTION 'data access: fingerprint of policy % differs between the expected list and its definition', v_name;
        END IF;
        v_defined := v_defined + 1;
        v_cmd := CASE upper(r.command)
          WHEN 'SELECT' THEN 'r' WHEN 'INSERT' THEN 'a' WHEN 'UPDATE' THEN 'w'
          WHEN 'DELETE' THEN 'd' WHEN 'ALL' THEN '*' END;
        SELECT p.polpermissive, v_role = ANY (p.polroles), p.polcmd::text,
               obj_description(p.oid, 'pg_policy'),
               data_access_policy_deparsed_md5(p.oid)
        INTO v_permissive, v_role_ok, v_polcmd, v_comment, v_deparsed
        FROM pg_policy p
        JOIN pg_class c ON c.oid = p.polrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = r.table_name AND p.polname = v_name;
        IF FOUND THEN
          -- Unchanged: restrictive, on the role, on its command, and the comment still holds the
          -- expected source fingerprint and the md5 of the deparsed expressions read now.
          IF NOT v_permissive AND v_role_ok AND v_polcmd = v_cmd
             AND v_comment = 'kda:' || v_fingerprint || ':' || v_deparsed THEN
            CONTINUE;
          END IF;
        END IF;
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_name, r.table_name);
        EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR %s TO ${LIMITED_ROLE}%s%s',
                       v_name, r.table_name, r.command,
                       CASE WHEN r.using_expr IS NULL THEN '' ELSE ' USING (' || r.using_expr || ')' END,
                       CASE WHEN r.check_expr IS NULL THEN '' ELSE ' WITH CHECK (' || r.check_expr || ')' END);
        SELECT data_access_policy_deparsed_md5(p.oid)
        INTO v_deparsed
        FROM pg_policy p
        JOIN pg_class c ON c.oid = p.polrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = r.table_name AND p.polname = v_name;
        EXECUTE format('COMMENT ON POLICY %I ON public.%I IS %L',
                       v_name, r.table_name, 'kda:' || v_fingerprint || ':' || v_deparsed);
        v_created := v_created + 1;
      END LOOP;
      IF v_defined <> v_expected THEN
        RAISE EXCEPTION 'data access: % policies expected, % defined', v_expected, v_defined;
      END IF;

      -- EXECUTE on every function the policies of the role call (their dependencies), whatever
      -- the list above: the availability check tests the same dependencies.
      FOR r IN
        SELECT DISTINCT d.refobjid::regprocedure AS fn
        FROM pg_policy p
        JOIN pg_depend d
          ON d.classid = 'pg_policy'::regclass AND d.objid = p.oid AND d.refclassid = 'pg_proc'::regclass
        WHERE v_role = ANY (p.polroles)
          AND NOT has_function_privilege(v_role, d.refobjid, 'EXECUTE')
      LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO ${LIMITED_ROLE}', r.fn);
      END LOOP;
    END
    $fn$
  `);
  await queryRunner.query(`REVOKE EXECUTE ON FUNCTION data_access_sync_policies() FROM PUBLIC`);
}

async function hasFormerLabelCheck(queryRunner: QueryRunner): Promise<boolean> {
  const [{ present }]: Array<{ present: boolean }> = await queryRunner.query(
    `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'tasks'::regclass AND conname = $1) AS present`,
    [NO_FORMER_LABEL],
  );
  return present;
}

/** Adds the check of `NO_FORMER_LABEL` (it scans `tasks`, whatever the tenant). */
async function refuseFormerLabel(queryRunner: QueryRunner): Promise<void> {
  await queryRunner.query(
    `ALTER TABLE tasks ADD CONSTRAINT ${NO_FORMER_LABEL} CHECK (related_object_type IS DISTINCT FROM '${FORMER}')`,
  );
  console.log(`${LOG} tasks refuse the label ${FORMER} from now on (${NO_FORMER_LABEL})`);
}

async function syncPolicies(queryRunner: QueryRunner): Promise<void> {
  await queryRunner.query(`SET LOCAL lock_timeout = '5s'`);
  const before: Array<{ oid: string }> = await queryRunner.query(
    `SELECT p.oid::text AS oid FROM pg_policy p WHERE to_regrole('kanap_data_limited') = ANY (p.polroles)`,
  );
  await queryRunner.query(`SELECT data_access_sync_policies()`);
  const [after]: Array<{ present: boolean; policies: number; recreated: number }> = await queryRunner.query(
    `SELECT to_regrole('kanap_data_limited') IS NOT NULL AS present,
            count(p.oid)::int AS policies,
            (count(p.oid) FILTER (WHERE NOT (p.oid::text = ANY ($1::text[]))))::int AS recreated
       FROM (SELECT 1) one
       LEFT JOIN pg_policy p ON to_regrole('kanap_data_limited') = ANY (p.polroles)`,
    [before.map((row) => row.oid)],
  );
  await queryRunner.query(`SET LOCAL lock_timeout = DEFAULT`);
  console.log(`${LOG} limited role ${after?.present ? `present, ${after.policies} policies in place, ${after.recreated} recreated` : 'absent, no policy created'}`);
}

/**
 * `contradictions`: count the tasks whose label contradicts their line's nature, on the run that
 * patches the functions only (afterwards every task of a CAPEX line is labelled `spend_item`).
 */
async function relabel(queryRunner: QueryRunner, reverse: boolean, contradictions: boolean): Promise<void> {
  const [{ found }]: Array<{ found: string | null }> = await queryRunner.query(
    `SELECT current_setting('app.current_tenant', true) AS found`,
  );
  const tenants: Array<{ id: string; slug: string | null }> = await queryRunner.query(
    `SELECT id::text AS id, slug FROM tenants ORDER BY created_at ASC, id ASC`,
  );
  const totals = { relabelled: 0, opexOnCapex: 0, capexOnOpex: 0, tenants: 0 };
  // No `finally`: after a failed statement the transaction is aborted and the setting, local to
  // it, leaves with it.
  await withUpdatedAtTriggersDisabled(queryRunner, ['tasks'], async () => {
    for (const tenant of tenants) {
      await queryRunner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant.id]);
      let opexOnCapex = 0;
      let capexOnOpex = 0;
      let relabelled: number;
      if (!reverse) {
        // Before the rewrite: the tasks whose label contradicts their line's nature.
        const [contradicting]: Array<{ opex_on_capex: string[]; capex_on_opex: number }> = await queryRunner.query(
          `SELECT coalesce(array_agg(t.id::text) FILTER (WHERE t.related_object_type = 'spend_item' AND i.nature = 'capex'), '{}') AS opex_on_capex,
                  (count(*) FILTER (WHERE t.related_object_type = $2 AND i.nature = 'opex'))::int AS capex_on_opex
             FROM tasks t
             JOIN spend_items i ON i.id = t.related_object_id AND i.tenant_id = t.tenant_id
            WHERE t.tenant_id = $1 AND t.related_object_type IN ('spend_item', $2) AND $3::boolean`,
          [tenant.id, FORMER, contradictions],
        );
        opexOnCapex = contradicting.opex_on_capex.length;
        capexOnOpex = contradicting.capex_on_opex;
        const [row]: Array<{ n: number }> = await queryRunner.query(
          `WITH changed AS (
             UPDATE tasks SET related_object_type = 'spend_item'
              WHERE tenant_id = $1 AND related_object_type = $2
             RETURNING 1
           )
           SELECT count(*)::int AS n FROM changed`,
          [tenant.id, FORMER],
        );
        relabelled = row.n;
        // Relabelled tasks were refreshed by their trigger; these were left as they were.
        if (opexOnCapex > 0) {
          await queryRunner.query(`SELECT search_index_refresh_tasks($1::uuid, $2::uuid[])`, [tenant.id, contradicting.opex_on_capex]);
        }
      } else {
        const [row]: Array<{ n: number }> = await queryRunner.query(
          `WITH changed AS (
             UPDATE tasks t SET related_object_type = $2
               FROM spend_items i
              WHERE t.tenant_id = $1 AND t.related_object_type = 'spend_item'
                AND i.id = t.related_object_id AND i.tenant_id = t.tenant_id AND i.nature = 'capex'
             RETURNING 1
           )
           SELECT count(*)::int AS n FROM changed`,
          [tenant.id, FORMER],
        );
        relabelled = row.n;
      }
      if (relabelled + opexOnCapex + capexOnOpex === 0) continue;
      totals.relabelled += relabelled;
      totals.opexOnCapex += opexOnCapex;
      totals.capexOnOpex += capexOnOpex;
      totals.tenants += 1;
      console.log(reverse
        ? `${LOG} tenant ${tenant.slug ?? '(unknown)'} (${tenant.id}): ${relabelled} task(s) of CAPEX lines labelled ${FORMER} again`
        : `${LOG} tenant ${tenant.slug ?? '(unknown)'} (${tenant.id}): ${relabelled} task(s) relabelled spend_item; `
          + `label contradicting the line before: ${opexOnCapex} spend_item on a CAPEX line, ${capexOnOpex} ${FORMER} on an OPEX line`);
    }
  });
  await queryRunner.query(`SELECT set_config('app.current_tenant', $1, true)`, [found ?? '']);
  console.log(reverse
    ? `${LOG} down: ${totals.relabelled} task(s) labelled ${FORMER} again in ${totals.tenants} tenant(s)`
    : `${LOG} ${totals.relabelled} task(s) relabelled in ${totals.tenants} tenant(s); `
      + `${totals.opexOnCapex + totals.capexOnOpex} task(s) whose label contradicted their line (${totals.opexOnCapex} spend_item on a CAPEX line, `
      + `${totals.capexOnOpex} ${FORMER} on an OPEX line) are linked again`);
}
