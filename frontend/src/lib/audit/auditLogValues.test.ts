import { describe, expect, it } from 'vitest';
import { AGENT_NAME } from '../../config/product';
import i18n from '../../i18n';
import de from '../../locales/de/admin.json';
import en from '../../locales/en/admin.json';
import enCommon from '../../locales/en/common.json';
import es from '../../locales/es/admin.json';
import fr from '../../locales/fr/admin.json';
import type { Translate } from './auditLogLabels';
import { SETTINGS_AUDIT_PAYLOADS } from './__fixtures__/settingsAuditPayloads';
import AUDIT_REWRITTEN_LISTS from './audit-rewritten-lists.json';
import {
  auditFieldLabel,
  auditFields,
  auditRowLabel,
  auditRowField,
  auditHasNonObjectPayload,
  auditRecordLabel,
  auditRecordRef,
  auditSnapshot,
  formatAuditValue,
  sortAuditFields,
  EXPORT_RESOURCE_COLUMN_KEYS,
  type AuditValueContext,
} from './auditLogValues';

const t = i18n.getFixedT('en', 'admin') as unknown as Translate;
const tFr = i18n.getFixedT('fr', 'admin') as unknown as Translate;
const tFrAll = i18n.getFixedT('fr') as unknown as Translate;
const tEnAll = i18n.getFixedT('en') as unknown as Translate;
const ADMIN = { en, fr, de, es } as Record<string, any>;
const uuid = '11111111-1111-4111-8111-111111111111';
const otherUuid = '22222222-2222-4222-8222-222222222222';

function context(overrides: Partial<AuditValueContext> = {}): AuditValueContext {
  return { locale: 'en', t, snapshot: undefined, users: undefined, ...overrides };
}

function valueAt(tree: any, path: string): unknown {
  return path.split('.').reduce((node, part) => node?.[part], tree);
}

/** The budget history's enumerations, their stored code and their locale key. */
const BUDGET_ENUM_CASES: Array<{ field: string; code: string; key: string }> = [
  { field: 'input_grain', code: 'annual', key: 'inputGrain.annual' },
  { field: 'input_grain', code: 'quarterly', key: 'inputGrain.quarterly' },
  { field: 'input_grain', code: 'monthly', key: 'inputGrain.monthly' },
  { field: 'allocation_method', code: 'default', key: 'allocationMethod.default' },
  { field: 'allocation_method', code: 'headcount', key: 'allocationMethod.headcount' },
  { field: 'allocation_method', code: 'it_users', key: 'allocationMethod.itUsers' },
  { field: 'allocation_method', code: 'turnover', key: 'allocationMethod.turnover' },
  { field: 'allocation_method', code: 'manual_company', key: 'allocationMethod.manualCompany' },
  { field: 'allocation_method', code: 'manual_department', key: 'allocationMethod.manualDepartment' },
  { field: 'allocation_method', code: 'manual_pct', key: 'allocationMethod.manualPct' },
  { field: 'allocation_driver', code: 'headcount', key: 'allocationDriver.headcount' },
  { field: 'allocation_driver', code: 'it_users', key: 'allocationDriver.itUsers' },
  { field: 'allocation_driver', code: 'turnover', key: 'allocationDriver.turnover' },
  { field: 'spread_profile_name', code: 'flat', key: 'spreadProfile.flat' },
  { field: 'spread_profile_name', code: '4-4-5', key: 'spreadProfile.p445' },
  { field: 'method', code: 'spread', key: 'roundInputMethod.spread' },
  { field: 'method', code: 'manual', key: 'roundInputMethod.manual' },
  { field: 'method', code: 'computed', key: 'roundInputMethod.computed' },
  { field: 'nature', code: 'opex', key: 'nature.opex' },
  { field: 'nature', code: 'capex', key: 'nature.capex' },
  { field: 'run_build', code: 'run', key: 'runBuild.run' },
  { field: 'run_build', code: 'build', key: 'runBuild.build' },
  { field: 'role', code: 'commercial', key: 'contactRole.commercial' },
  { field: 'role', code: 'technical', key: 'contactRole.technical' },
  { field: 'role', code: 'support', key: 'contactRole.support' },
  { field: 'role', code: 'other', key: 'contactRole.other' },
  { field: 'origin', code: 'manual', key: 'origin.manual' },
  { field: 'origin', code: 'supplier', key: 'origin.supplier' },
];

describe('formatAuditValue', () => {
  it('names a freeze state\'s scope and column as the freeze pages do', () => {
    const en = context({ table: 'freeze_states' });
    const fr = context({ t: tFr, locale: 'fr', table: 'freeze_states' });
    expect(formatAuditValue('opex', 'scope', en).text).toBe('OPEX');
    expect(formatAuditValue('companies', 'scope', fr).text).toBe('Sociétés');
    expect(formatAuditValue('departments', 'scope', en).text).toBe('Departments');
    expect(formatAuditValue('actual', 'column', en).text).toBe('Actuals');
    expect(formatAuditValue('landing', 'column', fr).text).toBe('Atterrissage prévu');
    expect(formatAuditValue(true, 'is_frozen', fr).text).toBe('Oui');
    expect(formatAuditValue(2027, 'budget_year', en).text).toBe('2027');
    // Another table's scope stays as stored.
    expect(formatAuditValue('opex', 'scope', context({ table: 'roles' })).text).toBe('opex');
    for (const [language, admin] of Object.entries(ADMIN)) {
      expect(admin.auditLogs.fields.column, `${language} column`).toBeTruthy();
    }
  });

  it('names an application\'s category, access methods and user count method as its screen does', () => {
    const app = context({ table: 'applications' });
    expect(formatAuditValue('line_of_business', 'category', app).text).toBe('Line of business');
    expect(formatAuditValue(['local', 'vdi'], 'access_methods', app).text).toBe('Locally installed application, VDI / remote desktop');
    expect(formatAuditValue('it_users', 'users_mode', app).text).toBe('Derived');
    expect(formatAuditValue('headcount', 'users_mode', app).text).toBe('Derived');
    expect(formatAuditValue('manual', 'users_mode', app).text).toBe('Manual');
    const fr = context({ t: tFr, locale: 'fr', table: 'applications' });
    expect(formatAuditValue('it_users', 'users_mode', fr).text).toBe('Dérivé');
    // A code the shipped catalog does not know stays as stored.
    expect(formatAuditValue('custom_cat', 'category', app).text).toBe('custom_cat');
  });

  it('reads a tenant catalog code with the tenant\'s label first, then the shipped one, then the code', () => {
    const tenant: Record<string, Record<string, string>> = {
      applicationCategories: { line_of_business: 'Core business', custom_cat: 'Shop floor' },
      accessMethods: { kiosk_plus: 'Kiosk plus' },
      incidentCategories: { plant_stop: 'Plant stop' },
      serverRoles: { db: 'Our database' },
    };
    const catalogLabel = (list: string, code: string) => tenant[list]?.[code] ?? null;
    const app = context({ table: 'applications', catalogLabel });
    expect(formatAuditValue('line_of_business', 'category', app).text).toBe('Core business');
    expect(formatAuditValue('custom_cat', 'category', app).text).toBe('Shop floor');
    expect(formatAuditValue(['kiosk_plus', 'vdi'], 'access_methods', app).text).toBe('Kiosk plus, VDI / remote desktop');
    expect(formatAuditValue('db', 'server_role', app).text).toBe('Our database');
    expect(formatAuditValue('unknown_role', 'server_role', app).text).toBe('unknown_role');
    const incident = context({ table: 'incidents', catalogLabel });
    expect(formatAuditValue('plant_stop', 'category', incident).text).toBe('Plant stop');
    // The application list never names an incident's category, nor the reverse.
    expect(formatAuditValue('custom_cat', 'category', incident).text).toBe('custom_cat');
    expect(formatAuditValue('plant_stop', 'category', app).text).toBe('plant_stop');
  });

  it('names a classification level from the workspace catalog, then the fixed label, then the code', () => {
    const catalogLabel = (list: string, code: string) => {
      const labels: Record<string, Record<string, string>> = {
        businessCriticalityLevels: { medium: 'Moderate', business_critical: 'Critical', floor: 'Shop floor' },
        cyberCriticalityLevels: { moderate: 'Contained' },
        recoveryWaves: { vital: 'V1: Vital activities' },
      };
      return labels[list]?.[code] ?? null;
    };
    const app = context({ table: 'applications', catalogLabel });
    expect(formatAuditValue('medium', 'criticality', app).text).toBe('Moderate');
    expect(formatAuditValue('business_critical', 'criticality', app).text).toBe('Critical');
    expect(formatAuditValue('floor', 'criticality', app).text).toBe('Shop floor');
    // A shipped code the catalog does not list keeps the fixed label. An unknown code stays as stored.
    expect(formatAuditValue('low', 'criticality', app).text).toBe('Low');
    expect(formatAuditValue('not_a_level', 'criticality', app).text).toBe('not_a_level');
    // Connections and interfaces carry the same business criticality.
    expect(formatAuditValue('medium', 'criticality', context({ table: 'connections', catalogLabel })).text).toBe('Moderate');
    expect(formatAuditValue('medium', 'criticality', context({ table: 'interfaces', catalogLabel })).text).toBe('Moderate');
    // Cyber criticality and the recovery wave: the catalog name, then the fixed one.
    expect(formatAuditValue('moderate', 'cyber_criticality', app).text).toBe('Contained');
    expect(formatAuditValue('high', 'cyber_criticality', app).text).toBe('High');
    const technology = context({ table: 'technologies', catalogLabel });
    expect(formatAuditValue('vital', 'recovery_wave', technology).text).toBe('V1: Vital activities');
    expect(formatAuditValue('foundation', 'recovery_wave', technology).text).toBe('V0 Foundation');

    const fr = context({
      locale: 'fr',
      t: tFrAll,
      table: 'applications',
      catalogLabel: (list, code) => (
        list === 'businessCriticalityLevels' && code === 'medium' ? 'Modérée'
          : list === 'businessCriticalityLevels' && code === 'business_critical' ? 'Critique'
            : null
      ),
    });
    expect(formatAuditValue('medium', 'criticality', fr).text).toBe('Modérée');
    expect(formatAuditValue('business_critical', 'criticality', fr).text).toBe('Critique');
    expect(formatAuditValue('high', 'criticality', fr).text).toBe('Élevée');
    expect(formatAuditValue('not_a_level', 'criticality', fr).text).toBe('not_a_level');

    // Without a catalog, the fixed labels stay, as on the admin audit log.
    expect(formatAuditValue('medium', 'criticality', context({ table: 'applications' })).text).toBe('Medium');
    expect(formatAuditValue('business_critical', 'criticality', context({ table: 'applications' })).text).toBe('Business critical');
  });

  it('marks every empty value with the empty-cell glyph', () => {
    expect(formatAuditValue(null, 'notes', context()).text).toBe('—');
    expect(formatAuditValue(undefined, 'notes', context()).text).toBe('—');
    expect(formatAuditValue('', 'notes', context()).text).toBe('—');
    expect(formatAuditValue('   ', 'notes', context()).text).toBe('—');
  });

  it('writes a boolean as yes or no', () => {
    expect(formatAuditValue(true, 'mfa_supported', context())).toEqual({ text: 'Yes' });
    expect(formatAuditValue(false, 'mfa_supported', context())).toEqual({ text: 'No' });
  });

  it('formats short dates and date-times with the page locale', () => {
    expect(formatAuditValue('2020-03-31', 'go_live_date', context()).text).toBe('31 Mar 20');
    expect(formatAuditValue('2020-03-31T14:30:00', 'created_at', context()).text).toBe('31 Mar 20, 02:30 PM');
  });

  it('always shows the year of a date and reads UTC midnight as a date', () => {
    const thisYear = new Date().getFullYear();
    expect(formatAuditValue(`${thisYear}-09-30`, 'created_at', context()).text).toBe(`30 Sep ${String(thisYear).slice(-2)}`);
    expect(formatAuditValue('2028-06-30T00:00:00.000Z', 'created_at', context()).text).toBe('30 Jun 28');
    expect(formatAuditValue('2028-06-30T00:00:00Z', 'created_at', context()).text).toBe('30 Jun 28');
  });

  it('formats numbers with the page locale, except a year', () => {
    expect(formatAuditValue(1234.5, 'amount', context()).text).toBe('1,234.5');
    expect(formatAuditValue(2026, 'users_year', context()).text).toBe('2026');
    expect(formatAuditValue(2026, 'year', context()).text).toBe('2026');
  });

  it('joins a list of scalars and keeps dates readable inside it', () => {
    expect(formatAuditValue(['a', 'b'], 'label', context()).text).toBe('a, b');
    expect(formatAuditValue([1, 2], 'year', context()).text).toBe('1, 2');
    expect(formatAuditValue([true, false], 'mfa_supported', context()).text).toBe('Yes, No');
    expect(formatAuditValue(['2020-03-31'], 'start_date', context()).text).toBe('31 Mar 20');
    expect(formatAuditValue([], 'label', context()).text).toBe('—');
  });

  it('renders an object as one line of JSON, a list of objects one element per line, an empty object as nothing', () => {
    expect(formatAuditValue({ a: 1, b: 'two' }, 'notes', context()).text).toBe('{"a":1,"b":"two"}');
    expect(formatAuditValue([{ quantity: 1 }, { quantity: 2 }], 'notes', context()).text).toBe('Quantity: 1\nQuantity: 2');
    expect(formatAuditValue([{ name: 'Veeam', version: null }, { vendor: 'Veeam', product: 'Backup', version: null }], 'cve_names', context({ table: 'technologies' })).text)
      .toBe('Veeam\nVendor: Veeam · Product: Backup');
    expect(formatAuditValue({}, 'permissions', context()).text).toBe('—');
  });

  it('names the data-access table and its sources', () => {
    expect(t('auditLogs.tableNames.user_data_access')).toBe('Data access');
    expect(t('auditLogs.sources.screen')).toBe('Screen');
    expect(t('auditLogs.sources.import')).toBe('Import');
  });

  it('reads the before and after of a data-access entry', () => {
    const snapshot = {
      mode: 'limited',
      nodes: [
        { type: 'company', name: 'Alpha Spain', access: 'edit' },
        { type: 'cost_center', code: 'INF', name: 'Infrastructure', access: 'read' },
        { type: 'all', name: null, access: 'read' },
      ],
    };
    expect(formatAuditValue('limited', 'mode', context({ snapshot })).text).toBe('Limited to');
    expect(formatAuditValue('all', 'mode', context({ snapshot })).text).toBe('All data');
    expect(formatAuditValue(snapshot.nodes, 'nodes', context({ snapshot })).text)
      .toBe('Alpha Spain (Edit), Infrastructure (Read), Everything (Read)');
    expect(formatAuditValue([], 'nodes', context({ snapshot })).text).toBe('No node');
  });

  it('truncates long JSON and keeps the full value in the title', () => {
    const value = { note: 'x'.repeat(180) };
    const display = formatAuditValue(value, 'notes', context());
    expect(display.text).toHaveLength(120);
    expect(display.text.endsWith('…')).toBe(true);
    expect(display.title).toBe(JSON.stringify(value));
  });

  it('never shows an id when a readable neighbour names it', () => {
    const display = formatAuditValue(uuid, 'supplier_id', context({ snapshot: { supplier_id: uuid, supplier_name: 'Acme' } }));
    expect(display).toEqual({ text: 'Acme' });
  });

  it('shows a secondary identifier, with the id in the title, when no neighbour names it', () => {
    const display = formatAuditValue(uuid, 'company_id', context({ snapshot: { company_id: uuid } }));
    expect(display).toEqual({ text: 'Identifier', title: uuid, secondary: true });
  });

  it('resolves the people named by the dialog in one lookup', () => {
    const users = new Map([[uuid, 'Alice Martin']]);
    expect(formatAuditValue(uuid, 'user_id', context({ users }))).toEqual({ text: 'Alice Martin' });
    expect(formatAuditValue(uuid, 'updated_by', context({ users }))).toEqual({ text: 'Alice Martin' });
    expect(formatAuditValue(uuid, 'owner_user_id', context({ users }))).toEqual({ text: 'Alice Martin' });
    expect(formatAuditValue(uuid, 'assigned_user_id', context({ users }))).toEqual({ text: 'Alice Martin' });
    expect(formatAuditValue(uuid, 'created_by', context({ users }))).toEqual({ text: 'Alice Martin' });
    expect(formatAuditValue(uuid, 'creator_id', context({ users }))).toEqual({ text: 'Alice Martin' });
    expect(formatAuditValue(uuid, 'reporter_user_id', context({ users }))).toEqual({ text: 'Alice Martin' });
    expect(formatAuditValue(uuid, 'requestor_id', context({ users }))).toEqual({ text: 'Alice Martin' });
  });

  it('falls back to the identifier when a person cannot be read', () => {
    const display = formatAuditValue(otherUuid, 'user_id', context({ users: new Map() }));
    expect(display).toEqual({ text: 'Identifier', title: otherUuid, secondary: true });
  });

  it('keeps a free-text string as it is', () => {
    expect(formatAuditValue('on_premise', 'notes', context()).text).toBe('on_premise');
    expect(formatAuditValue('open', 'name', context()).text).toBe('open');
  });

  it('shows the screen label of a known enumeration, in French', () => {
    const fr = context({ locale: 'fr', t: tFr });
    expect(formatAuditValue('open', 'status', { ...fr, table: 'incidents' }).text).toBe('Ouvert');
    expect(formatAuditValue('production', 'environment', fr).text).toBe('Production');
    expect(formatAuditValue('high', 'criticality', fr).text).toBe('Élevée');
    expect(formatAuditValue('not_a_real_code', 'status', { ...fr, table: 'incidents' }).text).toBe('not_a_real_code');
    expect(formatAuditValue('warehouse', 'environment', fr).text).toBe('warehouse');
  });

  it('uses the incident status list, and the common list everywhere else', () => {
    const fr = context({ locale: 'fr', t: tFr });
    expect(formatAuditValue('closed', 'status', { ...fr, table: 'incidents' }).text).toBe('Clôturé');
    expect(formatAuditValue('resolved', 'status', { ...fr, table: 'incidents' }).text).toBe('Résolu');
    expect(formatAuditValue('closed', 'status', { ...fr, table: 'suppliers' }).text).toBe('Fermé');
    expect(formatAuditValue('enabled', 'status', fr).text).toBe('Activé');
    expect(formatAuditValue('in_progress', 'status', fr).text).toBe('En cours');
    expect(formatAuditValue('active', 'lifecycle', fr).text).toBe('Actif');
    expect(formatAuditValue('retired', 'lifecycle', context()).text).toBe('Retired');
  });

  it('labels hosting, severity and mode from the screen lists', () => {
    expect(formatAuditValue('on_premise', 'hosting_model', context()).text).toBe('On premise');
    expect(formatAuditValue('public_cloud', 'hosting_model', context()).text).toBe('Public cloud');
    expect(formatAuditValue('pre_prod', 'environment', context()).text).toBe('Pre-prod');
    expect(formatAuditValue('business_critical', 'criticality', context()).text).toBe('Business critical');
    expect(formatAuditValue('critical', 'severity', context()).text).toBe('Critical');
    expect(formatAuditValue(['high', 'low'], 'criticality', context()).text).toBe('High, Low');
    expect(formatAuditValue('limited', 'mode', context()).text).toBe('limited');
    expect(formatAuditValue('limited', 'mode', context({ table: 'user_data_access' })).text).toBe('Limited to');
    expect(formatAuditValue('auto', 'mode', context({ table: 'allocation_rules' })).text).toBe('All enabled companies');
    expect(formatAuditValue('manual_company', 'mode', context({ table: 'allocation_rules' })).text).toBe('Selected companies');
    expect(formatAuditValue('custom', 'mode', context({ table: 'allocation_rules' })).text).toBe('custom');
    expect(formatAuditValue('on_premise', 'hosting_model', context({ locale: 'fr', t: tFr })).text).toBe('Sur site');
  });

  it('translates every known budget history enumeration in the four languages', () => {
    for (const language of ['en', 'fr', 'de', 'es']) {
      const langContext = context({
        locale: language,
        t: i18n.getFixedT(language, 'admin') as unknown as Translate,
      });
      for (const item of BUDGET_ENUM_CASES) {
        const expected = valueAt(ADMIN[language].auditLogs.values, item.key);
        expect(typeof expected, `${language} ${item.key}`).toBe('string');
        expect((expected as string).trim().length, `${language} ${item.key}`).toBeGreaterThan(0);
        expect(formatAuditValue(item.code, item.field, langContext).text, `${language} ${item.field}=${item.code}`)
          .toBe(expected);
      }
    }
  });

  it('names an analytics Used for from the screen list, in the four languages', () => {
    for (const language of ['en', 'fr', 'de', 'es']) {
      const langContext = context({
        locale: language,
        t: i18n.getFixedT(language, 'admin') as unknown as Translate,
      });
      expect(formatAuditValue('opex', 'applies_to', langContext).text, language)
        .toBe(valueAt(ADMIN[language].auditLogs.values, 'lineTypeUsage.opex'));
      expect(formatAuditValue('capex', 'applies_to', langContext).text, language)
        .toBe(valueAt(ADMIN[language].auditLogs.values, 'lineTypeUsage.capex'));
    }
  });

  it('names the IT values and the countries as their screens do', () => {
    const fr = (table?: string) => context({ locale: 'fr', t: tFrAll, table });
    expect(formatAuditValue('on_prem', 'provider', fr('assets')).text).toBe('Sur site');
    expect(formatAuditValue('internal', 'data_class', fr('interfaces')).text).toBe('Interne');
    expect(formatAuditValue('supplier', 'interface_type', fr('interfaces')).text).toBe('Fournisseur');
    expect(formatAuditValue('transactional', 'data_category', fr('interfaces')).text).toBe('Transactionnelles');
    expect(formatAuditValue('internal_users', 'source_entity_code', fr('connections')).text).toBe('Utilisateurs internes');
    expect(formatAuditValue('par_dc1', 'destination_entity_code', fr('connections')).text).toBe('par_dc1');
    expect(formatAuditValue('FR', 'country_iso', fr()).text).toBe('France (FR)');
    expect(formatAuditValue('FR', 'country', fr()).text).toBe('France (FR)');
    expect(formatAuditValue('internal', 'data_class', context({ locale: 'en', t: tEnAll, table: 'interfaces' })).text).toBe('Internal');
  });

  it('keeps an account number as stored, without a thousands separator', () => {
    expect(formatAuditValue('1300', 'account_number', context()).text).toBe('1300');
    expect(formatAuditValue(1300, 'consolidation_account_number', context()).text).toBe('1300');
    expect(formatAuditValue(1300, 'amount', context()).text).toBe('1,300');
  });

  it('names an account nature and a cost center kind as their screens do', () => {
    expect(formatAuditValue('opex', 'nature', context({ table: 'accounts' })).text).toBe('OPEX only');
    expect(formatAuditValue('capex', 'nature', context({ table: 'accounts' })).text).toBe('CAPEX only');
    expect(formatAuditValue('opex', 'nature', context({ table: 'spend_items' })).text).toBe('OPEX');
    expect(formatAuditValue('cost_center', 'kind', context({ table: 'cost_centers' })).text).toBe('Cost center');
    expect(formatAuditValue('group', 'kind', context({ table: 'cost_centers' })).text).toBe('Group');
    expect(formatAuditValue('shelf', 'kind', context({ table: 'cost_centers' })).text).toBe('shelf');
  });

  it('names the units an account expects as the budget tab names them', () => {
    expect(formatAuditValue(['people', 'days'], 'expected_units', context({ locale: 'en', t: tEnAll, table: 'accounts' })).text).toBe('people, days');
    expect(formatAuditValue(['pieces'], 'expected_units', context({ locale: 'fr', t: tFrAll, table: 'accounts' })).text).toBe('pièces');
    // Why the assistant's model is incomplete: by code, in the reader's language.
    expect(formatAuditValue(['builtin_not_accepted'], 'provider_validation_codes', context({ locale: 'fr', t: tFr, table: 'ai_settings' })).text)
      .toBe('Le modèle inclus de Kadratis attend la confirmation d\'un administrateur dans Administration > Kad.');
    expect(formatAuditValue(['api_key_required'], 'provider_validation_codes', context({ locale: 'en', t, table: 'ai_settings' })).text)
      .toBe('The model has no API key.');
  });

  it('names the stored English causes of rows written before the codes, in the reader\'s language', () => {
    const tDe = i18n.getFixedT('de', 'admin') as unknown as Translate;
    const stored = (value: string[], locale: 'fr' | 'de', translate: Translate) => formatAuditValue(
      value, 'provider_validation_errors', context({ locale, t: translate, table: 'ai_settings' }),
    ).text;
    const confirmFr = 'Le modèle inclus de Kadratis attend la confirmation d\'un administrateur dans Administration > Kad.';
    expect(stored(['The Kadratis included model needs an administrator\'s confirmation in Administration > Kad.'], 'fr', tFr)).toBe(confirmFr);
    // The sentence named the product and the menu differently before: read with the text of today.
    expect(stored(['The KANAP included model needs an administrator\'s confirmation in Admin > Plaid.'], 'fr', tFr)).toBe(confirmFr);
    expect(stored(['API key is required.'], 'de', tDe)).toBe('Das Modell hat keinen API-Schlüssel.');
    expect(stored(['Built-in AI provider is not configured.'], 'de', tDe)).toBe('Der integrierte KI-Anbieter ist nicht konfiguriert.');
    // A sentence of no known cause stays as stored.
    expect(stored(['The gateway refused the model.'], 'fr', tFr)).toBe('The gateway refused the model.');
    // Rows of today keep their codes.
    expect(formatAuditValue(['api_key_required'], 'provider_validation_codes', context({ locale: 'de', t: tDe, table: 'ai_settings' })).text)
      .toBe('Das Modell hat keinen API-Schlüssel.');
  });

  it('names a project, phase and milestone status, origin, modes and effort type from the portfolio lists', () => {
    const project = (locale: 'en' | 'fr') => ({
      locale,
      t: i18n.getFixedT(locale, ['admin', 'portfolio']) as unknown as Translate,
      table: 'portfolio_projects',
    });
    expect(formatAuditValue('in_testing', 'status', project('en')).text).toBe('In testing');
    expect(formatAuditValue('waiting_list', 'status', project('fr')).text).toBe("Liste d'attente");
    expect(formatAuditValue('in_progress', 'phase_status', project('en')).text).toBe('In progress');
    expect(formatAuditValue('achieved', 'milestone_status', project('fr')).text).toBe('Atteint');
    expect(formatAuditValue('fast_track', 'origin', project('en')).text).toBe('Fast-track');
    expect(formatAuditValue('collaborative', 'scheduling_mode', project('fr')).text).toBe('Ensemble');
    expect(formatAuditValue('independent', 'scheduling_mode', project('en')).text).toBe('Each on their own');
    // The mode's field, as the property panel names it.
    expect(auditFieldLabel('scheduling_mode', project('en').t, 'portfolio_projects')).toBe('Teamwork');
    expect(formatAuditValue('manual', 'it_effort_allocation_mode', project('en')).text).toBe('Manual');
    expect(formatAuditValue('auto', 'business_effort_allocation_mode', project('en')).text).toBe('Automatic');
    expect(formatAuditValue('business', 'category', project('en')).text).toBe('Business');
    // Elsewhere the shared names keep their own lists.
    expect(formatAuditValue('closed', 'status', { locale: 'fr', t: tFrAll, table: 'suppliers' }).text).toBe('Fermé');
    expect(formatAuditValue('business', 'category', { locale: 'en', t: tEnAll, table: 'suppliers' }).text).toBe('business');
  });

  it('names the one default currency of the currency settings, and keeps a former CAPEX entry readable', () => {
    const expected = { en: 'Default currency', fr: 'Devise par défaut', de: 'Standardwährung', es: 'Moneda predeterminada' };
    for (const [locale, label] of Object.entries(expected)) {
      expect(auditFieldLabel('defaultSpendCurrency', i18n.getFixedT(locale, 'admin') as unknown as Translate)).toBe(label);
    }
    expect(auditFieldLabel('defaultCapexCurrency', t)).toBe('Default CAPEX currency');
  });

  it('names a request status from the request list', () => {
    const request = (locale: 'en' | 'fr') => ({
      locale,
      t: i18n.getFixedT(locale, ['admin', 'portfolio']) as unknown as Translate,
      table: 'portfolio_requests',
    });
    expect(formatAuditValue('pending_review', 'status', request('en')).text).toBe('Pending review');
    expect(formatAuditValue('converted', 'status', request('en')).text).toBe('Converted');
  });

  it('leaves an unknown budget enumeration code as stored', () => {
    expect(formatAuditValue('not_a_profile', 'spread_profile_name', context()).text).toBe('not_a_profile');
    expect(formatAuditValue('not_a_method', 'method', context()).text).toBe('not_a_method');
  });

  const costCenterId = '44444444-4444-4444-8444-444444444444';
  const ctxId = '33333333-3333-4333-8333-333333333333';
  const budgetQuery = {
    amountYears: '2025,2026',
    columns: 'budget,forecast,actual',
    ctx: ctxId,
    detail: 'yearly',
    filters: JSON.stringify({
      status: { filterType: 'set', values: ['enabled'] },
      name: { filterType: 'text', type: 'contains', filter: 'Acme' },
    }),
    format: 'xlsx',
    language: 'en',
    q: 'hosting',
    truncated: true,
  };
  const reportQuery = {
    costCenter: costCenterId,
    ctx: ctxId,
    format: 'csv',
    language: 'fr',
    measure: 'amount',
    metric: 'budget',
    runBuild: 'run',
    scope: 'opex',
    top: '10',
    truncated: true,
    tz: 'Europe/Paris',
    year: '2026',
  };

  it('names a budget file export and lists its parameters', () => {
    const exported = context({ table: 'export' });
    expect(formatAuditValue('budget-lines/budget-file', 'resource', exported).text).toBe('Budget file');
    expect(formatAuditValue('xlsx', 'format', exported).text).toBe('Excel (.xlsx)');
    const parameters = formatAuditValue(budgetQuery, 'query', exported);
    expect(parameters.text).toBe([
      'Years: 2025, 2026',
      'Columns: Budget, Forecast, Actuals',
      'Detail: Yearly totals',
      'Status: Enabled',
      'Name: Contains Acme',
      'Format: Excel (.xlsx)',
      'Language: English',
      'Search: hosting',
      'Other parameters: ctx=Identifier, truncated=true',
    ].join('\n'));
    expect(parameters.title).toBe(ctxId);
    expect(parameters.text).not.toContain(ctxId);

    const french = context({ locale: 'fr', t: tFr, table: 'export' });
    expect(formatAuditValue('budget-lines/budget-file', 'resource', french).text).toBe('Fichier budgétaire');
    expect(formatAuditValue(budgetQuery, 'query', french).text).toBe([
      'Années\u00a0: 2025, 2026',
      'Colonnes\u00a0: Budget, Prévision, Réalisé',
      'Détail\u00a0: Totaux annuels',
      'Statut\u00a0: Activé',
      'Nom\u00a0: Contient Acme',
      'Format\u00a0: Excel (.xlsx)',
      'Langue\u00a0: English',
      'Recherche\u00a0: hosting',
      'Autres paramètres\u00a0: ctx=Identifiant, truncated=true',
    ].join('\n'));
  });

  it('says that an exported list was that of one email, without its id', () => {
    const digest = '3f0c9a52-7a1e-4c55-9d0e-0a1b2c3d4e5f';
    const parameters = formatAuditValue({ digest, format: 'csv' }, 'query', context({ table: 'export' }));
    expect(parameters.text).toContain('Announced by one email: Yes');
    expect(`${parameters.text}${parameters.title ?? ''}`).not.toContain(digest);
  });

  it('names a report export and lists its parameters, with an identifier in the title', () => {
    const exported = context({ table: 'export' });
    expect(formatAuditValue('reports/budget/top-lines', 'resource', exported).text).toBe('Top lines report');
    expect(formatAuditValue('csv', 'format', exported).text).toBe('CSV');
    expect(formatAuditValue('zip', 'format', exported).text).toBe('CSV (zipped)');
    const parameters = formatAuditValue(reportQuery, 'query', exported);
    expect(parameters.text).toBe([
      'Cost center: Identifier',
      'Format: CSV',
      'Language: Français',
      'Measure: Amount',
      'Metric: Budget',
      'Run or build: Run',
      'Scope: OPEX',
      'Lines shown: 10',
      'Time zone: Europe/Paris',
      'Year: 2026',
      'Other parameters: ctx=Identifier, truncated=true',
    ].join('\n'));
    expect(parameters.title).toBe(`${costCenterId}\n${ctxId}`);
    expect(parameters.text).not.toContain(costCenterId);
    expect(parameters.text).not.toContain(ctxId);

    const french = context({ locale: 'fr', t: tFr, table: 'export' });
    expect(formatAuditValue('reports/budget/top-lines', 'resource', french).text).toBe('Rapport du top lignes');
    const frenchParameters = formatAuditValue(reportQuery, 'query', french);
    expect(frenchParameters.text).toBe([
      'Centre de coûts\u00a0: Identifiant',
      'Format\u00a0: CSV',
      'Langue\u00a0: Français',
      'Mesure\u00a0: Montant',
      'Métrique\u00a0: Budget',
      'Run ou build\u00a0: Run',
      'Périmètre\u00a0: OPEX',
      'Nombre de lignes affichées\u00a0: 10',
      'Fuseau horaire\u00a0: Europe/Paris',
      'Année\u00a0: 2026',
      'Autres paramètres\u00a0: ctx=Identifiant, truncated=true',
    ].join('\n'));
    expect(frenchParameters.title).toBe(`${costCenterId}\n${ctxId}`);
  });

  it('says a filter\'s numbers and dates as they were sent, and shows as sent any it cannot say without a change', () => {
    const said = (locale: 'en' | 'fr', model: Record<string, unknown>) => formatAuditValue({ filters: JSON.stringify({ name: model }) }, 'query', context({ locale, t: locale === 'fr' ? tFr : t, table: 'export' })).text.replace(/[  ]/g, ' ');
    const number = (type: string, filter: number, filterTo?: number) => ({ filterType: 'number', type, filter, ...(filterTo === undefined ? {} : { filterTo }) });
    const date = (type: string, dateFrom: string) => ({ filterType: 'date', type, dateFrom, dateTo: null });
    // Written by hand, value by value, in two languages.
    const cases: Array<[Record<string, unknown>, string, string]> = [
      [number('equals', 0.5), 'Name: = 0.5', 'Nom : = 0,5'],
      [number('equals', 1234.5), 'Name: = 1,234.5', 'Nom : = 1 234,5'],
      [number('greaterThan', 0.000001), 'Name: > 0.000001', 'Nom : > 0,000001'],
      [number('lessThan', -5), 'Name: < -5', 'Nom : < -5'],
      [number('notEqual', 12.75), 'Name: ≠ 12.75', 'Nom : ≠ 12,75'],
      [number('inRange', 0.25, 1000000), 'Name: 0.25 – 1,000,000', 'Nom : 0,25 – 1 000 000'],
      [date('equals', '2024-02-29 00:00:00'), 'Name: = 29 Feb 24', 'Nom : = 29 févr. 24'],
      [date('greaterThan', '2026-01-31 00:00:00'), 'Name: > 31 Jan 26', 'Nom : > 31 janv. 26'],
      [{ filterType: 'date', type: 'inRange', dateFrom: '2025-12-01 00:00:00', dateTo: '2026-03-01 00:00:00' }, 'Name: 1 Dec 25 – 1 Mar 26', 'Nom : 1er déc. 25 – 1er mars 26'],
    ];
    for (const [model, english, french] of cases) {
      expect(said('en', model), JSON.stringify(model)).toBe(english);
      expect(said('fr', model), JSON.stringify(model)).toBe(french);
    }
    // A number not written in plain decimals, a day the calendar does not have, a time of day: as sent.
    for (const model of [number('equals', 1e-21), number('equals', 1.5e-20), number('equals', 1e21), number('equals', 12345678901234567890), date('equals', '2026-02-30 00:00:00'), date('equals', '2026-13-45 00:00:00'), date('equals', '2026-01-31 10:00:00')]) {
      expect(said('en', model)).toBe(`Name: ${JSON.stringify(model)}`);
      expect(said('fr', model)).toBe(`Nom : ${JSON.stringify(model)}`);
    }
  });

  it('names the records and settings an export\'s parameters hold, as the API named them', () => {
    const [axis, value, team, project, hiddenTeam, company] = ['a1', 'b1', 'c1', 'd1', 'e1', 'f1'].map((tag) => `${tag}${tag}${tag}${tag}-0000-4000-8000-000000000000`);
    const referencedRecords = {
      [axis]: { ref: null, name: 'IT tower' },
      [value]: { ref: null, name: 'Network' },
      [team]: { ref: null, name: 'Infrastructure' },
      [project]: { ref: 'PRJ-3', name: 'Data centre move' },
      [hiddenTeam]: { hidden: true as const, kind: 'team' },
      [company]: { ref: null, name: 'Fromage SA' },
    };
    const read = (query: Record<string, unknown>, given: Partial<AuditValueContext> = {}) =>
      formatAuditValue(query, 'query', context({ table: 'export', referencedRecords, ...given }));
    expect(read({ analytics: `${axis}:${value},${axis}:none`, group: `axis:${axis}` }).text)
      .toBe('Dimension: IT tower: Network, No value\nGroup by: IT tower');
    // Several values of a report's filter, as the export's Parameters sheet writes them: a dimension
    // named once, then its values; each value read as a value alone is.
    const [compute, priority, high, otherCentre] = ['b2', 'a3', 'b3', 'c4'].map((tag) => `${tag}${tag}${tag}${tag}-0000-4000-8000-000000000000`);
    const several = { ...referencedRecords, [compute]: { ref: null, name: 'Compute' }, [priority]: { ref: null, name: 'Priority' }, [high]: { ref: null, name: 'High' }, [otherCentre]: { ref: null, name: 'Lyon' }, [team]: { ref: null, name: 'Paris' } };
    const readSeveral = (query: Record<string, unknown>, locale = 'en') =>
      formatAuditValue(query, 'query', context({ table: 'export', referencedRecords: several, ...(locale === 'fr' ? { locale, t: tFr } : {}) })).text;
    expect(readSeveral({ analytics: `${axis}:${value}` })).toBe('Dimension: IT tower: Network');
    expect(readSeveral({ analytics: `${axis}:${value},${axis}:${compute}` })).toBe('Dimension: IT tower: Network, Compute');
    expect(readSeveral({ analytics: `${axis}:${value},${axis}:${compute}` }, 'fr')).toBe('Dimension : IT tower : Network, Compute');
    expect(readSeveral({ analytics: `${axis}:${value},${priority}:${high},${axis}:${compute}` }))
      .toBe('Dimension: IT tower: Network, Compute; Priority: High');
    expect(readSeveral({ costCenter: team })).toBe('Cost center: Paris');
    expect(readSeveral({ costCenter: `${team},${otherCentre}` })).toBe('Cost center: Paris, Lyon');
    expect(readSeveral({ runBuild: 'run' })).toBe('Run or build: Run');
    expect(readSeveral({ runBuild: 'run,build' })).toBe('Run or build: Run, Build');
    expect(read({ teamIds: `${team},${hiddenTeam}`, projectIds: project, filters: JSON.stringify({ company_id: { filterType: 'set', values: [company] } }) }).text)
      .toBe('Teams: Infrastructure, a team\nProject: PRJ-3 Data centre move\nCompany: Fromage SA');
    const named = read({ companyId: company, teamIds: team });
    expect(named.title).toBeUndefined();
    expect(named.text).not.toContain('Identifier');
    const sentParts = (shown: { parts?: Array<{ text: string; raw?: boolean }> }) => (shown.parts ?? []).filter((part) => part.raw).map((part) => part.text).join('');
    // The grid's "no filter" reads as nothing: an object with no column, a column whose model is null.
    for (const filters of ['{}', {}, { status: null }, '{"status":null,"name":null}']) expect(read({ filters }).text).toBe(read({}).text);
    expect(read({ filters: { status: null, name: { filterType: 'text', type: 'equals', filter: 'abc' } } }).text).toBe('Name: = abc');
    // A parameter "all" narrowed by a filter on the column of the same name says nothing more: only the filter's line.
    const statuses = JSON.stringify({ status: { filterType: 'set', values: ['planned', 'in_progress'] } });
    const projects = (query: Record<string, unknown>) => formatAuditValue(query, 'query', context({ table: 'export', snapshot: { resource: 'portfolio/projects', query } })).text.split('\n');
    expect(projects({ rows: 'list', status: 'all', filters: statuses }).filter((line) => line.startsWith('Status:'))).toEqual(['Status: Planned, In progress']);
    expect(projects({ rows: 'list', status: 'all' })).toContain('Status: All');
    expect(projects({ rows: 'list', status: 'all', filters: '{"status":null}' })).toContain('Status: All');
    expect(projects({ rows: 'list', status: 'active', filters: statuses }).filter((line) => line.startsWith('Status:')).length).toBe(2);
    // A list whose columns are its own: they and their choices read as its screen names them.
    const deadlines = { list: 'deadlines', filters: JSON.stringify({ action_state: { filterType: 'set', values: ['none', 'uncovered'] }, gap: { filterType: 'set', values: ['link_without_version'] } }) };
    const said = formatAuditValue(deadlines, 'query', context({ table: 'export', snapshot: { resource: 'technologies/reports/end-of-support', query: deadlines } })).text;
    expect(said).toContain('Handled by: Nothing planned, Servers not covered');
    expect(said).toContain('Technology link without a version');
    const missing = { list: 'gaps', filters: JSON.stringify({ subject_type: { filterType: 'set', values: ['asset', 'technology'] } }) };
    expect(formatAuditValue(missing, 'query', context({ table: 'export', snapshot: { resource: 'technologies/reports/end-of-support', query: missing } })).text).toContain('Type: Asset, Technology');
    // A column with no name shows its name as sent.
    expect(sentParts(read({ filters: { '': { filterType: 'text', type: 'equals', filter: 'abc' } } }))).toBe('""');
    expect(read({ filters: { '': { filterType: 'text', type: 'equals', filter: 'abc' } } }).text).toBe('"": = abc');
    // A dimension the report groups by is an id: any other text after `axis:` is shown as sent, whole.
    for (const code of ['axis:42', 'axis:zz']) expect(sentParts(read({ group: code })), code).toBe(code);
    expect(sentParts(read({ analytics: `42:${value}` }))).toBe('42:');
    // No export route reads `ids`: a forged one reads under the field's stored label, its ids named.
    expect(read({ ids: `${team},${project}` }).text).toBe('Linked records: Infrastructure, PRJ-3 Data centre move');
    // An id the API did not name stays an identifier, the id in the tooltip.
    expect(read({ unknownParam: axis }, { referencedRecords: {} }).title).toBe(axis);
  });

  it('names the list an import filled, in the reader language', () => {
    expect(formatAuditValue('budget_lines', 'list', context({ table: 'import' })).text).toBe('Budget file');
    expect(formatAuditValue('suppliers', 'list', context({ locale: 'fr', t: tFr, table: 'import' })).text).toBe('Fournisseurs');
    expect(formatAuditValue('not-a-list', 'list', context({ table: 'import' })).text).toBe('not-a-list');
  });

  it('leaves an unknown export resource as stored, and a query on another table as JSON', () => {
    expect(formatAuditValue('not-a-resource', 'resource', context({ table: 'export' })).text).toBe('not-a-resource');
    expect(formatAuditValue('pdf', 'format', context({ table: 'export' })).text).toBe('pdf');
    expect(formatAuditValue({ q: 'enabled', scope: 'unlisted', sort: 'name:ASC' }, 'query', context({ table: 'export' })).text)
      .toBe('Search: enabled\nScope: unlisted\nSort: Name, ascending');
    // The export dialog's buttons and choice of rows, the report's start and end years and dimension, a list's columns.
    // The choice of columns, named as the export dialog names it for that list.
    expect(formatAuditValue({ preset: 'reading' }, 'query', context({ table: 'export', snapshot: { resource: 'applications' } })).text)
      .toBe(`Fields to export: ${enCommon.csv.presets.applications.reading}`);
    expect(formatAuditValue({ preset: 'enrichment' }, 'query', context({ table: 'export', snapshot: { resource: 'portfolio/projects' } })).text)
      .toBe(`Fields to export: ${enCommon.csv.presets.portfolio_projects.enrichment}`);
    expect(formatAuditValue({ scope: 'template', rows: 'list', startYear: '2025', endYear: '2027', fields: 'name,description' }, 'query', context({ table: 'export' })).text)
      .toBe('Scope: Download template\nRows: What the list shows\nStart year: 2025\nEnd year: 2027\nColumns: Name, Description');
    expect(formatAuditValue({ a: 1 }, 'query', context({ table: 'suppliers' })).text).toBe('{"a":1}');
    expect(formatAuditValue('budget-lines/budget-file', 'resource', context({ table: 'suppliers' })).text)
      .toBe('budget-lines/budget-file');
  });
});

describe('audit entry helpers', () => {
  const updateRow = {
    action: 'update',
    table_name: 'tasks',
    record_id: uuid,
    before_json: { id: uuid, tenant_id: otherUuid, status: 'draft', created_at: '2020-01-01', notes: 'same' },
    after_json: { id: uuid, tenant_id: otherUuid, status: 'active', created_at: '2020-01-01', notes: 'same', updated_at: '2020-01-02' },
  };

  it('reads the changed fields of an update, without the technical ids', () => {
    const fields = auditFields(updateRow);
    expect(fields.mode).toBe('change');
    expect(fields.rows.map((row) => row.key)).toEqual(['status']);
    expect(fields.rows[0]).toMatchObject({ before: 'draft', after: 'active' });
  });

  it('drops empty update rows and technical noise keys', () => {
    const fields = auditFields({
      action: 'update',
      before_json: {
        status: null, notes: '', tags: [], name: 'Old', __typename: 'Old',
        search_vector: 'old', content_plain: 'old', content_markdown: 'old',
      },
      after_json: {
        status: '', notes: '   ', tags: null, name: 'New', __typename: 'New',
        search_vector: 'new', content_plain: 'new', content_markdown: 'new',
      },
    });
    expect(fields.rows.map((row) => row.key)).toEqual(['name', 'content_markdown']);
  });

  it('reads one side for a create, keeping created_at there only', () => {
    const fields = auditFields({
      action: 'create',
      before_json: null,
      after_json: { id: uuid, tenant_id: otherUuid, name: 'Acme', created_at: '2020-01-01', updated_at: '2020-01-02' },
    });
    expect(fields.mode).toBe('single');
    expect(fields.rows.map((row) => row.key)).toEqual(['name', 'created_at']);
  });

  it('reads the before side of a delete', () => {
    const fields = auditFields({
      action: 'delete',
      before_json: { id: uuid, name: 'Acme', created_at: '2020-01-01' },
      after_json: null,
    });
    expect(fields.rows.map((row) => row.key)).toEqual(['name']);
  });

  it('reads the metadata of a sign-in or export event', () => {
    const fields = auditFields({
      action: 'export',
      table_name: 'export',
      after_json: { resource: 'users', format: 'csv', created_at: '2020-01-01' },
    });
    expect(fields.mode).toBe('single');
    expect(fields.rows.map((row) => row.key)).toEqual(['resource', 'format']);
  });

  it('keeps the route of an export out of the field list', () => {
    const fields = auditFields({
      action: 'export',
      table_name: 'export',
      after_json: {
        resource: 'budget-lines/budget-file',
        path: '/budget-lines/budget-file/export',
        query: { format: 'xlsx' },
        format: 'xlsx',
        rows: 4,
      },
    });
    expect(fields.rows.map((row) => row.key)).toEqual(['resource', 'query', 'format', 'rows']);
  });

  it('detects a payload that is not an object', () => {
    expect(auditHasNonObjectPayload({ before_json: ['x'], after_json: null })).toBe(true);
    expect(auditHasNonObjectPayload({ before_json: { a: 1 }, after_json: { b: 2 } })).toBe(false);
  });

  it('names the record with its item number when the table has one', () => {
    expect(auditRecordRef({ table_name: 'tasks', record_id: uuid, after_json: { item_number: 4 } })).toBe('T-4');
    expect(auditRecordRef({ table_name: 'portfolio_projects', record_id: uuid, after_json: { item_number: 3 } })).toBe('PRJ-3');
    expect(auditRecordRef({ table_name: 'suppliers', record_id: uuid, after_json: { name: 'Acme' } })).toBeNull();
  });

  it('names an application and an asset by the reference stored on the payload', () => {
    expect(auditRecordRef({ table_name: 'applications', record_id: uuid, after_json: { sequential_id: 'APP-12' } })).toBe('APP-12');
    expect(auditRecordRef({ table_name: 'assets', record_id: uuid, before_json: { asset_reference: 'AST-31' } })).toBe('AST-31');
    expect(auditRecordRef({ table_name: 'locations', record_id: uuid, after_json: { location_reference: 'LOC-4' } })).toBe('LOC-4');
    expect(auditRecordRef({ table_name: 'connections', record_id: uuid, after_json: { connection_reference: 'CONN-2' } })).toBe('CONN-2');
    expect(auditRecordRef({ table_name: 'interfaces', record_id: uuid, after_json: { interface_reference: 'INT-8' } })).toBe('INT-8');
    expect(auditRecordRef({
      table_name: 'applications',
      before_json: { sequential_id: 'APP-1' },
      after_json: { sequential_id: 'APP-12' },
    })).toBe('APP-12');
    expect(auditRecordRef({ table_name: 'applications', record_id: uuid, after_json: { sequential_id: '  ' } })).toBeNull();
    expect(auditRecordRef({ table_name: 'assets', record_id: uuid, after_json: { name: 'db01' } })).toBeNull();
    expect(auditRecordLabel({ table_name: 'applications', record_id: uuid, after_json: { sequential_id: 'APP-12' } }, t))
      .toEqual({ text: 'APP-12' });
    expect(auditRecordLabel({ table_name: 'assets', record_id: uuid, after_json: { asset_reference: 'AST-31' } }, t))
      .toEqual({ text: 'AST-31' });
  });

  it('names the record by its reference, else its name, else not at all', () => {
    expect(auditRecordLabel({ table_name: 'suppliers', record_id: uuid, after_json: { name: 'Acme' } }, t))
      .toEqual({ text: 'Acme' });
    expect(auditRecordLabel({ table_name: 'tasks', record_id: uuid, after_json: { item_number: 4 } }, t))
      .toEqual({ text: 'T-4' });
    expect(auditRecordLabel({ table_name: 'suppliers', record_id: null }, t)).toBeNull();
    // Nothing names it: no header line, never "Identifier"; the id stays in the raw data.
    expect(auditRecordLabel({ table_name: 'suppliers', record_id: uuid, before_json: { status: 'a' }, after_json: { status: 'b' } }, t)).toBeNull();
  });

  it('gives no record line to an entry about the workspace itself, its name changed or not', () => {
    const workspace = { table_name: 'tenants', record_id: uuid };
    expect(auditRecordLabel({ ...workspace, action: 'update', before_json: { name: 'Acme' }, after_json: { name: 'Globex' } }, t)).toBeNull();
    expect(auditRecordLabel({ ...workspace, action: 'update', before_json: { primary_color_light: null }, after_json: { primary_color_light: '#0D47A1' } }, t)).toBeNull();
    expect(auditRecordLabel({ ...workspace, action: 'restored', before_json: { has_logo: true }, after_json: { has_logo: false } }, t)).toBeNull();
  });

  it('takes the reference or the name the API read when the payload has neither', () => {
    const row = { table_name: 'portfolio_requests', record_id: uuid.toUpperCase(), before_json: { status: 'a' }, after_json: { status: 'b' } };
    expect(auditRecordLabel({ ...row, referenced_records: { [uuid]: { ref: 'REQ-3', name: 'New CRM' } } }, t)).toEqual({ text: 'REQ-3 New CRM' });
    expect(auditRecordLabel({ ...row, referenced_records: { [uuid]: { ref: null, name: 'Main site' } } }, t)).toEqual({ text: 'Main site' });
    expect(auditRecordLabel({ ...row, referenced_records: { [uuid]: { deleted: true } } }, t)).toEqual({ text: 'Deleted record' });
  });

  it('names a person, and an integration connection by the system it links to', () => {
    expect(auditRecordLabel({ table_name: 'users', record_id: uuid, after_json: { first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.com' } }, t))
      .toEqual({ text: 'Ada Lovelace' });
    expect(auditRecordLabel({ table_name: 'users', record_id: uuid, after_json: { email: 'ada@example.com' } }, t))
      .toEqual({ text: 'ada@example.com' });
    expect(auditRecordLabel({
      table_name: 'ai_adapter_configs',
      record_id: uuid,
      before_json: { provider_key: 'prtg', request_timeout_seconds: 30 },
      after_json: { provider_key: 'prtg', request_timeout_seconds: 60 },
    }, t)).toEqual({ text: 'PRTG' });
    expect(auditRecordLabel({ table_name: 'ai_adapter_configs', record_id: uuid, after_json: { provider_key: 'netbox' } }, t))
      .toEqual({ text: 'Netbox' });
  });

  it('merges the two payloads for the readable neighbours', () => {
    expect(auditSnapshot({
      before_json: { supplier_name: 'Acme', old: true },
      after_json: { supplier_id: uuid, new: true },
    })).toEqual({ supplier_name: 'Acme', old: true, supplier_id: uuid, new: true });
  });
});

describe('audit field labels', () => {
  const newFields = [
    'severity', 'detected_at', 'started_at', 'resolved_at', 'closed_at', 'confidential',
    'personal_data_affected', 'planned_start', 'planned_end', 'it_lead_id', 'business_lead_id',
    'created_by', 'creator_id', 'reporter_user_id', 'purpose', 'content_markdown', 'is_suite',
    'users_mode', 'users_year', 'users_override', 'external_facing', 'access_methods',
    'etl_enabled', 'classification_justification', 'classification_review',
    'classification_revision',
  ];
  const locales = { en, fr, de, es } as Record<string, any>;

  it('has a product label for the new fields in the four languages', () => {
    for (const [language, admin] of Object.entries(locales)) {
      for (const key of newFields) {
        expect(admin.auditLogs.fields[key], `${language} ${key}`).toBeTruthy();
      }
    }
  });
});

/**
 * Every field key of the audit entries in the sample data (`fromage` tenant, 2026-11-24: the
 * keys of `before_json` and `after_json`), plus the row of a budget line's link entry. Each has a
 * label in the four languages, or is one of the fields the detail hides.
 */
const SAMPLE_AUDIT_FIELD_KEYS = [
  '__csv_managed_purpose', '__csv_managed_risks', '_owners', 'accessMethods', 'access_methods', 'account_id',
  'account_name', 'account_number', 'active', 'active_seats', 'actual_effort_business', 'actual_effort_it',
  'actual_end', 'actual_start', 'added', 'additional_info', 'address1', 'address2', 'adminZones',
  'admin_zone', 'aliases', 'allocation_driver', 'allocation_method', 'allowedCurrencies', 'amount',
  'analytics_category_id', 'analytics_category_name', 'analytics_values', 'angle', 'app_instance_id',
  'applicationCategories', 'application_id', 'applies_to', 'applies_to_leg_id', 'areas_of_expertise',
  'as_of_date', 'asset_id', 'asset_reference', 'assignee_user_id', 'audit_logging', 'authentication',
  'authentication_mode', 'authority_notification_required', 'authority_notified_at', 'auto_renewal',
  'axis_id', 'base_currency', 'base_url', 'baseline_effort_business', 'baseline_effort_it',
  'baseline_end_date', 'baseline_start_date', 'billing_address', 'billing_company_name',
  'billing_customer_info', 'billing_email', 'billing_frequency', 'billing_invoice_info', 'billing_phone',
  'billing_tax_id', 'budget_rev', 'budget_year', 'build_prefixes', 'builtin_provider',
  'businessCriticalityLevels', 'business_effort_allocation_mode', 'business_lead_id', 'business_objects',
  'business_phone', 'business_process_id', 'business_purpose', 'business_rule_text', 'business_sponsor_id',
  'cancel_at', 'canceled_at', 'canceled_at_effective', 'capex_item_id', 'capex_lines', 'catalog_key',
  'catalog_sync', 'categories', 'category', 'category_id', 'chart_of_accounts', 'chat_enabled',
  'chat_model_config_id', 'chat_ready', 'city', 'classification_incomplete', 'classification_justification',
  'classification_review', 'classification_revision', 'closed_at', 'cluster', 'coa_id', 'code',
  'collection_method', 'company_id', 'condition_text', 'confidential', 'connectionTypes', 'connection_id',
  'connection_reference', 'consolidation_account_description', 'consolidation_account_name',
  'consolidation_account_number', 'contact_id', 'contains_pii', 'content_markdown', 'content_plain',
  'contract_id', 'conversation_retention_days', 'converted_date', 'converted_to_project_id',
  'core_transformations_summary', 'cost_center_id', 'country', 'country_iso', 'cpe_products', 'cpe_version',
  'created_at', 'created_by', 'created_by_id', 'created_by_user_id', 'creator_id', 'credential_kind',
  'criteria_values', 'criticality', 'currency', 'current_period_end', 'current_period_start',
  'current_situation', 'current_version_number', 'cve_id', 'cve_names', 'cyberCriticalityLevels',
  'cyber_criticality', 'dataClasses', 'data_category', 'data_class', 'days_by_year', 'days_until_due',
  'defaultCapexCurrency', 'defaultSpendCurrency', 'default_category_id', 'default_company_id',
  'default_payment_method_brand', 'default_payment_method_id', 'default_payment_method_last4',
  'default_source_id', 'default_stream_id', 'deleted_at', 'demo_users_removed', 'department_id',
  'description', 'destinationColumn', 'destinationYear', 'destination_asset_id', 'destination_entity_code',
  'detected_at', 'disabled_at', 'display_order', 'document_id', 'document_type_id', 'domain', 'domains',
  'due_date', 'duplicated_from', 'duration_months', 'editor', 'effective_start', 'email',
  'employment_type_id', 'end_of_life_date', 'end_of_support_date', 'entities', 'env_job_name', 'env_notes',
  'environment', 'environment_scope', 'equipment_asset_id', 'equipment_entity_code', 'erp_supplier_id',
  'error_handling_summary', 'estimated_effort_business', 'estimated_effort_it', 'etl_enabled',
  'example_input', 'example_output', 'execution_progress', 'expected_benefits', 'expires_at',
  'extended_support_end', 'external_auth_provider', 'external_facing', 'external_id', 'external_source',
  'external_subject', 'external_synced_at', 'external_url', 'family', 'feasibility_review', 'first_name',
  'fiscal_year', 'folder_id', 'forced', 'format', 'fqdn', 'from_nature', 'from_reference', 'from_year',
  'frozen_at', 'fte', 'function_code', 'functional_rules', 'fx_rate_set_id', 'glpi_enabled', 'glpi_url',
  'go_live_date', 'group_id', 'has_glpi_app_token', 'has_glpi_user_token', 'has_llm_api_key', 'headcount',
  'hostingTypes', 'hosting_model', 'hosting_type', 'hostname', 'hours', 'id', 'ids', 'impact_of_failure',
  'implementation_status', 'incidentCategories', 'incident_id', 'input_grain', 'integrated_binding',
  'integration_route_type', 'integration_tool_application_id', 'interfaceAuthModes',
  'interfaceDataCategories', 'interfaceFormats', 'interfacePatterns', 'interfaceProtocols',
  'interfaceTriggerTypes', 'interfaceTypes', 'interface_id', 'interface_leg_id', 'interface_reference',
  'interface_type', 'investment_type',
  'ip', 'ipAddressTypes', 'ip_addresses', 'is_approved', 'is_cluster', 'is_consolidation', 'is_default',
  'is_frozen', 'is_global_default', 'is_operating_system', 'is_primary', 'is_suite',
  'it_effort_allocation_mode', 'it_lead_id', 'it_owner_user_id', 'it_sponsor_id', 'it_users', 'item_number',
  'job_title', 'key_prefix', 'kind', 'label', 'labels', 'last_calculation', 'last_dr_test', 'last_login_at',
  'last_name', 'last_payment_error_code', 'last_payment_error_message', 'last_reviewed_at', 'last_synced_at',
  'last_used_at', 'latest_invoice_amount', 'latest_invoice_created', 'latest_invoice_currency',
  'latest_invoice_id', 'latest_invoice_number', 'latest_invoice_pdf', 'latest_invoice_status',
  'latest_invoice_url', 'legacy_number', 'library_id', 'licensing', 'lifecycle', 'lifecycleStates', 'lines',
  'llm_endpoint_url', 'llm_model', 'llm_provider', 'llm_supports_vision', 'locale', 'location_id',
  'location_reference', 'lockedCodes', 'logged_at', 'logged_by_id', 'main_use_cases', 'manager_source',
  'manager_user_id', 'manufacturer', 'mapping_set_id', 'mcp_allowed_capabilities', 'mcp_denied_capabilities',
  'mcp_enabled', 'mcp_key_max_lifetime_days', 'mcp_max_effect', 'mcp_rate_limit_per_minute', 'mcp_scopes',
  'measure', 'members', 'method', 'mfa_enabled', 'mfa_supported', 'middleware_rule_text', 'mime_type',
  'mobile', 'mobile_phone', 'mode', 'model', 'monitoring_url', 'name', 'native_name', 'nature',
  'networkSegments', 'next_payment_at', 'note', 'notes', 'notice_period_months', 'notified_parties', 'oauth',
  'oauth_client_id', 'oauth_client_name', 'oauth_redirect_host', 'observed_at', 'open_values',
  'operatingSystems', 'operating_company_id', 'operating_system', 'operation', 'operation_kind',
  'opex_lines', 'order_index', 'origin', 'origin_task_id', 'original_filename', 'override_justification',
  'override_value', 'overview_notes', 'owner_business_id', 'owner_ids', 'owner_it_id', 'owner_user_id',
  'parent_id', 'path', 'pathHopFunctions', 'paying_company_id', 'payment_mode', 'percentageIncrease',
  'period_end', 'period_start', 'permissions', 'personal_data_affected', 'phase_id', 'phone',
  'pii_description', 'plan_name', 'planned_end', 'planned_start', 'port_override', 'postal_code', 'ppe_type',
  'predecessor_id', 'previous', 'priority', 'priority_level', 'priority_override', 'priority_score',
  'process_type', 'product_name', 'project_availability', 'project_id', 'protectedCodes', 'protocol_codes',
  'provider', 'provider_secret_writable', 'provider_source', 'provider_validation_errors', 'published_at',
  'purchase_date', 'purged_rows', 'purged_tables', 'purpose', 'query', 'rack_location', 'rack_unit', 'rate',
  'reason', 'recoveryWaves', 'recovery_wave', 'reference', 'reg_number', 'region', 'region_code',
  'related_object_id', 'related_object_type', 'relations', 'remarks', 'removed', 'renewal_decision',
  'renewal_resume', 'renewal_stop', 'renewal_task', 'replaced_by_id', 'reporter_user_id',
  'reportingCurrency', 'reporting_currency', 'requestor_id', 'required', 'requirement', 'resolved_at',
  'resource', 'retired_date', 'review_due_at', 'revision', 'revision_number', 'revocation_reason',
  'revoked_at', 'revoked_by_user_id', 'risk_mode', 'risks', 'role', 'role_description', 'role_id',
  'role_name', 'roles', 'row_version', 'rows', 'rpo_minutes', 'rto_minutes', 'rule_key', 'run_build',
  'scheduling_mode', 'scope', 'search_vector', 'seat_limit', 'security_controls_summary', 'sequence',
  'sequential_id', 'serial_number', 'serverKinds', 'serverProviders', 'serverRoles', 'severity',
  'since_date', 'size', 'skills', 'sort_order', 'source', 'sourceColumn', 'sourceYear',
  'source_application_id', 'source_asset_id', 'source_bindings', 'source_endpoint', 'source_entity_code',
  'source_field', 'source_id', 'source_instance_id', 'source_ref', 'source_request_id', 'spend_item_id',
  'spread_profile_name', 'sso_enabled', 'standard_support_end', 'start_date', 'started_at', 'state',
  'state_changed_at', 'state_changed_by', 'status', 'step_key', 'storage_objects', 'storage_path',
  'stored_filename', 'stream_id', 'stripe_customer_id', 'stripe_price_id', 'stripe_product_id',
  'stripe_subscription_id', 'sub_location_id', 'subnets', 'subscription_type', 'summary', 'supplier_id',
  'supplier_role', 'support_contract_id', 'support_expiry', 'support_notes', 'support_tier',
  'target_application_id', 'target_bindings', 'target_date', 'target_delivery_date', 'target_endpoint',
  'target_instance_id', 'task_id', 'task_type_id', 'team_id', 'technologyFamilies', 'technology_id',
  'technology_version_id', 'template_document_id', 'tenant_id', 'terms_acceptance', 'test_status', 'title',
  'to_nature', 'to_reference', 'topology', 'totals', 'trial_end', 'trigger_details', 'turnover',
  'typical_data', 'updated_at', 'updated_by', 'uploaded_at', 'uploaded_by', 'uploaded_by_id', 'url',
  'user_agent', 'user_id', 'users_mode', 'users_override', 'users_year', 'values', 'vat_number', 'vendor_id',
  'version', 'version_id', 'version_name', 'versions_added', 'viewer_ids', 'vulnerability_alerts',
  'vulnerability_alerts_effective', 'web_search_enabled', 'year', 'yearly_amount_at_signature', 'zone',
  'linked_records',
];
const HIDDEN_AUDIT_FIELD_KEYS = new Set(['id', 'tenant_id', 'updated_at', 'search_vector', 'content_plain', 'system_key']);
/**
 * The columns of the portfolio settings lists the audit log records whole: `portfolio_sources`,
 * `portfolio_categories`, `portfolio_streams`, `portfolio_task_types`, `portfolio_teams`,
 * `portfolio_employment_types`, `portfolio_settings` and `portfolio_skills` (their entities).
 */
const PORTFOLIO_SETTINGS_AUDIT_FIELD_KEYS = [
  'id', 'tenant_id', 'name', 'description', 'is_active', 'display_order', 'is_system', 'created_at',
  'updated_at', 'category_id', 'code', 'parent_id', 'mandatory_bypass_enabled', 'category', 'enabled',
];

/** The keys of the Branding page's audit entries on the workspace (`admin-branding.controller.ts`). */
const BRANDING_AUDIT_FIELD_KEYS = [
  'name', 'primary_color_light', 'primary_color_dark', 'use_logo_in_dark', 'has_logo', 'has_dark_logo',
  'logo_replaced', 'dark_logo_replaced', 'use_workspace_name',
];

describe('audit field labels', () => {
  it('labels every field of the sample audit entries, the portfolio settings lists and the branding in the four languages', () => {
    for (const [language, admin] of Object.entries(ADMIN)) {
      const missing = [...SAMPLE_AUDIT_FIELD_KEYS, ...PORTFOLIO_SETTINGS_AUDIT_FIELD_KEYS, ...BRANDING_AUDIT_FIELD_KEYS]
        .filter((key) => !HIDDEN_AUDIT_FIELD_KEYS.has(key) && !key.startsWith('__'))
        .filter((key) => typeof admin.auditLogs.fields[key] !== 'string' || !admin.auditLogs.fields[key].trim());
      expect(missing, language).toEqual([]);
    }
  });

  it('hides the fields that carry nothing for a reader', () => {
    const fields = auditFields({
      action: 'create',
      table_name: 'documents',
      after_json: { id: 'x', tenant_id: 'y', updated_at: '2026-01-01', search_vector: 'v', content_plain: 'c', title: 'T' },
    });
    expect(fields.rows.map((row) => row.key)).toEqual(['title']);
  });

  it('hides the key of a built-in type, which the Built-in field already says', () => {
    for (const table of ['document_types', 'document_folders', 'portfolio_criteria']) {
      const fields = auditFields({
        action: 'update',
        table_name: table,
        before_json: { name: 'Overview', system_key: 'application_overview', is_system: true },
        after_json: { name: 'Summary', system_key: 'application_overview', is_system: true },
      });
      expect(fields.rows.map((row) => row.key), table).not.toContain('system_key');
    }
    const created = auditFields({
      action: 'create',
      table_name: 'document_types',
      after_json: { name: 'Overview', system_key: 'application_overview', is_system: true },
    });
    expect(created.rows.map((row) => row.key)).toEqual(['name', 'is_system']);
  });
});

/** A copy of a payload where every value differs, list elements keeping their key (`code`, `id`, `key`). */
function changedEverywhere(value: unknown, key = ''): unknown {
  if (Array.isArray(value)) return value.map((item) => changedEverywhere(item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([child, item]) => (
      ['code', 'id', 'key'].includes(child) ? [child, item] : [child, changedEverywhere(item, child)]
    )));
  }
  if (typeof value === 'boolean') return !value;
  if (typeof value === 'number') return value + 1;
  return `${String(value ?? '')}${key}-changed`;
}

describe('values the screens write that the detail read raw', () => {
  const rowsOf = (table: string, before: unknown, after: unknown, action = 'update') =>
    auditFields({ action, table_name: table, before_json: before, after_json: after }).rows;
  const read = (table: string, rows: ReturnType<typeof rowsOf>, side: 'before' | 'after' | 'value' = 'after') =>
    rows.map((row) => [auditRowLabel(row, t, undefined, table), formatAuditValue(row[side], row.field ?? row.key, context({ table })).text]);

  it('names a column\'s last calculation in the words of the budget tab', () => {
    const before = { last_calculation: { kind: 'annual', profile: 'flat' } };
    const after = { last_calculation: { kind: 'computed', profile: 'flat', lines: [{ label: 'Licences', fte: '0.67' }] } };
    expect(read('spend_round_inputs', rowsOf('spend_round_inputs', before, after), 'before')).toEqual([
      ['Last calculation › Type', 'Spread'],
      ['Last calculation › Costed lines', '—'],
    ]);
    expect(read('spend_round_inputs', rowsOf('spend_round_inputs', before, after))).toEqual([
      ['Last calculation › Type', 'Costed lines'],
      ['Last calculation › Costed lines', 'Licences'],
    ]);
    expect(formatAuditValue('flat', 'profile', context({ table: 'capex_round_inputs' })).text).toBe('Flat');
    expect(formatAuditValue('quarterly', 'kind', context({ table: 'spend_round_inputs' })).text).toBe('Spread by quarter');
  });

  it('names an AI provider, a connected system and a card by their own names', () => {
    expect(formatAuditValue('openai', 'provider', context({ table: 'ai_model_configs' })).text).toBe('OpenAI');
    expect(formatAuditValue('custom', 'provider', context({ table: 'platform_ai_config' })).text).toBe('Own model');
    expect(formatAuditValue('prtg_api', 'implementation', context({ table: 'ai_adapter_configs' })).text).toBe('PRTG');
    expect(formatAuditValue('netbox', 'provider_key', context({ table: 'ai_adapter_configs' })).text).toBe('Netbox');
    expect(formatAuditValue('visa', 'default_payment_method_brand', context({ table: 'subscriptions' })).text).toBe('Visa');
  });

  it('labels a model\'s fields as the models page does, its timeout in seconds', () => {
    const rows = rowsOf('ai_model_configs', null, {
      endpoint_url: 'https://llm.example', llm_timeout_ms: 90000, supports_vision: true, used_by: { chat: true },
    }, 'create');
    expect(read('ai_model_configs', rows, 'value')).toEqual([
      ['Server address', 'https://llm.example'],
      ['Timeout (seconds)', '90'],
      ['Understands images', 'Yes'],
      [`Used by › ${AGENT_NAME}`, 'Yes'],
    ]);
  });

  it('names a chart\'s scope and the billing codes as their screens do', () => {
    expect(formatAuditValue('COUNTRY', 'scope', context({ table: 'chart_of_accounts' })).text).toBe('Country');
    expect(formatAuditValue('GLOBAL', 'scope', context({ table: 'chart_of_accounts' })).text).toBe('All countries');
    expect(formatAuditValue('send_invoice', 'collection_method', context({ table: 'tenants_plan' })).text).toBe('Bank transfer');
    expect(formatAuditValue('annual', 'subscription_type', context({ table: 'subscriptions' })).text).toBe('Annual');
  });

  it('leaves out the inner key of the included provider', () => {
    const rows = rowsOf('ai_settings', null, { builtin_provider: { key: 'anthropic|api.anthropic.com|Anthropic|US', location: 'US' } }, 'create');
    expect(rows.map((row) => row.key)).not.toContain('builtin_provider.key');
    expect(rows.length).toBeGreaterThan(0);
  });

  const costedLine = (label: string, quantity = '1') => ({
    label, quantity_unit: 'people', quantity, unit_price: '12565', price_basis: 'per_month', frequency: 'per_month', days_per_month: null,
    period_start: '2026-01-01', period_end: '2026-08-31', working_day_profile_id: null, working_day_profile_code: null,
    working_day_profile_name: null, active_months: [1, 2, 3, 4, 5, 6, 7, 8], day_counts: null, total_days: null,
    month_amounts: ['12565.00', '12565.00'], fte_months: ['1', '1'], fte: '0.67', fte_period: '1', total: '100520.00',
  });

  it('reads a costed line in the words of the lines editor, with or without its description', () => {
    const rows = rowsOf('spend_round_inputs', { method: 'manual', last_calculation: null },
      { method: 'computed', last_calculation: { kind: 'computed', total: '100520.00', lines: [costedLine(''), costedLine('Contractor')] } });
    const lines = read('spend_round_inputs', rows).find(([label]) => label === 'Last calculation › Costed lines');
    // The editor's own figures: grouped as the budget tab groups them.
    expect(lines?.[1].replace(/\s/g, ' ')).toBe('1 person × 12,565 per month, Jan to Aug\nContractor: 1 person × 12,565 per month, Jan to Aug'.replace(/\s/g, ' '));
  });

  it('shows a costed line\'s change under the same description', () => {
    const rows = rowsOf('spend_round_inputs',
      { last_calculation: { kind: 'computed', lines: [costedLine('Contractor'), costedLine('Contractor', '2')] } },
      { last_calculation: { kind: 'computed', lines: [costedLine('Contractor'), costedLine('Contractor', '3')] } });
    const [before, after] = [read('spend_round_inputs', rows, 'before')[0][1], read('spend_round_inputs', rows)[0][1]];
    expect(before).not.toBe(after);
    expect(after.replace(/\s/g, ' ')).toContain('Contractor: 3 people × 12,565 per month');
  });

  it('reads a changed costed line without a description as removed and added, its unit, basis and frequency in words', () => {
    const line = (quantity: string, basis = 'per_month') => ({
      id: uuid, sort: 1, label: '', quantity_unit: 'people', quantity, unit_price: '100', price_basis: basis, frequency: 'per_month',
    });
    const rows = rowsOf('spend_round_inputs', { lines: [line('2'), { ...line('1'), id: otherUuid, sort: 2 }] },
      { lines: [line('3', 'per_day'), { ...line('1'), id: otherUuid, sort: 2 }] });
    expect(rows.map((row) => [
      auditRowLabel(row, t, undefined, 'spend_round_inputs'),
      formatAuditValue(row.before, row.field ?? row.key, context({ table: 'spend_round_inputs' })).text,
      formatAuditValue(row.after, row.field ?? row.key, context({ table: 'spend_round_inputs' })).text,
    ])).toEqual([
      ['Costed lines', 'Order: 1 · Unit: people · Quantity: 2 · Unit price: 100 · Price per: per month · How often: per month', '—'],
      ['Costed lines', '—', 'Order: 1 · Unit: people · Quantity: 3 · Unit price: 100 · Price per: per day · How often: per month'],
    ]);
  });

  it('reads an element without a name field by field, by its labels, never its noise, hidden keys or JSON', () => {
    const text = formatAuditValue([{ relation_type: 'contains', related_asset_id: uuid, __secret: 'z', search_text: 'noise', metadata: { notes: 'x' } }],
      'relations', context({ table: 'asset_relations', referencedRecords: { [uuid]: { ref: 'AST-1', name: 'Rack' } } })).text;
    expect(text).toBe('Relation type: Contains · Related asset: AST-1 Rack · Additional data: (Notes: x)');
  });

  it('names a deployment among several of its environment by its application, then its label', () => {
    const deployment = { environment: 'prod', name: 'Europe', companies: [{ id: 'c-1', name: 'Fromage SA' }], shared: false };
    const text = formatAuditValue(uuid, 'app_instance_id', context({
      table: 'app_asset_assignments',
      referencedRecords: { [uuid]: { ref: 'APP-3', name: 'CheeseTrack', deployment } },
    })).text;
    expect(text).toBe('APP-3 CheeseTrack · Prod · Europe · Fromage SA');
  });

  it('keeps internal upstream ids out of the audit field list', () => {
    expect(rowsOf('interface_bindings', {}, { upstream_sources: [{ leg: uuid, binding: uuid }] })).toEqual([]);
    expect(rowsOf('interface_instances', {}, { excluded_leg_ids: [uuid] })).toEqual([]);
    for (const table of ['interface_instances', 'interface_mapping_sets']) {
      expect(rowsOf(table, {}, { message_routes: { ids: [uuid], output_leg_id: uuid } })).toEqual([]);
    }
    expect(rowsOf('interface_mapping_rules', {}, { field_legs: { source: [uuid], target: [uuid], place: uuid } })).toEqual([]);
  });

  it('names the source and target deployments of an interface binding by their label', () => {
    const deployment = { environment: 'prod', name: null, companies: [{ id: 'c-2', name: 'Kaas BV' }], shared: false };
    const named = context({ table: 'interface_bindings', referencedRecords: { [uuid]: { ref: 'APP-11', name: 'Ledger', deployment } } });
    expect(formatAuditValue(uuid, 'source_instance_id', named).text).toBe('APP-11 Ledger · Prod · Kaas BV');
    expect(formatAuditValue(uuid, 'target_instance_id', named).text).toBe('APP-11 Ledger · Prod · Kaas BV');
  });

  it('reads a scoring criterion\'s values as its dialog names them', () => {
    const value = (mandatory: boolean) => ({ name: 'Value', values: [{ id: uuid, label: 'High', position: 0, triggers_mandatory_bypass: mandatory }] });
    const rows = rowsOf('portfolio_criteria', value(false), value(true));
    expect(rows.map((row) => auditRowLabel(row, t, undefined, 'portfolio_criteria'))).toEqual(['Scale values (in order) › High › Mandatory']);
  });

  it('leaves out the inner key of the included provider, stored nested or flat', () => {
    expect(rowsOf('ai_settings', { builtin_provider: 'k1' }, { builtin_provider: 'k2' })).toEqual([]);
  });

  it('reads lines a writer rewrote with new ids by their place: one change, never a removal and an addition', () => {
    const line = (id: string, sort: number, label: string, quantity: string) => ({
      id, sort, label, quantity_unit: 'people', quantity, unit_price: '100', price_basis: 'per_month', frequency: 'per_month',
      days_per_month: null, period_start: '2026-01-01', period_end: '2026-12-31', working_day_profile_id: null,
    });
    const ids = ['31111111-1111-4111-8111-111111111111', '32222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', '34444444-4444-4444-8444-444444444444'];
    const rows = rowsOf('spend_round_inputs', { lines: [line(ids[0], 1, 'Dev', '2'), line(ids[1], 2, 'Ops', '1')] },
      { lines: [line(ids[2], 1, 'Dev', '3'), line(ids[3], 2, 'Ops', '1')] });
    expect(read('spend_round_inputs', rows, 'before').map(([label, before], index) => [label, before, read('spend_round_inputs', rows)[index][1]]))
      .toEqual([['Costed lines › Dev › Quantity', '2', '3']]);
    // Lines whose ids are kept still read by id: an added line is one line.
    const kept = rowsOf('spend_round_inputs', { lines: [line(ids[0], 1, 'Dev', '2')] }, { lines: [line(ids[0], 1, 'Dev', '2'), line(ids[1], 2, 'Ops', '1')] });
    expect(kept.map((row) => auditRowLabel(row, t, undefined, 'spend_round_inputs'))).toEqual(['Costed lines']);
  });

  it('reads a costed line it cannot put in the editor\'s words field by field', () => {
    const text = (over: Record<string, unknown>) => formatAuditValue([{
      label: '', quantity_unit: 'people', quantity: '1', unit_price: '100', price_basis: 'per_month', frequency: 'per_month',
      days_per_month: null, period_start: '2026-01-01', period_end: '2026-08-31', ...over,
    }], 'lines', context({ table: 'spend_round_inputs' })).text;
    expect(text({ period_start: '2026-09-01', period_end: '2026-03-31' })).not.toMatch(/, $/);
    expect(text({ period_start: 'xx', period_end: 'yy' })).toContain('Quantity: 1');
    expect(text({ quantity_unit: 'boxes' })).not.toContain('budgetTab.');
  });

  it('reads the budget operations in the words of the operations screens', () => {
    const lines = (table: string, before: unknown, after: unknown) => {
      const rows = rowsOf(table, before, after);
      return rows.map((row) => [auditRowLabel(row, t, undefined, table), formatAuditValue(row.after, row.field ?? row.key, context({ table, snapshot: after })).text]);
    };
    expect(lines('spend_items', { planned: 100 }, {
      planned: 120, operation: 'budget_column_copy', sourceYear: 2025, sourceColumn: 'planned', destinationYear: 2026,
      destinationColumn: 'expected_landing', percentageIncrease: '20', prorated: true, from_lines: true,
      calendar_issues: [{ line: 'Dev', lineNumber: 1, calendar: 'France', kind: 'fallback', fallback: 'Germany' }],
    })).toEqual([
      ['Budget', '120'],
      ['Operation', 'Copy budget columns'],
      ['Source year', '2025'],
      ['Source column', 'Budget'],
      ['Destination year', '2026'],
      ['Destination column', 'Expected landing'],
      ['Percentage increase', '20'],
      ['Prorated', 'Yes'],
      ['Copied with its costed lines', 'Yes'],
      ['Calendar', 'Dev: France has no working days for 2026, uses Germany instead.'],
    ]);
    expect(lines('spend_items', { planned: 0 }, { planned: 0, operation: 'budget_column_clear', year: 2026, column: 'planned' }))
      .toEqual([['Operation', 'Clear a budget column'], ['Year', '2026'], ['Column', 'Budget']]);
    expect(lines('spend_allocations', { count: 2 }, { count: 3, operation: 'allocation_copy', sourceYear: 2025, destinationYear: 2026, overwrite: true }))
      .toEqual([['Count', '3'], ['Operation', 'Copy budget columns'], ['Source year', '2025'], ['Destination year', '2026'], ['Overwrite existing data', 'Yes']]);
  });

  it('names a subnet\'s network zone by the zones its settings hold', () => {
    const settings = (zone: string) => ({ networkSegments: [{ code: 'lan', label: 'Office network' }], subnets: [{ cidr: '10.0.0.0/24', network_zone: zone }] });
    const entry = { action: 'update', table_name: 'tenants', before_json: settings('dmz'), after_json: settings('lan') };
    const [row] = auditFields(entry).rows;
    const snapshot = { ...settings('dmz'), ...settings('lan') };
    expect(formatAuditValue(row.after, row.field ?? row.key, context({ table: 'tenants', snapshot })).text).toBe('CIDR: 10.0.0.0/24 · Network zone: Office network');
  });

  it('reads the installation\'s e-mail settings in the words of the Email page, its secrets as their presence', () => {
    const entry = (before: unknown, after: unknown, action = 'update') => auditFields({ action, table_name: 'installation_email_settings', before_json: before, after_json: after }).rows;
    const words = (rows: ReturnType<typeof entry>) => rows.map((row) => [
      auditRowLabel(row, t, undefined, 'installation_email_settings'),
      row.flag ? null : formatAuditValue(row.value ?? row.after, row.field ?? row.key, context({ table: 'installation_email_settings' })).text,
    ]);
    expect(words(entry(null, { smtp_host: 'smtp.example.com', smtp_port: 587, smtp_password_set: true, provider: 'smtp' }, 'create'))).toEqual([
      ['SMTP server address', 'smtp.example.com'], ['SMTP port', '587'], ['SMTP password set', 'Yes'], ['Send through', 'SMTP server'],
    ]);
    expect(words(entry({ smtp_password_set: true }, { smtp_password_set: true, smtp_password_replaced: true }))).toEqual([['SMTP password replaced', null]]);
  });

  it('names the installation\'s e-mail provider and its choice as the Email page does', () => {
    const rows = rowsOf('installation_email_settings', { provider: 'smtp' }, { provider: 'resend' });
    expect(read('installation_email_settings', rows)).toEqual([['Send through', 'Resend']]);
  });

  it('names an export\'s sort by its column and direction', () => {
    const query = formatAuditValue({ sort: 'created_at:DESC' }, 'query', context({ table: 'export', resource: 'audit-logs' } as Partial<AuditValueContext>));
    expect(query.text).toMatch(/: .+, descending$/);
    expect(query.text).not.toContain('created_at');
  });

  it('names the sort of an exported list as its column header', () => {
    const sort = (resource: string, field: string, options: { t?: typeof t; locale?: string } = {}) => formatAuditValue(
      { sort: `${field}:ASC` }, 'query', context({ table: 'export', snapshot: { resource, path: `/${resource}/export` }, ...options } as Partial<AuditValueContext>),
    ).text;
    expect(sort('audit-logs', 'table_name')).toBe('Sort: Table, ascending');
    expect(sort('audit-logs', 'created_at')).toBe('Sort: Date, ascending');
    expect(sort('audit-logs', 'user_id')).toBe('Sort: User ID, ascending');
    expect(sort('audit-logs', 'table_name', { t: tFr, locale: 'fr' })).toMatch(/^Tri\s: Table, croissant$/);
    expect(sort('audit-logs', 'action', { t: tFr, locale: 'fr' })).toMatch(/^Tri\s: Action, croissant$/);
    expect(sort('tasks', 'updated_at')).toBe('Sort: Last changed, ascending');
    expect(sort('budget-lines/budget-file', 'cost_center_label')).toBe('Sort: Cost center, ascending');
    expect(sort('companies', 'headcount_year')).toBe('Sort: Headcount, ascending');
    // Every named column has a text: none falls back to its code.
    for (const [resource, columns] of Object.entries(EXPORT_RESOURCE_COLUMN_KEYS)) {
      for (const field of Object.keys(columns)) expect(sort(resource, field), `${resource} ${field}`).not.toMatch(new RegExp(`: ${field},|\\{\\{`));
    }
    expect(sort('audit-logs', 'unheard_of')).toBe('Sort: unheard_of, ascending');
  });

  it('names an amount column of the budget list with the year of the export, and the priority as the lists do', () => {
    const sort = (resource: string, field: string, options: Partial<AuditValueContext> = {}) => formatAuditValue(
      { sort: `${field}:DESC` }, 'query', context({ table: 'export', snapshot: { resource }, ...options }),
    ).text;
    expect(sort('budget-lines/budget-file', 'yBudget', { year: 2027 })).toBe('Sort: Budget Y (2027), descending');
    expect(sort('budget-lines/budget-file', 'yMinus1Landing', { year: 2027 })).toBe('Sort: Expected landing Y-1 (2026), descending');
    expect(sort('budget-lines/budget-file', 'fte_yPlus1Budget', { year: 2027 })).toBe('Sort: Budget FTE (2028), descending');
    expect(sort('budget-lines/budget-file', 'yBudget', { year: 2027, t: tFr, locale: 'fr' })).toMatch(/^Tri\s: Budget A \(2027\), décroissant$/);
    expect(sort('budget-lines/budget-file', 'yBudget')).toBe('Sort: Budget, descending');
    expect(sort('budget-lines/budget-file', `analytics_${uuid}`)).toBe('Sort: Dimension, descending');
    for (const resource of ['portfolio/projects', 'portfolio/requests']) {
      expect(sort(resource, 'priority_score')).toBe('Sort: Priority, descending');
      // The file's own column keeps the name the file gives it.
      expect(formatAuditValue({ fields: 'priority_score' }, 'query', context({ table: 'export', snapshot: { resource } })).text).toMatch(/: Priority score$/);
    }
  });
});

describe('nested values', () => {
  const rowsOf = (before: unknown, after: unknown, action = 'update') => auditFields({ action, table_name: 'tenants', before_json: before, after_json: after }).rows;
  const labelled = (rows: ReturnType<typeof rowsOf>) => rows.map((row) => auditRowLabel(row, t));

  it('reads the budget columns as one line per changed value, its column named', () => {
    const before = SETTINGS_AUDIT_PAYLOADS.budgetColumns;
    const after = { ...before, labels: { ...(before.labels as object), planned: 'Initial budget' }, enabled: { ...(before.enabled as object), forecast: true } };
    const rows = rowsOf(before, after);
    expect(labelled(rows)).toEqual(['Labels › Budget', 'Enabled › Forecast']);
    expect(rows.map((row) => [row.before, row.after])).toEqual([['Budget', 'Initial budget'], [false, true]]);
    expect(formatAuditValue('committed', 'default_column', context()).text).toBe('Revision');
  });

  it('reads an IT list as one line per element, the changed fields of an element under it', () => {
    const before = { applicationCategories: [{ code: 'erp', label: 'ERP', deprecated: false }, { code: 'crm', label: 'CRM' }] };
    const after = { applicationCategories: [{ code: 'erp', label: 'ERP', deprecated: true }, { code: 'bi', label: 'BI' }] };
    const rows = rowsOf(before, after);
    expect(rows.map((row) => [auditRowLabel(row, t), row.before ?? null, row.after ?? null])).toEqual([
      ['Application categories › ERP › Retired', false, true],
      ['Application categories', 'CRM', null],
      ['Application categories', null, 'BI'],
    ]);
    expect(formatAuditValue(rows[1].after, rows[1].field!, context()).text).toBe('—');
  });

  it('names an element by its label or name, else its key', () => {
    const rows = rowsOf({ entities: [{ id: 'x1', name: 'Server', graph_tier: 'top' }, { id: 'x2' }] }, undefined, 'create');
    expect(rows.map((row) => [auditRowLabel(row, t), row.value])).toEqual([['Entities', 'Server'], ['Entities', 'x2']]);
  });

  it('keeps the currencies as they read today: their fields are already lines', () => {
    const before = SETTINGS_AUDIT_PAYLOADS.currencies;
    const rows = rowsOf(before, { ...before, allowedCurrencies: ['EUR', 'USD', 'CHF'] });
    expect(labelled(rows)).toEqual(['Allowed currencies']);
    expect(formatAuditValue(rows[0].after, 'allowedCurrencies', context()).text).toBe('EUR, USD, CHF');
  });

  it('reads the contract settings under their section', () => {
    const rows = rowsOf({ contracts: { decision_window_days: 90 } }, { contracts: { decision_window_days: 60 } });
    expect(rows.map((row) => [auditRowLabel(row, t), row.before, row.after])).toEqual([['Contracts › Decision window (days)', 90, 60]]);
  });

  it('keeps a list without a stable key, one element per line, and what lies beyond three levels, as one value', () => {
    const subnets = [{ cidr: '10.0.0.0/24' }];
    const rows = rowsOf({ subnets, a: { b: { c: { d: 1 } } } }, { subnets: [{ cidr: '10.0.1.0/24' }], a: { b: { c: { d: 2 } } } });
    expect(rows.map((row) => auditRowLabel(row, t))).toEqual(['Subnets', 'a › b › c']);
    expect(formatAuditValue(rows[0].after, rows[0].field ?? rows[0].key, context({ table: 'tenants' })).text).toBe('CIDR: 10.0.1.0/24');
    expect(formatAuditValue(rows[1].after, rows[1].field!, context()).text).toBe('{"d":2}');
  });

  it('never splits an export query or a connection secret', () => {
    const credential = auditFields({
      action: 'update', table_name: 'ai_adapter_configs',
      before_json: { credential: { present: true, shape: 'api_token' } }, after_json: { credential: { present: false, shape: 'none' } },
    });
    expect(credential.rows.map((row) => row.key)).toEqual(['credential']);
  });

  it('labels every line of every settings writer, distinct from its key, in the four languages', () => {
    for (const [writer, payload] of Object.entries(SETTINGS_AUDIT_PAYLOADS)) {
      const rows = [
        ...rowsOf(payload, changedEverywhere(payload)),
        ...rowsOf(undefined, payload, 'create'),
      ];
      expect(rows.length, writer).toBeGreaterThan(0);
      const segments = new Set(rows.flatMap((row) => (row.path
        ? row.path.flatMap((segment) => ('field' in segment ? [segment.field] : []))
        : [row.key])));
      for (const [language, admin] of Object.entries(ADMIN)) {
        const missing = Array.from(segments).filter((key) => {
          const label = admin.auditLogs.fields[key];
          return typeof label !== 'string' || !label.trim() || label === key;
        });
        expect(missing, `${writer} (${language})`).toEqual([]);
      }
    }
  });
});

/**
 * The fields of the integration connection entries (`ai_adapter_configs` for PRTG and Netbox,
 * `ai_settings` for GLPI), as the services write them: each has a label in the four languages.
 */
const CONNECTION_AUDIT_FIELD_KEYS = [
  'provider_key', 'implementation', 'enabled', 'environment', 'base_url', 'server_timezone',
  'request_timeout_seconds', 'credential', 'insecure_tls', 'auto_sync', 'default_environment',
  'secret_replaced', 'glpi_enabled', 'glpi_url', 'has_glpi_user_token', 'has_glpi_app_token',
  'glpi_user_token_replaced', 'glpi_app_token_replaced',
];

describe('integration connection entries', () => {
  it('labels every field in the four languages', () => {
    for (const [language, admin] of Object.entries(ADMIN)) {
      const missing = CONNECTION_AUDIT_FIELD_KEYS
        .filter((key) => typeof admin.auditLogs.fields[key] !== 'string' || !admin.auditLogs.fields[key].trim());
      expect(missing, language).toEqual([]);
    }
  });

  it('says whether a secret is set, never how it is stored', () => {
    const fields = auditFields({
      action: 'update',
      table_name: 'ai_adapter_configs',
      before_json: { base_url: 'https://prtg.example.com', credential: { present: true, shape: 'api_token' } },
      after_json: { base_url: null, credential: { present: false, shape: 'none' } },
    });
    const row = fields.rows.find((entry) => entry.key === 'credential')!;
    expect(formatAuditValue(row.before, 'credential', context()).text).toBe('Yes');
    expect(formatAuditValue(row.after, 'credential', context()).text).toBe('No');
    expect(auditFieldLabel('credential', t)).toBe('Secret set');
    expect(auditFieldLabel('glpi_app_token_replaced', t)).toBe('GLPI application token replaced');
  });
});

describe('sortAuditFields', () => {
  const rows = ['status', 'name', 'description', 'end_date', 'cost_center_id', 'zzz_unknown'].map((key) => ({ key, before: 1, after: 2 }));

  it('orders the rows by their displayed label, in English and in French, accents and case aside', () => {
    const collate = (locale: string) => (a: string, b: string) => new Intl.Collator(locale, { sensitivity: 'base' }).compare(a, b);
    for (const [translate, locale] of [[t, 'en'], [tFr, 'fr']] as const) {
      const labels = sortAuditFields({ mode: 'change', rows }, translate, locale).rows.map((row) => auditFieldLabel(row.key, translate));
      expect(labels).toEqual([...labels].sort(collate(locale)));
      expect(labels).toHaveLength(rows.length);
    }
    const english = sortAuditFields({ mode: 'change', rows }, t, 'en').rows.map((row) => row.key);
    const french = sortAuditFields({ mode: 'change', rows }, tFr, 'fr').rows.map((row) => row.key);
    expect(english).not.toEqual(french);
  });
});

describe('budget line link entries', () => {
  const tech = '33333333-3333-4333-8333-333333333333';
  const entry = { action: 'update', table_name: 'technology_spend_items', before_json: [], after_json: [tech, uuid] };

  it('reads the ids as one row of linked records, never as a raw payload', () => {
    expect(auditHasNonObjectPayload(entry)).toBe(false);
    expect(auditFields(entry)).toEqual({ mode: 'change', rows: [{ key: 'linked_records', before: [], after: [tech, uuid] }] });
    expect(auditHasNonObjectPayload({ ...entry, table_name: 'application_owners' })).toBe(true);
  });

  it('names each record by reference and name, and a record that no longer exists without its id', () => {
    const value = formatAuditValue([tech, uuid], 'linked_records', context({ linkedRecords: { [tech]: { ref: 'TEC-4', name: 'Oracle Database' } } }));
    expect(value.text).toBe('TEC-4 Oracle Database\nDeleted record');
    expect(value.text).not.toContain(uuid);
    expect(formatAuditValue([], 'linked_records', context()).text).toBe('—');
  });

  it('names a record the reader may not read by its kind alone, as the History tab does', () => {
    const value = formatAuditValue([tech, uuid], 'linked_records', context({
      linkedRecords: { [tech]: { hidden: true, kind: 'technology' }, [uuid]: { hidden: true, kind: 'budget_line' } },
    }));
    expect(value.text).toBe('a technology\na budget line');
  });
});

describe('what a dated type change copied to the new line', () => {
  const contact = '44444444-4444-4444-8444-444444444444';
  const app = '55555555-5555-4555-8555-555555555555';
  const app2 = '66666666-6666-4666-8666-666666666666';
  const copied = {
    contacts: { count: 1, items: [{ id: contact, name: 'Con Tact', role: 'commercial' }] },
    applications: { count: 2, items: [{ id: app, name: 'CRM' }, { id: app2, name: 'ERP' }] },
  };
  const read = (table: string, records: AuditValueContext['referencedRecords'], tr: Translate = t) => {
    const rows = auditFields({ action: 'update', table_name: table, before_json: { row_version: 1 }, after_json: { row_version: 2, copied } }).rows
      .filter((row) => row.key.startsWith('copied'));
    return rows.map((row) => `${auditRowLabel(row, tr, records, table)} | ${formatAuditValue(row.after, row.field ?? row.key, context({ table, t: tr, referencedRecords: records })).text}`);
  };

  it('names each family and reads its items as the list itself', () => {
    const named = { [contact]: { ref: null, name: 'Con Tact' }, [app]: { ref: 'APP-1', name: 'CRM' }, [app2]: { deleted: true as const } };
    expect(read('capex_items', named)).toEqual([
      'Copied to the new line › Contacts | Con Tact',
      'Copied to the new line › Applications | CRM\nERP',
    ]);
    expect(read('spend_items', named, tFr)).toEqual([
      'Copié sur la nouvelle ligne › Contacts | Con Tact',
      'Copié sur la nouvelle ligne › Applications | CRM\nERP',
    ]);
  });

  it('counts the records of a family the reader may not read, never names them', () => {
    const hidden = { [contact]: { hidden: true as const, kind: 'contact' }, [app]: { ref: 'APP-1', name: 'CRM' }, [app2]: { hidden: true as const, kind: 'application' } };
    expect(read('capex_items', hidden)).toEqual([
      'Copied to the new line › Contacts | 1 contact',
      'Copied to the new line › Applications | CRM\n1 application',
    ]);
    // Without the API's answer, nothing the entry kept is shown.
    expect(read('capex_items', undefined)).toEqual([
      'Copied to the new line › Contacts | 1 contact',
      'Copied to the new line › Applications | 2 applications',
    ]);
    expect(read('capex_items', undefined, tFr)[1]).toBe('Copié sur la nouvelle ligne › Applications | 2 applications');
  });

  it('words the count in every language', () => {
    for (const locale of [en, fr, de, es]) {
      const counts = (locale.auditLogs.values as Record<string, unknown>).copiedCount as Record<string, string>;
      expect(Object.keys(counts).sort()).toEqual(['application', 'asset', 'contact', 'contract', 'project', 'request', 'technology'].flatMap((kind) => [`${kind}_one`, `${kind}_other`]).sort());
    }
  });
});

describe('lists of ids in the audit detail', () => {
  const ids = ['33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555', '66666666-6666-4666-8666-666666666666'];
  const referencedRecords = {
    [ids[0]]: { ref: 'COMP-1', name: 'Alpha' },
    [ids[1]]: { hidden: true as const, kind: 'company' },
    [ids[2]]: { deleted: true as const },
  };

  it('reads each id of a list as the record the API names, one per line, never the id', () => {
    for (const [translate, locale] of [[t, 'en'], [tFr, 'fr']] as const) {
      const scoped = (key: string) => translate(key);
      const value = formatAuditValue(ids, 'company_ids', context({ t: translate, locale, table: 'allocation_rules', referencedRecords }));
      expect(value.text.split('\n')).toEqual([
        'COMP-1 Alpha', scoped('auditLogs.history.unnamed.company'), scoped('auditLogs.values.deletedRecord'), scoped('auditLogs.values.identifier'),
      ]);
      expect(value.text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    }
    const owners = formatAuditValue(ids.slice(0, 1), 'owner_ids', context({ table: 'spend_tasks', referencedRecords }));
    expect(owners.text).toBe('COMP-1 Alpha');
  });

  it('names the ids a list of objects holds', () => {
    const subnets = [{ location_id: ids[0], cidr: '10.0.0.0/24' }, { location_id: ids[3], cidr: '10.0.1.0/24' }];
    const text = formatAuditValue(subnets, 'subnets', context({ table: 'tenants', referencedRecords })).text;
    expect(text).toContain('COMP-1 Alpha');
    expect(text).toContain(t('auditLogs.values.identifier'));
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
  });

  it('keeps as written a description that reads as an id', () => {
    const subnets = [{ location_id: ids[0], cidr: '10.0.0.0/24', description: ids[1] }];
    const text = formatAuditValue(subnets, 'subnets', context({ table: 'tenants', referencedRecords })).text;
    expect(text).toContain('COMP-1 Alpha');
    expect(text).toBe(`Site: COMP-1 Alpha · CIDR: 10.0.0.0/24 · Description: ${ids[1]}`);
  });
});

describe('installation limits in the audit detail', () => {
  it('labels and scales the limits as the installation screen does', () => {
    const table = 'installation_ai_settings';
    expect(auditFieldLabel('chat_max_tokens', t, table)).toBe(t('aiAdmin.limits.chatMaxTokens', { agent: AGENT_NAME }));
    expect(auditFieldLabel('ticket_max_image_bytes', t, table)).toBe(t('aiAdmin.limits.ticketMaxImageMb'));
    expect(formatAuditValue(10485760, 'ticket_max_image_bytes', context({ table })).text).toBe('10');
    expect(formatAuditValue(1572864, 'ticket_max_image_bytes', context({ t: tFr, locale: 'fr', table })).text).toBe('1,5');
    expect(formatAuditValue(32000, 'chat_max_tokens', context({ table })).text).toBe('32,000');
  });

  it('shows the security durations in the largest whole unit, as the security screen does', () => {
    const table = 'installation_security_settings';
    expect(auditFieldLabel('session_idle_seconds', tFr, table)).toBe('Inactivité avant déconnexion');
    expect(formatAuditValue(7200, 'session_idle_seconds', context({ t: tFr, locale: 'fr', table })).text).toBe('2 heures');
    expect(formatAuditValue(10800, 'session_idle_seconds', context({ t: tFr, locale: 'fr', table })).text).toBe('3 heures');
    expect(formatAuditValue(604800, 'invitation_link_seconds', context({ table })).text).toBe('7 days');
    expect(formatAuditValue(5400, 'password_reset_link_seconds', context({ table })).text).toBe('90 minutes');
    expect(formatAuditValue(7200, 'session_idle_seconds', context({ table: 'other_settings' })).text).toBe('7,200');
  });

  it('titles an IT landscape list as its settings screen does, in every language', () => {
    const titles = { en: 'Cloud providers', fr: 'Fournisseurs cloud', de: 'Cloud-Anbieter', es: 'Proveedores cloud' };
    for (const [lng, title] of Object.entries(titles)) {
      const tLng = i18n.getFixedT(lng, 'admin') as unknown as Translate;
      expect(auditFieldLabel('serverProviders', tLng, 'tenants')).toBe(title);
      expect(i18n.getFixedT(lng, 'it')('pages.settings.lists.serverProviders.title')).toBe(title);
    }
    expect(auditFieldLabel('dataClasses', tFr, 'tenants')).toBe('Confidentialité des données');
  });

  it('names a request in German as the portfolio does', () => {
    expect(i18n.getFixedT('de', 'admin')('auditLogs.fields.request_id')).toBe('Anfrage');
  });
});

describe('Netbox matches in the audit detail', () => {
  const site = '33333333-3333-4333-8333-333333333333';
  const cluster = '44444444-4444-4444-8444-444444444444';
  const entry = {
    action: 'update', table_name: 'ai_adapter_configs',
    before_json: { site_map: {}, cluster_map: {}, cluster_names: {} },
    after_json: { site_map: { 'paris-dc': site }, cluster_map: { 12: cluster }, cluster_names: { 12: 'Prod cluster' } },
  };
  const lines = (referencedRecords: AuditValueContext['referencedRecords'], given: Parameters<typeof auditFields>[0] = entry) => auditFields(given).rows.map((row) => [
    auditRowLabel(row, t, referencedRecords, 'ai_adapter_configs'),
    formatAuditValue(row.after ?? row.before, auditRowField(row), context({ table: 'ai_adapter_configs', referencedRecords })).text,
  ]);

  it('names a site and a cluster by their records, the cluster by its Netbox name', () => {
    expect(lines({ [site]: { ref: 'LOC-1', name: 'Paris DC' }, [cluster]: { ref: 'AST-1', name: 'Server One' } })).toEqual([
      ['Netbox sites › paris-dc', 'LOC-1 Paris DC'],
      ['Clusters › Prod cluster (12)', 'AST-1 Server One'],
    ]);
  });

  it('tells apart two clusters of one name, names a removed one, and keeps a renaming', () => {
    const other = '55555555-5555-4555-8555-555555555555';
    const twins = {
      ...entry,
      before_json: { site_map: {}, cluster_map: { 9: other }, cluster_names: { 9: 'Old cluster', 14: 'Lab' } },
      after_json: { site_map: {}, cluster_map: { 12: cluster, 13: other }, cluster_names: { 12: 'Prod cluster', 13: 'Prod cluster', 14: 'Lab 2' } },
    };
    expect(lines({ [cluster]: { ref: 'AST-1', name: 'Server One' }, [other]: { ref: 'AST-2', name: 'Server Two' } }, twins)).toEqual([
      ['Clusters › Old cluster (9)', 'AST-2 Server Two'],
      ['Clusters › Prod cluster (12)', 'AST-1 Server One'],
      ['Clusters › Prod cluster (13)', 'AST-2 Server Two'],
      ['Netbox cluster › 14', 'Lab 2'],
    ]);
  });

  it('reads a record the reader may not name as its kind, a deleted one as deleted', () => {
    expect(lines({ [site]: { hidden: true, kind: 'location' }, [cluster]: { deleted: true } }).map(([, value]) => value)).toEqual([
      'a location', t('auditLogs.values.deletedRecord'),
    ]);
  });
});

describe('lists of names, flags and objects keyed by ids', () => {
  const roleA = { id: '66666666-6666-4666-8666-666666666666', name: 'RP billing reader' };
  const roleB = { id: '77777777-7777-4777-8777-777777777777', name: 'Budget Reader' };

  it('reads a list of names whole, before and after, a shipped role in the reader language', () => {
    const fields = auditFields({
      action: 'update', table_name: 'user_roles',
      before_json: { roles: [roleA], primary_role: 'RP billing reader' },
      after_json: { roles: [roleA, roleB], primary_role: 'RP billing reader' },
    });
    expect(fields.rows).toEqual([{ key: 'roles', before: ['RP billing reader'], after: ['RP billing reader', 'Budget Reader'] }]);
    const fr = context({ t: tFr, locale: 'fr', table: 'user_roles' });
    expect(formatAuditValue(fields.rows[0].before, 'roles', fr).text).toBe('RP billing reader');
    expect(formatAuditValue(fields.rows[0].after, 'roles', fr).text).toBe('RP billing reader, Lecteur budget');
    expect(formatAuditValue('Budget Reader', 'primary_role', context({ table: 'user_roles' })).text).toBe('Budget Reader');
    // Removing it reads the whole list on both sides too, never an empty "before".
    const removed = auditFields({ action: 'update', table_name: 'user_roles', before_json: { roles: [roleA, roleB] }, after_json: { roles: [roleA] } });
    expect(removed.rows).toEqual([{ key: 'roles', before: ['RP billing reader', 'Budget Reader'], after: ['RP billing reader'] }]);
  });

  it('keeps a list of objects that are more than a name, one line per element', () => {
    const rows = auditFields({
      action: 'update', table_name: 'tenants',
      before_json: { serverRoles: [{ code: 'web', label: 'Web', deprecated: false }] },
      after_json: { serverRoles: [{ code: 'web', label: 'Web', deprecated: false }, { code: 'db', label: 'Database', deprecated: false }] },
    }).rows;
    expect(rows.map((row) => [auditRowLabel(row, t), row.before ?? null, row.after ?? null])).toEqual([['Server roles', null, 'Database']]);
  });

  it('reads a person\'s data access as one value, whatever its nodes', () => {
    const nodes = [{ type: 'cost_center', code: 'FR-600', name: 'Security', access: 'edit' }];
    const fields = auditFields({ action: 'update', table_name: 'user_data_access', before_json: { mode: 'all', nodes: [] }, after_json: { mode: 'limited', nodes } });
    expect(fields.rows.map((row) => row.key)).toEqual(['mode', 'nodes']);
  });

  it('reads a writer\'s flag as a sentence: its label alone, no before and no after', () => {
    const update = auditFields({
      action: 'update', table_name: 'interfaces',
      before_json: { name: 'Orders' }, after_json: { name: 'Orders', protocols_changed: true, middleware_applications_changed: true },
    });
    expect(update.rows).toEqual([
      { key: 'protocols_changed', flag: true },
      { key: 'middleware_applications_changed', flag: true },
    ]);
    const users = auditFields({ action: 'update', table_name: 'users', before_json: { email: 'a@b.c' }, after_json: { email: 'a@b.c', password_changed: true } });
    expect(users.rows).toEqual([{ key: 'password_changed', flag: true }]);
    expect(auditRowLabel(users.rows[0], tFr)).toBe('Mot de passe modifié');
    const created = auditFields({ action: 'create', table_name: 'ai_settings', after_json: { chat_enabled: true, llm_api_key_replaced: true } });
    expect(created.rows).toEqual([{ key: 'chat_enabled', value: true }, { key: 'llm_api_key_replaced', flag: true }]);
  });

  it('never labels a line by an id: dimensions by the name the API gives, criteria as their count', () => {
    const axis = '88888888-8888-4888-8888-888888888888';
    const category = '99999999-9999-4999-8999-999999999999';
    const criterion = '12121212-1212-4121-8121-121212121212';
    const line = auditFields({ action: 'create', table_name: 'spend_items', after_json: { product_name: 'Licences', analytics_values: { [axis]: category } } });
    const dimension = line.rows.find((row) => row.key.startsWith('analytics_values'))!;
    const named = { [axis]: { ref: null, name: 'Purpose' }, [category]: { ref: null, name: 'Run' } };
    expect(auditRowLabel(dimension, t, named)).toBe('Dimensions › Purpose');
    expect(auditRowLabel(dimension, t)).toBe('Dimensions › Identifier');
    expect(formatAuditValue(dimension.value, auditRowField(dimension), context({ referencedRecords: named })).text).toBe('Run');

    const project = auditFields({ action: 'create', table_name: 'portfolio_projects', after_json: { name: 'CRM', criteria_values: { [criterion]: category, [axis]: category } } });
    expect(project.rows).toEqual([
      { key: 'name', value: 'CRM' },
      { key: 'criteria_values', field: 'criteria_values', path: [{ field: 'criteria_values' }], value: 2 },
    ]);
    expect(auditRowLabel(project.rows[1], t)).toBe('Criteria values');
    const changed = auditFields({ action: 'update', table_name: 'portfolio_projects', before_json: { criteria_values: { [criterion]: axis } }, after_json: { criteria_values: { [criterion]: category } } });
    expect(changed.rows).toEqual([{ key: 'criteria_values', field: 'criteria_values', path: [{ field: 'criteria_values' }], flag: true }]);
    const same = auditFields({ action: 'update', table_name: 'portfolio_projects', before_json: { criteria_values: { [criterion]: axis }, name: 'A' }, after_json: { criteria_values: { [criterion]: axis }, name: 'B' } });
    expect(same.rows.map((row) => row.key)).toEqual(['name']);
    for (const row of [...line.rows, ...project.rows, ...changed.rows]) {
      for (const language of [t, tFr]) expect(auditRowLabel(row, language)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    }
  });
});

// A role's rights, as the roles screen and the role's history name them: the right and its level
// in the reader's language, never the stored code.
describe('auditLogValues: the rights of a role', () => {
  const entry = {
    action: 'update',
    table_name: 'roles',
    before_json: { role_name: 'Buyers', role_description: null, permissions: { budget: 'reader', tasks: 'reader' } },
    after_json: { role_name: 'Buyers', role_description: null, permissions: { budget: 'reader', applications: 'member' } },
  };
  const rowOf = (field: string) => auditFields(entry).rows.find((item) => auditRowField(item) === field);

  // As the role's History button: the module alone, the levels of the roles page, "None" for no right.
  it.each(['en', 'fr', 'de', 'es'])('names a right, its level and no right as the roles page in %s', (language) => {
    const tl = i18n.getFixedT(language, 'admin') as unknown as Translate;
    const words = ADMIN[language].roles;
    const value = (input: unknown, field: string) => formatAuditValue(input, field, context({ locale: language, t: tl, table: 'roles' })).text;
    const added = rowOf('applications');
    const removed = rowOf('tasks');
    expect(added && removed, 'the rows of the right added and of the right removed').toBeTruthy();
    expect(auditRowLabel(added!, tl)).toBe(words.resources.applications);
    expect(auditRowLabel(removed!, tl)).toBe(words.resources.tasks);
    expect(value(added!.before, 'applications'), 'no right before').toBe(words.levels.none);
    expect(value(added!.after, 'applications')).toBe(words.levels.member);
    expect(value(removed!.before, 'tasks')).toBe(words.levels.reader);
    expect(value(removed!.after, 'tasks'), 'no right after').toBe(words.levels.none);
    expect(words.levels.none).not.toBe('none');
  });

  it('leaves a field of another table named like a right as it is', () => {
    expect(formatAuditValue('member', 'applications', context({ table: 'portfolio_projects' })).text).toBe('member');
    expect(formatAuditValue(null, 'applications', context({ table: 'portfolio_projects' })).text).toBe('\u2014');
  });
});

describe('portfolio settings values in the audit detail', () => {
  it('names the category of a stream deleted with it from the name the entry kept, never an identifier', () => {
    const row = {
      table_name: 'portfolio_streams',
      action: 'delete',
      before_json: { id: otherUuid, category_id: uuid, name: 'Sales', __category_name: 'Growth' },
      after_json: null,
    };
    const fields = auditFields(row);
    expect(fields.rows.map((entry) => entry.key)).not.toContain('__category_name');
    for (const language of [t, tFr]) {
      const display = formatAuditValue(uuid, 'category_id', context({ t: language, table: 'portfolio_streams', snapshot: auditSnapshot(row) }));
      expect(display.text).toBe('Growth');
    }
  });

  it('shows no Built-in field for the sources, categories, task types and teams, older entries included', () => {
    for (const table of ['portfolio_sources', 'portfolio_categories', 'portfolio_task_types', 'portfolio_teams']) {
      const created = auditFields({ table_name: table, action: 'create', before_json: null, after_json: { name: 'Board', is_system: false } });
      expect(created.rows.map((entry) => entry.key), table).toEqual(['name']);
      const changed = auditFields({ table_name: table, action: 'update', before_json: { name: 'Board', is_system: true }, after_json: { name: 'Board', is_system: false } });
      expect(changed.rows, table).toEqual([]);
    }
    // A contract type keeps it: the built-in ones are still marked.
    const type = auditFields({ table_name: 'portfolio_employment_types', action: 'create', before_json: null, after_json: { name: 'Internal', is_system: true } });
    expect(type.rows.map((entry) => entry.key)).toContain('is_system');
  });
});

describe('what the budget screens and the portfolio write, read in words', () => {
  const read = (row: Record<string, unknown>, language: Translate, locale: string, referencedRecords?: AuditValueContext['referencedRecords']) => {
    const table = String(row.table_name);
    return auditFields(row as any).rows.map((entry) => [
      auditRowLabel(entry, language, referencedRecords, table),
      // The values the row holds: before and after for a change, its one value for a creation.
      ...[entry.before, entry.after, entry.value].filter((value) => value !== undefined)
        .map((value) => formatAuditValue(value, entry.field ?? entry.key, context({ t: language, locale, table, referencedRecords })).text),
    ]);
  };

  it('reads a row of "Copy budget columns" as the copy screen names its run, the years without a separator', () => {
    const row = {
      table_name: 'spend_allocations', action: 'update', before_json: { count: 0 },
      after_json: {
        count: 1, operation: 'allocation_copy', sourceYear: 2026, destinationYear: 2027, overwrite: true,
        budgetCopy: { scope: 'all', nature: 'opex', parts: ['allocations'] },
      },
    };
    const french = read(row, tFr, 'fr');
    const text = JSON.stringify(french);
    expect(text).not.toMatch(/budgetCopy|overwrite|2\s027|2 027|2 027/);
    expect(french).toEqual([
      ['Nombre', '0', '1'],
      ['Opération', 'Copier les colonnes budgétaires'],
      ['Année source', '2026'],
      ['Année de destination', '2027'],
      ['Écraser les données existantes', 'Oui'],
      ['Type de ligne', 'Tout'],
      ['Nature', 'OPEX'],
      ['À copier', 'Ventilations'],
    ]);
  });

  it('reads an amount, a percentage and a quantity stored as decimals as the detail\'s other numbers', () => {
    expect(formatAuditValue('12740.00', 'planned', context({ table: 'spend_amounts' })).text).toBe('12,740');
    expect(formatAuditValue('12740.00', 'planned', context({ t: tFr, locale: 'fr', table: 'spend_amounts' })).text).toBe('12\u202f740');
    expect(formatAuditValue('260000.00', 'yearly_amount_at_signature', context({ table: 'contracts' })).text).toBe('260,000');
    expect(formatAuditValue('10.0', 'allocation_pct', context({ table: 'spend_allocations' })).text).toBe('10');
    expect(formatAuditValue('12.50', 'fte', context({ table: 'spend_round_inputs' })).text).toBe('12.5');
    // A calculation's month amounts, which no column holds: the server declares them decimals.
    expect(formatAuditValue('12740.00', 'month_amounts', context({ table: 'spend_round_inputs' })).text).toBe('12,740');
    // A text that only looks like a number stays as written: the server declares no such decimal.
    expect(formatAuditValue('16.0', 'version', context({ table: 'technology_versions' })).text).toBe('16.0');
    expect(formatAuditValue('4.10', 'source_ref', context({ table: 'assets' })).text).toBe('4.10');
    expect(formatAuditValue('4.10', 'firmware', context({ table: 'asset_hardware_info' })).text).toBe('4.10');
  });

  it('names a converted project, a task type and a line\'s dimension, or says their kind, never "Identifier"', () => {
    const project = '33333333-3333-4333-8333-333333333333';
    const type = '44444444-4444-4444-8444-444444444444';
    const converted = { table_name: 'portfolio_requests', action: 'update', before_json: { converted_to_project_id: null }, after_json: { converted_to_project_id: project } };
    const typed = { table_name: 'tasks', action: 'update', before_json: { task_type_id: null }, after_json: { task_type_id: type } };
    const line = { table_name: 'spend_items', action: 'create', before_json: null, after_json: { analytics_values: { [uuid]: otherUuid } } };
    const named = { [project]: { ref: 'PRJ-7', name: 'Cheese cellar' }, [type]: { ref: null, name: 'Review' }, [uuid]: { ref: null, name: 'Business domain' }, [otherUuid]: { ref: null, name: 'Sales' } };
    const hidden = {
      [project]: { hidden: true as const, kind: 'project' }, [type]: { hidden: true as const, kind: 'task_type' },
      [uuid]: { hidden: true as const, kind: 'analytics_axis' }, [otherUuid]: { hidden: true as const, kind: 'analytics_category' },
    };
    expect(read(converted, tFr, 'fr', named)).toEqual([['Converti en projet', '—', 'PRJ-7 Cheese cellar']]);
    expect(read(converted, tFr, 'fr', hidden)).toEqual([['Converti en projet', '—', 'un projet']]);
    expect(read(typed, tFr, 'fr', named)).toEqual([['Type de tâche', '—', 'Review']]);
    expect(read(typed, tFr, 'fr', hidden)).toEqual([['Type de tâche', '—', 'un type de tâche']]);
    // A shipped type keeps its English name in the workspace: it reads in the reader's language.
    expect(read(typed, tFr, 'fr', { [type]: { ref: null, name: 'Problem', code: 'problem' } })[0][2]).toBe('Problème');
    expect(read(typed, tFr, 'fr', { [type]: { ref: null, name: 'Our problem', code: 'problem' } })[0][2]).toBe('Our problem');
    expect(read(line, tFr, 'fr', named)).toEqual([['Dimensions › Business domain', 'Sales']]);
    expect(read(line, tFr, 'fr', hidden)).toEqual([['Dimensions › une dimension analytique', 'une valeur analytique']]);
    expect(read(line, t, 'en', hidden)).toEqual([['Dimensions › an analytics dimension', 'an analytics value']]);
  });

  it('reads an interface leg\'s codes and a person\'s account type as their screens name them', () => {
    const leg = { table_name: 'interface_legs', action: 'create', before_json: null, after_json: { from_role: 'middleware', to_role: 'target', trigger_type: 'event_based', data_format: 'csv' } };
    const catalogLabel = (list: string, code: string) => (list === 'interfaceFormats' && code === 'csv' ? 'CSV file' : null);
    const rows = auditFields(leg as any).rows.map((entry) => [
      auditRowLabel(entry, t, undefined, 'interface_legs'),
      formatAuditValue(entry.value, entry.field ?? entry.key, context({ table: 'interface_legs', catalogLabel })).text,
    ]);
    expect(Object.fromEntries(rows)).toMatchObject({ 'From role': 'Middleware', 'To role': 'Target', 'Trigger type': 'Event-based', 'Data format': 'CSV file' });
    expect(formatAuditValue('entra', 'external_auth_provider', context({ table: 'users' })).text).toBe('Microsoft Entra');
  });

  it('reads a line moved between OPEX and CAPEX as its dialog names the move', () => {
    const row = {
      table_name: 'capex_items', action: 'update', before_json: { nature: 'opex' },
      after_json: { nature: 'capex', operation: 'change_type', from_nature: 'opex', to_nature: 'capex', from_year: 2026, from_reference: 'OPX-136', to_reference: 'CPX-18' },
    };
    expect(read(row, tFr, 'fr')).toEqual([
      ['Nature', 'OPEX', 'CAPEX'],
      ['Opération', 'Changer le type'],
      ["Nature d'origine", 'OPEX'],
      ['Nature de destination', 'CAPEX'],
      ["Année d'origine", '2026'],
      ["Référence d'origine", 'OPX-136'],
      ['Référence de destination', 'CPX-18'],
    ]);
  });

  it('says the criteria values of a request changed, in a sentence of its own', () => {
    const row = { table_name: 'portfolio_requests', action: 'update', before_json: { criteria_values: { [uuid]: otherUuid } }, after_json: { criteria_values: { [uuid]: uuid } } };
    const rows = auditFields(row).rows;
    expect(rows.map((entry) => auditRowLabel(entry, tFr, undefined, 'portfolio_requests'))).toEqual(['Valeurs des critères modifiées']);
  });
});

describe('lists written again whole', () => {
  const ids = ['a1111111-1111-4111-8111-111111111111', 'b2222222-2222-4222-8222-222222222222', 'c3333333-3333-4333-8333-333333333333', 'd4444444-4444-4444-8444-444444444444'];
  const lines = (table: string, before: unknown, after: unknown) => auditFields({ table_name: table, action: 'update', before_json: before, after_json: after }).rows
    .map((row) => [auditRowLabel(row, t, undefined, table), ...[row.before, row.after].map((value) => (value === undefined ? '(none)'
      : formatAuditValue(value, row.field ?? row.key, context({ table })).text))].join(' | '));
  const line = (overrides: Record<string, unknown>) => ({
    label: '', quantity_unit: 'people', quantity: '1', unit_price: '400', price_basis: 'per_day', frequency: 'per_month', days_per_month: null,
    period_start: '2031-01-01', period_end: '2031-12-31', working_day_profile_id: null, ...overrides,
  });

  const value = (id: string, label: string, position: number) => ({ id, label, position, triggers_mandatory_bypass: false });
  const phase = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, sequence: 1, has_milestone: false, milestone_name: null, ...extra });
  const costed = (id: string, sort: number, overrides: Record<string, unknown>) => ({ id, sort, ...line(overrides) });

  it('reads a list whose writer keeps its ids by its ids: an element whose id changed was removed and added', () => {
    expect(lines('portfolio_criteria', { values: [value(ids[0], 'High', 0), value(ids[1], 'Low', 1)] }, { values: [value(ids[2], 'Strong', 0), value(ids[3], 'Weak', 1)] }))
      .toEqual([
        'Scale values (in order) | High | (none)', 'Scale values (in order) | Low | (none)',
        'Scale values (in order) | (none) | Strong', 'Scale values (in order) | (none) | Weak',
      ]);
    expect(lines('portfolio_phase_templates', { items: [phase(ids[0], 'Build')] }, { items: [phase(ids[2], 'Run', { has_milestone: true, milestone_name: 'Go live' })] }))
      .toEqual(['Phases | Build | (none)', 'Phases | (none) | Run']);
    expect(lines('portfolio_criteria', { values: [value(ids[0], 'High', 0), value(ids[1], 'Low', 1)] }, { values: [value(ids[0], 'High', 0), value(ids[3], 'Weak', 1)] }))
      .toEqual(['Scale values (in order) | Low | (none)', 'Scale values (in order) | (none) | Weak']);
  });

  it('pairs the costed lines the server declares rewritten by content, then by a name unique on each side', () => {
    expect(AUDIT_REWRITTEN_LISTS).toEqual(['capex_round_inputs.lines', 'spend_round_inputs.lines']);
    const dev2 = costed(ids[0], 1, { label: 'Dev', quantity: '2' });
    expect(lines('spend_round_inputs', { lines: [dev2, costed(ids[1], 2, { label: 'Ops' })] }, { lines: [costed(ids[2], 1, { label: 'Dev', quantity: '3' }), costed(ids[3], 2, { label: 'Ops' })] }))
      .toEqual(['Costed lines › Dev › Quantity | 2 | 3']);
    expect(lines('capex_round_inputs', { lines: [dev2] }, { lines: [costed(ids[2], 1, { label: 'Dev', quantity: '3' })] }))
      .toEqual(['Costed lines › Dev › Quantity | 2 | 3']);
    // The first line removed: the other one, now first, is unchanged.
    expect(lines('spend_round_inputs', { lines: [costed(ids[0], 1, { label: 'Dev' }), costed(ids[1], 2, { label: 'Ops' })] }, { lines: [costed(ids[2], 1, { label: 'Ops' })] }))
      .toEqual(['Costed lines | Dev | (none)']);
    // A line added first: the former one, now second, is unchanged.
    expect(lines('spend_round_inputs', { lines: [costed(ids[0], 1, { label: 'Dev' })] }, { lines: [costed(ids[2], 1, { label: 'New' }), costed(ids[3], 2, { label: 'Dev' })] }))
      .toEqual(['Costed lines | (none) | New']);
    // Two lines without a description, one changed: the unchanged one pairs, the other was removed and added.
    expect(lines('spend_round_inputs', { lines: [costed(ids[0], 1, { quantity: '2' }), costed(ids[1], 2, {})] }, { lines: [costed(ids[2], 1, { quantity: '3' }), costed(ids[3], 2, {})] }))
      .toEqual([
        'Costed lines | 2 people × 400 per day, full time, Jan to Dec | (none)',
        'Costed lines | (none) | 3 people × 400 per day, full time, Jan to Dec',
      ]);
    // Two lines of one description, one of them changed: its unchanged twin pairs first, then the
    // description is unique among the lines left, and the change reads field by field.
    expect(lines('spend_round_inputs',
      { lines: [costed(ids[0], 1, { label: 'Dev', quantity: '2' }), costed(ids[1], 2, { label: 'Dev', quantity: '5' })] },
      { lines: [costed(ids[2], 1, { label: 'Dev', quantity: '3' }), costed(ids[3], 2, { label: 'Dev', quantity: '5' })] }))
      .toEqual(['Costed lines › Dev › Quantity | 2 | 3']);
  });
});

describe('the Microsoft connection in the history of the Authentication page', () => {
  it('shows the directory id as the value Microsoft gives, not as a record of ours', () => {
    expect(formatAuditValue(otherUuid, 'entra_tenant_id', context({ table: 'tenants' })).text).toBe(otherUuid);
    expect(formatAuditValue(otherUuid, 'consented_directory', context({ table: 'tenants' })).text).toBe(otherUuid);
    expect(formatAuditValue(otherUuid, 'entra_tenant_id', context({ table: 'users' })).text).toBe('Identifier');
  });

  it('names the password the administrator set at the disconnect and the daily sync choice, in every language', () => {
    for (const field of ['own_password_set', 'directory_sync_enabled']) {
      for (const locale of ['en', 'fr', 'de', 'es']) {
        const label = auditFieldLabel(field, i18n.getFixedT(locale, 'admin') as unknown as Translate, 'tenants');
        expect(label, `${field} ${locale}`).toBe(valueAt(ADMIN[locale], `auditLogs.fields.${field}`));
        expect(label, `${field} ${locale}`).not.toBe(field);
      }
    }
  });
});
