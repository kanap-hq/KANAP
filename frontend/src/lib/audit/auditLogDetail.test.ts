import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import type { Translate } from './auditLogLabels';
import { auditFieldLabel, auditFields, auditRowLabel, formatAuditValue, sortAuditFields, type AuditValueContext } from './auditLogValues';

const tEn = i18n.getFixedT('en', 'admin') as unknown as Translate;
const tFr = i18n.getFixedT('fr', 'admin') as unknown as Translate;

describe('audit log detail: a field label follows its table', () => {
  it('names a person\'s job title as the user form does, a contact\'s as the contact form does', () => {
    expect(auditFieldLabel('job_title', tFr, 'users')).toBe('Poste');
    expect(auditFieldLabel('job_title', tEn, 'users')).toBe('Job title');
    expect(auditFieldLabel('job_title', tFr, 'contacts')).toBe('Fonction');
    expect(auditFieldLabel('job_title', tFr)).toBe('Fonction');
  });

  it('reads the six other table rules of the history', () => {
    expect(auditFieldLabel('nature', tEn, 'accounts')).toBe('Used for');
    expect(auditFieldLabel('owner_user_id', tEn, 'cost_centers')).toBe('Budget holder');
    expect(auditFieldLabel('parent_id', tEn, 'business_processes')).toBe('Parent process');
    expect(auditFieldLabel('creator_id', tEn, 'tasks')).toBe('Requestor');
    expect(auditFieldLabel('data_class', tEn, 'interfaces')).toBe('Data class');
    expect(auditFieldLabel('data_category', tEn, 'interfaces')).toBe('Data category');
  });

  it('names an asset\'s fields as the asset page does, and leaves the same field of other tables alone', () => {
    expect(auditFieldLabel('provider', tFr, 'assets')).toBe("Type d'hébergement");
    expect(auditFieldLabel('provider', tEn, 'assets')).toBe('Hosting type');
    expect(auditFieldLabel('provider', tFr, 'locations')).toBe('Fournisseur');
    expect(auditFieldLabel('provider', tEn, 'locations')).toBe('Provider');
    expect(auditFieldLabel('provider', tFr, 'ai_model_configs')).toBe('Fournisseur');
    expect(auditFieldLabel('provider', tEn, 'platform_ai_config')).toBe('Provider');
    expect(auditFieldLabel('is_cluster', tFr, 'assets')).toBe('Cluster');
    expect(auditFieldLabel('cluster', tFr, 'assets')).toBe('Cluster (texte historique)');
  });

  it('reads every other field of an asset by the key its page shows, in the four languages', () => {
    // Field, audited table, key of the asset page's label.
    const fields: ReadonlyArray<readonly [string, string, string]> = [
      ['kind', 'assets', 'workspace.asset.overview.assetType'],
      ['is_cluster', 'assets', 'workspace.asset.meta.cluster'],
      ['status', 'assets', 'workspace.asset.overview.lifecycle'],
      ['notes', 'assets', 'workspace.asset.overview.description'],
      ['location_id', 'assets', 'workspace.asset.overview.location'],
      ['sub_location_id', 'assets', 'workspace.asset.overview.subLocation'],
      ['hostname', 'assets', 'workspace.asset.technical.hostname'],
      ['go_live_date', 'assets', 'workspace.asset.overview.goLiveDate'],
      ['end_of_life_date', 'assets', 'workspace.asset.overview.endOfLifeDate'],
      ['rack_location', 'asset_hardware_info', 'workspace.asset.hardware.rackLocation'],
      ['rack_unit', 'asset_hardware_info', 'workspace.asset.hardware.rackUnit'],
      ['vendor_id', 'asset_support_info', 'workspace.asset.support.vendor'],
      ['support_contract_id', 'asset_support_info', 'workspace.asset.support.supportContract'],
      ['support_tier', 'asset_support_info', 'workspace.asset.support.supportTier'],
      ['support_expiry', 'asset_support_info', 'workspace.asset.support.supportExpiry'],
    ];
    for (const locale of ['en', 'fr', 'de', 'es']) {
      const tAdmin = i18n.getFixedT(locale, 'admin') as unknown as Translate;
      const tIt = i18n.getFixedT(locale, 'it');
      for (const [field, table, key] of fields) {
        expect(i18n.exists(key, { lng: locale, ns: 'it', fallbackLng: false }), `${locale} it:${key}`).toBe(true);
        expect(auditFieldLabel(field, tAdmin, table), `${locale} ${table}.${field}`).toBe(tIt(key));
      }
    }
  });

  it('keeps the label of the same column on other tables', () => {
    expect(auditFieldLabel('status', tFr, 'applications')).toBe(auditFieldLabel('status', tFr));
    expect(auditFieldLabel('status', tEn, 'applications')).toBe('Status');
    expect(auditFieldLabel('notes', tEn, 'contracts')).toBe('Notes');
    expect(auditFieldLabel('notes', tFr, 'locations')).toBe('Notes');
    expect(auditFieldLabel('vendor_id', tEn, 'applications')).toBe('Vendor');
    expect(auditFieldLabel('notes', tEn, 'asset_hardware_info')).toBe('Notes');
  });

  it('labels and sorts the rows of the detail by their table', () => {
    const fields = sortAuditFields(auditFields({
      action: 'update',
      table_name: 'users',
      before_json: { job_title: 'Analyst', last_name: 'Doe' },
      after_json: { job_title: 'Lead', last_name: 'Dupont' },
    }), tFr, 'fr', 'users');
    expect(fields.rows.map((row) => auditRowLabel(row, tFr, undefined, 'users'))).toEqual(['Nom', 'Poste']);
  });
});

describe('audit log detail: an enumeration reads as its screen names it', () => {
  const read = (value: unknown, field: string, table: string, extra: Partial<AuditValueContext> = {}) => (
    formatAuditValue(value, field, { locale: 'en', t: tEn, table, ...extra }).text
  );
  const tenantLabels: AuditValueContext['catalogLabel'] = (list, code) => `${list}:${code}`;

  it('names a server of a deployment by its role, the workspace label first', () => {
    expect(read('db', 'role', 'app_asset_assignments')).toBe('Database server');
    expect(read('db', 'role', 'app_asset_assignments', { catalogLabel: tenantLabels })).toBe('serverRoles:db');
    expect(formatAuditValue('db', 'role', { locale: 'fr', t: tFr, table: 'app_asset_assignments' }).text).toBe('Serveur de bases de données');
    // A contact link keeps the contact roles.
    expect(read('commercial', 'role', 'contract_contacts')).toBe(read('commercial', 'role', 'supplier_contacts'));
  });

  it('names a hop of a connection by its function and its protocols', () => {
    expect(read('reverse_proxy', 'function_code', 'connection_legs')).toBe('Reverse proxy');
    expect(read('reverse_proxy', 'function_code', 'connection_legs', { catalogLabel: tenantLabels })).toBe('pathHopFunctions:reverse_proxy');
    expect(read(['tcp', 'udp'], 'protocol_codes', 'connection_legs')).toBe('TCP (custom), UDP (custom)');
    expect(read(['tcp'], 'protocol_codes', 'connection_legs', { catalogLabel: tenantLabels })).toBe('connectionTypes:tcp');
  });

  it('names the entities of a connection from the workspace catalog, then the shipped labels', () => {
    expect(read('internet', 'source_entity_code', 'connections')).toBe('Internet');
    expect(read('internet', 'destination_entity_code', 'connections', { catalogLabel: tenantLabels })).toBe('entities:internet');
  });

  it('names the type and the provider of an asset and a location from the workspace catalogs', () => {
    expect(read('virtual_machine', 'kind', 'assets')).toBe('Virtual machine');
    expect(read('virtual_machine', 'kind', 'assets', { catalogLabel: tenantLabels })).toBe('serverKinds:virtual_machine');
    expect(read('aws', 'provider', 'assets', { catalogLabel: tenantLabels })).toBe('serverProviders:aws');
    expect(read('other', 'provider', 'locations')).toBe('Other');
    expect(read('aws', 'provider', 'locations', { catalogLabel: tenantLabels })).toBe('serverProviders:aws');
  });

  it('names the hosting type of a technology', () => {
    expect(read('saas', 'hosting_type', 'technologies')).toBe('SaaS');
    expect(read('on_prem', 'hosting_type', 'technologies')).toBe('On-prem');
    expect(read('saas', 'hosting_type', 'technologies', { catalogLabel: tenantLabels })).toBe('hostingTypes:saas');
  });

  it('names the origin and the operation of a budget write', () => {
    expect(read('budget_file', 'source', 'spend_items')).toBe('Budget file import');
    expect(read('budget_file_import', 'operation', 'spend_amounts')).toBe('Budget file import');
    expect(read('budget_column_copy', 'operation', 'capex_amounts')).toBe('Copy budget columns');
    expect(read('allocation_copy', 'operation', 'spend_allocations')).toBe('Copy budget columns');
    expect(read('budget_column_clear', 'operation', 'spend_amounts')).toBe('Clear a budget column');
    expect(read('analytics_dimension_delete', 'operation', 'spend_items')).toBe('Dimension deleted');
    expect(read('analytics_value_delete', 'operation', 'capex_items')).toBe('Value deleted');
  });

  it('names the column of a calculation and the effort type of a time entry', () => {
    expect(read('planned', 'measure', 'spend_round_inputs')).toBe('Budget');
    expect(read('expected_landing', 'measure', 'capex_round_inputs')).toBe(read('landing', 'column', 'freeze_states'));
    expect(read('it', 'category', 'portfolio_project_time_entries')).toBe('IT');
    expect(read('business', 'category', 'task_time_entries')).toBe('Business');
  });

  it('names a team, the record of a task, the first-steps choices, a language and a link source', () => {
    expect(read('it_team', 'role', 'portfolio_project_team')).toBe('IT team');
    expect(read('business_team', 'role', 'portfolio_request_team')).toBe('Business team');
    expect(read('spend_item', 'related_object_type', 'tasks')).toBe('Budget line');
    expect(read('capex_item', 'related_object_type', 'tasks')).toBe('CAPEX');
    expect(read('own_data', 'mode', 'onboarding')).toBe('Start with my own data');
    expect(read('cartography', 'angle', 'onboarding')).toBe('The IT landscape map');
    expect(read('budget', 'previous', 'onboarding', { snapshot: { angle: 'cartography', previous: 'budget' } })).toBe('The IT budget');
    expect(read('example', 'previous', 'onboarding', { snapshot: { mode: 'own_data', previous: 'example' } })).toBe('Explore with the complete example');
    expect(read('fr', 'locale', 'users')).toBe('Français');
    expect(read('manual', 'source', 'asset_technologies')).toBe('Entered by hand');
    expect(read('import', 'source', 'asset_technologies')).toBe('Import');
    expect(read('netbox', 'source', 'application_technologies')).toBe('Netbox');
    expect(read('agent', 'source', 'asset_technologies')).toBe('Agent');
  });

  it('names the model source of the former AI settings', () => {
    expect(read('builtin', 'provider_source', 'ai_settings')).toBe('Kadratis included model');
    expect(read('custom', 'provider_source', 'ai_settings')).toBe('Own model');
  });
});

describe('audit log detail: the parameters of an operation export', () => {
  const read = (query: Record<string, unknown>, t: Translate = tEn, locale = 'en') => (
    formatAuditValue(query, 'query', { locale, t, table: 'export' }).text.split('\n')
  );

  it('names the parts, the columns and the overwrite of a column copy, its flags in words', () => {
    expect(read({
      scope: 'opex', sourceYear: '2026', destinationYear: '2027', amounts: 'true', allocations: 'false',
      sourceColumn: 'planned', destinationColumn: 'expected_landing', percentageIncrease: '5', overwrite: 'false',
    })).toEqual([
      'Scope: OPEX',
      'Source year: 2026',
      'Destination year: 2027',
      'Amounts: Yes',
      'Allocations: No',
      'Source column: Budget',
      'Destination column: Expected landing',
      'Percentage increase: 5',
      'Overwrite existing data: No',
    ]);
    expect(read({ amounts: 'true', overwrite: 'true', sourceColumn: 'committed' }, tFr, 'fr')).toEqual([
      'Montants : Oui',
      'Écraser les données existantes : Oui',
      'Colonne source : Révision',
    ]);
  });

  it('names the data sources and the metrics of a metrics copy, and the column of a clear', () => {
    expect(read({
      sourceYear: '2026', destinationYear: '2027', includeCompanies: 'true', includeDepartments: 'false',
      companyMetrics: 'headcount,it_users',
    })).toEqual([
      'Source year: 2026',
      'Destination year: 2027',
      'Companies: Yes',
      'Departments: No',
      'Company metrics: Headcount, IT users',
    ]);
    expect(read({ scope: 'capex', year: '2027', column: 'actual' })).toEqual(['Scope: CAPEX', 'Year: 2027', 'Column: Actuals']);
  });

  it('names the context of a task list export as the context column does', () => {
    const contexts = (values: unknown) => read({ filters: JSON.stringify({ related_object_type: { filterType: 'set', values } }) });
    expect(contexts(['opex'])).toEqual(read({ related_object_type: 'opex' }));
    expect(read({ related_object_type: 'opex' })[0]).toMatch(/: OPEX$/);
    expect(read({ related_object_type: 'capex' })[0]).toMatch(/: CAPEX$/);
    expect(contexts(['opex', 'capex', 'contract', 'project', 'incident'])[0]).toMatch(/: OPEX, CAPEX, Contract, Project, Incident$/);
    expect(read({ related_object_type: 'opex' }, tFr, 'fr')[0]).toMatch(/\s:\sOPEX$/);
    // The values of before keep their reading.
    expect(read({ related_object_type: 'spend_item' })[0]).toMatch(/: Budget line$/);
    expect(read({ related_object_type: 'capex_item' })[0]).toMatch(/: CAPEX$/);
  });
});
