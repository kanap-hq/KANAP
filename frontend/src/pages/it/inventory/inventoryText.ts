import type { TFunction } from 'i18next';
import type {
  InventoryNamedTarget,
  InventoryServer,
  InventorySkipped,
  InventorySoftware,
  InventoryTarget,
  InventoryTargetRef,
} from '../../../api/endpoints/inventory';

/** The words of the inventory screens. Names come from outside: they are always shown as text. */
export const K = 'pages.inventory.';

/** A sentence by its code; a code this version does not know shows as it is. */
function byCode(t: TFunction, path: string, code: string): string {
  return t(`${K}${path}.${code}`, { defaultValue: code });
}

export const sourceName = (t: TFunction, source: string) => byCode(t, 'sources', source);

export function isWithheld(target: InventoryTarget): target is Extract<InventoryTarget, { withheld: true }> {
  return target.kind === 'application' && target.withheld === true;
}

export function targetName(t: TFunction, target: InventoryTarget): string {
  return isWithheld(target) ? t(`${K}proposal.withheld`) : target.name;
}

/** "TEC-4 · Existing technology": what the target is, under its name. */
export function targetKind(t: TFunction, target: InventoryTarget): string {
  if (isWithheld(target)) return '';
  const reference = 'reference' in target ? target.reference : null;
  return [reference, t(`${K}proposal.${target.kind}`)].filter(Boolean).join(' · ');
}

/** What Kad suggests to set aside; the same word as the server's. */
export const SET_ASIDE = 'set_aside';
/** What Accept takes: Kad's suggestion, else the first proposal. */
export const proposedChoice = (row: InventorySoftware | InventoryServer): string | null => row.suggested ?? row.candidates[0]?.choice ?? null;

export function targetRef(target: InventoryNamedTarget): InventoryTargetRef {
  switch (target.kind) {
    case 'catalog': return { kind: 'catalog', key: target.key };
    case 'cve_name': return { kind: 'cve_name', vendor: target.vendor, product: target.product };
    case 'new': case 'new_application': return { kind: target.kind, name: target.name, editor: target.editor };
    default: return { kind: target.kind, id: target.id };
  }
}

export function reasonText(t: TFunction, row: InventorySoftware | InventoryServer): string {
  if (row.reason === 'person') {
    return row.decided_by_name ? t(`${K}reasons.person`, { name: row.decided_by_name }) : t(`${K}reasons.personUnknown`);
  }
  // The serial number is one record's, the name another's.
  if (row.reason === 'record_differs' && row.candidates.length > 1) return t(`${K}reasons.record_differs_two`);
  return byCode(t, 'reasons', row.reason);
}

/** Why Kad leaves a question to a person. */
export function yoursText(t: TFunction, reason: string): string {
  const why = reason === 'record_taken' || reason === 'record_differs' ? 'merge'
    : reason === 'record_retired' ? 'retired'
      : reason === 'refused' ? 'refused'
        : reason === 'target_deleted' || reason === 'asset_deleted' ? 'deleted' : 'person';
  return t(`${K}kad.yours.${why}`);
}

/** "Debian Nginx Maintainers", without the address a package gives after it: a list shows names only. */
export function publisherName(publisher: string | null | undefined): string {
  if (!publisher) return '';
  return publisher.replace(/\s*<[^<>]*@[^<>]*>/g, '').trim();
}

/** "inventory.csv, read on 28 Dec 26, 15:12 · 2 servers, 20 programs". */
export function sourceText(t: TFunction, { source, date, servers, software }: { source: string; date: string; servers: number; software: number }): string {
  return t(`${K}source.line`, { source, date, servers: t(`${K}source.servers`, { count: servers }), software: t(`${K}source.software`, { count: software }) });
}

/** "Windows Server 2022 21H2, 20348.4405". */
export function osText(os: InventoryServer['os']): string {
  if (!os) return '';
  return [[os.name, os.version].filter(Boolean).join(' '), os.build].filter(Boolean).join(', ');
}

/** "2 left unchanged: no proposal (1), the record is taken (1).", or null when every row changed. */
export function skippedText(t: TFunction, skipped: readonly InventorySkipped[]): string | null {
  if (skipped.length === 0) return null;
  const counts = new Map<string, number>();
  skipped.forEach(({ reason }) => counts.set(reason, (counts.get(reason) ?? 0) + 1));
  const reasons = Array.from(counts, ([reason, count]) => (
    counts.size > 1 ? `${byCode(t, 'refusal.reasons', reason)} (${count})` : byCode(t, 'refusal.reasons', reason)
  )).join(', ');
  return t(`${K}refusal.title`, { count: skipped.length, reasons });
}
