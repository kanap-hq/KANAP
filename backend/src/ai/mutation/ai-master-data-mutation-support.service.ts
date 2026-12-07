import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { AccountsService } from '../../accounts/accounts.service';
import { ChartOfAccountsService } from '../../accounts/chart-of-accounts.service';
import { AnalyticsCategoriesService, valueAppliesToConflict } from '../../analytics/analytics-categories.service';
import {
  analyticsAxisLabel,
  analyticsAxisPhrase,
  analyticsAxisSubject,
  isAxisActive,
  isReservedAnalyticsAxisName,
  loadAnalyticsAxes,
} from '../../analytics/analytics-axes.util';
import {
  AnalyticsLinkedValuesService,
  LinkedFieldRow,
  linkedTargetProblem,
  linkedValuesOf,
  listLinkedFields,
  parseLinkedRunBuild,
} from '../../analytics/analytics-linked-values.service';
import { AxisAppliesTo } from '../../analytics/analytics-axis.entity';
import { AuditSourceOptions } from '../../audit/audit.service';
import { assertBusinessProcessParent } from '../../business-processes/business-process-tree';
import { BusinessProcessesService } from '../../business-processes/business-processes.service';
import { CompanyMetricsService } from '../../companies/company-metrics.service';
import { CompaniesService } from '../../companies/companies.service';
import { ContactsService } from '../../contacts/contacts.service';
import { DepartmentMetricsService } from '../../departments/department-metrics.service';
import { DepartmentsService } from '../../departments/departments.service';
import { LocationsService } from '../../locations/locations.service';
import { SuppliersService } from '../../suppliers/suppliers.service';
import { AiMutationPreview } from '../ai-mutation-preview.entity';
import { AiExecutionContextWithManager, AiMutationPreviewChangeDto } from '../ai.types';
import { previewFieldOrder } from './ai-preview-field-order';
import {
  AiMutationPreviewPresentation,
  AiPreparedMutationPreview,
} from './ai-mutation-operation.types';
import { buildAiMutationAudit } from './ai-mutation-audit.util';
import { ACCOUNT_NUMBER_RULE, parseAccountNumber } from '../../accounts/account-number';
import { EXPECTED_UNIT_LABELS, parseExpectedUnitsCell } from '../../accounts/account-expected-units';
import { ACCOUNT_EXPECTED_UNITS } from '../../accounts/account.entity';
import { nameWithoutLeadingReference } from './name-without-leading-reference';
import { familyReference, familyReferenceNumber } from '../ai-entity-reference.util';
import { AiTaskMutationSupportService } from './ai-task-mutation-support.service';
import { AiWriteLanguage, previewSummaryText, quoted, writeActionText } from '../ai-write-texts';
import { assertMemberMoveAllowed } from '../../common/record-membership-moves';

export const AI_MASTER_DATA_ENTITY_TYPES = [
  'companies',
  'departments',
  'suppliers',
  'contacts',
  'accounts',
  'chart_of_accounts',
  'analytics_categories',
  'business_processes',
  'locations',
] as const;

export type AiMasterDataEntityType = typeof AI_MASTER_DATA_ENTITY_TYPES[number];

export type AiCreateMasterDataRecordInput = {
  entity_type: AiMasterDataEntityType;
  fields: Record<string, unknown>;
};

export type AiUpdateMasterDataRecordInput = AiCreateMasterDataRecordInput & {
  ref: string;
};

type RelationTarget = AiMasterDataEntityType | 'users';
type FieldKind =
  | 'text'
  | 'upper2'
  | 'upper3'
  | 'boolean'
  | 'integer'
  | 'non_negative_integer'
  | 'non_negative_decimal'
  | 'status'
  | 'date'
  | 'enum'
  | 'relation'
  | 'analytics_axis'
  | 'units';
type AnalyticsAxisRow = {
  id: string;
  code: string;
  name: string | null;
  is_default: boolean;
  applies_to: AxisAppliesTo | null;
  status: string;
  disabled_at: Date | string | null;
};
type EnumCase = 'lower' | 'upper';
type FieldStorage = 'record' | 'company_metrics' | 'company_metric_year' | 'department_metrics' | 'department_metric_year';

type FieldConfig = {
  label: string;
  kind: FieldKind;
  storage?: FieldStorage;
  aliases?: readonly string[];
  nullable?: boolean;
  requiredOnCreate?: boolean;
  enumValues?: readonly string[];
  enumCase?: EnumCase;
  relationTarget?: RelationTarget;
};

type EntityConfig = {
  labelSingular: string;
  labelPlural: string;
  businessResource: string;
  fields: Record<string, FieldConfig>;
};

type ResolvedReference = {
  id: string;
  ref: string | null;
  label: string;
  row: Record<string, unknown>;
};

type NormalizedFields = {
  fields: Record<string, unknown>;
  displayValues: Record<string, string | null>;
  fieldLabels: Record<string, string>;
};

const ENTITY_CONFIG: Record<AiMasterDataEntityType, EntityConfig> = {
  companies: {
    labelSingular: 'company',
    labelPlural: 'companies',
    businessResource: 'companies',
    fields: {
      name: { label: 'Name', kind: 'text', requiredOnCreate: true },
      country_iso: { label: 'Country', kind: 'upper2', requiredOnCreate: true, aliases: ['country'] },
      city: { label: 'City', kind: 'text', requiredOnCreate: true },
      postal_code: { label: 'Postal Code', kind: 'text', nullable: true },
      address1: { label: 'Address 1', kind: 'text', nullable: true },
      address2: { label: 'Address 2', kind: 'text', nullable: true },
      reg_number: { label: 'Registration Number', kind: 'text', nullable: true },
      vat_number: { label: 'VAT Number', kind: 'text', nullable: true },
      state: { label: 'State', kind: 'text', nullable: true },
      base_currency: { label: 'Base Currency', kind: 'upper3', nullable: true, aliases: ['currency'] },
      notes: { label: 'Notes', kind: 'text', nullable: true },
      metrics_year: {
        label: 'Metrics Year',
        kind: 'integer',
        storage: 'company_metric_year',
        aliases: ['year', 'fiscal_year'],
      },
      headcount: {
        label: 'Headcount',
        kind: 'non_negative_integer',
        storage: 'company_metrics',
        aliases: ['headcount_year'],
      },
      it_users: {
        label: 'IT Users',
        kind: 'non_negative_integer',
        storage: 'company_metrics',
        nullable: true,
        aliases: ['it_users_year'],
      },
      turnover: {
        label: 'Turnover',
        kind: 'non_negative_decimal',
        storage: 'company_metrics',
        nullable: true,
        aliases: ['turnover_year'],
      },
      coa_id: {
        label: 'Chart of Accounts',
        kind: 'relation',
        nullable: true,
        relationTarget: 'chart_of_accounts',
        aliases: ['coa', 'chart_of_accounts', 'chart_of_accounts_id'],
      },
      status: { label: 'Status', kind: 'status' },
      disabled_at: { label: 'Disabled At', kind: 'date', nullable: true },
    },
  },
  departments: {
    labelSingular: 'department',
    labelPlural: 'departments',
    businessResource: 'departments',
    fields: {
      company_id: {
        label: 'Company',
        kind: 'relation',
        requiredOnCreate: true,
        relationTarget: 'companies',
        aliases: ['company'],
      },
      name: { label: 'Name', kind: 'text', requiredOnCreate: true },
      description: { label: 'Description', kind: 'text', nullable: true },
      metrics_year: {
        label: 'Metrics Year',
        kind: 'integer',
        storage: 'department_metric_year',
        aliases: ['year', 'fiscal_year'],
      },
      headcount: {
        label: 'Headcount',
        kind: 'non_negative_integer',
        storage: 'department_metrics',
        aliases: ['headcount_year'],
      },
      status: { label: 'Status', kind: 'status' },
      disabled_at: { label: 'Disabled At', kind: 'date', nullable: true },
    },
  },
  suppliers: {
    labelSingular: 'supplier',
    labelPlural: 'suppliers',
    businessResource: 'suppliers',
    fields: {
      name: { label: 'Name', kind: 'text', requiredOnCreate: true },
      erp_supplier_id: { label: 'ERP Supplier ID', kind: 'text', nullable: true, aliases: ['erp_id'] },
      notes: { label: 'Notes', kind: 'text', nullable: true },
      status: { label: 'Status', kind: 'status' },
      disabled_at: { label: 'Disabled At', kind: 'date', nullable: true },
    },
  },
  contacts: {
    labelSingular: 'contact',
    labelPlural: 'contacts',
    businessResource: 'contacts',
    fields: {
      first_name: { label: 'First Name', kind: 'text', nullable: true },
      last_name: { label: 'Last Name', kind: 'text', nullable: true },
      job_title: { label: 'Job Title', kind: 'text', nullable: true },
      email: { label: 'Email', kind: 'text', requiredOnCreate: true },
      phone: { label: 'Phone', kind: 'text', nullable: true },
      mobile: { label: 'Mobile', kind: 'text', nullable: true },
      country: { label: 'Country', kind: 'upper2', nullable: true },
      notes: { label: 'Notes', kind: 'text', nullable: true },
      active: { label: 'Active', kind: 'boolean' },
      supplier_id: {
        label: 'Supplier',
        kind: 'relation',
        nullable: true,
        relationTarget: 'suppliers',
        aliases: ['supplier'],
      },
      supplier_role: {
        label: 'Supplier Role',
        kind: 'enum',
        nullable: true,
        enumValues: ['commercial', 'technical', 'support', 'other'],
        enumCase: 'lower',
      },
    },
  },
  accounts: {
    labelSingular: 'account',
    labelPlural: 'accounts',
    businessResource: 'accounts',
    fields: {
      coa_id: {
        label: 'Chart of Accounts',
        kind: 'relation',
        requiredOnCreate: true,
        relationTarget: 'chart_of_accounts',
        aliases: ['coa', 'chart_of_accounts', 'chart_of_accounts_id'],
      },
      account_number: { label: 'Account Number', kind: 'text', requiredOnCreate: true, aliases: ['number'] },
      account_name: { label: 'Account Name', kind: 'text', requiredOnCreate: true, aliases: ['name'] },
      native_name: { label: 'Native Name', kind: 'text', nullable: true },
      description: { label: 'Description', kind: 'text', nullable: true },
      consolidation_account_number: { label: 'Consolidation Account Number', kind: 'integer', nullable: true },
      consolidation_account_name: { label: 'Consolidation Account Name', kind: 'text', nullable: true },
      consolidation_account_description: { label: 'Consolidation Account Description', kind: 'text', nullable: true },
      nature: {
        label: 'Used for',
        kind: 'enum',
        nullable: true,
        enumValues: ['opex', 'capex'],
        enumCase: 'lower',
      },
      // Yes sets it; no or empty clears it (stored null, never false: `expectedSetting`).
      quantity_price_expected: { label: 'Quantity and price entry', kind: 'boolean', nullable: true },
      // The units of `accounts.expected_units`: codes or their words in any language; empty clears them.
      expected_units: { label: 'Expected units', kind: 'units', nullable: true },
      status: { label: 'Status', kind: 'status' },
      disabled_at: { label: 'Disabled At', kind: 'date', nullable: true },
    },
  },
  chart_of_accounts: {
    labelSingular: 'chart of accounts',
    labelPlural: 'charts of accounts',
    businessResource: 'accounts',
    fields: {
      code: { label: 'Code', kind: 'text', requiredOnCreate: true },
      name: { label: 'Name', kind: 'text', requiredOnCreate: true },
      country_iso: { label: 'Country', kind: 'upper2', nullable: true, aliases: ['country'] },
      scope: { label: 'Scope', kind: 'enum', enumValues: ['GLOBAL', 'COUNTRY'], enumCase: 'upper' },
      is_default: { label: 'Default for Country', kind: 'boolean' },
    },
  },
  analytics_categories: {
    labelSingular: 'analytics category',
    labelPlural: 'analytics categories',
    businessResource: 'analytics',
    fields: {
      name: { label: 'Name', kind: 'text', requiredOnCreate: true },
      description: { label: 'Description', kind: 'text', nullable: true },
      applies_to: {
        label: 'Used for',
        kind: 'enum',
        nullable: true,
        enumValues: ['opex', 'capex'],
        enumCase: 'lower',
      },
      status: { label: 'Status', kind: 'status' },
      disabled_at: { label: 'Disabled At', kind: 'date', nullable: true },
      // Create only: the value's dimension (code or name); the default dimension when omitted.
      dimension: { label: 'Dimension', kind: 'analytics_axis', nullable: true },
    },
  },
  business_processes: {
    labelSingular: 'business process',
    labelPlural: 'business processes',
    businessResource: 'business_processes',
    fields: {
      name: { label: 'Name', kind: 'text', requiredOnCreate: true },
      description: { label: 'Description', kind: 'text', nullable: true },
      notes: { label: 'Notes', kind: 'text', nullable: true },
      owner_user_id: {
        label: 'Owner',
        kind: 'relation',
        nullable: true,
        relationTarget: 'users',
        aliases: ['owner'],
      },
      it_owner_user_id: {
        label: 'IT Owner',
        kind: 'relation',
        nullable: true,
        relationTarget: 'users',
        aliases: ['it_owner', 'it_owner_user'],
      },
      // ISO 9001: management (pilotage), core (réalisation), support.
      process_type: {
        label: 'Type',
        kind: 'enum',
        nullable: true,
        enumValues: ['management', 'core', 'support'],
        enumCase: 'lower',
        aliases: ['type'],
      },
      // The parent process (name); the service refuses a cycle, as on screen.
      parent_id: {
        label: 'Parent process',
        kind: 'relation',
        nullable: true,
        relationTarget: 'business_processes',
        aliases: ['parent', 'parent_process'],
      },
      status: { label: 'Status', kind: 'status' },
      disabled_at: { label: 'Disabled At', kind: 'date', nullable: true },
    },
  },
  locations: {
    labelSingular: 'location',
    labelPlural: 'locations',
    businessResource: 'locations',
    fields: {
      name: { label: 'Name', kind: 'text', requiredOnCreate: true },
      hosting_type: { label: 'Hosting Type', kind: 'text', requiredOnCreate: true },
      operating_company_id: {
        label: 'Operating Company',
        kind: 'relation',
        nullable: true,
        relationTarget: 'companies',
        aliases: ['operating_company', 'company'],
      },
      country_iso: { label: 'Country', kind: 'upper2', nullable: true, aliases: ['country'] },
      city: { label: 'City', kind: 'text', nullable: true },
      provider: { label: 'Provider', kind: 'text', nullable: true },
      region: { label: 'Region', kind: 'text', nullable: true },
      additional_info: { label: 'Additional Info', kind: 'text', nullable: true },
    },
  },
};

/**
 * The accounts fields of Kad's create and update tools, as the model reads them. A unit named for an
 * account ("set account 622200 on pieces", in any language) is `expected_units`; the yes-or-no
 * setting is never a unit. The card ticks the setting with the units when it is off.
 */
export const AI_ACCOUNT_FIELDS_DECLARATION = 'accounts: coa_id, account_number, account_name, native_name, description, '
  + 'consolidation_account_number, consolidation_account_name, consolidation_account_description, nature, '
  + 'quantity_price_expected (the yes-or-no setting of quantity and price entry, never a unit), '
  + `expected_units (the units the calculation lines are expected in, one or more of ${ACCOUNT_EXPECTED_UNITS.map((unit) => `${unit} (${(['fr', 'de', 'es'] as const).map((language) => EXPECTED_UNIT_LABELS[language][unit]).join(', ')})`).join(', ')}, `
  + 'by code or by word; naming a unit for an account ("on pieces") is expected_units, and the card ticks quantity_price_expected in the same change when it is off; '
  + 'empty clears them; both are expectations: a budget line that does not follow them is flagged to check, never refused, '
  + 'so say that the account expects them, never that lines must follow them), status, disabled_at';

export const AI_MASTER_DATA_BUSINESS_RESOURCES = Array.from(
  new Set(AI_MASTER_DATA_ENTITY_TYPES.map((entityType) => ENTITY_CONFIG[entityType].businessResource)),
);

export function getAiMasterDataBusinessResource(entityType: unknown): string {
  const normalized = String(entityType || '').trim() as AiMasterDataEntityType;
  if (!AI_MASTER_DATA_ENTITY_TYPES.includes(normalized)) {
    throw new BadRequestException('Unsupported master data entity type.');
  }
  return ENTITY_CONFIG[normalized].businessResource;
}

function coerceRecord(value: unknown, fieldName: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BadRequestException(`${fieldName} must be an object.`);
  }
  return { ...(value as Record<string, unknown>) };
}

function normalizeFieldKey(value: string): string {
  return String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function textOrNull(value: unknown): string | null {
  if (value == null) return null;
  const normalized = String(value).trim();
  return normalized || null;
}

function formatPlainValue(value: unknown, field?: FieldConfig): string | null {
  if (value == null || value === '') return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  // A list of codes (an account's expected units), as the card names each one: "people, days".
  if (Array.isArray(value)) return value.length > 0 ? value.join(', ') : null;
  if (field?.kind === 'status') {
    return String(value) === 'disabled' ? 'Disabled' : 'Enabled';
  }
  return String(value);
}

function toJsonScalar(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (value === undefined) return null;
  return value;
}

function normalizeComparable(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (value == null) return null;
  if (Array.isArray(value)) return value.length > 0 ? value.join(', ') : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || null;
  }
  return value;
}

function sameValue(left: unknown, right: unknown): boolean {
  return normalizeComparable(left) === normalizeComparable(right);
}

function requireEntityType(value: unknown): AiMasterDataEntityType {
  const normalized = String(value || '').trim() as AiMasterDataEntityType;
  if (!AI_MASTER_DATA_ENTITY_TYPES.includes(normalized)) {
    throw new BadRequestException('Unsupported master data entity type.');
  }
  return normalized;
}

const COMPANY_METRIC_FIELDS = new Set(['headcount', 'it_users', 'turnover']);
const DEPARTMENT_METRIC_FIELDS = new Set(['headcount']);

/** An analytics value's linked-value key, as the values file names its columns: `run_build`, `analytics:<code>`. */
function isLinkedValueKey(rawName: string): boolean {
  return normalizeFieldKey(rawName) === 'run_build' || /^\s*analytics\s*:/i.test(rawName);
}

/** An analytics value's fields without its linked values, and those. */
function splitLinkedValues(fields: Record<string, unknown>): { record: Record<string, unknown>; links: Record<string, unknown> } {
  const record: Record<string, unknown> = {};
  const links: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) (isLinkedValueKey(key) ? links : record)[key] = value;
  return { record, links };
}

/** A title led by the record's business reference when it has one (`SUP-3 - Acme`), as the numbered families show it. */
function withReference(reference: string | null, title: string): string {
  if (!reference) return title;
  const rest = nameWithoutLeadingReference(reference, title);
  return rest ? `${reference} - ${rest}` : reference;
}

@Injectable()
export class AiMasterDataMutationSupportService {
  constructor(
    private readonly accounts: AccountsService,
    private readonly analyticsCategories: AnalyticsCategoriesService,
    private readonly businessProcesses: BusinessProcessesService,
    private readonly chartOfAccounts: ChartOfAccountsService,
    private readonly companies: CompaniesService,
    private readonly companyMetrics: CompanyMetricsService,
    private readonly contacts: ContactsService,
    private readonly departments: DepartmentsService,
    private readonly departmentMetrics: DepartmentMetricsService,
    private readonly locations: LocationsService,
    private readonly suppliers: SuppliersService,
    private readonly taskSupport: AiTaskMutationSupportService,
    private readonly linkedValues: AnalyticsLinkedValuesService,
  ) {}

  getBusinessResource(entityType: unknown): string {
    return getAiMasterDataBusinessResource(entityType);
  }

  private getConfig(entityType: AiMasterDataEntityType): EntityConfig {
    return ENTITY_CONFIG[entityType];
  }

  private getFieldConfig(entityType: AiMasterDataEntityType, rawField: string): { name: string; config: FieldConfig } | null {
    const normalized = normalizeFieldKey(rawField);
    const fields = this.getConfig(entityType).fields;
    if (fields[normalized]) {
      return { name: normalized, config: fields[normalized] };
    }
    for (const [name, config] of Object.entries(fields)) {
      if ((config.aliases || []).some((alias) => normalizeFieldKey(alias) === normalized)) {
        return { name, config };
      }
    }
    return null;
  }

  private splitStoredMutationFields(
    entityType: AiMasterDataEntityType,
    fields: Record<string, unknown>,
  ): {
    recordFields: Record<string, unknown>;
    metricFields: Record<string, unknown>;
    metricYear: number | null;
  } {
    const recordFields: Record<string, unknown> = {};
    const metricFields: Record<string, unknown> = {};
    let metricYear: number | null = null;

    for (const [fieldName, value] of Object.entries(fields)) {
      const field = this.getConfig(entityType).fields[fieldName];
      if (entityType === 'companies' && field?.storage === 'company_metric_year') {
        metricYear = Number(value);
        continue;
      }
      if (entityType === 'companies' && field?.storage === 'company_metrics') {
        metricFields[fieldName] = value;
        continue;
      }
      if (entityType === 'departments' && field?.storage === 'department_metric_year') {
        metricYear = Number(value);
        continue;
      }
      if (entityType === 'departments' && field?.storage === 'department_metrics') {
        metricFields[fieldName] = value;
        continue;
      }
      recordFields[fieldName] = value;
    }

    return { recordFields, metricFields, metricYear };
  }

  private hasMetricFields(entityType: AiMasterDataEntityType, fields: Record<string, unknown>): boolean {
    if (entityType === 'companies') {
      return Object.keys(fields).some((fieldName) => COMPANY_METRIC_FIELDS.has(fieldName));
    }
    if (entityType === 'departments') {
      return Object.keys(fields).some((fieldName) => DEPARTMENT_METRIC_FIELDS.has(fieldName));
    }
    return false;
  }

  private validateMetricFieldSet(
    entityType: AiMasterDataEntityType,
    fields: Record<string, unknown>,
    mode: 'create' | 'update',
  ): void {
    if (entityType !== 'companies' && entityType !== 'departments') return;
    const { metricFields, metricYear } = this.splitStoredMutationFields(entityType, fields);
    const metricFieldNames = Object.keys(metricFields);
    const label = this.getConfig(entityType).labelSingular;
    if (metricFieldNames.length === 0 && metricYear != null) {
      throw new BadRequestException(`Metrics Year requires at least one ${label} metric field.`);
    }
    if (metricFieldNames.length === 0) {
      return;
    }
    if (metricYear == null) {
      throw new BadRequestException(`Metrics Year is required when writing ${label} metrics.`);
    }
    if (mode === 'create' && !Object.prototype.hasOwnProperty.call(metricFields, 'headcount')) {
      throw new BadRequestException(`Headcount is required when creating ${label} metrics.`);
    }
  }

  private async loadCompanyMetricSnapshot(
    context: AiExecutionContextWithManager,
    companyId: string,
    year: number,
  ): Promise<Record<string, unknown> | null> {
    const metric = await this.companyMetrics.getForCompany(companyId, year, { manager: context.manager });
    if (!metric) return null;
    return {
      headcount: Number((metric as any).headcount ?? 0),
      it_users: (metric as any).it_users == null ? null : Number((metric as any).it_users),
      turnover: (metric as any).turnover == null ? null : Number((metric as any).turnover),
    };
  }

  private async loadDepartmentMetricSnapshot(
    context: AiExecutionContextWithManager,
    departmentId: string,
    year: number,
  ): Promise<Record<string, unknown> | null> {
    const metric = await this.departmentMetrics.getForDepartment(departmentId, year, { manager: context.manager });
    if (!metric) return null;
    return {
      headcount: Number((metric as any).headcount ?? 0),
    };
  }

  private async loadMetricSnapshot(
    context: AiExecutionContextWithManager,
    entityType: AiMasterDataEntityType,
    id: string,
    year: number,
  ): Promise<Record<string, unknown> | null> {
    if (entityType === 'companies') {
      return this.loadCompanyMetricSnapshot(context, id, year);
    }
    if (entityType === 'departments') {
      return this.loadDepartmentMetricSnapshot(context, id, year);
    }
    return null;
  }

  private normalizeNullableInput(value: unknown, field: FieldConfig): { empty: boolean; value: unknown } {
    if (value == null) {
      return { empty: true, value: null };
    }
    if (typeof value === 'string' && value.trim() === '') {
      return { empty: true, value: null };
    }
    return { empty: false, value };
  }

  private async normalizeFieldValue(
    context: AiExecutionContextWithManager,
    entityType: AiMasterDataEntityType,
    fieldName: string,
    field: FieldConfig,
    rawValue: unknown,
  ): Promise<{ value: unknown; displayValue: string | null }> {
    const nullable = this.normalizeNullableInput(rawValue, field);
    if (nullable.empty) {
      if (field.nullable) {
        return { value: null, displayValue: null };
      }
      throw new BadRequestException(`${field.label} cannot be empty.`);
    }

    // Account numbers: whole numbers of at most 15 digits, as the API and the CSV import accept.
    if (entityType === 'accounts' && (fieldName === 'account_number' || fieldName === 'consolidation_account_number')) {
      const parsed = parseAccountNumber(typeof rawValue === 'number' ? rawValue : String(rawValue));
      if (parsed == null) {
        throw new BadRequestException(`${field.label} ${ACCOUNT_NUMBER_RULE}.`);
      }
      return { value: fieldName === 'account_number' ? String(parsed) : parsed, displayValue: String(parsed) };
    }

    if (field.kind === 'relation') {
      const relation = await this.resolveRelation(context, field.relationTarget!, rawValue, field.label);
      if (!relation && !field.nullable) {
        throw new BadRequestException(`${field.label} cannot be empty.`);
      }
      return { value: relation?.id ?? null, displayValue: relation?.label ?? null };
    }

    if (field.kind === 'boolean') {
      const normalized = this.normalizeBoolean(rawValue, field);
      // An account's setting is set or not set: "no" clears it, as the screen and the import do.
      if (entityType === 'accounts' && fieldName === 'quantity_price_expected' && !normalized.value) {
        return { value: null, displayValue: null };
      }
      return normalized;
    }

    if (field.kind === 'units') {
      // A list, or one text of units separated by commas, each its code or its word on the budget tab.
      const parsed = parseExpectedUnitsCell(Array.isArray(rawValue) ? rawValue.map(String).join(', ') : String(rawValue));
      if ('unknown' in parsed) {
        throw new BadRequestException(`${field.label}: "${parsed.unknown}" is no unit. Use people, days or pieces.`);
      }
      return { value: parsed.units, displayValue: formatPlainValue(parsed.units, field) };
    }

    if (field.kind === 'integer') {
      const parsed = Number(rawValue);
      if (!Number.isInteger(parsed)) {
        throw new BadRequestException(`${field.label} must be an integer.`);
      }
      if (fieldName === 'metrics_year' && (parsed < 1900 || parsed > 3000)) {
        throw new BadRequestException(`${field.label} must be between 1900 and 3000.`);
      }
      return { value: parsed, displayValue: String(parsed) };
    }

    if (field.kind === 'non_negative_integer') {
      const parsed = Number(rawValue);
      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new BadRequestException(`${field.label} must be a non-negative integer.`);
      }
      return { value: parsed, displayValue: String(parsed) };
    }

    if (field.kind === 'non_negative_decimal') {
      const parsed = Number(rawValue);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new BadRequestException(`${field.label} must be a non-negative number.`);
      }
      const decimals = (String(rawValue).split('.')[1] || '').length;
      if (decimals > 3) {
        throw new BadRequestException(`${field.label} allows at most 3 decimals.`);
      }
      return { value: parsed, displayValue: String(parsed) };
    }

    if (field.kind === 'status') {
      const normalized = String(rawValue).trim().toLowerCase();
      if (normalized !== 'enabled' && normalized !== 'disabled') {
        throw new BadRequestException(`${field.label} must be enabled or disabled.`);
      }
      return { value: normalized, displayValue: formatPlainValue(normalized, field) };
    }

    if (field.kind === 'date') {
      const text = String(rawValue).trim();
      const parsed = new Date(text);
      if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestException(`${field.label} must be a valid date or datetime.`);
      }
      return { value: text, displayValue: text };
    }

    if (field.kind === 'enum') {
      const normalized = field.enumCase === 'upper'
        ? String(rawValue).trim().toUpperCase()
        : String(rawValue).trim().toLowerCase();
      if (!(field.enumValues || []).includes(normalized)) {
        throw new BadRequestException(`${field.label} must be one of ${(field.enumValues || []).join(', ')}.`);
      }
      return { value: normalized, displayValue: normalized };
    }

    let text = String(rawValue).trim();
    if (field.kind === 'upper2' || field.kind === 'upper3') {
      text = text.toUpperCase();
      const length = field.kind === 'upper2' ? 2 : 3;
      if (text.length !== length) {
        throw new BadRequestException(`${field.label} must be ${length} letters.`);
      }
    }
    return { value: text, displayValue: text };
  }

  /**
   * An analytics value's dimension as the model names it: its code or name (case-insensitive;
   * a code wins over another dimension's name), its business-record key (`analytics:<code>`,
   * or `analytics_category` for the default dimension), or the default dimension's label
   * ("Analytics dimension" and its translations). Null when that is the default dimension
   * and the tenant has none yet (the value service creates it).
   */
  private async resolveAnalyticsAxis(
    context: AiExecutionContextWithManager,
    rawRef: string,
  ): Promise<AnalyticsAxisRow | null> {
    const ref = rawRef.replace(/^analytics:/i, '').trim();
    const columns = `id::text AS id, code, name, is_default, applies_to, status::text AS status, disabled_at`;
    if (['analytics_category', 'analytics_category_id'].includes(ref.toLowerCase()) || isReservedAnalyticsAxisName(ref)) {
      const [row] = await context.manager.query(
        `SELECT ${columns} FROM analytics_axes WHERE tenant_id = $1 AND is_default`,
        [context.tenantId],
      );
      return row ?? null;
    }
    const rows: AnalyticsAxisRow[] = await context.manager.query(
      `SELECT ${columns} FROM analytics_axes
        WHERE tenant_id = $1 AND (lower(code) = lower($2::text) OR lower(name) = lower($2::text))
        ORDER BY sort_order, code
        LIMIT 6`,
      [context.tenantId, ref],
    );
    const byCode = rows.filter((row) => row.code.toLowerCase() === ref.toLowerCase());
    const matches = byCode.length > 0 ? byCode : rows;
    if (matches.length === 0) throw new NotFoundException(`No analytics dimension has the code or name "${rawRef}".`);
    if (matches.length > 1) {
      throw new BadRequestException(`Several analytics dimensions are named "${rawRef}": use the code (${matches.map((row) => row.code).join(', ')}).`);
    }
    return matches[0];
  }

  /**
   * An analytics value's linked values as the model names them: `run_build` (`run` or `build`), or
   * `analytics:<code>` (the code or name of the dimension filled) with a value of that dimension by
   * name or id; an empty value removes the linked value. Each must be a field the value's dimension
   * fills, and the value an active one of the dimension filled: the rules of the linked values
   * service (`parseLinkedRunBuild`, `linkedTargetProblem`), which writes them at approval.
   * Answers each under its key (`run_build`, `analytics:<stored code>`), with the target value's
   * id, its name for the card, and the field's label.
   */
  private async normalizeLinkedValues(
    context: AiExecutionContextWithManager,
    source: { id: string; name: string | null } | null,
    linked: ReadonlyArray<[string, unknown]>,
  ): Promise<Array<{ key: string; value: string | null; displayValue: string | null; label: string }>> {
    const fields = source ? (await listLinkedFields(context)).filter((field) => field.axis_id === source.id) : [];
    const subject = analyticsAxisSubject({ name: source?.name ?? null });
    const out: Array<{ key: string; value: string | null; displayValue: string | null; label: string }> = [];
    for (const [rawKey, rawValue] of linked) {
      const runBuild = normalizeFieldKey(rawKey) === 'run_build';
      const target = runBuild ? null : await this.resolveAnalyticsAxis(context, rawKey);
      if (!runBuild && !target) throw new NotFoundException(`No analytics dimension has the code or name "${rawKey}".`);
      const key = runBuild ? 'run_build' : `analytics:${target!.code}`;
      const label = runBuild ? 'Run or build' : analyticsAxisLabel(target!);
      const field = fields.find((entry) => (runBuild ? entry.field === 'run_build' : entry.target_axis_id === target!.id));
      if (!field) {
        throw new BadRequestException(`${subject} does not fill ${runBuild ? 'Run or build' : analyticsAxisPhrase(target!)}: `
          + 'a dimension declares the fields it fills on its page.');
      }
      const text = textOrNull(rawValue);
      if (!text) {
        out.push({ key, value: null, displayValue: null, label });
        continue;
      }
      if (runBuild) {
        const value = parseLinkedRunBuild(text);
        if (!value) throw new BadRequestException("Run or build must be 'run' or 'build'.");
        out.push({ key, value, displayValue: value, label });
        continue;
      }
      const [value] = await context.manager.query(
        `SELECT id::text AS id, axis_id::text AS axis_id, name, status::text AS status, disabled_at
           FROM analytics_categories
          WHERE tenant_id = $1 AND axis_id = $2 AND (lower(name) = lower($3::text) OR id::text = lower($3::text))
          LIMIT 1`,
        [context.tenantId, target!.id, text],
      );
      const problem = linkedTargetProblem(field, value);
      if (problem === 'other_dimension') throw new NotFoundException(`No value of ${analyticsAxisPhrase(target!)} is named "${text}".`);
      if (problem === 'inactive') throw new BadRequestException(`${value.name} is disabled. Choose an active value.`);
      out.push({ key, value: value.id, displayValue: value.name, label });
    }
    return out;
  }

  /** An analytics value's linked values under the keys of `normalizeLinkedValues`: null for a field it leaves empty. */
  private async linkedValueSnapshot(context: AiExecutionContextWithManager, valueId: string): Promise<Record<string, string | null>> {
    const rows = (await linkedValuesOf(context, [valueId])).get(valueId) ?? [];
    if (rows.length === 0) return {};
    const codes = new Map((await loadAnalyticsAxes(context.manager, context.tenantId)).map((axis) => [axis.id, axis.code]));
    const snapshot: Record<string, string | null> = {};
    for (const row of rows) {
      if (row.field === 'run_build') snapshot.run_build = row.run_build;
      else if (row.target_axis_id && codes.has(row.target_axis_id)) snapshot[`analytics:${codes.get(row.target_axis_id)}`] = row.target_category_id;
    }
    return snapshot;
  }

  /**
   * Writes an analytics value's linked values through the linked values service, its rules and its
   * history: `setValueLink`, or `clearValueLink` for an empty one.
   */
  private async writeLinkedValues(
    context: AiExecutionContextWithManager,
    value: { id: string; axis_id: string },
    links: Record<string, unknown>,
    audit: AuditSourceOptions,
  ): Promise<void> {
    if (Object.keys(links).length === 0) return;
    const ctx = { manager: context.manager, tenantId: context.tenantId, userId: context.userId || null, audit };
    const codes = new Map((await loadAnalyticsAxes(context.manager, context.tenantId)).map((axis) => [axis.id, axis.code]));
    const fields: LinkedFieldRow[] = (await listLinkedFields(ctx)).filter((field) => field.axis_id === value.axis_id);
    for (const [key, linkedValue] of Object.entries(links)) {
      const field = fields.find((entry) => (key === 'run_build'
        ? entry.field === 'run_build'
        : entry.target_axis_id && `analytics:${codes.get(entry.target_axis_id)}` === key));
      if (!field) throw new ConflictException(`The value's dimension no longer fills ${key}.`);
      if (linkedValue == null) await this.linkedValues.clearValueLink(value.id, field.id, ctx);
      else {
        await this.linkedValues.setValueLink(value.id, field.id,
          field.field === 'run_build' ? { run_build: linkedValue } : { target_category_id: linkedValue }, ctx);
      }
    }
  }

  private normalizeBoolean(value: unknown, field: FieldConfig): { value: boolean; displayValue: string } {
    if (typeof value === 'boolean') {
      return { value, displayValue: value ? 'Yes' : 'No' };
    }
    const normalized = String(value).trim().toLowerCase();
    if (['true', 'yes', 'y', '1'].includes(normalized)) {
      return { value: true, displayValue: 'Yes' };
    }
    if (['false', 'no', 'n', '0'].includes(normalized)) {
      return { value: false, displayValue: 'No' };
    }
    throw new BadRequestException(`${field.label} must be true or false.`);
  }

  private async normalizeFields(
    context: AiExecutionContextWithManager,
    entityType: AiMasterDataEntityType,
    rawFields: Record<string, unknown>,
    mode: 'create' | 'update',
    existing?: Record<string, unknown> | null,
  ): Promise<NormalizedFields> {
    const config = this.getConfig(entityType);
    const fields: Record<string, unknown> = {};
    const displayValues: Record<string, string | null> = {};
    const fieldLabels: Record<string, string> = {};
    // An analytics value's dimension: checked at preview as the value service will at apply.
    let dimension: AnalyticsAxisRow | null = null;
    let dimensionNamed = false;
    let unchangedDimension = false;
    // An analytics value's linked values (`run_build`, `analytics:<code>`), read once its dimension is known.
    const linked: Array<[string, unknown]> = [];

    for (const [rawName, rawValue] of Object.entries(rawFields)) {
      if (rawValue === undefined) continue;
      if (entityType === 'analytics_categories' && isLinkedValueKey(rawName)) {
        linked.push([rawName, rawValue]);
        continue;
      }
      const resolved = this.getFieldConfig(entityType, rawName);
      if (!resolved) {
        throw new BadRequestException(
          `${rawName} is not writable for ${config.labelPlural}. Writable fields: ${Object.keys(config.fields).join(', ')}.`,
        );
      }
      if (Object.prototype.hasOwnProperty.call(fields, resolved.name)) {
        throw new BadRequestException(`Field ${resolved.name} was provided more than once.`);
      }
      if (resolved.config.kind === 'analytics_axis') {
        const ref = textOrNull(rawValue);
        const axis = await this.resolveAnalyticsAxis(context, ref ?? 'analytics_category');
        if (mode === 'update') {
          // Naming the value's own dimension is a no-op; a value never moves to another one.
          if (axis && axis.id === String(existing?.axis_id ?? '')) {
            unchangedDimension = true;
            continue;
          }
          throw new BadRequestException('A value cannot move to another dimension. Leave out dimension.');
        }
        if (axis && !isAxisActive(axis)) {
          throw new BadRequestException(`${analyticsAxisSubject(axis)} is disabled. Enable it to add values.`);
        }
        dimension = axis;
        dimensionNamed = true;
        fields[resolved.name] = ref ? axis?.id ?? null : null;
        displayValues[resolved.name] = axis ? analyticsAxisLabel(axis) : null;
        fieldLabels[resolved.name] = resolved.config.label;
        continue;
      }
      const normalized = await this.normalizeFieldValue(context, entityType, resolved.name, resolved.config, rawValue);
      fields[resolved.name] = normalized.value;
      displayValues[resolved.name] = normalized.displayValue;
      fieldLabels[resolved.name] = resolved.config.label;
    }

    if (linked.length > 0) {
      // The value's dimension: its own on an update, the one named or the default one on a create.
      const source = mode === 'update'
        ? { id: String(existing?.axis_id ?? ''), name: textOrNull(existing?.axis_name) }
        : (dimensionNamed ? dimension : await this.resolveAnalyticsAxis(context, 'analytics_category'));
      for (const entry of await this.normalizeLinkedValues(context, source, linked)) {
        if (Object.prototype.hasOwnProperty.call(fields, entry.key)) {
          throw new BadRequestException(`Field ${entry.key} was provided more than once.`);
        }
        fields[entry.key] = entry.value;
        displayValues[entry.key] = entry.displayValue;
        fieldLabels[entry.key] = entry.label;
      }
    }

    if (Object.keys(fields).length === 0) {
      if (unchangedDimension) throw new BadRequestException(`${config.labelSingular} already has the requested values.`);
      throw new BadRequestException('At least one writable field is required.');
    }
    if (dimension) {
      const conflict = valueAppliesToConflict(dimension, (fields.applies_to as AxisAppliesTo | null | undefined) ?? null);
      if (conflict) throw new BadRequestException(conflict);
    }

    if (mode === 'create') {
      for (const [name, field] of Object.entries(config.fields)) {
        if (!field.requiredOnCreate) continue;
        const value = fields[name];
        if (value == null || value === '') {
          throw new BadRequestException(`${field.label} is required for ${config.labelSingular} creation.`);
        }
      }
      if (entityType === 'chart_of_accounts') {
        const scope = String(fields.scope || 'COUNTRY').toUpperCase();
        if (scope !== 'GLOBAL' && !fields.country_iso) {
          throw new BadRequestException('Country is required for country-scoped charts of accounts.');
        }
      }
    }

    if (entityType === 'accounts') this.followExpectedSetting(fields, displayValues, fieldLabels, config, existing);

    if (entityType === 'contacts' && fields.supplier_role && !fields.supplier_id && mode === 'create') {
      throw new BadRequestException('Supplier Role requires Supplier.');
    }
    this.validateMetricFieldSet(entityType, fields, mode);

    return { fields, displayValues, fieldLabels };
  }

  /**
   * An account's units follow its quantity and price setting, as on the screen: units named for an
   * account without the setting tick it in the same card; units sent with the setting cleared are
   * refused before the card; clearing the setting of an account that has units clears them too, and
   * the card says so.
   */
  private followExpectedSetting(
    fields: Record<string, unknown>,
    displayValues: Record<string, string | null>,
    fieldLabels: Record<string, string>,
    config: EntityConfig,
    existing?: Record<string, unknown> | null,
  ) {
    const settingSent = Object.prototype.hasOwnProperty.call(fields, 'quantity_price_expected');
    const setting = settingSent ? fields.quantity_price_expected : existing?.quantity_price_expected ?? null;
    if (setting === true) return;
    const unitsNamed = Array.isArray(fields.expected_units) && fields.expected_units.length > 0;
    if (unitsNamed && !settingSent) {
      fields.quantity_price_expected = true;
      displayValues.quantity_price_expected = 'Yes';
      fieldLabels.quantity_price_expected = config.fields.quantity_price_expected.label;
      return;
    }
    if (unitsNamed) {
      throw new BadRequestException('Expected units need the quantity and price entry: set quantity_price_expected to yes in the same change, or leave out expected_units.');
    }
    const stored = existing?.expected_units;
    if (fields.expected_units === undefined && Array.isArray(stored) && stored.length > 0) {
      fields.expected_units = null;
      displayValues.expected_units = null;
      fieldLabels.expected_units = config.fields.expected_units.label;
    }
  }

  private async resolveRelation(
    context: AiExecutionContextWithManager,
    target: RelationTarget,
    value: unknown,
    fieldLabel: string,
  ): Promise<ResolvedReference | null> {
    const normalized = textOrNull(value);
    if (!normalized) return null;
    if (target === 'users') {
      const user = isUuid(normalized)
        ? await this.resolveUserById(context, normalized)
        : await this.taskSupport.resolveUserReference(context, normalized);
      return { id: user.id, ref: user.email, label: user.label, row: user as any };
    }
    try {
      return await this.resolveRecordReference(context, target, normalized);
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new NotFoundException(`${fieldLabel} not found.`);
      }
      throw error;
    }
  }

  private async resolveUserById(context: AiExecutionContextWithManager, id: string) {
    const rows = await context.manager.query(
      `
      SELECT u.id,
             u.email,
             COALESCE(NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''), u.email) AS label
      FROM users u
      WHERE u.tenant_id = $1
        AND u.id = $2
        AND u.status = 'enabled'
      LIMIT 1
      `,
      [context.tenantId, id],
    );
    if (!rows[0]) {
      throw new NotFoundException('User not found.');
    }
    return {
      id: String(rows[0].id),
      email: textOrNull(rows[0].email),
      label: String(rows[0].label || rows[0].email || rows[0].id),
    };
  }

  /** The record a reference or an exact name names, with the row its card and drift check read. */
  async resolveRecordReference(
    context: AiExecutionContextWithManager,
    entityType: AiMasterDataEntityType,
    ref: string,
  ): Promise<ResolvedReference> {
    const normalized = textOrNull(ref);
    if (!normalized) {
      throw new BadRequestException('Record reference is required.');
    }
    if (isUuid(normalized)) {
      const row = await this.getRecordSnapshot(context, entityType, normalized);
      return this.referenceFromRow(entityType, row);
    }

    const rows = await this.queryReferenceCandidates(context.manager, context.tenantId, entityType, normalized);
    if (rows.length === 0) {
      throw new NotFoundException(`No ${this.getConfig(entityType).labelSingular} found matching "${normalized}".`);
    }
    if (rows.length > 1) {
      const labels = rows.map((row) => this.recordTitle(entityType, row)).join(', ');
      throw new BadRequestException(
        `Multiple ${this.getConfig(entityType).labelPlural} matched "${normalized}": ${labels}. Use a more specific reference.`,
      );
    }
    return this.referenceFromRow(entityType, rows[0]);
  }

  private async queryReferenceCandidates(
    manager: EntityManager,
    tenantId: string,
    entityType: AiMasterDataEntityType,
    ref: string,
  ): Promise<Record<string, unknown>[]> {
    // The family's own reference (SUP-3, COMP-1, CTCT-2, DEPT-4) names its record by number.
    const number = familyReferenceNumber(entityType, ref);
    switch (entityType) {
      case 'companies':
        return manager.query(
          `SELECT * FROM companies WHERE tenant_id = $1 AND (LOWER(name) = LOWER($2::text) OR item_number = $3) ORDER BY name LIMIT 6`,
          [tenantId, ref, number],
        );
      case 'departments':
        return manager.query(
          `
          SELECT d.*, c.name AS company_name
          FROM departments d
          LEFT JOIN companies c ON c.id = d.company_id AND c.tenant_id = d.tenant_id
          WHERE d.tenant_id = $1 AND (LOWER(d.name) = LOWER($2::text) OR d.item_number = $3)
          ORDER BY d.name
          LIMIT 6
          `,
          [tenantId, ref, number],
        );
      case 'suppliers':
        return manager.query(
          `
          SELECT *
          FROM suppliers
          WHERE tenant_id = $1
            AND (LOWER(name) = LOWER($2::text) OR LOWER(COALESCE(erp_supplier_id, '')) = LOWER($2::text) OR item_number = $3)
          ORDER BY name
          LIMIT 6
          `,
          [tenantId, ref, number],
        );
      case 'contacts':
        return manager.query(
          `
          SELECT c.*, s.name AS supplier_name
          FROM contacts c
          LEFT JOIN suppliers s ON s.id = c.supplier_id AND s.tenant_id = c.tenant_id
          WHERE c.tenant_id = $1
            AND (
              LOWER(c.email) = LOWER($2::text)
              OR LOWER(NULLIF(TRIM(CONCAT(COALESCE(c.first_name, ''), ' ', COALESCE(c.last_name, ''))), '')) = LOWER($2::text)
              OR c.item_number = $3
            )
          ORDER BY c.email
          LIMIT 6
          `,
          [tenantId, ref, number],
        );
      case 'accounts':
        return manager.query(
          `
          SELECT a.*, coa.code AS coa_code
          FROM accounts a
          LEFT JOIN chart_of_accounts coa ON coa.id = a.coa_id AND coa.tenant_id = a.tenant_id
          WHERE a.tenant_id = $1
            AND (
              a.account_number::text = $2::text
              OR LOWER(a.account_name) = LOWER($2::text)
              OR LOWER(CONCAT(a.account_number, ' - ', a.account_name)) = LOWER($2::text)
            )
          ORDER BY a.account_number, a.account_name
          LIMIT 6
          `,
          [tenantId, ref],
        );
      case 'chart_of_accounts':
        return manager.query(
          `
          SELECT *
          FROM chart_of_accounts
          WHERE tenant_id = $1
            AND (LOWER(code) = LOWER($2::text) OR LOWER(name) = LOWER($2::text) OR LOWER(CONCAT(code, ' - ', name)) = LOWER($2::text))
          ORDER BY code
          LIMIT 6
          `,
          [tenantId, ref],
        );
      case 'analytics_categories':
        // Names are unique per dimension: a name used in two dimensions is the "several matches" error.
        return manager.query(
          `
          SELECT c.*, a.name AS axis_name, a.is_default AS axis_is_default
          FROM analytics_categories c
          LEFT JOIN analytics_axes a ON a.id = c.axis_id AND a.tenant_id = c.tenant_id
          WHERE c.tenant_id = $1 AND LOWER(c.name) = LOWER($2::text)
          ORDER BY a.is_default DESC, c.name
          LIMIT 6
          `,
          [tenantId, ref],
        );
      case 'business_processes':
        return manager.query(
          `SELECT * FROM business_processes WHERE tenant_id = $1 AND LOWER(name) = LOWER($2::text) ORDER BY name LIMIT 6`,
          [tenantId, ref],
        );
      case 'locations':
        return manager.query(
          `
          SELECT *
          FROM locations
          WHERE tenant_id = $1
            AND (LOWER(location_reference) = LOWER($2::text) OR LOWER(name) = LOWER($2::text) OR LOWER(CONCAT(location_reference, ' - ', name)) = LOWER($2::text))
          ORDER BY location_reference
          LIMIT 6
          `,
          [tenantId, ref],
        );
    }
  }

  private async getRecordSnapshot(
    context: AiExecutionContextWithManager,
    entityType: AiMasterDataEntityType,
    id: string,
  ): Promise<Record<string, unknown>> {
    switch (entityType) {
      case 'companies':
        return this.companies.get(id, { manager: context.manager }) as any;
      case 'departments':
        return this.departments.get(id, { manager: context.manager }) as any;
      case 'suppliers':
        return this.suppliers.get(id, { manager: context.manager }) as any;
      case 'contacts':
        return this.contacts.get(id, { manager: context.manager, tenantId: context.tenantId }) as any;
      case 'accounts':
        return this.accounts.get(id, { manager: context.manager }) as any;
      case 'chart_of_accounts':
        return this.chartOfAccounts.get(id, { manager: context.manager }) as any;
      case 'analytics_categories': {
        // With its linked values, which an update compares and its undo restores.
        const row = await this.analyticsCategories.get(id, { manager: context.manager, tenantId: context.tenantId });
        return { ...row, ...(await this.linkedValueSnapshot(context, row.id)) };
      }
      case 'business_processes':
        return this.businessProcesses.get(id, { manager: context.manager }) as any;
      case 'locations':
        return this.locations.get(id, { manager: context.manager }) as any;
    }
  }

  private referenceFromRow(entityType: AiMasterDataEntityType, row: Record<string, unknown>): ResolvedReference {
    const id = String(row.id || '');
    if (!id) {
      throw new NotFoundException(`${this.getConfig(entityType).labelSingular} not found.`);
    }
    return {
      id,
      ref: this.recordRef(entityType, row),
      label: this.recordTitle(entityType, row),
      row,
    };
  }

  private recordRef(entityType: AiMasterDataEntityType, row: Record<string, unknown>): string | null {
    switch (entityType) {
      case 'accounts':
        return textOrNull(row.account_number);
      case 'chart_of_accounts':
        return textOrNull(row.code);
      case 'locations':
        return textOrNull(row.location_reference);
      default:
        // Suppliers, companies, contacts and departments: their business reference (SUP-3...).
        return familyReference(entityType, row.item_number);
    }
  }

  private recordTitle(entityType: AiMasterDataEntityType, row: Record<string, unknown>): string {
    switch (entityType) {
      case 'accounts':
        return [row.account_number, row.account_name].map(textOrNull).filter(Boolean).join(' - ') || 'Untitled account';
      case 'chart_of_accounts':
        return [row.code, row.name].map(textOrNull).filter(Boolean).join(' - ') || 'Untitled chart of accounts';
      case 'contacts': {
        const name = [row.first_name, row.last_name].map(textOrNull).filter(Boolean).join(' ').trim();
        return withReference(familyReference(entityType, row.item_number), name || textOrNull(row.email) || 'Unknown contact');
      }
      case 'departments': {
        const name = textOrNull(row.name) || 'Untitled department';
        const company = textOrNull(row.company_name);
        return withReference(familyReference(entityType, row.item_number), company ? `${name} (${company})` : name);
      }
      case 'locations': {
        const reference = textOrNull(row.location_reference);
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.name))].filter(Boolean).join(' - ') || 'Untitled location';
      }
      case 'analytics_categories': {
        const name = textOrNull(row.name) || 'Untitled analytics category';
        const dimension = row.axis_is_default === false ? textOrNull(row.axis_name) : null;
        return dimension ? `${name} (${dimension})` : name;
      }
      default:
        return withReference(familyReference(entityType, row.item_number), textOrNull(row.name) || `Untitled ${this.getConfig(entityType).labelSingular}`);
    }
  }

  private titleForPendingCreate(entityType: AiMasterDataEntityType, fields: Record<string, unknown>): string {
    return this.recordTitle(entityType, fields);
  }

  private pickFieldValues(
    entityType: AiMasterDataEntityType,
    row: Record<string, unknown>,
    fieldNames: string[],
  ): Record<string, unknown> {
    const values: Record<string, unknown> = {};
    const config = this.getConfig(entityType);
    for (const fieldName of fieldNames) {
      const field = config.fields[fieldName];
      values[fieldName] = toJsonScalar(row[fieldName]);
      if (field?.kind === 'date' && values[fieldName] instanceof Date) {
        values[fieldName] = (values[fieldName] as Date).toISOString();
      }
    }
    return values;
  }

  private pickMetricValues(row: Record<string, unknown>, fieldNames: string[]): Record<string, unknown> {
    const values: Record<string, unknown> = {};
    for (const fieldName of fieldNames) {
      values[fieldName] = toJsonScalar(row[fieldName]);
    }
    return values;
  }

  private async displayValuesForFields(
    context: AiExecutionContextWithManager,
    entityType: AiMasterDataEntityType,
    values: Record<string, unknown>,
  ): Promise<Record<string, string | null>> {
    const config = this.getConfig(entityType);
    const display: Record<string, string | null> = {};
    for (const [fieldName, value] of Object.entries(values)) {
      const field = config.fields[fieldName];
      if (entityType === 'analytics_categories' && fieldName.startsWith('analytics:') && value) {
        // A linked value, by its name.
        const [row] = await context.manager.query(
          `SELECT name FROM analytics_categories WHERE tenant_id = $1 AND id = $2::uuid`,
          [context.tenantId, String(value)],
        );
        display[fieldName] = row?.name ?? null;
      } else if (field?.kind === 'relation' && value) {
        if (field.relationTarget === 'users') {
          const user = await this.resolveUserById(context, String(value)).catch(() => null);
          display[fieldName] = user?.label ?? 'Unknown user';
        } else {
          const ref = await this.resolveRecordReference(context, field.relationTarget!, String(value)).catch(() => null);
          display[fieldName] = ref?.label ?? null;
        }
      } else {
        display[fieldName] = formatPlainValue(value, field);
      }
    }
    return display;
  }

  async prepareCreatePreview(
    context: AiExecutionContextWithManager,
    input: AiCreateMasterDataRecordInput,
  ): Promise<AiPreparedMutationPreview> {
    const entityType = requireEntityType(input.entity_type);
    const rawFields = coerceRecord(input.fields, 'fields');
    const normalized = await this.normalizeFields(context, entityType, rawFields, 'create');
    const title = this.titleForPendingCreate(entityType, normalized.fields);

    return {
      targetEntityType: entityType,
      targetEntityId: null,
      mutationInput: {
        action: 'create',
        entity_type: entityType,
        fields: normalized.fields,
        display_values: normalized.displayValues,
        field_labels: normalized.fieldLabels,
      },
      currentValues: {
        target_ref: null,
        target_title: title,
        values: null,
        display_values: null,
      },
    };
  }

  async prepareUpdatePreview(
    context: AiExecutionContextWithManager,
    input: AiUpdateMasterDataRecordInput,
  ): Promise<AiPreparedMutationPreview> {
    const entityType = requireEntityType(input.entity_type);
    const target = await this.resolveRecordReference(context, entityType, input.ref);
    return this.prepareUpdatePreviewForTarget(context, entityType, target, coerceRecord(input.fields, 'fields'), {
      sourcePreviewId: null,
    });
  }

  async prepareReverseUpdatePreview(
    context: AiExecutionContextWithManager,
    preview: AiMutationPreview,
  ): Promise<AiPreparedMutationPreview> {
    const entityType = requireEntityType(preview.target_entity_type || preview.mutation_input?.entity_type);
    if (!preview.target_entity_id) {
      throw new BadRequestException('Original preview is missing the target record.');
    }
    const previousValues = coerceRecord(preview.current_values?.values, 'current_values.values');
    if (preview.current_values?.metric_year != null && this.hasMetricFields(entityType, previousValues)) {
      previousValues.metrics_year = preview.current_values.metric_year;
    }
    const targetRow = await this.getRecordSnapshot(context, entityType, preview.target_entity_id);
    const target = this.referenceFromRow(entityType, targetRow);
    return this.prepareUpdatePreviewForTarget(context, entityType, target, previousValues, {
      sourcePreviewId: preview.id,
    });
  }

  private async prepareUpdatePreviewForTarget(
    context: AiExecutionContextWithManager,
    entityType: AiMasterDataEntityType,
    target: ResolvedReference,
    rawFields: Record<string, unknown>,
    opts: { sourcePreviewId: string | null },
  ): Promise<AiPreparedMutationPreview> {
    if (entityType === 'analytics_categories') {
      // Found by name, the row has no linked values: they are read here, as the update compares them.
      target = { ...target, row: { ...target.row, ...(await this.linkedValueSnapshot(context, target.id)) } };
    }
    const normalized = await this.normalizeFields(context, entityType, rawFields, 'update', target.row);
    if (entityType === 'business_processes' && Object.prototype.hasOwnProperty.call(normalized.fields, 'parent_id')) {
      // Same cycle check as the update, so the preview refuses it before approval.
      const name = textOrNull(
        Object.prototype.hasOwnProperty.call(normalized.fields, 'name') ? normalized.fields.name : target.row.name,
      ) ?? '';
      await assertBusinessProcessParent(context.manager, { id: target.id, name }, textOrNull(normalized.fields.parent_id));
    }
    if (entityType === 'contacts' && normalized.fields.supplier_role) {
      const nextSupplierId = Object.prototype.hasOwnProperty.call(normalized.fields, 'supplier_id')
        ? normalized.fields.supplier_id
        : target.row.supplier_id;
      if (!nextSupplierId) {
        throw new BadRequestException('Supplier Role requires Supplier.');
      }
    }
    const { recordFields, metricFields, metricYear } = this.splitStoredMutationFields(entityType, normalized.fields);
    const requestedRecordFieldNames = Object.keys(recordFields);
    const requestedMetricFieldNames = Object.keys(metricFields);
    const currentValues = this.pickFieldValues(entityType, target.row, requestedRecordFieldNames);

    let currentMetricValues: Record<string, unknown> = {};
    if (requestedMetricFieldNames.length > 0) {
      const existingMetric = await this.loadMetricSnapshot(context, entityType, target.id, metricYear!);
      if (!existingMetric) {
        const label = this.getConfig(entityType).labelSingular;
        throw new BadRequestException(
          `${label[0].toUpperCase()}${label.slice(1)} metrics for ${metricYear} do not exist yet. Create them outside the reversible update flow first.`,
        );
      }
      currentMetricValues = this.pickMetricValues(existingMetric, requestedMetricFieldNames);
      Object.assign(currentValues, currentMetricValues);
    }

    const changedRecordFieldNames = requestedRecordFieldNames.filter((fieldName) =>
      !sameValue(currentValues[fieldName], recordFields[fieldName]),
    );
    const changedMetricFieldNames = requestedMetricFieldNames.filter((fieldName) =>
      !sameValue(currentMetricValues[fieldName], metricFields[fieldName]),
    );
    const changedFieldNames = [...changedRecordFieldNames, ...changedMetricFieldNames];
    if (changedFieldNames.length === 0) {
      throw new BadRequestException(`${this.getConfig(entityType).labelSingular} already has the requested values.`);
    }
    if (entityType === 'departments' && changedRecordFieldNames.includes('company_id')) {
      // A department that records carry stays in its company: refused before the card, as the save is.
      await assertMemberMoveAllowed(context.manager, 'department', target.id, String(recordFields.company_id), { tenantId: context.tenantId, lock: false });
    }

    const nextFields: Record<string, unknown> = {};
    const nextDisplayValues: Record<string, string | null> = {};
    const fieldLabels: Record<string, string> = {};
    const previousValues: Record<string, unknown> = {};
    for (const fieldName of changedFieldNames) {
      nextFields[fieldName] = normalized.fields[fieldName];
      nextDisplayValues[fieldName] = normalized.displayValues[fieldName];
      fieldLabels[fieldName] = normalized.fieldLabels[fieldName];
      previousValues[fieldName] = currentValues[fieldName];
    }
    const previousDisplayValues = await this.displayValuesForFields(context, entityType, previousValues);

    return {
      targetEntityType: entityType,
      targetEntityId: target.id,
      mutationInput: {
        action: 'update',
        entity_type: entityType,
        fields: nextFields,
        display_values: nextDisplayValues,
        field_labels: fieldLabels,
        metric_year: changedMetricFieldNames.length > 0 ? metricYear : null,
        source_preview_id: opts.sourcePreviewId,
      },
      currentValues: {
        target_ref: target.ref,
        target_title: target.label,
        values: previousValues,
        display_values: previousDisplayValues,
        metric_year: changedMetricFieldNames.length > 0 ? metricYear : null,
      },
    };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const entityType = requireEntityType(preview.target_entity_type || preview.mutation_input?.entity_type);
    const config = this.getConfig(entityType);
    const mutation = preview.mutation_input ?? {};
    const current = preview.current_values ?? {};
    const action = String(mutation.action || '');
    const fields = coerceRecord(mutation.fields, 'mutation_input.fields');
    const displayValues = coerceRecord(mutation.display_values ?? {}, 'mutation_input.display_values');
    const fieldLabels = coerceRecord(mutation.field_labels ?? {}, 'mutation_input.field_labels');
    const currentDisplayValues = current.display_values && typeof current.display_values === 'object'
      ? current.display_values as Record<string, unknown>
      : {};
    const title = textOrNull(current.target_title) || this.titleForPendingCreate(entityType, fields);
    const fieldNames = previewFieldOrder(fields, config.fields);
    const labelList = fieldNames.map((fieldName) => String(fieldLabels[fieldName] || fieldName)).join(', ');

    let summary = `Preview ${preview.id} ${preview.status}.`;
    switch (preview.status) {
      case 'pending':
        summary = action === 'create'
          ? `Create ${config.labelSingular} "${title}".`
          : `Update ${config.labelSingular} "${title}": ${labelList}.`;
        break;
      case 'executed':
        summary = action === 'create'
          ? `Created ${config.labelSingular} "${title}".`
          : `Updated ${config.labelSingular} "${title}".`;
        break;
      case 'rejected':
        summary = `${action === 'create' ? 'Creation' : 'Update'} preview for ${config.labelSingular} "${title}" was rejected.`;
        break;
      case 'expired':
        summary = `${action === 'create' ? 'Creation' : 'Update'} preview for ${config.labelSingular} "${title}" expired before approval.`;
        break;
      case 'failed':
        summary = preview.error_message || `${action === 'create' ? 'Creation' : 'Update'} preview for ${config.labelSingular} "${title}" failed.`;
        break;
    }

    if (language !== 'en') {
      summary = previewSummaryText(
        language,
        preview.status,
        writeActionText.writeRecord(language, action === 'create' ? 'create' : 'update', entityType, quoted(language, title)),
        { errorMessage: preview.error_message },
      );
    }

    const changes: Record<string, AiMutationPreviewChangeDto> = {};
    for (const fieldName of fieldNames) {
      changes[fieldName] = {
        label: String(fieldLabels[fieldName] || fieldName),
        from: action === 'create' ? null : formatPlainValue(currentDisplayValues[fieldName]),
        to: formatPlainValue(displayValues[fieldName]),
        format: 'text',
      };
    }

    return {
      target: {
        entity_type: entityType,
        entity_id: preview.target_entity_id ?? null,
        ref: textOrNull(current.target_ref),
        title,
      },
      changes,
      summary,
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    const entityType = requireEntityType(preview.target_entity_type || preview.mutation_input?.entity_type);
    const mutation = preview.mutation_input ?? {};
    const action = String(mutation.action || '');
    const fields = coerceRecord(mutation.fields, 'mutation_input.fields');
    if (action === 'create') {
      const saved = await this.createRecord(context, entityType, fields, buildAiMutationAudit(preview));
      const snapshot = await this.getRecordSnapshot(context, entityType, String((saved as any).id));
      const ref = this.referenceFromRow(entityType, snapshot);
      preview.target_entity_id = ref.id;
      preview.current_values = {
        ...(preview.current_values ?? {}),
        target_ref: ref.ref,
        target_title: ref.label,
      };
      return;
    }
    if (action !== 'update') {
      throw new BadRequestException('Unsupported master data mutation action.');
    }
    if (!preview.target_entity_id) {
      throw new BadRequestException('Preview is missing the target record.');
    }

    const expectedValues = coerceRecord(preview.current_values?.values, 'current_values.values');
    const { recordFields: expectedRecordValues, metricFields: expectedMetricValues } =
      this.splitStoredMutationFields(entityType, expectedValues);
    const live = Object.keys(expectedRecordValues).length > 0
      ? await this.getRecordSnapshot(context, entityType, preview.target_entity_id)
      : null;
    for (const [fieldName, expectedValue] of Object.entries(expectedRecordValues)) {
      if (!sameValue((live as Record<string, unknown>)[fieldName], expectedValue)) {
        const label = this.getConfig(entityType).fields[fieldName]?.label ?? fieldName;
        throw new ConflictException(`${label} changed after the preview was created.`);
      }
    }
    const expectedMetricFieldNames = Object.keys(expectedMetricValues);
    if (expectedMetricFieldNames.length > 0) {
      const metricYear = Number(preview.mutation_input?.metric_year ?? preview.current_values?.metric_year);
      const liveMetric = Number.isInteger(metricYear)
        ? await this.loadMetricSnapshot(context, entityType, preview.target_entity_id, metricYear)
        : null;
      if (!liveMetric) {
        const label = this.getConfig(entityType).labelSingular;
        throw new ConflictException(`${label[0].toUpperCase()}${label.slice(1)} metrics for ${metricYear || 'the selected year'} changed after the preview was created.`);
      }
      for (const [fieldName, expectedValue] of Object.entries(expectedMetricValues)) {
        if (!sameValue(liveMetric[fieldName], expectedValue)) {
          const label = this.getConfig(entityType).fields[fieldName]?.label ?? fieldName;
          throw new ConflictException(`${label} changed after the preview was created.`);
        }
      }
    }
    const metricYear = preview.mutation_input?.metric_year == null ? null : Number(preview.mutation_input.metric_year);
    await this.updateRecord(context, entityType, preview.target_entity_id, fields, buildAiMutationAudit(preview), metricYear);
  }

  private async createRecord(
    context: AiExecutionContextWithManager,
    entityType: AiMasterDataEntityType,
    fields: Record<string, unknown>,
    audit: AuditSourceOptions,
  ): Promise<unknown> {
    switch (entityType) {
      case 'companies': {
        const { recordFields, metricFields, metricYear } = this.splitStoredMutationFields(entityType, fields);
        const saved = await this.companies.create(recordFields as any, context.userId, { manager: context.manager, audit });
        if (Object.keys(metricFields).length > 0) {
          await this.companyMetrics.upsertForCompany(
            String((saved as any).id),
            metricYear!,
            metricFields as any,
            context.userId,
            { manager: context.manager, audit },
          );
        }
        return saved;
      }
      case 'departments': {
        const { recordFields, metricFields, metricYear } = this.splitStoredMutationFields(entityType, fields);
        const saved = await this.departments.create(recordFields as any, context.userId, { manager: context.manager, audit });
        if (Object.keys(metricFields).length > 0) {
          await this.departmentMetrics.upsertForDepartment(
            String((saved as any).id),
            metricYear!,
            metricFields as any,
            context.userId,
            { manager: context.manager, audit },
          );
        }
        return saved;
      }
      case 'suppliers':
        return this.suppliers.create(fields as any, context.userId, { manager: context.manager, audit });
      case 'contacts':
        return this.contacts.create(fields as any, { manager: context.manager, tenantId: context.tenantId, userId: context.userId, audit });
      case 'accounts':
        return this.accounts.create(fields as any, context.userId, { manager: context.manager, audit });
      case 'chart_of_accounts':
        return this.chartOfAccounts.create(fields as any, context.userId, { manager: context.manager, audit });
      case 'analytics_categories': {
        // Without a dimension, a new value lands in the default dimension; its linked values follow it.
        const { record, links } = splitLinkedValues(fields);
        const { dimension, ...values } = record;
        const body = dimension ? { ...values, axis_id: dimension } : values;
        const saved = await this.analyticsCategories.create(body as any, context.userId, { manager: context.manager, tenantId: context.tenantId, audit });
        await this.writeLinkedValues(context, saved, links, audit);
        return saved;
      }
      case 'business_processes':
        return this.businessProcesses.create(fields as any, context.userId, { manager: context.manager, audit });
      case 'locations':
        return this.locations.create(fields as any, context.tenantId, context.userId, { manager: context.manager, audit });
    }
  }

  private async updateRecord(
    context: AiExecutionContextWithManager,
    entityType: AiMasterDataEntityType,
    id: string,
    fields: Record<string, unknown>,
    audit: AuditSourceOptions,
    metricYear: number | null = null,
  ): Promise<unknown> {
    switch (entityType) {
      case 'companies': {
        const { recordFields, metricFields } = this.splitStoredMutationFields(entityType, fields);
        let updated: unknown = null;
        if (Object.keys(recordFields).length > 0) {
          updated = await this.companies.update(id, recordFields as any, context.userId, { manager: context.manager, audit });
        }
        if (Object.keys(metricFields).length > 0) {
          if (!Number.isInteger(metricYear)) {
            throw new BadRequestException('Metrics Year is required when writing company metrics.');
          }
          const currentMetric = await this.companyMetrics.getForCompany(id, metricYear!, { manager: context.manager });
          if (!currentMetric) {
            throw new ConflictException(`Company metrics for ${metricYear} changed after the preview was created.`);
          }
          updated = await this.companyMetrics.upsertForCompany(
            id,
            metricYear!,
            {
              headcount: (currentMetric as any).headcount,
              it_users: (currentMetric as any).it_users,
              turnover: (currentMetric as any).turnover,
              ...metricFields,
            } as any,
            context.userId,
            { manager: context.manager, audit },
          );
        }
        return updated;
      }
      case 'departments': {
        const { recordFields, metricFields } = this.splitStoredMutationFields(entityType, fields);
        let updated: unknown = null;
        if (Object.keys(recordFields).length > 0) {
          updated = await this.departments.update(id, recordFields as any, context.userId, { manager: context.manager, audit });
        }
        if (Object.keys(metricFields).length > 0) {
          if (!Number.isInteger(metricYear)) {
            throw new BadRequestException('Metrics Year is required when writing department metrics.');
          }
          const currentMetric = await this.departmentMetrics.getForDepartment(id, metricYear!, { manager: context.manager });
          if (!currentMetric) {
            throw new ConflictException(`Department metrics for ${metricYear} changed after the preview was created.`);
          }
          updated = await this.departmentMetrics.upsertForDepartment(
            id,
            metricYear!,
            {
              headcount: (currentMetric as any).headcount,
              ...metricFields,
            } as any,
            context.userId,
            { manager: context.manager, audit },
          );
        }
        return updated;
      }
      case 'suppliers':
        return this.suppliers.update(id, fields as any, context.userId, { manager: context.manager, audit });
      case 'contacts':
        return this.contacts.update(id, fields as any, { manager: context.manager, tenantId: context.tenantId, userId: context.userId, audit });
      case 'accounts':
        return this.accounts.update(id, fields as any, context.userId, { manager: context.manager, audit });
      case 'chart_of_accounts':
        return this.chartOfAccounts.update(id, fields as any, context.userId, { manager: context.manager, audit });
      case 'analytics_categories': {
        const { record, links } = splitLinkedValues(fields);
        const options = { manager: context.manager, tenantId: context.tenantId, audit };
        const updated = Object.keys(record).length > 0
          ? await this.analyticsCategories.update(id, record as any, context.userId, options)
          : await this.analyticsCategories.get(id, options);
        await this.writeLinkedValues(context, updated, links, audit);
        return updated;
      }
      case 'business_processes':
        return this.businessProcesses.update(id, fields as any, context.userId, { manager: context.manager, audit });
      case 'locations':
        return this.locations.update(id, fields as any, context.tenantId, context.userId, { manager: context.manager, audit });
    }
  }
}
