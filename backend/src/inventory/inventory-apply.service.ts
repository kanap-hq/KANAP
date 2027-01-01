import { randomUUID, createHash } from 'node:crypto';
import { BadRequestException, ConflictException, HttpException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { effectiveAssignmentsSql } from '../app-asset-assignments/effective-assignments';
import { AppInstancesService } from '../app-instances/app-instances.service';
import type { DeploymentCompany } from '../app-instances/deployment-label';
import { deploymentRefs, readDeploymentDesignations, type DeploymentRef } from '../app-instances/deployment-designation';
import { ApplicationsService } from '../applications/services';
import { AppAssetAssignmentsService } from '../app-asset-assignments/app-asset-assignments.service';
import { AssetsService } from '../assets/services';
import { ENVIRONMENTS } from '../assets/services/assets-base.service';
import { AuditService, writeAuditLog, writeAuditLogs, type AuditEntry } from '../audit/audit.service';
import { numberFromInventory, numberFromInventorySql } from '../common/link-provenance';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { LocationsService } from '../locations/locations.service';
import { TechnologyCatalogService } from '../technologies/catalog/technology-catalog.service';
import { operatingSystemLabel } from '../technologies/operating-system-codes';
import { OperatingSystemService } from '../technologies/operating-system.service';
import { TechnologyCpeEvents } from '../technologies/technology-cpe-events';
import { everyKind, kindAnd, softwareReference, softwareReferenceSql, type RecordKind, type SoftwareKind } from '../technologies/software-kind';
import { deploymentIdentity, deploymentToday, fieldKey, forgetAnswers, keptAnswers, linkKey, missingKey, netboxSystemKey, numbersKey, softwareKey, systemKey, valueOf, type DeploymentChoice, type DifferenceAnswer, type KeptAnswer, type NewDeployment } from './difference-answers';
import { foldKey } from '../common/name-matching';
import { applicationsBearing, applicationsNamed, type ApplicationRights } from './inventory-applications';
import { followingNothing, forgetLinks, lockInventory } from './inventory-memory';
import { InventoryNamesService, isProduct } from './inventory-names.service';
import { appliedTo, connectionsFirst, filledNumber, filledNumbers, FOLLOWED, FOLLOWS_NOTHING, LEFT_UTILITY, leftLinkSql, lessPrecise, LET_GO, numberFor, planGroup, renamedVersions, rewrites, saysMore, speaksFor, takeOver, TRACKED, VERSION_WRITTEN, withoutNumber, type GroupPlan, type LinkWrite, type PlanGroup, type PlanInstallation, type PlanLink, type PlanVersion } from './inventory-plan';
import { onSite } from './new-server';
import { auditedServer, auditedSoftware, decidedProducts, targetColumns, writeSoftware, type Proposal } from './inventory-reading.service';
import { INVENTORY_LIMITS, INVENTORY_LINK_SOURCE, INVENTORY_REPORT_TABLE, type ApplicationTarget, type InventoryOpts, type InventorySource, type SoftwareProduct, type SoftwareTarget } from './inventory.types';
import { withoutNestedLoops } from './inventory-statement';
import { mapPrimaryIp, replacePrimaryIpAddress } from '../netbox/netbox-mapper';
import { glpiReadSql, netboxReadSql, personAppliedGlpi, seenByGlpiSql, systemsHeldByGlpi } from './glpi/glpi-hold';
import { placesCreated, sitesOf, type NewSite, type SiteAnswer } from './server-places';
import { emptyFields, fieldDifferences, serverRecords, type FieldDifference, type Fill, type ServerField, type ServerRecord } from './server-fields';
import { besideRecord, readSystem, sameSystem, type SystemRead } from './operating-system-reading';
import { hostnameOf, placeNewServers, usableSerial, type ObservedHost } from './server-recognition';
import { publishedNumber } from '../vulnerabilities/installer-number';
import { createdKind, productOf, targetKey } from './software-recognition';
import { recordsToComplete, type RecordToComplete } from './record-completion';
import { SoftwareRecords } from './software-records';

/** Which rows an application is limited to; both absent: everything that is ready. */
export type ApplyScope = {
  software_ids?: string[]; server_ids?: string[];
  /** One inventory alone. */
  source?: InventorySource;
  /** Only what a person has applied once already: the servers that have their record, the software written somewhere as what it is today, on technologies that exist. The rest waits for them. */
  decided?: true;
};

type HostRow = {
  id: string; source: string; name: string; state: string; observed: ObservedHost; proposal: Proposal;
  asset_id: string | null; system_asset_id: string | null; asset_name: string | null; asset_reference: string | null; environment: string | null; is_cluster: boolean | null; candidate_asset_ids: string[];
  /** The machine of another source whose new record this one shares. */
  same_as?: HostRow;
};
/** A machine a person asked a new record for, that may be one that came since. */
type Doubt = { host: HostRow; reason: string; candidates: string[]; installations: number };
type InstallationRow = PlanInstallation & { assignment_id: string | null; software_id: string; target: SoftwareTarget; /** What the software is still stored as. */ stored: SoftwareTarget };
type Group = SoftwareGroup & { links: PlanLink[]; plan: GroupPlan; given: PlanGroup };
type System = { host: HostRow; label: string; installed_version: string | null; current: Mark | null; state: 'write' | 'unchanged' | 'differs' | 'removed' | /** Its number alone is written, on the link of somebody else. */ 'fill' | /** Several numbers are read for it: none is written. */ 'contested' | /** Its technology is to create, and nobody is there to say so. */ 'waits'; numbers?: string[]; /** What writing it adds to the workspace (`SystemRead`). */ creates?: SystemRead['creates'] & { name: string } };
/** The operating system a record has. `id`: its link, absent for one this application writes. */
type Mark = { asset_id: string; id?: string; technology_id?: string; technology_version_id?: string | null; label: string; technology: string; version: string | null; installed_version: string | null; source: string; source_ref: string | null; filled?: string | null };
/** An exact number to write on the link of somebody else, if it still is what it was. */
type NumberWrite = { host: HostRow; link_id: string; version_id: string | null; from: string | null; number: string };
/**
 * What one machine runs of a product. `of`: the application whose software it is, `target` being then what that
 * application follows, a record of its own or the product it is made from; its version is written like any other.
 */
type SoftwareGroup = { host: HostRow; target: SoftwareTarget; installations: InstallationRow[]; of?: { target: ApplicationTarget; /** It has no software of its own yet: Apply gives it one. */ attach: boolean } };
type NewApplication = Extract<SoftwareTarget, { kind: 'new_application' }>;
/**
 * The deployments an application may have on a server: those in service, and the environments where it has none.
 * `environment`: the server's. `companies`: those of the application, which a new deployment may serve. `chosen`: what the
 * person answered, else what is proposed (the only deployment of that environment, or of the application, or a new one);
 * null when several are there and nothing tells them apart.
 */
export type DeploymentChoices = { environment: string | null; in_service: DeploymentRef[]; new_in: string[]; companies: DeploymentCompany[]; chosen: DeploymentChoice | null };
/** Where Apply puts servers of an application by itself, for a person to change: how many go to each deployment, the first ones named. */
export type Placement = Omit<DeploymentChoices, 'environment' | 'chosen'> & { application: { kind: 'application'; id: string }; groups: Array<{ chosen: DeploymentChoice; servers: number; items: string[] }> };
type Assignment = { host: HostRow; /** Null: `created`, which Apply creates. */ application_id: string | null; created?: NewApplication; /** The deployment Apply creates for it. */ creates?: NewDeployment; rows: InstallationRow[]; installations: string[]; state: 'assigned' | 'write' | 'removed' | 'no_deployment' | 'several_deployments' | 'withheld'; assignment_id?: string; instance_id?: string; /** Its deployment, when it is there already. */ deployment?: DeploymentRef; /** Said by no question: Kadratis places it, and the person may change it. */ proposed?: boolean; /** Nothing new to keep of a removal. */ settled?: boolean; /** The person may write its servers. */ readable?: boolean; /** Where it may go. */ deployments?: DeploymentChoices; /** The one another source writes for the same record. */ same_as?: Assignment };
/** What GLPI fills on a record it knows alone, and where the two do not say the same. */
type Fields = { host: HostRow; asset_id: string; fills: Partial<Record<Fill, string>>; differs: FieldDifference[]; record: ServerRecord; /** The fields a person takes the inventory's word for. */ taken: FieldDifference[] };
/** A record whose machine the inventory lists no more, that a person retires. */
type Retired = { host_id: string; asset: { id: string; reference: string | null; name: string } };
/** A link of the inventory that no installation holds any more, to take off its server. */
type Drop = { id: string; asset: string; technology_id: string; technology: string; version: string | null };
type State = { drops: Drop[]; /** The records to retire, their machine being gone. */ retired: Retired[]; hosts: HostRow[]; fields: Fields[]; doubts: Doubt[]; groups: Group[]; systems: System[]; assignments: Assignment[]; names: Map<string, { reference: string | null; name: string; versions: PlanVersion[] }>; completed: Map<string, string>; /** The records typed by hand that get their identifiers. */ identified: RecordToComplete[] };

/** What a record answered to a row that could not be written: the row is a question again, with this reason. */
export type Refusal = { kind: 'server' | 'software' | 'operating_system' | /** `id`: the key of the difference taken. */ 'difference'; id: string; name: string; code: string | null; message: string };

export type DifferenceKind = 'version_differs' | 'numbers_differ' | 'operating_system_differs' | 'operating_system_netbox' | `${ServerField}_differs` | 'operating_system_removed' | 'software_missing' | 'link_left' | 'server_missing' | 'link_removed' | 'no_deployment' | 'several_deployments' | /** No question: where Apply puts the server, which a person may change. */ typeof PROPOSED_PLACE;
export type Difference = {
  kind: DifferenceKind;
  source: string;
  server: { id: string | null; name: string; asset: { id: string; reference: string | null; name: string } | null };
  technology: { id: string; reference: string | null; name: string } | null;
  application_id: string | null;
  recorded: { version: string | null; installed_version: string | null; source: string } | null;
  read: { version: string | null } | null;
  since: string | null;
  /** A server an inventory lists no more, that Netbox still has: to look at, not to retire. */
  in_netbox?: boolean;
  /** The same, that GLPI still has. */
  in_glpi?: boolean;
  /** What it is answered by (`difference-answers.ts`). Two rows of one key have one answer. */
  key: string;
  /** Apply can write what the inventory says. Otherwise it is settled on the record. */
  can_take: boolean;
  /** The deployments to choose from, for an application. */
  deployments?: DeploymentChoices;
  /** What both say today (`valueOf`): an answer given on another value is not taken. */
  value: string;
  /** `take`: the next Apply writes it. `keep`: the record keeps what it has, until one of the two says something else. */
  answer: DifferenceAnswer | null;
};
type Found = Omit<Difference, 'answer' | 'value'>;
/** The differences a person takes the inventory's word for, by key, with the deployment they chose. */
type Taken = ReadonlyMap<string, DeploymentChoice | null>;
/** A row beside the differences: where Apply puts a server of an application, that a person may answer with another deployment. */
export const PROPOSED_PLACE = 'deployment_proposed';

/** What Apply would change on the record of a machine: what it has, and what it gets. */
export type ServerUpdate = { operating_system?: { from: string | null; to: string; /** The exact number alone changes. */ number?: string }; /** What was empty on it. */ fields?: Array<{ field: Fill; to: string }> };

/** A link Apply writes, by name: the first ones of each kind. */
type LinkItem = { action: 'create' | 'update' | 'remove'; technology: string; version: string | null; server: string };

/** Nothing but a person's choice makes a technology or a utility beside the application of that name. */
const APPLICATION_NAMED = 'inventory_application_named';
/** The record a machine `h` has, or takes on Apply, in SQL. */
const RECORD = `(CASE WHEN h.state = 'linked' THEN h.asset_id WHEN h.state = 'ambiguous' AND h.proposal->>'action' = 'link' THEN (h.proposal->>'asset_id')::uuid END)`;
const ITEMS = 100;
const numbered = (label: string, number: string | null): string => (number ? `${label} (${number})` : label);
const hostKey = (host: HostRow) => host.asset_id ?? `host:${(host.same_as ?? host).id}`;
const fresh = (host: HostRow) => host.state !== 'linked';
/** What a link was written for (`applied_to`): the record, and the technology or the application. */
const writtenFor = (host: HostRow, target: SoftwareTarget) => `${host.asset_id}|${targetKey(target)}`;
const groupWrittenFor = ({ host, target, of }: Pick<SoftwareGroup, 'host' | 'target' | 'of'>) => (of ? `${writtenFor(host, of.target)}${VERSION_WRITTEN}` : writtenFor(host, target));
/** What a group is a version of: a product to create for an application is not the technology of that name. */
const productKey = ({ target, of }: Pick<SoftwareGroup, 'target' | 'of'>) => (of && target.kind !== 'technology' ? `${targetKey(of.target)}|${targetKey(target)}` : targetKey(target));

/**
 * Writes on the servers what the inventory says, once a person asks for it, and says it first
 * (`preview`, the same work without the writing). Everything runs in the caller's transaction, and
 * running it again writes nothing. A row whose record refuses it never holds the others back: it is a
 * question again, with the refusal as its reason, and the rest is written without it (`refused`).
 *
 * A link the inventory wrote is `source = 'agent'`, `source_ref` its source; it only ever changes
 * those, and those of a file when it is a connection (`speaksFor`). A link a person or another source
 * wrote on the same technology and server speaks for it: the inventory writes nothing there, and
 * `differences` shows what it reads otherwise. Its empty exact number is the exception: it is filled, and nothing
 * else of the link, once a person applies it, then follows the readings until a person writes there (`numberFor`). What a person deletes from a server is not written
 * there again, by any inventory (`applied_to`, `system_asset_id`).
 *
 * An application gets its deployment on the server, and its version: a link to the software it follows
 * (`application_technologies`, `kind = 'application'`), under the same rules as the one of a technology.
 *
 * With Netbox, GLPI says the operating system, and takes over the one Netbox wrote while it is read; Netbox says the
 * name, the place and the address. On a record GLPI knows alone, it fills what is empty, once
 * (`Proposal.filled`): what a person takes off stays off.
 */
@Injectable()
export class InventoryApplyService {
  constructor(
    private readonly names: InventoryNamesService,
    private readonly records: SoftwareRecords,
    private readonly catalog: TechnologyCatalogService,
    private readonly operatingSystems: OperatingSystemService,
    private readonly assets: AssetsService,
    private readonly assignments: AppAssetAssignmentsService,
    private readonly itOps: ItOpsSettingsService,
    private readonly audit: AuditService,
    private readonly cpeEvents: TechnologyCpeEvents,
    private readonly applications: ApplicationsService,
    private readonly deployments: AppInstancesService,
    private readonly locations: LocationsService,
  ) {}

  async preview(scope: ApplyScope, opts: InventoryOpts, rights: ApplicationRights) {
    const taken = await this.taken(scope, opts, rights);
    return { ...await this.describe(await this.state(scope, opts, rights, { taken, complete: true }), scope, opts, rights), refused: refusals([]) };
  }

  /** Whether an application would write anything. */
  async hasWork(scope: ApplyScope, opts: InventoryOpts, rights: ApplicationRights): Promise<boolean> {
    return pending(await this.state(scope, opts, rights));
  }

  async apply(scope: ApplyScope & { digest?: string }, opts: InventoryOpts, rights: ApplicationRights) {
    const { manager: mg, tenantId, userId = null } = opts;
    await lockInventory(mg, tenantId);
    const taken = await this.taken(scope, opts, rights);
    let state = await this.state(scope, opts, rights, { taken, complete: true });
    let announced = await this.describe(state, scope, opts, rights);
    if (scope.digest && scope.digest !== announced.digest) {
      throw new ConflictException({ statusCode: 409, code: 'inventory_changed', message: 'What Apply would do changed since you read it.', preview: { ...announced, refused: refusals([]) } });
    }
    if (!scope.decided && !scope.software_ids && !scope.server_ids && scope.source !== 'file') await personAppliedGlpi(mg, tenantId);
    if (!pending(state)) return { id: null, ...announced, refused: refusals([]) };
    const refused: Refusal[] = [];
    const unmarked = new Set<string>();
    // Limited to some rows, an application leaves the answers about the others.
    const planned = new Set(state.assignments.flatMap(({ host, application_id }) => (application_id ? [softwareKey(host.id, application_id)] : [])));
    const answered = Array.from(taken.keys()).filter((key) => isWhole(scope) || planned.has(key));
    for (;;) {
      await mg.query('SAVEPOINT inventory_apply');
      const found = await this.write(state, scope, opts, rights, { unmarked, taken });
      if (found.length === 0) break;
      // As if they had never been asked: the plan of the others is worked out again without them.
      await mg.query('ROLLBACK TO SAVEPOINT inventory_apply');
      refused.push(...found);
      for (const { kind, id } of found) {
        if (kind === 'operating_system') { unmarked.add(id); taken.delete(systemKey(id)); }
        if (kind === 'difference') taken.delete(id);
      }
      await this.sendBack(state, found, opts);
      state = await this.state(scope, opts, rights, { unmarked, taken, complete: true });
      announced = await this.describe(state, scope, opts, rights);
    }
    // Written, or refused and a question again.
    await forgetAnswers(mg, tenantId, answered);
    await this.cpeEvents.emitPackages({ manager: mg, tenantId });
    const id = randomUUID();
    const said = { ...announced, refused: refusals(refused) };
    const report = { ...said, digest: undefined, applications: { ...said.applications, placements: undefined }, scope: { software_ids: scope.software_ids ?? null, server_ids: scope.server_ids ?? null, source: scope.source ?? null, decided: scope.decided ?? false } };
    await writeAuditLog(mg, { table: INVENTORY_REPORT_TABLE, recordId: id, action: 'apply', before: null, after: report, userId, ...opts.audit });
    return { id, ...said };
  }

  /** Writes the plan. With a refusal, what it wrote is undone by the caller. */
  private async write(planned: State, scope: ApplyScope, opts: InventoryOpts, rights: ApplicationRights, but: { unmarked: ReadonlySet<string>; taken: Taken }): Promise<Refusal[]> {
    const { manager: mg, tenantId } = opts;
    const refused: Refusal[] = [];
    await this.createSites(planned, opts, refused);
    if (refused.length > 0) return refused;
    await this.materialize(planned, opts, refused);
    await this.linkServers(planned, opts, refused);
    if (refused.length > 0) return refused;
    for (const record of planned.identified) {
      // Changed by somebody since: it stays as it is.
      await this.attempt(mg, [], [], async () => this.records.complete(record, await this.spellings(record.product, record.software_ids.map((software_id) => ({ software_id })), opts), opts));
    }
    // A candidate may be the record another machine has just been given.
    const created = new Map(planned.hosts.map((host) => [host.id, host.asset_id!]));
    await this.askAgain(planned.doubts.map(({ host, reason, candidates }) => (
      { host, proposal: { by: 'rule', reason, for_person: true }, candidates: candidates.map((id) => created.get(id) ?? id) })), opts);
    // The records exist now, and nobody else writes a link of these technologies until the end: the
    // same plan is worked out on what the tables really hold.
    const technologyIds = Array.from(new Set(planned.groups.map(({ target }) => (target.kind === 'technology' ? target.id : '')).filter(Boolean))).sort();
    if (technologyIds.length > 0) {
      await mg.query(`SELECT id FROM technologies WHERE tenant_id = $1 AND id = ANY($2::uuid[])${everyKind('those this application writes, whatever they are')} ORDER BY id FOR NO KEY UPDATE`, [tenantId, technologyIds]);
    }
    const state = await this.state(scope, opts, rights, { ...but, placed: new Map(planned.assignments.flatMap((item) => {
      const instance = item.instance_id ?? item.same_as?.instance_id;
      return instance && item.application_id ? [[softwareKey(item.host.id, item.application_id), instance] as const] : [];
    })) });
    await this.createVersions(state, opts, refused);
    if (refused.length > 0) return refused;
    await this.writeLinks(state, opts);
    await this.writeSystems(state, opts, refused);
    const numbered = await this.writeNumbers(state, opts);
    await this.writeFields(state, opts, refused);
    await this.dropLinks(state, opts);
    await this.retire(state, opts, refused);
    await this.writeAssignments(state, opts, refused);
    if (refused.length > 0) return refused;
    for (const technologyId of new Set([...technologyIds, ...numbered])) {
      if (numbered.has(technologyId) || state.groups.some(({ target, plan }) => target.kind === 'technology' && target.id === technologyId && plan.writes.length > 0)) {
        await this.cpeEvents.emit({ manager: mg, tenantId, technologyId, products: [] });
      }
    }
    return [];
  }

  /** Makes one record. Its refusal undoes it alone, and is said for the rows it is about: null then. */
  private async attempt<T>(mg: EntityManager, refused: Refusal[], about: ReadonlyArray<Pick<Refusal, 'kind' | 'id' | 'name'>>, make: () => Promise<T>): Promise<T | null> {
    await mg.query('SAVEPOINT inventory_record');
    try {
      const made = await make();
      await mg.query('RELEASE SAVEPOINT inventory_record');
      return made;
    } catch (error) {
      const said = refusalOf(error);
      if (!said) throw error;
      await mg.query('ROLLBACK TO SAVEPOINT inventory_record');
      const known = new Set(refused.map(({ kind, id }) => `${kind}|${id}`));
      refused.push(...about.filter(({ kind, id }) => !known.has(`${kind}|${id}`)).map((row) => ({ ...row, ...said })));
      return null;
    }
  }

  /** The rows a record refused are questions again, a person's, with what it answered. */
  private async sendBack(state: State, refused: readonly Refusal[], opts: InventoryOpts): Promise<void> {
    const { manager: mg, tenantId, userId = null, audit } = opts;
    const said = new Map(refused.map((row) => [`${row.kind}|${row.id}`, row.message]));
    await this.askAgain(state.hosts.filter((host) => said.has(`server|${host.id}`)).map((host) => (
      { host, proposal: { by: 'rule', reason: 'refused', for_person: true, note: noted(said.get(`server|${host.id}`)!) }, candidates: host.candidate_asset_ids })), opts);
    const ids = refused.filter(({ kind }) => kind === 'software').map(({ id }) => id);
    if (ids.length === 0) return;
    const rows: Array<Parameters<typeof auditedSoftware>[0] & { id: string; candidates: SoftwareTarget[] }> = await mg.query(
      `SELECT id, name, publisher, state, target, decided_as, decision_note, candidates FROM inventory_software WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id`, [tenantId, ids],
    );
    // The application of that name joins what it may be: the question says why by itself.
    const named = new Set(refused.flatMap(({ kind, id, code }) => (kind === 'software' && code === APPLICATION_NAMED ? [id] : [])));
    const nameOf = ({ target }: (typeof rows)[number]) => (target && 'name' in target ? target.name : '');
    const borne = await applicationsBearing(mg, tenantId, rows.filter(({ id }) => named.has(id)).map(nameOf));
    const changes = rows.map((row) => {
      const application = named.has(row.id) ? borne.get(foldKey(nameOf(row))) : undefined;
      if (!application) return { id: row.id, state: 'to_decide', reason: 'refused', note: noted(said.get(`software|${row.id}`)!), ...targetColumns(null) };
      const candidates = [...row.candidates.filter((target) => target.kind !== 'application' || target.id !== application), { kind: 'application' as const, id: application }];
      return { id: row.id, state: 'to_decide', reason: 'also_application', note: null, candidates, ...targetColumns(null) };
    });
    await writeSoftware(mg, tenantId, changes, null);
    await writeAuditLogs(mg, rows.map((row, index) => ({
      table: 'inventory_software', recordId: row.id, action: 'update' as const, userId, ...audit,
      before: auditedSoftware(row), after: auditedSoftware({ ...row, state: 'to_decide', target: null, decided_as: null, decision_note: changes[index].note }),
    })));
  }

  // ==================== WHAT IS READY ====================

  /** What Apply would change on the records the machines already have, or with `ready` on those they take, beside their software, by machine: the lists count and show it. */
  async updates({ manager: mg, tenantId }: InventoryOpts, { source, ready = false }: { source?: InventorySource | null; ready?: boolean } = {}): Promise<Map<string, ServerUpdate>> {
    const hosts = (await this.hosts(mg, tenantId, { source: source ?? undefined })).filter(({ asset_id }) => asset_id).sort(connectionsFirst);
    if (hosts.length === 0) return new Map();
    const shown = hosts.filter((host) => fresh(host) === ready);
    const found = new Map<string, ServerUpdate>((await this.fields(mg, tenantId, shown)).filter(toFill).map(({ host, fills }) => [host.id, { fields: Object.entries(fills).map(([field, to]) => ({ field: field as Fill, to })) }]));
    for (const { host, state, label, installed_version, current } of await this.systems(mg, tenantId, hosts)) {
      if ((state !== 'write' && state !== 'fill') || fresh(host) !== ready) continue;
      found.set(host.id, { ...found.get(host.id), operating_system: { from: current && numbered(current.label, current.installed_version), to: numbered(label, installed_version), ...(state === 'fill' ? { number: installed_version! } : {}) } });
    }
    return found;
  }

  /** The records typed by hand that Apply gives their identifiers: the summary counts them. */
  async toComplete({ manager: mg, tenantId }: InventoryOpts, source?: InventorySource | null): Promise<number> {
    return (await recordsToComplete(this.names, mg, tenantId, { source })).length;
  }

  /**
   * Everything an application reads, in a fixed number of queries, with what it would do. `taken`: the differences
   * where the inventory's word replaces the record's; without them, all that Apply leaves alone is a difference.
   * `complete`: with the records that get their identifiers, which an automatic reading leaves to the next Apply.
   * `placed`: the deployments the servers were given already, by key: one created meanwhile changes nothing for the others.
   */
  private async state(scope: ApplyScope, opts: InventoryOpts, rights: ApplicationRights, { unmarked = new Set(), taken, complete = false, placed: given }: { unmarked?: ReadonlySet<string>; taken?: Taken; complete?: boolean; placed?: ReadonlyMap<string, string> } = {}): Promise<State> {
    const { manager: mg, tenantId } = opts;
    const hosts = await this.hosts(mg, tenantId, scope);
    // A site to create that somebody has created since is that one.
    const named = hosts.some(({ proposal }) => proposal.asset?.new_location) ? (await sitesOf(mg, tenantId, 'file')).named : null;
    for (const { proposal } of hosts) {
      const site = proposal.asset?.new_location && named!(proposal.asset.new_location.name);
      if (site) proposal.asset = onSite(proposal.asset!, { location_id: site.id });
    }
    const byId = new Map(hosts.map((host) => [host.id, host]));
    const rows = await withoutNestedLoops<InstallationRow[]>(mg,
      `SELECT i.id, i.host_id, i.software_id, i.version, i.link_id, i.assignment_id, i.applied_version, ${leftLinkSql('i')} AS left_link, s.name AS software_name, s.package_format, s.target
         FROM inventory_installations i
         JOIN inventory_software s ON s.tenant_id = i.tenant_id AND s.id = i.software_id AND s.state = 'ready' AND NOT ${LEFT_UTILITY}
              AND (s.target_kind NOT IN ('technology', 'application') OR s.technology_id IS NOT NULL OR s.application_id IS NOT NULL)
        WHERE i.tenant_id = $1 AND i.missing_since IS NULL AND i.host_id = ANY($2::uuid[])
          AND (NOT $3 OR EXISTS (SELECT 1 FROM inventory_installations w WHERE w.tenant_id = i.tenant_id AND w.software_id = i.software_id
                AND split_part(w.applied_to, '|', 2) = s.target_kind || ':' || COALESCE(s.technology_id, s.application_id)))
        ORDER BY i.host_id, s.software_key, i.version`,
      [tenantId, hosts.map(({ id }) => id), !!scope.decided],
    );
    // A technology typed by hand that adopting an entry of the catalog fills in: its versions come with it.
    const completed = new Map<string, string>();
    if (rows.length > 0) {
      const resolve = await this.names.resolver(mg, tenantId);
      for (const row of rows) {
        row.stored = row.target;
        const { technology, completes } = resolve(row.target);
        if (technology) row.target = { kind: 'technology', id: technology };
        if (technology && completes && row.stored.kind === 'catalog') completed.set(technology, row.stored.key);
      }
      const known = await applicationsNamed(mg, tenantId, rows.flatMap(({ target }) => (target.kind === 'new_application' ? [target.name] : [])), rights);
      for (const row of rows) {
        const id = row.target.kind === 'new_application' && known.get(row.target.name);
        const product = productOf(row.target);
        if (id) row.target = { kind: 'application', id, ...(product ? { product } : {}) };
      }
    }
    // A machine that takes a record starts again: what was written for it was on another one, or is gone.
    for (const row of rows) if (fresh(byId.get(row.host_id)!)) Object.assign(row, { left_link: row.link_id ?? row.left_link, link_id: null, assignment_id: null, applied_version: null });

    const wanted = scope.software_ids && new Set(scope.software_ids);
    const asked = groupsOf(rows, byId).filter(({ installations }) => !wanted || installations.some((row) => wanted.has(row.software_id)));
    // Limited to some software, an application links the machines that run it, and no other.
    const running = new Set(asked.map(({ host }) => host));
    const placed = wanted ? hosts.filter((host) => running.has(host)) : hosts;
    const doubts = (await this.placeNew(mg, tenantId, placed)).map((doubt): Doubt => ({ ...doubt, installations: rows.filter((row) => row.host_id === doubt.host.id).length }));
    const doubtful = new Set(doubts.map(({ host }) => host));
    const acting = placed.filter((host) => !doubtful.has(host));
    const kept = asked.filter(({ host }) => !doubtful.has(host)).sort((a, b) => connectionsFirst(a.host, b.host));
    const removed = await this.removed(mg, tenantId);
    const applied = kept.filter(({ target }) => isApplication(target));
    const assignments = await this.planAssignments(mg, tenantId, applied, rights, removed, taken, given);
    const software = [...kept.filter(({ target }) => !isApplication(target)), ...await this.followed(mg, tenantId, applied, assignments, rights, scope.decided)].sort((a, b) => connectionsFirst(a.host, b.host));
    const tied = kept.flatMap(({ target, installations }) => (target.kind === 'technology' ? installations.filter(({ stored }) => stored.kind !== 'technology').map(({ software_id }) => ({ software_id, technology_id: target.id })) : []));
    const identified = complete && !scope.decided ? (await recordsToComplete(this.names, mg, tenantId, { ...scope, tied })).filter(({ id }) => !completed.has(id)) : [];
    const entries = identified.flatMap(({ id, product }) => (product.kind === 'catalog' ? [[id, product.key] as const] : []));
    const names = await this.targets(mg, tenantId, software, new Map([...completed, ...entries]));
    const groups = await this.planned(mg, tenantId, software, names, removed, scope.decided, taken);
    const fields = wanted ? [] : await this.fields(mg, tenantId, acting, taken);
    const systems = await this.systems(mg, tenantId, wanted ? [] : acting.filter(({ id }) => !unmarked.has(id)).sort(connectionsFirst), scope.decided, taken);
    const gone = taken?.size ? (await this.leftBehind(mg, tenantId)).filter((row) => taken.has(row.key) && (!scope.source || row.source === scope.source)) : [];
    const drops = gone.flatMap(({ drop }) => drop ?? []);
    const retired = gone.flatMap(({ kind, can_take, server: { id, asset } }) => (kind === 'server_missing' && can_take ? [{ host_id: id!, asset: asset! }] : []));
    return { hosts: acting, fields, doubts, groups, systems, assignments, names, completed, identified, drops, retired };
  }

  /** What a person took off a server: a technology, a deployment, or the version of an application (`VERSION_WRITTEN`), as `applied_to` names them. */
  private async removed(mg: EntityManager, tenantId: string): Promise<Set<string>> {
    const rows: Array<{ applied_to: string; link: boolean; deployment: boolean }> = await mg.query(
      `SELECT DISTINCT applied_to, link_id IS NULL AS link, assignment_id IS NULL AS deployment FROM inventory_installations
        WHERE tenant_id = $1 AND applied_to NOT LIKE 'link:%' AND (link_id IS NULL OR assignment_id IS NULL AND applied_to LIKE '%|application:%')`, [tenantId],
    );
    return new Set(rows.flatMap(({ applied_to, link, deployment }) => {
      if (!applied_to.includes('|application:')) return [applied_to];
      return [...(link && applied_to.endsWith(VERSION_WRITTEN) ? [applied_to] : []), ...(deployment ? [appliedTo(applied_to)] : [])];
    }));
  }

  /**
   * The version of each application on the machines where it has its deployment, or gets it now: the software it
   * follows, or the product Apply makes it from. None for one the person may not write, nor for one made in
   * house, which nobody publishes, nor for one a person chose to follow nothing for (`FOLLOWS_NOTHING`). Without a
   * person, only what an application follows already.
   */
  private async followed(mg: EntityManager, tenantId: string, groups: readonly SoftwareGroup[], assignments: readonly Assignment[], rights: ApplicationRights, decided?: boolean): Promise<SoftwareGroup[]> {
    if (groups.length === 0 || !rights.write) return [];
    const ids = Array.from(new Set(groups.flatMap(({ target }) => (target.kind === 'application' ? [target.id] : []))));
    const readable = await rights.named(ids);
    const tracked = ids.length === 0 ? [] : await this.names.tracked(mg, tenantId);
    const house: Array<{ id: string }> = await mg.query(`SELECT id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND in_house`, [tenantId, ids]);
    const unfollowed = new Set([...house.map(({ id }) => id), ...await followingNothing(mg, tenantId)]);
    const placed = new Map(assignments.map((item) => [item.rows, item.state]));
    return groups.flatMap((group): SoftwareGroup[] => {
      const { host, target, installations } = group;
      if (!isApplication(target)) return [];
      const id = target.kind === 'application' ? target.id : null;
      if (id && !readable.has(id)) return [];
      const state = placed.get(installations);
      if (state && state !== 'write' && state !== 'assigned' && !installations.some((row) => row.link_id)) return [];
      const own = tracked.find(({ application_id }) => application_id === id);
      if (!own && (decided || (id && unfollowed.has(id)))) return [];
      const product = productFor(installations);
      const software = own ?? tracked.find((row) => isProduct(row, product));
      return [{ host, installations, target: software ? { kind: 'technology', id: software.id } : product, of: { target, attach: !own } }];
    });
  }

  /** What becomes of each technology on each machine, the connections first (`planGroup`). */
  private async planned(mg: EntityManager, tenantId: string, software: readonly SoftwareGroup[], names: State['names'], removed: ReadonlySet<string>, decided?: boolean, taken?: Taken): Promise<Group[]> {
    const links = await this.links(mg, tenantId, software);
    for (const group of software) {
      const versions = names.get(productKey(group))?.versions;
      if (versions && group.host.asset_id) renamedVersions({ versions, installations: group.installations, links: links.get(`${group.host.asset_id}|${productKey(group)}`) ?? [] });
    }
    const beside = await this.readBeside(mg, tenantId, software, links);
    return software.map((group): Group => {
      const key = `${hostKey(group.host)}|${productKey(group)}`;
      const own = links.get(key) ?? [];
      const versions = names.get(productKey(group))?.versions ?? [];
      const given: PlanGroup = { source: group.host.source, versions, installations: group.installations, links: own, removed: removed.has(groupWrittenFor(group)), beside: beside(group), decided };
      const plan = (group.target.kind === 'technology' && taken?.has(softwareKey(group.host.id, group.target.id)) ? takeOver(given) : null) ?? planGroup(given);
      // What it writes speaks for the record: another source that knows the server finds it there.
      for (const write of plan.writes) if (!write.link_id) write.planned_id = `new:${group.host.id}:${productKey(group)}:${write.label ?? ''}`;
      const changed = new Set(plan.writes.map((write) => write.link_id));
      const filled = new Map(plan.fills.map((fill) => [fill.link_id, fill.number]));
      links.set(key, [...own.filter(({ id }) => !changed.has(id)).map((link) => (filled.has(link.id) ? { ...link, installed_version: filled.get(link.id)!, source_ref: group.host.source, filled: filled.get(link.id)! } : link)), ...plan.writes.map((write): PlanLink => {
        const version = versions.find(({ label }) => label === write.label);
        return {
          id: write.link_id ?? write.planned_id!, technology_version_id: write.version_id, label: write.label, cpe_version: version?.cpe_version ?? null, build_prefixes: version?.build_prefixes ?? null,
          installed_version: write.installed_version, source: INVENTORY_LINK_SOURCE, source_ref: group.host.source,
        };
      })]);
      return { ...group, links: own, plan, given };
    });
  }

  /** What the other inventories read of a technology on a record they have, or take on Apply, where somebody's link waits for its number, in this application or out of it. */
  private async readBeside(mg: EntityManager, tenantId: string, software: readonly SoftwareGroup[], links: ReadonlyMap<string, readonly PlanLink[]>): Promise<(group: SoftwareGroup) => PlanInstallation[]> {
    const keyOf = (group: SoftwareGroup) => `${hostKey(group.host)}|${productKey(group)}`;
    const open = software.filter((group) => links.get(keyOf(group))?.some((link) => link.source !== INVENTORY_LINK_SOURCE && !link.installed_version));
    if (open.length === 0) return () => [];
    const pairs = Array.from(new Map(open.map((group) => [keyOf(group), [group.host.asset_id!, (group.target as { id: string }).id]])).values());
    const others = await withoutNestedLoops<Array<PlanInstallation & { key: string }>>(mg,
      `SELECT i.id, i.host_id, i.version, i.link_id, i.applied_version, s.name AS software_name, s.package_format, w.asset_id || '|technology:' || s.technology_id AS key
         FROM unnest($2::uuid[], $3::uuid[]) AS w(asset_id, technology_id)
         JOIN asset_external_links h ON h.tenant_id = $1 AND ${RECORD} = w.asset_id AND h.observed IS NOT NULL
         JOIN ${FOLLOWED('$1')} s ON s.technology_id = w.technology_id
         JOIN inventory_installations i ON i.tenant_id = $1 AND i.host_id = h.id AND i.software_id = s.id AND i.missing_since IS NULL`,
      [tenantId, pairs.map(([asset]) => asset), pairs.map(([, technology]) => technology)],
    );
    return (group) => {
      const own = new Set(group.installations.map(({ id }) => id));
      const read = [...others.filter(({ key }) => key === keyOf(group)), ...software.filter((other) => keyOf(other) === keyOf(group)).flatMap(({ installations }) => installations)];
      return Array.from(new Map(read.filter(({ id }) => !own.has(id)).map((row) => [row.id, row])).values());
    };
  }

  /**
   * The exact numbers Apply would write on the links of others, by software, with their installations: the lists show
   * them. Only the technologies of the records that have such a link are planned.
   */
  async numbersToFill({ manager: mg, tenantId }: InventoryOpts, source?: InventorySource | null): Promise<Map<string, Array<{ id: string; host_id: string; number: string }>>> {
    const rows = await withoutNestedLoops<Array<InstallationRow & { technology_id: string }>>(mg,
      `SELECT i.id, i.host_id, i.software_id, i.version, i.link_id, i.assignment_id, i.applied_version, ${leftLinkSql('i')} AS left_link, s.name AS software_name, s.package_format, s.target, s.target AS stored, s.technology_id
         FROM asset_external_links h
         JOIN asset_technologies at ON at.tenant_id = h.tenant_id AND at.source <> '${INVENTORY_LINK_SOURCE}' AND at.technology_version_id IS NOT NULL AND (at.installed_version IS NULL OR ${numberFromInventorySql('at')})
              AND at.asset_id = ${RECORD}
         JOIN ${FOLLOWED('$1')} s ON s.technology_id = at.technology_id
         JOIN inventory_installations i ON i.tenant_id = h.tenant_id AND i.host_id = h.id AND i.software_id = s.id AND i.missing_since IS NULL
        WHERE h.tenant_id = $1 AND h.observed IS NOT NULL AND ($2::text IS NULL OR h.source = $2)
        GROUP BY i.id, s.id, s.name, s.package_format, s.target, s.technology_id, s.software_key ORDER BY i.host_id, s.software_key, i.version`,
      [tenantId, source ?? null],
    );
    if (rows.length === 0) return new Map();
    const hosts = new Map((await this.hosts(mg, tenantId, { server_ids: Array.from(new Set(rows.map(({ host_id }) => host_id))) })).map((host) => [host.id, host]));
    const software = groupsOf(rows, hosts).sort((a, b) => connectionsFirst(a.host, b.host)).map(({ target, ...group }): SoftwareGroup => (
      isApplication(target) ? { ...group, target: { kind: 'technology', id: (group.installations[0] as (typeof rows)[number]).technology_id }, of: { target, attach: false } } : { ...group, target }));
    const names = await this.targets(mg, tenantId, software, new Map());
    const found = new Map<string, Array<{ id: string; host_id: string; number: string }>>();
    for (const { plan, installations } of await this.planned(mg, tenantId, software, names, new Set())) {
      for (const { number, installations: ids } of plan.fills) {
        for (const { id, host_id, software_id } of installations.filter((row) => ids.includes(row.id))) found.set(software_id, [...(found.get(software_id) ?? []), { id, host_id, number }]);
      }
    }
    return found;
  }

  /** The numbers the machines of these records filled, by link (`filledNumber`). */
  private async filled(mg: EntityManager, tenantId: string, assets: readonly string[]): Promise<Map<string, string>> {
    const rows: Array<{ filled: string[] }> = await mg.query(
      `SELECT proposal->'filled' AS filled FROM asset_external_links WHERE tenant_id = $1 AND asset_id = ANY($2::uuid[]) AND jsonb_typeof(proposal->'filled') = 'array' ORDER BY updated_at, id`, [tenantId, assets],
    );
    return filledNumbers(rows.flatMap(({ filled }) => filled));
  }

  /** The machines that have their record, or get one on Apply. */
  private hosts(mg: EntityManager, tenantId: string, { server_ids, source, decided }: ApplyScope): Promise<HostRow[]> {
    return withoutNestedLoops<HostRow[]>(mg,
      `SELECT h.id, h.source, COALESCE(h.external_name, h.external_id) AS name, h.state, h.observed, h.proposal, a.id AS asset_id, a.name AS asset_name,
              a.asset_reference, COALESCE(a.environment, h.proposal->'asset'->>'environment') AS environment, a.is_cluster, h.candidate_asset_ids, h.system_asset_id
         FROM asset_external_links h
         LEFT JOIN assets a ON a.tenant_id = h.tenant_id
              AND a.id = CASE WHEN h.state = 'linked' THEN h.asset_id WHEN h.proposal->>'action' = 'link' THEN (h.proposal->>'asset_id')::uuid END
        WHERE h.tenant_id = $1 AND h.observed IS NOT NULL AND ($2::uuid[] IS NULL OR h.id = ANY($2::uuid[])) AND ($3::text IS NULL OR h.source = $3) AND (NOT $4 OR h.state = 'linked')
          AND ((h.state = 'linked' AND a.id IS NOT NULL)
            OR (h.state = 'ambiguous' AND (h.proposal->>'action' = 'create' OR (h.proposal->>'action' = 'link' AND a.id IS NOT NULL))))
        ORDER BY lower(h.external_name), h.id`,
      [tenantId, server_ids ?? null, source ?? null, !!decided],
    );
  }

  /** The new records a person asked for that exist by now, or that another source of this application creates too (`placeNewServers`). */
  private async placeNew(mg: EntityManager, tenantId: string, hosts: readonly HostRow[]): Promise<Array<Omit<Doubt, 'installations'>>> {
    const created = new Map(hosts.filter((host) => fresh(host) && host.proposal.action === 'create').map((host) => [host.id, host]));
    if (created.size === 0) return [];
    const { index, assets } = await this.names.servers(mg, tenantId);
    const held: Array<{ key: string }> = await mg.query(
      `SELECT source || '|' || COALESCE(asset_id::text, proposal->>'asset_id') AS key FROM asset_external_links
        WHERE tenant_id = $1 AND observed IS NOT NULL AND (asset_id IS NOT NULL OR proposal->>'action' = 'link')`,
      [tenantId],
    );
    const placed = placeNewServers(Array.from(created.values(), (host) => ({ id: host.id, source: host.source, observed: host.observed, seen: host.candidate_asset_ids })), index, assets, new Set(held.map(({ key }) => key)));
    const joined = Array.from(placed.values()).flatMap((to) => (to.action === 'link' && !created.has(to.assetId) ? [to.assetId] : []));
    const records: Array<Pick<HostRow, 'asset_id' | 'asset_name' | 'asset_reference' | 'environment' | 'is_cluster'>> = joined.length === 0 ? [] : await mg.query(
      `SELECT id AS asset_id, name AS asset_name, asset_reference, environment, is_cluster FROM assets WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, joined],
    );
    const doubts: Array<Omit<Doubt, 'installations'>> = [];
    for (const [id, to] of placed) {
      const host = created.get(id)!;
      if (to.action === 'ask') doubts.push({ host, reason: to.reason, candidates: to.candidates });
      if (to.action !== 'link') continue;
      const first = created.get(to.assetId);
      Object.assign(host, first ? { same_as: first, environment: first.environment } : records.find((record) => record.asset_id === to.assetId));
      host.proposal = { by: 'rule', reason: to.reason, action: 'link', asset_id: to.assetId };
    }
    return doubts;
  }

  /** The name and the versions of what the software becomes. */
  private async targets(mg: EntityManager, tenantId: string, groups: readonly SoftwareGroup[], completed: ReadonlyMap<string, string>): Promise<State['names']> {
    const found: State['names'] = new Map();
    const targets = groups.map(({ target }) => target);
    const keys = Array.from(new Set([...completed.values(), ...targets.flatMap((target) => (target.kind === 'catalog' ? [target.key] : []))]));
    const products = keys.length > 0 ? await this.catalog.effectiveProducts(mg, keys) : new Map();
    const ofCatalog = (key: string | undefined): PlanVersion[] => (key ? products.get(key)?.versions ?? [] : [])
      .map((version: { label: string; cpe_version: string | null; build_prefixes?: string[] | null }) => ({ id: null, label: version.label, cpe_version: version.cpe_version ?? null, build_prefixes: version.build_prefixes ?? null }));
    const technologies = Array.from(new Set(targets.flatMap((target) => (target.kind === 'technology' ? [target.id] : []))));
    if (technologies.length > 0) {
      const rows: Array<{ id: string; kind: SoftwareKind; item_number: number; name: string; versions: PlanVersion[] }> = await mg.query(
        `SELECT t.id, t.kind, t.item_number, t.name, COALESCE((
                  SELECT jsonb_agg(jsonb_build_object('id', v.id, 'label', v.label, 'cpe_version', v.cpe_version, 'build_prefixes', v.build_prefixes) ORDER BY v.id)
                    FROM technology_versions v WHERE v.tenant_id = t.tenant_id AND v.technology_id = t.id), '[]'::jsonb) AS versions
           FROM technologies t WHERE t.tenant_id = $1 AND t.id = ANY($2::uuid[])${everyKind('the software of an application has versions too')}`,
        [tenantId, technologies],
      );
      for (const row of rows) {
        const added = ofCatalog(completed.get(row.id)).filter(({ label }) => !row.versions.some((version) => version.label.toLowerCase() === label.toLowerCase()));
        found.set(`technology:${row.id}`, { reference: softwareReference(row.kind, row.item_number), name: row.name, versions: [...row.versions, ...added] });
      }
    }
    for (const group of groups) {
      const { target } = group;
      if (target.kind === 'technology' || isApplication(target) || found.has(productKey(group))) continue;
      found.set(productKey(group), { reference: null, name: target.name, versions: target.kind === 'catalog' ? ofCatalog(target.key) : [] });
    }
    return found;
  }

  private async links(mg: EntityManager, tenantId: string, groups: ReadonlyArray<{ host: HostRow; target: SoftwareTarget }>): Promise<Map<string, PlanLink[]>> {
    const assets = Array.from(new Set(groups.flatMap(({ host }) => (host.asset_id ? [host.asset_id] : []))));
    const technologies = Array.from(new Set(groups.flatMap(({ target }) => (target.kind === 'technology' ? [target.id] : []))));
    if (assets.length === 0 || technologies.length === 0) return new Map();
    const rows: Array<PlanLink & { asset_id: string; technology_id: string }> = await mg.query(
      `SELECT at.id, at.asset_id, at.technology_id, at.technology_version_id, v.label, v.cpe_version, v.build_prefixes, at.installed_version, at.source, at.source_ref
         FROM asset_technologies at
         LEFT JOIN technology_versions v ON v.tenant_id = at.tenant_id AND v.id = at.technology_version_id
        WHERE at.tenant_id = $1 AND at.asset_id = ANY($2::uuid[]) AND at.technology_id = ANY($3::uuid[])
        ORDER BY at.created_at, at.id`,
      [tenantId, assets, technologies],
    );
    const filled = await this.filled(mg, tenantId, assets);
    const found = new Map<string, PlanLink[]>();
    for (const row of rows) {
      row.filled = filled.get(row.id) ?? null;
      const key = `${row.asset_id}|technology:${row.technology_id}`;
      const list = found.get(key);
      if (list) list.push(row);
      else found.set(key, [row]);
    }
    return found;
  }

  /** What GLPI says of the records besides their software. Netbox's word is the record's own: nothing is filled there. */
  private async fields(mg: EntityManager, tenantId: string, hosts: readonly HostRow[], taken?: Taken): Promise<Fields[]> {
    const known = hosts.filter((host) => host.source === 'glpi' && host.asset_id && !host.is_cluster && !host.same_as);
    const records = await serverRecords(mg, tenantId, known.map((host) => host.asset_id!));
    const sites = known.length > 0 ? await sitesOf(mg, tenantId, 'glpi') : null;
    return known.map((host) => {
      const record = records.get(host.asset_id!)!;
      const filled = new Set<string>(host.proposal.filled ?? []);
      const differs = fieldDifferences(host.observed, record, sites!.of);
      const fills = record.in_netbox ? {} : Object.fromEntries(Object.entries(emptyFields(host.observed, record)).filter(([field]) => !filled.has(field)));
      return { host, asset_id: record.id, fills, differs, record, taken: record.in_netbox ? [] : differs.filter(({ field }) => taken?.has(fieldKey(field, host.id))) };
    });
  }

  /** The operating system each machine says, against the one its record has. */
  private async systems(mg: EntityManager, tenantId: string, hosts: readonly HostRow[], decided = false, taken?: Taken): Promise<System[]> {
    const known = new Map<string, SystemRead | null>();
    const read: Array<SystemRead & { host: HostRow }> = [];
    for (const host of hosts) {
      if (host.is_cluster) continue;
      const key = JSON.stringify([host.observed.os.name, host.observed.os.version, host.observed.os.build]);
      if (!known.has(key)) known.set(key, await readSystem(this.operatingSystems, mg, tenantId, host.observed.os));
      const system = known.get(key);
      if (system) read.push({ host, ...system });
    }
    // The operating system of the record, or one a person linked without saying that it is.
    const marks: Array<Omit<Mark, 'label' | 'technology'> & { id: string; name: string }> = await mg.query(
      `SELECT DISTINCT ON (at.asset_id) at.asset_id, at.id, at.technology_id, at.technology_version_id, t.name, v.label AS version, at.installed_version, at.source, at.source_ref
         FROM asset_technologies at
         JOIN technologies t ON t.tenant_id = at.tenant_id AND t.id = at.technology_id${kindAnd('t', ['technology'])}
         LEFT JOIN technology_versions v ON v.tenant_id = at.tenant_id AND v.id = at.technology_version_id
        WHERE at.tenant_id = $1 AND at.asset_id = ANY($2::uuid[]) AND (at.is_operating_system OR (t.family = 'operating_system' AND at.source <> '${INVENTORY_LINK_SOURCE}'))
        ORDER BY at.asset_id, at.is_operating_system DESC, at.created_at, at.id`,
      [tenantId, read.flatMap(({ host }) => (host.asset_id ? [host.asset_id] : []))],
    );
    const filled = await this.filled(mg, tenantId, marks.map(({ asset_id }) => asset_id));
    const byAsset = new Map(marks.map(({ name, ...row }): [string, Mark] => [row.asset_id, { ...row, label: operatingSystemLabel(name, row.version), technology: name, filled: filled.get(row.id) ?? null }]));
    const beside = await this.systemsBeside(mg, tenantId, read, marks.filter(({ source, installed_version }) => source !== INVENTORY_LINK_SOURCE && !installed_version).map(({ asset_id }) => asset_id));
    const once: Array<{ id: string }> = await mg.query(`SELECT DISTINCT system_asset_id AS id FROM asset_external_links WHERE tenant_id = $1 AND system_asset_id IS NOT NULL`, [tenantId]);
    const written = new Set(once.map(({ id }) => id));
    const [{ glpi }]: Array<{ glpi: boolean }> = await mg.query(`SELECT ${glpiReadSql('$1')} AS glpi`, [tenantId]);
    const speaks = (host: HostRow, current: { source: string; source_ref: string | null }) => speaksFor(host.source, current) || (!!taken?.has(systemKey(host.id)) && isPersons(current)) || (host.source === 'glpi' && current.source === 'netbox' && glpi);
    // The number of the record, as an inventory writes it: a person types the build of a Windows with or without its `10.0`, and that of an ESXi as its console shows it.
    const ownNumber = ({ installed_version }: Mark) => publishedNumber(installed_version ?? '', ['o:microsoft:windows', 'o:vmware:esxi']);
    const numberOf = (said: SystemRead, current: Mark) => {
      const system = besideRecord(said, current);
      if (!current.version || !system.installed_version || !sameSystem(this.operatingSystems, system, current) || !saysMore(system.installed_version, current.version)) return null;
      return lessPrecise(system.installed_version, ownNumber(current)) ? null : system.installed_version;
    };
    // A person who typed one of the two has answered.
    const contradicts = (system: SystemRead, current: Mark) => !!system.numbers && !!current.id && (current.source === INVENTORY_LINK_SOURCE || numberFromInventory(current) || !system.numbers.includes(ownNumber(current)));
    // Of two inventories on one machine, the one that reads the exact number holds it: the other neither takes the link nor hides what it says.
    const saysNumber = (system: SystemRead, current: Mark) => current.source === INVENTORY_LINK_SOURCE && !!system.installed_version && (!current.installed_version || lessPrecise(current.installed_version, system.installed_version));
    return read.map(({ host, ...said }): System => {
      const key = hostKey(host);
      const current = byAsset.get(key) ?? null;
      const system = besideRecord(said, current);
      const same = !!current && sameSystem(this.operatingSystems, system, current);
      if (current && same && !speaks(host, current) && !saysNumber(system, current)) {
        const number = numberOf(said, current);
        const base = { host, label: current.label, installed_version: current.installed_version, current };
        if (contradicts(system, current)) return { ...base, state: 'contested', numbers: system.numbers };
        if (!number) return { ...base, state: 'unchanged' };
        const others = (beside.get(key) ?? []).filter((other) => other.host_id !== host.id).flatMap((other) => numberOf(other, current) ?? []);
        const answer = numberFor({ source: host.source, decided }, current, [{ number, own: true }, ...others.map((other) => ({ number: other, own: false }))]);
        if (answer && 'number' in answer) {
          byAsset.set(key, { ...current, installed_version: answer.number, source_ref: host.source, filled: answer.number });
          return { ...base, installed_version: answer.number, state: 'fill' };
        }
        if (answer && 'numbers' in answer) return { ...base, state: 'contested', numbers: answer.numbers };
        const follows = numberFromInventory(current) && current.filled && speaksFor(host.source, { source: INVENTORY_LINK_SOURCE, source_ref: current.source_ref });
        const differs = !!answer || (!!current.installed_version && !follows && ![current.installed_version, `10.0.${current.installed_version}`, ownNumber(current)].includes(number));
        return { ...base, installed_version: differs ? number : current.installed_version, state: differs ? 'differs' : 'unchanged' };
      }
      // The record keeps the name it has for the same system, and a number the source does not give.
      const label = same ? current.label : system.label;
      const given = same && ((!system.versioned && label !== system.label) || (!!system.installed_version && lessPrecise(system.installed_version, current.installed_version ?? ''))) ? null : system.installed_version;
      const installed_version = given ?? (same ? current.installed_version : null);
      // One inventory speaks for a record: the one that wrote its operating system, else the first, a connection before a file.
      const outcome = !current ? (written.has(key) && !taken?.has(systemKey(host.id)) ? 'removed' : 'write')
        : !speaks(host, current) && !(same && saysNumber(system, current)) ? 'differs'
          : same && current.installed_version === installed_version && (current.source_ref === host.source || (!given && !!installed_version && current.source === INVENTORY_LINK_SOURCE)) ? 'unchanged' : 'write';
      if (outcome === 'unchanged' && contradicts(system, current!)) return { host, label, installed_version, current, state: 'contested', numbers: system.numbers };
      const state = outcome === 'write' && decided && !system.known ? 'waits' : outcome;
      if (state === 'write') byAsset.set(key, { asset_id: key, label, technology: system.technology, version: null, installed_version, source: INVENTORY_LINK_SOURCE, source_ref: host.source });
      return { host, label, installed_version, current, state, ...(state === 'write' && !same && system.creates ? { creates: { ...system.creates, name: system.technology } } : {}) };
    });
  }

  /** What every machine of these records says of its operating system, in this application or out of it, by record. */
  private async systemsBeside(mg: EntityManager, tenantId: string, read: ReadonlyArray<SystemRead & { host: HostRow }>, assets: readonly string[]): Promise<Map<string, Array<SystemRead & { host_id: string }>>> {
    const found = new Map<string, Array<SystemRead & { host_id: string }>>();
    if (assets.length === 0) return found;
    const add = (key: string, said: SystemRead & { host_id: string }) => found.set(key, [...(found.get(key) ?? []), said]);
    const wanted = new Set(assets);
    for (const { host, ...said } of read) if (wanted.has(hostKey(host))) add(hostKey(host), { ...said, host_id: host.id });
    const others: Array<{ id: string; asset_id: string; os: ObservedHost['os'] }> = await mg.query(
      `SELECT h.id, ${RECORD} AS asset_id, h.observed->'os' AS os FROM asset_external_links h WHERE h.tenant_id = $1 AND ${RECORD} = ANY($2::uuid[]) AND h.observed->'os' IS NOT NULL AND NOT h.id = ANY($3::uuid[]) ORDER BY h.id`,
      [tenantId, assets, read.map(({ host }) => host.id)],
    );
    for (const { id, asset_id, os } of others) {
      const said = await readSystem(this.operatingSystems, mg, tenantId, os);
      if (said) add(asset_id, { ...said, host_id: id });
    }
    return found;
  }

  /** Where an application runs is its deployment: the one a person chooses, or the only one of the server's environment. */
  private async planAssignments(mg: EntityManager, tenantId: string, groups: ReadonlyArray<{ host: HostRow; target: SoftwareTarget; installations: InstallationRow[] }>, rights: ApplicationRights, removed: ReadonlySet<string>, taken?: Taken, given?: ReadonlyMap<string, string>): Promise<Assignment[]> {
    if (groups.length === 0) return [];
    const ids = Array.from(new Set(groups.flatMap(({ target }) => (target.kind === 'application' ? [target.id] : []))));
    const readable: { has(id: string): boolean } = rights.write ? await rights.named(ids) : new Set<string>();
    const held: Array<{ id: string; asset_id: string; application_id: string }> = await mg.query(
      `SELECT aa.assignment_id AS id, aa.asset_id, ai.application_id FROM (${effectiveAssignmentsSql({ tenant: '$1', applications: '$2', assets: '$3' })}) aa
         JOIN app_instances ai ON ai.tenant_id = aa.tenant_id AND ai.id = aa.app_instance_id ORDER BY aa.inherited, aa.created_at, aa.assignment_id`,
      [tenantId, ids, groups.flatMap(({ host }) => (host.asset_id ? [host.asset_id] : []))],
    );
    const instances: Array<{ id: string; application_id: string; environment: string }> = await mg.query(
      `SELECT id, application_id, environment FROM app_instances
        WHERE tenant_id = $1 AND application_id = ANY($2::uuid[]) AND status = 'enabled' AND lifecycle <> 'retired' ORDER BY id`,
      [tenantId, ids],
    );
    const labels = await readDeploymentDesignations(mg, tenantId, instances.map(({ id }) => id));
    const offered: Array<DeploymentCompany & { application_id: string }> = await mg.query(
      `SELECT l.application_id, c.id, c.name FROM application_companies l JOIN companies c ON c.tenant_id = l.tenant_id AND c.id = l.company_id
        WHERE l.tenant_id = $1 AND l.application_id = ANY($2::uuid[]) ORDER BY lower(c.name), c.id`,
      [tenantId, ids],
    );
    /** What each application offers a server, once for all of them. */
    const offers = new Map(ids.map((application) => {
      const in_service = deploymentRefs(labels, instances.flatMap((row) => (row.application_id === application ? [row.id] : [])));
      const new_in = ENVIRONMENTS.filter((environment) => !in_service.some((row) => row.environment === environment));
      return [application, { in_service, new_in, companies: offered.flatMap(({ application_id, id, name }) => (application_id === application ? [{ id, name }] : [])) }] as const;
    }));
    const written = new Map<string, Assignment>();
    return groups.flatMap(({ host, target, installations }): Assignment[] => {
      const application_id = target.kind === 'application' ? target.id : null;
      const waiting = installations.filter((row) => !row.assignment_id).map(({ id }) => id);
      const base = { host, application_id, rows: installations, installations: waiting, readable: !!application_id && readable.has(application_id) };
      if (waiting.length === 0) return [];
      if (target.kind === 'new_application') {
        const key = `${hostKey(host)}|${targetKey(target)}`;
        const item: Assignment = { ...base, created: target, creates: { environment: host.environment! }, state: !rights.write ? 'withheld' : written.has(key) ? 'assigned' : 'write', same_as: written.get(key) };
        if (!item.same_as) written.set(key, item);
        return [item];
      }
      const answered = softwareKey(host.id, application_id!);
      const wanted = !!taken?.has(answered);
      const offer = offers.get(application_id!)!;
      const own = offer.in_service.filter((row) => row.environment === host.environment);
      const existing = held.find((row) => row.asset_id === host.asset_id && row.application_id === application_id);
      // Taken off by a person: put back or not, it is their answer, and no place of its own.
      const off = !existing && removed.has(writtenFor(host, target));
      if (off && !wanted) return [{ ...base, state: 'removed', settled: installations.every((row) => row.applied_version != null), ...(base.readable ? { deployments: choicesOf(host, offer) } : {}) }];
      if (!readable.has(application_id!)) return [{ ...base, state: 'withheld' }];
      if (existing) return [{ ...base, state: 'assigned', assignment_id: existing.id }];
      const key = `${hostKey(host)}|${application_id}`;
      if (written.has(key)) return [{ ...base, state: 'assigned', same_as: written.get(key) }];
      const choice = given?.has(answered) ? { id: given.get(answered)! } : taken?.get(answered);
      // An application a person asked to create, and somebody created since: it still gets its deployment.
      const proposed = own.length === 1 ? { id: own[0].id }
        : own.length === 0 && installations.some(({ stored }) => stored.kind === 'new_application') ? { environment: host.environment! } : null;
      const chosen = (choice && deploymentToday(choice, offer)) ?? proposed;
      if (!chosen) return [{ ...base, state: own.length === 0 ? 'no_deployment' : 'several_deployments', deployments: choicesOf(host, offer) }];
      const item: Assignment = {
        ...base, state: 'write', proposed: !!proposed && !off, deployments: { ...offer, environment: host.environment, chosen },
        ...('id' in chosen ? { instance_id: chosen.id, deployment: offer.in_service.find(({ id }) => id === chosen.id)! } : { creates: chosen }),
      };
      written.set(key, item);
      return [item];
    });
  }

  /** Where the servers go that no question is asked about, by application and deployment. */
  private placements(assignments: readonly Assignment[]): Placement[] {
    const found = new Map<string, Placement>();
    for (const { state, proposed, application_id, deployments, host } of assignments) {
      if (state !== 'write' || !proposed) continue;
      const { chosen, in_service, new_in, companies } = deployments!;
      const placement = found.get(application_id!) ?? { application: { kind: 'application', id: application_id! }, in_service, new_in, companies, groups: [] };
      const same = placement.groups.find((group) => choiceKey(group.chosen) === choiceKey(chosen!));
      const group = same ?? { chosen: chosen!, servers: 0, items: [] };
      if (!same) placement.groups.push(group);
      group.servers += 1;
      group.items.push(assetOf(host)?.name ?? host.name);
      found.set(application_id!, placement);
    }
    // In the order of the deployments, the new ones last.
    const rank = ({ in_service }: Placement, { chosen }: Placement['groups'][number]) => ('id' in chosen ? in_service.findIndex(({ id }) => id === chosen.id) : in_service.length);
    return Array.from(found.values(), (placement) => ({
      ...placement,
      groups: placement.groups.sort((a, b) => rank(placement, a) - rank(placement, b) || (choiceKey(a.chosen) < choiceKey(b.chosen) ? -1 : 1))
        .map((group) => ({ ...group, items: group.items.sort((a, b) => a.localeCompare(b)).slice(0, PLACED_ITEMS) })),
    }));
  }

  /** What the person reads before Apply, and the report after it. Applications by their id: the reader's rights name them. */
  private async describe(state: State, scope: ApplyScope, { manager: mg, tenantId }: InventoryOpts, rights: ApplicationRights) {
    const linked = state.hosts.filter(fresh);
    const created: Record<RecordKind, Map<string, { target: SoftwareTarget; servers: Set<string> }>> = { technology: new Map(), utility: new Map() };
    const versions = new Map<string, { technology: string; label: string }>();
    const links = { created: 0, updated: 0, removed: state.drops.length, unchanged: 0 };
    const items: Record<'create' | 'update', LinkItem[]> = { create: [], update: [] };
    for (const group of state.groups) {
      const { host, target, plan, links: own } = group;
      const key = productKey(group);
      // The software of an application is said with the application.
      const kind = group.of ? null : createdKind(target);
      if (kind) {
        const entry = created[kind].get(key) ?? { target, servers: new Set<string>() };
        entry.servers.add(host.id);
        created[kind].set(key, entry);
      }
      for (const write of plan.writes) {
        const link = own.find(({ id }) => id === write.link_id);
        const known = state.names.get(key)!;
        const action = !link ? 'create' : rewrites(host.source, write.version_id, write.installed_version, link) ? 'update' : null;
        if (!action) links.unchanged += 1;
        else {
          links[`${action}d`] += 1;
          if (items[action].length < ITEMS) items[action].push({ action, technology: known.name, version: write.installed_version ?? write.label, server: assetOf(host)?.name ?? host.name });
        }
        if (write.label && !known.versions.some(({ label }) => label.toLowerCase() === write.label!.toLowerCase())) versions.set(`${key}|${write.label.toLowerCase()}`, { technology: known.name, label: write.label });
      }
      for (const { number } of plan.fills) {
        links.updated += 1;
        if (items.update.length < ITEMS) items.update.push({ action: 'update', technology: state.names.get(key)!.name, version: number, server: assetOf(host)?.name ?? host.name });
      }
      links.unchanged += plan.unchanged + plan.held.length - plan.fills.reduce((sum, { installations }) => sum + installations.length, 0);
    }
    const written = state.systems.filter((system) => system.state === 'write' || system.state === 'fill');
    const newSystems = await this.newSystems(mg, tenantId, written);
    /** The technologies only an operating system adds, among those created. */
    const ofSystems: typeof created.technology = new Map();
    for (const { host, target, name, version } of newSystems) {
      if (target) {
        // A software of this name makes the same record.
        const same = [...created.technology.values(), ...created.utility.values()].find((entry) => 'name' in entry.target && entry.target.name.toLowerCase() === target.name.toLowerCase());
        const entry = same ?? { target, servers: new Set<string>() };
        entry.servers.add(host.id);
        if (!same) for (const added of [created.technology, ofSystems]) added.set(targetKey(target), entry);
      }
      if (version) versions.set(`system:${name}|${version}`.toLowerCase(), { technology: name, label: version });
    }
    const records = (of: (fields: Fields) => string[]) => {
      const changed = state.fields.filter((item) => of(item).length > 0);
      return { servers: changed.length, items: changed.slice(0, ITEMS).map((item) => ({ id: item.host.id, name: item.host.name, asset: assetOf(item.host), fields: of(item) })) };
    };
    const assigned = state.assignments.filter((item) => item.state === 'write');
    const shown = (item: Assignment) => item.created ?? { kind: 'application' as const, id: item.application_id! };
    const applications = new Map(assigned.flatMap(({ created: made }) => (made ? [[targetKey(made), made] as const] : [])));
    const deployments = new Map(assigned.flatMap((item) => (item.creates ? [[`${targetKey(shown(item))}|${deploymentIdentity(item.creates)}`, { application: shown(item), environment: item.creates.environment, deployment_name: item.creates.name ?? null }] as const] : [])));
    const digest = createHash('sha256').update(JSON.stringify([
      linked.map((host) => [host.id, host.proposal.action, host.proposal.asset_id ?? [host.name, host.proposal.asset]]),
      state.doubts.map(({ host, reason, candidates }) => [host.id, reason, candidates]),
      state.groups.map(({ plan, ...group }) => [group.host.id, productKey(group), createdKind(group.target), group.of ? [targetKey(group.of.target), group.of.attach] : null, plan.writes.map((write) => [write.link_id, write.label, write.installed_version]), plan.fills.map((fill) => [fill.link_id, fill.number])]),
      written.map((system) => [system.host.id, system.label, system.installed_version]),
      newSystems.map(({ host, target, version }) => [host.id, target && targetKey(target), version]),
      state.fields.filter(toFill).map(({ host, fills, taken }) => [host.id, fills, taken]),
      assigned.map((item) => [item.host.id, item.instance_id ?? [targetKey(shown(item)), deploymentIdentity(item.creates!)]]),
      state.drops.map(({ id }) => id),
      state.retired.map(({ host_id }) => host_id),
      state.identified.map(({ id, product }) => [id, targetKey(product)]),
    ])).digest('hex');
    const [waiting] = await withoutNestedLoops<Array<{ software: number; servers: number; installations: number }>>(mg,
      `WITH held AS (
         SELECT i.software_id, i.host_id, s.state = 'to_decide' OR (s.target_kind = 'technology' AND s.technology_id IS NULL) OR (s.target_kind = 'application' AND s.application_id IS NULL) AS asked,
                (h.state = 'linked' AND h.asset_id IS NOT NULL OR h.proposal->>'action' IN ('link', 'create')) IS NOT TRUE AS unplaced
           FROM inventory_installations i
           JOIN inventory_software s ON s.tenant_id = i.tenant_id AND s.id = i.software_id AND s.state <> 'set_aside' AND NOT ${LEFT_UTILITY}
           JOIN asset_external_links h ON h.tenant_id = i.tenant_id AND h.id = i.host_id AND h.state IN ('ambiguous', 'linked') AND ($2::text IS NULL OR h.source = $2)
          WHERE i.tenant_id = $1 AND i.missing_since IS NULL)
       SELECT count(DISTINCT software_id) FILTER (WHERE asked)::int AS software, count(*) FILTER (WHERE asked OR unplaced)::int AS installations,
              (SELECT count(*)::int FROM asset_external_links h WHERE h.tenant_id = $1 AND h.observed IS NOT NULL AND ($2::text IS NULL OR h.source = $2)
                  AND (h.state = 'ambiguous' AND h.proposal->>'action' IS NULL OR h.state = 'linked' AND h.asset_id IS NULL)) AS servers
         FROM held`,
      [tenantId, scope.source ?? null],
    );
    const sites = Array.from(sitesToCreate(state).values(), ({ site }) => site);
    const createdOf = (rows: (typeof created)[RecordKind]) => ({ created: rows.size, items: Array.from(rows.values()).slice(0, ITEMS).map(({ target, servers }) => ({ target, servers: servers.size })) });
    const whole = !scope.software_ids && !scope.server_ids;
    const left = [...this.differencesOf(state), ...(whole ? await this.otherDifferences(mg, tenantId, rights, scope.source) : [])];
    const open = this.answered(left, await keptAnswers(mg, tenantId)).filter(({ kind, answer }) => !answer && kind !== PROPOSED_PLACE);
    return {
      digest,
      locations: { created: sites.length, items: sites.slice(0, ITEMS).map(({ name }) => ({ name })) },
      servers: {
        created: linked.filter((host) => host.proposal.action === 'create').length,
        linked: linked.filter((host) => host.proposal.action === 'link').length,
        asked: state.doubts.length,
        items: linked.slice(0, ITEMS).map((host) => ({ id: host.id, name: host.name, action: host.proposal.action, asset: assetOf(host), same_as: host.same_as ? { id: host.same_as.id, name: host.same_as.name } : null })),
      },
      technologies: createdOf(created.technology),
      utilities: createdOf(created.utility),
      versions: { created: versions.size, items: Array.from(versions.values()).slice(0, ITEMS) },
      links: { ...links, items: [...items.create, ...items.update, ...state.drops.slice(0, ITEMS).map(({ technology, version, asset }): LinkItem => ({ action: 'remove', technology, version, server: asset }))] },
      completed: records(({ fills }) => Object.keys(fills)),
      identified: { records: state.identified.length, items: state.identified.slice(0, ITEMS).map(({ id, kind, reference, name, editor, product }) => ({ id, as: kind, reference, name, product: product.name, editor: editor ? null : product.editor })) },
      updated: records(({ taken }) => taken.map(({ field }) => field)),
      operating_systems: {
        written: written.length, unchanged: state.systems.filter((system) => system.state === 'unchanged').length,
        items: written.slice(0, ITEMS).map(({ host, label, installed_version }) => ({ server: assetOf(host)?.name ?? host.name, system: numbered(label, installed_version) })),
        technologies: createdOf(ofSystems),
      },
      applications: {
        assigned: assigned.length,
        created: applications.size, created_names: Array.from(applications.values(), ({ name }) => name).slice(0, ITEMS),
        deployments: { created: deployments.size, items: Array.from(deployments.values()).slice(0, ITEMS) },
        withheld: state.assignments.filter((item) => item.state === 'withheld').length,
        items: assigned.slice(0, ITEMS).map((item) => ({ application: shown(item), environment: (item.creates ?? item.deployment)?.environment ?? null, deployment_name: (item.creates ?? item.deployment)?.name ?? null, server: { id: item.host.id, name: item.host.name } })),
        placements: this.placements(state.assignments),
      },
      waiting: { ...waiting, servers: waiting.servers + state.doubts.length, installations: waiting.installations + state.doubts.reduce((sum, { installations }) => sum + installations, 0) },
      retired: { servers: state.retired.length, items: state.retired.slice(0, ITEMS).map(({ host_id, asset }) => ({ id: host_id, name: asset.name, asset })) },
      differences: new Set(open.map(({ key }) => key)).size,
    };
  }

  /** The technologies and the versions the operating systems to write add to the workspace. A record typed by hand that its entry of the catalog completes is not a new one. */
  private async newSystems(mg: EntityManager, tenantId: string, systems: readonly System[]): Promise<Array<{ host: HostRow; name: string; target: SoftwareProduct | null; version: string | null }>> {
    const adding = systems.flatMap(({ host, creates }) => (creates?.technology || creates?.version ? [{ host, ...creates }] : []));
    if (adding.length === 0) return [];
    const resolve = await this.names.resolver(mg, tenantId);
    return adding.map(({ host, name, technology, version }) => {
      const entry = technology === 'catalog' ? this.catalog.all().find((product) => product.name === name) : undefined;
      const target: SoftwareProduct | null = !technology ? null : entry ? { kind: 'catalog', key: entry.key, name, editor: entry.editor } : { kind: 'new', name, editor: null };
      return { host, name, target: target && !resolve(target).technology ? target : null, version };
    });
  }

  // ==================== WRITING ====================

  /** Creates the technologies and the utilities the software becomes, once each, and ties the software to them; then the applications, with the software each follows. */
  private async materialize(state: State, opts: InventoryOpts, refused: Refusal[]): Promise<void> {
    const { manager: mg, tenantId } = opts;
    const own = state.groups.filter(({ of }) => !of);
    const rows = own.flatMap(({ installations }) => installations);
    for (const [technologyId, key] of Array.from(state.completed).sort((a, b) => (a[1] < b[1] ? -1 : 1))) {
      const asking = rows.filter(({ stored }) => stored.kind === 'catalog' && stored.key === key);
      const product = asking.map(({ stored }) => productOf(stored)).find(Boolean);
      if (product) await this.attempt(mg, refused, aboutSoftware(asking), async () => (await this.records.record(product, 'technology', null, opts)) === technologyId);
    }
    const made = new Map<string, string | null>();
    const borne = await applicationsBearing(mg, tenantId, own.flatMap(({ target }) => (createdKind(target) && 'name' in target ? [target.name] : [])));
    const chosen = new Set(borne.size === 0 ? [] : (await decidedProducts(mg, tenantId)).flatMap(({ target, decided_as }) => (decided_as === 'person' && createdKind(target) ? [targetKey(target)] : [])));
    for (const group of [...own].sort((a, b) => (productKey(a) < productKey(b) ? -1 : 1))) {
      const [key, kind, product] = [productKey(group), createdKind(group.target), productOf(group.target)];
      if (!kind || !product || made.has(key)) continue;
      const asking = rows.filter((row) => targetKey(row.target) === key);
      if (borne.has(foldKey(product.name)) && !chosen.has(key)) {
        refused.push(...aboutSoftware(asking).map((row) => ({ ...row, code: APPLICATION_NAMED, message: 'An application has this name.' })));
        made.set(key, null);
        continue;
      }
      made.set(key, await this.attempt(mg, refused, aboutSoftware(asking), async () => this.records.record(product, kind, await this.spellings(product, asking, opts), opts)));
    }
    if (refused.length > 0) return;
    const tied = new Map<string, string>();
    for (const group of own) {
      const id = group.target.kind === 'technology' ? group.target.id : made.get(productKey(group))!;
      group.target = { kind: 'technology', id };
      for (const row of group.installations) if (row.stored.kind !== 'technology') tied.set(row.software_id, id);
    }
    if (tied.size > 0) {
      await mg.query(
        `UPDATE inventory_software s SET target_kind = 'technology', technology_id = t.id, target = jsonb_build_object('kind', 'technology', 'id', t.id::text)
           FROM unnest($2::uuid[], $3::uuid[]) AS t(software_id, id) WHERE s.tenant_id = $1 AND s.id = t.software_id`,
        [tenantId, Array.from(tied.keys()), Array.from(tied.values())],
      );
    }
    await this.createApplications(state, opts, refused);
    if (refused.length > 0) return;
    const applications = new Map(state.assignments.flatMap(({ created, application_id }) => (created && application_id ? [[targetKey(created), application_id] as const] : [])));
    const followed = new Map<string, string | null>();
    for (const group of state.groups) {
      const { of, target } = group;
      if (!of?.attach) continue;
      const key = targetKey(of.target);
      const id = of.target.kind === 'application' ? of.target.id : applications.get(key);
      if (!id) continue;
      if (!followed.has(key)) {
        const asking = state.groups.filter((other) => other.of && targetKey(other.of.target) === key).flatMap(({ installations }) => installations);
        const product = productOf(target) ?? productFor(group.installations);
        followed.set(key, await this.attempt(mg, refused, aboutSoftware(asking), async () => this.records.follow(id, product, await this.spellings(product, asking, opts), opts)));
      }
      const software = followed.get(key);
      if (software) group.target = { kind: 'technology', id: software };
    }
  }

  /** Every spelling CVE.org has of a published product; null for another one. */
  private async spellings(product: SoftwareProduct, rows: ReadonlyArray<{ software_id: string }>, { manager: mg, tenantId }: InventoryOpts) {
    return product.kind === 'cve_name' ? this.names.spellings(mg, product, await this.publishersOf(mg, tenantId, rows)) : null;
  }

  /** Creates the applications the software becomes, once each, and the deployments their servers have none of. */
  private async createApplications(state: State, { manager: mg, tenantId, userId = null }: InventoryOpts, refused: Refusal[]): Promise<void> {
    const wanted = new Map<string, Assignment[]>();
    for (const item of state.assignments) {
      if (!item.creates || (item.state !== 'write' && item.state !== 'assigned')) continue;
      const key = item.application_id ?? targetKey(item.created!);
      wanted.set(key, [...(wanted.get(key) ?? []), item]);
    }
    for (const items of wanted.values()) {
      await this.attempt(mg, refused, aboutSoftware(items.flatMap(({ rows }) => rows)), async () => {
        const [{ created, application_id }] = items;
        const id = application_id ?? (await this.applications.create({ name: created!.name, ...(created!.editor ? { editor: created!.editor } : {}) }, userId, { manager: mg })).id as string;
        const made = new Map<string, string>();
        for (const [key, { environment, name, company_ids }] of Array.from(new Map(items.map(({ creates }) => [deploymentIdentity(creates!), creates!]))).sort(([a], [b]) => (a < b ? -1 : 1))) {
          made.set(key, (await this.deployments.create(id, { environment, name, company_ids }, userId, { manager: mg, tenantId })).id);
        }
        for (const item of items) Object.assign(item, { application_id: id, instance_id: made.get(deploymentIdentity(item.creates!)) });
      });
    }
    // The software is that application from now on, whatever name it takes.
    const tied = new Map(state.assignments.flatMap(({ application_id, rows }) => (application_id ? rows.filter(({ stored }) => stored.kind === 'new_application').map(({ software_id }) => [software_id, application_id] as const) : [])));
    if (tied.size > 0) {
      await mg.query(
        `UPDATE inventory_software s SET target_kind = 'application', application_id = t.id, target = jsonb_strip_nulls(jsonb_build_object('kind', 'application', 'id', t.id::text, 'product', s.target->'product'))
           FROM unnest($2::uuid[], $3::uuid[]) AS t(software_id, id) WHERE s.tenant_id = $1 AND s.id = t.software_id`,
        [tenantId, Array.from(tied.keys()), Array.from(tied.values())],
      );
    }
  }

  /** Who publishes the software a technology is created for, as the inventories say it. */
  private async publishersOf(mg: EntityManager, tenantId: string, rows: ReadonlyArray<{ software_id: string }>): Promise<string[]> {
    const found: Array<{ publisher: string }> = await mg.query(
      `SELECT DISTINCT publisher FROM inventory_software WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND publisher IS NOT NULL ORDER BY publisher`,
      [tenantId, Array.from(new Set(rows.map((row) => row.software_id)))],
    );
    return found.map(({ publisher }) => publisher);
  }

  /** Creates the sites a person gave to a place nobody had one for, before the servers that stand there. */
  private async createSites(state: State, opts: InventoryOpts, refused: Refusal[]): Promise<void> {
    const { manager: mg, tenantId, userId = null, audit } = opts;
    const wanted = sitesToCreate(state);
    if (wanted.size === 0) return;
    const created = new Map<string, string>();
    for (const [key, { site, about }] of wanted) {
      const id = await this.attempt(mg, refused, about, async () => (await this.locations.create(site, tenantId, userId, { manager: mg, audit })).id);
      if (id) created.set(key, id);
    }
    if (refused.length > 0) return;
    for (const { proposal } of state.hosts) {
      const site = proposal.asset?.new_location;
      if (site) proposal.asset = onSite(proposal.asset!, { location_id: created.get(siteKey(site))! });
    }
    await placesCreated(mg, tenantId, created);
  }

  /** Gives each machine its record, creating those a person asked for. */
  private async linkServers(state: State, opts: InventoryOpts, refused: Refusal[]): Promise<void> {
    const { manager: mg, tenantId, userId = null, audit } = opts;
    const hosts = state.hosts.filter(fresh);
    if (hosts.length === 0) return;
    for (const host of hosts) {
      if (host.asset_id || host.same_as) continue;
      const { name, serial } = host.observed;
      await this.attempt(mg, refused, [{ kind: 'server', id: host.id, name: host.name }], async () => {
        const asset = await this.assets.create({ ...host.proposal.asset, name, hostname: hostnameOf(host.observed) } as Parameters<AssetsService['create']>[0], tenantId, userId, { manager: mg, tenantId, audit } as Parameters<AssetsService['create']>[3]);
        host.asset_id = asset.id;
        if (usableSerial(serial)) await this.assets.upsertHardwareInfo(asset.id, { serial_number: serial } as Parameters<AssetsService['upsertHardwareInfo']>[1], tenantId, userId, { manager: mg, tenantId } as Parameters<AssetsService['upsertHardwareInfo']>[4]);
      });
    }
    if (refused.length > 0) return;
    for (const host of hosts) if (host.same_as) host.asset_id = host.proposal.asset_id = host.same_as.asset_id!;
    await mg.query(
      `UPDATE asset_external_links h SET state = 'linked', asset_id = w.asset_id, proposal = w.proposal, candidate_asset_ids = '{}', last_synced_at = now(), updated_at = now()
         FROM jsonb_to_recordset($2::jsonb) AS w(id uuid, asset_id uuid, proposal jsonb) WHERE h.tenant_id = $1 AND h.id = w.id`,
      [tenantId, JSON.stringify(hosts.map(({ id, asset_id, proposal }) => ({ id, asset_id, proposal })))],
    );
    await mg.query(
      `UPDATE inventory_installations i SET ${LET_GO}
        WHERE tenant_id = $1 AND host_id = ANY($2::uuid[]) AND (link_id IS NOT NULL OR assignment_id IS NOT NULL OR applied_version IS NOT NULL)`,
      [tenantId, hosts.map(({ id }) => id)],
    );
    // The record leaves the machine that had it and that its source lists no more. What a person took off the record stays off.
    const taken = JSON.stringify(hosts.map(({ id, source, asset_id }) => ({ id, source, asset_id })));
    const before = `jsonb_to_recordset($2::jsonb) AS w(id uuid, source text, asset_id uuid)
         JOIN asset_external_links gone ON gone.tenant_id = $1 AND gone.source = w.source AND gone.asset_id = w.asset_id AND gone.state = 'missing' AND gone.observed IS NOT NULL AND gone.id <> w.id`;
    await mg.query(`UPDATE asset_external_links h SET system_asset_id = w.asset_id FROM ${before} WHERE h.tenant_id = $1 AND h.id = w.id AND gone.system_asset_id = w.asset_id`, [tenantId, taken]);
    await withoutNestedLoops(mg,
      `UPDATE inventory_installations i SET applied_to = m.applied_to
         FROM ${before} JOIN inventory_installations m ON m.tenant_id = $1 AND m.host_id = gone.id AND m.applied_to IS NOT NULL AND m.link_id IS NULL AND (m.assignment_id IS NULL OR m.applied_to LIKE '%${VERSION_WRITTEN}')
        WHERE i.tenant_id = $1 AND i.host_id = w.id AND i.software_id = m.software_id AND (m.applied_to NOT LIKE 'link:%' OR i.applied_to IS NULL)`,
      [tenantId, taken],
    );
    await mg.query(`UPDATE asset_external_links h SET proposal = h.proposal || jsonb_build_object('filled', gone.proposal->'filled') FROM ${before} WHERE h.tenant_id = $1 AND h.id = w.id AND gone.proposal ? 'filled'`, [tenantId, taken]);
    await mg.query(`DELETE FROM asset_external_links WHERE tenant_id = $1 AND id IN (SELECT gone.id FROM ${before})`, [tenantId, taken]);
  }

  /** Machines that are questions again, a person's: their new record may be one that came since, or was refused. Nothing is written for them. */
  private async askAgain(asked: ReadonlyArray<{ host: HostRow; proposal: Proposal; candidates: readonly string[] }>, { manager: mg, tenantId, userId = null, audit }: InventoryOpts): Promise<void> {
    if (asked.length === 0) return;
    await mg.query(
      `UPDATE asset_external_links h SET proposal = w.proposal, candidate_asset_ids = ARRAY(SELECT jsonb_array_elements_text(w.candidates)::uuid), updated_at = now()
         FROM jsonb_to_recordset($2::jsonb) AS w(id uuid, proposal jsonb, candidates jsonb) WHERE h.tenant_id = $1 AND h.id = w.id`,
      [tenantId, JSON.stringify(asked.map(({ host, proposal, candidates }) => ({ id: host.id, proposal, candidates })))],
    );
    await writeAuditLogs(mg, asked.map(({ host, proposal }) => ({
      table: 'inventory_servers', recordId: host.id, action: 'update' as const, userId, ...audit,
      before: auditedServer({ name: host.name, state: 'ready', asset_id: null, proposal: host.proposal }), after: auditedServer({ name: host.name, state: 'to_decide', asset_id: null, proposal }),
    })));
  }

  private async createVersions(state: State, opts: InventoryOpts, refused: Refusal[]): Promise<void> {
    const created = new Map<string, string | null>();
    for (const { target, plan } of state.groups) {
      for (const write of plan.writes) {
        if (!write.label || write.version_id || target.kind !== 'technology') continue;
        const key = `${target.id}|${write.label.toLowerCase()}`;
        if (!created.has(key)) {
          const asking = state.groups.filter((group) => targetKey(group.target) === targetKey(target)).flatMap((group) => {
            const ids = new Set(group.plan.writes.filter(({ label, version_id }) => !version_id && label?.toLowerCase() === write.label!.toLowerCase()).flatMap(({ installations }) => installations));
            return group.installations.filter(({ id }) => ids.has(id));
          });
          created.set(key, await this.attempt(opts.manager, refused, aboutSoftware(asking), () => this.records.version(target.id, write.label!, opts)));
        }
        write.version_id = created.get(key)!;
      }
    }
  }

  private async writeLinks(state: State, opts: InventoryOpts): Promise<void> {
    const { manager: mg, tenantId, userId = null } = opts;
    type Row = LinkWrite & { asset_id: string; technology_id: string; source_ref: string; before: PlanLink | null; applied_to: string };
    const rows = state.groups.flatMap((group) => group.plan.writes.map((write): Row => ({
      ...write, asset_id: group.host.asset_id!, technology_id: (group.target as { id: string }).id, source_ref: group.host.source, before: group.links.find(({ id }) => id === write.link_id) ?? null, applied_to: groupWrittenFor(group),
    })));
    const entries: AuditEntry[] = [];
    const entry = (row: Row, id: string): AuditEntry => {
      const after = { id, asset_id: row.asset_id, technology_version_id: row.version_id, installed_version: row.installed_version, source: INVENTORY_LINK_SOURCE as string, source_ref: row.source_ref };
      const before = row.before && { ...after, source: row.before.source, technology_version_id: row.before.technology_version_id, installed_version: row.before.installed_version, source_ref: row.before.source_ref };
      return { table: 'asset_technologies', recordId: row.technology_id, action: before ? 'update' : 'create', before, after, userId, ...opts.audit };
    };
    const updates = rows.filter((row) => row.link_id && rewrites(row.source_ref, row.version_id, row.installed_version, row.before!));
    if (updates.length > 0) {
      await mg.query(
        `UPDATE asset_technologies at SET technology_version_id = w.version_id, installed_version = w.installed_version, source = '${INVENTORY_LINK_SOURCE}', source_ref = w.source_ref, observed_at = now(), updated_at = now()
           FROM jsonb_to_recordset($2::jsonb) AS w(link_id uuid, version_id uuid, installed_version text, source_ref text) WHERE at.tenant_id = $1 AND at.id = w.link_id`,
        [tenantId, JSON.stringify(updates.map(({ link_id, version_id, installed_version, source_ref }) => ({ link_id, version_id, installed_version, source_ref })))],
      );
      entries.push(...updates.map((row) => entry(row, row.link_id!)));
    }
    const inserts = rows.filter((row) => !row.link_id);
    if (inserts.length > 0) {
      const values = JSON.stringify(inserts.map(({ asset_id, technology_id, version_id, installed_version, source_ref }) => ({ asset_id, technology_id, version_id, installed_version, source_ref })));
      const made: Array<{ id: string }> = await mg.query(
        `INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, installed_version, source, source_ref, observed_at)
         SELECT $1, w.asset_id, w.technology_id, w.version_id, w.installed_version, '${INVENTORY_LINK_SOURCE}', w.source_ref, now()
           FROM jsonb_to_recordset($2::jsonb) AS w(asset_id uuid, technology_id uuid, version_id uuid, installed_version text, source_ref text)
         ON CONFLICT ON CONSTRAINT asset_technologies_key DO NOTHING RETURNING id`,
        [tenantId, values],
      );
      const ids = new Set(made.map(({ id }) => id));
      const stored: Array<{ id: string; asset_id: string; technology_id: string; version_id: string | null }> = await mg.query(
        `SELECT at.id, at.asset_id, at.technology_id, at.technology_version_id AS version_id
           FROM jsonb_to_recordset($2::jsonb) AS w(asset_id uuid, technology_id uuid, version_id uuid)
           JOIN asset_technologies at ON at.tenant_id = $1 AND at.asset_id = w.asset_id AND at.technology_id = w.technology_id AND at.technology_version_id IS NOT DISTINCT FROM w.version_id`,
        [tenantId, values],
      );
      const byKey = new Map(stored.map((row) => [`${row.asset_id}|${row.technology_id}|${row.version_id}`, row]));
      for (const row of inserts) {
        row.link_id = byKey.get(`${row.asset_id}|${row.technology_id}|${row.version_id}`)!.id;
        if (ids.has(row.link_id)) entries.push(entry(row, row.link_id));
      }
    }
    if (entries.length > 0) await this.audit.logMany(entries, { manager: mg });

    const written = new Map(rows.map((row) => [row.planned_id, row.link_id!]));
    const kept = state.groups.flatMap((group) => {
      const { plan, installations } = group;
      const applied_to = groupWrittenFor(group);
      const known = new Map(installations.map((row) => [row.id, row]));
      return [
        ...plan.held.map(({ installation_id: id, link_id }) => ({ id, link_id: written.get(link_id) ?? link_id, applied_to })), ...plan.removed.map((id) => ({ id, link_id: null, applied_to })),
      ].filter(({ id, link_id }) => !isSettled(known.get(id)!, link_id));
    });
    await this.settle(mg, tenantId, [...rows.flatMap((row) => row.installations.map((id) => ({ id, link_id: row.link_id!, applied_to: row.applied_to }))), ...kept]);
  }

  /** Keeps what was written for each installation, or found: the link, the version, and what it is a link to. */
  private async settle(mg: EntityManager, tenantId: string, rows: ReadonlyArray<{ id: string; link_id: string | null; applied_to: string }>): Promise<void> {
    if (rows.length === 0) return;
    await withoutNestedLoops(mg,
      `UPDATE inventory_installations i SET link_id = w.link_id, applied_version = i.version, applied_to = w.applied_to
         FROM unnest($2::uuid[], $3::uuid[], $4::text[]) AS w(id, link_id, applied_to) WHERE i.tenant_id = $1 AND i.id = w.id`,
      [tenantId, rows.map(({ id }) => id), rows.map(({ link_id }) => link_id), rows.map(({ applied_to }) => applied_to)],
    );
  }

  private async writeSystems(state: State, { manager: mg, tenantId, userId, audit }: InventoryOpts, refused: Refusal[]): Promise<void> {
    const resolved = new Map<string, Awaited<ReturnType<OperatingSystemService['resolve']>>>();
    for (const system of state.systems.filter((item) => item.state === 'write').sort((a, b) => (hostKey(a.host) < hostKey(b.host) ? -1 : 1))) {
      const target = await this.attempt(mg, refused, [{ kind: 'operating_system', id: system.host.id, name: system.host.name }], async () => {
        const found = resolved.has(system.label) ? resolved.get(system.label) : await this.operatingSystems.resolve(mg, tenantId, system.label, { create: true, userId, audit });
        if (found) await this.operatingSystems.setOperatingSystem(mg, tenantId, system.host.asset_id!, { ...found, installed_version: system.installed_version }, INVENTORY_LINK_SOURCE, userId, audit, system.host.source);
        return found ?? null;
      });
      if (target) resolved.set(system.label, target);
    }
    // The record had one when the inventory was applied: a person who takes it off does not see it come back, whichever machine of the record goes elsewhere. Netbox takes off its own.
    const known = state.systems.filter(({ host, state: status, current }) => host.system_asset_id !== host.asset_id && (status === 'write' || status === 'removed' || (!!current && (current.source !== INVENTORY_LINK_SOURCE || !!current.source_ref))));
    if (known.length > 0) await mg.query(`UPDATE asset_external_links SET system_asset_id = asset_id WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, known.map(({ host }) => host.id)]);
  }

  /** Writes the exact numbers alone, on the links that still are what they were: the version, the notes and the author stay. Gives the technologies they are of. */
  private async writeNumbers(state: State, { manager: mg, tenantId, userId = null, audit }: InventoryOpts): Promise<Set<string>> {
    const wanted: NumberWrite[] = [
      ...state.groups.flatMap(({ host, plan }) => plan.fills.map(({ link_id, version_id, from, number }) => ({ host, link_id, version_id, from, number }))),
      ...state.systems.filter((system) => system.state === 'fill').map(({ host, current, installed_version }) => ({ host, link_id: current!.id!, version_id: current!.technology_version_id ?? null, from: current!.installed_version, number: installed_version! })),
    ];
    if (wanted.length === 0) return new Set();
    const written: Array<{ id: string; asset_id: string; technology_id: string; technology_version_id: string | null; source: string }> = await mg.query(
      `WITH filled AS (
         UPDATE asset_technologies at SET installed_version = w.number, source_ref = w.source_ref, observed_at = now()
           FROM jsonb_to_recordset($2::jsonb) AS w(link_id uuid, version_id uuid, "from" text, number text, source_ref text)
          WHERE at.tenant_id = $1 AND at.id = w.link_id AND at.source <> '${INVENTORY_LINK_SOURCE}' AND at.technology_version_id IS NOT DISTINCT FROM w.version_id AND at.installed_version IS NOT DISTINCT FROM w."from" AND (w."from" IS NULL OR ${numberFromInventorySql('at')})
         RETURNING at.id, at.asset_id, at.technology_id, at.technology_version_id, at.source)
       SELECT * FROM filled ORDER BY id`,
      [tenantId, JSON.stringify(wanted.map(({ host, link_id, version_id, from, number }) => ({ link_id, version_id, from, number, source_ref: host.source })))],
    );
    const links = new Map(written.map((row) => [row.id, row]));
    const done = wanted.filter(({ link_id }) => links.has(link_id));
    if (done.length === 0) return new Set();
    await this.audit.logMany(done.map(({ host, link_id, from, number }): AuditEntry => {
      const { technology_id, ...link } = links.get(link_id)!;
      return { table: 'asset_technologies', recordId: technology_id, action: 'update', before: { ...link, installed_version: from }, after: { ...link, installed_version: number, source_ref: host.source }, userId, ...audit };
    }), { manager: mg });
    for (const { host, link_id, number } of done) host.proposal = { ...host.proposal, filled: [...withoutNumber(host.proposal.filled ?? [], link_id), filledNumber(link_id, number)] };
    await mg.query(
      `UPDATE asset_external_links h SET proposal = h.proposal || jsonb_build_object('filled', w.filled), updated_at = now()
         FROM jsonb_to_recordset($2::jsonb) AS w(id uuid, filled jsonb) WHERE h.tenant_id = $1 AND h.id = w.id`,
      [tenantId, JSON.stringify(Array.from(new Set(done.map(({ host }) => host)), ({ id, proposal }) => ({ id, filled: proposal.filled })))],
    );
    return new Set(written.map(({ technology_id }) => technology_id));
  }

  /** Empties again the numbers an inventory filled on these links, and forgets them: what they came from is no longer that. A number a person wrote stays, and with `source` one that follows another inventory. */
  async giveNumbersBack(linkIds: readonly string[], { manager: mg, tenantId, userId = null, audit }: InventoryOpts, source?: InventorySource): Promise<void> {
    if (linkIds.length === 0) return;
    const before: Array<{ id: string; asset_id: string; technology_id: string; technology_version_id: string | null; installed_version: string | null; source: string; source_ref: string | null }> = await mg.query(
      `SELECT at.id, at.asset_id, at.technology_id, at.technology_version_id, at.installed_version, at.source, at.source_ref
         FROM asset_technologies at WHERE at.tenant_id = $1 AND at.id = ANY($2::uuid[]) AND ${numberFromInventorySql('at')} AND ($3::text IS NULL OR at.source_ref = $3) ORDER BY at.id FOR UPDATE`, [tenantId, linkIds, source ?? null],
    );
    const filled = await this.filled(mg, tenantId, before.map(({ asset_id }) => asset_id));
    const emptied = before.filter(({ id }) => filled.has(id));
    if (emptied.length === 0) return;
    const ids = emptied.map(({ id }) => id);
    await mg.query(`UPDATE asset_technologies SET installed_version = NULL, source_ref = NULL, observed_at = NULL WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, ids]);
    await mg.query(
      `UPDATE asset_external_links h SET proposal = jsonb_set(h.proposal, '{filled}', COALESCE((
                SELECT jsonb_agg(f ORDER BY n) FROM jsonb_array_elements_text(h.proposal->'filled') WITH ORDINALITY AS e(f, n) WHERE NOT EXISTS (SELECT 1 FROM unnest($3::text[]) AS w(prefix) WHERE starts_with(e.f, w.prefix))), '[]'::jsonb)), updated_at = now()
        WHERE h.tenant_id = $1 AND h.asset_id = ANY($2::uuid[]) AND jsonb_typeof(h.proposal->'filled') = 'array'`,
      [tenantId, emptied.map(({ asset_id }) => asset_id), ids.map((id) => filledNumber(id, ''))],
    );
    await this.audit.logMany(emptied.map(({ technology_id, ...link }): AuditEntry => (
      { table: 'asset_technologies', recordId: technology_id, action: 'update', before: link, after: { ...link, installed_version: null, source_ref: null }, userId, ...audit })), { manager: mg });
    for (const technologyId of new Set(emptied.map(({ technology_id }) => technology_id))) await this.cpeEvents.emit({ manager: mg, tenantId, technologyId, products: [] });
  }

  /** Fills the records. A value a record does not take is left out, and not tried again: it is no question for anybody. */
  private async writeFields(state: State, { manager: mg, tenantId, userId = null, audit }: InventoryOpts, refused: Refusal[]): Promise<void> {
    const waiting = state.fields.filter(toFill);
    if (waiting.length === 0) return;
    const { ipAddressTypes, subnets } = await this.itOps.getSettings(tenantId, { manager: mg });
    for (const { host, asset_id, record, taken, fills: { hostname, address, ...hardware } } of waiting) {
      const update = (body: Record<string, unknown>) => async () => this.assets.update(asset_id, body as Parameters<AssetsService['update']>[1], tenantId, userId, { manager: mg, tenantId, ...audit } as Parameters<AssetsService['update']>[4]);
      const addresses = address ? mapPrimaryIp(address, { ipAddressTypes, subnets }, []) : null;
      if (hostname) await this.attempt(mg, [], [], update({ hostname }));
      if (addresses) await this.attempt(mg, [], [], update({ ip_addresses: addresses }));
      if (Object.keys(hardware).length > 0) {
        await this.attempt(mg, [], [], () => this.assets.upsertHardwareInfo(asset_id, hardware, tenantId, userId, { manager: mg, tenantId, ...audit } as Parameters<AssetsService['upsertHardwareInfo']>[4]));
      }
      for (const { field, read, site } of taken) {
        await this.attempt(mg, refused, [{ kind: 'difference', id: fieldKey(field, host.id), name: assetOf(host)?.name ?? host.name }], async () => {
          if (field === 'name') return update({ name: read })();
          if (field === 'location') return update({ location_id: (site as { location_id: string }).location_id })();
          if (field === 'address') {
            const [mapped] = mapPrimaryIp(read, { ipAddressTypes, subnets }, []) ?? [];
            if (!mapped) throw new BadRequestException('Add a type of IP address in the settings first.');
            return update({ ip_addresses: replacePrimaryIpAddress(record.ip_addresses, mapped).addresses })();
          }
          const given = field === 'serial_number' ? { serial_number: read } : { rack_location: host.observed.rack, rack_unit: host.observed.rack_unit ?? null };
          return this.assets.upsertHardwareInfo(asset_id, given as Parameters<AssetsService['upsertHardwareInfo']>[1], tenantId, userId, { manager: mg, tenantId, ...audit } as Parameters<AssetsService['upsertHardwareInfo']>[4]);
        });
      }
    }
    await mg.query(
      `UPDATE asset_external_links h SET proposal = h.proposal || jsonb_build_object('filled', w.filled), updated_at = now()
         FROM jsonb_to_recordset($2::jsonb) AS w(id uuid, filled jsonb) WHERE h.tenant_id = $1 AND h.id = w.id`,
      [tenantId, JSON.stringify(waiting.map(({ host, fills }) => ({ id: host.id, filled: [...(host.proposal.filled ?? []), ...Object.keys(fills)] })))],
    );
  }

  /** Takes the links nobody holds any more off their servers. Read again one day, the software is written again. */
  private async dropLinks({ drops }: State, { manager: mg, tenantId, userId = null, audit }: InventoryOpts): Promise<void> {
    if (drops.length === 0) return;
    const ids = drops.map(({ id }) => id);
    await forgetLinks(mg, tenantId, ids);
    const gone: Array<{ row: Record<string, unknown> & { technology_id: string } }> = await mg.query(
      `WITH d AS (DELETE FROM asset_technologies WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND source = '${INVENTORY_LINK_SOURCE}' RETURNING *) SELECT to_jsonb(d) AS row FROM d ORDER BY id`, [tenantId, ids],
    );
    await this.audit.logMany(gone.map(({ row }): AuditEntry => ({ table: 'asset_technologies', recordId: row.technology_id, action: 'delete', before: row, after: null, userId, ...audit })), { manager: mg });
    for (const technologyId of new Set(gone.map(({ row }) => row.technology_id))) await this.cpeEvents.emit({ manager: mg, tenantId, technologyId, products: [] });
  }

  /** Retires the records whose machine is gone, once a person says so. */
  private async retire({ retired }: State, { manager: mg, tenantId, userId = null, audit }: InventoryOpts, refused: Refusal[]): Promise<void> {
    for (const { host_id, asset } of retired) {
      await this.attempt(mg, refused, [{ kind: 'difference', id: missingKey(host_id), name: asset.name }], () =>
        this.assets.update(asset.id, { status: 'retired' } as Parameters<AssetsService['update']>[1], tenantId, userId, { manager: mg, tenantId, ...audit } as Parameters<AssetsService['update']>[4]));
    }
  }

  private async writeAssignments(state: State, { manager: mg, tenantId, userId = null }: InventoryOpts, refused: Refusal[]): Promise<void> {
    if (state.assignments.length === 0) return;
    const unfollowed = await followingNothing(mg, tenantId);
    const keep = (item: Assignment, assignmentId: string | null) => mg.query(
      `UPDATE inventory_installations SET assignment_id = $3, applied_version = version, applied_to = CASE WHEN applied_to = $4 || '${VERSION_WRITTEN}' THEN applied_to ELSE $4 || $5 END WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, item.installations, assignmentId, writtenFor(item.host, { kind: 'application', id: item.application_id! }), unfollowed.has(item.application_id!) ? FOLLOWS_NOTHING : ''],
    );
    for (const item of state.assignments) if (item.state === 'removed' && !item.settled) await keep(item, null);
    const wanted = state.assignments.filter((item) => item.state === 'write' || item.state === 'assigned');
    if (wanted.length === 0) return;
    const { serverRoles } = await this.itOps.getSettings(tenantId, { manager: mg });
    const role = (serverRoles.find(({ code }) => code === 'app') ?? serverRoles[0])?.code;
    for (const item of wanted) {
      item.assignment_id ??= item.same_as?.assignment_id ?? await this.attempt(mg, refused, aboutSoftware(item.rows), async () => {
        if (!role) throw new BadRequestException('Add a server role in the settings first.');
        return (await this.assignments.create(item.instance_id!, { asset_id: item.host.asset_id, role }, userId, { manager: mg, tenantId } as Parameters<AppAssetAssignmentsService['create']>[3])).id as string;
      }) ?? undefined;
      if (item.assignment_id) await keep(item, item.assignment_id);
    }
  }

  // ==================== DIFFERENCES ====================

  /** What the inventory and the records say differently, and Apply leaves alone unless a person answers `take`. */
  async differences(opts: InventoryOpts, rights: ApplicationRights, source?: InventorySource): Promise<Difference[]> {
    const found = [...this.differencesOf(await this.state({ source }, opts, rights)), ...await this.otherDifferences(opts.manager, opts.tenantId, rights, source)];
    return this.answered(found, await keptAnswers(opts.manager, opts.tenantId));
  }

  /** An answer holds for what the inventory said that day, and for a deployment still in service: another word is a question again. */
  private answered(found: readonly Found[], answers: ReadonlyMap<string, KeptAnswer>): Difference[] {
    const rows = new Map<string, Found[]>();
    for (const row of found) rows.set(row.key, [...(rows.get(row.key) ?? []), row]);
    return found.map((row) => {
      const kept = answers.get(row.key);
      const value = valueOf(rows.get(row.key)!);
      const holds = !!kept && kept.value === value;
      if (!row.deployments) return { ...row, value, answer: holds && (kept.answer === 'keep' || row.can_take) ? kept.answer : null };
      const chosen = holds && kept.deployment ? deploymentToday(kept.deployment, row.deployments) : null;
      const answer = holds && (kept.answer === 'keep' || (row.can_take && chosen)) ? kept.answer : null;
      return { ...row, value, answer, deployments: answer === 'take' ? { ...row.deployments, chosen } : row.deployments };
    });
  }

  /**
   * The differences a person takes the inventory's word for. An automatic reading, and an application limited to some rows,
   * leave them to the next Apply, but for the deployment a person chose for a server they place themselves.
   */
  private async taken(scope: ApplyScope, opts: InventoryOpts, rights: ApplicationRights): Promise<Map<string, DeploymentChoice | null>> {
    const whole = isWhole(scope);
    const wanted = Array.from((await keptAnswers(opts.manager, opts.tenantId)).values()).some(({ answer, deployment }) => answer === 'take' && (whole || deployment));
    return new Map((wanted ? await this.differences(opts, rights, scope.source) : []).flatMap(({ kind, key, answer, deployments }) => (
      answer === 'take' && (whole || kind === PROPOSED_PLACE) ? [[key, deployments?.chosen ?? null] as const] : [])));
  }

  /**
   * Keeps what a person answers to these differences, or forgets it (`null`). Nothing is written on a record before Apply.
   * `seen`: the `value` of each as the person read it; one that says something else since is a question still.
   * `chosen`: the deployment to take, by key, where there is one to choose; without it, the one proposed.
   */
  async answerDifferences(keys: readonly string[], answer: DifferenceAnswer | null, opts: InventoryOpts, rights: ApplicationRights, seen: Readonly<Record<string, unknown>> = {}, chosen: Readonly<Record<string, DeploymentChoice>> = {}): Promise<{ updated: number; skipped: Array<{ id: string; reason: string }> }> {
    const { manager: mg, tenantId, userId = null, audit } = opts;
    await lockInventory(mg, tenantId);
    const found = await this.differences(opts, rights);
    const rows = new Map(keys.map((key) => [key, found.filter((row) => row.key === key)]));
    /** The deployment taken for a difference that has some to choose from: null when it is not, or no longer, one of them. */
    const deploymentOf = (key: string): DeploymentChoice | null => {
      const choices = rows.get(key)!.flatMap(({ deployments }) => deployments ?? [])[0];
      const wanted = chosen[key] ?? choices?.chosen;
      return choices && wanted ? deploymentToday(wanted, choices) : null;
    };
    /** Why the application cannot get the deployment it would be given: a retired one is the same, or its name is refused. */
    const uncreatable = new Map<string, string>();
    const checked = new Map<string, string | null>();
    for (const key of answer === 'take' ? keys : []) {
      const choice = deploymentOf(key);
      const application = rows.get(key)![0]?.application_id;
      if (!choice || 'id' in choice || !application) continue;
      const once = `${application}|${deploymentIdentity(choice)}`;
      if (!checked.has(once)) {
        checked.set(once, await this.deployments.assertCreatable(application, choice, { manager: mg, tenantId }).then(() => null, (error) => {
          const said = refusalOf(error);
          if (!said) throw error;
          return said.code ?? 'changed';
        }));
      }
      if (checked.get(once)) uncreatable.set(key, checked.get(once)!);
    }
    const refusal = (id: string): string | null => {
      const all = rows.get(id)!;
      if (all.length === 0) return 'not_found';
      if (answer && seen[id] !== undefined && seen[id] !== all[0].value) return 'changed';
      if (answer === 'take' && !all.some(({ can_take }) => can_take)) return 'settled_on_record';
      if (answer === 'take' && all.some(({ deployments }) => deployments) && !deploymentOf(id)) return chosen[id] ? 'changed' : 'deployment_missing';
      return uncreatable.get(id) ?? null;
    };
    const skipped = keys.flatMap((id) => { const reason = refusal(id); return reason ? [{ id, reason }] : []; });
    const kept = keys.filter((key) => !skipped.some(({ id }) => id === key));
    await forgetAnswers(mg, tenantId, kept);
    if (answer && kept.length > 0) {
      // On the machine it is about; one that is another record's now, or none, leaves it to any other of its source.
      await mg.query(
        `WITH given AS (
           SELECT w.key, w.value, w.deployment, (SELECT h.id FROM asset_external_links h WHERE h.tenant_id = $1 AND h.source = w.source ORDER BY h.id IS NOT DISTINCT FROM w.host_id DESC, h.asset_id IS NOT DISTINCT FROM w.asset_id DESC, h.id LIMIT 1) AS id
             FROM jsonb_to_recordset($2::jsonb) AS w(key text, value text, source text, host_id uuid, asset_id uuid, deployment jsonb)),
         answers AS (SELECT id, jsonb_object_agg(key, jsonb_strip_nulls(jsonb_build_object('answer', $3::text, 'value', value, 'deployment', deployment))) AS added FROM given GROUP BY id)
         UPDATE asset_external_links h SET proposal = COALESCE(h.proposal, '{}'::jsonb) || jsonb_build_object('answers', COALESCE(h.proposal->'answers', '{}'::jsonb) || a.added), updated_at = now()
           FROM answers a WHERE h.tenant_id = $1 AND h.id = a.id`,
        [tenantId, JSON.stringify(kept.map((key) => { const [{ source, server }] = rows.get(key)!; return { key, value: rows.get(key)![0].value, source, host_id: server.id, asset_id: server.asset?.id ?? null, deployment: answer === 'take' ? deploymentOf(key) : null }; })), answer],
      );
    }
    await writeAuditLogs(mg, kept.map((key) => {
      const [{ kind, answer: before, server, technology, application_id, recorded, read, deployments }] = rows.get(key)!;
      const placed = (choice: DeploymentChoice | null | undefined) => (deployments ? { app_instance_id: choice && 'id' in choice ? choice.id : null, environment: choice && 'environment' in choice ? choice.environment : null, ...(choice && 'company_ids' in choice ? { deployment_name: choice.name ?? null, company_ids: choice.company_ids } : {}) } : {});
      const said = { difference: kind, asset_id: server.asset?.id ?? null, technology_id: technology?.id ?? null, application_id, recorded_value: recorded?.installed_version ?? recorded?.version ?? null, inventory_value: read?.version ?? null };
      return { table: 'inventory_differences', recordId: (server.id ?? server.asset!.id), action: 'update' as const, before: { ...said, answer: before, ...placed(before === 'take' ? deployments?.chosen : null) }, after: { ...said, answer, ...placed(answer === 'take' ? deploymentOf(key) : null) }, userId, ...audit };
    }));
    return { updated: kept.length, skipped };
  }

  /** The differences no plan finds. What Netbox leaves to GLPI is shown with GLPI's. */
  private async otherDifferences(mg: EntityManager, tenantId: string, rights: ApplicationRights, source?: InventorySource): Promise<Found[]> {
    const left = (await this.leftBehind(mg, tenantId)).filter((row) => !source || row.source === source);
    const applications = await rights.named(left.flatMap(({ application_id }) => application_id ?? []));
    return [
      ...left.map(({ drop: _, ...row }) => (row.application_id && !(rights.write && applications.has(row.application_id)) ? { ...row, can_take: false } : row)),
      ...(!source || source === 'glpi' ? await this.heldFromNetbox(mg, tenantId) : []),
    ];
  }

  private differencesOf(state: State): Found[] {
    const found: Found[] = [];
    const base = (host: HostRow, key: string, can_take: boolean) => ({ source: host.source, server: { id: host.id, name: host.name, asset: assetOf(host) }, technology: null, application_id: null, recorded: null, read: null, since: null, key, can_take });
    const contested = new Set<string>();
    for (const group of state.groups) {
      const { host, target, plan, links, installations, given, of } = group;
      const own = target.kind === 'technology' ? softwareKey(host.id, target.id) : '';
      const settles = !!own && (plan.removed.length > 0 || plan.held.some(({ differs }) => differs)) && !!takeOver(given);
      const named = state.names.get(productKey(group));
      // The version of an application is said under its name, which the reader's rights give.
      const technology = !of && target.kind === 'technology' && named ? { id: target.id, reference: named.reference, name: named.name } : null;
      const application_id = of?.target.kind === 'application' ? of.target.id : null;
      const read = (id: string) => ({ version: installations.find((row) => row.id === id)?.version || null });
      for (const item of plan.held) {
        const link = links.find(({ id }) => id === item.link_id)!;
        const recorded = () => ({ version: link.label, installed_version: link.installed_version, source: link.source });
        if (item.differs) found.push({ ...base(host, own, settles), kind: 'version_differs', technology, application_id, recorded: recorded(), read: read(item.installation_id) });
        // Several numbers for one link are said once, whoever reads them.
        else if (item.numbers && !contested.has(link.id)) {
          contested.add(link.id);
          found.push({ ...base(host, numbersKey(link.id), false), kind: 'numbers_differ', technology, application_id, recorded: recorded(), read: { version: item.numbers.join(', ') } });
        }
      }
      for (const id of plan.removed) found.push({ ...base(host, own, settles), kind: 'link_removed', technology, application_id, read: read(id) });
    }
    for (const { host, label, installed_version, current, state: status, numbers } of state.systems) {
      const own = systemKey(host.id);
      if (status === 'removed') found.push({ ...base(host, own, true), kind: 'operating_system_removed', read: { version: label } });
      if (status === 'contested' && !contested.has(current!.id!)) {
        contested.add(current!.id!);
        found.push({ ...base(host, numbersKey(current!.id!), false), kind: 'numbers_differ', recorded: { version: current!.label, installed_version: current!.installed_version, source: current!.source }, read: { version: numbers!.join(', ') } });
      }
      if (status !== 'differs') continue;
      found.push({ ...base(host, own, isPersons(current!)), kind: 'operating_system_differs', recorded: { version: current!.label, installed_version: current!.installed_version, source: current!.source }, read: { version: numbered(label, installed_version) } });
    }
    for (const { host, differs, record } of state.fields) {
      for (const { field, recorded, read } of differs) found.push({ ...base(host, fieldKey(field, host.id), !record.in_netbox), kind: `${field}_differs`, recorded: { version: recorded, installed_version: null, source: '' }, read: { version: read } });
    }
    for (const item of state.assignments) {
      if (item.application_id === null) continue;
      const own = softwareKey(item.host.id, item.application_id);
      const choices = item.deployments ? { deployments: item.deployments } : {};
      if (item.state === 'removed') found.push({ ...base(item.host, own, !!item.readable), kind: 'link_removed', application_id: item.application_id, ...choices });
      const kind = item.state === 'write' && item.proposed ? PROPOSED_PLACE : item.state;
      if (kind === PROPOSED_PLACE || kind === 'no_deployment' || kind === 'several_deployments') found.push({ ...base(item.host, own, !!item.readable), kind, application_id: item.application_id, ...choices });
    }
    return found;
  }

  /** The operating systems Netbox says otherwise, and leaves to GLPI: both values. */
  private async heldFromNetbox(mg: EntityManager, tenantId: string): Promise<Found[]> {
    return (await systemsHeldByGlpi(mg, tenantId, this.operatingSystems)).map((row) => ({
      kind: 'operating_system_netbox', source: 'netbox', server: { id: null, name: row.external_name ?? row.asset_name, asset: { id: row.asset_id, reference: row.asset_reference, name: row.asset_name } },
      technology: null, application_id: null, recorded: { version: row.recorded, installed_version: null, source: INVENTORY_LINK_SOURCE }, read: { version: row.netbox }, since: null, key: netboxSystemKey(row.asset_id), can_take: false,
    }));
  }

  /**
   * The machines a complete reading no longer lists, and the links the inventory wrote that no installation holds any more:
   * `software_missing` when it reads the software no more, or another version of it, `link_left` when a decision let go of
   * the link (`LET_GO`). One the next Apply takes up again is neither.
   */
  private async leftBehind(mg: EntityManager, tenantId: string): Promise<Array<Found & { drop: Drop | null }>> {
    const rows = await withoutNestedLoops<Array<{
      kind: DifferenceKind; source: string; host_id: string | null; host_name: string | null; asset_id: string; asset_reference: string | null; asset_name: string;
      technology_id: string | null; reference: string | null; technology_name: string | null; application_id: string | null; version: string | null; installed_version: string | null; since: Date | null; in_netbox: boolean; in_glpi: boolean; link_id: string | null;
    }>>(mg,
      `WITH tracked AS MATERIALIZED ${TRACKED('$1')}, loose AS MATERIALIZED (
         SELECT at.id, at.source_ref, at.asset_id, at.technology_id, at.technology_version_id, at.installed_version, h.id AS host_id, h.external_name
           FROM asset_technologies at
           LEFT JOIN asset_external_links h ON h.tenant_id = at.tenant_id AND h.source = at.source_ref AND h.asset_id = at.asset_id AND h.observed IS NOT NULL
          WHERE at.tenant_id = $1 AND at.source = '${INVENTORY_LINK_SOURCE}' AND at.source_ref IS NOT NULL AND NOT at.is_operating_system AND h.state IS DISTINCT FROM 'missing'
            AND NOT EXISTS (SELECT 1 FROM inventory_installations i WHERE i.tenant_id = at.tenant_id AND i.link_id = at.id AND i.missing_since IS NULL))
       SELECT 'server_missing' AS kind, h.source, h.id AS host_id, h.external_name AS host_name, a.id AS asset_id, a.asset_reference, a.name AS asset_name,
              NULL::uuid AS technology_id, NULL AS reference, NULL AS technology_name, NULL::uuid AS application_id, NULL AS version, NULL AS installed_version, (h.proposal->>'missing_since')::timestamptz AS since,
              EXISTS (SELECT 1 FROM asset_external_links n WHERE n.tenant_id = h.tenant_id AND n.asset_id = a.id AND n.source = 'netbox' AND n.state = 'linked') AND ${netboxReadSql('$1')} AS in_netbox, h.source <> 'glpi' AND ${seenByGlpiSql('$1', 'a.id')} AS in_glpi, NULL::uuid AS link_id
         FROM asset_external_links h JOIN assets a ON a.tenant_id = h.tenant_id AND a.id = h.asset_id
        WHERE h.tenant_id = $1 AND h.observed IS NOT NULL AND h.state = 'missing' AND a.status IS DISTINCT FROM 'retired'
       UNION ALL
       SELECT CASE WHEN g.since IS NULL AND (r.held OR NOT r.followed) THEN 'link_left' ELSE 'software_missing' END, at.source_ref, at.host_id, at.external_name, a.id, a.asset_reference, a.name,
              t.id, ${softwareReferenceSql('t')}, t.name, f.application_id, v.label, at.installed_version, g.since, false, false, at.id
         FROM loose at
         JOIN assets a ON a.tenant_id = $1 AND a.id = at.asset_id
         JOIN technologies t ON t.tenant_id = $1 AND t.id = at.technology_id${everyKind('the version of an application is left behind like any other')}
         LEFT JOIN (SELECT technology_id, min(application_id::text)::uuid AS application_id FROM tracked GROUP BY technology_id) f ON f.technology_id = t.id
         LEFT JOIN technology_versions v ON v.tenant_id = $1 AND v.id = at.technology_version_id
        CROSS JOIN LATERAL (SELECT max(i.missing_since) AS since FROM inventory_installations i WHERE i.tenant_id = $1 AND i.link_id = at.id) g
        CROSS JOIN LATERAL (
          SELECT COALESCE(bool_or(l.technology_id = at.technology_id), false) AS followed,
                 COALESCE(bool_or(l.technology_id IS DISTINCT FROM at.technology_id AND i.version = regexp_replace(at.installed_version, ' \\([a-z]+\\)$', '')), false) AS held,
                 COALESCE(bool_or(s.state = 'ready' AND COALESCE(s.technology_id, own.technology_id) = at.technology_id AND i.link_id IS NULL
                    AND (i.applied_to IS NULL OR i.applied_to LIKE 'link:%' OR i.assignment_id IS NOT NULL AND i.applied_to NOT LIKE '%${VERSION_WRITTEN}')), false) AS next
            FROM inventory_installations i
            JOIN inventory_software s ON s.tenant_id = i.tenant_id AND s.id = i.software_id
            LEFT JOIN tracked own ON own.application_id = s.application_id
            LEFT JOIN asset_technologies l ON l.tenant_id = i.tenant_id AND l.id = i.link_id
           WHERE i.tenant_id = $1 AND i.host_id = at.host_id AND i.missing_since IS NULL) r
        WHERE g.since IS NOT NULL OR NOT r.next
        ORDER BY 1, 7, 10`,
      [tenantId],
    );
    return rows.map((row) => ({
      kind: row.kind, source: row.source,
      server: { id: row.host_id, name: row.host_name ?? row.asset_name, asset: { id: row.asset_id, reference: row.asset_reference, name: row.asset_name } },
      technology: row.technology_id && !row.application_id ? { id: row.technology_id, reference: row.reference, name: row.technology_name! } : null,
      application_id: row.application_id,
      recorded: row.technology_id ? { version: row.version, installed_version: row.installed_version, source: INVENTORY_LINK_SOURCE } : null,
      read: null,
      since: row.since ? new Date(row.since).toISOString() : null,
      ...(row.in_netbox ? { in_netbox: true } : {}),
      ...(row.in_glpi ? { in_glpi: true } : {}),
      key: row.link_id ? linkKey(row.link_id) : missingKey(row.host_id!),
      can_take: !row.in_netbox && !row.in_glpi,
      drop: row.link_id ? { id: row.link_id, asset: row.asset_name, technology_id: row.technology_id!, technology: row.technology_name!, version: row.installed_version ?? row.version } : null,
    }));
  }
}

/** Whether an application has anything to write: a second one in a row has nothing, and leaves no report. */
function pending({ hosts, fields, doubts, groups, systems, assignments, identified, drops, retired }: State): boolean {
  return identified.length > 0 || drops.length > 0 || retired.length > 0 || hosts.some(fresh) || doubts.length > 0 || groups.some(({ plan }) => plan.writes.length > 0 || plan.fills.length > 0) || fields.some(toFill) || systems.some(({ state }) => state === 'write' || state === 'fill') || assignments.some(({ state, settled }) => state === 'write' || state === 'assigned' || (state === 'removed' && !settled))
    || groups.some(({ plan, installations }) => installations.some((row) => {
      const held = plan.held.find((item) => item.installation_id === row.id);
      return (held || plan.removed.includes(row.id)) && !isSettled(row, held?.link_id ?? null);
    }));
}

const siteKey = ({ name }: NewSite): string => name.trim().toLowerCase();
/** The sites an application creates, once each, with the servers and the differences that ask for them. */
function sitesToCreate({ hosts, fields }: Pick<State, 'hosts' | 'fields'>): Map<string, { site: NewSite; about: Array<Pick<Refusal, 'kind' | 'id' | 'name'>> }> {
  const found = new Map<string, { site: NewSite; about: Array<Pick<Refusal, 'kind' | 'id' | 'name'>> }>();
  const ask = (answer: SiteAnswer | undefined, about: Pick<Refusal, 'kind' | 'id' | 'name'>) => {
    if (!answer || !('new_location' in answer)) return;
    const site = answer.new_location;
    found.set(siteKey(site), { site: found.get(siteKey(site))?.site ?? site, about: [...(found.get(siteKey(site))?.about ?? []), about] });
  };
  for (const host of hosts) {
    const site = fresh(host) && !host.asset_id && !host.same_as ? host.proposal.asset?.new_location : undefined;
    ask(site && { new_location: site }, { kind: 'server', id: host.id, name: host.name });
  }
  for (const { host, taken } of fields) for (const { field, site } of taken) ask(site, { kind: 'difference', id: fieldKey(field, host.id), name: host.asset_name ?? host.name });
  return found;
}

/** Whether a row already holds what was found for it: the link of somebody else, or none any more. */
const isSettled = (row: InstallationRow, linkId: string | null): boolean => row.link_id === linkId && (linkId ? row.applied_version === row.version : row.applied_version != null);

/** What an application follows, by the software it is said to be: the entry of the catalog before a published name, before a name alone. */
function productFor(rows: readonly InstallationRow[]): SoftwareProduct {
  const known = rows.flatMap(({ target }) => productOf(target) ?? []);
  return known.find(({ kind }) => kind === 'catalog') ?? known.find(({ kind }) => kind === 'cve_name') ?? known[0] ?? { kind: 'new', name: rows[0].software_name, editor: null };
}

/** The installations of each technology or application on each machine. */
function groupsOf(rows: readonly InstallationRow[], hosts: ReadonlyMap<string, HostRow>): SoftwareGroup[] {
  const grouped = new Map<string, SoftwareGroup>();
  for (const row of rows) {
    const host = hosts.get(row.host_id);
    if (!host) continue;
    const key = `${row.host_id}|${targetKey(row.target)}`;
    const group = grouped.get(key) ?? { host, target: row.target, installations: [] };
    group.installations.push(row);
    grouped.set(key, group);
  }
  return Array.from(grouped.values());
}

function assetOf(host: HostRow) {
  return host.asset_id && host.asset_name ? { id: host.asset_id, reference: host.asset_reference, name: host.asset_name } : null;
}

/** Where an application may run on this server, with what is proposed: its only deployment, or a new one in the server's environment. */
function choicesOf(host: HostRow, offer: Pick<DeploymentChoices, 'in_service' | 'new_in' | 'companies'>): DeploymentChoices {
  const { in_service, new_in } = offer;
  const own = in_service.filter(({ environment }) => environment === host.environment);
  const chosen = own.length === 1 ? { id: own[0].id } : in_service.length === 1 ? { id: in_service[0].id } : new_in.some((environment) => environment === host.environment) ? { environment: host.environment! } : null;
  return { ...offer, environment: host.environment, chosen };
}
/** Two choices of one key are the same deployment. */
const choiceKey = (choice: DeploymentChoice): string => ('id' in choice ? choice.id : deploymentIdentity(choice));
/** The servers named beside a deployment; their number says the rest. */
const PLACED_ITEMS = 3;
const isWhole = ({ decided, software_ids, server_ids }: ApplyScope): boolean => !decided && !software_ids && !server_ids;

const toFill = ({ fills, taken }: Fields): boolean => Object.keys(fills).length > 0 || taken.length > 0;
const isApplication = (target: SoftwareTarget): target is Extract<SoftwareTarget, { kind: 'application' | 'new_application' }> => target.kind === 'application' || target.kind === 'new_application';
/** What a person, a file of links or Kad wrote, and no source that writes it again. */
const isPersons = ({ source }: { source: string }): boolean => source !== INVENTORY_LINK_SOURCE && source !== 'netbox';
const refusals = (items: readonly Refusal[]) => ({ total: items.length, items: items.slice(0, ITEMS) });
const noted = (message: string): string => Array.from(message).slice(0, INVENTORY_LIMITS.note).join('');
const aboutSoftware = (rows: readonly InstallationRow[]) =>
  Array.from(new Map(rows.map((row) => [row.software_id, row.software_name])), ([id, name]) => ({ kind: 'software' as const, id, name }));

/** What a record answers to values it does not take. Null for anything else: a failure of the application stays one. */
function refusalOf(error: unknown): Pick<Refusal, 'code' | 'message'> | null {
  if (error instanceof HttpException) {
    if (error.getStatus() >= 500) return null;
    const body = error.getResponse();
    const said = typeof body === 'string' ? { message: body } : body as { code?: unknown; message?: unknown };
    return { code: said.code ? String(said.code) : null, message: String(said.message ?? error.message) };
  }
  // A value or a constraint the database refuses, that no rule said before.
  const code = String((error as { driverError?: { code?: unknown }; code?: unknown })?.driverError?.code ?? (error as { code?: unknown })?.code ?? '');
  return /^2[23]/.test(code) ? { code: null, message: 'The record does not take these values.' } : null;
}
