import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { AiPolicyService } from '../ai-policy.service';
import { PRODUCT_NAME } from '../../config/product';
import { ApplicationsService } from '../../applications/services/applications.service';
import { readApplicationAudience } from '../../applications/services/applications-owners.service';
import { AssetsService } from '../../assets/services/assets.service';
import {
  applicationParticipantCondition,
  resolveBusinessContributorScopeForUser,
} from '../../auth/business-contributor-scope';
import { connectionSameEndpointRefusal, connectionSideRefusal } from '../../connections/connection-cluster-rules';
import { ConnectionsService } from '../../connections/services/connections.service';
import { ContractsService } from '../../contracts/contracts.service';
import { InterfacesService } from '../../interfaces/services/interfaces.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { hasIdentifiers, KnownProductsService } from '../../technologies/known-products.service';
import { TechnologyCatalogService } from '../../technologies/catalog/technology-catalog.service';
import { cveListEnabled } from '../../vulnerabilities/cve-list-feed.service';
import { cveNamePairKey, CveNamesService, type CveNameTechnology } from '../../vulnerabilities/cve-names.service';
import { publisherOf, sameProduct } from '../../vulnerabilities/cve-product-name';
import { INSTALLED_VERSION_MAX, ofAnotherVersion } from '../../technologies/installed-version';
import { OperatingSystemService } from '../../technologies/operating-system.service';
import { TechnologiesService } from '../../technologies/technologies.service';
import { catalogValueRefusal, findCatalogOption, resolveOfferedCatalogCodes, type CatalogRefusalDetail } from '../../it-ops-settings/catalog-resolve';
import { withShippedLabels } from '../../it-ops-settings/catalog-shipped-labels';
import { ClassificationCatalog, resolveClassificationOption } from '../../it-ops-settings/classification-catalog';
import { PortfolioRequestsService } from '../../portfolio/portfolio-requests.service';
import { PortfolioProjectsService } from '../../portfolio/services';
import { PROJECT_SCHEDULING_MODES } from '../../portfolio/portfolio-project.entity';
import { assertDateOrder, INCIDENT_DATES, PLANNED_DATES } from '../../common/date-order';
import { assertProjectScheduleDates, PROJECT_DAY_FIELDS, projectDayOf, type ProjectDayField } from '../../portfolio/project-schedule-rules';
import { BudgetLinesService } from '../../spend/budget-lines.service';
import { lockBudgetLine } from '../../spend/budget-locks';
import { BUDGET_LINE_PREFIX, BUDGET_NATURES, BudgetNature, naturesAnd } from '../../spend/budget-nature';
import { parseItemNumber } from '../../common/parse-item-number';
import { linkedModuleNotReadable, loadLinkedReads } from '../../common/relations/linked-reads';
import { textOrNull } from '../../common/text-or-null';
import { budgetLineReferenceNumbers, parseItemRef, resolveBudgetLine } from '../../common/resolve-item-id';
import {
  DISABLED_VALUE_MESSAGE,
  disabledDimensionMessage,
  isValueActive,
  ItemAnalyticsScope,
  ItemAnalyticsValue,
  loadItemAnalyticsValues,
  missingRequiredDimensions,
  notApplicableDimensionMessage,
  notApplicableValueMessage,
  requiredDimensionMessage,
  valueAppliesTo,
} from '../../spend/item-analytics.util';
import {
  ANALYTICS_CSV_PREFIX,
  AnalyticsAxisInfo,
  analyticsAxisPhrase,
  axisAppliesTo,
  axisRequiredFor,
  loadAnalyticsAxes,
} from '../../analytics/analytics-axes.util';
import { isActiveAt, parseEndOfValidityInput } from '../../common/status';
import { sameFieldValue } from '../../common/edit-conflicts';
import { AiMutationPreview } from '../ai-mutation-preview.entity';
import { AiExecutionContextWithManager, AiMutationPreviewChangeDto, AiPreviewClassificationCatalog } from '../ai.types';
import { previewFieldOrder } from './ai-preview-field-order';
import { buildAiMutationAudit } from './ai-mutation-audit.util';
import { aiParticipationScopeSql } from '../query/ai-query-scope.util';
import {
  AiMutationPreviewPresentation,
  AiPreparedMutationPreview,
} from './ai-mutation-operation.types';
import { nameWithoutLeadingReference } from './name-without-leading-reference';
import { loadSlotBodies } from '../../knowledge/integrated-document-bodies';
import { assertSoftwareNotMoved, familyReference, familyReferenceNumber } from '../ai-entity-reference.util';
import { softwareEntityType } from './ai-technology-mutation-support.service';
import { AiTaskMutationSupportService } from './ai-task-mutation-support.service';
import { INCIDENT_SEVERITIES, INCIDENT_STATUSES, INCIDENT_STATUS_RANK } from '../../incidents/incident.entity';
import {
  incidentLocked,
  incidentVisibilitySql,
  isFrozenIncidentStatus,
  resolveIncidentViewer,
} from '../../incidents/incident-visibility';
import { IncidentsService } from '../../incidents/services/incidents.service';
import { givenMembership, memberLabel, memberNotFound, pickMemberByParent, PORTFOLIO_PAIRS, settleRecordMembership } from '../../common/record-membership';
import {
  AiWriteLanguage,
  INTERFACE_ROUTE_FIELDS_APPROVAL_MESSAGE,
  INTERFACE_ROUTE_FIELDS_MESSAGE,
  PREVIEW_INCIDENT_REVIEW_LOCKED_MESSAGE,
  exactVersionWarning,
  incidentClosureWarning,
  incidentAccessWarning,
  previewSummaryText,
  quoted,
  technologyAdoptionCardText,
  writeActionText,
} from '../ai-write-texts';
import { BUDGET_LINE_BULK_FIELD_LABELS, BUDGET_LINE_VALUE_WORDS } from '../ai-bulk-edit-texts';
import { analyticsDimensionChoiceText, readAnalyticsChoices } from '../ai-analytics-dimensions-context';
import { loadLinkedValuesCatalog } from '../../analytics/linked-values';
import { linkedTargetKey, planLinkedFill, type LinkedFillOptions } from '../../spend/item-linked-fill';
import { everyKind, kindAnd, RECORD_KINDS, softwareNumberOf, softwareReference, type RecordKind } from '../../technologies/software-kind';

/** Kad's approval writes the linked fields its card announced as given fields: the gate fills nothing more. */
const NO_LINKED_FILL: LinkedFillOptions = { mode: 'none' };

export const AI_BUSINESS_RECORD_ENTITY_TYPES = [
  'applications',
  'assets',
  'contracts',
  'projects',
  'requests',
  'interfaces',
  'connections',
  'budget_lines',
  'incidents',
  'technologies',
  'utilities',
] as const;

export type AiBusinessRecordEntityType = typeof AI_BUSINESS_RECORD_ENTITY_TYPES[number];

export type AiCreateBusinessRecordInput = {
  entity_type: AiBusinessRecordEntityType;
  fields: Record<string, unknown>;
  /** A new spend or CAPEX line's amounts for one year (`create_business_record` only). */
  amounts?: unknown;
};

export type AiUpdateBusinessRecordInput = AiCreateBusinessRecordInput & {
  ref: string;
};

type RelationTarget =
  | AiBusinessRecordEntityType
  | 'accounts'
  | 'analytics_categories'
  | 'business_processes'
  | 'companies'
  | 'cost_centers'
  | 'departments'
  | 'locations'
  | 'location_sub_items'
  | 'portfolio_categories'
  | 'portfolio_sources'
  | 'portfolio_streams'
  | 'suppliers'
  | 'users';

type FieldKind =
  | 'array_text'
  | 'boolean'
  | 'date'
  | 'enum'
  | 'integer'
  | 'json'
  | 'application_category'
  | 'application_classification'
  | 'incident_category'
  | 'it_catalog'
  | 'it_catalog_list'
  | 'date_time'
  | 'non_negative_decimal'
  | 'percent'
  | 'relation'
  | 'text'
  | 'upper3';

/** The tenant's IT settings lists a `it_catalog` field takes its code and label from. */
type ItCatalogList =
  | 'technologyFamilies' | 'lifecycleStates' | 'hostingTypes' | 'cyberCriticalityLevels' | 'recoveryWaves' | 'adminZones' | 'accessMethods'
  | 'serverKinds' | 'serverProviders' | 'domains' | 'entities' | 'connectionTypes' | 'interfaceTypes' | 'interfaceDataCategories';

type FieldConfig = {
  label: string;
  kind: FieldKind;
  aliases?: readonly string[];
  nullable?: boolean;
  requiredOnCreate?: boolean;
  enumValues?: readonly string[];
  relationTarget?: RelationTarget;
  classificationAxis?: 'business' | 'cyber' | 'confidentiality' | 'recovery';
  /** A tenant catalog of IT settings: the card accepts the code or the exact label and shows the label. */
  itCatalog?: ItCatalogList;
  /** Written at the creation only: an update refuses it before the card, with this sentence. */
  createOnly?: string;
  /** An alias the write folds into another field (that field is the one compared and written). */
  writesAs?: string;
  minimum?: number;
  maximum?: number;
  /** The service's text bound, in characters; absent keeps the generic text rule. */
  maxLength?: number;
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

const ENVIRONMENTS = ['prod', 'pre_prod', 'qa', 'test', 'dev', 'sandbox'] as const;
const STATUS_STATES = ['enabled', 'disabled'] as const;
const USERS_MODES = ['manual', 'it_users', 'headcount'] as const;
const PROJECT_STATUSES = ['waiting_list', 'planned', 'in_progress', 'in_testing', 'on_hold', 'done', 'cancelled'] as const;
const PROJECT_ORIGINS = ['standard', 'fast_track', 'legacy'] as const;
const REQUEST_STATUSES = ['pending_review', 'candidate', 'approved', 'on_hold', 'rejected', 'converted'] as const;
const BILLING_FREQUENCIES = ['monthly', 'quarterly', 'annual', 'other'] as const;
const RUN_BUILD = ['run', 'build'] as const;
const INTERFACE_ROUTES = ['direct', 'via_middleware'] as const;
/** The route fields of an interface, left to `change_interface_route`. */
const INTERFACE_ROUTE_FIELDS = new Set(['integration_route_type', 'source_application_id', 'target_application_id', 'middleware_application_ids']);
const CONNECTION_TOPOLOGIES = ['server_to_server', 'multi_server'] as const;

/**
 * The write's rule (`ConnectionsCrudService.create`), checked at preview: a server-to-server
 * connection (the default) names both ends, an asset or an entity each, never the same asset on
 * both; a multi-server one names at least two servers (the write may still absorb a member into
 * its cluster).
 */
function assertConnectionEnds(fields: Record<string, unknown>): void {
  const given = (value: unknown) => value != null && value !== '';
  if (fields.topology === 'multi_server') {
    const servers = new Set((Array.isArray(fields.servers) ? fields.servers : []).filter(given));
    if (servers.size < 2) throw new BadRequestException('At least two servers are required for multi-server connection creation (`servers`).');
    return;
  }
  const text = (value: unknown) => (given(value) ? String(value) : null);
  for (const [side, label] of [['source', 'Source'], ['destination', 'Destination']] as const) {
    const assetId = text(fields[`${side}_asset_id`]);
    const entityCode = text(fields[`${side}_entity_code`]);
    if (!assetId && !entityCode) {
      throw new BadRequestException(`${label} is required for connection creation: an asset (\`${side}_asset_id\`) or an entity (\`${side}_entity_code\`).`);
    }
    const refused = connectionSideRefusal(side, assetId, entityCode);
    if (refused) throw refused;
  }
  const sourceAsset = text(fields.source_asset_id);
  if (sourceAsset && sourceAsset === text(fields.destination_asset_id)) throw connectionSameEndpointRefusal();
}
const RISK_MODES = ['manual', 'derived'] as const;

/** An application keeps one company at least: the whole group is left by choosing companies, never by this field alone. */
const WHOLE_GROUP_CLEARED_MESSAGE = 'The whole group cannot be cleared by itself: an application is used by the whole group or by at least one company. '
  + 'Say which companies use it: remove the others with the `companies` relation of the application (`update_entity_relations`), or give the companies with `bulk_update_applications`.';

/** The relations whose names several records share, and the record's field of their parent (lot I7a of 26.12.1). */
const MEMBER_PARENT_FIELDS: Partial<Record<string, { kind: 'stream' | 'department'; parent: string }>> = {
  portfolio_streams: { kind: 'stream', parent: 'category_id' },
  departments: { kind: 'department', parent: 'company_id' },
};

const COMMON_PORTFOLIO_FIELDS = {
  source_id: { label: 'Source', kind: 'relation', nullable: true, relationTarget: 'portfolio_sources' as RelationTarget },
  category_id: { label: 'Category', kind: 'relation', nullable: true, relationTarget: 'portfolio_categories' as RelationTarget },
  stream_id: { label: 'Stream', kind: 'relation', nullable: true, relationTarget: 'portfolio_streams' as RelationTarget },
  company_id: { label: 'Company', kind: 'relation', nullable: true, relationTarget: 'companies' as RelationTarget },
  department_id: { label: 'Department', kind: 'relation', nullable: true, relationTarget: 'departments' as RelationTarget },
  priority_score: { label: 'Priority Score', kind: 'non_negative_decimal', nullable: true },
  priority_override: { label: 'Priority Override', kind: 'boolean' },
  override_justification: { label: 'Override Justification', kind: 'text', nullable: true },
  override_value: { label: 'Override Value', kind: 'non_negative_decimal', nullable: true },
  criteria_values: { label: 'Criteria Values', kind: 'json' },
  business_sponsor_id: { label: 'Business Sponsor', kind: 'relation', nullable: true, relationTarget: 'users' as RelationTarget },
  business_lead_id: { label: 'Business Lead', kind: 'relation', nullable: true, relationTarget: 'users' as RelationTarget },
  it_sponsor_id: { label: 'IT Sponsor', kind: 'relation', nullable: true, relationTarget: 'users' as RelationTarget },
  it_lead_id: { label: 'IT Lead', kind: 'relation', nullable: true, relationTarget: 'users' as RelationTarget },
} satisfies Record<string, FieldConfig>;

const ENTITY_CONFIG: Record<AiBusinessRecordEntityType, EntityConfig> = {
  applications: {
    labelSingular: 'application',
    labelPlural: 'applications',
    businessResource: 'applications',
    fields: {
      name: { label: 'Name', kind: 'text', requiredOnCreate: true },
      supplier_id: { label: 'Supplier', kind: 'relation', nullable: true, relationTarget: 'suppliers', aliases: ['supplier'] },
      category: { label: 'Category', kind: 'application_category' },
      description: { label: 'Description', kind: 'text', nullable: true },
      editor: { label: 'Editor', kind: 'text', nullable: true },
      retired_date: { label: 'Retired Date', kind: 'date', nullable: true },
      version: { label: 'Version', kind: 'text', nullable: true },
      end_of_support_date: { label: 'End of Support Date', kind: 'date', nullable: true },
      go_live_date: { label: 'Go-Live Date', kind: 'date', nullable: true },
      predecessor_id: { label: 'Predecessor', kind: 'relation', nullable: true, relationTarget: 'applications', aliases: ['predecessor'] },
      // The workspace's states, as the Applications screen and the change in bulk offer them (rule P7:
      // a state marked retired only on the application that holds it).
      lifecycle: { label: 'Lifecycle', kind: 'it_catalog', itCatalog: 'lifecycleStates' },
      environment: { label: 'Environment', kind: 'enum', enumValues: ENVIRONMENTS },
      criticality: { label: 'Business criticality', kind: 'application_classification', classificationAxis: 'business', nullable: true, aliases: ['business_criticality'] },
      cyber_criticality: { label: 'Cyber Criticality', kind: 'application_classification', classificationAxis: 'cyber', nullable: true, aliases: ['cyber'] },
      data_class: { label: 'Data Confidentiality', kind: 'application_classification', classificationAxis: 'confidentiality', nullable: true, aliases: ['confidentiality'] },
      recovery_wave: { label: 'Recovery Wave', kind: 'application_classification', classificationAxis: 'recovery', nullable: true, aliases: ['wave'] },
      rto_minutes: { label: 'RTO (minutes)', kind: 'integer', nullable: true, minimum: 1, aliases: ['rto'] },
      rpo_minutes: { label: 'RPO (minutes)', kind: 'integer', nullable: true, minimum: 0, aliases: ['rpo'] },
      classification_justification: { label: 'Classification Justification', kind: 'text', nullable: true, aliases: ['justification'] },
      hosting_model: { label: 'Hosting Model', kind: 'text', nullable: true },
      external_facing: { label: 'External Facing', kind: 'boolean' },
      is_suite: { label: 'Suite', kind: 'boolean' },
      last_dr_test: { label: 'Last DR Test', kind: 'date', nullable: true },
      sso_enabled: { label: 'SSO Enabled', kind: 'boolean' },
      mfa_supported: { label: 'MFA Supported', kind: 'boolean' },
      etl_enabled: { label: 'ETL Enabled', kind: 'boolean' },
      access_methods: { label: 'Access Methods', kind: 'it_catalog_list', itCatalog: 'accessMethods' },
      contains_pii: { label: 'Contains PII', kind: 'boolean' },
      // The whole group: written with its company rows by the writer of the audience (`updateRecord`).
      all_companies: { label: 'Whole group', kind: 'boolean', aliases: ['whole_group', 'tout_le_groupe'] },
      licensing: { label: 'Licensing', kind: 'text', nullable: true },
      notes: { label: 'Notes', kind: 'text', nullable: true },
      support_notes: { label: 'Support Notes', kind: 'text', nullable: true },
      users_mode: { label: 'Users Mode', kind: 'enum', enumValues: USERS_MODES, nullable: true },
      users_year: { label: 'Users Year', kind: 'integer', nullable: true },
      users_override: { label: 'Users Override', kind: 'integer', nullable: true },
      status: { label: 'Status', kind: 'enum', enumValues: STATUS_STATES },
      disabled_at: { label: 'Disabled At', kind: 'date', nullable: true },
    },
  },
  assets: {
    labelSingular: 'asset',
    labelPlural: 'assets',
    businessResource: 'infrastructure',
    fields: {
      name: { label: 'Name', kind: 'text', requiredOnCreate: true },
      asset_reference: { label: 'Asset Reference', kind: 'text', nullable: true, aliases: ['reference'] },
      // The catalog fields of an asset take a code or a name the app shows, in any language (rule P7:
      // a retired value only on the asset that holds it), as the asset's page offers them.
      kind: { label: 'Kind', kind: 'it_catalog', itCatalog: 'serverKinds', requiredOnCreate: true },
      provider: { label: 'Provider', kind: 'it_catalog', itCatalog: 'serverProviders', requiredOnCreate: true },
      environment: { label: 'Environment', kind: 'enum', enumValues: ENVIRONMENTS, requiredOnCreate: true },
      region: { label: 'Region', kind: 'text', nullable: true },
      zone: { label: 'Zone', kind: 'text', nullable: true },
      hostname: { label: 'Hostname', kind: 'text', nullable: true },
      domain: { label: 'Domain', kind: 'it_catalog', itCatalog: 'domains', nullable: true },
      admin_zone: { label: 'Administration Zone', kind: 'it_catalog', itCatalog: 'adminZones', nullable: true },
      aliases: { label: 'Aliases', kind: 'array_text', nullable: true },
      ip_addresses: { label: 'IP Addresses', kind: 'json', nullable: true },
      is_cluster: { label: 'Cluster Asset', kind: 'boolean' },
      operating_system: { label: 'Operating System', kind: 'text', nullable: true },
      // The exact number installed (10.0.20348.2700), beside the operating system and its version.
      operating_system_installed_version: { label: 'Operating System Exact Version', kind: 'text', nullable: true, maxLength: INSTALLED_VERSION_MAX },
      // Every asset has a site: required at creation, and an update cannot clear it.
      location_id: { label: 'Location', kind: 'relation', requiredOnCreate: true, relationTarget: 'locations' as RelationTarget, aliases: ['location'] },
      sub_location_id: { label: 'Sub-location', kind: 'relation', nullable: true, relationTarget: 'location_sub_items' as RelationTarget, aliases: ['sub_location'] },
      status: { label: 'Status', kind: 'it_catalog', itCatalog: 'lifecycleStates' },
      go_live_date: { label: 'Go-Live Date', kind: 'date', nullable: true },
      end_of_life_date: { label: 'End of Life Date', kind: 'date', nullable: true },
      notes: { label: 'Notes', kind: 'text', nullable: true },
    },
  },
  contracts: {
    labelSingular: 'contract',
    labelPlural: 'contracts',
    businessResource: 'contracts',
    fields: {
      name: { label: 'Name', kind: 'text', requiredOnCreate: true },
      company_id: { label: 'Company', kind: 'relation', requiredOnCreate: true, relationTarget: 'companies', aliases: ['company'] },
      cost_center_id: { label: 'Cost center', kind: 'relation', nullable: true, relationTarget: 'cost_centers', aliases: ['cost_center'] },
      supplier_id: { label: 'Supplier', kind: 'relation', requiredOnCreate: true, relationTarget: 'suppliers', aliases: ['supplier'] },
      owner_user_id: { label: 'Owner', kind: 'relation', nullable: true, relationTarget: 'users', aliases: ['owner'] },
      start_date: { label: 'Start Date', kind: 'date', requiredOnCreate: true },
      duration_months: { label: 'Duration Months', kind: 'integer' },
      auto_renewal: { label: 'Auto Renewal', kind: 'boolean' },
      notice_period_months: { label: 'Notice Period Months', kind: 'integer' },
      yearly_amount_at_signature: { label: 'Yearly Amount at Signature', kind: 'non_negative_decimal' },
      currency: { label: 'Currency', kind: 'upper3' },
      billing_frequency: { label: 'Billing Frequency', kind: 'enum', enumValues: BILLING_FREQUENCIES },
      status: { label: 'Status', kind: 'enum', enumValues: STATUS_STATES },
      disabled_at: { label: 'Disabled At', kind: 'date', nullable: true },
      notes: { label: 'Notes', kind: 'text', nullable: true },
    },
  },
  projects: {
    labelSingular: 'project',
    labelPlural: 'projects',
    businessResource: 'portfolio_projects',
    fields: {
      name: { label: 'Name', kind: 'text', requiredOnCreate: true },
      purpose: { label: 'Purpose', kind: 'text', nullable: true },
      origin: { label: 'Origin', kind: 'enum', enumValues: PROJECT_ORIGINS },
      status: { label: 'Status', kind: 'enum', enumValues: PROJECT_STATUSES },
      scheduling_mode: { label: 'Scheduling Mode', kind: 'enum', enumValues: PROJECT_SCHEDULING_MODES },
      execution_progress: { label: 'Execution Progress', kind: 'percent' },
      planned_start: { label: 'Planned Start', kind: 'date', nullable: true },
      planned_end: { label: 'Planned End', kind: 'date', nullable: true },
      deadline: { label: 'Deadline', kind: 'date', nullable: true },
      not_before: { label: 'Not Before', kind: 'date', nullable: true },
      estimated_effort_it: { label: 'Estimated IT Effort', kind: 'non_negative_decimal', nullable: true },
      estimated_effort_business: { label: 'Estimated Business Effort', kind: 'non_negative_decimal', nullable: true },
      actual_effort_it: { label: 'Actual IT Effort', kind: 'non_negative_decimal', nullable: true },
      actual_effort_business: { label: 'Actual Business Effort', kind: 'non_negative_decimal', nullable: true },
      ...COMMON_PORTFOLIO_FIELDS,
    },
  },
  requests: {
    labelSingular: 'request',
    labelPlural: 'requests',
    businessResource: 'portfolio_requests',
    fields: {
      name: { label: 'Name', kind: 'text', requiredOnCreate: true },
      purpose: { label: 'Purpose', kind: 'text', nullable: true },
      risks: { label: 'Risks and Mitigations', kind: 'text', nullable: true },
      requestor_id: { label: 'Requestor', kind: 'relation', nullable: true, relationTarget: 'users', aliases: ['requestor'] },
      target_delivery_date: { label: 'Target Delivery Date', kind: 'date', nullable: true },
      status: { label: 'Status', kind: 'enum', enumValues: REQUEST_STATUSES },
      current_situation: { label: 'Current Situation', kind: 'text', nullable: true },
      expected_benefits: { label: 'Expected Benefits', kind: 'text', nullable: true },
      feasibility_review: { label: 'Feasibility Review', kind: 'json' },
      ...COMMON_PORTFOLIO_FIELDS,
    },
  },
  interfaces: {
    labelSingular: 'interface',
    labelPlural: 'interfaces',
    businessResource: 'applications',
    fields: {
      interface_reference: { label: 'Interface reference', kind: 'text', aliases: ['reference'] },
      interface_id: { label: 'Interface code', kind: 'text', nullable: true, aliases: ['legacy_code', 'external_code'] },
      name: { label: 'Name', kind: 'text', requiredOnCreate: true },
      business_process_id: { label: 'Business Process', kind: 'relation', nullable: true, relationTarget: 'business_processes', aliases: ['business_process'] },
      business_purpose: { label: 'Business Purpose', kind: 'text', requiredOnCreate: true },
      source_application_id: { label: 'Source Application', kind: 'relation', requiredOnCreate: true, relationTarget: 'applications', aliases: ['source_application'] },
      target_application_id: { label: 'Target Application', kind: 'relation', requiredOnCreate: true, relationTarget: 'applications', aliases: ['target_application'] },
      // The catalog fields take a code or a name the app shows, in any language (rule P7).
      interface_type: { label: 'Interface Type', kind: 'it_catalog', itCatalog: 'interfaceTypes', nullable: true },
      data_category: { label: 'Data Category', kind: 'it_catalog', itCatalog: 'interfaceDataCategories', nullable: true },
      integration_route_type: { label: 'Integration Route Type', kind: 'enum', enumValues: INTERFACE_ROUTES },
      lifecycle: { label: 'Lifecycle', kind: 'it_catalog', itCatalog: 'lifecycleStates' },
      overview_notes: { label: 'Overview Notes', kind: 'text', nullable: true },
      criticality: { label: 'Operational criticality', kind: 'application_classification', classificationAxis: 'business', nullable: true },
      impact_of_failure: { label: 'Impact of Failure', kind: 'text', nullable: true },
      business_objects: { label: 'Business Objects', kind: 'json', nullable: true },
      main_use_cases: { label: 'Main Use Cases', kind: 'text', nullable: true },
      functional_rules: { label: 'Functional Rules', kind: 'text', nullable: true },
      core_transformations_summary: { label: 'Core Transformations Summary', kind: 'text', nullable: true },
      error_handling_summary: { label: 'Error Handling Summary', kind: 'text', nullable: true },
      data_class: { label: 'Data confidentiality', kind: 'application_classification', classificationAxis: 'confidentiality', nullable: true },
      contains_pii: { label: 'Contains PII', kind: 'boolean' },
      pii_description: { label: 'PII Description', kind: 'text', nullable: true },
      typical_data: { label: 'Typical Data', kind: 'text', nullable: true },
      audit_logging: { label: 'Audit Logging', kind: 'text', nullable: true },
      security_controls_summary: { label: 'Security Controls Summary', kind: 'text', nullable: true },
      middleware_application_ids: { label: 'Middleware Applications', kind: 'relation', nullable: true, relationTarget: 'applications', aliases: ['middleware_applications'] },
      // The specification is a document of the interface, filled at the creation; its text then
      // changes through the document's own tool.
      specification_markdown: {
        label: 'Specification', kind: 'text', nullable: true,
        createOnly: "An interface's specification is a document: change its text with `update_document_content` on the interface's specification document.",
      },
    },
  },
  connections: {
    labelSingular: 'connection',
    labelPlural: 'connections',
    businessResource: 'infrastructure',
    fields: {
      connection_reference: { label: 'Connection reference', kind: 'text', requiredOnCreate: false, aliases: ['reference', 'connection_id'] },
      name: { label: 'Name', kind: 'text', requiredOnCreate: true },
      description: { label: 'Description', kind: 'text', nullable: true, aliases: ['purpose', 'notes'] },
      topology: { label: 'Topology', kind: 'enum', enumValues: CONNECTION_TOPOLOGIES },
      source_asset_id: { label: 'Source Asset', kind: 'relation', nullable: true, relationTarget: 'assets', aliases: ['source_asset', 'source_server_id', 'source_server'] },
      // The catalog fields take a code or a name the app shows, in any language (rule P7).
      source_entity_code: { label: 'Source Entity Code', kind: 'it_catalog', itCatalog: 'entities', nullable: true },
      destination_asset_id: { label: 'Destination Asset', kind: 'relation', nullable: true, relationTarget: 'assets', aliases: ['destination_asset', 'destination_server_id', 'destination_server'] },
      destination_entity_code: { label: 'Destination Entity Code', kind: 'it_catalog', itCatalog: 'entities', nullable: true },
      servers: { label: 'Servers', kind: 'relation', nullable: true, relationTarget: 'assets' },
      protocol_codes: { label: 'Protocol Codes', kind: 'it_catalog_list', itCatalog: 'connectionTypes', requiredOnCreate: true, aliases: ['protocols'] },
      lifecycle: { label: 'Lifecycle', kind: 'it_catalog', itCatalog: 'lifecycleStates' },
      criticality: { label: 'Operational criticality', kind: 'application_classification', classificationAxis: 'business', nullable: true },
      data_class: { label: 'Data confidentiality', kind: 'application_classification', classificationAxis: 'confidentiality', nullable: true },
      contains_pii: { label: 'Contains PII', kind: 'boolean' },
      risk_mode: { label: 'Risk Mode', kind: 'enum', enumValues: RISK_MODES },
    },
  },
  incidents: {
    labelSingular: 'incident',
    labelPlural: 'incidents',
    businessResource: 'incidents',
    fields: {
      title: { label: 'Title', kind: 'text', requiredOnCreate: true },
      category: { label: 'Category', kind: 'incident_category', nullable: true },
      severity: { label: 'Severity', kind: 'enum', enumValues: INCIDENT_SEVERITIES, requiredOnCreate: true },
      status: { label: 'Status', kind: 'enum', enumValues: INCIDENT_STATUSES },
      started_at: { label: 'Started', kind: 'date_time', nullable: true },
      // Always stamped: a null would only be refused by the table at execution.
      detected_at: { label: 'Detected', kind: 'date_time' },
      resolved_at: { label: 'Resolved', kind: 'date_time', nullable: true },
      closed_at: { label: 'Closed', kind: 'date_time', nullable: true },
      reporter_user_id: { label: 'Reporter', kind: 'relation', nullable: true, relationTarget: 'users', aliases: ['reporter'] },
      owner_user_id: { label: 'Owner', kind: 'relation', nullable: true, relationTarget: 'users', aliases: ['owner'] },
      description: { label: 'Description', kind: 'text', nullable: true },
      source_ref: { label: 'External reference', kind: 'text', nullable: true },
      personal_data_affected: { label: 'Personal data affected', kind: 'boolean' },
      authority_notification_required: { label: 'Authority notification required', kind: 'boolean' },
      confidential: { label: 'Restricted access', kind: 'boolean' },
      authority_notified_at: { label: 'Authority notified on', kind: 'date_time', nullable: true },
      notified_parties: { label: 'Parties informed', kind: 'text', nullable: true },
    },
  },
  technologies: {
    labelSingular: 'technology',
    labelPlural: 'technologies',
    businessResource: 'infrastructure',
    fields: {
      name: { label: 'Name', kind: 'text', requiredOnCreate: true, maxLength: 200 },
      editor: { label: 'Editor', kind: 'text', nullable: true, maxLength: 200 },
      family: { label: 'Family', kind: 'it_catalog', itCatalog: 'technologyFamilies' },
      lifecycle: { label: 'Lifecycle', kind: 'it_catalog', itCatalog: 'lifecycleStates' },
      hosting_type: { label: 'Hosting type', kind: 'it_catalog', itCatalog: 'hostingTypes' },
      description: { label: 'Description', kind: 'text', nullable: true, maxLength: 20000 },
      notes: { label: 'Notes', kind: 'text', nullable: true, maxLength: 20000 },
      support_notes: { label: 'Support notes', kind: 'text', nullable: true, maxLength: 20000 },
      replaced_by_id: { label: 'Replaced by', kind: 'relation', nullable: true, relationTarget: 'technologies', aliases: ['replaced_by'] },
      cyber_criticality: { label: 'Cyber criticality', kind: 'it_catalog', itCatalog: 'cyberCriticalityLevels', nullable: true, aliases: ['cyber'] },
      recovery_wave: { label: 'Recovery wave', kind: 'it_catalog', itCatalog: 'recoveryWaves', nullable: true, aliases: ['wave'] },
      rto_minutes: { label: 'RTO (minutes)', kind: 'integer', nullable: true, minimum: 1, maximum: 5256000, aliases: ['rto'] },
      rpo_minutes: { label: 'RPO (minutes)', kind: 'integer', nullable: true, minimum: 0, maximum: 5256000, aliases: ['rpo'] },
      admin_zone: { label: 'Administration zone', kind: 'it_catalog', itCatalog: 'adminZones', nullable: true },
    },
  },
  // What the page of a utility shows of it: the rest of a technology is not its own.
  utilities: {
    labelSingular: 'utility',
    labelPlural: 'utilities',
    businessResource: 'infrastructure',
    fields: {
      name: { label: 'Name', kind: 'text', requiredOnCreate: true, maxLength: 200 },
      editor: { label: 'Editor', kind: 'text', nullable: true, maxLength: 200, aliases: ['publisher'] },
      notes: { label: 'Notes', kind: 'text', nullable: true, maxLength: 20000 },
    },
  },
  budget_lines: {
    labelSingular: 'budget line',
    labelPlural: 'budget lines',
    businessResource: 'budget',
    fields: {
      // The nature is required on create and never changes here: a change of type is the budget
      // screen's action (`spend/budget-lines.service.ts`, `changeType`).
      nature: { label: 'Nature', kind: 'enum', enumValues: BUDGET_NATURES, requiredOnCreate: true },
      product_name: { label: 'Title', kind: 'text', requiredOnCreate: true, aliases: ['name'] },
      description: { label: 'Description', kind: 'text', nullable: true },
      supplier_id: { label: 'Supplier', kind: 'relation', nullable: true, relationTarget: 'suppliers', aliases: ['supplier'] },
      paying_company_id: { label: 'Paying Company', kind: 'relation', requiredOnCreate: true, relationTarget: 'companies', aliases: ['company', 'paying_company'] },
      // Required on create, as by every door (`spend/item-write.util.ts`); an update may still clear it.
      account_id: { label: 'Account', kind: 'relation', nullable: true, requiredOnCreate: true, relationTarget: 'accounts', aliases: ['account'] },
      currency: { label: 'Currency', kind: 'upper3', requiredOnCreate: true },
      effective_start: { label: 'Effective Start', kind: 'date', requiredOnCreate: true },
      // Deprecated alias of disabled_at for one release: fills an empty end of validity, never clears it.
      effective_end: { label: 'End of validity', kind: 'date', nullable: true, writesAs: 'disabled_at' },
      owner_it_id: { label: 'IT Owner', kind: 'relation', nullable: true, relationTarget: 'users', aliases: ['it_owner'] },
      owner_business_id: { label: 'Business Owner', kind: 'relation', nullable: true, relationTarget: 'users', aliases: ['business_owner'] },
      project_id: { label: 'Project', kind: 'relation', nullable: true, relationTarget: 'projects', aliases: ['project'] },
      cost_center_id: { label: 'Cost center', kind: 'relation', nullable: true, relationTarget: 'cost_centers', aliases: ['cost_center'] },
      run_build: { label: 'Run or build', kind: 'enum', enumValues: RUN_BUILD, nullable: true },
      // OPEX only: `BudgetLinesService` refuses it on a CAPEX line, and the preview refuses it first.
      contract_id: { label: 'Contract', kind: 'relation', nullable: true, relationTarget: 'contracts', aliases: ['contract'] },
      status: { label: 'Status', kind: 'enum', enumValues: STATUS_STATES },
      disabled_at: { label: 'End of validity', kind: 'date', nullable: true, aliases: ['end_of_validity'] },
      notes: { label: 'Notes', kind: 'text', nullable: true },
    },
  },

};

/** The kind of software a family writes, null for a family of other records. */
function softwareKindOf(entityType: unknown): RecordKind | null {
  return entityType === 'technologies' ? 'technology' : entityType === 'utilities' ? 'utility' : null;
}

/** Every field of the incident family, as the contributor screen accepts them. */
export const AI_INCIDENT_WRITABLE_FIELDS: readonly string[] = Object.keys(ENTITY_CONFIG.incidents.fields);

/**
 * The technology fields Plaid never writes, and the sentence that says where they are set:
 * the CPE and CVE matching fields (lot 5 keeps them to the matcher), the catalog key (an
 * adoption), `mode` (replaced by `hosting_type`) and the vulnerability alert setting (lot 5).
 */
const TECHNOLOGY_REFUSED_FIELDS: Record<string, string> = {
  cpe_products: 'CPE products are filled by the vulnerability matching, not by a record write.',
  cve_names: 'CVE names are filled by the vulnerability matching, not by a record write. To create the record from one published name, pass `cve_name` with the `vendor` and `product` search_cve_names returns.',
  catalog_key: 'A catalog key comes from adopting the catalog entry, not from a record write.',
  mode: 'mode is replaced by hosting_type.',
  vulnerability_alerts: 'Vulnerability alerts are set with set_technology_vulnerability_alerts, not as a field of the record.',
  attachment: "Attachments are added from the technology's Relations tab, not by a record write.",
  attachments: "Attachments are added from the technology's Relations tab, not by a record write.",
  file: "Attachments are added from the technology's Relations tab, not by a record write.",
  technology_attachments: "Attachments are added from the technology's Relations tab, not by a record write.",
};

/** Those a utility has too. */
const UTILITY_REFUSED_FIELDS: ReadonlySet<string> = new Set(['cpe_products', 'cve_names', 'catalog_key', 'vulnerability_alerts']);

/** The fields an update of the family writes (`update_business_record`): every field but the creation-only ones. */
export function aiBusinessRecordUpdateFields(entityType: AiBusinessRecordEntityType): string[] {
  return Object.entries(ENTITY_CONFIG[entityType].fields).filter(([, field]) => !field.createOnly && !field.writesAs).map(([name]) => name);
}

/**
 * The tenant's catalog a field of the family writes by code (rule P7), whose card shows the code for
 * the frontend to name: null for any other field.
 */
export function aiBusinessRecordCatalogList(entityType: unknown, fieldName: string): { list: string; many: boolean } | null {
  const config = ENTITY_CONFIG[String(entityType || '') as AiBusinessRecordEntityType];
  const field = config && Object.prototype.hasOwnProperty.call(config.fields, fieldName) ? config.fields[fieldName] : null;
  if (!field) return null;
  if ((field.kind === 'it_catalog' || field.kind === 'it_catalog_list') && field.itCatalog) {
    return { list: field.itCatalog, many: field.kind === 'it_catalog_list' };
  }
  if (field.kind === 'application_category') return { list: 'applicationCategories', many: false };
  if (field.kind === 'incident_category') return { list: 'incidentCategories', many: false };
  return null;
}

export const AI_BUSINESS_RECORD_BUSINESS_RESOURCES = Array.from(
  new Set(AI_BUSINESS_RECORD_ENTITY_TYPES.map((entityType) => ENTITY_CONFIG[entityType].businessResource)),
);

export function getAiBusinessRecordBusinessResource(entityType: unknown): string {
  const normalized = String(entityType || '').trim() as AiBusinessRecordEntityType;
  if (!AI_BUSINESS_RECORD_ENTITY_TYPES.includes(normalized)) {
    throw new BadRequestException('Unsupported business record entity type.');
  }
  return ENTITY_CONFIG[normalized].businessResource;
}

type DimensionValue = { id: string; name: string; applies_to: string | null; status: string; disabled_at: Date | string | null };

/** A linked field of a budget line on Kad's card: `name`, the dimension filled (null for run or build). */
type LinkedValuesCardEntry = { field: 'run_build' | 'dimension'; name: string | null; value: string; source: string; actual?: string };

/** The field of a linked value on the card, in the person's language for run or build. */
function linkedFieldWord(language: AiWriteLanguage, entry: LinkedValuesCardEntry): string {
  return entry.field === 'run_build' ? BUDGET_LINE_BULK_FIELD_LABELS[language].run_build : entry.name ?? '';
}

/** A value of a linked field on the card: run or build in the person's language, a dimension value by its name. */
function linkedValueWord(language: AiWriteLanguage, field: LinkedValuesCardEntry['field'], value: string | null): string {
  if (value === null) return '-';
  return field === 'run_build' ? BUDGET_LINE_VALUE_WORDS[language].run_build[value] ?? value : value;
}

/**
 * The stored key of an analytics dimension of a line: built on the
 * dimension id, so renaming the dimension between preview and apply changes
 * nothing. The model addresses it as `analytics:<code>`; `normalizeFields`
 * accepts both (undo re-feeds the stored keys).
 */
const ANALYTICS_AXIS_FIELD_PREFIX = 'analytics_axis:';

function isBudgetLineEntity(entityType: AiBusinessRecordEntityType): entityType is 'budget_lines' {
  return entityType === 'budget_lines';
}

/** The nature a stored line carries, else null (a record of another family). */
function lineNatureOf(row: Record<string, unknown> | null | undefined): BudgetNature | null {
  const nature = row?.nature;
  return nature === 'opex' || nature === 'capex' ? nature : null;
}

function analyticsAxisFieldKey(axisId: string): string {
  return `${ANALYTICS_AXIS_FIELD_PREFIX}${axisId}`;
}

/** The dimension id of an `analytics_axis:<id>` field, else null. */
function analyticsAxisIdOfField(fieldName: string): string | null {
  return fieldName.startsWith(ANALYTICS_AXIS_FIELD_PREFIX) ? fieldName.slice(ANALYTICS_AXIS_FIELD_PREFIX.length) : null;
}

function isAnalyticsDimensionField(fieldName: string): boolean {
  return analyticsAxisIdOfField(fieldName) !== null;
}

/**
 * Catch malformed dimension keys. Only the explicit `analytics_value` field requests a name
 * lookup across dimensions: a typo in a dimension must never redirect a change to another one.
 */
function isDimensionlessValueField(fieldName: string): boolean {
  return /^(analytics|dimension)/.test(normalizeFieldKey(fieldName));
}

/** Whether a line of `scope` may change its value on the dimension (the write gate's rule). */
function dimensionWritable(axis: AnalyticsAxisInfo, scope: ItemAnalyticsScope): boolean {
  return axis.status === 'enabled' && axisAppliesTo(axis, scope);
}

/** The write gate's refusal for a dimension the line may not change (the other-type message wins). */
function lockedDimensionMessage(axis: AnalyticsAxisInfo, scope: ItemAnalyticsScope): string {
  return axisAppliesTo(axis, scope) ? disabledDimensionMessage(axis) : notApplicableDimensionMessage(axis);
}

/** The `analytics:<code>` keys of the dimensions a line of `scope` may write: enabled and used for its type. */
export function writableAnalyticsDimensionKeys(axes: AnalyticsAxisInfo[], scope: ItemAnalyticsScope): string[] {
  return axes
    .filter((axis) => dimensionWritable(axis, scope))
    .map((axis) => `${ANALYTICS_CSV_PREFIX}${axis.code}`);
}

/** A line's analytics values under their stored keys (`analytics_axis:<dimension id>` → value id). */
function analyticsValueKeys(values: ItemAnalyticsValue[]): Record<string, string> {
  return Object.fromEntries(values.map((value) => [analyticsAxisFieldKey(value.axis_id), value.category_id]));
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

function formatPlainValue(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.map((item) => String(item)).join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** The list of the catalog each classification axis reads. */
const CLASSIFICATION_CATALOG_LISTS: Record<NonNullable<FieldConfig['classificationAxis']>, AiPreviewClassificationCatalog> = {
  business: 'businessCriticalityLevels',
  cyber: 'cyberCriticalityLevels',
  confidentiality: 'dataClasses',
  recovery: 'recoveryWaves',
};

/** The options of one classification axis of the tenant's catalog. */
function classificationOptions(catalog: ClassificationCatalog, axis: NonNullable<FieldConfig['classificationAxis']>) {
  switch (axis) {
    case 'business': return catalog.businessCriticalityLevels;
    case 'cyber': return catalog.cyberCriticalityLevels;
    case 'confidentiality': return catalog.dataClasses;
    default: return catalog.recoveryWaves;
  }
}

function toJsonValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (value === undefined) return null;
  return value;
}

/** Type-aware equality, shared with the edit conflicts of the PATCH routes (`common/edit-conflicts.ts`). */
const sameValue = sameFieldValue;

function requireEntityType(value: unknown): AiBusinessRecordEntityType {
  const normalized = String(value || '').trim() as AiBusinessRecordEntityType;
  if (!AI_BUSINESS_RECORD_ENTITY_TYPES.includes(normalized)) {
    throw new BadRequestException('Unsupported business record entity type.');
  }
  return normalized;
}

/**
 * Reads the technology instruction `from_catalog` (true or false) out of the given fields and
 * removes it, so it never reaches normalization or the write. Absent means "the catalog first".
 */
/**
 * `catalog_entry`: attach the hand-typed technology named `name` to the product proposed for it, or
 * to an entry of the catalog, as its page does. An instruction to the preparation, like `from_catalog`.
 */
function takeCatalogEntry(fields: Record<string, unknown>): string | null {
  const key = Object.keys(fields).find((name) => normalizeFieldKey(name) === 'catalog_entry');
  if (!key) return null;
  const value = String(fields[key] ?? '').trim();
  delete fields[key];
  return value || null;
}

function takeFromCatalogFlag(fields: Record<string, unknown>): boolean | undefined {
  const key = Object.keys(fields).find((name) => normalizeFieldKey(name) === 'from_catalog');
  if (!key) return undefined;
  const value = fields[key];
  delete fields[key];
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  throw new BadRequestException('from_catalog must be true or false.');
}

/**
 * Reads `cve_name` ({ vendor, product }) out of the given fields and removes it: the name published
 * on CVE.org a technology is created from. It is checked against the published names before the card.
 */
function takeCveName(fields: Record<string, unknown>): { vendor: string; product: string } | undefined {
  const key = Object.keys(fields).find((name) => normalizeFieldKey(name) === 'cve_name');
  if (!key) return undefined;
  const value = fields[key] as { vendor?: unknown; product?: unknown } | null | undefined;
  delete fields[key];
  if (value == null) return undefined;
  const vendor = typeof value.vendor === 'string' ? value.vendor.trim() : '';
  const product = typeof value.product === 'string' ? value.product.trim() : '';
  if (!vendor || !product) throw new BadRequestException('cve_name needs the `vendor` and the `product` search_cve_names returns.');
  return { vendor, product };
}

/** What the model reads when a technology of this workspace already carries the CVE.org name, or has it as its own name. */
function carriedCveNameMessage(product: string, technology: CveNameTechnology): string {
  return `The CVE.org name "${product}" leads to a ${technology.kind} already in this workspace: ${technology.reference}, named "${technology.name}". Give this reference and offer to open it. Prepare no creation.`;
}

/**
 * What the model reads when this workspace already holds the catalog entry. The reference and the
 * current name are the technology `notAdopted` resolved by catalog key.
 */
function adoptedCatalogTechnologyMessage(catalogName: string, reference: string, currentName: string): string {
  return `"${catalogName}" from the ${PRODUCT_NAME} catalog is already in this workspace: ${reference}, currently named "${currentName}". Tell the person this technology already exists, give this reference and the current name, and offer to open it or to change it. Prepare no creation and no second adoption.`;
}

@Injectable()
export class AiBusinessRecordMutationSupportService {
  constructor(
    private readonly applications: ApplicationsService,
    private readonly assets: AssetsService,
    private readonly budgetLines: BudgetLinesService,
    private readonly connections: ConnectionsService,
    private readonly contracts: ContractsService,
    private readonly interfaces: InterfacesService,
    private readonly itOpsSettings: ItOpsSettingsService,
    private readonly portfolioProjects: PortfolioProjectsService,
    private readonly portfolioRequests: PortfolioRequestsService,
    private readonly taskSupport: AiTaskMutationSupportService,
    private readonly incidents: IncidentsService,
    private readonly technologies: TechnologiesService,
    private readonly technologyCatalog: TechnologyCatalogService,
    @Optional() private readonly operatingSystems?: OperatingSystemService,
    @Optional() private readonly policy?: AiPolicyService,
    @Optional() private readonly cveNames?: CveNamesService,
    @Optional() private readonly knownProducts?: KnownProductsService,
  ) {}

  getBusinessResource(entityType: unknown): string {
    return getAiBusinessRecordBusinessResource(entityType);
  }

  getWritableFieldDescriptions(
    entityTypes: readonly AiBusinessRecordEntityType[] = AI_BUSINESS_RECORD_ENTITY_TYPES,
    mode: 'create' | 'update' = 'create',
  ): string[] {
    return entityTypes.map((entityType) => {
      const fields = Object.entries(ENTITY_CONFIG[entityType].fields)
        .filter(([, field]) => mode === 'create' || !field.createOnly)
        .map(([name]) => name);
      // The tenant's other analytics dimensions (listed per tenant in the prompt context).
      if (isBudgetLineEntity(entityType)) fields.push(`${ANALYTICS_CSV_PREFIX}<dimension code>`, 'analytics_value');
      return `${entityType}: ${fields.join(', ')}`;
    });
  }

  private getConfig(entityType: AiBusinessRecordEntityType): EntityConfig {
    return ENTITY_CONFIG[entityType];
  }

  private getFieldConfig(entityType: AiBusinessRecordEntityType, rawField: string): { name: string; config: FieldConfig } | null {
    const normalized = normalizeFieldKey(rawField);
    const fields = this.getConfig(entityType).fields;
    if (fields[normalized]) return { name: normalized, config: fields[normalized] };
    for (const [name, config] of Object.entries(fields)) {
      if ((config.aliases || []).some((alias) => normalizeFieldKey(alias) === normalized)) {
        return { name, config };
      }
    }
    return null;
  }

  private normalizeNullableInput(value: unknown, field: FieldConfig): { empty: boolean; value: unknown } {
    if (value == null) return { empty: true, value: null };
    if (typeof value === 'string' && value.trim() === '') return { empty: true, value: null };
    if (Array.isArray(value) && value.length === 0 && field.nullable) return { empty: true, value: null };
    return { empty: false, value };
  }

  private async normalizeFieldValue(
    context: AiExecutionContextWithManager,
    entityType: AiBusinessRecordEntityType,
    fieldName: string,
    field: FieldConfig,
    rawValue: unknown,
    fieldsSoFar: Record<string, unknown>,
    catalog?: ClassificationCatalog,
    existing?: Record<string, unknown> | null,
  ): Promise<{ value: unknown; displayValue: string | null }> {
    // The contract of a line and the process of an interface are named to their readers only: setting
    // or clearing one, whose card shows the value before and after, needs that read, as on the screens.
    const linked = field.kind === 'relation' ? field.relationTarget : undefined;
    if ((linked === 'contracts' || linked === 'business_processes')
      && !(await loadLinkedReads(context.manager, context.userId, context.tenantId))[linked]) throw linkedModuleNotReadable(linked);
    const nullable = this.normalizeNullableInput(rawValue, field);
    if (nullable.empty) {
      if (field.nullable) return { value: null, displayValue: null };
      throw new BadRequestException(`${field.label} cannot be empty.`);
    }

    if (field.kind === 'relation') {
      if (entityType === 'connections' && fieldName === 'servers') {
        const values = Array.isArray(rawValue) ? rawValue : [rawValue];
        const refs = [];
        for (const value of values) {
          const resolved = await this.resolveRelation(context, field.relationTarget!, value, field.label, fieldsSoFar);
          if (resolved) refs.push(resolved);
        }
        return {
          value: refs.map((ref) => ref.id),
          displayValue: refs.map((ref) => ref.label).join(', '),
        };
      }
      if (entityType === 'interfaces' && fieldName === 'middleware_application_ids') {
        const values = Array.isArray(rawValue) ? rawValue : [rawValue];
        const refs = [];
        for (const value of values) {
          const resolved = await this.resolveRelation(context, 'applications', value, field.label, fieldsSoFar);
          if (resolved) refs.push(resolved);
        }
        return {
          value: refs.map((ref) => ref.id),
          displayValue: refs.map((ref) => ref.label).join(', '),
        };
      }
      if (MEMBER_PARENT_FIELDS[field.relationTarget!]) return this.normalizeMemberRelation(context, field, rawValue, fieldsSoFar, existing);
      const relation = await this.resolveRelation(context, field.relationTarget!, rawValue, field.label, fieldsSoFar);
      if (!relation && !field.nullable) throw new BadRequestException(`${field.label} cannot be empty.`);
      if (field.relationTarget === 'cost_centers' && relation && relation.id !== (existing?.[fieldName] ?? null)) {
        // A new assignment names an enabled node; the stored one is kept as it is. A line takes a
        // cost center only (spec §2.3); a contract takes a group or a cost center (spec §3.3).
        if (entityType !== 'contracts' && relation.row.kind !== 'cost_center') throw new BadRequestException('Choose a cost center, not a group.');
        if (!isActiveAt(relation.row.disabled_at as any)) throw new BadRequestException('This cost center is disabled.');
      }
      return { value: relation?.id ?? null, displayValue: relation?.label ?? null };
    }

    if (field.kind === 'boolean') {
      return this.normalizeBoolean(rawValue, field);
    }
    if (field.kind === 'integer') {
      const parsed = Number(rawValue);
      const maximum = field.maximum ?? 2147483647;
      if (!Number.isInteger(parsed) || parsed > maximum || (field.minimum !== undefined && parsed < field.minimum)) {
        throw new BadRequestException(`${field.label} must be an integer${field.minimum !== undefined ? ` from ${field.minimum} to ${maximum}` : ''}.`);
      }
      return { value: parsed, displayValue: String(parsed) };
    }
    if (field.kind === 'non_negative_decimal' || field.kind === 'percent') {
      const parsed = Number(rawValue);
      if (!Number.isFinite(parsed) || parsed < 0) throw new BadRequestException(`${field.label} must be a non-negative number.`);
      if (field.kind === 'percent' && parsed > 100) throw new BadRequestException(`${field.label} must be between 0 and 100.`);
      return { value: parsed, displayValue: String(parsed) };
    }
    if (field.kind === 'date_time') {
      // ISO 8601 with an explicit offset: the model converts a said time into the person's
      // `time_zone` and says which instant it means; a bare day would be ambiguous.
      const text = String(rawValue).trim();
      const withZone = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(text);
      const parsed = new Date(text);
      if (!withZone || Number.isNaN(parsed.getTime())) {
        throw new BadRequestException(`${field.label} must be an ISO date-time with a time zone, for example 2026-10-28T15:00:00+01:00.`);
      }
      return { value: parsed.toISOString(), displayValue: parsed.toISOString() };
    }
    if (field.kind === 'date' && entityType === 'budget_lines' && (fieldName === 'disabled_at' || fieldName === 'effective_end')) {
      // A bare day is stored at 12:00 UTC, like the CSV import, so it reads the same day everywhere.
      let parsed: Date | null;
      try {
        parsed = parseEndOfValidityInput(rawValue);
      } catch {
        throw new BadRequestException(`${field.label} must be a valid date (YYYY-MM-DD) or datetime.`);
      }
      const value = parsed ? parsed.toISOString() : null;
      return { value, displayValue: value ? value.slice(0, 10) : null };
    }
    if (field.kind === 'date' && entityType === 'projects' && (PROJECT_DAY_FIELDS as readonly string[]).includes(fieldName)) {
      // The write's own reading (`projectDayOf`): a day that does not exist is refused here, and a
      // date-time shows the day the project will hold.
      const day = projectDayOf(rawValue, fieldName as ProjectDayField);
      return { value: day, displayValue: day };
    }
    if (field.kind === 'date') {
      const text = String(rawValue).trim();
      const parsed = new Date(text);
      if (Number.isNaN(parsed.getTime())) throw new BadRequestException(`${field.label} must be a valid date or datetime.`);
      return { value: text, displayValue: text };
    }
    if (field.kind === 'enum') {
      const normalized = String(rawValue).trim().toLowerCase();
      if (!(field.enumValues || []).includes(normalized)) {
        throw new BadRequestException(`${field.label} must be one of ${(field.enumValues || []).join(', ')}.`);
      }
      return { value: normalized, displayValue: normalized };
    }
    if (field.kind === 'application_category') {
      // Rule P7: a retired category only on the application that holds it. The card shows the
      // code: the frontend names it from the tenant's list in the person's language.
      const option = await this.itOpsSettings.resolveApplicationCategoryOption(context.tenantId, rawValue, {
        manager: context.manager,
        current: existing?.[fieldName] == null ? null : String(existing[fieldName]),
      });
      return { value: option.code, displayValue: option.code };
    }
    if (field.kind === 'it_catalog') {
      // The tenant's own list, with the labels the app shows for a shipped value in every
      // language: the code or an exact label is accepted. A retired value is refused unless it is
      // the one the record already holds, as the screen hides it (rule P7). An ambiguous label is refused.
      const settings = withShippedLabels(await this.itOpsSettings.getSettings(context.tenantId, { manager: context.manager }));
      const options = field.itCatalog
        ? settings[field.itCatalog] as Array<{ code: string; label: string; deprecated?: boolean }>
        : [];
      const current = existing?.[fieldName] == null ? null : String(existing[fieldName]);
      const option = findCatalogOption(rawValue, options, current, true);
      if (!option) {
        const offered = options.filter((item) => !item.deprecated || item.code === current).slice(0, 10);
        const allowed = offered.map((item) => item.label || item.code).join(', ');
        const retired = findCatalogOption(rawValue, options);
        const name = retired ? retired.label || retired.code : String(rawValue).trim();
        const what = field.label.toLowerCase();
        throw catalogValueRefusal(
          { value: name, allowed, retired: !!retired, valueCode: retired?.code, list: field.itCatalog },
          retired
            ? `The ${what} "${name}" is retired: only a record that already holds it keeps it. Valid values: ${allowed}.`
            : `Unknown ${what} "${name}". Valid values: ${allowed}.`,
          undefined,
          { what, list: field.itCatalog, retired: !!retired, value: name, valueCode: retired?.code, offered: offered.map(({ code, label }) => ({ code, label })) },
        );
      }
      // The card shows the code: the frontend names it from the same list in the person's language.
      return { value: option.code, displayValue: option.code };
    }
    if (field.kind === 'it_catalog_list') {
      // A list of the tenant's catalog (the access methods of an application): each value by its
      // code or an exact label in any language the app shows; an unknown value is refused with the
      // list of the values allowed, a retired one unless the record already holds it (rule P7).
      const settings = withShippedLabels(await this.itOpsSettings.getSettings(context.tenantId, { manager: context.manager }));
      const options = field.itCatalog ? settings[field.itCatalog] as Array<{ code: string; label: string; deprecated?: boolean }> : [];
      const values = Array.isArray(rawValue) ? rawValue : String(rawValue).split(',');
      const codes = resolveOfferedCatalogCodes(values, options, {
        held: Array.isArray(existing?.[fieldName]) ? existing?.[fieldName] : [],
        what: field.label.toLowerCase().replace(/s$/, ''),
        list: field.itCatalog,
      });
      // The card shows the codes: the frontend names them from the same list in the person's language.
      return { value: codes, displayValue: codes.join(', ') };
    }
    if (field.kind === 'incident_category') {
      const settings = await this.itOpsSettings.getSettings(context.tenantId, { manager: context.manager });
      const current = existing?.[fieldName] == null ? null : String(existing[fieldName]);
      // A deprecated category is refused unless it is the one the incident already holds; the
      // refusal lists only the categories a new value may take, as the screen's selector does.
      const option = findCatalogOption(rawValue, settings.incidentCategories, current, true);
      if (!option) {
        const offered = settings.incidentCategories.filter((item) => !item.deprecated || item.code === current);
        const allowed = offered.map((item) => item.label || item.code).join(', ');
        const typed = String(rawValue).trim();
        const retired = findCatalogOption(rawValue, settings.incidentCategories);
        // Plaid reads the categories by their names in the person's language (`catalogRefusalForModel`).
        throw Object.assign(new BadRequestException(`Unknown incident category "${typed}". Valid incident categories: ${allowed}.`), {
          catalogRefusal: {
            what: 'incident category', list: 'incidentCategories', retired: !!retired,
            value: retired ? retired.label || retired.code : typed, valueCode: retired?.code,
            offered: offered.map(({ code, label }) => ({ code, label })),
          } satisfies CatalogRefusalDetail,
        });
      }
      // The card names the category from the tenant's own list in the person's language: keep the code.
      return { value: option.code, displayValue: option.code };
    }
    if (field.kind === 'application_classification') {
      if (!catalog || !field.classificationAxis) throw new BadRequestException('Application classification catalog is unavailable.');
      const options = classificationOptions(catalog, field.classificationAxis);
      const value = resolveClassificationOption(rawValue, options, existing?.[fieldName] as string | null | undefined);
      const option = options.find((item) => item.code === value);
      return { value, displayValue: option?.label ?? value };
    }
    if (field.kind === 'array_text') {
      const values = Array.isArray(rawValue)
        ? rawValue
        : String(rawValue).split(',').map((part) => part.trim()).filter(Boolean);
      const normalized = values.map((item) => String(item).trim()).filter(Boolean);
      return { value: normalized, displayValue: normalized.join(', ') };
    }
    if (field.kind === 'json') {
      if (typeof rawValue === 'string') {
        try {
          const parsed = JSON.parse(rawValue);
          return { value: parsed, displayValue: JSON.stringify(parsed) };
        } catch {
          throw new BadRequestException(`${field.label} must be valid JSON.`);
        }
      }
      if (typeof rawValue !== 'object') throw new BadRequestException(`${field.label} must be an object or array.`);
      return { value: rawValue, displayValue: JSON.stringify(rawValue) };
    }

    let text = String(rawValue).trim();
    if (field.maxLength !== undefined && text.length > field.maxLength) {
      throw new BadRequestException(`${field.label} must be ${field.maxLength} characters or fewer.`);
    }
    if (field.kind === 'upper3') {
      text = text.toUpperCase();
      if (text.length !== 3) throw new BadRequestException(`${field.label} must be 3 letters.`);
    }
    if (entityType === 'assets' && fieldName === 'operating_system' && this.operatingSystems) {
      // The card shows what the server will hold ("Debian 12 (Bookworm)" for "Debian 12"): the
      // preview of the resolution the write runs (`OperatingSystemService.resolve`, with create),
      // writing nothing. The write still resolves the text as typed.
      const shown = await this.operatingSystems.preview(context.manager, context.tenantId, text);
      return { value: text, displayValue: shown?.label ?? text };
    }
    return { value: text, displayValue: text };
  }

  private normalizeBoolean(value: unknown, field: FieldConfig): { value: boolean; displayValue: string } {
    if (typeof value === 'boolean') return { value, displayValue: value ? 'Yes' : 'No' };
    const normalized = String(value).trim().toLowerCase();
    if (['true', 'yes', 'y', '1'].includes(normalized)) return { value: true, displayValue: 'Yes' };
    if (['false', 'no', 'n', '0'].includes(normalized)) return { value: false, displayValue: 'No' };
    throw new BadRequestException(`${field.label} must be true or false.`);
  }

  /**
   * The nature of a budget line being written: `nature` on create, the stored line's on update.
   * A change of nature is the budget screen's action, refused here before any preview.
   */
  private lineNatureForWrite(
    rawFields: Record<string, unknown>,
    mode: 'create' | 'update',
    existing?: Record<string, unknown> | null,
  ): BudgetNature {
    const rawNature = Object.entries(rawFields).find(([name]) => normalizeFieldKey(name) === 'nature');
    if (mode === 'update') {
      if (rawNature) {
        throw new BadRequestException('The nature of a budget line cannot be changed here: change the line type in the budget screen.');
      }
      const nature = lineNatureOf(existing);
      if (!nature) throw new BadRequestException('The budget line nature could not be read.');
      return nature;
    }
    const value = rawNature ? String(rawNature[1] ?? '').trim().toLowerCase() : '';
    if (value !== 'opex' && value !== 'capex') {
      throw new BadRequestException('nature is required to create a budget line: opex or capex.');
    }
    return value;
  }

  /**
   * The status rules of the incident screen, checked before any preview: an incident is created
   * open or in progress and it only moves forward. Cancelling and lifting the confidentiality are
   * separate administrator actions, so the field path names their tools. The service
   * checks again at apply.
   */
  private assertIncidentTransition(
    fields: Record<string, unknown>,
    mode: 'create' | 'update',
    existing?: Record<string, unknown> | null,
  ): void {
    const status = fields.status as string | undefined;
    if (status !== undefined) {
      if (status === 'cancelled') {
        throw new BadRequestException('Cancelling an incident needs a register administrator: use `change_incident_state`.');
      }
      if (mode === 'create') {
        if (status !== 'open' && status !== 'in_progress') {
          throw new BadRequestException('An incident is created open or in progress. Create it open, then move it forward so the step stays visible.');
        }
      } else {
        const current = String(existing?.status ?? '');
        if (current
          && INCIDENT_STATUS_RANK[status as keyof typeof INCIDENT_STATUS_RANK]
            < INCIDENT_STATUS_RANK[current as keyof typeof INCIDENT_STATUS_RANK]) {
          throw new BadRequestException('Status cannot move backwards: reopening an incident needs a register administrator (`change_incident_state`).');
        }
      }
    }
    if (mode === 'update' && fields.confidential === false && existing?.confidential === true) {
      throw new BadRequestException('Lifting the confidentiality needs a register administrator: use `set_incident_confidentiality`.');
    }
  }

  private async normalizeFields(
    context: AiExecutionContextWithManager,
    entityType: AiBusinessRecordEntityType,
    rawFields: Record<string, unknown>,
    mode: 'create' | 'update',
    existing?: Record<string, unknown> | null,
  ): Promise<NormalizedFields> {
    const config = this.getConfig(entityType);
    const fields: Record<string, unknown> = {};
    const displayValues: Record<string, string | null> = {};
    const fieldLabels: Record<string, string> = {};
    const catalog = ['applications', 'interfaces', 'connections'].includes(entityType)
      ? await this.itOpsSettings.getClassificationCatalog(context.tenantId, { manager: context.manager })
      : undefined;

    // A budget line also writes its analytics dimensions (the tenant's, loaded once when named).
    // Its nature is given on create and read from the stored line on update; a change of nature
    // is the budget screen's action, refused here before any preview.
    const isLine = isBudgetLineEntity(entityType);
    const nature: BudgetNature | null = isLine ? this.lineNatureForWrite(rawFields, mode, existing) : null;
    const scope: ItemAnalyticsScope | null = nature;
    let axes: AnalyticsAxisInfo[] | null = null;
    const tenantAxes = async () => (axes ??= await loadAnalyticsAxes(context.manager, context.tenantId));

    for (const [rawName, rawValue] of this.parentsBeforeMembers(entityType, rawFields)) {
      if (rawValue === undefined) continue;
      if (softwareKindOf(entityType)) {
        // A utility has no attachment and no hosting: those are fields it does not have, as any unknown one.
        const refused = Object.entries(TECHNOLOGY_REFUSED_FIELDS)
          .find(([name]) => normalizeFieldKey(name) === normalizeFieldKey(rawName));
        if (refused && (entityType === 'technologies' || UTILITY_REFUSED_FIELDS.has(refused[0]))) throw new BadRequestException(refused[1]);
      }
      const match = scope && rawName === 'analytics_value'
        ? await this.resolveUnqualifiedValue(context, await tenantAxes(), rawValue, scope)
        : null;
      const axis = match?.axis ?? (scope ? await this.dimensionOfField(rawName, tenantAxes) : undefined);
      if (scope && (axis === null || (axis === undefined && isDimensionlessValueField(rawName)))) {
        // A value without its dimension, or on a dimension the workspace does not have: Kad asks which one.
        throw new BadRequestException(
          `${rawName} names no analytics dimension of this workspace: a line's value goes under the key of its dimension, analytics:<code>. `
          + analyticsDimensionChoiceText(await tenantAxes()),
        );
      }
      let resolved: { name: string; config: FieldConfig } | null;
      if (axis === undefined || axis === null) {
        resolved = this.getFieldConfig(entityType, rawName);
      } else {
        resolved = {
          name: analyticsAxisFieldKey(axis.id),
          config: { label: axis.name, kind: 'relation', nullable: true, relationTarget: 'analytics_categories' },
        };
      }
      if (!resolved) {
        const writable = Object.keys(config.fields);
        if (scope) writable.push(...writableAnalyticsDimensionKeys(await tenantAxes(), scope));
        throw new BadRequestException(`${rawName} is not writable for ${config.labelPlural}. Writable fields: ${writable.join(', ')}.`);
      }
      // An interface's route has its own card (`change_interface_route`), which says what the change removes: the whole
      // request is refused, as a refused field is.
      if (mode === 'update' && entityType === 'interfaces' && INTERFACE_ROUTE_FIELDS.has(resolved.name)) {
        throw new BadRequestException(INTERFACE_ROUTE_FIELDS_MESSAGE);
      }
      if (Object.prototype.hasOwnProperty.call(fields, resolved.name)) {
        const shown = axis ? `${ANALYTICS_CSV_PREFIX}${axis.code}` : resolved.name;
        throw new BadRequestException(`Field ${shown} was provided more than once.`);
      }
      if (mode === 'update' && resolved.config.createOnly) {
        throw new BadRequestException(resolved.config.createOnly);
      }
      if (isLine && resolved.name === 'contract_id' && nature === 'capex') {
        throw new BadRequestException('A contract cannot be written on a CAPEX line: link the contract from the line\'s Relations tab instead.');
      }
      let normalized: { value: unknown; displayValue: string | null };
      let label = resolved.config.label;
      if (scope && axis && isAnalyticsDimensionField(resolved.name)) {
        // Every dimension of a line takes the gate's rules and shows the dimension's name.
        const currentId = (existing?.[resolved.name] as string | null | undefined) ?? null;
        const dimension = await this.normalizeDimensionValue(context, scope, axis, rawValue, currentId, match?.value);
        // A dimension the line may not change passes its current value as a no-op: nothing to create.
        if (dimension.locked && mode === 'create') continue;
        // The write gate's rule: a required dimension cannot lose the value the line holds.
        if (mode === 'update' && dimension.value === null && currentId && axisRequiredFor(axis, scope)) {
          throw new BadRequestException(requiredDimensionMessage(axis));
        }
        normalized = dimension;
      } else {
        normalized = await this.normalizeFieldValue(context, entityType, resolved.name, resolved.config, rawValue, fields, catalog, existing);
      }
      if (entityType === 'applications' && resolved.name === 'all_companies' && normalized.value === false && existing?.all_companies !== false) {
        throw new BadRequestException(WHOLE_GROUP_CLEARED_MESSAGE);
      }
      fields[resolved.name] = normalized.value;
      displayValues[resolved.name] = normalized.displayValue;
      fieldLabels[resolved.name] = label;
    }

    if (isLine && Object.prototype.hasOwnProperty.call(fields, 'effective_end')) {
      // Deprecated alias: fills an empty end of validity, never overrides a given one, never clears it.
      const legacyValue = fields.effective_end;
      const legacyDisplay = displayValues.effective_end;
      delete fields.effective_end;
      delete displayValues.effective_end;
      delete fieldLabels.effective_end;
      if (legacyValue != null && (fields.disabled_at == null || fields.disabled_at === '')) {
        fields.disabled_at = legacyValue;
        displayValues.disabled_at = legacyDisplay;
        fieldLabels.disabled_at = config.fields.disabled_at.label;
      }
    }

    if (Object.keys(fields).length === 0) {
      throw new BadRequestException('At least one writable field is required.');
    }
    if (entityType === 'requests' || entityType === 'projects') {
      await this.settlePortfolioMembership(context, entityType, fields, displayValues, fieldLabels, existing);
    }
    if (entityType === 'incidents') {
      this.assertIncidentTransition(fields, mode, existing);
    }
    if (entityType === 'projects' && ('deadline' in fields || 'not_before' in fields)) {
      // The write's rule (`assertProjectScheduleDates`), told at preview: a date sent alone is
      // compared with the other one stored.
      const resulting = (field: string) => (field in fields ? fields[field] : existing?.[field] ?? null);
      assertProjectScheduleDates({ deadline: resulting('deadline'), not_before: resulting('not_before') });
    }
    const dateOrder = entityType === 'projects' ? PLANNED_DATES : entityType === 'incidents' ? INCIDENT_DATES : null;
    if (dateOrder) assertDateOrder(dateOrder, { ...existing, ...fields }, existing);
    if (mode === 'create') {
      for (const [name, field] of Object.entries(config.fields)) {
        if (!field.requiredOnCreate) continue;
        const value = fields[name];
        if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) {
          throw new BadRequestException(`${field.label} is required for ${config.labelSingular} creation.`);
        }
      }
      if (scope) {
        // A new line needs a value on each dimension required for its type (the write gate checks again).
        const lineAxes = await tenantAxes();
        // A dimension the line's linked fields fill counts, as the write gate fills it before its checks.
        const filled = (await this.budgetLineLinkedValues(context, fields, displayValues, null))?.fill.values ?? {};
        const values = new Map(lineAxes.map((axis) => [
          axis.id,
          (fields[analyticsAxisFieldKey(axis.id)] as string | null | undefined) ?? filled[axis.id] ?? null,
        ]));
        const [missing] = missingRequiredDimensions(lineAxes, values, scope);
        if (missing) {
          throw new BadRequestException(`${missing.name} is required for ${config.labelSingular} creation.`);
        }
      }
      if (entityType === 'connections') assertConnectionEnds(fields);
      if (entityType === 'projects' && fields.origin === 'standard') {
        throw new BadRequestException('Standard projects must be created by converting an approved request. Use origin fast_track or legacy.');
      }
    }
    return { fields, displayValues, fieldLabels };
  }

  /**
   * The dimension a line field names: `analytics:<code>` (code matched case-insensitively,
   * read before `normalizeFieldKey`, which would rewrite a `-` of the code) or the stored
   * `analytics_axis:<dimension id>`. undefined when the field is no dimension key, null
   * when its code names no dimension of the tenant. A stored key whose dimension was deleted
   * since (an undo) is refused as such.
   */
  private async dimensionOfField(
    rawName: string,
    tenantAxes: () => Promise<AnalyticsAxisInfo[]>,
  ): Promise<AnalyticsAxisInfo | null | undefined> {
    const name = String(rawName ?? '').trim();
    const lower = name.toLowerCase();
    if (lower.startsWith(ANALYTICS_CSV_PREFIX)) {
      const code = lower.slice(ANALYTICS_CSV_PREFIX.length).trim();
      return (await tenantAxes()).find((axis) => axis.code.toLowerCase() === code) ?? null;
    }
    if (lower.startsWith(ANALYTICS_AXIS_FIELD_PREFIX)) {
      const id = lower.slice(ANALYTICS_AXIS_FIELD_PREFIX.length).trim();
      const axis = (await tenantAxes()).find((candidate) => candidate.id.toLowerCase() === id);
      if (!axis) throw new BadRequestException('This dimension no longer exists.');
      return axis;
    }
    return undefined;
  }

  /**
   * A line's value on one dimension: by name (case-insensitive) or
   * id, looked up within that dimension only; empty clears it. The write gate's rules, checked
   * at preview (the gate checks again at apply): a dimension that is disabled or used for the
   * other line type only passes the line's current value (`locked`); a disabled value or one
   * used for the other line type only when it is the line's current value.
   */
  private async normalizeDimensionValue(
    context: AiExecutionContextWithManager,
    scope: ItemAnalyticsScope,
    axis: AnalyticsAxisInfo,
    rawValue: unknown,
    currentId: string | null,
    matched?: DimensionValue,
  ): Promise<{ value: string | null; displayValue: string | null; locked: boolean }> {
    const ref = Array.isArray(rawValue) && rawValue.length === 0 ? null : textOrNull(rawValue);
    const value = matched ?? (ref ? await this.findDimensionValue(context, axis.id, ref) : null);
    const writable = dimensionWritable(axis, scope);
    if (ref && !value) {
      throw new BadRequestException(writable ? `"${ref}" is not a value of ${analyticsAxisPhrase(axis)}.` : lockedDimensionMessage(axis, scope));
    }
    const id = value?.id ?? null;
    const current = sameValue(id, currentId);
    if (!writable && !current) throw new BadRequestException(lockedDimensionMessage(axis, scope));
    if (value && !current) {
      if (!isValueActive(value)) throw new BadRequestException(DISABLED_VALUE_MESSAGE);
      if (!valueAppliesTo(value, scope)) throw new BadRequestException(notApplicableValueMessage(value, scope));
    }
    return { value: id, displayValue: value?.name ?? null, locked: !writable };
  }

  /**
   * Resolve a name the person gave without a dimension against the budget picker, including
   * unused values. Bulk selections may span both natures. The normal preview still checks
   * the chosen value for each line and stores the same ids as an explicit assignment.
   */
  async resolveUnqualifiedValue(
    context: AiExecutionContextWithManager,
    axes: AnalyticsAxisInfo[],
    value: unknown,
    scope?: ItemAnalyticsScope,
  ): Promise<{ axis: AnalyticsAxisInfo; value: DimensionValue }> {
    const offered = axes.filter((axis) => axis.status === 'enabled' && (!scope || axisAppliesTo(axis, scope)));
    const name = typeof value === 'string' ? value.trim() : '';
    if (!offered.length && scope && axes.some((axis) => axis.status === 'enabled')) {
      throw new BadRequestException(`No enabled dimension applies to ${scope.toUpperCase()} lines in this workspace.`);
    }
    if (!name || !offered.length) throw new BadRequestException(analyticsDimensionChoiceText(offered));
    const rows: Array<DimensionValue & { axis_id: string }> = await context.manager.query(
      `SELECT axis_id, id, name, applies_to, status, disabled_at
         FROM analytics_categories
        WHERE tenant_id = $1 AND axis_id = ANY($2::uuid[]) AND lower(name) = lower($3)`,
      [context.tenantId, offered.map((axis) => axis.id), name],
    );
    const byAxis = new Map(rows
      .filter((row) => isValueActive(row) && (!scope || valueAppliesTo(row, scope)))
      .map((row) => [row.axis_id, row]));
    const matches = offered.filter((axis) => byAxis.has(axis.id));
    if (!matches.length) {
      const choices = scope ? await this.pickerChoices(context, offered, scope) : '';
      throw new BadRequestException(`No available value named "${name}" in the applicable dimensions of this workspace. This says nothing about the values held by a line.${choices}`);
    }
    if (matches.length > 1) {
      throw new BadRequestException(`"${name}" matches several dimensions. Ask the person which dimension before preparing a change: ${matches.map((axis) => axis.name).join(', ')}.`);
    }
    return { axis: matches[0], value: byAxis.get(matches[0].id)! };
  }

  /** Only report a complete picker. A list of values already used on lines would omit unused choices. */
  private async pickerChoices(
    context: AiExecutionContextWithManager,
    axes: AnalyticsAxisInfo[],
    scope: ItemAnalyticsScope,
  ): Promise<string> {
    const rows = await readAnalyticsChoices(context, this.policy, axes.map((axis) => axis.id), scope);
    if (rows === 'withheld') return ' The available choices could not be read.';
    const tooMany = ' Too many choices to list. Ask which dimension to look up.';
    if (rows === 'large') return tooMany;
    const choices = axes.map((axis) => ({
      dimension: axis.name,
      choices: rows.filter((row) => row.axis_id === axis.id).map((row) => row.name),
    }));
    const data = JSON.stringify(choices);
    if (data.length > 1500) return tooMany;
    return ` All allowed choices for ${scope.toUpperCase()} (not current assignments): ${data}`;
  }

  /** The value of one dimension named by `ref` (its id, or its name, unique within the dimension); also Kad's change in bulk. */
  async findDimensionValue(
    context: AiExecutionContextWithManager,
    axisId: string,
    ref: string,
  ): Promise<DimensionValue | null> {
    const rows: DimensionValue[] = await context.manager.query(
      `SELECT c.id::text AS id, c.name, c.applies_to, c.status::text AS status, c.disabled_at
         FROM analytics_categories c
        WHERE c.tenant_id = $1 AND c.axis_id = $2
          AND (${isUuid(ref) ? 'c.id = $3 OR ' : ''}LOWER(c.name) = LOWER($3::text))
        ORDER BY c.name
        LIMIT 2`,
      [context.tenantId, axisId, ref],
    );
    return rows.find((row) => row.id.toLowerCase() === ref.toLowerCase()) ?? rows[0] ?? null;
  }

  /**
   * A request's or a project's fields, the category and the company before the stream and the
   * department, which are looked up in them (lot I7a of 26.12.1). The others keep their order.
   */
  private parentsBeforeMembers(entityType: AiBusinessRecordEntityType, rawFields: Record<string, unknown>): Array<[string, unknown]> {
    const entries = Object.entries(rawFields);
    if (entityType !== 'requests' && entityType !== 'projects') return entries;
    const member = (rawName: string) => {
      const target = this.getFieldConfig(entityType, rawName)?.config.relationTarget;
      return !!target && !!MEMBER_PARENT_FIELDS[target];
    };
    return [...entries.filter(([name]) => !member(name)), ...entries.filter(([name]) => member(name))];
  }

  /**
   * A stream or a department named by Kad (P12 of 26.12.1): a name several records share is looked up
   * in the parent the write leaves on the record (the one it gives, else the stored one); with no
   * parent, or none of them there, Kad is told the parents that have one (`pickMemberByParent`).
   */
  private async normalizeMemberRelation(
    context: AiExecutionContextWithManager,
    field: FieldConfig,
    rawValue: unknown,
    fieldsSoFar: Record<string, unknown>,
    existing?: Record<string, unknown> | null,
  ): Promise<{ value: unknown; displayValue: string | null }> {
    const ref = textOrNull(rawValue);
    if (!ref) return { value: null, displayValue: null };
    const target = field.relationTarget!;
    const { kind, parent } = MEMBER_PARENT_FIELDS[target]!;
    const rows = await this.queryReferenceCandidates(context, target, ref);
    const parentId = Object.prototype.hasOwnProperty.call(fieldsSoFar, parent) ? fieldsSoFar[parent] : existing?.[parent];
    // A name no record has: the refusal names the ones the record's parent offers.
    if (rows.length === 0) return memberNotFound(context.manager, kind, ref, textOrNull(parentId), context.tenantId);
    const exact = rows.filter((row) => String(row.id).toLowerCase() === ref.toLowerCase());
    const row = exact.length === 1
      ? exact[0]
      : await pickMemberByParent(context.manager, kind, rows, ref, textOrNull(parentId), context.tenantId);
    const resolved = this.referenceFromRow(target, row);
    // A name other records share shows its parent on the card ("Ops (Infrastructure)").
    return { value: resolved.id, displayValue: await memberLabel(context.manager, kind, row as Record<string, unknown>, context.tenantId) };
  }

  /**
   * A request's or a project's pairs (`common/record-membership.ts`), before the card: a pair that
   * contradicts itself is refused, and the parent a child gives or the child a parent's change drops
   * joins the card, so that it shows everything the write changes.
   */
  private async settlePortfolioMembership(
    context: AiExecutionContextWithManager,
    entityType: 'requests' | 'projects',
    fields: Record<string, unknown>,
    displayValues: Record<string, string | null>,
    fieldLabels: Record<string, string>,
    existing?: Record<string, unknown> | null,
  ): Promise<void> {
    const values = await settleRecordMembership(context.manager, PORTFOLIO_PAIRS, givenMembership(PORTFOLIO_PAIRS, fields), existing ?? null, context.tenantId, { lock: false });
    const config = this.getConfig(entityType);
    for (const [key, value] of Object.entries(values)) {
      if (Object.prototype.hasOwnProperty.call(fields, key)) continue;
      const field = config.fields[key];
      fields[key] = value;
      fieldLabels[key] = field.label;
      displayValues[key] = value ? (await this.resolveRelation(context, field.relationTarget!, value, field.label, fields))?.label ?? null : null;
    }
  }

  private async resolveRelation(
    context: AiExecutionContextWithManager,
    target: RelationTarget,
    value: unknown,
    fieldLabel: string,
    fieldsSoFar: Record<string, unknown>,
  ): Promise<ResolvedReference | null> {
    const normalized = textOrNull(value);
    if (!normalized) return null;
    if (target === 'users') {
      const user = isUuid(normalized)
        ? await this.resolveUserById(context, normalized)
        : await this.taskSupport.resolveUserReference(context, normalized);
      return { id: user.id, ref: user.email, label: user.label, row: user as any };
    }
    if (target === 'location_sub_items') {
      return this.resolveLocationSubItem(context, normalized, fieldsSoFar.location_id);
    }
    try {
      return await this.resolveRecordReference(context, target as any, normalized);
    } catch (error) {
      if (error instanceof NotFoundException) throw new NotFoundException(`${fieldLabel} not found.`);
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
      WHERE u.tenant_id = $1 AND u.id = $2 AND u.status = 'enabled'
      LIMIT 1
      `,
      [context.tenantId, id],
    );
    if (!rows[0]) throw new NotFoundException('User not found.');
    return {
      id: String(rows[0].id),
      email: textOrNull(rows[0].email),
      label: String(rows[0].label || rows[0].email || rows[0].id),
    };
  }

  private async resolveLocationSubItem(
    context: AiExecutionContextWithManager,
    ref: string,
    locationId: unknown,
  ): Promise<ResolvedReference> {
    const normalized = textOrNull(ref);
    if (!normalized) throw new BadRequestException('Sub-location reference is required.');
    const params: unknown[] = [context.tenantId, normalized];
    let locationClause = '';
    if (locationId) {
      params.push(String(locationId));
      locationClause = ` AND si.location_id = $3`;
    }
    const rows = isUuid(normalized)
      ? await context.manager.query(
        `SELECT si.*, l.name AS location_name FROM location_sub_items si LEFT JOIN locations l ON l.id = si.location_id AND l.tenant_id = si.tenant_id WHERE si.tenant_id = $1 AND si.id = $2${locationClause} LIMIT 2`,
        params,
      )
      : await context.manager.query(
        `SELECT si.*, l.name AS location_name FROM location_sub_items si LEFT JOIN locations l ON l.id = si.location_id AND l.tenant_id = si.tenant_id WHERE si.tenant_id = $1 AND LOWER(si.name) = LOWER($2::text)${locationClause} ORDER BY si.name LIMIT 6`,
        params,
      );
    if (rows.length === 0) throw new NotFoundException('Sub-location not found.');
    if (rows.length > 1) throw new BadRequestException(`Multiple sub-locations matched "${normalized}". Use a UUID or set location_id first.`);
    return {
      id: String(rows[0].id),
      ref: textOrNull(rows[0].name),
      label: [rows[0].name, rows[0].location_name].map(textOrNull).filter(Boolean).join(' - '),
      row: rows[0],
    };
  }

  /**
   * The one record a uuid, business reference or exact name names, with the label the screens
   * show. Shared with the delete of a connection or an interface.
   */
  async resolveRecordReference(
    context: AiExecutionContextWithManager,
    entityType: RelationTarget,
    ref: string,
  ): Promise<ResolvedReference> {
    const normalized = textOrNull(ref);
    if (!normalized) throw new BadRequestException('Record reference is required.');
    const rows = await this.queryReferenceCandidates(context, entityType, normalized);
    if (rows.length === 0) {
      // A reference of another type of software says what the record is now.
      const softwareNumber = softwareKindOf(entityType) ? parseItemNumber(softwareNumberOf(normalized) ?? '') : null;
      if (softwareNumber) await assertSoftwareNotMoved(context.manager, context.tenantId, normalized.toUpperCase(), softwareNumber);
      throw new NotFoundException(`No ${this.referenceLabelPlural(entityType)} found matching "${normalized}".`);
    }
    if (rows.length > 1) {
      const labels = rows.map((row) => this.recordTitle(entityType, row)).join(', ');
      throw new BadRequestException(`Multiple ${this.referenceLabelPlural(entityType)} matched "${normalized}": ${labels}. Use a more specific reference.`);
    }
    return this.referenceFromRow(entityType, rows[0]);
  }

  private async queryReferenceCandidates(
    context: AiExecutionContextWithManager,
    entityType: RelationTarget,
    ref: string,
  ): Promise<Record<string, unknown>[]> {
    const uuid = isUuid(ref);
    const rawDigits = ref.match(/(?:^|[-\s])(\d+)$/)?.[1];
    const itemNumber = rawDigits == null ? 0 : (parseItemNumber(rawDigits) ?? -1);
    const { manager, tenantId } = context;
    // A contract, company, department or supplier named by its own reference (CTR-2, COMP-1, ...).
    const familyNumber = familyReferenceNumber(entityType, ref);
    switch (entityType) {
      case 'applications': {
        const accessScope = await resolveBusinessContributorScopeForUser({
          manager,
          userId: context.userId,
          tenantId,
        }, 'applications', 'reader');
        const params: unknown[] = [tenantId, ref];
        const accessScopeSql = accessScope
          ? (() => {
            params.push(accessScope.userId);
            return `AND ${applicationParticipantCondition('a', `$${params.length}`)}`;
          })()
          : '';
        return manager.query(
          `
          SELECT a.* FROM applications a
          WHERE a.tenant_id = $1
            AND (${uuid ? 'a.id = $2 OR ' : ''}LOWER(COALESCE(a.sequential_id, '')) = LOWER($2::text) OR LOWER(a.name) = LOWER($2::text))
            ${accessScopeSql}
          ORDER BY a.name LIMIT 6
          `,
          params,
        );
      }
      case 'assets':
        return manager.query(
          `
          SELECT * FROM assets
          WHERE tenant_id = $1
            AND (${uuid ? 'id = $2 OR ' : ''}LOWER(COALESCE(asset_reference, '')) = LOWER($2::text) OR LOWER(name) = LOWER($2::text) OR LOWER(COALESCE(hostname, '')) = LOWER($2::text) OR LOWER(COALESCE(fqdn, '')) = LOWER($2::text))
          ORDER BY name LIMIT 6
          `,
          [tenantId, ref],
        );
      case 'contracts':
        return manager.query(
          `SELECT * FROM contracts WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text) OR item_number = $3) ORDER BY name LIMIT 6`,
          [tenantId, ref, familyNumber],
        );
      case 'projects':
      case 'requests': {
        // A Business Contributor finds only the records of their participation scope, as they read
        // them: one outside it reads as missing (lot D11).
        const params: unknown[] = [tenantId, ref, Number.isInteger(itemNumber) ? itemNumber : -1];
        const scopeSql = await aiParticipationScopeSql(context, entityType, 'x', params);
        return manager.query(
          `
          SELECT x.* FROM ${entityType === 'projects' ? 'portfolio_projects' : 'portfolio_requests'} x
          WHERE x.tenant_id = $1
            AND (${uuid ? 'x.id = $2 OR ' : ''}LOWER(x.name) = LOWER($2::text) OR x.item_number = $3)
            ${scopeSql}
          ORDER BY x.item_number LIMIT 6
          `,
          params,
        );
      }
      case 'interfaces':
        return manager.query(
          `SELECT * FROM interfaces WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(interface_reference) = LOWER($2::text) OR LOWER(COALESCE(interface_id, '')) = LOWER($2::text) OR LOWER(name) = LOWER($2::text)) ORDER BY interface_reference LIMIT 6`,
          [tenantId, ref],
        );
      case 'connections':
        return manager.query(
          `SELECT * FROM connections WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(connection_reference) = LOWER($2::text) OR LOWER(name) = LOWER($2::text)) ORDER BY connection_reference LIMIT 6`,
          [tenantId, ref],
        );
      case 'incidents': {
        // The reference, the exact title, or the uuid, with the viewer's confidentiality rule: a
        // hidden incident matches nothing, as it does on the screen.
        const viewer = await resolveIncidentViewer(context.manager, context.userId, context.tenantId);
        const params: unknown[] = [tenantId, ref, Number.isInteger(itemNumber) ? itemNumber : -1];
        const visibility = incidentVisibilitySql('incident_row', viewer, params);
        return manager.query(
          `SELECT * FROM incidents incident_row
            WHERE incident_row.tenant_id = $1
              AND (${uuid ? 'incident_row.id = $2 OR ' : ''}LOWER(incident_row.title) = LOWER($2::text) OR incident_row.item_number = $3)
              ${visibility}
            ORDER BY incident_row.item_number LIMIT 6`,
          params,
        );
      }
      case 'technologies':
      case 'utilities':
        return manager.query(
          `SELECT * FROM technologies WHERE tenant_id = $1${kindAnd(null, [softwareKindOf(entityType)!])}
            AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text) OR item_number = $3)
          ORDER BY item_number LIMIT 6`,
          [tenantId, ref, Number.isInteger(itemNumber) ? itemNumber : -1],
        );
      case 'budget_lines': {
        // Both natures in one family (`spend/budget-nature.ts`): by id, native title, own number
        // (BL-n or a bare number) or legacy number (OPX-n, CPX-n). Each row keeps its nature.
        const number = budgetLineReferenceNumbers(ref);
        const rows: Record<string, unknown>[] = await manager.query(
          `SELECT * FROM spend_items WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(product_name) = LOWER($2::text) OR item_number = $3 OR legacy_number = $4::text)${naturesAnd(null, BUDGET_NATURES)} ORDER BY product_name LIMIT 6`,
          [tenantId, ref, number.itemNumber, number.legacyNumber],
        );
        return this.withLinkedAnalyticsValues(context, rows);
      }
      case 'companies':
        return manager.query(`SELECT * FROM companies WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text) OR item_number = $3) ORDER BY name LIMIT 6`, [tenantId, ref, familyNumber]);
      case 'cost_centers': {
        // By id, code or name; a code (unique in the tenant) wins over names that match too.
        const rows: Record<string, unknown>[] = await manager.query(
          `SELECT * FROM cost_centers WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(code) = LOWER($2::text) OR LOWER(name) = LOWER($2::text)) ORDER BY code LIMIT 6`,
          [tenantId, ref],
        );
        const exact = rows.filter((row) => String(row.id) === ref.toLowerCase() || String(row.code).toLowerCase() === ref.toLowerCase());
        return exact.length > 0 ? exact : rows;
      }
      case 'departments':
        return manager.query(`SELECT * FROM departments WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text) OR item_number = $3) ORDER BY name LIMIT 6`, [tenantId, ref, familyNumber]);
      case 'suppliers':
        return manager.query(`SELECT * FROM suppliers WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text) OR LOWER(COALESCE(erp_supplier_id, '')) = LOWER($2::text) OR item_number = $3) ORDER BY name LIMIT 6`, [tenantId, ref, familyNumber]);
      case 'accounts':
        return manager.query(`SELECT * FROM accounts WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}account_number::text = $2::text OR LOWER(account_name) = LOWER($2::text) OR LOWER(CONCAT(account_number, ' - ', account_name)) = LOWER($2::text)) ORDER BY account_number LIMIT 6`, [tenantId, ref]);
      case 'business_processes':
        return manager.query(`SELECT * FROM business_processes WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text)) ORDER BY name LIMIT 6`, [tenantId, ref]);
      case 'portfolio_sources':
        return manager.query(`SELECT * FROM portfolio_sources WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text)) ORDER BY name LIMIT 6`, [tenantId, ref]);
      case 'portfolio_categories':
        return manager.query(`SELECT * FROM portfolio_categories WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text)) ORDER BY name LIMIT 6`, [tenantId, ref]);
      case 'portfolio_streams':
        return manager.query(`SELECT * FROM portfolio_streams WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text)) ORDER BY name LIMIT 6`, [tenantId, ref]);
      case 'locations':
        return manager.query(`SELECT * FROM locations WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(location_reference) = LOWER($2::text) OR LOWER(name) = LOWER($2::text) OR LOWER(CONCAT(location_reference, ' - ', name)) = LOWER($2::text)) ORDER BY location_reference LIMIT 6`, [tenantId, ref]);
      default:
        throw new BadRequestException(`Unsupported relation target ${entityType}.`);
    }
  }

  /** Line rows with every dimension's value read from the links, under its stored key `analytics_axis:<dimension id>`. */
  private async withLinkedAnalyticsValues(
    context: AiExecutionContextWithManager,
    rows: Record<string, unknown>[],
  ): Promise<Record<string, unknown>[]> {
    const values = new Map<string, ItemAnalyticsValue[]>();
    for (const nature of BUDGET_NATURES) {
      const ids = rows.filter((row) => lineNatureOf(row) === nature).map((row) => String(row.id));
      if (ids.length === 0) continue;
      for (const [id, lineValues] of await loadItemAnalyticsValues(context.manager, nature, context.tenantId, ids)) {
        values.set(id, lineValues);
      }
    }
    return rows.map((row) => {
      const lineValues = values.get(String(row.id)) ?? [];
      return { ...row, ...analyticsValueKeys(lineValues) };
    });
  }

  /** A line snapshot (`get`) with every dimension's value under its stored key as well. */
  private withAnalyticsValueKeys(entityType: AiBusinessRecordEntityType, row: Record<string, unknown>): Record<string, unknown> {
    if (!isBudgetLineEntity(entityType)) return row;
    const values = Array.isArray(row.analytics_values) ? row.analytics_values as ItemAnalyticsValue[] : [];
    return { ...row, ...analyticsValueKeys(values) };
  }

  /** What the update preview shows as "from": the value names of the dimension fields, the values otherwise. */
  private async previousDisplayValues(
    context: AiExecutionContextWithManager,
    entityType: AiBusinessRecordEntityType,
    previousValues: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const display: Record<string, unknown> = { ...previousValues };
    // The value a field holds, as the new one is shown: a classification by its catalog label, a
    // linked record by its name. A record that no longer resolves keeps its stored value.
    const fields = this.getConfig(entityType).fields;
    let catalog: ClassificationCatalog | null = null;
    for (const [fieldName, value] of Object.entries(previousValues)) {
      const field = fields[fieldName];
      // The analytics dimensions of a line are named below, from their values.
      if (!field || typeof value !== 'string' || !value || isAnalyticsDimensionField(fieldName)) continue;
      if (field.kind === 'application_classification' && field.classificationAxis) {
        catalog ??= await this.itOpsSettings.getClassificationCatalog(context.tenantId, { manager: context.manager });
        display[fieldName] = classificationOptions(catalog, field.classificationAxis).find((option) => option.code === value)?.label ?? value;
      } else if (field.kind === 'relation' && field.relationTarget && isUuid(value)) {
        try {
          display[fieldName] = (await this.resolveRelation(context, field.relationTarget, value, field.label, previousValues))?.label ?? value;
        } catch (error) {
          if (!(error instanceof NotFoundException)) throw error;
        }
      }
    }
    if (!isBudgetLineEntity(entityType)) return display;
    const ids = Object.entries(previousValues)
      .filter(([fieldName, value]) => isAnalyticsDimensionField(fieldName) && typeof value === 'string' && isUuid(value))
      .map(([, value]) => String(value));
    if (ids.length === 0) return display;
    const rows: Array<{ id: string; name: string }> = await context.manager.query(
      `SELECT id::text AS id, name FROM analytics_categories WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [context.tenantId, ids],
    );
    const names = new Map(rows.map((row) => [row.id.toLowerCase(), row.name]));
    for (const [fieldName, value] of Object.entries(previousValues)) {
      if (!isAnalyticsDimensionField(fieldName) || typeof value !== 'string') continue;
      display[fieldName] = names.get(value.toLowerCase()) ?? value;
    }
    return display;
  }

  private referenceFromRow(entityType: RelationTarget, row: Record<string, unknown>): ResolvedReference {
    const id = String(row.id || '');
    if (!id) throw new NotFoundException(`${this.referenceLabelSingular(entityType)} not found.`);
    return { id, ref: this.recordRef(entityType, row), label: this.recordTitle(entityType, row), row };
  }

  private referenceLabelSingular(entityType: RelationTarget): string {
    if (AI_BUSINESS_RECORD_ENTITY_TYPES.includes(entityType as any)) {
      return this.getConfig(entityType as AiBusinessRecordEntityType).labelSingular;
    }
    return String(entityType).replace(/_/g, ' ');
  }

  private referenceLabelPlural(entityType: RelationTarget): string {
    if (AI_BUSINESS_RECORD_ENTITY_TYPES.includes(entityType as any)) {
      return this.getConfig(entityType as AiBusinessRecordEntityType).labelPlural;
    }
    return String(entityType).replace(/_/g, ' ');
  }

  private recordRef(entityType: RelationTarget, row: Record<string, unknown>): string | null {
    switch (entityType) {
      case 'applications': return textOrNull(row.sequential_id);
      case 'assets': return textOrNull(row.asset_reference) || textOrNull(row.hostname);
      case 'interfaces': return textOrNull(row.interface_reference) || textOrNull(row.interface_id);
      case 'connections': return textOrNull(row.connection_reference);
      case 'projects': return row.item_number == null ? null : `PRJ-${row.item_number}`;
      case 'requests': return row.item_number == null ? null : `REQ-${row.item_number}`;
      case 'budget_lines': return row.item_number == null ? null : `${BUDGET_LINE_PREFIX}-${row.item_number}`;
      case 'incidents': return row.item_number == null ? null : `INC-${row.item_number}`;
      case 'technologies':
      case 'utilities': return softwareReference(softwareKindOf(entityType)!, row.item_number as number | null);
      case 'accounts': return textOrNull(row.account_number);
      case 'cost_centers': return textOrNull(row.code);
      // Contracts, companies, departments and suppliers: their business reference (CTR-2...).
      default: return familyReference(entityType, row.item_number);
    }
  }

  private recordTitle(entityType: RelationTarget, row: Record<string, unknown>): string {
    switch (entityType) {
      case 'applications': {
        const reference = textOrNull(row.sequential_id);
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.name))].filter(Boolean).join(' - ') || 'Untitled application';
      }
      case 'assets': {
        const reference = textOrNull(row.asset_reference);
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.name))].filter(Boolean).join(' - ') || 'Untitled asset';
      }
      case 'interfaces': {
        const reference = textOrNull(row.interface_reference) || textOrNull(row.interface_id);
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.name))].filter(Boolean).join(' - ') || 'Untitled interface';
      }
      case 'connections': {
        const reference = textOrNull(row.connection_reference);
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.name))].filter(Boolean).join(' - ') || 'Untitled connection';
      }
      case 'projects': {
        const reference = row.item_number == null ? null : `PRJ-${row.item_number}`;
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.name))].filter(Boolean).join(' - ') || 'Untitled project';
      }
      case 'requests': {
        const reference = row.item_number == null ? null : `REQ-${row.item_number}`;
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.name))].filter(Boolean).join(' - ') || 'Untitled request';
      }
      case 'budget_lines':
        return textOrNull(row.product_name) || 'Untitled budget line';
      case 'incidents': {
        const reference = this.recordRef('incidents', row);
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.title))].map(textOrNull).filter(Boolean).join(' - ') || 'Untitled incident';
      }
      case 'technologies':
      case 'utilities': {
        const reference = this.recordRef(entityType, row);
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.name))].map(textOrNull).filter(Boolean).join(' - ') || `Untitled ${softwareKindOf(entityType)}`;
      }
      case 'accounts':
        return [row.account_number, row.account_name].map(textOrNull).filter(Boolean).join(' - ') || 'Untitled account';
      case 'cost_centers':
        return [row.code, row.name].map(textOrNull).filter(Boolean).join(' · ') || 'Untitled cost center';
      default: {
        const title = textOrNull(row.name) || String(row.id || `Untitled ${this.referenceLabelSingular(entityType)}`);
        const reference = familyReference(entityType, row.item_number);
        const rest = reference ? nameWithoutLeadingReference(reference, title) : title;
        return reference ? (rest ? `${reference} - ${rest}` : reference) : title;
      }
    }
  }

  private titleForPendingCreate(entityType: AiBusinessRecordEntityType, fields: Record<string, unknown>): string {
    return this.recordTitle(entityType, fields);
  }

  private pickFieldValues(
    entityType: AiBusinessRecordEntityType,
    row: Record<string, unknown>,
    fieldNames: string[],
  ): Record<string, unknown> {
    const values: Record<string, unknown> = {};
    for (const fieldName of fieldNames) {
      values[fieldName] = toJsonValue(row[fieldName]);
    }
    return values;
  }

  /**
   * What the incident card warns about before approval, computed from the state the write would
   * leave: the record freezes on closure (only an administrator reopens it), and a restricted
   * incident whose reporter and owner are both somebody else disappears from the person's
   * register (the screen's `loseAccessMessage`). The card says it; the write itself is offered.
   */
  private async incidentWriteWarnings(
    context: AiExecutionContextWithManager,
    entityType: AiBusinessRecordEntityType,
    existing: Record<string, unknown> | null,
    fields: Record<string, unknown>,
  ): Promise<Record<string, boolean> | undefined> {
    if (entityType !== 'incidents') return undefined;
    const viewer = await resolveIncidentViewer(context.manager, context.userId, context.tenantId);
    const confidential = fields.confidential !== undefined
      ? fields.confidential === true
      : existing?.confidential === true;
    // On a change, an incident without a reporter stays without one: only a creation defaults
    // the reporter to the person, as the screen does.
    const reporter = fields.reporter_user_id !== undefined
      ? fields.reporter_user_id
      : (existing ? (existing.reporter_user_id ?? null) : context.userId);
    const owner = fields.owner_user_id !== undefined
      ? fields.owner_user_id
      : (existing?.owner_user_id ?? null);
    const stillVisible = !!viewer.isAdmin
      || String(reporter ?? '') === String(viewer.userId ?? '')
      || String(owner ?? '') === String(viewer.userId ?? '');
    const losesAccess = confidential && !stillVisible;
    const closure = fields.status === 'closed' && existing?.status !== 'closed';
    if (!losesAccess && !closure) return undefined;
    return {
      ...(closure ? { closure: true } : {}),
      ...(losesAccess ? { lose_access: true } : {}),
    };
  }

  /** What the card says beside the changes: an incident's (`incidentWriteWarnings`), a server's exact number of another version. */
  private async writeWarnings(
    context: AiExecutionContextWithManager,
    entityType: AiBusinessRecordEntityType,
    existing: Record<string, unknown> | null,
    fields: Record<string, unknown>,
  ): Promise<Record<string, unknown> | undefined> {
    const number = entityType === 'assets' ? textOrNull(fields.operating_system_installed_version) : null;
    if (!number || !this.operatingSystems) return this.incidentWriteWarnings(context, entityType, existing, fields);
    const system = String(('operating_system' in fields ? fields.operating_system : existing?.operating_system) ?? '');
    const version = await this.operatingSystems.versionFound(context.manager, context.tenantId, system);
    return version && ofAnotherVersion(number, version) ? { exact_version: { number, version: version.label } } : undefined;
  }

  async prepareCreatePreview(
    context: AiExecutionContextWithManager,
    input: AiCreateBusinessRecordInput,
  ): Promise<AiPreparedMutationPreview> {
    const entityType = requireEntityType(input.entity_type);
    // A shallow copy: `from_catalog` is read out of the preparation input without touching the
    // step input a plan keeps.
    const rawFields = { ...coerceRecord(input.fields, 'fields') };
    // `from_catalog: false` asks for a typed technology, never for an adoption. It is an
    // instruction to this preparation, not a column the write carries.
    const kind = softwareKindOf(entityType);
    const fromCatalog = kind ? takeFromCatalogFlag(rawFields) : undefined;
    const cveName = kind ? takeCveName(rawFields) : undefined;
    if (kind && cveName) return this.prepareTechnologyFromCveName(context, kind, rawFields, cveName);
    const catalogEntry = kind ? takeCatalogEntry(rawFields) : null;
    if (kind) {
      // The completion of a hand-typed record normalises against that record (update mode), so the
      // name is checked here rather than by a create-mode pass that would not know the current values.
      if (!String(rawFields.name ?? '').trim()) {
        throw new BadRequestException(`Name is required for ${kind} creation.`);
      }
      return this.prepareTechnologyCreate(context, kind, rawFields, fromCatalog, catalogEntry);
    }
    const normalized = await this.normalizeFields(context, entityType, rawFields, 'create');
    // An incident is created open when the request names no status: the card says which step it
    // starts at. The service applies the same default.
    if (entityType === 'incidents' && normalized.fields.status === undefined) {
      normalized.fields.status = 'open';
      normalized.displayValues.status = 'open';
      normalized.fieldLabels.status = ENTITY_CONFIG.incidents.fields.status.label;
    }
    const classification = entityType === 'applications'
      ? this.applicationClassificationPreviewState(normalized.fields, null)
      : null;
    const title = this.titleForPendingCreate(entityType, normalized.fields);
    const warnings = await this.writeWarnings(context, entityType, null, normalized.fields);
    const linkedValues = isBudgetLineEntity(entityType)
      ? await this.budgetLineLinkedValues(context, normalized.fields, normalized.displayValues, null)
      : null;
    return {
      targetEntityType: entityType,
      targetEntityId: null,
      mutationInput: {
        action: 'create',
        entity_type: entityType,
        fields: normalized.fields,
        display_values: normalized.displayValues,
        field_labels: normalized.fieldLabels,
        ...(classification ? { classification } : {}),
        ...(warnings ? { warnings } : {}),
        ...(linkedValues ? { linked_values: linkedValues.card, linked_plan: linkedValues.plan } : {}),
      },
      currentValues: {
        target_ref: null,
        target_title: title,
        values: null,
        display_values: null,
      },
    };
  }

  /**
   * A technology, or a utility (`kind`), is adopted from the Kadratis catalog when it knows the exact name, typed free
   * otherwise or when `from_catalog: false` asks for it. An entry this workspace already holds,
   * whatever its current name, is the one `notAdopted` lists in `adopted` (the screen's read, by
   * catalog key): the model is told that reference and that current name, and nothing is prepared.
   * A hand-typed record of the same name, without a catalog key, is completed by the exact catalog
   * entry when there is one (the card names it and what the adoption adds); otherwise a same-name
   * technology is refused here with its reference, and an ambiguous name lists the closest catalog
   * entries.
   *
   * A completion keeps the record's current values: its other fields are normalised in update mode
   * against that record, a field equal to the current value leaves the card, and the execution
   * compares each requested field with the live one before writing (the `update_business_record`
   * drift check).
   */
  private async prepareTechnologyCreate(
    context: AiExecutionContextWithManager,
    kind: RecordKind,
    rawFields: Record<string, unknown>,
    fromCatalog: boolean | undefined,
    catalogEntry: string | null,
  ): Promise<AiPreparedMutationPreview> {
    const entityType = softwareEntityType(kind);
    const name = String(rawFields.name ?? '').trim();
    // A name is taken by a technology or by a utility.
    const sameName: Array<{ id: string; kind: RecordKind; item_number: number; catalog_key: string | null }> = await context.manager.query(
      `SELECT id, kind, item_number, catalog_key FROM technologies
        WHERE tenant_id = $1${kindAnd(null, RECORD_KINDS)} AND lower(btrim(name)) = lower(btrim($2)) LIMIT 1`,
      [context.tenantId, name],
    );
    const title = name;
    const taken = (record: { kind: RecordKind; item_number: number }) => new BadRequestException(
      `A ${record.kind} with this name already exists: ${softwareReference(record.kind, record.item_number)}.`
      + (record.kind === kind ? '' : ` One software has one record: change_software_type makes it a ${kind}, when the person asks.`),
    );
    const opts = { manager: context.manager, tenantId: context.tenantId, userId: context.userId };
    // The product proposed for this record, or another entry while nothing identifies it: its name is kept.
    let attach: { key: string; technologyId: string } | undefined;
    if (catalogEntry) {
      const typed = sameName[0];
      if (!typed || typed.kind !== kind || typed.catalog_key) {
        throw new BadRequestException(`catalog_entry attaches an existing ${kind} typed by hand: none without a catalog entry is named "${name}".`);
      }
      const reference = softwareReference(kind, typed.item_number);
      const { record, suggestion } = await this.knownProducts!.suggestion(typed.id, opts);
      const proposed = suggestion?.name.toLowerCase() === catalogEntry.toLowerCase() ? suggestion : null;
      const product = proposed ?? (hasIdentifiers(record) || record.lifecycle === 'retired' ? null : this.knownProducts!.entryNamed(catalogEntry, kind));
      if (!product) {
        throw new BadRequestException(suggestion
          ? `The product proposed for ${reference} is "${suggestion.name}"${hasIdentifiers(record) ? ': only that entry attaches to it' : `, and no ${PRODUCT_NAME} catalog entry is named "${catalogEntry}"`}.`
          : `No product named "${catalogEntry}" can be attached to ${reference}: the ${PRODUCT_NAME} catalog has no such entry, or the record is retired or followed already.`);
      }
      if (product.target.kind === 'cve_name') return this.prepareProductLink(entityType, { id: typed.id, reference, name }, product.target, rawFields);
      attach = { key: product.target.key, technologyId: typed.id };
    }
    if (fromCatalog !== false || attach) {
      const catalog = await this.technologyCatalog.notAdopted(attach ? { attach } : { q: name }, opts);
      const wanted = name.toLowerCase();
      // `adopted.name` is the catalog product name. The current name is the technology that list
      // already resolved by catalog key.
      const adopted = catalog.adopted.find((item) => item.name.trim().toLowerCase() === wanted);
      if (adopted) {
        const [row] = await context.manager.query(
          `SELECT name FROM technologies WHERE tenant_id = $1 AND id = $2${everyKind('the record the catalog named')}`,
          [context.tenantId, adopted.id],
        );
        const currentName = String(row?.name ?? '').trim() || adopted.name;
        throw new BadRequestException(adoptedCatalogTechnologyMessage(adopted.name, adopted.reference, currentName));
      }
      const exact = catalog.items.find((item) => (attach ? item.key === attach.key : item.name.trim().toLowerCase() === wanted));
      // A record of another name that is this product already is the one completed (`entryBearers`).
      const borne: typeof sameName = !sameName[0] && exact?.completes_id ? await context.manager.query(
        `SELECT id, kind, item_number, catalog_key FROM technologies WHERE tenant_id = $1 AND id = $2${kindAnd(null, RECORD_KINDS)}`, [context.tenantId, exact.completes_id],
      ) : [];
      if (exact && borne[0] && borne[0].kind !== kind) {
        throw new BadRequestException(`"${exact.name}" is already in the workspace: ${exact.completes}. One software has one record: change_software_type makes it a ${kind}, when the person asks.`);
      }
      const existing = sameName[0] ?? borne[0] ?? null;
      if (exact && (!existing || (existing.kind === kind && !existing.catalog_key && exact.completes_id === existing.id))) {
        // The adoption writes the record, or completes the hand-typed one the card names; the other
        // given fields are an update in the same transaction. The card lists them apart.
        const existingRow = existing ? await this.getRecordSnapshot(context, entityType, existing.id) : null;
        const normalized = await this.normalizeFields(
          context,
          entityType,
          rawFields,
          existingRow ? 'update' : 'create',
          existingRow,
        );
        let fields = { ...normalized.fields };
        let displayValues = { ...normalized.displayValues };
        let fieldLabels = { ...normalized.fieldLabels };
        delete fields.name;
        delete displayValues.name;
        delete fieldLabels.name;
        let previousValues: Record<string, unknown> = {};
        let previousDisplayValues: Record<string, unknown> = {};
        if (existingRow) {
          // A requested field equal to the current value is not a change: it leaves the card and
          // the write, and it is not part of the drift check.
          const current = this.pickFieldValues(entityType, existingRow, Object.keys(fields));
          const changed = Object.keys(fields).filter((fieldName) => !sameValue(current[fieldName], fields[fieldName]));
          const changedFields: Record<string, unknown> = {};
          const changedDisplay: Record<string, string | null> = {};
          const changedLabels: Record<string, string> = {};
          previousValues = {};
          for (const fieldName of changed) {
            changedFields[fieldName] = fields[fieldName];
            changedDisplay[fieldName] = displayValues[fieldName];
            changedLabels[fieldName] = fieldLabels[fieldName];
            previousValues[fieldName] = current[fieldName];
          }
          fields = changedFields;
          displayValues = changedDisplay;
          fieldLabels = changedLabels;
          previousDisplayValues = await this.previousDisplayValues(context, entityType, previousValues);
        }
        return {
          targetEntityType: entityType,
          targetEntityId: existing?.id ?? null,
          mutationInput: {
            action: 'create',
            entity_type: entityType,
            fields,
            display_values: displayValues,
            field_labels: fieldLabels,
            adopt: {
              ...(attach ? { attach: true } : {}),
              catalog_key: exact.key,
              name: exact.name,
              // The code: the card's family field names it from the tenant's list on the frontend.
              family: kind === 'technology' ? exact.family : null,
              versions: exact.versions,
              support_from: exact.support_from,
              support_to: exact.support_to,
              completes: exact.completes
                ? {
                  id: exact.completes_id,
                  ref: exact.completes,
                  missing_versions: exact.completes_missing_versions ?? [],
                  typed_versions: exact.completes_typed_versions ?? [],
                  fills_description: exact.completes_description_empty === true,
                }
                : null,
            },
          },
          currentValues: {
            target_ref: exact.completes ?? null,
            target_title: exact.completes ? `${exact.completes} - ${title}` : title,
            values: existingRow ? previousValues : null,
            display_values: existingRow ? previousDisplayValues : null,
          },
        };
      }
      if (existing) {
        throw taken(existing);
      }
      const closest = catalog.items
        .filter((item) => item.name.trim().toLowerCase().includes(wanted))
        .slice(0, 5);
      if (closest.length > 0) {
        throw new BadRequestException(
          `No exact ${PRODUCT_NAME} catalog entry for "${name}". Closest entries: ${closest.map((item) => item.name).join(', ')}. `
          + 'Choose one of them, or ask for a free entry with from_catalog: false.',
        );
      }
    }
    if (sameName[0]) {
      throw taken(sameName[0]);
    }
    // The product a hand-typed record of this name would be asked about on its page: the card says it, and the approval links it.
    const givenEditor = textOrNull(rawFields.editor ?? rawFields.publisher);
    const product = fromCatalog === false ? null : await this.knownProducts?.proposal({ kind, name, editor: givenEditor }, opts) ?? null;
    if (product?.target.kind === 'catalog') {
      throw new BadRequestException(`"${name}" looks like "${product.name}" of the ${PRODUCT_NAME} catalog, which brings its versions and dates. Prepare the creation again with the name "${product.name}", or ask for a free entry with from_catalog: false.`);
    }
    if (product?.editor && !givenEditor) {
      delete rawFields.publisher;
      rawFields.editor = product.editor;
    }
    const normalized = await this.normalizeFields(context, entityType, rawFields, 'create');
    return {
      targetEntityType: entityType,
      targetEntityId: null,
      mutationInput: {
        action: 'create',
        entity_type: entityType,
        fields: normalized.fields,
        display_values: normalized.displayValues,
        field_labels: normalized.fieldLabels,
        ...(product?.target.kind === 'cve_name' ? { cve_name: { vendor: product.target.vendor, product: product.target.product } } : {}),
      },
      currentValues: {
        target_ref: null,
        target_title: title,
        values: null,
        display_values: null,
      },
    };
  }

  /** A hand-typed record linked to a published name, as the question on its page does; nothing else is changed with it. */
  private prepareProductLink(
    entityType: AiBusinessRecordEntityType,
    record: { id: string; reference: string | null; name: string },
    { vendor, product }: { vendor: string; product: string },
    rawFields: Record<string, unknown>,
  ): AiPreparedMutationPreview {
    const others = Object.keys(rawFields).filter((field) => normalizeFieldKey(field) !== 'name');
    if (others.length > 0) throw new BadRequestException(`${record.reference} exists: this links it to its product and changes nothing else. Prepare it again without ${others.join(', ')}, then use update_business_record for the rest.`);
    return {
      targetEntityType: entityType,
      targetEntityId: record.id,
      mutationInput: { action: 'create', entity_type: entityType, fields: {}, display_values: {}, field_labels: {}, link: true, cve_name: { vendor, product } },
      currentValues: { target_ref: record.reference, target_title: `${record.reference} - ${record.name}`, values: null, display_values: null },
    };
  }

  /**
   * A technology created from a name published on CVE.org, as the creation window does: the name the
   * window shows and the publisher of the records unless the person gave others, and the name it is followed by.
   * A record typed by hand that nothing identifies (the one `name` names, or the one of that product) is linked to it.
   * A name a technology already carries, or a catalog entry carries, leads there.
   */
  private async prepareTechnologyFromCveName(
    context: AiExecutionContextWithManager,
    kind: RecordKind,
    rawFields: Record<string, unknown>,
    wanted: { vendor: string; product: string },
  ): Promise<AiPreparedMutationPreview> {
    if (!this.cveNames || !cveListEnabled()) {
      throw new BadRequestException('This installation does not receive the CVE.org list, so a record cannot be created from a CVE.org name here. Say so, and offer one typed by hand.');
    }
    const offer = await this.cveNames.offer(context.manager, context.tenantId, wanted);
    if (!offer) {
      throw new BadRequestException(`No CVE.org record carries the publisher "${wanted.vendor}" with the product "${wanted.product}". Use the exact names search_cve_names returns.`);
    }
    const name = String(rawFields.name ?? '').trim().toLowerCase();
    const rows: Array<{ id: string; item_number: number; name: string; catalog_key: string | null; cpe_products: string[]; cve_names: [] }> = await context.manager.query(
      `SELECT id, item_number, name, catalog_key, cpe_products, cve_names FROM technologies
        WHERE tenant_id = $1${kindAnd(null, [kind])} AND lifecycle <> 'retired' AND (id = $2::uuid OR ($2::uuid IS NULL AND lower(btrim(name)) = $3))`,
      [context.tenantId, offer.technology?.id ?? null, name],
    );
    const typed = rows.find((row) => !hasIdentifiers(row) && (!name || row.name.trim().toLowerCase() === name));
    if (offer.technology && !typed) throw new BadRequestException(carriedCveNameMessage(offer.product, offer.technology));
    const pair = cveNamePairKey(offer);
    const catalog = await this.technologyCatalog.cveNames(context.manager);
    const entry = catalog.names.find((name) => cveNamePairKey(name) === pair) ?? catalog.listed.find((name) => sameProduct(name, offer));
    if (entry) {
      throw new BadRequestException(`This CVE.org name belongs to "${entry.entry}" of the ${PRODUCT_NAME} catalog, which also brings its versions and dates. Prepare the creation again with the name "${entry.entry}" and without cve_name.`);
    }
    if (typed) return this.prepareProductLink(softwareEntityType(kind), { id: typed.id, reference: softwareReference(kind, typed.item_number), name: typed.name }, offer, rawFields);
    const fields: Record<string, unknown> = { ...rawFields };
    if (!String(fields.name ?? '').trim()) fields.name = offer.name;
    if (!('editor' in fields) && offer.editor) fields.editor = offer.editor;
    const prepared = await this.prepareTechnologyCreate(context, kind, fields, false, null);
    return {
      ...prepared,
      mutationInput: { ...prepared.mutationInput, cve_name: { vendor: offer.vendor, product: offer.product } },
    };
  }

  /**
   * The screen's checks before an update: a new name is free, and the replacement is not the
   * technology itself and makes no cycle. The service checks again at execution.
   */
  private async assertTechnologyUpdateRules(
    context: AiExecutionContextWithManager,
    technologyId: string,
    kind: RecordKind,
    fields: Record<string, unknown>,
  ): Promise<void> {
    if (fields.name != null && fields.name !== '') {
      await this.technologies.assertNameFree(context.manager, context.tenantId, String(fields.name), technologyId, kind);
    }
    if (fields.replaced_by_id != null && fields.replaced_by_id !== '') {
      const replacementId = String(fields.replaced_by_id);
      if (replacementId === technologyId) throw new BadRequestException('A technology cannot replace itself.');
      await this.technologies.assertNoReplacementCycle(context.manager, context.tenantId, technologyId, replacementId);
    }
  }

  async prepareUpdatePreview(
    context: AiExecutionContextWithManager,
    input: AiUpdateBusinessRecordInput,
  ): Promise<AiPreparedMutationPreview> {
    const entityType = requireEntityType(input.entity_type);
    const reference = await this.resolveRecordReference(context, entityType, input.ref);
    // The record as the screen reads it, the read the approval compares with: an operating system,
    // a connection's protocols and servers, an interface's middleware are not columns of its table.
    const row = this.withAnalyticsValueKeys(entityType, await this.getRecordSnapshot(context, entityType, reference.id));
    const target = { ...reference, row };
    return this.prepareUpdatePreviewForTarget(context, entityType, target, coerceRecord(input.fields, 'fields'), {
      sourcePreviewId: null,
    });
  }

  async prepareReverseUpdatePreview(
    context: AiExecutionContextWithManager,
    preview: AiMutationPreview,
  ): Promise<AiPreparedMutationPreview> {
    const entityType = requireEntityType(preview.target_entity_type || preview.mutation_input?.entity_type);
    if (!preview.target_entity_id) throw new BadRequestException('Original preview is missing the target record.');
    if (entityType === 'incidents') {
      const changed = coerceRecord(preview.mutation_input?.fields, 'mutation_input.fields');
      // Going back would reopen the incident (administrator) or lift its confidentiality (lot 4):
      // neither is a field to restore.
      if (changed.status !== undefined) {
        throw new BadRequestException('A status change cannot be undone: reopening the incident needs a register administrator (`change_incident_state`).');
      }
      if (changed.confidential === true) {
        throw new BadRequestException('Setting the confidentiality cannot be undone here: lifting it needs a register administrator (`set_incident_confidentiality`).');
      }
    }
    const previousValues = coerceRecord(preview.current_values?.values, 'current_values.values');
    if (entityType === 'incidents' && previousValues.category !== undefined) {
      // The screen also refuses to go back to a retired category, but the sentence names the
      // original value and the way out, never "Unknown incident category".
      const settings = await this.itOpsSettings.getSettings(context.tenantId, { manager: context.manager });
      const original = findCatalogOption(previousValues.category, settings.incidentCategories, null, false);
      if (original?.deprecated) {
        throw new BadRequestException(
          `The incident's original category "${original.label || original.code}" was removed; choose an active category.`,
        );
      }
    }
    const targetRow = this.withAnalyticsValueKeys(entityType, await this.getRecordSnapshot(context, entityType, preview.target_entity_id));
    const target = this.referenceFromRow(entityType, targetRow);
    return this.prepareUpdatePreviewForTarget(context, entityType, target, previousValues, {
      sourcePreviewId: preview.id,
    });
  }

  /**
   * Another operating system or version clears the server's exact number when it is not one of the
   * new version, as the screen does: the card says it, and the undo puts the number back.
   */
  private async withClearedNumber(
    context: AiExecutionContextWithManager,
    entityType: AiBusinessRecordEntityType,
    target: ResolvedReference,
    fields: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    if (entityType !== 'assets' || !this.operatingSystems || !target.row.operating_system_installed_version) return fields;
    if (!('operating_system' in fields) || 'operating_system_installed_version' in fields) return fields;
    const label = String(fields.operating_system ?? '');
    if (await this.operatingSystems.keepsInstalledVersion(context.manager, context.tenantId, target.id, label)) return fields;
    return { ...fields, operating_system_installed_version: null };
  }

  private async prepareUpdatePreviewForTarget(
    context: AiExecutionContextWithManager,
    entityType: AiBusinessRecordEntityType,
    target: ResolvedReference,
    rawFields: Record<string, unknown>,
    opts: { sourcePreviewId: string | null },
  ): Promise<AiPreparedMutationPreview> {
    if (entityType === 'incidents' && isFrozenIncidentStatus(String(target.row.status ?? ''))) {
      throw incidentLocked();
    }
    const normalized = await this.normalizeFields(context, entityType, await this.withClearedNumber(context, entityType, target, rawFields), 'update', target.row);
    const kind = softwareKindOf(entityType);
    if (kind) await this.assertTechnologyUpdateRules(context, target.id, kind, normalized.fields);
    const requestedFieldNames = Object.keys(normalized.fields);
    const currentValues = this.pickFieldValues(entityType, target.row, requestedFieldNames);
    // An operating system is compared by what the server will hold, the label its text resolves to
    // ("Debian 12" on a server with "Debian 12 (Bookworm)" changes nothing).
    const requested = (fieldName: string) => (entityType === 'assets' && fieldName === 'operating_system'
      ? normalized.displayValues[fieldName]
      : normalized.fields[fieldName]);
    const changedFieldNames = requestedFieldNames.filter((fieldName) => !sameValue(currentValues[fieldName], requested(fieldName)));
    if (changedFieldNames.length === 0) {
      throw new BadRequestException(`${this.getConfig(entityType).labelSingular} already has the requested values.`);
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
    const classification = entityType === 'applications'
      ? this.applicationClassificationPreviewState(nextFields, target.row)
      : null;
    const warnings = await this.writeWarnings(context, entityType, target.row, nextFields);
    const linkedValues = isBudgetLineEntity(entityType)
      ? await this.budgetLineLinkedValues(context, nextFields, nextDisplayValues, target.row)
      : null;

    return {
      targetEntityType: entityType,
      targetEntityId: target.id,
      mutationInput: {
        action: 'update',
        entity_type: entityType,
        fields: nextFields,
        display_values: nextDisplayValues,
        field_labels: fieldLabels,
        source_preview_id: opts.sourcePreviewId,
        ...(classification ? { classification } : {}),
        ...(warnings ? { warnings } : {}),
        ...(linkedValues ? { linked_values: linkedValues.card, linked_plan: linkedValues.plan } : {}),
      },
      currentValues: {
        target_ref: target.ref,
        target_title: target.label,
        values: previousValues,
        display_values: await this.previousDisplayValues(context, entityType, previousValues),
      },
    };
  }

  /**
   * The linked fields a budget line write fills, and those that keep another value than the one a
   * value of the write expects (lot B3 of 26.12.2), by the write gate's rule (`spend/item-linked-fill.ts`):
   * - `card`: both, in words, for the card;
   * - `plan`: the same in ids, which the approval computes again on the locked line and compares
   *   (another plan is a drift, 409);
   * - `fill`: the values filled, which the approval writes as given fields, so that it writes what the card says.
   * `existing`: the line (an update), with its values. Null when the write sets no value that fills.
   */
  private async budgetLineLinkedValues(
    context: AiExecutionContextWithManager,
    fields: Record<string, unknown>,
    displayValues: Record<string, unknown>,
    existing: Record<string, unknown> | null,
  ): Promise<{
    card: { filled: LinkedValuesCardEntry[]; different: LinkedValuesCardEntry[] };
    plan: string[];
    fill: { run_build?: string; values: Record<string, string> };
  } | null> {
    const nature = existing ? lineNatureOf(existing) : lineNatureOf(fields);
    if (!nature) return null;
    const axes = await loadAnalyticsAxes(context.manager, context.tenantId);
    const written: Record<string, string | null> = {};
    const names = new Map<string, string>();
    for (const [fieldName, value] of Object.entries(fields)) {
      const axisId = analyticsAxisIdOfField(fieldName);
      if (!axisId) continue;
      written[axisId] = value == null || value === '' ? null : String(value);
      if (written[axisId] && displayValues[fieldName] != null) names.set(written[axisId]!, String(displayValues[fieldName]));
    }
    const setIds = Object.values(written).filter((id): id is string => !!id);
    if (setIds.length === 0) return null;
    const catalog = await loadLinkedValuesCatalog(context.manager, context.tenantId, setIds);
    if (!catalog.values.some((value) => setIds.includes(value.category_id))) return null;
    const held = existing && Array.isArray(existing.analytics_values) ? existing.analytics_values as ItemAnalyticsValue[] : [];
    for (const value of held) names.set(value.category_id, value.category_name);
    const runBuildOf = (value: unknown) => (value === 'run' || value === 'build' ? value : null);
    const plan = planLinkedFill(catalog, {
      nature,
      stored: existing ? { run_build: runBuildOf(existing.run_build), values: Object.fromEntries(held.map((value) => [value.axis_id, value.category_id])) } : null,
      written: { values: written, ...(Object.prototype.hasOwnProperty.call(fields, 'run_build') ? { run_build: runBuildOf(fields.run_build) } : {}) },
    });
    if (plan.filled.length === 0 && plan.different.length === 0) return null;
    const axisName = new Map(axes.map((axis) => [axis.id, axis.name]));
    const card = (entry: (typeof plan.filled)[number]): LinkedValuesCardEntry => ({
      field: entry.field,
      name: entry.target_axis_id ? axisName.get(entry.target_axis_id) ?? null : null,
      value: entry.field === 'run_build' ? entry.expected : entry.expected_name ?? entry.expected,
      source: entry.source_category_name,
      ...(entry.actual ? { actual: entry.field === 'run_build' ? entry.actual : names.get(entry.actual) ?? entry.actual } : {}),
    });
    const fill: { run_build?: string; values: Record<string, string> } = { values: {} };
    for (const entry of plan.filled) {
      if (entry.field === 'run_build') fill.run_build = entry.expected;
      else fill.values[entry.target_axis_id!] = entry.expected;
    }
    return {
      card: { filled: plan.filled.map(card), different: plan.different.map(card) },
      plan: [
        ...plan.filled.map((entry) => `fill:${linkedTargetKey(entry)}=${entry.expected}`),
        ...plan.different.map((entry) => `keep:${linkedTargetKey(entry)}=${entry.expected}/${entry.actual ?? ''}`),
      ].sort(),
      fill,
    };
  }

  /**
   * At approval, a budget line write's linked fields as the card said them (lot B3 of 26.12.2): the
   * plan computed again on the line as it is now (locked for an update) must be the card's, else the
   * approval is refused as a drift (409); the fields filled are then written as given fields, with the
   * gate's filling off, so the write is the card's.
   */
  private async linkedExecution(
    context: AiExecutionContextWithManager,
    mutation: Record<string, unknown>,
    fields: Record<string, unknown>,
    executionFields: Record<string, unknown>,
    existing: Record<string, unknown> | null,
  ): Promise<Record<string, unknown>> {
    const now = await this.budgetLineLinkedValues(context, fields, {}, existing);
    const announced = Array.isArray(mutation.linked_plan) ? (mutation.linked_plan as unknown[]).map(String).sort() : [];
    if (JSON.stringify(now?.plan ?? []) !== JSON.stringify(announced)) {
      throw new ConflictException('Linked fields changed after the preview was created.');
    }
    if (!now || (now.fill.run_build === undefined && Object.keys(now.fill.values).length === 0)) return executionFields;
    return {
      ...executionFields,
      ...(now.fill.run_build !== undefined ? { run_build: now.fill.run_build } : {}),
      ...(Object.keys(now.fill.values).length > 0
        ? { analytics_values: { ...((executionFields.analytics_values as Record<string, string | null> | undefined) ?? {}), ...now.fill.values } }
        : {}),
    };
  }

  private applicationClassificationPreviewState(
    fields: Record<string, unknown>,
    existing: Record<string, unknown> | null,
  ): Record<string, unknown> {
    const hasClassificationInput = Object.keys(fields).some((field) => [
      'criticality', 'cyber_criticality', 'data_class', 'recovery_wave',
      'rto_minutes', 'rpo_minutes', 'classification_justification',
    ].includes(field));
    return {
      has_classification_input: hasClassificationInput,
      invalidates_review: !!existing?.classification_review && hasClassificationInput,
    };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const entityType = requireEntityType(preview.target_entity_type || preview.mutation_input?.entity_type);
    const config = this.getConfig(entityType);
    const mutation = preview.mutation_input ?? {};
    const current = preview.current_values ?? {};
    // A link to a product completes a record that is there: its card reads as a change of it.
    const action = mutation.link === true ? 'update' : String(mutation.action || '');
    const fields = coerceRecord(mutation.fields, 'mutation_input.fields');
    const displayValues = coerceRecord(mutation.display_values ?? {}, 'mutation_input.display_values');
    const fieldLabels = coerceRecord(mutation.field_labels ?? {}, 'mutation_input.field_labels');
    const adoption = mutation.adopt && typeof mutation.adopt === 'object'
      ? mutation.adopt as Record<string, unknown>
      : null;
    const adoptionName = adoption ? (textOrNull(adoption.name) ?? '') : '';
    const completes = adoption?.completes && typeof adoption.completes === 'object'
      ? adoption.completes as Record<string, unknown>
      : null;
    const adoptionKind = adoption ? (completes ? 'completion' : 'adoption') : null;
    const adoptionTitle = adoptionKind ? (adoptionName || textOrNull(current.target_title) || '') : '';
    const currentValues = current.display_values && typeof current.display_values === 'object'
      ? current.display_values as Record<string, unknown>
      : {};
    const title = textOrNull(current.target_title) || this.titleForPendingCreate(entityType, fields);
    const fieldNames = previewFieldOrder(fields, config.fields);
    const labelList = mutation.link === true ? 'known product' : fieldNames.map((fieldName) => String(fieldLabels[fieldName] || fieldName)).join(', ');

    let summary = `Preview ${preview.id} ${preview.status}.`;
    switch (preview.status) {
      case 'pending':
        summary = action === 'create'
          ? (adoptionKind === 'adoption'
            ? `Adopt ${config.labelSingular} "${adoptionTitle}" from the ${PRODUCT_NAME} catalog.`
            : adoptionKind === 'completion'
              ? `Complete ${config.labelSingular} "${adoptionTitle}" with the ${PRODUCT_NAME} catalog.`
              : `Create ${config.labelSingular} "${title}".`)
          : `Update ${config.labelSingular} "${title}": ${labelList}.`;
        break;
      case 'executed':
        summary = action === 'create'
          ? (adoptionKind === 'adoption'
            ? `Adopted ${config.labelSingular} "${adoptionTitle}" from the ${PRODUCT_NAME} catalog.`
            : adoptionKind === 'completion'
              ? `Completed ${config.labelSingular} "${adoptionTitle}" with the ${PRODUCT_NAME} catalog.`
              : `Created ${config.labelSingular} "${title}".`)
          : `Updated ${config.labelSingular} "${title}".`;
        break;
      case 'rejected':
        summary = `${action === 'create' ? (adoptionKind === 'adoption' ? 'Adoption' : adoptionKind === 'completion' ? 'Completion' : 'Creation') : 'Update'} preview for ${config.labelSingular} "${title}" was rejected.`;
        break;
      case 'expired':
        summary = `${action === 'create' ? (adoptionKind === 'adoption' ? 'Adoption' : adoptionKind === 'completion' ? 'Completion' : 'Creation') : 'Update'} preview for ${config.labelSingular} "${title}" expired before approval.`;
        break;
      case 'failed':
        summary = preview.error_message || `${action === 'create' ? (adoptionKind === 'adoption' ? 'Adoption' : adoptionKind === 'completion' ? 'Completion' : 'Creation') : 'Update'} preview for ${config.labelSingular} "${title}" failed.`;
        break;
    }

    if (language !== 'en') {
      summary = previewSummaryText(
        language,
        preview.status,
        adoptionKind && action === 'create'
          ? writeActionText.adoptTechnology(language, adoptionTitle)
          : writeActionText.writeRecord(language, action === 'create' ? 'create' : 'update', entityType, quoted(language, title)),
        { errorMessage: preview.error_message },
      );
    }

    const previousCodes = current.values && typeof current.values === 'object' ? current.values as Record<string, unknown> : {};
    const shownValue = (_fieldName: string, value: unknown): string | null => formatPlainValue(value);
    const changes: Record<string, AiMutationPreviewChangeDto> = {};
    if (adoption) {
      const completes = adoption.completes && typeof adoption.completes === 'object'
        ? adoption.completes as Record<string, unknown>
        : null;
      changes.catalog_adoption = {
        label: { en: `${PRODUCT_NAME} catalog`, fr: `Catalogue ${PRODUCT_NAME}`, de: `${PRODUCT_NAME}-Katalog`, es: `Catálogo ${PRODUCT_NAME}` }[language],
        from: null,
        to: technologyAdoptionCardText(language, {
          family: String(adoption.family ?? ''),
          catalog_key: textOrNull(adoption.catalog_key),
          versions: Number(adoption.versions ?? 0),
          support_from: textOrNull(adoption.support_from),
          support_to: textOrNull(adoption.support_to),
          completes: completes
            ? {
              reference: String(completes.ref ?? ''),
              missing_versions: Array.isArray(completes.missing_versions)
                ? completes.missing_versions.map((label) => String(label))
                : [],
              typed_versions: Array.isArray(completes.typed_versions)
                ? completes.typed_versions.map((label) => String(label))
                : [],
              fills_description: completes.fills_description === true,
            }
            : null,
        }),
        format: 'markdown',
      };
    }
    for (const fieldName of fieldNames) {
      const field = config.fields[fieldName];
      changes[fieldName] = {
        label: String(fieldLabels[fieldName] || fieldName),
        // A completion keeps the hand-typed record's values: the card shows what each requested
        // field held there, not null as a creation would.
        from: action === 'create' && adoptionKind !== 'completion' ? null : shownValue(fieldName, currentValues[fieldName]),
        to: shownValue(fieldName, displayValues[fieldName]),
        format: 'text',
        // The card names a level from the catalog in the person's language, as the application screens do.
        ...(field?.kind === 'application_classification' && field.classificationAxis ? {
          classification: {
            catalog: CLASSIFICATION_CATALOG_LISTS[field.classificationAxis],
            from: action === 'create' ? null : textOrNull(previousCodes[fieldName]),
            to: textOrNull(fields[fieldName]),
          },
        } : {}),
      };
    }
    const cveName = mutation.cve_name as { vendor?: unknown; product?: unknown } | undefined;
    if (cveName) {
      changes.cve_name = {
        label: { en: 'CVE.org name', fr: 'Nom CVE.org', de: 'CVE.org-Name', es: 'Nombre de CVE.org' }[language],
        from: null,
        to: [publisherOf(String(cveName.vendor)), String(cveName.product)].filter(Boolean).join(' · '),
        format: 'text',
      };
    }
    // A new adoption writes the catalog's family; the card names the code, the frontend localises
    // it from the tenant's list. A completion keeps the hand-typed record's family.
    if (adoption && !adoption.completes && !fieldNames.includes('family') && adoption.family) {
      changes.family = {
        label: ENTITY_CONFIG.technologies.fields.family.label,
        from: null,
        to: String(adoption.family),
        format: 'text',
      };
    }
    const classification = mutation.classification && typeof mutation.classification === 'object'
      ? mutation.classification as Record<string, unknown>
      : null;
    if (classification?.invalidates_review) {
      changes.classification_review_state = {
        label: 'Classification Review', from: 'Reviewed', to: 'Stale after this change', format: 'text',
      };
    }
    const warnings = mutation.warnings && typeof mutation.warnings === 'object'
      ? mutation.warnings as Record<string, unknown>
      : null;
    if (warnings?.closure) {
      changes.closure_warning = { label: 'Closure', from: null, to: incidentClosureWarning(language), format: 'text' };
    }
    if (warnings?.lose_access) {
      changes.access_warning = { label: 'Access', from: null, to: incidentAccessWarning(language), format: 'text' };
    }
    const exact = warnings?.exact_version as { number: string; version: string } | undefined;
    if (exact) {
      changes.exact_version_warning = { label: 'Operating System Exact Version', from: null, to: exactVersionWarning(language, exact.number, exact.version), format: 'text' };
    }
    // A budget line's linked fields: those the write fills, and those that keep another value.
    const linked = mutation.linked_values && typeof mutation.linked_values === 'object'
      ? mutation.linked_values as { filled?: LinkedValuesCardEntry[]; different?: LinkedValuesCardEntry[] }
      : null;
    if (linked?.filled?.length) {
      changes.linked_values_filled = {
        label: 'Filled from linked values', from: null, format: 'text',
        to: linked.filled.map((entry) => `${linkedFieldWord(language, entry)}: ${linkedValueWord(language, entry.field, entry.value)}`).join(', '),
      };
    }
    if (linked?.different?.length) {
      changes.linked_values_different = {
        label: 'Linked values not followed', from: null, format: 'text',
        to: linked.different.map((entry) => `${linkedFieldWord(language, entry)}: ${linkedValueWord(language, entry.field, entry.actual ?? null)}`
          + ` (${entry.source} → ${linkedValueWord(language, entry.field, entry.value)})`).join(', '),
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
    const config = this.getConfig(entityType);
    const mutation = preview.mutation_input ?? {};
    const action = String(mutation.action || '');
    const fields = coerceRecord(mutation.fields, 'mutation_input.fields');
    const executionFields = this.executionFields(fields);
    // The services write the record's audit rows themselves, with the preview's source and
    // reference: Kad adds none of its own (lots K1 and K2a).
    const audit = buildAiMutationAudit(preview);
    const kind = softwareKindOf(entityType);
    if (action === 'create') {
      const adoption = mutation.adopt && typeof mutation.adopt === 'object'
        ? mutation.adopt as Record<string, unknown>
        : null;
      if (kind && adoption) {
        // The catalog adoption writes the record and its versions; the fields the person added
        // beside it are one update in the same transaction, with the same audit source. The
        // adoption checks under its advisory lock what the card announced: a new record, or the
        // hand-typed record it completes. A record adopted or typed in between answers 409.
        const completes = adoption.completes && typeof adoption.completes === 'object'
          ? adoption.completes as Record<string, unknown>
          : null;
        const completesId = completes ? String(completes.id ?? '') : '';
        // A completion writes the fields the person asked beside the catalog: each one is compared
        // with the live record first, field by field, as `update_business_record` does.
        if (completesId) {
          await this.assertTechnologyFieldDrift(
            context,
            entityType,
            completesId,
            coerceRecord(preview.current_values?.values, 'current_values.values'),
            mutation.field_labels,
          );
        }
        const adopted = await this.technologyCatalog.adopt(String(adoption.catalog_key ?? ''), {
          manager: context.manager,
          tenantId: context.tenantId,
          userId: context.userId,
          audit,
          kind,
          expect: completesId ? { mode: 'complete', technologyId: completesId } : { mode: 'create' },
          ...(adoption.attach === true ? { into: completesId } : {}),
        });
        if (completesId && adopted.technology.id !== completesId) {
          throw new ConflictException(`${kind === 'utility' ? 'Utility' : 'Technology'} "${String(adoption.name ?? '')}" changed after the preview was created.`);
        }
        if (!completesId && adopted.created !== true) {
          throw new ConflictException(`${kind === 'utility' ? 'Utility' : 'Technology'} "${String(adoption.name ?? '')}" changed after the preview was created.`);
        }
        const updateFields = { ...executionFields };
        delete updateFields.name;
        if (Object.keys(updateFields).length > 0) {
          await this.technologies.update(adopted.technology.id, updateFields as any, {
            manager: context.manager,
            tenantId: context.tenantId,
            userId: context.userId,
            audit,
            kind,
          });
        }
        const adoptedSnapshot = await this.getRecordSnapshot(context, entityType, adopted.technology.id);
        const adoptedRef = this.referenceFromRow(entityType, adoptedSnapshot);
        preview.target_entity_id = adoptedRef.id;
        preview.current_values = {
          ...(preview.current_values ?? {}),
          target_ref: adoptedRef.ref,
          target_title: adoptedRef.label,
        };
        return;
      }
      // A free technology creation: a record of the same name that appeared between the preview
      // and the approval is a drift, not the service's duplicate-name error.
      if (kind) {
        const sameName: Array<{ kind: RecordKind; item_number: number }> = await context.manager.query(
          `SELECT kind, item_number FROM technologies WHERE tenant_id = $1${kindAnd(null, RECORD_KINDS)} AND lower(btrim(name)) = lower(btrim($2)) LIMIT 1`,
          [context.tenantId, String(executionFields.name ?? '')],
        );
        if (sameName[0]) {
          throw new ConflictException(
            `A ${sameName[0].kind} with this name appeared after the preview was created: ${softwareReference(sameName[0].kind, sameName[0].item_number)}.`,
          );
        }
      }
      const cveName = kind ? mutation.cve_name as { vendor: string; product: string } | undefined : undefined;
      if (kind && cveName && mutation.link === true) {
        await this.knownProducts!.link(String(preview.target_entity_id), { kind: 'cve_name', ...cveName }, { manager: context.manager, tenantId: context.tenantId, userId: context.userId, audit });
        return;
      }
      if (cveName) {
        const carrier = await this.cveNames?.technologyOf(context.manager, context.tenantId, cveName);
        if (carrier) throw new ConflictException(`A ${carrier.kind} with this CVE.org name appeared after the preview was created: ${carrier.reference}.`);
        executionFields.cve_names = await this.knownProducts?.spellings(cveName, null, context) ?? [cveName];
      }
      const linkedFields = entityType === 'budget_lines'
        ? await this.linkedExecution(context, mutation, fields, executionFields, null)
        : executionFields;
      const saved = await this.createRecord(context, entityType, linkedFields, audit, NO_LINKED_FILL).catch((error) => {
        if (kind && (error as { getStatus?: () => number })?.getStatus?.() === 409) {
          throw new ConflictException(
            `A ${kind} with this name appeared after the preview was created: ${String(executionFields.name ?? '')}.`,
          );
        }
        throw error;
      });
      // The incident and technology services already write the audit row with the preview's
      // source and reference: the created detail is the snapshot (its viewer stays the author's,
      // even when they no longer see the restricted incident they have just created).
      const snapshot = entityType === 'incidents' || kind
        ? coerceRecord(saved, `created ${config.labelSingular}`)
        : await this.getRecordSnapshot(context, entityType, String((saved as any).id));
      const ref = this.referenceFromRow(entityType, snapshot);
      preview.target_entity_id = ref.id;
      preview.current_values = {
        ...(preview.current_values ?? {}),
        target_ref: ref.ref,
        target_title: ref.label,
      };
      return;
    }
    if (action !== 'update') throw new BadRequestException('Unsupported business record mutation action.');
    if (!preview.target_entity_id) throw new BadRequestException('Preview is missing the target record.');
    // An older route card must not bypass the route command at approval.
    if (entityType === 'interfaces' && Object.keys(fields).some((name) => INTERFACE_ROUTE_FIELDS.has(name))) {
      throw new BadRequestException(INTERFACE_ROUTE_FIELDS_APPROVAL_MESSAGE);
    }

    const expectedValues = coerceRecord(preview.current_values?.values, 'current_values.values');
    // A budget line is locked, by its stored nature, before what the preview saw is compared
    // with what is stored (lock order, `spend/budget-locks.ts`): nothing changes between the check
    // and the write.
    if (entityType === 'budget_lines') {
      const line = await resolveBudgetLine(preview.target_entity_id, context.manager);
      await lockBudgetLine(context.manager, line.nature, context.tenantId, preview.target_entity_id);
    }
    const live = await this.getRecordSnapshot(context, entityType, preview.target_entity_id);
    // A dimension is compared with the live line's value on that dimension (none reads null).
    const liveValues = this.withAnalyticsValueKeys(entityType, live);
    for (const [fieldName, expectedValue] of Object.entries(expectedValues)) {
      if (!sameValue(liveValues[fieldName] ?? null, expectedValue)) {
        const label = await this.conflictLabel(context, entityType, fieldName, mutation.field_labels);
        throw new ConflictException(`${label} changed after the preview was created.`);
      }
    }
    const linkedFields = entityType === 'budget_lines'
      ? await this.linkedExecution(context, mutation, fields, executionFields, live)
      : executionFields;
    try {
      await this.updateRecord(context, entityType, preview.target_entity_id, linkedFields, audit, NO_LINKED_FILL);
    } catch (error) {
      if (entityType === 'incidents' && (error as { getStatus?: () => number })?.getStatus?.() === 423) {
        throw new BadRequestException(PREVIEW_INCIDENT_REVIEW_LOCKED_MESSAGE);
      }
      throw error;
    }
    // The services write their own audit row, with the preview's source and reference (a budget
    // line's or a contract's contacts too, when a new supplier brings theirs).
  }

  /**
   * The fields the services take: the stored dimension keys become
   * `analytics_values: { [dimension id]: value id | null }`, checked again by the
   * write gate.
   */
  private executionFields(fields: Record<string, unknown>): Record<string, unknown> {
    const execution: Record<string, unknown> = {};
    const analyticsValues: Record<string, string | null> = {};
    for (const [fieldName, value] of Object.entries(fields)) {
      const axisId = analyticsAxisIdOfField(fieldName);
      if (axisId) analyticsValues[axisId] = value == null || value === '' ? null : String(value);
      else execution[fieldName] = value;
    }
    if (Object.keys(analyticsValues).length > 0) execution.analytics_values = analyticsValues;
    return execution;
  }

  /** The `update_business_record` drift check, on the fields a completion writes beside the catalog. */
  private async assertTechnologyFieldDrift(
    context: AiExecutionContextWithManager,
    entityType: AiBusinessRecordEntityType,
    technologyId: string,
    expectedValues: Record<string, unknown>,
    storedLabels: unknown,
  ): Promise<void> {
    const fieldNames = Object.keys(expectedValues);
    if (fieldNames.length === 0) return;
    const live = await this.getRecordSnapshot(context, entityType, technologyId);
    for (const fieldName of fieldNames) {
      if (sameValue(live[fieldName] ?? null, expectedValues[fieldName])) continue;
      const label = await this.conflictLabel(context, entityType, fieldName, storedLabels);
      throw new ConflictException(`${label} changed after the preview was created.`);
    }
  }

  /** The label of a field that changed since the preview: a dimension's current name, else the field's label. */
  private async conflictLabel(
    context: AiExecutionContextWithManager,
    entityType: AiBusinessRecordEntityType,
    fieldName: string,
    storedLabels: unknown,
  ): Promise<string> {
    const axisId = analyticsAxisIdOfField(fieldName);
    if (axisId) {
      const axis = (await loadAnalyticsAxes(context.manager, context.tenantId)).find((candidate) => candidate.id === axisId);
      if (axis) return axis.name;
      const stored = storedLabels && typeof storedLabels === 'object' ? (storedLabels as Record<string, unknown>)[fieldName] : null;
      return typeof stored === 'string' && stored ? stored : fieldName;
    }
    return this.getConfig(entityType).fields[fieldName]?.label ?? fieldName;
  }

  /** The incident services' options for a Plaid write: the person's viewer and the preview's audit source. */
  private async incidentWriteOptions(
    context: AiExecutionContextWithManager,
    audit?: ReturnType<typeof buildAiMutationAudit>,
  ) {
    const viewer = await resolveIncidentViewer(context.manager, context.userId, context.tenantId);
    return { manager: context.manager, tenantId: context.tenantId, viewer, ...(audit ? { audit } : {}) };
  }

  private async createRecord(
    context: AiExecutionContextWithManager,
    entityType: AiBusinessRecordEntityType,
    fields: Record<string, unknown>,
    audit?: ReturnType<typeof buildAiMutationAudit>,
    linked?: LinkedFillOptions,
  ): Promise<unknown> {
    switch (entityType) {
      case 'applications':
        return this.applications.create(fields as any, context.userId, { manager: context.manager, tenantId: context.tenantId, audit });
      case 'assets':
        return this.assets.create(fields as any, context.tenantId, context.userId, { manager: context.manager, tenantId: context.tenantId, osSource: 'ai', ...audit, audit });
      case 'contracts':
        return this.contracts.create(fields as any, context.userId, { manager: context.manager, audit });
      case 'projects':
        return this.portfolioProjects.create(fields as any, context.tenantId, context.userId, { manager: context.manager, tenantId: context.tenantId, userId: context.userId, audit });
      case 'requests':
        return this.portfolioRequests.create(fields as any, context.tenantId, context.userId, { manager: context.manager, audit });
      case 'interfaces':
        return this.interfaces.create(fields as any, context.tenantId, context.userId, { manager: context.manager, audit });
      case 'connections':
        return this.connections.create(fields as any, context.tenantId, context.userId, { manager: context.manager, audit });
      case 'budget_lines':
        return this.budgetLines.create(fields, context.userId, { manager: context.manager, ...(audit ? { audit } : {}), ...(linked ? { linked } : {}) });
      case 'incidents':
        return this.incidents.create(fields, context.userId, await this.incidentWriteOptions(context, audit));
      case 'technologies':
      case 'utilities':
        return this.technologies.create(fields as any, {
          kind: softwareKindOf(entityType)!,
          manager: context.manager,
          tenantId: context.tenantId,
          userId: context.userId,
          ...(audit ? { audit } : {}),
        });
    }
  }

  private async updateRecord(
    context: AiExecutionContextWithManager,
    entityType: AiBusinessRecordEntityType,
    id: string,
    fields: Record<string, unknown>,
    audit?: ReturnType<typeof buildAiMutationAudit>,
    linked?: LinkedFillOptions,
  ): Promise<unknown> {
    switch (entityType) {
      case 'applications': {
        // The whole group goes through the writer of the audience, as the page's "Whole group": it adds
        // every company and keeps the departments. A card that cleared it, made before 26.12.4, is refused.
        const { all_companies: allCompanies, ...rest } = fields;
        if (allCompanies !== undefined) {
          if (allCompanies !== true) throw new BadRequestException(WHOLE_GROUP_CLEARED_MESSAGE);
          // A combined edit takes the catalog lock before the audience locks the applications.
          if (Object.keys(rest).length) await this.itOpsSettings.lockClassificationCatalog(context.tenantId, context.manager);
          const stored = await readApplicationAudience(context.manager, context.tenantId, id);
          await this.applications.replaceCompaniesAndDepartments(id, {
            all_companies: true,
            company_ids: [],
            department_ids: stored.departments.map((row) => row.department_id),
          }, context.userId, { manager: context.manager, audit });
          if (Object.keys(rest).length === 0) return this.applications.get(id, { manager: context.manager, tenantId: context.tenantId });
        }
        return this.applications.update(id, rest as any, context.userId, { manager: context.manager, tenantId: context.tenantId, audit });
      }
      case 'assets':
        return this.assets.update(id, fields as any, context.tenantId, context.userId, { manager: context.manager, tenantId: context.tenantId, osSource: 'ai', ...audit, audit });
      case 'contracts':
        return this.contracts.update(id, fields as any, context.userId, { manager: context.manager, audit });
      case 'projects':
        return this.portfolioProjects.update(id, fields as any, context.tenantId, context.userId, { manager: context.manager, tenantId: context.tenantId, userId: context.userId, timeZone: context.timeZone, audit });
      case 'requests':
        return this.portfolioRequests.update(id, fields as any, context.tenantId, context.userId, { manager: context.manager, audit });
      case 'interfaces':
        return this.interfaces.update(id, fields as any, context.tenantId, context.userId, { manager: context.manager, audit });
      case 'connections':
        return this.connections.update(id, fields as any, context.tenantId, context.userId, { manager: context.manager, audit });
      case 'budget_lines':
        return this.budgetLines.update(id, fields, context.userId, { manager: context.manager, ...(audit ? { audit } : {}), ...(linked ? { linked } : {}) });
      case 'incidents':
        return this.incidents.update(id, fields, context.userId, await this.incidentWriteOptions(context, audit));
      case 'technologies':
      case 'utilities':
        return this.technologies.update(id, fields as any, {
          kind: softwareKindOf(entityType)!,
          manager: context.manager,
          tenantId: context.tenantId,
          userId: context.userId,
          ...(audit ? { audit } : {}),
        });
    }
  }

  /**
   * The record as its screen reads it (`get`), with the values Kad writes in the same shape: a
   * connection's servers as their ids.
   */
  private async getRecordSnapshot(
    context: AiExecutionContextWithManager,
    entityType: AiBusinessRecordEntityType,
    id: string,
  ): Promise<Record<string, unknown>> {
    const row = await this.readRecord(context, entityType, id);
    if (entityType === 'connections' && Array.isArray(row?.servers)) {
      return { ...row, servers: (row.servers as Array<{ id?: unknown } | string>).map((server) => (typeof server === 'string' ? server : String(server?.id ?? ''))) };
    }
    if (entityType === 'projects' || entityType === 'requests') {
      // A project's purpose, a request's purpose and risks are the texts of its managed documents.
      const slots = entityType === 'projects' ? { purpose: 'purpose' } : { purpose: 'purpose', risks: 'risks_mitigations' };
      const bodies = (await loadSlotBodies(context.manager, context.tenantId, entityType, [String(row.id)], Object.values(slots) as any[])).get(String(row.id));
      const texts = Object.fromEntries(Object.entries(slots).map(([field, slot]) => [field, bodies?.get(slot) ?? null]));
      return { ...row, ...texts };
    }
    return row;
  }

  private async readRecord(
    context: AiExecutionContextWithManager,
    entityType: AiBusinessRecordEntityType,
    id: string,
  ): Promise<Record<string, unknown>> {
    switch (entityType) {
      case 'applications':
        return this.applications.get(id, {
          manager: context.manager,
          tenantId: context.tenantId,
          accessScope: await resolveBusinessContributorScopeForUser({
            manager: context.manager,
            userId: context.userId,
            tenantId: context.tenantId,
          }, 'applications', 'reader'),
        }) as any;
      case 'assets':
        return this.assets.get(id, { manager: context.manager, tenantId: context.tenantId }) as any;
      case 'contracts':
        return this.contracts.get(id, { manager: context.manager }) as any;
      case 'projects':
        return this.portfolioProjects.get(id, { include: 'relations,financials' }, { manager: context.manager, tenantId: context.tenantId }) as any;
      case 'requests':
        return this.portfolioRequests.get(id, { include: 'relations,financials' }, { manager: context.manager }) as any;
      case 'interfaces':
        return this.interfaces.get(id, { include: 'relations' }, { manager: context.manager }) as any;
      case 'connections':
        return this.connections.get(id, context.tenantId, { manager: context.manager, includeLegs: true }) as any;
      case 'budget_lines':
        return this.budgetLines.get(id, { manager: context.manager }) as any;
      case 'incidents':
        return this.incidents.get(id, await this.incidentWriteOptions(context)) as any;
      case 'technologies':
      case 'utilities':
        return this.technologies.get(id, {
          kind: softwareKindOf(entityType)!,
          manager: context.manager,
          tenantId: context.tenantId,
          userId: context.userId,
        }) as any;
    }
  }
}
