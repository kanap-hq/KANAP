import { isValidHostname } from '../assets/hostname.util';
import { buildMatcherIndex, matchInventoryObject, type ExistingAsset, type NetboxMatcherIndex } from '../netbox/netbox-matcher';
import type { ServerReason } from './inventory.types';

/** What an inventory says of a machine, kept on its row (`asset_external_links.observed`). */
export type ObservedHost = {
  name: string;
  fqdn: string | null;
  serial: string | null;
  kind: string | null;
  os: { name: string | null; version: string | null; build: string | null };
};

export type ServerRecognition = {
  state: 'to_decide' | 'ready' | 'set_aside';
  reason: ServerReason;
  assetId: string | null;
  candidates: string[];
};

/** An asset as the cascade reads it, with what refuses a match. */
export type KnownAsset = Pick<ExistingAsset, 'id' | 'name' | 'hostname' | 'fqdn' | 'serial_number' | 'status'>;

/** What manufacturers and hypervisors write when they give no serial number. */
const NO_SERIAL = /^(?:0+|1234\d*|n\/?a|none|null|unknown|not (?:specified|available|applicable)|default string|to be filled.*|system serial number|chassis serial number|empty|x+|-+|\.+)$/i;

export function usableSerial(serial: string | null | undefined): string | null {
  const text = String(serial ?? '').trim();
  return text.length < 4 || NO_SERIAL.test(text) ? null : text;
}

/** The host name a new record takes. */
export const hostnameOf = ({ fqdn, name }: ObservedHost): string | null => [fqdn, name].find((value) => value && isValidHostname(value)) ?? null;

/** The kinds that are a person's machine. A tower or a virtual machine says nothing: a question. */
const WORKSTATION = /\b(?:laptop|notebook|desktop|workstation|all[- ]in[- ]one|tablet|convertible|detachable|portable|ultrabook|handheld|thin client|mini pc)\b/i;

export function isWorkstation(host: ObservedHost): boolean {
  return WORKSTATION.test(host.kind ?? '') && !/server/i.test(`${host.kind} ${host.os.name ?? ''}`);
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether the record says another machine than the one read: another serial number, or another full name. */
function differs(host: ObservedHost, asset: KnownAsset): boolean {
  const serial = usableSerial(host.serial);
  const recorded = usableSerial(asset.serial_number);
  if (serial && recorded) return !same(serial, recorded);
  return !!host.fqdn && !!asset.fqdn && host.fqdn.includes('.') && asset.fqdn.includes('.') && !same(host.fqdn, asset.fqdn);
}

/**
 * Which record a machine is, by the cascade every inventory follows (`matchInventoryObject`: serial
 * number, full name, name). One record that nothing contradicts is ready. A name that only starts
 * alike, several records, a record another machine of the source holds, a retired one, or none: a
 * person decides. A workstation without a record is set aside, and one that has its record is read.
 */
export function recognizeServer(
  host: ObservedHost,
  index: NetboxMatcherIndex,
  assets: ReadonlyMap<string, KnownAsset>,
  takenBy: (assetId: string) => boolean,
): ServerRecognition {
  const match = matchInventoryObject({ name: host.name, otherName: host.fqdn, serial: usableSerial(host.serial) }, index);
  const ask = (reason: ServerReason, candidates: string[]): ServerRecognition => ({ state: 'to_decide', reason, assetId: null, candidates });
  if (match.assetId) {
    const asset = assets.get(match.assetId);
    if (takenBy(match.assetId)) return ask('record_taken', [match.assetId]);
    if (asset?.status === 'retired') return ask('record_retired', [match.assetId]);
    if (asset && differs(host, asset)) return ask('record_differs', [match.assetId]);
    return { state: 'ready', reason: match.matchedBy as ServerReason, assetId: match.assetId, candidates: [match.assetId] };
  }
  if (match.candidateAssetIds.length > 0) return ask(match.suggestedByName ? 'short_name' : 'several_candidates', match.candidateAssetIds.slice(0, 5));
  return isWorkstation(host) ? { state: 'set_aside', reason: 'workstation', assetId: null, candidates: [] } : ask('unknown_server', []);
}

/** A machine a person asked a new record for, with the records they had been shown then. */
export type NewServer = { id: string; source: string; observed: ObservedHost; seen: readonly string[] };
/** `assetId` and `candidates`: records, or the id of the other machine of the list whose record is created now. */
export type Placement = { action: 'create' } | { action: 'link'; assetId: string; reason: ServerReason } | { action: 'ask'; reason: ServerReason; candidates: string[] };

/**
 * What a new record becomes when it is written: the same server may have come since the person asked for
 * it, by hand, from another inventory, or from another machine of this very list. The cascade is asked
 * again, each new record counting for the next ones: the machine joins the record that is it for sure,
 * and in doubt it is a question again. A record the person had been shown changes nothing: they answered.
 * `held`: the records each source has a machine for (`<source>|<asset>`).
 */
export function placeNewServers(servers: readonly NewServer[], index: NetboxMatcherIndex, assets: ReadonlyMap<string, KnownAsset>, held: ReadonlySet<string>): Map<string, Placement> {
  const known = new Map(assets);
  const taken = new Set(held);
  const placed = new Map<string, Placement>();
  const joined = new Map<string, string[]>();
  for (const { id, source, observed, seen } of servers) {
    const found = recognizeServer(observed, index, known, (assetId) => taken.has(`${source}|${assetId}`));
    if (found.candidates.every((candidate) => seen.includes(candidate))) {
      placed.set(id, { action: 'create' });
      taken.add(`${source}|${id}`);
      const hostname = hostnameOf(observed);
      const record = { id, name: observed.name, hostname, fqdn: hostname?.includes('.') ? hostname : null, serial_number: usableSerial(observed.serial), status: 'active' } as ExistingAsset;
      known.set(id, record);
      const added = buildMatcherIndex([record]);
      for (const level of Object.keys(added) as Array<keyof NetboxMatcherIndex>) for (const [key, ids] of added[level]) index[level].set(key, [...(index[level].get(key) ?? []), ...ids]);
    } else if (found.assetId) {
      placed.set(id, { action: 'link', assetId: found.assetId, reason: found.reason });
      const key = `${source}|${found.assetId}`;
      joined.set(key, [...(joined.get(key) ?? []), id]);
    } else placed.set(id, { action: 'ask', reason: found.reason, candidates: found.candidates });
  }
  // Two machines of one source for one record: neither is sure, whichever comes first.
  for (const [key, ids] of joined) if (ids.length > 1) for (const id of ids) placed.set(id, { action: 'ask', reason: 'record_taken', candidates: [key.slice(key.indexOf('|') + 1)] });
  return placed;
}
