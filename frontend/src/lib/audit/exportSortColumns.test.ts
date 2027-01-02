import { describe, expect, it } from 'vitest';
import { AMOUNT_COLUMNS, amountFieldKey, fteFieldKey, LIST_YEAR_SLOTS } from '../../components/finance/amountColumns';
import i18n from '../../i18n';
import { formatAuditValue } from './auditLogValues';
import type { Translate } from './auditLogLabels';

// The audit log names the sort of an export by the column of its list. This reads the columns of
// every list page that exports and refuses one the audit log would show by its code.

const pages = import.meta.glob<string>(['../../pages/**/*.tsx', '!../../**/*.test.tsx'], { query: '?raw', import: 'default', eager: true });
const EXPORTS = /<(?:CsvExportDialog|CsvExportDialogV2|ExportFormatButton|BudgetFileExportDialog)\b/;

/** The list pages with an export, and the resource its audit entry names. */
const RESOURCES: Record<string, string> = {
  AnalyticsCategoriesPage: 'analytics-categories',
  ApplicationsPage: 'applications',
  AssetsPage: 'assets',
  AuditLogsPage: 'audit-logs',
  BudgetListPage: 'budget-lines/budget-file',
  BusinessProcessesPage: 'business-processes',
  CoaPage: 'chart-of-accounts/accounts',
  CompaniesPage: 'companies',
  ContactsPage: 'contacts',
  ContractsPage: 'contracts',
  CostCentersPage: 'cost-centers',
  DepartmentsPage: 'departments',
  EndOfSupportReportPage: 'technologies/reports/end-of-support',
  IncidentsPage: 'incidents',
  InterfacesPage: 'interface-files',
  ProjectsPage: 'portfolio/projects',
  RequestsPage: 'portfolio/requests',
  SuppliersPage: 'suppliers',
  TasksPage: 'tasks',
  UsersPage: 'users',
  UtilitiesPage: 'utilities',
  VulnerabilitiesPage: 'vulnerabilities',
  WorkingDayCalendarsPage: 'working-day-profiles',
  AdministrationViewPage: 'technologies/reports/administration',
};
/** Their export sends no sort of the list (links of the technologies), or belongs to the platform, which has no audit log page. */
const WITHOUT_SORT = ['TechnologiesPage', 'AdminCoaTemplatesPage', 'AdminStandardAccountsPage'];

/** The object literal around a position, its nested objects and calls removed. */
function enclosingObject(source: string, at: number): string {
  let start = at;
  for (let depth = 0; start > 0; start -= 1) {
    if (source[start] === '}') depth += 1;
    else if (source[start] === '{' && (depth -= 1) < 0) break;
  }
  let text = '';
  for (let depth = 0, index = start; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}' && (depth -= 1) === 0) break;
    else if (depth === 1) text += source[index];
  }
  return text;
}

function sortableColumns(source: string): string[] {
  return [...source.matchAll(/headerName:/g)].flatMap((match) => {
    const column = enclosingObject(source, match.index!);
    const code = /\bcolId: '([^']+)'/.exec(column) ?? /\bfield: '([^']+)'/.exec(column);
    return code && !/\bsortable: false/.test(column) ? [code[1]] : [];
  });
}

describe('the sort of an export in the audit log', () => {
  const t = i18n.getFixedT('en', 'admin') as unknown as Translate;
  const lists = Object.entries(pages).filter(([, source]) => source.includes('<ServerDataGrid') && EXPORTS.test(source))
    .map(([path, source]) => ({ page: path.split('/').pop()!.replace('.tsx', ''), source }));

  it('knows every list page that exports', () => {
    expect(lists.map(({ page }) => page).sort()).toEqual([...Object.keys(RESOURCES), ...WITHOUT_SORT].sort());
  });

  it('names every sortable column of these lists', () => {
    const raw = lists.filter(({ page }) => RESOURCES[page]).flatMap(({ page, source }) => {
      const amounts = page === 'BudgetListPage'
        ? LIST_YEAR_SLOTS.flatMap((slot) => AMOUNT_COLUMNS.flatMap((column) => [amountFieldKey(slot, column), fteFieldKey(slot, column)])) : [];
      const columns = [...sortableColumns(source), ...amounts];
      expect(columns.length, `${page}: columns read`).toBeGreaterThan(0);
      return columns.filter((code) => {
        const text = formatAuditValue({ sort: `${code}:ASC` }, 'query', { locale: 'en', t, table: 'export', snapshot: { resource: RESOURCES[page] } }).text;
        return text.includes(`: ${code},`) || text.includes('{{');
      }).map((code) => `${page}: ${code}`);
    });
    expect(raw).toEqual([]);
  });
});
