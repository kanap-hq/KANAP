/**
 * The checks of the lists' own columns, as the server makes them on a save
 * (`backend/src/it-ops-settings`): a list with an issue is not sent, and the editor says the issue
 * under the column at fault. Each issue is a key of `it:pages.settings.issues`.
 */

export type ListIssue = { column: string; key: string; params?: Record<string, unknown> };

const CIDR = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/;

/** An IPv4 CIDR the server accepts: four octets from 0 to 255 and a prefix from 0 to 32. */
export function isValidCidr(text: string): boolean {
  const match = CIDR.exec(text.trim());
  if (!match) return false;
  return match.slice(1, 5).every((octet) => Number(octet) <= 255) && Number(match[5]) <= 32;
}

export const MAX_LEVELS = 100;
const MAX_MINUTES = 2147483647;

type SubnetRow = { location_id?: string; cidr?: string; vlan_number?: number | null; network_zone?: string };

function add(issues: Map<number, ListIssue[]>, index: number, issue: ListIssue) {
  issues.set(index, [...(issues.get(index) ?? []), issue]);
}

/** Subnets: a site and a network zone, a valid CIDR once per site, a VLAN from 1 to 4094 once per site. */
export function subnetIssues(rows: SubnetRow[]): Map<number, ListIssue[]> {
  const issues = new Map<number, ListIssue[]>();
  const places = new Map<string, number>();
  const vlans = new Map<string, number>();
  rows.forEach((row, index) => {
    const cidr = String(row.cidr ?? '').trim();
    const site = String(row.location_id ?? '').trim();
    if (!site) add(issues, index, { column: 'location_id', key: 'siteRequired' });
    if (!String(row.network_zone ?? '').trim()) add(issues, index, { column: 'network_zone', key: 'zoneRequired' });
    if (!cidr) add(issues, index, { column: 'cidr', key: 'cidrRequired' });
    else if (!isValidCidr(cidr)) add(issues, index, { column: 'cidr', key: 'cidrInvalid' });
    else {
      const place = `${site}:${cidr}`;
      const owner = places.get(place);
      if (owner !== undefined) add(issues, index, { column: 'cidr', key: 'cidrTaken' });
      else places.set(place, index);
    }
    const vlan = row.vlan_number;
    if (vlan === undefined || vlan === null) return;
    if (!Number.isInteger(vlan) || vlan < 1 || vlan > 4094) {
      add(issues, index, { column: 'vlan_number', key: 'vlanRange' });
      return;
    }
    const key = `${site}:${vlan}`;
    const owner = vlans.get(key);
    if (owner !== undefined && String(rows[owner].cidr ?? '').trim() !== cidr) add(issues, index, { column: 'vlan_number', key: 'vlanTaken', params: { vlan } });
    else if (owner === undefined) vlans.set(key, index);
  });
  return issues;
}

type LevelRow = { maxMtdMinutes?: number | null };

/** Classification levels: at most 100, and a maximum downtime that is a whole number of minutes, 1 or more. */
export function levelIssues(rows: LevelRow[]): Map<number, ListIssue[]> {
  const issues = new Map<number, ListIssue[]>();
  rows.forEach((row, index) => {
    if (index >= MAX_LEVELS) add(issues, index, { column: 'label', key: 'tooManyLevels', params: { max: MAX_LEVELS } });
    const minutes = row.maxMtdMinutes;
    if (minutes === undefined || minutes === null) return;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES) add(issues, index, { column: 'maxMtdMinutes', key: 'durationInvalid' });
  });
  return issues;
}
