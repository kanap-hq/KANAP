import type { TFunction } from 'i18next';
import type { InventoryDeploymentChoice, InventoryDeploymentOffer, InventoryDeployments, InventoryDifference } from '../../../api/endpoints/inventory';
import { formatShortInstantDate } from '../../../lib/dateFormat';
import { environmentLabel } from '../../../utils/applicationEnvironments';
import { deploymentLabelFull } from '../../../utils/deploymentLabel';
import { K, targetName } from './inventoryText';

const D = `${K}differences.`;
/** A longer value is read in the question, not on its buttons. */
const ON_A_BUTTON = 24;
const VALUES = ['version_differs', 'operating_system_differs', 'name_differs', 'serial_number_differs', 'address_differs', 'rack_differs', 'location_differs'];
const SERVER_KINDS = ['server_missing', 'operating_system_differs', 'operating_system_removed', 'operating_system_netbox', 'name_differs', 'serial_number_differs', 'address_differs', 'rack_differs', 'location_differs'];

/** What the inventory and a record say differently, once for all the rows that have one answer. */
export type DifferenceRow = { row: InventoryDifference; rows: InventoryDifference[] };

export function byKey(rows: readonly InventoryDifference[]): DifferenceRow[] {
  const groups = new Map<string, InventoryDifference[]>();
  rows.forEach((row) => groups.set(row.key, [...(groups.get(row.key) ?? []), row]));
  return Array.from(groups.values(), (all) => ({ row: all[0], rows: all }));
}

/** A choice as the value of a menu. */
export const choiceValue = (choice: InventoryDeploymentChoice | null | undefined): string => {
  if (!choice) return '';
  if ('id' in choice) return `id:${choice.id}`;
  const { environment, name, company_ids } = choice;
  return `new:${environment}${company_ids ? `:${JSON.stringify([(name ?? '').trim().toLowerCase(), [...company_ids].sort()])}` : ''}`;
};

/** The deployments a server may go to: those in service, a new one for each environment without, and the one `chosen` beside them. */
export function deploymentOptions(t: TFunction, { in_service, new_in, companies }: InventoryDeploymentOffer, chosen?: InventoryDeploymentChoice | null): Array<{ value: string; label: string; choice: InventoryDeploymentChoice }> {
  const option = (choice: InventoryDeploymentChoice, label: string) => ({ value: choiceValue(choice), label, choice });
  const created = (choice: InventoryDeploymentChoice, label: string) => option(choice, t(`${D}newDeployment`, { environment: label }));
  return [
    ...in_service.map((one) => option({ id: one.id }, deploymentLabelFull(t, one))),
    ...new_in.map((environment) => created({ environment }, environmentLabel((key) => t(`it:${key}`), environment))),
    ...(chosen && 'company_ids' in chosen && chosen.company_ids ? [created(chosen, deploymentLabelFull(t, {
      environment: chosen.environment, name: chosen.name, companies: companies?.filter(({ id }) => chosen.company_ids!.includes(id)), shared: !!companies && chosen.company_ids.length === 0,
    }))] : []),
  ];
}

/** A deployment chosen, in words: `Deployment: Production`, `New deployment: Test`. Null when it is none of them. */
export function deploymentText(t: TFunction, offer: InventoryDeploymentOffer | undefined, chosen: InventoryDeploymentChoice | null | undefined): string | null {
  const value = choiceValue(chosen);
  const label = offer && deploymentOptions(t, offer, chosen).find((option) => option.value === value)?.label;
  if (!label) return null;
  return value.startsWith('id:') ? t(`${D}change.deployment`, { deployment: label }) : label;
}

export type DifferenceWords = {
  /** What it is about, and the server it is on when that is something else. */
  name: string;
  on: string | null;
  ask: string;
  why: string | null;
  /** Absent: it is settled on the record. */
  take: string | null;
  keep: string;
  /** What the record becomes. */
  change: string;
};

export function differenceWords(t: TFunction, locale: string, { row, rows }: DifferenceRow): DifferenceWords {
  const server = row.server.asset?.name ?? row.server.name;
  const subject = SERVER_KINDS.includes(row.kind) ? null : row.technology?.name ?? (row.application ? targetName(t, row.application) : null);
  const none = t(`${D}noValue`);
  const valuesOf = (of: (one: InventoryDifference) => string | null | undefined) => Array.from(new Set(rows.map(of).filter(Boolean))).join(', ');
  const recorded = valuesOf((one) => one.recorded?.installed_version ?? one.recorded?.version);
  const read = valuesOf((one) => one.read?.version);
  const byHand = !!row.recorded?.source && row.recorded.source !== 'agent' && row.recorded.source !== 'netbox';
  const button = (word: 'take' | 'keep', value: string) => (value && value.length <= ON_A_BUTTON && rows.length === 1 ? t(`${D}${word}Value`, { value }) : t(`${D}${word}`));
  const base = { name: subject ?? server, on: subject ? server : null, ask: t(`${D}ask.${row.kind}`, { defaultValue: t(`${D}ask.other`) }) };
  const since = row.since ? t(`${D}since`, { date: formatShortInstantDate(row.since, locale) }) : null;
  const both = recorded || read ? t(`${D}${byHand ? 'bothByHand' : 'both'}`, { recorded: recorded || none, read: read || none }) : null;
  const takes = (label: string) => (row.can_take ? label : null);
  if (VALUES.includes(row.kind)) {
    return { ...base, why: both, take: takes(button('take', read)), keep: button('keep', recorded), change: `${recorded || none} → ${read || none}` };
  }
  switch (row.kind) {
    case 'server_missing':
      return { ...base, why: row.in_netbox ? t(`${D}stillInNetbox`) : row.in_glpi ? t(`${D}stillInGlpi`) : since, take: takes(t(`${D}retire`)), keep: t(`${D}keep`), change: t(`${D}change.retired`) };
    case 'software_missing': case 'link_left':
      return { ...base, why: since, take: takes(t(`${D}remove`)), keep: t(`${D}keep`), change: t(`${D}change.removed`) };
    case 'link_removed': case 'operating_system_removed':
      return { ...base, why: read ? t(`${D}readAs`, { version: read }) : null, take: takes(t(`${D}putBack`)), keep: t(`${D}leaveOut`), change: [t(`${D}change.putBack`), deploymentText(t, row.deployments, row.deployments?.chosen)].filter(Boolean).join(' · ') };
    case 'no_deployment': case 'several_deployments':
      return { ...base, ask: t(`${D}ask.deployment`), why: null, take: takes(t(`${D}choose`)), keep: t(`${K}actions.ignore`), change: deploymentText(t, row.deployments, row.deployments?.chosen) ?? '' };
    default:
      return { ...base, why: both, take: null, keep: t(`${D}keep`), change: '' };
  }
}

/** Where a difference no answer writes is settled. */
export function differencePage({ server }: InventoryDifference): string | null {
  return server.asset ? `/it/assets/${server.asset.reference ?? server.asset.id}` : null;
}
