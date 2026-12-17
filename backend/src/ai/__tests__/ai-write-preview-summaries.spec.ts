import * as assert from 'node:assert/strict';
import { AiMutationPreview } from '../ai-mutation-preview.entity';
import { AiWriteLanguage, aiWriteLanguage, deletionImpactText, incidentLinkCardText, personWriteLanguage, PREVIEW_BUDGET_OPERATION_RUNNING_MESSAGE, previewErrorText, screenLanguageOf } from '../ai-write-texts';
import { AiBusinessRecordMutationSupportService } from '../mutation/ai-business-record-mutation-support.service';
import { AiDocumentMutationSupportService } from '../mutation/ai-document-mutation-support.service';
import { AiFinancialPlanMutationSupportService } from '../mutation/ai-financial-plan-mutation-support.service';
import { AiMasterDataMutationSupportService } from '../mutation/ai-master-data-mutation-support.service';
import { AiRelationMutationSupportService } from '../mutation/ai-relation-mutation-support.service';
import { AiTaskMutationSupportService } from '../mutation/ai-task-mutation-support.service';
import { AddIncidentNoteAiMutationOperation } from '../mutation/operations/add-incident-note.ai-mutation-operation';
import { ChangeIncidentStateAiMutationOperation } from '../mutation/operations/change-incident-state.ai-mutation-operation';
import { CreateBusinessRecordAiMutationOperation } from '../mutation/operations/create-business-record.ai-mutation-operation';
import { CreateDocumentAiMutationOperation } from '../mutation/operations/create-document.ai-mutation-operation';
import { CreateTaskAiMutationOperation } from '../mutation/operations/create-task.ai-mutation-operation';
import { DeleteRecordAiMutationOperation } from '../mutation/operations/delete-record.ai-mutation-operation';
import { ImportGlpiTicketAiMutationOperation } from '../mutation/operations/import-glpi-ticket.ai-mutation-operation';
import { SetIncidentConfidentialityAiMutationOperation } from '../mutation/operations/set-incident-confidentiality.ai-mutation-operation';
import { UpdateIncidentLinksAiMutationOperation } from '../mutation/operations/update-incident-links.ai-mutation-operation';
import { UpdateTechnologyLinksAiMutationOperation } from '../mutation/operations/update-technology-links.ai-mutation-operation';
import { UpdateTechnologyPeopleAiMutationOperation } from '../mutation/operations/update-technology-people.ai-mutation-operation';
import { UpdateTechnologyWebLinksAiMutationOperation } from '../mutation/operations/update-technology-web-links.ai-mutation-operation';
import { BulkUpdateBudgetLinesAiMutationOperation } from '../mutation/operations/bulk-update-budget-lines.ai-mutation-operation';
import { BulkUpdateApplicationsAiMutationOperation } from '../mutation/operations/bulk-update-applications.ai-mutation-operation';
import { ChangeVulnerabilityStateAiMutationOperation } from '../mutation/operations/change-vulnerability-state.ai-mutation-operation';
import { ChangeInterfaceInstancesAiMutationOperation } from '../mutation/operations/change-interface-instances.ai-mutation-operation';
import { ChangeInterfaceSharingAiMutationOperation } from '../mutation/operations/change-interface-sharing.ai-mutation-operation';
import { ChangeInterfaceSharedDefinitionAiMutationOperation } from '../mutation/operations/change-interface-shared-definition.ai-mutation-operation';
import { ChangeInterfaceRouteAiMutationOperation } from '../mutation/operations/change-interface-route.ai-mutation-operation';
import { SetTechnologyVulnerabilityAlertsAiMutationOperation } from '../mutation/operations/set-technology-vulnerability-alerts.ai-mutation-operation';
import { UpdateTechnologyVersionsAiMutationOperation } from '../mutation/operations/update-technology-versions.ai-mutation-operation';
import { UpdateTaskAssigneeAiMutationOperation } from '../mutation/operations/update-task-assignee.ai-mutation-operation';
import { UpdateTaskStatusAiMutationOperation } from '../mutation/operations/update-task-status.ai-mutation-operation';

/**
 * The summaries of the preview cards, in the person's language (draft 126): the action while it
 * waits, then the card's status word and the action. English keeps its sentences.
 */

// presentPreview reads only the preview: the services it is built with are not needed here.
import { AdjustFundedEffortAiMutationOperation } from '../mutation/operations/adjust-funded-effort.ai-mutation-operation';
import { SetCostShareAiMutationOperation } from '../mutation/operations/set-cost-share.ai-mutation-operation';
import { AddCostItemAiMutationOperation } from '../mutation/operations/add-cost-item.ai-mutation-operation';
import { companyRemovalCardChanges, contentsCountText } from '../mutation/ai-company-removal-card';
import { Features } from '../../config/features';
const make = <T>(type: new (...args: any[]) => T): T => new (type as any)();

function preview(overrides: Partial<AiMutationPreview>): AiMutationPreview {
  return {
    id: 'preview-1',
    tool_name: 'create_task',
    status: 'pending',
    target_entity_type: 'tasks',
    target_entity_id: null,
    mutation_input: {},
    current_values: {},
    error_message: null,
    ...overrides,
  } as AiMutationPreview;
}

function summary(
  operation: { presentPreview(preview: AiMutationPreview, language?: AiWriteLanguage): { summary: string } },
  value: AiMutationPreview,
  language: AiWriteLanguage,
): string {
  return operation.presentPreview(value, language).summary;
}

function testTaskCreation() {
  const operation = make(CreateTaskAiMutationOperation);
  const pending = preview({
    mutation_input: {
      title: 'Migration',
      relation_type: 'project',
      relation_label: 'PRJ-5 - ERP',
      assignee_label: 'Anne Martin',
      priority_level: 'high',
    },
  });
  assert.equal(
    summary(operation, pending, 'en'),
    'Create task "Migration" on PRJ-5 - ERP. Assignee: Anne Martin. Priority: High.',
  );
  assert.equal(
    summary(operation, pending, 'fr'),
    'Création de la tâche « Migration » sur PRJ-5 - ERP. Responsable : Anne Martin. Priorité : Haute.',
  );
  assert.equal(
    summary(operation, pending, 'es'),
    'Creación de la tarea «Migration» en PRJ-5 - ERP. Asignado a: Anne Martin. Prioridad: Alta.',
  );
  assert.equal(
    summary(operation, preview({ mutation_input: { title: 'Note', relation_type: 'standalone' } }), 'de'),
    'Eigenständige Aufgabe „Note“ erstellen. Priorität: Mittel.',
  );
  const executed = preview({ ...pending, status: 'executed', current_values: { target_ref: 'T-45' } });
  assert.equal(summary(operation, executed, 'en'), 'Created T-45.');
  assert.equal(summary(operation, executed, 'fr'), 'Appliqué : création de la tâche T-45.');
  const rejected = preview({ ...pending, status: 'rejected' });
  assert.equal(summary(operation, rejected, 'en'), 'Task creation preview for "Migration" was rejected.');
  assert.equal(summary(operation, rejected, 'fr'), 'Rejeté : création de la tâche « Migration ».');
  assert.equal(summary(operation, rejected, 'es'), 'Rechazada: creación de la tarea «Migration».');
  // A failure shows its error, in the person's language when the backend wrote it (lot I2 of 26.11.9).
  const failed = preview({ ...pending, status: 'failed', error_message: 'Task type not found.' });
  assert.equal(summary(operation, failed, 'de'), 'Aufgabentyp nicht gefunden.');
  assert.equal(summary(operation, failed, 'en'), 'Task type not found.');
}

function testTaskStatusAndAssignee() {
  const status = make(UpdateTaskStatusAiMutationOperation);
  const change = preview({
    tool_name: 'update_task_status',
    mutation_input: { status: 'in_progress' },
    current_values: { target_ref: 'T-45', status: 'open' },
  });
  assert.equal(summary(status, change, 'en'), 'Update T-45 status from open to in progress.');
  assert.equal(summary(status, change, 'fr'), 'Changement de statut de T-45 (Ouvert → En cours).');
  assert.equal(summary(status, { ...change, status: 'rejected' } as AiMutationPreview, 'de'),
    'Abgelehnt: Status von T-45 ändern (Offen → In Bearbeitung).');

  const assignee = make(UpdateTaskAssigneeAiMutationOperation);
  const reassign = preview({
    tool_name: 'update_task_assignee',
    mutation_input: { assignee_label: 'Anne Martin' },
    current_values: { target_ref: 'T-45', assignee_label: null },
  });
  assert.equal(summary(assignee, reassign, 'fr'), "Changement d'assignation de T-45 (Non assigné → Anne Martin).");
}

/**
 * The English summary Kad reads, and the priority on the changes list, use the task screens'
 * label. The stored code `normal` is Medium; a preview with no priority is that default.
 * Blocker, High, Low and Optional keep their labels. Creating a task and importing a ticket share this.
 */
function testTaskPriorityScreenLabels() {
  const create = make(CreateTaskAiMutationOperation);
  const ticket = make(ImportGlpiTicketAiMutationOperation);
  const levels: Array<[string | null | undefined, string]> = [
    ['normal', 'Medium'],
    [undefined, 'Medium'],
    [null, 'Medium'],
    ['blocker', 'Blocker'],
    ['high', 'High'],
    ['low', 'Low'],
    ['optional', 'Optional'],
  ];

  for (const [priority, label] of levels) {
    for (const [operation, toolName] of [[create, 'create_task'], [ticket, 'import_glpi_ticket']] as const) {
      const shown = operation.presentPreview(preview({
        tool_name: toolName,
        mutation_input: {
          title: 'Check the printers',
          relation_type: 'standalone',
          ...(toolName === 'import_glpi_ticket' ? { glpi_ticket_id: '12' } : {}),
          ...(priority === undefined ? {} : { priority_level: priority }),
        },
      }), 'en');
      assert.match(shown.summary, new RegExp(`Priority: ${label}\\.`), `${toolName} ${String(priority)}`);
      assert.equal(shown.changes.priority.to, label, `${toolName} ${String(priority)}`);
    }
  }
}

function testTicketImport() {
  const operation = make(ImportGlpiTicketAiMutationOperation);
  const pending = preview({
    tool_name: 'import_glpi_ticket',
    mutation_input: {
      title: 'Printer down',
      relation_type: 'standalone',
      glpi_ticket_id: '12',
      priority_level: 'normal',
      glpi_followup_public_count: 2,
    },
  });
  assert.equal(
    summary(operation, pending, 'fr'),
    'Import du ticket GLPI n° 12 en tâche « Printer down ». Priorité : Moyenne. Suivis publics à importer en commentaires : 2.',
  );
}

function testDocumentCreation() {
  const operation = new CreateDocumentAiMutationOperation(make(AiDocumentMutationSupportService), null as any);
  const pending = preview({
    tool_name: 'create_document',
    target_entity_type: 'documents',
    mutation_input: { title: 'Plan de reprise', library_name: 'Procédures', status: 'draft' },
  });
  assert.equal(summary(operation, pending, 'en'), 'Create draft document "Plan de reprise" in Procédures.');
  assert.equal(summary(operation, pending, 'fr'), 'Création du document « Plan de reprise » dans Procédures.');
  const executed = preview({ ...pending, status: 'executed', current_values: { target_ref: 'DOC-178' } });
  assert.equal(summary(operation, executed, 'es'), 'Aplicada: creación del documento DOC-178.');
}

function testBusinessRecords() {
  const support = make(AiBusinessRecordMutationSupportService);
  const criticality = preview({
    tool_name: 'update_business_record',
    target_entity_type: 'applications',
    target_entity_id: 'app-1',
    mutation_input: {
      action: 'update',
      entity_type: 'applications',
      fields: { criticality: 'high' },
      display_values: { criticality: 'High' },
      field_labels: { criticality: 'Business criticality' },
    },
    current_values: { target_title: 'CheeseTrack', display_values: { criticality: 'Moderate' } },
  });
  assert.equal(summary(support, criticality, 'en'), 'Update application "CheeseTrack": Business criticality.');
  assert.equal(summary(support, criticality, 'fr'), "Modification de l'application « CheeseTrack ».");
  assert.equal(summary(support, { ...criticality, status: 'rejected' } as AiMutationPreview, 'es'),
    'Rechazada: modificación de la aplicación «CheeseTrack».');
  assert.equal(summary(support, { ...criticality, status: 'executed' } as AiMutationPreview, 'de'),
    'Angewendet: Anwendung „CheeseTrack“ ändern.');

  const masterData = make(AiMasterDataMutationSupportService);
  const supplier = preview({
    tool_name: 'create_master_data_record',
    target_entity_type: 'suppliers',
    mutation_input: { action: 'create', entity_type: 'suppliers', fields: { name: 'Acme' }, display_values: { name: 'Acme' } },
  });
  assert.equal(summary(masterData, supplier, 'fr'), 'Création du fournisseur « Acme ».');
}

function testIncidentPreviewsAndWarnings() {
  const support = make(AiBusinessRecordMutationSupportService);
  const createIncident = preview({
    tool_name: 'create_business_record',
    target_entity_type: 'incidents',
    mutation_input: {
      action: 'create',
      entity_type: 'incidents',
      fields: { title: 'Mail outage', severity: 'major', status: 'open' },
      display_values: { title: 'Mail outage', severity: 'major', status: 'open' },
      field_labels: { title: 'Title', severity: 'Severity', status: 'Status' },
    },
    current_values: { target_title: 'Mail outage' },
  });
  assert.equal(summary(support, createIncident, 'en'), 'Create incident "Mail outage".');
  assert.equal(summary(support, createIncident, 'fr'), "Création de l'incident « Mail outage ».");
  assert.equal(summary(support, createIncident, 'de'), 'Vorfall „Mail outage“ erstellen.');
  assert.equal(summary(support, createIncident, 'es'), 'Creación del incidente «Mail outage».');
  const created = support.presentPreview(createIncident, 'fr').changes;
  assert.equal(created.status.to, 'open', 'the card carries the status code, the frontend names it');
  assert.equal(created.severity.to, 'major', 'the card carries the severity code, the frontend names it');

  const closure = preview({
    tool_name: 'update_business_record',
    target_entity_type: 'incidents',
    target_entity_id: 'incident-1',
    mutation_input: {
      action: 'update',
      entity_type: 'incidents',
      fields: { status: 'closed' },
      display_values: { status: 'closed' },
      field_labels: { status: 'Status' },
      warnings: { closure: true },
    },
    current_values: { target_ref: 'INC-7', target_title: 'INC-7 - Mail outage', values: { status: 'open' }, display_values: { status: 'open' } },
  });
  const closed = support.presentPreview(closure, 'fr').changes;
  assert.equal(closed.status.from, 'open');
  assert.equal(closed.status.to, 'closed');
  assert.equal(closed.closure_warning.to, "Cette clôture fige l'incident : seul un administrateur pourra le rouvrir.");
  assert.equal(summary(support, closure, 'en'), 'Update incident "INC-7 - Mail outage": Status.');

  const lost = support.presentPreview({ ...closure, mutation_input: { ...closure.mutation_input, fields: { confidential: true }, display_values: { confidential: 'true' }, warnings: { lose_access: true } } } as AiMutationPreview, 'es').changes;
  assert.equal(lost.access_warning.to, 'Tras este cambio, solo los administradores del registro, el notificante y el responsable podrán abrirlo. Volverá al registro.');
  assert.equal(lost.access_warning.label, 'Access');
}

function testIncidentNoteAndLinkCards() {
  const note = make(AddIncidentNoteAiMutationOperation);
  const pendingNote = preview({
    tool_name: 'add_incident_note',
    target_entity_type: 'incidents',
    target_entity_id: 'incident-1',
    mutation_input: {
      content: 'Mail is back.\nFailover to the secondary site done.',
      occurred_at: '2026-10-28T14:00:00.000Z',
    },
    current_values: { target_ref: 'INC-7', target_title: 'INC-7 - Mail outage', status: 'open' },
  });
  assert.equal(summary(note, pendingNote, 'en'), 'Add a note to INC-7 - Mail outage.');
  assert.equal(summary(note, pendingNote, 'fr'), "Ajout d'une note à l'incident « INC-7 - Mail outage ».");
  assert.equal(summary(note, pendingNote, 'de'), 'Notiz zum Vorfall „INC-7 - Mail outage“ hinzufügen.');
  assert.equal(summary(note, pendingNote, 'es'), 'Adición de una nota al incidente «INC-7 - Mail outage».');
  const noteChanges = note.presentPreview(pendingNote, 'fr').changes;
  assert.equal(noteChanges.note.to, 'Mail is back.\nFailover to the secondary site done.');
  assert.equal(noteChanges.note.label, 'Note');
  assert.equal(noteChanges.occurred_at.to, '2026-10-28T14:00:00.000Z');
  assert.equal(noteChanges.occurred_at.label, "Date de l'événement");
  assert.equal(summary(note, { ...pendingNote, status: 'executed' } as AiMutationPreview, 'fr'), "Appliqué : ajout d'une note à l'incident « INC-7 - Mail outage ».");

  const links = make(UpdateIncidentLinksAiMutationOperation);
  const pendingLinks = preview({
    tool_name: 'update_incident_links',
    target_entity_type: 'incidents',
    target_entity_id: 'incident-1',
    mutation_input: {
      changes: {
        assets: {
          add: [{ id: 'asset-12', ref: 'AST-12', name: 'PAR-ESX-01', label: 'AST-12 - PAR-ESX-01' }],
          remove: [],
          already: [],
          absent: [],
        },
        applications: {
          add: [],
          remove: [{ id: 'app-2', ref: 'APP-2', name: 'Mail', label: 'APP-2 - Mail' }],
          already: [],
          absent: [],
        },
        technologies: {
          add: [],
          remove: [],
          already: [{ id: 'tec-3', ref: 'TEC-3', name: 'PostgreSQL', label: 'TEC-3 - PostgreSQL' }],
          absent: [],
        },
      },
    },
    current_values: { target_ref: 'INC-7', target_title: 'INC-7 - Mail outage', status: 'open' },
  });
  assert.equal(summary(links, pendingLinks, 'en'), 'Update the links of INC-7 - Mail outage.');
  assert.equal(summary(links, pendingLinks, 'fr'), "Modification des liens de l'incident « INC-7 - Mail outage ».");
  assert.equal(summary(links, pendingLinks, 'de'), 'Verknüpfungen des Vorfalls „INC-7 - Mail outage“ ändern.');
  assert.equal(summary(links, pendingLinks, 'es'), 'Modificación de los vínculos del incidente «INC-7 - Mail outage».');
  const linkChanges = links.presentPreview(pendingLinks, 'fr').changes;
  assert.equal(linkChanges.linked_assets.label, 'Actifs liés');
  assert.equal(linkChanges.linked_assets.to, '**Ajoutés**\n- AST-12 - PAR-ESX-01');
  assert.equal(linkChanges.linked_applications.to, '**Retirés**\n- APP-2 - Mail');
  assert.equal(linkChanges.linked_technologies.to, '**Déjà liés**\n- TEC-3 - PostgreSQL');
  assert.equal(summary(links, { ...pendingLinks, status: 'executed' } as AiMutationPreview, 'fr'), "Appliqué : modification des liens de l'incident « INC-7 - Mail outage ».");
  // A record's label is data: its Markdown characters never style the card.
  assert.equal(
    incidentLinkCardText('fr', {
      add: ['AST-12 - srv_*prod*'],
      remove: ['APP-2 - app_[old]'],
      already: [],
      absent: [],
    }),
    '**Ajoutés**\n- AST-12 - srv\\_\\*prod\\*\n\n**Retirés**\n- APP-2 - app\\_\\[old\\]',
  );
  // The backslash first, then the inline emphasis, then the characters that structure a line.
  const escaped = (label: string) => incidentLinkCardText('fr', { add: [label], remove: [], already: [], absent: [] });
  assert.equal(escaped('C:\\temp\\srv~old'), '**Ajoutés**\n- C:\\\\temp\\\\srv\\~old');
  assert.equal(escaped('> quoted'), '**Ajoutés**\n- \\> quoted');
  assert.equal(escaped('- nested'), '**Ajoutés**\n- \\- nested');
  assert.equal(escaped('+ plus'), '**Ajoutés**\n- \\+ plus');
  assert.equal(escaped('1. ordered'), '**Ajoutés**\n- 1\\. ordered');
  assert.equal(escaped('version 1.2'), '**Ajoutés**\n- version 1.2');
}

function testTechnologyLinkCards() {
  const operation = make(UpdateTechnologyLinksAiMutationOperation);
  const version16 = {
    id: 'version-16', label: '16', created: false,
    standard_support_end: '2028-11-09', extended_support_end: null,
  };
  const application = { id: 'app-36', ref: 'APP-36', name: 'CheeseTrack', label: 'APP-36 - CheeseTrack' };
  const server = { id: 'asset-12', ref: 'AST-12', name: 'srv-db-01', label: 'AST-12 - srv-db-01' };
  const empty = { add: [], remove: [], already: [], absent: [] };
  const pending = preview({
    tool_name: 'update_technology_links',
    target_entity_type: 'technologies',
    target_entity_id: 'tec-1',
    mutation_input: {
      technology_ref: 'TEC-1',
      technology_name: 'PostgreSQL',
      technology_label: 'TEC-1 - PostgreSQL',
      changes: {
        applications: {
          ...empty,
          add: [{ application, version: version16, servers: [{ server, install: true }] }],
          remove: [{ application: { id: 'app-2', ref: 'APP-2', name: 'Mail', label: 'APP-2 - Mail' }, version: null, allVersions: true, declarations: [] }],
        },
        servers: {
          ...empty,
          already: [{ server: { id: 'asset-13', ref: 'AST-13', name: 'srv-web-01', label: 'AST-13 - srv-web-01' }, version: null }],
        },
      },
    },
    current_values: { target_ref: 'TEC-1', target_title: 'TEC-1 - PostgreSQL' },
  });
  assert.equal(summary(operation, pending, 'en'), 'Update the links of TEC-1 - PostgreSQL.');
  assert.equal(summary(operation, pending, 'fr'), 'Modification des liens de « TEC-1 - PostgreSQL ».');
  assert.equal(summary(operation, pending, 'de'), 'Verknüpfungen von „TEC-1 - PostgreSQL“ ändern.');
  assert.equal(summary(operation, pending, 'es'), 'Modificación de los vínculos de «TEC-1 - PostgreSQL».');
  const changes = operation.presentPreview(pending, 'en').changes;
  assert.equal(
    changes.technology_applications.to,
    '**Added**\n- APP-36 - CheeseTrack: PostgreSQL 16 (existing, end of support 2028-11-09)'
    + '\n\n**Removed**\n- APP-2 - Mail',
    'the application card',
  );
  assert.equal(
    changes.technology_servers.to,
    '**Added**\n- AST-12 - srv-db-01: PostgreSQL 16 (existing, end of support 2028-11-09)'
    + '\n\n**Already equipped**\n- AST-13 - srv-web-01',
    'the server card',
  );
  assert.equal(summary(operation, { ...pending, status: 'executed' } as AiMutationPreview, 'fr'),
    'Appliqué : modification des liens de « TEC-1 - PostgreSQL ».');
  const undo = preview({
    ...pending,
    mutation_input: { ...(pending.mutation_input ?? {}), kept_versions: ['17'] },
  });
  assert.equal(
    operation.presentPreview(undo, 'fr').changes.technology_versions.to,
    "**Conservées**\n- nouvelle version 17, sans date de support (l'annulation retire les liens, pas la version)",
  );
}


/**
 * Lot 5: the people, web links and vulnerability alert cards, and their summaries in the four
 * languages. The headings agree with their subject in French and Spanish.
 */
function testTechnologyPeopleLinksAndAlertsCards() {
  const target = { target_ref: 'TEC-1', target_title: 'TEC-1 - PostgreSQL' };

  const people = make(UpdateTechnologyPeopleAiMutationOperation);
  const peoplePreview = preview({
    tool_name: 'update_technology_people',
    target_entity_type: 'technologies',
    target_entity_id: 'tec-1',
    mutation_input: {
      technology_ref: 'TEC-1',
      technology_name: 'PostgreSQL',
      technology_label: 'TEC-1 - PostgreSQL',
      owners: {
        add: [{ name: 'Paul Martin', owner_type: 'it' }],
        remove: [{ name: 'Anne Roux', owner_type: 'business' }],
        already: [{ name: 'Luc Martin', owner_type: 'it' }],
        absent: [{ name: 'Zoé Petit', owner_type: null }],
      },
      support_contacts: {
        add: [{ name: 'Oracle Support', role: 'Support' }],
        remove: [],
        already: [],
        absent: [],
      },
      touches_contacts: true,
    },
    current_values: target,
  });
  assert.equal(summary(people, peoplePreview, 'en'), 'Update the people of TEC-1 - PostgreSQL.');
  assert.equal(summary(people, peoplePreview, 'fr'), 'Modification des responsables et contacts de « TEC-1 - PostgreSQL ».');
  assert.equal(summary(people, peoplePreview, 'de'), 'Verantwortliche und Kontakte von „TEC-1 - PostgreSQL“ ändern.');
  assert.equal(summary(people, peoplePreview, 'es'), 'Modificación de los responsables y contactos de «TEC-1 - PostgreSQL».');
  const peopleChanges = people.presentPreview(peoplePreview, 'en').changes;
  assert.equal(
    peopleChanges.technology_owners.to,
    '**Added**\n- Paul Martin (IT owner)\n\n**Removed**\n- Anne Roux (business owner)'
    + '\n\n**Already owners**\n- Luc Martin (IT owner)\n\n**Not owners**\n- Zoé Petit',
  );
  assert.equal(
    people.presentPreview(peoplePreview, 'fr').changes.technology_support_contacts.to,
    '**Ajoutés**\n- Oracle Support (rôle : Support)',
  );
  const peopleUndo = preview({
    ...peoplePreview,
    mutation_input: {
      technology_ref: 'TEC-1', technology_label: 'TEC-1 - PostgreSQL', reverse_of: 'preview-0',
      owners_restore: [{ user_id: 'u-1', owner_type: 'it', name: 'Paul Martin' }],
      contacts_restore: [],
    },
  });
  assert.equal(
    people.presentPreview(peopleUndo, 'fr').changes.technology_owners.to,
    '**Responsables restaurés**\n- Paul Martin (responsable IT)',
  );

  const links = make(UpdateTechnologyWebLinksAiMutationOperation);
  const linksPreview = preview({
    tool_name: 'update_technology_web_links',
    target_entity_type: 'technologies',
    target_entity_id: 'tec-1',
    mutation_input: {
      technology_ref: 'TEC-1',
      technology_name: 'PostgreSQL',
      technology_label: 'TEC-1 - PostgreSQL',
      add: [{ url: 'https://example.com/runbook', description: 'Runbook' }],
      update: [{
        id: 'link-1',
        before: { id: 'link-1', url: 'https://example.com/old', description: null },
        url: 'https://example.com/new',
        description: 'Release notes',
        descriptionGiven: true,
      }],
      remove: [{ id: 'link-2', before: { id: 'link-2', url: 'https://example.com/gone', description: null } }],
      already: [],
      absent: ['https://example.com/missing'],
    },
    current_values: target,
  });
  assert.equal(summary(links, linksPreview, 'en'), 'Update the web links of TEC-1 - PostgreSQL.');
  assert.equal(summary(links, linksPreview, 'fr'), 'Modification des liens web de « TEC-1 - PostgreSQL ».');
  assert.equal(
    links.presentPreview(linksPreview, 'en').changes.technology_web_links.to,
    '**Added**\n- https://example.com/runbook (Runbook)'
    + '\n\n**Updated**\n- https://example.com/old → https://example.com/new (description: Release notes)'
    + '\n\n**Removed**\n- https://example.com/gone'
    + '\n\n**Not present**\n- https://example.com/missing',
  );
  assert.equal(
    links.presentPreview(linksPreview, 'fr').changes.technology_web_links.to,
    '**Ajoutés**\n- https://example.com/runbook (Runbook)'
    + '\n\n**Modifiés**\n- https://example.com/old → https://example.com/new (description : Release notes)'
    + '\n\n**Retirés**\n- https://example.com/gone'
    + '\n\n**Non présents**\n- https://example.com/missing',
  );

  const alerts = make(SetTechnologyVulnerabilityAlertsAiMutationOperation);
  const alertsPreview = preview({
    tool_name: 'set_technology_vulnerability_alerts',
    target_entity_type: 'technologies',
    target_entity_id: 'tec-1',
    mutation_input: {
      enabled: { from: true, to: false, cleared: ['14', '16'] },
      versions: [{ id: 'v-17', label: '17', from: null, to: false, propagated: ['17 SP1'] }],
    },
    current_values: target,
  });
  assert.equal(summary(alerts, alertsPreview, 'en'), 'Set the vulnerability alerts of TEC-1 - PostgreSQL.');
  assert.equal(summary(alerts, alertsPreview, 'fr'), 'Modification des alertes de vulnérabilité de « TEC-1 - PostgreSQL ».');
  assert.equal(
    alerts.presentPreview(alertsPreview, 'en').changes.technology_vulnerability_alerts.to,
    '- off'
    + '\n- 2 version exceptions will be cleared: 14, 16'
    + '\n\n**Versions**\n- 17: follows the technology → alerts off\n  - the service packs 17 SP1 follow base version 17',
  );
  assert.equal(
    alerts.presentPreview(alertsPreview, 'fr').changes.technology_vulnerability_alerts.to,
    '- désactivées'
    + '\n- 2 exceptions de version seront effacées : 14, 16'
    + '\n\n**Versions**\n- 17 : suit la technologie → alertes désactivées\n  - les service packs 17 SP1 suivent la version de base 17',
  );
  assert.equal(
    alerts.presentPreview({ ...alertsPreview, status: 'executed' } as AiMutationPreview, 'en').changes.technology_vulnerability_alerts.to,
    '- off'
    + '\n- 2 version exceptions cleared: 14, 16'
    + '\n\n**Versions**\n- 17: follows the technology → alerts off\n  - the service packs 17 SP1 follow base version 17',
  );
}

/** K1 (26.11.9): the card of a change in bulk of budget lines, in four languages, by filter and by references. */
function testBudgetLineBulkEditCards() {
  const operation = make(BulkUpdateBudgetLinesAiMutationOperation);
  const byFilter = preview({
    tool_name: 'bulk_update_budget_lines',
    target_entity_type: 'budget_lines',
    mutation_input: {
      field: 'cost_center',
      value_label: 'IT-01 · Informatique',
      filter_parts: [
        { key: 'supplier', op: 'in', values: ['Acme', 'Beta'] },
        { key: 'nature', op: 'in', values: ['opex'] },
        { key: 'product_name', op: 'contains', values: ['licence'] },
        { key: 'analytics:region', label: 'Région', op: 'not', values: ['Nord', null] },
      ],
      default_scope: true,
    },
    current_values: {
      values: {
        rows: 9, changes: 6, unchanged: 1, refused: { read_only: 1, account_chart: 1 },
        examples: [{ ref: 'BL-3', title: 'Office licences' }, { ref: 'BL-7', title: 'Support' }],
      },
    },
  });
  const card = (value: AiMutationPreview, language: AiWriteLanguage) => operation.presentPreview(value, language).changes.budget_line_bulk_edit.to ?? '';
  assert.equal(summary(operation, byFilter, 'en'), 'Change Cost center on 6 budget lines.');
  assert.equal(
    card(byFilter, 'en'),
    'Filter: Supplier "Acme", "Beta"; Type "OPEX"; Product name contains "licence"; Région except "Nord", (empty)'
    + '\n\nScope: enabled lines'
    + '\n\nCost center → IT-01 · Informatique'
    + "\n\n6 lines to change, 1 already has this value, 2 refused: Read only for you (1), Account outside the company's chart of accounts (1)"
    + '\n\n- BL-3 Office licences\n- BL-7 Support\n- and 4 more',
  );
  assert.equal(summary(operation, byFilter, 'fr'), 'Modification du champ « Centre de coûts » sur 6 lignes budgétaires.');
  assert.equal(
    card(byFilter, 'fr'),
    'Filtre : Fournisseur « Acme », « Beta » ; Type « OPEX » ; Nom du produit contient « licence » ; Région sauf « Nord », (vide)'
    + '\n\nPérimètre : lignes activées'
    + '\n\nCentre de coûts → IT-01 · Informatique'
    + '\n\n6 lignes à modifier, 1 a déjà cette valeur, 2 refusées : En lecture seule pour vous (1), Compte hors du plan comptable de la société (1)'
    + '\n\n- BL-3 Office licences\n- BL-7 Support\n- et 4 autres',
  );
  assert.equal(summary(operation, byFilter, 'de'), 'Feld „Kostenstelle“ in 6 Budgetzeilen ändern.');
  assert.match(card(byFilter, 'de'), /^Filter: Lieferant „Acme“, „Beta“; Typ „OPEX“; Produktname enthält „licence“; Région außer „Nord“, \(leer\)\n\nUmfang: aktivierte Zeilen\n\nKostenstelle → IT-01 · Informatique\n\n6 Zeilen zu ändern, 1 hat diesen Wert bereits, 2 abgelehnt: Für Sie nur lesbar \(1\)/);
  assert.equal(summary(operation, byFilter, 'es'), 'Modificación del campo «Centro de coste» en 6 líneas presupuestarias.');
  assert.match(card(byFilter, 'es'), /^Filtro: Proveedor «Acme», «Beta»; Tipo «OPEX»; Nombre del producto contiene «licence»; Région excepto «Nord», \(vacío\)\n\nAlcance: líneas activadas\n\nCentro de coste → IT-01 · Informatique\n\n6 líneas por modificar, 1 ya tiene este valor, 2 rechazadas: Solo lectura para usted \(1\)/);
  assert.equal(operation.presentPreview(byFilter, 'fr').changes.budget_line_bulk_edit.label, 'Modification en masse');
  assert.equal(operation.presentPreview(byFilter, 'fr').target.title, '6 lignes budgétaires');

  // By references, a status named (no scope line), a value emptied, run or build worded; then executed.
  const byRows = preview({
    tool_name: 'bulk_update_budget_lines',
    target_entity_type: 'budget_lines',
    mutation_input: { field: 'run_build', value_label: 'build', refs: ['BL-3', 'BL-7'] },
    current_values: { values: { rows: 2, changes: 2, unchanged: 0, refused: {}, examples: [{ ref: 'BL-3', title: 'Office licences' }, { ref: 'BL-7', title: 'Support' }] } },
  });
  assert.equal(card(byRows, 'fr'), 'Lignes choisies : BL-3, BL-7\n\nRun ou build → Build\n\n2 lignes à modifier\n\n- BL-3 Office licences\n- BL-7 Support');
  // A card by references is titled by them, up to three, so two such cards differ in the panel.
  assert.equal(operation.presentPreview(byRows, 'fr').target.title, 'Modification en masse : BL-3, BL-7');
  const fiveRows = preview({ ...byRows, mutation_input: { field: 'run_build', value_label: 'build', refs: ['BL-1', 'BL-2', 'BL-3', 'BL-4', 'BL-5'] } });
  const titles = (value: AiMutationPreview) => (['en', 'fr', 'de', 'es'] as const).map((language) => operation.presentPreview(value, language).target.title);
  assert.deepEqual(titles(fiveRows), [
    'Change in bulk: BL-1, BL-2, BL-3 and 2 more',
    'Modification en masse : BL-1, BL-2, BL-3 et 2 autres',
    'Massenänderung: BL-1, BL-2, BL-3 und 2 weitere',
    'Modificación masiva: BL-1, BL-2, BL-3 y 2 más',
  ]);
  // A closed value of the filter is quoted as any other value (run or build, in the four languages).
  const runFilter = preview({
    tool_name: 'bulk_update_budget_lines',
    target_entity_type: 'budget_lines',
    mutation_input: { field: 'run_build', value_label: 'build', filter_parts: [{ key: 'run_build', op: 'in', values: ['run'] }], default_scope: true },
    current_values: { values: { rows: 2, changes: 2, unchanged: 0, refused: {}, examples: [] } },
  });
  assert.deepEqual((['en', 'fr', 'de', 'es'] as const).map((language) => card(runFilter, language).split('\n\n')[0]), [
    'Filter: Run or build "Run"',
    'Filtre : Run ou build « Run »',
    'Filter: Run oder Build „Run“',
    'Filtro: Run o build «Run»',
  ]);
  const emptied = preview({
    tool_name: 'bulk_update_budget_lines',
    target_entity_type: 'budget_lines',
    status: 'executed',
    mutation_input: { field: 'dimension', dimension: 'Région', value_label: null, filter_parts: [{ key: 'status', op: 'in', values: ['disabled'] }], default_scope: false },
    current_values: { values: { rows: 1, changes: 1, unchanged: 0, refused: {}, examples: [] }, applied: { changed: 1, unchanged: 0, refused: {} } },
  });
  // Approved, the card no longer says what it would change: its summary says what changed.
  assert.equal(card(emptied, 'en'), 'Filter: Status "Disabled"\n\nRégion → Empty');
  assert.equal(summary(operation, emptied, 'en'), 'Région changed on 1 budget line.');
  assert.equal(summary(operation, emptied, 'fr'), 'Appliqué : modification du champ « Région » sur 1 ligne budgétaire.');
  // A list that changed since the card: the card's words in the person's language.
  const changed = preview({
    tool_name: 'bulk_update_budget_lines',
    target_entity_type: 'budget_lines',
    status: 'failed',
    error_message: 'The list changed since the count: count again.',
    mutation_input: { field: 'supplier', value_label: 'Acme', refs: ['BL-3'] },
    current_values: { values: { rows: 1, changes: 1, unchanged: 0, refused: {}, examples: [] } },
  });
  assert.equal(previewErrorText('fr', changed.error_message), 'La liste a changé depuis le comptage : demandez une nouvelle carte à Kad.');
  assert.equal(previewErrorText('fr', PREVIEW_BUDGET_OPERATION_RUNNING_MESSAGE), "Une autre opération budgétaire était en cours dans cet espace : rien n'a été modifié. Approuvez de nouveau une fois qu'elle est terminée.");
}

/** K1 (26.11.9): the card of a change in bulk of applications, in four languages, by filter and by references. */
function testApplicationBulkEditCards() {
  const operation = make(BulkUpdateApplicationsAiMutationOperation);
  const byFilter = preview({
    tool_name: 'bulk_update_applications',
    target_entity_type: 'applications',
    mutation_input: {
      field: 'criticality',
      value_words: { en: 'High', fr: 'Haute', de: 'Hoch', es: 'Alta' },
      filter_parts: [
        { key: 'supplier', op: 'in', values: ['Acme'] },
        { key: 'external_facing', op: 'in', values: ['true'] },
        { key: 'data_class', op: 'in', values: ['internal', null], words: { en: ['Internal', null], fr: ['Interne', null], de: ['Intern', null], es: ['Interna', null] } },
      ],
      default_scope: true,
    },
    current_values: {
      values: { rows: 4, changes: 3, unchanged: 1, refused: {}, examples: [{ ref: 'APP-1', title: 'Alpha' }, { ref: 'APP-4', title: 'Delta' }] },
    },
  });
  const card = (value: AiMutationPreview, language: AiWriteLanguage) => operation.presentPreview(value, language).changes.application_bulk_edit.to ?? '';
  assert.equal(summary(operation, byFilter, 'en'), 'Change Business criticality on 3 applications.');
  assert.equal(
    card(byFilter, 'en'),
    'Filter: Supplier "Acme"; External facing "Yes"; Data class "Internal", (empty)'
    + '\n\nScope: enabled applications, retired ones left out'
    + '\n\nBusiness criticality → High'
    + '\n\n3 applications to change, 1 already has this value'
    + '\n\n- APP-1 Alpha\n- APP-4 Delta\n- and 1 more',
  );
  assert.equal(summary(operation, byFilter, 'fr'), 'Modification du champ « Criticité business » sur 3 applications.');
  assert.equal(
    card(byFilter, 'fr'),
    'Filtre : Fournisseur « Acme » ; Exposition externe « Oui » ; Classification des données « Interne », (vide)'
    + '\n\nPérimètre : applications activées, hors retirées'
    + '\n\nCriticité business → Haute'
    + '\n\n3 applications à modifier, 1 a déjà cette valeur'
    + '\n\n- APP-1 Alpha\n- APP-4 Delta\n- et 1 autre',
  );
  assert.equal(summary(operation, byFilter, 'de'), 'Feld „Geschäftskritikalität“ in 3 Anwendungen ändern.');
  assert.match(card(byFilter, 'de'), /^Filter: Lieferant „Acme“; Extern zugänglich „Ja“; Datenklasse „Intern“, \(leer\)\n\nUmfang: aktivierte Anwendungen, ohne ausgemusterte\n\nGeschäftskritikalität → Hoch\n\n3 Anwendungen zu ändern/);
  assert.equal(summary(operation, byFilter, 'es'), 'Modificación del campo «Criticidad de negocio» en 3 aplicaciones.');
  assert.match(card(byFilter, 'es'), /^Filtro: Proveedor «Acme»; Acceso externo «Sí»; Clasificación de datos «Interna», \(vacío\)\n\nAlcance: aplicaciones activadas, sin las retiradas\n\nCriticidad de negocio → Alta\n\n3 aplicaciones por modificar/);
  assert.equal(operation.presentPreview(byFilter, 'fr').changes.application_bulk_edit.label, 'Modification en masse');
  assert.equal(operation.presentPreview(byFilter, 'fr').target.title, '3 applications');

  // The lifecycle named: the scope keeps the disabled ones out. Owners emptied; then executed, by references.
  const named = preview({
    tool_name: 'bulk_update_applications',
    target_entity_type: 'applications',
    mutation_input: {
      field: 'owners_it', value_words: null,
      filter_parts: [{ key: 'lifecycle', op: 'in', values: ['retired'], words: { en: ['Retired'], fr: ['Retirée'], de: ['Ausgemustert'], es: ['Retirada'] } }],
      default_scope: false,
    },
    current_values: { values: { rows: 1, changes: 1, unchanged: 0, refused: {}, examples: [{ ref: 'APP-3', title: 'Charlie' }] } },
  });
  assert.equal(card(named, 'fr'), 'Filtre : Cycle de vie « Retirée »\n\nPérimètre : applications activées\n\nResponsables IT → Vide\n\n1 application à modifier\n\n- APP-3 Charlie');
  const executed = preview({
    tool_name: 'bulk_update_applications',
    target_entity_type: 'applications',
    status: 'executed',
    mutation_input: { field: 'lifecycle', value_words: { en: 'Retired', fr: 'Retirée', de: 'Ausgemustert', es: 'Retirada' }, refs: ['APP-3', 'APP-7'] },
    current_values: { values: { rows: 2, changes: 2, unchanged: 0, refused: {}, examples: [] }, applied: { changed: 2, unchanged: 0, refused: {} } },
  });
  assert.equal(card(executed, 'en'), 'Chosen applications: APP-3, APP-7\n\nLifecycle → Retired');
  assert.equal(operation.presentPreview(executed, 'en').target.title, 'Change in bulk: APP-3, APP-7');
  assert.equal(operation.presentPreview(executed, 'fr').target.title, 'Modification en masse : APP-3, APP-7');
  assert.equal(summary(operation, executed, 'en'), 'Lifecycle changed on 2 applications.');
  assert.equal(summary(operation, executed, 'es'), 'Aplicada: modificación del campo «Ciclo de vida» en 2 aplicaciones.');
}

/** The card of a new interface instance (IF08f) and its refusals at the approval, in each language. */
function testInterfaceInstanceCards() {
  const operation = make(ChangeInterfaceInstancesAiMutationOperation);
  const end = (application: string, environment: string, name: string | null, companies: string[] | null, alone: boolean) =>
    ({ id: 'd', application, environment, name, companies, shared: false, alone });
  const card = {
    interface_ref: 'INT-31', interface_title: 'INT-31 - Stock', environment: 'qa', name: 'Recette',
    lifecycle: { code: 'active', label: 'Active' }, lifecycle_code: 'active', companies: [],
    bindings: [{ key: 'new:0', leg: 'extract', source: end('APP-1 - ERP', 'prod', 'Europe', null, false), target: end('APP-2 - Hub', 'prod', null, null, true),
      cross: false, outside: true }],
    peers: 1, same_name: false, confirm: true,
  };
  const pending = preview({ tool_name: 'change_interface_instances', target_entity_type: 'interfaces', current_values: { card } });
  assert.equal(summary(operation, pending, 'en'), 'Create the QA instance "Recette" of INT-31.');
  assert.equal(summary(operation, pending, 'fr'), "Création de l'instance QA « Recette » de INT-31.");
  assert.equal(operation.presentPreview(pending, 'en').changes.interface_instance.to,
    'New QA instance "Recette"\nLifecycle: Active.\n\nBindings:\n- Extract: APP-1 - ERP · Prod · Europe → APP-2 - Hub · Prod (outside the environment of the instance)'
    + '\n\nQA already has 1 instance: this one is told apart by its name.\n\nApproving confirms the environment gaps marked above.');
  assert.equal(String(operation.presentPreview(pending, 'de').changes.interface_instance.to).split('\n\n')[1],
    'Bindungen:\n- Extraktion: APP-1 - ERP · Prod · Europe → APP-2 - Hub · Prod (außerhalb der Umgebung der Instanz)');
  const failed = (refusal: Record<string, unknown>, message: string) => preview({ tool_name: 'change_interface_instances', status: 'failed',
    error_message: message, current_values: { card, interface_change_refusal: refusal } });
  const stale = failed({ kind: 'stale', differences: [{ key: 'new:0', before: ['prod', 'prod'], after: ['pre_prod', 'prod'] }] },
    'The interface changed since this card was prepared, so nothing was changed. Ask Kad for a new card.');
  assert.equal(operation.presentPreview(stale, 'es').errorMessage,
    'La interfaz ha cambiado desde que se preparó esta tarjeta, así que no se ha modificado nada. Pida a Kad una nueva tarjeta.'
    + '\n\nEntornos ahora:\n- Extracción: Pre-prod → Prod (antes Prod → Prod)');
  const right = failed({ kind: 'right' }, 'You no longer have the right to change interfaces, so nothing was changed.');
  assert.equal(summary(operation, right, 'fr'), "Vous n'avez plus le droit de modifier les interfaces : rien n'a été modifié.");
  const gone = failed({ kind: 'gone' }, 'The interface no longer allows this change, so nothing was changed.');
  assert.equal(summary(operation, gone, 'de'),
    'Die Schnittstelle lässt diese Änderung nicht mehr zu, daher wurde nichts geändert. Die Schnittstelle oder ihre Instanz existiert nicht mehr.');
}

/** The cards of the sharing gestures and a refusal at their approval, in each language. */
function testInterfaceSharingCards() {
  const operation = make(ChangeInterfaceSharingAiMutationOperation);
  const end = (application: string, environment: string) => ({ id: 'd', application, environment, name: null, companies: null, shared: false, alone: true });
  const base = { interface_id: 'i', leg_id: 'l', leg: 'extract', interface_ref: 'INT-4', interface_title: 'INT-4 - Stock', rights: { companies: false, connections: false } };
  const promote = preview({ tool_name: 'change_interface_sharing', target_entity_type: 'interfaces', current_values: { card: { ...base, action: 'promote_leg', name: 'ERP → Hub · Stock',
    facts: { legs: 1, leg_shared: null, confirm: false, definition: { name: 'ERP → Hub · Stock', middleware: 'Hub' }, middleware_id: 'h' } } } });
  assert.equal(summary(operation, promote, 'en'), 'Share the Extract leg of INT-4 as a half-interface.');
  assert.equal(summary(operation, promote, 'de'), 'Abschnitt Extraktion von INT-4 als Halbschnittstelle teilen.');
  assert.equal(operation.presentPreview(promote, 'fr').changes.interface_sharing.to, 'Tronçon : Extraction.\nNouvelle demi-interface : « ERP → Hub · Stock » (via Hub).'
    + "\n\nSes liaisons restent privées, avec leurs propres valeurs. Aucune valeur affichée ne change.\n\nKad ne peut pas annuler cette modification.");
  const attach = preview({ tool_name: 'change_interface_sharing', target_entity_type: 'interfaces', current_values: { card: { ...base, action: 'attach_binding', instance_id: 'p',
    binding_id: null, config_id: 'c', facts: { legs: 1, leg_shared: 's', confirm: true, binding: false, cells: 0, instance: { environment: 'qa', name: null },
      config: { name: 'Feed', source: end('APP-1 - ERP', 'prod'), target: end('APP-2 - Hub', 'prod'), status: { list: 'lifecycleStates', code: 'active', label: 'Active' } },
      differences: [], lost: [], links: { removed: { count: 0, names: null }, kept: { count: 0, names: null }, lost: { count: 0, names: null }, notes: false, serve: { count: 2, names: null } }, manual: 0, gaps: { cross: false, outside: true },
      others: { names: ['INT-5 - Orders'], total: 12 } } } } });
  assert.equal(operation.presentPreview(attach, 'es').changes.interface_sharing.to, 'Instancia: QA · Tramo Extracción.\nConfiguración compartida de «Feed»: APP-1 - ERP · Prod → APP-2 - Hub · Prod.'
    + '\n\nSe crea un enlace en este tramo, con los valores de esta configuración. Estado: Activo.\n\nVínculos de red de la configuración que ahora le sirven: 2'
    + '\n\nDiferencias de entorno: fuera del entorno de la instancia\n\nUsada también por: INT-5 - Orders, y 11 más\n\nLa aprobación confirma los cambios de arriba.'
    + '\n\nKad no puede deshacer este cambio.');
  const failed = preview({ tool_name: 'change_interface_sharing', status: 'failed', error_message: 'The interface no longer allows this change, so nothing was changed.',
    current_values: { ...attach.current_values, interface_change_refusal: { kind: 'shared_config_gone' } } });
  assert.equal(summary(operation, failed, 'de'),
    'Die Schnittstelle lässt diese Änderung nicht mehr zu, daher wurde nichts geändert. Die gemeinsame Konfiguration existiert nicht mehr: Bereiten Sie die Karte erneut vor.');
  // Making a leg independent: its values kept, its bindings that leave their configuration, the links copied, what stays shared.
  const detach = preview({ tool_name: 'change_interface_sharing', target_entity_type: 'interfaces', current_values: { card: { ...base, action: 'detach_leg',
    facts: { legs: 1, leg_shared: 's', confirm: false, definition: { name: 'Feed', middleware: 'Hub' }, others: { names: [], total: 0 },
      kept: [{ field: 'data_format', value: { label: 'JSON' } }],
      leaving: [{ instance: { environment: 'prod', name: 'Main' }, source: end('APP-1 - ERP', 'prod'), target: end('APP-2 - Hub', 'prod'), status: { label: 'Live' }, links: { count: 1, names: null } }],
      copied: { count: 1, names: null }, sharing: { configs_kept: [], configs_unused: [{ name: 'Feed', environment: 'prod' }], legs_unused: ['Feed'] } } } } });
  assert.equal(summary(operation, detach, 'fr'), 'Indépendance du tronçon Extraction de INT-4.');
  assert.equal(operation.presentPreview(detach, 'fr').changes.interface_sharing.to, 'Tronçon : Extraction.\nDemi-interface : « Feed » (via Hub).'
    + '\n\nLe tronçon quitte la demi-interface et garde ses valeurs actuelles comme les siennes :\n- Format de données : JSON'
    + '\n\nLiaisons de ce tronçon qui quittent leur configuration partagée et en gardent les valeurs :\n- Prod « Main » : APP-1 - ERP · Prod → APP-2 - Hub · Prod (Statut : Live; 1 lien réseau recopié)'
    + '\n\nLiens réseau recopiés sur ces liaisons comme les leurs, notes comprises : 1'
    + '\n\n- Configurations partagées qui restent sans usage (conservées) : Feed (Prod)\n- Demi-interfaces qui restent sans interface (conservées) : Feed'
    + '\n\nKad ne peut pas annuler cette modification.');
  assert.match(String(operation.presentPreview(detach, 'de').changes.interface_sharing.to), /^Abschnitt: Extraktion\.\nHalbschnittstelle: „Feed“ \(über Hub\)\./);
  assert.match(String(operation.presentPreview(detach, 'es').changes.interface_sharing.to), /\n\nKad no puede deshacer este cambio\.$/);
  // A leg without a binding on a configuration: said so.
  const card = (detach.current_values as { card: { facts: Record<string, unknown> } }).card;
  const alone = preview({ ...detach, current_values: { card: { ...card, facts: { ...card.facts, leaving: [], copied: { count: 0, names: null },
    sharing: { configs_kept: [], configs_unused: [], legs_unused: [] } } } } });
  assert.match(String(operation.presentPreview(alone, 'fr').changes.interface_sharing.to),
    /\n\nAucune liaison de ce tronçon n'emploie de configuration partagée\.\n\nKad ne peut pas annuler cette modification\.$/);
  // Making a binding independent of a configuration without a network link, in each language.
  const binding = preview({ tool_name: 'change_interface_sharing', target_entity_type: 'interfaces', current_values: { card: { ...base, action: 'detach_binding', instance_id: 'p', binding_id: 'b',
    facts: { legs: 1, leg_shared: 's', confirm: false, instance: { environment: 'prod', name: 'Main' }, others: { names: ['INT-5 - Orders'], total: 1 },
      config: { name: 'Feed', source: end('APP-1 - ERP', 'prod'), target: end('APP-2 - Hub', 'prod'), status: null },
      kept: [{ field: 'source_endpoint', value: { label: 'sftp://k' } }], leaving: [], copied: { count: 0, names: null },
      sharing: { configs_kept: [{ name: 'Feed', environment: 'prod', usages: 1 }], configs_unused: [], legs_unused: [] } } } } });
  assert.equal(summary(operation, binding, 'fr'), "Indépendance de la liaison Extraction de l'instance Prod « Main » de INT-4.");
  assert.equal(operation.presentPreview(binding, 'fr').changes.interface_sharing.to, 'Instance : Prod « Main » · Tronçon Extraction.'
    + '\nConfiguration partagée de « Feed » : APP-1 - ERP · Prod → APP-2 - Hub · Prod.'
    + '\n\nLa liaison quitte la configuration partagée et garde ses valeurs comme les siennes :\n- Point de terminaison source : sftp://k'
    + "\n\nLa configuration n'a aucun lien réseau : la liaison n'en a pas non plus."
    + '\n\n- Configurations partagées qui perdent un usage (conservées) : Feed (Prod, 1 usage restant)'
    + '\n\nToujours employée par : INT-5 - Orders\n\nKad ne peut pas annuler cette modification.');
  assert.match(String(operation.presentPreview(binding, 'de').changes.interface_sharing.to),
    /^Instanz: Prod „Main“ · Abschnitt Extraktion\.\n.+\n\nDie Bindung verlässt die gemeinsame Konfiguration .+\n- Quellendpunkt: sftp:\/\/k\n\nDie Konfiguration hat keine Netzwerkverknüpfung: die Bindung auch nicht\.\n\n.+\n\nWeiter genutzt von: INT-5 - Orders\n\n/);
  assert.match(String(operation.presentPreview(binding, 'es').changes.interface_sharing.to),
    /\n\nLa configuración no tiene vínculos de red: el enlace tampoco\.\n\n- Configuraciones compartidas que pierden un uso \(se conservan\): Feed \(Prod, 1 uso restante\)\n\nUsada todavía por: INT-5 - Orders\n\nKad no puede deshacer este cambio\.$/);
}

/** The cards of a half-interface created, changed for all or deleted, and a refusal at their approval, in each language. */
function testInterfaceSharedDefinitionCards() {
  const operation = make(ChangeInterfaceSharedDefinitionAiMutationOperation);
  const end = (application: string, environment: string) => ({ id: 'd', application, environment, name: null, companies: null, shared: false, alone: true });
  const definition = { name: 'Feed', leg: 'extract', application: 'APP-1 - ERP', middleware: 'APP-2 - Hub', values: [] };
  const base = { middleware_id: 'm', middleware_ref: 'APP-2', middleware_title: 'APP-2 - Hub', rights: { companies: false, connections: true }, values: {} };
  const unused = { interfaces: 0, instances: 0, environments: 0, names: [] };
  const format = (code: string, label: string) => ({ list: 'interfaceFormats', code, label });
  const create = preview({ tool_name: 'change_interface_shared_definition', target_entity_type: 'applications', current_values: { card: { ...base, action: 'create_shared_leg',
    facts: { definition: { ...definition, values: [{ field: 'data_format', value: format('json', 'JSON') }, { field: 'job_name', value: { label: 'nightly' } }] },
      scope: unused, confirm: false } } } });
  assert.equal(summary(operation, create, 'en'), 'Create the half-interface "Feed" through APP-2.');
  assert.equal(summary(operation, create, 'fr'), 'Création de la demi-interface « Feed » via APP-2.');
  assert.equal(operation.presentPreview(create, 'fr').changes.interface_shared_definition.to,
    'Employée par aucune interface.\nNouvelle demi-interface : « Feed » (Extraction, APP-1 - ERP via APP-2 - Hub).'
    + '\n\nSes valeurs :\n- Format de données : JSON\n- Nom du job : nightly'
    + "\n\nLa créer ne rattache rien : un tronçon d'interface l'emploie une fois rattaché à elle (« Réutiliser une demi-interface » dans l'onglet Environnements de l'interface)."
    + '\n\nKad ne peut pas annuler cette modification.');
  assert.match(String(operation.presentPreview(create, 'de').changes.interface_shared_definition.to),
    /^Von keiner Schnittstelle genutzt\.\nNeue Halbschnittstelle: „Feed“ \(Extraktion, APP-1 - ERP über APP-2 - Hub\)\.\n\nIhre Werte:\n- Datenformat: JSON\n/);
  assert.match(String(operation.presentPreview(create, 'es').changes.interface_shared_definition.to),
    /^No la usa ninguna interfaz\.\nNueva media interfaz: «Feed» \(Extracción, APP-1 - ERP mediante APP-2 - Hub\)\.\n\nSus valores:\n- Formato de datos: JSON\n- Nombre del job: nightly\n\nCrearla no vincula nada: /);
  // Changed for all: the scope first (ten interfaces named, the rest counted), then each value before and after.
  const names = Array.from({ length: 10 }, (_, i) => `INT-${i + 1} - Flow ${i + 1}`);
  const update = preview({ tool_name: 'change_interface_shared_definition', target_entity_type: 'applications', current_values: { card: { ...base, action: 'update_shared_leg',
    facts: { definition, scope: { interfaces: 12, instances: 1, environments: 1, names }, confirm: true,
      differences: [{ field: 'name', before: { label: 'Feed' }, after: { label: 'Stream' } }, { field: 'data_format', before: format('json', 'JSON'), after: format('xml', 'XML') }] } } } });
  assert.equal(operation.presentPreview(update, 'fr').changes.interface_shared_definition.to,
    `Employée par 12 interfaces, 1 instance dans 1 environnement : ${names.join(', ')}, et 2 autres.\nDemi-interface : « Feed » (Extraction, APP-1 - ERP via APP-2 - Hub).`
    + "\n\nModifications pour toutes les interfaces qui l'emploient :\n- Nom : Feed → Stream\n- Format de données : JSON → XML"
    + "\n\nL'approbation confirme les changements ci-dessus.\n\nKad ne peut pas annuler cette modification.");
  assert.equal(summary(operation, update, 'de'), 'Halbschnittstelle „Feed“ über APP-2 für alle Schnittstellen ändern, die sie nutzen.');
  assert.match(String(operation.presentPreview(update, 'de').changes.interface_shared_definition.to),
    /^Genutzt von 12 Schnittstellen, 1 Instanz in 1 Umgebung: INT-1 - Flow 1, .+, INT-10 - Flow 10, und 2 weitere\.\n.+\n\nÄnderungen für alle Schnittstellen, die sie nutzen:\n- Name: Feed → Stream\n- Datenformat: JSON → XML\n\n/);
  assert.match(String(operation.presentPreview(update, 'es').changes.interface_shared_definition.to),
    /^Usada por 12 interfaces, 1 instancia en 1 entorno: .+, y 2 más\.\n.+\n\nCambios para todas las interfaces que la usan:\n- Nombre: Feed → Stream\n/);
  // Deleted: its configurations, their links (named for an Infrastructure reader) and the connections back to manual risk.
  const remove = preview({ tool_name: 'change_interface_shared_definition', target_entity_type: 'applications', current_values: { card: { ...base, action: 'delete_shared_leg',
    facts: { definition, scope: unused, confirm: true, configs: { total: 1, rows: [{ source: end('APP-1 - ERP', 'prod'), target: end('APP-2 - Hub', 'prod') }] },
      links: { count: 1, names: ['CON-1 - Bus'] }, manual: 1 } } } });
  assert.equal(operation.presentPreview(remove, 'fr').changes.interface_shared_definition.to,
    'Employée par aucune interface.\nDemi-interface supprimée : « Feed » (Extraction, APP-1 - ERP via APP-2 - Hub).'
    + '\n\nConfigurations partagées sans usage supprimées avec elle : 1\n- APP-1 - ERP · Prod → APP-2 - Hub · Prod'
    + '\n\nLiens réseau de ces configurations supprimés : 1 (CON-1 - Bus)\n\nConnexions qui ne sont plus liées à une interface, de nouveau en risque manuel : 1'
    + "\n\nL'approbation confirme les changements ci-dessus.\n\nKad ne peut pas annuler cette modification.");
  assert.equal(summary(operation, remove, 'es'), 'Eliminación de la media interfaz «Feed» mediante APP-2.');
  assert.match(String(operation.presentPreview(remove, 'de').changes.interface_shared_definition.to),
    /\n\nUngenutzte gemeinsame Konfigurationen, die mit ihr gelöscht werden: 1\n- .+\n\nGelöschte Netzwerkverknüpfungen dieser Konfigurationen: 1 \(CON-1 - Bus\)\n\n/);
  const failed = preview({ ...remove, status: 'failed', error_message: 'The interface no longer allows this change, so nothing was changed.',
    current_values: { ...remove.current_values, interface_change_refusal: { kind: 'shared_leg_in_use' } } });
  assert.equal(summary(operation, failed, 'es'),
    'La interfaz ya no permite este cambio, así que no se ha modificado nada. Ahora hay interfaces que usan esta media interfaz: independice primero sus tramos.');
}

/** The cards of a route change: the applications only (nothing removed), a new route type (what goes, what stays, the rules), a refusal; in each language. */
function testInterfaceRouteCards() {
  const operation = make(ChangeInterfaceRouteAiMutationOperation);
  const end = (application: string, environment: string) => ({ id: 'd', application, environment, name: null, companies: null, shared: false, alone: true });
  const empty = { instances: { total: 0, rows: [] }, bindings: { total: 0, rows: [] }, links: 0, unlinked: { count: 0, names: null }, manual: 0,
    kept: { definitions: [], configs: [] }, legs: [], moved: { total: 0, rows: [] }, removed: { total: 0, rows: [] } };
  const card = (facts: Record<string, unknown>) => preview({ tool_name: 'change_interface_route', target_entity_type: 'interfaces', current_values: { card: {
    interface_ref: 'INT-4', interface_title: 'INT-4 - Stock', command: {}, rights: { companies: false, connections: true }, facts: { interface: 'INT-4 - Stock', ...empty, ...facts } } } });
  const apps = card({ changed: false, confirm: false, fields: [{ field: 'target', before: ['APP-3 - Warehouse'], after: ['APP-7 - Store'] },
    { field: 'middleware', before: ['APP-2 - Hub'], after: [] }] });
  assert.equal(summary(operation, apps, 'en'), 'Change the route of INT-4.');
  assert.equal(operation.presentPreview(apps, 'en').changes.interface_route.to, 'Target application: APP-3 - Warehouse → APP-7 - Store.\n'
    + 'Middleware applications: APP-2 - Hub → none.\n\nNothing is removed: the instances and their bindings stay.\n\nKad cannot undo this change.');
  assert.equal(summary(operation, apps, 'fr'), 'Changement de la route de INT-4.');
  assert.equal(operation.presentPreview(apps, 'fr').changes.interface_route.label, 'Route de l’interface');
  assert.equal(operation.presentPreview(apps, 'fr').changes.interface_route.to, 'Application cible : APP-3 - Warehouse → APP-7 - Store.\n'
    + "Applications middleware : APP-2 - Hub → aucune.\n\nRien n'est supprimé : les instances et leurs liaisons restent.\n\nKad ne peut pas annuler cette modification.");
  const route = card({ changed: true, confirm: true, fields: [{ field: 'route', before: ['via_middleware'], after: ['direct'] }],
    instances: { total: 2, rows: [{ environment: 'prod', name: null }, { environment: 'qa', name: 'North' }] },
    bindings: { total: 21, rows: [{ instance: { environment: 'prod', name: null }, leg: 'extract', source: end('APP-1 - ERP', 'prod'), target: end('APP-2 - Hub', 'prod') }] },
    links: 1, unlinked: { count: 1, names: ['CON-1 - Bus'] }, manual: 1, kept: { definitions: ['ERP feed'], configs: ['Hub out'] }, legs: ['direct'],
    moved: { total: 30, rows: [{ title: 'Codes', from: 'extract', to: 'direct' }] }, removed: { total: 2, rows: [{ title: '', from: 'extract' }, { title: 'Dates', from: 'load' }] } });
  assert.equal(operation.presentPreview(route, 'fr').changes.interface_route.to, 'Type de route : Via middleware → Direct.'
    + '\n\nInstances supprimées : 2\n- Prod\n- QA « North »'
    + '\n\nLiaisons supprimées : 21\n- Prod : Extraction : APP-1 - ERP · Prod → APP-2 - Hub · Prod\n- et 20 autres'
    + '\n\nLiens réseau privés de ces liaisons supprimés : 1.'
    + "\n\nConnexions réseau qui n'ont plus aucun lien d'interface : 1 (CON-1 - Bus)."
    + '\n\nConnexions qui ne sont plus liées à une interface, de nouveau en risque manuel : 1.'
    + '\n\nÉléments partagés conservés : demi-interface « ERP feed », configuration partagée de « Hub out ».'
    + '\n\nLes tronçons actuels, avec leur type de déclencheur, leur modèle, leur format et leur nom de job, sont remplacés par les tronçons de la nouvelle route : Direct.'
    + '\n\nRègles de mappage déplacées vers un tronçon de la nouvelle route : 30\n- « Codes » (Extraction) → Direct\n- et 29 autres'
    + '\n\nRègles de mappage supprimées : 2\n- règle de mappage sans titre (Extraction)\n- « Dates » (Chargement)'
    + "\n\nL'approbation confirme les changements ci-dessus.\n\nKad ne peut pas annuler cette modification.");
  assert.match(String(operation.presentPreview(route, 'de').changes.interface_route.to), /^Routentyp: Über Middleware → Direkt\.\n\nEntfernte Instanzen: 2\n- Prod\n- QA „North“\n\nEntfernte Bindungen: 21\n- Prod: Extraktion: .+\n- und 20 weitere\n\n.+\n\nGemeinsame Elemente bleiben erhalten: Halbschnittstelle „ERP feed“, gemeinsame Konfiguration von „Hub out“\.\n\n.+Zuordnungsregeln, verschoben auf einen Abschnitt der neuen Route: 30\n- „Codes“ \(Extraktion\) → Direkt\n- und 29 weitere\n\nEntfernte Zuordnungsregeln: 2\n- Zuordnungsregel ohne Titel \(Extraktion\)\n- „Dates“ \(Laden\)\n\n.+\n\nKad kann diese Änderung nicht rückgängig machen\.$/s);
  assert.match(String(operation.presentPreview(route, 'es').changes.interface_route.to), /^Tipo de ruta: Vía middleware → Directo\.\n\nInstancias eliminadas: 2\n.+Elementos compartidos conservados: media interfaz «ERP feed», configuración compartida de «Hub out»\.\n\n.+Reglas de mapeo eliminadas: 2\n- regla de mapeo sin título \(Extracción\)\n- «Dates» \(Carga\)\n\n/s);
  assert.equal(summary(operation, route, 'es'), 'Cambio de la ruta de INT-4.');
  const failed = preview({ ...route, status: 'failed', error_message: 'The interface no longer allows this change, so nothing was changed.',
    current_values: { ...route.current_values, interface_change_refusal: { kind: 'company_outside' } } });
  assert.equal(summary(operation, failed, 'de'), 'Die Schnittstelle lässt diese Änderung nicht mehr zu, daher wurde nichts geändert. Ein Unternehmen, auf das die '
    + 'Schnittstelle beschränkt ist, gehört weder zur neuen Quelle noch zum neuen Ziel: Entfernen Sie es zuerst aus den Unternehmen der Schnittstelle.');
}

/** The cards of a shared configuration created, changed for all, deleted, and of one of its network links added or removed, in each language. */
function testInterfaceSharedConfigCards() {
  const operation = make(ChangeInterfaceSharedDefinitionAiMutationOperation);
  const end = (application: string, environment: string) => ({ id: 'd', application, environment, name: null, companies: null, shared: false, alone: true });
  const definition = { name: 'Feed', leg: 'extract', application: 'APP-1 - ERP', middleware: 'APP-2 - Hub', values: [] };
  const base = { middleware_id: 'm', middleware_ref: 'APP-2', middleware_title: 'APP-2 - Hub', rights: { companies: false, connections: true }, values: {} };
  const unused = { interfaces: 0, instances: 0, environments: 0, names: [] };
  const scope = { interfaces: 2, instances: 3, environments: 1, names: ['INT-4 - Orders', 'INT-5 - Stock'], bindings: [1, 2] };
  const card = (action: string, facts: Record<string, unknown>) => preview({ tool_name: 'change_interface_shared_definition', target_entity_type: 'applications',
    current_values: { card: { ...base, action, facts: { definition, scope, confirm: true, config: { source: end('APP-1 - ERP', 'prod'), target: end('APP-2 - Hub', 'prod') }, ...facts } } } });
  const text = (card: ReturnType<typeof preview>, language: 'fr' | 'de' | 'es') => String(operation.presentPreview(card, language).changes.interface_shared_definition.to);
  const head = '\nConfiguration partagée : APP-1 - ERP · Prod → APP-2 - Hub · Prod.\nDemi-interface : « Feed » (Extraction, APP-1 - ERP via APP-2 - Hub).';
  const tail = "\n\nL'approbation confirme les changements ci-dessus.\n\nKad ne peut pas annuler cette modification.";
  const used = 'Employée par 2 interfaces, 3 instances dans 1 environnement : INT-4 - Orders (1 liaison), INT-5 - Stock (2 liaisons).';

  const create = card('create_shared_config', { scope: unused, confirm: false, definition: { ...definition, values: [{ field: 'source_endpoint', value: { label: 'sftp://erp' } }] } });
  assert.equal(summary(operation, create, 'fr'), "Création d'une configuration partagée de la demi-interface « Feed » via APP-2.");
  assert.equal(text(create, 'fr'), `Employée par aucune interface.${head.replace('Configuration partagée', 'Nouvelle configuration partagée')}\n\nSes valeurs :\n`
    + "- Point de terminaison source : sftp://erp\n\nLa créer ne rattache rien : une liaison l'emploie une fois rattachée à elle (« Utiliser une configuration partagée » "
    + "dans l'onglet Environnements de l'interface).\n\nKad ne peut pas annuler cette modification.");
  assert.match(text(create, 'de'), /^Von keiner Schnittstelle genutzt\.\nNeue gemeinsame Konfiguration: .+\n.+\n\nIhre Werte:\n- Quellendpunkt: sftp:\/\/erp\n\nDas Anlegen ordnet nichts zu: /);
  assert.match(text(create, 'es'), /^No la usa ninguna interfaz\.\nNueva configuración compartida: .+\n.+\n\nSus valores:\n- Punto de conexión de origen: sftp:\/\/erp\n\nCrearla no vincula nada: /);

  // A replacement: each interface with its bindings, the deployment before and after, the instances with a gap, the links to check.
  const update = card('update_shared_config', { check: 1,
    differences: [{ field: 'source_instance_id', before: { end: end('APP-1 - ERP', 'prod') }, after: { end: end('APP-1 - ERP', 'qa') } }],
    gaps: { total: 1, rows: [{ interface: 'INT-4 - Orders', title: { environment: 'prod', name: null }, cross: true, outside: true }] } });
  assert.equal(text(update, 'fr'), `${used}${head}\n\nModifications pour toutes les interfaces qui l'emploient :\n- Déploiement source : APP-1 - ERP · Prod → APP-1 - ERP · QA`
    + "\n\nÉcarts d'environnement des instances qui l'emploient : 1\n- INT-4 - Orders · Prod : entre environnements, hors du rattachement de l'instance"
    + `\n\nLiens réseau qui restent sur la configuration, à vérifier : 1${tail}`);
  assert.equal(summary(operation, update, 'de'), 'Gemeinsame Konfiguration der Halbschnittstelle „Feed“ über APP-2 für alle Schnittstellen ändern, die sie nutzen.');
  assert.match(text(update, 'de'), new RegExp('^Genutzt von 2 Schnittstellen, 3 Instanzen in 1 Umgebung: INT-4 - Orders \\(1 Bindung\\), INT-5 - Stock \\(2 Bindungen\\)\\.\\nGemeinsame Konfiguration: .+\\n.+\\n\\n'
      + 'Änderungen für alle Schnittstellen, die sie nutzen:\\n- Quellbereitstellung: .+\\n\\nUmgebungsabweichungen der Instanzen, die sie nutzen: 1\\n'
      + '- INT-4 - Orders · Prod: zwischen Umgebungen, außerhalb der Umgebung der Instanz\\n\\nNetzwerkverknüpfungen, die an der Konfiguration bleiben, zu prüfen: 1\\n\\n'));
  assert.match(text(update, 'es'), /^Usada por 2 interfaces, 3 instancias en 1 entorno: INT-4 - Orders \(1 enlace\), INT-5 - Stock \(2 enlaces\)\.\n.+\n.+\n\nCambios para todas las interfaces que la usan:\n- Despliegue de origen: .+\n\nDiferencias de entorno de las instancias que la usan: 1\n/);

  const remove = card('delete_shared_config', { scope: unused, links: { count: 1, names: ['CON-1 - Bus'] }, manual: 1 });
  assert.equal(text(remove, 'fr'), `Employée par aucune interface.${head.replace('Configuration partagée', 'Configuration partagée supprimée')}\n\nLiens réseau supprimés avec elle : 1 (CON-1 - Bus)`
    + `\n\nConnexions qui ne sont plus liées à une interface, de nouveau en risque manuel : 1${tail}`);
  assert.match(text(remove, 'de'), /\nGelöschte gemeinsame Konfiguration: .+\n.+\n\nMit ihr gelöschte Netzwerkverknüpfungen: 1 \(CON-1 - Bus\)\n\n/);

  const link = card('create_shared_link', { link: { name: 'CON-2 - Edge', notes: 'Daily' }, risk: ['manual', 'derived'] });
  assert.equal(summary(operation, link, 'fr'), "Ajout d'un lien réseau à une configuration partagée de la demi-interface « Feed » via APP-2.");
  assert.equal(text(link, 'fr'), `${used}${head}\n\nLien réseau ajouté pour toutes les liaisons qui l'emploient : CON-2 - Edge.\n\nNotes : Daily.`
    + `\n\nMode de risque de la connexion : Manuel → Dérivé.${tail}`);
  assert.match(text(link, 'es'), /\n\nVínculo de red añadido para todos los enlaces que la usan: CON-2 - Edge\.\n\nNotas: Daily\.\n\nModo de riesgo de la conexión: Manual → Derivado\.\n\n/);
  const unlink = card('delete_shared_link', { link: { name: 'CON-2 - Edge', notes: 'Daily' }, risk: ['derived', 'manual'] });
  assert.match(text(unlink, 'de'), /\n\nNetzwerkverknüpfung, entfernt für alle Bindungen, die sie nutzen: CON-2 - Edge\.\n\nIhre Notizen werden nicht übernommen\.\n\nRisikomodus der Verbindung: Abgeleitet → Manuell\.\n\n/);
  assert.match(text(unlink, 'fr'), /\n\nLien réseau retiré pour toutes les liaisons qui l'emploient : CON-2 - Edge\.\n\nSes notes ne sont pas reprises\.\n\nMode de risque de la connexion : Dérivé → Manuel\.\n\n/);
  // A configuration no binding uses: the link serves none yet.
  const alone = card('delete_shared_link', { scope: unused, confirm: false, link: { name: 'CON-2 - Edge', notes: null }, risk: null });
  assert.match(text(alone, 'fr'), /\n\nLien réseau retiré : CON-2 - Edge\.\n\nKad ne peut pas annuler cette modification\.$/);
  assert.match(text(alone, 'es'), /\n\nVínculo de red retirado: CON-2 - Edge\.\n\n/);
  assert.match(text(alone, 'de'), /\n\nNetzwerkverknüpfung entfernt: CON-2 - Edge\.\n\n/);
  assert.equal(summary(operation, preview({ ...create, status: 'rejected' }), 'en'), 'Change of the shared configuration rejected.');
  assert.equal(summary(operation, preview({ ...create, status: 'failed', error_message: null }), 'en'), 'Change of the shared configuration failed.');
  const failed = preview({ ...create, status: 'failed', error_message: 'The interface no longer allows this change, so nothing was changed.',
    current_values: { ...create.current_values, interface_change_refusal: { kind: 'shared_config_taken' } } });
  assert.equal(summary(operation, failed, 'es'), 'La interfaz ya no permite este cambio, así que no se ha modificado nada. '
    + 'Otra configuración compartida de esta media interfaz usa ahora estos dos despliegues: modifíquela, o elija otros despliegues.');
}

function testVulnerabilityStateCards() {
  const operation = make(ChangeVulnerabilityStateAiMutationOperation);
  const example = (cve: string, version: string | null) => ({ cve_id: cve, technology: 'TEC-3', technology_name: 'PostgreSQL', version });
  const handled = preview({
    tool_name: 'change_vulnerability_state',
    target_entity_type: 'vulnerabilities',
    mutation_input: { state: 'handled', note: 'Patched in 14.2' },
    current_values: {
      values: {
        rows: 5,
        cves: 2,
        changes: 3,
        from_states: ['to_review', 'not_affected'],
        outside_alerts: 1,
        no_longer_matching: 0,
        examples: [example('CVE-2024-1111', '14'), example('CVE-2024-1111', null), example('CVE-2024-2222', '15')],
      },
    },
  });
  const card = (value: AiMutationPreview, language: AiWriteLanguage) => operation.presentPreview(value, language).changes.vulnerability_state.to;
  assert.equal(summary(operation, handled, 'en'), 'Change the state of 3 vulnerability rows to Handled.');
  assert.equal(
    card(handled, 'en'),
    '3 of 5 rows (2 CVEs): To review, Not affected → Handled'
    + '\n\nNote: "Patched in 14.2"'
    + '\n\n- CVE-2024-1111 on TEC-3 PostgreSQL 14\n- CVE-2024-1111 on TEC-3 PostgreSQL (version not recorded)\n- CVE-2024-2222 on TEC-3 PostgreSQL 15'
    + '\n\n1 is outside the vulnerability alerts',
  );
  assert.equal(summary(operation, handled, 'fr'), "Passage de 3 lignes de vulnérabilités à l'état « Traitée ».");
  assert.equal(
    card(handled, 'fr'),
    '3 lignes sur 5 (2 CVE) : À traiter, Non concernée → Traitée'
    + '\n\nNote : « Patched in 14.2 »'
    + '\n\n- CVE-2024-1111 sur TEC-3 PostgreSQL 14\n- CVE-2024-1111 sur TEC-3 PostgreSQL (version non renseignée)\n- CVE-2024-2222 sur TEC-3 PostgreSQL 15'
    + '\n\n1 est hors des alertes de vulnérabilité',
  );
  assert.equal(summary(operation, handled, 'de'), '3 Zeilen der Schwachstellen auf „Behandelt“ setzen.');
  assert.equal(
    card(handled, 'de'),
    '3 von 5 Zeilen (2 CVE): Zu prüfen, Nicht betroffen → Behandelt'
    + '\n\nNotiz: „Patched in 14.2“'
    + '\n\n- CVE-2024-1111 auf TEC-3 PostgreSQL 14\n- CVE-2024-1111 auf TEC-3 PostgreSQL (Version nicht erfasst)\n- CVE-2024-2222 auf TEC-3 PostgreSQL 15'
    + '\n\n1 ist nicht in den Schwachstellenwarnungen',
  );
  assert.equal(summary(operation, handled, 'es'), 'Paso de 3 filas de vulnerabilidades al estado «Tratada».');
  assert.equal(
    card(handled, 'es'),
    '3 filas de 5 (2 CVE): Por revisar, No afectada → Tratada'
    + '\n\nNota: «Patched in 14.2»'
    + '\n\n- CVE-2024-1111 en TEC-3 PostgreSQL 14\n- CVE-2024-1111 en TEC-3 PostgreSQL (versión no registrada)\n- CVE-2024-2222 en TEC-3 PostgreSQL 15'
    + '\n\n1 está fuera de las alertas de vulnerabilidad',
  );
  assert.equal(operation.presentPreview(handled, 'fr').changes.vulnerability_state.label, 'État de la vulnérabilité');
  assert.equal(operation.presentPreview(handled, 'fr').target.title, '2 CVE');

  // Back to review: the note cleared, the rows that disappear, more rows than the card lists.
  const review = preview({
    tool_name: 'change_vulnerability_state',
    target_entity_type: 'vulnerabilities',
    mutation_input: { state: 'to_review', note: null },
    current_values: {
      values: {
        rows: 7,
        cves: 1,
        changes: 7,
        from_states: ['handled'],
        outside_alerts: 0,
        no_longer_matching: 2,
        examples: ['1', '2', '3', '4', '5'].map((version) => example('CVE-2024-3333', version)),
      },
    },
  });
  assert.equal(
    card(review, 'en'),
    '7 rows (1 CVE): Handled → To review\n\nNote cleared'
    + '\n\n' + ['1', '2', '3', '4', '5'].map((v) => `- CVE-2024-3333 on TEC-3 PostgreSQL ${v}`).join('\n') + '\n- and 2 more'
    + '\n\n2 no longer match and will disappear at the next matching',
  );
  assert.equal(
    card(review, 'fr'),
    '7 lignes (1 CVE) : Traitée → À traiter\n\nNote effacée'
    + '\n\n' + ['1', '2', '3', '4', '5'].map((v) => `- CVE-2024-3333 sur TEC-3 PostgreSQL ${v}`).join('\n') + '\n- et 2 autres'
    + '\n\n2 ne correspondent plus et disparaîtront au prochain rapprochement',
  );
  assert.equal(
    card(review, 'de'),
    '7 Zeilen (1 CVE): Behandelt → Zu prüfen\n\nNotiz gelöscht'
    + '\n\n' + ['1', '2', '3', '4', '5'].map((v) => `- CVE-2024-3333 auf TEC-3 PostgreSQL ${v}`).join('\n') + '\n- und 2 weitere'
    + '\n\n2 treffen nicht mehr zu und verschwinden beim nächsten Abgleich',
  );
  assert.equal(
    card(review, 'es'),
    '7 filas (1 CVE): Tratada → Por revisar\n\nNota borrada'
    + '\n\n' + ['1', '2', '3', '4', '5'].map((v) => `- CVE-2024-3333 en TEC-3 PostgreSQL ${v}`).join('\n') + '\n- y 2 más'
    + '\n\n2 ya no coinciden y desaparecerán en el próximo cotejo',
  );

  // One row: singular words.
  const one = preview({
    tool_name: 'change_vulnerability_state',
    target_entity_type: 'vulnerabilities',
    mutation_input: { state: 'not_affected' },
    current_values: {
      values: { rows: 1, cves: 1, changes: 1, from_states: ['to_review'], outside_alerts: 0, no_longer_matching: 1, examples: [example('CVE-2024-4444', '9')] },
    },
  });
  assert.equal(
    card(one, 'fr'),
    '1 ligne (1 CVE) : À traiter → Non concernée\n\n- CVE-2024-4444 sur TEC-3 PostgreSQL 9'
    + '\n\n1 ne correspond plus et disparaîtra au prochain rapprochement',
  );
  assert.equal(
    card(one, 'de'),
    '1 Zeile (1 CVE): Zu prüfen → Nicht betroffen\n\n- CVE-2024-4444 auf TEC-3 PostgreSQL 9'
    + '\n\n1 trifft nicht mehr zu und verschwindet beim nächsten Abgleich',
  );
  assert.equal(
    card(one, 'es'),
    '1 fila (1 CVE): Por revisar → No afectada\n\n- CVE-2024-4444 en TEC-3 PostgreSQL 9'
    + '\n\n1 ya no coincide y desaparecerá en el próximo cotejo',
  );

  // Lot E review: the note alone changes: the state once, then the note.
  const noteOnly = (note: string | null) => preview({
    tool_name: 'change_vulnerability_state',
    target_entity_type: 'vulnerabilities',
    mutation_input: { state: 'handled', note },
    current_values: {
      values: { rows: 2, cves: 1, changes: 2, from_states: ['handled'], outside_alerts: 0, no_longer_matching: 0, examples: [example('CVE-2024-5555', '14')] },
    },
  });
  const noteRow = { en: 'on', fr: 'sur', de: 'auf', es: 'en' } as const;
  for (const [language, head, note] of [
    ['en', '2 rows (1 CVE): Handled, note changed', 'Note: "risk accepted"'],
    ['fr', '2 lignes (1 CVE) : Traitée, note modifiée', 'Note : « risk accepted »'],
    ['de', '2 Zeilen (1 CVE): Behandelt, Notiz geändert', 'Notiz: „risk accepted“'],
    ['es', '2 filas (1 CVE): Tratada, nota modificada', 'Nota: «risk accepted»'],
  ] as const) {
    assert.equal(card(noteOnly('risk accepted'), language), `${head}\n\n${note}\n\n- CVE-2024-5555 ${noteRow[language]} TEC-3 PostgreSQL 14\n- ${{ en: 'and 1 more', fr: 'et 1 autre', de: 'und 1 weitere', es: 'y 1 más' }[language]}`);
  }
  for (const [language, head] of [
    ['en', '2 rows (1 CVE): Handled, note cleared'],
    ['fr', '2 lignes (1 CVE) : Traitée, note effacée'],
    ['de', '2 Zeilen (1 CVE): Behandelt, Notiz gelöscht'],
    ['es', '2 filas (1 CVE): Tratada, nota borrada'],
  ] as const) {
    assert.ok(String(card(noteOnly(null), language)).startsWith(`${head}\n\n- CVE-2024-5555 `), `${language}: the note cleared, said once`);
  }

  // Executed, rejected, failed.
  const executed = { ...handled, status: 'executed', current_values: { ...handled.current_values, applied: { changed: 3 } } } as AiMutationPreview;
  assert.equal(summary(operation, executed, 'en'), 'Vulnerability state set to Handled on 3 vulnerability rows.');
  assert.equal(summary(operation, executed, 'fr'), "Appliqué : passage de 3 lignes de vulnérabilités à l'état « Traitée ».");
  assert.equal(summary(operation, executed, 'de'), 'Angewendet: 3 Zeilen der Schwachstellen auf „Behandelt“ setzen.');
  assert.equal(summary(operation, executed, 'es'), 'Aplicada: paso de 3 filas de vulnerabilidades al estado «Tratada».');
  assert.equal(summary(operation, { ...handled, status: 'rejected' } as AiMutationPreview, 'fr'), "Rejeté : passage de 3 lignes de vulnérabilités à l'état « Traitée ».");
  assert.equal(summary(operation, { ...handled, status: 'failed', error_message: 'Boom.' } as AiMutationPreview, 'de'), 'Boom.');

  // The undo: groups by the state they go back to, in the future while pending.
  const undo = preview({
    tool_name: 'change_vulnerability_state',
    target_entity_type: 'vulnerabilities',
    mutation_input: {
      reverse_of: 'preview-0',
      state: 'handled',
      note: 'Patched in 14.2',
      restore_groups: [
        { state: 'to_review', note: null, ids: ['a', 'b'] },
        { state: 'not_affected', note: 'Old note', ids: ['c'] },
      ],
    },
    current_values: { values: { rows: 3, cves: 2, cve_id: null } },
  });
  assert.equal(summary(operation, undo, 'en'), 'Put 3 vulnerability rows back to their previous state.');
  assert.equal(
    card(undo, 'en'),
    '3 rows (2 CVEs): Handled → back to their previous state'
    + '\n\n- 2 will go back to To review, note cleared\n- 1 will go back to Not affected, note "Old note"',
  );
  assert.equal(summary(operation, undo, 'fr'), 'Retour de 3 lignes de vulnérabilités à leur état précédent.');
  assert.equal(
    card(undo, 'fr'),
    '3 lignes (2 CVE) : Traitée → retour à leur état précédent'
    + "\n\n- 2 lignes reviendront à l'état À traiter, note effacée\n- 1 ligne reviendra à l'état Non concernée, note « Old note »",
  );
  assert.equal(summary(operation, undo, 'de'), '3 Zeilen der Schwachstellen auf den vorherigen Status zurücksetzen.');
  assert.equal(
    card(undo, 'de'),
    '3 Zeilen (2 CVE): Behandelt → zurück auf den vorherigen Status'
    + '\n\n- 2 Zeilen werden auf Zu prüfen zurückgesetzt, Notiz gelöscht\n- 1 Zeile wird auf Nicht betroffen zurückgesetzt, Notiz „Old note“',
  );
  assert.equal(summary(operation, undo, 'es'), 'Retorno de 3 filas de vulnerabilidades a su estado anterior.');
  assert.equal(
    card(undo, 'es'),
    '3 filas (2 CVE): Tratada → vuelta a su estado anterior'
    + '\n\n- 2 filas volverán al estado Por revisar, nota borrada\n- 1 fila volverá al estado No afectada, nota «Old note»',
  );
  // Lot E review: back to review, the rows that no longer match are said as on the change's card.
  const undoMatching = { ...undo, current_values: { values: { rows: 3, cves: 2, cve_id: null, no_longer_matching: 2 } } } as AiMutationPreview;
  assert.equal(
    card(undoMatching, 'en'),
    '3 rows (2 CVEs): Handled → back to their previous state'
    + '\n\n- 2 will go back to To review, note cleared\n- 1 will go back to Not affected, note "Old note"'
    + '\n\n2 no longer match and will disappear at the next matching',
  );
  assert.equal(
    card(undoMatching, 'fr'),
    '3 lignes (2 CVE) : Traitée → retour à leur état précédent'
    + "\n\n- 2 lignes reviendront à l'état À traiter, note effacée\n- 1 ligne reviendra à l'état Non concernée, note « Old note »"
    + '\n\n2 ne correspondent plus et disparaîtront au prochain rapprochement',
  );
  const undone = { ...undo, status: 'executed', current_values: { ...undo.current_values, applied: { changed: 3 } } } as AiMutationPreview;
  assert.equal(
    card(undone, 'en'),
    '3 rows (2 CVEs): Handled → back to their previous state'
    + '\n\n- 2 back to To review, note cleared\n- 1 back to Not affected, note "Old note"',
  );
  assert.equal(
    card(undone, 'fr'),
    '3 lignes (2 CVE) : Traitée → retour à leur état précédent'
    + "\n\n- 2 lignes revenues à l'état À traiter, note effacée\n- 1 ligne revenue à l'état Non concernée, note « Old note »",
  );
  assert.equal(
    card(undone, 'de'),
    '3 Zeilen (2 CVE): Behandelt → zurück auf den vorherigen Status'
    + '\n\n- 2 Zeilen auf Zu prüfen zurückgesetzt, Notiz gelöscht\n- 1 Zeile auf Nicht betroffen zurückgesetzt, Notiz „Old note“',
  );
  assert.equal(
    card(undone, 'es'),
    '3 filas (2 CVE): Tratada → vuelta a su estado anterior'
    + '\n\n- 2 filas vueltas al estado Por revisar, nota borrada\n- 1 fila vuelta al estado No afectada, nota «Old note»',
  );
  assert.equal(summary(operation, undone, 'fr'), 'Appliqué : retour de 3 lignes de vulnérabilités à leur état précédent.');
}

function testIncidentStateAndConfidentialityCards() {
  const state = make(ChangeIncidentStateAiMutationOperation);
  const reopen = preview({
    tool_name: 'change_incident_state',
    target_entity_type: 'incidents',
    target_entity_id: 'incident-1',
    mutation_input: {
      action: 'reopen',
      reason: 'Back after the fix.',
      from_status: 'closed',
      to_status: 'in_progress',
    },
    current_values: { target_ref: 'INC-7', target_title: 'INC-7 - Mail outage', status: 'closed' },
  });
  assert.equal(summary(state, reopen, 'en'), 'Reopen INC-7 - Mail outage.');
  assert.equal(summary(state, reopen, 'fr'), "Réouverture de l'incident « INC-7 - Mail outage ».");
  assert.equal(summary(state, reopen, 'de'), 'Vorfall „INC-7 - Mail outage“ wieder öffnen.');
  assert.equal(summary(state, reopen, 'es'), 'Reapertura del incidente «INC-7 - Mail outage».');
  const reopened = state.presentPreview(reopen, 'fr').changes;
  assert.equal(reopened.status.from, 'closed');
  assert.equal(reopened.status.to, 'in_progress');
  assert.equal(reopened.reason.to, 'Back after the fix.');
  assert.equal(reopened.reason.label, 'Raison');
  assert.equal(reopened.closure_warning, undefined, 'a reopen carries no freeze warning');
  assert.equal(summary(state, { ...reopen, status: 'executed' } as AiMutationPreview, 'fr'), "Appliqué : réouverture de l'incident « INC-7 - Mail outage ».");

  const cancel = preview({
    tool_name: 'change_incident_state',
    target_entity_type: 'incidents',
    target_entity_id: 'incident-1',
    mutation_input: {
      action: 'cancel',
      reason: 'Duplicate of INC-6.',
      from_status: 'open',
      to_status: 'cancelled',
    },
    current_values: { target_ref: 'INC-7', target_title: 'INC-7 - Mail outage', status: 'open' },
  });
  const cancelled = state.presentPreview(cancel, 'fr').changes;
  assert.equal(cancelled.status.from, 'open');
  assert.equal(cancelled.status.to, 'cancelled');
  assert.equal(cancelled.reason.to, 'Duplicate of INC-6.');
  assert.equal(cancelled.closure_warning, undefined, 'a cancellation carries its own warning');
  for (const [language, text] of [
    ['en', 'This cancellation freezes the incident: only an administrator can reopen it.'],
    ['fr', "Cette annulation fige l'incident : seul un administrateur pourra le rouvrir."],
    ['de', 'Diese Annullierung sperrt den Vorfall: Nur ein Administrator kann ihn wieder öffnen.'],
    ['es', 'Esta anulación bloquea el incidente: solo un administrador podrá reabrirlo.'],
  ] as const) {
    assert.equal(state.presentPreview(cancel, language).changes.cancel_warning.to, text, language);
  }
  assert.equal(summary(state, cancel, 'fr'), "Annulation de l'incident « INC-7 - Mail outage ».");
  assert.equal(summary(state, cancel, 'en'), 'Cancel INC-7 - Mail outage.');

  const confidentiality = make(SetIncidentConfidentialityAiMutationOperation);
  const lift = preview({
    tool_name: 'set_incident_confidentiality',
    target_entity_type: 'incidents',
    target_entity_id: 'incident-1',
    mutation_input: { confidential: false, from_confidential: true },
    current_values: { target_ref: 'INC-7', target_title: 'INC-7 - Mail outage', status: 'closed', confidential: true },
  });
  assert.equal(summary(confidentiality, lift, 'fr'), "Levée de la confidentialité de l'incident « INC-7 - Mail outage ».");
  assert.equal(summary(confidentiality, lift, 'en'), 'Lift the confidentiality of INC-7 - Mail outage.');
  assert.deepEqual(confidentiality.presentPreview(lift, 'fr').changes.confidential, {
    label: 'Confidential',
    from: 'Yes',
    to: 'No',
    format: 'text',
  });
  assert.equal(confidentiality.presentPreview(lift, 'fr').changes.access_warning, undefined, 'lifting never loses access');

  const restrict = preview({
    tool_name: 'set_incident_confidentiality',
    target_entity_type: 'incidents',
    target_entity_id: 'incident-1',
    mutation_input: { confidential: true, from_confidential: false },
    current_values: { target_ref: 'INC-7', target_title: 'INC-7 - Mail outage', status: 'open', confidential: false },
  });
  const restricted = confidentiality.presentPreview(restrict, 'fr').changes;
  assert.equal(restricted.confidential.from, 'No');
  assert.equal(restricted.confidential.to, 'Yes');
  // The tool is reserved to register administrators, who keep access: no warning on its card.
  assert.equal(restricted.access_warning, undefined);
  assert.equal(summary(confidentiality, restrict, 'fr'), "Passage de l'incident « INC-7 - Mail outage » en confidentiel.");
}

/** What the card needs beyond the summary: classification codes, and fields in a stable order (quality pass 2026-10-27, A1 and A3). */
function testCardCodesAndFieldOrder() {
  const support = make(AiBusinessRecordMutationSupportService);
  const criticality = preview({
    tool_name: 'update_business_record',
    target_entity_type: 'applications',
    target_entity_id: 'app-1',
    mutation_input: {
      action: 'update',
      entity_type: 'applications',
      fields: { criticality: 'low', recovery_wave: 'vital' },
      display_values: { criticality: 'Low', recovery_wave: 'V1 — Vital activities' },
    },
    current_values: {
      target_title: 'CheeseTrack',
      values: { criticality: 'business_critical', recovery_wave: null },
      display_values: { criticality: 'Critical', recovery_wave: null },
    },
  });
  const changes = support.presentPreview(criticality, 'fr').changes;
  assert.deepEqual(changes.criticality, {
    label: 'criticality',
    from: 'Critical',
    to: 'Low',
    format: 'text',
    classification: { catalog: 'businessCriticalityLevels', from: 'business_critical', to: 'low' },
  });
  assert.deepEqual(changes.recovery_wave.classification, { catalog: 'recoveryWaves', from: null, to: 'vital' });
  const created = support.presentPreview({ ...criticality, mutation_input: { ...criticality.mutation_input, action: 'create', fields: { name: 'X', data_class: 'internal' } } } as AiMutationPreview, 'en').changes;
  assert.deepEqual(created.data_class.classification, { catalog: 'dataClasses', from: null, to: 'internal' });
  assert.equal(created.name.classification, undefined, 'a plain field carries no classification');

  // jsonb gives the keys back by length: the card follows the order of the line's fields instead.
  const line = preview({
    tool_name: 'create_business_record',
    target_entity_type: 'budget_lines',
    mutation_input: {
      action: 'create',
      entity_type: 'budget_lines',
      fields: { currency: 'EUR', account_id: 'a-1', product_name: 'QA-PL montant', effective_start: '2026-01-01', paying_company_id: 'c-1', 'analytics_axis:b': 'v-2', 'analytics_axis:a': 'v-1' },
      display_values: {},
    },
  });
  assert.deepEqual(Object.keys(support.presentPreview(line, 'fr').changes), [
    'product_name', 'paying_company_id', 'account_id', 'currency', 'effective_start', 'analytics_axis:a', 'analytics_axis:b',
  ]);

  const masterData = make(AiMasterDataMutationSupportService);
  const company = preview({
    tool_name: 'create_master_data_record',
    target_entity_type: 'companies',
    mutation_input: { action: 'create', entity_type: 'companies', fields: { city: 'Lyon', name: 'Acme' }, display_values: {} },
  });
  assert.deepEqual(Object.keys(masterData.presentPreview(company, 'fr').changes), ['name', 'city']);
}

/** A task created without a type gets the one the task screen preselects (A2). */
async function testDefaultTaskType() {
  const support = new AiTaskMutationSupportService();
  const reads: Array<{ sql: string; params: unknown[] }> = [];
  const context = (rows: unknown[]) => ({
    tenantId: 'tenant-1',
    manager: { query: async (sql: string, params: unknown[]) => { reads.push({ sql, params }); return rows; } },
  }) as any;
  assert.deepEqual(await support.resolveDefaultTaskType(context([{ id: 'type-1', name: 'Task' }])), { id: 'type-1', label: 'Task' });
  assert.match(reads[0].sql, /code = 'task' OR name = 'Task'/);
  assert.match(reads[0].sql, /is_active = true/);
  assert.deepEqual(reads[0].params, ['tenant-1']);
  assert.equal(await support.resolveDefaultTaskType(context([])), null);
}

function testFinancialPlanAndRelations() {
  const financial = make(AiFinancialPlanMutationSupportService);
  const amounts = preview({
    tool_name: 'write_financial_plan',
    target_entity_type: 'budget_lines',
    mutation_input: { action: 'upsert_amounts', entity_type: 'budget_lines' },
    current_values: { target_title: 'Licences', display_values: { from: '0', to: '12 000' } },
  });
  assert.equal(summary(financial, amounts, 'en'), 'Update financial amounts for "Licences".');
  assert.equal(summary(financial, amounts, 'fr'), 'Modification des montants de « Licences ».');
  assert.equal(summary(financial, { ...amounts, status: 'executed' } as AiMutationPreview, 'de'),
    'Angewendet: Beträge von „Licences“ ändern.');

  const relations = make(AiRelationMutationSupportService);
  const links = preview({
    tool_name: 'update_entity_relations',
    target_entity_type: 'applications',
    mutation_input: { entity_type: 'applications', relation: 'contracts', next_items: [] },
    current_values: { target_title: 'CheeseTrack', items: [] },
  });
  assert.equal(summary(relations, links, 'es'), 'Modificación de las relaciones de «CheeseTrack».');
}

// The two cost cards of a project or a request (lot E3c-2): the line or the label, the fiscal year,
// the value before and after, in the person's language.
function testFundedEffortCard() {
  const operation = make(AdjustFundedEffortAiMutationOperation);
  const card = preview({
    tool_name: 'adjust_funded_effort', target_entity_type: 'projects',
    mutation_input: { effort_type: 'it', target_days: 14 },
    current_values: {
      target_ref: 'PRJ-5', line: 'BL-111', person: 'Jan', funded_days: 9, before: 30, after: 35,
      warnings: ['partial', 'outside_period'],
      members: [{ name: 'Jan', logged_days: 3, before_days: 9, after_days: 14, before_pct: 30, after_pct: 40, remaining_delta_days: 3.5 }],
    },
  });
  const fr = operation.presentPreview(card, 'fr');
  assert.match(fr.summary, /Financement 9 jours.*Couverture partielle.*Temps saisi hors période financée/);
  assert.match(fr.changes.member_0.to!, /Variation du reste à faire \+3,5 jours/);
  const shared = { ...card, current_values: { ...card.current_values, funded_days: null, warnings: ['shared', 'partial'] } } as AiMutationPreview;
  assert.match(summary(operation, shared, 'fr'), /Jours financés inconnus.*Ligne partagée entre plusieurs personnes/);
  assert.match(summary(operation, shared, 'de'), /Finanzierte Tage unbekannt.*Budgetzeile für mehrere Personen/);
  assert.match(summary(operation, shared, 'es'), /Días financiados desconocidos.*Línea compartida entre varias personas/);
}

function testCostCards() {
  const share = make(SetCostShareAiMutationOperation);
  const card = preview({
    tool_name: 'set_cost_share',
    target_entity_type: 'projects',
    target_entity_id: 'project-1',
    mutation_input: { line_id: 'line-1', year: 2026, share: { amount: 2500 } },
    current_values: { target_ref: 'PRJ-5', target_title: 'Zero trust', line_ref: 'BL-111', line_name: 'Licences', share: { pct: 25 }, currency: 'EUR' },
  });
  const shown = share.presentPreview(card, 'en');
  assert.equal(shown.summary, 'Set the share of BL-111 "Licences" for 2026 on PRJ-5 "Zero trust": 25 % → 2500 EUR.');
  assert.deepEqual(shown.changes, { cost_share: {
    label: 'Share 2026', from: '25 %', to: '2500 EUR', format: 'text',
    amounts: { from: null, to: { year: 2026, currency: 'EUR', column_names: {}, amount: 2500 } },
  } });
  assert.deepEqual(shown.target, { entity_type: 'projects', entity_id: 'project-1', ref: 'PRJ-5', title: 'Zero trust' });
  assert.equal(summary(share, { ...card, current_values: { ...card.current_values, share: null } } as AiMutationPreview, 'en'),
    'Set the share of BL-111 "Licences" for 2026 on PRJ-5 "Zero trust": Whole line → 2500 EUR.');
  // French, German and Spanish: their quotation marks, their word for the whole line, the amount
  // with the language's separators and the currency (Intl: a narrow no-break space in French groups).
  const whole = { ...card, current_values: { ...card.current_values, share: null } } as AiMutationPreview;
  assert.equal(summary(share, { ...card, status: 'executed' } as AiMutationPreview, 'fr'),
    'Appliqué : modification de la part de BL-111 « Licences » pour 2026 sur PRJ-5 « Zero trust » (25 % → 2\u202f500\u00a0€).');
  assert.equal(summary(share, whole, 'fr'),
    'Modification de la part de BL-111 « Licences » pour 2026 sur PRJ-5 « Zero trust » (Ligne entière → 2\u202f500\u00a0€).');
  assert.equal(summary(share, whole, 'de'),
    'Anteil von BL-111 „Licences“ für 2026 an PRJ-5 „Zero trust“ ändern (Ganze Zeile → 2.500\u00a0€).');
  assert.equal(summary(share, whole, 'es'),
    'Cambio de la parte de BL-111 «Licences» para 2026 en PRJ-5 «Zero trust» (Línea completa → 2500\u00a0€).');

  const item = make(AddCostItemAiMutationOperation);
  const added = preview({
    tool_name: 'add_cost_item',
    target_entity_type: 'requests',
    target_entity_id: 'request-1',
    mutation_input: { label: 'Training', category_id: 'nature-1', amounts: { 2026: 16000, 2027: 3000 } },
    current_values: { target_ref: 'REQ-1', target_title: 'Inventory', cost_nature: 'Services', currency: 'EUR' },
  });
  const listed = item.presentPreview(added, 'en');
  assert.equal(listed.summary, 'Add the entered cost "Training" to REQ-1 "Inventory": 2026: 16000 EUR, 2027: 3000 EUR.');
  assert.deepEqual(listed.changes, {
    cost_item: { label: 'Entered cost', from: null, to: 'Training', format: 'text' },
    cost_nature: { label: 'Cost nature', from: null, to: 'Services', format: 'text' },
    cost_amounts: {
      label: 'Amounts by fiscal year', from: null, to: '2026: 16000 EUR, 2027: 3000 EUR', format: 'text',
      amounts: { from: null, to: { year: null, currency: 'EUR', column_names: {}, by_year: [{ year: 2026, amount: 16000 }, { year: 2027, amount: 3000 }] } },
    },
  });
  assert.equal(summary(item, { ...added, status: 'executed' } as AiMutationPreview, 'en'), 'Entered cost "Training" added to REQ-1 "Inventory".');
  assert.equal(summary(item, added, 'fr'), 'Ajout du coût saisi « Training » à REQ-1 « Inventory » (2026 : 16\u202f000\u00a0€, 2027 : 3\u202f000\u00a0€).');
  assert.equal(summary(item, added, 'de'), 'Erfasste Kosten „Training“ zu REQ-1 „Inventory“ hinzufügen (2026: 16.000\u00a0€, 2027: 3.000\u00a0€).');
  assert.equal(summary(item, added, 'es'), 'Adición del coste introducido «Training» a REQ-1 «Inventory» (2026: 16.000\u00a0€, 2027: 3000\u00a0€).');
}

// The roles of a relation reach the card by code (A7): the card names them as the screens do; the
// English text stays in `from` and `to` for the model; a label in another form shows as it is.
function testRelationRolesForTheCard() {
  const relations = make(AiRelationMutationSupportService);
  const item = (key: string, label: string, payload: Record<string, unknown>) => ({ key, label, payload });
  const relationPreview = (entity: string, relation: string, current: unknown[], next: unknown[]) => preview({
    tool_name: 'update_entity_relations',
    target_entity_type: entity,
    mutation_input: { entity_type: entity, relation, next_items: next },
    current_values: { target_title: 'CheeseTrack', items: current },
  });

  const owners = relations.presentPreview(relationPreview('applications', 'owners',
    [item('business:u1', 'BUSINESS owner: Thomas Berger', { user_id: 'u1', owner_type: 'business' })],
    [item('it:u2', 'IT owner: Claire Martin', { user_id: 'u2', owner_type: 'it' })]), 'fr').changes.owners;
  assert.equal(owners.from, 'BUSINESS owner: Thomas Berger');
  assert.deepEqual(owners.relation_items, {
    from: [{ name: 'Thomas Berger', role: { kind: 'owner', code: 'business' } }],
    to: [{ name: 'Claire Martin', role: { kind: 'owner', code: 'it' } }],
  });

  const supplierContacts = relations.presentPreview(relationPreview('suppliers', 'contacts', [],
    [item('c1:technical', 'Marc Dubois - technical', { contact_id: 'c1', role: 'technical' })]), 'fr').changes.contacts;
  assert.deepEqual(supplierContacts.relation_items?.to, [{ name: 'Marc Dubois', role: { kind: 'contact', code: 'technical' } }]);

  const contractContacts = relations.presentPreview(relationPreview('contracts', 'contacts', [],
    [item('c1:commercial:manual', 'Marc Dubois - commercial', { contact_id: 'c1', role: 'commercial', origin: 'manual' })]), 'en').changes.contacts;
  assert.deepEqual(contractContacts.relation_items?.to, [{ name: 'Marc Dubois', role: { kind: 'contact', code: 'commercial' } }]);

  // A support contact's role is typed by a person: it shows as typed.
  const support = relations.presentPreview(relationPreview('applications', 'support_contacts', [],
    [item('c1:Astreinte:', 'Marc Dubois - Astreinte', { contact_id: 'c1', role: 'Astreinte', origin: null })]), 'fr').changes.support_contacts;
  assert.deepEqual(support.relation_items?.to, [{ name: 'Marc Dubois', role: { kind: 'text', code: 'Astreinte' } }]);

  const assetRelations = relations.presentPreview(relationPreview('assets', 'relations', [],
    [item('a2:depends_on', 'depends_on: SRV-DB-01', { related_asset_id: 'a2', relation_type: 'depends_on', notes: null })]), 'fr').changes.relations;
  assert.deepEqual(assetRelations.relation_items?.to, [{ name: 'SRV-DB-01', role: { kind: 'asset_relation', code: 'depends_on' } }]);

  const assignments = relations.presentPreview(relationPreview('applications', 'asset_assignments', [],
    [item('i1:a1:database', 'prod: SRV-DB-01 (database)', { app_instance_id: 'i1', environment: 'prod', asset_id: 'a1', role: 'database' })]), 'de').changes.asset_assignments;
  // A card prepared before the deployments' pieces: the environment by its name.
  assert.deepEqual(assignments.relation_items?.to, [
    { name: 'SRV-DB-01', role: { kind: 'server_role', code: 'database' }, environment: 'Prod' },
  ]);
  // The deployment by its label in the person's language, and a summary naming the server and the deployment.
  const shared = { environment: 'prod', name: 'Consolidation', companies: [], shared: true, alone: false };
  const onShared = relations.presentPreview(preview({
    tool_name: 'update_entity_relations',
    target_entity_type: 'applications',
    mutation_input: {
      entity_type: 'applications', relation: 'asset_assignments', assignment_deployments: { i2: shared },
      next_items: [item('i2:a2:app', 'prod · Consolidation · all companies of the application: AST-42 - PAR-ETL-01 (app)',
        { app_instance_id: 'i2', environment: 'prod', deployment_label: 'prod · Consolidation · all companies of the application', asset_id: 'a2', role: 'app' })],
    },
    current_values: { target_title: 'APP-45 - Pipeline', items: [] },
  }), 'fr');
  assert.deepEqual(onShared.changes.asset_assignments.relation_items?.to, [
    { name: 'AST-42 - PAR-ETL-01', role: { kind: 'server_role', code: 'app' }, environment: 'Prod · Consolidation · toutes les sociétés de l\'application' },
  ]);
  assert.equal(onShared.summary, 'Rattachement de « AST-42 - PAR-ETL-01 » à un déploiement de « APP-45 - Pipeline » (Prod · Consolidation · toutes les sociétés de l\'application).');
  // Alone in its environment, a deployment with a name is still named: its companies only are left out.
  const alone = { environment: 'prod', name: 'Consolidation', companies: ['Armor SA'], shared: false, alone: true };
  const onAlone = relations.presentPreview(preview({
    tool_name: 'update_entity_relations',
    target_entity_type: 'applications',
    mutation_input: {
      entity_type: 'applications', relation: 'asset_assignments', assignment_deployments: { i3: alone },
      next_items: [item('i3:a2:app', 'prod · Consolidation: AST-42 - PAR-ETL-01 (app)',
        { app_instance_id: 'i3', environment: 'prod', deployment_label: 'prod · Consolidation', asset_id: 'a2', role: 'app' })],
    },
    current_values: { target_title: 'APP-45 - Pipeline', items: [] },
  }), 'en');
  assert.equal(onAlone.changes.asset_assignments.relation_items?.to?.[0]?.environment, 'Prod · Consolidation');
  assert.equal(onAlone.summary, 'Attach "AST-42 - PAR-ETL-01" to a deployment of application "APP-45 - Pipeline" (Prod · Consolidation).');

  // A label in another form keeps its text; a relation without roles sends no items.
  const odd = relations.presentPreview(relationPreview('applications', 'owners', [],
    [item('business:u1', 'Thomas Berger', { user_id: 'u1', owner_type: 'business' })]), 'fr').changes.owners;
  assert.deepEqual(odd.relation_items?.to, [{ name: 'Thomas Berger', role: null }]);
  const companies = relations.presentPreview(relationPreview('applications', 'companies', [], [item('co1', 'Fromagerie', {})]), 'fr').changes.companies;
  assert.equal(companies.relation_items, undefined);
}

// What a deletion takes, counted in English for the model: singular for one.
function testContentsCountText() {
  assert.equal(contentsCountText('server_assignments', 1), '1 server assignment');
  assert.equal(contentsCountText('bindings', 1), '1 binding');
  assert.equal(contentsCountText('bindings', 2), '2 bindings');
  assert.equal(contentsCountText('dependencies', 1), '1 dependency');
  assert.equal(contentsCountText('specification', 2), '2 specifications');
}

// The amounts of a budget line reach the card as numbers, the same in every language: the card writes
// them with the column names of the budget screens and the line's currency ("Budget 2026 : 12 000 €").
function testAmountsForTheCard() {
  const amounts12000 = { year: 2026, currency: 'EUR', column_names: {}, totals: { planned: 12000 } };
  const before = { year: 2026, currency: 'EUR', column_names: {}, totals: { planned: 0, committed: 0, actual: 0, expected_landing: 0 } };
  const financial = make(AiFinancialPlanMutationSupportService);
  const upsert = preview({
    tool_name: 'write_financial_plan',
    target_entity_type: 'budget_lines',
    mutation_input: { action: 'upsert_amounts', entity_type: 'budget_lines' },
    current_values: {
      target_title: 'Licences',
      display_values: { from: '2026 totals (Budget: 0)', to: '2026 annual totals (Budget: 12000)', from_amounts: before, to_amounts: amounts12000 },
    },
  });
  for (const language of ['en', 'fr'] as const) {
    const change = financial.presentPreview(upsert, language).changes.amounts;
    assert.deepEqual(change.amounts, { from: before, to: amounts12000 }, `${language}: upsert amounts as numbers`);
    assert.equal(change.to, '2026 annual totals (Budget: 12000)', `${language}: the English text stays for the model`);
  }
  const older = preview({ ...upsert, current_values: { target_title: 'Licences', display_values: { from: '0', to: '12000' } } });
  assert.equal(financial.presentPreview(older, 'fr').changes.amounts.amounts, undefined, 'a preview made before keeps its text');

  const create = new CreateBusinessRecordAiMutationOperation(make(AiBusinessRecordMutationSupportService), financial);
  const line = preview({
    tool_name: 'create_business_record',
    target_entity_type: 'budget_lines',
    mutation_input: {
      action: 'create',
      entity_type: 'budget_lines',
      fields: { product_name: 'Licences', currency: 'EUR' },
      display_values: { product_name: 'Licences', currency: 'EUR' },
      field_labels: { product_name: 'Product Name', currency: 'Currency' },
      amounts: { kind: 'annual', year: 2026, totals: { planned: '12000' } },
      amounts_display: '2026 annual totals (Budget: 12000)',
      amounts_preview: amounts12000,
    },
    current_values: { target_title: 'Licences' },
  });
  for (const language of ['en', 'fr'] as const) {
    const change = create.presentPreview(line, language).changes.amounts;
    assert.deepEqual(change.amounts, { from: null, to: amounts12000 }, `${language}: new line amounts as numbers`);
  }
}

function testDeleteRecordSummaryAndCard() {
  const operation = make(DeleteRecordAiMutationOperation);
  const pending = preview({
    tool_name: 'delete_record',
    target_entity_type: 'tasks',
    target_entity_id: 'task-1',
    current_values: {
      target_ref: 'T-42',
      target_title: 'T-42 - Migration',
      updated_at: '2026-10-27T10:00:00.000Z',
      counts: { activities: 2, time_entries: 1, attachments: 0, applications: 0, assets: 0, documents: 0 },
    },
  });
  assert.equal(summary(operation, pending, 'en'), 'Delete task "Migration".');
  assert.equal(summary(operation, pending, 'fr'), 'Suppression de la tâche « Migration ».');
  assert.equal(summary(operation, pending, 'de'), 'Aufgabe „Migration“ löschen.');
  assert.equal(summary(operation, pending, 'es'), 'Eliminación de la tarea «Migration».');
  assert.equal(summary(operation, { ...pending, status: 'executed' }, 'en'), 'Task "Migration" deleted.');
  assert.equal(summary(operation, { ...pending, status: 'executed' }, 'fr'), 'Appliqué : suppression de la tâche « Migration ».');
  assert.equal(summary(operation, { ...pending, status: 'rejected' }, 'fr'), 'Rejeté : suppression de la tâche « Migration ».');
  assert.equal(
    summary(operation, { ...pending, status: 'failed', error_message: 'Task no longer exists.' }, 'fr'),
    'Task no longer exists.',
  );
  // The card lists what goes with the record, in the person's language.
  const card = operation.presentPreview(pending, 'fr');
  assert.equal(card.target.ref, 'T-42');
  assert.equal(card.target.title, 'T-42 - Migration');
  assert.equal(card.changes.deletion.label, 'What goes with it');
  assert.equal(card.changes.deletion.format, 'markdown');
  assert.equal(card.changes.deletion.from, null);
  assert.equal(card.changes.deletion.to, '- Commentaires et changements : 2\n- Temps saisis : 1');
  assert.equal(operation.presentPreview(pending, 'de').changes.deletion.to, '- Kommentare und Änderungen: 2\n- Erfasste Zeiten: 1');
  assert.equal(operation.presentPreview(pending, 'es').changes.deletion.to, '- Comentarios y cambios: 2\n- Tiempos registrados: 1');
  // A contact's links stay unnamed in a family the person does not read.
  const contact: AiMutationPreview = {
    ...pending,
    target_entity_type: 'contacts',
    current_values: {
      target_ref: null,
      target_title: 'Camille Roux',
      updated_at: '2026-10-27T10:00:00.000Z',
      counts: { suppliers: 1 },
      hidden: 2,
    },
  };
  assert.equal(summary(operation, contact, 'fr'), 'Suppression du contact « Camille Roux ».');
  assert.equal(
    operation.presentPreview(contact, 'fr').changes.deletion.to,
    "- Liens aux fournisseurs : 1\n- D'autres rattachements : 2\n\nLes fiches liées restent.",
  );
  // A task's applications, assets and documents follow the same rule as a contact's families.
  const taskWithHiddenLinks: AiMutationPreview = {
    ...pending,
    current_values: {
      target_ref: 'T-43',
      target_title: 'T-43 - Import',
      updated_at: '2026-10-27T10:00:00.000Z',
      counts: { activities: 1 },
      hidden: 3,
    },
  };
  assert.equal(
    operation.presentPreview(taskWithHiddenLinks, 'fr').changes.deletion.to,
    "- Commentaires et changements : 1\n- D'autres rattachements : 3\n\nLes fiches liées restent.",
  );

  // A budget line names its versions, amounts, tasks, requests losing their origin, links and files.
  const line: AiMutationPreview = {
    ...pending,
    target_entity_type: 'budget_lines',
    current_values: {
      target_ref: 'BL-12',
      target_title: 'ERP licence',
      updated_at: '2026-10-27T10:00:00.000Z',
      counts: {
        amount_versions: 1,
        amount_years: 2,
        tasks: 1,
        request_origins: 1,
        attachments: 1,
        contracts: 1,
        projects: 1,
        requests: 1,
        applications: 1,
        assets: 0,
        technologies: 0,
        contacts: 1,
        links: 1,
        dimension_values: 1,
      },
    },
  };
  assert.equal(summary(operation, line, 'en'), 'Delete budget line "ERP licence".');
  assert.equal(summary(operation, line, 'fr'), 'Suppression de la ligne budgétaire « ERP licence ».');
  assert.equal(summary(operation, line, 'de'), 'Budgetzeile „ERP licence“ löschen.');
  assert.equal(summary(operation, line, 'es'), 'Eliminación de la línea presupuestaria «ERP licence».');
  assert.equal(
    operation.presentPreview(line, 'fr').changes.deletion.to,
    [
      '- Versions avec des montants : 1',
      '- Années avec des montants : 2',
      '- Tâches supprimées : 1',
      "- Demandes qui perdent leur tâche d'origine : 1",
      '- Pièces jointes : 1',
      '- Liens aux contrats : 1',
      '- Liens aux projets : 1',
      '- Liens aux demandes : 1',
      '- Liens aux applications : 1',
      '- Liens aux contacts : 1',
      '- Liens : 1',
      '- Valeurs de dimensions : 1',
      '',
      'Les fiches liées restent.',
    ].join('\n'),
  );
  // The card of a line with one task, one contract and one application says which goes and which
  // only loses its link.
  const lineLinks: AiMutationPreview = {
    ...line,
    current_values: {
      ...line.current_values,
      counts: { tasks: 1, contracts: 1, applications: 1 },
    },
  };
  assert.equal(
    operation.presentPreview(lineLinks, 'fr').changes.deletion.to,
    [
      '- Tâches supprimées : 1',
      '- Liens aux contrats : 1',
      '- Liens aux applications : 1',
      '',
      'Les fiches liées restent.',
    ].join('\n'),
  );

  // A connection names its hops, servers, protocols, the interfaces that lose it and its documents.
  const connection: AiMutationPreview = {
    ...pending,
    target_entity_type: 'connections',
    current_values: {
      target_ref: 'CON-4',
      target_title: 'CON-4 - DB link',
      updated_at: '2026-10-27T10:00:00.000Z',
      counts: { hops: 2, servers: 1, protocols: 1, interfaces: 1, documents: 1 },
    },
  };
  assert.equal(summary(operation, connection, 'en'), 'Delete connection "DB link".');
  assert.equal(summary(operation, connection, 'fr'), 'Suppression de la connexion « DB link ».');
  assert.equal(
    operation.presentPreview(connection, 'fr').changes.deletion.to,
    [
      '- Sauts : 2',
      '- Liens aux serveurs : 1',
      '- Protocoles : 1',
      '- Interfaces qui perdront cette connexion : 1',
      '- Liens aux documents : 1',
      '',
      'Les interfaces elles-mêmes ne sont pas supprimées.',
    ].join('\n'),
  );

  // An interface names its bindings, links, documents, dependencies, files and applications.
  const iface: AiMutationPreview = {
    ...pending,
    target_entity_type: 'interfaces',
    current_values: {
      target_ref: 'INT-7',
      target_title: 'INT-7 - Orders',
      updated_at: '2026-10-27T10:00:00.000Z',
      counts: {
        bindings: 2,
        connection_links: 2,
        integrated_documents: 1,
        documents: 1,
        dependencies: 1,
        attachments: 1,
        applications: 2,
      },
    },
  };
  assert.equal(summary(operation, iface, 'en'), 'Delete interface "Orders".');
  assert.equal(summary(operation, iface, 'fr'), "Suppression de l'interface « Orders ».");
  assert.equal(
    operation.presentPreview(iface, 'fr').changes.deletion.to,
    [
      '- Liaisons : 2',
      '- Liens aux connexions : 2',
      '- Documents intégrés : 1',
      '- Liens aux documents : 1',
      '- Liens aux interfaces dépendantes : 1',
      '- Pièces jointes : 1',
      '- Liens aux applications : 2',
      '',
      'Les connexions sont conservées.',
    ].join('\n'),
  );
  // A document names its versions, files, citations, linked records, derived documents, and the
  // review or edit lock that does not stop the delete.
  const document: AiMutationPreview = {
    ...pending,
    target_entity_type: 'documents',
    current_values: {
      target_ref: 'DOC-12',
      target_title: 'Runbook',
      updated_at: '2026-10-27T10:00:00.000Z',
      counts: {
        versions: 2,
        attachments: 1,
        citing_documents: 1,
        cited_documents: 1,
        applications: 1,
        assets: 1,
        projects: 1,
        requests: 1,
        tasks: 1,
        locations: 1,
        connections: 1,
        interfaces: 1,
        incidents: 1,
        derived_documents: 1,
      },
      in_review: true,
      lock_holder: 'Camille Roux',
    },
  };
  assert.equal(summary(operation, document, 'en'), 'Delete document "Runbook".');
  assert.equal(summary(operation, document, 'fr'), 'Suppression du document « Runbook ».');
  assert.equal(summary(operation, document, 'de'), 'Dokument „Runbook“ löschen.');
  assert.equal(summary(operation, document, 'es'), 'Eliminación del documento «Runbook».');
  // A title that starts with a longer reference keeps it whole: DOC-1 is not DOC-12.
  const prefixed: AiMutationPreview = {
    ...document,
    current_values: { ...document.current_values, target_ref: 'DOC-1', target_title: 'DOC-12 review' },
  };
  assert.equal(summary(operation, prefixed, 'fr'), 'Suppression du document « DOC-12 review ».');
  const named: AiMutationPreview = {
    ...document,
    current_values: { ...document.current_values, target_ref: 'DOC-1', target_title: 'DOC-1 Runbook' },
  };
  assert.equal(summary(operation, named, 'fr'), 'Suppression du document « Runbook ».');
  assert.equal(
    operation.presentPreview(document, 'fr').changes.deletion.to,
    [
      '- Versions : 2',
      '- Pièces jointes : 1',
      '- Documents qui le citent : 1',
      "- Documents qu'il cite : 1",
      '- Liens aux applications : 1',
      '- Liens aux actifs : 1',
      '- Liens aux projets : 1',
      '- Liens aux demandes : 1',
      '- Liens aux tâches : 1',
      '- Liens aux sites : 1',
      '- Liens aux connexions : 1',
      '- Liens aux interfaces : 1',
      '- Liens aux incidents : 1',
      '- Documents créés depuis ce modèle : 1',
      '- En cours de relecture. La suppression reste possible.',
      '- Verrouillé pour édition par Camille Roux. La suppression reste possible.',
      '',
      'Les fiches liées restent.',
    ].join('\n'),
  );
  // A linked family the person does not read is counted among the other links, unnamed.
  const hiddenDocument: AiMutationPreview = {
    ...document,
    current_values: {
      ...document.current_values,
      counts: { versions: 1 },
      hidden: 3,
      in_review: false,
      lock_holder: null,
    },
  };
  assert.equal(
    operation.presentPreview(hiddenDocument, 'fr').changes.deletion.to,
    "- Versions : 1\n- D'autres rattachements : 3\n\nLes fiches liées restent.",
  );
  // A budget line's unnamed count may hold its tasks, which are deleted: no closing that says they stay.
  assert.equal(
    deletionImpactText('fr', 'budget_lines', { counts: { amount_versions: 1 }, hidden: 1 }),
    "- Versions avec des montants : 1\n- D'autres rattachements : 1",
  );
  assert.equal(
    deletionImpactText('fr', 'budget_lines', { counts: { contracts: 1 }, hidden: 1 }),
    "- Liens aux contrats : 1\n- D'autres rattachements : 1\n\nLes fiches liées restent.",
  );
  console.log('  delete_record summary and card: OK');
}

// The interface target model's lines of the delete and removal cards: named, in four languages, a long
// list capped; with the model off, the removal card is the one of before (no line, nothing stored).
function testInterfaceTargetModelCards() {
  const operation = make(DeleteRecordAiMutationOperation);
  const sharing = {
    instances: [{ environment: 'prod', name: null }, { environment: 'qa', name: 'Nightly' }, { environment: 'qa', name: null, unnamed: 0 }],
    configs_kept: [{ name: 'SAP extract', environment: 'prod', usages: 1 }, { name: 'SAP extract', environment: 'prod', applications: 'ERP → CRM', usages: 2 }],
    configs_unused: [{ name: 'SAP extract', environment: 'qa → prod' }],
    legs_unused: ['CRM load'],
  };
  const card = preview({
    tool_name: 'delete_record', target_entity_type: 'interfaces', target_entity_id: 'int-4',
    current_values: { target_ref: 'INT-4', target_title: 'INT-4 - Orders', counts: { bindings: 2 }, interface_sharing: sharing },
  });
  const expected: Record<AiWriteLanguage, string[]> = {
    en: ['- Bindings: 2', '- Instances deleted: Prod, QA · Nightly, QA · No name',
      '- Shared configurations that lose a usage (kept): SAP extract (Prod, 1 usage left), SAP extract (Prod, ERP → CRM, 2 usages left)',
      '- Shared configurations left without usage (kept): SAP extract (QA → Prod)',
      '- Half-interfaces left without interface (kept): CRM load', '', 'The connections stay.'],
    fr: ['- Liaisons : 2', '- Instances supprimées : Prod, QA · Nightly, QA · Sans nom',
      '- Configurations partagées qui perdent un usage (conservées) : SAP extract (Prod, 1 usage restant), SAP extract (Prod, ERP → CRM, 2 usages restants)',
      '- Configurations partagées qui restent sans usage (conservées) : SAP extract (QA → Prod)',
      '- Demi-interfaces qui restent sans interface (conservées) : CRM load', '', 'Les connexions sont conservées.'],
    de: ['- Bindungen: 2', '- Gelöschte Instanzen: Prod, QA · Nightly, QA · Ohne Namen',
      '- Gemeinsame Konfigurationen, die eine Verwendung verlieren (bleiben erhalten): SAP extract (Prod, 1 verbleibende Verwendung), SAP extract (Prod, ERP → CRM, 2 verbleibende Verwendungen)',
      '- Gemeinsame Konfigurationen ohne weitere Verwendung (bleiben erhalten): SAP extract (QA → Prod)',
      '- Halbschnittstellen ohne Schnittstelle (bleiben erhalten): CRM load', '', 'Die Verbindungen bleiben erhalten.'],
    es: ['- Enlaces: 2', '- Instancias eliminadas: Prod, QA · Nightly, QA · Sin nombre',
      '- Configuraciones compartidas que pierden un uso (se conservan): SAP extract (Prod, 1 uso restante), SAP extract (Prod, ERP → CRM, 2 usos restantes)',
      '- Configuraciones compartidas que quedan sin uso (se conservan): SAP extract (QA → Prod)',
      '- Medias interfaces que quedan sin interfaz (se conservan): CRM load', '', 'Las conexiones se conservan.'],
  };
  for (const language of ['en', 'fr', 'de', 'es'] as const) {
    assert.equal(operation.presentPreview(card, language).changes.deletion.to, expected[language].join('\n'), language);
  }
  // Two usages left, and a long list: ten names, then the rest counted.
  const long = deletionImpactText('fr', 'interfaces', { counts: {}, sharing: {
    instances: Array.from({ length: 12 }, (_, index) => ({ environment: 'Prod', name: null, unnamed: index + 1 })),
    configs_kept: [{ name: 'SAP', environment: 'Prod', usages: 2 }], configs_unused: [], legs_unused: [],
  } });
  assert.match(long, /Instances supprimées : Prod · Sans nom 1, .*Prod · Sans nom 10, \+2\n/);
  assert.match(long, /SAP \(Prod, 2 usages restants\)/);
  // A card without the model's lines reads as before.
  assert.equal(operation.presentPreview({ ...card, current_values: { ...card.current_values, interface_sharing: undefined } }, 'en').changes.deletion.to,
    '- Bindings: 2\n\nThe connections stay.');

  const deployment = (environment: string, name: string | null) => ({ id: `d-${name}`, application_id: 'app', environment, name, companies: [], shared: false, alone: true });
  const items = [{
    type: 'interface_instance', action: 'remove_companies', id: 'p1', reference: 'INT-4', name: 'Orders', companies: [{ id: 'c1', name: 'Armor' }],
    interface_instance: { interface_id: 'i4', environment: 'qa', name: 'Nightly', kept: [{ id: 'c2', name: 'Breizh' }] },
  }, {
    type: 'interface_instance', action: 'remove_companies', id: 'p2', reference: 'INT-4', name: 'Orders', companies: [{ id: 'c1', name: 'Armor' }],
    interface_instance: { interface_id: 'i4', environment: 'qa', name: null, kept: [], unnamed: 2, path: { source: deployment('qa', 'ERP'), target: deployment('qa', 'CRM') } },
  }] as any[];
  const steps = [
    { interface_id: 'i5', reference: 'INT-5', name: 'Stock', environment: 'prod', leg_type: 'extract', order_index: 0, interface_instance_id: 'p5' },
    { interface_id: 'i5', reference: 'INT-5', name: 'Stock', environment: 'prod', leg_type: 'load', order_index: 1, interface_instance_id: 'p5' },
  ];
  const before = Features.INTERFACE_TARGET_MODEL;
  try {
    Features.INTERFACE_TARGET_MODEL = true;
    const on = companyRemovalCardChanges(items, 'fr', false, steps);
    assert.deepEqual(on.interface_instances_restricted?.relation_items?.from.map((item) => item.name),
      ['INT-4 - Orders, QA · Nightly (Armor)', 'INT-4 - Orders, QA · Sans nom 2 (Armor)'], 'the rule of the tab, never the route');
    assert.equal(on.interface_instances_restricted?.label, 'Interface instances that lose the company');
    assert.deepEqual(on.unbound_steps?.relation_items?.from, [{ name: 'INT-5 - Stock, Prod', role: null, contents: { legs: 2 } }]);
    assert.equal(on.unbound_steps?.from, 'INT-5 - Stock, Prod (2 legs)', 'the English text for the model');
    const many = companyRemovalCardChanges([], 'en', false, Array.from({ length: 11 }, (_, index) => ({ ...steps[0], interface_id: `i${index}` })));
    assert.equal(many.unbound_steps?.relation_items?.from.length, 11, 'ten named, then the rest counted');
    assert.equal(many.unbound_steps?.relation_items?.from[10].name, '+1');
    Features.INTERFACE_TARGET_MODEL = false;
    assert.deepEqual(companyRemovalCardChanges(items, 'fr', false, steps), {}, 'the model off: the card of before');
  } finally {
    Features.INTERFACE_TARGET_MODEL = before;
  }
  console.log('  interface target model lines of the delete and removal cards: OK');
}

async function testPersonLanguage() {
  assert.equal(aiWriteLanguage('fr-FR'), 'fr');
  assert.equal(aiWriteLanguage('pt'), 'en');
  const reads: unknown[][] = [];
  const manager = { query: async (_sql: string, params: unknown[]) => { reads.push(params); return [{ locale: 'es' }]; } } as any;
  assert.equal(await personWriteLanguage(manager, 'tenant-1', 'user-1'), 'es');
  assert.deepEqual(reads, [['tenant-1', 'user-1']]);
  assert.equal(await personWriteLanguage(manager, 'tenant-1', null), 'en');
  // The profile wins over the screen; without a profile language, the screen's (the browser's) settles it.
  assert.equal(await personWriteLanguage(manager, 'tenant-1', 'user-1', 'fr'), 'es');
  const noLocale = { query: async () => [{ locale: null }] } as any;
  assert.equal(await personWriteLanguage(noLocale, 'tenant-1', 'user-1', 'fr'), 'fr');
  assert.equal(await personWriteLanguage(noLocale, 'tenant-1', 'user-1', null), 'en');
  assert.equal(await personWriteLanguage(noLocale, 'tenant-1', 'user-1'), 'en');
  // The browser's languages, in its order: the first one the interface has, as the screen picks it.
  assert.equal(screenLanguageOf('fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7'), 'fr');
  assert.equal(screenLanguageOf('it-IT,it;q=0.9,de;q=0.8'), 'de');
  assert.equal(screenLanguageOf('en-GB,fr;q=0.5'), 'en');
  assert.equal(screenLanguageOf('pt-BR'), null);
  assert.equal(screenLanguageOf(''), null);
  assert.equal(screenLanguageOf(undefined), null);
  assert.equal(screenLanguageOf(['es-ES']), 'es');
}


function testTechnologyVersions() {
  const operation = make(UpdateTechnologyVersionsAiMutationOperation);
  const pending = preview({
    tool_name: 'update_technology_versions',
    target_entity_type: 'technologies',
    target_entity_id: 'tec-1',
    mutation_input: {
      technology_ref: 'TEC-1',
      technology_name: 'PostgreSQL',
      technology_label: 'TEC-1 - PostgreSQL',
      versions: {
        add: [{ label: '17', standard_support_end: '2029-11-08', extended_support_end: null, notes: null }],
        update: [{
          id: 'version-16',
          before: { id: 'version-16', label: '16', standard_support_end: '2028-11-09', extended_support_end: null, notes: null, catalog_key: null },
          next: { standard_support_end: '2028-12-31' },
        }],
      },
    },
    current_values: { target_ref: 'TEC-1', target_title: 'TEC-1 - PostgreSQL' },
  });
  assert.equal(summary(operation, pending, 'en'), 'Update the versions of TEC-1 - PostgreSQL.');
  assert.equal(summary(operation, pending, 'fr'), 'Modification des versions de « TEC-1 - PostgreSQL ».');
  assert.equal(summary(operation, pending, 'de'), 'Versionen von „TEC-1 - PostgreSQL“ ändern.');
  assert.equal(summary(operation, pending, 'es'), 'Modificación de las versiones de «TEC-1 - PostgreSQL».');
  assert.equal(
    operation.presentPreview(pending, 'en').changes.technology_versions.to,
    '- new version 17 (end of support 2029-11-08)\n- 16: end of support 2028-11-09 → 2028-12-31',
  );
  assert.equal(
    operation.presentPreview(pending, 'fr').changes.technology_versions.to,
    '- nouvelle version 17 (fin de support 2029-11-08)\n- 16 : fin de support 2028-11-09 → 2028-12-31',
  );
  const undo = preview({
    ...pending,
    mutation_input: { ...(pending.mutation_input ?? {}), versions: { add: [], update: [] }, kept_versions: ['17'] },
  });
  assert.match(operation.presentPreview(undo, 'fr').changes.technology_versions.to ?? '',
    /^\*\*Conservées\*\*\n- nouvelle version 17 \(l'annulation restaure les versions modifiées, pas la nouvelle\)$/);
}

async function main() {
  testTaskCreation();
  testTaskPriorityScreenLabels();
  testTaskStatusAndAssignee();
  testTicketImport();
  testDocumentCreation();
  testBusinessRecords();
  testFinancialPlanAndRelations();
  testCostCards();
  testFundedEffortCard();
  testRelationRolesForTheCard();
  testAmountsForTheCard();
  testContentsCountText();
  testCardCodesAndFieldOrder();
  testIncidentPreviewsAndWarnings();
  testIncidentNoteAndLinkCards();
  testTechnologyLinkCards();
  testTechnologyVersions();
  testTechnologyPeopleLinksAndAlertsCards();
  testVulnerabilityStateCards();
  testInterfaceInstanceCards();
  testInterfaceSharingCards();
  testInterfaceSharedDefinitionCards();
  testInterfaceSharedConfigCards();
  testInterfaceRouteCards();
  testBudgetLineBulkEditCards();
  testApplicationBulkEditCards();
  testIncidentStateAndConfidentialityCards();
  testDeleteRecordSummaryAndCard();
  testInterfaceTargetModelCards();
  await testDefaultTaskType();
  await testPersonLanguage();
  console.log('ai-write-preview-summaries.spec: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
