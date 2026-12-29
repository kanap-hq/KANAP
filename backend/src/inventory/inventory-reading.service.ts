import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { assetNameKey } from '../assets/asset-rules';
import { writeAuditLog, writeAuditLogs } from '../audit/audit.service';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { withAnswers, type KeptAnswer } from './difference-answers';
import { InventoryKadService } from './inventory-kad.service';
import { TechnologyCpeEvents } from '../technologies/technology-cpe-events';
import { InventoryNamesService } from './inventory-names.service';
import {
  boundedText, INVENTORY_HOST_TYPE, INVENTORY_LIMITS, INVENTORY_LINK_SOURCE, INVENTORY_REPORT_TABLE, type InventoryDecider, type InventoryHost, type InventoryOpts, type InventorySource, type SoftwareTarget,
} from './inventory.types';
import { lockInventory } from './inventory-memory';
import { writtenOnceSql } from './inventory-plan';
import { withoutNestedLoops } from './inventory-statement';
import { newServerDefaults, type NewAsset } from './new-server';
import { placeText } from './server-places';
import { recognizeServer, usableSerial, type ObservedHost, type ServerRecognition } from './server-recognition';
import { isPackage, softwareIdentity, softwareVersion, surerPublisher, type SoftwareIdentity } from './software-name';
import { alignProducts, createdKind, recognize, targetKey } from './software-recognition';

/** What a reading found and changed, as its report says it. */
export type ReadingCounts = {
  servers: number;
  software: number;
  installations: number;
  /** Installations new, whose version changed, and no longer there. */
  added: number;
  updated: number;
  missing: number;
  servers_added: number;
  servers_missing: number;
};

export const noReading = (): ReadingCounts => ({ servers: 0, software: 0, installations: 0, added: 0, updated: 0, missing: 0, servers_added: 0, servers_missing: 0 });

type StoredHost = { id: string; external_id: string; asset_id: string | null; state: string; observed: ObservedHost; proposal: Proposal; candidate_asset_ids: string[] };
type Machine = { source: string; external_id: string; observed: ObservedHost };
type StoredInstallation = { id: string; host_id: string; software_id: string; version: string; written: boolean; /** A decision let go of its link, which it still knows (`LET_GO`). */ left: boolean | null; missing: boolean };

/**
 * What Kad would answer to a question he may not settle (`choice`, of its closed list) and why he may not
 * (`doubt`). Nobody has decided: the row stays to decide. A software keeps it in `target`, which means what
 * it becomes only with its `target_kind`.
 */
export type Suggestion = { choice: string; doubt: string };

/** What becomes of a machine (`asset_external_links.proposal`). Without `action`: to decide. */
export type Proposal = {
  by: InventoryDecider;
  reason: string;
  action?: 'link' | 'create' | 'set_aside';
  asset_id?: string;
  asset?: NewAsset;
  /** When, who (the user, when a person decided) and why, and since when a complete reading leaves the machine out. */
  at?: string;
  person?: string;
  note?: string;
  /** On a question: what Kad would answer, for a person to confirm. */
  suggested?: Suggestion;
  /** A person took a decision back: Kad does not answer in their place. */
  for_person?: true;
  missing_since?: string;
  /** The fields of the record this machine filled, or tried to: never again. The exact numbers it filled on the links of others too (`filledNumber`). */
  filled?: string[];
  /** What a person answered to its differences, by their key (`difference-answers.ts`). */
  answers?: Record<string, KeptAnswer>;
};

/** What the history of a machine keeps of it, before and after a decision. */
export const auditedServer = ({ name, state, asset_id, proposal: { asset, by, note } }: { name: string; state: string; asset_id: string | null; proposal: Proposal }) => ({
  name, state: state === 'applied' ? 'ready' : state, decision_maker: by, decision_note: note ?? null, asset_id, kind: asset?.kind ?? null, environment: asset?.environment ?? null, location_id: asset?.location_id ?? null,
});

/** A software in the audit log: the record it becomes by its id, a product nobody has a record of yet by its name. */
export const auditedSoftware = ({ name, publisher, state, target, decided_as, decision_note }: { name: string; publisher: string | null; state: string; target: SoftwareTarget | null; decided_as: string | null; decision_note: string | null }) => ({
  name, publisher, state: state === 'applied' ? 'ready' : state, decision_maker: decided_as ?? 'rule', decision_note,
  technology_id: target?.kind === 'technology' ? target.id : null, application_id: target?.kind === 'application' ? target.id : null, product: target && 'name' in target ? target.name : null,
});

export const HOSTS_PER_BATCH = 100;
/** Up to so many workstations left aside, their software is read with them (`workstations`). */
export const WORKSTATIONS_READ = 200;

const stable = (value: unknown): string => JSON.stringify(value, (_, item) => (
  item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1))) : item));

/**
 * Takes in what an inventory says (`inventory.types.ts`), whatever the source: the machines go to
 * `asset_external_links`, the software and its installations to the two inventory tables. Nothing is
 * written on a server, a technology or an application: that is `InventoryApplyService`.
 *
 * A source reads by batches of machines, in one transaction or several: `follow` once with all of them,
 * `readHosts` for each batch, then `finish` once, which recognises what is new and signs the reading. Only the differences are
 * written: a reading that changes nothing leaves its report and nothing else.
 */
@Injectable()
export class InventoryReadingService {
  constructor(
    private readonly names: InventoryNamesService,
    private readonly kad: InventoryKadService,
    private readonly cpeEvents: TechnologyCpeEvents,
    private readonly itOps: ItOpsSettingsService,
  ) {}

  /** The whole reading of a source at once. */
  async read(source: InventorySource, hosts: readonly InventoryHost[], opts: InventoryOpts, reading: { complete: boolean; filename?: string | null }): Promise<ReadingCounts> {
    const total = noReading();
    const read = hosts.flatMap(({ host }) => boundedText(host.external_id, INVENTORY_LIMITS.externalId) ?? []);
    total.servers_missing = await this.follow(source, hosts, opts, { complete: reading.complete, read });
    for (let start = 0; start < hosts.length; start += HOSTS_PER_BATCH) {
      const counts = await this.readHosts(source, hosts.slice(start, start + HOSTS_PER_BATCH), opts);
      for (const key of Object.keys(total) as Array<keyof ReadingCounts>) total[key] += counts[key];
    }
    return this.finish(source, opts, { ...reading, counts: total, read });
  }

  /**
   * Before the batches: a row follows its machine when the source gives it another number, with its record
   * and all that was written for it. The same machine: the same serial number, or, when neither has one,
   * the same name, and one machine alone. A row whose number the source still lists stays where it is.
   *
   * `moved`: the source is at another address, where every number names another machine until the same
   * rule finds it. A row nobody matches is missing, or leaves when nothing was decided on it: whatever
   * now has its number is a machine nobody knows. Returns how many are.
   */
  async follow(source: InventorySource, hosts: readonly InventoryHost[], opts: InventoryOpts, { complete, read, moved = false }: { complete: boolean; read: readonly string[]; moved?: boolean }): Promise<number> {
    const { manager: mg, tenantId, userId = null, audit } = opts;
    if (read.length === 0) return 0;
    await lockInventory(mg, tenantId);
    const stored = await this.hosts(mg, tenantId, source);
    const listed = new Set(read);
    const lost = stored.filter((row) => moved || row.state === 'missing' || (complete && !listed.has(row.external_id)));
    if (lost.length === 0) return 0;
    const kept = await this.kept(mg, tenantId, stored);
    const numbers = new Map<string, string[]>();
    for (const { host } of hosts) {
      const [id, name] = [boundedText(host.external_id, INVENTORY_LIMITS.externalId), boundedText(host.name, INVENTORY_LIMITS.host)];
      if (!id || !name) continue;
      const key = machineKey(name, boundedText(host.serial, INVENTORY_LIMITS.host));
      numbers.set(key, [...(numbers.get(key) ?? []), id]);
    }
    const rivals = new Map<string, number>();
    const candidates = lost.filter((row) => moved || kept.has(row.id)).map((row) => ({ row, key: machineKey(row.observed.name, row.observed.serial) }));
    for (const { key } of candidates) rivals.set(key, (rivals.get(key) ?? 0) + 1);
    const byNumber = new Map(stored.map((row) => [row.external_id, row]));
    const followed: Array<{ row: StoredHost; to: string }> = [];
    const replaced: StoredHost[] = [];
    const left: StoredHost[] = [];
    for (const { row, key } of candidates) {
      const found = numbers.get(key) ?? [];
      if (found.includes(row.external_id)) continue;
      const to = found.length === 1 && rivals.get(key) === 1 ? found[0] : null;
      const holder = to && !moved ? byNumber.get(to) : undefined;
      if (to && !(holder && kept.has(holder.id))) {
        followed.push({ row, to });
        // The machine was read under both numbers for a while: a question nobody answered.
        if (holder) replaced.push(holder);
      } else if (moved) left.push(row);
    }
    const missing = await this.leave(mg, tenantId, left, kept);
    if (replaced.length > 0) await mg.query(`DELETE FROM asset_external_links WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, replaced.map(({ id }) => id)]);
    // Out of the way first: two machines may have exchanged their numbers.
    const renumbered = [...left, ...followed.map(({ row }) => row)].map(({ id }) => id);
    if (renumbered.length > 0) await mg.query(`UPDATE asset_external_links SET external_id = 'gone:' || id, updated_at = now() WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, renumbered]);
    if (followed.length > 0) {
      await mg.query(
        `UPDATE asset_external_links h SET external_id = w.number FROM unnest($2::uuid[], $3::text[]) AS w(id, number) WHERE h.tenant_id = $1 AND h.id = w.id`,
        [tenantId, followed.map(({ row }) => row.id), followed.map(({ to }) => to)],
      );
      const said = (row: StoredHost, state: string, number?: string) => ({ ...auditedServer({ name: row.observed.name, state, asset_id: row.asset_id, proposal: row.proposal }), state, ...(number ? { external_number: number } : {}) });
      await writeAuditLogs(mg, followed.filter(({ row }) => kept.has(row.id)).map(({ row, to }) => ({
        table: 'inventory_servers', recordId: row.id, action: 'update' as const, userId, ...audit,
        before: said(row, row.state === 'missing' ? 'missing' : stateOf(row), row.external_id.startsWith('gone:') ? undefined : row.external_id), after: said(row, stateOf(row), to),
      })));
    }
    return missing;
  }

  /** One batch of machines with all their software: what a machine no longer lists is gone from it, unless the source could not read it whole. */
  async readHosts(source: InventorySource, hosts: readonly InventoryHost[], opts: InventoryOpts): Promise<ReadingCounts> {
    const { manager: mg, tenantId } = opts;
    await lockInventory(mg, tenantId);
    const counts = noReading();
    const wanted = new Map<string, { observed: ObservedHost; software: Map<string, { identity: SoftwareIdentity; versions: Set<string> }> }>();
    const identities = new Map<string, SoftwareIdentity>();
    const partly = new Set<string>();
    for (const { host, os, software, partial } of hosts) {
      const externalId = boundedText(host.external_id, INVENTORY_LIMITS.externalId);
      const name = boundedText(host.name, INVENTORY_LIMITS.host);
      if (!externalId || !name) continue;
      const seen = new Map<string, { identity: SoftwareIdentity; versions: Set<string> }>();
      for (const item of software) {
        const identity = softwareIdentity(item);
        if (!identity) continue;
        const known = identities.get(identity.key);
        // A part of the system for one machine and a program for another: it is a program.
        if (!known) identities.set(identity.key, identity);
        else {
          if (known.component && !identity.component) known.component = null;
          if (isPackage(known)) known.publisher = surerPublisher(known.publisher, identity.publisher);
        }
        const entry = seen.get(identity.key) ?? { identity, versions: new Set<string>() };
        entry.versions.add(softwareVersion(item) ?? '');
        seen.set(identity.key, entry);
      }
      // A version read beside "no version" says more: the empty one is dropped.
      for (const { versions } of seen.values()) if (versions.size > 1) versions.delete('');
      wanted.set(externalId, { observed: observedOf(host, os, name), software: seen });
      if (partial) partly.add(externalId);
    }
    counts.servers = wanted.size;
    counts.software = identities.size;
    const softwareIds = await this.storeSoftware(mg, tenantId, Array.from(identities.values()));
    const hostIds = await this.storeHosts(mg, tenantId, source, wanted, counts);

    const stored: StoredInstallation[] = await mg.query(
      `SELECT id, host_id, software_id, version, COALESCE(${writtenOnceSql('i')}, false) AS written, applied_to LIKE 'link:%' AS left, missing_since IS NOT NULL AS missing
         FROM inventory_installations i WHERE tenant_id = $1 AND host_id = ANY($2::uuid[]) ORDER BY host_id, software_id, version`,
      [tenantId, Array.from(hostIds.values())],
    );
    const before = new Map<string, StoredInstallation[]>();
    for (const row of stored) {
      const key = `${row.host_id}|${row.software_id}`;
      const list = before.get(key);
      if (list) list.push(row);
      else before.set(key, [row]);
    }
    const inserted: Array<{ host_id: string; software_id: string; version: string }> = [];
    const changed: Array<{ id: string; version: string }> = [];
    const back: string[] = [];
    const gone: string[] = [];
    const dropped: string[] = [];
    const leaves = (rows: readonly StoredInstallation[]) => {
      for (const row of rows) {
        if (!row.written) dropped.push(row.id);
        else if (!row.missing) gone.push(row.id);
      }
    };
    for (const [externalId, host] of wanted) {
      const hostId = hostIds.get(externalId)!;
      const unread = partly.has(externalId);
      for (const [softwareKey, { versions }] of host.software) {
        const softwareId = softwareIds.get(softwareKey)!;
        const key = `${hostId}|${softwareId}`;
        const rows = before.get(key) ?? [];
        before.delete(key);
        counts.installations += versions.size;
        for (const row of rows) if (versions.has(row.version) && row.missing) back.push(row.id);
        const left = rows.filter((row) => !versions.has(row.version));
        const news = Array.from(versions).filter((version) => !rows.some((row) => row.version === version)).sort();
        // An update: the row follows the version, so that its link does too.
        for (const version of news) {
          const row = left.find((item) => item.written) ?? left.find((item) => item.left) ?? left[0];
          if (!row) { inserted.push({ host_id: hostId, software_id: softwareId, version }); continue; }
          left.splice(left.indexOf(row), 1);
          changed.push({ id: row.id, version });
        }
        if (!unread) leaves(left);
      }
    }
    const unreadIds = new Set(Array.from(partly, (externalId) => hostIds.get(externalId)));
    for (const rows of before.values()) if (!unreadIds.has(rows[0].host_id)) leaves(rows);

    if (inserted.length > 0) {
      await mg.query(
        `INSERT INTO inventory_installations (tenant_id, host_id, software_id, version)
         SELECT $1, host_id, software_id, version FROM unnest($2::uuid[], $3::uuid[], $4::text[]) AS i(host_id, software_id, version)`,
        [tenantId, inserted.map((row) => row.host_id), inserted.map((row) => row.software_id), inserted.map((row) => row.version)],
      );
    }
    if (changed.length > 0) {
      // Nothing to write again when the link is another's, nor for an application whose version is not written on the server.
      await withoutNestedLoops(mg,
        `UPDATE inventory_installations i SET version = c.version, missing_since = NULL,
                applied_version = CASE WHEN (i.assignment_id IS NOT NULL AND i.link_id IS NULL) OR (i.link_id IS NOT NULL AND NOT EXISTS (
                  SELECT 1 FROM asset_technologies at WHERE at.tenant_id = i.tenant_id AND at.id = i.link_id AND at.source = '${INVENTORY_LINK_SOURCE}' AND at.source_ref = $4)) THEN c.version ELSE i.applied_version END
           FROM unnest($2::uuid[], $3::text[]) AS c(id, version) WHERE i.tenant_id = $1 AND i.id = c.id`,
        [tenantId, changed.map((row) => row.id), changed.map((row) => row.version), source],
      );
    }
    if (back.length > 0) await mg.query(`UPDATE inventory_installations SET missing_since = NULL WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, back]);
    if (gone.length > 0) await mg.query(`UPDATE inventory_installations SET missing_since = now() WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, gone]);
    if (dropped.length > 0) await mg.query(`DELETE FROM inventory_installations WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, dropped]);
    counts.added = inserted.length + back.length;
    counts.updated = changed.length;
    counts.missing = gone.length + dropped.length;
    return counts;
  }

  /**
   * Ends a reading: the machines a complete one no longer lists are missing, the software nobody
   * decided on is recognised with what the workspace holds now, the report is written, and Kad is
   * asked to look at what is left once the reading has committed.
   */
  async finish(
    source: InventorySource,
    opts: InventoryOpts,
    reading: { complete: boolean; read: readonly string[]; counts: ReadingCounts; filename?: string | null },
  ): Promise<ReadingCounts> {
    const { manager: mg, tenantId } = opts;
    await lockInventory(mg, tenantId);
    // The batches count the software each one lists: here, all of the reading's, once.
    const [{ software }] = await withoutNestedLoops<Array<{ software: number }>>(mg,
      `SELECT count(DISTINCT i.software_id)::int AS software FROM inventory_installations i
         JOIN asset_external_links h ON h.tenant_id = i.tenant_id AND h.id = i.host_id AND h.source = $2 AND h.external_type = $3 AND h.external_id = ANY($4::text[])
        WHERE i.tenant_id = $1 AND i.missing_since IS NULL`,
      [tenantId, source, INVENTORY_HOST_TYPE, reading.read],
    );
    const counts = { ...reading.counts, software };
    if (reading.complete && reading.read.length > 0) {
      counts.servers_missing += await this.missingHosts(mg, tenantId, source, reading.read);
      await this.namesakesAgain(mg, tenantId, source);
    }
    await this.settlePlaces(source, opts);
    await this.recognizeAgain(mg, tenantId);
    await this.cpeEvents.emitPackages({ manager: mg, tenantId });
    await writeAuditLog(mg, {
      table: INVENTORY_REPORT_TABLE, recordId: randomUUID(), action: 'read', before: null,
      after: { source, filename: reading.filename ?? null, complete: reading.complete, counts }, userId: opts.userId ?? null, ...opts.audit,
    });
    await this.kad.afterReading(opts);
    return counts;
  }

  /**
   * The machines of a reading whose software a source need not read: somebody's workstation, without a
   * record, that nobody decided on. A few of them are read whole, so that a person who takes one back
   * finds its software at once. A fleet is not: its software would outnumber that of all the servers, and
   * comes with the reading that follows the decision.
   */
  async workstations(source: InventorySource, hosts: readonly InventoryHost[], opts: InventoryOpts): Promise<Set<string>> {
    const known = new Map((await this.hosts(opts.manager, opts.tenantId, source)).map((row) => [row.external_id, row]));
    const { index, assets } = await this.names.servers(opts.manager, opts.tenantId);
    const aside = hosts.flatMap(({ host, os }) => {
      const row = known.get(host.external_id);
      if (row && (row.asset_id || row.proposal.by !== 'rule')) return [];
      return recognizeServer(observedOf(host, os, host.name), index, assets, () => false).state === 'set_aside' ? [host.external_id] : [];
    });
    return new Set(aside.length > WORKSTATIONS_READ ? aside : []);
  }

  private async storeSoftware(mg: EntityManager, tenantId: string, identities: readonly SoftwareIdentity[]): Promise<Map<string, string>> {
    const keys = identities.map((item) => item.key);
    const read = async () => (await mg.query(
      `SELECT id, software_key, component, publisher FROM inventory_software WHERE tenant_id = $1 AND software_key = ANY($2::text[])`, [tenantId, keys],
    )) as Array<{ id: string; software_key: string; component: string | null; publisher: string | null }>;
    let rows = await read();
    const known = new Set(rows.map((row) => row.software_key));
    const added = identities.filter((item) => !known.has(item.key));
    if (added.length > 0) {
      await mg.query(
        `INSERT INTO inventory_software (tenant_id, software_key, publisher, name, package_format, component, state, reason)
         SELECT $1, i.key, i.publisher, i.name, i.package_format, i.component, 'to_decide', 'unknown'
           FROM jsonb_to_recordset($2::jsonb) AS i(key text, publisher text, name text, package_format text, component text)`,
        [tenantId, JSON.stringify(added)],
      );
      const news = (await read()).filter((row) => !known.has(row.software_key));
      rows = [...rows, ...news];
      // Recognised at once: a reading that stops half way leaves no question the rules answer.
      await this.recognizeAgain(mg, tenantId, news.map(({ id }) => id));
    }
    // A program for a machine at least: the mark never comes back, or two machines would write it in turn.
    const programs = new Set(identities.filter((item) => !item.component).map((item) => item.key));
    const unmarked = rows.filter((row) => row.component && programs.has(row.software_key)).map((row) => row.id);
    if (unmarked.length > 0) await mg.query(`UPDATE inventory_software SET component = NULL WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, unmarked]);
    // A package keeps the publisher that says most of it: a Rocky server read first says nothing of Red Hat's.
    const seen = new Map(identities.filter(isPackage).map((item) => [item.key, item.publisher]));
    const published = rows.flatMap((row) => {
      const publisher = seen.has(row.software_key) ? surerPublisher(row.publisher, seen.get(row.software_key)!) : row.publisher;
      return publisher === row.publisher ? [] : [{ id: row.id, publisher }];
    });
    if (published.length > 0) await mg.query(
      `UPDATE inventory_software s SET publisher = i.publisher FROM jsonb_to_recordset($2::jsonb) AS i(id uuid, publisher text) WHERE s.tenant_id = $1 AND s.id = i.id`, [tenantId, JSON.stringify(published)]);
    return new Map(rows.map((row) => [row.software_key, row.id]));
  }

  /** Writes the machines that are new or that say something else, and proposes a record for those nobody decided on. */
  private async storeHosts(
    mg: EntityManager, tenantId: string, source: InventorySource, wanted: ReadonlyMap<string, { observed: ObservedHost }>, counts: ReadingCounts,
  ): Promise<Map<string, string>> {
    const all = await this.hosts(mg, tenantId, source);
    // The records of missing machines that a person has given to others since.
    const given = new Set(all.flatMap((row) => (!row.asset_id && row.proposal.by === 'person' && row.proposal.asset_id ? [row.proposal.asset_id] : [])));
    const stored = all.map((row): StoredHost => {
      const now = wanted.get(row.external_id)?.observed;
      if (now && row.state === 'missing' && given.has(row.asset_id!)) return { ...row, state: 'ambiguous', asset_id: null, proposal: { by: 'rule', reason: 'record_taken' } };
      // Another machine under the number of one read before: nothing said of the first is true of it.
      return now && replaced(row.observed, now) ? { ...row, state: 'ambiguous', asset_id: null, proposal: { by: 'rule', reason: 'unknown_server' }, candidate_asset_ids: [] } : row;
    });
    const byExternalId = new Map(stored.map((row) => [row.external_id, row]));
    const { index, assets } = await this.names.servers(mg, tenantId);
    const proposed = await this.proposals(mg, tenantId, stored.map((row) => ({ ...row, source })));
    // A record belongs to one machine of a source: the one it is linked to, or the one a person said.
    const holders = new Map<string, string>();
    for (const row of stored) {
      const assetId = row.asset_id ?? row.proposal.asset_id;
      if (assetId && (row.state === 'linked' || row.state === 'missing' || row.proposal.by === 'person')) holders.set(assetId, row.external_id);
    }
    type Reading = { row?: StoredHost; observed: ObservedHost; state: string; proposal: Proposal; candidates: string[]; asset_id: string | null };
    const readings = new Map<string, Reading>();
    const claims = new Map<string, string[]>();
    const claim = (assetId: string | null, externalId: string) => { if (assetId) claims.set(assetId, [...(claims.get(assetId) ?? []), externalId]); };
    for (const row of stored) if (!wanted.has(row.external_id)) claim(claimOf(row), row.external_id);
    for (const [externalId, { observed }] of wanted) {
      const row = byExternalId.get(externalId);
      const linked = row?.asset_id && (row.state === 'linked' || row.state === 'missing') ? row.asset_id : null;
      if (linked) {
        readings.set(externalId, { row, observed, state: 'linked', proposal: withoutMissing(row!.proposal), candidates: [], asset_id: linked });
      } else if (row && row.proposal.by !== 'rule' && !(row.proposal.action === 'link' && !assets.has(row.proposal.asset_id!))) {
        readings.set(externalId, { row, observed, state: row.proposal.action === 'set_aside' ? 'ignored' : 'ambiguous', proposal: withoutMissing(row.proposal), candidates: row.candidate_asset_ids, asset_id: null });
        claim(claimOf(row), externalId);
      } else {
        const found = recognizeServer(observed, index, assets, (assetId) => holders.has(assetId) && holders.get(assetId) !== externalId);
        // The record it had, or that was chosen for it, was deleted: whatever the rules find now, a person says.
        const lost = row?.state === 'linked' || row?.proposal.reason === 'asset_deleted' || (!!row && row.proposal.by !== 'rule');
        const reading: Reading = { row, observed, state: found.state === 'set_aside' ? 'ignored' : 'ambiguous', proposal: { ...proposed(found, { source, external_id: externalId, observed }, row?.proposal), ...leftToPerson(row), ...stillInDoubt(row, observed, found) }, candidates: found.candidates, asset_id: null };
        if (lost) Object.assign(reading, { state: 'ambiguous', proposal: { by: 'rule', reason: 'asset_deleted', ...leftToPerson(row) } });
        // The record refused what was asked for it: the question and its reason stay, unless the rules now find the record.
        else if (row?.proposal.reason === 'refused' && found.state !== 'ready') Object.assign(reading, { state: 'ambiguous', proposal: withoutMissing(row.proposal) });
        readings.set(externalId, reading);
        claim(found.assetId, externalId);
      }
    }
    // Two machines the rules or Kad give one record: neither is sure, whichever was read first.
    for (const [assetId, claimants] of claims) {
      if (claimants.length < 2) continue;
      for (const externalId of claimants) {
        const reading = readings.get(externalId) ?? { ...byExternalId.get(externalId)!, row: byExternalId.get(externalId) };
        readings.set(externalId, { ...reading, state: 'ambiguous', proposal: { by: 'rule', reason: reading.proposal.reason === 'asset_deleted' ? 'asset_deleted' : 'record_taken', ...leftToPerson(reading.row) }, candidates: [assetId] });
      }
    }
    const written: Array<{ external_id: string; name: string; state: string; observed: ObservedHost; proposal: Proposal; candidates: string[]; asset_id: string | null }> = [];
    const before = new Map(all.map((row) => [row.external_id, row]));
    for (const [externalId, { row, observed, state, proposal: found, candidates, asset_id }] of readings) {
      const proposal = withAnswers(before.get(externalId), found, asset_id);
      if (row && row.state === state && stable([row.observed, row.proposal, row.candidate_asset_ids]) === stable([observed, proposal, candidates])) continue;
      if (!row) counts.servers_added += 1;
      written.push({ external_id: externalId, name: observed.name, state, observed, proposal, candidates, asset_id });
    }
    if (written.length > 0) {
      // `managed_fields` empty: the inventory holds no field of the record, so its page locks none.
      await mg.query(
        `INSERT INTO asset_external_links AS l (tenant_id, source, external_type, external_id, external_name, state, asset_id, observed, proposal, candidate_asset_ids, managed_fields, last_seen_at)
         SELECT $1, $2, $3, w.external_id, w.name, w.state, w.asset_id, w.observed, w.proposal,
                ARRAY(SELECT jsonb_array_elements_text(w.candidates)::uuid), '{}', now()
           FROM jsonb_to_recordset($4::jsonb) AS w(external_id text, name text, state text, asset_id uuid, observed jsonb, proposal jsonb, candidates jsonb)
         ON CONFLICT (tenant_id, source, external_type, external_id) DO UPDATE
            SET external_name = EXCLUDED.external_name, state = EXCLUDED.state, asset_id = EXCLUDED.asset_id, observed = EXCLUDED.observed, proposal = EXCLUDED.proposal,
                candidate_asset_ids = EXCLUDED.candidate_asset_ids, last_seen_at = now(), updated_at = now()`,
        [tenantId, source, INVENTORY_HOST_TYPE, JSON.stringify(written)],
      );
    }
    const ids: Array<{ id: string; external_id: string }> = await mg.query(
      `SELECT id, external_id FROM asset_external_links WHERE tenant_id = $1 AND source = $2 AND external_type = $3 AND external_id = ANY($4::text[])`,
      [tenantId, source, INVENTORY_HOST_TYPE, Array.from(wanted.keys())],
    );
    return new Map(ids.map((row) => [row.external_id, row.id]));
  }

  /** A machine waits because another one of its name was a new server too: once that one is gone, the same machine under its earlier number, it is the new server. */
  private async namesakesAgain(mg: EntityManager, tenantId: string, source: InventorySource): Promise<void> {
    const asked = (await this.hosts(mg, tenantId, source)).filter(({ state, proposal }) => state === 'ambiguous' && proposal.by === 'rule' && proposal.reason === 'same_name');
    const again = (await this.proposeAgain(mg, tenantId, asked.map((row) => ({ ...row, source })))).filter(({ proposal }) => proposal.reason !== 'same_name');
    if (again.length === 0) return;
    await mg.query(
      `UPDATE asset_external_links h SET state = CASE WHEN w.proposal->>'action' = 'set_aside' THEN 'ignored' ELSE 'ambiguous' END, proposal = w.proposal,
              candidate_asset_ids = ARRAY(SELECT jsonb_array_elements_text(w.candidates)::uuid), updated_at = now()
         FROM jsonb_to_recordset($2::jsonb) AS w(id uuid, proposal jsonb, candidates jsonb) WHERE h.tenant_id = $1 AND h.id = w.id`,
      [tenantId, JSON.stringify(again.map(({ row, proposal, candidates }) => ({ id: row.id, proposal: withAnswers(row, { ...proposal, ...leftToPerson(row) }), candidates })))],
    );
  }

  /** What the rules say of machines a person takes a decision back on. */
  async proposeAgain<T extends { id: string; source: string; external_id: string; observed: ObservedHost }>(mg: EntityManager, tenantId: string, rows: readonly T[]) {
    if (rows.length === 0) return [];
    const { index, assets } = await this.names.servers(mg, tenantId);
    const others: Array<Machine & { proposal: Proposal }> = [];
    const changes: Array<{ row: T; proposal: Proposal; candidates: string[] }> = [];
    const again = new Set(rows.map(({ id }) => id));
    const holders = new Set<string>();
    for (const source of new Set(rows.map((row) => row.source))) {
      for (const host of await this.hosts(mg, tenantId, source as InventorySource)) {
        if (again.has(host.id)) continue;
        holders.add(`${source}|${host.asset_id ?? host.proposal.asset_id ?? claimOf(host)}`);
        others.push({ ...host, source });
      }
    }
    const proposed = await this.proposals(mg, tenantId, others);
    for (const row of rows) {
      const found = recognizeServer(row.observed, index, assets, (assetId) => holders.has(`${row.source}|${assetId}`));
      if (found.assetId) holders.add(`${row.source}|${found.assetId}`);
      changes.push({ row, proposal: proposed(found, row), candidates: found.candidates });
    }
    return changes;
  }

  /**
   * What the rules propose for a machine. One that nothing in the workspace looks like is a new server, ready with
   * the type, the environment and the site `newServerDefaults` gives it, or those it was already proposed with; its place is
   * a question while no site is known for it.
   * Two machines of one name in a source are not two records: the second is a question. `known`: the machines there already.
   */
  private async proposals(mg: EntityManager, tenantId: string, known: ReadonlyArray<Machine & { proposal: Proposal }>): Promise<(found: ServerRecognition, machine: Machine, before?: Proposal) => Proposal> {
    const { serverKinds } = await this.itOps.getSettings(tenantId, { manager: mg });
    const defaults = await newServerDefaults(mg, tenantId, serverKinds);
    const nameOf = ({ source, observed }: Machine) => `${source}|${assetNameKey(observed.name)}`;
    const named = new Map(known.flatMap((row) => (isNewServer(row.proposal) ? [[nameOf(row), row.external_id] as const] : [])));
    return (found, machine, before) => {
      const base = { by: 'rule' as const, reason: found.reason };
      if (found.state === 'ready') return { ...base, action: 'link', asset_id: found.assetId! };
      if (found.state === 'set_aside') return { ...base, action: 'set_aside' };
      if (found.reason !== 'unknown_server') return base;
      const name = nameOf(machine);
      if ((named.get(name) ?? machine.external_id) !== machine.external_id) return { ...base, reason: 'same_name' };
      const { asset, missing } = defaults(machine.source, machine.observed, { before: before?.by === 'rule' && before.action === 'create' ? before.asset : undefined });
      if (missing === 'no_location') return base;
      named.set(name, machine.external_id);
      return asset ? { ...base, action: 'create', asset } : { ...base, reason: missing };
    };
  }

  /**
   * The new servers take the site their place has today, or are a question when it has none any more: after an
   * answer on a place, and at the end of a reading. What a person chose for one server stays theirs.
   */
  async settlePlaces(source: InventorySource, { manager: mg, tenantId }: InventoryOpts): Promise<void> {
    await lockInventory(mg, tenantId);
    const rows = (await this.hosts(mg, tenantId, source)).filter(({ state, observed, proposal }) => (
      state === 'ambiguous' && !!observed.place && (proposal.reason === 'site_unknown' || (proposal.by === 'rule' && proposal.action === 'create'))));
    if (rows.length === 0) return;
    const { serverKinds } = await this.itOps.getSettings(tenantId, { manager: mg });
    const defaults = await newServerDefaults(mg, tenantId, serverKinds);
    const changed = rows.flatMap(({ id, observed, proposal }) => {
      const { action: _, asset: before, ...rest } = proposal;
      const { asset } = defaults(source, observed, { before });
      const next: Proposal = asset ? { ...rest, reason: proposal.by === 'rule' ? 'unknown_server' : 'person', action: 'create', asset } : { ...rest, reason: 'site_unknown' };
      return stable(next) === stable(proposal) ? [] : [{ id, proposal: next }];
    });
    if (changed.length === 0) return;
    await mg.query(
      `UPDATE asset_external_links h SET proposal = w.proposal, updated_at = now() FROM jsonb_to_recordset($2::jsonb) AS w(id uuid, proposal jsonb) WHERE h.tenant_id = $1 AND h.id = w.id`,
      [tenantId, JSON.stringify(changed)],
    );
  }

  private hosts(mg: EntityManager, tenantId: string, source: InventorySource): Promise<StoredHost[]> {
    return mg.query(
      `SELECT id, external_id, asset_id, state, observed, proposal, candidate_asset_ids FROM asset_external_links WHERE tenant_id = $1 AND source = $2 AND external_type = $3 ORDER BY external_id`,
      [tenantId, source, INVENTORY_HOST_TYPE],
    );
  }

  /** A machine linked to a record is signalled; one nobody applied leaves, unless a person decided on it or took it back, or something was written for it once. */
  private async missingHosts(mg: EntityManager, tenantId: string, source: InventorySource, read: readonly string[]): Promise<number> {
    const listed = new Set(read);
    const absent = (await this.hosts(mg, tenantId, source)).filter((row) => !listed.has(row.external_id));
    return this.leave(mg, tenantId, absent, await this.kept(mg, tenantId, absent));
  }

  /** Those of the machines that have a record, a person's decision, or something once written for them. */
  private async kept(mg: EntityManager, tenantId: string, rows: readonly StoredHost[]): Promise<Set<string>> {
    const written: Array<{ id: string }> = rows.length === 0 ? [] : await withoutNestedLoops(mg,
      `SELECT id FROM asset_external_links h WHERE tenant_id = $1 AND id = ANY($2::uuid[])
          AND (system_asset_id IS NOT NULL OR EXISTS (SELECT 1 FROM inventory_installations i WHERE i.tenant_id = h.tenant_id AND i.host_id = h.id AND i.applied_to NOT LIKE 'link:%'))`,
      [tenantId, rows.map(({ id }) => id)],
    );
    return new Set([...written.map(({ id }) => id), ...rows.filter((row) => row.asset_id || row.proposal.by === 'person' || row.proposal.for_person).map(({ id }) => id)]);
  }

  private async leave(mg: EntityManager, tenantId: string, rows: readonly StoredHost[], kept: ReadonlySet<string>): Promise<number> {
    const signalled = rows.filter((row) => row.state !== 'missing' && row.state !== 'ignored' && kept.has(row.id)).map((row) => row.id);
    const left = rows.filter((row) => !kept.has(row.id)).map((row) => row.id);
    if (signalled.length > 0) {
      await mg.query(
        `UPDATE asset_external_links SET state = 'missing', proposal = proposal || jsonb_build_object('missing_since', now()), updated_at = now()
          WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
        [tenantId, signalled],
      );
    }
    if (left.length > 0) await mg.query(`DELETE FROM asset_external_links WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, left]);
    return signalled.length + left.length;
  }

  /**
   * What the software nobody decided on is, with the rules, the catalog and the workspace of today.
   * One already tied to a technology or an application keeps it: the past decision comes first. A
   * target deleted since is a question again, until a person answers it. So is one Kad set aside, once the
   * products it may be are no longer those he saw: a name published since may carry vulnerabilities.
   * A line whose product was decided on another line follows it (`alignProducts`).
   * A record Kad said to create is read again too, once an application has that name or follows that product: only a
   * person puts a second record beside an application.
   */
  async recognizeAgain(mg: EntityManager, tenantId: string, ids?: readonly string[]): Promise<void> {
    const rows: Array<SoftwareIdentity & { id: string; state: string; reason: string; candidates: SoftwareTarget[]; target: SoftwareTarget | null; by_kad: boolean; decision_note: string | null; asked: 'target_deleted' | 'refused' | null }> = await mg.query(
      `SELECT id, software_key AS key, publisher, name, package_format, component, state, reason, candidates, CASE WHEN target_kind IS NOT NULL THEN target END AS target, decided_as IS NOT DISTINCT FROM 'kad' AS by_kad, decision_note,
              CASE WHEN (target_kind = 'technology' AND technology_id IS NULL) OR (target_kind = 'application' AND application_id IS NULL) THEN 'target_deleted' WHEN reason IN ('target_deleted', 'refused') THEN reason END AS asked
         FROM inventory_software
        WHERE tenant_id = $1 AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[]))
          AND ((decided_at IS NULL AND technology_id IS NULL AND application_id IS NULL)
            OR (target_kind = 'technology' AND technology_id IS NULL) OR (target_kind = 'application' AND application_id IS NULL) OR reason = 'target_deleted'
            OR (decided_as = 'kad' AND (state = 'set_aside' OR state = 'ready' AND target_kind IN ('catalog', 'cve_name', 'new') AND target->>'kind' <> 'new_application')))
        ORDER BY id`,
      [tenantId, ids ?? null],
    );
    if (rows.length === 0) return;
    const names = await this.names.load(mg, tenantId, rows);
    const systems = await this.systemsOf(mg, tenantId, rows.map(({ id }) => id));
    const reopened: SoftwareChange[] = [];
    const recognized = new Map(rows.map((row) => [row.id, recognize(row, names, systems.get(row.id))]));
    const decided = await decidedProducts(mg, tenantId);
    const personal = new Set(decided.filter(({ decided_as, target }) => decided_as === 'person' && createdKind(target)).map(({ target }) => targetKey(target)));
    const joinsApplication = ({ id, by_kad, state, target }: (typeof rows)[number]) => {
      const { target: next, candidates } = recognized.get(id)!;
      return by_kad && state === 'ready' && !!target && !personal.has(targetKey(target)) && [...candidates, ...(next ? [next] : [])].some(({ kind }) => kind === 'application');
    };
    const outdated = new Set(rows.filter(joinsApplication).map(({ id }) => id));
    const followed = new Map(alignProducts([
      ...decided.filter(({ id }) => !outdated.has(id)),
      ...rows.filter((row) => !row.asked && !row.by_kad).map(({ id }) => ({ id, target: null, own: recognized.get(id)!.target, decided_as: null, decided_at: null })),
    ]).map(({ row, target }) => [row.id, target]));
    const changed = rows.flatMap((row) => {
      const found = { ...recognized.get(row.id)! };
      if (found.state === 'ready') found.target = followed.get(row.id) ?? found.target;
      // What was deleted, or refused by its record, is a person's to say, whatever the rules find.
      const next = row.asked ? { ...found, state: 'to_decide' as const, reason: row.asked, target: null } : found;
      const facts = (candidates: readonly SoftwareTarget[]) => candidates.map((item) => stable(item)).sort().join();
      const sameCandidates = facts(row.candidates) === facts(next.candidates);
      if (row.by_kad && !row.asked) {
        if (row.state === 'set_aside' ? !sameCandidates : outdated.has(row.id)) reopened.push({ id: row.id, state: next.state, reason: next.reason, candidates: next.candidates, ...targetColumns(next.target) });
        return [];
      }
      const same = row.state === next.state && row.reason === next.reason && stable(row.candidates) === stable(next.candidates)
        && stable(row.target) === stable(next.target);
      // Other facts: what Kad said he missed no longer holds, and he is asked again. A refusal keeps its reason.
      if (same) return [];
      const sameFacts = !row.asked && sameCandidates && row.state === next.state && row.reason === next.reason;
      return [{ id: row.id, state: next.state, reason: next.reason, candidates: next.candidates, forget_note: !row.asked && !sameFacts, keep_suggestion: sameFacts && next.state === 'to_decide', ...targetColumns(next.target) }];
    });
    if (changed.length > 0) await writeSoftware(mg, tenantId, changed);
    if (reopened.length === 0) return;
    await writeSoftware(mg, tenantId, reopened, 'rules');
    const before = new Map(rows.map((row) => [row.id, row]));
    await writeAuditLogs(mg, reopened.map(({ id, state, target }) => {
      const { decision_note, ...row } = before.get(id)!;
      return { table: 'inventory_software', recordId: id, action: 'update' as const, userId: null, before: auditedSoftware({ ...row, decided_as: 'kad', decision_note }), after: auditedSoftware({ ...row, state, target, decided_as: null, decision_note: null }) };
    }));
  }

  /** The systems each software was read on: the client of a product is told from its server by them. */
  private async systemsOf(mg: EntityManager, tenantId: string, ids: readonly string[]): Promise<Map<string, string[]>> {
    const rows: Array<{ software_id: string; systems: string[] }> = await withoutNestedLoops(mg,
      `SELECT i.software_id, array_agg(DISTINCT h.observed->'os'->>'name') AS systems
         FROM inventory_installations i JOIN asset_external_links h ON h.tenant_id = i.tenant_id AND h.id = i.host_id
        WHERE i.tenant_id = $1 AND i.software_id = ANY($2::uuid[]) AND i.missing_since IS NULL AND h.observed->'os'->>'name' IS NOT NULL
        GROUP BY i.software_id`, [tenantId, ids],
    );
    return new Map(rows.map((row) => [row.software_id, row.systems]));
  }
}

/** The lines somebody decided on that name a product nobody has a record of yet, or the application it is. */
export async function decidedProducts(mg: EntityManager, tenantId: string): Promise<Array<{ id: string; target: SoftwareTarget; own: null; decided_as: string; decided_at: Date }>> {
  const rows: Array<{ id: string; target: SoftwareTarget; decided_as: string; decided_at: Date }> = await mg.query(
    `SELECT id, target, decided_as, decided_at FROM inventory_software
      WHERE tenant_id = $1 AND decided_at IS NOT NULL AND state = 'ready' AND (target_kind IN ('catalog', 'cve_name', 'new') OR target->'product' IS NOT NULL) ORDER BY id`, [tenantId],
  );
  return rows.map((row) => ({ ...row, own: null }));
}

/** What is kept of a machine. The address, the rack and the place only when they are given: a source that has none says nothing of them. */
const observedOf = (host: InventoryHost['host'], os: InventoryHost['os'], name: string): ObservedHost => {
  const text = (value: unknown) => boundedText(value, INVENTORY_LIMITS.host);
  const [address, rack, rackUnit, place] = [text(host.address), text(host.rack), text(host.rack_unit), placeText(boundedText(host.place, INVENTORY_LIMITS.place))];
  return {
    name, fqdn: text(host.fqdn), serial: text(host.serial), kind: boundedText(host.kind, INVENTORY_LIMITS.kind),
    os: { name: boundedText(os?.name, INVENTORY_LIMITS.name), version: boundedText(os?.version, INVENTORY_LIMITS.version), build: boundedText(os?.build, INVENTORY_LIMITS.version) },
    ...(address ? { address } : {}), ...(rack ? { rack } : {}), ...(rack && rackUnit ? { rack_unit: rackUnit } : {}), ...(place ? { place } : {}),
  };
};

/** The number a source gave a machine now names another one: neither its name nor its serial number is the same. */
const replaced = (before: ObservedHost, now: ObservedHost): boolean => {
  const [was, is] = [usableSerial(before.serial), usableSerial(now.serial)];
  return !!was && !!is && was.toLowerCase() !== is.toLowerCase() && before.name.toLowerCase() !== now.name.toLowerCase();
};

/** What makes two readings the same machine, whatever its number: its serial number, or its name when it has none. */
const machineKey = (name: string, serial: string | null): string => {
  const known = usableSerial(serial);
  return known ? `serial:${known.toLowerCase()}` : `name:${name.toLowerCase()}`;
};

/** Where a machine stands, as the lists say it, whether or not it is missing. */
const stateOf = ({ asset_id, proposal }: StoredHost): string => (asset_id ? 'applied' : proposal.action === 'set_aside' ? 'set_aside' : proposal.action ? 'ready' : 'to_decide');

const leftToPerson = (row?: StoredHost): Pick<Proposal, 'for_person'> => (row?.proposal.for_person ? { for_person: true } : {});

/** What Kad said he misses, or suggested, as long as the machine and the records it may be are the same. */
function stillInDoubt(row: StoredHost | undefined, observed: ObservedHost, found: ServerRecognition): Pick<Proposal, 'note' | 'suggested'> {
  if (row?.proposal.by !== 'rule' || !row.proposal.note || row.proposal.reason !== found.reason) return {};
  const facts = (host: ObservedHost, candidates: readonly string[]) => stable([host.name, host.fqdn, host.serial, host.kind, host.os.name, candidates]);
  return facts(row.observed, row.candidate_asset_ids) === facts(observed, found.candidates) ? { note: row.proposal.note, ...(row.proposal.suggested ? { suggested: row.proposal.suggested } : {}) } : {};
}

/** The record the rules or Kad give a machine, or gave it before another one asked for the same. */
const claimOf = ({ asset_id, proposal, candidate_asset_ids }: StoredHost): string | null =>
  (asset_id || proposal.by === 'person' ? null : proposal.asset_id ?? (proposal.reason === 'record_taken' ? candidate_asset_ids[0] ?? null : null));

/** A machine that becomes a new record, or will once its place has a site. */
const isNewServer = ({ action, reason }: Proposal): boolean => action === 'create' || reason === 'site_unknown';

const withoutMissing = ({ missing_since: _, ...proposal }: Proposal): Proposal => proposal;

/** The columns that say what a software becomes. */
export function targetColumns(target: SoftwareTarget | null) {
  return {
    // The table knows what is to create, and `target` as what.
    target_kind: target?.kind === 'new_application' ? 'new' : target?.kind ?? null,
    target,
    technology_id: target?.kind === 'technology' ? target.id : null,
    application_id: target?.kind === 'application' ? target.id : null,
  };
}

type SoftwareChange = { id: string; state: string; reason: string; candidates?: SoftwareTarget[]; note?: string | null; forget_note?: boolean; keep_suggestion?: boolean } & ReturnType<typeof targetColumns>;

/** `decided`: who decides now; null when a person takes a decision back; absent when the rules speak, which leaves it as it is; `rules` when they take back what Kad decided. */
export async function writeSoftware(mg: EntityManager, tenantId: string, changes: readonly SoftwareChange[], decided?: { as: 'kad' | 'person'; userId: string | null } | 'rules' | null): Promise<void> {
  const mode = decided === undefined ? 'keep' : decided === 'rules' ? 'rules' : decided?.as ?? 'back';
  await mg.query(
    `UPDATE inventory_software s
        SET state = c.state, reason = c.reason, candidates = COALESCE(c.candidates, s.candidates), target_kind = c.target_kind,
            target = CASE WHEN c.keep_suggestion THEN s.target ELSE NULLIF(c.target, 'null'::jsonb) END, technology_id = c.technology_id, application_id = c.application_id,
            decided_as = CASE WHEN $3 = 'keep' THEN s.decided_as WHEN $3 IN ('back', 'rules') THEN NULL ELSE $3 END,
            decided_by = CASE $3 WHEN 'keep' THEN s.decided_by ELSE $4::uuid END,
            decided_at = CASE WHEN $3 = 'keep' THEN s.decided_at WHEN $3 IN ('back', 'rules') THEN NULL ELSE now() END,
            decision_note = CASE WHEN $3 <> 'keep' THEN c.note WHEN c.forget_note AND s.decided_at IS NULL THEN NULL ELSE s.decision_note END,
            for_person = s.for_person OR $3 = 'back'
       FROM jsonb_to_recordset($2::jsonb) AS c(id uuid, state text, reason text, candidates jsonb, target_kind text, target jsonb, technology_id uuid, application_id uuid, note text, forget_note boolean, keep_suggestion boolean)
      WHERE s.tenant_id = $1 AND s.id = c.id`,
    [tenantId, JSON.stringify(changes), mode, typeof decided === 'object' ? decided?.userId ?? null : null],
  );
}
