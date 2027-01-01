import * as assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { Features } from '../../config/features';
import { AiAggregateExecutor } from '../query/ai-aggregate.executor';
import { AiQueryExecutor } from '../query/ai-query.executor';
import { describeAiEntityFilters } from '../query/ai-filter-description.util';
import { BUDGET_DELTA_FAMILY, budgetReportMetricFamilies } from '../query/registries/budget-amount-fields';
import { AiToolRegistry } from '../ai-tool.registry';
import { AiDocumentMutationSupportService } from '../mutation/ai-document-mutation-support.service';
import { CreateDocumentAiMutationOperation } from '../mutation/operations/create-document.ai-mutation-operation';
import { CreateTaskAiMutationOperation } from '../mutation/operations/create-task.ai-mutation-operation';
import { ImportGlpiTicketAiMutationOperation, ImportTicketAiMutationOperation } from '../mutation/operations/import-glpi-ticket.ai-mutation-operation';
import { UpdateDocumentContentAiMutationOperation } from '../mutation/operations/update-document-content.ai-mutation-operation';
import { UpdateDocumentRelationsAiMutationOperation } from '../mutation/operations/update-document-relations.ai-mutation-operation';

function createContext() {
  return {
    tenantId: 'tenant-1',
    userId: 'user-1',
    isPlatformHost: false,
    surface: 'mcp' as const,
    authMethod: 'api_key' as const,
    // `query` answers the data access mode probe (`aiDataAccessNote`): an unscoped person.
    manager: { tag: 'manager', query: async () => [{ limited: false }] } as any,
  };
}

function createChatContext() {
  return {
    ...createContext(),
    surface: 'chat' as const,
    authMethod: 'jwt' as const,
    conversationId: 'conv-1',
  };
}

function createRegistry(overrides?: {
  entityTools?: any;
  knowledge?: any;
  policy?: any;
  queryExecutor?: any;
  aggregateExecutor?: any;
  settingsService?: any;
  braveSearch?: any;
  previews?: any;
  mutationOperations?: any;
  /** null: a registry built without the history service. */
  recordHistory?: any;
  /** Set when the import template tool should be registered as present. */
  importMapping?: any;
}) {
  const recordHistory = overrides && 'recordHistory' in overrides
    ? overrides.recordHistory ?? undefined
    : { getRecordHistory: async (_context: any, input: any) => ({ entity: { type: input.entity_type, id: input.entity_id }, items: [], returned: 0, next_cursor: null, truncated: false, complete: true, note: 'History tab' }) };
  return new AiToolRegistry(
    {
      searchAll: async () => ({ items: [], total: 0, complete: false, entity_types: ['applications'] }),
      getEntityContext: async () => ({
        entity: { id: 'app-1', metadata: {} },
        related: [],
        knowledge: null,
        total: 1,
        returned: 1,
        truncated: false,
        complete: true,
      }),
      getEntityComments: async () => ({
        entity: { type: 'tasks', id: 'task-1', ref: 'T-1', label: 'Test task' },
        items: [],
        total: 0,
        offset: 0,
        limit: 20,
        returned: 0,
        truncated: false,
        complete: true,
      }),
      ...(overrides?.entityTools || {}),
    } as any,
    {
      search: async () => ({ total: 0, items: [] }),
      get: async () => null,
      ...(overrides?.knowledge || {}),
    } as any,
    {
      assertSurfaceAccess: async () => undefined,
      listReadableFamilies: async () => ({ readable: ['applications', 'documents'], meeting: new Set<string>() }),
      canReadKnowledge: async () => true,
      assertKnowledgeReadAccess: async () => undefined,
      assertEntityTypeReadAccess: async () => undefined,
      // No right to administer users: the families of Admin › Roles and Admin › Data access stay unread.
      adminFamiliesGap: async () => 'right',
      ...(overrides?.policy || {}),
    } as any,
    {
      execute: async () => ({ items: [], total: 0, filters_applied: [], filters_ignored: [], complete: true }),
      executeDetail: async () => ({
        entity: { type: 'applications', id: 'app-1', ref: null, label: 'App', status: 'enabled', summary: null, updated_at: null },
        data: { id: 'app-1', name: 'App' },
        total: 1,
        returned: 1,
        truncated: false,
        complete: true,
      }),
      executeFilterValues: async () => ({ values: {}, fields_ignored: [], total: 0, returned: 0, truncated: false, complete: true }),
      ...(overrides?.queryExecutor || {}),
    } as any,
    {
      execute: async () => ({ group_by: 'status', groups: [], total: 0, returned: 0, truncated: false, filters_applied: [], filters_ignored: [], complete: true }),
      ...(overrides?.aggregateExecutor || {}),
    } as any,
    {
      find: async () => ({
        web_search_enabled: true,
        glpi_enabled: false,
        glpi_url: null,
        glpi_user_token_encrypted: null,
      }),
      ...(overrides?.settingsService || {}),
    } as any,
    {
      search: async () => ([{ title: 'Test', url: 'https://example.com', description: 'Test result' }]),
      ...(overrides?.braveSearch || {}),
    } as any,
    {
      createPreview: async () => ({
        preview_id: 'preview-1',
        tool_name: 'update_task_status',
        status: 'pending',
        target: { entity_type: 'tasks', entity_id: 'task-1', ref: 'T-1', title: 'Test task' },
        changes: { status: { from: 'open', to: 'done' } },
        requires_confirmation: true,
        actions: ['approve', 'reject'],
        summary: 'Update T-1 status from open to done.',
        error_message: null,
        conversation_id: 'conv-1',
        created_at: '2026-03-24T10:00:00.000Z',
        expires_at: '2026-03-24T10:10:00.000Z',
        approved_at: null,
        rejected_at: null,
        executed_at: null,
      }),
      createReversePreview: async () => ({
        preview_id: 'preview-2',
        tool_name: 'update_task_status',
        status: 'pending',
        target: { entity_type: 'tasks', entity_id: 'task-1', ref: 'T-1', title: 'Test task' },
        changes: { status: { from: 'done', to: 'open' } },
        requires_confirmation: true,
        actions: ['approve', 'reject'],
        summary: 'Update T-1 status from done to open.',
        error_message: null,
        conversation_id: 'conv-1',
        created_at: '2026-03-24T10:00:00.000Z',
        expires_at: '2026-03-24T10:10:00.000Z',
        approved_at: null,
        rejected_at: null,
        executed_at: null,
      }),
      createMutationPlan: async (_context: any, input: any) => ({
        plan: {
          plan_id: 'plan-1',
          summary: input.summary ?? null,
          status: 'active',
          steps: [],
        },
        previews: [],
        errors: [],
        deferred: [],
        total: Array.isArray(input.operations) ? input.operations.length : 0,
        created: 0,
        failed: 0,
        deferred_count: 0,
        complete: true,
      }),
      hasExecutedUndoablePreviewInConversation: async () => false,
      ...(overrides?.previews || {}),
    } as any,
    {
      listOperations: () => ([
        {
          toolName: 'import_ticket',
          description: 'Create a preview to import one ticket from a configured ticketing provider.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: {
            provider_key: 'Configured ticketing provider key.',
            ticket_id: 'Ticket identifier in the selected provider.',
          },
          businessResource: 'tasks',
          writePreview: {
            entity_type: 'tasks',
            fields: ['relation', 'title', 'description', 'source'],
            reversible: false,
            prompt_hint: 'For ticket escalation, use `import_ticket` with provider_key and ticket_id.',
          },
        },
        {
          toolName: 'import_glpi_ticket',
          description: 'Create a preview to import one GLPI ticket into one KANAP task.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: {
            ticket_id: 'GLPI ticket numeric identifier.',
          },
          businessResource: 'tasks',
          writePreview: {
            entity_type: 'tasks',
            fields: ['relation', 'title', 'description', 'assignee', 'priority_level', 'task_type', 'source'],
            reversible: false,
            prompt_hint: 'For GLPI escalation, use `import_glpi_ticket` with the numeric GLPI ticket id.',
          },
        },
        {
          toolName: 'create_document',
          description: 'Create a preview to create one draft knowledge document.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: {
            title: 'Document title.',
            summary: 'Optional summary.',
            content_markdown: 'Optional initial markdown content.',
            template_document: 'Optional template document.',
          },
          businessResource: 'knowledge',
          writePreview: {
            entity_type: 'documents',
            fields: ['title', 'summary', 'template_document', 'content_markdown'],
            reversible: false,
            prompt_hint: 'For draft document creation, use `create_document`.',
          },
        },
        {
          toolName: 'create_task',
          description: 'Create a preview to create one task.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: {
            title: 'Task title.',
            relation_type: 'Optional relation type.',
            relation_ref: 'Optional relation target reference.',
            assignee: 'Optional assignee email, full name, or unique user label.',
            priority_level: 'Optional task priority.',
            description: 'Optional task description.',
          },
          businessResource: 'tasks',
          writePreview: {
            entity_type: 'tasks',
            fields: ['relation', 'title', 'description', 'assignee', 'priority_level', 'start_date', 'due_date', 'task_type', 'phase'],
            reversible: false,
            prompt_hint: 'For task creation, use `create_task` with a title and optional relation, assignee, priority, dates, task type, and project phase.',
          },
        },
        {
          toolName: 'update_document_content',
          description: 'Create a preview to update one document markdown body.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: {
            document_id: 'The document UUID or DOC-123 reference.',
            content_markdown: 'The full updated markdown body.',
          },
          businessResource: 'knowledge',
          writePreview: {
            entity_type: 'documents',
            fields: ['content_markdown'],
            reversible: false,
            prompt_hint: 'For document body edits, use `update_document_content` with the full resulting markdown.',
          },
        },
        {
          toolName: 'update_document_metadata',
          description: 'Create a preview to update one document metadata record.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: {
            document_id: 'The document UUID or DOC-123 reference.',
            title: 'Optional new title.',
            summary: 'Optional new summary.',
            review_due_at: 'Optional review due date.',
            last_reviewed_at: 'Optional last reviewed date.',
          },
          businessResource: 'knowledge',
          writePreview: {
            entity_type: 'documents',
            fields: ['title', 'summary', 'review_due_at', 'last_reviewed_at'],
            reversible: false,
            prompt_hint: 'For document metadata changes, use `update_document_metadata` with a DOC-123 reference.',
          },
        },
        {
          toolName: 'update_document_relations',
          description: 'Create a preview to add links to one document.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: {
            document_id: 'The document UUID or DOC-123 reference.',
            projects: 'Project references or exact names to link.',
            requests: 'Request references or exact names to link.',
            tasks: 'Task references or exact titles to link.',
            applications: 'Application names or UUIDs to link.',
            assets: 'Asset names or UUIDs to link.',
          },
          businessResource: 'knowledge',
          writePreview: {
            entity_type: 'documents',
            fields: ['linked_projects', 'linked_requests', 'linked_tasks', 'linked_applications', 'linked_assets'],
            reversible: false,
            prompt_hint: 'For relation-only document changes, use `update_document_relations`.',
          },
        },
        {
          toolName: 'update_task_status',
          description: 'Create a preview to update one task status. Requires explicit user approval before execution.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: {
            ref: 'Task reference such as T-42.',
            status: 'One of open, in_progress, pending, in_testing, done, or cancelled.',
          },
          businessResource: 'tasks',
          writePreview: {
            entity_type: 'tasks',
            fields: ['status'],
            reversible: true,
            prompt_hint: 'For task status changes, use `update_task_status` with a canonical task reference such as `T-42`.',
          },
        },
        {
          toolName: 'update_task_assignee',
          description: 'Create a preview to change one task assignee. Requires explicit user approval before execution.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: {
            ref: 'Task reference such as T-42.',
            assignee_email: 'The assignee email address in the current tenant.',
          },
          businessResource: 'tasks',
          writePreview: {
            entity_type: 'tasks',
            fields: ['assignee'],
            reversible: true,
            prompt_hint: 'For assignee changes, use `update_task_assignee` with the assignee email.',
          },
        },
        {
          toolName: 'add_task_comment',
          description: 'Create a preview to add one comment to a task. Requires explicit user approval before execution.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: {
            ref: 'Task reference such as T-42.',
            content: 'Markdown comment content to add to the task.',
          },
          businessResource: 'tasks',
          writePreview: {
            entity_type: 'tasks',
            fields: ['comments'],
            reversible: false,
            prompt_hint: 'For task comments, use `add_task_comment` with a canonical task reference and the exact comment content.',
          },
        },
        {
          toolName: 'add_incident_note',
          description: 'Create a preview to add one note to the journal of an incident.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: {
            ref: 'Incident reference: INC-n, uuid or exact title.',
            content: 'The note text, several lines allowed.',
            occurred_at: 'Optional event time as an ISO 8601 date-time with a time zone.',
          },
          businessResource: 'incidents',
          writePreview: {
            entity_type: 'incidents',
            fields: ['note', 'occurred_at'],
            reversible: false,
            prompt_hint: 'For an incident journal, use `add_incident_note`.',
          },
        },
        {
          toolName: 'update_incident_links',
          description: 'Create a preview to link or unlink assets, applications and technologies on one incident.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: {
            ref: 'Incident reference: INC-n, uuid or exact title.',
            assets: 'Assets to link or unlink.',
            applications: 'Applications to link or unlink.',
            technologies: 'Technologies to link or unlink.',
          },
          businessResource: 'incidents',
          writePreview: {
            entity_type: 'incidents',
            fields: ['linked_assets', 'linked_applications', 'linked_technologies'],
            reversible: true,
            prompt_hint: 'For the links of an incident, use `update_incident_links`.',
          },
        },
        {
          toolName: 'update_technology_links',
          description: 'Create a preview to link a technology to applications and servers.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: {
            technology: 'Technology reference, UUID or exact name.',
            applications: 'Applications to add or remove, with their version.',
            servers: 'Servers to install on or remove from, with their version.',
          },
          businessResource: 'infrastructure',
          writePreview: {
            entity_type: 'technologies',
            fields: ['linked_applications', 'linked_servers'],
            reversible: true,
            prompt_hint: 'For the links of a technology, use `update_technology_links`.',
          },
        },
        {
          toolName: 'update_technology_people',
          description: 'Create a preview to change the people of a technology.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: { technology: 'Technology reference.', owners: 'Owners to add or remove.' },
          businessResource: 'infrastructure',
          writePreview: {
            entity_type: 'technologies',
            fields: ['technology_owners', 'technology_support_contacts'],
            reversible: true,
            prompt_hint: 'For the people of a technology, use `update_technology_people`.',
          },
        },
        {
          toolName: 'update_technology_web_links',
          description: 'Create a preview to change the web links of a technology.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: { technology: 'Technology reference.', add: 'Links to add.' },
          businessResource: 'infrastructure',
          writePreview: {
            entity_type: 'technologies',
            fields: ['technology_web_links'],
            reversible: true,
            prompt_hint: 'For the web links of a technology, use `update_technology_web_links`.',
          },
        },
        {
          toolName: 'set_technology_vulnerability_alerts',
          description: 'Create a preview to set the vulnerability alerts of a technology.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: { technology: 'Technology reference.', enabled: 'The technology setting.' },
          businessResource: 'infrastructure',
          writePreview: {
            entity_type: 'technologies',
            fields: ['technology_vulnerability_alerts'],
            reversible: true,
            prompt_hint: 'For the vulnerability alerts, use `set_technology_vulnerability_alerts`.',
          },
        },
        {
          toolName: 'change_incident_state',
          description: 'Create a preview to reopen or cancel one incident.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: {
            ref: 'Incident reference: INC-n, uuid or exact title.',
            action: '`reopen` or `cancel`.',
            reason: 'The mandatory reason.',
          },
          businessResource: 'incidents',
          writePreview: {
            entity_type: 'incidents',
            fields: ['status', 'reason'],
            reversible: false,
            prompt_hint: 'For an incident reopen or cancellation, use `change_incident_state`.',
          },
        },
        {
          toolName: 'set_incident_confidentiality',
          description: 'Create a preview to set or lift the confidentiality of one incident.',
          inputSchema: {
            safeParse: (value: any) => ({ success: true, data: value }),
          },
          inputSummary: {
            ref: 'Incident reference: INC-n, uuid or exact title.',
            confidential: '`true` to restrict, `false` to lift.',
          },
          businessResource: 'incidents',
          writePreview: {
            entity_type: 'incidents',
            fields: ['confidential'],
            reversible: false,
            prompt_hint: 'For the confidentiality of an incident, use `set_incident_confidentiality`.',
          },
        },
      ]),
      getOperationOrNull: (toolName: string) => {
        const operation = ({
          import_ticket: { toolName: 'import_ticket' },
          import_glpi_ticket: { toolName: 'import_glpi_ticket' },
          create_document: { toolName: 'create_document' },
          create_task: { toolName: 'create_task' },
          update_document_content: { toolName: 'update_document_content' },
          update_document_metadata: { toolName: 'update_document_metadata' },
          update_document_relations: { toolName: 'update_document_relations' },
          update_task_status: { toolName: 'update_task_status' },
          update_task_assignee: { toolName: 'update_task_assignee' },
          add_task_comment: { toolName: 'add_task_comment' },
          add_incident_note: { toolName: 'add_incident_note' },
          update_incident_links: { toolName: 'update_incident_links' },
          update_technology_links: { toolName: 'update_technology_links' },
          update_technology_people: { toolName: 'update_technology_people' },
          update_technology_web_links: { toolName: 'update_technology_web_links' },
          set_technology_vulnerability_alerts: { toolName: 'set_technology_vulnerability_alerts' },
          change_incident_state: { toolName: 'change_incident_state' },
          set_incident_confidentiality: { toolName: 'set_incident_confidentiality' },
        } as Record<string, any>)[toolName];
        return operation ?? null;
      },
      ...(overrides?.mutationOperations || {}),
    } as any,
    undefined,
    recordHistory,
    undefined,
    overrides?.importMapping,
  );
}

function createQueryExecutor(overrides?: {
  tasks?: any;
}) {
  return new AiQueryExecutor(
    {
      listAllTasks: async () => ({ items: [], total: 0, page: 1, limit: 200 }),
      ...(overrides?.tasks || {}),
    } as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any, // allocationCalculator
    { canReadEntityType: async () => true } as any, // policy
  );
}

function createAggregateExecutor(overrides?: {
  tasks?: any;
}) {
  return new AiAggregateExecutor(
    {
      listIds: async () => ({ ids: [], total: 0 }),
      ...(overrides?.tasks || {}),
    } as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    { canReadEntityType: async () => true } as any, // policy
  );
}

function nullableWithoutTypePaths(value: unknown, path = '$'): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((entry, index) => nullableWithoutTypePaths(entry, `${path}[${index}]`));
  }
  if (!value || typeof value !== 'object') {
    return [];
  }
  const record = value as Record<string, unknown>;
  const current = record.nullable === true && record.type === undefined ? [path] : [];
  const children = Object.entries(record).flatMap(([key, entry]) => nullableWithoutTypePaths(entry, `${path}.${key}`));
  return [...current, ...children];
}

async function testListAvailableTools() {
  const registry = createRegistry();

  const tools = await registry.listAvailableTools(createContext());
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ['search_all', 'describe_entity_filters', 'query_entities', 'aggregate_entities', 'get_filter_values', 'get_application_classification_catalog', 'get_entity_detail', 'get_entity_context', 'get_record_history', 'search_knowledge', 'get_document', 'find_setting'],
  );
  assert.match(
    tools.find((tool) => tool.name === 'describe_entity_filters')?.description || '',
    /expected value kinds/i,
  );
  assert.match(
    tools.find((tool) => tool.name === 'query_entities')?.description || '',
    /filters_ignored.*could not apply/i,
  );
  assert.match(
    tools.find((tool) => tool.name === 'aggregate_entities')?.description || '',
    /filters_ignored.*could not apply/i,
  );
  assert.match(
    tools.find((tool) => tool.name === 'get_filter_values')?.description || '',
    /fields_ignored.*cannot filter on/i,
  );
  assert.match(
    tools.find((tool) => tool.name === 'query_entities')?.input_summary.q || '',
    /matched literally.*searched as words/i,
  );
  assert.match(
    tools.find((tool) => tool.name === 'aggregate_entities')?.input_summary.q || '',
    /matched literally.*searched as words/i,
  );
}

// Lot K1 of 26.11.9: on dev, "do it in bulk" on the category of applications gave a plan of four cards of one
// application each, presented as the change in bulk asked for. The plan tool says it is not one.
async function testMutationPlanIsNotAChangeInBulk() {
  // The definition itself: the plan is offered only with a write tool, which this registry has not.
  const plan = (createRegistry() as any).getRegisteredDefinitions().find((tool: any) => tool.name === 'prepare_mutation_plan');
  assert.ok(plan, 'prepare_mutation_plan is registered');
  for (const [where, text] of [['description', plan.description], ['hint', plan.writePreview?.prompt_hint || '']] as const) {
    assert.ok(
      text.includes('A plan of cards that each change one record is not a change in bulk: never present it as one.'),
      `prepare_mutation_plan ${where}: a plan is not a change in bulk`,
    );
    assert.ok(
      text.includes('When the person asks to change budget lines or applications in bulk on a field that bulk_update_budget_lines or bulk_update_applications does not take, '
        + 'first say in the answer that this field is not changed in bulk and which fields are, then prepare the cards.'),
      `prepare_mutation_plan ${where}: another field is said not changed in bulk`,
    );
  }
}

// Plaid L6, lot A: what the model reads about the vulnerabilities, one sentence per tool.
async function testVulnerabilityReadsAreDescribed() {
  const tools = await createRegistry().listAvailableTools(createContext());
  const text = (name: string) => tools.find((tool) => tool.name === name)?.description || '';
  assert.match(text('query_entities'), /On vulnerabilities, `total` counts rows \(technology, version, CVE\) and `distinct_total` the distinct CVE/);
  assert.match(text('query_entities'), /`feeds` gives each feed's last success and its `warning` when its data is too old, its last read failed or no read succeeded yet/);
  assert.match(text('query_entities'), /`estate` true keeps the technologies in use in the estate, so the home tile's figures \(critical CVE published in the last 7 and 30 days, exploited CVE, in the estate\) read with `estate` true and `severity`, `published_at` or `exploited`/);
  assert.match(text('aggregate_entities'), /On vulnerabilities, a group's `count` counts rows and its `distinct_count` the distinct CVE, and `distinct_total` is the distinct CVE of the whole set, not a sum of groups/);
  assert.match(text('aggregate_entities'), /add up on the fields of the CVE itself \(severity, score_source, exploited\)/);
  assert.match(text('search_all'), /Vulnerabilities are not searched here: query_entities on `vulnerabilities` finds a CVE by `cve_id` or `q`/);
  // Each sentence once: the three tools do not repeat one another.
  assert.doesNotMatch(text('aggregate_entities'), /feeds|estate` true/);
  assert.doesNotMatch(text('search_all'), /distinct_total|estate/);
}

/** Plaid L7, lot D: the families of Admin › Roles and Admin › Data access, each fact said once. */
async function testAccessFamiliesAreDescribed() {
  const tools = await createRegistry().listAvailableTools(createContext());
  const text = (name: string) => tools.find((tool) => tool.name === name)?.description || '';
  const query = text('query_entities');
  assert.match(query, /For an administrator of users with access to all data, the families `roles` \(each role with its count of people\), `role_permissions` \(one row per role and right it gives\) and `data_access` \(the people whose access is limited, one row per node; Administrators see all data and are not listed\)/);
  assert.match(query, /on users `primary_role` is the primary role only, `roles` every role of the person/);
  assert.match(query, /a limited person without a node sees no budget or contract data, a limited access covers the budget and the contracts only, and who sees one company is in the company's get_entity_detail/);
  assert.doesNotMatch(query, /not readable here/, 'the text of before lot A is gone');
  assert.match(text('search_all'), /`roles`, `role_permissions`, `data_access`\) are not searched here either: query_entities reads them/);
  assert.match(text('describe_entity_filters'), /`roles`, `role_permissions` and `data_access` are described for an administrator of users with access to all data only/);
  // Each fact once: the other two tools do not repeat the facts of query_entities.
  for (const name of ['search_all', 'describe_entity_filters', 'aggregate_entities']) {
    assert.doesNotMatch(text(name), /primary role only|without a node|not listed/, name);
  }
}

// Anthropic's connector review refuses tool text that reads like instructions to the model.
async function testReadToolTextStatesFacts() {
  const registry = createRegistry();
  const readTools = registry.listRegisteredTools().filter((tool) => tool.readOnly);
  for (const schema of registry.toToolJsonSchemas(readTools)) {
    const texts = [schema.description, ...Object.values((schema.parameters as any).properties ?? {}).map((p: any) => p.description ?? '')];
    for (const text of texts) {
      assert.doesNotMatch(text, /\b(must|always|never|instead of)\b|\bDTO\b/i, `${schema.name}: ${text}`);
    }
  }
}

async function testTaskReadersSeeEntityCommentsTool() {
  const registry = createRegistry({
    policy: {
      listReadableFamilies: async () => ({ readable: ['tasks'], meeting: new Set<string>() }),
    },
  });

  const tools = await registry.listAvailableTools(createContext());
  assert.ok(tools.some((tool) => tool.name === 'get_entity_comments'));
}

/**
 * The history tool is offered to a person who reads one family with a History tab (Plaid L7, lot C),
 * whatever the family of the record they then name: "Historique de APP-36" keeps the tool, which
 * answers that applications have no history. The record's own right is checked on the call.
 */
async function testRecordHistoryOfferFollowsTheFamilyRights() {
  // `historyFamilies`: the families whose history the person meets the page's own requirement for
  // (a person's and a role's: users at admin level and access to all data), as the policy answers.
  const asked: any[] = [];
  const offered = async (readable: string[], recordHistory?: any, historyFamilies: string[] = []) => {
    const registry = createRegistry({
      policy: {
        listReadableFamilies: async (_context: any, _requested: string[], _manager: any, stricter: any[]) => {
          asked.push(stricter);
          return { readable, meeting: new Set(historyFamilies) };
        },
      },
      ...(recordHistory === undefined ? {} : { recordHistory }),
    });
    return (await registry.listAvailableTools(createContext())).some((tool) => tool.name === 'get_record_history');
  };
  assert.equal(await offered(['technologies']), true, 'a reader of technologies');
  assert.equal(await offered(['budget_lines']), true, 'a reader of the budget');
  assert.equal(await offered(['projects']), true, 'a reader of projects');
  assert.equal(await offered(['vulnerabilities']), false, 'no family with a history');
  assert.deepEqual(asked[0], [
    { entityType: 'roles', level: 'admin', unscopedOnly: true },
    { entityType: 'users', level: 'admin', unscopedOnly: true },
  ], 'only the families whose history asks more than their read carry a requirement, read with the families');
  // A person's and a role's history need users at admin level and access to all data: a users
  // reader, or an administrator of the users in limited access, reads the people's names but is
  // not offered their history; an administrator of the users with all data is.
  assert.equal(await offered(['users', 'vulnerabilities']), false, 'a users reader');
  assert.equal(await offered(['users', 'roles'], undefined, ['users', 'roles']), true, 'an administrator of the users with all data');
  // Master data (Plaid L9): a calendar's History tab is its table working_day_profiles, a dimension's analytics_axes.
  assert.equal(await offered(['working_day_calendars']), true, 'a reader of working-day calendars');
  assert.equal(await offered(['analytics_axes']), true, 'a reader of analytics dimensions');
  assert.equal(await offered(['technologies'], null), false, 'a registry without the history service');

  const calls: any[] = [];
  const registry = createRegistry({
    recordHistory: { getRecordHistory: async (_context: any, input: any) => { calls.push(input); return { items: [] }; } },
  });
  await registry.execute(createContext(), 'get_record_history', { entity_type: 'technologies', entity_id: 'TEC-3' });
  assert.deepEqual(calls, [{ entity_type: 'technologies', entity_id: 'TEC-3', limit: 50 }], 'the default page of the History tab');
  await assert.rejects(
    registry.execute(createContext(), 'get_record_history', { entity_type: 'technologies', entity_id: 'TEC-3', limit: 101 }),
    /invalid|limit/i,
  );
  const schema = registry.toToolJsonSchemas([{ name: 'get_record_history' }])[0];
  assert.ok((schema.parameters as any).properties.entity_type.enum.includes('applications'), 'an application is accepted, to be refused in words');
  for (const family of ['working_day_calendars', 'analytics_axes']) {
    assert.ok((schema.parameters as any).properties.entity_type.enum.includes(family), `${family}: its History tab is read`);
  }
  assert.match(schema.description, /budget lines, business processes/);
  assert.equal(registry.listRegisteredTools().find((tool) => tool.name === 'get_record_history')?.category, 'inspection');
}

async function testListRegisteredToolsExposesRuntimeRegistry() {
  const registry = createRegistry();

  assert.deepEqual(
    registry.listRegisteredTools().map((tool) => tool.name),
    [
      'search_all',
      'describe_entity_filters',
      'query_entities',
      'aggregate_entities',
      'get_filter_values',
      'get_application_classification_catalog',
      'get_entity_detail',
      'get_entity_context',
      'get_entity_comments',
      'get_record_history',
      'get_roadmap',
      'search_knowledge',
      'get_document',
      'list_help_topics',
      'read_help_section',
      'find_setting',
      'search_cve_names',
      'get_software_inventory',
      'get_vulnerability_updates',
      'describe_import_template',
      'prepare_mutation_plan',
      'update_task_assignees',
      'undo_preview',
      'web_search',
      'import_ticket',
      'import_glpi_ticket',
      'create_document',
      'create_task',
      'update_document_content',
      'update_document_metadata',
      'update_document_relations',
      'update_task_status',
      'update_task_assignee',
      'add_task_comment',
      'add_incident_note',
      'update_incident_links',
      'update_technology_links',
      'update_technology_people',
      'update_technology_web_links',
      'set_technology_vulnerability_alerts',
      'change_incident_state',
      'set_incident_confidentiality',
    ],
  );
}

async function testListAvailableToolsIncludesCategories() {
  const registry = createRegistry();
  const tools = await registry.listAvailableTools(createContext());

  assert.equal(tools.find((tool) => tool.name === 'search_all')?.category, 'discovery');
  assert.equal(tools.find((tool) => tool.name === 'describe_entity_filters')?.category, 'authoritative');
  assert.equal(tools.find((tool) => tool.name === 'query_entities')?.category, 'authoritative');
  assert.equal(tools.find((tool) => tool.name === 'get_entity_detail')?.category, 'inspection');
  assert.equal(tools.find((tool) => tool.name === 'get_entity_context')?.category, 'inspection');
}

async function testRegisteredToolCategoriesMatchExpectedAssignments() {
  const registry = createRegistry();
  const categories = new Map(
    registry.listRegisteredTools().map((tool) => [tool.name, tool.category]),
  );

  for (const category of categories.values()) {
    assert.ok(['discovery', 'authoritative', 'inspection', 'mutation'].includes(category));
  }

  assert.equal(categories.get('search_all'), 'discovery');
  assert.equal(categories.get('describe_entity_filters'), 'authoritative');
  assert.equal(categories.get('query_entities'), 'authoritative');
  assert.equal(categories.get('aggregate_entities'), 'authoritative');
  assert.equal(categories.get('get_filter_values'), 'authoritative');
  assert.equal(categories.get('get_entity_detail'), 'inspection');
  assert.equal(categories.get('get_entity_context'), 'inspection');
  assert.equal(categories.get('get_entity_comments'), 'inspection');
  assert.equal(categories.get('search_knowledge'), 'discovery');
  assert.equal(categories.get('get_document'), 'inspection');
  assert.equal(categories.get('web_search'), 'discovery');
  assert.equal(categories.get('prepare_mutation_plan'), 'mutation');
  assert.equal(categories.get('update_task_assignees'), 'mutation');
  assert.equal(categories.get('undo_preview'), 'mutation');
  assert.equal(categories.get('import_ticket'), 'mutation');
  assert.equal(categories.get('import_glpi_ticket'), 'mutation');
  assert.equal(categories.get('create_task'), 'mutation');
  assert.equal(categories.get('update_task_status'), 'mutation');
}

async function testDescribeEntityFiltersExposesAssigneeFormat() {
  const registry = createRegistry({
    policy: {
      listReadableFamilies: async () => ({ readable: ['tasks'], meeting: new Set<string>() }),
      // The linked fields of tasks follow the caller's reads: this caller reads everything.
      canReadEntityType: async () => true,
    },
  });

  const result = await registry.execute(createContext(), 'describe_entity_filters', {
    entity_type: 'tasks',
  }) as any;
  const assignee = result.fields.find((field: any) => field.field === 'assignee');
  const application = result.fields.find((field: any) => field.field === 'application');
  const asset = result.fields.find((field: any) => field.field === 'asset');

  assert.equal(result.entity_type, 'tasks');
  assert.equal(result.complete, true);
  assert.equal(assignee.lookup_entity, 'users');
  assert.match(assignee.accepted_value_kind, /email and UUID are accepted/i);
  assert.ok(assignee.aliases.includes('assignee_id'));
  assert.equal(application.lookup_entity, 'applications');
  assert.equal(application.groupable, true);
  assert.ok(application.aliases.includes('app'));
  assert.equal(asset.lookup_entity, 'assets');
  assert.equal(asset.groupable, true);
  assert.ok(asset.aliases.includes('server'));
}

async function testChatSurfaceIncludesWritePreviewToolsWhenWriteAllowed() {
  const registry = createRegistry({
    policy: {
      assertWriteAccess: async () => undefined,
      listReadableFamilies: async () => ({ readable: ['applications', 'documents'], meeting: new Set<string>() }),
    },
    previews: {
      hasExecutedUndoablePreviewInConversation: async () => true,
    },
  });

  const tools = await registry.listAvailableTools(createChatContext());
  assert.ok(tools.some((tool) => tool.name === 'create_document'));
  assert.ok(tools.some((tool) => tool.name === 'create_task'));
  assert.ok(!tools.some((tool) => tool.name === 'import_ticket'));
  assert.ok(!tools.some((tool) => tool.name === 'import_glpi_ticket'));
  assert.ok(tools.some((tool) => tool.name === 'update_document_content'));
  assert.ok(tools.some((tool) => tool.name === 'update_document_metadata'));
  assert.ok(tools.some((tool) => tool.name === 'update_document_relations'));
  assert.ok(tools.some((tool) => tool.name === 'update_task_status'));
  assert.ok(tools.some((tool) => tool.name === 'update_task_assignee'));
  assert.ok(tools.some((tool) => tool.name === 'prepare_mutation_plan'));
  assert.ok(tools.some((tool) => tool.name === 'update_task_assignees'));
  assert.ok(tools.some((tool) => tool.name === 'add_task_comment'));
  assert.ok(tools.some((tool) => tool.name === 'add_incident_note'));
  assert.ok(tools.some((tool) => tool.name === 'update_incident_links'));
  assert.ok(tools.some((tool) => tool.name === 'update_technology_links'));
  assert.ok(tools.some((tool) => tool.name === 'update_technology_people'));
  assert.ok(tools.some((tool) => tool.name === 'update_technology_web_links'));
  assert.ok(tools.some((tool) => tool.name === 'set_technology_vulnerability_alerts'));
  assert.ok(tools.some((tool) => tool.name === 'change_incident_state'));
  assert.ok(tools.some((tool) => tool.name === 'set_incident_confidentiality'));
  assert.ok(tools.some((tool) => tool.name === 'undo_preview'));
}

/** The administrator incident tools are never offered to a person without the admin right. */
async function testAdministratorOnlyIncidentToolsNeedTheAdminLevel() {
  const registry = createRegistry({
    policy: {
      // A member or a contributor everywhere, never an administrator.
      assertWriteAccess: async (_context: any, _resource: string, _manager: any, options: { level: string }) => {
        if (options.level === 'admin') throw new Error('missing admin');
      },
      listReadableFamilies: async () => ({ readable: ['incidents'], meeting: new Set<string>() }),
    },
  });
  const tools = await registry.listAvailableTools(createChatContext());
  assert.ok(!tools.some((tool) => tool.name === 'change_incident_state'), 'no reopen or cancel');
  assert.ok(!tools.some((tool) => tool.name === 'set_incident_confidentiality'), 'no confidentiality change');
}

async function testWritePreviewToolsStayHiddenWithoutWriteAccess() {
  const registry = createRegistry();

  const tools = await registry.listAvailableTools(createChatContext());
  assert.ok(!tools.some((tool) => tool.name === 'create_document'));
  assert.ok(!tools.some((tool) => tool.name === 'create_task'));
  assert.ok(!tools.some((tool) => tool.name === 'import_ticket'));
  assert.ok(!tools.some((tool) => tool.name === 'import_glpi_ticket'));
  assert.ok(!tools.some((tool) => tool.name === 'update_document_content'));
  assert.ok(!tools.some((tool) => tool.name === 'update_document_metadata'));
  assert.ok(!tools.some((tool) => tool.name === 'update_document_relations'));
  assert.ok(!tools.some((tool) => tool.name === 'update_task_status'));
  assert.ok(!tools.some((tool) => tool.name === 'update_task_assignee'));
  assert.ok(!tools.some((tool) => tool.name === 'prepare_mutation_plan'));
  assert.ok(!tools.some((tool) => tool.name === 'update_task_assignees'));
  assert.ok(!tools.some((tool) => tool.name === 'add_task_comment'));
  assert.ok(!tools.some((tool) => tool.name === 'add_incident_note'));
  assert.ok(!tools.some((tool) => tool.name === 'update_incident_links'));
  assert.ok(!tools.some((tool) => tool.name === 'update_technology_links'));
  assert.ok(!tools.some((tool) => tool.name === 'update_technology_people'));
  assert.ok(!tools.some((tool) => tool.name === 'update_technology_web_links'));
  assert.ok(!tools.some((tool) => tool.name === 'set_technology_vulnerability_alerts'));
  assert.ok(!tools.some((tool) => tool.name === 'change_incident_state'));
  assert.ok(!tools.some((tool) => tool.name === 'set_incident_confidentiality'));
  assert.ok(!tools.some((tool) => tool.name === 'undo_preview'));
}

async function testDeleteRecordIsOfferedOnChatOnly() {
  const registry = createRegistry({
    policy: { assertWriteAccess: async () => undefined },
    mutationOperations: {
      listOperations: () => ([{
        toolName: 'delete_record',
        description: 'Create a preview to delete one record.',
        inputSchema: { safeParse: (value: any) => ({ success: true, data: value }) },
        inputSummary: { entity_type: 'One of tasks, contacts or locations.', ref: 'The record reference.' },
        businessResource: 'tasks',
        businessResources: ['tasks', 'contacts', 'locations'],
        writePreview: {
          entity_type: 'records',
          fields: ['entity_type', 'ref'],
          reversible: false,
          prompt_hint: 'One record per preview, never in bulk.',
        },
      }]),
      getOperationOrNull: (toolName: string) => toolName === 'delete_record' ? { toolName: 'delete_record' } : null,
      isSupportedToolName: (toolName: string) => toolName === 'delete_record',
    },
  });

  const chat = await registry.listAvailableTools(createChatContext());
  assert.ok(chat.some((tool) => tool.name === 'delete_record'));
  // A write never reaches MCP, which stays read-only (AGENTS.md).
  const mcp = await registry.listAvailableTools(createContext());
  assert.ok(!mcp.some((tool) => tool.name === 'delete_record'));
}

async function testUpdateTaskAssigneesCreatesOnePreviewPerTaskAndReturnsPartialErrors() {
  const calls: Array<{ toolName: string; input: any }> = [];
  const registry = createRegistry({
    policy: {
      assertWriteAccess: async () => undefined,
      listReadableFamilies: async () => ({ readable: ['tasks'], meeting: new Set<string>() }),
    },
    previews: {
      createPreview: async (_context: any, toolName: string, input: any) => {
        calls.push({ toolName, input });
        if (input.ref === 'T-2') {
          throw new Error('Task no longer exists.');
        }
        return {
          preview_id: `preview-${input.ref}`,
          tool_name: 'update_task_assignee',
          status: 'pending',
          target: { entity_type: 'tasks', entity_id: `task-${input.ref}`, ref: input.ref, title: input.ref },
          changes: { assignee: { from: 'Paul', to: 'Marie' } },
          requires_confirmation: true,
          actions: ['approve', 'reject'],
          summary: `${input.ref} assignee update preview.`,
          error_message: null,
          conversation_id: 'conv-1',
          created_at: '2026-03-24T10:00:00.000Z',
          expires_at: '2026-03-24T10:10:00.000Z',
          approved_at: null,
          rejected_at: null,
          executed_at: null,
        };
      },
    },
  });

  const result = await registry.execute(createChatContext(), 'update_task_assignees', {
    refs: ['T-1', 'T-2', 'T-3'],
    assignee_email: 'marie@example.com',
  }) as any;

  assert.deepEqual(calls.map((call) => call.toolName), [
    'update_task_assignee',
    'update_task_assignee',
    'update_task_assignee',
  ]);
  assert.deepEqual(calls.map((call) => call.input), [
    { ref: 'T-1', assignee_email: 'marie@example.com' },
    { ref: 'T-2', assignee_email: 'marie@example.com' },
    { ref: 'T-3', assignee_email: 'marie@example.com' },
  ]);
  assert.equal(result.total, 3);
  assert.equal(result.created, 2);
  assert.equal(result.failed, 1);
  assert.equal(result.complete, false);
  assert.deepEqual(result.previews.map((preview: any) => preview.target.ref), ['T-1', 'T-3']);
  assert.deepEqual(result.errors, [{ ref: 'T-2', message: 'Task no longer exists.' }]);
}

async function testPrepareMutationPlanDelegatesToPreviewService() {
  let receivedInput: any = null;
  const registry = createRegistry({
    policy: {
      assertWriteAccess: async () => undefined,
      listReadableFamilies: async () => ({ readable: ['projects', 'tasks'], meeting: new Set<string>() }),
    },
    previews: {
      createMutationPlan: async (_context: any, input: any) => {
        receivedInput = input;
        return {
          plan: {
            plan_id: 'plan-1',
            summary: input.summary,
            status: 'active',
            steps: [],
          },
          previews: [],
          errors: [],
          deferred: [],
          total: input.operations.length,
          created: 0,
          failed: 0,
          deferred_count: input.operations.length,
          complete: false,
        };
      },
    },
  });

  const result = await registry.execute(createChatContext(), 'prepare_mutation_plan', {
    summary: 'Create a project and tasks.',
    operations: [
      {
        operation_id: 'create_project',
        tool_name: 'create_business_record',
        input: { entity_type: 'projects', fields: { name: 'Project A' } },
      },
      {
        operation_id: 'task_1',
        tool_name: 'create_task',
        input: { title: 'Task 1', relation_type: 'project', relation_ref: '{{create_project.ref}}' },
        depends_on: ['create_project'],
      },
    ],
  }) as any;

  assert.equal(result.total, 2);
  assert.deepEqual(receivedInput.operations.map((operation: any) => operation.operation_id), [
    'create_project',
    'task_1',
  ]);
}

/** A person who prepares changes is offered the import even without an import right (lot I6d). The call still refuses the family. */
async function testImportToolsAreOfferedToAWriterWithoutTheImportRight() {
  const operation = {
    toolName: 'prepare_import_mapping',
    description: 'Map an attached spreadsheet onto an import.',
    inputSchema: { safeParse: (value: any) => ({ success: true, data: value }) },
    inputSummary: { attachment_id: 'The file.', entity_type: 'The import.' },
    businessResource: 'applications',
    businessResources: ['budget', 'applications', 'incidents', 'infrastructure'],
    writePreview: {
      entity_type: 'applications',
      fields: ['columns'],
      reversible: false,
      prompt_hint: 'Map the file with prepare_import_mapping.',
    },
  };
  const registry = (allow: (resource: string, level: string) => boolean) => createRegistry({
    policy: {
      assertWriteAccess: async (_context: any, resource: string, _manager: any, options: { level: string }) => {
        if (!allow(resource, options.level)) throw new Error(`missing ${resource}:${options.level}`);
      },
    },
    mutationOperations: {
      listOperations: () => [operation],
      getOperationOrNull: (toolName: string) => (toolName === operation.toolName ? operation : null),
      isSupportedToolName: (toolName: string) => toolName === operation.toolName,
    },
    importMapping: { describeTemplate: async () => ({}) },
  });
  const names = async (built: ReturnType<typeof createRegistry>, context: Parameters<AiToolRegistry['listAvailableTools']>[0]) =>
    (await built.listAvailableTools(context)).map((tool) => tool.name);
  const writer = await names(
    registry((resource, level) => resource === 'ai_chat' && level === 'member'),
    createChatContext(),
  );
  assert.ok(writer.includes('prepare_import_mapping'), 'a writer without an import right is offered the import');
  assert.ok(writer.includes('describe_import_template'), 'and the template description');
  const reader = await names(registry(() => false), createChatContext());
  assert.ok(!reader.includes('prepare_import_mapping'), 'a reader is not offered the import');
  assert.ok(!reader.includes('describe_import_template'));
  const mcp = await names(
    registry((resource, level) => resource === 'ai_chat' && level === 'member'),
    createContext(),
  );
  assert.ok(!mcp.includes('prepare_import_mapping'), 'MCP has no import');
  assert.ok(!mcp.includes('describe_import_template'));
}

/** The vulnerability state tool needs infrastructure member and the vulnerability feed, as the screen's route. */
async function testVulnerabilityStateToolFollowsTheRightAndTheFeed() {
  const operation = {
    toolName: 'change_vulnerability_state',
    description: 'Create a preview to change the state of vulnerability rows.',
    inputSchema: { safeParse: (value: any) => ({ success: true, data: value }) },
    inputSummary: { state: 'The new state.', rows: 'The rows.' },
    businessResource: 'infrastructure',
    writePreview: { entity_type: 'vulnerabilities', fields: ['vulnerability_state'], reversible: true, prompt_hint: 'For the state of vulnerability rows.' },
  };
  const mutationOperations = {
    listOperations: () => [operation],
    getOperationOrNull: (toolName: string) => (toolName === operation.toolName ? operation : null),
    isSupportedToolName: (toolName: string) => toolName === operation.toolName,
  };
  const registry = (level: 'member' | 'reader') => createRegistry({
    policy: {
      assertWriteAccess: async (_context: any, resource: string, _manager: any, options: { level: string }) => {
        if (resource !== 'infrastructure' || (level === 'reader' && options.level !== 'reader')) throw new Error('missing right');
      },
    },
    mutationOperations,
  });
  const offered = async (level: 'member' | 'reader') => (await registry(level).listAvailableTools(createChatContext()))
    .some((tool) => tool.name === 'change_vulnerability_state');
  const feed = Features.VULNERABILITY_FEED_ENABLED;
  try {
    Features.VULNERABILITY_FEED_ENABLED = true;
    assert.equal(await offered('member'), true, 'an infrastructure member is offered the tool');
    assert.equal(await offered('reader'), false, 'an infrastructure reader is not');
    Features.VULNERABILITY_FEED_ENABLED = false;
    assert.equal(await offered('member'), false, 'nobody is offered it while the feed is off');
  } finally {
    Features.VULNERABILITY_FEED_ENABLED = feed;
  }
}

/**
 * The interface write tools need Applications member. The MCP server remains read-only.
 */
async function testInterfaceToolRights() {
  for (const toolName of ['change_interface_instances', 'change_interface_jobs', 'change_interface_route']) await interfaceToolRights(toolName);
}

async function interfaceToolRights(toolName: string) {
  const operation = {
    toolName,
    description: 'Create a preview to add an instance to an interface.',
    inputSchema: { safeParse: (value: any) => ({ success: true, data: value }) },
    inputSummary: { action: 'create_instance.' },
    businessResource: 'applications',
    writePreview: { entity_type: 'interfaces', fields: ['interface_instance'], reversible: false, prompt_hint: 'For an interface instance.' },
  };
  const mutationOperations = {
    listOperations: () => [operation],
    getOperationOrNull: (toolName: string) => (toolName === operation.toolName ? operation : null),
    isSupportedToolName: (toolName: string) => toolName === operation.toolName,
  };
  const registry = (level: 'member' | 'reader') => createRegistry({
    policy: {
      assertWriteAccess: async (_context: any, resource: string, _manager: any, options: { level: string }) => {
        if (resource !== 'applications' || (level === 'reader' && options.level !== 'reader')) throw new Error('missing right');
      },
    },
    mutationOperations,
  });
  const offered = async (level: 'member' | 'reader', context: any = createChatContext()) => (await registry(level).listAvailableTools(context))
    .some((tool) => tool.name === toolName);
  assert.equal(await offered('member'), true, 'an applications member is offered the tool');
  assert.equal(await offered('reader'), false, 'an applications reader is not');
  assert.equal(await offered('member', createContext()), false, 'the MCP server writes nothing');
}

async function testUndoPreviewStaysHiddenWhenOnlyNonReversibleWritesExist() {
  const registry = createRegistry({
    policy: {
      assertWriteAccess: async () => undefined,
      listReadableFamilies: async () => ({ readable: ['applications', 'documents'], meeting: new Set<string>() }),
    },
    previews: {
      hasExecutedUndoablePreviewInConversation: async () => false,
    },
  });

  const tools = await registry.listAvailableTools(createChatContext());
  assert.ok(tools.some((tool) => tool.name === 'add_task_comment'));
  assert.ok(!tools.some((tool) => tool.name === 'undo_preview'));
}

async function testGenericImportToolAppearsWhenLegacyGlpiSettingsAreConfigured() {
  const registry = createRegistry({
    policy: {
      assertWriteAccess: async () => undefined,
      listReadableFamilies: async () => ({ readable: ['tasks'], meeting: new Set<string>() }),
    },
    settingsService: {
      find: async () => ({
        web_search_enabled: true,
        glpi_enabled: true,
        glpi_url: 'https://glpi.internal/',
        glpi_user_token_encrypted: 'enc:secret',
      }),
    },
  });

  const tools = await registry.listAvailableTools(createChatContext());
  assert.ok(tools.some((tool) => tool.name === 'import_ticket'));
  assert.ok(!tools.some((tool) => tool.name === 'import_glpi_ticket'));
}

async function testImportTicketToolAppearsWhenTicketingAdapterConfigExists() {
  const registry = createRegistry({
    policy: {
      assertWriteAccess: async () => undefined,
      listReadableFamilies: async () => ({ readable: ['tasks'], meeting: new Set<string>() }),
    },
    settingsService: {
      find: async () => ({
        web_search_enabled: true,
        glpi_enabled: false,
        glpi_url: null,
        glpi_user_token_encrypted: null,
      }),
    },
  });
  const context = {
    ...createChatContext(),
    manager: {
      getRepository: () => ({
        find: async (opts: any) =>
          opts?.where?.provider_kind === 'ticketing' && opts?.where?.enabled === true
            ? [{
              tenant_id: 'tenant-1',
              provider_kind: 'ticketing',
              provider_key: 'ticketing-prod',
              implementation: 'freshdesk',
              enabled: true,
              credential_ref_json: { kind: 'secret_ref', ref: 'tenant/tenant-1/ticketing/freshdesk' },
            }]
            : [],
      }),
    } as any,
  };

  const tools = await registry.listAvailableTools(context);
  assert.ok(tools.some((tool) => tool.name === 'import_ticket'));
  assert.ok(!tools.some((tool) => tool.name === 'import_glpi_ticket'));
}

async function testImportTicketToolStaysHiddenForCredentiallessTicketingAdapterConfig() {
  const registry = createRegistry({
    policy: {
      assertWriteAccess: async () => undefined,
      listReadableFamilies: async () => ({ readable: ['tasks'], meeting: new Set<string>() }),
    },
    settingsService: {
      find: async () => ({
        web_search_enabled: true,
        glpi_enabled: false,
        glpi_url: null,
        glpi_user_token_encrypted: null,
      }),
    },
  });
  const context = {
    ...createChatContext(),
    manager: {
      getRepository: () => ({
        find: async () => [{
          tenant_id: 'tenant-1',
          provider_kind: 'ticketing',
          provider_key: 'ticketing-prod',
          implementation: 'freshdesk',
          enabled: true,
          credential_ref_json: null,
        }],
      }),
    } as any,
  };

  const tools = await registry.listAvailableTools(context);
  assert.ok(!tools.some((tool) => tool.name === 'import_ticket'));
  assert.ok(!tools.some((tool) => tool.name === 'import_glpi_ticket'));
}

async function testCreateDocumentToolSchemaExposesBodyFields() {
  const knowledge = {
    listLibraries: async () => [{ id: 'library-1', name: 'Operations', is_system: false }],
    listTypes: async () => [{ id: 'type-1', name: 'Document', is_default: true }],
  };
  const operation = new CreateDocumentAiMutationOperation(
    new AiDocumentMutationSupportService(knowledge as any),
    knowledge as any,
  );
  const registry = createRegistry({
    policy: {
      assertWriteAccess: async () => undefined,
      listReadableFamilies: async () => ({ readable: ['applications', 'documents'], meeting: new Set<string>() }),
    },
    mutationOperations: {
      listOperations: () => [operation],
      getOperationOrNull: (toolName: string) => (toolName === 'create_document' ? operation : null),
    },
  });

  const tools = await registry.getToolJsonSchemas(createChatContext());
  const schema = tools.find((tool) => tool.name === 'create_document');

  assert.ok(schema);
  assert.match(String((schema!.parameters as any).properties?.content_markdown?.description || ''), /full draft content/i);
  assert.match(String((schema!.parameters as any).properties?.content?.description || ''), /alias/i);
  assert.match(String((schema!.parameters as any).properties?.template_document?.description || ''), /template document/i);
  assert.match(String((schema!.parameters as any).properties?.projects?.description || ''), /Project reference/i);
}

async function testCreateTaskToolSchemaExposesRelationAndAssignmentFields() {
  const operation = new CreateTaskAiMutationOperation(
    {} as any,
    {} as any,
    {} as any,
  );
  const registry = createRegistry({
    policy: {
      assertWriteAccess: async () => undefined,
      listReadableFamilies: async () => ({ readable: ['tasks'], meeting: new Set<string>() }),
    },
    mutationOperations: {
      listOperations: () => [operation],
      getOperationOrNull: (toolName: string) => (toolName === 'create_task' ? operation : null),
    },
  });

  const tools = await registry.getToolJsonSchemas(createChatContext());
  const schema = tools.find((tool) => tool.name === 'create_task');

  assert.ok(schema);
  assert.match(String((schema!.parameters as any).properties?.relation_type?.description || ''), /relation type/i);
  assert.match(String((schema!.parameters as any).properties?.relation_ref?.description || ''), /relation target reference/i);
  assert.match(String((schema!.parameters as any).properties?.assignee?.description || ''), /assignee email, full name/i);
  assert.match(String((schema!.parameters as any).properties?.priority_level?.description || ''), /task priority/i);
  assert.match(String((schema!.parameters as any).properties?.phase?.description || ''), /project phase/i);
}

async function testImportGlpiTicketToolSchemaUsesNumericExclusiveMinimum() {
  const operation = new ImportGlpiTicketAiMutationOperation(
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
  );
  const registry = createRegistry({
    policy: {
      assertWriteAccess: async () => undefined,
      listReadableFamilies: async () => ({ readable: ['tasks'], meeting: new Set<string>() }),
    },
    settingsService: {
      find: async () => ({
        web_search_enabled: true,
        glpi_enabled: true,
        glpi_url: 'https://glpi.example.com',
        glpi_user_token_encrypted: 'encrypted-token',
      }),
    },
    mutationOperations: {
      listOperations: () => [operation],
      getOperationOrNull: (toolName: string) => (toolName === 'import_glpi_ticket' ? operation : null),
    },
  });

  const tools = await registry.getToolJsonSchemas(createChatContext());
  const schema = tools.find((tool) => tool.name === 'import_glpi_ticket');

  assert.ok(schema);
  assert.equal((schema!.parameters as any).properties?.ticket_id?.exclusiveMinimum, 0);
  assert.equal(typeof (schema!.parameters as any).properties?.ticket_id?.exclusiveMinimum, 'number');
  assert.deepEqual(nullableWithoutTypePaths(schema!.parameters), []);
  assert.equal((schema!.parameters as any).properties?.relation_ref?.anyOf?.[1]?.type, 'null');
  assert.equal((schema!.parameters as any).properties?.assignee?.anyOf?.[1]?.type, 'null');
  assert.equal((schema!.parameters as any).properties?.priority_level?.anyOf?.[1]?.type, 'null');
  assert.equal((schema!.parameters as any).properties?.priority?.anyOf?.[1]?.type, 'null');
}

async function testImportTicketToolSchemaRequiresProviderKey() {
  const operation = new ImportTicketAiMutationOperation(
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
  );
  const registry = createRegistry({
    policy: {
      assertWriteAccess: async () => undefined,
      listReadableFamilies: async () => ({ readable: ['tasks'], meeting: new Set<string>() }),
    },
    mutationOperations: {
      listOperations: () => [operation],
      getOperationOrNull: (toolName: string) => (toolName === 'import_ticket' ? operation : null),
    },
  });
  const context = {
    ...createChatContext(),
    manager: {
      getRepository: () => ({
        find: async () => [{
          tenant_id: 'tenant-1',
          provider_kind: 'ticketing',
          provider_key: 'ticketing-prod',
          implementation: 'freshdesk',
          enabled: true,
          credential_ref_json: { kind: 'secret_ref', ref: 'tenant/tenant-1/ticketing/freshdesk' },
        }],
      }),
    } as any,
  };

  const tools = await registry.getToolJsonSchemas(context);
  const schema = tools.find((tool) => tool.name === 'import_ticket');

  assert.ok(schema);
  assert.ok(((schema!.parameters as any).required as string[]).includes('provider_key'));
  assert.match(String((schema!.parameters as any).properties?.provider_key?.description || ''), /ticketing provider key/i);
  assert.match(String((schema!.parameters as any).properties?.ticket_id?.description || ''), /ticket identifier/i);
}

async function testUpdateDocumentContentToolSchemaExposesDocumentAndBodyFields() {
  const knowledge = {
    listLibraries: async () => [{ id: 'library-1', name: 'Operations', is_system: false }],
    listTypes: async () => [{ id: 'type-1', name: 'Document', is_default: true }],
    get: async () => null,
    assertWorkflowAllowsEditing: async () => undefined,
    assertDocumentUnlockedForUser: async () => undefined,
    acquireLock: async () => ({ lock_token: 'token' }),
    releaseLock: async () => ({ ok: true }),
    update: async () => null,
  };
  const operation = new UpdateDocumentContentAiMutationOperation(
    new AiDocumentMutationSupportService(knowledge as any),
    knowledge as any,
  );
  const registry = createRegistry({
    policy: {
      assertWriteAccess: async () => undefined,
      listReadableFamilies: async () => ({ readable: ['applications', 'documents'], meeting: new Set<string>() }),
    },
    mutationOperations: {
      listOperations: () => [operation],
      getOperationOrNull: (toolName: string) => (toolName === 'update_document_content' ? operation : null),
    },
  });

  const tools = await registry.getToolJsonSchemas(createChatContext());
  const schema = tools.find((tool) => tool.name === 'update_document_content');

  assert.ok(schema);
  assert.match(String((schema!.parameters as any).properties?.document_id?.description || ''), /DOC reference/i);
  assert.match(String((schema!.parameters as any).properties?.content_markdown?.description || ''), /full resulting markdown body/i);
  assert.match(String((schema!.parameters as any).properties?.applications?.description || ''), /Application name/i);
}

async function testUpdateDocumentRelationsToolSchemaExposesRelationFields() {
  const knowledge = {
    get: async () => null,
    assertWorkflowAllowsEditing: async () => undefined,
    assertDocumentUnlockedForUser: async () => undefined,
    acquireLock: async () => ({ lock_token: 'token' }),
    releaseLock: async () => ({ ok: true }),
    update: async () => null,
  };
  const operation = new UpdateDocumentRelationsAiMutationOperation(
    new AiDocumentMutationSupportService(knowledge as any),
    knowledge as any,
  );
  const registry = createRegistry({
    policy: {
      assertWriteAccess: async () => undefined,
      listReadableFamilies: async () => ({ readable: ['applications', 'documents'], meeting: new Set<string>() }),
    },
    mutationOperations: {
      listOperations: () => [operation],
      getOperationOrNull: (toolName: string) => (toolName === 'update_document_relations' ? operation : null),
    },
  });

  const tools = await registry.getToolJsonSchemas(createChatContext());
  const schema = tools.find((tool) => tool.name === 'update_document_relations');

  assert.ok(schema);
  assert.match(String((schema!.parameters as any).properties?.projects?.description || ''), /PRJ-33/i);
  assert.match(String((schema!.parameters as any).properties?.applications?.description || ''), /Application name/i);
  assert.match(String((schema!.parameters as any).properties?.add?.description || ''), /Canonical grouped relation additions/i);
  assert.match(String((schema!.parameters as any).properties?.add?.properties?.projects?.description || ''), /PRJ-33/i);
  assert.match(String((schema!.parameters as any).properties?.remove?.description || ''), /Canonical grouped relation removals/i);
  assert.match(String((schema!.parameters as any).properties?.remove?.properties?.applications?.description || ''), /remove multiple linked applications/i);
  assert.match(String((schema!.parameters as any).properties?.remove_applications?.description || ''), /remove multiple linked applications/i);
}

async function testSearchAllDelegatesToEntityTools() {
  const calls: unknown[] = [];
  const registry = createRegistry({
    entityTools: {
      searchAll: async (_context: unknown, input: unknown) => {
        calls.push(input);
        return { items: [{ id: 'app-1' }], total: 1, complete: false, entity_types: ['applications'] };
      },
    },
    policy: {
      listReadableFamilies: async () => ({ readable: ['applications'], meeting: new Set<string>() }),
    },
  });

  const result = await registry.execute(createContext(), 'search_all', {
    query: 'billing',
    entity_types: ['applications'],
    limit: 5,
  }) as any;

  assert.equal(result.total, 1);
  assert.equal(result.complete, false);
  assert.deepEqual(calls, [{
    query: 'billing',
    entity_types: ['applications'],
    limit: 5,
  }]);
}

async function testSearchAllAppliesTokenLeanDefaultLimit() {
  const calls: unknown[] = [];
  const registry = createRegistry({
    entityTools: {
      searchAll: async (_context: unknown, input: unknown) => {
        calls.push(input);
        return { items: [], total: 0, complete: false, entity_types: ['applications'] };
      },
    },
  });

  await registry.execute(createContext(), 'search_all', {
    query: 'billing',
  });

  assert.deepEqual(calls, [{
    query: 'billing',
    limit: 25,
  }]);
}

async function testGetEntityContextDelegatesToEntityTools() {
  const calls: unknown[] = [];
  const registry = createRegistry({
    entityTools: {
      getEntityContext: async (_context: unknown, input: unknown) => {
        calls.push(input);
        return {
          entity: { id: 'app-1', metadata: {} },
          related: [],
          knowledge: null,
          total: 1,
          returned: 1,
          truncated: false,
          complete: true,
        };
      },
    },
    policy: {
      listReadableFamilies: async () => ({ readable: ['applications'], meeting: new Set<string>() }),
    },
  });

  const result = await registry.execute(createContext(), 'get_entity_context', {
    entity_type: 'applications',
    entity_id: 'app-1',
  }) as any;

  assert.equal(result.entity.id, 'app-1');
  assert.equal(result.total, 1);
  assert.equal(result.returned, 1);
  assert.equal(result.truncated, false);
  assert.equal(result.complete, true);
  assert.deepEqual(calls, [{
    entity_type: 'applications',
    entity_id: 'app-1',
  }]);
}

async function testGetEntityCommentsDelegatesToEntityTools() {
  const calls: unknown[] = [];
  const registry = createRegistry({
    entityTools: {
      getEntityComments: async (_context: unknown, input: unknown) => {
        calls.push(input);
        return {
          entity: { type: 'projects', id: 'project-1', ref: 'PRJ-1', label: 'Migration' },
          items: [{ author: 'Alex', content: 'Need a rollback plan.', created_at: '2026-03-29T10:00:00.000Z', updated_at: '2026-03-29T10:00:00.000Z', edited: false }],
          total: 1,
          offset: 0,
          limit: 20,
          returned: 1,
          truncated: false,
          complete: true,
        };
      },
    },
    policy: {
      listReadableFamilies: async () => ({ readable: ['projects'], meeting: new Set<string>() }),
    },
  });

  const result = await registry.execute(createContext(), 'get_entity_comments', {
    entity_type: 'projects',
    entity_id: 'PRJ-1',
  }) as any;

  assert.equal(result.entity.ref, 'PRJ-1');
  assert.equal(result.items[0].content, 'Need a rollback plan.');
  assert.equal(result.complete, true);
  assert.deepEqual(calls, [{
    entity_type: 'projects',
    entity_id: 'PRJ-1',
    offset: 0,
    limit: 20,
  }]);
}

async function testSearchKnowledgeMapsStableDto() {
  const calls: unknown[] = [];
  const registry = createRegistry({
    knowledge: {
      search: async (query: unknown) => {
        calls.push(query);
        return {
          total: 1,
          items: [{
            id: 'doc-1',
            item_number: 14,
            title: 'AI Guide',
            summary: 'Tenant-safe knowledge',
            status: 'published',
            snippet: 'Stable DTO snippet',
            library_id: 'lib-1',
            library_name: 'Operations',
            updated_at: '2026-03-16T08:00:00.000Z',
          }],
        };
      },
    },
    policy: {
      listReadableFamilies: async () => ({ readable: ['documents'], meeting: new Set<string>() }),
    },
  });

  const result = await registry.execute(createContext(), 'search_knowledge', {
    query: 'stable dto',
    limit: 10,
  }) as any;

  assert.equal(result.total, 1);
  assert.equal(result.items[0].ref, 'DOC-14');
  assert.equal(result.items[0].library.name, 'Operations');
  assert.match(result.items[0].page_url, /\/knowledge\/DOC-14$/);
  assert.equal(result.complete, false);
  assert.equal((calls[0] as any).matchMode, 'any');
}

async function testSearchKnowledgeAppliesDefaultLimit() {
  const calls: unknown[] = [];
  const registry = createRegistry({
    knowledge: {
      search: async (query: unknown) => {
        calls.push(query);
        return { total: 0, items: [] };
      },
    },
  });

  await registry.execute(createContext(), 'search_knowledge', {
    query: 'runbook',
  });

  assert.deepEqual(calls, [{
    q: 'runbook',
    offset: 0,
    limit: 20,
    matchMode: 'any',
  }]);
}

async function testGetDocumentMapsStableDto() {
  const registry = createRegistry({
    knowledge: {
      get: async () => ({
        id: 'doc-1',
        item_number: 7,
        item_ref: 'DOC-7',
        title: 'Runbook',
        summary: 'Draft runbook',
        status: 'draft',
        content_markdown: '# Title',
        updated_at: '2026-03-16T08:00:00.000Z',
        library_id: 'lib-1',
        library_name: 'Knowledge',
        library_slug: 'knowledge',
        folder_id: 'folder-1',
        folder_name: 'Operations',
        document_type_id: 'type-1',
        document_type_name: 'Runbook',
        relations: {
          applications: [{ id: 'app-1', name: 'Billing App' }],
          assets: [],
          projects: [],
          requests: [],
          tasks: [],
        },
        contributors: [{ user_id: 'user-1', user_name: 'A. User', role: 'owner', is_primary: true }],
      }),
    },
    policy: {
      listReadableFamilies: async () => ({ readable: ['documents'], meeting: new Set<string>() }),
    },
  });

  const result = await registry.execute(createContext(), 'get_document', {
    document_id: 'DOC-7',
  }) as any;

  assert.equal(result.ref, 'DOC-7');
  assert.equal(result.relations.applications[0].label, 'Billing App');
  assert.equal(result.contributors[0].name, 'A. User');
  assert.equal(result.total, 1);
  assert.equal(result.returned, 1);
  assert.equal(result.truncated, false);
  assert.equal(result.complete, true);
}

/** A document read says the address of its own page: a path in the chat, absolute over MCP. */
async function testDocumentReadsCarryTheirPage() {
  const document = { id: 'doc-1', item_number: 7, title: 'Runbook', status: 'published' };
  const registry = createRegistry({ knowledge: { search: async () => ({ total: 1, items: [document] }), get: async () => document } });
  const before = process.env.APP_BASE_URL;
  process.env.APP_BASE_URL = 'https://app.example.test';
  try {
    for (const [context, address] of [[createChatContext(), '/knowledge/DOC-7'], [createContext(), 'https://app.example.test/knowledge/DOC-7']] as const) {
      const found = await registry.execute(context, 'search_knowledge', { query: 'runbook' }) as any;
      const read = await registry.execute(context, 'get_document', { document_id: 'DOC-7' }) as any;
      assert.deepEqual([found.items[0].page_url, read.page_url], [address, address], context.surface);
    }
  } finally {
    if (before === undefined) delete process.env.APP_BASE_URL;
    else process.env.APP_BASE_URL = before;
  }
}

async function testQueryEntitiesDelegatesToQueryExecutor() {
  const calls: unknown[] = [];
  const registry = createRegistry({
    queryExecutor: {
      execute: async (_context: unknown, input: unknown) => {
        calls.push(input);
        return { items: [{ id: 'task-1' }], total: 1, filters_applied: ['status'], filters_ignored: [], complete: true };
      },
    },
  });

  const result = await registry.execute(createContext(), 'query_entities', {
    entity_type: 'tasks',
    filters: { status: ['open'] },
    limit: 10,
  }) as any;

  assert.equal(result.total, 1);
  assert.deepEqual(calls, [{
    entity_type: 'tasks',
    filters: { status: ['open'] },
    page: 1,
    limit: 10,
  }]);
}

/** The page size is the executor's (`aiQueryLimit`, per family): the tool passes none of its own. */
async function testQueryEntitiesLeavesThePageSizeToTheExecutor() {
  const calls: unknown[] = [];
  const registry = createRegistry({
    queryExecutor: {
      execute: async (_context: unknown, input: unknown) => {
        calls.push(input);
        return { items: [], total: 0, filters_applied: [], filters_ignored: [], complete: true };
      },
    },
  });

  await registry.execute(createContext(), 'query_entities', {
    entity_type: 'tasks',
  });

  assert.deepEqual(calls, [{
    entity_type: 'tasks',
    page: 1,
  }]);
}

/**
 * A refused input names each field and why, in the message the caller's model reads: the
 * dispatcher's schema check (MCP and the chat capabilities) and the tool's own (Zod).
 */
/** get_entity_detail names a reference data record by its code and reads a calendar's year (Plaid L9, lot F, m7). */
async function testEntityDetailDescribesTheReferenceData() {
  const registry = createRegistry();
  const [schema] = registry.toToolJsonSchemas([{ name: 'get_entity_detail' }]);
  const properties = (schema.parameters as any).properties;
  assert.match(properties.entity_id.description, /A cost center, a working-day calendar or an analytics dimension is also named by its code/);
  assert.match(properties.year.description, /on companies and departments, and the year whose working days a working-day calendar gives\./);
}

async function testInvalidInputNamesTheFieldAndWhy() {
  const { AiCapabilityDispatcherService } = require('../control-plane/dispatcher/ai-capability-dispatcher.service');
  const registry = createRegistry();
  const schemas = new Map(registry.toToolJsonSchemas([{ name: 'get_entity_detail' }, { name: 'query_entities' }, { name: 'aggregate_entities' }]).map((schema) => [schema.name, schema.parameters]));
  const dispatcher = new AiCapabilityDispatcherService(...Array.from({ length: 9 }, () => ({}) as any));
  const refusal = (name: string, input: unknown): string => {
    try {
      dispatcher['validateCapabilityInput']({ name, version: '1', input_schema: schemas.get(name) }, input);
    } catch (error: any) {
      assert.ok(error instanceof BadRequestException, `${name}: a 400`);
      return error.message;
    }
    throw new Error(`${name}: ${JSON.stringify(input)} was accepted`);
  };

  const unknown = refusal('get_entity_detail', { entity_type: 'budget_lines', id: 'BL-102' });
  assert.match(unknown, /^Invalid input for get_entity_detail: /);
  assert.match(unknown, /unknown field "id" \(accepted: entity_type, entity_id, year, mapping_rules_from, funded_effort\)/, unknown);
  assert.match(unknown, /missing required field "entity_id"/, unknown);

  const enumValue = refusal('get_entity_detail', { entity_type: 'spend_items', entity_id: 'BL-102' });
  assert.match(enumValue, /"entity_type" must be one of: "accounts", .*"budget_lines".*"users"/, enumValue);
  assert.doesNotMatch(enumValue, /"spend_items"/, 'no alias: spend_items is not an accepted type');
  // The roles of Admin › Roles: a role has a detail (its rights), a right of a role is a list row only.
  assert.match(enumValue, /"roles"/, enumValue);
  assert.doesNotMatch(enumValue, /"role_permissions"/, enumValue);
  // More than 30 families since the chargeback reports (Plaid L8, lot D): the refusal points to the
  // schema, whose enum names every family.
  const listed = refusal('query_entities', { entity_type: 'spend_items' });
  assert.match(listed, /"entity_type" must be one of the \d+ values listed in the tool's input schema/, listed);
  const queried: string[] = (schemas.get('query_entities') as any).properties.entity_type.enum;
  assert.ok(queried.includes('roles') && queried.includes('role_permissions'), 'the roles and their rights are listed');
  // Admin › Data access: a row names a person, read with get_entity_detail on users.
  assert.ok(queried.includes('data_access'), 'data_access is listed');
  assert.doesNotMatch(enumValue, /"data_access"/, enumValue);
  // The chargeback reports: computed rows, listed and grouped, with no detail of their own.
  assert.ok(queried.includes('chargeback') && queried.includes('chargeback_lines'), 'the chargeback reports are listed');
  assert.doesNotMatch(enumValue, /"chargeback/, enumValue);
  // Master data › Cost centers (Plaid L9, lot A): listed, grouped, and a node has its detail and history.
  assert.ok(queried.includes('cost_centers'), 'the cost centers are listed');
  assert.match(enumValue, /"cost_centers"/, enumValue);
  const more = new Map(registry.toToolJsonSchemas([{ name: 'aggregate_entities' }, { name: 'get_record_history' }]).map((schema) => [schema.name, schema.parameters]));
  assert.ok((more.get('aggregate_entities') as any).properties.entity_type.enum.includes('cost_centers'), 'the cost centers are grouped');
  assert.ok((more.get('get_record_history') as any).properties.entity_type.enum.includes('cost_centers'), 'a cost center has its history');
  // Master data › Working-day calendars and Analytics dimensions (Plaid L9): listed, grouped, and a detail by code.
  for (const family of ['working_day_calendars', 'analytics_axes']) {
    assert.ok(queried.includes(family), `${family} is listed`);
    assert.match(enumValue, new RegExp(`"${family}"`), enumValue);
  }
  // The exchange rates (Plaid L9, lot D): cells of the rate matrix, listed and grouped, with no detail.
  assert.ok(queried.includes('exchange_rates'), 'the exchange rates are listed');
  assert.ok((schemas.get('aggregate_entities') as any).properties.entity_type.enum.includes('exchange_rates'), 'and grouped');
  assert.doesNotMatch(enumValue, /"exchange_rates"/, enumValue);

  const nested = refusal('query_entities', { entity_type: 'budget_lines', sort: { field: 'y_budget', direction: 'down' }, page: 'two' });
  assert.match(nested, /"sort.direction" must be one of: "asc", "desc"/, nested);
  assert.match(nested, /"page" must be integer/, nested);
  assert.doesNotMatch(nested, /down|two/, 'the values sent are not echoed');

  await assert.rejects(
    () => registry.execute(createContext(), 'get_entity_detail', { entity_type: 'budget_lines' }),
    (error: any) => {
      assert.ok(error instanceof BadRequestException);
      assert.match(error.message, /^Invalid input for get_entity_detail: /);
      assert.match(error.message, /missing required field "entity_id"/, error.message);
      return true;
    },
  );
}

async function testSchemasExposeDefaultLimits() {
  const registry = createRegistry();
  const schemas = await registry.getToolJsonSchemas(createContext()) as any[];

  const searchAll = schemas.find((schema) => schema.name === 'search_all');
  const queryEntities = schemas.find((schema) => schema.name === 'query_entities');
  const searchKnowledge = schemas.find((schema) => schema.name === 'search_knowledge');

  assert.equal(searchAll.parameters.properties.limit.default, 25);
  assert.equal(searchAll.parameters.properties.limit.maximum, 100);
  assert.equal(queryEntities.parameters.properties.page.default, 1);
  assert.equal(queryEntities.parameters.properties.limit.default, undefined);
  assert.equal(queryEntities.parameters.properties.limit.maximum, undefined);
  assert.equal(searchKnowledge.parameters.properties.offset.default, 0);
  assert.equal(searchKnowledge.parameters.properties.limit.default, 20);
  assert.equal(searchKnowledge.parameters.properties.limit.maximum, 200);
}

async function testGetEntityCommentsSchemaExposesPaginationDefaults() {
  const registry = createRegistry({
    policy: {
      listReadableFamilies: async () => ({ readable: ['projects'], meeting: new Set<string>() }),
    },
  });
  const schemas = await registry.getToolJsonSchemas(createContext()) as any[];
  const getEntityComments = schemas.find((schema) => schema.name === 'get_entity_comments');

  assert.ok(getEntityComments);
  assert.equal(getEntityComments.parameters.properties.offset.default, 0);
  assert.equal(getEntityComments.parameters.properties.limit.default, 20);
  assert.match(String(getEntityComments.parameters.properties.entity_id.description || ''), /PRJ-12|T-42/i);
}

async function testAggregateEntitiesDelegatesToAggregateExecutor() {
  const calls: unknown[] = [];
  const registry = createRegistry({
    aggregateExecutor: {
      execute: async (_context: unknown, input: unknown) => {
        calls.push(input);
        return { group_by: 'status', metric: 'priority_score', function: 'sum', groups: [{ key: 'open', value: 2 }], total: 2, filters_applied: [], filters_ignored: [], complete: true };
      },
    },
  });

  const result = await registry.execute(createContext(), 'aggregate_entities', {
    entity_type: 'tasks',
    group_by: 'status',
    metric: 'priority_score',
    function: 'sum',
  }) as any;

  assert.equal(result.total, 2);
  assert.deepEqual(calls, [{
    entity_type: 'tasks',
    group_by: 'status',
    metric: 'priority_score',
    function: 'sum',
  }]);
}

async function testAggregateEntitiesSchemaExposesMetricAndFunction() {
  const registry = createRegistry();
  const schemas = await registry.getToolJsonSchemas(createContext()) as any[];
  const aggregate = schemas.find((schema) => schema.name === 'aggregate_entities');

  assert.equal(aggregate.parameters.properties.metric.type, 'string');
  assert.deepEqual(aggregate.parameters.properties.function.enum, ['count', 'sum', 'avg', 'min', 'max']);
}

/** Plaid L8, lot B: several metrics, a second group field and a limit, one sentence each, chat and MCP alike. */
async function testAggregateEntitiesSchemaExposesMetricsAndThenBy() {
  const registry = createRegistry();
  const schemas = await registry.getToolJsonSchemas(createContext()) as any[];
  const { properties } = schemas.find((schema) => schema.name === 'aggregate_entities').parameters;
  assert.deepEqual([properties.metrics.type, properties.metrics.items.type, properties.metrics.minItems, properties.metrics.maxItems], ['array', 'string', 2, 8]);
  assert.equal(properties.then_by.type, 'string');
  assert.deepEqual([properties.limit.type, properties.limit.minimum, properties.limit.maximum], ['integer', 1, 100]);
  assert.deepEqual(properties.function.enum, ['count', 'sum', 'avg', 'min', 'max'], 'the functions do not change');
  assert.match(properties.metrics.description, /^Budget lines, in place of metric: 2 to 8 amounts, FTE or line totals measured with one function in one call, each group and `overall` then carrying `values` by metric/);
  assert.match(properties.metrics.description, /group_by paying_company, metrics y_budget, y_review, y_landing\) or of suppliers by year \(group_by supplier, metrics y_minus1_budget, y_budget, y_plus1_budget\)/);
  assert.match(properties.then_by.description, /^Budget lines: a second group-by field, each group then carrying `then_key` \(a null key or then_key is the group of the lines without that value\), at most limit groups \(50 by default\)/);
  assert.match(properties.then_by.description, /streams and categories of the linked projects do not cross/);
  assert.match(properties.limit.description, /`others` gives the same measure over the rest, and `group_count` counts every group/);
  assert.doesNotMatch(properties.limit.description, /summed/, 'with avg, min or max the rest is not a sum');
  // Each fact once: the tool's description and the metric field do not repeat them.
  const tools = await registry.listAvailableTools(createContext());
  const aggregate = tools.find((tool) => tool.name === 'aggregate_entities')!;
  assert.doesNotMatch(`${aggregate.description} ${properties.metric.description}`, /then_key|then_by|`values`|group_count/);
  // The MCP server lists the same schema (one registry).
  const mcp = registry.toToolJsonSchemas(registry.listRegisteredTools().filter((tool) => tool.surfaces.includes('mcp'))) as any[];
  assert.deepEqual(mcp.find((schema) => schema.name === 'aggregate_entities').parameters.properties.then_by, properties.then_by);
}

async function testAggregateEntitiesPassesMetricsAndThenBy() {
  const calls: unknown[] = [];
  const registry = createRegistry({
    aggregateExecutor: {
      execute: async (_context: unknown, input: unknown) => {
        calls.push(input);
        return { group_by: 'paying_company', then_by: 'supplier', metrics: ['y_budget', 'y_review'], function: 'sum', groups: [], total: 0, filters_applied: [], filters_ignored: [], complete: true };
      },
    },
  });
  const input = { entity_type: 'budget_lines', group_by: 'paying_company', then_by: 'supplier', metrics: ['y_budget', 'y_review'], function: 'sum', limit: 20 };
  await registry.execute(createContext(), 'aggregate_entities', input);
  assert.deepEqual(calls, [input], 'metrics, then_by and limit reach the executor');
  await assert.rejects(registry.execute(createContext(), 'aggregate_entities', { ...input, metrics: ['y_budget'] }), 'one metric goes in metric');
  await assert.rejects(registry.execute(createContext(), 'aggregate_entities', { ...input, limit: 101 }), 'a limit past 100');
  assert.equal(calls.length, 1, 'neither reaches the executor');
}

/** Plaid L8, lot C: the change between two columns, the FTE by month and the window of lines, said once each, chat and MCP alike. */
async function testAggregateEntitiesDescribesChangesAndMonthlyFte() {
  const registry = createRegistry();
  const schemas = await registry.getToolJsonSchemas(createContext()) as any[];
  const { properties } = schemas.find((schema) => schema.name === 'aggregate_entities').parameters;
  assert.deepEqual([properties.direction.type, properties.direction.enum], ['string', ['increase', 'decrease']]);
  assert.match(properties.direction.description, /^Budget lines, a change between two columns \(metric `y_review_minus_y_budget`\): increase \(the default\)/);
  assert.match(properties.limit.description, /A change between two columns keeps 10 groups by default, and the FTE by month keeps the largest averages\./);
  const tools = await registry.listAvailableTools(createContext());
  const aggregate = tools.find((tool) => tool.name === 'aggregate_entities')!;
  assert.match(aggregate.description, /A change between two columns is the metric `<destination>_minus_<source>` \(`y_review_minus_y_budget`; in FTE `y_review_fte_minus_y_budget_fte`\), computed as the "Top increase \/ decrease" report/);
  assert.match(aggregate.description, /Like the report, a question about the largest increases or decreases groups by `line`, unless the person names another axis \(by supplier\)\./);
  assert.match(aggregate.description, /The FTE month by month is the metric `<year>_<column>_fte_by_month` \(`y_budget_fte_by_month`\), computed as the "Staffing by month" report: each group's twelve months, average \(÷ 12\) and peak, with `monthly_fte_note`/);
  assert.match(aggregate.description, /These budget figures read every line, ended ones included, while the budget reports read the lines still active on 1 January of the year before the first year they show/);
  for (const sentence of [/computed as the "Top increase \/ decrease" report/g, /These budget figures read every line/g]) {
    assert.equal(`${aggregate.description} ${properties.metric.description}`.match(sentence)?.length, 1, `said once: ${sentence}`);
  }
  assert.match(budgetReportMetricFamilies().find((family) => family.family === BUDGET_DELTA_FAMILY)!.description, /group_by line gives the lines themselves, by reference and title, as the report does: use it unless the person names another axis \(by supplier\)\./);
  const describe = tools.find((tool) => tool.name === 'describe_entity_filters')!;
  assert.match(describe.description, /`metric_families` the cost per FTE, the day rate, the change between two columns and the FTE by month aggregate_entities computes/);
  const mcp = registry.toToolJsonSchemas(registry.listRegisteredTools().filter((tool) => tool.surfaces.includes('mcp'))) as any[];
  assert.deepEqual(mcp.find((schema) => schema.name === 'aggregate_entities').parameters.properties.direction, properties.direction, 'the MCP server lists the same schema');
}

/** Plaid L8, lot E: a withheld field and the chargeback families, said once per tool, chat and MCP alike. */
async function testWithheldFieldsAndChargebackAreDescribed() {
  const registry = createRegistry();
  const tools = await registry.listAvailableTools(createContext());
  const text = (name: string) => tools.find((tool) => tool.name === name)?.description || '';
  assert.match(text('describe_entity_filters'), /`fields_withheld` names each field of the family this person may not read, for lack of a right, with the reason: the field is withheld, which says nothing of its values \(they are not empty\)/);
  assert.match(text('get_filter_values'), /`fields_withheld` names those this person may not read, for lack of a right, with the reason: their values are withheld, not empty/);
  assert.match(text('query_entities'), /in the default order \(with the reason in `fields_withheld` for a field this person may not read\)/);
  for (const name of ['query_entities', 'aggregate_entities']) {
    const description = text(name);
    assert.equal(description.match(/The chargeback reports are read for a person with the Reporting right/g)?.length, 1, `${name}: the chargeback sentence once`);
    assert.match(description, /`chargeback_lines` the budget lines charged to the one company its `company` filter names/);
    assert.match(description, /Each reads one year and one column; without a `nature` filter it covers both natures/);
    assert.match(description, /`chargeback.warnings` names in words what the figures leave out, for the answer to repeat/);
    assert.match(description, /a group by department keyed "company › department"/);
  }
  assert.match(text('query_entities'), /data access row, chargeback row, which opens its report\), and a cost center, working-day calendar or analytics dimension, whose `ref` is its code, carries `page_url`, the address of its page, when the user can open that page, as does a site or a connection, whose page opens by its `ref` \(LOC-2, CONN-4\)/);
  const mcp = registry.listRegisteredTools().filter((tool) => tool.surfaces.includes('mcp'));
  assert.equal(mcp.find((tool) => tool.name === 'aggregate_entities')?.description, text('aggregate_entities'), 'the MCP server reads the same description');
}

/** Plaid L9, lot E: the reference data, one sentence in each read tool, the search and the history said as they are. */
async function testReferenceDataFamiliesAreDescribed() {
  const registry = createRegistry();
  const tools = await registry.listAvailableTools(createContext());
  const text = (name: string) => tools.find((tool) => tool.name === name)?.description || '';
  for (const name of ['query_entities', 'aggregate_entities', 'describe_entity_filters']) {
    const description = text(name);
    assert.equal(description.match(/The reference data are families too/g)?.length, 1, `${name}: the reference data sentence once`);
    assert.match(description, /on `cost_centers`, `budget_holder` is the budget holder of the node, the person responsible for it, `under` keeps every node below a group and `parent` the nodes directly under it/);
    assert.match(description, /a `working_day_calendars` row reads one year \(the `year` filter\), whose `total_days` the server computes/);
    assert.match(description, /`required_for` is where a value is required now, an enabled dimension only/);
    assert.match(description, /`exchange_rates` gives each currency's rate for a year in the reporting currency for 1 unit of that currency, with `inverse_rate` and, with the `against` filter, `cross_rate` computed by the server/);
    // Plaid L9, lot G: the pair with the reporting currency is on the other currency's row.
    assert.match(description, /a pair with the reporting currency reads on the row of the other currency \(`rate` and `inverse_rate`\), and `against` serves a pair of two other currencies\./);
  }
  // A number alone is a filter value (2026 is eq 2026), on both tools that filter.
  for (const schema of registry.toToolJsonSchemas([{ name: 'query_entities' }, { name: 'aggregate_entities' }])) {
    const values = (schema.parameters as any).properties.filters.additionalProperties.anyOf;
    assert.ok(values.some((value: any) => value.type === 'number'), `${schema.name}: a number alone is accepted (${JSON.stringify(values)})`);
  }
  const search = text('search_all');
  assert.match(search, /It also searches the cost centers, working-day calendars, analytics dimensions and contributors \(MEM-n\) by code and by name \(`ref` is the code, the MEM-n of a contributor; at most five of each family\)/);
  assert.match(search, /The exchange rates are not searched here: query_entities on `exchange_rates` reads them, and `not_searched_here` says so/);
  assert.doesNotMatch(search, /The reference data are families too/, 'search_all says what it searches, not the facts of the families');
  // No sentence says the reference data are not read.
  for (const tool of tools) {
    assert.doesNotMatch(tool.description, /(do|does) not read (the )?(cost centers|working-day calendars|exchange rates|analytics dimensions)/, tool.name);
    const unread = tool.description.match(/what these tools do not read: [^.]*\./)?.[0] ?? '';
    assert.doesNotMatch(unread, /(: |; )(cost centers|working-day calendars|exchange rates|analytics dimensions)(;| \(|\.)/, tool.name);
  }
  // The history: the families come from the inventory; no stale list of families without one.
  const history = registry.listRegisteredTools().find((tool) => tool.name === 'get_record_history')!.description;
  assert.match(history, /cost centers/);
  assert.match(history, /working-day calendars/);
  assert.match(history, /The other families have no History tab, so no history here\./);
  assert.doesNotMatch(history, /applications, contracts, projects, requests, tasks, incidents, users and more/);
}

/** The currency settings come with every exchange rates answer: the model knows it before it calls a tool. */
async function testExchangeRatesNameTheCurrencySettings() {
  const registry = createRegistry();
  const tools = await registry.listAvailableTools(createContext());
  const settings = /Every `exchange_rates` answer also carries the currency settings \(`exchange_rates\.settings`\): the reporting currency, `default_currency` \(the currency of new budget lines and contracts\) and the allowed currencies\./;
  for (const name of ['query_entities', 'aggregate_entities', 'describe_entity_filters']) {
    const description = tools.find((tool) => tool.name === name)?.description || '';
    assert.match(description, settings, name);
  }
  const currency = describeAiEntityFilters('exchange_rates').fields.find((field) => field.field === 'currency');
  assert.match(currency?.description ?? '', /The currency settings \(reporting, default and allowed currencies\) are in `exchange_rates\.settings` of every answer, whatever the filters\./);
}

async function testAggregateEntitiesPassesDirection() {
  const calls: unknown[] = [];
  const registry = createRegistry({
    aggregateExecutor: {
      execute: async (_context: unknown, input: unknown) => {
        calls.push(input);
        return { group_by: 'line', metric: 'y_review_minus_y_budget', function: 'delta', direction: 'decrease', groups: [], total: 0, filters_applied: [], filters_ignored: [], complete: true };
      },
    },
  });
  const input = { entity_type: 'budget_lines', group_by: 'line', metric: 'y_review_minus_y_budget', direction: 'decrease', limit: 5 };
  await registry.execute(createContext(), 'aggregate_entities', input);
  assert.deepEqual(calls, [input], 'direction and limit reach the executor');
  await assert.rejects(registry.execute(createContext(), 'aggregate_entities', { ...input, direction: 'both' }), 'increase or decrease only');
  assert.equal(calls.length, 1, 'an unknown direction does not reach the executor');
}

async function testGetFilterValuesDelegatesToQueryExecutor() {
  const calls: unknown[] = [];
  const registry = createRegistry({
    queryExecutor: {
      executeFilterValues: async (_context: unknown, input: unknown) => {
        calls.push(input);
        return { values: { status: ['open', 'done'] }, fields_ignored: [], total: 1, returned: 1, truncated: false, complete: true };
      },
    },
  });

  const result = await registry.execute(createContext(), 'get_filter_values', {
    entity_type: 'tasks',
    fields: ['status'],
  }) as any;

  assert.deepEqual(result.values.status, ['open', 'done']);
  assert.equal(result.total, 1);
  assert.equal(result.returned, 1);
  assert.equal(result.truncated, false);
  assert.equal(result.complete, true);
  assert.deepEqual(calls, [{
    entity_type: 'tasks',
    fields: ['status'],
  }]);
}

async function testWebSearchRejectsOversizedQueries() {
  const original = Features.AI_WEB_SEARCH_READY;
  try {
    (Features as any).AI_WEB_SEARCH_READY = true;
    const registry = createRegistry();

    await assert.rejects(
      () => registry.execute(createContext(), 'web_search', {
        query: 'x'.repeat(257),
      }),
      () => true,
    );
  } finally {
    (Features as any).AI_WEB_SEARCH_READY = original;
  }
}

async function testWebSearchReturnsIncompleteResults() {
  const original = Features.AI_WEB_SEARCH_READY;
  try {
    (Features as any).AI_WEB_SEARCH_READY = true;
    const registry = createRegistry();
    const result = await registry.execute(createContext(), 'web_search', {
      query: 'kanap',
      count: 1,
    }) as any;

    assert.equal(result.total, null);
    assert.equal(result.returned, 1);
    assert.equal(result.truncated, false);
    assert.equal(result.complete, false);
  } finally {
    (Features as any).AI_WEB_SEARCH_READY = original;
  }
}

async function testQueryExecutorRejectsStructuredPredicatesInsideQuickSearch() {
  const executor = createQueryExecutor();

  await assert.rejects(
    () => executor.execute(createContext(), {
      entity_type: 'tasks',
      q: 'status:in_progress',
      limit: 10,
    }),
    (error: unknown) => {
      assert.equal(error instanceof BadRequestException, true);
      assert.match((error as Error).message, /Quick-search q must be plain text/i);
      assert.match((error as Error).message, /status:in_progress/i);
      return true;
    },
  );
}

async function testQueryExecutorAllowsLiteralQuickSearchText() {
  const calls: unknown[] = [];
  const executor = createQueryExecutor({
    tasks: {
      listAllTasks: async (query: unknown) => {
        calls.push(query);
        return { items: [], total: 0, page: 1, limit: 25 };
      },
    },
  });

  await executor.execute(createContext(), {
    entity_type: 'tasks',
    q: 'Siemens',
    limit: 25,
  });

  assert.equal(calls.length, 1);
  assert.equal((calls[0] as any).q, 'Siemens');
}

async function testQueryExecutorMarksFirstPageAsCompleteWhenFull() {
  const executor = createQueryExecutor({
    tasks: {
      listAllTasks: async () => ({
        items: [{ id: 'task-1' }],
        total: 1,
        page: 1,
        limit: 25,
      }),
    },
  });

  const result = await executor.execute(createContext(), {
    entity_type: 'tasks',
    limit: 25,
  });

  assert.equal(result.complete, true);
}

async function testQueryExecutorMarksLaterPagesIncompleteEvenWhenNotTruncated() {
  const executor = createQueryExecutor({
    tasks: {
      listAllTasks: async () => ({
        items: [{ id: 'task-26' }],
        total: 26,
        page: 2,
        limit: 25,
      }),
    },
  });

  const result = await executor.execute(createContext(), {
    entity_type: 'tasks',
    page: 2,
    limit: 25,
  });

  assert.equal(result.truncated, false);
  assert.equal(result.complete, false);
}

async function testQueryExecutorMarksIgnoredFiltersIncomplete() {
  let called = false;
  const executor = createQueryExecutor({
    tasks: {
      listAllTasks: async () => {
        called = true;
        return {
          items: [],
          total: 0,
          page: 1,
          limit: 25,
        };
      },
    },
  });

  const result = await executor.execute(createContext(), {
    entity_type: 'tasks',
    filters: { not_a_real_field: ['open'] } as any,
    limit: 25,
  });

  assert.equal(called, false);
  assert.equal((result as any).status, 'invalid_filter');
  assert.deepEqual(result.filters_ignored, ['not_a_real_field']);
  assert.match((result as any).suggested_repairs[0].reason, /describe_entity_filters/i);
  assert.equal(result.complete, false);
}

async function testQueryExecutorSuggestsSupportedFieldForAssigneeAlias() {
  const executor = createQueryExecutor();

  const result = await executor.execute(createContext(), {
    entity_type: 'tasks',
    filters: { assignee_id: ['user-1'] } as any,
    limit: 25,
  });

  assert.equal((result as any).status, 'invalid_filter');
  assert.deepEqual(result.filters_ignored, ['assignee_id']);
  assert.deepEqual((result as any).suggested_repairs, [{
    field: 'assignee',
    reason: 'Use supported AI field "assignee" instead of unsupported alias "assignee_id".',
  }]);
}

async function testQueryExecutorNormalizesTaskAssigneeEmailFilter() {
  const calls: unknown[] = [];
  const executor = createQueryExecutor({
    tasks: {
      listAllTasks: async (query: unknown) => {
        calls.push(query);
        return { items: [], total: 0, page: 1, limit: 25 };
      },
    },
  });
  const context = {
    ...createContext(),
    manager: {
      query: async () => ([{ id: 'user-1', email: 'John.Smith@example.com', display_name: 'Franck BONGAY' }]),
    } as any,
  };

  await executor.execute(context, {
    entity_type: 'tasks',
    filters: { assignee: 'john.smith@example.com' },
    limit: 25,
  });

  assert.equal(calls.length, 1);
  const filters = (calls[0] as any).filters;
  assert.deepEqual(filters.assignee_name, {
    filterType: 'set',
    values: ['Franck BONGAY'],
  });
}

async function testQueryExecutorMarksUnresolvedScopeIncomplete() {
  const executor = createQueryExecutor();
  const context = {
    ...createContext(),
    manager: {
      query: async () => ([]),
    } as any,
  };

  const result = await executor.execute(context, {
    entity_type: 'projects',
    scope: 'my_team',
    limit: 25,
  });

  assert.equal(result.complete, false);
  assert.deepEqual(result.scope, {
    requested: 'my_team',
    resolved: false,
    team_name: null,
  });
}

async function testFilterValuesMarksSupportedFieldsComplete() {
  const executor = createQueryExecutor();
  const result = await executor.executeFilterValues(createContext(), {
    entity_type: 'tasks',
    fields: ['status'],
  });

  assert.equal(result.total, 1);
  assert.equal(result.returned, 1);
  assert.equal(result.truncated, false);
  assert.deepEqual(result.fields_ignored, []);
  assert.equal(result.complete, true);
}

async function testFilterValuesMarksIgnoredFieldsIncomplete() {
  const executor = createQueryExecutor();
  const result = await executor.executeFilterValues(createContext(), {
    entity_type: 'tasks',
    fields: ['status', 'missing_field'],
  });

  assert.equal(result.total, 2);
  assert.equal(result.returned, 1);
  assert.equal(result.truncated, false);
  assert.deepEqual(result.fields_ignored, ['missing_field']);
  assert.equal(result.complete, false);
}

async function testAggregateExecutorRejectsStructuredPredicatesInsideQuickSearch() {
  const executor = createAggregateExecutor();

  await assert.rejects(
    () => executor.execute(createContext(), {
      entity_type: 'tasks',
      group_by: 'status',
      q: 'status:in_progress',
    }),
    (error: unknown) => {
      assert.equal(error instanceof BadRequestException, true);
      assert.match((error as Error).message, /Quick-search q must be plain text/i);
      assert.match((error as Error).message, /status:in_progress/i);
      return true;
    },
  );
}

async function testAggregateExecutorMarksCompleteWhenNoIgnoredFilters() {
  const executor = createAggregateExecutor();
  const result = await executor.execute(createContext(), {
    entity_type: 'tasks',
    group_by: 'status',
  });

  assert.equal(result.total, 0);
  assert.equal(result.returned, 0);
  assert.equal(result.truncated, false);
  assert.equal(result.complete, true);
}

async function testAggregateExecutorMarksIgnoredFiltersIncomplete() {
  const executor = createAggregateExecutor();
  const result = await executor.execute(createContext(), {
    entity_type: 'tasks',
    group_by: 'status',
    filters: { not_a_real_field: ['open'] } as any,
  });

  assert.equal((result as any).status, 'invalid_filter');
  assert.deepEqual(result.filters_ignored, ['not_a_real_field']);
  assert.equal(result.complete, false);
}

async function testAggregateExecutorNormalizesTaskAssigneeEmailFilter() {
  const executor = createAggregateExecutor({
    tasks: {
      listIds: async (query: any) => {
        const filters = query.filters;
        assert.deepEqual(filters.assignee_name, {
          filterType: 'set',
          values: ['Franck BONGAY'],
        });
        return { ids: [], total: 0 };
      },
    },
  });
  const context = {
    ...createContext(),
    manager: {
      query: async () => ([{ id: 'user-1', email: 'John.Smith@example.com', display_name: 'Franck BONGAY' }]),
    } as any,
  };

  await executor.execute(context, {
    entity_type: 'tasks',
    group_by: 'status',
    filters: { assignee: 'john.smith@example.com' },
  });
}

async function testAggregateExecutorMarksTruncatedWhenCollectedIdsAreCapped() {
  const executor = createAggregateExecutor({
    tasks: {
      listIds: async () => ({
        ids: ['task-1', 'task-2'],
        total: 3,
      }),
    },
  });
  const context = {
    ...createContext(),
    manager: {
      query: async () => ([{ key: 'open', count: 2 }]),
    } as any,
  };

  const result = await executor.execute(context, {
    entity_type: 'tasks',
    group_by: 'status',
  });

  assert.equal(result.total, 3);
  assert.equal(result.returned, 1);
  assert.equal(result.truncated, true);
  assert.equal(result.complete, false);
  assert.deepEqual(result.groups, [{ key: 'open', count: 2 }]);
}

async function testAggregateExecutorMarksUnresolvedScopeIncomplete() {
  const executor = createAggregateExecutor();
  const context = {
    ...createContext(),
    manager: {
      query: async () => ([]),
    } as any,
  };

  const result = await executor.execute(context, {
    entity_type: 'projects',
    group_by: 'status',
    scope: 'my_team',
  });

  assert.equal(result.complete, false);
  assert.deepEqual(result.scope, {
    requested: 'my_team',
    resolved: false,
    team_name: null,
  });
}

async function run() {
  await testAccessFamiliesAreDescribed();
  await testListAvailableTools();
  await testTaskReadersSeeEntityCommentsTool();
  await testRecordHistoryOfferFollowsTheFamilyRights();
  await testReadToolTextStatesFacts();
  await testVulnerabilityReadsAreDescribed();
  await testMutationPlanIsNotAChangeInBulk();
  await testListRegisteredToolsExposesRuntimeRegistry();
  await testListAvailableToolsIncludesCategories();
  await testRegisteredToolCategoriesMatchExpectedAssignments();
  await testDescribeEntityFiltersExposesAssigneeFormat();
  await testSearchAllDelegatesToEntityTools();
  await testSearchAllAppliesTokenLeanDefaultLimit();
  await testChatSurfaceIncludesWritePreviewToolsWhenWriteAllowed();
  await testAdministratorOnlyIncidentToolsNeedTheAdminLevel();
  await testWritePreviewToolsStayHiddenWithoutWriteAccess();
  await testDeleteRecordIsOfferedOnChatOnly();
  await testVulnerabilityStateToolFollowsTheRightAndTheFeed();
  await testInterfaceToolRights();
  await testImportToolsAreOfferedToAWriterWithoutTheImportRight();
  await testUpdateTaskAssigneesCreatesOnePreviewPerTaskAndReturnsPartialErrors();
  await testPrepareMutationPlanDelegatesToPreviewService();
  await testUndoPreviewStaysHiddenWhenOnlyNonReversibleWritesExist();
  await testGenericImportToolAppearsWhenLegacyGlpiSettingsAreConfigured();
  await testImportTicketToolAppearsWhenTicketingAdapterConfigExists();
  await testImportTicketToolStaysHiddenForCredentiallessTicketingAdapterConfig();
  await testCreateDocumentToolSchemaExposesBodyFields();
  await testCreateTaskToolSchemaExposesRelationAndAssignmentFields();
  await testImportGlpiTicketToolSchemaUsesNumericExclusiveMinimum();
  await testImportTicketToolSchemaRequiresProviderKey();
  await testUpdateDocumentContentToolSchemaExposesDocumentAndBodyFields();
  await testUpdateDocumentRelationsToolSchemaExposesRelationFields();
  await testQueryEntitiesDelegatesToQueryExecutor();
  await testQueryEntitiesLeavesThePageSizeToTheExecutor();
  await testAggregateEntitiesDelegatesToAggregateExecutor();
  await testAggregateEntitiesSchemaExposesMetricAndFunction();
  await testAggregateEntitiesSchemaExposesMetricsAndThenBy();
  await testAggregateEntitiesPassesMetricsAndThenBy();
  await testAggregateEntitiesDescribesChangesAndMonthlyFte();
  await testWithheldFieldsAndChargebackAreDescribed();
  await testReferenceDataFamiliesAreDescribed();
  await testExchangeRatesNameTheCurrencySettings();
  await testAggregateEntitiesPassesDirection();
  await testGetFilterValuesDelegatesToQueryExecutor();
  await testGetEntityContextDelegatesToEntityTools();
  await testGetEntityCommentsDelegatesToEntityTools();
  await testSearchKnowledgeMapsStableDto();
  await testSearchKnowledgeAppliesDefaultLimit();
  await testSchemasExposeDefaultLimits();
  await testInvalidInputNamesTheFieldAndWhy();
  await testEntityDetailDescribesTheReferenceData();
  await testGetEntityCommentsSchemaExposesPaginationDefaults();
  await testGetDocumentMapsStableDto();
  await testDocumentReadsCarryTheirPage();
  await testWebSearchRejectsOversizedQueries();
  await testWebSearchReturnsIncompleteResults();
  await testQueryExecutorRejectsStructuredPredicatesInsideQuickSearch();
  await testQueryExecutorAllowsLiteralQuickSearchText();
  await testQueryExecutorMarksFirstPageAsCompleteWhenFull();
  await testQueryExecutorMarksLaterPagesIncompleteEvenWhenNotTruncated();
  await testQueryExecutorMarksIgnoredFiltersIncomplete();
  await testQueryExecutorSuggestsSupportedFieldForAssigneeAlias();
  await testQueryExecutorNormalizesTaskAssigneeEmailFilter();
  await testQueryExecutorMarksUnresolvedScopeIncomplete();
  await testFilterValuesMarksSupportedFieldsComplete();
  await testFilterValuesMarksIgnoredFieldsIncomplete();
  await testAggregateExecutorRejectsStructuredPredicatesInsideQuickSearch();
  await testAggregateExecutorMarksCompleteWhenNoIgnoredFilters();
  await testAggregateExecutorMarksIgnoredFiltersIncomplete();
  await testAggregateExecutorNormalizesTaskAssigneeEmailFilter();
  await testAggregateExecutorMarksTruncatedWhenCollectedIdsAreCapped();
  await testAggregateExecutorMarksUnresolvedScopeIncomplete();
}

void run();
