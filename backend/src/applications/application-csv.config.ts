import { AccountsByAddress } from '../users/account-address';
import { middlewareUseErrors } from '../interfaces/middleware-eligibility';
import type { CsvLanguage } from '../common/csv-sheet';
import { catalogFromMetadata, catalogToMetadata } from '../it-ops-settings/classification-catalog';
import { CatalogOptionLike, offeredCatalogList, requireImportCatalogs, resolveCatalogCode, resolveOfferedCatalogCodes } from '../it-ops-settings/catalog-resolve';
import { APPLICATION_NAME_MAX, applicationNameKey, assertApplicationDates, codedErrorOf } from './application-rules';
import { CLASSIFICATION_INPUT_FIELDS, classificationPatch } from './services/application-classification';
import {
  ArrayStrategy,
  CsvEntityConfig,
  CsvFieldDefinition,
  CsvFieldType,
  CsvExportContext,
  CsvImportContext,
  CsvImportRow,
} from '../common/csv';
import { importCell, noteChange, noteCleared, refuseClear, removedEntries } from '../common/csv/csv-import-cells';
import { numberedColumns } from '../common/csv/csv-numbered-lists';
import { VULNERABILITY_CSV_HEADERS, vulnerabilityCsvFields } from '../vulnerabilities/vulnerability-list-column';
import { richTextCell } from '../common/csv/rich-text-cell';
import { foldedNameKeys, isSharedTargetError } from '../common/import-targets';
import { foldedNameSql, foldKey } from '../common/name-matching';
import { sameApplicationDescription } from './application-description';
import { sameStoredValue, sameStoredValues } from '../common/csv-sheet/unchanged';
import { ItOpsSettings } from '../it-ops-settings/it-ops-settings.service';
import { companiesCell, departmentsCell, type ApplicationAudienceNames } from './application-audience-csv';

const OWNER_COLUMN = /^(business|it)_owner_email_/;
/** The columns a handler of `ApplicationsCsvService` writes, beside the owners. */
const AUDIENCE_COLUMNS = new Set(['data_residency', 'companies', 'departments', 'deployments']);

/** The status as the screen names it, in the language of the file. */
const APPLICATION_STATUS_LABELS: Record<CsvExportContext['language'], Record<string, string>> = {
  en: { enabled: 'Enabled', disabled: 'Disabled' },
  fr: { enabled: 'Activé', disabled: 'Désactivé' },
  de: { enabled: 'Aktiviert', disabled: 'Deaktiviert' },
  es: { enabled: 'Activado', disabled: 'Desactivado' },
};

export function resolveApplicationCatalogs(entity: any, settings: ItOpsSettings): void {
  if (entity.category) entity.category = resolveCatalogCode(entity.category, settings.applicationCategories);
  if (entity.lifecycle) entity.lifecycle = resolveCatalogCode(entity.lifecycle, settings.lifecycleStates);
  if (Array.isArray(entity.access_methods)) entity.access_methods = entity.access_methods.map((item: string) => resolveCatalogCode(item, settings.accessMethods) ?? item);
}

const OWNER_TYPES = ['business', 'it'] as const;

/** The emails of an application's owners of a type, in their stored order (the export loads `_owners`). */
function ownerEmails(entity: any, ownerType: 'business' | 'it'): string[] {
  return (entity._owners || []).filter((owner: any) => owner.owner_type === ownerType).map((owner: any) => owner.user?.email || '');
}

/**
 * The owner cells of a row, by owner type (a type whose columns are all absent is left out): the
 * emails its cells name, in every numbered column the file holds, and whether one of them is `-`.
 */
function ownerCells(raw: Record<string, string>): Map<'business' | 'it', { emails: string[]; clear: boolean }> {
  const cells = new Map<'business' | 'it', { emails: string[]; clear: boolean }>();
  for (const ownerType of OWNER_TYPES) {
    const columns = numberedColumns(raw, `${ownerType}_owner_email`);
    if (columns.length === 0) continue;
    const read = columns.map((column) => importCell(raw, column));
    cells.set(ownerType, {
      emails: read.flatMap((cell) => (cell.kind === 'value' ? [cell.text] : [])),
      clear: read.some((cell) => cell.kind === 'clear'),
    });
  }
  return cells;
}

/**
 * The owners a row leaves on an application, as `owner_type:user_id`, by the clearing rule, per owner
 * type: the emails its cells name are the whole list (a `-` among them adds nothing); `-` with no email
 * empties it; blank cells, or no column of the type, keep the stored owners. Unknown emails are refused
 * before (`owner_email_unknown`).
 */
export function csvOwnerKeys(
  raw: Record<string, string>,
  userByEmail: Pick<PeopleByEmail, 'get'>,
  stored: string[] = [],
): string[] {
  const cells = ownerCells(raw);
  const keys: string[] = [];
  for (const ownerType of OWNER_TYPES) {
    const cell = cells.get(ownerType);
    if (!cell || (cell.emails.length === 0 && !cell.clear)) {
      keys.push(...stored.filter((key) => key.startsWith(`${ownerType}:`)));
      continue;
    }
    const emails = cell.emails;
    for (const email of emails) {
      const userId = userByEmail.get(email);
      if (userId && !keys.includes(`${ownerType}:${userId}`)) keys.push(`${ownerType}:${userId}`);
    }
  }
  return keys;
}

/** The tenant's users: the id an address names (`accountOfAddress`), the address of an id. */
export type PeopleByEmail = { get(email: string): string | undefined; emailOf: ReadonlyMap<string, string> };

export async function usersByEmail(manager: any, tenantId: string): Promise<PeopleByEmail> {
  const users: Array<{ id: string; email: string }> = await manager.query(`SELECT id, email FROM users WHERE tenant_id = $1`, [tenantId]);
  const accounts = new AccountsByAddress(users);
  return {
    get: (email) => accounts.find(email)?.id,
    emailOf: new Map(users.map((user) => [user.id, user.email])),
  };
}

/**
 * The checks the API applies, run on every row in the dry run and the load alike: unknown owner
 * emails, catalog values matching no code or name, names (too long, taken, ambiguous), dates out of
 * order and a suite unchecked while it has children.
 */
async function validateApplicationRows(rows: CsvImportRow[], context: CsvImportContext, settings: ItOpsSettings): Promise<void> {
  const fail = (row: CsvImportRow, code: string, message: string, params?: Record<string, string | number>, column?: string) =>
    row.errors.push({ row: row.rowNumber, ...(column ? { column } : {}), message, code, ...(params ? { params } : {}) });
  const userByEmail = await usersByEmail(context.manager, context.tenantId);
  const cellText = (row: CsvImportRow, column: string) => {
    const cell = importCell(row.raw, column);
    return cell.kind === 'value' ? cell.text : '';
  };
  const keys = [...new Set(rows.flatMap((row) => foldedNameKeys(cellText(row, 'name'))).filter(Boolean))];
  const holders: Array<{ id: string; name: string; sequential_id: string | null }> = keys.length === 0 ? [] : await context.manager.query(
    `SELECT id::text AS id, name, sequential_id
       FROM applications WHERE tenant_id = $1 AND ${foldedNameSql('name')} = ANY($2)
      ORDER BY created_at ASC, id ASC`,
    [context.tenantId, keys],
  );
  const holdersByKey = new Map<string, typeof holders>();
  for (const holder of holders) holdersByKey.set(foldKey(holder.name), [...(holdersByKey.get(foldKey(holder.name)) ?? []), holder]);
  const unchecked = rows.filter((row) => row.existingEntity?.etl_enabled && row.parsed.etl_enabled === false);
  const inUse = await middlewareUseErrors(context.manager, context.tenantId, unchecked.map((row) => row.existingEntity.id), !!context.access?.isAdmin);
  for (const row of unchecked) {
    const refusal = inUse.get(row.existingEntity.id);
    if (refusal) fail(row, refusal.code, refusal.message, refusal.params, 'etl_enabled');
  }
  const unsuited = rows.filter((row) => row.existingEntity?.is_suite && row.parsed.is_suite === false).map((row) => row.existingEntity.id);
  const children: Array<{ suite_id: string; count: number }> = unsuited.length === 0 ? [] : await context.manager.query(
    `SELECT suite_id::text AS suite_id, count(*)::int AS count FROM application_suites WHERE tenant_id = $1 AND suite_id = ANY($2) GROUP BY suite_id`,
    [context.tenantId, unsuited],
  );
  const childCount = new Map(children.map((row) => [row.suite_id, row.count]));

  for (const row of rows) {
    const name = cellText(row, 'name');
    const existing = row.existingEntity;
    const named = holdersByKey.get(foldKey(name)) ?? [];
    if (name.length > APPLICATION_NAME_MAX) {
      fail(row, 'name_too_long', `name must be at most ${APPLICATION_NAME_MAX} characters`, { max: APPLICATION_NAME_MAX }, 'name');
    } else if (name && !existing && named.length) {
      fail(row, 'name_taken', `Another application is already named "${named[0].name}"`, { name: named[0].name, ref: named[0].sequential_id || named[0].name }, 'name');
    } else if (name && existing) {
      const matchedById = cellText(row, 'id') === String(existing.id);
      const others = named.filter((holder) => holder.id !== String(existing.id));
      if (!matchedById && named.length > 1 && !row.errors.some(isSharedTargetError)) {
        fail(row, 'name_ambiguous', `${named.length} applications are named "${name}"; add the id column to choose one`, { name, count: named.length }, 'name');
      } else if (matchedById && others.length && applicationNameKey(name) !== applicationNameKey(existing.name)) {
        fail(row, 'name_taken', `Another application is already named "${others[0].name}"`, { name: others[0].name, ref: others[0].sequential_id || others[0].name }, 'name');
      }
    }

    // Rule P7: a value the catalog does not know, or one it retired, is refused unless the
    // application the row updates already holds it.
    for (const [column, options, code, list] of [
      ['lifecycle', settings.lifecycleStates, 'lifecycle_invalid', 'lifecycleStates'],
      ['category', settings.applicationCategories, 'category_invalid', 'applicationCategories'],
      ['access_methods', settings.accessMethods, 'access_method_invalid', 'accessMethods'],
    ] as const) {
      // A blank cell keeps the value; `-` on these values that cannot be empty is refused by the import.
      const value = cellText(row, column);
      if (!value || value === '-') continue;
      const values = column === 'access_methods' ? value.split(',').map((item) => item.trim()).filter(Boolean) : [value];
      try {
        resolveOfferedCatalogCodes(values, options as CatalogOptionLike[], {
          held: existing?.[column],
          what: column === 'access_methods' ? 'access method' : column,
          list,
          unknownCode: code,
        });
      } catch (error: any) {
        // The refusal is coded (`catalogValueRefusal`); an ambiguous name is not, and lists the values allowed.
        const refusal = codedErrorOf(error);
        if (!refusal.code) {
          fail(row, code, error.message, { value, allowed: offeredCatalogList(options as CatalogOptionLike[], existing?.[column]) }, column);
          continue;
        }
        fail(row, refusal.code, error.message, refusal.params as Record<string, string>, column);
      }
    }

    for (const ownerType of OWNER_TYPES) {
      for (const email of ownerCells(row.raw).get(ownerType)?.emails ?? []) {
        if (!userByEmail.get(email)) fail(row, 'owner_email_unknown', `No user with the email ${email}`, { email });
      }
    }

    const date = (field: string) => (field in row.parsed ? row.parsed[field] : existing?.[field]);
    try {
      assertApplicationDates({ go_live_date: date('go_live_date'), end_of_support_date: date('end_of_support_date'), retired_date: date('retired_date') });
    } catch (error: any) {
      fail(row, 'dates_inconsistent', error.message, codedErrorOf(error).params);
    }

    const count = existing ? childCount.get(String(existing.id)) ?? 0 : 0;
    if (count > 0) fail(row, 'suite_has_children', `Detach the ${count} child applications first`, { count }, 'is_suite');
  }
}

/**
 * The file's columns a row that updates an application changes (lot I3 of 26.11.9, "Update APP-n"):
 * the values it writes as the commit stores them (catalog names resolved), compared with the stored
 * ones; when only its owners, data residency, companies, departments or deployments change, the columns that name them.
 */
export function changedApplicationColumns(row: CsvImportRow, settings: ItOpsSettings): string[] {
  const stored = row.existingEntity ?? {};
  const next: Record<string, any> = { ...row.parsed };
  delete next._owners;
  try {
    resolveApplicationCatalogs(next, settings);
  } catch {
    // A value the catalog refuses was refused by the validation already: compared as written.
  }
  const columns = new Set<string>();
  for (const field of applicationCsvConfig.fields) {
    const property = field.entityProperty;
    if (field.importable === false || property.startsWith('_') || !(property in next) || next[property] === undefined) continue;
    if (!sameStoredValue(stored[property], next[property])) columns.add(field.csvColumn);
  }
  if (columns.size === 0) {
    for (const column of Object.keys(row.raw)) {
      if ((OWNER_COLUMN.test(column) || AUDIENCE_COLUMNS.has(column)) && importCell(row.raw, column).kind !== 'blank') columns.add(column);
    }
  }
  return [...columns];
}

/**
 * The countries a row's `data_residency` cell gives, by the clearing rule: the ISO codes it names (the
 * whole list), none for `-`; undefined when the stored residency stays (a blank cell, a column the
 * file leaves out, or a cell that names no two-letter code, as before).
 */
export function csvResidencyCodes(raw: Record<string, string>): string[] | undefined {
  const cell = importCell(raw, 'data_residency');
  if (cell.kind === 'clear') return [];
  if (cell.kind === 'blank') return undefined;
  const codes = [...new Set(cell.text.split(',').map((code) => code.trim().toUpperCase()).filter((code) => code.length === 2))];
  return codes.length > 0 ? codes : undefined;
}

/** Same members, in any order. */
export function sameKeys(a: string[] | undefined, b: string[]): boolean {
  const left = [...new Set(a ?? [])].sort();
  const right = [...new Set(b)].sort();
  return left.length === right.length && left.every((key, i) => key === right[i]);
}

function groupKeys<T>(rows: T[], id: (row: T) => string, key: (row: T) => string): Map<string, string[]> {
  const byId = new Map<string, string[]>();
  for (const row of rows) byId.set(id(row), [...(byId.get(id(row)) ?? []), key(row)]);
  return byId;
}

/** A classification field the import reads (`-` in a cell empties it, as in every column). */
function classificationField(field: string): CsvFieldDefinition {
  return {
    csvColumn: field, entityProperty: field, type: CsvFieldType.STRING, required: false, defaultExport: true,
    label: field.endsWith('_minutes') ? `${field} (integer minutes)` : field, group: 'Classification',
  };
}

/** A field of the classification review: export only. */
function classificationReviewField(field: string): CsvFieldDefinition {
  return {
    csvColumn: field, entityProperty: field, type: CsvFieldType.STRING, importable: false, exportable: true, defaultExport: false, label: field, group: 'Classification',
  };
}

/**
 * CSV configuration for Applications entity (V2)
 *
 * Changes from V1:
 * - Owner emails use numbered columns (business_owner_email_1, _2, ..., it_owner_email_1, ...: four at least, as many as the longest list)
 * - Removed deprecated fields: hosting_model, sso_enabled, mfa_supported, environment (use AppInstance)
 *
 * Column order: id, reference (APP-n, export only), name, then ApplicationWorkspacePage.tsx tab by tab:
 * - Overview: description, lifecycle, properties (category to retirement), owners, users, support notes
 * - Operations: access methods, external facing, ETL, suite, vulnerabilities
 * - Compliance: the classification panel, top to bottom
 * - Then status, licensing, notes and timestamps. The Overview shows the notes under the description when the
 *   application has some; the others are not on the workspace
 */
/**
 * The title of each column in the file's language, as the export dialog names the application fields
 * (`csv.fields.applications` of the screen). The export and the template write it, and the import reads
 * the titles of every language as well as the technical column.
 */
const APPLICATION_CSV_HEADERS: Record<string, Record<CsvLanguage, string>> = {
  ...VULNERABILITY_CSV_HEADERS,
  reference: { en: 'Reference', fr: 'Référence', de: 'Referenz', es: 'Referencia' },
  name: { en: 'Name', fr: 'Nom', de: 'Name', es: 'Nombre' },
  description: { en: 'Description', fr: 'Description', de: 'Beschreibung', es: 'Descripción' },
  lifecycle: { en: 'Lifecycle', fr: 'Cycle de vie', de: 'Lebenszyklus', es: 'Ciclo de vida' },
  category: { en: 'Category', fr: 'Catégorie', de: 'Kategorie', es: 'Categoría' },
  supplier_name: { en: 'Supplier', fr: 'Fournisseur', de: 'Lieferant', es: 'Proveedor' },
  editor: { en: 'Publisher', fr: 'Éditeur', de: 'Herausgeber', es: 'Editor' },
  version: { en: 'Version', fr: 'Version', de: 'Version', es: 'Versión' },
  go_live_date: { en: 'Go-live date', fr: 'Date de mise en service', de: 'Datum der Inbetriebnahme', es: 'Fecha de puesta en servicio' },
  end_of_support_date: {
    en: 'End-of-support date',
    fr: 'Date de fin de support',
    de: 'Datum des Supportendes',
    es: 'Fecha de fin de soporte',
  },
  retired_date: { en: 'Retirement date', fr: 'Date de retrait', de: 'Datum der Außerbetriebnahme', es: 'Fecha de retirada' },
  business_owner_email_1: {
    en: 'Business owner 1 email',
    fr: 'E-mail du responsable métier 1',
    de: 'E-Mail Fachverantwortliche/r 1',
    es: 'Correo del responsable de negocio 1',
  },
  business_owner_email_2: {
    en: 'Business owner 2 email',
    fr: 'E-mail du responsable métier 2',
    de: 'E-Mail Fachverantwortliche/r 2',
    es: 'Correo del responsable de negocio 2',
  },
  business_owner_email_3: {
    en: 'Business owner 3 email',
    fr: 'E-mail du responsable métier 3',
    de: 'E-Mail Fachverantwortliche/r 3',
    es: 'Correo del responsable de negocio 3',
  },
  business_owner_email_4: {
    en: 'Business owner 4 email',
    fr: 'E-mail du responsable métier 4',
    de: 'E-Mail Fachverantwortliche/r 4',
    es: 'Correo del responsable de negocio 4',
  },
  it_owner_email_1: {
    en: 'IT owner 1 email',
    fr: 'E-mail du responsable IT 1',
    de: 'E-Mail IT-Verantwortliche/r 1',
    es: 'Correo del responsable de TI 1',
  },
  it_owner_email_2: {
    en: 'IT owner 2 email',
    fr: 'E-mail du responsable IT 2',
    de: 'E-Mail IT-Verantwortliche/r 2',
    es: 'Correo del responsable de TI 2',
  },
  it_owner_email_3: {
    en: 'IT owner 3 email',
    fr: 'E-mail du responsable IT 3',
    de: 'E-Mail IT-Verantwortliche/r 3',
    es: 'Correo del responsable de TI 3',
  },
  it_owner_email_4: {
    en: 'IT owner 4 email',
    fr: 'E-mail du responsable IT 4',
    de: 'E-Mail IT-Verantwortliche/r 4',
    es: 'Correo del responsable de TI 4',
  },
  users_mode: { en: 'Users mode', fr: 'Mode de calcul des utilisateurs', de: 'Berechnung der Benutzer', es: 'Modo de cálculo de usuarios' },
  users_year: { en: 'Users year', fr: 'Année des utilisateurs', de: 'Jahr der Benutzer', es: 'Año de los usuarios' },
  users_override: {
    en: 'Users count (manual)',
    fr: 'Nombre d’utilisateurs (saisi)',
    de: 'Anzahl Benutzer (manuell)',
    es: 'Número de usuarios (manual)',
  },
  support_notes: { en: 'Support notes', fr: 'Notes de support', de: 'Support-Notizen', es: 'Notas de soporte' },
  access_methods: { en: 'Access methods', fr: 'Modes d’accès', de: 'Zugriffsarten', es: 'Modos de acceso' },
  external_facing: { en: 'External facing', fr: 'Exposition externe', de: 'Extern zugänglich', es: 'Acceso externo' },
  etl_enabled: {
    en: 'Data integration / ETL',
    fr: 'Intégration de données / ETL',
    de: 'Datenintegration / ETL',
    es: 'Integración de datos / ETL',
  },
  is_suite: {
    en: 'Can include other applications',
    fr: 'Peut inclure d’autres applications',
    de: 'Kann weitere Anwendungen enthalten',
    es: 'Puede incluir otras aplicaciones',
  },
  criticality: { en: 'Business criticality', fr: 'Criticité business', de: 'Geschäftskritikalität', es: 'Criticidad de negocio' },
  data_class: {
    en: 'Data confidentiality',
    fr: 'Confidentialité des données',
    de: 'Datenvertraulichkeit',
    es: 'Confidencialidad de los datos',
  },
  contains_pii: {
    en: 'Contains personal data',
    fr: 'Contient des données personnelles',
    de: 'Enthält personenbezogene Daten',
    es: 'Contiene datos personales',
  },
  companies: { en: 'Companies', fr: 'Sociétés', de: 'Unternehmen', es: 'Empresas' },
  departments: { en: 'Departments', fr: 'Départements', de: 'Abteilungen', es: 'Departamentos' },
  deployments: { en: 'Deployments', fr: 'Déploiements', de: 'Bereitstellungen', es: 'Despliegues' },
  data_residency: {
    en: 'Data residency (country codes)',
    fr: 'Résidence des données (codes pays)',
    de: 'Datenresidenz (Ländercodes)',
    es: 'Residencia de datos (códigos de país)',
  },
  last_dr_test: {
    en: 'Last recovery test',
    fr: 'Dernier test de reprise',
    de: 'Letzter Wiederanlauftest',
    es: 'Última prueba de recuperación',
  },
  status: { en: 'Status', fr: 'Statut', de: 'Status', es: 'Estado' },
  licensing: { en: 'Licensing', fr: 'Licences', de: 'Lizenzierung', es: 'Licencias' },
  notes: { en: 'Notes', fr: 'Notes', de: 'Notizen', es: 'Notas' },
  created_at: { en: 'Created on', fr: 'Date de création', de: 'Erstellt am', es: 'Fecha de creación' },
  updated_at: { en: 'Updated on', fr: 'Date de mise à jour', de: 'Aktualisiert am', es: 'Fecha de actualización' },
  cyber_criticality: { en: 'Cyber criticality', fr: 'Criticité cyber', de: 'Cyberkritikalität', es: 'Criticidad cibernética' },
  recovery_wave: { en: 'Recovery wave', fr: 'Vague de reprise', de: 'Wiederanlaufwelle', es: 'Ola de recuperación' },
  rto_minutes: {
    en: 'Recovery time objective (minutes)',
    fr: 'Objectif de délai de reprise (minutes)',
    de: 'Wiederanlaufzeitziel (Minuten)',
    es: 'Objetivo de tiempo de recuperación (minutos)',
  },
  rpo_minutes: {
    en: 'Recovery point objective (minutes)',
    fr: 'Objectif de perte de données (minutes)',
    de: 'Datenverlustziel (Minuten)',
    es: 'Objetivo de punto de recuperación (minutos)',
  },
  classification_justification: {
    en: 'Classification justification',
    fr: 'Justification de la classification',
    de: 'Begründung der Einstufung',
    es: 'Justificación de la clasificación',
  },
  classification_revision: {
    en: 'Classification revision',
    fr: 'Révision de la classification',
    de: 'Revision der Einstufung',
    es: 'Revisión de la clasificación',
  },
  classification_review_state: {
    en: 'Classification review',
    fr: 'Revue des classifications',
    de: 'Überprüfung der Einstufung',
    es: 'Revisión de clasificaciones',
  },
  classification_reviewed_at: {
    en: 'Classification reviewed on',
    fr: 'Date de revue de la classification',
    de: 'Prüfdatum der Einstufung',
    es: 'Fecha de revisión de la clasificación',
  },
};

export const applicationCsvConfig: CsvEntityConfig = {
  entityName: 'application',
  // The sheet of an xlsx export: the list's title on screen.
  sheetNames: { en: 'Applications', fr: 'Applications', de: 'Anwendungen', es: 'Aplicaciones' },
  tableName: 'applications',
  displayName: 'Applications',
  headerLabels: APPLICATION_CSV_HEADERS,
  // An application may have more than four owners of a type: the export writes them all.
  numberedLists: OWNER_TYPES.map((ownerType) => ({ base: `${ownerType}_owner_email`, values: (entity: any) => ownerEmails(entity, ownerType) })),
  upsertKey: ['name'],
  // How the check names a record a row updates (Q1 of 26.11.9).
  recordLabel: (entity) => ({ ref: entity.sequential_id || null, name: String(entity.name ?? '') }),
  fields: [
    // === IDENTITY ===
    {
      csvColumn: 'id',
      entityProperty: 'id',
      type: CsvFieldType.STRING,
      isIdentityColumn: true,
      exportable: true,
      importable: true,
      required: false,
      defaultExport: true,
      label: 'ID',
      group: 'Identity',
    },
    {
      // The business reference the list shows (APP-n): export only, ignored on import.
      csvColumn: 'reference',
      entityProperty: 'sequential_id',
      type: CsvFieldType.STRING,
      exportable: true,
      importable: false,
      defaultExport: true,
      label: 'Reference',
      group: 'Identity',
    },
    {
      csvColumn: 'name',
      entityProperty: 'name',
      type: CsvFieldType.STRING,
      required: true,
      defaultExport: true,
      label: 'Name',
      group: 'Overview',
    },

    // === OVERVIEW TAB (header, description, properties, support) ===
    {
      csvColumn: 'description',
      entityProperty: 'description',
      type: CsvFieldType.STRING,
      required: false,
      defaultExport: false,
      label: 'Description',
      group: 'Overview',
      // The text of the overview document (`application-description.ts`): same rules as on the page.
      importTransformFn: richTextCell('description'),
    },
    {
      csvColumn: 'lifecycle',
      entityProperty: 'lifecycle',
      type: CsvFieldType.STRING,
      required: false,
      defaultExport: true,
      label: 'Lifecycle',
      group: 'Overview',
    },
    {
      csvColumn: 'category',
      entityProperty: 'category',
      type: CsvFieldType.STRING,
      required: false,
      defaultExport: true,
      label: 'Category',
      group: 'Overview',
    },
    {
      csvColumn: 'supplier_name',
      entityProperty: 'supplier_id',
      type: CsvFieldType.FK_BY_NAME,
      fkEntity: 'suppliers',
      fkLookupColumn: 'name',
      fkRequired: false,
      required: false,
      defaultExport: true,
      label: 'Supplier',
      group: 'Overview',
    },
    {
      csvColumn: 'editor',
      entityProperty: 'editor',
      type: CsvFieldType.STRING,
      required: false,
      defaultExport: true,
      label: 'Publisher',
      group: 'Overview',
    },
    {
      csvColumn: 'version',
      entityProperty: 'version',
      type: CsvFieldType.STRING,
      required: false,
      defaultExport: true,
      label: 'Version',
      group: 'Version',
    },
    {
      csvColumn: 'go_live_date',
      entityProperty: 'go_live_date',
      type: CsvFieldType.DATE,
      required: false,
      defaultExport: true,
      label: 'Go Live Date',
      group: 'Version',
    },
    {
      csvColumn: 'end_of_support_date',
      entityProperty: 'end_of_support_date',
      type: CsvFieldType.DATE,
      required: false,
      defaultExport: true,
      label: 'End of Support Date',
      group: 'Version',
    },
    {
      csvColumn: 'retired_date',
      entityProperty: 'retired_date',
      type: CsvFieldType.DATE,
      required: false,
      defaultExport: false,
      label: 'Retired Date',
      group: 'Version',
    },
    // These fields use COMPUTED for export (reading from _owners) but are importable
    // Import is handled by handleOwnerImport in the service; a longer list gets further columns
    // (`numberedLists` below).
    ...OWNER_TYPES.flatMap((ownerType) => [1, 2, 3, 4].map((n): CsvFieldDefinition => ({
      csvColumn: `${ownerType}_owner_email_${n}`,
      entityProperty: '_owners',
      type: CsvFieldType.COMPUTED,
      exportable: true,
      importable: true,
      required: false,
      defaultExport: true,
      label: `${ownerType === 'it' ? 'IT' : 'Business'} Owner ${n} Email`,
      group: 'Owners',
      exportFn: (entity: any) => ownerEmails(entity, ownerType)[n - 1] ?? '',
    }))),
    // The companies and departments, written by `ApplicationsCsvService` through the writer of the
    // audience (`application-audience-csv.ts`); the export loads `_audience`.
    {
      csvColumn: 'companies',
      entityProperty: '_companies_csv',
      type: CsvFieldType.COMPUTED,
      exportable: true,
      importable: true,
      defaultExport: true,
      label: 'Companies',
      group: 'Users',
      exportFn: (entity: any) => companiesCell(entity._audience),
    },
    {
      csvColumn: 'departments',
      entityProperty: '_departments_csv',
      type: CsvFieldType.COMPUTED,
      exportable: true,
      importable: true,
      defaultExport: true,
      label: 'Departments',
      group: 'Users',
      exportFn: (entity: any) => departmentsCell(entity._audience),
    },
    // The deployments, written by `ApplicationsCsvService` through `AppInstancesService`
    // (`application-deployments-csv.ts`); the export loads `_deployments`.
    {
      csvColumn: 'deployments',
      entityProperty: '_deployments_csv',
      type: CsvFieldType.COMPUTED,
      exportable: true,
      importable: true,
      defaultExport: true,
      label: 'Deployments',
      group: 'Technical',
      exportFn: (entity: any) => entity._deployments ?? '',
    },
    {
      csvColumn: 'users_mode',
      entityProperty: 'users_mode',
      type: CsvFieldType.ENUM,
      enumValues: ['manual', 'it_users', 'headcount'],
      exportable: true,
      importable: false,
      defaultExport: false,
      label: 'Users Mode',
      group: 'Users',
    },
    {
      csvColumn: 'users_year',
      entityProperty: 'users_year',
      type: CsvFieldType.NUMBER,
      exportable: true,
      importable: false,
      defaultExport: false,
      label: 'Users Year',
      group: 'Users',
    },
    {
      csvColumn: 'users_override',
      entityProperty: 'users_override',
      type: CsvFieldType.NUMBER,
      exportable: true,
      importable: false,
      defaultExport: false,
      label: 'Users Override',
      group: 'Users',
    },
    {
      csvColumn: 'support_notes',
      entityProperty: 'support_notes',
      type: CsvFieldType.STRING,
      required: false,
      defaultExport: false,
      label: 'Support Notes',
      group: 'Technical',
    },

    // === OPERATIONS TAB ===
    {
      csvColumn: 'access_methods',
      entityProperty: 'access_methods',
      type: CsvFieldType.ARRAY,
      arrayStrategy: ArrayStrategy.COMMA_SEPARATED,
      required: false,
      defaultExport: false,
      label: 'Access Methods',
      group: 'Technical',
    },
    {
      csvColumn: 'external_facing',
      entityProperty: 'external_facing',
      type: CsvFieldType.BOOLEAN,
      required: false,
      defaultExport: true,
      label: 'External Facing',
      group: 'Technical',
    },
    {
      csvColumn: 'etl_enabled',
      entityProperty: 'etl_enabled',
      type: CsvFieldType.BOOLEAN,
      required: false,
      defaultExport: false,
      label: 'Data Integration / ETL',
      group: 'Technical',
    },
    {
      csvColumn: 'is_suite',
      entityProperty: 'is_suite',
      type: CsvFieldType.BOOLEAN,
      required: false,
      defaultExport: false,
      label: 'Can Have Child Apps',
      group: 'Overview',
    },
    ...vulnerabilityCsvFields('Vulnerabilities'),

    // === COMPLIANCE TAB ===
    {
      csvColumn: 'criticality',
      entityProperty: 'criticality',
      type: CsvFieldType.STRING,
      required: false,
      defaultExport: true,
      label: 'Business criticality (code or name)',
      group: 'Overview',
    },
    classificationField('cyber_criticality'),
    {
      csvColumn: 'data_class',
      entityProperty: 'data_class',
      type: CsvFieldType.STRING,
      required: false,
      defaultExport: true,
      label: 'Data confidentiality',
      group: 'Compliance',
    },
    {
      csvColumn: 'contains_pii',
      entityProperty: 'contains_pii',
      type: CsvFieldType.BOOLEAN,
      required: false,
      defaultExport: true,
      label: 'Contains PII',
      group: 'Compliance',
    },
    {
      csvColumn: 'data_residency',
      entityProperty: '_data_residency_csv',
      type: CsvFieldType.COMPUTED,
      exportable: true,
      importable: true,
      defaultExport: true,
      label: 'Data Residency (ISO codes)',
      group: 'Compliance',
      exportFn: (entity: any, context: CsvExportContext) => {
        const residency = entity._dataResidency;
        if (Array.isArray(residency)) {
          return residency.map((r: any) => r.country_iso).join(', ');
        }
        return '';
      },
    },
    classificationField('recovery_wave'),
    classificationField('rto_minutes'),
    classificationField('rpo_minutes'),
    {
      csvColumn: 'last_dr_test',
      entityProperty: 'last_dr_test',
      type: CsvFieldType.DATE,
      required: false,
      defaultExport: false,
      label: 'Last DR Test',
      group: 'Compliance',
    },
    classificationField('classification_justification'),
    classificationReviewField('classification_revision'),
    classificationReviewField('classification_review_state'),
    classificationReviewField('classification_reviewed_at'),

    // === NOT ON THE WORKSPACE ===
    {
      csvColumn: 'status',
      entityProperty: 'status',
      type: CsvFieldType.COMPUTED,
      exportable: true,
      importable: false,
      defaultExport: true,
      label: 'Status',
      group: 'Overview',
      exportFn: (entity: any, context: CsvExportContext) => {
        const status = String(entity.status ?? '');
        return APPLICATION_STATUS_LABELS[context.language]?.[status] ?? status;
      },
    },
    {
      csvColumn: 'licensing',
      entityProperty: 'licensing',
      type: CsvFieldType.STRING,
      required: false,
      defaultExport: false,
      label: 'Licensing',
      group: 'Other',
    },
    {
      csvColumn: 'notes',
      entityProperty: 'notes',
      type: CsvFieldType.STRING,
      required: false,
      defaultExport: false,
      label: 'Notes',
      group: 'Other',
    },
    {
      csvColumn: 'created_at',
      entityProperty: 'created_at',
      type: CsvFieldType.DATE,
      exportable: true,
      importable: false,
      defaultExport: true,
      label: 'Created At',
      group: 'Timestamps',
    },
    {
      csvColumn: 'updated_at',
      entityProperty: 'updated_at',
      type: CsvFieldType.DATE,
      exportable: true,
      importable: false,
      defaultExport: true,
      label: 'Updated At',
      group: 'Timestamps',
    },
  ],

  // Export presets
  exportPresets: [
    {
      name: 'enrichment',
      label: 'Data Enrichment',
      // Every column the import reads, in the order of `fields`; the two the import ignores
      // (created_at, updated_at) are the only ones left out.
      fields: [
        'id', 'name', 'description', 'category', 'supplier_name', 'editor',
        'criticality', 'cyber_criticality', 'recovery_wave', 'rto_minutes', 'rpo_minutes', 'classification_justification', 'lifecycle', 'is_suite',
        'version', 'go_live_date', 'end_of_support_date', 'retired_date',
        'licensing', 'notes',
        'access_methods', 'external_facing', 'etl_enabled', 'support_notes',
        'data_class', 'last_dr_test', 'contains_pii', 'data_residency',
        'business_owner_email_1', 'business_owner_email_2', 'business_owner_email_3', 'business_owner_email_4',
        'it_owner_email_1', 'it_owner_email_2', 'it_owner_email_3', 'it_owner_email_4',
        'companies', 'departments', 'deployments',
      ],
    },
    {
      name: 'reading',
      label: 'Companies and deployments (read only)',
      fields: ['reference', 'name', 'companies', 'departments', 'deployments'],
    },
  ],

  /**
   * Hook to resolve settings-backed and enum fields before commit.
   * Accepts both codes and labels for: category, lifecycle, data_class, criticality
   */
  afterValidate: async (rows, context) => {
    const settings = await requireImportCatalogs(context);
    const catalog = catalogFromMetadata(catalogToMetadata(settings));
    await validateApplicationRows(rows, context, settings);
    for (const row of rows) {
      // Persist these through their handlers, never as application columns.
      delete row.parsed._data_residency_csv;
      delete row.parsed._companies_csv;
      delete row.parsed._departments_csv;
      delete row.parsed._deployments_csv;
      // The yes/no and the day as their typed columns read them, in the language of the file.
      const typed = { contains_pii: row.parsed.contains_pii, last_dr_test: row.parsed.last_dr_test };
      // The classification goes through its patch (revision, catalog codes): blank and absent cells keep
      // their values, rows in error included; `-` (`__CLEAR__` alike) clears a value that may be empty,
      // and reads as a blank cell on a new application.
      for (const field of CLASSIFICATION_INPUT_FIELDS) delete row.parsed[field];
      const input: Record<string, any> = {};
      for (const field of CLASSIFICATION_INPUT_FIELDS) {
        const cell = importCell(row.raw, field);
        if (cell.kind === 'blank' || (cell.kind === 'clear' && row.isInsert)) continue;
        // A yes or no that cannot be empty (T-I6c).
        if (cell.kind === 'clear' && field === 'contains_pii') refuseClear(row, field);
        else if (cell.kind === 'clear') input[field] = null;
        else if (field.endsWith('_minutes')) input[field] = Number(cell.text);
        else if (field === 'contains_pii' || field === 'last_dr_test') input[field] = typed[field];
        else input[field] = cell.text;
      }
      if (row.errors.length) continue;
      try { Object.assign(row.parsed, classificationPatch(input, row.existingEntity ?? null, catalog)); }
      catch (error: any) { row.errors.push({ row: row.rowNumber, message: error.message, ...codedErrorOf(error) }); }
      // The catalog values by their codes, as the load stores them: the check compares the access
      // methods a file names (the export writes them by name) with the stored codes, for `cleared`.
      // A value the resolution leaves as it is stays the same object (the empty list `-` gave).
      if (!row.errors.length) {
        const resolved = { ...row.parsed };
        try { resolveApplicationCatalogs(resolved, settings); } catch { /* refused by the validation above */ }
        for (const key of ['category', 'lifecycle', 'access_methods']) {
          if (JSON.stringify(resolved[key]) !== JSON.stringify(row.parsed[key])) row.parsed[key] = resolved[key];
        }
      }
    }
  },

  /**
   * The row as the commit stores it (catalog names resolved, classification patched), plus the
   * owners and the data residency ApplicationsCsvService writes after the import.
   */
  sameAsStored: async (rows, context) => {
    const settings = await requireImportCatalogs(context);
    const ids = rows.map((row) => row.existingEntity.id);
    // One after the other: the request's single connection runs its queries in turn anyway.
    const owners = ids.length === 0 ? [] : await context.manager.query(
      `SELECT application_id, user_id, owner_type FROM application_owners WHERE tenant_id = $1 AND application_id = ANY($2)`,
      [context.tenantId, ids],
    );
    const residency = ids.length === 0 ? [] : await context.manager.query(
      `SELECT application_id, country_iso FROM application_data_residency WHERE tenant_id = $1 AND application_id = ANY($2)`,
      [context.tenantId, ids],
    );
    const userByEmail: PeopleByEmail = ids.length === 0 ? { get: () => undefined, emailOf: new Map() } : await usersByEmail(context.manager, context.tenantId);
    const { emailOf } = userByEmail;
    const ownersById = groupKeys(owners, (o: any) => o.application_id, (o: any) => `${o.owner_type}:${o.user_id}`);
    const residencyById = groupKeys(residency, (r: any) => r.application_id, (r: any) => String(r.country_iso).trim().toUpperCase());

    const sameRow = async (row: (typeof rows)[number]): Promise<boolean> => {
      const stored = row.existingEntity;
      // The owners and the countries the row removes, announced by the check (`cleared`): this hook
      // runs at the check as at the load, on the rows that update an application.
      const storedOwners = ownersById.get(stored.id) ?? [];
      const owners = csvOwnerKeys(row.raw, userByEmail, storedOwners);
      const storedCountries = residencyById.get(stored.id) ?? [];
      const countries = csvResidencyCodes(row.raw);
      noteCleared(row, removedEntries(storedOwners, owners) + (countries ? removedEntries(storedCountries, countries) : 0));
      let same = true;
      for (const type of OWNER_TYPES) {
        const ofType = (keys: string[]) => keys.filter((key) => key.startsWith(`${type}:`));
        if (sameKeys(ofType(storedOwners), ofType(owners))) continue;
        const emails = (keys: string[]) => ofType(keys).map((key) => emailOf.get(key.slice(type.length + 1)) ?? '').filter(Boolean).join(', ');
        noteChange(row, `${type}_owner_email_1`, emails(storedOwners), emails(owners));
        same = false;
      }
      if (countries && !sameKeys(storedCountries, countries)) {
        noteChange(row, 'data_residency', storedCountries.join(', '));
        same = false;
      }

      const next = { ...row.parsed };
      delete next._owners;
      // The description is its document's text (`settleDescriptions`), compared as a write normalizes it.
      if (next.description !== undefined) {
        if (!(await sameApplicationDescription(stored.description, next.description))) {
          noteChange(row, 'description', stored.description ?? null);
          same = false;
        }
        delete next.description;
      }
      try {
        resolveApplicationCatalogs(next, settings);
      } catch {
        return false;
      }
      row.compared = next;
      return sameStoredValues(stored, next) && same;
    };
    // One row after the other: a description is compared in the Markdown workers, which keep two calls
    // of a person waiting at most (`markdown-worker.ts`); rows compared at once were refused past three.
    const same: boolean[] = [];
    for (const row of rows) same.push(await sameRow(row));
    return same;
  },

  beforeCommit: async (entities: any[], context: CsvImportContext) => {
    // Effective catalogs (defaults included), the same ones the export writes names from.
    const settings = await requireImportCatalogs(context);
    for (const entity of entities) resolveApplicationCatalogs(entity, settings);
  },
};

const wholeGroup: Record<CsvLanguage, string> = {
  en: 'Whole group', fr: 'Tout le groupe', de: 'Gesamter Konzern', es: 'Todo el grupo',
};

// A distinct title for the required name and no id: a reading copy cannot be imported by mistake,
// even when a real company has the same name as the translated whole-group label.
export const applicationReadingConfig: CsvEntityConfig = {
  ...applicationCsvConfig,
  entityName: 'application_reading',
  headerLabels: {
    ...APPLICATION_CSV_HEADERS,
    name: {
      en: 'Application (read only)', fr: 'Application (lecture seule)',
      de: 'Anwendung (schreibgeschützt)', es: 'Aplicación (solo lectura)',
    },
  },
  fields: applicationCsvConfig.fields.map((field): CsvFieldDefinition => {
    if (field.csvColumn === 'companies') return {
      ...field,
      exportFn: ({ _audience }: { _audience?: ApplicationAudienceNames }, { language }) =>
        _audience?.all_companies ? wholeGroup[language] : _audience?.companies.join('; ') ?? '',
    };
    if (field.csvColumn === 'departments') return {
      ...field,
      exportFn: ({ _audience }: { _audience?: ApplicationAudienceNames }) =>
        _audience?.departments.map(({ name, company }) => `${name} · ${company}`).join('; ') ?? '',
    };
    return field;
  }),
};
