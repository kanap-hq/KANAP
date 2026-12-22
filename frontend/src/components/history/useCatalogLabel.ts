import React from 'react';
import i18n from '../../i18n';
import { useApplicationClassificationCatalog } from '../../hooks/useApplicationClassificationCatalog';
import { useItOpsEnumOptions } from '../../hooks/useItOpsEnumOptions';
import type { ItOpsEnumOption } from '../../services/itOpsSettings';
import type { AuditCatalogList } from '../../lib/audit/auditLogValues';
import { catalogOptionLabel } from '../../utils/catalogOffered';

/** The IT settings lists. The classification axes are read from the classification catalog. */
type ItCatalogList = Exclude<AuditCatalogList, 'businessCriticalityLevels' | 'cyberCriticalityLevels' | 'recoveryWaves'>;

/** The list of the IT settings (as `useLocalizedItOpsSettings` localizes them) that holds each code list. */
const IT_SETTINGS_LISTS: Record<ItCatalogList, string> = {
  applicationCategories: 'applicationCategories',
  accessMethods: 'accessMethods',
  incidentCategories: 'incidentCategories',
  serverRoles: 'serverRoles',
  serverKinds: 'serverKinds',
  serverProviders: 'serverProviders',
  hostingTypes: 'hostingTypes',
  entities: 'entities',
  pathHopFunctions: 'pathHopFunctions',
  connectionTypes: 'connectionTypes',
  interfaceTypes: 'interfaceTypes',
  interfaceDataCategories: 'interfaceDataCategories',
  interfaceTriggerTypes: 'interfaceTriggerTypes',
  interfaceFormats: 'interfaceFormats',
  interfacePatterns: 'interfacePatterns',
  interfaceAuthModes: 'interfaceAuthModes',
  adminZones: 'adminZones',
  domains: 'domains',
};

export function isItCatalogList(list: AuditCatalogList): list is ItCatalogList {
  return Object.prototype.hasOwnProperty.call(IT_SETTINGS_LISTS, list);
}

/**
 * The records whose history names IT settings codes, as the audit log detail names them: categories,
 * access methods and server roles; an asset's type and provider; a location's provider and hosting
 * type; a technology's hosting type; a connection hop's function and protocols; an interface's type and
 * data category, its legs' trigger, format and pattern, and a binding's authentication.
 */
const CATALOG_TABLES = new Set(['applications', 'incidents', 'assets', 'locations', 'technologies', 'connections', 'interfaces']);

/**
 * The records whose history names a classification level (business criticality, cyber criticality,
 * recovery wave). An asset has no such column: its impact panel names a related application's level.
 */
const CLASSIFICATION_TABLES = new Set(['applications', 'connections', 'interfaces', 'technologies']);

/** The catalogs the History tab of a record of `table` needs (its own page, or a child row in the audit log detail). */
export function historyCatalogs(table: string): { it: boolean; classification: boolean } {
  return { it: CATALOG_TABLES.has(table), classification: CLASSIFICATION_TABLES.has(table) };
}

/**
 * The tenant's label of a catalog code, as the record's screen shows it: the IT settings for a
 * category, a role, a type, a provider, a hosting type, an entity, a hop function or a protocol,
 * the classification catalog for a criticality or a recovery wave. Null when that catalog has no
 * such code, so the shipped label or the code shows instead. An entity code is matched whatever its
 * case, as the connection screens match it. The record's History tab and the audit log detail read
 * it; each says which catalogs it needs. Without the settings right, the labels come from the
 * catalog labels every member may read (`useLocalizedItOpsSettings`).
 */
export function useCatalogLabel({ it, classification: readClassification }: { it: boolean; classification: boolean }) {
  const { settings } = useItOpsEnumOptions({ enabled: it });
  const classification = useApplicationClassificationCatalog({ enabled: readClassification });
  return React.useCallback((list: AuditCatalogList, code: string): string | null => {
    if (!isItCatalogList(list)) {
      const level = classification.data?.[list]?.find((item) => item.code === code);
      return level?.label || null;
    }
    const options = ((settings as Record<string, unknown> | undefined)?.[IT_SETTINGS_LISTS[list]] ?? []) as ItOpsEnumOption[];
    const found = options.find((option) => option.code === code)
      ?? (list === 'entities' ? options.find((option) => option.code.toLowerCase() === code.toLowerCase()) : undefined);
    return found ? catalogOptionLabel(found, i18n.t) : null;
  }, [classification.data, settings]);
}
