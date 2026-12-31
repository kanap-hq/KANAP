import { decodeNumericHtmlEntities } from '../../common/html-entities';
import { boundedText, INVENTORY_LIMITS, type InventoryHost, type InventorySoftware, type SoftwareComponent } from '../inventory.types';

type Row = Record<string, unknown>;
/** The tables of GLPI, each read whole (`GlpiService.readTable`). `optional`: nothing when the account may not read it, or this GLPI has it not. */
export type GlpiTables = {
  read: (itemType: string, take: (row: Row) => void, opts?: { trash?: boolean }) => Promise<void>;
  optional: (itemType: string, take: (row: Row) => void) => Promise<void>;
};

export type GlpiInventory = {
  /** Every computer the account sees, those without a name included. */
  read: string[];
  hosts: InventoryHost[];
  installations: number;
  /** Installations of a software the account does not see. */
  hidden: number;
};

const number = (value: unknown): number => { const found = Number(value); return Number.isInteger(found) && found > 0 ? found : 0; };
const flag = (value: unknown): boolean => value === true || Number(value) === 1;
/** A character may take that many as a reference (`&#x1F600;`): GLPI 10 and before keep some so. */
const REFERENCE = 10;
/** Cut to the length of its column as soon as it is read: what GLPI sends is not kept longer than that. */
const text = (value: unknown, max: number): string | null => (value == null ? null : boundedText(decodeNumericHtmlEntities(String(value).slice(0, max * REFERENCE)), max));

/** What the agent marks itself, by the category it gives. The other categories say nothing. */
const COMPONENTS: Record<string, SoftwareComponent> = { system: 'system', system_component: 'system', store: 'built_in', update: 'update', security_update: 'update' };

/** An address that says where a server answers: not its own loop, nor one no network gave it. */
const isServed = (ip: string): boolean => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip) && !/^(?:0|127)\.|^169\.254\.|^255\./.test(ip);

/**
 * Reads the inventory of a GLPI, whole tables and never one request per computer, and gives it as every
 * inventory is given (`InventoryHost`). `withoutSoftware`: the computers whose software is not wanted (the
 * workstations nobody has a record of), known once the computers are read, before their installations.
 *
 * GLPI gives no format of package: the names, the publishers and the versions tell it (`software-name.ts`).
 */
export async function readGlpiInventory(tables: GlpiTables, withoutSoftware: (hosts: readonly InventoryHost[]) => Promise<ReadonlySet<string>>): Promise<GlpiInventory> {
  const names = async (itemType: string, max: number = INVENTORY_LIMITS.version): Promise<Map<number, string>> => {
    const found = new Map<number, string>();
    await tables.read(itemType, (row) => { const name = text(row.name, max); if (name) found.set(number(row.id), name); });
    return found;
  };

  const types = await names('ComputerType', INVENTORY_LIMITS.kind);
  const read: string[] = [];
  const computers = new Map<number, InventoryHost>();
  const standing = new Map<InventoryHost, number>();
  await tables.read('Computer', (row) => {
    if (flag(row.is_template) || flag(row.is_deleted)) return;
    const id = number(row.id);
    read.push(String(id));
    const name = text(row.name, INVENTORY_LIMITS.host);
    if (!name) return;
    const computer: InventoryHost = { host: { external_id: String(id), name, fqdn: name.includes('.') ? name : null, serial: text(row.serial, INVENTORY_LIMITS.host), kind: types.get(number(row.computertypes_id)) ?? null }, os: null, software: [] };
    computers.set(id, computer);
    if (number(row.locations_id)) standing.set(computer, number(row.locations_id));
  });

  const [systems, versions, packs, kernels] = [await names('OperatingSystem', INVENTORY_LIMITS.name), await names('OperatingSystemVersion'), await names('OperatingSystemServicePack'), await names('OperatingSystemKernelVersion')];
  const ofComputer = (row: Row, type: unknown, id: unknown) => (type === 'Computer' && !flag(row.is_deleted) ? computers.get(number(id)) : undefined);
  await tables.read('Item_OperatingSystem', (row) => {
    const computer = ofComputer(row, row.itemtype, row.items_id);
    const name = systems.get(number(row.operatingsystems_id));
    // Windows says its exact number as its service pack (`26200.9711`), and Linux its kernel.
    if (computer && name) computer.os = { name, version: versions.get(number(row.operatingsystemversions_id)) ?? null, build: packs.get(number(row.operatingsystemservicepacks_id)) ?? kernels.get(number(row.operatingsystemkernelversions_id)) ?? null };
  });
  await places(tables, computers, ofComputer);
  await sites(tables, standing);

  const aside = await withoutSoftware(Array.from(computers.values()));
  const [publishers, categories] = [await names('Manufacturer', INVENTORY_LIMITS.publisher), await names('SoftwareCategory')];
  const products = new Map<number, Omit<InventorySoftware, 'version'> | null>();
  await tables.read('Software', (row) => {
    const name = flag(row.is_template) || flag(row.is_deleted) ? null : text(row.name, INVENTORY_LIMITS.name);
    products.set(number(row.id), name ? { name, publisher: publishers.get(number(row.manufacturers_id)) ?? null, component: COMPONENTS[categories.get(number(row.softwarecategories_id))?.toLowerCase() ?? ''] ?? null } : null);
  });
  // In the trash of GLPI: gone, and not hidden from the account.
  await tables.read('Software', (row) => { products.set(number(row.id), null); }, { trash: true });
  // One object per version, shared by all its computers: 150,000 installations are as many references.
  const software = new Map<number, InventorySoftware | null>();
  await tables.read('SoftwareVersion', (row) => {
    const product = products.get(number(row.softwares_id));
    if (product !== undefined) software.set(number(row.id), product && { ...product, version: text(row.name, INVENTORY_LIMITS.version) });
  });

  let installations = 0;
  let hidden = 0;
  await tables.read('Item_SoftwareVersion', (row) => {
    const computer = flag(row.is_deleted_item) || flag(row.is_template_item) ? undefined : ofComputer(row, row.itemtype, row.items_id);
    if (!computer || aside.has(computer.host.external_id)) return;
    const item = software.get(number(row.softwareversions_id));
    if (item) { computer.software.push(item); installations += 1; } else if (item === undefined) { computer.partial = true; hidden += 1; }
  });
  return { read, hosts: Array.from(computers.values()), installations, hidden };
}

/** The place GLPI gives each computer, with those it stands in. An account that may not read them leaves the computers without one. */
async function sites(tables: GlpiTables, standing: ReadonlyMap<InventoryHost, number>): Promise<void> {
  if (standing.size === 0) return;
  const named = new Map<number, string>();
  await tables.optional('Location', (row) => {
    const name = text(row.completename, INVENTORY_LIMITS.place) ?? text(row.name, INVENTORY_LIMITS.place);
    if (name) named.set(number(row.id), name);
  });
  for (const [computer, id] of standing) computer.host.place = named.get(id) ?? null;
}

/** The address of each computer, when it has one alone, and its place in a rack. */
async function places(tables: GlpiTables, computers: ReadonlyMap<number, InventoryHost>, ofComputer: (row: Row, type: unknown, id: unknown) => InventoryHost | undefined): Promise<void> {
  const addresses = new Map<InventoryHost, Set<string>>();
  await tables.optional('IPAddress', (row) => {
    const computer = ofComputer(row, row.mainitemtype, row.mainitems_id);
    const ip = text(row.name, INVENTORY_LIMITS.host);
    if (computer && ip && isServed(ip)) addresses.set(computer, (addresses.get(computer) ?? new Set()).add(ip));
  });
  for (const [computer, found] of addresses) if (found.size === 1) [computer.host.address] = found;
  const racks = new Map<number, string>();
  await tables.optional('Rack', (row) => { const name = text(row.name, INVENTORY_LIMITS.host); if (name) racks.set(number(row.id), name); });
  if (racks.size === 0 || computers.size === 0) return;
  await tables.optional('Item_Rack', (row) => {
    const computer = ofComputer(row, row.itemtype, row.items_id);
    const rack = racks.get(number(row.racks_id));
    if (!computer || !rack || flag(row.is_reserved)) return;
    computer.host.rack = rack;
    computer.host.rack_unit = number(row.position) ? String(number(row.position)) : null;
  });
}
