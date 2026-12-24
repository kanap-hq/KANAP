import type { BindingSide } from './binding-rule';
import type { EffectiveLeg } from '../interfaces/interface-usage-read';
import type { PathBinding, PathDeployment } from './interface-path-rule';
import { formatsAgree } from '../interfaces/interface-treatment';

/**
 * The sharing rules, computed in memory on what the caller read under its locks: whether a shared
 * definition fits a local leg of an INT, and whether a shared configuration fits a cell of that leg.
 * Nothing here reads or writes the database. The path of the instance (continuity, one binding per
 * cell) stays with `checkInterfacePath`.
 */

/** The four properties a definition gives the legs that use it. */
export const LEG_PROPERTIES = ['trigger_type', 'integration_pattern', 'data_format', 'job_name'] as const;
export type LegProperty = typeof LEG_PROPERTIES[number];

/** A shared definition as stored (`interface_shared_legs` rows fit). */
export type SharingDefinition = Record<LegProperty, string | null> & {
  id: string;
  leg_type: string;
  business_application_id: string;
  middleware_application_id: string;
};

/** The INT as the rule reads it. `middleware_application_ids` are the declared middleware applications. */
export type SharingInterface = {
  id: string;
  source_application_id: string | null;
  target_application_id: string | null;
  middleware_application_ids: readonly string[];
};

/** A local leg with its effective properties (`readEffectiveLegs` rows fit). */
export type SharingLeg = Record<LegProperty, string | null> & { id: string; interface_id: string; leg_type: string };

export type SharingRefusalCode =
  | 'INTERFACE_SHARING_LEG_TYPE'
  | 'INTERFACE_SHARING_WRONG_APPLICATION'
  | 'INTERFACE_SHARING_MIDDLEWARE_NOT_DECLARED'
  | 'INTERFACE_SHARING_CELL_MIDDLEWARE'
  | 'INTERFACE_SHARING_CELL_APPLICATION'
  | 'INTERFACE_SHARING_FORMAT'
  | 'INTERFACE_SHARING_OTHER_DEFINITION'
  | 'INTERFACE_SHARING_CONFIGURATION_APPLICATION';

/** `binding_id` and `side` name the cell, or the end of the configuration, the refusal is about. */
export type SharingRefusal = { code: SharingRefusalCode; binding_id?: string; side?: BindingSide };

export type LegPropertyDifference = { field: LegProperty; leg: string | null; definition: string | null };

export type LegDefinitionInput = {
  intf: SharingInterface;
  leg: SharingLeg;
  definition: SharingDefinition;
  /** Every cell of the INT, in all its instances, private and shared: those of other legs are ignored. */
  cells: readonly PathBinding[];
};

export type LegDefinitionCheck = { refusals: SharingRefusal[]; differences: LegPropertyDifference[] };

/** The business end and the relay end of an extraction or a loading. */
const sidesOf = (legType: string): { business: BindingSide; relay: BindingSide } =>
  legType === 'extract' ? { business: 'source', relay: 'target' } : { business: 'target', relay: 'source' };

/**
 * A definition fits a local leg when the leg is an extraction or a loading of its type, its business
 * application is the INT's source (extraction) or target (loading), its middleware application is
 * declared on the INT, and every cell already filled on the leg, in every instance and private ones
 * included, has its relay end on a deployment of that middleware and its business end on a deployment
 * of that business application. An unknown application proves nothing: the cell is refused. The
 * differences are the leg's effective properties the definition would replace.
 */
export function checkLegDefinition(input: LegDefinitionInput): LegDefinitionCheck {
  const { intf, leg, definition } = input;
  const differences = LEG_PROPERTIES.filter((field) => (leg[field] ?? null) !== (definition[field] ?? null))
    .map((field) => ({ field, leg: leg[field] ?? null, definition: definition[field] ?? null }));
  if ((leg.leg_type !== 'extract' && leg.leg_type !== 'load') || leg.leg_type !== definition.leg_type) {
    return { refusals: [{ code: 'INTERFACE_SHARING_LEG_TYPE' }], differences };
  }
  const refusals: SharingRefusal[] = [];
  const sides = sidesOf(leg.leg_type);
  const business = leg.leg_type === 'extract' ? intf.source_application_id : intf.target_application_id;
  if (definition.business_application_id !== business) refusals.push({ code: 'INTERFACE_SHARING_WRONG_APPLICATION' });
  if (!intf.middleware_application_ids.includes(definition.middleware_application_id)) {
    refusals.push({ code: 'INTERFACE_SHARING_MIDDLEWARE_NOT_DECLARED' });
  }
  for (const cell of input.cells) {
    if (cell.interface_leg_id !== leg.id) continue;
    if (cell[sides.relay].application_id !== definition.middleware_application_id) {
      refusals.push({ code: 'INTERFACE_SHARING_CELL_MIDDLEWARE', binding_id: cell.id, side: sides.relay });
    }
    if (cell[sides.business].application_id !== definition.business_application_id) {
      refusals.push({ code: 'INTERFACE_SHARING_CELL_APPLICATION', binding_id: cell.id, side: sides.business });
    }
  }
  return { refusals, differences };
}

/** The technical values a configuration holds, privately in a binding or shared. */
export const CONFIGURATION_VALUES = [
  'source_endpoint', 'target_endpoint', 'authentication_mode', 'trigger_details', 'env_job_name',
  'monitoring_url', 'env_notes', 'status', 'integration_tool_application_id',
] as const;
export type ConfigurationValue = typeof CONFIGURATION_VALUES[number];
export type ConfigurationValues = Record<ConfigurationValue, string | null> & { connection_ids: readonly string[] };

/** A shared configuration as stored, its two deployments read and its linked connections. */
export type SharingConfiguration = ConfigurationValues & {
  id: string;
  shared_leg_id: string | null;
  produced_format?: string | null;
  source: PathDeployment;
  target: PathDeployment;
};

/**
 * Per value: `same` (the private value, filled, is the shared one), `lost` (a filled private value the
 * configuration does not hold), `added` (only the configuration holds one), `none` (neither: an empty
 * value proves no identity).
 */
export type ConfigurationComparison = {
  values: Array<{ field: ConfigurationValue; cell: string | null; configuration: string | null; change: 'same' | 'lost' | 'added' | 'none' }>;
  connections: { kept: string[]; lost: string[]; added: string[] };
  /** A filled private value would be replaced, or a linked connection would be dropped. */
  loses: boolean;
};

export type CellConfigurationInput = {
  /** The definition of the leg: its own, or the one being attached. */
  definition: SharingDefinition;
  configuration: SharingConfiguration;
  existing?: boolean;
  /** The private configuration the cell holds, if any. */
  cell: ConfigurationValues | null;
};

export type CellConfigurationCheck = { refusals: SharingRefusal[]; comparison: ConfigurationComparison | null };

const filled = (value: string | null | undefined) => (value ?? '').trim() !== '';

/**
 * A configuration fits a cell when it belongs to the leg's definition and its two deployments are of
 * the applications the definition requires: the business application on the business end, the
 * middleware application on the relay end. The comparison with the cell's private configuration says
 * what attaching it would lose.
 */
export function checkCellConfiguration(input: CellConfigurationInput): CellConfigurationCheck {
  const { definition, configuration, cell } = input;
  const refusals: SharingRefusal[] = [];
  if (configuration.shared_leg_id !== definition.id) refusals.push({ code: 'INTERFACE_SHARING_OTHER_DEFINITION' });
  else if (!input.existing && !formatsAgree(configuration.produced_format, definition.data_format)) {
    refusals.push({ code: 'INTERFACE_SHARING_FORMAT' });
  }
  const sides = sidesOf(definition.leg_type);
  for (const side of ['source', 'target'] as const) {
    const expected = side === sides.business ? definition.business_application_id : definition.middleware_application_id;
    if (configuration[side].application_id !== expected) refusals.push({ code: 'INTERFACE_SHARING_CONFIGURATION_APPLICATION', side });
  }
  if (!cell) return { refusals, comparison: null };
  const values = CONFIGURATION_VALUES.map((field) => {
    const own = cell[field] ?? null;
    const shared = configuration[field] ?? null;
    const change = filled(own) ? (own === shared ? 'same' : 'lost') : filled(shared) ? 'added' : 'none';
    return { field, cell: own, configuration: shared, change } as const;
  });
  const held = new Set(configuration.connection_ids);
  const own = new Set(cell.connection_ids);
  const connections = {
    kept: [...own].filter((id) => held.has(id)).sort(),
    lost: [...own].filter((id) => !held.has(id)).sort(),
    added: [...held].filter((id) => !own.has(id)).sort(),
  };
  return {
    refusals,
    comparison: { values, connections, loses: connections.lost.length > 0 || values.some((value) => value.change === 'lost') },
  };
}

/** A refusal as the commands and the binding writes answer it: its code, its message, the cell and the end it is about. */
export type SharingBlocker = { code: string; message: string; params: Record<string, unknown> };
export const SHARING_MESSAGES: Record<SharingRefusal['code'], string> = {
  INTERFACE_SHARING_LEG_TYPE: 'Only an extraction or a loading of the same type can use this shared leg.',
  INTERFACE_SHARING_WRONG_APPLICATION: 'The business application of this shared leg is not the application of this end of the interface.',
  INTERFACE_SHARING_MIDDLEWARE_NOT_DECLARED: 'The middleware of this shared leg is not a middleware of the interface.',
  INTERFACE_SHARING_CELL_MIDDLEWARE: 'A binding of this step uses another middleware than the shared leg.',
  INTERFACE_SHARING_CELL_APPLICATION: 'A binding of this step uses another business application than the shared leg.',
  INTERFACE_SHARING_FORMAT: 'The output format differs from the format this leg expects.',
  INTERFACE_SHARING_OTHER_DEFINITION: 'This configuration belongs to another shared leg than the one of this step.',
  INTERFACE_SHARING_CONFIGURATION_APPLICATION: 'A deployment of this configuration is not of the application its shared leg requires.',
};
export const sharingBlocker = (refusal: SharingRefusal): SharingBlocker => ({
  code: refusal.code, message: SHARING_MESSAGES[refusal.code],
  params: { ...(refusal.binding_id ? { binding: refusal.binding_id } : {}), ...(refusal.side ? { side: refusal.side } : {}) },
});
/** The definition a shared leg takes its properties from, as `readEffectiveLegs` reads it. */
export const sharingDefinitionOf = (leg: EffectiveLeg): SharingDefinition => ({
  id: leg.shared_leg_id!, leg_type: leg.leg_type, business_application_id: leg.business_application_id!,
  middleware_application_id: leg.middleware_application_id!,
  ...Object.fromEntries(LEG_PROPERTIES.map((field) => [field, leg[field] ?? null])) as Record<LegProperty, string | null>,
});

/**
 * A private binding written (created, or an end moved) on a leg that uses a shared definition
 * keeps the definition's middleware on its relay end and its business application on the other.
 * Only the cell rule of `checkLegDefinition`: a binding left in place is not checked again.
 */
export const definitionCellBlockers = (intf: SharingInterface, legs: EffectiveLeg[], cells: PathBinding[]): SharingBlocker[] =>
  (cells.length ? legs.filter((leg) => leg.shared_leg_id) : [])
    .flatMap((leg) => checkLegDefinition({ intf, leg, definition: sharingDefinitionOf(leg), cells }).refusals.filter((refusal) => refusal.binding_id))
    .map(sharingBlocker);
