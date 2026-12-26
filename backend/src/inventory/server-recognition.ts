import { matchInventoryObject, type ExistingAsset, type NetboxMatcherIndex } from '../netbox/netbox-matcher';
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
