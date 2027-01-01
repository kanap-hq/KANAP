import type {
  InventoryApplication, InventoryDifference, InventoryGlpi, InventoryKad, InventoryNewAsset, InventoryPlace, InventoryPlacement, InventoryServer, InventorySoftware, InventorySiteAnswer, InventorySoftwareType, InventoryTarget,
} from '../api/endpoints/inventory';

/**
 * The software inventory server, in memory, as `doc/api-reference.md` writes it: enough of it for the
 * tests of its screen and for a look at the page in a browser. Type-only imports: Node runs it as is.
 */

/** Where a server goes without a question: a row the differences leave out. */
const PLACED = 'deployment_proposed';

type Answer = { status: number; data: unknown };
type Params = Record<string, unknown>;
/** What the rules say of a row: where an undo brings it back. */
type Ruled<T> = T & { ruled: Partial<T> };

/** A version the record and the inventory say differently, unless told otherwise. */
export function aDifference(key: string, more: Partial<InventoryDifference> = {}): InventoryDifference {
  return {
    key, kind: 'version_differs', server: { id: 'h1', name: 'SRV-01', asset: { id: 'a1', reference: 'AST-1', name: 'SRV-01' } }, technology: { id: 't1', reference: 'TEC-1', name: 'PHP' },
    application: null, recorded: { version: '8.3', installed_version: '8.3.1', source: 'manual' }, read: { version: '8.3.6' }, since: null, value: 'v1', can_take: true, answer: null, ...more,
  };
}

/** What a new server gets when nobody says otherwise. */
export const PROPOSED: InventoryNewAsset = { kind: 'virtual', environment: 'prod', location_id: 'loc-1' };

const zero = { system_component: 0 };

export function aSoftware(id: string, name: string, more: Partial<InventorySoftware> = {}): InventorySoftware {
  return {
    id, name, publisher: 'Example Corp', sources: ['file'], state: 'to_decide', reason: 'name_close', decided_by: 'rule', decided_at: null, decided_by_name: null,
    decision_note: null, for_person: false, target: null,
    candidates: [{ kind: 'cve_name', vendor: 'example', product: name.toLowerCase(), name, editor: 'Example Corp', choice: `cve:${id}`, same_publisher: true, exact_name: true, known_cves: 3, known_exploited: 0 }],
    candidates_withheld: 0, servers: 1, server_names: ['SRV-01'], versions: [{ version: '1.0', servers: 1 }], versions_total: 1, platforms: ['Debian 13'], pending: 1, written: 0, servers_to_decide: 0, known_cves: 3, known_exploited: 0, to_confirm: false, ...more,
  };
}

export function aServer(id: string, name: string, more: Partial<InventoryServer> = {}): InventoryServer {
  return {
    id, name, source: 'file', external_id: name, fqdn: null, serial: null, kind: 'Server', os: { name: 'Debian', version: '13', build: null }, state: 'to_decide',
    reason: 'unknown_server', decided_by: 'rule', decided_by_name: null, decision_note: null, for_person: false, asset: null, proposal: null, candidates: [], software: 12, pending: 12, missing_since: null, ...more,
  };
}

/** Recognised, nothing written, and a server to decide holds it. */
const isWaiting = (row: InventorySoftware) => row.state === 'applied' && row.written === 0 && row.servers_to_decide > 0;
/** The group a row is read in, as the server says it. */
const typeOf = ({ target }: InventorySoftware): InventorySoftwareType | null => (!target ? null : target.kind === 'application' || target.kind === 'new_application' ? 'application' : target.as ?? 'technology');
const named = (target: InventoryTarget | null) => (target && 'name' in target ? target.name : '');

export class FakeInventory {
  software: Ruled<InventorySoftware>[];
  servers: Ruled<InventoryServer>[];
  differences: InventoryDifference[] = [];
  /** What was chosen for a server before a person answered. */
  private proposed = new Map<string, NonNullable<InventoryDifference['deployments']>['chosen']>();
  /** The records typed by hand that Apply completes, and the deployments it creates. */
  identified: NonNullable<InventoryApplication['identified']>['items'] = [];
  deployments: NonNullable<InventoryApplication['applications']['deployments']>['items'] = [];
  /** The technologies the operating systems of its servers add. */
  systems: string[] = [];
  reports: Array<Record<string, unknown> & { id: string }> = [];
  kad: InventoryKad | undefined;
  glpi: InventoryGlpi = {
    connected: false, enabled: false, auto_sync: false, read_once: false,
    last: { status: 'never', trigger: null, started_at: null, finished_at: null, applied: null, notices: [], error_code: null },
  };
  /** The links the next answers to a decision say are left on the records. */
  leftLinks = 0;
  /** Every request, in order: `POST /inventory/software/decide`, its parameters or its body. */
  calls: Array<{ route: string; sent: Params }> = [];
  /** The next answer to a route, once, in place of the usual one. */
  once = new Map<string, Answer>();
  read = true;
  /** The setting: off, a new utility is left aside. */
  utilities = true;
  private version = 1;

  constructor(software: InventorySoftware[] = [], servers: InventoryServer[] = []) {
    const ruled = <T extends object>(row: T): Ruled<T> => ({ ...row, ruled: { ...row } });
    this.software = software.map(ruled);
    this.servers = servers.map(ruled);
  }

  handle(method: string, path: string, params: Params = {}, body: Params = {}): Answer {
    const route = `${method} ${path}`;
    this.calls.push({ route, sent: method === 'GET' ? params : body });
    const next = this.once.get(route);
    if (next) { this.once.delete(route); return next; }
    const ok = (data: unknown): Answer => ({ status: 200, data });
    if (route === 'GET /inventory/glpi') return ok(this.glpi);
    if (route === 'POST /inventory/glpi/read') { this.glpi = { ...this.glpi, last: { ...this.glpi.last, status: 'running', trigger: 'manual' } }; return ok(this.glpi); }
    if (route === 'GET /inventory/places') return ok({ items: this.places(params.source) });
    if (route === 'PUT /inventory/glpi/places') {
      const { place, site } = body as { place: string; site: InventorySiteAnswer | null };
      this.version += 1;
      this.servers.filter((row) => row.place === place || row.place?.startsWith(`${place} > `)).forEach((row) => {
        if (site) Object.assign(row, { state: 'ready', reason: 'unknown_server', proposal: { action: 'create', asset: { ...PROPOSED, location_id: null, ...site } } });
        else Object.assign(row, row.ruled);
      });
      return ok({ items: this.places('glpi') });
    }
    if (route === 'GET /inventory/summary') return ok(this.summary(params));
    if (route === 'GET /inventory/software') return ok(this.page(this.filtered(this.listed(), params, this.softwareOrder(params)).filter((row) => !params.type || row.type === params.type), params));
    if (route === 'GET /inventory/servers') return ok(this.page(this.filtered(this.servers, params, (a, b) => a.name.localeCompare(b.name)).filter((row) => (!params.updates || !!row.updates) && (!params.not_reason || row.reason !== params.not_reason) && (!params.place || row.place === params.place) && (!params.action || row.proposal?.action === params.action)), params));
    if (route === 'GET /inventory/differences') {
      const q = String(params.q ?? '').toLowerCase();
      // Where the servers go is read when it is asked for, as no question.
      const found = this.differences.filter((row) => (params.kind ? row.kind === params.kind : row.kind !== PLACED) && (!params.application || (row.application as { id?: string } | null)?.id === params.application) && [row.server.name, row.technology?.name ?? ''].some((name) => name.toLowerCase().includes(q)));
      const of = (answer: unknown) => found.filter((row) => (row.answer ?? 'open') === answer);
      const count = (answer: string) => new Set(of(answer).map(({ key }) => key)).size;
      return ok({ ...this.page(params.answer ? of(params.answer) : found, params), counts: { open: count('open'), take: count('take'), keep: count('keep') } });
    }
    if (route === 'POST /inventory/differences/answer') {
      const keys = body.keys as string[];
      this.version += 1;
      const seen = (body.values ?? {}) as Record<string, string>;
      const changed = body.answer ? keys.filter((key) => this.differences.some((row) => row.key === key && seen[key] !== undefined && seen[key] !== row.value)) : [];
      const known = keys.filter((key) => !changed.includes(key) && this.differences.some((row) => row.key === key && (body.answer !== 'take' || row.can_take)));
      const places = (body.deployments ?? {}) as Record<string, NonNullable<InventoryDifference['deployments']>['chosen']>;
      this.differences.forEach((row) => {
        if (!known.includes(row.key)) return;
        row.answer = body.answer as InventoryDifference['answer'];
        if (!row.deployments) return;
        if (!this.proposed.has(row.key)) this.proposed.set(row.key, row.deployments.chosen);
        row.deployments = { ...row.deployments, chosen: places[row.key] ?? (row.kind === PLACED && !body.answer ? this.proposed.get(row.key)! : row.deployments.chosen) };
      });
      return ok({ updated: known.length, skipped: keys.filter((key) => !known.includes(key)).map((id) => ({ id, reason: changed.includes(id) ? 'changed' : 'settled_on_record' })) });
    }
    if (route === 'POST /inventory/preview') return ok({ digest: `v${this.version}`, ...this.plan() });
    if (route === 'POST /inventory/apply') return this.apply(body);
    if (route === 'GET /inventory/reports') return ok(this.page(this.reports.map(({ detail: _detail, ...row }) => row), params));
    if (route === 'POST /inventory/kad/run') { this.kad = { state: 'running', remaining: this.software.filter(({ state }) => state === 'to_decide').length }; return ok({ started: true }); }
    const report = /^GET \/inventory\/reports\/(.+)$/.exec(route);
    if (report) return ok(this.reports.find(({ id }) => id === report[1])?.detail);
    const detail = /^GET \/inventory\/(software|servers)\/(.+)$/.exec(route);
    if (detail?.[1] === 'software') {
      const row = this.software.find(({ id }) => id === detail[2]);
      return ok({
        ...row, history: [{ at: '2026-12-26T10:00:00Z', by: 'Ada Example', before: { state: 'to_decide', target: null, decided_by: 'rule', note: null }, after: { state: 'ready', target: { kind: 'product', name: row?.name }, decided_by: 'person', note: null } }],
        installations: { items: [{ server: { id: 'h1', name: 'SRV-01', asset: null }, version: '1.0', first_seen_at: '2026-12-26T09:00:00Z', missing_since: null, applied: false }], total: 1, page: 1, limit: 50 },
      });
    }
    if (detail) {
      const installed = this.software.map(({ id, name, publisher, state, target }) => ({ id, name, publisher, state, target, versions: ['1.0'] }));
      return ok({ ...this.servers.find(({ id }) => id === detail[2]), installed: { items: installed, total: installed.length, page: 1, limit: 50 }, history: [] });
    }
    const decision = /^POST \/inventory\/(software|servers)\/(decide|undo)$/.exec(route);
    if (decision) return ok(this.decide(decision[1] as 'software' | 'servers', decision[2] === 'undo', body));
    return { status: 404, data: { message: `No route ${route}` } };
  }

  /** The software as its lists give it. */
  private listed(): InventorySoftware[] {
    return this.software.map(({ ruled: _ruled, ...row }) => {
      const type = typeOf(row);
      const left = !this.utilities && row.state === 'ready' && type === 'utility' && row.decided_by !== 'person' && row.target?.kind !== 'technology';
      return { ...row, type, ...(left ? { state: 'set_aside' as const, reason: 'utility' } : {}) };
    });
  }

  private summary(params: Params) {
    const of = (source: string) => this.servers.filter((row) => row.source === source).length;
    const servers = this.servers.filter(({ source }) => !params.source || source === params.source);
    const software = this.listed().filter(({ sources }) => !params.source || sources.includes(String(params.source)));
    const held = ['file', 'glpi'].filter((source) => of(source) > 0);
    const count = (rows: Array<{ state: string }>, states: string[]) => Object.fromEntries(states.map((state) => [state, rows.filter((row) => row.state === state).length]));
    const reasons = (rows: Array<{ state: string; reason: string }>) => rows.filter(({ state }) => state === 'set_aside')
      .reduce<Record<string, number>>((all, { reason }) => ({ ...all, [reason]: (all[reason] ?? 0) + 1 }), {});
    const desks = servers.filter(({ state, reason }) => state === 'set_aside' && reason === 'workstation');
    const states = ['to_decide', 'ready', 'applied', 'set_aside'];
    return {
      servers_to_update: servers.filter((row) => row.state === 'applied' && row.updates).length,
      records_to_complete: this.identified.length,
      places_to_decide: ((unplaced) => ({ places: new Set(unplaced.map(({ place }) => place)).size, servers: unplaced.length }))(servers.filter(({ state, reason }) => state === 'to_decide' && reason === 'site_unknown')),
      waiting_for_server: this.software.filter(isWaiting).length,
      sources: this.read ? (held.length > 0 ? held : ['file']).map((source) => ({ source, last_read_at: '2026-12-26T10:43:00Z', filename: source === 'file' ? 'inventory.csv' : null, servers: of(source), installations: 973 })) : [],
      software: count(software, states),
      servers: count(servers, [...states, 'missing']),
      ready_types: Object.fromEntries(['application', 'technology', 'utility'].map((type) => [type, software.filter((row) => row.state === 'ready' && row.type === type).length])),
      utilities_inventoried: this.utilities,
      workstations: { total: desks.length, systems: Array.from(new Set(desks.map(({ os }) => os?.name ?? ''))) },
      decided_by_kad: { software: this.software.filter(({ decided_by }) => decided_by === 'kad').length, servers: this.servers.filter(({ decided_by }) => decided_by === 'kad').length },
      suggested_by_kad: { software: software.filter(({ state, suggested }) => state === 'to_decide' && suggested).length, servers: servers.filter(({ state, suggested }) => state === 'to_decide' && suggested).length },
      set_aside_reasons: { software: { ...zero, ...reasons(software) }, servers: reasons(servers) },
      ...(this.kad ? { kad: this.kad } : {}),
    };
  }

  /** The places of the servers that wait for a site; the others need no question. */
  private places(source: unknown): InventoryPlace[] {
    const waiting = this.servers.filter((row) => row.source === source && row.state === 'to_decide' && row.reason === 'site_unknown');
    const all = Array.from(new Set(waiting.map(({ place }) => place!))).sort();
    return all.map((place) => {
      const names = waiting.filter((row) => row.place === place).map(({ name }) => name);
      const above = place.split(' > ').slice(0, -1).join(' > ');
      const beside = all.filter((other) => above && other !== place && other.startsWith(`${above} > `)).length;
      return { place, servers: names.length, asked: names.length, asked_names: names.slice(0, 3), site: null, beside: beside > 0 ? { place: above, places: beside } : null };
    });
  }

  private softwareOrder(params: Params) {
    const sign = params.direction === 'asc' ? 1 : -1;
    return (a: InventorySoftware, b: InventorySoftware) => (
      params.sort === 'name' ? sign * a.name.localeCompare(b.name)
        : params.sort === 'servers' ? sign * (a.servers - b.servers) || a.name.localeCompare(b.name)
          : sign * ((a.known_cves ?? -1) - (b.known_cves ?? -1)) || a.name.localeCompare(b.name));
  }

  private filtered<T extends { source?: string; sources?: string[]; state: string; reason: string; name: string; decided_by: string; suggested?: string | null }>(rows: T[], params: Params, order: (a: T, b: T) => number): T[] {
    const q = String(params.q ?? '').toLowerCase();
    return rows.filter((row) => row.state === (params.state ?? 'to_decide') && (!params.source || (row.sources ?? [row.source]).includes(String(params.source))) && (!params.reason || row.reason === params.reason)
      && (!params.decided_by || row.decided_by === params.decided_by) && (!params.suggested || !!row.suggested) && row.name.toLowerCase().includes(q)).sort(order);
  }

  private page<T>(rows: T[], params: Params) {
    const page = Number(params.page ?? 1);
    const limit = Number(params.limit ?? 50);
    return { items: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit };
  }

  private decide(kind: 'software' | 'servers', undo: boolean, body: Params) {
    const ids = body.ids as string[];
    const decision = (body.decision ?? {}) as { action: string; target?: { kind: string; id?: string; name?: string }; asset_id?: string; asset?: InventoryNewAsset; site?: InventorySiteAnswer };
    const skipped: Array<{ id: string; reason: string }> = [];
    const items: unknown[] = [];
    this.version += 1;
    const asked = decision;
    ids.forEach((id) => {
      const decision = { ...asked };
      const row = (kind === 'software' ? this.software : this.servers).find((item) => item.id === id);
      if (!row) { skipped.push({ id, reason: 'not_found' }); return; }
      if (undo) { Object.assign(row, row.ruled); items.push(row); return; }
      if (decision.action === 'accept') {
        const proposed = row.suggested ?? row.candidates[0]?.choice;
        const seen = (body.choices as Record<string, string> | undefined)?.[id];
        if (proposed && seen && seen !== proposed) { skipped.push({ id, reason: 'changed' }); return; }
        if (proposed === 'set_aside') decision.action = 'set_aside';
        if (proposed === 'utility') Object.assign(decision, { action: 'link', target: { kind: 'new', name: row.name, as: 'utility' } });
      }
      const by = { decided_by: 'person', decided_by_name: 'Ada Example', reason: 'person', decision_note: body.note ?? null, suggested: null };
      if (decision.action === 'set_aside') Object.assign(row, by, { state: 'set_aside', target: null, proposal: null, asset: null });
      else if (decision.action === 'create') Object.assign(row, by, { state: 'ready', proposal: { action: 'create', asset: decision.asset ?? (decision.site ? { ...PROPOSED, location_id: null, ...decision.site } : PROPOSED) } });
      else {
        const [first] = row.candidates;
        if (decision.action === 'accept' && !first) { skipped.push({ id, reason: 'no_candidate' }); return; }
        if (decision.action === 'accept' && 'taken' in first && first.taken) { skipped.push({ id, reason: 'record_taken' }); return; }
        if (kind === 'software') Object.assign(row, by, { state: 'ready', target: decision.action === 'accept' ? first : decision.target?.id ? { reference: null, editor: null, name: decision.target.id, ...decision.target } : { editor: null, ...decision.target } });
        else Object.assign(row, by, { state: 'ready', proposal: { action: 'link' }, asset: decision.action === 'accept' ? first : { id: decision.asset_id, reference: null, name: decision.asset_id } });
      }
      items.push(row);
    });
    return { updated: items.length, skipped, items, left_links: this.leftLinks };
  }

  private plan(): InventoryApplication {
    const software = this.software.filter(({ state }) => state === 'ready');
    const servers = this.servers.filter(({ state }) => state === 'ready');
    const creates = servers.filter(({ proposal }) => proposal?.action === 'create');
    const fresh = software.filter(({ target }) => target?.kind !== 'technology' && target?.kind !== 'application');
    const made = (type: InventorySoftwareType) => fresh.filter((row) => typeOf(row) === type);
    const createdAs = (type: InventorySoftwareType) => ({ created: made(type).length, items: made(type).slice(0, 100).map(({ target, servers: on }) => ({ target: target!, servers: on })) });
    const systems = this.systems.map((name) => ({ target: { kind: 'new' as const, name, editor: null }, servers: 1 }));
    const technologies = createdAs('technology');
    return {
      servers: { created: creates.length, linked: servers.length - creates.length, asked: 0, items: servers.slice(0, 100).map((row) => ({ id: row.id, name: row.name, action: row.proposal?.action ?? 'link', asset: row.asset, same_as: null })) },
      technologies: { created: technologies.created + systems.length, items: [...technologies.items, ...systems] },
      utilities: createdAs('utility'),
      versions: { created: 0, items: software.slice(0, 0).map(({ target }) => ({ technology: named(target), label: '' })) },
      links: {
        created: software.reduce((sum, row) => sum + row.servers, 0), updated: 0, unchanged: 0,
        items: software.slice(0, 100).map(({ target }) => ({ action: 'create' as const, technology: named(target), version: '2.4.58', server: 'SRV-01' })),
      },
      operating_systems: { written: servers.length + this.servers.filter((row) => row.updates).length, unchanged: 0, items: servers.slice(0, 100).map(({ name }) => ({ server: name, system: 'Debian 13' })), technologies: { created: systems.length, items: systems } },
      applications: { assigned: 0, created: made('application').length, created_names: made('application').map(({ target }) => named(target)), withheld: 0, items: [], deployments: { created: this.deployments.length, items: this.deployments }, placements: this.placements() },
      identified: { records: this.identified.length, items: this.identified },
      waiting: { software: this.software.filter(({ state }) => state === 'to_decide').length, servers: this.servers.filter(({ state }) => state === 'to_decide').length, installations: this.software.filter(({ state }) => state === 'to_decide').length },
      differences: 0,
      updated: { servers: this.differences.filter(({ kind, answer }) => answer === 'take' && kind !== PLACED).length, items: [] },
      refused: { total: 0, items: [] },
    };
  }

  /** By application, then by deployment. */
  private placements(): InventoryPlacement[] {
    const found = new Map<string, InventoryPlacement>();
    for (const { kind, application, deployments, server } of this.differences) {
      if (kind !== PLACED) continue;
      const { chosen, environment: _, ...offer } = deployments!;
      const placement = found.get(JSON.stringify(application)) ?? { application: application!, ...offer, groups: [] };
      const same = placement.groups.find((group) => JSON.stringify(group.chosen) === JSON.stringify(chosen));
      if (same) { same.servers += 1; if (same.items.length < 3) same.items.push(server.name); } else placement.groups.push({ chosen: chosen!, servers: 1, items: [server.name] });
      found.set(JSON.stringify(application), placement);
    }
    return Array.from(found.values());
  }

  private apply(body: Params): Answer {
    if (body.digest !== `v${this.version}`) {
      return { status: 409, data: { statusCode: 409, code: 'inventory_changed', message: 'The inventory changed.', preview: { digest: `v${this.version}`, ...this.plan() } } };
    }
    const report = { id: `r${this.reports.length + 1}`, ...this.plan() };
    this.servers.forEach((row) => { delete row.updates; });
    [...this.software, ...this.servers].forEach((row) => { if (row.state === 'ready') row.state = 'applied'; });
    this.differences = this.differences.filter(({ answer }) => answer !== 'take');
    this.identified = [];
    this.deployments = [];
    this.systems = [];
    this.version += 1;
    this.reports.unshift({
      id: report.id, kind: 'apply', at: '2026-12-26T11:00:00Z', by: 'Ada Example', source: null, filename: null,
      counts: { servers_created: report.servers.created, servers_linked: report.servers.linked, technologies: report.technologies.created, versions: 0, links_created: report.links.created, links_updated: 0, operating_systems: 0, applications: 0, waiting: 0, differences: 0, refused: 0 },
      detail: { kind: 'apply', at: '2026-12-26T11:00:00Z', by: 'Ada Example', ...report },
    });
    return { status: 200, data: report };
  }
}
