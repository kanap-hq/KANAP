import { accountOfAddress } from '../../users/account-address';
import { readDeploymentDesignations } from '../../app-instances/deployment-designation';
import { deploymentLabel, deploymentOfCompany } from '../../app-instances/deployment-label';
import {
  aiDeploymentCardCompanies,
  aiDeploymentCardLabel,
  aiDeploymentLabel,
  AI_SHARED_DEPLOYMENT_WORDS,
  type AiDeploymentCardPieces,
} from '../ai-deployment-read';
import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { deploymentEnvironmentRefusal } from './ai-interface-change';
import { validate as isUuid } from 'uuid';
import { AuditService } from '../../audit/audit.service';
import { RecordInUseException } from '../../common/record-in-use';
import { lockBudgetLineAt } from '../../spend/budget-locks';
import { dateRecordMarkedMeanwhile, linkedEndOf } from '../../common/relations/linked-ends';
import { assertLinesEditable } from '../../data-access/line-write-checks';
import { assertContractReadable, assertContractsEditable } from '../../data-access/contract-write-checks';
import { parseItemNumber } from '../../common/parse-item-number';
import { escapeRegExp } from '../../common/escape-regexp';
import { budgetLineReferenceNumbers } from '../../common/resolve-item-id';
import { AiPolicyService } from '../ai-policy.service';
import { moduleRightRequired } from '../../auth/module-right-required';
import {
  auditTableOf,
  BUDGET_LINE_PREFIX,
  BUDGET_NATURES,
  linkedLineOf,
  linkedLineOfAnyNature,
  naturesAnd,
  type BudgetNature,
} from '../../spend/budget-nature';
import { presentChild } from '../../spend/budget-line-presentation';
import { LocationSubItem } from '../../locations/location-sub-item.entity';
import {
  applicationParticipantCondition,
  resolveBusinessContributorScopeForUser,
} from '../../auth/business-contributor-scope';
import { aiParticipationScopeSql } from '../query/ai-query-scope.util';
import { SupplierContactsService } from '../../suppliers/supplier-contacts.service';
import { AssetsService } from '../../assets/services/assets.service';
import { LocationsService } from '../../locations/locations.service';
import { applicationCompanyRequired } from '../../applications/application-rules';
import { ApplicationsOwnersService } from '../../applications/services/applications-owners.service';
import { bindingUsageFingerprint, type CompanyRemoval, type CompanyRemovalItem } from '../../applications/application-company-removal';
import { InterfacesService } from '../../interfaces/services/interfaces.service';
import { assertRestrictionAdds, interfaceEndApplications } from '../../interfaces/interface-companies';
import { AiMutationPreview } from '../ai-mutation-preview.entity';
import { AiExecutionContextWithManager, AiMutationPreviewChangeDto, AiPreviewRelationItem } from '../ai.types';
import { AiMutationAuditOptions, buildAiMutationAudit } from './ai-mutation-audit.util';
import { companyRemovalCardChanges, companyRemovalRefusal, DEPLOYMENTS_DELETED_DIRECT_LABEL, DEPLOYMENTS_DELETED_LABEL, removalTitlesKey, storedCompanyRemoval, storedUnboundSteps, type UnboundStep } from './ai-company-removal-card';
import { firstReturnedRow } from '../../analytics/analytics-context';
import {
  afterExecutionRollback,
  AiMutationPreviewPresentation,
  AiPreparedMutationPreview,
} from './ai-mutation-operation.types';
import { AiTaskMutationSupportService } from './ai-task-mutation-support.service';
import { assertClusterMemberCandidates, clusterOsWithMembersRefusal, lockClusterForMembers } from '../../assets/asset-rules';
import {
  assignmentInheritedRefusal,
  inheritedClustersOf,
  inheritingMembersOf,
  lockAssignmentClusters,
  mergeAbsorbed,
  normalizeServerRole,
} from '../../app-asset-assignments/cluster-assignment-rules';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { findCatalogOption } from '../../it-ops-settings/catalog-resolve';
import { withShippedLabels } from '../../it-ops-settings/catalog-shipped-labels';
import {
  assertNotPlacedByCluster,
  hostLinksToReplace,
  replaceHostLinks,
  type ReplacedHostLink,
} from '../../assets/placement-rules';
import { AiWriteLanguage, previewSummaryText, quoted, writeActionText } from '../ai-write-texts';
import { nameWithoutLeadingReference } from './name-without-leading-reference';
import { ROW_AUDITED_RELATIONS, SCREEN_SERVICE_RELATIONS, screenLockOf, screenTraceOf } from './ai-relation-screen-audit';
import {
  PortfolioRelationsService,
  type ProjectRelationsAccess,
  type RequestRelationsAccess,
} from '../../portfolio/portfolio-relations.service';
import { LINKED_MODULE_RESOURCES, linkedParticipationScope } from '../../common/relations/linked-reads';
import { idsInScope } from '../../portfolio/portfolio-linked-reads';
import { SUPPLIER_CONTACT_ROLE_LABELS, supplierContactRoleOf } from '../import/ai-import-code-labels';
import { aiNamesLanguage, ENVIRONMENT_LABELS } from '../ai-code-names';
import { AppInstancesService, lockApplicationDeployments } from '../../app-instances/app-instances.service';
import { leaveServers, matchDeclaredAgain } from '../../applications/application-software';
import { TechnologyCpeEvents } from '../../technologies/technology-cpe-events';
import { resolveAiEntityReference } from '../ai-entity-reference.util';

export const AI_RELATION_ENTITY_TYPES = [
  'applications',
  'assets',
  'suppliers',
  'contracts',
  'budget_lines',
  'projects',
  'requests',
  'locations',
  'interfaces',
] as const;

export type AiRelationEntityType = typeof AI_RELATION_ENTITY_TYPES[number];

export type AiUpdateEntityRelationsInput = {
  entity_type: AiRelationEntityType;
  ref: string;
  relation: string;
  add?: unknown[];
  remove?: unknown[];
};

type RelationTarget =
  | 'applications'
  | 'assets'
  | 'budget_lines'
  | 'business_processes'
  | 'companies'
  | 'contacts'
  | 'contracts'
  | 'departments'
  | 'interfaces'
  | 'projects'
  | 'requests'
  | 'suppliers'
  | 'users';

type RelationKind =
  | 'app_asset_assignments'
  | 'app_deployments'
  | 'asset_relations'
  | 'contact_role'
  | 'link'
  | 'location_external_contacts'
  | 'location_internal_contacts'
  | 'owner_role'
  | 'simple'
  | 'sub_locations'
  | 'supplier_contacts';

type SimpleRelationConfig = {
  kind: 'simple';
  sourceEntity: AiRelationEntityType;
  relation: string;
  label: string;
  table: string;
  sourceColumn: string;
  targetColumn: string;
  target: RelationTarget;
  businessResource: string;
};

type SpecialRelationConfig = {
  kind: Exclude<RelationKind, 'simple'>;
  sourceEntity: AiRelationEntityType;
  relation: string;
  label: string;
  businessResource: string;
};

type RelationConfig = SimpleRelationConfig | SpecialRelationConfig;

/**
 * The target families a Business Contributor reads inside their participation: a relation shows,
 * adds and removes only the links to the records they read, and keeps the others.
 */
const PARTICIPATION_TARGETS: Partial<Record<RelationTarget, 'applications' | 'projects'>> = {
  applications: 'applications',
  projects: 'projects',
};

/** The module whose read a link to a record of the target family asks for (`common/relations/linked-reads.ts`). */
const RELATION_TARGET_READ_RESOURCES: Partial<Record<string, string>> = {
  applications: LINKED_MODULE_RESOURCES.applications,
  assets: LINKED_MODULE_RESOURCES.assets,
  budget_lines: LINKED_MODULE_RESOURCES.budget,
  contracts: LINKED_MODULE_RESOURCES.contracts,
  projects: LINKED_MODULE_RESOURCES.projects,
};

type ResolvedReference = {
  id: string;
  ref: string | null;
  label: string;
  row: Record<string, unknown>;
};

type RelationItem = {
  key: string;
  label: string;
  payload: Record<string, unknown>;
};

// Both natures are one `budget_lines` relation family (`spend_items`, `spend/budget-nature.ts`):
// a relation reads and replaces the links to the lines of both natures, naming the nature in its
// SQL (`targetSql`), and a CAPEX line's own rows keep their CAPEX audit table names
// (`ai-relation-screen-audit.ts`, `auditTableOf`).
const SIMPLE_RELATIONS: SimpleRelationConfig[] = [
  { sourceEntity: 'applications', relation: 'companies', label: 'Companies', table: 'application_companies', sourceColumn: 'application_id', targetColumn: 'company_id', target: 'companies', businessResource: 'applications', kind: 'simple' },
  { sourceEntity: 'applications', relation: 'departments', label: 'Departments', table: 'application_departments', sourceColumn: 'application_id', targetColumn: 'department_id', target: 'departments', businessResource: 'applications', kind: 'simple' },
  { sourceEntity: 'applications', relation: 'budget_lines', label: 'Budget Lines', table: 'application_spend_items', sourceColumn: 'application_id', targetColumn: 'spend_item_id', target: 'budget_lines', businessResource: 'applications', kind: 'simple' },
  { sourceEntity: 'applications', relation: 'contracts', label: 'Contracts', table: 'application_contracts', sourceColumn: 'application_id', targetColumn: 'contract_id', target: 'contracts', businessResource: 'applications', kind: 'simple' },
  { sourceEntity: 'applications', relation: 'projects', label: 'Projects', table: 'application_projects', sourceColumn: 'application_id', targetColumn: 'project_id', target: 'projects', businessResource: 'applications', kind: 'simple' },

  { sourceEntity: 'assets', relation: 'budget_lines', label: 'Budget Lines', table: 'asset_spend_items', sourceColumn: 'asset_id', targetColumn: 'spend_item_id', target: 'budget_lines', businessResource: 'infrastructure', kind: 'simple' },
  { sourceEntity: 'assets', relation: 'contracts', label: 'Contracts', table: 'asset_contracts', sourceColumn: 'asset_id', targetColumn: 'contract_id', target: 'contracts', businessResource: 'infrastructure', kind: 'simple' },
  { sourceEntity: 'assets', relation: 'projects', label: 'Projects', table: 'asset_projects', sourceColumn: 'asset_id', targetColumn: 'project_id', target: 'projects', businessResource: 'infrastructure', kind: 'simple' },
  { sourceEntity: 'assets', relation: 'cluster_members', label: 'Cluster Members', table: 'asset_cluster_members', sourceColumn: 'cluster_id', targetColumn: 'asset_id', target: 'assets', businessResource: 'infrastructure', kind: 'simple' },

  { sourceEntity: 'contracts', relation: 'budget_lines', label: 'Budget Lines', table: 'contract_spend_items', sourceColumn: 'contract_id', targetColumn: 'spend_item_id', target: 'budget_lines', businessResource: 'contracts', kind: 'simple' },

  { sourceEntity: 'budget_lines', relation: 'applications', label: 'Applications', table: 'application_spend_items', sourceColumn: 'spend_item_id', targetColumn: 'application_id', target: 'applications', businessResource: 'budget', kind: 'simple' },
  { sourceEntity: 'budget_lines', relation: 'projects', label: 'Projects', table: 'portfolio_project_opex', sourceColumn: 'opex_id', targetColumn: 'project_id', target: 'projects', businessResource: 'budget', kind: 'simple' },
  { sourceEntity: 'budget_lines', relation: 'contracts', label: 'Contracts', table: 'contract_spend_items', sourceColumn: 'spend_item_id', targetColumn: 'contract_id', target: 'contracts', businessResource: 'budget', kind: 'simple' },

  { sourceEntity: 'projects', relation: 'applications', label: 'Applications', table: 'application_projects', sourceColumn: 'project_id', targetColumn: 'application_id', target: 'applications', businessResource: 'portfolio_projects', kind: 'simple' },
  { sourceEntity: 'projects', relation: 'assets', label: 'Assets', table: 'asset_projects', sourceColumn: 'project_id', targetColumn: 'asset_id', target: 'assets', businessResource: 'portfolio_projects', kind: 'simple' },
  { sourceEntity: 'projects', relation: 'budget_lines', label: 'Budget Lines', table: 'portfolio_project_opex', sourceColumn: 'project_id', targetColumn: 'opex_id', target: 'budget_lines', businessResource: 'portfolio_projects', kind: 'simple' },
  { sourceEntity: 'projects', relation: 'business_processes', label: 'Business Processes', table: 'portfolio_project_business_processes', sourceColumn: 'project_id', targetColumn: 'business_process_id', target: 'business_processes', businessResource: 'portfolio_projects', kind: 'simple' },

  { sourceEntity: 'requests', relation: 'applications', label: 'Applications', table: 'portfolio_request_applications', sourceColumn: 'request_id', targetColumn: 'application_id', target: 'applications', businessResource: 'portfolio_requests', kind: 'simple' },
  { sourceEntity: 'requests', relation: 'assets', label: 'Assets', table: 'portfolio_request_assets', sourceColumn: 'request_id', targetColumn: 'asset_id', target: 'assets', businessResource: 'portfolio_requests', kind: 'simple' },
  { sourceEntity: 'requests', relation: 'budget_lines', label: 'Budget Lines', table: 'portfolio_request_opex', sourceColumn: 'request_id', targetColumn: 'opex_id', target: 'budget_lines', businessResource: 'portfolio_requests', kind: 'simple' },
  { sourceEntity: 'requests', relation: 'business_processes', label: 'Business Processes', table: 'portfolio_request_business_processes', sourceColumn: 'request_id', targetColumn: 'business_process_id', target: 'business_processes', businessResource: 'portfolio_requests', kind: 'simple' },

  // The restriction of an interface (`interfaces/interface-companies.ts`), written by its service.
  { sourceEntity: 'interfaces', relation: 'companies', label: 'Companies', table: 'interface_companies', sourceColumn: 'interface_id', targetColumn: 'company_id', target: 'companies', businessResource: 'applications', kind: 'simple' },
];

const SPECIAL_RELATIONS: SpecialRelationConfig[] = [
  { sourceEntity: 'applications', relation: 'owners', label: 'Owners', kind: 'owner_role', businessResource: 'applications' },
  { sourceEntity: 'applications', relation: 'support_contacts', label: 'Support Contacts', kind: 'contact_role', businessResource: 'applications' },
  { sourceEntity: 'applications', relation: 'asset_assignments', label: 'Asset Assignments', kind: 'app_asset_assignments', businessResource: 'applications' },
  { sourceEntity: 'applications', relation: 'deployments', label: 'Deployments', kind: 'app_deployments', businessResource: 'applications' },
  { sourceEntity: 'applications', relation: 'links', label: 'Links', kind: 'link', businessResource: 'applications' },

  { sourceEntity: 'assets', relation: 'support_contacts', label: 'Support Contacts', kind: 'contact_role', businessResource: 'infrastructure' },
  { sourceEntity: 'assets', relation: 'relations', label: 'Asset Relations', kind: 'asset_relations', businessResource: 'infrastructure' },
  { sourceEntity: 'assets', relation: 'links', label: 'Links', kind: 'link', businessResource: 'infrastructure' },

  { sourceEntity: 'suppliers', relation: 'contacts', label: 'Contacts', kind: 'supplier_contacts', businessResource: 'suppliers' },
  { sourceEntity: 'contracts', relation: 'contacts', label: 'Contacts', kind: 'contact_role', businessResource: 'contracts' },
  { sourceEntity: 'contracts', relation: 'links', label: 'Links', kind: 'link', businessResource: 'contracts' },
  { sourceEntity: 'budget_lines', relation: 'contacts', label: 'Contacts', kind: 'contact_role', businessResource: 'budget' },
  { sourceEntity: 'budget_lines', relation: 'links', label: 'Links', kind: 'link', businessResource: 'budget' },

  { sourceEntity: 'locations', relation: 'internal_contacts', label: 'Internal Contacts', kind: 'location_internal_contacts', businessResource: 'locations' },
  { sourceEntity: 'locations', relation: 'external_contacts', label: 'External Contacts', kind: 'location_external_contacts', businessResource: 'locations' },
  { sourceEntity: 'locations', relation: 'links', label: 'Links', kind: 'link', businessResource: 'locations' },
  { sourceEntity: 'locations', relation: 'sub_locations', label: 'Sub-locations', kind: 'sub_locations', businessResource: 'locations' },
];

const RELATION_CONFIGS: RelationConfig[] = [...SIMPLE_RELATIONS, ...SPECIAL_RELATIONS];
const BUSINESS_RESOURCES = Array.from(new Set(RELATION_CONFIGS.map((config) => config.businessResource)));

export const AI_RELATION_BUSINESS_RESOURCES = BUSINESS_RESOURCES;

export function getAiRelationBusinessResource(entityType: unknown, relation: unknown): string {
  return getRelationConfig(entityType, relation).businessResource;
}

function getRelationConfig(entityType: unknown, relation: unknown): RelationConfig {
  const normalizedEntity = String(entityType || '').trim() as AiRelationEntityType;
  const normalizedRelation = normalizeKey(String(relation || ''));
  const config = RELATION_CONFIGS.find((item) => item.sourceEntity === normalizedEntity && item.relation === normalizedRelation);
  if (!config) {
    const supported = RELATION_CONFIGS
      .filter((item) => item.sourceEntity === normalizedEntity)
      .map((item) => item.relation)
      .join(', ');
    throw new BadRequestException(
      supported
        ? `Unsupported relation "${relation}" for ${normalizedEntity}. Supported relations: ${supported}.`
        : `Unsupported relation entity type "${entityType}".`,
    );
  }
  return config;
}

function normalizeKey(value: string): string {
  return String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function textOrNull(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text || null;
}

/** The families a relation names by their `item_number` reference (`resolveAiEntityReference`). */
const NUMBERED_REFERENCE_FAMILIES: ReadonlySet<string> = new Set(['contacts', 'suppliers', 'contracts', 'companies', 'departments']);

/** The keys a relation item names a contact or a user under, in the order they are read. */
const CONTACT_REF_KEYS = ['contact_ref', 'contact_id', 'contact', 'email', 'ref', 'id', 'name'];
const USER_REF_KEYS = ['user_ref', 'user_id', 'user', 'email', 'ref', 'id', 'name'];

/**
 * The reference a relation item gives under the first of `keys` it carries (one level down when the
 * value is itself an object: `{ contact: { ref: 'CTCT-2' } }`), or the item itself when it is a
 * plain value. Never the text of an object: an item with none of the keys names nothing.
 */
function itemRefOf(raw: unknown, keys: string[]): string | null {
  if (raw == null) return null;
  if (typeof raw !== 'object') return textOrNull(raw);
  if (Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  for (const key of keys) {
    const value = item[key];
    const ref = value != null && typeof value === 'object' ? itemRefOf(value, ['ref', 'id', 'email', 'name']) : textOrNull(value);
    if (ref) return ref;
  }
  return null;
}

/** The role an item says, as text: `role` (or `{ code }` under it), `contact_role`, `role_code`. */
function roleTextOf(item: Record<string, unknown>): string | null {
  const value = item.role ?? item.contact_role ?? item.role_code;
  if (value != null && typeof value === 'object') return textOrNull(objectValue(value).code ?? objectValue(value).value);
  return textOrNull(value);
}

/**
 * The roles of a supplier's, a contract's or a budget line's contact as the refusals the model reads
 * name them: by the words of the contact's page in the person's language (`contacts.roles`), never
 * by their codes, so that the model asks with the words the person sees. `of` names one role, and
 * keeps a text no role is (an application's support role) as it is.
 */
type ContactRoleWords = { all: string; of: (role: string | null | undefined) => string };

async function contactRoleWords(context: AiExecutionContextWithManager): Promise<ContactRoleWords> {
  const language = await aiNamesLanguage(context.manager, context.tenantId, context.userId, context.screenLanguage);
  const names = SUPPLIER_CONTACT_ROLE_LABELS[language];
  return {
    all: Object.values(names).join(', '),
    of: (role) => (role ? (Object.hasOwn(names, role) ? names[role] : role) : 'none'),
  };
}

/** A text as its words compare: case and accents aside. */
function plainWords(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * Whether the person said this contact role in the conversation (Kad's chat): the role's code or
 * one of its words in the four languages begins a word of one of their messages, on its first six
 * letters (`technisch` says `Technik`, `autres` says `Autre`). The model sometimes picks a role the
 * person never said (lot K2d, browser pass of 24/11): the addition then reads as one without a role,
 * so that the person is asked. Outside a conversation (the MCP server, an agent), the role given is
 * taken.
 */
async function personSaidContactRole(context: AiExecutionContextWithManager, code: string): Promise<boolean> {
  if (context.surface !== 'chat' || !context.conversationId) return true;
  const rows: Array<{ content: string | null }> = await context.manager.query(
    `SELECT content FROM ai_messages WHERE tenant_id = $1 AND conversation_id = $2 AND role = 'user'`,
    [context.tenantId, context.conversationId],
  );
  const said = plainWords(rows.map((row) => row.content ?? '').join('\n'));
  const stems = [code, ...Object.values(SUPPLIER_CONTACT_ROLE_LABELS).map((labels) => labels[code])]
    .filter((word): word is string => !!word)
    .map((word) => escapeRegExp(plainWords(word).slice(0, 6)));
  return stems.some((stem) => new RegExp(`(^|[^\\p{L}\\p{N}])${stem}`, 'u').test(said));
}

/**
 * The role of a supplier's, a contract's or a budget line's contact: its code, read from the code or
 * from its word in any of the four languages (`supplierContactRoleOf`). Their screens ask it in the
 * dialog, with nothing chosen beforehand: an addition without a role, with another word, or with a
 * role the person did not say in the conversation (`personSaidContactRole`), is refused before the
 * card, so that the model asks for it. A removal reads the role said, as given when it is none of
 * the four (it names a link the record may not have), and null when none is said.
 */
async function supplierContactRole(context: AiExecutionContextWithManager, item: Record<string, unknown>, mode: 'add' | 'remove'): Promise<string | null> {
  const given = roleTextOf(item);
  const givenCode = given ? supplierContactRoleOf(given) : null;
  const said = mode === 'add' && givenCode && !(await personSaidContactRole(context, givenCode)) ? null : given;
  if (!said) {
    if (mode === 'remove') return null;
    const words = await contactRoleWords(context);
    throw new BadRequestException(`A contact role is required, one of: ${words.all}. Ask the person which one with these words; nothing was prepared.`);
  }
  const code = supplierContactRoleOf(said);
  if (code) return code;
  if (mode === 'remove') return said;
  const words = await contactRoleWords(context);
  throw new BadRequestException(`"${said}" is not a contact role. The roles are: ${words.all}; nothing was prepared.`);
}

/**
 * ` AND EXISTS (...)`: a line's child row (`<alias>.spend_item_id`) belongs to a line of `nature`,
 * or of either nature when it is not known (the preview reads before the line is locked).
 */
function lineScope(alias: string, nature: BudgetNature | null): string {
  return nature
    ? linkedLineOf(`${alias}.tenant_id`, `${alias}.spend_item_id`, nature)
    : linkedLineOfAnyNature(`${alias}.tenant_id`, `${alias}.spend_item_id`);
}

function coerceItemArray(value: unknown, label: string): unknown[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new BadRequestException(`${label} must be an array.`);
  return value;
}

function relationItemSignature(items: RelationItem[]): string {
  return JSON.stringify(
    items
      .map((item) => ({ key: item.key, payload: normalizePayload(item.payload) }))
      .sort((a, b) => a.key.localeCompare(b.key)),
  );
}

function normalizePayload(payload: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(payload)
      .filter(([, value]) => value !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => [key, value instanceof Date ? value.toISOString() : value]),
  );
}

function itemListLabel(items: RelationItem[]): string | null {
  if (items.length === 0) return null;
  return items.map((item) => item.label).join(', ');
}

/** The relation kinds whose items carry a role, sent to the card by code. */
const ROLE_RELATION_KINDS: ReadonlySet<RelationKind> = new Set<RelationKind>([
  'owner_role',
  'contact_role',
  'supplier_contacts',
  'asset_relations',
  'app_asset_assignments',
  'location_internal_contacts',
  'location_external_contacts',
]);

/** The records whose contacts take a supplier contact role (`supplier_contact_role`); applications and assets take a typed role. */
const SUPPLIER_ROLE_CONTACT_SOURCES: ReadonlySet<AiRelationEntityType> = new Set<AiRelationEntityType>(['contracts', 'budget_lines']);

/**
 * A relation item for the card: the name, and the role by its code, read back from the label the item
 * was given (`resolve*Input`, `load*`), which joins them in a fixed form. Previews made before keep
 * their items, so the label is the one stored source; a label in another form shows as it is.
 */
function relationItemForCard(config: RelationConfig, item: RelationItem, deploymentText?: (item: RelationItem) => string | null): AiPreviewRelationItem {
  const plain: AiPreviewRelationItem = { name: item.label, role: null };
  const between = (prefix: string, suffix: string): string | null => {
    const label = item.label;
    if (label.length <= prefix.length + suffix.length || !label.startsWith(prefix) || !label.endsWith(suffix)) return null;
    return label.slice(prefix.length, label.length - suffix.length).trim() || null;
  };
  switch (config.kind) {
    case 'owner_role': {
      const code = textOrNull(item.payload.owner_type);
      const name = code ? between(`${code.toUpperCase()} owner: `, '') : null;
      return code && name ? { name, role: { kind: 'owner', code } } : plain;
    }
    case 'contact_role':
    case 'supplier_contacts':
    case 'location_internal_contacts':
    case 'location_external_contacts': {
      const code = textOrNull(item.payload.role);
      if (!code) return plain;
      const name = between('', ` - ${code}`);
      const kind = config.kind === 'supplier_contacts' || (config.kind === 'contact_role' && SUPPLIER_ROLE_CONTACT_SOURCES.has(config.sourceEntity))
        ? 'contact'
        : 'text';
      return name ? { name, role: { kind, code } } : plain;
    }
    case 'asset_relations': {
      const code = textOrNull(item.payload.relation_type);
      const name = code ? between(`${code}: `, '') : null;
      return code && name ? { name, role: { kind: 'asset_relation', code } } : plain;
    }
    case 'app_asset_assignments': {
      // The label the item was given starts with its deployment's label in English ("prod · Armor SA"),
      // or its environment; the card names the deployment in the person's language (`deploymentText`).
      const stored = textOrNull(item.payload.deployment_label) ?? textOrNull(item.payload.environment);
      const code = textOrNull(item.payload.role);
      const name = stored && code ? between(`${stored}: `, ` (${code})`) : null;
      const environment = deploymentText?.(item) ?? stored;
      return environment && code && name ? { name, role: { kind: 'server_role', code }, environment } : plain;
    }
    default:
      return plain;
  }
}

/**
 * An asset a sub-location's removal leaves without a sub-location, its name `null` for a person who
 * does not read the assets (the card counts it then, as the screen's confirmation does).
 */
type DetachedAsset = { id: string; name: string | null };

/**
 * What an application's companies or departments change in the other set (`audienceEffects`): a
 * department added brings its company, a company removed takes its departments. `removal`: the
 * thread of the companies removed (`application-company-removal.ts`), shown on the card and run whole
 * by the approval.
 */
type AudienceEffects = {
  companies_added: DetachedAsset[];
  departments_removed: DetachedAsset[];
  removal?: { fingerprint: string; items: CompanyRemovalItem[]; unbound_steps?: UnboundStep[] } | null;
};

/**
 * The guided removal a card runs besides an application's companies (`application-company-removal.ts`):
 * the bindings a deployment's companies or an interface's restriction would leave out of rule I3 (and
 * a deployment emptied), shown on the card, run whole by the approval with its fingerprint.
 */
type ThreadRemoval = { fingerprint: string; items: CompanyRemovalItem[]; unbound_steps?: UnboundStep[] };

/** The label of the deployment a card changes, before and after, by its pieces (`aiDeploymentCardLabel`). */
/** `emptied`: a deletion by the removal of its last company (`companies: []`), not asked directly. */
type DeploymentCard = { before: AiDeploymentCardPieces | null; after: AiDeploymentCardPieces | null; emptied?: true };

/** The assets named on a card before their count: the first ones, then "+N". */
const DETACHED_ASSETS_NAMED = 10;

/** The host/asset pairs of a placement list, in a stable form for the execution comparison. */
function audienceSignature(effects: AudienceEffects | null): string {
  const ids = (rows: DetachedAsset[] | undefined) => (rows ?? []).map((row) => row.id).sort().join(',');
  return `${ids(effects?.companies_added)}|${ids(effects?.departments_removed)}|${effects?.removal?.fingerprint ?? ''}|${removalTitlesKey(effects?.removal)}`;
}

function replacedHostLinkSignature(links: ReplacedHostLink[]): string {
  return links.map((link) => `${link.host_id}:${link.asset_id}`).sort().join('|');
}

function objectValue(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

/**
 * A relation writer that wrote fewer rows than it had to refuses: the card never says "done" for a
 * write that did not happen (a data-access policy hid the row, or it changed since it was read).
 * The approval's transaction is rolled back with it.
 */
function assertWritten(label: string, written: number, expected = 1): void {
  if (written < expected) throw new ConflictException(`${label} could not be changed: nothing was written.`);
}

/** The fields of a deployment the assistant writes: the Deployments tab's dialog, and the region and zone `AppInstancesService` takes. */
const DEPLOYMENT_FIELDS = ['environment', 'name', 'lifecycle', 'sso_enabled', 'mfa_supported', 'base_url', 'region', 'zone', 'notes'] as const;

const DEPLOYMENT_FIELD_LABELS: Readonly<Record<(typeof DEPLOYMENT_FIELDS)[number], string>> = {
  environment: 'Environment',
  name: 'Name',
  lifecycle: 'Lifecycle',
  sso_enabled: 'SSO',
  mfa_supported: 'MFA',
  base_url: 'URL',
  region: 'Region',
  zone: 'Zone',
  notes: 'Notes',
};

/**
 * A deployment's item: its id as key, its environment as label. `key`: the card's key of a
 * deployment it creates (`new:<environment>`, or the id an undone deletion had), whose payload holds
 * no id: the row a preview's rehearsal stored is gone. Its companies by id, sorted (none: shared),
 * as stored (`company_ids`) or as the service answers them (`companies`).
 */
function deploymentItem(row: Record<string, unknown>, key: string = String(row.id)): RelationItem {
  const companies = Array.isArray(row.company_ids)
    ? row.company_ids.map(String)
    : Array.isArray(row.companies) ? row.companies.map((company: any) => String(company.id)) : [];
  return {
    key,
    label: String(row.environment),
    payload: {
      id: key === String(row.id) ? key : null,
      environment: String(row.environment),
      name: textOrNull(row.name),
      company_ids: companies.map((id) => id.toLowerCase()).sort(),
      lifecycle: textOrNull(row.lifecycle),
      sso_enabled: row.sso_enabled === true,
      mfa_supported: row.mfa_supported === true,
      base_url: textOrNull(row.base_url),
      region: textOrNull(row.region),
      zone: textOrNull(row.zone),
      notes: textOrNull(row.notes),
    },
  };
}

type NamedDeployment = { id: string; environment: string; name?: unknown; company_ids?: unknown; lifecycle?: unknown; base_url?: unknown; label?: unknown };

/** The refusal of a designation several deployments answer: their labels, for the model to ask the person which one. */
function deploymentTie(said: string, candidates: readonly NamedDeployment[]): BadRequestException {
  const listed = candidates
    .map((deployment) => [`deployment_id ${deployment.id}`, textOrNull(deployment.label), textOrNull(deployment.lifecycle), textOrNull(deployment.base_url)].filter(Boolean).join(', '))
    .join('; ');
  return new BadRequestException(
    `${candidates.length} deployments of this application answer ${said}: ${listed}. Ask the person which one, then name it by its deployment_id; nothing was prepared.`,
  );
}

/**
 * The deployment of an application a write names (`ref`): by its id, as the application's read
 * gives it, else by its environment while one deployment only is in it. When several are, the
 * assistant does not choose: the refusal lists them by their label ("prod · Armor SA"), for the
 * model to ask the person which one.
 */
export function pickDeployment<T extends NamedDeployment>(deployments: readonly T[], ref: string): T {
  const said = ref.trim();
  if (isUuid(said)) {
    const found = deployments.find((deployment) => deployment.id.toLowerCase() === said.toLowerCase());
    if (!found) throw new NotFoundException(`This application has no deployment ${said}.`);
    return found;
  }
  const environment = normalizeKey(said);
  const matching = deployments.filter((deployment) => deployment.environment === environment);
  if (matching.length === 0) throw new NotFoundException(`This application has no deployment in ${environment}.`);
  if (matching.length > 1) {
    const listed = matching
      .map((deployment) => [`deployment_id ${deployment.id}`, textOrNull(deployment.label), textOrNull(deployment.lifecycle), textOrNull(deployment.base_url)].filter(Boolean).join(', '))
      .join('; ');
    throw new BadRequestException(
      `This application has ${matching.length} deployments in ${environment}: ${listed}. Ask the person which one, then name it by its deployment_id; nothing was prepared.`,
    );
  }
  return matching[0];
}

/** The deployment a card changes: created (`before` null), changed, or deleted (`after` null). */
type DeploymentChange = { before: RelationItem | null; after: RelationItem | null };

function deploymentMove({ before, after }: DeploymentChange) {
  if (!before?.payload.id || !after || before.payload.environment === after.payload.environment) return null;
  return { deploymentId: String(before.payload.id), environment: String(after.payload.environment) };
}

/**
 * The one deployment a card changes, so that the card names it and each field it changes; none when
 * the items are equal. A card that would change several is refused: the model asks once per deployment.
 */
function deploymentChange(currentItems: RelationItem[], nextItems: RelationItem[]): DeploymentChange {
  const currentByKey = new Map(currentItems.map((item) => [item.key, item]));
  const nextKeys = new Set(nextItems.map((item) => item.key));
  const changes: DeploymentChange[] = [
    ...currentItems.filter((item) => !nextKeys.has(item.key)).map((item) => ({ before: item, after: null })),
    ...nextItems
      .filter((item) => !currentByKey.has(item.key) || relationItemSignature([item]) !== relationItemSignature([currentByKey.get(item.key)!]))
      .map((item) => ({ before: currentByKey.get(item.key) ?? null, after: item })),
  ];
  if (changes.length > 1) {
    throw new BadRequestException('A card changes one deployment: call update_entity_relations once for each deployment; nothing was prepared.');
  }
  return changes[0] ?? { before: null, after: null };
}

/** A deployment's entry that gives `companies` as an empty list, without `shared: true`. */
function emptyCompanyList(item: Record<string, unknown>): boolean {
  if (item.shared === true || item.companies === undefined || item.companies === null) return false;
  if (Array.isArray(item.companies)) return item.companies.length === 0;
  return !String(item.companies).split(/[;,]/).some((ref) => textOrNull(ref));
}

/** A deployment's value on the card: a yes or no for the two switches, the text otherwise. */
function deploymentValueText(value: unknown): string | null {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return textOrNull(value);
}

/**
 * A shared deployment still used is not deleted (the service's `DEPLOYMENT_IN_USE`): it names no
 * company, so no guided removal takes what it carries. The refusal counts its uses and says what to
 * do first, in English for the model (`DEPLOYMENT_IN_USE_PATTERN` words it on a failed card).
 */
export function deploymentInUseRefusal(usages: Array<{ type: string; total: number }>): ConflictException {
  const counted = (type: string, one: string) => {
    const total = usages.find((usage) => usage.type === type)?.total ?? 0;
    return total > 0 ? `${total} ${one}${total > 1 ? 's' : ''}` : null;
  };
  const uses = [counted('interface_bindings', 'interface flow'), counted('server_assignments', 'server assignment')].filter(Boolean).join(' and ');
  return new ConflictException(
    `This shared deployment is still used by ${uses}. `
    + 'Remove its servers (relation asset_assignments) and its interface flows (the Instances tab of each interface) first, then delete it. Nothing was deleted.',
  );
}

@Injectable()
export class AiRelationMutationSupportService {
  constructor(
    private readonly audit: AuditService,
    private readonly supplierContacts: SupplierContactsService,
    private readonly taskSupport: AiTaskMutationSupportService,
    private readonly itOpsSettings: ItOpsSettingsService,
    @Optional() private readonly policy?: AiPolicyService,
    @Optional() private readonly portfolioRelations?: PortfolioRelationsService,
    @Optional() private readonly assets?: AssetsService,
    @Optional() private readonly locations?: LocationsService,
    @Optional() private readonly applicationsOwners?: ApplicationsOwnersService,
    @Optional() private readonly interfaces?: InterfacesService,
    @Optional() private readonly appInstances?: AppInstancesService,
    @Optional() private readonly cpeEvents?: TechnologyCpeEvents,
  ) {}

  /**
   * A Plaid write of linked records needs a read of their module besides the source's own level,
   * as the Relations tab and its routes: a contract's budget lines need the budget reader level
   * (spec §4.3, lot 5), an application's projects the projects reader level, and so on.
   */
  private async assertLinkedModuleRead(context: AiExecutionContextWithManager, config: RelationConfig): Promise<void> {
    // An application's server assignments change the servers too: the Deployments tab and its
    // routes ask the member level on the infrastructure.
    if (config.kind === 'app_asset_assignments') {
      await this.policy?.assertBusinessPermission(context, LINKED_MODULE_RESOURCES.assets, 'member', context.manager);
      return;
    }
    if (config.kind !== 'simple') return;
    const resource = RELATION_TARGET_READ_RESOURCES[config.target];
    if (!resource) return;
    await this.policy?.assertBusinessPermission(context, resource, 'reader', context.manager);
  }

  getSupportedRelationDescriptions(): string[] {
    const byEntity = new Map<string, string[]>();
    for (const config of RELATION_CONFIGS) {
      const values = byEntity.get(config.sourceEntity) ?? [];
      values.push(config.relation);
      byEntity.set(config.sourceEntity, values);
    }
    return Array.from(byEntity.entries()).map(([entity, relations]) => `${entity}: ${relations.join(', ')}`);
  }

  async prepareUpdatePreview(
    context: AiExecutionContextWithManager,
    input: AiUpdateEntityRelationsInput,
  ): Promise<AiPreparedMutationPreview> {
    const config = getRelationConfig(input.entity_type, input.relation);
    const target = await this.resolveSource(context, config.sourceEntity, input.ref);
    await this.assertLinkedModuleRead(context, config);
    const currentItems = await this.loadRelationItems(context, config, target.id);
    const askedItems = await this.computeNextItems(context, config, target.id, currentItems, input);
    if (relationItemSignature(currentItems) === relationItemSignature(askedItems)) {
      throw new BadRequestException(`${config.label} already has the requested links.`);
    }
    await this.assertWritable(context, config, target.id);
    await this.assertInterfaceRestriction(context, config, target.id, currentItems, askedItems);
    await this.assertClusterMemberAdds(context, config, target.id, currentItems, askedItems);
    const thread = await this.threadRemoval(context, config, target.id, currentItems, askedItems, true);
    const nextItems = await this.rehearseDeployment(context, config, target.id, currentItems,
      await this.applyAssignmentRules(context, config, currentItems, askedItems), thread?.fingerprint ?? null);
    const replaced = await this.applyPlacementRules(context, config, target.id, currentItems, nextItems);
    const detached = await this.detachedAssets(context, config, currentItems, nextItems, true);
    const audience = await this.audienceEffects(context, config, target.id, currentItems, nextItems);
    // A card changes one deployment: deleted without a removal asked, its last company was removed.
    const card = await this.deploymentCard(context, config, currentItems, nextItems, (input.remove ?? []).length === 0);
    const move = config.kind === 'app_deployments' && deploymentMove(deploymentChange(currentItems, nextItems));
    const assignmentDeployments = await this.assignmentDeployments(context, config, [...currentItems, ...nextItems]);
    return {
      targetEntityType: config.sourceEntity,
      targetEntityId: target.id,
      mutationInput: {
        action: 'update_relations',
        entity_type: config.sourceEntity,
        relation: config.relation,
        relation_label: config.label,
        next_items: nextItems,
        source_preview_id: null,
        ...(replaced.length > 0 ? { replaced_host_links: replaced } : {}),
        ...(detached.length > 0 ? { detached_assets: detached } : {}),
        ...(audience ? { audience_effects: audience } : {}),
        ...(thread ? { thread_removal: thread } : {}),
        ...(card ? { deployment_card: card } : {}),
        ...(move ? { binding_usage: await bindingUsageFingerprint(context.manager, context.tenantId, move) } : {}),
        ...(assignmentDeployments ? { assignment_deployments: assignmentDeployments } : {}),
      },
      currentValues: {
        target_ref: target.ref,
        target_title: target.label,
        items: currentItems,
      },
    };
  }

  async prepareReversePreview(
    context: AiExecutionContextWithManager,
    preview: AiMutationPreview,
  ): Promise<AiPreparedMutationPreview> {
    const config = getRelationConfig(preview.target_entity_type || preview.mutation_input?.entity_type, preview.mutation_input?.relation);
    if (!preview.target_entity_id) throw new BadRequestException('Original preview is missing the target record.');
    // A company's removal that ran its thread changed or deleted interfaces, which giving the company
    // back would not bring back: such a card is not undone. The relation's other cards are.
    if ((this.coerceAudienceEffects(preview.mutation_input?.audience_effects).removal?.items.length ?? 0) > 0) {
      throw new BadRequestException(
        'This change cannot be undone: removing the company changed or deleted interfaces, which would not come back with it. Add the company again with a new change if needed.',
      );
    }
    // A deployment's companies or an interface's restriction whose removal deleted bindings, or a
    // deployment deleted with its servers and bindings: the same.
    const ran = this.coerceThreadRemoval(preview.mutation_input?.thread_removal);
    if (ran) {
      throw new BadRequestException(ran.items.some((item) => item.type === 'deployment' && item.action === 'delete')
        ? 'This change cannot be undone: the deployment was deleted with its server assignments and interface flows, which would not come back with it. Create the deployment again with a new change if needed.'
        : 'This change cannot be undone: removing the company removed interface flows, which would not come back with it. Add the company again with a new change if needed.');
    }
    const target = await this.resolveSource(context, config.sourceEntity, preview.target_entity_id);
    await this.assertLinkedModuleRead(context, config);
    const currentItems = await this.loadRelationItems(context, config, target.id);
    const originalItems = this.coerceRelationItems(preview.current_values?.items, 'current_values.items');
    if (relationItemSignature(currentItems) === relationItemSignature(originalItems)) {
      throw new BadRequestException(`${config.label} already matches the original values.`);
    }
    await this.assertWritable(context, config, target.id);
    await this.assertInterfaceRestriction(context, config, target.id, currentItems, originalItems);
    const thread = await this.threadRemoval(context, config, target.id, currentItems, originalItems, true);
    const previousItems = await this.rehearseDeployment(context, config, target.id, currentItems,
      await this.applyAssignmentRules(context, config, currentItems, originalItems), thread?.fingerprint ?? null);
    const replaced = await this.applyPlacementRules(context, config, target.id, currentItems, previousItems);
    const detached = await this.detachedAssets(context, config, currentItems, previousItems, true);
    const audience = await this.audienceEffects(context, config, target.id, currentItems, previousItems);
    const card = await this.deploymentCard(context, config, currentItems, previousItems);
    const move = config.kind === 'app_deployments' && deploymentMove(deploymentChange(currentItems, previousItems));
    const assignmentDeployments = await this.assignmentDeployments(context, config, [...currentItems, ...previousItems]);
    return {
      targetEntityType: config.sourceEntity,
      targetEntityId: target.id,
      mutationInput: {
        action: 'update_relations',
        entity_type: config.sourceEntity,
        relation: config.relation,
        relation_label: config.label,
        next_items: previousItems,
        source_preview_id: preview.id,
        ...(replaced.length > 0 ? { replaced_host_links: replaced } : {}),
        ...(detached.length > 0 ? { detached_assets: detached } : {}),
        ...(audience ? { audience_effects: audience } : {}),
        ...(thread ? { thread_removal: thread } : {}),
        ...(card ? { deployment_card: card } : {}),
        ...(move ? { binding_usage: await bindingUsageFingerprint(context.manager, context.tenantId, move) } : {}),
        ...(assignmentDeployments ? { assignment_deployments: assignmentDeployments } : {}),
      },
      currentValues: {
        target_ref: target.ref,
        target_title: target.label,
        items: currentItems,
      },
    };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const config = getRelationConfig(preview.target_entity_type || preview.mutation_input?.entity_type, preview.mutation_input?.relation);
    const currentItems = this.coerceRelationItems(preview.current_values?.items, 'current_values.items');
    const nextItems = this.coerceRelationItems(preview.mutation_input?.next_items, 'mutation_input.next_items');
    const title = textOrNull(preview.current_values?.target_title) || preview.target_entity_id || config.sourceEntity;
    if (config.kind === 'app_deployments') return this.presentDeploymentPreview(preview, currentItems, nextItems, title, language);
    if (config.kind === 'app_asset_assignments') return this.presentAssignmentPreview(preview, config, currentItems, nextItems, title, language);
    const thread = this.coerceThreadRemoval(preview.mutation_input?.thread_removal);
    let summary = `Preview ${preview.id} ${preview.status}.`;
    switch (preview.status) {
      case 'pending':
        summary = `Update ${config.label.toLowerCase()} for ${config.sourceEntity.slice(0, -1)} "${title}".`;
        break;
      case 'executed':
        summary = `Updated ${config.label.toLowerCase()} for "${title}".`;
        break;
      case 'rejected':
        summary = `Relation update preview for "${title}" was rejected.`;
        break;
      case 'expired':
        summary = `Relation update preview for "${title}" expired before approval.`;
        break;
      case 'failed':
        summary = preview.error_message || `Relation update preview for "${title}" failed.`;
        break;
    }
    if (language !== 'en') {
      summary = previewSummaryText(language, preview.status, writeActionText.updateRelations(language, quoted(language, title)), {
        errorMessage: preview.error_message,
      });
    }

    const changes: Record<string, AiMutationPreviewChangeDto> = {
      [config.relation]: {
        label: config.label,
        from: itemListLabel(currentItems),
        to: itemListLabel(nextItems),
        format: 'text',
        // The roles by code: the card names them as the screens do, in the person's language.
        ...(ROLE_RELATION_KINDS.has(config.kind) ? {
          relation_items: {
            from: currentItems.map((item) => relationItemForCard(config, item)),
            to: nextItems.map((item) => relationItemForCard(config, item)),
          },
        } : {}),
      },
    };
    // R1: the host links the cluster's write replaces, shown as one text change.
    const replaced = this.coerceReplacedHostLinks(preview.mutation_input?.replaced_host_links);
    if (replaced.length > 0) {
      changes.replaced_host_links = {
        label: 'Host links replaced',
        from: replaced.map((link) => `${link.host_name} contains ${link.asset_name}`).join(', '),
        to: null,
        format: 'text',
        relation_items: {
          from: replaced.map((link) => ({ name: link.asset_name, role: null, host: link.host_name })),
          to: [],
        },
      };
    }
    // The assets the removed sub-locations hold, left without a sub-location (the screen's
    // confirmation): named up to ten, then counted; only counted for a person who does not read them.
    const detached = this.coerceDetachedAssets(preview.mutation_input?.detached_assets);
    if (detached.length > 0) {
      const names = detached.map((asset) => asset.name).filter((name): name is string => !!name).slice(0, DETACHED_ASSETS_NAMED);
      const items: AiPreviewRelationItem[] = names.map((name) => ({ name, role: null }));
      if (detached.length > names.length) items.push({ name: names.length > 0 ? `+${detached.length - names.length}` : String(detached.length), role: null });
      changes.detached_assets = {
        label: 'Assets left without a sub-location',
        from: items.map((item) => item.name).join(', '),
        to: null,
        format: 'text',
        relation_items: { from: items, to: [] },
      };
    }
    // An application's companies or departments: the other set they change, named.
    const audience = this.coerceAudienceEffects(preview.mutation_input?.audience_effects);
    if (audience.companies_added.length > 0) {
      const items = audience.companies_added.map((company) => ({ name: company.name ?? '', role: null }));
      changes.companies_added = {
        label: 'Companies added with their departments',
        from: null,
        to: items.map((item) => item.name).join(', '),
        format: 'text',
        relation_items: { from: [], to: items },
      };
    }
    if (audience.departments_removed.length > 0) {
      const items = audience.departments_removed.map((department) => ({ name: department.name ?? '', role: null }));
      changes.departments_removed = {
        label: 'Departments removed with their company',
        from: items.map((item) => item.name).join(', '),
        to: null,
        format: 'text',
        relation_items: { from: items, to: [] },
      };
    }
    // The thread of the companies removed: the interfaces that lose them, those deleted with what goes
    // with them, the deployments and the bindings (an interface's restriction: its bindings).
    Object.assign(changes, companyRemovalCardChanges([...(audience.removal?.items ?? []), ...(thread?.items ?? [])], language, false,
      [...(audience.removal?.unbound_steps ?? []), ...(thread?.unbound_steps ?? [])]));
    return {
      target: {
        entity_type: config.sourceEntity,
        entity_id: preview.target_entity_id ?? null,
        ref: textOrNull(preview.current_values?.target_ref),
        title,
      },
      changes,
      summary,
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    const config = getRelationConfig(preview.target_entity_type || preview.mutation_input?.entity_type, preview.mutation_input?.relation);
    if (!preview.target_entity_id) throw new BadRequestException('Preview is missing the target record.');
    await this.assertLinkedModuleRead(context, config);
    const expectedItems = this.coerceRelationItems(preview.current_values?.items, 'current_values.items');
    const nextItems = this.coerceRelationItems(preview.mutation_input?.next_items, 'mutation_input.next_items');
    // The screen's checks again, in the approver's access at the approval, before any lock or write.
    await this.assertWritable(context, config, preview.target_entity_id);
    // A budget line is locked, by its stored nature, before its relations are compared and
    // replaced (lock order, `spend/budget-locks.ts`): no writer of the line changes them in between.
    let sourceNature: BudgetNature | null = null;
    // The instant the record's lock is held (`common/relations/locked-at.ts`), for its dating if the
    // approval is refused (below).
    let lockedAt: string | null = null;
    if (config.sourceEntity === 'budget_lines') {
      const line = await this.resolveReference(context, 'budget_lines', preview.target_entity_id);
      sourceNature = line.row.nature === 'capex' ? 'capex' : 'opex';
      lockedAt = await lockBudgetLineAt(context.manager, sourceNature, context.tenantId, preview.target_entity_id);
      if (!lockedAt) throw new NotFoundException(`${config.label}: the line was not found.`);
    }
    // A cluster's members follow the rules of the members endpoint (the members added read, then the
    // cluster row locked).
    await this.assertClusterMemberAdds(context, config, preview.target_entity_id, expectedItems, nextItems);
    // The record row the screen locks for the same gesture, the same way, before the links are read
    // and compared with the preview (`screenLockOf`): a gesture on the screen at the same time either
    // committed first, and the links changed (409), or waits for this approval.
    const lock = screenLockOf(config.sourceEntity, config.relation);
    const held = lock ? await lock(context.manager, context.tenantId, preview.target_entity_id) : true;
    if (!held) throw new NotFoundException(`${config.label}: the record was not found.`);
    if (typeof held === 'string') lockedAt = held;
    // A link both of whose records read it (`common/relations/linked-ends.ts`): the other end may mark
    // this record while the approval holds it, its dating skipping the record. Refused after the lock
    // (a 409 when the other end posted the same link), the approval's writes are rolled back to the
    // savepoint, the dating it would have run with them: the record is then dated from the entries
    // written since the lock, in the approval's transaction, which goes on and commits the failed card.
    const end = config.kind === 'simple' ? linkedEndOf(config.table, config.sourceColumn)?.end ?? null : null;
    try {
      await this.replaceUnderLock(context, preview, config, expectedItems, nextItems, sourceNature);
    } catch (error) {
      const id = preview.target_entity_id;
      if (end && lockedAt) {
        const since = lockedAt;
        afterExecutionRollback(error, (manager) => dateRecordMarkedMeanwhile(manager, end, context.tenantId, id, since));
      }
      throw error;
    }
  }

  /** `executePreview` once the record is locked: the comparison with the card, then the writes. */
  private async replaceUnderLock(
    context: AiExecutionContextWithManager,
    preview: AiMutationPreview,
    config: RelationConfig,
    expectedItems: RelationItem[],
    nextItems: RelationItem[],
    sourceNature: BudgetNature | null,
  ): Promise<void> {
    if (!preview.target_entity_id) throw new BadRequestException('Preview is missing the target record.');
    // Assignments: the clusters are locked and the cluster rules checked again before the rows are
    // compared; an absorption that would now differ from the preview is a change since the preview.
    const checkedItems = await this.applyAssignmentRules(context, config, expectedItems, nextItems);
    // Placement: the same locks and the same read as the preview. A member that joined a cluster,
    // or a host link that appeared or disappeared, makes the replacement differ from what the
    // person saw: nothing is written. The relations of an asset are read below, after its locks.
    const placement = await this.applyPlacementRules(context, config, preview.target_entity_id, expectedItems, nextItems);
    if (replacedHostLinkSignature(placement)
      !== replacedHostLinkSignature(this.coerceReplacedHostLinks(preview.mutation_input?.replaced_host_links))) {
      throw new ConflictException(`The ${config.label} relation changed after the preview was created.`);
    }
    // The assets a removed sub-location holds are the ones the card named: an asset placed in it or
    // moved out since makes the write differ from what the person saw.
    const detachedNow = await this.detachedAssets(context, config, expectedItems, nextItems, false);
    if (detachedNow.map((asset) => asset.id).sort().join('|')
      !== this.coerceDetachedAssets(preview.mutation_input?.detached_assets).map((asset) => asset.id).sort().join('|')) {
      throw new ConflictException(`The ${config.label} relation changed after the preview was created.`);
    }
    // The other set the card named (an application's companies and departments) is still the one the write changes.
    const audienceNow = await this.audienceEffects(context, config, preview.target_entity_id, expectedItems, nextItems);
    if (audienceSignature(audienceNow) !== audienceSignature(this.coerceAudienceEffects(preview.mutation_input?.audience_effects))) {
      throw new ConflictException(`The ${config.label} relation changed after the preview was created.`);
    }
    // The application's deployments are locked before they are compared with the card, in the order
    // of the Deployments tab's service (`lockApplicationDeployments`: a change of a deployment's
    // companies takes the guided removal's locks, then the application, then the deployment rows): a
    // change on the tab at the same time either committed first, and the comparison refuses, or waits
    // for this approval; the two never hold each other's rows.
    if (config.kind === 'app_deployments') {
      const change = deploymentChange(expectedItems, nextItems);
      const move = deploymentMove(change);
      const changing = move?.deploymentId ?? this.deploymentChangingCompanies(change) ?? this.deploymentDeletedWithCompanies(change);
      if (!(await lockApplicationDeployments(context.manager, context.tenantId, preview.target_entity_id, changing))) {
        throw new ConflictException(`The ${config.label} relation changed after the preview was created.`);
      }
      if (move && preview.mutation_input?.binding_usage !== await bindingUsageFingerprint(context.manager, context.tenantId, move)) {
        throw new ConflictException(`The ${config.label} relation changed after the preview was created.`);
      }
    }
    const liveItems = await this.loadRelationItems(context, config, preview.target_entity_id);
    if (
      relationItemSignature(liveItems) !== relationItemSignature(expectedItems)
      || relationItemSignature(checkedItems) !== relationItemSignature(nextItems)
    ) {
      throw new ConflictException(`The ${config.label} relation changed after the preview was created.`);
    }
    // The bindings the card said would go (a deployment's companies, an interface's restriction) are
    // still those: computed again under the locks, the same fingerprint or none on both sides. The
    // writer computes it once more and runs it only with that fingerprint.
    const threadNow = await this.threadRemoval(context, config, preview.target_entity_id, expectedItems, nextItems, false);
    const threadStored = this.coerceThreadRemoval(preview.mutation_input?.thread_removal);
    const threadFingerprint = threadStored?.fingerprint ?? null;
    // The instances the card titled, too (a rename does not move the fingerprint).
    if ((threadNow?.fingerprint ?? null) !== threadFingerprint || removalTitlesKey(threadNow) !== removalTitlesKey(threadStored)) {
      throw new ConflictException(`The ${config.label} relation changed after the preview was created: what removing the company takes with it changed.`);
    }
    await this.assertAddedTargetsReadable(context, config, expectedItems, nextItems);
    const audit = buildAiMutationAudit(preview);
    // The trace of the screen's gesture (`ai-relation-screen-audit.ts`): the stored state the
    // screen reads, before the write and after it. The other relations audit each row in their
    // writer, as the screen does (`ROW_AUDITED_RELATIONS`).
    const trace = screenTraceOf(config.sourceEntity, config.relation);
    const traceBefore = trace ? await trace.read(context, preview.target_entity_id) : null;
    // The writer rechecks this exact approval after locking the bindings and connections.
    const approvedFingerprint = audienceNow?.removal?.fingerprint ?? threadFingerprint;
    const written = await this.replaceRelationItems(context, config, preview.target_entity_id, expectedItems, nextItems, audit, sourceNature, approvedFingerprint);
    if (trace) await trace.log(context, this.audit, audit, preview.target_entity_id, traceBefore, written);
    // R1: the host links the cluster replaces, removed after the cluster's own relations are in
    // place, with the preview's audit source.
    if (placement.length > 0) {
      await replaceHostLinks(
        context.manager,
        this.audit,
        context.tenantId,
        { id: preview.target_entity_id, name: placement[0].cluster_name },
        Array.from(new Set(placement.map((link) => link.asset_id))),
        context.userId,
        { source: audit.source, sourceRef: audit.sourceRef },
      );
    }
  }

  /**
   * The checks the screen runs before it writes, at the preview (the card is not proposed) and at
   * the approval (in the approver's access then), for a person in limited data access:
   * - a contract's contacts, links and lines need the contract modifiable, as its panels and its
   *   Budget tab check (`assertContractsEditable`: 403 "This contract is read only in your
   *   access."). The policies of `contract_contacts` and `contract_links` would otherwise turn a
   *   removal or a change into a write of no row.
   * The lines a contract gains or loses are checked at the approval (`replaceSimpleRelation`): the
   * card is proposed, and refused once approved if one of them is read only, as before.
   * A budget line's own relations are checked by the preview (`assertTargetLineEditable`) and its
   * lock (`lockBudgetLine`). The links written from an application, an asset, a project or a
   * request need the line or the contract readable only, as their Relations tabs: the reference
   * resolves under the policies.
   */
  private async assertWritable(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    sourceId: string,
  ): Promise<void> {
    if (config.sourceEntity !== 'contracts') return;
    await assertContractsEditable(context.manager, [sourceId]);
  }

  /**
   * The members added to a cluster obey the rules of `AssetsCrudService.replaceClusterMembers`
   * (`assets/asset-rules.ts`): the asset is a cluster, each member exists, is no cluster and is not
   * the cluster itself, and a cluster that carries an operating system gets no member
   * (`cluster_os_with_members`: the assistant has no removal flag). Removing members is always allowed.
   */
  private async assertClusterMemberAdds(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    clusterId: string,
    currentItems: RelationItem[],
    nextItems: RelationItem[],
  ): Promise<void> {
    if (config.sourceEntity !== 'assets' || config.relation !== 'cluster_members') return;
    const current = new Set(currentItems.map((item) => item.key.toLowerCase()));
    const added = Array.from(new Set(nextItems.map((item) => item.key.toLowerCase()))).filter((id) => !current.has(id));
    if (added.length === 0) return;
    // The screen's order (`AssetsCrudService.replaceClusterMembers`): the members read `FOR SHARE`,
    // then the cluster row locked `FOR UPDATE`.
    await assertClusterMemberCandidates(context.manager, context.tenantId, clusterId, added);
    const cluster = await lockClusterForMembers(context.manager, context.tenantId, clusterId);
    if (!cluster) throw new NotFoundException('Asset not found');
    if (!cluster.isCluster) throw new BadRequestException('Asset is not a cluster');
    if (cluster.os) throw clusterOsWithMembersRefusal(cluster.os);
  }

  /**
   * The rules of `AppAssetAssignmentsService` (`app-asset-assignments/cluster-assignment-rules.ts`)
   * for the server rows the assistant adds to an application (the items not in `currentItems`):
   * - the role comes from the server roles catalog (`assignment_role_invalid`); a retired role only
   *   on the row that already holds it, a row named again (rule P7, `catalog_value_retired`);
   * - a row added to a cluster absorbs the next items of the same deployment and role on its
   *   members (A4): they leave the list, so their rows are deleted, and the cluster's row takes the
   *   earliest date and their notes after its own. A cluster's row the request names again (an
   *   item with no stored `id`) absorbs the same way, keeping its stored date and notes unless the
   *   request gives others, as the service's create does;
   * - a row added to a member, for a deployment and role one of its clusters carries in the next
   *   items, is refused (A3, `assignment_inherited`).
   * The clusters are locked first (`lockAssignmentClusters`). Returns the next items; the other
   * relations pass unchanged.
   */
  private async applyAssignmentRules(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    currentItems: RelationItem[],
    nextItems: RelationItem[],
  ): Promise<RelationItem[]> {
    if (config.kind !== 'app_asset_assignments') return nextItems;
    const currentByKey = new Map(currentItems.map((item) => [item.key, item]));
    const added = nextItems.filter((item) => !currentByKey.has(item.key));
    // Named again by the request: resolved from its input, so without the stored row's id.
    const named = nextItems.filter((item) => currentByKey.has(item.key) && !item.payload.id);
    const touched = [...added, ...named];
    if (touched.length === 0) return nextItems;
    const settings = await this.itOpsSettings.getSettingsForWrite(context.tenantId, context.manager);
    for (const item of touched) {
      normalizeServerRole(item.payload.role, settings.serverRoles, currentByKey.get(item.key)?.payload.role as string | undefined);
    }
    const assetOf = (item: RelationItem) => String(item.payload.asset_id);
    const sameSlot = (a: RelationItem, b: RelationItem) =>
      a.payload.app_instance_id === b.payload.app_instance_id && a.payload.role === b.payload.role;
    await lockAssignmentClusters(context.manager, context.tenantId, touched.map(assetOf));
    const clusterRows: Array<{ id: string }> = await context.manager.query(
      `SELECT id FROM assets WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND COALESCE(is_cluster, false)`,
      [context.tenantId, Array.from(new Set(touched.map(assetOf)))],
    );
    const clusters = new Set(clusterRows.map((row) => row.id));
    const clusterAdds = touched.filter((item) => clusters.has(assetOf(item)));
    const members = await inheritingMembersOf(context.manager, context.tenantId, clusterAdds.map(assetOf));
    let next = nextItems;
    for (const item of clusterAdds) {
      const memberIds = new Set((members.get(assetOf(item)) ?? []).map((member) => member.id));
      const absorbed = next.filter((other) => memberIds.has(assetOf(other)) && sameSlot(other, item));
      if (absorbed.length === 0) continue;
      const stored = currentByKey.get(item.key)?.payload;
      const own = stored
        ? { since_date: item.payload.since_date ?? stored.since_date, notes: item.payload.notes ?? stored.notes }
        : item.payload;
      const merged = mergeAbsorbed(own, absorbed.map((other) => other.payload));
      next = next
        .filter((other) => !absorbed.includes(other))
        .map((other) => (other.key === item.key
          ? { ...other, payload: { ...other.payload, since_date: merged.since_date, notes: merged.notes } }
          : other));
    }
    const memberAdds = added.filter((item) => !clusters.has(assetOf(item)) && next.some((other) => other.key === item.key));
    const inherited = await inheritedClustersOf(context.manager, context.tenantId, memberAdds.map(assetOf));
    for (const item of memberAdds) {
      const carrying = (inherited.get(assetOf(item)) ?? [])
        .find((cluster) => next.some((other) => assetOf(other) === cluster.id && sameSlot(other, item)));
      if (carrying) throw assignmentInheritedRefusal(carrying.name);
    }
    return next;
  }

  /**
   * The placement rules of `assets/placement-rules.ts` for the `contains` items the assistant adds
   * to an asset (the items whose key is not in `currentItems`):
   * - the locks of `AssetsRelationsService.bulkReplaceRelations`, in its order: the clusters the
   *   source decides on (`lockAssignmentClusters`) when `nextItems` carries a `contains`, kept or
   *   added, then the source asset, always. The execution reads the relations again after them: a
   *   cluster absorbing one of the source's links at the same time either committed before that
   *   read, which then differs from the preview, or waits for this replacement to commit and
   *   absorbs what it wrote;
   * - the source is read in its own statement, after the locks;
   * - a host member of a cluster in service that already contains an added asset is refused
   *   (`placement_inherited`), at the preview as at execution;
   * - a cluster absorbs the links its members hold towards the added assets, returned so that the
   *   preview can show them and the execution remove them.
   * The other relation kinds pass unchanged.
   */
  private async applyPlacementRules(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    assetId: string,
    currentItems: RelationItem[],
    nextItems: RelationItem[],
  ): Promise<ReplacedHostLink[]> {
    if (config.kind !== 'asset_relations') return [];
    if (nextItems.some((item) => item.payload.relation_type === 'contains')) {
      await lockAssignmentClusters(context.manager, context.tenantId, [assetId]);
    }
    const locked = await context.manager.query(
      `SELECT id FROM assets WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE`,
      [context.tenantId, assetId],
    );
    if (locked.length === 0) throw new NotFoundException(`${config.label}: the asset was not found.`);
    const currentKeys = new Set(currentItems.map((item) => item.key));
    const addedIds = Array.from(new Set(
      nextItems
        .filter((item) => !currentKeys.has(item.key) && item.payload.relation_type === 'contains')
        .map((item) => String(item.payload.related_asset_id || '')),
    )).filter((id) => id);
    if (addedIds.length === 0) return [];
    const rows: Array<{ is_cluster: boolean; name: string }> = await context.manager.query(
      `SELECT is_cluster, name FROM assets WHERE tenant_id = $1 AND id = $2`,
      [context.tenantId, assetId],
    );
    if (rows[0]?.is_cluster === true) {
      return hostLinksToReplace(context.manager, context.tenantId, { id: assetId, name: rows[0].name }, addedIds);
    }
    await assertNotPlacedByCluster(context.manager, context.tenantId, assetId, addedIds);
    return [];
  }

  /**
   * The assets the sub-locations a write removes hold: the site's Sub-locations table deletes a
   * sub-location and leaves them without one (`LocationsService.deleteSubItem`), after a
   * confirmation that counts them. Named for a person who reads the assets (`named`).
   */
  private async detachedAssets(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    currentItems: RelationItem[],
    nextItems: RelationItem[],
    named: boolean,
  ): Promise<DetachedAsset[]> {
    if (config.kind !== 'sub_locations') return [];
    const kept = new Set(nextItems.map((item) => textOrNull(item.payload.id)).filter(Boolean));
    const removed = currentItems.map((item) => String(item.payload.id)).filter((id) => !kept.has(id));
    if (removed.length === 0) return [];
    // At the approval (`named` false), the removed sub-locations are locked before their assets are
    // read. Placing an asset in a sub-location checks its foreign key with a KEY SHARE lock on the
    // sub-location's row, which FOR UPDATE blocks: an asset placed before this lock is committed and
    // read (the card differs, 409); one placed after waits, then finds the sub-location gone.
    if (!named) {
      await context.manager.query(
        `SELECT id FROM location_sub_items WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
        [context.tenantId, removed],
      );
    }
    const rows: Array<{ id: string; name: string }> = await context.manager.query(
      `SELECT id, name FROM assets WHERE tenant_id = $1 AND sub_location_id = ANY($2::uuid[]) ORDER BY lower(name), id`,
      [context.tenantId, removed],
    );
    const readable = named && rows.length > 0 && !!(await this.policy?.canReadEntityType(context, 'assets', context.manager));
    return rows.map((row) => ({ id: String(row.id), name: readable ? String(row.name) : null }));
  }

  /**
   * Rule I2 at the card of an interface's restriction: a company added must be a company of one of its
   * source or target applications (400 `INTERFACE_COMPANY_OUTSIDE_APPLICATIONS`), as its service
   * refuses it at the approval. A link already out of rule may stay or go.
   */
  private async assertInterfaceRestriction(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    interfaceId: string,
    currentItems: RelationItem[],
    nextItems: RelationItem[],
  ): Promise<void> {
    if (config.kind !== 'simple' || config.sourceEntity !== 'interfaces') return;
    const ids = (items: RelationItem[]) => items.map((item) => String(item.payload[config.targetColumn] ?? '').toLowerCase()).filter(Boolean);
    const stored = new Set(ids(currentItems));
    const added = ids(nextItems).filter((id) => !stored.has(id));
    if (added.length === 0) return;
    const apps = await interfaceEndApplications(context.manager, context.tenantId, interfaceId);
    await assertRestrictionAdds(context.manager, context.tenantId, apps, added);
  }

  /**
   * What an application's companies or departments change in the other set, as the writer of the
   * audience does it (`ApplicationsOwnersService.bulkReplaceCompanies`, `bulkReplaceDepartments`): the
   * departments of a company removed go with it, the company of a department added joins. Null for
   * any other relation, or when nothing else changes.
   */
  private async audienceEffects(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    sourceId: string,
    currentItems: RelationItem[],
    nextItems: RelationItem[],
  ): Promise<AudienceEffects | null> {
    if (config.kind !== 'simple' || config.sourceEntity !== 'applications' || (config.relation !== 'companies' && config.relation !== 'departments')) return null;
    const ids = (items: RelationItem[]) => new Set(items.map((item) => String(item.payload[config.targetColumn] ?? '').toLowerCase()).filter(Boolean));
    const before = ids(currentItems);
    const after = ids(nextItems);
    if (config.relation === 'companies') {
      const removed = [...before].filter((id) => !after.has(id));
      if (removed.length === 0) return null;
      // The write's rule (`planAudience`), told before the card.
      if (after.size === 0) throw applicationCompanyRequired();
      const rows: DetachedAsset[] = await context.manager.query(
        `SELECT d.id::text AS id, d.name FROM application_departments l
           JOIN departments d ON d.tenant_id = l.tenant_id AND d.id = l.department_id
          WHERE l.tenant_id = $1 AND l.application_id = $2 AND d.company_id = ANY($3::uuid[])
          ORDER BY lower(d.name), d.id`,
        [context.tenantId, sourceId, removed],
      );
      // The thread of the removal, measured on the person's rights: beyond them, the card is refused.
      const added = [...after].filter((id) => !before.has(id));
      const thread = await this.applicationsOwners?.previewCompanyRemoval(sourceId, removed, added, context.userId, { manager: context.manager, tenantId: context.tenantId });
      if (thread?.blockers.length) throw companyRemovalRefusal(thread, `Removing ${thread.companies.map((company) => `"${company.name}"`).join(', ')}`);
      const removal = thread ? await storedCompanyRemoval(context.manager, context.tenantId, thread) : null;
      return rows.length > 0 || removal ? { companies_added: [], departments_removed: rows, removal } : null;
    }
    const added = [...after].filter((id) => !before.has(id));
    if (added.length === 0) return null;
    const rows: DetachedAsset[] = await context.manager.query(
      `SELECT DISTINCT c.id::text AS id, c.name FROM departments d
         JOIN companies c ON c.tenant_id = d.tenant_id AND c.id = d.company_id
        WHERE d.tenant_id = $1 AND d.id = ANY($3::uuid[])
          AND NOT EXISTS (SELECT 1 FROM application_companies l WHERE l.tenant_id = $1 AND l.application_id = $2 AND l.company_id = c.id)
        ORDER BY 2, 1`,
      [context.tenantId, sourceId, added],
    );
    return rows.length > 0 ? { companies_added: rows, departments_removed: [] } : null;
  }

  /** The `audience_effects` a preview stored, read defensively. */
  private coerceAudienceEffects(value: unknown): AudienceEffects {
    const list = (raw: unknown) => this.coerceDetachedAssets(raw);
    const removal = objectValue(objectValue(value).removal);
    return {
      companies_added: list(objectValue(value).companies_added),
      departments_removed: list(objectValue(value).departments_removed),
      removal: typeof removal.fingerprint === 'string' && Array.isArray(removal.items)
        ? { fingerprint: removal.fingerprint, items: removal.items as CompanyRemovalItem[], unbound_steps: storedUnboundSteps(removal) }
        : null,
    };
  }

  /** The `detached_assets` a preview stored, read defensively. */
  private coerceDetachedAssets(value: unknown): DetachedAsset[] {
    if (!Array.isArray(value)) return [];
    return value
      .map((raw) => ({ id: String(objectValue(raw).id || ''), name: textOrNull(objectValue(raw).name) }))
      .filter((asset) => asset.id);
  }

  /** The `replaced_host_links` a preview stored, read defensively (a stored preview may be old). */
  private coerceReplacedHostLinks(value: unknown): ReplacedHostLink[] {
    if (!Array.isArray(value)) return [];
    return value
      .map((raw) => {
        const record = objectValue(raw);
        return {
          host_id: String(record.host_id || ''),
          host_name: String(record.host_name || ''),
          asset_id: String(record.asset_id || ''),
          asset_name: String(record.asset_name || ''),
          cluster_id: String(record.cluster_id || ''),
          cluster_name: String(record.cluster_name || ''),
        };
      })
      .filter((link) => link.host_id && link.asset_id);
  }

  private coerceRelationItems(value: unknown, fieldName: string): RelationItem[] {
    if (!Array.isArray(value)) {
      throw new BadRequestException(`${fieldName} must be an array.`);
    }
    return value.map((item) => {
      const record = objectValue(item);
      return {
        key: String(record.key || ''),
        label: String(record.label || record.key || ''),
        payload: objectValue(record.payload),
      };
    }).filter((item) => item.key);
  }

  private async computeNextItems(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    sourceId: string,
    currentItems: RelationItem[],
    input: AiUpdateEntityRelationsInput,
  ): Promise<RelationItem[]> {
    const add = coerceItemArray(input.add, 'add');
    const remove = coerceItemArray(input.remove, 'remove');
    if (add.length === 0 && remove.length === 0) {
      throw new BadRequestException('At least one add or remove item is required.');
    }

    const next = new Map(currentItems.map((item) => [item.key, item]));
    for (const raw of remove) {
      // A contact's removal names the contact, and may take several of its links.
      const items = config.kind === 'contact_role' || config.kind === 'supplier_contacts'
        ? await this.resolveContactRemoval(context, config, raw, currentItems)
        : [await this.resolveRelationInput(context, config, sourceId, raw, 'remove', currentItems)];
      for (const item of items) {
        if (!next.has(item.key) && !currentItems.some((current) => current.key === item.key)) {
          throw new BadRequestException(`${item.label} is not currently linked.`);
        }
        next.delete(item.key);
      }
    }
    for (const raw of add) {
      const item = await this.resolveRelationInput(context, config, sourceId, raw, 'add', currentItems);
      // A deployment left without its last company goes, as on the service (`resolveDeploymentInput`).
      if (item.payload.emptied === true) next.delete(item.key);
      else next.set(item.key, item);
    }
    return Array.from(next.values()).sort((a, b) => a.label.localeCompare(b.label));
  }

  private async resolveRelationInput(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    sourceId: string,
    raw: unknown,
    mode: 'add' | 'remove',
    currentItems: RelationItem[],
  ): Promise<RelationItem> {
    if (config.kind === 'simple') {
      const targetRef = this.extractRef(raw);
      const target = await this.resolveReference(context, config.target, targetRef);
      return { key: target.id, label: target.label, payload: { [config.targetColumn]: target.id } };
    }
    switch (config.kind) {
      case 'owner_role':
        return this.resolveOwnerRoleInput(context, raw);
      case 'contact_role':
        return this.resolveContactRoleInput(context, config, sourceId, raw, mode, currentItems);
      case 'supplier_contacts':
        return this.resolveSupplierContactInput(context, raw, mode);
      case 'asset_relations':
        return this.resolveAssetRelationInput(context, raw);
      case 'link':
        return this.resolveLinkInput(raw, mode, currentItems);
      case 'location_internal_contacts':
        return this.resolveLocationInternalContactInput(context, raw);
      case 'location_external_contacts':
        return this.resolveLocationExternalContactInput(context, raw);
      case 'sub_locations':
        return this.resolveSubLocationInput(raw, mode, currentItems);
      case 'app_asset_assignments':
        return this.resolveAppAssetAssignmentInput(context, sourceId, raw, mode, currentItems);
      case 'app_deployments':
        return this.resolveDeploymentInput(context, sourceId, raw, mode, currentItems);
      default:
        throw new BadRequestException(`Unsupported relation kind ${(config as any).kind}.`);
    }
  }

  private extractRef(raw: unknown): string {
    if (raw == null) throw new BadRequestException('Relation reference is required.');
    if (typeof raw !== 'object' || Array.isArray(raw)) {
      return String(raw).trim();
    }
    const item = raw as Record<string, unknown>;
    const ref = item.ref ?? item.id ?? item.name ?? item.code ?? item.email ?? item.label;
    const text = textOrNull(ref);
    if (!text) throw new BadRequestException('Relation reference is required.');
    return text;
  }

  private async resolveOwnerRoleInput(context: AiExecutionContextWithManager, raw: unknown): Promise<RelationItem> {
    const item = objectValue(raw);
    const role = normalizeKey(String(item.owner_type ?? item.role ?? ''));
    if (role !== 'business' && role !== 'it') {
      throw new BadRequestException('Owner role must be business or it.');
    }
    const ref = itemRefOf(raw, USER_REF_KEYS);
    if (!ref) throw new BadRequestException('Owner user reference is required.');
    const user = isUuid(ref)
      ? await this.resolveUserById(context, ref)
      : await this.taskSupport.resolveUserReference(context, ref);
    return {
      key: `${role}:${user.id}`,
      label: `${role.toUpperCase()} owner: ${user.label}`,
      payload: { user_id: user.id, owner_type: role },
    };
  }

  /**
   * The links a removal takes: it names the contact. Linked once to the record, that link goes,
   * whatever role is said or not; linked under several roles, a role said takes that role's link, and
   * none said takes every link added by hand (a contract's or a line's links its supplier brought
   * stay), or every link when the supplier brought them all. The Contacts panels remove any link,
   * the supplier's included, one at a time.
   */
  private async resolveContactRemoval(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    raw: unknown,
    currentItems: RelationItem[],
  ): Promise<RelationItem[]> {
    const ref = itemRefOf(raw, CONTACT_REF_KEYS);
    if (!ref) throw new BadRequestException('Contact reference is required (contact_ref: its CTCT-n reference, email or name).');
    const contact = await this.resolveReference(context, 'contacts', ref);
    const links = currentItems.filter((current) => String(current.payload.contact_id).toLowerCase() === contact.id.toLowerCase());
    if (links.length === 0) throw new BadRequestException(`${contact.label} is not linked to this record: there is nothing to remove.`);
    if (links.length === 1) return links;
    const item = objectValue(raw);
    const supplierRoles = config.kind === 'supplier_contacts' || SUPPLIER_ROLE_CONTACT_SOURCES.has(config.sourceEntity);
    const said = supplierRoles ? await supplierContactRole(context, item, 'remove') : roleTextOf(item);
    if (said) {
      const matching = links.filter((link) => String(link.payload.role ?? '').toLowerCase() === said.toLowerCase());
      if (matching.length > 0) return matching;
      // The four roles by their words; an application's or an asset's support role is a text, given as typed.
      const name = supplierRoles ? (await contactRoleWords(context)).of : (role: string | null) => role ?? 'none';
      const roles = links.map((link) => name(textOrNull(link.payload.role))).join(', ');
      throw new BadRequestException(
        `${contact.label} is linked to this record with the roles ${roles}, not ${name(said)}: name one of them, or no role to remove the links added by hand.`,
      );
    }
    const byHand = links.filter((link) => link.payload.origin !== 'supplier');
    return byHand.length > 0 ? byHand : links;
  }

  /**
   * A contact and its role, added (a removal goes through `resolveContactRemoval`). On a contract or
   * a budget line a contact links once per role, whatever brought it (the supplier or a person,
   * `origin`), as their Contacts panels: adding by hand the link the supplier already brought with
   * that role writes nothing on the screen (`attachManualContactLink` returns the stored link): the
   * card is not proposed, and the model is told so. Another role stays possible.
   */
  private async resolveContactRoleInput(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    sourceId: string,
    raw: unknown,
    mode: 'add' | 'remove',
    currentItems: RelationItem[],
  ): Promise<RelationItem> {
    const supplierOriginCapable = SUPPLIER_ROLE_CONTACT_SOURCES.has(config.sourceEntity);
    const item = objectValue(raw);
    const ref = itemRefOf(raw, CONTACT_REF_KEYS);
    if (!ref) throw new BadRequestException('Contact reference is required (contact_ref: its CTCT-n reference, email or name).');
    const contact = await this.resolveReference(context, 'contacts', ref);
    // A contract's or a line's contact takes one of the four roles; an application's or an asset's
    // Support panel takes any text, or none.
    const role = supplierOriginCapable ? await supplierContactRole(context, item, mode) : roleTextOf(item);
    const origin = supplierOriginCapable ? textOrNull(item.origin) ?? 'manual' : null;
    const stored = supplierOriginCapable
      ? currentItems.find((current) => current.payload.contact_id === contact.id && (current.payload.role ?? null) === role)
      : undefined;
    if (stored && stored.payload.origin === 'supplier' && origin !== 'supplier') {
      const record = config.sourceEntity === 'contracts' ? 'contract' : 'budget line';
      const [supplier]: Array<{ name: string | null }> = await context.manager.query(
        `SELECT s.name FROM ${config.sourceEntity === 'contracts' ? 'contracts' : 'spend_items'} r
           LEFT JOIN suppliers s ON s.tenant_id = r.tenant_id AND s.id = r.supplier_id
          WHERE r.tenant_id = $1 AND r.id = $2`,
        [context.tenantId, sourceId],
      );
      const by = supplier?.name ? `by its supplier ${supplier.name}` : 'by its supplier';
      const words = await contactRoleWords(context);
      throw new BadRequestException(
        `${contact.label} is already linked to this ${record} ${by}, with the role ${words.of(role)}: there is nothing to do. Another role can be added.`,
      );
    }
    return {
      key: `${contact.id}:${role ?? ''}:${origin ?? ''}`,
      label: [contact.label, role].filter(Boolean).join(' - '),
      payload: { contact_id: contact.id, role, origin },
    };
  }

  private async resolveSupplierContactInput(context: AiExecutionContextWithManager, raw: unknown, mode: 'add' | 'remove'): Promise<RelationItem> {
    const item = objectValue(raw);
    const ref = itemRefOf(raw, CONTACT_REF_KEYS);
    if (!ref) throw new BadRequestException('Contact reference is required (contact_ref: its CTCT-n reference, email or name).');
    const contact = await this.resolveReference(context, 'contacts', ref);
    const role = await supplierContactRole(context, item, mode);
    return {
      key: `${contact.id}:${role}`,
      label: `${contact.label} - ${role}`,
      payload: { contact_id: contact.id, role, is_primary: item.is_primary === true },
    };
  }

  private async resolveAssetRelationInput(context: AiExecutionContextWithManager, raw: unknown): Promise<RelationItem> {
    const item = objectValue(raw);
    const ref = textOrNull(item.related_asset_ref ?? item.related_asset_id ?? item.asset_ref ?? item.asset_id ?? item.ref ?? raw);
    if (!ref) throw new BadRequestException('Related asset reference is required.');
    const target = await this.resolveReference(context, 'assets', ref);
    const relationType = normalizeKey(String(item.relation_type ?? item.type ?? ''));
    if (relationType !== 'contains' && relationType !== 'depends_on') {
      throw new BadRequestException('Asset relation_type must be contains or depends_on.');
    }
    return {
      key: `${target.id}:${relationType}`,
      label: `${relationType}: ${target.label}`,
      payload: { related_asset_id: target.id, relation_type: relationType, notes: textOrNull(item.notes) },
    };
  }

  private resolveLinkInput(raw: unknown, mode: 'add' | 'remove', currentItems: RelationItem[]): RelationItem {
    const item = objectValue(raw);
    const id = textOrNull(item.id ?? item.link_id);
    if (mode === 'remove' && id) {
      const existing = currentItems.find((candidate) => candidate.payload.id === id || candidate.key === id);
      if (!existing) throw new BadRequestException(`Link ${id} is not currently linked.`);
      return existing;
    }
    const url = textOrNull(item.url ?? raw);
    if (!url) throw new BadRequestException('Link URL is required.');
    const existing = currentItems.find((candidate) => String(candidate.payload.url || '').trim().toLowerCase() === url.toLowerCase());
    if (mode === 'remove') {
      if (!existing) throw new BadRequestException(`Link ${url} is not currently linked.`);
      return existing;
    }
    return {
      key: existing?.key ?? `new:${url.toLowerCase()}`,
      label: textOrNull(item.description) ? `${item.description}: ${url}` : url,
      payload: { id: existing?.payload.id ?? null, url, description: textOrNull(item.description) },
    };
  }

  private async resolveLocationInternalContactInput(context: AiExecutionContextWithManager, raw: unknown): Promise<RelationItem> {
    const item = objectValue(raw);
    const ref = itemRefOf(raw, USER_REF_KEYS);
    if (!ref) throw new BadRequestException('User reference is required.');
    const user = isUuid(ref)
      ? await this.resolveUserById(context, ref)
      : await this.taskSupport.resolveUserReference(context, ref);
    const role = textOrNull(item.role);
    return {
      key: user.id,
      label: [user.label, role].filter(Boolean).join(' - '),
      payload: { user_id: user.id, role },
    };
  }

  private async resolveLocationExternalContactInput(context: AiExecutionContextWithManager, raw: unknown): Promise<RelationItem> {
    const item = objectValue(raw);
    const ref = itemRefOf(raw, CONTACT_REF_KEYS);
    if (!ref) throw new BadRequestException('External contact reference is required.');
    const contact = await this.resolveReference(context, 'contacts', ref);
    const role = textOrNull(item.role);
    return {
      key: contact.id,
      label: [contact.label, role].filter(Boolean).join(' - '),
      payload: { contact_id: contact.id, role },
    };
  }

  private resolveSubLocationInput(raw: unknown, mode: 'add' | 'remove', currentItems: RelationItem[]): RelationItem {
    const item = objectValue(raw);
    const id = textOrNull(item.id ?? item.sub_location_id);
    if (mode === 'remove' && id) {
      const existing = currentItems.find((candidate) => candidate.payload.id === id || candidate.key === id);
      if (!existing) throw new BadRequestException(`Sub-location ${id} is not currently present.`);
      return existing;
    }
    const name = textOrNull(item.name ?? item.ref ?? raw);
    if (!name) throw new BadRequestException('Sub-location name is required.');
    const existing = currentItems.find((candidate) => String(candidate.payload.name || '').trim().toLowerCase() === name.toLowerCase());
    if (mode === 'remove') {
      if (!existing) throw new BadRequestException(`Sub-location ${name} is not currently present.`);
      return existing;
    }
    return {
      key: existing?.key ?? `new:${name.toLowerCase()}`,
      label: name,
      payload: { id: existing?.payload.id ?? null, name, description: textOrNull(item.description) },
    };
  }

  private async resolveAppAssetAssignmentInput(
    context: AiExecutionContextWithManager,
    applicationId: string,
    raw: unknown,
    mode: 'add' | 'remove',
    currentItems: RelationItem[],
  ): Promise<RelationItem> {
    const item = objectValue(raw);
    const assignmentId = textOrNull(item.id ?? item.assignment_id);
    if (mode === 'remove' && assignmentId) {
      const existing = currentItems.find((candidate) => candidate.payload.id === assignmentId || candidate.key === assignmentId);
      if (!existing) throw new BadRequestException(`Asset assignment ${assignmentId} is not currently present.`);
      return existing;
    }
    // The deployment as the person names it (`designateDeployment`): its id (the application's read
    // gives it), its label or name, the deployment of a company in an environment, or its environment
    // while one deployment only is in it.
    if (!textOrNull(item.deployment_id ?? item.app_instance_id ?? item.deployment ?? item.company ?? item.deployment_name ?? item.environment ?? item.env)) {
      throw new BadRequestException('Name the deployment of the assignment: its deployment_id, its label, its company and environment, or its environment.');
    }
    const deployment = await this.designateDeployment(context, applicationId, { ...item, id: undefined });
    const environment = deployment.environment;
    const deploymentLabel = String(deployment.label);
    const assetRef = textOrNull(item.asset_ref ?? item.asset_id ?? item.server_ref ?? item.server_id ?? item.ref);
    if (!assetRef) throw new BadRequestException('Asset reference is required.');
    const asset = await this.resolveReference(context, 'assets', assetRef);
    // The role by its code or a name the app shows, in any language, as the screen's list names it;
    // catalog codes keep their hyphens (`domain-controller`). Its offer (rule P7) is checked with the
    // service's rule (`applyAssignmentRules`); a word the list does not know stays as said, refused there.
    const said = String(item.role ?? '').trim();
    if (!said) throw new BadRequestException('Asset assignment role is required.');
    const settings = withShippedLabels(await this.itOpsSettings.getSettingsForWrite(context.tenantId, context.manager));
    const role = findCatalogOption(said, settings.serverRoles || [])?.code ?? said;
    const key = `${deployment.id}:${asset.id}:${role}`;
    const existing = currentItems.find((candidate) => candidate.key === key);
    if (mode === 'remove') {
      if (!existing) throw new BadRequestException(`${asset.label} is not assigned as ${role} in ${deploymentLabel}.`);
      return existing;
    }
    return {
      key,
      label: `${deploymentLabel}: ${asset.label} (${role})`,
      payload: {
        app_instance_id: deployment.id,
        environment,
        deployment_label: deploymentLabel,
        asset_id: asset.id,
        role,
        since_date: textOrNull(item.since_date),
        notes: textOrNull(item.notes),
      },
    };
  }

  /**
   * A deployment the card creates, changes or deletes. A removal, or an addition that names an
   * existing deployment (`designateDeployment`: its id, its label or name, the deployment of a company
   * in an environment), takes that deployment, with the fields given; an addition that names none
   * creates one in `environment`. Its companies: `companies` (names, references or ids, the whole
   * list, companies of the application), or `shared: true` (none: it serves every company of the
   * application); a new deployment without either is shared.
   */
  private async resolveDeploymentInput(
    context: AiExecutionContextWithManager,
    applicationId: string,
    raw: unknown,
    mode: 'add' | 'remove',
    currentItems: RelationItem[],
  ): Promise<RelationItem> {
    const plain = raw != null && typeof raw !== 'object' ? textOrNull(raw) : null;
    const item = objectValue(raw);
    const fields: Record<string, unknown> = Object.fromEntries(
      DEPLOYMENT_FIELDS.filter((field) => Object.hasOwn(item, field)).map((field) => [field, item[field]]),
    );
    if (plain && mode === 'add') fields.environment = plain;
    // Written as the tab's list offers it (`pre-prod` is `pre_prod`); a word of no environment stays, refused by the service.
    if (typeof fields.environment === 'string') fields.environment = normalizeKey(fields.environment);
    const designated = textOrNull(item.deployment_id ?? item.deployment ?? item.id ?? item.company ?? item.deployment_name)
      ?? (mode === 'remove' ? plain ?? textOrNull(item.environment) : null);
    // Its last companies removed (an empty list, not `shared`): the deployment goes with what it
    // carries, as the service's guided removal deletes it (`AppInstancesService.update`).
    const emptied = mode === 'add' && !!designated && emptyCompanyList(item);
    const companyIds = emptied ? undefined : await this.deploymentCompaniesInput(context, item);
    if (designated) {
      const picked = await this.designateDeployment(context, applicationId, { ...item, ...(plain ? { environment: plain } : {}) });
      const existing = currentItems.find((current) => current.key === picked.id);
      if (!existing) throw new NotFoundException('This application has no such deployment.');
      if (mode === 'remove') return existing;
      if (emptied) {
        if (((existing.payload.company_ids as string[] | undefined) ?? []).length === 0) {
          throw new BadRequestException('This deployment is shared: it names no company. To delete it, send it in remove; to give it companies, send them in companies.');
        }
        return { ...existing, payload: { ...existing.payload, emptied: true } };
      }
      // Named by a company or a name, its environment designates it: it does not change.
      if (!textOrNull(item.deployment_id ?? item.deployment ?? item.id)) delete fields.environment;
      return { ...existing, payload: { ...existing.payload, ...fields, ...(companyIds ? { company_ids: companyIds } : {}) } };
    }
    if (mode === 'remove') throw new BadRequestException('Name the deployment to delete: its deployment_id, or its environment.');
    const environment = textOrNull(fields.environment);
    if (!environment) {
      throw new BadRequestException('A new deployment needs its environment: prod, pre_prod, qa, test, dev or sandbox. To change a deployment, name it by its deployment_id.');
    }
    return { key: `new:${environment}`, label: environment, payload: { id: null, ...fields, company_ids: companyIds ?? [] } };
  }

  /**
   * The companies a deployment's entry gives: `companies` (the whole list, by name, reference or id),
   * `shared: true` for none; undefined when it gives neither. Naming companies needs their read, as on
   * the screen; an empty list without `shared` is refused, a deployment never becomes shared by accident.
   */
  private async deploymentCompaniesInput(context: AiExecutionContextWithManager, item: Record<string, unknown>): Promise<string[] | undefined> {
    const shared = item.shared === true;
    const raw = item.companies;
    if (raw === undefined || raw === null) return shared ? [] : undefined;
    const refs = (Array.isArray(raw) ? raw : String(raw).split(/[;,]/)).map((ref) => textOrNull(typeof ref === 'object' ? this.extractRef(ref) : ref)).filter((ref): ref is string => !!ref);
    if (shared && refs.length > 0) throw new BadRequestException('A shared deployment names no company: give companies, or shared: true, not both.');
    if (refs.length === 0) {
      if (shared) return [];
      throw new BadRequestException('A deployment keeps at least one company. To serve every company of the application, send shared: true.');
    }
    await this.assertReadsCompanies(context);
    const ids: string[] = [];
    for (const ref of refs) {
      const company = await this.resolveReference(context, 'companies', ref);
      if (!ids.includes(company.id.toLowerCase())) ids.push(company.id.toLowerCase());
    }
    return ids.sort();
  }

  /** The companies of a deployment are read with the right on companies: without it, the assistant neither names nor writes them. */
  private async assertReadsCompanies(context: AiExecutionContextWithManager): Promise<void> {
    if (this.policy && !(await this.policy.canReadEntityType(context, 'companies', context.manager))) {
      throw moduleRightRequired('companies', 'reader',
        'The companies a deployment serves are read with the right on companies (Master data, reader level), which this person does not have: nothing was prepared.');
    }
  }

  /**
   * The deployment of an application an entry names, as the person says it:
   * - `deployment_id` (or `app_instance_id`, `id`): that one;
   * - `deployment`: its id, else its label or its name ("prod · Armor SA", "Group"), else an environment;
   * - `company` with `environment` (prod by default): the deployment of that company there, the one that
   *   serves it with the fewest companies (`deploymentOfCompany`), among those of `deployment_name` if given;
   * - `deployment_name`, in `environment` if given;
   * - `environment` alone, while one deployment only is in it.
   * Several answer: the refusal lists their labels, for the model to ask the person which one.
   */
  private async designateDeployment(context: AiExecutionContextWithManager, applicationId: string, item: Record<string, unknown>) {
    const deployments = await this.labelledDeployments(context, applicationId);
    const one = <T extends NamedDeployment>(said: string, found: T[]): T => {
      if (found.length === 1) return found[0];
      if (found.length === 0) throw new NotFoundException(`This application has no deployment ${said}.`);
      throw deploymentTie(said, found);
    };
    const id = textOrNull(item.deployment_id ?? item.app_instance_id ?? item.id);
    if (id) return pickDeployment(deployments, id);
    const environmentSaid = textOrNull(item.environment ?? item.env);
    const environment = environmentSaid ? normalizeKey(environmentSaid) : null;
    const nameSaid = textOrNull(item.deployment_name);
    const named = (list: typeof deployments) => (nameSaid ? list.filter((deployment) => (textOrNull(deployment.name) ?? '').toLowerCase() === nameSaid.toLowerCase()) : list);
    const companyRef = textOrNull(item.company);
    if (companyRef) {
      await this.assertReadsCompanies(context);
      const company = await this.resolveReference(context, 'companies', companyRef);
      const ofApplication: Array<{ id: string }> = await context.manager.query(
        `SELECT company_id::text AS id FROM application_companies WHERE tenant_id = $1 AND application_id = $2`,
        [context.tenantId, applicationId],
      );
      const inEnvironment = environment ?? 'prod';
      const said = `for ${company.label} in ${inEnvironment}`;
      const found = deploymentOfCompany(
        named(deployments).map((deployment) => ({ ...deployment, companies: (deployment.company_ids as string[]).map((companyId) => ({ id: companyId, name: '' })) })),
        { environment: inEnvironment, companyId: company.id, applicationCompanyIds: ofApplication.map((row) => row.id) },
      );
      if (found.kind === 'none') throw new NotFoundException(`This application has no deployment ${said}.`);
      if (found.kind === 'tie') throw deploymentTie(said, found.candidates);
      return found.deployment;
    }
    if (nameSaid) {
      return one(`named "${nameSaid}"${environment ? ` in ${environment}` : ''}`, named(deployments).filter((deployment) => !environment || deployment.environment === environment));
    }
    const text = textOrNull(item.deployment);
    if (text && !isUuid(text)) {
      const lower = text.toLowerCase();
      const byLabel = deployments.filter((deployment) => String(deployment.label).toLowerCase() === lower || (textOrNull(deployment.name) ?? '').toLowerCase() === lower);
      if (byLabel.length > 0) return one(`"${text}"`, byLabel);
    }
    const said = text ?? environmentSaid;
    if (!said) throw new BadRequestException('Name the deployment: its deployment_id, its environment, or its company and environment.');
    return pickDeployment(deployments, said);
  }

  /**
   * The label of each deployment of `ids` as the assistant writes it (`aiDeploymentLabel`): its
   * environment alone, else its name and companies; the companies for a person who reads them.
   */
  private async deploymentLabels(context: AiExecutionContextWithManager, ids: string[]): Promise<Map<string, string>> {
    const designations = await readDeploymentDesignations(context.manager, context.tenantId, ids.filter((id) => isUuid(id)));
    const readsCompanies = !!(await this.policy?.canReadEntityType(context, 'companies', context.manager));
    return new Map(Array.from(designations, ([id, designation]) => [id, aiDeploymentLabel(designation, readsCompanies)]));
  }

  /** The deployments of an application, each with its label (`deploymentLabels`). */
  private async labelledDeployments(context: AiExecutionContextWithManager, applicationId: string): Promise<Array<Record<string, unknown> & { id: string; environment: string; label: string }>> {
    const rows = await this.readDeployments(context, applicationId);
    const labels = await this.deploymentLabels(context, rows.map((row) => String(row.id)));
    return rows.map((row) => ({ ...row, label: labels.get(String(row.id).toLowerCase()) ?? row.environment }));
  }

  /**
   * The deployments of an application (`app_instances`), as the Deployments tab lists them, with
   * their name and companies (ids, sorted; none: shared).
   */
  private async readDeployments(context: AiExecutionContextWithManager, applicationId: string): Promise<Array<Record<string, unknown> & { id: string; environment: string }>> {
    return context.manager.query(
      `SELECT d.id, d.environment, d.name, d.lifecycle, d.sso_enabled, d.mfa_supported, d.base_url, d.region, d.zone, d.notes,
              COALESCE((SELECT array_agg(l.company_id::text ORDER BY l.company_id::text) FROM app_instance_companies l
                         WHERE l.tenant_id = d.tenant_id AND l.app_instance_id = d.id), '{}') AS company_ids
         FROM app_instances d
        WHERE d.tenant_id = $1 AND d.application_id = $2
        ORDER BY d.environment, d.created_at, d.id`,
      [context.tenantId, applicationId],
    );
  }

  /** The existing deployment whose companies a change replaces (made shared included), as `writeDeployment` sends them, else null. */
  private deploymentChangingCompanies(change: DeploymentChange): string | null {
    const { before, after } = change;
    if (!before || !after || !textOrNull(before.payload.id)) return null;
    const ids = (item: RelationItem) => ((item.payload.company_ids as string[] | undefined) ?? []).join(',');
    return ids(before) !== ids(after) ? String(before.payload.id) : null;
  }

  /**
   * The deployment a change deletes while it serves companies, else null: its deletion is the guided
   * removal of its last companies (`AppInstancesService.update`), which takes its server assignments
   * and interface bindings with it. A shared one is deleted by the service's delete, refused while used.
   */
  private deploymentDeletedWithCompanies(change: DeploymentChange): string | null {
    const { before, after } = change;
    if (after || !before || !textOrNull(before.payload.id)) return null;
    return ((before.payload.company_ids as string[] | undefined) ?? []).length > 0 ? String(before.payload.id) : null;
  }

  /**
   * The deployment a change gives other companies (an existing one, not made shared), else null: the
   * plan measures what it stops serving, a shared deployment given companies included.
   */
  private deploymentLosingCompanies(change: DeploymentChange): string | null {
    const id = this.deploymentChangingCompanies(change);
    return id && ((change.after!.payload.company_ids as string[] | undefined) ?? []).length > 0 ? id : null;
  }

  /**
   * The guided removal a card runs, measured on the person's rights (`application-company-removal.ts`):
   * for a deployment that serves fewer companies (a shared one given companies included), the
   * bindings it would leave out of rule I3
   * (`AppInstancesService.previewUpdate`); for an interface's restriction, the bindings the new
   * restriction would leave out (`previewCompanies`). Null when it takes nothing. `refuseBlocked`: at
   * the preview, a thread beyond the person's rights, or one that would leave a deployment as another,
   * refuses the card.
   */
  private async threadRemoval(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    sourceId: string,
    currentItems: RelationItem[],
    nextItems: RelationItem[],
    refuseBlocked: boolean,
  ): Promise<ThreadRemoval | null> {
    const opts = { manager: context.manager, tenantId: context.tenantId };
    let removal: CompanyRemoval | null = null;
    let gesture: string | null = null;
    if (config.kind === 'app_deployments') {
      const change = deploymentChange(currentItems, nextItems);
      const deleted = this.deploymentDeletedWithCompanies(change);
      const id = deleted ?? this.deploymentLosingCompanies(change);
      if (!id || !this.appInstances) return null;
      removal = (await this.appInstances.previewUpdate(id, { company_ids: deleted ? [] : change.after!.payload.company_ids }, context.userId, opts)).removal;
      if (deleted) {
        // Deleted alone (no server, no binding, nothing else): the plain deletion, which may be undone.
        const takesMore = removal.items.some((item) => item.id !== deleted
          || Object.values(item.contents ?? {}).some((total) => Number(total) > 0));
        if (!takesMore) return null;
        gesture = 'Deleting the deployment';
      }
    } else if (config.kind === 'simple' && config.sourceEntity === 'interfaces' && config.relation === 'companies') {
      const ids = (items: RelationItem[]) => items.map((item) => String(item.payload[config.targetColumn] ?? '').toLowerCase()).filter(Boolean).sort();
      if (ids(currentItems).join(',') === ids(nextItems).join(',') || !this.interfaces) return null;
      removal = (await this.interfaces.previewCompanies(sourceId, ids(nextItems), context.userId, opts)).removal;
    }
    if (!removal?.fingerprint || removal.items.length === 0) return null;
    if (refuseBlocked && removal.blockers.length > 0) {
      throw companyRemovalRefusal(removal, gesture ?? `Removing ${removal.companies.map((company) => `"${company.name}"`).join(', ') || 'the company'}`);
    }
    return storedCompanyRemoval(context.manager, context.tenantId, removal);
  }

  /**
   * The deployments a card of server assignments names, by their label's pieces
   * (`AiDeploymentCardPieces`), keyed by id: the card words them in the person's language. Null for
   * the other relations.
   */
  private async assignmentDeployments(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    items: RelationItem[],
  ): Promise<Record<string, AiDeploymentCardPieces> | null> {
    if (config.kind !== 'app_asset_assignments') return null;
    const ids = items.map((item) => String(item.payload.app_instance_id ?? '')).filter((id) => isUuid(id));
    const designations = await readDeploymentDesignations(context.manager, context.tenantId, ids);
    const readsCompanies = !!(await this.policy?.canReadEntityType(context, 'companies', context.manager));
    return Object.fromEntries(Array.from(designations, ([id, designation]) => [id, {
      environment: designation.environment,
      name: designation.name,
      companies: readsCompanies ? designation.companies.map((company) => company.name) : null,
      shared: designation.shared,
      alone: designation.alone,
    }]));
  }

  /**
   * The card of an application's server assignments: each server with its role and its deployment,
   * the deployment worded in the person's language (`assignment_deployments`), and a summary that
   * names the servers and the deployment they join or leave.
   */
  private presentAssignmentPreview(
    preview: AiMutationPreview,
    config: RelationConfig,
    currentItems: RelationItem[],
    nextItems: RelationItem[],
    title: string,
    language: AiWriteLanguage,
  ): AiMutationPreviewPresentation {
    const stored = objectValue(preview.mutation_input?.assignment_deployments);
    const deploymentText = (item: RelationItem): string | null => {
      const pieces = objectValue(stored[String(item.payload.app_instance_id ?? '').toLowerCase()]) as Partial<AiDeploymentCardPieces>;
      if (typeof pieces.environment !== 'string') {
        // A card prepared before: its environment by its name when it named the deployment alone.
        const code = textOrNull(item.payload.environment);
        const label = textOrNull(item.payload.deployment_label);
        return code && (!label || label === code) ? ENVIRONMENT_LABELS[language][code] ?? code : null;
      }
      const full: AiDeploymentCardPieces = {
        environment: pieces.environment,
        name: textOrNull(pieces.name),
        companies: Array.isArray(pieces.companies) ? pieces.companies.map(String) : null,
        shared: pieces.shared === true,
        alone: pieces.alone === true,
      };
      return aiDeploymentCardLabel(full, ENVIRONMENT_LABELS[language][full.environment] ?? full.environment, language);
    };
    const cardItem = (item: RelationItem) => relationItemForCard(config, item, deploymentText);
    const changes: Record<string, AiMutationPreviewChangeDto> = {
      [config.relation]: {
        label: config.label,
        from: itemListLabel(currentItems),
        to: itemListLabel(nextItems),
        format: 'text',
        relation_items: { from: currentItems.map(cardItem), to: nextItems.map(cardItem) },
      },
    };
    // The rows that change: added, removed, or kept with other values (a date, notes).
    const currentByKey = new Map(currentItems.map((item) => [item.key, item]));
    const nextKeys = new Set(nextItems.map((item) => item.key));
    const added = nextItems.filter((item) => !currentByKey.has(item.key));
    const removed = currentItems.filter((item) => !nextKeys.has(item.key));
    const edited = nextItems.filter((item) => currentByKey.has(item.key)
      && relationItemSignature([item]) !== relationItemSignature([currentByKey.get(item.key)!]));
    const moved = [...added, ...removed, ...edited];
    const action: 'add' | 'remove' | 'update' = added.length === moved.length ? 'add' : removed.length === moved.length ? 'remove' : 'update';
    const distinct = (values: string[]) => Array.from(new Set(values));
    const servers = distinct(moved.map((item) => cardItem(item).name)).map((name) => quoted(language, name)).join(', ');
    const deployments = distinct(moved.map((item) => deploymentText(item) ?? textOrNull(item.payload.environment) ?? '').filter(Boolean)).join('; ');
    const english = { add: ['Attach', 'Attached', 'to'], remove: ['Detach', 'Detached', 'from'], update: ['Change', 'Changed', 'on'] }[action];
    const where = deployments ? ` (${deployments})` : '';
    let summary = `Preview ${preview.id} ${preview.status}.`;
    switch (preview.status) {
      case 'pending':
        summary = `${english[0]} ${servers} ${english[2]} a deployment of application "${title}"${where}.`;
        break;
      case 'executed':
        summary = `${english[1]} ${servers} ${english[2]} a deployment of "${title}"${where}.`;
        break;
      case 'rejected':
        summary = `Server assignment preview for "${title}" was rejected.`;
        break;
      case 'expired':
        summary = `Server assignment preview for "${title}" expired before approval.`;
        break;
      case 'failed':
        summary = preview.error_message || `Server assignment preview for "${title}" failed.`;
        break;
    }
    if (language !== 'en') {
      summary = previewSummaryText(language, preview.status, writeActionText.assignServers(language, action, servers, deployments, quoted(language, title)), {
        errorMessage: preview.error_message,
      });
    }
    return {
      target: {
        entity_type: config.sourceEntity,
        entity_id: preview.target_entity_id ?? null,
        ref: textOrNull(preview.current_values?.target_ref),
        title,
      },
      changes,
      summary,
    };
  }

  /** The `thread_removal` a preview stored, read defensively; null when it takes nothing. */
  private coerceThreadRemoval(value: unknown): ThreadRemoval | null {
    const record = objectValue(value);
    if (typeof record.fingerprint !== 'string' || !Array.isArray(record.items) || record.items.length === 0) return null;
    return { fingerprint: record.fingerprint, items: record.items as CompanyRemovalItem[], unbound_steps: storedUnboundSteps(record) };
  }

  /**
   * The label of the deployment a card changes, before and after, by its pieces: its environment,
   * name, companies by name (null for a person who does not read them), shared, and alone among the
   * deployments of its environment. Null for the other relations.
   */
  private async deploymentCard(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    currentItems: RelationItem[],
    nextItems: RelationItem[],
    emptied = false,
  ): Promise<DeploymentCard | null> {
    if (config.kind !== 'app_deployments') return null;
    const { before, after } = deploymentChange(currentItems, nextItems);
    if (!before && !after) return null;
    const readsCompanies = !!(await this.policy?.canReadEntityType(context, 'companies', context.manager));
    const companyIds = (item: RelationItem) => ((item.payload.company_ids as string[] | undefined) ?? []);
    const wanted = Array.from(new Set([...(before ? companyIds(before) : []), ...(after ? companyIds(after) : [])]));
    const names = new Map<string, string>(wanted.length === 0 ? [] : (await context.manager.query(
      `SELECT id::text AS id, name FROM companies WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [context.tenantId, wanted],
    )).map((row: { id: string; name: string }) => [row.id.toLowerCase(), row.name] as const));
    const labelled = (item: RelationItem) => ({
      id: item.key,
      environment: String(item.payload.environment ?? ''),
      name: textOrNull(item.payload.name),
      companies: companyIds(item).map((id) => ({ id, name: names.get(id) ?? id })),
    });
    const pieces = (item: RelationItem | null, items: RelationItem[]): AiDeploymentCardPieces | null => {
      if (!item) return null;
      const label = deploymentLabel(labelled(item), items.map(labelled));
      return { environment: label.environment, name: label.name, companies: readsCompanies ? label.companies.map((company) => company.name) : null, shared: label.shared, alone: label.alone };
    };
    return { before: pieces(before, currentItems), after: pieces(after, nextItems), ...(emptied && before && !after ? { emptied: true as const } : {}) };
  }

  /**
   * Writes the card's deployment through the Deployments tab's service (`AppInstancesService`), in
   * the transaction it is given: its checks, its refusals and its audit rows are the screen's, with
   * the card's source (`audit`). A change writes the fields that differ only; its companies replace
   * the set (none: `shared: true`), with the fingerprint of the bindings their removal takes
   * (`removalFingerprint`). Returns the deployment as the service stored it, null once deleted.
   */
  private async writeDeployment(
    context: AiExecutionContextWithManager,
    applicationId: string,
    change: DeploymentChange,
    audit: AiMutationAuditOptions | null,
    removalFingerprint: string | null = null,
  ): Promise<RelationItem | null> {
    if (!this.appInstances) throw new Error('The deployments service is not available.');
    const opts = { manager: context.manager, tenantId: context.tenantId, ...(audit ? { audit } : {}) };
    const { before, after } = change;
    if (!after) {
      const id = String(before!.payload.id);
      // Its last companies removed with the thread the card shows: deleted with what it carries.
      if (removalFingerprint) {
        await this.appInstances.update(id, { company_ids: [], removal_fingerprint: removalFingerprint }, context.userId, opts);
        return null;
      }
      try {
        await this.appInstances.delete(id, context.userId, opts);
      } catch (error) {
        if (error instanceof RecordInUseException && error.code === 'DEPLOYMENT_IN_USE') throw deploymentInUseRefusal(error.usages);
        throw error;
      }
      return null;
    }
    const fields: Record<string, unknown> = Object.fromEntries(DEPLOYMENT_FIELDS
      .filter((field) => (before ? (before.payload[field] ?? null) !== (after.payload[field] ?? null) : after.payload[field] !== undefined))
      .map((field) => [field, after.payload[field]]));
    const next = (after.payload.company_ids as string[] | undefined) ?? [];
    const held = before ? ((before.payload.company_ids as string[] | undefined) ?? []) : [];
    if (next.join(',') !== held.join(',')) Object.assign(fields, next.length > 0 ? { company_ids: next } : { shared: true });
    if (removalFingerprint) fields.removal_fingerprint = removalFingerprint;
    const saved = before
      ? await this.appInstances.update(String(before.payload.id), fields, context.userId, opts)
      : await this.appInstances.create(applicationId, fields, context.userId, opts);
    if ((saved as { deleted?: boolean }).deleted === true) return null;
    return deploymentItem(saved as unknown as Record<string, unknown>, before ? before.key : after.key);
  }

  /**
   * A deployment card is checked by the Deployments tab's service itself: at the preview, its write
   * runs in a savepoint rolled back at once, so that each refusal of the screen (an environment
   * unknown or already taken, a lifecycle no longer offered, a deployment still used by servers or
   * interfaces, a company outside the application) reaches the person before the card, and the card
   * shows the values the service stores. A change of its companies runs with the fingerprint of the
   * thread the card shows (`threadRemoval`). Returns the next items with that deployment as stored;
   * the other relations pass unchanged.
   */
  private async rehearseDeployment(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    applicationId: string,
    currentItems: RelationItem[],
    nextItems: RelationItem[],
    removalFingerprint: string | null = null,
  ): Promise<RelationItem[]> {
    if (config.kind !== 'app_deployments') return nextItems;
    const change = deploymentChange(currentItems, nextItems);
    if (!change.before && !change.after) return nextItems;
    // Outside the request's transaction the rehearsal would stay written: nothing is prepared.
    if (!context.manager.queryRunner?.isTransactionActive) throw new Error('A deployment card is prepared in the request transaction only.');
    await context.manager.query('SAVEPOINT ai_deployment_rehearsal');
    let stored: RelationItem | null;
    try {
      stored = await this.writeDeployment(context, applicationId, change, null, removalFingerprint);
    } catch (error) {
      // Deployment environment changes require their own preview.
      throw deploymentEnvironmentRefusal(error) ?? error;
    } finally {
      await context.manager.query('ROLLBACK TO SAVEPOINT ai_deployment_rehearsal');
      await context.manager.query('RELEASE SAVEPOINT ai_deployment_rehearsal');
    }
    const key = (change.before ?? change.after)!.key;
    const next = [...nextItems.filter((item) => item.key !== key), ...(stored ? [stored] : [])];
    if (relationItemSignature(next) === relationItemSignature(currentItems)) {
      throw new BadRequestException('The deployment already has the requested values.');
    }
    return next.sort((a, b) => a.label.localeCompare(b.label));
  }

  /**
   * The card of a deployment: the application, the deployment by its label (its environment alone
   * when it suffices, else with its name and companies, in the person's language), each field it
   * changes, before and after, its companies, and the bindings their removal deletes. A creation
   * shows the values the deployment takes. A deletion shows the deployment deleted and what goes with
   * it, never its fields one by one (the service refuses a shared deployment still used).
   */
  private presentDeploymentPreview(
    preview: AiMutationPreview,
    currentItems: RelationItem[],
    nextItems: RelationItem[],
    title: string,
    language: AiWriteLanguage,
  ): AiMutationPreviewPresentation {
    const { before, after } = deploymentChange(currentItems, nextItems);
    const action = !before ? 'create' : !after ? 'delete' : 'update';
    const card = objectValue(preview.mutation_input?.deployment_card) as Partial<DeploymentCard>;
    const code = String((before ?? after)?.payload.environment ?? '');
    const named = action === 'create' ? card.after : card.before;
    const environment = named
      ? aiDeploymentCardLabel(named, ENVIRONMENT_LABELS[language][named.environment] ?? named.environment, language)
      : ENVIRONMENT_LABELS[language][code] ?? code;
    const changes: Record<string, AiMutationPreviewChangeDto> = {};
    const storedThread = this.coerceThreadRemoval(preview.mutation_input?.thread_removal);
    const threadItems = storedThread?.items ?? [];
    const threadSteps = storedThread?.unbound_steps ?? [];
    if (action === 'delete') {
      // The deletion and what goes with it: the deployment by its label, its contents counted. Its
      // last company removed says so; a deletion asked directly does not.
      const direct = card.emptied !== true;
      const key = direct ? 'deployments_deleted_direct' : 'deployments_deleted';
      Object.assign(changes, companyRemovalCardChanges(threadItems, language, direct, threadSteps));
      if (!changes[key]) {
        changes[key] = {
          label: direct ? DEPLOYMENTS_DELETED_DIRECT_LABEL : DEPLOYMENTS_DELETED_LABEL,
          from: environment,
          to: null,
          format: 'text',
          relation_items: { from: [{ name: environment, role: null }], to: [] },
        };
      }
    } else {
      // Each field the card changes, an environment by its name; a field left as it is has no line.
      const valueText = (field: (typeof DEPLOYMENT_FIELDS)[number], item: RelationItem | null) => {
        const text = item ? deploymentValueText(item.payload[field]) : null;
        return field === 'environment' && text ? ENVIRONMENT_LABELS[language][text] ?? text : text;
      };
      for (const field of DEPLOYMENT_FIELDS) {
        const from = valueText(field, before);
        const to = valueText(field, after);
        if (from === to) continue;
        changes[field] = { label: DEPLOYMENT_FIELD_LABELS[field], from, to, format: 'text' };
      }
      const companiesFrom = card.before ? aiDeploymentCardCompanies(card.before, language) : null;
      const companiesTo = card.after ? aiDeploymentCardCompanies(card.after, language) : null;
      if (companiesFrom !== companiesTo) changes.companies = { label: 'Companies', from: companiesFrom, to: companiesTo, format: 'text' };
      Object.assign(changes, companyRemovalCardChanges(threadItems, language, false, threadSteps));
    }
    const english = { create: ['Create', 'Created'], update: ['Change', 'Changed'], delete: ['Delete', 'Deleted'] }[action];
    let summary = `Preview ${preview.id} ${preview.status}.`;
    switch (preview.status) {
      case 'pending':
        summary = `${english[0]} a deployment of application "${title}" (${environment}).`;
        break;
      case 'executed':
        summary = `${english[1]} a deployment of "${title}" (${environment}).`;
        break;
      case 'rejected':
        summary = `Deployment preview for "${title}" was rejected.`;
        break;
      case 'expired':
        summary = `Deployment preview for "${title}" expired before approval.`;
        break;
      case 'failed':
        summary = preview.error_message || `Deployment preview for "${title}" failed.`;
        break;
    }
    if (language !== 'en') {
      summary = previewSummaryText(language, preview.status, writeActionText.changeDeployment(language, action, environment, quoted(language, title)), {
        errorMessage: preview.error_message,
      });
    }
    return {
      target: {
        entity_type: 'applications',
        entity_id: preview.target_entity_id ?? null,
        ref: textOrNull(preview.current_values?.target_ref),
        title,
      },
      changes,
      summary,
    };
  }

  private async loadRelationItems(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    sourceId: string,
  ): Promise<RelationItem[]> {
    if (config.kind === 'simple') {
      return this.loadSimpleRelation(context, config, sourceId);
    }
    switch (config.kind) {
      case 'owner_role':
        return this.loadOwnerRoles(context, sourceId);
      case 'contact_role':
        return this.loadContactRoles(context, config, sourceId);
      case 'supplier_contacts':
        return this.loadSupplierContacts(context, sourceId);
      case 'asset_relations':
        return this.loadAssetRelations(context, sourceId);
      case 'link':
        return this.loadLinks(context, config, sourceId);
      case 'location_internal_contacts':
        return this.loadLocationInternalContacts(context, sourceId);
      case 'location_external_contacts':
        return this.loadLocationExternalContacts(context, sourceId);
      case 'sub_locations':
        return this.loadSubLocations(context, sourceId);
      case 'app_asset_assignments':
        return this.loadAppAssetAssignments(context, sourceId);
      case 'app_deployments':
        return (await this.readDeployments(context, sourceId)).map((row) => deploymentItem(row));
      default:
        throw new BadRequestException(`Unsupported relation kind ${(config as any).kind}.`);
    }
  }

  /**
   * The links of a simple relation the person reads: a target outside a Business Contributor's
   * participation is left out (the read of the Relations tab, `idsInScope`), and a replacement keeps it.
   */
  private async loadSimpleRelation(context: AiExecutionContextWithManager, config: SimpleRelationConfig, sourceId: string): Promise<RelationItem[]> {
    const target = this.targetSql(config.target);
    const rows: Array<{ target_id: string; label: string | null }> = await context.manager.query(
      `
      SELECT l.${config.targetColumn} AS target_id,
             ${target.labelSql} AS label
      FROM ${config.table} l
      JOIN ${target.table} t ON t.id = l.${config.targetColumn} AND t.tenant_id = $1${target.where ?? ''}
      WHERE l.tenant_id = $1 AND l.${config.sourceColumn} = $2
      ORDER BY label ASC
      `,
      [context.tenantId, sourceId],
    );
    const visible = await this.readableTargetIds(context, config, rows.map((row) => String(row.target_id)));
    return rows.filter((row) => visible.has(String(row.target_id))).map((row) => ({
      key: String(row.target_id),
      label: String(row.label || row.target_id),
      payload: { [config.targetColumn]: String(row.target_id) },
    }));
  }

  /** The ids among `ids` (targets of `config`) the person reads: every id outside a participation family. */
  private async readableTargetIds(context: AiExecutionContextWithManager, config: SimpleRelationConfig, ids: string[]): Promise<Set<string>> {
    const family = PARTICIPATION_TARGETS[config.target];
    if (!family || ids.length === 0) return new Set(ids);
    const scope = await linkedParticipationScope(context.manager, context.userId, context.tenantId, family);
    return idsInScope(context.manager, family, ids, scope);
  }

  /**
   * At the run, the targets the preview adds are read again: one the person no longer reads (outside
   * their participation since the preview) is refused as a missing one, and nothing is written.
   */
  private async assertAddedTargetsReadable(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    expectedItems: RelationItem[],
    nextItems: RelationItem[],
  ): Promise<void> {
    if (config.kind !== 'simple' || !PARTICIPATION_TARGETS[config.target]) return;
    const current = new Set(expectedItems.map((item) => item.key.toLowerCase()));
    const added = nextItems.filter((item) => !current.has(item.key.toLowerCase()));
    const visible = await this.readableTargetIds(context, config, added.map((item) => item.key.toLowerCase()));
    const unseen = added.find((item) => !visible.has(item.key.toLowerCase()));
    if (unseen) throw new NotFoundException(`No ${config.target.replace(/_/g, ' ')} found matching "${unseen.label}".`);
  }

  /** `where`: a predicate on the target row `t`; a `budget_lines` target names both natures (`spend/budget-nature.ts`). */
  private targetSql(target: RelationTarget): { table: string; labelSql: string; where?: string } {
    switch (target) {
      case 'applications': return { table: 'applications', labelSql: `COALESCE(NULLIF(CONCAT(COALESCE(t.sequential_id, ''), ' - ', t.name), ' - '), t.name, t.id::text)` };
      case 'assets': return { table: 'assets', labelSql: `COALESCE(NULLIF(CONCAT(COALESCE(t.asset_reference, ''), ' - ', t.name), ' - '), t.name, t.id::text)` };
      case 'business_processes': return { table: 'business_processes', labelSql: 'COALESCE(t.name, t.id::text)' };
      case 'budget_lines': return { table: 'spend_items', labelSql: `COALESCE(NULLIF(CONCAT('${BUDGET_LINE_PREFIX}-', t.item_number::text, ' - ', t.product_name), ''), t.id::text)`, where: naturesAnd('t', BUDGET_NATURES) };
      case 'companies': return { table: 'companies', labelSql: 'COALESCE(t.name, t.id::text)' };
      case 'contacts': return { table: 'contacts', labelSql: `COALESCE(NULLIF(TRIM(CONCAT(COALESCE(t.first_name, ''), ' ', COALESCE(t.last_name, ''))), ''), t.email, t.id::text)` };
      case 'contracts': return { table: 'contracts', labelSql: 'COALESCE(t.name, t.id::text)' };
      case 'departments': return { table: 'departments', labelSql: 'COALESCE(t.name, t.id::text)' };
      case 'interfaces': return { table: 'interfaces', labelSql: `COALESCE(NULLIF(CONCAT(COALESCE(t.interface_reference, ''), ' - ', t.name), ' - '), t.name, t.id::text)` };
      case 'projects': return { table: 'portfolio_projects', labelSql: `COALESCE(CONCAT('PRJ-', t.item_number::text, ' - ', t.name), t.name, t.id::text)` };
      case 'requests': return { table: 'portfolio_requests', labelSql: `COALESCE(CONCAT('REQ-', t.item_number::text, ' - ', t.name), t.name, t.id::text)` };
      case 'suppliers': return { table: 'suppliers', labelSql: 'COALESCE(t.name, t.id::text)' };
      case 'users': return { table: 'users', labelSql: `COALESCE(NULLIF(TRIM(CONCAT(COALESCE(t.first_name, ''), ' ', COALESCE(t.last_name, ''))), ''), t.email, t.id::text)` };
    }
  }

  private async loadOwnerRoles(context: AiExecutionContextWithManager, applicationId: string): Promise<RelationItem[]> {
    const rows = await context.manager.query(
      `
      SELECT o.user_id, o.owner_type,
             COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''), u.email, o.user_id::text) AS label
      FROM application_owners o
      LEFT JOIN users u ON u.id = o.user_id AND u.tenant_id = o.tenant_id
      WHERE o.tenant_id = $1 AND o.application_id = $2
      ORDER BY o.owner_type, label
      `,
      [context.tenantId, applicationId],
    );
    return rows.map((row: any) => ({
      key: `${row.owner_type}:${row.user_id}`,
      label: `${String(row.owner_type).toUpperCase()} owner: ${row.label}`,
      payload: { user_id: row.user_id, owner_type: row.owner_type },
    }));
  }

  /**
   * The contact table of a source. `scope`: on a line's contacts, the line of the stored `nature`
   * (both natures when it is not known yet, at the preview), on the link alias `l`.
   */
  private contactTable(config: RelationConfig, nature: BudgetNature | null = null): { table: string; sourceColumn: string; includeOrigin: boolean; scope: string } {
    if (config.sourceEntity === 'applications') return { table: 'application_support_contacts', sourceColumn: 'application_id', includeOrigin: false, scope: '' };
    if (config.sourceEntity === 'assets') return { table: 'asset_support_contacts', sourceColumn: 'asset_id', includeOrigin: false, scope: '' };
    if (config.sourceEntity === 'contracts') return { table: 'contract_contacts', sourceColumn: 'contract_id', includeOrigin: true, scope: '' };
    if (config.sourceEntity === 'budget_lines') {
      return { table: 'spend_item_contacts', sourceColumn: 'spend_item_id', includeOrigin: true, scope: lineScope('l', nature) };
    }
    // No silent fallback: another source would read and write `location_contacts` as its own.
    throw new BadRequestException(`No contact relation table for ${config.sourceEntity}.${config.relation}.`);
  }

  private async loadContactRoles(context: AiExecutionContextWithManager, config: RelationConfig, sourceId: string): Promise<RelationItem[]> {
    const table = this.contactTable(config);
    const originSelect = table.includeOrigin ? ', l.origin' : `, NULL::text AS origin`;
    const rows = await context.manager.query(
      `
      SELECT l.contact_id, l.role${originSelect},
             COALESCE(NULLIF(TRIM(CONCAT(COALESCE(c.first_name, ''), ' ', COALESCE(c.last_name, ''))), ''), c.email, l.contact_id::text) AS label
      FROM ${table.table} l
      JOIN contacts c ON c.id = l.contact_id AND c.tenant_id = $1
      WHERE l.tenant_id = $1 AND l.${table.sourceColumn} = $2${table.scope}
      ORDER BY label, l.role
      `,
      [context.tenantId, sourceId],
    );
    return rows.map((row: any) => ({
      key: `${row.contact_id}:${row.role ?? ''}:${row.origin ?? ''}`,
      label: [row.label, row.role].filter(Boolean).join(' - '),
      payload: { contact_id: row.contact_id, role: row.role ?? null, origin: row.origin ?? null },
    }));
  }

  private async loadSupplierContacts(context: AiExecutionContextWithManager, supplierId: string): Promise<RelationItem[]> {
    const rows = await context.manager.query(
      `
      SELECT l.id, l.contact_id, l.role, l.is_primary,
             COALESCE(NULLIF(TRIM(CONCAT(COALESCE(c.first_name, ''), ' ', COALESCE(c.last_name, ''))), ''), c.email, l.contact_id::text) AS label
      FROM supplier_contacts l
      JOIN contacts c ON c.id = l.contact_id AND c.tenant_id = $1
      WHERE l.tenant_id = $1 AND l.supplier_id = $2
      ORDER BY label, l.role
      `,
      [context.tenantId, supplierId],
    );
    return rows.map((row: any) => ({
      key: `${row.contact_id}:${row.role}`,
      label: `${row.label} - ${row.role}`,
      payload: { id: row.id, contact_id: row.contact_id, role: row.role, is_primary: row.is_primary === true },
    }));
  }

  private async loadAssetRelations(context: AiExecutionContextWithManager, assetId: string): Promise<RelationItem[]> {
    const rows = await context.manager.query(
      `
      SELECT r.related_asset_id, r.relation_type, r.notes,
             COALESCE(NULLIF(CONCAT(COALESCE(a.asset_reference, ''), ' - ', a.name), ' - '), a.name, r.related_asset_id::text) AS label
      FROM asset_relations r
      JOIN assets a ON a.id = r.related_asset_id AND a.tenant_id = $1
      WHERE r.tenant_id = $1 AND r.asset_id = $2
      ORDER BY r.relation_type, label
      `,
      [context.tenantId, assetId],
    );
    return rows.map((row: any) => ({
      key: `${row.related_asset_id}:${row.relation_type}`,
      label: `${row.relation_type}: ${row.label}`,
      payload: { related_asset_id: row.related_asset_id, relation_type: row.relation_type, notes: row.notes ?? null },
    }));
  }

  /**
   * The web link table of a source, and how its screen audits a row: `label` and `shown` (a line's
   * link under the label and the line key of its nature, `presentChild`), `removal` (a contract's
   * link removal is an `update` to nothing), `touch` (the table stamps `updated_at`). `scope`: on a
   * line's links, the line of the stored `nature` (both natures at the preview), on the alias `l`.
   */
  private linkTable(config: RelationConfig, nature: BudgetNature | null = null): {
    table: string;
    sourceColumn: string;
    scope: string;
    label: string;
    shown: (row: Record<string, unknown>) => unknown;
    removal: 'delete' | 'update';
    touch: boolean;
  } {
    const plain = { scope: '', shown: (row: Record<string, unknown>) => row, removal: 'delete' as const, touch: false };
    if (config.sourceEntity === 'applications') return { ...plain, table: 'application_links', sourceColumn: 'application_id', label: 'application_links' };
    if (config.sourceEntity === 'assets') return { ...plain, table: 'asset_links', sourceColumn: 'asset_id', label: 'asset_links' };
    if (config.sourceEntity === 'contracts') return { ...plain, table: 'contract_links', sourceColumn: 'contract_id', label: 'contract_links', removal: 'update' };
    if (config.sourceEntity === 'budget_lines') {
      const lineNature = nature ?? 'opex';
      return {
        ...plain,
        table: 'spend_links',
        sourceColumn: 'spend_item_id',
        scope: lineScope('l', nature),
        label: auditTableOf(lineNature, 'spend_links'),
        shown: (row) => presentChild(lineNature, row as any),
      };
    }
    return { ...plain, table: 'location_links', sourceColumn: 'location_id', label: 'location_links', touch: true };
  }

  private async loadLinks(context: AiExecutionContextWithManager, config: RelationConfig, sourceId: string, nature: BudgetNature | null = null): Promise<RelationItem[]> {
    const table = this.linkTable(config, nature);
    const rows = await context.manager.query(
      `
      SELECT l.id, l.url, l.description
      FROM ${table.table} l
      WHERE l.tenant_id = $1 AND l.${table.sourceColumn} = $2${table.scope}
      ORDER BY l.created_at DESC
      `,
      [context.tenantId, sourceId],
    );
    return rows.map((row: any) => ({
      key: String(row.id),
      label: row.description ? `${row.description}: ${row.url}` : row.url,
      payload: { id: row.id, url: row.url, description: row.description ?? null },
    }));
  }

  private async loadLocationInternalContacts(context: AiExecutionContextWithManager, locationId: string): Promise<RelationItem[]> {
    const rows = await context.manager.query(
      `
      SELECT l.user_id, l.role,
             COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''), u.email, l.user_id::text) AS label
      FROM location_user_contacts l
      JOIN users u ON u.id = l.user_id AND u.tenant_id = $1
      WHERE l.tenant_id = $1 AND l.location_id = $2
      ORDER BY label
      `,
      [context.tenantId, locationId],
    );
    return rows.map((row: any) => ({
      key: String(row.user_id),
      label: [row.label, row.role].filter(Boolean).join(' - '),
      payload: { user_id: row.user_id, role: row.role ?? null },
    }));
  }

  private async loadLocationExternalContacts(context: AiExecutionContextWithManager, locationId: string): Promise<RelationItem[]> {
    const rows = await context.manager.query(
      `
      SELECT l.contact_id, l.role,
             COALESCE(NULLIF(TRIM(CONCAT(COALESCE(c.first_name, ''), ' ', COALESCE(c.last_name, ''))), ''), c.email, l.contact_id::text) AS label
      FROM location_contacts l
      JOIN contacts c ON c.id = l.contact_id AND c.tenant_id = $1
      WHERE l.tenant_id = $1 AND l.location_id = $2
      ORDER BY label
      `,
      [context.tenantId, locationId],
    );
    return rows.map((row: any) => ({
      key: String(row.contact_id),
      label: [row.label, row.role].filter(Boolean).join(' - '),
      payload: { contact_id: row.contact_id, role: row.role ?? null },
    }));
  }

  private async loadSubLocations(context: AiExecutionContextWithManager, locationId: string): Promise<RelationItem[]> {
    const rows = await context.manager.query(
      `
      SELECT id, name, description
      FROM location_sub_items
      WHERE tenant_id = $1 AND location_id = $2
      ORDER BY name
      `,
      [context.tenantId, locationId],
    );
    return rows.map((row: any) => ({
      key: String(row.id),
      label: row.name,
      payload: { id: row.id, name: row.name, description: row.description ?? null },
    }));
  }

  private async loadAppAssetAssignments(context: AiExecutionContextWithManager, applicationId: string): Promise<RelationItem[]> {
    const rows = await context.manager.query(
      `
      SELECT aaa.id, aaa.app_instance_id, ai.environment, aaa.asset_id, aaa.role, aaa.since_date, aaa.notes,
             COALESCE(NULLIF(CONCAT(COALESCE(a.asset_reference, ''), ' - ', a.name), ' - '), a.name, aaa.asset_id::text) AS asset_label
      FROM app_asset_assignments aaa
      JOIN app_instances ai ON ai.id = aaa.app_instance_id AND ai.tenant_id = $1
      JOIN assets a ON a.id = aaa.asset_id AND a.tenant_id = $1
      WHERE aaa.tenant_id = $1 AND ai.application_id = $2
      ORDER BY ai.environment, asset_label, aaa.role
      `,
      [context.tenantId, applicationId],
    );
    // Each named by its deployment's label: "prod · Armor SA: SRV-1 - srv-a (app)" when prod holds several.
    const labels = await this.deploymentLabels(context, rows.map((row: any) => String(row.app_instance_id)));
    return rows.map((row: any) => {
      const deploymentLabel = labels.get(String(row.app_instance_id).toLowerCase()) ?? row.environment;
      return {
        key: `${row.app_instance_id}:${row.asset_id}:${row.role}`,
        label: `${deploymentLabel}: ${row.asset_label} (${row.role})`,
        payload: {
          id: row.id,
          app_instance_id: row.app_instance_id,
          environment: row.environment,
          deployment_label: deploymentLabel,
          asset_id: row.asset_id,
          role: row.role,
          since_date: row.since_date ?? null,
          notes: row.notes ?? null,
        },
      };
    });
  }

  /**
   * `nature`: a budget line's stored nature, read under its lock, when the source is a line. The
   * rows of the relations in `ROW_AUDITED_RELATIONS` are audited as the screen audits them.
   */
  /**
   * Writes the relation from the items compared under the lock (`expectedItems`, the preview's,
   * equal to the stored ones) to `nextItems`. A simple relation returns the target ids it wrote,
   * which the screen's trace follows (`ai-relation-screen-audit.ts`); the others return null.
   */
  private async replaceRelationItems(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    sourceId: string,
    expectedItems: RelationItem[],
    nextItems: RelationItem[],
    audit: AiMutationAuditOptions,
    nature: BudgetNature | null,
    threadFingerprint: string | null = null,
  ): Promise<ReadonlySet<string> | null> {
    if (config.kind === 'simple' && SCREEN_SERVICE_RELATIONS.has(`${config.sourceEntity}.${config.relation}`)) {
      if (config.sourceEntity === 'applications') await this.replaceApplicationAudience(context, config, sourceId, nextItems, audit, threadFingerprint);
      else if (config.sourceEntity === 'interfaces') await this.replaceInterfaceRestriction(context, config, sourceId, nextItems, audit, threadFingerprint);
      else await this.replaceThroughPortfolioTab(context, config, sourceId, expectedItems, nextItems, audit);
      return null;
    }
    if (config.kind === 'simple') {
      return this.replaceSimpleRelation(context, config, sourceId, expectedItems, nextItems);
    }
    // An asset's support contacts: the Support panel's replacement of the whole set, with the card's
    // audit source (its row on the asset, `SCREEN_SERVICE_RELATIONS`).
    if (config.sourceEntity === 'assets' && config.kind === 'contact_role') {
      if (!this.assets) throw new Error('The assets service is not available.');
      await this.assets.bulkReplaceSupportContacts(
        sourceId,
        nextItems.map((item) => ({ contact_id: String(item.payload.contact_id), role: textOrNull(item.payload.role) })),
        context.tenantId,
        context.userId,
        { manager: context.manager, tenantId: context.tenantId, audit },
      );
      return null;
    }
    const rowAudit = ROW_AUDITED_RELATIONS.has(`${config.sourceEntity}.${config.relation}`) ? audit : null;
    switch (config.kind) {
      case 'owner_role':
        await this.replaceOwnerRoles(context, sourceId, nextItems);
        return null;
      case 'contact_role':
        await this.replaceContactRoles(context, config, sourceId, nextItems, rowAudit, nature);
        return null;
      case 'supplier_contacts':
        await this.replaceSupplierContacts(context, sourceId, nextItems, audit);
        return null;
      case 'asset_relations':
        await this.replaceAssetRelations(context, sourceId, nextItems);
        return null;
      case 'link':
        await this.replaceLinks(context, config, sourceId, nextItems, rowAudit, nature);
        return null;
      case 'location_internal_contacts':
        await this.replaceLocationContacts(context, 'location_user_contacts', 'user_id', sourceId, nextItems, rowAudit);
        return null;
      case 'location_external_contacts':
        await this.replaceLocationContacts(context, 'location_contacts', 'contact_id', sourceId, nextItems, rowAudit);
        return null;
      case 'sub_locations':
        await this.replaceSubLocations(context, sourceId, nextItems, rowAudit);
        return null;
      case 'app_asset_assignments':
        await this.replaceAppAssetAssignments(context, sourceId, nextItems, audit);
        return null;
      case 'app_deployments': {
        // The items compared under the lock with the card: the deployment it changes.
        const change = deploymentChange(expectedItems, nextItems);
        if (change.before || change.after) await this.writeDeployment(context, sourceId, change, audit, threadFingerprint);
        return null;
      }
      default:
        throw new BadRequestException(`Unsupported relation kind ${(config as any).kind}.`);
    }
  }

  /** One audit row of a link row, as the screen writes it, with the card's source. */
  private async logRow(
    context: AiExecutionContextWithManager,
    audit: AiMutationAuditOptions,
    table: string,
    recordId: string,
    action: 'create' | 'update' | 'delete',
    before: unknown,
    after: unknown,
  ): Promise<void> {
    await this.audit.log(
      { table, recordId, action, before, after, userId: context.userId, source: audit.source, sourceRef: audit.sourceRef },
      { manager: context.manager },
    );
  }

  private async replaceSimpleRelation(
    context: AiExecutionContextWithManager,
    config: SimpleRelationConfig,
    sourceId: string,
    expectedItems: RelationItem[],
    nextItems: RelationItem[],
  ): Promise<ReadonlySet<string> | null> {
    const targetIds = Array.from(new Set(nextItems
      .map((item) => item.payload[config.targetColumn])
      .filter((value): value is string => typeof value === 'string' && value !== '')
      .map((value) => value.toLowerCase())));
    // `contract_spend_items` has no data-access policy (spec §6.4): its writes are checked here,
    // and a replacement deletes only the links to the rows the person reads, through a JOIN on
    // the scoped table (a naive DELETE would remove the hidden links too). Only the targets added
    // are checked and inserted: a link that stays linked is never rewritten, so the link trigger
    // never sees it.
    if (config.table === 'contract_spend_items') {
      let added: string[] = [];
      if (config.sourceEntity === 'contracts') {
        await assertContractsEditable(context.manager, [sourceId]);
        // Both natures in the one relation: the lines added may be of either.
        const lines: Array<{ id: string }> = await context.manager.query(
          `SELECT id FROM spend_items WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND nature IN ('opex', 'capex')`,
          [context.tenantId, targetIds],
        );
        if (lines.length !== targetIds.length) throw new NotFoundException('Budget line not found.');
        const existing: Array<{ id: string }> = await context.manager.query(
          `SELECT l.spend_item_id AS id FROM contract_spend_items l
             JOIN spend_items i ON i.tenant_id = l.tenant_id AND i.id = l.spend_item_id${naturesAnd('i', BUDGET_NATURES)}
            WHERE l.tenant_id = $1 AND l.contract_id = $2`,
          [context.tenantId, sourceId],
        );
        const existingSet = new Set(existing.map((row) => row.id));
        added = targetIds.filter((id) => !existingSet.has(id));
        await assertLinesEditable(context.manager, added);
        await assertLinesEditable(
          context.manager,
          existing.map((row) => row.id).filter((id) => !targetIds.includes(id)),
        );
        const [{ n }]: Array<{ n: number }> = await context.manager.query(
          `WITH gone AS (DELETE FROM contract_spend_items l USING spend_items i
            WHERE l.tenant_id = $1 AND l.contract_id = $2
              AND i.tenant_id = l.tenant_id AND i.id = l.spend_item_id${naturesAnd('i', BUDGET_NATURES)}
              AND NOT (l.spend_item_id = ANY($3::uuid[]))
            RETURNING 1) SELECT count(*)::int AS n FROM gone`,
          [context.tenantId, sourceId, targetIds],
        );
        assertWritten(config.label, Number(n), existing.filter((row) => !targetIds.includes(row.id)).length);
      } else {
        await assertLinesEditable(context.manager, [sourceId]);
        const existing: Array<{ id: string }> = await context.manager.query(
          `SELECT l.contract_id AS id FROM contract_spend_items l
             JOIN contracts c ON c.tenant_id = l.tenant_id AND c.id = l.contract_id
            WHERE l.tenant_id = $1 AND l.spend_item_id = $2`,
          [context.tenantId, sourceId],
        );
        const existingSet = new Set(existing.map((row) => row.id));
        added = targetIds.filter((id) => !existingSet.has(id));
        for (const targetId of added) await assertContractReadable(context.manager, targetId);
        const [{ n }]: Array<{ n: number }> = await context.manager.query(
          `WITH gone AS (DELETE FROM contract_spend_items l USING contracts c
            WHERE l.tenant_id = $1 AND l.spend_item_id = $2
              AND c.tenant_id = l.tenant_id AND c.id = l.contract_id
              AND NOT (l.contract_id = ANY($3::uuid[]))
            RETURNING 1) SELECT count(*)::int AS n FROM gone`,
          [context.tenantId, sourceId, targetIds],
        );
        assertWritten(config.label, Number(n), existing.filter((row) => !targetIds.includes(row.id)).length);
      }
      for (const targetId of added) {
        const inserted: unknown[] = await context.manager.query(
          `INSERT INTO contract_spend_items (tenant_id, ${config.sourceColumn}, ${config.targetColumn}) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING 1`,
          [context.tenantId, sourceId, targetId],
        );
        assertWritten(config.label, inserted.length);
      }
      return null;
    }
    // Only the links the person reads are replaced, from the ones compared under the lock with the
    // preview (`loadSimpleRelation`, the read the card showed), never from a second read: a link to
    // a record they do not read (outside their participation, a line hidden by their data access,
    // a line of no nature) stays, a link that stays linked is not rewritten, and a link the other
    // end posted or removed since the comparison makes the write differ from the card: 409, nothing
    // written (the approval's transaction is rolled back).
    const compared = new Set(expectedItems.map((item) => item.key.toLowerCase()));
    const removed = Array.from(compared).filter((id) => !targetIds.includes(id));
    const added = targetIds.filter((id) => !compared.has(id));
    const changedMeanwhile = () => new ConflictException(`The ${config.label} relation changed after the preview was created.`);
    if (removed.length > 0) {
      const [{ n }]: Array<{ n: number }> = await context.manager.query(
        `WITH gone AS (DELETE FROM ${config.table} WHERE tenant_id = $1 AND ${config.sourceColumn} = $2 AND ${config.targetColumn} = ANY($3::uuid[]) RETURNING 1)
         SELECT count(*)::int AS n FROM gone`,
        [context.tenantId, sourceId, removed],
      );
      if (Number(n) !== removed.length) throw changedMeanwhile();
    }
    for (const targetId of added) {
      const inserted: unknown[] = await context.manager.query(
        `INSERT INTO ${config.table} (tenant_id, ${config.sourceColumn}, ${config.targetColumn}) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING 1`,
        [context.tenantId, sourceId, targetId],
      );
      if (inserted.length !== 1) throw changedMeanwhile();
    }
    return new Set([...removed, ...added]);
  }

  /**
   * A project's or a request's applications, assets and lines, through the Relations tab's own
   * toggle (`PortfolioRelationsService.setProjectLink`, `setRequestLink`), one link at a time, the
   * removals first, with the card's audit source. The record's lock, its activity entry
   * (`portfolio_activities`, by the person, as on the screen), its audit row and the lines the person
   * cannot read (kept and counted) come from the screen's code. Only the links the person reads are
   * compared, as they were read under the lock with the preview (`loadSimpleRelation`); the module's
   * read was checked (`assertLinkedModuleRead`).
   */
  private async replaceThroughPortfolioTab(
    context: AiExecutionContextWithManager,
    config: SimpleRelationConfig,
    sourceId: string,
    expectedItems: RelationItem[],
    nextItems: RelationItem[],
    audit: AiMutationAuditOptions,
  ): Promise<void> {
    if (!this.portfolioRelations) throw new Error('The Relations tab of the portfolio is not available.');
    const kind = config.relation as 'applications' | 'assets' | 'budget_lines';
    // The links compared under the lock with the preview, never a second read (`replaceSimpleRelation`).
    const visible = expectedItems.map((item) => item.key.toLowerCase());
    const next = Array.from(new Set(nextItems
      .map((item) => String(item.payload[config.targetColumn] ?? '').toLowerCase())
      .filter((id) => id !== '')));
    const steps = [
      ...visible.filter((id) => !next.includes(id)).map((id) => ({ id, add: false })),
      ...next.filter((id) => !visible.includes(id)).map((id) => ({ id, add: true })),
    ];
    const who = { manager: context.manager, userId: context.userId, tenantId: context.tenantId };
    const applicationScope = await resolveBusinessContributorScopeForUser(who, 'applications', 'reader');
    const owner = async () => ({ id: sourceId, tenantId: context.tenantId });
    const base = { manager: context.manager, tenantId: context.tenantId, userId: context.userId, applicationScope, audit };
    for (const step of steps) {
      const result = config.sourceEntity === 'projects'
        ? await this.portfolioRelations.setProjectLink(kind, step.id, step.add, {
          ...base,
          access: { budget_lines: false, applications: false, assets: false, technologies: false, processes: false, source_requests: false, [kind]: true } as ProjectRelationsAccess,
          writes: { processes: false },
        }, owner)
        : await this.portfolioRelations.setRequestLink(kind, step.id, step.add, {
          ...base,
          access: { budget_lines: false, applications: false, assets: false, processes: false, resulting_projects: false, [kind]: true } as RequestRelationsAccess,
          writes: { processes: false },
        }, owner);
      // The other end posted or removed the same link since the comparison: the write differs from
      // the card, nothing is written.
      if (!result.changed) throw new ConflictException(`The ${config.label} relation changed after the preview was created.`);
    }
  }

  /**
   * An application's companies or departments: the writer of the audience, as the former routes of
   * the screen (`ApplicationsOwnersService`), with the card's audit source. A department added
   * brings its company, a company removed takes its departments (`audienceEffects`).
   */
  private async replaceApplicationAudience(
    context: AiExecutionContextWithManager,
    config: SimpleRelationConfig,
    sourceId: string,
    nextItems: RelationItem[],
    audit: AiMutationAuditOptions,
    removalFingerprint: string | null,
  ): Promise<void> {
    if (!this.applicationsOwners) throw new Error('The companies and departments of applications are not available.');
    const ids = nextItems.map((item) => String(item.payload[config.targetColumn] ?? '')).filter((id) => id !== '');
    const opts = { manager: context.manager, audit };
    if (config.relation === 'companies') {
      await this.applicationsOwners.bulkReplaceCompanies(sourceId, ids, context.userId, { ...opts, removalFingerprint });
    } else {
      await this.applicationsOwners.bulkReplaceDepartments(sourceId, ids, context.userId, opts);
    }
  }

  /**
   * An interface's restriction: its service, as the Companies field of its page, with the card's audit
   * source, and the fingerprint of the bindings the card said would go (`threadRemoval`).
   */
  private async replaceInterfaceRestriction(
    context: AiExecutionContextWithManager,
    config: SimpleRelationConfig,
    interfaceId: string,
    nextItems: RelationItem[],
    audit: AiMutationAuditOptions,
    removalFingerprint: string | null,
  ): Promise<void> {
    if (!this.interfaces) throw new Error('The companies of interfaces are not available.');
    const ids = nextItems.map((item) => String(item.payload[config.targetColumn] ?? '')).filter((id) => id !== '');
    await this.interfaces.bulkReplaceCompanies(interfaceId, ids, context.userId, { manager: context.manager, audit, removalFingerprint });
  }

  private async replaceOwnerRoles(context: AiExecutionContextWithManager, applicationId: string, nextItems: RelationItem[]): Promise<void> {
    await context.manager.query(`DELETE FROM application_owners WHERE tenant_id = $1 AND application_id = $2`, [context.tenantId, applicationId]);
    for (const item of nextItems) {
      await context.manager.query(
        `INSERT INTO application_owners (tenant_id, application_id, user_id, owner_type) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING 1`,
        [context.tenantId, applicationId, item.payload.user_id, item.payload.owner_type],
      ).then((rows: unknown[]) => assertWritten('Owners', rows.length));
    }
  }

  /**
   * The contacts of an application, an asset, a contract or a line: a removed contact's row is
   * deleted, a kept one keeps its row, a new one is inserted. With `rowAudit` (a contract, a line),
   * each row is audited as the contact panel audits it (`ContractContactsService`,
   * `SpendItemContactsService`: `create` and `delete`, the stored row, `recordId` the link; a line's
   * under the label and the line key of its nature).
   */
  private async replaceContactRoles(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    sourceId: string,
    nextItems: RelationItem[],
    rowAudit: AiMutationAuditOptions | null,
    nature: BudgetNature | null,
  ): Promise<void> {
    const table = this.contactTable(config, nature);
    const label = config.sourceEntity === 'budget_lines' && nature ? auditTableOf(nature, table.table) : table.table;
    const shown = (row: Record<string, unknown>) => (config.sourceEntity === 'budget_lines' && nature ? presentChild(nature, row as any) : row);
    const keyOf = (row: Record<string, unknown>) => `${row.contact_id}:${row.role ?? ''}:${table.includeOrigin ? row.origin ?? '' : ''}`;
    const current: Array<Record<string, unknown>> = await context.manager.query(
      `SELECT l.* FROM ${table.table} l WHERE l.tenant_id = $1 AND l.${table.sourceColumn} = $2${table.scope}`,
      [context.tenantId, sourceId],
    );
    const nextKeys = new Set(nextItems.map((item) => item.key));
    const removed = current.filter((row) => !nextKeys.has(keyOf(row))).map((row) => String(row.id));
    if (removed.length > 0) {
      const gone: Array<Record<string, unknown>> = await context.manager.query(
        `WITH gone AS (DELETE FROM ${table.table} WHERE tenant_id = $1 AND ${table.sourceColumn} = $2 AND id = ANY($3::uuid[]) RETURNING *) SELECT * FROM gone`,
        [context.tenantId, sourceId, removed],
      );
      assertWritten(config.label, gone.length, removed.length);
      if (rowAudit) for (const row of gone) await this.logRow(context, rowAudit, label, String(row.id), 'delete', shown(row), null);
    }
    const currentKeys = new Set(current.map(keyOf));
    for (const item of nextItems) {
      if (currentKeys.has(item.key)) continue;
      // A card made before the role was required (none was asked then) refuses in words.
      if (table.includeOrigin && !supplierContactRoleOf(String(item.payload.role ?? ''))) {
        throw new BadRequestException(`A contact role is required, one of: ${(await contactRoleWords(context)).all}; nothing was changed.`);
      }
      const columns = table.includeOrigin
        ? `(tenant_id, ${table.sourceColumn}, contact_id, role, origin)`
        : `(tenant_id, ${table.sourceColumn}, contact_id, role)`;
      const values = table.includeOrigin ? `($1, $2, $3, $4, $5)` : `($1, $2, $3, $4)`;
      const params = table.includeOrigin
        ? [context.tenantId, sourceId, item.payload.contact_id, item.payload.role, item.payload.origin ?? 'manual']
        : [context.tenantId, sourceId, item.payload.contact_id, item.payload.role];
      const added: Array<Record<string, unknown>> = await context.manager.query(
        `WITH added AS (INSERT INTO ${table.table} ${columns} VALUES ${values} ON CONFLICT DO NOTHING RETURNING *) SELECT * FROM added`,
        params,
      );
      assertWritten(config.label, added.length);
      if (rowAudit) for (const row of added) await this.logRow(context, rowAudit, label, String(row.id), 'create', null, shown(row));
    }
  }

  /** The supplier links and every link they propagate are audited with the preview's source, like the summary row. */
  private async replaceSupplierContacts(
    context: AiExecutionContextWithManager,
    supplierId: string,
    nextItems: RelationItem[],
    audit: AiMutationAuditOptions,
  ): Promise<void> {
    const current = await this.loadSupplierContacts(context, supplierId);
    const currentByKey = new Map(current.map((item) => [item.key, item]));
    const nextByKey = new Map(nextItems.map((item) => [item.key, item]));
    for (const item of current) {
      if (nextByKey.has(item.key)) continue;
      const linkId = textOrNull(item.payload.id);
      if (linkId) {
        await this.supplierContacts.detach(supplierId, linkId, { manager: context.manager, tenantId: context.tenantId, userId: context.userId, audit });
      }
    }
    for (const item of nextItems) {
      const currentItem = currentByKey.get(item.key);
      if (currentItem) {
        if ((currentItem.payload.is_primary === true) !== (item.payload.is_primary === true)) {
          const [before] = await context.manager.query(
            `SELECT * FROM supplier_contacts WHERE tenant_id = $1 AND id = $2`,
            [context.tenantId, currentItem.payload.id],
          );
          const after = firstReturnedRow<{ id: string }>(await context.manager.query(
            `UPDATE supplier_contacts SET is_primary = $1, updated_at = now() WHERE tenant_id = $2 AND id = $3 RETURNING *`,
            [item.payload.is_primary === true, context.tenantId, currentItem.payload.id],
          ));
          assertWritten('Contacts', after ? 1 : 0);
          // The link change is audited like the links attach and detach write, with the preview's source.
          if (before && after) {
            await this.audit.log(
              {
                table: 'supplier_contacts',
                recordId: after.id,
                action: 'update',
                before,
                after,
                userId: context.userId,
                source: audit.source,
                sourceRef: audit.sourceRef,
              },
              { manager: context.manager },
            );
          }
        }
        continue;
      }
      await this.supplierContacts.attach(
        supplierId,
        {
          contactId: String(item.payload.contact_id),
          role: String(item.payload.role) as any,
          isPrimary: item.payload.is_primary === true,
        },
        { manager: context.manager, tenantId: context.tenantId, userId: context.userId, audit },
      );
    }
  }

  /** The source asset is already locked (`applyPlacementRules`), as the relations were read again. */
  private async replaceAssetRelations(context: AiExecutionContextWithManager, assetId: string, nextItems: RelationItem[]): Promise<void> {
    await context.manager.query(`DELETE FROM asset_relations WHERE tenant_id = $1 AND asset_id = $2`, [context.tenantId, assetId]);
    for (const item of nextItems) {
      if (item.payload.related_asset_id === assetId) throw new BadRequestException('Asset cannot have a relation to itself.');
      await context.manager.query(
        `INSERT INTO asset_relations (tenant_id, asset_id, related_asset_id, relation_type, notes) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING 1`,
        [context.tenantId, assetId, item.payload.related_asset_id, item.payload.relation_type, item.payload.notes ?? null],
      ).then((rows: unknown[]) => assertWritten('Asset Relations', rows.length));
    }
  }

  /**
   * The web links: a removed link is deleted, a kept one keeps its row (its description updated when
   * it changed), a new one is inserted. With `rowAudit`, each row is audited as the screen audits a
   * link: `create`, `update`, `delete` (a contract's link removal is an `update` to nothing, as
   * `ContractsService.deleteUrl` writes it), the stored row before and after, `recordId` the link;
   * a line's link under the label and the line key of its nature.
   */
  private async replaceLinks(
    context: AiExecutionContextWithManager,
    config: RelationConfig,
    sourceId: string,
    nextItems: RelationItem[],
    rowAudit: AiMutationAuditOptions | null,
    nature: BudgetNature | null,
  ): Promise<void> {
    const table = this.linkTable(config, nature);
    const logRow = async (recordId: string, action: 'create' | 'update' | 'delete', before: Record<string, unknown> | null, after: Record<string, unknown> | null) => {
      if (!rowAudit) return;
      const removal = action === 'delete' ? table.removal : action;
      await this.logRow(context, rowAudit, table.label, recordId, removal, before && table.shown(before), after && table.shown(after));
    };
    const current = await this.loadLinks(context, config, sourceId, nature);
    const keptIds = new Set(nextItems.map((item) => textOrNull(item.payload.id)).filter((id): id is string => !!id));
    for (const item of current) {
      const id = String(item.payload.id);
      if (keptIds.has(id)) continue;
      const gone: Array<Record<string, unknown>> = await context.manager.query(
        `WITH gone AS (DELETE FROM ${table.table} l WHERE l.tenant_id = $1 AND l.${table.sourceColumn} = $2 AND l.id = $3${table.scope} RETURNING l.*) SELECT * FROM gone`,
        [context.tenantId, sourceId, id],
      );
      assertWritten(config.label, gone.length);
      for (const row of gone) await logRow(String(row.id), 'delete', row, null);
    }
    for (const item of nextItems) {
      const id = textOrNull(item.payload.id);
      if (!id) {
        const added: Array<Record<string, unknown>> = await context.manager.query(
          `WITH added AS (INSERT INTO ${table.table} (tenant_id, ${table.sourceColumn}, url, description) VALUES ($1, $2, $3, $4) RETURNING *) SELECT * FROM added`,
          [context.tenantId, sourceId, item.payload.url, item.payload.description ?? null],
        );
        for (const row of added) await logRow(String(row.id), 'create', null, row);
        continue;
      }
      const [before]: Array<Record<string, unknown>> = await context.manager.query(
        `SELECT l.* FROM ${table.table} l WHERE l.tenant_id = $1 AND l.${table.sourceColumn} = $2 AND l.id = $3${table.scope}`,
        [context.tenantId, sourceId, id],
      );
      if (!before || (before.url === item.payload.url && (before.description ?? null) === (item.payload.description ?? null))) continue;
      const after = firstReturnedRow<Record<string, unknown>>(await context.manager.query(
        `UPDATE ${table.table} l SET url = $4, description = $5${table.touch ? ', updated_at = now()' : ''}
          WHERE l.tenant_id = $1 AND l.${table.sourceColumn} = $2 AND l.id = $3${table.scope} RETURNING l.*`,
        [context.tenantId, sourceId, id, item.payload.url, item.payload.description ?? null],
      ));
      assertWritten(config.label, after ? 1 : 0);
      if (after) await logRow(id, 'update', before, after);
    }
  }

  /**
   * A site's internal (users) or external contacts, one row per person: a removed one is deleted, a
   * kept one keeps its row (its role updated when it changed), a new one is inserted. With
   * `rowAudit`, each row is audited as `LocationsService` audits it (`create`, `update`, `delete`,
   * the stored row, `recordId` the link; the site's history reads it by `location_id`).
   */
  private async replaceLocationContacts(
    context: AiExecutionContextWithManager,
    tableName: 'location_user_contacts' | 'location_contacts',
    targetColumn: 'user_id' | 'contact_id',
    locationId: string,
    nextItems: RelationItem[],
    rowAudit: AiMutationAuditOptions | null,
  ): Promise<void> {
    const log = async (recordId: string, action: 'create' | 'update' | 'delete', before: unknown, after: unknown) => {
      if (rowAudit) await this.logRow(context, rowAudit, tableName, recordId, action, before, after);
    };
    const label = tableName === 'location_user_contacts' ? 'Internal Contacts' : 'External Contacts';
    const current: Array<Record<string, unknown>> = await context.manager.query(
      `SELECT * FROM ${tableName} WHERE tenant_id = $1 AND location_id = $2`,
      [context.tenantId, locationId],
    );
    const nextByKey = new Map(nextItems.map((item) => [String(item.payload[targetColumn]), item]));
    const removed = current.filter((row) => !nextByKey.has(String(row[targetColumn]))).map((row) => String(row.id));
    if (removed.length > 0) {
      const gone: Array<Record<string, unknown>> = await context.manager.query(
        `WITH gone AS (DELETE FROM ${tableName} WHERE tenant_id = $1 AND location_id = $2 AND id = ANY($3::uuid[]) RETURNING *) SELECT * FROM gone`,
        [context.tenantId, locationId, removed],
      );
      assertWritten(label, gone.length, removed.length);
      for (const row of gone) await log(String(row.id), 'delete', row, null);
    }
    const currentByKey = new Map(current.map((row) => [String(row[targetColumn]), row]));
    for (const [key, item] of nextByKey) {
      const role = textOrNull(item.payload.role);
      const stored = currentByKey.get(key);
      if (stored) {
        if ((stored.role ?? null) === role) continue;
        const after = firstReturnedRow<Record<string, unknown>>(await context.manager.query(
          `UPDATE ${tableName} SET role = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2 RETURNING *`,
          [context.tenantId, stored.id, role],
        ));
        assertWritten(label, after ? 1 : 0);
        if (after) await log(String(after.id), 'update', stored, after);
        continue;
      }
      const added: Array<Record<string, unknown>> = await context.manager.query(
        `WITH added AS (
           INSERT INTO ${tableName} (tenant_id, location_id, ${targetColumn}, role) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING *
         ) SELECT * FROM added`,
        [context.tenantId, locationId, key, role],
      );
      assertWritten(label, added.length);
      for (const row of added) await log(String(row.id), 'create', null, row);
    }
  }

  /**
   * A site's sub-locations: a removed one is deleted by the Sub-locations table's service, which
   * leaves its assets without a sub-location (the card named them), a kept one
   * keeps its row (its name and description updated when they changed), a new one is created as
   * `LocationsService.createSubItem` creates it (after the others, in display order). With
   * `rowAudit`, each row is audited as that service audits it.
   */
  private async replaceSubLocations(
    context: AiExecutionContextWithManager,
    locationId: string,
    nextItems: RelationItem[],
    rowAudit: AiMutationAuditOptions | null,
  ): Promise<void> {
    const log = async (recordId: string, action: 'create' | 'update' | 'delete', before: unknown, after: unknown) => {
      if (rowAudit) await this.logRow(context, rowAudit, 'location_sub_items', recordId, action, before, after);
    };
    const current = await this.loadSubLocations(context, locationId);
    const nextExistingIds = new Set(nextItems.map((item) => textOrNull(item.payload.id)).filter(Boolean) as string[]);
    const toDelete = current.filter((item) => !nextExistingIds.has(String(item.payload.id)));
    for (const item of toDelete) {
      if (!this.locations) throw new Error('The locations service is not available.');
      // The service answers "ok" for a sub-location already gone: the row is read first, so a removal
      // that would write nothing refuses.
      const [present]: Array<{ id: string }> = await context.manager.query(
        `SELECT id FROM location_sub_items WHERE tenant_id = $1 AND location_id = $2 AND id = $3 FOR UPDATE`,
        [context.tenantId, locationId, item.payload.id],
      );
      assertWritten('Sub-locations', present ? 1 : 0);
      await this.locations.deleteSubItem(locationId, String(item.payload.id), context.userId, {
        manager: context.manager,
        ...(rowAudit ? { audit: rowAudit } : {}),
      });
    }
    const repo = context.manager.getRepository(LocationSubItem);
    for (const item of nextItems) {
      const id = textOrNull(item.payload.id);
      const name = textOrNull(item.payload.name);
      if (!name) continue;
      const description = textOrNull(item.payload.description);
      if (id) {
        const [before]: Array<Record<string, unknown>> = await context.manager.query(
          `SELECT * FROM location_sub_items WHERE tenant_id = $1 AND location_id = $2 AND id = $3`,
          [context.tenantId, locationId, id],
        );
        if (!before || (before.name === name && (before.description ?? null) === description)) continue;
        const after = firstReturnedRow<Record<string, unknown>>(await context.manager.query(
          `UPDATE location_sub_items SET name = $4, description = $5, updated_at = now() WHERE tenant_id = $1 AND location_id = $2 AND id = $3 RETURNING *`,
          [context.tenantId, locationId, id, name, description],
        ));
        assertWritten('Sub-locations', after ? 1 : 0);
        if (after) await log(id, 'update', before, after);
        continue;
      }
      const [{ next }]: Array<{ next: number }> = await context.manager.query(
        `SELECT COALESCE(MAX(display_order) + 1, 0)::int AS next FROM location_sub_items WHERE tenant_id = $1 AND location_id = $2`,
        [context.tenantId, locationId],
      );
      // The entity as the service saves it, so the audit row holds the same fields.
      const saved = await repo.save(repo.create({ tenant_id: context.tenantId, location_id: locationId, name, description, display_order: Number(next) }));
      await log(saved.id, 'create', null, saved);
    }
  }

  /**
   * Each row is audited as the service audits it: a deleted row (removed, or absorbed by its
   * cluster's row) as a deletion, an added one as a creation, a kept one whose date or notes
   * changed (a cluster's row absorbing its members') as an update, the stored row before and after.
   */
  private async replaceAppAssetAssignments(
    context: AiExecutionContextWithManager,
    applicationId: string,
    nextItems: RelationItem[],
    audit: AiMutationAuditOptions,
  ): Promise<void> {
    const current = await this.loadAppAssetAssignments(context, applicationId);
    const currentKeys = new Set(current.map((item) => item.key));
    const nextKeys = new Set(nextItems.map((item) => item.key));
    for (const item of current) {
      if (!nextKeys.has(item.key)) {
        const deleted: Array<Record<string, unknown>> = await context.manager.query(
          `WITH gone AS (DELETE FROM app_asset_assignments WHERE tenant_id = $1 AND id = $2 RETURNING *) SELECT * FROM gone`,
          [context.tenantId, item.payload.id],
        );
        assertWritten('Asset Assignments', deleted.length);
        for (const row of deleted) {
          await this.audit.log(
            {
              table: 'app_asset_assignments',
              recordId: String(row.id),
              action: 'delete',
              before: row,
              after: null,
              userId: context.userId,
              source: audit.source,
              sourceRef: audit.sourceRef,
            },
            { manager: context.manager },
          );
        }
      }
    }
    const log = (recordId: string, action: 'create' | 'update', before: unknown, after: unknown) => this.audit.log(
      { table: 'app_asset_assignments', recordId, action, before, after, userId: context.userId, source: audit.source, sourceRef: audit.sourceRef },
      { manager: context.manager },
    );
    for (const item of nextItems) {
      const slot = [context.tenantId, item.payload.app_instance_id, item.payload.asset_id, item.payload.role];
      if (currentKeys.has(item.key)) {
        const [before]: Array<Record<string, unknown>> = await context.manager.query(
          `SELECT * FROM app_asset_assignments WHERE tenant_id = $1 AND app_instance_id = $2 AND asset_id = $3 AND role = $4`,
          slot,
        );
        // A row whose date and notes stay is not written: the screen saves nothing for it.
        const after = firstReturnedRow<{ id: string }>(await context.manager.query(
          `UPDATE app_asset_assignments SET since_date = $5, notes = $6, updated_at = now()
            WHERE tenant_id = $1 AND app_instance_id = $2 AND asset_id = $3 AND role = $4
              AND (since_date IS DISTINCT FROM $5::date OR notes IS DISTINCT FROM $6::text)
            RETURNING *`,
          [...slot, item.payload.since_date ?? null, item.payload.notes ?? null],
        ));
        if (before && after) await log(String(after.id), 'update', before, after);
      } else {
        const added: Array<{ id: string }> = await context.manager.query(
          `WITH added AS (
             INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role, since_date, notes) VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT DO NOTHING RETURNING *
           ) SELECT * FROM added`,
          [...slot, item.payload.since_date ?? null, item.payload.notes ?? null],
        );
        assertWritten('Asset Assignments', added.length);
        for (const row of added) await log(String(row.id), 'create', null, row);
      }
    }
    await leaveServers(context.manager, context.tenantId, current.flatMap(({ key, payload }) => (nextKeys.has(key) ? [] : [String(payload.asset_id)])),
      { audit: this.audit, userId: context.userId, cpeEvents: this.cpeEvents, source: audit });
    await matchDeclaredAgain(context.manager, context.tenantId, nextItems.flatMap(({ key, payload }) => (currentKeys.has(key) ? [] : [String(payload.asset_id)])), this.cpeEvents);
  }

  private async resolveSource(
    context: AiExecutionContextWithManager,
    entityType: AiRelationEntityType,
    ref: string,
  ): Promise<ResolvedReference> {
    return this.resolveReference(context, entityType === 'locations' ? 'locations' as any : entityType as RelationTarget, ref);
  }

  private async resolveReference(
    context: AiExecutionContextWithManager,
    entityType: RelationTarget | 'locations',
    ref: string,
  ): Promise<ResolvedReference> {
    const normalized = textOrNull(ref);
    if (!normalized) throw new BadRequestException('Record reference is required.');
    const rows = await this.queryReferenceCandidates(context, entityType, normalized);
    if (rows.length === 0) throw new NotFoundException(`No ${String(entityType).replace(/_/g, ' ')} found matching "${normalized}".`);
    if (rows.length > 1) {
      const labels = rows.map((row) => this.recordTitle(entityType, row)).join(', ');
      throw new BadRequestException(`Multiple ${String(entityType).replace(/_/g, ' ')} matched "${normalized}": ${labels}. Use a more specific reference.`);
    }
    return {
      id: String(rows[0].id),
      ref: this.recordRef(entityType, rows[0]),
      label: this.recordTitle(entityType, rows[0]),
      row: rows[0],
    };
  }

  private async queryReferenceCandidates(
    context: AiExecutionContextWithManager,
    entityType: RelationTarget | 'locations',
    ref: string,
  ): Promise<Record<string, unknown>[]> {
    const uuid = isUuid(ref);
    const rawDigits = ref.match(/(?:^|[-\s])(\d+)$/)?.[1];
    const itemNumber = rawDigits == null ? 0 : (parseItemNumber(rawDigits) ?? -1);
    const { manager, tenantId } = context;
    // A business reference the reads give (CTCT-2, SUP-3, CTR-2, COMP-1, DEPT-4) names its row.
    if (!uuid && NUMBERED_REFERENCE_FAMILIES.has(entityType)) {
      const id = await resolveAiEntityReference(manager, tenantId, entityType, ref);
      if (id) return this.queryReferenceCandidates(context, entityType, id);
    }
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
          `SELECT a.*
           FROM applications a
           WHERE a.tenant_id = $1
             AND (${uuid ? 'a.id = $2 OR ' : ''}LOWER(COALESCE(a.sequential_id, '')) = LOWER($2::text) OR LOWER(a.name) = LOWER($2::text))
             ${accessScopeSql}
           ORDER BY a.name LIMIT 6`,
          params,
        );
      }
      case 'assets':
        return manager.query(`SELECT * FROM assets WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(COALESCE(asset_reference, '')) = LOWER($2::text) OR LOWER(name) = LOWER($2::text) OR LOWER(COALESCE(hostname, '')) = LOWER($2::text) OR LOWER(COALESCE(fqdn, '')) = LOWER($2::text)) ORDER BY name LIMIT 6`, [tenantId, ref]);
      case 'business_processes':
        return manager.query(`SELECT * FROM business_processes WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text)) ORDER BY name LIMIT 6`, [tenantId, ref]);
      case 'budget_lines': {
        // Both natures in one family (`spend/budget-nature.ts`); a line keeps its own nature.
        // A reference names `BL-n` or a bare number, or a legacy `OPX-n` / `CPX-n`
        // (`budgetLineReferenceNumbers`); a name stays a name.
        const number = budgetLineReferenceNumbers(ref);
        return manager.query(
          `SELECT * FROM spend_items WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(product_name) = LOWER($2::text) OR item_number = $3 OR legacy_number = $4::text)${naturesAnd(null, BUDGET_NATURES)} ORDER BY product_name LIMIT 6`,
          [tenantId, ref, number.itemNumber, number.legacyNumber],
        );
      }
      case 'companies':
        return manager.query(`SELECT * FROM companies WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text)) ORDER BY name LIMIT 6`, [tenantId, ref]);
      case 'contacts':
        return manager.query(`SELECT * FROM contacts WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(email) = LOWER($2::text) OR LOWER(NULLIF(TRIM(CONCAT(COALESCE(first_name, ''), ' ', COALESCE(last_name, ''))), '')) = LOWER($2::text)) ORDER BY email LIMIT 6`, [tenantId, ref]);
      case 'contracts':
        return manager.query(`SELECT * FROM contracts WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text)) ORDER BY name LIMIT 6`, [tenantId, ref]);
      case 'departments':
        return manager.query(`SELECT * FROM departments WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text)) ORDER BY name LIMIT 6`, [tenantId, ref]);
      case 'projects':
      case 'requests': {
        // A Business Contributor finds only the records of their participation scope, as they read
        // them: one outside it reads as missing (lot D11).
        const params: unknown[] = [tenantId, ref, Number.isInteger(itemNumber) ? itemNumber : -1];
        const scopeSql = await aiParticipationScopeSql(context, entityType, 'x', params);
        return manager.query(
          `SELECT x.* FROM ${entityType === 'projects' ? 'portfolio_projects' : 'portfolio_requests'} x
           WHERE x.tenant_id = $1 AND (${uuid ? 'x.id = $2 OR ' : ''}LOWER(x.name) = LOWER($2::text) OR x.item_number = $3)
             ${scopeSql}
           ORDER BY x.item_number LIMIT 6`,
          params,
        );
      }
      case 'suppliers':
        return manager.query(`SELECT * FROM suppliers WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text) OR LOWER(COALESCE(erp_supplier_id, '')) = LOWER($2::text)) ORDER BY name LIMIT 6`, [tenantId, ref]);
      case 'users': {
        const people: Array<Record<string, unknown> & { email: string }> = await manager.query(`SELECT id, email, first_name, last_name FROM users WHERE tenant_id = $1 AND status = 'enabled' AND (${uuid ? 'id = $2 OR ' : ''}LOWER(email) = LOWER($2::text) OR LOWER(NULLIF(TRIM(CONCAT(COALESCE(first_name, ''), ' ', COALESCE(last_name, ''))), '')) = LOWER($2::text)) ORDER BY email LIMIT 6`, [tenantId, ref]);
        // The exact address wins over another account that differs by case alone.
        const named = accountOfAddress(people, ref);
        return named ? [named] : people;
      }
      case 'interfaces': {
        // Interfaces are closed to a Business Contributor (`InterfacesController`): read as missing.
        const accessScope = await resolveBusinessContributorScopeForUser({ manager, userId: context.userId, tenantId }, 'applications', 'reader');
        if (accessScope) return [];
        return manager.query(
          `SELECT * FROM interfaces WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(COALESCE(interface_reference, '')) = LOWER($2::text)
             OR LOWER(COALESCE(interface_id, '')) = LOWER($2::text) OR LOWER(name) = LOWER($2::text)) ORDER BY name LIMIT 6`,
          [tenantId, ref],
        );
      }
      case 'locations':
        return manager.query(`SELECT * FROM locations WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(location_reference) = LOWER($2::text) OR LOWER(name) = LOWER($2::text) OR LOWER(CONCAT(location_reference, ' - ', name)) = LOWER($2::text)) ORDER BY location_reference LIMIT 6`, [tenantId, ref]);
    }
  }

  private recordRef(entityType: RelationTarget | 'locations', row: Record<string, unknown>): string | null {
    switch (entityType) {
      case 'applications': return textOrNull(row.sequential_id);
      case 'assets': return textOrNull(row.asset_reference) || textOrNull(row.hostname);
      case 'projects': return row.item_number == null ? null : `PRJ-${row.item_number}`;
      case 'requests': return row.item_number == null ? null : `REQ-${row.item_number}`;
      case 'budget_lines': return row.item_number == null ? null : `${BUDGET_LINE_PREFIX}-${row.item_number}`;
      case 'locations': return textOrNull(row.location_reference);
      case 'interfaces': return textOrNull(row.interface_reference) || textOrNull(row.interface_id);
      case 'users': return textOrNull(row.email);
      default: return null;
    }
  }

  private recordTitle(entityType: RelationTarget | 'locations', row: Record<string, unknown>): string {
    switch (entityType) {
      case 'applications': {
        const reference = textOrNull(row.sequential_id);
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.name))].filter(Boolean).join(' - ') || 'Untitled application';
      }
      case 'assets': {
        const reference = textOrNull(row.asset_reference);
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.name))].filter(Boolean).join(' - ') || 'Untitled asset';
      }
      case 'contacts': {
        const name = [row.first_name, row.last_name].map(textOrNull).filter(Boolean).join(' ');
        return name || textOrNull(row.email) || 'Untitled contact';
      }
      case 'projects': {
        const reference = row.item_number == null ? null : `PRJ-${row.item_number}`;
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.name))].filter(Boolean).join(' - ') || 'Untitled project';
      }
      case 'requests': {
        const reference = row.item_number == null ? null : `REQ-${row.item_number}`;
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.name))].filter(Boolean).join(' - ') || 'Untitled request';
      }
      case 'budget_lines': {
        const reference = row.item_number == null ? null : `${BUDGET_LINE_PREFIX}-${row.item_number}`;
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.product_name))].filter(Boolean).join(' - ') || 'Untitled budget line';
      }
      case 'locations': {
        const reference = textOrNull(row.location_reference);
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.name))].filter(Boolean).join(' - ') || 'Untitled location';
      }
      case 'interfaces': {
        const reference = textOrNull(row.interface_reference);
        return [reference, nameWithoutLeadingReference(reference, textOrNull(row.name))].filter(Boolean).join(' - ') || 'Untitled interface';
      }
      case 'users': {
        const name = [row.first_name, row.last_name].map(textOrNull).filter(Boolean).join(' ');
        return name || textOrNull(row.email) || 'Unknown user';
      }
      default: return textOrNull(row.name) || String(row.id || 'Untitled record');
    }
  }

  private async resolveUserById(context: AiExecutionContextWithManager, id: string) {
    const user = await this.resolveReference(context, 'users', id);
    return { id: user.id, email: user.ref, label: user.label };
  }
}
