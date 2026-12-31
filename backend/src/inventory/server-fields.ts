import type { EntityManager } from 'typeorm';
import type { MappedIpAddress } from '../netbox/netbox-mapper';
import { netboxReadSql } from './glpi/glpi-hold';
import type { SiteAnswer, SiteFound } from './server-places';
import { hostnameOf, usableSerial, type ObservedHost } from './server-recognition';

/** The fields of a record an inventory knows something of, besides its operating system and its software. */
export type ServerRecord = {
  id: string; name: string; hostname: string | null; fqdn: string | null; ip_addresses: MappedIpAddress[] | null;
  location_id: string | null; location: string | null;
  serial_number: string | null; rack_location: string | null; rack_unit: string | null;
  /** Netbox has this server too, and is read: its name and its place are Netbox's to say. */
  in_netbox: boolean;
};
export type ServerField = 'name' | 'serial_number' | 'address' | 'rack' | 'location';
/** `site`: for the location, the site the place read is. */
export type FieldDifference = { field: ServerField; recorded: string; read: string; site?: SiteAnswer };
/** What an inventory fills on a record, by the name of the column. */
export type Fill = 'hostname' | 'serial_number' | 'address' | 'rack_location' | 'rack_unit';

export async function serverRecords(mg: Pick<EntityManager, 'query'>, tenantId: string, assets: readonly string[]): Promise<Map<string, ServerRecord>> {
  if (assets.length === 0) return new Map();
  const rows: ServerRecord[] = await mg.query(
    `SELECT a.id, a.name, a.hostname, a.fqdn, a.ip_addresses, a.location_id, l.name AS location, h.serial_number, h.rack_location, h.rack_unit,
            EXISTS (SELECT 1 FROM asset_external_links n WHERE n.tenant_id = a.tenant_id AND n.asset_id = a.id AND n.source = 'netbox' AND n.state = 'linked') AND ${netboxReadSql('$1')} AS in_netbox
       FROM assets a LEFT JOIN asset_hardware_info h ON h.tenant_id = a.tenant_id AND h.asset_id = a.id
       LEFT JOIN locations l ON l.tenant_id = a.tenant_id AND l.id = a.location_id
      WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])`,
    [tenantId, assets],
  );
  return new Map(rows.map((row) => [row.id, row]));
}

/** What the inventory knows and the record leaves empty. A rack unit goes with its rack. */
export function emptyFields(observed: ObservedHost, record: ServerRecord): Partial<Record<Fill, string>> {
  const given: Partial<Record<Fill, string | null | undefined>> = {
    hostname: record.hostname ? null : hostnameOf(observed),
    serial_number: record.serial_number ? null : usableSerial(observed.serial),
    address: record.ip_addresses?.length ? null : observed.address,
    ...(record.rack_location ? {} : { rack_location: observed.rack, rack_unit: record.rack_unit ? null : observed.rack_unit }),
  };
  return Object.fromEntries(Object.entries(given).filter(([, value]) => value)) as Partial<Record<Fill, string>>;
}

const plain = (value: string | null | undefined): string => String(value ?? '').trim().toLowerCase();
const short = (name: string | null | undefined): string => plain(name).split('.')[0];

/**
 * Where both say something, and not the same: both values, for a person. A name counts without its domain. The site
 * is compared once the place read is known to be one (`siteOf`), and never on a server Netbox places.
 */
export function fieldDifferences(observed: ObservedHost, record: ServerRecord, siteOf: (place: string) => SiteFound | null): FieldDifference[] {
  const found: FieldDifference[] = [];
  if (![record.name, record.hostname, record.fqdn].some((name) => short(name) === short(observed.name))) found.push({ field: 'name', recorded: record.name, read: observed.name });
  const serial = usableSerial(observed.serial);
  if (serial && record.serial_number && plain(serial) !== plain(record.serial_number)) found.push({ field: 'serial_number', recorded: record.serial_number, read: serial });
  const addresses = record.ip_addresses ?? [];
  if (observed.address && addresses.length > 0 && !addresses.some(({ ip }) => ip === observed.address)) found.push({ field: 'address', recorded: addresses.map(({ ip }) => ip).join(', '), read: observed.address });
  const site = observed.place && record.location && !record.in_netbox ? siteOf(observed.place) : null;
  if (site && !('location_id' in site.answer && site.answer.location_id === record.location_id)) found.push({ field: 'location', recorded: record.location!, read: site.name, site: site.answer });
  if (observed.rack && record.rack_location) {
    const units = observed.rack_unit && record.rack_unit;
    if (plain(observed.rack) !== plain(record.rack_location) || (units && Number(observed.rack_unit) !== Number(record.rack_unit))) {
      found.push({ field: 'rack', recorded: [record.rack_location, units && record.rack_unit].filter(Boolean).join(', '), read: [observed.rack, units && observed.rack_unit].filter(Boolean).join(', ') });
    }
  }
  return found;
}
