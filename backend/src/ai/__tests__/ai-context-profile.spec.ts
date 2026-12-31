import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { backendPath } from '../../common/__tests__/backend-root';
import {
  budgetLineRefFromUrl,
  filterProviderToolsForProfile,
  listAiContextProfiles,
  rankToolsForProfile,
  selectAiContextProfile,
  selectAiContextProfileForTurn,
} from '../ai-context-profile';
import type { AiContextProfileName } from '../ai-context-profile';
import type { AiProviderToolDef } from '../providers/ai-provider.types';

function tool(name: string): AiProviderToolDef {
  return {
    name,
    description: `${name} description`,
    parameters: { type: 'object', properties: {} },
  };
}

async function testSelectsMinimalProfileForDirectGreeting() {
  const profile = selectAiContextProfile('salut');
  assert.equal(profile.name, 'minimal');
  assert.deepEqual(profile.toolNames, []);
}

async function testSelectsKnowledgeProfileForDocumentSearch() {
  const profile = selectAiContextProfile('Find documents about backups');
  assert.equal(profile.name, 'knowledge');
  assert.ok(profile.toolNames.includes('search_knowledge'));
  assert.ok(profile.toolNames.includes('get_document'));
  assert.ok(!profile.toolNames.includes('create_document'));
}

async function testSelectsWriteProfileForDocumentCreationFromEntity() {
  const profile = selectAiContextProfile('create a document from T-48');
  assert.equal(profile.name, 'write_document');
  assert.ok(profile.toolNames.includes('get_entity_detail'));
  assert.ok(profile.toolNames.includes('create_document'));
  assert.ok(!profile.toolNames.includes('web_search'));
}

async function testTaskWriteProfileIncludesBulkAssigneePreviewTool() {
  const profile = selectAiContextProfile('Réassigne les tâches de Friedrich EVA à Nicolas Bertrand.');
  assert.equal(profile.name, 'write_task');
  assert.ok(profile.toolNames.includes('update_task_assignee'));
  assert.ok(profile.toolNames.includes('update_task_assignees'));
  assert.ok(profile.toolNames.includes('prepare_mutation_plan'));
}

async function testSelectsExpectedProfilesForObservedWorkflows() {
  const cases = [
    ['Show me my overdue tasks', 'read_query'],
    ['Show current tasks', 'read_query'],
    ['How many tasks are in progress by status?', 'read_query'],
    ['quel est le dernier document modifié ?', 'knowledge'],
    ['et tu es capable de me dire ce qui a été modifié ?', 'entity_inspection'],
    ["sur la base de ce que tu connais de KANAP, quelle serait LA fonctionnalité à ajouter ou améliorer ?", 'read_query'],
    ['Quelles applications ont été modifiées récemment ?', 'read_query'],
    ['Summarize T-48', 'entity_inspection'],
    ['Create a task to invent sliced bread.', 'write_task'],
    ['Change T-48 status to done.', 'write_task'],
    ['Add a comment to T-48', 'write_task'],
    ['tu peux réassigner les 3 tâches de "Friedrich EVA" à Nicolas Bertrand ?', 'write_task'],
    ['Réassigne les tâches de Friedrich EVA à Nicolas Bertrand.', 'write_task'],
    ['tu peux passer la @T-49 en "en cours" ?', 'write_task'],
    ['tu peux passer la [T-49](/portfolio/tasks/123) en "en cours" ?', 'write_task'],
    ['Change [APP-41](/it/applications/41) status to retired.', 'write_business'],
    ['Publish DOC-151.', 'write_document'],
    ['Link APP-41 to PRJ-12.', 'write_relation'],
    ['Create something useful for onboarding', 'write_general'],
    ['Change ABC-12 status to done.', 'write_general'],
    ["cherche la météo d'obernai pour demain sur internet", 'web'],
    ['What is the latest Windows Server version?', 'web'],
    ['What is the weather forecast for tomorrow?', 'web'],
    // Forecast is a budget column: these are data questions.
    ['What is the total forecast of OPEX items for 2026?', 'read_query'],
    ['Top 5 OPEX items by forecast in 2026', 'read_query'],
  ] as const;

  for (const [prompt, expectedProfile] of cases) {
    assert.equal(selectAiContextProfile(prompt).name, expectedProfile, prompt);
  }
}

async function testFiltersProviderToolsForProfile() {
  const profile = selectAiContextProfile('cherche la meteo pour demain sur internet');
  const selected = filterProviderToolsForProfile(
    [
      tool('web_search'),
      tool('query_entities'),
      tool('create_task'),
    ],
    profile,
  );
  assert.deepEqual(selected.map((item) => item.name), ['web_search']);
}

async function testNonWebProfilesOfferEveryToolInOneOrder() {
  const profile = selectAiContextProfile('Show me overdue tasks');
  const selected = filterProviderToolsForProfile(
    [
      tool('web_search'),
      tool('create_task'),
      tool('query_entities'),
      tool('search_all'),
    ],
    profile,
  );

  assert.deepEqual(
    selected.map((item) => item.name),
    ['create_task', 'query_entities', 'search_all'],
  );
  // The prompt's list puts the profile's own tools first.
  assert.deepEqual(rankToolsForProfile(selected, profile).map((item) => item.name), ['search_all', 'query_entities', 'create_task']);

  // The definitions open the request: one order in every profile keeps them in the providers' caches,
  // and a tool that comes and goes (web search, undo) moves none of the others.
  const registry = ['undo_preview', 'web_search', 'create_task', 'query_entities', 'search_all'].map(tool);
  for (const candidate of listAiContextProfiles()) {
    if (candidate.promptMode === 'minimal' || candidate.promptMode === 'web') continue;
    const names = filterProviderToolsForProfile(registry, candidate).map((item) => item.name);
    assert.deepEqual(names.slice(0, 3), ['create_task', 'query_entities', 'search_all'], candidate.name);
    assert.equal(names[3], 'undo_preview', candidate.name);
  }
}

function testIncidentWritesChooseTheBusinessRecordTools() {
  for (const prompt of [
    'Crée un incident sur la messagerie',
    'Crée un incident INC-7 sur la messagerie',
    'Mets à jour l’incident INC-7',
    'Clos INC-7',
    'Ferme INC-7',
    'Passe INC-7 en résolu',
    'Ouvre un incident sur la messagerie',
    'Déclare un incident de messagerie',
    'Signale un incident de messagerie',
    'Open an incident on the mail server',
    'Report an incident on the mail server',
    'Log an incident on the mail server',
  ]) {
    const profile = selectAiContextProfile(prompt);
    assert.equal(profile.name, 'write_business', prompt);
    assert.ok(profile.toolNames.includes('create_business_record'), `${prompt}: create tool`);
    assert.ok(profile.toolNames.includes('update_business_record'), `${prompt}: update tool`);
    assert.equal(profile.toolNames.includes('update_task_status'), false, `${prompt}: never a task write`);
  }

  // The journal and the links have their own tools in the business profile.
  for (const prompt of [
    'Ajoute une note à INC-7',
    'Note dans le journal de l’incident de messagerie : bascule effectuée',
    'Ajoute une note sur l’incident mail',
    'Log a note on the mail incident',
    'Lie APP-2 à INC-3',
    'lie l’incident INC-3 à l’application APP-2',
    'Rattache APP-2 à INC-3',
    'Associe APP-2 à INC-3',
    'Ajoute l’incident INC-3 à l’actif AST-12',
    'Link APP-2 to INC-3',
  ]) {
    const profile = selectAiContextProfile(prompt);
    assert.equal(profile.name, 'write_business', prompt);
    assert.ok(profile.toolNames.includes('add_incident_note'), `${prompt}: note tool`);
    assert.ok(profile.toolNames.includes('update_incident_links'), `${prompt}: link tool`);
  }

  // The administrator's reopen, cancel and confidentiality actions live in the business profile.
  for (const prompt of [
    'Rouvre INC-3',
    'Annule INC-3',
    'Reopen INC-3',
    'Cancel INC-3',
    'Lève la confidentialité de INC-3',
    'Rends INC-3 public',
    'Rends INC-3 plus confidentiel',
  ]) {
    const profile = selectAiContextProfile(prompt);
    assert.equal(profile.name, 'write_business', prompt);
    assert.ok(profile.toolNames.includes('change_incident_state'), `${prompt}: state tool`);
    assert.ok(profile.toolNames.includes('set_incident_confidentiality'), `${prompt}: confidentiality tool`);
  }

  // Without an INC reference, a confidentiality phrase is still a write: the person leaves the
  // reference implicit, the tool resolves it.
  for (const prompt of ['plus confidentiel', 'lève la confidentialité']) {
    const profile = selectAiContextProfile(prompt);
    assert.equal(profile.name, 'write_business', prompt);
    assert.equal(profile.promptMode, 'write', prompt);
    assert.ok(profile.toolNames.includes('set_incident_confidentiality'), `${prompt}: confidentiality tool`);
  }

  // A follow-up task on an incident goes to the task profile, before the incident intent.
  for (const prompt of [
    'Crée une tâche pour suivre l’incident de messagerie',
    'Create a task to follow the mail incident',
    'Crée une tâche sur INC-7',
  ]) {
    const profile = selectAiContextProfile(prompt);
    assert.equal(profile.name, 'write_task', prompt);
    assert.ok(profile.toolNames.includes('create_task'), `${prompt}: create task`);
    assert.equal(profile.toolNames.includes('update_incident_links'), false, `${prompt}: not a link write`);
  }

  // A status word in a question is a read, never a write.
  for (const prompt of [
    'INC-3 est-il clos ?',
    'Quand INC-3 a-t-il été résolu ?',
    'Qui a fermé INC-3 ?',
    'INC-3 a-t-il été rouvert ?',
    'Is INC-3 closed?',
    'When was INC-3 resolved?',
    'Who closed INC-3?',
    'Has INC-3 been reopened?',
  ]) {
    const profile = selectAiContextProfile(prompt);
    assert.equal(profile.name, 'entity_inspection', prompt);
    assert.equal(profile.toolNames.includes('update_business_record'), false, `${prompt}: no incident write`);
    assert.equal(profile.toolNames.includes('update_incident_links'), false, `${prompt}: no link write`);
    assert.equal(profile.toolNames.includes('change_incident_state'), false, `${prompt}: no state write`);
    assert.equal(profile.toolNames.includes('set_incident_confidentiality'), false, `${prompt}: no confidentiality write`);
  }
}

function testIncidentReadsAndLinkVerbsFromReview() {
  // The French unlink verbs (and their infinitives) choose the incident link tool.
  for (const prompt of [
    'Délie APP-2 de INC-3',
    'Retire APP-2 de INC-3',
    'Enlève AST-12 de INC-3',
    'Détache APP-2 de INC-3',
    'Délier APP-2 de INC-3',
  ]) {
    const profile = selectAiContextProfile(prompt);
    assert.equal(profile.name, 'write_business', prompt);
    assert.ok(profile.toolNames.includes('update_incident_links'), `${prompt}: link tool`);
  }

  // Reading the journal, the notes or the record is not a write.
  for (const prompt of [
    'Montre le journal de INC-3',
    'Show the log of INC-3',
    'Quelles notes sur INC-3',
    'Affiche les notes de INC-3',
    'Ouvre la fiche de l’incident INC-3',
    'Open the incident INC-3',
  ]) {
    const profile = selectAiContextProfile(prompt);
    assert.notEqual(profile.promptMode, 'write', prompt);
    assert.equal(profile.toolNames.includes('add_incident_note'), false, `${prompt}: no note write`);
    assert.equal(profile.toolNames.includes('update_incident_links'), false, `${prompt}: no link write`);
  }

  // A creation followed by a link stays a business write.
  const plan = selectAiContextProfile('Crée l’incident puis lie-le à AST-12 et APP-3');
  assert.equal(plan.name, 'write_business');
  assert.ok(plan.toolNames.includes('create_business_record'));
  assert.ok(plan.toolNames.includes('update_incident_links'));

  // "Résous INC-3" changes the incident status.
  const resolved = selectAiContextProfile('Résous INC-3');
  assert.equal(resolved.name, 'write_business');
  assert.ok(resolved.toolNames.includes('update_business_record'));

  // Closing a task reference goes to the task tools.
  for (const prompt of ['Clos la tâche T-4', 'Clos le ticket T-4']) {
    const profile = selectAiContextProfile(prompt);
    assert.equal(profile.name, 'write_task', prompt);
    assert.ok(profile.toolNames.includes('update_task_status'), `${prompt}: task status tool`);
    assert.equal(profile.toolNames.includes('update_business_record'), false, `${prompt}: not an incident write`);
  }

  // No tool closes a GLPI ticket, so the message stays a read request.
  assert.notEqual(selectAiContextProfile('Ferme le ticket GLPI 123').promptMode, 'write');
}

function testDeleteRecordFollowsTheFamilyWriteProfiles() {
  for (const prompt of [
    'Supprime la tâche T-42',
    'Supprime le contact Camille Roux',
    'Supprime la location LOC-1',
    'Supprime la ligne OPEX BL-42',
    "Supprime l'interface INT-7",
    'Supprime la connexion CON-4',
    'Supprime le document DOC-12',
  ]) {
    const profile = selectAiContextProfile(prompt);
    assert.equal(profile.promptMode, 'write', prompt);
    assert.ok(profile.toolNames.includes('delete_record'), prompt);
  }
  // The financial write profile can delete a line too.
  const financial = selectAiContextProfile('Update the notes of [line](/ops/budget/BL-42)');
  assert.equal(financial.name, 'write_financial');
  assert.ok(financial.toolNames.includes('delete_record'));
  console.log('  delete_record follows the task, contact, location, document, budget line, connection and interface write profiles: OK');
}

function testBlReferenceNeedsABudgetWord() {
  // "BL" is also a delivery note ("bon de livraison"): without a budget word it names no line.
  assert.equal(selectAiContextProfile('Supprime le BL-123').name, 'write_general');
  assert.equal(selectAiContextProfile('Le bon de livraison BL-123 est arrivé').name, 'entity_inspection');
  // A budget word keeps the line: "ligne", "budget", "OPEX", "CAPEX", "line".
  assert.equal(selectAiContextProfile('Delete budget line OPEX BL-42').name, 'write_financial');
  assert.equal(selectAiContextProfile('Supprime la ligne BL-42').name, 'write_financial');
  console.log('  BL-n names a budget line only with a budget word: OK');
}

async function testContinuationInheritsOpenWriteRequestProfile() {
  const profile = selectAiContextProfileForTurn([
    { role: 'user', content: 'tu peux ajouter un commentaire à la [T-49](/portfolio/tasks/123) ?' },
    { role: 'assistant', content: 'Je peux ajouter un commentaire à la tâche T-49. Quel contenu souhaitez-vous y inscrire ?' },
    { role: 'user', content: '"Jalopeno for the win"' },
  ]);

  assert.equal(profile.name, 'write_task');
  assert.ok(profile.toolNames.includes('add_task_comment'));
}

async function testPreviewCorrectionInheritsWriteRequestProfile() {
  const profile = selectAiContextProfileForTurn([
    { role: 'user', content: 'Ajoute le commentaire "allo ?" à toutes les tâches en retard' },
    { role: 'assistant', content: 'Veuillez approuver les 21 previews ci-dessus et rejeter les 6 previews correspondantes aux tâches done.' },
    { role: 'user', content: "mais... là il n'y en avait qu'une !" },
  ]);

  assert.equal(profile.name, 'write_task');
  assert.ok(profile.toolNames.includes('prepare_mutation_plan'));
  assert.ok(profile.toolNames.includes('add_task_comment'));
}

async function testTargetSetCorrectionInheritsWriteRequestProfile() {
  const examples = [
    'Exclus les tâches déjà fermées.',
    "c'est une relance ! je ne veux mettre ce message qu'aux tâches qui sont encore en cours.",
  ];

  for (const prompt of examples) {
    const profile = selectAiContextProfileForTurn([
      { role: 'user', content: 'Ajoute le commentaire "allo ?" à toutes les tâches en retard' },
      { role: 'assistant', content: 'Les 27 previews sont prêtes. Voulez-vous les approuver toutes pour exécution ?' },
      { role: 'user', content: prompt },
    ]);

    assert.equal(profile.name, 'write_task', prompt);
    assert.ok(profile.toolNames.includes('prepare_mutation_plan'), prompt);
    assert.ok(profile.toolNames.includes('add_task_comment'), prompt);
  }
}

async function testExplicitNewIntentDoesNotInheritOpenWriteRequestProfile() {
  const profile = selectAiContextProfileForTurn([
    { role: 'user', content: 'tu peux ajouter un commentaire à la [T-49](/portfolio/tasks/123) ?' },
    { role: 'assistant', content: 'Quel contenu souhaitez-vous y inscrire ?' },
    { role: 'user', content: 'Show me overdue tasks' },
  ]);

  assert.equal(profile.name, 'read_query');
  assert.ok(!profile.toolNames.includes('add_task_comment'));
}

async function testReadOnlyModifiedDocumentFollowUpKeepsInspectionTools() {
  const profile = selectAiContextProfileForTurn([
    { role: 'user', content: 'quel est le dernier document modifié ?' },
    {
      role: 'assistant',
      content: 'Le dernier document modifié est DOC-161 — "INT-5 - O365 to SAP - Specification".',
    },
    { role: 'user', content: 'et tu es capable de me dire ce qui a été modifié ?' },
  ]);

  assert.equal(profile.name, 'entity_inspection');
  assert.ok(profile.toolNames.includes('get_document'));
  assert.ok(!profile.toolNames.includes('update_document_content'));
}

async function testTechnologyReferencesAndRelatedRecords() {
  const listing = selectAiContextProfile('Which applications use PostgreSQL?');
  assert.equal(listing.name, 'read_query');
  assert.ok(listing.toolNames.includes('get_entity_context'), 'a read question can open the related records of a record it names');

  for (const prompt of ['Summarize TEC-3', 'What runs [TEC-3](/it/technologies/0b6f8f2c-1f2a-4c1e-9f55-2f8a3c1d7e01)?']) {
    const profile = selectAiContextProfile(prompt);
    assert.equal(profile.name, 'entity_inspection', prompt);
    assert.ok(profile.toolNames.includes('get_entity_context'), prompt);
  }

  // A technology record is a business write now; the tool that changes its fields arrives in
  // lot 4, while its links are written by `update_technology_links`.
  const technologyWrite = selectAiContextProfile('Update the lifecycle of TEC-3');
  assert.equal(technologyWrite.name, 'write_business');
  assert.ok(technologyWrite.toolNames.includes('update_technology_links'));
}

// The maintainer's conversation on dev: Plaid offers to list the users, the reply "oui" got no tool.
const DATA_ACCESS_CONVERSATIONS = [
  {
    question: 'Qui a un accès limité aux données et à quoi ?',
    answer: "Je ne lis pas l'accès aux données : il se règle dans Administration › Accès aux données.\n\n"
      + 'Je peux en revanche lister les utilisateurs et leurs rôles… Dites-moi si vous voulez que je le fasse.',
    replies: ['oui', 'Oui.', 'ok', 'vas-y', "d'accord", 'oui, vas-y'],
  },
  {
    question: 'Who has limited data access, and to what?',
    answer: 'I do not read data access: it is set in Administration › Data access.\n\n'
      + 'I can list the users and their roles instead. Let me know if you want me to.',
    replies: ['yes', 'ok', 'go ahead', 'yes please'],
  },
  {
    question: 'Wer hat eingeschränkten Datenzugriff und worauf?',
    answer: 'Den Datenzugriff lese ich nicht: Er wird unter Administration › Datenzugriff eingestellt.\n\n'
      + 'Ich kann stattdessen die Benutzer und ihre Rollen auflisten. Soll ich das tun?',
    replies: ['ja', 'ok', 'ja, bitte'],
  },
  {
    question: '¿Quién tiene acceso limitado a los datos y a qué?',
    answer: 'No leo el acceso a los datos: se configura en Administración › Acceso a los datos.\n\n'
      + 'Puedo listar los usuarios y sus roles. ¿Quiere que lo haga?',
    replies: ['sí', 'ok', 'vale', 'adelante'],
  },
];

async function testAcceptingAReadOfferKeepsReadTools() {
  for (const conversation of DATA_ACCESS_CONVERSATIONS) {
    for (const reply of conversation.replies) {
      const profile = selectAiContextProfileForTurn([
        { role: 'user', content: conversation.question },
        { role: 'assistant', content: conversation.answer },
        { role: 'user', content: reply },
      ]);
      assert.equal(profile.name, 'read_query', reply);
      assert.ok(profile.toolNames.includes('query_entities'), reply);
    }
  }

  // A greeting, then an offer: the reply takes the profile of what was offered.
  const afterGreeting = selectAiContextProfileForTurn([
    { role: 'user', content: 'bonjour' },
    { role: 'assistant', content: 'Bonjour ! Voulez-vous que je liste vos tâches en retard ?' },
    { role: 'user', content: 'oui' },
  ]);
  assert.equal(afterGreeting.name, 'read_query');

  // A write word that describes the data does not turn the accepted read into a write.
  const describedWrite = selectAiContextProfileForTurn([
    { role: 'user', content: 'Qui a un accès limité aux données et à quoi ?' },
    {
      role: 'assistant',
      content: 'Je peux lister les utilisateurs et leurs rôles, qui disent qui peut modifier le budget. Dites-moi si vous voulez que je le fasse.',
    },
    { role: 'user', content: 'oui' },
  ]);
  assert.equal(describedWrite.promptMode, 'read');
}

async function testAcceptingAWriteOfferGetsTheWriteProfile() {
  // The write the assistant proposed after a read: the confirmation is a write (previews, approval).
  const profile = selectAiContextProfileForTurn([
    { role: 'user', content: 'Liste mes tâches en retard' },
    { role: 'assistant', content: 'Deux tâches sont en retard : T-4 et T-7.\n\nVoulez-vous que je passe T-4 en cours ?' },
    { role: 'user', content: 'oui' },
  ]);
  assert.equal(profile.name, 'write_task');
  assert.ok(profile.toolNames.includes('update_task_status'));

  // The confirmation of an open write request keeps its profile, as before.
  const confirmation = selectAiContextProfileForTurn([
    { role: 'user', content: 'Crée une tâche pour relancer le fournisseur' },
    { role: 'assistant', content: 'Je prépare la tâche « Relancer le fournisseur ». Voulez-vous que je la crée ?' },
    { role: 'user', content: 'oui' },
  ]);
  assert.equal(confirmation.name, 'write_task');
  assert.match(confirmation.reason, /continuation of previous write request/);
}

async function testShortAnswersToAQuestionKeepTheirProfile() {
  // A name: the inspection asked for continues.
  const name = selectAiContextProfileForTurn([
    { role: 'user', content: 'Résume les commentaires de cette application' },
    { role: 'assistant', content: 'Quelle application voulez-vous que je résume ?' },
    { role: 'user', content: 'CheeseTrack' },
  ]);
  assert.equal(name.name, 'entity_inspection');

  // A choice: the document search continues.
  const choice = selectAiContextProfileForTurn([
    { role: 'user', content: 'Trouve les documents sur les sauvegardes' },
    { role: 'assistant', content: "J'en trouve 12. Voulez-vous seulement les publiés ou aussi les brouillons ?" },
    { role: 'user', content: 'les publiés seulement' },
  ]);
  assert.equal(choice.name, 'knowledge');
  assert.ok(choice.toolNames.includes('search_knowledge'));

  // A number: the web lookup keeps the web search.
  const number = selectAiContextProfileForTurn([
    { role: 'user', content: 'What is the latest Windows Server version?' },
    { role: 'assistant', content: 'Which edition do you mean: 1 (Standard), 2 (Datacenter) or 3 (Essentials)?' },
    { role: 'user', content: '2' },
  ]);
  assert.equal(number.name, 'web');
  assert.ok(number.toolNames.includes('web_search'));
}

async function testThanksAndPlainAcknowledgementsStayMinimal() {
  for (const answer of [
    'Deux tâches sont en retard : T-4 et T-7.',
    'Deux tâches sont en retard : T-4 et T-7. Voulez-vous le détail ?',
  ]) {
    const thanks = selectAiContextProfileForTurn([
      { role: 'user', content: 'Liste mes tâches en retard' },
      { role: 'assistant', content: answer },
      { role: 'user', content: 'merci' },
    ]);
    assert.equal(thanks.name, 'minimal', answer);
  }

  // "ok" after an answer that asks nothing and offers nothing.
  const acknowledgement = selectAiContextProfileForTurn([
    { role: 'user', content: 'Liste mes tâches en retard' },
    { role: 'assistant', content: 'Deux tâches sont en retard : T-4 et T-7.' },
    { role: 'user', content: 'ok' },
  ]);
  assert.equal(acknowledgement.name, 'minimal');

  // A new question after an assistant question is a request of its own.
  const question = selectAiContextProfileForTurn([
    { role: 'user', content: 'What is the latest Windows Server version?' },
    { role: 'assistant', content: 'Windows Server 2025. Anything else?' },
    { role: 'user', content: 'Who uses CheeseTrack?' },
  ]);
  assert.equal(question.name, 'read_query');
}

// Questions about where a setting is set, and writes that open with "where", in the four languages,
// with the profile the classifier gave them before find_setting (taken from that version).
const WHERE_QUESTIONS: Array<[string, AiContextProfileName]> = [
  ['Où se règle la devise de reporting ?', 'read_query'],
  ['Où règle-t-on le serveur SMTP ?', 'read_query'],
  ['Où modifier la devise de reporting ?', 'write_general'],
  ['Où se règle le fuseau horaire de l\'organisation ?', 'read_query'],
  ['Where is the reporting currency set?', 'write_general'],
  ['Where do I set the reporting currency?', 'write_general'],
  ['Where can I change the reporting currency?', 'write_general'],
  ['Wo stellt man die Reporting-Währung ein?', 'read_query'],
  ['Wo kann ich die Reporting-Währung ändern?', 'read_query'],
  ['¿Dónde se configura la moneda de reporting?', 'read_query'],
  ['¿Dónde puedo cambiar la moneda de reporting?', 'read_query'],
  ['Où dois-je changer la devise ?', 'write_general'],
  ['Where should I set the currency?', 'write_general'],
  ['Wo ändere ich die Währung?', 'read_query'],
  ['¿Dónde cambio la moneda?', 'read_query'],
  ['Where can you change the currency?', 'write_general'],
  ['Where would you set the reporting currency?', 'write_general'],
  ['¿Dónde puedes cambiar la moneda?', 'read_query'],
  ['Wo ändere ich bitte die Sprache?', 'read_query'],
  ['¿Dónde se puede cambiar la moneda de reporting?', 'read_query'],
  ['Where do I set the currency and change the language?', 'write_general'],
  ['Where can I change the currency, please?', 'write_general'],
  ['Où se règle la devise, s\'il vous plaît ?', 'read_query'],
  ['Où se règle la devise, dites-moi ?', 'read_query'],
  ['¿Dónde se cambia la moneda, por favor?', 'read_query'],
  ['Where is the SAP migration project, kindly set its status to done?', 'write_task'],
  ['Where is the SAP migration project, just set its status to done?', 'write_task'],
  ['Where is the SAP migration project, I need you to set its status to done?', 'write_task'],
  ['Where is the SAP migration project, let\'s set its status to done?', 'write_task'],
  ['Where is the SAP migration project; set its status to done?', 'write_task'],
  ['Where is the Acme contract, I\'d like you to change its end date to June 30?', 'write_business'],
  ['Où est le projet Migration SAP, tu peux changer son statut en terminé ?', 'write_task'],
  ['Où est le projet Migration SAP, change son statut en terminé ?', 'write_task'],
  ['Où est le projet Migration SAP, modifie son statut en terminé ?', 'write_task'],
  ['Où est le projet Migration SAP, je veux que tu changes son statut en terminé ?', 'read_query'],
  ['Où est le projet Migration SAP, tu pourrais changer son statut en terminé ?', 'write_task'],
  ['Où est le contrat Acme, il faut changer sa date de fin au 30 juin ?', 'write_business'],
  ['Où se règle la devise de reporting, je voudrais la passer en USD ?', 'write_general'],
  ['Wo ist das Projekt SAP-Migration, du kannst den Status auf erledigt ändern?', 'read_query'],
  ['¿Dónde está el proyecto Migración SAP, me cambias el estado a terminado?', 'read_query'],
  ['Where do I set the SAP migration project status to done?', 'write_task'],
  ['Where can you set the SAP migration project to done?', 'write_task'],
  ['Where can I change the owner of the SAP migration project to Alice?', 'write_business'],
  ['Where would you change the end date of the Acme contract to June 30?', 'write_business'],
  ['Where can you set the reporting currency to USD?', 'write_general'],
  ['Where do I change the status of prj-3 to done?', 'write_business'],
  ['Where do I change the status of PRJ 3 to done?', 'write_task'],
  ['Where do I set the status of “Migration SAP” to done?', 'write_task'],
  ['Where do I change the status of project 3 to done?', 'write_task'],
  ['Where do I set T4 to done?', 'write_task'],
  ['Where can I set task T-4 to done?', 'write_task'],
  ['Where do I set every overdue task to done?', 'write_task'],
  ['Where do I change the assignee of all Alice\'s tasks to Bob?', 'write_task'],
  ['Où mets-tu le statut du projet Migration SAP à terminé ?', 'read_query'],
  ['Où changes-tu le statut du projet Migration SAP en terminé ?', 'read_query'],
  ['Où modifier le statut du projet Migration SAP en terminé ?', 'write_task'],
  ['Où changer la date de fin du contrat Acme au 30 juin ?', 'write_business'],
  ['Où régler la devise de reporting sur USD ?', 'read_query'],
  ['Où modifier le responsable de « Migration SAP » pour Alice ?', 'write_general'],
  ['Où changer toutes les tâches en retard en terminé ?', 'write_task'],
  ['Où modifier le statut de prj-3 en terminé ?', 'write_business'],
  ['Wo ändere ich den Status des Projekts SAP-Migration auf erledigt?', 'read_query'],
  ['Wo setzt du den Status von prj-3 auf erledigt?', 'read_query'],
  ['Wo stelle ich die Berichtswährung auf USD?', 'read_query'],
  ['¿Dónde cambio el estado del proyecto Migración SAP a terminado?', 'read_query'],
  ['¿Dónde cambias la moneda de reporting a USD?', 'read_query'],
  ['¿Dónde modifico la fecha de fin del contrato Acme al 30 de junio?', 'read_query'],
  ['Where do I set the currency and language?', 'write_general'],
  ['Where do I set the currency or the language?', 'write_general'],
  ['Where are currency and exchange rates set?', 'write_general'],
  ['Where do I set up web search and the language?', 'write_general'],
  ['Where do I change the theme: dark or light?', 'write_general'],
  ['Où régler les notifications et les rappels ?', 'read_query'],
  ['Où se règlent la couleur et le logo ?', 'read_query'],
  ['Où se règle la devise ou la langue ?', 'read_query'],
  ['Où se règle la recherche web et la langue ?', 'web'],
  ['Wo stelle ich Währung und Sprache ein?', 'read_query'],
  ['Wo stelle ich die Währung oder die Sprache ein?', 'read_query'],
  ['Wo stelle ich die Websuche und die Sprache ein?', 'read_query'],
  ['¿Dónde se configura la moneda y el idioma?', 'read_query'],
  ['¿Dónde cambio el logo o los colores?', 'read_query'],
  ['¿Dónde se configura la búsqueda web y el idioma?', 'web'],
  ['Bonjour, où se règle la devise ?', 'read_query'],
  ['Kad, où se règle la devise ?', 'read_query'],
  ['Où, dans Kadratis, se règle la devise ?', 'read_query'],
  ['Hi Kad, where do I set the currency?', 'write_general'],
  ['Kad, where do I set the currency?', 'write_general'],
  ['Where, in Kadratis, do I set the currency?', 'write_general'],
  ['Hallo, wo stelle ich die Währung ein?', 'read_query'],
  ['Hola, ¿dónde se configura la moneda?', 'read_query'],
  ['Où se règle la recherche web ?', 'web'],
  ['Where do I configure web search?', 'web'],
  ['Wo stelle ich die Websuche ein?', 'read_query'],
  ['¿Dónde se configura la búsqueda web?', 'web'],
];

const TOOLS = [tool('query_entities'), tool('find_setting'), tool('web_search'), tool('update_task_status')];
const offersFindSetting = (profile: ReturnType<typeof selectAiContextProfile>) =>
  filterProviderToolsForProfile(TOOLS, profile).some((item) => item.name === 'find_setting');

/**
 * A question about where a setting is set keeps the profile it had before find_setting, a write
 * included, and that profile offers find_setting; in the reads it comes first.
 */
function testWhereASettingIsSetIsARead() {
  const wrong: string[] = [];
  for (const [prompt, before] of WHERE_QUESTIONS) {
    const profile = selectAiContextProfile(prompt);
    if (profile.name !== before) wrong.push(`${prompt}: ${profile.name}, expected ${before}`);
    if (!offersFindSetting(profile)) wrong.push(`${prompt}: find_setting not offered in ${profile.name}`);
    if (profile.promptMode === 'read' && profile.toolNames[0] !== 'find_setting') wrong.push(`${prompt}: find_setting not first`);
  }
  assert.deepEqual(wrong, []);
  assert.equal(WHERE_QUESTIONS.length, 94);
  // "Ou" (or), a "where" clause, a question followed by a write: the profile they had before find_setting.
  for (const [prompt, expected] of [
    ['Ou alors modifie la date de fin de PRJ-3 au 30 juin', 'write_business'],
    ['Ou plutôt, change le statut de T-4 en terminé', 'write_task'],
    ['Ou bien modifie le budget de BL-12 à 5000', 'write_financial'],
    ['Où en est PRJ-3 ? Change son statut en terminé.', 'write_business'],
    ['Où en est la tâche T-4 ? Modifie sa priorité en haute.', 'write_task'],
    ['Where the status is draft, change it to active for the tasks of PRJ-3', 'write_task'],
    ['Where do I set the owner of PRJ-3 to Alice? Just do it.', 'write_business'],
    ['Wo der Status offen ist, ändere ihn auf erledigt für die Aufgaben von PRJ-3', 'entity_inspection'],
    ['Donde el estado sea borrador, cámbialo a activo en las tareas de PRJ-3', 'entity_inspection'],
    ['Where it says Alice, change the owner of PRJ-3 to Bob', 'write_business'],
  ] as const) {
    assert.equal(selectAiContextProfile(prompt).name, expected, prompt);
  }
  // A change asked for stays a write; find_setting is still offered, to give the page.
  const change = selectAiContextProfile('Mets la devise de reporting à USD');
  assert.equal(change.promptMode, 'write');
  const offered = filterProviderToolsForProfile([tool('query_entities'), tool('find_setting'), tool('write_financial_plan')], change);
  assert.ok(offered.some((item) => item.name === 'find_setting'));
  assert.equal(selectAiContextProfile('Find documents about backups').toolNames[0], 'find_setting', 'first of the knowledge tools');
}

// Writes asked in one question that opens with "where", in the four languages: with and without a
// reference, with and without a request to the assistant, a record named without a reference.
// Each keeps the profile it had before find_setting (taken from the classifier of that version).
const WRITES_OPENING_WITH_WHERE: Array<[string, string]> = [
    ['Where is T-4, and can you change its status to done?', 'write_task'],
    ['Where it says draft, can you change the status of PRJ-3 to active?', 'write_business'],
    ['Where do I set the owner of PRJ-3 to Alice?', 'write_business'],
    ['Where is the SAP migration project, can you set it to done?', 'write_task'],
    ['Where is the SAP migration project, please change its status to done?', 'write_task'],
    ['Where is the reporting currency, could you change it to USD?', 'write_general'],
    ['Where is the SAP migration project, and set its status to done?', 'write_task'],
    ['Où est T-4, et peux-tu changer son statut en terminé ?', 'write_task'],
    ['Où en est PRJ-3, peux-tu changer son statut en terminé ?', 'write_business'],
    ['Où modifier la date de fin de PRJ-3 au 30 juin ?', 'write_business'],
    ['Où est le projet Migration SAP, peux-tu le passer en terminé ?', 'write_task'],
    ['Où est le projet Migration SAP, pouvez-vous changer son statut en terminé ?', 'write_task'],
    ['Où se règle la devise de reporting, merci de la changer en USD ?', 'write_general'],
    ['Où est la devise de reporting, change-la en USD ?', 'write_general'],
    ['Wo ist T-4 und kannst du den Status auf erledigt ändern?', 'entity_inspection'],
    ['Wo ist PRJ-3, können Sie den Status auf aktiv ändern?', 'entity_inspection'],
    ['Wo stelle ich den Verantwortlichen von PRJ-3 ein?', 'entity_inspection'],
    ['Wo ist das Projekt SAP-Migration, kannst du den Status ändern?', 'read_query'],
    ['Wo ist die Berichtswährung, bitte auf USD ändern?', 'read_query'],
    ['¿Dónde está la tarea T-4, puedes cambiar su estado a terminado?', 'entity_inspection'],
    ['¿Dónde está PRJ-3, puede cambiar su estado a activo?', 'entity_inspection'],
    ['¿Dónde cambio el responsable de PRJ-3 a Alicia?', 'entity_inspection'],
    ['¿Dónde está el proyecto Migración SAP, puedes cambiar su estado?', 'read_query'],
    ['¿Dónde está la moneda, por favor cámbiala a USD?', 'read_query'],
];

// The cross product of "where" openings, joining words and write requests, in the four languages:
// each keeps the profile it had before find_setting, which depends on the request alone (taken from
// the classifier of that version).
const WHERE_WRITES: Record<'en' | 'fr' | 'de' | 'es', { openings: string[]; joins: string[]; requests: Array<[string, string, string]> }> = {
  en: {
    openings: ['Where is {o}', 'Where do I find {o}', 'Where can I see {o}'],
    joins: [', ', '; ', ': ', ' and ', ', please ', ', kindly ', ', can you ', ', I need you to ', ', I\'d like you to ', ', just ', ' then '],
    requests: [
      ['the SAP migration project', 'set its status to done', 'write_task'],
      ['the Acme contract', 'change its end date to June 30', 'write_business'],
      ['the reporting currency', 'change it to USD', 'write_general'],
    ],
  },
  fr: {
    openings: ['Où est {o}', 'Où trouver {o}', 'Où se trouve {o}'],
    joins: [', ', ' ; ', ' : ', ' et ', ', tu peux ', ', tu pourrais ', ', peux-tu ', ', merci de ', ', il faut ', ', je voudrais '],
    requests: [
      ['le projet Migration SAP', 'changer son statut en terminé', 'write_task'],
      ['le contrat Acme', 'modifier sa date de fin au 30 juin', 'write_business'],
      ['la devise de reporting', 'la passer en USD', 'write_general'],
    ],
  },
  de: {
    openings: ['Wo ist {o}', 'Wo finde ich {o}', 'Wo sehe ich {o}'],
    joins: [', ', '; ', ': ', ' und ', ', bitte ', ', kannst du ', ', du kannst ', ', ich möchte '],
    requests: [
      ['das Projekt SAP-Migration', 'den Status auf erledigt ändern', 'read_query'],
      ['der Vertrag Acme', 'das Enddatum auf den 30. Juni ändern', 'read_query'],
      ['die Berichtswährung', 'sie auf USD ändern', 'read_query'],
    ],
  },
  es: {
    openings: ['¿Dónde está {o}', '¿Dónde encuentro {o}', '¿Dónde veo {o}'],
    joins: [', ', '; ', ': ', ' y ', ', por favor ', ', puedes ', ', me puedes ', ', quiero '],
    requests: [
      ['el proyecto Migración SAP', 'cambiar su estado a terminado', 'read_query'],
      ['el contrato Acme', 'cambiar su fecha de fin al 30 de junio', 'read_query'],
      ['la moneda de reporting', 'cambiarla a USD', 'read_query'],
    ],
  },
};

function testWritesJoinedToAWhereKeepTheirProfile() {
  const wrong: string[] = [];
  let count = 0;
  for (const [language, { openings, joins, requests }] of Object.entries(WHERE_WRITES)) {
    for (const opening of openings) {
      for (const join of joins) {
        for (const [object, request, expected] of requests) {
          const prompt = `${opening.replace('{o}', object)}${join}${request}${language === 'fr' ? ' ?' : '?'}`;
          const profile = selectAiContextProfile(prompt);
          if (profile.name !== expected) wrong.push(`${prompt}: ${profile.name}, expected ${expected}`);
          if (!offersFindSetting(profile)) wrong.push(`${prompt}: find_setting not offered`);
          count += 1;
        }
      }
    }
  }
  assert.deepEqual(wrong, []);
  assert.equal(count, 333);
}

function testWritesOpeningWithWhereKeepTheirProfile() {
  const wrong = WRITES_OPENING_WITH_WHERE
    .map(([prompt, expected]) => [prompt, expected, selectAiContextProfile(prompt).name])
    .filter(([, expected, got]) => expected !== got)
    .map(([prompt, expected, got]) => `${prompt}: ${got}, expected ${expected}`);
  assert.deepEqual(wrong, []);
  assert.ok(WRITES_OPENING_WITH_WHERE.every(([prompt]) => offersFindSetting(selectAiContextProfile(prompt))));
  // An impersonal "se puede" asks nothing of the assistant: still a setting question.
  assert.equal(selectAiContextProfile('¿Dónde se puede cambiar la moneda de reporting?').toolNames[0], 'find_setting');
}

// One prompt per profile: find_setting is offered in every profile that offers the workspace's tools,
// so that a setting question classed elsewhere still reaches it.
const ONE_PROMPT_PER_PROFILE: Record<string, string> = {
  minimal: 'salut',
  read_query: 'Show me overdue tasks',
  knowledge: 'Find documents about backups',
  entity_inspection: 'Wo ist T-4 und kannst du den Status auf erledigt ändern?',
  write_task: 'Réassigne les tâches de Friedrich EVA à Nicolas Bertrand.',
  write_document: 'create a document from T-48',
  write_business: 'Où en est PRJ-3 ? Change son statut en terminé.',
  write_master_data: 'Rename the supplier Acme to Acme Corp',
  write_financial: 'Ou bien modifie le budget de BL-12 à 5000',
  write_relation: 'Link APP-4 to PRJ-3',
  write_general: 'Where is the reporting currency, could you change it to USD?',
  web: 'cherche la meteo pour demain sur internet',
};

function testFindSettingIsOfferedInEveryProfileWithTools() {
  // Every profile of the classifier that offers a tool offers find_setting.
  const profiles = listAiContextProfiles();
  for (const profile of profiles) {
    const offered = filterProviderToolsForProfile(TOOLS, profile).map((item) => item.name);
    if (offered.length > 0) assert.ok(offered.includes('find_setting'), `${profile.name} offers find_setting`);
  }
  assert.deepEqual(profiles.filter((profile) => filterProviderToolsForProfile(TOOLS, profile).length === 0).map((profile) => profile.name), ['minimal']);
  const source = fs.readFileSync(backendPath('src', 'ai', 'ai-context-profile.ts'), 'utf8');
  const union = /export type AiContextProfileName =([^;]+);/.exec(source)![1];
  const names = [...union.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
  assert.deepEqual(Object.keys(ONE_PROMPT_PER_PROFILE).sort(), [...names].sort(), 'one prompt for each profile');
  assert.equal(profiles.length, names.length);
  for (const [name, prompt] of Object.entries(ONE_PROMPT_PER_PROFILE)) {
    const profile = selectAiContextProfile(prompt);
    assert.equal(profile.name, name, prompt);
    const offered = filterProviderToolsForProfile(TOOLS, profile).map((item) => item.name);
    // The greeting profile offers no tool, the web profile web search and find_setting.
    if (name === 'minimal') assert.deepEqual(offered, [], name);
    else if (name === 'web') assert.deepEqual(offered, ['find_setting', 'web_search'], name);
    else assert.ok(offered.includes('find_setting'), `${name} offers find_setting`);
  }
}

/** A long run of spaces or marks inside a message is read in one pass. */
function testLongRunsAreReadQuickly() {
  const run = 12000;
  const started = performance.now();
  for (const text of [
    `Mets en évidence les lignes${' '.repeat(run)}b`,
    `Mets en évidence les lignes${'\n'.repeat(run)}b`,
    `Create an incident${' '.repeat(run)}b`,
    `Passe TEC-12${' '.repeat(run)}b`,
    `Passe TEC-12${' !'.repeat(run / 2)}b`,
    `Alors${' '.repeat(run)}b`,
  ]) selectAiContextProfile(text);
  const elapsed = performance.now() - started;
  assert.ok(elapsed < 2000, `long runs of spaces and marks were read in ${Math.round(elapsed)} ms`);
  // The spaces around a break and at the end of a sentence do not count.
  for (const text of [
    "Mets en évidence les applications retirées   et   passe leur criticité à basse",
    'Passe TEC-12 en utilitaire',
    'Passe TEC-12 en utilitaire  stp !! ',
    'Passe TEC-12 en utilitaire...',
    'Create an   incident for the outage',
    'Open incident for the outage',
  ]) assert.equal(selectAiContextProfile(text).promptMode, 'write', text);
  assert.equal(selectAiContextProfile('Mets en évidence les lignes   ,   sans centre de coûts').promptMode, 'read');
}

async function run() {
  for (const url of ['/ops/budget/BL-127', '/ops/opex/OPX-7', '/ops/capex/CPX-2']) {
    assert.equal(selectAiContextProfile(`Update the notes of [line](${url})`).name, 'write_financial');
  }
  assert.equal(budgetLineRefFromUrl('/ops/budget/BL-127/budget?year=2027'), 'BL-127');
  assert.equal(budgetLineRefFromUrl('/ops/capex/7/overview'), 'CPX-7');
  assert.equal(budgetLineRefFromUrl('/ops/opex/7/overview'), 'OPX-7');
  assert.equal(budgetLineRefFromUrl('/ops/budget/new'), null);
  await testSelectsMinimalProfileForDirectGreeting();
  await testSelectsKnowledgeProfileForDocumentSearch();
  await testSelectsWriteProfileForDocumentCreationFromEntity();
  await testTaskWriteProfileIncludesBulkAssigneePreviewTool();
  await testSelectsExpectedProfilesForObservedWorkflows();
  await testFiltersProviderToolsForProfile();
  await testNonWebProfilesOfferEveryToolInOneOrder();
  testDeleteRecordFollowsTheFamilyWriteProfiles();
  testBlReferenceNeedsABudgetWord();
  testIncidentWritesChooseTheBusinessRecordTools();
  testIncidentReadsAndLinkVerbsFromReview();
  await testContinuationInheritsOpenWriteRequestProfile();
  await testPreviewCorrectionInheritsWriteRequestProfile();
  await testTargetSetCorrectionInheritsWriteRequestProfile();
  await testExplicitNewIntentDoesNotInheritOpenWriteRequestProfile();
  await testReadOnlyModifiedDocumentFollowUpKeepsInspectionTools();
  await testTechnologyReferencesAndRelatedRecords();
  await testAcceptingAReadOfferKeepsReadTools();
  await testAcceptingAWriteOfferGetsTheWriteProfile();
  await testShortAnswersToAQuestionKeepTheirProfile();
  await testThanksAndPlainAcknowledgementsStayMinimal();
  testWhereASettingIsSetIsARead();
  testWritesOpeningWithWhereKeepTheirProfile();
  testWritesJoinedToAWhereKeepTheirProfile();
  testFindSettingIsOfferedInEveryProfileWithTools();
  testLongRunsAreReadQuickly();
}

void run();
