import '../i18n';
import i18n from 'i18next';
import { describe, expect, it } from 'vitest';
import { getApiErrorMessage, getDocumentSaveErrorMessage, isDataAccessRefusal } from './apiErrorMessage';
import enErrors from '../locales/en/errors.json';
import frErrors from '../locales/fr/errors.json';
import deErrors from '../locales/de/errors.json';
import esErrors from '../locales/es/errors.json';
import { appQueryClient } from '../lib/appQueryClient';
import { csvMessageText } from '../components/csv/csvMessage';
import { withCatalogValueName } from './catalogReportMessage';
import './itOpsSettingsLocalization';
import { AGENT_NAME, PRODUCT_NAME } from '../config/product';

const t = i18n.getFixedT('en');

describe('getApiErrorMessage', () => {
  it('words each refusal of a limited data access in the language of the screen', () => {
    const refusal = (message: string) => ({ response: { status: 403, data: { statusCode: 403, error: 'Forbidden', code: 'DATA_ACCESS_LIMITED', message } } });
    const fr = i18n.getFixedT('fr');
    expect(getApiErrorMessage(refusal('This line is read only in your access.'), fr, 'fallback')).toBe('Cette ligne est en lecture seule dans votre accès.');
    expect(getApiErrorMessage(refusal('This company or cost center is not part of your access.'), fr, 'fallback'))
      .toBe('Cette société ou ce centre de coûts ne fait pas partie de votre accès.');
    expect(getApiErrorMessage(refusal('This action is reserved to people with access to all data.'), fr, 'fallback'))
      .toBe('Cette action est réservée aux personnes qui ont accès à toutes les données.');
    expect(getApiErrorMessage(refusal('This item is outside your data access.'), i18n.getFixedT('de'), 'fallback'))
      .toBe('Dieses Element liegt außerhalb Ihres Zugriffs.');
    expect(getApiErrorMessage(refusal('This task is read only in your access.'), i18n.getFixedT('es'), 'fallback'))
      .toBe('Esta tarea es de solo lectura en su acceso.');
    expect(getApiErrorMessage(refusal('BL-12 is read only in your access.'), fr, 'fallback')).toBe('BL-12 est en lecture seule dans votre accès.');
    // A refused delete of an object linked to lines outside the access, per object type.
    expect(getApiErrorMessage(refusal('This application is linked to 3 lines outside your access.'), fr, 'fallback'))
      .toBe('Cette application est liée à 3 lignes hors de votre accès.');
    expect(getApiErrorMessage(refusal('This asset is linked to 1 line outside your access.'), t, 'fallback'))
      .toBe('This asset is linked to 1 line outside your access.');
    expect(getApiErrorMessage(refusal('This request is linked to 2 lines outside your access.'), i18n.getFixedT('de'), 'fallback'))
      .toBe('Diese Anfrage ist mit 2 Zeilen außerhalb Ihres Zugriffs verknüpft.');
    expect(getApiErrorMessage(refusal('This technology is linked to 2 lines outside your access.'), i18n.getFixedT('es'), 'fallback'))
      .toBe('Esta tecnología está vinculada a 2 líneas fuera de su acceso.');
    // Lot 5: contracts are counted too, alone or together with lines.
    expect(getApiErrorMessage(refusal('This application is linked to 2 contracts outside your access.'), fr, 'fallback'))
      .toBe('Cette application est liée à 2 contrats hors de votre accès.');
    expect(getApiErrorMessage(refusal('This asset is linked to 1 contract outside your access.'), i18n.getFixedT('de'), 'fallback'))
      .toBe('Dieses Asset ist mit 1 Vertrag außerhalb Ihres Zugriffs verknüpft.');
    expect(getApiErrorMessage(refusal('This application is linked to 1 line and 2 contracts outside your access.'), fr, 'fallback'))
      .toBe('Cette application est liée à 1 ligne et 2 contrats hors de votre accès.');
    expect(getApiErrorMessage(refusal('This technology is linked to 3 lines and 1 contract outside your access.'), i18n.getFixedT('es'), 'fallback'))
      .toBe('Esta tecnología está vinculada a 3 líneas y 1 contrato fuera de su acceso.');
    // A sentence the screen does not know shows as the server wrote it, never the generic refusal.
    expect(getApiErrorMessage(refusal('Some new refusal.'), fr, 'fallback')).toBe('Some new refusal.');
    expect(getApiErrorMessage(refusal(''), t, 'fallback')).toBe('This item is outside your access.');
    expect(isDataAccessRefusal(refusal('x'))).toBe(true);
    expect(isDataAccessRefusal({ response: { status: 403, data: { code: 'NO_ACCESS' } } })).toBe(false);
    const unavailable = { response: { status: 503, data: { code: 'DATA_ACCESS_UNAVAILABLE', message: `Data access is temporarily unavailable. Contact the person who runs ${PRODUCT_NAME}.` } } };
    expect(getApiErrorMessage(unavailable, fr, 'fallback'))
      .toBe(`L'accès aux données est momentanément indisponible. Contactez la personne qui exploite ${PRODUCT_NAME}.`);
  });

  it('words the refusals of an invitation in the language of the screen', () => {
    const refusal = (status: number, code: string, message: string) => ({ response: { status, data: { statusCode: status, code, message } } });
    const fr = i18n.getFixedT('fr');
    expect(getApiErrorMessage(refusal(503, 'INVITATION_EMAIL_NOT_SENT', 'The invitation is saved, but its e-mail could not be sent. Send the invitation again.'), fr, 'fallback'))
      .toBe("L'invitation est enregistrée, mais son e-mail n'a pas pu être envoyé. Envoyez l'invitation de nouveau.");
    expect(getApiErrorMessage(refusal(400, 'PASSWORD_LINK_INVALID', 'invalid or expired token'), fr, 'fallback'))
      .toBe('Ce lien est invalide ou a expiré. Demandez-en un nouveau.');
    expect(getApiErrorMessage(refusal(400, 'APP_URL_NOT_CONFIGURED', 'application URL is not configured: set APP_BASE_URL'), fr, 'fallback'))
      .toBe("L'adresse de l'application n'est pas configurée. Demandez à votre administrateur de la renseigner.");
    expect(getApiErrorMessage(refusal(400, 'MICROSOFT_SIGN_IN_NOT_SET_UP', 'Microsoft sign-in is not set up for this workspace.'), fr, 'fallback'))
      .toBe("La connexion avec Microsoft n'est pas configurée pour cet espace de travail.");
  });

  it('words a taken cost center, account or chart in the language of the screen', () => {
    const codes = ['COST_CENTER_CODE_TAKEN', 'ACCOUNT_NUMBER_TAKEN', 'ACCOUNT_NUMBER_TAKEN_TARGET', 'COA_CODE_TAKEN'] as const;
    const files = { en: enErrors, fr: frErrors, de: deErrors, es: esErrors } as const;
    for (const code of codes) {
      const english = files.en[code];
      for (const language of ['en', 'fr', 'de', 'es'] as const) {
        expect(files[language][code], `${language} ${code}`).toEqual(expect.any(String));
        expect(files[language][code].trim().length, `${language} ${code}`).toBeGreaterThan(0);
      }
      expect(files.fr[code], code).not.toBe(english);
      expect(files.de[code], code).not.toBe(english);
      expect(files.es[code], code).not.toBe(english);
    }

    const refusal = (status: number, code: string, message: string, params?: Record<string, unknown>) => ({
      response: { status, data: { statusCode: status, code, message, ...(params ? { params } : {}) } },
    });
    const fr = i18n.getFixedT('fr');
    expect(getApiErrorMessage(refusal(400, 'COST_CENTER_CODE_TAKEN', 'A cost center with code DSI-GRP already exists.', { code: 'DSI-GRP' }), fr, 'fallback'))
      .toBe('Un centre de coûts avec le code DSI-GRP existe déjà.');
    expect(getApiErrorMessage(refusal(400, 'ACCOUNT_NUMBER_TAKEN', 'An account with this number already exists in the selected Chart of Accounts'), fr, 'fallback'))
      .toBe('Un compte portant ce numéro existe déjà dans le plan comptable sélectionné.');
    expect(getApiErrorMessage(refusal(400, 'ACCOUNT_NUMBER_TAKEN_TARGET', 'An account with this number already exists in the target Chart of Accounts'), fr, 'fallback'))
      .toBe('Un compte portant ce numéro existe déjà dans le plan comptable cible.');
    expect(getApiErrorMessage(refusal(409, 'COA_CODE_TAKEN', 'A Chart of Accounts with this code already exists'), fr, 'fallback'))
      .toBe('Un plan comptable avec ce code existe déjà.');

    expect(getApiErrorMessage(refusal(400, 'COST_CENTER_CODE_TAKEN', 'A cost center with code DSI-GRP already exists.', { code: 'DSI-GRP' }), t, 'fallback'))
      .toBe('A cost center with code DSI-GRP already exists.');
    expect(getApiErrorMessage(refusal(400, 'ACCOUNT_NUMBER_TAKEN', 'An account with this number already exists in the selected Chart of Accounts'), t, 'fallback'))
      .toBe('An account with this number already exists in the selected Chart of Accounts');
    expect(getApiErrorMessage(refusal(400, 'ACCOUNT_NUMBER_TAKEN_TARGET', 'An account with this number already exists in the target Chart of Accounts'), t, 'fallback'))
      .toBe('An account with this number already exists in the target Chart of Accounts');
    expect(getApiErrorMessage(refusal(409, 'COA_CODE_TAKEN', 'A Chart of Accounts with this code already exists'), t, 'fallback'))
      .toBe('A Chart of Accounts with this code already exists');

    expect(getApiErrorMessage(refusal(400, 'COST_CENTER_CODE_TAKEN', 'A cost center with code DSI-GRP already exists.', { code: 'DSI-GRP' }), i18n.getFixedT('de'), 'fallback'))
      .toBe('Eine Kostenstelle mit dem Code DSI-GRP existiert bereits.');
    expect(getApiErrorMessage(refusal(400, 'COST_CENTER_CODE_TAKEN', 'A cost center with code DSI-GRP already exists.', { code: 'DSI-GRP' }), i18n.getFixedT('es'), 'fallback'))
      .toBe('Ya existe un centro de coste con el código DSI-GRP.');
  });

  it('words every other taken code, name or address in French, with the value taken', () => {
    // [status, code, the server's English sentence, params, the French sentence]
    const taken: Array<[number, string, string, Record<string, unknown> | undefined, string]> = [
      [400, 'ANALYTICS_AXIS_CODE_TAKEN', 'A dimension with code nature already exists.', { code: 'nature' }, 'Une dimension porte déjà le code nature.'],
      [400, 'ANALYTICS_AXIS_NAME_TAKEN', 'A dimension named Nature already exists.', { name: 'Nature' }, 'Une dimension porte déjà le nom Nature.'],
      [400, 'ANALYTICS_VALUE_NAME_TAKEN', 'A value named Licences already exists in Nature.', { name: 'Licences' }, 'Une valeur porte déjà le nom Licences dans cette dimension.'],
      [400, 'CALENDAR_CODE_TAKEN', 'A calendar with code FR already exists.', { code: 'FR' }, 'Un calendrier porte déjà le code FR.'],
      [400, 'CALENDAR_NAME_TAKEN', 'A calendar named France already exists.', { name: 'France' }, 'Un calendrier porte déjà le nom France.'],
      [409, 'TECHNOLOGY_VERSION_TAKEN', 'This version already exists.', { label: '10.1' }, 'Cette technologie a déjà la version 10.1.'],
      [400, 'INTERFACE_BINDING_TAKEN', 'Binding already exists for this flow and environment', { environment: 'prod' }, "Ce flux a déjà une instance pour l'environnement Prod."],
      [400, 'INTERFACE_MAPPING_GROUP_TITLE_TAKEN', 'A mapping group with this title already exists in this set', { title: 'Commandes' }, 'Un groupe porte déjà le titre Commandes.'],
      [400, 'INTERFACE_MAPPING_SET_NAME_TAKEN', 'A mapping set with this name already exists', { name: 'Commandes' }, 'Un message porte déjà le nom Commandes sur cette interface.'],
      [400, 'CONNECTION_HOP_ORDER_TAKEN', 'Hop order 2 already exists for this connection', { order: 2 }, 'Cette connexion a déjà un saut 2.'],
      [400, 'INTERFACE_MAPPING_RULE_KEY_TAKEN', 'A mapping rule with this rule_key already exists in this set', { key: 'CMD-1' }, 'Une règle porte déjà la clé CMD-1.'],
      [400, 'DOCUMENT_TYPE_NAME_TAKEN', 'Document type already exists', { name: 'Procédure' }, 'Un type de document porte déjà le nom Procédure.'],
      [400, 'CONTACT_EMAIL_TAKEN', 'A contact with this email already exists', undefined, 'Un autre contact utilise déjà cet e-mail.'],
      [409, 'AI_MODEL_NAME_TAKEN', 'An AI model with this name already exists.', { name: 'Haiku' }, 'Un modèle IA porte déjà le nom Haiku.'],
      [400, 'AI_SHARED_CONTEXT_KEY_TAKEN', 'Shared context profile key already exists.', { key: 'regles-maison' }, 'Un profil porte déjà ce nom, peut-être archivé.'],
      [409, 'COA_TEMPLATE_VERSION_TAKEN', 'Template version already exists for this country and code', { code: 'FR-PCG', version: '2.0' }, 'La version 2.0 du modèle FR-PCG existe déjà pour ce pays.'],
      [409, 'COA_TEMPLATE_ACCOUNT_NUMBER_TAKEN', 'An account with this account_number already exists in the template', { number: 6156100 }, 'Ce modèle a déjà un compte numéro 6156100.'],
    ];
    const fr = i18n.getFixedT('fr');
    for (const [status, code, message, params, french] of taken) {
      const refusal = { response: { status, data: { statusCode: status, code, message, ...(params ? { params } : {}) } } };
      expect(getApiErrorMessage(refusal, fr, 'fallback'), code).toBe(french);
    }
  });

  it('translates a repeated data access query in French, with its parameter', () => {
    const repeated = (parameter: string) => ({
      response: {
        status: 400,
        data: {
          code: 'DATA_ACCESS_QUERY_REPEATED',
          message: `${parameter} must be given once.`,
          params: { parameter },
        },
      },
    });
    const fr = i18n.getFixedT('fr');
    expect(getApiErrorMessage(repeated('node_type'), fr, 'fallback')).toBe('Indiquez node_type une seule fois.');
    expect(getApiErrorMessage(repeated('q'), fr, 'fallback')).toBe('Indiquez q une seule fois.');
    for (const language of ['en', 'de', 'es']) {
      const text = getApiErrorMessage(repeated('node_id'), i18n.getFixedT(language), 'fallback');
      expect(text, language).toContain('node_id');
      expect(text, language).not.toBe('node_id must be given once.');
    }
    for (const code of [
      'DATA_ACCESS_MODE_INVALID',
      'DATA_ACCESS_ALL_WITH_NODES',
      'DATA_ACCESS_NODES_INVALID',
      'DATA_ACCESS_NODE_ID_INVALID',
      'DATA_ACCESS_NODE_DUPLICATE',
    ]) {
      for (const language of ['en', 'fr', 'de', 'es']) {
        const text = getApiErrorMessage(
          { response: { status: 400, data: { code, message: 'server words' } } },
          i18n.getFixedT(language),
          'fallback',
        );
        expect(text, `${code} in ${language}`).not.toBe('server words');
      }
    }
  });

  it('words a refusal without a code as a missing right, in each language', () => {
    const forbidden = { response: { status: 403, data: { statusCode: 403, message: 'Forbidden resource', error: 'Forbidden' } } };
    expect(getApiErrorMessage(forbidden, t, 'fallback')).toBe('You do not have the rights for this action.');
    expect(getApiErrorMessage(forbidden, i18n.getFixedT('fr'), 'fallback')).toBe("Vous n'avez pas les droits pour cette action.");
    expect(getApiErrorMessage(forbidden, i18n.getFixedT('de'), 'fallback')).toBe('Sie haben keine Berechtigung für diese Aktion.');
    expect(getApiErrorMessage(forbidden, i18n.getFixedT('es'), 'fallback')).toBe('No tiene permisos para esta acción.');
    const coded = { response: { status: 403, data: { code: 'administrator_required', message: 'Administrator required' } } };
    expect(getApiErrorMessage(coded, t, 'fallback')).toBe('Only an administrator of this workspace can do this.');
    const platform = { response: { status: 403, data: { code: 'platform_admin_required', message: 'Platform admin host required' } } };
    expect(getApiErrorMessage(platform, t, 'fallback')).toBe('Only a platform administrator can do this.');
    expect(getApiErrorMessage(platform, i18n.getFixedT('fr'), 'fallback')).toBe('Seul un administrateur de la plateforme peut faire cela.');
    const bare = { code: 'ERR_BAD_REQUEST', message: 'Request failed with status code 403', response: { status: 403, data: {} } };
    expect(getApiErrorMessage(bare, i18n.getFixedT('fr'), 'fallback')).toBe("Vous n'avez pas les droits pour cette action.");
  });

  it('words a coded data access refusal by its reason and values', () => {
    const fr = i18n.getFixedT('fr');
    const refusal = (reason: string, params?: Record<string, unknown>) => ({
      response: {
        status: 403,
        data: {
          statusCode: 403,
          error: 'Forbidden',
          code: 'DATA_ACCESS_LIMITED',
          message: 'The server sentence.',
          reason,
          ...(params ? { params } : {}),
        },
      },
    });

    const sentences: Array<{ reason: string; params?: Record<string, unknown>; text: string }> = [
      { reason: 'outside', text: 'Cet élément est hors de votre accès.' },
      { reason: 'readOnlyLine', text: 'Cette ligne est en lecture seule dans votre accès.' },
      { reason: 'readOnlyContract', text: 'Ce contrat est en lecture seule dans votre accès.' },
      { reason: 'placement', text: 'Cette société ou ce centre de coûts ne fait pas partie de votre accès.' },
      { reason: 'reserved', text: 'Cette action est réservée aux personnes qui ont accès à toutes les données.' },
      { reason: 'chargebackCompany', text: 'La refacturation de cette société est hors de votre accès.' },
      { reason: 'readOnlyTask', text: 'Cette tâche est en lecture seule dans votre accès.' },
      { reason: 'taskDelete', text: 'Seule une personne qui peut modifier la ligne ou le contrat de cette tâche peut la supprimer.' },
      { reason: 'leavesAccess', text: "Ce changement sortirait la ligne de votre accès. Restez l'un de ses responsables, ou demandez à une personne qui a accès à sa société." },
      { reason: 'readOnlyRef', params: { ref: 'BL-12' }, text: 'BL-12 est en lecture seule dans votre accès.' },
    ];
    for (const { reason, params, text } of sentences) {
      expect(getApiErrorMessage(refusal(reason, params), fr, 'fallback'), reason).toBe(text);
    }

    // Hidden links: lines alone, contracts alone, both; the counts come from the body's params.
    expect(getApiErrorMessage(refusal('hiddenLinks', { owner: 'application', lines: 3, contracts: 0 }), fr, 'fallback'))
      .toBe('Cette application est liée à 3 lignes hors de votre accès.');
    expect(getApiErrorMessage(refusal('hiddenLinks', { owner: 'asset', lines: 0, contracts: 1 }), fr, 'fallback'))
      .toBe('Cet actif est lié à 1 contrat hors de votre accès.');
    expect(getApiErrorMessage(refusal('hiddenLinks', { owner: 'application', lines: 1, contracts: 2 }), fr, 'fallback'))
      .toBe('Cette application est liée à 1 ligne et 2 contrats hors de votre accès.');

    // An older API, or a reason the screen does not know, keeps the sentence path.
    const legacy = { response: { status: 403, data: { code: 'DATA_ACCESS_LIMITED', message: 'This application is linked to 2 contracts outside your access.' } } };
    expect(getApiErrorMessage(legacy, fr, 'fallback')).toBe('Cette application est liée à 2 contrats hors de votre accès.');
    const unknownReason = {
      response: {
        status: 403,
        data: { code: 'DATA_ACCESS_LIMITED', reason: 'a_new_refusal', message: 'This line is read only in your access.' },
      },
    };
    expect(getApiErrorMessage(unknownReason, fr, 'fallback')).toBe('Cette ligne est en lecture seule dans votre accès.');
  });

  it('names the module right a coded refusal is missing', () => {
    const missing = {
      response: {
        status: 403,
        data: {
          statusCode: 403,
          error: 'Forbidden',
          code: 'MODULE_RIGHT_REQUIRED',
          message: 'You do not have the rights for this action.',
          params: { resource: 'budget', level: 'reader' },
        },
      },
    };
    expect(getApiErrorMessage(missing, i18n.getFixedT('fr'), 'fallback')).toBe(
      'Il vous manque le droit «\u00a0Lecteur\u00a0» sur «\u00a0Budget\u00a0». Demandez-le à un administrateur de votre espace.',
    );
    expect(getApiErrorMessage(missing, t, 'fallback')).toBe(
      'You need the “Reader” right on “Budget”. Ask an administrator of your workspace.',
    );
    const unknown = {
      response: {
        status: 403,
        data: { code: 'MODULE_RIGHT_REQUIRED', message: 'You do not have the rights for this action.', params: { resource: 'not_a_module', level: 'reader' } },
      },
    };
    expect(getApiErrorMessage(unknown, t, 'fallback')).toBe(
      'You need the “Reader” right on “not_a_module”. Ask an administrator of your workspace.',
    );
  });

  it('translates every coded 403 of the core modules in the four languages', () => {
    const refusal = (code: string, params?: Record<string, unknown>) => ({
      response: { status: 403, data: { statusCode: 403, error: 'Forbidden', code, message: 'English sentence of the server.', ...(params ? { params } : {}) } },
    });
    const cases: Array<[string, Record<string, unknown> | undefined, Record<string, string>]> = [
      ['BRANDING_NOT_ON_PLATFORM_HOST', undefined, { en: 'Branding is set inside a workspace. Open a workspace to change it.', fr: "L'identité visuelle se règle dans un espace de travail. Ouvrez un espace pour la modifier." }],
      ['BUSINESS_CONTRIBUTOR_NO_ACCESS', { family: 'interface_bindings' }, { en: 'Your role does not give access to interface instances.', fr: "Votre rôle ne donne pas accès aux instances d'interface.", de: 'Ihre Rolle gibt keinen Zugriff auf Schnittstelleninstanzen.', es: 'Su rol no da acceso a instancias de interfaz.' }],
      ['BUSINESS_CONTRIBUTOR_SCOPE', { family: 'applications' }, { en: 'Your role gives access only to the applications you are assigned to.', fr: 'Pour les applications, votre rôle donne accès uniquement aux éléments qui vous sont affectés.' }],
      ['OUTSIDE_PARTICIPATION', { family: 'projects' }, { en: 'You can only link projects you take part in.', fr: 'Pour les projets, vous ne pouvez lier que les éléments auxquels vous participez.', de: 'Bei Projekte können Sie nur Einträge verknüpfen, an denen Sie beteiligt sind.', es: 'En proyectos, solo puede vincular los elementos en los que participa.' }],
      ['LINKED_MODULE_NOT_READABLE', { resources: ['applications', 'infrastructure'] }, { en: 'You cannot change the links to Applications and Infrastructure: your role does not give you access to them.', fr: 'Vous ne pouvez pas modifier les liens vers Applications et Infrastructure\u00a0: votre rôle ne vous y donne pas accès.' }],
      ['LINKED_MODULE_NOT_READABLE', { resources: ['incidents'] }, { en: 'You cannot change the links to Incidents: your role does not give you access to them.' }],
      ['LIBRARY_NOT_MANAGEABLE', undefined, { en: 'You are not allowed to manage this library.', fr: "Vous n'avez pas le droit de gérer cette bibliothèque." }],
      ['OWN_COMMENTS_ONLY', undefined, { en: 'You can only edit your own comments.', fr: 'Vous ne pouvez modifier que vos propres commentaires.' }],
      ['TIME_ENTRY_CREATE_SELF_ONLY', undefined, { en: 'You can only create time entries for yourself.' }],
      ['TIME_ENTRY_EDIT_OWN_ONLY', undefined, { en: 'You can only edit your own time entries.' }],
      ['TIME_ENTRY_DELETE_OWN_ONLY', undefined, { en: 'You can only delete your own time entries.' }],
      ['TIME_ENTRY_EDIT_OWN_OR_ASSIGNED', undefined, { en: 'You can only edit time entries you logged or that are assigned to you.' }],
      ['TIME_ENTRY_DELETE_OWN_OR_ASSIGNED', undefined, { en: 'You can only delete time entries you logged or that are assigned to you.' }],
      ['REQUEST_CONTEXT_MISSING', undefined, { en: 'Your session could not be identified. Reload the page or sign in again.', fr: "Votre session n'a pas pu être identifiée. Rechargez la page ou reconnectez-vous." }],
      ['INCIDENT_LOCKED', undefined, { en: 'This incident is closed. Reopen it to make changes.', fr: 'Cet incident est clos. Rouvrez-le pour le modifier.' }],
      ['INCIDENT_CONFIDENTIAL_LIFT', undefined, { en: 'Only a register administrator can lift this restriction.' }],
      ['INCIDENT_REVIEW_LOCKED', undefined, { en: 'This incident is closed. Reopen it to change its review.' }],
      ['TASK_OUTSIDE_SCOPE', undefined, { en: 'This task is outside the tasks you take part in.' }],
      ['WORKFLOW_CANCEL_NOT_ALLOWED', undefined, { en: 'Only the owner, the requester or a participant can cancel this review.' }],
      ['WORKFLOW_STAGE_NOT_ASSIGNED', undefined, { en: 'You are not assigned to the current stage of this review.' }],
      ['DOCUMENT_SHARE_EXTERNAL_REFUSED', undefined, { en: 'This document belongs to an incident review and cannot be shared externally.' }],
      ['DOCUMENT_RECIPIENT_NOT_ALLOWED', undefined, { en: 'One of the recipients cannot open this document, so nothing was shared.' }],
      ['FEATURE_DISABLED', undefined, { en: 'This feature is turned off in this deployment.' }],
      ['lookup_search_forbidden', undefined, { en: 'Your role can show the chosen values but cannot search this list.' }],
      ['PROFILE_FIELD_FROM_ENTRA', undefined, { en: 'This field comes from Microsoft Entra and cannot be changed here.' }],
    ];
    for (const [code, params, expected] of cases) {
      for (const language of ['en', 'fr', 'de', 'es']) {
        const text = getApiErrorMessage(refusal(code, params), i18n.getFixedT(language), 'fallback');
        // Every language has its own sentence, never the English one of the server or the generic refusal.
        expect(text, `${code} ${language}`).not.toBe('English sentence of the server.');
        expect(text, `${code} ${language}`).not.toBe('fallback');
        expect(text, `${code} ${language}`).not.toBe(i18n.getFixedT(language)('errors:forbidden'));
        expect(text, `${code} ${language}`).not.toContain('{{');
        expect(text, `${code} ${language}`).not.toContain('errors:');
        if (expected[language]) expect(text, `${code} ${language}`).toBe(expected[language]);
      }
    }
    // The list of modules follows the language of the screen.
    expect(getApiErrorMessage(refusal('LINKED_MODULE_NOT_READABLE', { resources: ['applications', 'infrastructure', 'incidents'] }), t, 'fallback'))
      .toBe('You cannot change the links to Applications, Infrastructure, and Incidents: your role does not give you access to them.');
  });

  it('translates every coded 403 of the AI module in the four languages', () => {
    const refusal = (code: string, params?: Record<string, unknown>) => ({
      response: { status: 403, data: { statusCode: 403, error: 'Forbidden', code, message: 'English sentence of the server.', ...(params ? { params } : {}) } },
    });
    const cases: Array<[string, Record<string, unknown> | undefined, Record<string, string>]> = [
      ['AI_USER_NOT_ALLOWED', undefined, { en: `Your account cannot use ${AGENT_NAME}. Ask an administrator of your workspace.` }],
      ['AI_PLATFORM_HOST', undefined, { en: `${AGENT_NAME} is available inside a workspace only. Open a workspace to use it.` }],
      ['AI_TENANT_INACTIVE', undefined, { en: `${AGENT_NAME} is not available while this workspace is inactive.` }],
      ['AI_CHAT_DISABLED', undefined, { en: `${AGENT_NAME} is turned off for this workspace. An administrator can turn it on in Administration > ${AGENT_NAME}.`, fr: `${AGENT_NAME} est désactivé pour cet espace de travail. Un administrateur peut l'activer dans Administration › ${AGENT_NAME}.` }],
      ['AI_NOT_CONFIGURED', undefined, { en: `${AGENT_NAME} is not fully set up for this workspace. An administrator can finish the setup in Administration > ${AGENT_NAME}.` }],
      ['AI_MCP_DISABLED', undefined, { en: `MCP access is turned off for this workspace. An administrator can turn it on in Administration > ${AGENT_NAME}.` }],
      ['AI_MCP_NOT_CONFIGURED', undefined, { en: `MCP access is not fully set up for this workspace. An administrator can finish the setup in Administration > ${AGENT_NAME}.` }],
      ['AI_MCP_WRITE_UNAVAILABLE', undefined, { en: `MCP access is read only. Make changes on the screens or with ${AGENT_NAME}.` }],
      ['AI_INCLUDED_MODEL_NOT_ACCEPTED', undefined, { en: `The included model needs an administrator's confirmation in Administration > ${AGENT_NAME} before it can be used.` }],
      ['AI_INCLUDED_QUOTA_USED', undefined, { en: 'The included messages of this month are used up. They are available again next month.' }],
      ['AI_API_KEY_NOT_FOUND', undefined, { en: 'This key does not exist, or you cannot manage it.' }],
      ['AI_CONVERSATION_NOT_YOURS', undefined, { en: 'This conversation belongs to someone else.' }],
      ['AI_ATTACHMENT_NOT_YOURS', undefined, { en: 'This attachment belongs to someone else.' }],
      ['AI_PREVIEW_NOT_IN_CONVERSATION', undefined, { en: 'This preview belongs to another conversation.' }],
      ['AI_MCP_KEY_POLICY_INVALID', undefined, { en: 'The settings of this MCP key are not valid. Create a new key.' }],
      ['AI_FIELD_WITHHELD', undefined, { en: 'This field is not available with your current rights.' }],
      ['AI_ROLES_UNAVAILABLE', undefined, { en: 'The roles cannot be read here.' }],
      ['MODULE_RIGHT_REQUIRED', { resource: 'ai_chat', level: 'member' }, {}],
    ];
    for (const [code, params, expected] of cases) {
      for (const language of ['en', 'fr', 'de', 'es']) {
        const text = getApiErrorMessage(refusal(code, params), i18n.getFixedT(language), 'fallback');
        expect(text, `${code} ${language}`).not.toBe('English sentence of the server.');
        expect(text, `${code} ${language}`).not.toBe('fallback');
        expect(text, `${code} ${language}`).not.toBe(i18n.getFixedT(language)('errors:forbidden'));
        expect(text, `${code} ${language}`).not.toContain('{{');
        expect(text, `${code} ${language}`).not.toContain('errors:');
        if (expected[language]) expect(text, `${code} ${language}`).toBe(expected[language]);
      }
    }
  });

  it('translates every coded 403 of the agent control plane in the four languages', () => {
    const refusal = (code: string, params?: Record<string, unknown>) => ({
      response: { status: 403, data: { statusCode: 403, error: 'Forbidden', code, message: 'English sentence of the server.', ...(params ? { params } : {}) } },
    });
    const cases: Array<[string, Record<string, unknown> | undefined, Record<string, string>]> = [
      ['AGENT_ACTION_APPROVAL_REQUIRED', undefined, {}],
      ['AGENT_ACTION_POLICY_DENIED', undefined, {}],
      ['AGENT_ACTION_ALREADY_EXECUTED', undefined, {}],
      ['AGENT_ACTION_EXPIRED', undefined, { en: 'This proposal has expired. Run the analysis again to get a new one.', fr: "Cette proposition a expiré. Relancez l'analyse pour en obtenir une nouvelle." }],
      ['AGENT_ACTION_REJECTED', undefined, {}],
      ['AGENT_ACTION_DISMISSED', undefined, {}],
      ['AGENT_ACTION_FAILED', undefined, {}],
      ['AGENT_ACTION_NOT_PENDING', undefined, {}],
      ['AGENT_ACTION_NOT_FOUND', undefined, {}],
      ['AGENT_ACTION_CHANGED', undefined, {}],
      ['AGENT_ACTION_INCOMPLETE', undefined, {}],
      ['AGENT_ACTION_NOT_AUTOMATABLE', undefined, {}],
      ['AGENT_AUTOMATIC_NOT_ELIGIBLE', undefined, {}],
      ['AGENT_AUTOMATIC_CONFIRMATION_REQUIRED', undefined, {}],
      ['AGENT_AUTOMATIC_WRITES_NOT_ALLOWED', undefined, {}],
      ['AGENT_CAPABILITY_NOT_ALLOWED', undefined, {}],
      ['AGENT_CAPABILITY_LIMIT', { max: 'A2' }, { en: 'This action cannot go above autonomy level A2 for this kind of agent.' }],
      ['AGENT_FORBIDDEN_CAPABILITIES_LOCKED', undefined, {}],
      ['AGENT_COOLDOWN_ACTIVE', undefined, {}],
      ['AGENT_CREDENTIAL_UNAVAILABLE', undefined, {}],
      ['CREDENTIAL_STORAGE_NOT_CONFIGURED', undefined, {}],
      ['AGENT_RUN_COST_CAP', undefined, {}],
      ['AGENT_DAILY_CAP_REACHED', undefined, {}],
      ['AGENT_GUARDRAILS_MISSING', undefined, {}],
      ['AGENT_NOT_AVAILABLE_YET', undefined, {}],
      ['AGENT_NOT_FOUND', undefined, {}],
      ['AGENT_PAUSE_NOT_ALLOWED', undefined, {}],
      ['AGENT_PAUSE_NOT_FOUND', undefined, {}],
      ['AGENT_PAUSE_REASON_REQUIRED', undefined, {}],
      ['AI_EMERGENCY_PAUSE_ACTIVE', { reason: 'Ticket replies under review' }, { en: 'Emergency pause active: Ticket replies under review', fr: "Pause d'urgence active\u00a0: Ticket replies under review" }],
      ['AGENT_PROVIDER_REQUIRED', undefined, {}],
      ['AGENT_PROVIDER_UNAVAILABLE', { detail: 'timeout' }, { en: 'The connected tool cannot be used right now. An administrator can check its connection in Integrations.' }],
      ['AGENT_RUNS_UNAVAILABLE', undefined, {}],
      ['AGENT_SETTINGS_INVALID', undefined, {}],
      ['AGENT_SHARED_CONTEXT_UNAVAILABLE', undefined, {}],
      ['AGENT_TURNED_OFF', undefined, { es: 'Este agente está desactivado. Cambie primero su modo de funcionamiento a Solo manual o Vigilancia.' }],
      ['AGENT_WATCHING_OFF', undefined, {}],
      ['AGENT_TARGET_NOT_READABLE', undefined, {}],
      ['AGENT_PROPOSAL_WAITING', undefined, { en: 'A proposal of this agent already waits for a decision on this item. Approve, reject or dismiss it before a new analysis.' }],
      ['AGENT_WORK_ITEM_BUSY', undefined, {}],
      ['AGENT_WORK_ITEM_NOT_RUNNABLE', undefined, {}],
      ['AUTOMATION_DRY_RUN_REQUIRED', undefined, {}],
      ['AUTOMATION_JOB_DISABLED', undefined, {}],
      ['AUTOMATION_LAUNCH_NOT_ALLOWED', undefined, {}],
      ['AUTOMATION_LAUNCH_PENDING', undefined, {}],
      ['AUTOMATION_TARGET_NOT_ALLOWED', undefined, {}],
      ['AUTONOMY_ROUTINE_DISABLED', undefined, {}],
      ['EXTERNAL_MCP_NOT_ALLOWED', undefined, {}],
      ['LIVE_TEST_NOT_READY', undefined, {}],
      ['LIVE_TEST_TARGET_AMBIGUOUS', undefined, {}],
      ['LIVE_TEST_TARGET_NOT_ALLOWED', undefined, {}],
      ['MCP_KEY_NOT_ALLOWED', undefined, {}],
      ['ORIGIN_NOT_ALLOWED', undefined, {}],
      ['REQUEST_CONTEXT_MISSING', undefined, {}],
    ];
    for (const [code, params, expected] of cases) {
      for (const language of ['en', 'fr', 'de', 'es']) {
        const text = getApiErrorMessage(refusal(code, params), i18n.getFixedT(language), 'fallback');
        expect(text, `${code} ${language}`).not.toBe('English sentence of the server.');
        expect(text, `${code} ${language}`).not.toBe(i18n.getFixedT(language)('errors:forbidden'));
        expect(text, `${code} ${language}`).not.toContain('{{');
        expect(text, `${code} ${language}`).not.toContain('errors:');
        if (expected[language]) expect(text, `${code} ${language}`).toBe(expected[language]);
      }
    }
  });

  it('says why a refusal coded in its error field happened', () => {
    const trial = { response: { status: 403, data: { error: 'TRIAL_EXPIRED', message: 'Trial expired' } } };
    expect(getApiErrorMessage(trial, t, 'fallback')).toBe('Your trial has expired. Please choose a plan to continue.');
    expect(getApiErrorMessage(trial, i18n.getFixedT('fr'), 'fallback')).toBe("Votre période d'essai a expiré. Veuillez choisir une offre pour continuer.");
    const frozen = { response: { status: 403, data: { error: 'SUBSCRIPTION_FROZEN', message: 'Frozen' } } };
    expect(getApiErrorMessage(frozen, i18n.getFixedT('de'), 'fallback')).toBe('Ihr Abonnement ist eingefroren.');
    for (const language of ['en', 'fr', 'de', 'es']) {
      const noAccess = { response: { status: 403, data: { error: 'NO_ACCESS', message: 'This account has not been granted access yet.' } } };
      const text = getApiErrorMessage(noAccess, i18n.getFixedT(language), 'fallback');
      expect(text, language).not.toBe('This account has not been granted access yet.');
      expect(text).not.toBe(i18n.getFixedT(language)('errors:forbidden'));
    }
  });

  it('translates the coded refusals of the permission guard in the four languages', () => {
    const answer = (code: string, message: string) => ({ response: { status: 403, data: { statusCode: 403, error: 'Forbidden', code, message } } });
    const english = {
      NO_ACCESS: 'This account has not been granted access yet.',
      SUBSCRIPTION_FROZEN: 'No active subscription found.',
      TRIAL_EXPIRED: 'Your trial has expired. Please choose a plan to continue.',
    };
    for (const [code, message] of Object.entries(english)) {
      for (const language of ['en', 'fr', 'de', 'es']) {
        const fixed = i18n.getFixedT(language);
        expect(getApiErrorMessage(answer(code, message), fixed, 'fallback'), `${code} ${language}`).toBe(fixed(`errors:${code}`));
      }
    }
    expect(getApiErrorMessage(answer('NO_ACCESS', english.NO_ACCESS), i18n.getFixedT('fr'), 'fallback'))
      .toBe("Ce compte n'a pas encore reçu d'accès. Demandez-le à un administrateur.");
  });

  it('translates the application refusals with their values', () => {
    const fr = i18n.getFixedT('fr');
    const taken = { response: { status: 409, data: { code: 'name_taken', message: 'Another application is already named "CRM"', params: { name: 'CRM', ref: 'APP-12' } } } };
    expect(getApiErrorMessage(taken, fr, 'fallback')).toBe('Une application porte déjà ce nom\u00a0: APP-12.');
    const suite = { response: { status: 409, data: { code: 'suite_has_children', message: 'Detach', params: { count: 3 } } } };
    expect(getApiErrorMessage(suite, fr, 'fallback')).toBe('Retirez d\'abord les 3 applications rattachées.');
    const oneChild = { response: { status: 409, data: { code: 'suite_has_children', message: 'Detach', params: { count: 1 } } } };
    expect(getApiErrorMessage(oneChild, fr, 'fallback')).toBe('Retirez d\'abord l\'application rattachée.');
    expect(getApiErrorMessage(oneChild, t, 'fallback')).toBe('Detach the child application first.');
    const cycle = { response: { status: 409, data: { code: 'suite_cycle', message: 'cycle', params: { name: 'ERP' } } } };
    expect(getApiErrorMessage(cycle, fr, 'fallback')).toBe('Cette application contient déjà ERP\u00a0: elle ne peut pas en faire partie.');
    const duration = { response: { status: 400, data: { code: 'duration_invalid', message: 'rto_minutes must be', params: { field: 'rto_minutes', value: '1.5' } } } };
    expect(getApiErrorMessage(duration, fr, 'fallback')).toBe("L'objectif de temps de reprise (RTO) doit être un nombre entier de minutes.");
    expect(getApiErrorMessage({ response: { status: 400, data: { ...duration.response.data, params: { field: 'rpo_minutes' } } } }, t, 'fallback'))
      .toBe('The recovery point objective (RPO) must be a whole number of minutes.');
    const owner = { response: { status: 400, data: { code: 'owner_email_unknown', message: 'No user', params: { email: 'x@example.com' } } } };
    expect(getApiErrorMessage(owner, fr, 'fallback')).toBe('Aucun utilisateur avec le courriel x@example.com.');
    const allowed = 'line_of_business (Line-of-business), productivity (Productivity)';
    const category = { response: { status: 400, data: { code: 'category_invalid', message: 'server words', params: { value: 'business', allowed } } } };
    expect(getApiErrorMessage(category, t, 'fallback')).toBe(`Unknown category: business. Use a category from the list, by its name or its code. Use one of: ${allowed}.`);
    expect(getApiErrorMessage(category, fr, 'fallback')).toBe(`Catégorie inconnue\u00a0: business. Utilisez une catégorie de la liste, par son nom ou son code. Valeurs possibles\u00a0: ${allowed}.`);
    const lifecycle = { response: { status: 400, data: { code: 'lifecycle_invalid', message: 'server words', params: { value: 'Bogus', allowed: 'active (Active), retired (Retired)' } } } };
    expect(getApiErrorMessage(lifecycle, i18n.getFixedT('de'), 'fallback')).toBe('Unbekannter Lebenszyklus: Bogus. Verwenden Sie einen Lebenszyklus aus der Liste, mit Namen oder Code. Mögliche Werte: active (Active), retired (Retired).');
    expect(getApiErrorMessage(lifecycle, i18n.getFixedT('es'), 'fallback')).toBe('Ciclo de vida desconocido: Bogus. Use un ciclo de vida de la lista, por su nombre o su código. Valores posibles: active (Active), retired (Retired).');
    for (const code of ['name_required', 'name_ambiguous', 'name_too_long', 'lifecycle_invalid', 'category_invalid', 'classification_unknown', 'duration_invalid', 'dates_inconsistent', 'suite_has_children', 'suite_cycle']) {
      for (const language of ['en', 'fr', 'de', 'es']) {
        const text = getApiErrorMessage({ response: { status: 400, data: { code, message: 'server words', params: { value: 'v', name: 'n', count: 2, max: 200, field: 'rto_minutes', allowed: 'active (Active)' } } } }, i18n.getFixedT(language), 'fallback');
        expect(text, `${code} in ${language}`).not.toBe('server words');
        expect(text).not.toMatch(/{{|rto_minutes/);
      }
    }
  });

  it('names a binding deployment out of rule by its label in the screen language', () => {
    const fr = i18n.getFixedT('fr');
    const refused = { response: { status: 400, data: {
      code: 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE',
      message: 'The source deployment "prod · Kaas BV" serves none of the companies of this interface (Fromage SA).',
      params: { side: 'source', deployment: 'prod · Kaas BV', companies: 'Fromage SA' },
      deployment: { id: 'd-1', application_id: 'a-1', environment: 'prod', name: null, companies: [{ id: 'c-2', name: 'Kaas BV' }], shared: false, alone: false },
    } } };
    const sentence = getApiErrorMessage(refused, fr, 'fallback');
    expect(sentence).toMatch(/^Le déploiement «\s?Prod · Kaas BV\s?» ne sert aucune société de l'interface \(Fromage SA\)/);
  });

  it('translates the deployment and server refusals, the environment as the Deployments tab names it', () => {
    const fr = i18n.getFixedT('fr');
    const taken = { response: { status: 409, data: { code: 'deployment_environment_taken', message: 'Environment', params: { environment: 'pre_prod' } } } };
    expect(getApiErrorMessage(taken, fr, 'fallback')).toBe("Cette application a déjà un déploiement Pré-prod pour les mêmes sociétés et avec le même nom. Donnez-lui un nom, ou d'autres sociétés.");
    expect(getApiErrorMessage(taken, t, 'fallback')).toBe('This application already has a Pre-prod deployment for the same companies with the same name. Give it a name, or other companies.');
    const duplicate = { response: { status: 409, data: { code: 'assignment_duplicate', message: 'Asset already assigned' } } };
    expect(getApiErrorMessage(duplicate, fr, 'fallback')).toBe('Ce serveur a déjà ce rôle sur ce déploiement.');
    const date = { response: { status: 400, data: { code: 'date_invalid', message: 'since_date', params: { field: 'since_date', value: 'x' } } } };
    expect(getApiErrorMessage(date, fr, 'fallback')).toBe('La date «\u00a0Depuis\u00a0» n’est pas une date valide.');
    const inUse = { response: { status: 409, data: { code: 'DEPLOYMENT_IN_USE', message: 'Cannot delete', usages: [{ type: 'server_assignments', total: 2 }] } } };
    expect(getApiErrorMessage(inUse, t, 'fallback')).toMatch(/^This deployment still has 2 .+\. Remove them first\.$/);
    const inherited = { response: { status: 409, data: { code: 'assignment_inherited', message: 'Already inherited', params: { cluster: 'ESX Paris' } } } };
    expect(getApiErrorMessage(inherited, fr, 'fallback')).toBe('Déjà hébergée par ce serveur via ESX Paris.');
    const role = { response: { status: 400, data: { code: 'assignment_role_invalid', message: 'server words', params: { value: 'Citrix', allowed: 'app (Application server), db (Database server)' } } } };
    expect(getApiErrorMessage(role, fr, 'fallback')).toBe('Rôle inconnu\u00a0: Citrix. Valeurs possibles\u00a0: app (Application server), db (Database server).');
    const unknownValue = { response: { status: 400, data: { code: 'catalog_value_unknown', message: 'server words', params: { value: 'Mainframe room', allowed: 'on_prem (On-prem), public_cloud (Public Cloud)' } } } };
    expect(getApiErrorMessage(unknownValue, fr, 'fallback')).toBe('Valeur inconnue\u00a0: Mainframe room. Valeurs possibles\u00a0: on_prem (On-prem), public_cloud (Public Cloud).');
    const lifecycle = { response: { status: 400, data: { code: 'deployment_lifecycle_invalid', message: 'server words', params: { value: 'Bogus', allowed: 'active (Active)' } } } };
    expect(getApiErrorMessage(lifecycle, t, 'fallback')).toBe('Unknown lifecycle: Bogus. Use one of: active (Active).');
    for (const code of ['assignment_duplicate', 'assignment_inherited', 'assignment_role_invalid', 'deployment_environment_taken', 'deployment_lifecycle_invalid', 'date_invalid', 'asset_location_required']) {
      for (const language of ['en', 'fr', 'de', 'es']) {
        const text = getApiErrorMessage({ response: { status: 400, data: { code, message: 'server words', params: { value: 'v', environment: 'prod', field: 'since_date', cluster: 'ESX Paris', allowed: 'app (Application server)' } } } }, i18n.getFixedT(language), 'fallback');
        expect(text, `${code} in ${language}`).not.toBe('server words');
        expect(text).not.toMatch(/{{|since_date|\bprod\b|Production|Produktion|Producción/);
      }
    }
  });

  it('translates the cluster refusals, with their values', () => {
    const fr = i18n.getFixedT('fr');
    const members = { response: { status: 400, data: { code: 'cluster_has_members', message: 'server words', params: { count: 3 } } } };
    expect(getApiErrorMessage(members, fr, 'fallback')).toBe('Retirez d\'abord ses 3 membres.');
    expect(getApiErrorMessage(members, t, 'fallback')).toBe('Remove its 3 members first.');
    const member = { response: { status: 400, data: { code: 'cluster_switch_member', message: 'server words', params: { cluster: 'ESX-PAR' } } } };
    expect(getApiErrorMessage(member, fr, 'fallback')).toBe('Membre de ESX-PAR\u00a0: il ne peut pas devenir un cluster.');
    const os = { response: { status: 400, data: { code: 'os_cluster_with_members', message: 'server words' } } };
    expect(getApiErrorMessage(os, fr, 'fallback')).toBe('Ce cluster a des membres\u00a0: pas de système d\'exploitation.');
    const codes = [
      'cluster_has_members', 'cluster_switch_member', 'cluster_member_self', 'cluster_member_is_cluster',
      'cluster_member_not_found', 'cluster_os_with_members', 'os_cluster_with_members',
      'CSV_CLUSTER_NOT_FOUND', 'CSV_CLUSTER_AMBIGUOUS', 'CSV_CLUSTER_NOT_A_CLUSTER',
    ];
    for (const code of codes) {
      for (const language of ['en', 'fr', 'de', 'es']) {
        const params = { count: 1, cluster: 'ESX-PAR', name: 'ESX-LYO', os: 'Ubuntu 22.04' };
        const text = getApiErrorMessage({ response: { status: 400, data: { code, message: 'server words', params } } }, i18n.getFixedT(language), 'fallback');
        expect(text, `${code} in ${language}`).not.toBe('server words');
        expect(text).not.toMatch(/{{|—/);
      }
    }
  });

  it('translates a turnover that cannot be compared because every selected company lacks a rate', () => {
    const missing = {
      response: {
        status: 400,
        data: {
          code: 'turnover_fx_missing_all',
          message: 'No exchange rate from ZAR to EUR for 2026: the turnover of the selected companies cannot be compared. Enter the rate, or choose another allocation driver.',
        },
      },
    };
    expect(getApiErrorMessage(missing, t, 'fallback')).toBe(
      'None of the selected companies has an exchange rate into the reporting currency. Their turnover cannot be compared. Enter the rates, or choose another allocation driver.',
    );
    expect(getApiErrorMessage(missing, i18n.getFixedT('fr'), 'fallback')).toBe(
      "Aucune des sociétés sélectionnées n'a de taux de change vers la devise de reporting. Leur chiffre d'affaires ne peut pas être comparé. Saisissez les taux, ou choisissez un autre critère de répartition.",
    );
    expect(getApiErrorMessage(missing, i18n.getFixedT('de'), 'fallback')).toBe(
      'Keines der ausgewählten Unternehmen hat einen Wechselkurs in die Reporting-Währung. Ihr Umsatz kann nicht verglichen werden. Geben Sie die Kurse ein, oder wählen Sie ein anderes Zuordnungskriterium.',
    );
    expect(getApiErrorMessage(missing, i18n.getFixedT('es'), 'fallback')).toBe(
      'Ninguna de las empresas seleccionadas tiene un tipo de cambio hacia la moneda de reporting. Su facturación no se puede comparar. Introduzca los tipos, o elija otro criterio de asignación.',
    );
  });

  it('translates a code', () => {
    expect(getApiErrorMessage({ response: { status: 400, data: { code: 'confirmation_mismatch', message: 'raw' } } }, t, 'fallback'))
      .toBe('The name typed does not match the name of the workspace.');
  });

  // QA lot 14: a missing incident read "Incident not found" in English in every language.
  it('translates a missing incident in each language', () => {
    const missing = { response: { status: 404, data: { code: 'INCIDENT_NOT_FOUND', message: 'Incident not found' } } };
    expect(getApiErrorMessage(missing, t, 'fallback')).toBe('This incident does not exist or you cannot see it.');
    expect(getApiErrorMessage(missing, i18n.getFixedT('fr'), 'fallback')).toBe("Cet incident n'existe pas ou vous ne pouvez pas le voir.");
    expect(getApiErrorMessage(missing, i18n.getFixedT('de'), 'fallback')).toBe('Dieser Vorfall existiert nicht oder Sie können ihn nicht sehen.');
    expect(getApiErrorMessage(missing, i18n.getFixedT('es'), 'fallback')).toBe('Este incidente no existe o no puede verlo.');
  });

  it('translates a rate limit, which carries no code', () => {
    expect(getApiErrorMessage(
      { response: { status: 429, data: { statusCode: 429, message: 'ThrottlerException: Too Many Requests' } } },
      t,
      'fallback',
    )).toBe('Too many attempts. Wait a few minutes and try again.');
  });

  it('reads the variant of a message for this installation', () => {
    const unavailable = (variant?: string) => ({
      response: { status: 503, data: { code: 'MARKDOWN_UNAVAILABLE', message: 'raw', ...(variant ? { variant } : {}) } },
    });
    expect(getApiErrorMessage(unavailable(), t, 'fallback')).toBe('Formatted texts cannot be saved right now. Try again in a few minutes.');
    expect(getApiErrorMessage(unavailable('onprem'), t, 'fallback')).toBe(
      'Formatted texts cannot be saved on this server right now. Ask your administrator to check the API logs.',
    );
    expect(getApiErrorMessage(unavailable('onprem'), i18n.getFixedT('fr'), 'fallback')).toMatch(/^Les textes mis en forme ne peuvent pas être enregistrés sur ce serveur/);
  });

  it('words the refusals of linked fields and an inactive linked value', () => {
    const refusal = (code: string, extra: Record<string, unknown> = {}) => ({
      response: { status: 400, data: { statusCode: 400, code, message: 'raw', field: 'linked_fields', ...extra } },
    });
    expect(getApiErrorMessage(refusal('ANALYTICS_LINK_FIELD_TAKEN', { params: { dimension: 'Activity' } }), t, 'fallback'))
      .toBe('This field is already filled by Activity. A field is filled by one dimension only.');
    expect(getApiErrorMessage(refusal('ANALYTICS_LINK_SOURCE_FILLED', { params: { dimension: 'Activity' } }), t, 'fallback'))
      .toContain('Activity');
    expect(getApiErrorMessage(refusal('ANALYTICS_LINK_VALUE_INACTIVE', { field: 'target_category_id' }), t, 'fallback'))
      .toBe('This value is disabled. Choose an active value.');
  });

  it('words a refused delete with its counts, in the language of the interface', () => {
    const refused = {
      response: {
        status: 409,
        data: { code: 'ASSET_IN_USE', message: 'Cannot delete asset "srv-01": is linked to 2 connection(s)', usages: [{ type: 'app_assignments', total: 1 }, { type: 'connections', total: 2 }] },
      },
    };
    expect(getApiErrorMessage(refused, t, 'fallback')).toBe(
      'This asset is used by 1 application assignment and 2 connections. Remove it from them before deleting it.',
    );
    expect(getApiErrorMessage(refused, i18n.getFixedT('fr'), 'fallback')).toBe(
      'Cet actif est utilisé par 1 affectation à une application et 2 connexions. Retirez-le de chacun d\'eux avant de le supprimer.',
    );
    // One subfolder: the sentence says "it", not "them".
    const folder = { response: { status: 409, data: { code: 'KNOWLEDGE_FOLDER_HAS_SUBFOLDERS', message: 'raw', usages: [{ type: 'sub_folders', total: 1 }] } } };
    expect(getApiErrorMessage(folder, i18n.getFixedT('fr'), 'fallback')).toBe('Ce dossier contient encore 1 sous-dossier. Déplacez-le ou supprimez-le d’abord.');
    expect(getApiErrorMessage(folder, t, 'fallback')).toBe('This folder still has 1 subfolder. Move or delete it first.');
    expect(getApiErrorMessage({ response: { status: 409, data: { code: 'USER_OWN_ACCOUNT', message: 'raw', usages: [] } } }, i18n.getFixedT('de'), 'fallback'))
      .toBe('Sie können Ihr eigenes Konto nicht löschen. Deaktivieren Sie es bei Bedarf.');
  });

  it('names the applications an asset delete refusal carries', () => {
    const refused = {
      response: {
        status: 409,
        data: {
          code: 'ASSET_IN_USE',
          message: 'Cannot delete asset "srv-01": has 1 application assignment(s): CheeseTrack (PROD)',
          usages: [{ type: 'app_assignments', total: 1 }],
          applications: ['CheeseTrack'],
        },
      },
    };
    expect(getApiErrorMessage(refused, t, 'fallback')).toBe(
      'This asset is used by 1 application assignment (CheeseTrack). Remove it from there before deleting it.',
    );
    expect(getApiErrorMessage(refused, i18n.getFixedT('fr'), 'fallback')).toBe(
      'Cet actif est utilisé par 1 affectation à une application (CheeseTrack). Retirez-le de là avant de le supprimer.',
    );
  });

  it('names the connections an asset delete refusal carries', () => {
    const refused = {
      response: {
        status: 409,
        data: {
          code: 'ASSET_IN_USE',
          message: 'Cannot delete asset "srv-01": is linked to 1 connection(s): CONN-4 · Paris to Gouda',
          usages: [{ type: 'connections', total: 1 }],
          connections: ['CONN-4 · Paris to Gouda'],
        },
      },
    };
    expect(getApiErrorMessage(refused, t, 'fallback')).toBe(
      'This asset is used by 1 connection (CONN-4 · Paris to Gouda). Remove it from there before deleting it.',
    );
    expect(getApiErrorMessage(refused, i18n.getFixedT('fr'), 'fallback')).toBe(
      'Cet actif est utilisé par 1 connexion (CONN-4 · Paris to Gouda). Retirez-le de là avant de le supprimer.',
    );
  });

  it('names the values a refusal carries (a frozen column and its year)', () => {
    const frozen = { response: { status: 409, data: { code: 'BUDGET_LINE_FROZEN', message: 'English', usages: [], params: { column: 'Budget', year: 2026 } } } };
    expect(getApiErrorMessage(frozen, i18n.getFixedT('fr'), 'fallback')).toMatch(/^Cette ligne a des montants dans Budget 2026/);
  });

  it('names the frozen column of a refused line delete in the person\'s language', () => {
    const frozen = (params: Record<string, unknown>) => ({ response: { status: 409, data: { code: 'BUDGET_LINE_FROZEN', message: 'English', usages: [], params } } });
    expect(getApiErrorMessage(frozen({ column: 'Actuals', columnKey: 'actual', year: 2026 }), i18n.getFixedT('fr'), 'fallback'))
      .toMatch(/^Cette ligne a des montants dans Réalisé 2026/);
    expect(getApiErrorMessage(frozen({ column: 'Réel T2', columnKey: 'actual', columnName: 'Réel T2', year: 2026 }), i18n.getFixedT('de'), 'fallback'))
      .toMatch(/^Diese Zeile hat Beträge in Réel T2 2026/);
  });

  it('words a type change refused by a frozen column in the person\'s language', () => {
    const refused = {
      response: {
        status: 409,
        data: {
          code: 'budget_frozen',
          message: 'This line has amounts in Actuals 2026, a frozen OPEX column. Unfreeze the column first, or change the type from a later year.',
          params: { column: 'Actuals', columnKey: 'actual', year: 2026, nature: 'OPEX' },
        },
      },
    };
    expect(getApiErrorMessage(refused, i18n.getFixedT('fr'), 'fallback')).toBe(
      'Cette ligne a des montants dans Réalisé 2026, une colonne OPEX gelée. Dégelez d’abord la colonne, ou changez le type à partir d’une année suivante.',
    );
    expect(getApiErrorMessage(refused, i18n.getFixedT('es'), 'fallback')).toMatch(/^Esta línea tiene importes en .* 2026, una columna OPEX congelada\./);
    expect(getApiErrorMessage(refused, t, 'fallback')).toBe(
      'This line has amounts in Actuals 2026, a frozen OPEX column. Unfreeze the column first, or change the type from a later year.',
    );
  });

  it('words the copy of a budget line and an amount over its limit in the language of the screen', () => {
    /** A refusal of the budget tab, as the API answers it: a 400, its `code`, the English `message` and its parameters. */
    const refusal = (code: string, params: Record<string, unknown>) => ({
      response: { status: 400, data: { statusCode: 400, error: 'Bad Request', code, message: 'English', params } },
    });
    // A column the server names by its key only is shown as the screen names it; a column the
    // workspace gave a name keeps that name, as a frozen one does.
    const cases: Array<[string, Record<string, unknown>, Record<string, string>]> = [
      ['BUDGET_COPY_NO_MONTH', { year: 2026 }, {
        fr: 'La ligne n’a aucun mois en 2026\u00a0: ses dates ne laissent rien à copier.',
        de: 'Die Zeile hat keinen Monat in 2026: ihre Daten lassen nichts zum Kopieren.',
        es: 'La línea no tiene ningún mes en 2026: sus fechas no dejan nada que copiar.',
      }],
      ['BUDGET_COPY_EMPTY_SOURCE', { column: 'Budget', columnKey: 'budget', year: 2026 }, {
        fr: 'Rien à copier\u00a0: Budget 2026 est vide.',
        de: 'Nichts zum Kopieren: Budget 2026 ist leer.',
        es: 'Nada que copiar: Presupuesto 2026 está vacío.',
      }],
      ['BUDGET_COPY_SOURCE_OUTSIDE_DATES', { column: 'Actuals', columnKey: 'actual', year: 2026 }, {
        fr: 'Rien à copier\u00a0: Réalisé 2026 n’a aucun montant dans les dates de la ligne.',
        de: 'Nichts zum Kopieren: Ist-Werte 2026 hat keinen Betrag innerhalb der Daten der Zeile.',
        es: 'Nada que copiar: Realizado 2026 no tiene ningún importe dentro de las fechas de la línea.',
      }],
      ['BUDGET_COPY_CALENDAR_NO_DAYS', { line: 2, calendar: 'France 218', year: 2026 }, {
        fr: 'Ligne 2\u00a0: France 218 n’a aucun jour ouvré en 2026. Ajoutez-les sur la page Calendriers de jours ouvrés.',
        de: 'Zeile 2: France 218 hat keine Arbeitstage für 2026. Ergänzen Sie sie auf der Seite Arbeitstagekalender.',
        es: 'Línea 2: France 218 no tiene días laborables para 2026. Añádelos en la página Calendarios laborales.',
      }],
      ['BUDGET_AMOUNT_TOO_LARGE', { column: 'Budget', columnKey: 'budget' }, {
        fr: 'Le montant de Budget est trop grand.',
        de: 'Der Betrag für Budget ist zu groß.',
        es: 'El importe de Presupuesto es demasiado grande.',
      }],
      ['BUDGET_COPY_EMPTY_SOURCE', { column: 'Budget v2', columnKey: 'budget', columnName: 'Budget v2', year: 2026 }, {
        de: 'Nichts zum Kopieren: Budget v2 2026 ist leer.',
      }],
    ];
    for (const [code, params, words] of cases) {
      for (const [language, sentence] of Object.entries(words)) {
        expect(getApiErrorMessage(refusal(code, params), i18n.getFixedT(language), 'fallback'), `${code} in ${language}`).toBe(sentence);
      }
    }
  });

  it('words a quantity and price line refusal in the language of the screen', () => {
    /** A refusal of the lines table, as the API answers it: a 400, its `code`, the English `message` and its parameters. */
    const refusal = (code: string, params: Record<string, unknown>) => ({
      response: { status: 400, data: { statusCode: 400, error: 'Bad Request', code, message: 'English', params } },
    });
    // Each names the line the server numbers among the lines it was sent; the disabled calendar
    // names it too. `BUDGET_COPY_CALENDAR_NO_DAYS`, already above, is the same sentence the lines
    // table sends when a calendar has no working days for the year.
    const cases: Array<[string, Record<string, unknown>, Record<string, string>]> = [
      ['BUDGET_LINE_DAYS_PER_MONTH', { line: 2 }, {
        fr: 'Ligne 2\u00a0: les jours par mois doivent valoir plus de 0 et au plus 31.',
        de: 'Zeile 2: Tage pro Monat müssen mehr als 0 und höchstens 31 sein.',
        es: 'Línea 2: los días por mes deben ser mayores que 0 y como máximo 31.',
      }],
      ['BUDGET_LINE_COMPUTED_TOO_LARGE', { line: 1 }, {
        fr: 'Ligne 1\u00a0: le montant calculé est trop grand.',
        de: 'Zeile 1: der berechnete Betrag ist zu groß.',
        es: 'Línea 1: el importe calculado es demasiado grande.',
      }],
      ['BUDGET_LINE_CALENDAR_NOT_FOUND', { line: 3 }, {
        fr: 'Ligne 3\u00a0: le calendrier n’a pas été trouvé.',
        de: 'Zeile 3: der Kalender wurde nicht gefunden.',
        es: 'Línea 3: no se ha encontrado el calendario.',
      }],
      ['BUDGET_LINE_CALENDAR_DISABLED', { line: 2, calendar: 'Old calendar' }, {
        fr: 'Ligne 2\u00a0: Old calendar est désactivé. Choisissez un calendrier activé.',
        de: 'Zeile 2: Old calendar ist deaktiviert. Wählen Sie einen aktivierten Kalender.',
        es: 'Línea 2: Old calendar está desactivado. Elija un calendario activado.',
      }],
      // One code for the field's whole limit, so the sentence names the column by its header.
      ['BUDGET_LINE_VALUE_NOT_ACCEPTED', { line: 2, field: 'quantity' }, {
        fr: 'Ligne 2\u00a0: valeur non acceptée pour Quantité.',
        de: 'Zeile 2: Wert für Menge nicht akzeptiert.',
        es: 'Línea 2: valor no aceptado para Cantidad.',
      }],
      ['BUDGET_LINE_VALUE_NOT_ACCEPTED', { line: 1, field: 'unit_price' }, {
        fr: 'Ligne 1\u00a0: valeur non acceptée pour Prix unitaire.',
        de: 'Zeile 1: Wert für Stückpreis nicht akzeptiert.',
        es: 'Línea 1: valor no aceptado para Precio unitario.',
      }],
    ];
    for (const [code, params, words] of cases) {
      for (const [language, sentence] of Object.entries(words)) {
        expect(getApiErrorMessage(refusal(code, params), i18n.getFixedT(language), 'fallback'), `${code} in ${language}`).toBe(sentence);
      }
    }
  });

  it('words the refusals of a column copy in the language of the screen', () => {
    /** A refusal of a column copy, as the API answers it: a 400, its `code`, the English `message` and its parameters. */
    const copyRefusal = (data: Record<string, unknown>) => ({
      response: { status: 400, data: { statusCode: 400, error: 'Bad Request', message: 'English', ...data } },
    });
    // A copy names the budget line, then the reason. The reason of the second case is the line's own
    // refusal, worded by its own code; the third has no code of its own, so the server's sentence is
    // the only one there is, word for word.
    const cases: Array<[Record<string, unknown>, Record<string, string>]> = [
      [{ code: 'BUDGET_COLUMN_COPY_PRICE_TOO_LARGE', params: { item: 'Serveurs Dell', line: 'Mainframe' } }, {
        fr: 'Serveurs Dell, Mainframe : le prix unitaire après la hausse est trop grand.',
        de: 'Serveurs Dell, Mainframe: der Stückpreis nach der Erhöhung ist zu groß.',
        es: 'Serveurs Dell, Mainframe: el precio unitario tras el incremento es demasiado grande.',
      }],
      // A price line without a label: the server names it `Line 1`, the screen in its own words.
      [{ code: 'BUDGET_COLUMN_COPY_PRICE_TOO_LARGE', params: { item: 'Serveurs Dell', line: 'Line 1', lineNumber: 1 } }, {
        fr: 'Serveurs Dell, Ligne 1 : le prix unitaire après la hausse est trop grand.',
        de: 'Serveurs Dell, Zeile 1: der Stückpreis nach der Erhöhung ist zu groß.',
        es: 'Serveurs Dell, Línea 1: el precio unitario tras el incremento es demasiado grande.',
      }],
      [{ code: 'BUDGET_COLUMN_COPY_LINE_REFUSED', params: { item: 'Serveurs Dell', code: 'BUDGET_LINE_COMPUTED_TOO_LARGE', params: { line: 2 } } }, {
        fr: 'Serveurs Dell : Ligne 2 : le montant calculé est trop grand.',
        de: 'Serveurs Dell: Zeile 2: der berechnete Betrag ist zu groß.',
        es: 'Serveurs Dell: Línea 2: el importe calculado es demasiado grande.',
      }],
      [{ code: 'BUDGET_COLUMN_COPY_LINE_REFUSED', message: 'Serveurs Dell: Line 2: choose a calendar for a price per day.', params: { item: 'Serveurs Dell', params: {} } }, {
        fr: 'Serveurs Dell: Line 2: choose a calendar for a price per day.',
        de: 'Serveurs Dell: Line 2: choose a calendar for a price per day.',
        es: 'Serveurs Dell: Line 2: choose a calendar for a price per day.',
      }],
    ];
    for (const [body, words] of cases) {
      for (const [language, sentence] of Object.entries(words)) {
        const code = String(body.code);
        expect(getApiErrorMessage(copyRefusal(body), i18n.getFixedT(language), 'fallback'), `${code} in ${language}`).toBe(sentence);
      }
    }
  });

  it('words the restore refused because the lines give other months', () => {
    const refused = {
      response: {
        status: 400,
        data: { statusCode: 400, error: 'Bad Request', code: 'BUDGET_RESTORE_MONTHS_NOT_FROM_LINES', message: 'English', params: {} },
      },
    };
    expect(getApiErrorMessage(refused, i18n.getFixedT('fr'), 'fallback'))
      .toBe('Les lignes de la colonne ne donnent plus les montants d’ouverture : la colonne suit ses lignes.');
    expect(getApiErrorMessage(refused, i18n.getFixedT('de'), 'fallback'))
      .toBe('Die Zeilen der Spalte ergeben nicht mehr die Beträge beim Öffnen: Die Spalte folgt ihren Zeilen.');
    expect(getApiErrorMessage(refused, i18n.getFixedT('es'), 'fallback'))
      .toBe('Las líneas de la columna ya no dan los importes de apertura: la columna sigue a sus líneas.');
  });

  it('translates a refused company metric', () => {
    const refused = {
      response: {
        status: 400,
        data: { code: 'COMPANY_METRIC_HEADCOUNT_INVALID', message: 'headcount is required and must be a non-negative integer' },
      },
    };
    expect(getApiErrorMessage(refused, t, 'fallback')).toBe('Headcount is required and must be a whole number, 0 or more.');
    expect(getApiErrorMessage(refused, i18n.getFixedT('fr'), 'fallback')).toBe(
      "L'effectif est obligatoire et doit être un nombre entier, 0 ou plus.",
    );
    expect(getApiErrorMessage(refused, i18n.getFixedT('de'), 'fallback')).toBe(
      'Die Mitarbeiterzahl ist erforderlich und muss eine ganze Zahl ab 0 sein.',
    );
    expect(getApiErrorMessage(refused, i18n.getFixedT('es'), 'fallback')).toBe(
      'La plantilla es obligatoria y debe ser un número entero, 0 o más.',
    );
  });

  it('translates a frozen year for each scope, and a refused action', () => {
    const companies = {
      response: {
        status: 403,
        data: {
          code: 'DATA_FROZEN',
          message: 'COMPANIES data for 2028 is frozen',
          variant: 'companies',
          params: { year: 2028, column: 'data', scope: 'COMPANIES' },
        },
      },
    };
    expect(getApiErrorMessage(companies, t, 'fallback')).toBe(
      'Company metrics for 2028 are frozen. A budget administrator can unfreeze them.',
    );
    expect(getApiErrorMessage(companies, i18n.getFixedT('fr'), 'fallback')).toBe(
      'Les indicateurs des sociétés pour 2028 sont gelés. Un administrateur budgétaire peut les dégeler.',
    );
    expect(getApiErrorMessage(companies, i18n.getFixedT('de'), 'fallback')).toBe(
      'Die Kennzahlen der Unternehmen für 2028 sind eingefroren. Ein Budgetadministrator kann die Sperre aufheben.',
    );
    expect(getApiErrorMessage(companies, i18n.getFixedT('es'), 'fallback')).toBe(
      'Los indicadores de las empresas de 2028 están congelados. Un administrador de presupuesto puede descongelarlos.',
    );

    const opex = {
      response: {
        status: 403,
        data: {
          code: 'DATA_FROZEN',
          message: 'OPEX Forecast for 2026 is frozen',
          variant: 'opex',
          params: { year: 2026, column: 'Forecast', scope: 'OPEX' },
        },
      },
    };
    expect(getApiErrorMessage(opex, t, 'fallback')).toBe(
      'OPEX Forecast for 2026 is frozen. A budget administrator can unfreeze it.',
    );

    const copy = {
      response: {
        status: 403,
        data: {
          code: 'DATA_FROZEN_ACTION',
          message: 'Copy not allowed: OPEX Forecast for 2026 is frozen',
          variant: 'opex',
          params: { year: 2026, column: 'Forecast', scope: 'OPEX', action: 'Copy' },
        },
      },
    };
    // An answer without the keys (an older API) keeps the English words it carries.
    expect(getApiErrorMessage(copy, i18n.getFixedT('fr'), 'fallback')).toBe(
      "Copy n'est pas autorisé. La colonne Forecast (OPEX) pour 2026 est gelée. Un administrateur budgétaire peut la dégeler.",
    );
  });

  it('names a frozen column and the refused action in the language of the screen', () => {
    const refusal = (params: Record<string, unknown>, variant = 'opex') => ({
      response: { status: 403, data: { code: params.action ? 'DATA_FROZEN_ACTION' : 'DATA_FROZEN', message: 'English', variant, params } },
    });
    // The product name of the column, translated.
    const product = refusal({ year: 2026, column: 'Forecast', columnKey: 'forecast', scope: 'OPEX', action: 'Copy', actionKey: 'copy' });
    expect(getApiErrorMessage(product, i18n.getFixedT('fr'), 'fallback')).toBe(
      "Copier n'est pas autorisé. La colonne Prévision (OPEX) pour 2026 est gelée. Un administrateur budgétaire peut la dégeler.",
    );
    expect(getApiErrorMessage(product, t, 'fallback')).toBe(
      'Copy is not allowed. OPEX Forecast for 2026 is frozen. A budget administrator can unfreeze it.',
    );
    expect(getApiErrorMessage(product, i18n.getFixedT('de'), 'fallback')).toBe(
      'Kopieren ist nicht zulässig. Die Spalte Prognose (OPEX) für 2026 ist eingefroren. Ein Budgetadministrator kann die Sperre aufheben.',
    );
    expect(getApiErrorMessage(product, i18n.getFixedT('es'), 'fallback')).toBe(
      'Copiar no está permitido. La columna Previsión (OPEX) de 2026 está congelada. Un administrador de presupuesto puede descongelarla.',
    );
    // The Actuals column, whose freeze key is `actual`.
    const actuals = refusal({ year: 2027, column: 'Actuals', columnKey: 'actual', scope: 'CAPEX', action: 'Clear', actionKey: 'clear' }, 'capex');
    expect(getApiErrorMessage(actuals, i18n.getFixedT('fr'), 'fallback')).toBe(
      "Vider n'est pas autorisé. La colonne Réalisé (CAPEX) pour 2027 est gelée. Un administrateur budgétaire peut la dégeler.",
    );
    // The name the workspace gave the column, as it is.
    const named = refusal({ year: 2026, column: 'Budget v2', columnKey: 'budget', columnName: 'Budget v2', scope: 'OPEX' });
    expect(getApiErrorMessage(named, i18n.getFixedT('fr'), 'fallback')).toBe(
      'La colonne Budget v2 (OPEX) pour 2026 est gelée. Un administrateur budgétaire peut la dégeler.',
    );
    // The metrics of a year, refused to a copy.
    const metrics = refusal({ year: 2028, column: 'data', scope: 'COMPANIES', action: 'Copy', actionKey: 'copy' }, 'companies');
    expect(getApiErrorMessage(metrics, i18n.getFixedT('fr'), 'fallback')).toBe(
      "Copier n'est pas autorisé. Les indicateurs des sociétés pour 2028 sont gelés. Un administrateur budgétaire peut les dégeler.",
    );
  });

  it('words a settings save that removes a value records still use', () => {
    const inUse = {
      response: {
        status: 409,
        data: { code: 'CATALOG_VALUE_IN_USE', message: 'English', usages: [{ type: 'applications', total: 2 }, { type: 'app_instances', total: 1 }], params: { value: 'Analytics' } },
      },
    };
    expect(getApiErrorMessage(inUse, t, 'fallback')).toBe(
      '"Analytics" is still used by 2 applications and 1 deployment. Mark it as no longer offered instead of removing it.',
    );
    expect(getApiErrorMessage(inUse, i18n.getFixedT('fr'), 'fallback')).toBe(
      '«\u00a0Analytics\u00a0» est encore utilisée par 2 applications et 1 déploiement. Cochez «\u00a0Ne plus proposer\u00a0» au lieu de la supprimer.',
    );
    for (const lang of ['de', 'es']) {
      const text = getApiErrorMessage(inUse, i18n.getFixedT(lang), 'fallback');
      expect(text, lang).toContain('Analytics');
      expect(text, lang).not.toBe('English');
    }
  });

  it('uses the screen fallback for a 5xx that carries no application code', () => {
    const fallback = 'Le budget n\'a pas pu être enregistré';
    const fr = i18n.getFixedT('fr');
    // Nest's plain 500, and the same answer with axios's own code on the error.
    const plain = { response: { status: 500, data: { statusCode: 500, message: 'Internal server error' } } };
    expect(getApiErrorMessage(plain, fr, fallback)).toBe(fallback);
    expect(getApiErrorMessage(
      { code: 'ERR_BAD_RESPONSE', response: { status: 500, data: { statusCode: 500, message: 'Internal server error' } } },
      fr,
      fallback,
    )).toBe(fallback);
    // What Nest sends for an InternalServerErrorException: `error` names the HTTP reason.
    expect(getApiErrorMessage(
      { code: 'ERR_BAD_RESPONSE', response: { status: 500, data: { message: 'Internal server error', error: 'Internal Server Error' } } },
      fr,
      fallback,
    )).toBe(fallback);
    // A 502 and a 503 without a code, including a message that is not one.
    expect(getApiErrorMessage({ response: { status: 502, data: { message: 'upstream' } } }, fr, fallback)).toBe(fallback);
    expect(getApiErrorMessage(
      { response: { status: 502, data: { message: 'Bad Gateway', error: 'Bad Gateway' } } },
      fr,
      fallback,
    )).toBe(fallback);
    expect(getApiErrorMessage({ response: { status: 503, data: { message: 'down' } } }, fr, fallback)).toBe(fallback);
    expect(getApiErrorMessage(
      { response: { status: 503, data: { message: 'Service Unavailable', error: 'Service Unavailable' } } },
      fr,
      fallback,
    )).toBe(fallback);
    // A coded 5xx keeps its translated sentence. Nest's reason and axios's code stay beside it.
    expect(getApiErrorMessage(
      {
        code: 'ERR_BAD_RESPONSE',
        response: { status: 500, data: { code: 'MARKDOWN_UNAVAILABLE', error: 'Internal Server Error', message: 'raw' } },
      },
      fr,
      fallback,
    )).toBe('Les textes mis en forme ne peuvent pas être enregistrés pour le moment. Réessayez dans quelques minutes.');
    expect(getApiErrorMessage(
      {
        code: 'ERR_BAD_RESPONSE',
        response: {
          status: 503,
          data: {
            statusCode: 503,
            error: 'Service Unavailable',
            code: 'INVITATION_EMAIL_NOT_SENT',
            message: 'The invitation is saved, but its e-mail could not be sent. Send the invitation again.',
          },
        },
      },
      fr,
      fallback,
    )).toBe("L'invitation est enregistrée, mais son e-mail n'a pas pu être envoyé. Envoyez l'invitation de nouveau.");
    // A 400 keeps its business sentence, with or without Nest's reason.
    expect(getApiErrorMessage(
      { code: 'ERR_BAD_REQUEST', response: { status: 400, data: { message: 'Set up the connection first.', error: 'Bad Request' } } },
      fr,
      fallback,
    )).toBe('Set up the connection first.');
    expect(getApiErrorMessage({ response: { status: 400, data: { message: 'Server said' } } }, t, 'The import failed. Try again.')).toBe('Server said');
    // No response: the API is unreachable.
    expect(getApiErrorMessage({ message: 'Network Error', code: 'ERR_NETWORK' }, fr, fallback)).toBe(fallback);
    expect(getApiErrorMessage({}, t, 'fallback')).toBe('fallback');
  });

  it('uses the screen fallback when a 5xx sends no message', () => {
    const fallback = 'The import failed. Try again.';
    // A 502 with no body, and a gateway page that is not a message.
    expect(getApiErrorMessage(
      { message: 'Request failed with status code 502', code: 'ERR_BAD_RESPONSE', response: { status: 502, data: '' } },
      t,
      fallback,
    )).toBe(fallback);
    expect(getApiErrorMessage(
      { message: 'Request failed with status code 502', code: 'ERR_BAD_RESPONSE', response: { status: 502, data: '<html><title>502 Bad Gateway</title></html>' } },
      t,
      fallback,
    )).toBe(fallback);
  });
});

describe('getDocumentSaveErrorMessage', () => {
  const tooLarge = { response: { status: 400, data: { code: 'MARKDOWN_TOO_LARGE', message: 'content_markdown is too long' } } };

  it('says what to do with a document over the size limit', () => {
    expect(getDocumentSaveErrorMessage(tooLarge, t, 'fallback')).toBe(
      'This document is over the 200 KB of text a save accepts (images do not count). Shorten it to save your changes. The last saved version is kept.',
    );
    expect(getDocumentSaveErrorMessage(tooLarge, i18n.getFixedT('fr'), 'fallback')).toMatch(/^Ce document dépasse les 200 Ko/);
  });

  it('reads any other error as getApiErrorMessage does', () => {
    const tooComplex = { response: { status: 400, data: { code: 'MARKDOWN_TOO_COMPLEX', message: 'raw' } } };
    expect(getDocumentSaveErrorMessage(tooComplex, t, 'fallback')).toBe(getApiErrorMessage(tooComplex, t, 'fallback'));
    expect(getDocumentSaveErrorMessage({}, t, 'fallback')).toBe('fallback');
  });
});

describe('a rich text refused for an HTML tag', () => {
  const refused = {
    response: {
      status: 400,
      data: { code: 'MARKDOWN_HTML_NOT_ALLOWED', message: 'description holds an HTML tag', field: 'description' },
    },
  };

  it('says what to do with the tag, in each language', () => {
    expect(getApiErrorMessage(refused, t, 'fallback'))
      .toBe('This text contains an HTML tag. Remove it or put it in a code block.');
    expect(getApiErrorMessage(refused, i18n.getFixedT('fr'), 'fallback'))
      .toBe('Ce texte contient une balise HTML. Retirez-la ou placez-la dans un bloc de code.');
    expect(getApiErrorMessage(refused, i18n.getFixedT('de'), 'fallback'))
      .toBe('Dieser Text enthält ein HTML-Tag. Entfernen Sie es oder setzen Sie es in einen Codeblock.');
    expect(getApiErrorMessage(refused, i18n.getFixedT('es'), 'fallback'))
      .toBe('Este texto contiene una etiqueta HTML. Elimínela o colóquela en un bloque de código.');
  });

  it('says the same for a document', () => {
    expect(getDocumentSaveErrorMessage(refused, t, 'fallback'))
      .toBe('This text contains an HTML tag. Remove it or put it in a code block.');
  });
});

describe('a rich text refused for the address of a link', () => {
  const refused = {
    response: {
      status: 400,
      data: { code: 'MARKDOWN_LINK_NOT_ALLOWED', message: 'description holds a link', field: 'description', example: '[a](ftp://example.com)' },
    },
  };

  it('says which addresses a link opens, in each language', () => {
    expect(getApiErrorMessage(refused, t, 'fallback'))
      .toBe('This link is not accepted. Use a web address, an email address, a phone number or a page of the application.');
    expect(getApiErrorMessage(refused, i18n.getFixedT('fr'), 'fallback'))
      .toBe("Ce lien n'est pas accepté. Utilisez une adresse web, une adresse e-mail, un numéro de téléphone ou une page de l'application.");
    expect(getApiErrorMessage(refused, i18n.getFixedT('de'), 'fallback'))
      .toBe('Dieser Link wird nicht akzeptiert. Verwenden Sie eine Webadresse, eine E-Mail-Adresse, eine Telefonnummer oder eine Seite der Anwendung.');
    expect(getApiErrorMessage(refused, i18n.getFixedT('es'), 'fallback'))
      .toBe('Este enlace no se acepta. Utilice una dirección web, una dirección de correo electrónico, un número de teléfono o una página de la aplicación.');
  });

  it('says the same for a document', () => {
    expect(getDocumentSaveErrorMessage(refused, t, 'fallback'))
      .toBe('This link is not accepted. Use a web address, an email address, a phone number or a page of the application.');
  });

  it('names a retired catalog value as its selector does, without the list, on screen (rule P7)', () => {
    const fr = i18n.getFixedT('fr');
    const refusal = (params: Record<string, string>) => ({ response: { status: 400, data: { code: 'catalog_value_retired', message: 'The application category "Analytics" is retired: only a record that already holds it keeps it. Use one of: development (Development).', params } } });
    const params = { value: 'Analytics', allowed: 'development (Development)', valueCode: 'analytics', list: 'applicationCategories' };
    appQueryClient.setQueryData(['it-ops-settings'], {
      applicationCategories: [{ code: 'analytics', label: 'Analytics', deprecated: true }, { code: 'development', label: 'Development' }],
      connectionTypes: [{ code: 'veeam', label: 'Veeam', deprecated: true }],
    });
    try {
      // The name the selector shows in the person's language (a shipped value), no list of values.
      expect(getApiErrorMessage(refusal(params), fr, 'fallback')).toBe('Analytique n\'est plus proposé\u00a0: seule une fiche qui le porte déjà le garde.');
      expect(getApiErrorMessage(refusal(params), t, 'fallback')).toBe('Analytics is no longer offered: only a record that already holds it keeps it.');
      expect(getApiErrorMessage(refusal({ value: 'Veeam', allowed: 'https (HTTPS)', valueCode: 'veeam', list: 'connectionTypes' }), fr, 'fallback'))
        .toBe('Veeam n\'est plus proposé\u00a0: seule une fiche qui le porte déjà le garde.');
      for (const language of ['en', 'fr', 'de', 'es']) {
        const text = getApiErrorMessage(refusal(params), i18n.getFixedT(language), 'fallback');
        expect(text, language).not.toMatch(/development|{{|analytics/);
      }
      // The import report keeps the values allowed, and names the value as the selector does.
      expect(csvMessageText(withCatalogValueName({ row: 2, column: 'category', message: 'server words', code: 'catalog_value_retired', params }, fr), fr))
        .toBe('Analytique n\'est plus proposé\u00a0: seule une fiche qui le porte déjà le garde. Valeurs possibles\u00a0: development (Development).');
    } finally {
      appQueryClient.clear();
    }
    // No catalog loaded, or a value with no list (a subnet): the name the server gave.
    expect(getApiErrorMessage(refusal(params), t, 'fallback')).toBe('Analytics is no longer offered: only a record that already holds it keeps it.');
    expect(getApiErrorMessage(refusal({ value: '10.9.0.0/24', allowed: '10.0.0.0/24' }), t, 'fallback')).toBe('10.9.0.0/24 is no longer offered: only a record that already holds it keeps it.');
    // A value the catalog does not know keeps the list: the person needs the values allowed.
    const unknown = { response: { status: 400, data: { code: 'catalog_value_unknown', message: 'server words', params: { value: 'Telnet', allowed: 'https (HTTPS)' } } } };
    expect(getApiErrorMessage(unknown, t, 'fallback')).toBe('Unknown value: Telnet. Use one of: https (HTTPS).');
  });
});

describe('a rate limit', () => {
  /** A refusal as axios gives it: its own name of the failure (`code`), and the answer. */
  const axiosRefusal = (status: number, data: unknown) => ({
    isAxiosError: true,
    name: 'AxiosError',
    code: 'ERR_BAD_REQUEST',
    message: `Request failed with status code ${status}`,
    response: { status, data },
  });
  // Both limiters throw `ThrottlerException`: the counter of a route (`POST /auth/change-password`,
  // the body `change-password-http.integration.spec.ts` asserts) and the general one of Nest.
  const BODIES = {
    'the counter of a route': { statusCode: 429, message: 'ThrottlerException: Too Many Requests' },
    'the general limiter, with its HTTP reason': { statusCode: 429, message: 'ThrottlerException: Too Many Requests', error: 'Too Many Requests' },
  };
  const LOCALES = { en: enErrors, fr: frErrors, de: deErrors, es: esErrors } as const;

  for (const [name, body] of Object.entries(BODIES)) {
    it(`says to wait in the language of the screen, never the server's text: ${name}`, () => {
      for (const [language, errors] of Object.entries(LOCALES)) {
        const message = getApiErrorMessage(axiosRefusal(429, body), i18n.getFixedT(language), 'fallback');
        expect(message, language).toBe(errors.rate_limited);
        expect(message, language).not.toContain('Throttler');
      }
    });
  }

  it('keeps the sentence of a coded refusal answered with 429', () => {
    const coded = axiosRefusal(429, { statusCode: 429, code: 'RESET_LINK_LIMIT', message: 'Too many links.' });
    expect(getApiErrorMessage(coded, t, 'fallback')).not.toBe(enErrors.rate_limited);
  });
});
