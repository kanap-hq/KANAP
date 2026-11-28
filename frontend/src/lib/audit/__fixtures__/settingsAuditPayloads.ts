/**
 * The payloads the settings writers of the API put in an audit entry of `tenants`, written from
 * the server code: every key a payload may hold, at every depth the detail reads as lines.
 * - budget columns: `BudgetColumnsSettings` (backend/src/budget-columns/budget-columns.util.ts);
 * - currencies: `CurrencySettings`, the result of `getSettings` (backend/src/currency/currency-settings.service.ts);
 * - contracts: `{ contracts: ContractSettings }` (backend/src/contracts/contract-settings.service.ts);
 * - IT settings lists: `ItOpsSettings` with each option type (backend/src/it-ops-settings/it-ops-settings.service.ts,
 *   classification-catalog.ts, catalog-codes.ts).
 * A new key in one of these writers belongs here, with its label in `auditLogs.fields`.
 */

const translations = { fr: { label: 'Libellé', description: 'Description' } };

const option = (code: string) => ({ code, label: `Label ${code}`, deprecated: false, category: 'other', translations });

const level = (code: string) => ({ code, label: `Level ${code}`, description: 'What it means', rank: 1, deprecated: false, translations });

export const SETTINGS_AUDIT_PAYLOADS: Record<string, Record<string, unknown>> = {
  budgetColumns: {
    labels: { planned: 'Budget', committed: null, forecast: null, actual: null, expected_landing: null },
    enabled: { planned: true, committed: true, forecast: false, actual: true, expected_landing: true },
    group_spread: { planned: true, committed: true, forecast: true, actual: true, expected_landing: true },
    default_column: 'planned',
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
};
