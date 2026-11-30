import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import en from '../../locales/en/admin.json';
import fr from '../../locales/fr/admin.json';
import de from '../../locales/de/admin.json';
import es from '../../locales/es/admin.json';
import enIt from '../../locales/en/it.json';
import frIt from '../../locales/fr/it.json';
import deIt from '../../locales/de/it.json';
import esIt from '../../locales/es/it.json';
import AUDIT_TABLES from './__fixtures__/audit-tables.json';
import SERVER_READS from './__fixtures__/audit-server-reads.json';
import { auditTableFilterLabel } from './auditLogLabels';

// Every table the audit log may name has a label in the four languages. The names come from the
// fixture (every `table_name` the log holds, including the names the backend builds at run time,
// such as the AI run records) and from what the server spec `audit-server-reads.spec.ts` reads of
// the backend sources and writes into `audit-server-reads.json`: each literal `table: '<name>'` of
// an audit entry, the link tables a writer passes by name, the CAPEX audit labels, the record
// history's labels and children, and the tables a workspace reset empties. The actions come from
// the same file: the literal `action` of an audit entry, and the actions the onboarding and trial
// mail writers pass as an argument. A test of the screen reads no file of the server.

const SERVER_TABLES = new Set<string>([
  ...SERVER_READS.writtenTables, ...SERVER_READS.capexLabels, ...SERVER_READS.historyLabels, ...SERVER_READS.purgedTables,
]);

describe('audit log table names', () => {
  it('takes the audited tables from what the server reads of its sources', () => {
    for (const name of ['suppliers', 'notification_preferences', 'tenants_plan', 'coa_template_accounts', 'capex_items', 'spend_items']) {
      expect(SERVER_TABLES.has(name), name).toBe(true);
    }
  });

  it('has a label for every audited table in the four languages', () => {
    const names = new Set<string>([...AUDIT_TABLES, ...SERVER_TABLES]);
    const locales = { en, fr, de, es } as Record<string, any>;
    for (const name of names) {
      for (const [language, locale] of Object.entries(locales)) {
        const label = locale.auditLogs?.tableNames?.[name];
        expect(typeof label === 'string' && label.trim().length > 0, `${language} auditLogs.tableNames.${name}`).toBe(true);
        // A label, not the stored name.
        expect(label, `${language} auditLogs.tableNames.${name}`).not.toBe(name);
      }
    }
  });

  it('finds the incident links and the record history children among the audited tables', () => {
    for (const name of ['incident_assets', 'incident_applications', 'incident_technologies', 'portfolio_project_phases']) {
      expect(SERVER_TABLES.has(name), name).toBe(true);
    }
  });

  it('has a label for every audited action in the four languages', () => {
    const actions = SERVER_READS.writtenActions;
    const locales = { en, fr, de, es } as Record<string, any>;
    for (const action of actions) {
      for (const [language, locale] of Object.entries(locales)) {
        // `onboarding.mode_chosen` is read as nested keys, as `t` reads it.
        const label = action.split('.').reduce((node: any, part) => node?.[part], locale.auditLogs?.actions);
        expect(typeof label === 'string' && label.trim().length > 0, `${language} auditLogs.actions.${action}`).toBe(true);
      }
    }
  });

  it('names deployments the way the application screen does', () => {
    // The application record calls these rows Deployments. The assets of a deployment keep the
    // same word (the screen has no label of its own for that table).
    const admin = { en, fr, de, es };
    const screens = { en: enIt, fr: frIt, de: deIt, es: esIt };
    const assets = {
      en: 'Deployment assets',
      fr: 'Actifs des déploiements',
      de: 'Assets der Bereitstellungen',
      es: 'Activos de despliegues',
    };
    for (const language of ['en', 'fr', 'de', 'es'] as const) {
      const screen = screens[language].workspace.application.tabs.deployments;
      expect(admin[language].auditLogs.tableNames.app_instances, language).toBe(screen);
      expect(admin[language].auditLogs.tableNames.app_asset_assignments, language).toBe(assets[language]);
    }
  });

  it('names a table in the reader language, and an unknown one as stored', () => {
    const t = (language: string) => i18n.getFixedT(language, 'admin') as unknown as (key: string, options?: Record<string, unknown>) => string;
    expect(auditTableFilterLabel('suppliers', t('fr'))).toBe('Fournisseurs');
    expect(auditTableFilterLabel('contract_links', t('fr'))).toBe('Liens de contrat');
    expect(auditTableFilterLabel('spend_items', t('en'))).toBe('OPEX lines');
    expect(auditTableFilterLabel('some_new_table', t('en'))).toBe('some_new_table');
    expect(auditTableFilterLabel(null, t('en'))).toBe('-');
  });
});
