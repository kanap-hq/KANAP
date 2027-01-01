import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { backendPath } from '../../common/__tests__/backend-root';

/**
 * How a route handler reaches the tasks, read from the source: the calls it makes, followed from
 * method to method (`this.x()`), from service to service (`this.service.x()`, by the type of the
 * constructor's parameter) and into the functions of the modules (`x()`), until a service of the
 * tasks is called or a query reads or writes the `tasks` table.
 */
export type TaskReach = {
  /** The call or the query that reaches the tasks. */
  by: 'service' | 'query';
  /** `TasksUnifiedService.listForTarget`, or the method that holds the query. */
  last: string;
};

const TASK_SERVICES = new Set([
  'TasksUnifiedService', 'TasksService', 'TasksDeleteService', 'TasksCsvService',
  'TaskTimeEntriesService', 'TaskActivitiesService', 'TaskAttachmentsService', 'SpendTasksService',
]);
/**
 * Functions that read the table without telling anything of a task:
 * - the id behind a reference (`T-4`);
 * - the condition that leaves the rows of a confidential incident out of the audit log and out of
 *   the history of a record: it reads the ids of the tasks of those incidents to hide their rows,
 *   and gives nothing back. The tasks a history names go through the task family of
 *   `audit/record-history/families.ts` (`record-tasks-reads.integration.spec.ts`).
 */
const SILENT = new Set(['resolveToUuid', 'auditLogIncidentVisibilitySql']);
const TASKS_QUERY = /\b(FROM|JOIN|INTO|UPDATE)\s+tasks\b/;

type ScannedClass = { props: Map<string, string>; methods: Map<string, string>; base: string | null };

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'migrations' ? [] : sourceFiles(full);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [full] : [];
  });
}

export class TaskReachScan {
  private readonly classes = new Map<string, ScannedClass>();
  private readonly functions = new Map<string, string>();

  constructor() {
    for (const file of sourceFiles(backendPath('src'))) {
      const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
      for (const statement of source.statements) {
        if (ts.isFunctionDeclaration(statement) && statement.name && statement.body) this.functions.set(statement.name.text, statement.body.getText(source));
        if (ts.isClassDeclaration(statement) && statement.name) this.classes.set(statement.name.text, this.scanClass(statement, source));
      }
    }
    for (const name of SILENT) if (!this.functions.has(name)) throw new Error(`task-reach: no function ${name}, left out of the scan`);
  }

  private scanClass(node: ts.ClassDeclaration, source: ts.SourceFile): ScannedClass {
    const props = new Map<string, string>();
    const methods = new Map<string, string>();
    const typeName = (type: ts.TypeNode) => type.getText(source).replace(/<.*/s, '');
    for (const member of node.members) {
      if (ts.isConstructorDeclaration(member)) for (const parameter of member.parameters) if (parameter.type) props.set(parameter.name.getText(source), typeName(parameter.type));
      if (ts.isPropertyDeclaration(member) && member.type) props.set(member.name.getText(source), typeName(member.type));
      if (ts.isMethodDeclaration(member) && member.body) methods.set(member.name.getText(source), member.body.getText(source));
    }
    return { props, methods, base: node.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression.getText(source) ?? null };
  }

  /** What `pick` finds on a class or on the one it extends. */
  private inherited<T>(className: string | null, pick: (scanned: ScannedClass) => T | undefined): T | undefined {
    const scanned = className ? this.classes.get(className) : undefined;
    if (!scanned) return undefined;
    return pick(scanned) ?? this.inherited(scanned.base, pick);
  }

  /** The text of a handler and of the methods of its own class it calls. */
  ownText(className: string, method: string, seen = new Set<string>()): string {
    const body = this.inherited(className, (scanned) => scanned.methods.get(method));
    if (body === undefined || seen.has(method)) return '';
    seen.add(method);
    return [body, ...[...body.matchAll(/this\s*\.\s*(\w+)\s*\(/g)].map((call) => this.ownText(className, call[1], seen))].join('\n');
  }

  /** The first way `method` reaches the tasks, null when it does not. */
  reach(className: string, method: string): TaskReach | null {
    const body = this.inherited(className, (scanned) => scanned.methods.get(method));
    return body === undefined ? null : this.follow(className, `${className}.${method}`, body, new Set());
  }

  private follow(className: string | null, name: string, body: string, seen: Set<string>): TaskReach | null {
    if (seen.has(name) || SILENT.has(name)) return null;
    seen.add(name);
    const services = [...body.matchAll(/this\s*\.\s*(\w+)\s*\.\s*(\w+)\s*\(/g)]
      .map(([, prop, method]) => ({ type: this.inherited(className, (scanned) => scanned.props.get(prop)), method }));
    const direct = services.find(({ type }) => type && TASK_SERVICES.has(type));
    if (direct) return { by: 'service', last: `${direct.type}.${direct.method}` };
    if (TASKS_QUERY.test(body)) return { by: 'query', last: name };

    const next: Array<[string | null, string, string | undefined]> = [
      ...[...body.matchAll(/this\s*\.\s*(\w+)\s*\(/g)].map((call): [string | null, string, string | undefined] =>
        [className, `${className}.${call[1]}`, this.inherited(className, (scanned) => scanned.methods.get(call[1]))]),
      ...services.map(({ type, method }): [string | null, string, string | undefined] =>
        [type ?? null, `${type}.${method}`, this.inherited(type ?? null, (scanned) => scanned.methods.get(method))]),
      ...[...body.matchAll(/(?<![.\w])(\w+)\s*\(/g)].map((call): [string | null, string, string | undefined] => [null, call[1], this.functions.get(call[1])]),
    ];
    let query: TaskReach | null = null;
    for (const [owner, called, text] of next) {
      const found = text === undefined ? null : this.follow(owner, called, text, seen);
      // A call to a service of the tasks says more than a query met on the way.
      if (found?.by === 'service') return found;
      query ??= found;
    }
    return query;
  }
}
