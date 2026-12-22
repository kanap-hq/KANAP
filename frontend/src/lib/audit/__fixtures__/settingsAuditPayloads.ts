/**
 * The payloads the settings writers of the API put in an audit entry of `tenants`, written from
 * the server code: every key a payload may hold, at every depth the detail reads as lines.
 * - budget columns: `BudgetColumnsSettings` (backend/src/budget-columns/budget-columns.util.ts);
 * - currencies: `CurrencySettings`, the result of `getSettings` (backend/src/currency/currency-settings.service.ts);
 * - contracts: `{ contracts: ContractSettings }` (backend/src/contracts/contract-settings.service.ts);
 * - IT settings lists: `ItOpsSettings` with each option type (backend/src/it-ops-settings/it-ops-settings.service.ts,
 *   classification-catalog.ts, catalog-codes.ts).
 * - a contract's renewal task: `{ renewal_task }` (backend/src/contracts/contract-renewal.service.ts);
 * - the AI settings: `AiSettingsView` without its last test, and the replaced secrets (backend/src/ai/ai-settings.service.ts);
 * - a budget column's round input: the stored record, its lines and each kind of `LastCalculation`
 *   (backend/src/spend/round-inputs.util.ts), for `spend_round_inputs` and `capex_round_inputs`;
 * - an application's classification review (backend/src/applications/services/application-classification.ts);
 * - the notification preferences: `WorkspaceSettings` (backend/src/notifications/notifications.constants.ts);
 * - the billing details and the acceptance of the terms of a workspace (backend/src/billing/billing.service.ts).
 * A new key in one of these writers belongs here, with its label in `auditLogs.fields`.
 */

const translations = { fr: { label: 'Libellé', description: 'Description' } };

const option = (code: string) => ({ code, label: `Label ${code}`, deprecated: false, category: 'other', translations });

const uuid = '11111111-1111-4111-8111-111111111111';

/** What a computed column's lines gave (`LinesCalculation` without its kind). */
const linesResult = {
  total: '1200', fte: '0.5', fte_period: '1', month_amounts: ['100'], fte_months: ['0.5'], active_months: [1, 2],
  lines: [{
    label: 'Consultant', quantity_unit: 'people', quantity: '1', unit_price: '500', price_basis: 'per_day', frequency: 'monthly',
    days_per_month: null, period_start: '2026-01-01', period_end: '2026-12-31', working_day_profile_id: uuid,
    working_day_profile_code: 'FR', working_day_profile_name: 'France', active_months: [1], day_counts: ['20'], total_days: '20',
    month_amounts: ['100'], fte_months: ['0.5'], fte: '0.5', fte_period: '1', total: '1200',
  }],
};

/** A stored round input, as its writer audits it (the stored row, its lines when they change). */
const roundInput = (lastCalculation: Record<string, unknown>) => ({
  id: uuid, tenant_id: uuid, version_id: uuid, measure: 'planned', period_start: '2026-01-01', period_end: '2026-12-31',
  method: 'computed', spread_profile_name: 'flat', last_calculation: lastCalculation, fte: '0.5',
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', updated_by: uuid,
  lines: [{
    id: uuid, sort: 0, label: 'Consultant', quantity_unit: 'people', quantity: '1', unit_price: '500', price_basis: 'per_day',
    frequency: 'monthly', days_per_month: null, period_start: '2026-01-01', period_end: '2026-12-31',
    working_day_profile_id: uuid, working_day_profile_code: 'FR', working_day_profile_name: 'France',
  }],
});

const contact = {
  name: 'Ada Lovelace', company: 'Acme', email: 'ada@example.com', phone: '+33 1 00 00 00 00', vat_number: 'FR00',
  address: { line1: '1 rue', line2: null, city: 'Paris', state: null, postal_code: '75001', country: 'FR' },
};

const level = (code: string) => ({ code, label: `Level ${code}`, description: 'What it means', rank: 1, deprecated: false, translations });

export const SETTINGS_AUDIT_PAYLOADS: Record<string, Record<string, unknown>> = {
  budgetColumns: {
    labels: { planned: 'Budget', committed: null, forecast: null, actual: null, expected_landing: null },
    enabled: { planned: true, committed: true, forecast: false, actual: true, expected_landing: true },
    group_spread: { planned: true, committed: true, forecast: true, actual: true, expected_landing: true },
    default_column: 'planned',
    project_column: 'actual',
  },
  currencies: {
    reportingCurrency: 'EUR',
    defaultSpendCurrency: 'EUR',
    defaultCapexCurrency: 'EUR',
    allowedCurrencies: ['EUR', 'USD'],
  },
  contracts: {
    contracts: { decision_window_days: 90 },
  },
  itLists: {
    applicationCategories: [option('erp')],
    networkSegments: [option('lan')],
    entities: [{ ...option('server'), graph_tier: 'center' }],
    serverKinds: [{ ...option('vm'), is_physical: false }],
    serverProviders: [option('vmware')],
    serverRoles: [{ ...option('web'), graph_tier: 'upper' }],
    hostingTypes: [option('on_premise')],
    lifecycleStates: [option('active')],
    interfaceProtocols: [option('https')],
    interfaceTypes: [option('partner')],
    interfaceDataCategories: [option('master_data')],
    interfaceTriggerTypes: [option('event')],
    interfacePatterns: [option('rest')],
    interfaceFormats: [option('json')],
    interfaceAuthModes: [option('oauth2')],
    connectionTypes: [{ ...option('https'), typicalPorts: '443' }],
    // A subnet has no stable key: the list reads as one value.
    subnets: [{ location_id: '11111111-1111-4111-8111-111111111111', cidr: '10.0.0.0/24', vlan_number: 10, network_zone: 'lan', description: 'Office', deprecated: false }],
    domains: [{
      code: 'corp', label: 'Corp', dns_suffix: 'corp.example.com', deprecated: false, system: false, translations,
      forest: 'corp.example.com', trusts: [{ domain: 'partner', direction: 'two_way' }], account_count: 120, machine_count: 300,
    }],
    ipAddressTypes: [option('static')],
    accessMethods: [option('web')],
    pathHopFunctions: [option('firewall')],
    incidentCategories: [option('security')],
    technologyFamilies: [option('database')],
    adminZones: [{ ...option('tier_0'), admin_group: 'Domain Admins', description: 'Core of trust' }],
    businessCriticalityLevels: [{ ...level('business_critical'), maxMtdMinutes: 240 }],
    cyberCriticalityLevels: [level('high')],
    dataClasses: [level('confidential')],
    recoveryWaves: [{ code: 'wave_1', label: 'Wave 1', description: 'First', order: 1, deprecated: false, translations }],
    lockedCodes: { lifecycleStates: ['active'], domains: ['corp'] },
    protectedCodes: { adminZones: ['tier_0'] },
  },
  contractRenewal: {
    renewal_task: { task_id: uuid, item_number: 12, term_end: '2027-01-31', deadline: '2026-11-02' },
  },
  aiSettings: {
    id: uuid, tenant_id: uuid, chat_enabled: true, mcp_enabled: false, provider_source: 'builtin', chat_model_config_id: null,
    llm_provider: null, llm_endpoint_url: null, llm_model: null, mcp_key_max_lifetime_days: 90, conversation_retention_days: 30,
    web_search_enabled: false, llm_supports_vision: false, glpi_enabled: false, glpi_url: null, has_glpi_user_token: false,
    has_glpi_app_token: false, has_llm_api_key: false, provider_secret_writable: true, provider_validation_errors: ['Missing key'],
    chat_ready: true,
    builtin_provider: {
      in_use: true, used_by_assistant: true, name: 'Included model', location: 'EU', key: 'included-1', accepted: true,
      accepted_at: '2026-01-01T00:00:00Z', accepted_by_name: 'Ada Lovelace',
    },
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    llm_api_key_replaced: true, glpi_user_token_replaced: true, glpi_app_token_replaced: true,
  },
  roundInputAnnual: roundInput({ kind: 'annual', total: '1200', profile: 'flat', active_months: [1, 2], weights: ['1', '1'], source: 'item_csv', lines_result: linesResult }),
  roundInputQuarterly: roundInput({ kind: 'quarterly', quarters: { Q1: '1', Q2: '2', Q3: '3', Q4: '4' }, distribution: '445', active_months: [1], lines_result: linesResult }),
  roundInputCopy: roundInput({
    kind: 'copy', source_year: 2025, source_measure: 'actual', uplift_pct: '2', source_total: '1000', total: '1020', source_method: 'manual',
    lines_result: linesResult,
  }),
  roundInputComputed: roundInput({ kind: 'computed', ...linesResult }),
  classificationReview: {
    classification_review: { user_id: uuid, reviewed_at: '2026-01-01T00:00:00Z', revision: 3 },
  },
  notificationPreferences: {
    workspace_settings: {
      portfolio: { enabled: true, status_changes: true, team_additions: true, team_changes_as_lead: true, comments: true },
      tasks: { enabled: true, as_assignee: true, as_requestor: true, as_viewer: true, status_changes: true, comments: true },
      budget: { enabled: true, expiration_warnings: true, status_changes: true, comments: true },
      technologies: { enabled: true, vulnerabilities: true },
    },
    emails_enabled: true,
    weekly_review_enabled: true,
  },
  billing: {
    billing_customer_info: contact,
    billing_invoice_info: contact,
    billing_email: 'billing@example.com',
    billing_company_name: 'Acme',
    billing_phone: '+33 1 00 00 00 00',
    billing_tax_id: 'FR00',
    billing_address: { line1: '1 rue', line2: '2e étage', city: 'Paris', state: 'IDF', postal_code: '75001', country: 'FR' },
    stripe_customer_id: 'cus_1',
  },
  termsAcceptance: {
    terms_acceptance: { terms_version: '2026-01', payment_path: 'card', plan_key: 'standard', interval: 'month' },
  },
};
