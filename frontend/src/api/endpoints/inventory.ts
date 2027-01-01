import { api } from '../client';
import type { DeploymentLabelPieces } from '../../utils/deploymentLabel';

/**
 * The software inventory (`doc/api-reference.md`, Software inventory): what a source says runs on
 * the servers, the decisions taken on it, and their application. Every route asks for
 * `infrastructure:admin`.
 */

export type InventoryState = 'to_decide' | 'ready' | 'applied' | 'set_aside';
export type InventoryServerState = InventoryState | 'missing';
export type InventoryKind = 'software' | 'servers';
export type InventoryDecidedBy = 'rule' | 'kad' | 'person';
export type InventorySort = 'vulnerabilities' | 'servers' | 'name' | 'software';

/** What a new record is made as. */
export type InventoryRecordKind = 'technology' | 'utility';
export type InventorySoftwareType = InventoryRecordKind | 'application';
/** `as`: what its record is. */
export type InventoryTechnologyTarget = { kind: 'technology'; as?: InventoryRecordKind; id: string; reference: string | null; name: string; editor: string | null };
/** An application the person cannot read: neither its id nor its name. */
export type InventoryWithheld = { kind: 'application'; withheld: true };
export type InventoryApplicationTarget = { kind: 'application'; id: string; reference: string | null; name: string; withheld?: false };
/** A product nobody has a record of. */
export type InventoryProduct =
  | { kind: 'catalog'; key: string; name: string; editor: string | null }
  | { kind: 'cve_name'; vendor: string; product: string; name: string; editor: string | null }
  | { kind: 'new'; name: string; editor: string | null };

/** What a software becomes. */
export type InventoryTarget =
  | InventoryTechnologyTarget
  /** `as`: a technology when absent. */
  | (InventoryProduct & { as?: InventoryRecordKind })
  /** An application Apply creates, with a deployment in the environment of each of its servers. `product`: what its versions and vulnerabilities are followed by. */
  | { kind: 'new_application'; name: string; editor: string | null; product?: InventoryProduct }
  | InventoryApplicationTarget
  | InventoryWithheld;

export type InventoryNamedTarget = Exclude<InventoryTarget, InventoryWithheld>;

export type InventoryCandidate = InventoryNamedTarget & {
  choice: string;
  /** Null when one of the two publishers is not known. */
  same_publisher: boolean | null;
  exact_name: boolean;
  known_cves: number | null;
  known_exploited: number | null;
};

export type InventorySoftware = {
  id: string;
  publisher: string | null;
  name: string;
  sources: string[];
  state: InventoryState;
  reason: string;
  decided_by: InventoryDecidedBy;
  decided_at: string | null;
  decided_by_name: string | null;
  decision_note: string | null;
  /** Kad leaves the question to a person. */
  for_person: boolean;
  /** The group it is read in: what it becomes; null while nothing says it. */
  type?: InventorySoftwareType | null;
  /** What Kad suggests, for a person to confirm: the `choice` of the first candidate, `set_aside`, or `utility` without a candidate. Nobody has decided. */
  suggested?: string | null;
  target: InventoryTarget | null;
  candidates: InventoryCandidate[];
  /** The applications left out of `candidates`: the person cannot read them. */
  candidates_withheld: number;
  servers: number;
  /** The first names of those servers. */
  server_names?: string[];
  versions: Array<{ version: string | null; servers: number; /** A text that is no version (`latest`): Apply ignores it. */ unreadable?: true }>;
  versions_total: number;
  /** The exact numbers Apply fills on links it did not write, the first ones. */
  fills?: { items: Array<{ number: string; servers: number }>; total: number };
  platforms: string[];
  /** Its installations not written yet, and those that are. */
  pending: number;
  written: number;
  /** Its servers still to decide: they hold installations back. */
  servers_to_decide: number;
  /** The CVE published on the target or the first candidate; null when there is nothing to count for. */
  known_cves: number | null;
  known_exploited: number | null;
  /** The package of a distribution: its fixes do not show in its number. */
  to_confirm: boolean;
};

export type InventoryAssetRef = { id: string; reference: string | null; name: string };
/** A site to create with the rest, by the next Apply. */
export type InventoryNewSite = { name: string; hosting_type: string };
export type InventorySiteAnswer = { location_id: string } | { new_location: InventoryNewSite };
/** `new_location`: its site is created with it, and `location_id` is null until then. */
export type InventoryNewAsset = { kind: string; environment: string; location_id: string | null; new_location?: InventoryNewSite };
/** Where a source says its servers are, and the site of the workspace that is. */
export type InventoryPlace = {
  /** With the places it stands in: `France > Lyon > Room 2`. */
  place: string;
  /** In it or below it. */
  servers: number;
  /** The new servers that wait for its site, and the first of their names. */
  asked: number;
  asked_names: string[];
  /** `from`: answered on this place, on the one above it (`at`), or a site that has its name. */
  site: { id?: string; reference?: string | null; new_location?: InventoryNewSite; name: string; from: 'place' | 'above' | 'name'; at: string } | null;
  /** The other places that wait in the same one, which may be answered with this one. */
  beside: { place: string; places: number } | null;
};

export type InventoryServerCandidate = InventoryAssetRef & {
  choice: string;
  operating_system: string | null;
  retired: boolean;
  same_serial: boolean | null;
  same_fqdn: boolean | null;
  same_name: boolean;
  /** Another machine of the source has the record, or would take it. */
  taken: boolean;
};

export type InventoryServer = {
  id: string;
  source: string;
  external_id: string;
  name: string;
  fqdn: string | null;
  serial: string | null;
  kind: string | null;
  os: { name: string | null; version: string | null; build: string | null } | null;
  state: InventoryServerState;
  reason: string;
  decided_by: InventoryDecidedBy;
  decided_by_name: string | null;
  decision_note: string | null;
  for_person: boolean;
  /** The record Kad suggests, first of `candidates`, for a person to confirm. */
  suggested?: string | null;
  asset: InventoryAssetRef | null;
  proposal: { action: 'link' | 'create'; asset?: InventoryNewAsset } | null;
  /** Where the source says it is; null when it does not. */
  place?: string | null;
  candidates: InventoryServerCandidate[];
  software: number;
  pending: number;
  missing_since: string | null;
  /** Whether Netbox has it too; null when Netbox is not there to know. */
  netbox?: 'seen' | 'missing' | 'unknown' | null;
  /** What Apply changes on its record, beside its software. Asked for with `updates`, and given for the servers in `ready`. */
  updates?: { operating_system?: { from: string | null; to: string; /** The exact number alone. */ number?: string }; fields?: Array<{ field: string; to: string }> } | null;
};

/** What Kad does with the questions. Absent: no assistant on this workspace. */
export type InventoryKad = {
  state: 'unavailable' | 'off' | 'idle' | 'running';
  /** The questions he has not looked at. */
  remaining: number;
  /** Why his last pass stopped before the end. */
  problem?: 'model' | 'quota' | 'budget' | 'stopped' | 'access' | 'setup' | null;
  /** His last pass that reached the end: the rows he settled, and those he suggests an answer for. */
  last?: { id: string; at: string; settled: number; suggested: number } | null;
};

export type InventorySummary = {
  /** `filename`: the last file read, for the source `file`. `last_read`: what the last reading held, where `servers` counts everything the source has given. */
  sources: Array<{ source: string; last_read_at: string | null; filename?: string | null; last_read?: { servers: number; software: number } | null; servers: number; installations: number }>;
  software: Record<InventoryState, number>;
  servers: Record<InventoryServerState, number>;
  /** The places without a site, and the servers of `to_decide` that wait for one: one question a place. */
  places_to_decide?: { places: number; servers: number };
  /** The software of `ready`, by what it becomes. */
  ready_types: Record<InventorySoftwareType, number>;
  /** Whether a new utility is recorded; otherwise it is left aside. */
  utilities_inventoried: boolean;
  /** The machines left aside because they are somebody's, and their systems (`Windows 11`). */
  workstations: { total: number; systems: string[] };
  /** Servers of `applied` whose record Apply changes, beside their software. */
  servers_to_update?: number;
  /** Technologies and utilities typed by hand that Apply completes with what is known of their product. */
  records_to_complete?: number;
  /** Recognised, with nothing written yet, for want of a decision on their servers: counted in `applied`. */
  waiting_for_server: number;
  decided_by_kad: { software: number; servers: number };
  /** The rows to decide that Kad has a suggestion for. */
  suggested_by_kad?: { software: number; servers: number };
  set_aside_reasons: { software: Record<string, number>; servers: Record<string, number> };
  kad?: InventoryKad;
};

export type InventoryPage<T> = { items: T[]; total: number; page: number; limit: number };

export type InventoryListParams = {
  state?: InventoryServerState;
  /** Software alone. */
  type?: InventorySoftwareType;
  /** Those `waiting_for_server` counts. */
  waiting?: boolean;
  /** Those `servers_to_update` counts. */
  updates?: boolean;
  source?: string;
  decided_by?: InventoryDecidedBy;
  /** Those Kad has a suggestion for. */
  suggested?: boolean;
  /** Servers alone: those that become a new record, or take one. */
  action?: 'create' | 'link';
  reason?: string;
  /** Servers alone: all but those of this reason, and those of a place. */
  not_reason?: string;
  place?: string;
  q?: string;
  sort?: InventorySort;
  direction?: 'asc' | 'desc';
  page?: number;
  limit?: number;
};

/** What each row proposed when the person accepted it, by its id: one that proposes something else since is left. */
export type InventoryChoices = Record<string, string>;

export type InventorySkipped = { id: string; reason: string };
export type InventoryDecisionAnswer<T> = { updated: number; skipped: InventorySkipped[]; items: T[]; left_links?: number };

/** A target named by its identifiers only. */
export type InventoryProductRef =
  | { kind: 'catalog'; key: string }
  | { kind: 'cve_name'; vendor: string; product: string }
  | { kind: 'new'; name: string; editor: string | null };
export type InventoryTargetRef =
  | { kind: 'technology' | 'application'; id: string }
  | (InventoryProductRef & { as: InventoryRecordKind })
  | { kind: 'new_application'; name: string; editor: string | null; product?: InventoryProductRef };

export type InventorySoftwareDecision = { action: 'link'; target: InventoryTargetRef } | { action: 'accept' } | { action: 'set_aside' };
export type InventoryServerDecision =
  | { action: 'link'; asset_id: string }
  /** Without `asset`: the type, the environment and the location the server proposes. */
  | { action: 'create'; asset?: InventoryNewAsset; /** Its site alone, the rest as proposed. */ site?: InventorySiteAnswer }
  | { action: 'accept' }
  | { action: 'set_aside' };

/** A row whose record said no: it is to decide again, or tried again by the next Apply for an operating system. */
export type InventoryRefused = { kind: 'server' | 'software' | 'operating_system' | 'difference'; id: string; name: string; code: string | null; message: string };

type InventoryReportedApplication = InventoryApplicationTarget | InventoryWithheld | Extract<InventoryTarget, { kind: 'new_application' }>;

/** What Apply does, or did. Each `items` holds the first hundred. */
export type InventoryApplication = {
  /** Absent from the reports kept before. */
  locations?: { created: number; items: Array<{ name: string }> };
  servers: {
    created: number;
    linked: number;
    /** They may have a record already: to decide again. */
    asked: number;
    /** `same_as`: the server of another source whose new record it shares. */
    items: Array<{ id: string; name: string; action: 'create' | 'link'; asset: InventoryAssetRef | null; same_as: { id: string; name: string } | null }>;
  };
  technologies: { created: number; items: Array<{ target: InventoryTarget; servers: number }> };
  /** Absent from the reports kept before. */
  utilities?: { created: number; items: Array<{ target: InventoryTarget; servers: number }> };
  versions: { created: number; items: Array<{ technology: string; label: string }> };
  /** `items`: the first hundred created, then the first hundred updated. Absent from the reports kept before, as those of the operating systems. */
  links: { created: number; updated: number; /** Taken off their server, from a difference. */ removed?: number; unchanged: number; items?: Array<{ action: 'create' | 'update' | 'remove'; technology: string; version: string | null; server: string }> };
  /** `technologies`: those of the ones above that only an operating system adds. Absent from the reports kept before. */
  operating_systems: { written: number; unchanged: number; items?: Array<{ server: string; system: string }>; technologies?: { created: number; items: Array<{ target: InventoryTarget; servers: number }> } };
  /** `withheld`: left out, the person cannot read the application or write its servers. */
  applications: {
    assigned: number; withheld: number; items: Array<{ application: InventoryReportedApplication; server: { id: string; name: string }; /** Those of its deployment. */ environment?: string; deployment_name?: string | null }>;
    /** Absent from the reports kept before, as `deployments`. */
    created?: number; created_names?: string[];
    deployments?: { created: number; items: Array<{ application: InventoryReportedApplication; environment: string; deployment_name?: string | null }> };
    /** Not in the reports. */
    placements?: InventoryPlacement[];
  };
  waiting: { software: number; servers: number; installations: number };
  differences: number;
  /** The records whose empty fields are filled. Absent from the reports kept before. */
  completed?: { servers: number; items: Array<{ id: string; name: string; asset: InventoryAssetRef | null; fields: string[] }> };
  /** Technologies and utilities typed by hand, completed with the identifiers of a product; `editor` when they had none. */
  identified?: { records: number; items: Array<{ id: string; as: InventoryRecordKind; reference: string | null; name: string; product: string; editor: string | null }> };
  /** The records whose fields take what the inventory says, from a difference. */
  updated?: { servers: number; items: Array<{ id: string; name: string; asset: InventoryAssetRef | null; fields: string[] }> };
  /** The records retired, their server being gone from the source. */
  retired?: { servers: number; items: Array<{ id: string; name: string; asset: InventoryAssetRef | null }> };
  refused: { total: number; items: InventoryRefused[] };
};
export type InventoryPreview = InventoryApplication & { digest: string };
export type InventoryApplied = InventoryApplication & { id: string | null };

export type InventoryReadCounts = {
  servers: number; software: number; installations: number; added: number; updated: number; missing: number; servers_added: number; servers_missing: number;
};
export type InventoryApplyCounts = {
  servers_created: number; servers_linked: number; servers_completed?: number; records_completed?: number; servers_updated?: number; servers_retired?: number; applications_created?: number; deployments?: number; links_removed?: number; technologies: number; utilities?: number; versions: number; links_created: number; links_updated: number;
  operating_systems: number; applications: number; waiting: number; differences: number; refused: number;
};
type ReportHead = { id: string; at: string; by: string | null };
export type InventoryReportRow = ReportHead & { source: string | null; filename: string | null } & (
  | { kind: 'read'; counts: InventoryReadCounts }
  | { kind: 'apply'; counts: InventoryApplyCounts }
);
export type InventoryReport = ReportHead & (
  | { kind: 'read'; source: string | null; filename: string | null; complete: boolean; counts: InventoryReadCounts }
  | ({ kind: 'apply' } & InventoryApplication)
);

/** A deployment of the application, or a new one: in an environment without, or beside the others with its name and its companies (none: all). */
export type InventoryDeploymentChoice = { id: string } | { environment: string; name?: string | null; company_ids?: string[] };
/** What an application offers a server. */
export type InventoryDeploymentOffer = {
  in_service: Array<DeploymentLabelPieces & { id: string }>;
  /** The environments where the application has none. */
  new_in: string[];
  /** Those of the application, which a new deployment may serve; null: the person does not read them. */
  companies: Array<{ id: string; name: string }> | null;
};
export type InventoryDeployments = InventoryDeploymentOffer & {
  /** The one of the server. */
  environment: string | null;
  /** The one answered, else the one proposed; null: nothing to propose. */
  chosen: InventoryDeploymentChoice | null;
};
/** Where the servers of an application go without a question. `items`: the first ones. */
export type InventoryPlacement = InventoryDeploymentOffer & {
  application: InventoryApplicationTarget | InventoryWithheld;
  groups: Array<{ chosen: InventoryDeploymentChoice; servers: number; items: string[] }>;
};

export type InventoryDifference = {
  kind: string;
  server: { id: string; name: string; asset: InventoryAssetRef | null };
  technology: { id: string; reference: string | null; name: string } | null;
  application: InventoryApplicationTarget | InventoryWithheld | null;
  recorded: { version: string | null; installed_version: string | null; source: string | null } | null;
  read: { version: string | null } | null;
  since: string | null;
  /** A server this source no longer reads, and Netbox still does. */
  in_netbox?: boolean;
  /** The same, and GLPI still does. */
  in_glpi?: boolean;
  deployments?: InventoryDeployments;
  /** What it is answered by. Two rows of one key have one answer. */
  key: string;
  /** What both say today, sent back with the answer: one that changed since is not answered. */
  value: string;
  /** Apply can write what the inventory says. Otherwise it is settled on the record. */
  can_take: boolean;
  /** `take`: the next Apply writes it. `keep`: the record keeps what it has, until the inventory says something else. */
  answer: InventoryDifferenceAnswer | null;
};
export type InventoryDifferenceAnswer = 'take' | 'keep';
export type InventoryDifferencePage = InventoryPage<InventoryDifference> & { /** For the same search, whatever the answer asked for. */ counts: { open: number; take: number; keep: number } };

export type InventoryGlpiNotice = { code: 'partial_account' | 'hidden_software' | 'no_software' | 'no_computer' | 'apply_first'; count?: number };
/** The reading of the inventory of GLPI: its connection is the one of the tickets. */
export type InventoryGlpi = {
  connected: boolean;
  enabled: boolean;
  auto_sync: boolean;
  /** A person has read this GLPI once: the automatic reading waits for it. */
  read_once: boolean;
  last: {
    status: 'never' | 'running' | 'success' | 'failure';
    trigger: 'manual' | 'scheduled' | null;
    started_at: string | null;
    finished_at: string | null;
    /** What the automatic reading wrote, of what was already decided. */
    applied: number | null;
    notices: InventoryGlpiNotice[];
    error_code: string | null;
  };
};

type HistoryState<T> = { state: string; decided_by: InventoryDecidedBy; note: string | null } & T;
export type InventoryHistoryEntry<T> = { at: string; by: string | null; before: HistoryState<T> | null; after: HistoryState<T> | null };
export type InventorySoftwareDetail = InventorySoftware & {
  installations: InventoryPage<{
    /** `environment`: the one of its record, or the one it will be created with. */
    server: { id: string; name: string; asset: InventoryAssetRef | null; environment?: string | null };
    version: string | null;
    first_seen_at: string;
    missing_since: string | null;
    applied: boolean;
  }>;
  history: Array<InventoryHistoryEntry<{ target: InventoryTarget | { kind: 'product'; name: string } | null }>>;
};
export type InventoryServerDetail = InventoryServer & {
  /** What was read on it; what was left aside comes last. */
  installed: InventoryPage<Pick<InventorySoftware, 'id' | 'name' | 'publisher' | 'state' | 'target'> & { versions: string[] }>;
  history: Array<InventoryHistoryEntry<{ asset: InventoryAssetRef | null; /** Its number in the source, when it changed. */ number?: string | null; kind?: string | null; environment?: string | null; location_id?: string | null }>>;
};

/** What Apply is limited to: one source. */
export type InventoryScope = { source?: string };

export const inventoryApi = {
  /** `source`: one source alone, here and in the routes below. */
  summary: (source?: string): Promise<InventorySummary> => api.get<InventorySummary>('/inventory/summary', source ? { params: { source } } : undefined),

  listSoftware: (params: InventoryListParams): Promise<InventoryPage<InventorySoftware>> =>
    api.get<InventoryPage<InventorySoftware>>('/inventory/software', { params }),

  listServers: (params: InventoryListParams): Promise<InventoryPage<InventoryServer>> =>
    api.get<InventoryPage<InventoryServer>>('/inventory/servers', { params }),

  softwareDetail: (id: string, params: { page?: number; limit?: number }): Promise<InventorySoftwareDetail> =>
    api.get<InventorySoftwareDetail>(`/inventory/software/${id}`, { params }),

  serverDetail: (id: string, params: { page?: number; limit?: number }): Promise<InventoryServerDetail> =>
    api.get<InventoryServerDetail>(`/inventory/servers/${id}`, { params }),

  /** `ids`: 500 at most, as for the three routes below. */
  decideSoftware: (ids: string[], decision: InventorySoftwareDecision, note?: string, choices?: InventoryChoices): Promise<InventoryDecisionAnswer<InventorySoftware>> =>
    api.post('/inventory/software/decide', { ids, decision, ...(note ? { note } : {}), ...(choices ? { choices } : {}) }),

  undoSoftware: (ids: string[]): Promise<InventoryDecisionAnswer<InventorySoftware>> => api.post('/inventory/software/undo', { ids }),

  decideServers: (ids: string[], decision: InventoryServerDecision, note?: string, choices?: InventoryChoices): Promise<InventoryDecisionAnswer<InventoryServer>> =>
    api.post('/inventory/servers/decide', { ids, decision, ...(note ? { note } : {}), ...(choices ? { choices } : {}) }),

  undoServers: (ids: string[]): Promise<InventoryDecisionAnswer<InventoryServer>> => api.post('/inventory/servers/undo', { ids }),

  differences: (params: { answer?: 'open' | InventoryDifferenceAnswer; q?: string; kind?: string; application?: string; source?: string; page?: number; limit?: number }): Promise<InventoryDifferencePage> =>
    api.get('/inventory/differences', { params }),

  /** `null` takes the answer back. `deployments`: the one chosen, by key. */
  answerDifferences: (keys: string[], answer: InventoryDifferenceAnswer | null, values: Record<string, string>, deployments: Record<string, InventoryDeploymentChoice> = {}): Promise<{ updated: number; skipped: InventorySkipped[] }> =>
    api.post('/inventory/differences/answer', { keys, answer, values, ...(Object.keys(deployments).length > 0 ? { deployments } : {}) }),

  preview: (scope: InventoryScope = {}): Promise<InventoryPreview> => api.post('/inventory/preview', scope),

  apply: (digest: string, scope: InventoryScope = {}): Promise<InventoryApplied> => api.post('/inventory/apply', { digest, ...scope }),

  reports: (params: { page?: number; limit?: number }): Promise<InventoryPage<InventoryReportRow>> => api.get('/inventory/reports', { params }),

  report: (id: string): Promise<InventoryReport> => api.get(`/inventory/reports/${id}`),

  places: (source: string): Promise<{ items: InventoryPlace[] }> => api.get('/inventory/places', { params: { source } }),

  /** The site a place of GLPI is; null forgets the answer. */
  answerPlace: (place: string, site: InventorySiteAnswer | null): Promise<{ items: InventoryPlace[] }> => api.put('/inventory/glpi/places', { place, site }),

  glpi: (): Promise<InventoryGlpi> => api.get('/inventory/glpi'),

  saveGlpi: (input: { enabled?: boolean; auto_sync?: boolean }): Promise<InventoryGlpi> => api.put('/inventory/glpi', input),

  /** Starts a reading: `glpi` then follows it. */
  readGlpi: (): Promise<InventoryGlpi> => api.post('/inventory/glpi/read', {}),

  runKad: (): Promise<{ started: boolean }> => api.post('/inventory/kad/run', {}),
};
