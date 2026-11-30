import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { backendPath } from '../../common/__tests__/backend-root';
import { REQUEST_STATUS_LABELS } from '../../ai/import/ai-import-code-labels';
import type { CapacityGroupBy, CapacityMode } from '../../portfolio/dto/capacity-heatmap.dto';
import { ProjectStatuses } from '../../portfolio/dto/create-project.dto';
import { WEEKLY_ENTITIES } from '../../portfolio/services/portfolio-weekly-report.service';
import type { SkillsMatrixOrientation } from '../../portfolio/shared/skillsMatrix';
import type { MetricKey } from '../../spend/reports/shared/reportAggregates';
import type { CostPerFteView } from '../../spend/reports/shared/reportTables';
import { DEADLINE_TYPES } from '../../technologies/reports/end-of-support.service';
import { EXPORT_QUERY_REFERENCES } from '../audit-references';

/**
 * The query parameters the server's export routes read, from their code: the routes are the
 * controller methods whose path ends with `export` or that are marked `@ExportRoute()`, every one
 * of which writes the export's audit entry with the query as sent. A route reads a parameter
 * - through a `@Query('<name>')` argument, or `query.<name>` / `query?.<name>` / `query['<name>']`
 *   in its body;
 * - through `reportExportRequest(query, ctx, <keys>)`, which refuses any parameter outside
 *   `format`, `language`, `tz` and its keys: the keys, an array or a constant of the server, are
 *   read from the code;
 * - through `exportListQuery(query)`, which hands the list's own query to the list (its search,
 *   sort, column filters and columns) after `scope`, `language`, `format` and `rows`.
 * Not a spec itself.
 */

type Source = { file: string; tree: ts.SourceFile };

function sourcesOf(): Source[] {
  const root = backendPath('src');
  return (fs.readdirSync(root, { recursive: true }) as string[])
    .filter((file) => file.endsWith('.ts') && !file.includes('__tests__') && !file.endsWith('.spec.ts'))
    .map((file) => ({ file: file.split(path.sep).join('/'), tree: ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true) }));
}

function decoratorsOf(node: ts.Node): ts.Decorator[] {
  return (ts.canHaveDecorators(node) ? ts.getDecorators(node) : undefined)?.slice() ?? [];
}

function isExportRoute(method: ts.MethodDeclaration): boolean {
  return decoratorsOf(method).some((decorator) => {
    if (!ts.isCallExpression(decorator.expression)) return false;
    const name = decorator.expression.expression.getText();
    const [first] = decorator.expression.arguments;
    if (name === 'ExportRoute') return true;
    return ['Get', 'Post'].includes(name) && !!first && ts.isStringLiteral(first) && /(^|\/)export$/.test(first.text);
  });
}

type Constant = { file: string; value: ts.Expression };
type Constants = (name: string, file: string) => Constant | undefined;

/** The string literals of a constant's initializer, following the constants it spreads or names, each read in the file that declares it. */
function literalsOf(constant: Constant, constants: Constants, seen = new Set<ts.Node>()): string[] {
  if (seen.has(constant.value)) return [];
  seen.add(constant.value);
  const out: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) out.push(node.text);
    else if (ts.isIdentifier(node)) {
      const inner = constants(node.text, constant.file);
      if (inner) out.push(...literalsOf(inner, constants, seen));
    }
    // A record keyed by name (`BUDGET_REPORT_KEYS`): its values, never its keys.
    if (ts.isPropertyAssignment(node)) visit(node.initializer);
    else ts.forEachChild(node, visit);
  };
  visit(constant.value);
  return out;
}

/** The keys a `reportExportRequest` call allows: an array literal, or a constant (`X` or `X[key]`). */
function reportKeys(argument: ts.Expression, file: string, constants: Constants): string[] | null {
  if (ts.isArrayLiteralExpression(argument)) return argument.elements.filter(ts.isStringLiteral).map((item) => item.text);
  const base = ts.isElementAccessExpression(argument) ? argument.expression : argument;
  const constant = ts.isIdentifier(base) ? constants(base.text, file) : undefined;
  return constant ? literalsOf(constant, constants) : null;
}

export type ExportRouteParams = {
  /** The parameters, with the routes (`<file>#<method>`) that read each one. */
  params: Record<string, string[]>;
  /** The export routes found. */
  routes: string[];
  /** The `reportExportRequest` calls whose keys could not be read: none, or the spec fails. */
  unread: string[];
};

/** The common parameters of every report export and of every list export. */
const REPORT_COMMON = ['format', 'language', 'tz'];
const LIST_EXPORT = ['scope', 'language', 'format', 'rows'];
const LIST_QUERY = ['q', 'sort', 'filters', 'fields'];

export function exportRouteParams(): ExportRouteParams {
  const sources = sourcesOf();
  // The constants of each file, then of the whole server for a name a file imports.
  const fileConstants = new Map<string, Map<string, ts.Expression>>();
  const shared = new Map<string, Constant>();
  for (const source of sources) {
    const own = new Map<string, ts.Expression>();
    const visit = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) own.set(node.name.text, node.initializer);
      ts.forEachChild(node, visit);
    };
    visit(source.tree);
    fileConstants.set(source.file, own);
    for (const [name, value] of own) if (!shared.has(name)) shared.set(name, { file: source.file, value });
  }
  const constants: Constants = (name, file) => {
    const own = fileConstants.get(file)?.get(name);
    return own ? { file, value: own } : shared.get(name);
  };
  const params: Record<string, Set<string>> = {};
  const add = (key: string, route: string) => (params[key] ??= new Set()).add(route);
  const routes: string[] = [];
  const unread: string[] = [];
  for (const source of sources) {
    const visit = (node: ts.Node) => {
      if (ts.isMethodDeclaration(node) && isExportRoute(node)) {
        const owner = ts.isClassDeclaration(node.parent) && node.parent.name ? `${node.parent.name.text}.` : '';
        const route = `${source.file}#${owner}${node.name.getText()}`;
        routes.push(route);
        for (const parameter of node.parameters) {
          for (const decorator of decoratorsOf(parameter)) {
            const call = decorator.expression;
            if (ts.isCallExpression(call) && call.expression.getText() === 'Query' && call.arguments[0] && ts.isStringLiteral(call.arguments[0])) add(call.arguments[0].text, route);
          }
        }
        // Every read of the query in the route's file: the route's own, and those of the helpers it hands its query to.
        const body = source.tree;
        const read = (inner: ts.Node) => {
          if ((ts.isPropertyAccessExpression(inner) || ts.isPropertyAccessChain(inner)) && /^(query|source)$/.test(inner.expression.getText())) add(inner.name.text, route);
          if (ts.isElementAccessExpression(inner) && /^(query|source)$/.test(inner.expression.getText()) && ts.isStringLiteral(inner.argumentExpression)) add(inner.argumentExpression.text, route);
          if (ts.isCallExpression(inner)) {
            const name = inner.expression.getText();
            if (name === 'exportListQuery') for (const key of [...LIST_EXPORT, ...LIST_QUERY]) add(key, route);
          }
          ts.forEachChild(inner, read);
        };
        read(body);
      }
      // Wherever it is called (a route, or the service a route hands its query to).
      if (ts.isCallExpression(node) && node.expression.getText() === 'reportExportRequest') {
        const keys = node.arguments[2] ? reportKeys(node.arguments[2], source.file, constants) : null;
        if (!keys) unread.push(`${source.file}: ${node.arguments[2]?.getText() ?? '(none)'}`);
        for (const key of [...REPORT_COMMON, ...(keys ?? [])]) add(key, `${source.file} (report keys)`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source.tree);
  }
  return {
    params: Object.fromEntries(Object.entries(params).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, list]) => [key, [...list].sort()])),
    routes: routes.sort(),
    unread,
  };
}

/** Every value of a union type, checked by the compiler: a value missing from the list fails to compile. */
const allOf = <T extends string>() => <const V extends readonly T[]>(values: V & ([Exclude<T, V[number]>] extends [never] ? unknown : never)): readonly string[] => values;

const COLUMNS = allOf<MetricKey>()(['budget', 'revision', 'forecast', 'follow_up', 'landing']);
const FLAG = ['true', 'false'];
const YEAR_COLUMNS = ['2026:budget', '2027:landing'];

/**
 * How each parameter an export route reads (`exportRouteParams`) reads in the audit detail: the
 * values of a closed list, each named in the reader's language (from the server's lists and types),
 * or null for a value the person typed or picked (a year, a search, a record, a number). A
 * parameter the routes read with no entry here fails the spec; the web app's coverage test fails
 * on a parameter or a value without its label.
 */
export const EXPORT_PARAM_VALUES: Readonly<Record<string, readonly string[] | null>> = {
  // Common to the files the server builds.
  format: ['csv', 'xlsx'],
  language: ['en', 'fr', 'de', 'es'],
  lang: ['en', 'fr', 'de', 'es'],
  tz: null,
  timeZone: null,
  // A list's export: the data or the template, what the list shows or every row, its columns, search, sort and column filters.
  scope: ['data', 'template', 'all', 'opex', 'capex'],
  rows: ['list', 'all'],
  preset: null,
  fields: null,
  q: null,
  sort: null,
  filters: null,
  // The budget reports and operations.
  all: FLAG,
  allocations: FLAG,
  amounts: FLAG,
  overwrite: FLAG,
  includeCompanies: FLAG,
  includeDepartments: FLAG,
  yearGrouping: FLAG,
  showUnused: FLAG,
  columns: COLUMNS,
  column: COLUMNS,
  metric: COLUMNS,
  metrics: COLUMNS,
  sourceColumn: COLUMNS,
  destinationColumn: COLUMNS,
  sourceMetric: COLUMNS,
  destinationMetric: COLUMNS,
  selections: YEAR_COLUMNS,
  pairs: YEAR_COLUMNS,
  companyMetrics: ['headcount', 'it_users', 'turnover'],
  detail: ['yearly', 'months', 'lines', 'values'],
  measure: ['amount', 'fte'],
  direction: ['increase', 'decrease', 'both'],
  runBuild: ['run', 'build', 'none'],
  fte: ['with'],
  split: ['none', 'nature'],
  view: allOf<CostPerFteView>()(['fte', 'rate']),
  group: ['costCenter', 'item', 'supplier'],
  amountYears: null,
  year: null,
  startYear: null,
  endYear: null,
  sourceYear: null,
  destinationYear: null,
  percentageIncrease: null,
  top: null,
  excludeAccounts: null,
  table: null,
  // The portfolio reports.
  capacityMode: allOf<CapacityMode>()(['historical', 'theoretical']),
  groupBy: [...allOf<CapacityGroupBy>()(['contributor', 'team']), 'person', 'type'],
  statuses: [...new Set<string>([...ProjectStatuses, ...Object.keys(REQUEST_STATUS_LABELS.en)])],
  entities: WEEKLY_ENTITIES,
  months: null,
  startDate: null,
  endDate: null,
  orientation: allOf<SkillsMatrixOrientation>()(['contributors', 'skills']),
  hiddenCategories: null,
  // The IT reports.
  list: ['deadlines', 'gaps'],
  type: DEADLINE_TYPES,
  horizon_months: null,
  // The records and settings an export names (`EXPORT_QUERY_REFERENCES`).
  ...Object.fromEntries(Object.keys(EXPORT_QUERY_REFERENCES).map((key) => [key, null])),
  related_object_type: ['spend_item', 'capex_item', 'contract', 'project', 'incident'],
  ids: null,
  // The list filters of a page's own query, read in the file of its export route: a line, a cost
  // center, and the column filters of the lists, read as the list's column filter of that field.
  id: null,
  line: null,
  cost_center_id: null,
  access: null,
  status: null,
  kind: null,
  environment: null,
  lifecycle: null,
  criticality: null,
};
