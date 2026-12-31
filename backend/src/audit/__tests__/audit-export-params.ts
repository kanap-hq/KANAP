import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { backendPath } from '../../common/__tests__/backend-root';
import { compileAgFilterCondition, createParamNameGenerator, type FilterDataType } from '../../common/ag-grid-filtering';
import { REQUEST_STATUS_LABELS } from '../../ai/import/ai-import-code-labels';
import type { CapacityGroupBy, CapacityMode } from '../../portfolio/dto/capacity-heatmap.dto';
import { ProjectStatuses } from '../../portfolio/dto/create-project.dto';
import { WEEKLY_ENTITIES } from '../../portfolio/services/portfolio-weekly-report.service';
import type { SkillsMatrixOrientation } from '../../portfolio/shared/skillsMatrix';
import type { MetricKey } from '../../spend/reports/shared/reportAggregates';
import type { CostPerFteView } from '../../spend/reports/shared/reportTables';
import { ACTION_FILTER_STATES } from '../../technologies/reports/deadline-actions';
import { DEADLINE_TYPES } from '../../technologies/reports/end-of-support.service';
import { CONSOLIDATION_STATUSES } from '../../accounts/consolidation';
import { SUMMARY_COLUMNS } from '../../spend/spend-summary.builder';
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

type FunctionNode = ts.FunctionLikeDeclaration & { body?: ts.ConciseBody };
type Located = { file: string; node: FunctionNode; owner?: ts.ClassDeclaration };

/** The functions, classes and imports of the server, to follow a query a route hands to another function. */
class CodeIndex {
  private readonly functions = new Map<string, Map<string, FunctionNode>>();
  private readonly classes = new Map<string, { file: string; node: ts.ClassDeclaration }>();
  private readonly imports = new Map<string, Map<string, { file: string; name: string }>>();
  private readonly types = new Map<string, Map<string, ts.Node>>();
  private readonly namespaces = new Map<string, Map<string, string>>();
  private readonly reexports = new Map<string, string[]>();
  private readonly constants = new Map<string, Map<string, ts.Expression>>();

  constructor(sources: Source[]) {
    const files = new Set(sources.map((source) => source.file));
    for (const source of sources) {
      const functions = new Map<string, FunctionNode>();
      const imports = new Map<string, { file: string; name: string }>();
      const types = new Map<string, ts.Node>();
      const namespaces = new Map<string, string>();
      const reexports: string[] = [];
      const constantsOfFile = new Map<string, ts.Expression>();
      const fileOf = (specifier: string) => {
        const base = path.posix.normalize(path.posix.join(path.posix.dirname(source.file), specifier));
        return [`${base}.ts`, `${base}/index.ts`].find((file) => files.has(file));
      };
      for (const statement of source.tree.statements) {
        // `export * from './x'`, `export { a } from './x'`: an index that hands on another file's functions.
        if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text.startsWith('.')) {
          const target = fileOf(statement.moduleSpecifier.text);
          if (target) reexports.push(target);
        }
        if (ts.isFunctionDeclaration(statement) && statement.name) functions.set(statement.name.text, statement);
        if (ts.isVariableStatement(statement)) {
          for (const declaration of statement.declarationList.declarations) {
            const value = declaration.initializer;
            if (ts.isIdentifier(declaration.name) && value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value))) functions.set(declaration.name.text, value);
            else if (ts.isIdentifier(declaration.name) && value) constantsOfFile.set(declaration.name.text, value);
          }
        }
        if (ts.isClassDeclaration(statement) && statement.name) {
          if (!this.classes.has(statement.name.text)) this.classes.set(statement.name.text, { file: source.file, node: statement });
          types.set(statement.name.text, statement);
        }
        if ((ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement))) types.set(statement.name.text, statement);
        if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text.startsWith('.')) {
          const target = fileOf(statement.moduleSpecifier.text);
          const bindings = statement.importClause?.namedBindings;
          if (target && bindings && ts.isNamedImports(bindings)) {
            for (const element of bindings.elements) imports.set(element.name.text, { file: target, name: (element.propertyName ?? element.name).text });
          }
          if (target && bindings && ts.isNamespaceImport(bindings)) namespaces.set(bindings.name.text, target);
        }
      }
      this.functions.set(source.file, functions);
      this.imports.set(source.file, imports);
      this.types.set(source.file, types);
      this.namespaces.set(source.file, namespaces);
      this.reexports.set(source.file, reexports);
      this.constants.set(source.file, constantsOfFile);
    }
  }

  /** A constant of a file, or the one it imports under that name. */
  constantOf(name: string, file: string): { file: string; value: ts.Expression } | null {
    const own = this.constants.get(file)?.get(name);
    if (own) return { file, value: own };
    const imported = this.imports.get(file)?.get(name);
    const value = imported ? this.constants.get(imported.file)?.get(imported.name) : undefined;
    return imported && value ? { file: imported.file, value } : null;
  }

  /** The keys of a schema (`z.object({ … })`, its `.extend({ … })`, `.strict()` and the like). Null when it is not one. */
  schemaKeys(expression: ts.Expression, file: string, seen = new Set<ts.Node>()): string[] | null {
    const inner = bare(expression);
    if (seen.has(inner)) return null;
    seen.add(inner);
    if (ts.isIdentifier(inner)) {
      const constant = this.constantOf(inner.text, file);
      return constant ? this.schemaKeys(constant.value, constant.file, seen) : null;
    }
    if (!ts.isCallExpression(inner) || !ts.isPropertyAccessExpression(inner.expression)) return null;
    const method = inner.expression.name.text;
    const objectKeys = (argument: ts.Expression | undefined) => {
      const object = argument ? bare(argument) : undefined;
      return object && ts.isObjectLiteralExpression(object) ? object.properties.filter((item) => item.name).map((item) => item.name!.getText().replace(/^['"]|['"]$/g, '')) : null;
    };
    if (method === 'object' && inner.expression.expression.getText() === 'z') return objectKeys(inner.arguments[0]);
    const base = this.schemaKeys(inner.expression.expression, file, seen);
    if (!base) return null;
    if (method === 'extend' || method === 'merge') return [...base, ...(objectKeys(inner.arguments[0]) ?? this.schemaKeys(inner.arguments[0], file, seen) ?? [])];
    return base;
  }

  /** A function a file declares, or one of the files it re-exports declares. */
  private declared(name: string, file: string, seen = new Set<string>()): Located | null {
    if (seen.has(file)) return null;
    seen.add(file);
    const own = this.functions.get(file)?.get(name);
    if (own) return { file, node: own };
    for (const target of this.reexports.get(file) ?? []) {
      const found = this.declared(name, target, seen);
      if (found) return found;
    }
    return null;
  }

  /** `ns.fn` of `import * as ns from './x'`. */
  namespaceFunction(namespace: string, name: string, file: string): Located | null {
    const target = this.namespaces.get(file)?.get(namespace);
    return target ? this.declared(name, target) : null;
  }

  /** A function of a file, or the one it imports under that name. */
  functionOf(name: string, file: string): Located | null {
    const own = this.functions.get(file)?.get(name);
    if (own) return { file, node: own };
    const imported = this.imports.get(file)?.get(name);
    return imported ? this.declared(imported.name, imported.file) : null;
  }

  methodOf(className: string, method: string): Located | null {
    const found = this.classes.get(className);
    if (!found) return null;
    const member = found.node.members.find((item) => ts.isMethodDeclaration(item) && item.name.getText() === method && !!item.body) as ts.MethodDeclaration | undefined;
    if (member) return { file: found.file, node: member, owner: found.node };
    // A method the class inherits.
    const base = found.node.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression.getText();
    return base && base !== className ? this.methodOf(base, method) : null;
  }

  /** The class a property of a class holds (`private readonly svc: Service`, a constructor argument or a field). */
  memberClass(owner: ts.ClassDeclaration, property: string): string | null {
    for (const member of owner.members) {
      if (ts.isConstructorDeclaration(member)) {
        for (const parameter of member.parameters) {
          if (parameter.name.getText() === property && parameter.type && ts.isTypeReferenceNode(parameter.type)) return parameter.type.typeName.getText();
        }
      }
      if (ts.isPropertyDeclaration(member) && member.name.getText() === property && member.type && ts.isTypeReferenceNode(member.type)) return member.type.typeName.getText();
    }
    return null;
  }

  /** The property names a type declares: an interface, a type literal or alias, a class, an intersection or union of them. */
  typeKeys(type: ts.TypeNode | undefined, file: string, seen = new Set<ts.Node>()): string[] {
    if (!type || seen.has(type)) return [];
    seen.add(type);
    if (ts.isIntersectionTypeNode(type) || ts.isUnionTypeNode(type)) return type.types.flatMap((inner) => this.typeKeys(inner, file, seen));
    if (ts.isParenthesizedTypeNode(type)) return this.typeKeys(type.type, file, seen);
    const membersOf = (members: ts.NodeArray<ts.TypeElement | ts.ClassElement>) => members.filter((member) => (ts.isPropertySignature(member) || ts.isPropertyDeclaration(member)) && member.name && !ts.isComputedPropertyName(member.name)).map((member) => member.name!.getText().replace(/^['"]|['"]$/g, ''));
    if (ts.isTypeLiteralNode(type)) return membersOf(type.members);
    if (!ts.isTypeReferenceNode(type)) return [];
    const name = type.typeName.getText();
    const imported = this.imports.get(file)?.get(name);
    const [declFile, declName] = this.types.get(file)?.has(name) ? [file, name] : imported ? [imported.file, imported.name] : [file, name];
    const declaration = this.types.get(declFile)?.get(declName);
    if (!declaration || seen.has(declaration)) return [];
    seen.add(declaration);
    if (ts.isInterfaceDeclaration(declaration)) {
      const inherited = (declaration.heritageClauses ?? []).flatMap((clause) => clause.types.flatMap((item) => this.typeKeys(ts.factory.createTypeReferenceNode(item.expression.getText()), declFile, seen)));
      return [...membersOf(declaration.members), ...inherited];
    }
    if (ts.isClassDeclaration(declaration)) return membersOf(declaration.members);
    if (ts.isTypeAliasDeclaration(declaration)) return this.typeKeys(declaration.type, declFile, seen);
    return [];
  }
}

/** An expression with its parentheses, casts and `?? {}` / `|| {}` defaults taken off. */
function bare(expression: ts.Expression): ts.Expression {
  if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isNonNullExpression(expression) || ts.isTypeAssertionExpression(expression) || ts.isSatisfiesExpression(expression)) return bare(expression.expression);
  if (ts.isBinaryExpression(expression) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(expression.operatorToken.kind)) return bare(expression.left);
  // `opts?.listQuery && { ...opts.listQuery, coaId }`: the value is the right side.
  if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return bare(expression.right);
  return expression;
}

/**
 * How deep a query is followed from its route: route, service, helper, parser and so on. Seven: the
 * neutral budget file export goes through the service of all natures before the one of its nature.
 */
const FOLLOW_DEPTH = 7;

/**
 * Global functions a query object is handed to that read no parameter by its name: a copy or a
 * test of the object (`{ ...query }` reads nothing either). Any other call the analysis cannot
 * resolve fails the spec.
 */
const NAMES_NO_PARAMETER = new Set(['Object.keys', 'Object.entries', 'Object.assign', 'JSON.stringify', 'String', 'Boolean']);

/** Calls that hand the query to code whose parameters are read elsewhere: `reportExportRequest` allows its declared keys only (`reportKeys`). */
const READ_ELSEWHERE = new Set(['reportExportRequest']);

type Follow = { keys: Set<string>; followed: Set<string>; unresolved: string[] };

function stringsOf(expression: ts.Expression | undefined): string[] | null {
  if (!expression) return null;
  const inner = bare(expression);
  if (ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner)) return [inner.text];
  return null;
}

function propertyOf(expression: ts.Expression | undefined, name: string): ts.Expression | undefined {
  const inner = expression ? bare(expression) : undefined;
  if (!inner || !ts.isObjectLiteralExpression(inner)) return undefined;
  const property = inner.properties.find((item) => ts.isPropertyAssignment(item) && item.name.getText() === name) as ts.PropertyAssignment | undefined;
  return property?.initializer;
}

/**
 * The names a computed read of the query can take (`query[key]`, `query?.[keys.year]`): a literal,
 * the literal its caller passes, the literal of a default, the calls of a local helper, or the
 * items of the list it loops over. Null when the name cannot be read from the code.
 */
function keyLiterals(expression: ts.Expression, fn: Located, callArgs: readonly CallArg[] | undefined): string[] | null {
  const inner = bare(expression);
  const direct = stringsOf(inner);
  if (direct) return direct;
  if (ts.isPropertyAccessExpression(inner) && ts.isIdentifier(inner.expression)) {
    const position = fn.node.parameters.findIndex((parameter) => parameter.name.getText() === (inner.expression as ts.Identifier).text);
    if (position < 0) return null;
    const out = [fn.node.parameters[position].initializer, callArgs?.[position]?.expression].flatMap((source) => stringsOf(propertyOf(source, inner.name.text)) ?? []);
    return out.length > 0 ? out : null;
  }
  if (!ts.isIdentifier(inner)) return null;
  const name = inner.text;
  for (let node: ts.Node | undefined = inner.parent; node; node = node.parent) {
    if (ts.isFunctionLike(node)) {
      const position = node.parameters.findIndex((parameter) => parameter.name.getText() === name);
      if (position < 0) {
        if (node === fn.node) return null;
        continue;
      }
      if (node === fn.node) return callArgs?.[position]?.values ?? null;
      // A local helper (`const text = (key) => source[key]`): the literals of its calls.
      if (ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)) {
        const helper = node.parent.name.text;
        const values: string[] = [];
        let readable = true;
        const calls = (child: ts.Node) => {
          if (ts.isCallExpression(child) && ts.isIdentifier(child.expression) && child.expression.text === helper) {
            const literal = stringsOf(child.arguments[position]);
            if (literal) values.push(...literal);
            else readable = false;
          }
          ts.forEachChild(child, calls);
        };
        calls(fn.node.body!);
        return readable && values.length > 0 ? values : null;
      }
      // A callback over a list (`['a', 'b'].filter((key) => source[key])`).
      if (position === 0 && ts.isCallExpression(node.parent) && ts.isPropertyAccessExpression(node.parent.expression)) {
        const list = bare(node.parent.expression.expression);
        if (ts.isArrayLiteralExpression(list)) {
          const values = list.elements.map(stringsOf);
          return values.every(Boolean) ? values.flat() as string[] : null;
        }
      }
      return null;
    }
    // A loop over a list (`for (const [key, op] of [['from', '>='], ['to', '<']])`).
    if (ts.isForOfStatement(node) && ts.isVariableDeclarationList(node.initializer)) {
      const binding = node.initializer.declarations[0]?.name;
      const list = bare(node.expression);
      if (!binding || !ts.isArrayLiteralExpression(list)) continue;
      if (ts.isIdentifier(binding) && binding.text === name) {
        const values = list.elements.map(stringsOf);
        return values.every(Boolean) ? values.flat() as string[] : null;
      }
      if (ts.isArrayBindingPattern(binding)) {
        const at = binding.elements.findIndex((element) => ts.isBindingElement(element) && element.name.getText() === name);
        if (at < 0) continue;
        const values = list.elements.map((item) => {
          const tuple = bare(item);
          return ts.isArrayLiteralExpression(tuple) ? stringsOf(tuple.elements[at]) : null;
        });
        return values.every(Boolean) ? values.flat() as string[] : null;
      }
    }
  }
  return null;
}

/**
 * Calls whose result carries the query they are given: `exportListQuery` hands back the list's own
 * query (its search, sort, filters and the list's other parameters).
 */
const CARRIES_THE_QUERY = new Set(['exportListQuery']);

/** An argument at a call: its expression, and the literals it stands for in the caller (a literal, or the caller's own literal argument). */
type CallArg = { expression: ts.Expression; values: string[] | null; file: string };

/**
 * The parameters a function reads from its argument at `index` (or from the property `carrier` of
 * that argument: `{ listQuery: exportListQuery(query) }`): its reads, its type's keys, and those of
 * every function it hands the query to.
 */
function argumentReads(fn: Located, index: number, carrier: string | null, index_: CodeIndex, out: Follow, depth: number, seen: Set<string>, callArgs?: readonly CallArg[]) {
  const label = `${fn.file}#${fn.owner?.name ? `${fn.owner.name.text}.` : ''}${fn.node.name?.getText() ?? '(function)'}`;
  const visitKey = `${label}@${fn.node.pos}:${index}:${carrier ?? ''}:${callArgs?.map((argument) => `${argument.expression.getText()}=${argument.values?.join('|') ?? ''}`).join(',') ?? ''}`;
  if (seen.has(visitKey)) return;
  seen.add(visitKey);
  out.followed.add(label);
  const parameter = fn.node.parameters[index];
  if (!parameter || parameter.dotDotDotToken) {
    out.unresolved.push(`${label}: argument ${index} is not a named parameter`);
    return;
  }
  const names = new Set<string>();
  // `opts.listQuery`, `opts?.listQuery`: the property of a parameter that holds the query.
  const paths = new Set<string>();
  if (ts.isObjectBindingPattern(parameter.name)) {
    for (const element of parameter.name.elements) {
      const property = (element.propertyName ?? element.name).getText();
      if (carrier) { if (property === carrier) names.add(element.name.getText()); }
      else if (element.dotDotDotToken) names.add(element.name.getText());
      else out.keys.add(property);
    }
  } else if (carrier) paths.add(`${parameter.name.getText()}.${carrier}`);
  else names.add(parameter.name.getText());
  if (!carrier) for (const key of index_.typeKeys(parameter.type, fn.file)) out.keys.add(key);
  const body = fn.node.body;
  if (!body || (names.size === 0 && paths.size === 0)) return;
  const pathOf = (expression: ts.Expression) => expression.getText().replace(/\?\./g, '.').replace(/\s+/g, '');
  const isQuery = (expression: ts.Expression): boolean => {
    const inner = bare(expression);
    if (ts.isIdentifier(inner)) return names.has(inner.text);
    if (ts.isPropertyAccessExpression(inner)) return paths.has(pathOf(inner));
    if (ts.isConditionalExpression(inner)) return isQuery(inner.whenTrue) || isQuery(inner.whenFalse);
    if (ts.isCallExpression(inner) && CARRIES_THE_QUERY.has(inner.expression.getText())) return inner.arguments.some(isQuery);
    // `{ ...query, page: 1 }`: the object carries the query's parameters.
    return ts.isObjectLiteralExpression(inner) && inner.properties.some((property) => ts.isSpreadAssignment(property) && isQuery(property.expression));
  };
  // The names the query takes in the body: `const filters = query ?? {}`, `const copy = { ...query }`, `const { a, ...rest } = query`, `const { listQuery } = opts`.
  let grew = true;
  const grow = (name: string) => { if (!names.has(name)) { names.add(name); grew = true; } };
  while (grew) {
    grew = false;
    const alias = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && node.initializer) {
        if (isQuery(node.initializer)) {
          if (ts.isIdentifier(node.name)) grow(node.name.text);
          if (ts.isObjectBindingPattern(node.name)) {
            for (const element of node.name.elements) {
              if (element.dotDotDotToken) grow(element.name.getText());
              else out.keys.add((element.propertyName ?? element.name).getText());
            }
          }
        } else if (ts.isObjectBindingPattern(node.name)) {
          for (const element of node.name.elements) {
            const property = (element.propertyName ?? element.name).getText();
            if (paths.has(`${pathOf(bare(node.initializer))}.${property}`)) grow(element.name.getText());
          }
        }
      }
      ts.forEachChild(node, alias);
    };
    alias(body);
  }
  const resolve = (callee: ts.Expression): Located | null => {
    if (ts.isIdentifier(callee)) {
      // A helper declared in the function itself (`const side = (picked) => …`).
      let local: FunctionNode | null = null;
      const find = (node: ts.Node) => {
        if (!local && ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === callee.text && node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) local = node.initializer;
        if (!local && ts.isFunctionDeclaration(node) && node.name?.text === callee.text && node !== fn.node) local = node;
        if (!local) ts.forEachChild(node, find);
      };
      find(body);
      return local ? { file: fn.file, node: local, owner: fn.owner } : index_.functionOf(callee.text, fn.file);
    }
    if (!ts.isPropertyAccessExpression(callee)) return null;
    if (ts.isIdentifier(callee.expression)) {
      const inNamespace = index_.namespaceFunction(callee.expression.text, callee.name.text, fn.file);
      if (inNamespace) return inNamespace;
    }
    if (callee.expression.kind === ts.SyntaxKind.ThisKeyword) return fn.owner?.name ? index_.methodOf(fn.owner.name.text, callee.name.text) : null;
    if (ts.isPropertyAccessExpression(callee.expression) && callee.expression.expression.kind === ts.SyntaxKind.ThisKeyword) {
      const held = fn.owner ? index_.memberClass(fn.owner, callee.expression.name.text) : null;
      return held ? index_.methodOf(held, callee.name.text) : null;
    }
    if (ts.isIdentifier(callee.expression)) return index_.methodOf(callee.expression.text, callee.name.text);
    return null;
  };
  const follow = (node: ts.CallExpression, position: number, inner: string | null) => {
    const calleeText = node.expression.getText();
    if (NAMES_NO_PARAMETER.has(calleeText) || READ_ELSEWHERE.has(calleeText)) return;
    // `schema.safeParse(query)`: the keys of the schema, given here or by the caller.
    if (ts.isPropertyAccessExpression(node.expression) && ['parse', 'safeParse'].includes(node.expression.name.text)) {
      const holder = bare(node.expression.expression);
      const position = ts.isIdentifier(holder) ? fn.node.parameters.findIndex((parameter) => parameter.name.getText() === holder.text) : -1;
      const schema = position >= 0 ? callArgs?.[position]?.expression : holder;
      const keys = schema ? index_.schemaKeys(schema, position >= 0 ? callArgs![position].file : fn.file) : null;
      if (keys) {
        for (const key of keys) out.keys.add(key);
        return;
      }
    }
    if (depth >= FOLLOW_DEPTH) {
      out.unresolved.push(`${label}: ${calleeText}(…) is deeper than ${FOLLOW_DEPTH} calls`);
      return;
    }
    // `(exportAll ? parseExportPagination : parsePagination)(query)`: both functions.
    const callee = bare(node.expression);
    const callees = ts.isConditionalExpression(callee) ? [callee.whenTrue, callee.whenFalse] : [callee];
    const args = node.arguments.map((argument) => ({ expression: argument, values: keyLiterals(argument, fn, callArgs), file: fn.file }));
    for (const one of callees) {
      const target = resolve(bare(one));
      if (target) argumentReads(target, position, inner, index_, out, depth + 1, seen, args);
      else out.unresolved.push(`${label}: ${one.getText()}(…) hands the query to code the analysis cannot read`);
    }
  };
  const read = (node: ts.Node) => {
    const held = (expression: ts.Expression) => isQuery(expression) && (ts.isIdentifier(bare(expression)) || ts.isPropertyAccessExpression(bare(expression)));
    if ((ts.isPropertyAccessExpression(node) || ts.isPropertyAccessChain(node)) && held(node.expression)) out.keys.add(node.name.text);
    // A key built with `Symbol(…)` is the server's own: no address can send it.
    const own = ts.isElementAccessExpression(node) && ts.isIdentifier(node.argumentExpression) ? index_.constantOf(node.argumentExpression.text, fn.file)?.value : undefined;
    const ownKey = !!own && ts.isCallExpression(own) && own.expression.getText() === 'Symbol';
    if (ts.isElementAccessExpression(node) && !ownKey && held(node.expression)) {
      const literals = keyLiterals(node.argumentExpression, fn, callArgs);
      if (literals) for (const key of literals) out.keys.add(key);
      else out.unresolved.push(`${label}: reads ${node.getText()}`);
    }
    if (ts.isCallExpression(node)) {
      node.arguments.forEach((argument, position) => {
        if (isQuery(argument)) follow(node, position, null);
        // `{ listQuery: exportListQuery(query) }`: the property that carries the query.
        const object = bare(argument);
        if (ts.isObjectLiteralExpression(object)) {
          for (const property of object.properties) {
            if (ts.isPropertyAssignment(property) && isQuery(property.initializer)) follow(node, position, property.name.getText());
            if (ts.isShorthandPropertyAssignment(property) && names.has(property.name.text)) follow(node, position, property.name.text);
          }
        }
      });
    }
    ts.forEachChild(node, read);
  };
  read(body);
}

export type ExportRouteParams = {
  /** The parameters, with the routes (`<file>#<method>`) that read each one. */
  params: Record<string, string[]>;
  /** The export routes found. */
  routes: string[];
  /** The `reportExportRequest` calls whose keys could not be read: none, or the spec fails. */
  unread: string[];
  /** The functions of other files and classes a route's query was followed into. */
  followed: string[];
  /** The places a route hands its query to code the analysis cannot read: none, or the spec fails. */
  unresolved: string[];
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
  const code = new CodeIndex(sources);
  const followed = new Set<string>();
  const unresolved: string[] = [];
  for (const source of sources) {
    const visit = (node: ts.Node) => {
      if (ts.isMethodDeclaration(node) && isExportRoute(node)) {
        const owner = ts.isClassDeclaration(node.parent) && node.parent.name ? `${node.parent.name.text}.` : '';
        const route = `${source.file}#${owner}${node.name.getText()}`;
        routes.push(route);
        node.parameters.forEach((parameter, position) => {
          for (const decorator of decoratorsOf(parameter)) {
            const call = decorator.expression;
            if (!ts.isCallExpression(call) || call.expression.getText() !== 'Query') continue;
            if (call.arguments[0] && ts.isStringLiteral(call.arguments[0])) add(call.arguments[0].text, route);
            // The whole query: what the route reads of it, and every function it hands it to.
            else if (call.arguments.length === 0) {
              const follow: Follow = { keys: new Set(), followed, unresolved };
              argumentReads({ file: source.file, node, owner: ts.isClassDeclaration(node.parent) ? node.parent : undefined }, position, null, code, follow, 0, new Set());
              for (const key of follow.keys) add(key, route);
            }
          }
        });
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
    followed: [...followed].filter((label) => !routes.includes(label)).sort(),
    unresolved: [...new Set(unresolved)].sort(),
  };
}

/** Every value of a union type, checked by the compiler: a value missing from the list fails to compile. */
const allOf = <T extends string>() => <const V extends readonly T[]>(values: V & ([Exclude<T, V[number]>] extends [never] ? unknown : never)): readonly string[] => values;

const COLUMNS = allOf<MetricKey>()(['budget', 'revision', 'forecast', 'follow_up', 'landing']);
const FLAG = ['true', 'false'];
const YEAR_COLUMNS = ['2026:budget', '2027:landing'];

type Declared = Readonly<Record<string, readonly string[] | null>>;

/**
 * The declarations of several sources, merged: a parameter with a closed list in one source and
 * none in another (a report's grouping that may also name a dimension) keeps its list; two
 * different lists for the same parameter fail, whatever the order of the sources.
 */
export function mergeDeclarations(sources: Record<string, Declared>): Record<string, readonly string[] | null> {
  const out: Record<string, readonly string[] | null> = {};
  const from: Record<string, string> = {};
  const conflicts: string[] = [];
  for (const [source, entries] of Object.entries(sources)) {
    for (const [key, values] of Object.entries(entries)) {
      const known = out[key];
      if (!(key in out) || known === null) {
        out[key] = values ?? known ?? null;
        if (values) from[key] = source;
      } else if (values && JSON.stringify([...values].sort()) !== JSON.stringify([...known].sort())) {
        conflicts.push(`${key}: ${from[key]} and ${source} declare different lists`);
      }
    }
  }
  if (conflicts.length > 0) throw new Error(`Export parameters declared twice: ${conflicts.join('; ')}`);
  return out;
}

const CLOSED_LISTS: Declared = {
  // Common to the files the server builds.
  format: ['csv', 'xlsx'],
  language: ['en', 'fr', 'de', 'es'],
  lang: ['en', 'fr', 'de', 'es'],
  tz: null,
  timeZone: null,
  // A list's export: the data or the template, what the list shows or every row, its columns, search, sort and column filters.
  scope: ['data', 'template', 'all', 'opex', 'capex'],
  // The nature the neutral budget line list and budget file export are given (`/budget-lines…?nature=`).
  nature: ['opex', 'capex'],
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
  handling: ACTION_FILTER_STATES,
  horizon_months: null,
  related_object_type: ['spend_item', 'capex_item', 'contract', 'project', 'incident'],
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
  // The lists' own parameters, read by the services the routes hand their query to.
  page: null,
  limit: null,
  offset: null,
  years: null,
  includeDisabled: FLAG,
  active: FLAG,
  include_inactive: FLAG,
  include: null,
  consolidationStatus: CONSOLIDATION_STATUSES,
  budget_year: null,
  budget_column: SUMMARY_COLUMNS.map((column) => column.measure),
  // The audit log's own list: its tables (named as the tables), actions, sources and people.
  q_tables: null,
  table_name: null,
  action: null,
  source: null,
  user_id: null,
  from: null,
  to: null,
  // The vulnerabilities list (`VulnerabilitiesPage.tsx`): its alerts choice, exploited only, the marks of the applications, the estate, and its column filters.
  alerts: ['included', 'excluded', 'all'],
  exploited: ['yes', 'no'],
  application_marks: ['critical', 'external_facing'],
  estate: ['1', '0'],
  // What the updates to make leave open, behind the figures of their summary.
  outcome: ['partly_closed', 'not_closed', 'out_of_alerts'],
  // The id of an email: the detail says only that the list was that of one email.
  digest: null,
  severity: null,
  state: null,
  epss: null,
  editor: null,
  technology: null,
  asset: null,
  application: null,
  // The portfolio, applications and tasks lists: the person or team the page scopes them to.
  involvedUserId: null,
  involvedTeamId: null,
  ownerUserId: null,
  ownerTeamId: null,
  assigneeUserId: null,
  applicationId: null,
  assetId: null,
  application_id: null,
  asset_id: null,
  axis_id: null,
  // The interface file: the instance selection of the usage reads.
  used_environment: null,
  exclude_environment: null,
  outside_interface_instance_environment: FLAG,
  cross_environment: FLAG,
  cross_source_environment: null,
  cross_target_environment: null,
  app_instance_id: null,
  app_instance_role: ['source', 'target', 'middleware'],
  application_role: ['source', 'target', 'middleware'],
  file_version: ['1', '2', 'auto'],
  // Set by the server itself on the query it hands its list (`{ ...listQuery, __export: true }`): never stored.
  __export: null,
  __classificationExport: null,
};

/**
 * How each parameter an export route reads (`exportRouteParams`) reads in the audit detail: the
 * values of a closed list, each named in the reader's language (from the server's lists and types),
 * or null for a value the person typed or picked (a year, a search, a record, a number). A
 * parameter the routes read with no entry here fails the spec; the web app's coverage test fails
 * on a parameter or a value without its label. The records and settings an export names
 * (`EXPORT_QUERY_REFERENCES`) are values the person picked.
 */
export const EXPORT_PARAM_VALUES: Readonly<Record<string, readonly string[] | null>> = mergeDeclarations({
  'closed lists': CLOSED_LISTS,
  'export query references': Object.fromEntries(Object.keys(EXPORT_QUERY_REFERENCES).map((key) => [key, null])),
});

/**
 * A guard on the common filter compiler: each grid filter form with the SQL it compiles to
 * (`ag-grid-filtering.ts`): each filter type and each operator its code names, on a column of the
 * matching type, in the grid's own shape (a text, a number, a range, both dates of a date filter,
 * null when unused). An operator a type does not read falls to the server's default, `contains`.
 */
export function gridFilterForms(): Array<{ model: Record<string, unknown>; sql: string; params: Record<string, unknown> }> {
  const file = backendPath('src', 'common', 'ag-grid-filtering.ts');
  const tree = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const operators = new Set<string>();
  const literals = (node: ts.Node) => {
    if (ts.isStringLiteral(node)) operators.add(node.text);
    ts.forEachChild(node, literals);
  };
  const visit = (node: ts.Node) => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken && ts.isStringLiteral(node.right) && /(^|\.)type$/.test(node.left.getText(tree))) operators.add(node.right.text);
    if (ts.isCaseClause(node) && ts.isStringLiteral(node.expression)) operators.add(node.expression.text);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ['numericComparableTypes', 'type'].includes(node.name.text)) literals(node.initializer);
    ts.forEachChild(node, visit);
  };
  visit(tree);
  const shapes: Record<string, { dataType: FilterDataType; values: Array<Record<string, unknown>> }> = {
    text: { dataType: 'string', values: [{}, { filter: 'abc' }] },
    number: { dataType: 'number', values: [{}, { filter: 5000 }, { filter: 5000, filterTo: 6000 }] },
    date: { dataType: 'date', values: [{ dateFrom: null, dateTo: null }, { dateFrom: '2026-01-31 00:00:00', dateTo: null }, { dateFrom: '2026-01-31 00:00:00', dateTo: '2026-03-01 00:00:00' }] },
  };
  const compiled = (model: Record<string, unknown>, dataType: FilterDataType) => {
    try {
      return compileAgFilterCondition(model, { expression: 'col', dataType }, createParamNameGenerator());
    } catch {
      return null;
    }
  };
  const forms: Array<{ model: Record<string, unknown>; sql: string; params: Record<string, unknown> }> = [];
  for (const model of [{ filterType: 'set', values: ['Acme'] }, { filterType: 'set', values: ['Acme'], mode: 'exclude' }]) {
    const sql = compiled(model, 'string');
    if (sql) forms.push({ model, ...sql });
  }
  for (const [filterType, shape] of Object.entries(shapes)) {
    for (const type of [...operators].sort()) {
      for (const values of shape.values) {
        const model = { filterType, type, ...values };
        const sql = compiled(model, shape.dataType);
        if (sql) {
          forms.push({ model, ...sql });
          break;
        }
      }
    }
  }
  return forms;
}
