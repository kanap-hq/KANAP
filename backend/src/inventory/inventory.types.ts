import type { AuditSourceOptions } from '../audit/audit.service';
import type { EntityManager } from 'typeorm';
import { INVENTORY_REFS } from '../common/link-provenance';
import type { RecordKind } from '../technologies/software-kind';

/**
 * What an inventory says, the one format every source gives (lot V6a of 26.12.5): a file, or GLPI. A source maps its own words to it and knows nothing else of what follows.
 */
export type InventoryHost = {
  host: {
    /** The machine in its source: what a next reading finds it by. */
    external_id: string;
    name: string;
    fqdn?: string | null;
    serial?: string | null;
    /** The source's own word for the kind of machine (`Server`, `Laptop`, `QEMU`). */
    kind?: string | null;
    /** Its IPv4 address when it has one alone, and its place in a rack: they fill what its record leaves empty. */
    address?: string | null;
    rack?: string | null;
    rack_unit?: string | null;
    /** Where it is, with the places that one stands in (`France > Lyon > Room 2`): its site is read from it (`server-places.ts`). */
    place?: string | null;
  };
  /** Some of its software could not be read: what it does not list is not gone. */
  partial?: boolean;
  os?: { name?: string | null; version?: string | null; build?: string | null } | null;
  software: InventorySoftware[];
};

export type InventorySoftware = {
  publisher?: string | null;
  name: string;
  version?: string | null;
  /**
   * What the source says of it, that its name does not: a part of the system, an application shipped
   * with it, or a patch. Its names are too many and too translated to be told by rules.
   */
  component?: SoftwareComponent | null;
  /** The kind of package (`deb`, `rpm`), when the source knows: the version does not always show it. */
  package_format?: string | null;
};

export const SOFTWARE_COMPONENTS = ['system', 'built_in', 'update'] as const;
export type SoftwareComponent = (typeof SOFTWARE_COMPONENTS)[number];

/** The sources of an inventory. Netbox keeps its own pass (`netbox/`) and enters the same lists later. */
export const INVENTORY_SOURCES = INVENTORY_REFS;
export type InventorySource = (typeof INVENTORY_SOURCES)[number];
/** `external_type` of the machines of an inventory in `asset_external_links`. */
export const INVENTORY_HOST_TYPE = 'computer';
/** Provenance of the links an inventory writes (`common/link-provenance.ts`), its source in `source_ref`. */
export const INVENTORY_LINK_SOURCE = 'agent';

/** `table_name` of the reports in the audit log: one row per reading (`read`) and per application (`apply`). */
export const INVENTORY_REPORT_TABLE = 'software_inventory';

export const INVENTORY_STATES = ['to_decide', 'ready', 'applied', 'set_aside'] as const;
export type InventoryState = (typeof INVENTORY_STATES)[number];

/** A product nobody has a record of yet: an entry of the catalog, a name CVE.org publishes, or a name alone. */
export type SoftwareProduct =
  | { kind: 'catalog'; key: string; name: string; editor: string | null }
  | { kind: 'cve_name'; vendor: string; product: string; name: string; editor: string | null }
  | { kind: 'new'; name: string; editor: string | null };

/** What a software becomes (`doc/api-reference.md`, Software inventory). */
export type SoftwareTarget =
  /** A record of the workspace, technology or utility: its own kind says which. */
  | { kind: 'technology'; id: string }
  /** The record Apply creates; absent, a technology. */
  | (SoftwareProduct & { as?: RecordKind })
  /** An application Apply creates, with a deployment in the environment of each of its servers. `product`: the software it is, whose version is written on them. */
  | { kind: 'new_application'; name: string; editor: string | null; product?: SoftwareProduct }
  | { kind: 'application'; id: string; product?: SoftwareProduct };
export type ApplicationTarget = Extract<SoftwareTarget, { kind: 'application' | 'new_application' }>;
/** The answer to a question without a product: a utility under its own name. Said by Kad, confirmed by a person. */
export const NEW_UTILITY = 'utility';
/** What a person reads a line as: one of the three groups of the screen. */
export const SOFTWARE_TYPES = ['application', 'technology', 'utility'] as const;
export type SoftwareType = (typeof SOFTWARE_TYPES)[number];

export const SOFTWARE_REASONS = [
  'several_candidates', 'publisher_missing', 'publisher_differs', 'name_close', 'also_application', 'agent', 'client', 'unknown', 'target_deleted', 'refused',
  'rule', 'technology_name', 'catalog_name', 'cve_name', 'application_name', 'kad', 'person',
  /** A new utility, while the workspace does not list them: said by the lists, never stored. */
  'utility',
  'system_component', 'built_in_app', 'update', 'library', 'distribution_package', 'operating_system',
] as const;
export type SoftwareReason = (typeof SOFTWARE_REASONS)[number];

export const SERVER_REASONS = [
  /** A new server, whose place is no site anybody named yet. */
  'site_unknown',
  'unknown_server', 'same_name', 'short_name', 'several_candidates', 'record_taken', 'record_differs', 'record_retired', 'asset_deleted', 'refused',
  'serial', 'fqdn', 'name', 'kad', 'person', 'workstation',
] as const;
export type ServerReason = (typeof SERVER_REASONS)[number];

/** Who decided: the shipped rules, Kad by himself after a reading, or a person, whose decision replaces the others'. */
export const INVENTORY_DECIDERS = ['rule', 'kad', 'person'] as const;
export type InventoryDecider = (typeof INVENTORY_DECIDERS)[number];

/** A person or a source at work: the request's transaction, the tenant, and who. */
export type InventoryOpts = { manager: EntityManager; tenantId: string; userId?: string | null; audit?: AuditSourceOptions };

/** `version`: under the 100 characters of a link, with room for the format of a package (`packageVersion`). */
export const INVENTORY_LIMITS = { publisher: 200, name: 300, version: 90, host: 255, kind: 100, externalId: 200, note: 500, place: 500 } as const;

/** A text from outside: control characters out, spaces folded, bounded; null when nothing is left. */
export function boundedText(value: unknown, max: number): string | null {
  // Half a character, cut by who wrote it, is refused by PostgreSQL.
  const text = String(value ?? '').replace(/\p{Cs}/gu, '\ufffd').normalize('NFKC').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return text ? Array.from(text).slice(0, max).join('').trim() : null;
}
