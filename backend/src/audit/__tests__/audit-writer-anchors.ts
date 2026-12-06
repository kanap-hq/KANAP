import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { backendPath } from '../../common/__tests__/backend-root';
import { CAPEX_AUDIT_LABELS } from '../../spend/budget-nature';

/**
 * The writer a case of the web app's audit detail fixture names: `<file>#<function>`, the file under
 * `backend/src/` and the function or method that writes the entry (`Class.method` for a method, the
 * variable or property name for an arrow function). A writer with no named function to point to
 * would keep `<file>:<line>`, checked within six lines of it; none does today. Not a spec itself.
 */
export type WriterAnchor = { file: string; name: string } | { file: string; line: number };

export function parseWriterAnchor(writer: string): WriterAnchor | null {
  const named = /^([\w./-]+\.ts)#([\w.$]+)$/.exec(writer);
  if (named) return { file: named[1], name: named[2] };
  const lined = /^([\w./-]+\.ts):(\d+)$/.exec(writer);
  return lined ? { file: lined[1], line: Number(lined[2]) } : null;
}

/** What writes to the audit log, as the server's writers call it. */
export const AUDIT_CALL = /\baudit\.log\s*\(|\blogAudit\s*\(|\bwriteAuditLogs?\s*\(|\blogTenantAction\s*\(|\blogSecurityEvent\s*\(|\bthis\.audit\s*\(/;

/**
 * A function that builds an entry (`): AuditEntry`) for its caller to write. It counts as a writer
 * only where the server writes what it builds (`builderWriteSites`).
 */
const ENTRY_BUILDER = /\):\s*AuditEntry\b/;

/** The functions that write the entries they are given. */
const WRITE_CALLS = new Set(['writeAuditLog', 'writeAuditLogs']);

const LINE_WINDOW = 6;

/** A text matched as itself inside a regular expression: every special character escaped. */
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

type Source = { file: string; text: string; tree: ts.SourceFile };

function nodeName(node: ts.Node): string | null {
  if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && node.name) {
    const owner = ts.isMethodDeclaration(node) && ts.isClassDeclaration(node.parent) && node.parent.name ? `${node.parent.name.text}.` : '';
    return `${owner}${node.name.getText()}`;
  }
  if ((ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && node.parent) {
    const parent = node.parent;
    if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text;
    if (ts.isPropertyAssignment(parent)) return parent.name.getText();
  }
  return null;
}

/** Every named function of a source, by name (the first of a name wins). */
function functionsOf(source: Source): Map<string, ts.Node> {
  const out = new Map<string, ts.Node>();
  const visit = (node: ts.Node) => {
    const name = nodeName(node);
    if (name && !out.has(name)) out.set(name, node);
    ts.forEachChild(node, visit);
  };
  visit(source.tree);
  return out;
}

/** The text of the const declarations of a source, by name. */
function constantsOf(source: Source): Map<string, string> {
  const out = new Map<string, string>();
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) out.set(node.name.text, node.initializer.getText(source.tree));
    ts.forEachChild(node, visit);
  };
  visit(source.tree);
  return out;
}

/** The relative modules a source imports each name from. */
function importsOf(source: Source): Map<string, string> {
  const out = new Map<string, string>();
  for (const statement of source.tree.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const from = statement.moduleSpecifier.text;
    if (!from.startsWith('.')) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) out.set(element.name.text, path.posix.join(path.posix.dirname(source.file), from));
  }
  return out;
}

export function sourceOf(file: string, text: string): Source {
  return { file, text, tree: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true) };
}

const readSources = new Map<string, Source | null>();

/**
 * A file under `backend/src/`, read and parsed once per process: the spec reads each server file for
 * every writer it checks. Only the spec loads this module; the files do not change while it runs.
 */
export function readSource(file: string): Source | null {
  if (!readSources.has(file)) {
    const full = backendPath('src', file);
    readSources.set(file, fs.existsSync(full) ? sourceOf(file, fs.readFileSync(full, 'utf8')) : null);
  }
  return readSources.get(file)!;
}

let serverFileList: string[] | null = null;

/** The server's source files, under `backend/src/`, specs and test helpers left out. */
export function serverFiles(): string[] {
  serverFileList ??= (fs.readdirSync(backendPath('src'), { recursive: true }) as string[])
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => file.endsWith('.ts') && !file.includes('__tests__') && !file.endsWith('.spec.ts'));
  return serverFileList;
}

/** The name of the function a node sits in, the nearest named one. */
function enclosingName(node: ts.Node): string | null {
  for (let at: ts.Node | undefined = node.parent; at; at = at.parent) {
    const name = nodeName(at);
    if (name) return name;
  }
  return null;
}

/**
 * The functions that write the entries the builder `name` of `file` builds: a call of
 * `writeAuditLog(s)` given the builder's call, or a variable the same function set from it
 * (`const entry = exportEventEntry(...); writeAuditLog(manager, entry)`). The builder is the one of
 * that file: called in its own file, or imported from it.
 */
export function builderWriteSites(file: string, name: string, load: (file: string) => Source | null = readSource, files: readonly string[] = serverFiles()): Array<{ file: string; name: string }> {
  const module = file.replace(/\.ts$/, '');
  const sites = new Map<string, { file: string; name: string }>();
  const called = new RegExp(`(?<![.\\w$])${escapeRegExp(name)}\\s*\\(`);
  for (const candidate of files) {
    const source = load(candidate);
    if (!source || !source.text.includes(name) || ![...WRITE_CALLS].some((call) => source.text.includes(call))) continue;
    const imported = importsOf(source).get(name);
    if (candidate !== file && !(imported && path.posix.normalize(imported) === module)) continue;
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && WRITE_CALLS.has(node.expression.getText(source.tree))) {
        // The named function around the call (a callback inside it sees its variables).
        const scope = (() => {
          for (let at: ts.Node | undefined = node.parent; at; at = at.parent) if (nodeName(at)) return at.getText(source.tree);
          return source.text;
        })();
        const writes = node.arguments.some((argument) => {
          const text = argument.getText(source.tree);
          if (called.test(text)) return true;
          return [...text.matchAll(/\b([A-Za-z_$][\w$]*)\b/g)].some((match) => new RegExp(`\\b(?:const|let)\\s+${escapeRegExp(match[1])}\\s*=\\s*(?:await\\s+)?${escapeRegExp(name)}\\s*\\(`).test(scope));
        });
        const at = enclosingName(node);
        if (writes && at) sites.set(`${candidate}#${at}`, { file: candidate, name: at });
      }
      ts.forEachChild(node, visit);
    };
    visit(source.tree);
  }
  return [...sites.values()];
}

/** The literal names of a table: its own, and the table a CAPEX label stands for. */
function tableLiterals(table: string): string[] {
  const bases = Object.entries(CAPEX_AUDIT_LABELS).filter(([, label]) => label === table).map(([base]) => base);
  return [table, ...bases].flatMap((name) => [`'${name}'`, `"${name}"`]);
}

/**
 * Whether a piece of a source names `table`: as a literal, or through a constant it uses, declared
 * in the same source or imported from a relative module of the server, whose value names it. A
 * constant read through a property (`SCOPES[scope].items`) names the table of that property only.
 */
function namesTable(source: Source, text: string, table: string, load: (file: string) => Source | null): boolean {
  const literals = tableLiterals(table);
  if (literals.some((literal) => text.includes(literal))) return true;
  const imports = importsOf(source);
  const initializer = (name: string): string | undefined => {
    const local = constantsOf(source).get(name);
    if (local !== undefined) return local;
    const module = imports.get(name);
    const imported = module ? load(`${module}.ts`) : null;
    return imported ? constantsOf(imported).get(name) : undefined;
  };
  for (const match of text.matchAll(/\b([A-Za-z_$][\w$]*)((?:\[[^\]]*\])?\.([A-Za-z_$][\w$]*))?/g)) {
    const own = initializer(match[1]);
    // An alias of a constant (`const t = SCOPES[scope]`) reads as that constant.
    const alias = own === undefined ? null : /^([A-Za-z_$][\w$]*)(?:\[[^\]]*\])?$/.exec(own.trim());
    const value = alias ? initializer(alias[1]) ?? own : own;
    if (value === undefined) continue;
    const property = match[3];
    if (property ? literals.some((literal) => new RegExp(`\\b${escapeRegExp(property)}\\s*:\\s*${escapeRegExp(literal)}`).test(value)) : literals.some((literal) => value.includes(literal))) return true;
  }
  return false;
}

/** The expressions a piece gives as an entry's table (`table: auditTableOf(scope, SCOPES[scope].items)`), read to the end of the expression. */
function tableExpressions(text: string): string {
  const out: string[] = [];
  for (const match of text.matchAll(/\btable\s*:\s*/g)) {
    let depth = 0;
    let end = match.index! + match[0].length;
    for (; end < text.length; end += 1) {
      const char = text[end];
      if ('([{'.includes(char)) depth += 1;
      else if (')]}'.includes(char)) { if (depth === 0) break; depth -= 1; }
      else if ((char === ',' || char === '\n' || char === ';') && depth === 0) break;
    }
    out.push(text.slice(match.index! + match[0].length, end));
  }
  return out.join('\n');
}

/**
 * The function `name` of a source, with the functions it calls one level down: a method of its own
 * class called as `this.<method>(`, or a function of the same file called by its bare name
 * (`fn(`, never `<object>.fn(`). Nothing else is followed: a call on another object
 * (`repo.save(`) names another function, whatever its name.
 */
function piecesOf(source: Source, name: string): Array<{ name: string; text: string }> | null {
  const functions = functionsOf(source);
  const node = functions.get(name);
  if (!node) return null;
  const own = node.getText(source.tree);
  const owner = name.includes('.') ? name.slice(0, name.lastIndexOf('.')) : null;
  const pieces = [{ name, text: own }];
  for (const [other, otherNode] of functions) {
    if (other === name) continue;
    const dot = other.lastIndexOf('.');
    const called = dot >= 0
      ? owner !== null && other.slice(0, dot) === owner && new RegExp(`\\bthis\\.${escapeRegExp(other.slice(dot + 1))}\\(`).test(own)
      : new RegExp(`(?<![.\\w$])${escapeRegExp(other)}\\(`).test(own);
    if (called) pieces.push({ name: other, text: otherNode.getText(source.tree) });
  }
  return pieces;
}

/** Whether the function `name` of a source builds an entry for its caller to write, and writes none itself. */
export function isEntryBuilder(source: Source, name: string): boolean {
  const node = functionsOf(source).get(name);
  const text = node?.getText(source.tree) ?? '';
  return ENTRY_BUILDER.test(text) && !AUDIT_CALL.test(text);
}

function parseErrors(source: Source): number {
  return ((source.tree as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics ?? []).length;
}

/**
 * The source with the audit calls of the function `name` taken out, each call kept as a call of
 * another function (`this.audit.log(` becomes `this.audit.removedCall(`): what the mutation probe of
 * the spec reads. A probe that breaks the parse of the source throws.
 */
export function withoutAuditCalls(source: Source, name: string): Source | null {
  const node = functionsOf(source).get(name);
  if (!node) return null;
  const [start, end] = [node.getStart(source.tree), node.getEnd()];
  const body = source.text.slice(start, end).replace(new RegExp(AUDIT_CALL.source, 'g'), (call) => call.replace(/[A-Za-z_$][\w$]*(\s*\()$/, 'removedCall$1'));
  const mutated = sourceOf(source.file, source.text.slice(0, start) + body + source.text.slice(end));
  if (parseErrors(mutated) > parseErrors(source)) throw new Error(`${source.file}#${name}: the probe breaks the parse of the source`);
  return mutated;
}

/**
 * Why `writer` is not a writer of `table`, or null when it is: its function exists in its file and
 * writes an audit entry of the table, itself or through a function it calls (`this.audit(...)`, a
 * run of another module). A `table` of null checks the audit call only: the writer takes its table
 * from a registry, which the caller checks.
 */
export function writerProblem(writer: string, table: string | null, load: (file: string) => Source | null = readSource, files?: readonly string[]): string | null {
  const found = writingPieces(writer, table, load, files);
  return typeof found === 'string' ? found : null;
}

/**
 * The functions that write `writer`'s entry of `table` (itself, or the helpers it calls), or why
 * there are none.
 */
export function writingPieces(writer: string, table: string | null, load: (file: string) => Source | null = readSource, files?: readonly string[]): string[] | string {
  const anchor = parseWriterAnchor(writer);
  if (!anchor) return `${writer}: not <file>#<function>`;
  const source = load(anchor.file);
  if (!source) return `${writer}: no such file`;
  let pieces: Array<{ name: string; text: string }>;
  if ('name' in anchor) {
    const found = piecesOf(source, anchor.name);
    if (!found) return `${writer}: no function ${anchor.name} in ${anchor.file}`;
    pieces = found;
  } else {
    pieces = [{ name: `:${anchor.line}`, text: source.text.split('\n').slice(Math.max(0, anchor.line - 1 - LINE_WINDOW), anchor.line + LINE_WINDOW).join('\n') }];
  }
  // An entry builder writes only where the server writes what it builds.
  const writing = pieces.filter((piece) => AUDIT_CALL.test(piece.text)
    || (ENTRY_BUILDER.test(piece.text) && builderWriteSites(anchor.file, piece.name, load, files ?? (load === readSource ? serverFiles() : [anchor.file])).length > 0));
  if (writing.length === 0) return `${writer}: writes no audit entry`;
  // The audit call and the table sit in the same piece: the one that writes the entry.
  // The table is the one the entry names (`table: <expression>`), never another one the piece reads.
  const named = table === null ? writing : writing.filter((piece) => namesTable(source, tableExpressions(piece.text), table, load));
  if (named.length === 0) return `${writer}: writes no entry of ${table}`;
  return named.map((piece) => piece.name);
}
