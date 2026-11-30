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
export const AUDIT_CALL = /audit\.log|logAudit|writeAuditLogs?|logTenantAction|AuditEntry|logSecurityEvent|this\.audit/;

const LINE_WINDOW = 6;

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

function readSource(file: string): Source | null {
  const full = backendPath('src', file);
  return fs.existsSync(full) ? sourceOf(file, fs.readFileSync(full, 'utf8')) : null;
}

/** The literal names of a table: its own, and the table a CAPEX label stands for. */
function tableLiterals(table: string): string[] {
  const bases = Object.entries(CAPEX_AUDIT_LABELS).filter(([, label]) => label === table).map(([base]) => base);
  return [table, ...bases].flatMap((name) => [`'${name}'`, `"${name}"`]);
}

/**
 * Whether a piece of a source names `table`: as a literal, or through a constant it uses, declared
 * in the same source or imported from a relative module of the server, whose value names it.
 */
function namesTable(source: Source, text: string, table: string, load: (file: string) => Source | null): boolean {
  const literals = tableLiterals(table);
  if (literals.some((literal) => text.includes(literal))) return true;
  const identifiers = new Set(text.match(/\b[A-Za-z_$][\w$]*\b/g) ?? []);
  const local = constantsOf(source);
  for (const name of identifiers) {
    if (literals.some((literal) => local.get(name)?.includes(literal))) return true;
  }
  for (const [name, module] of importsOf(source)) {
    if (!identifiers.has(name)) continue;
    const imported = load(`${module}.ts`);
    if (imported && literals.some((literal) => constantsOf(imported).get(name)?.includes(literal))) return true;
  }
  return false;
}

/** The function `name` of a source, with the functions it calls one level down: of the same source, or imported from a relative module. */
function piecesOf(source: Source, name: string, load: (file: string) => Source | null): Array<{ source: Source; text: string }> | null {
  const functions = functionsOf(source);
  const node = functions.get(name);
  if (!node) return null;
  const own = node.getText(source.tree);
  const calls = (other: string) => new RegExp(`\\b(?:this\\.)?${other.split('.').pop()!.replace(/\$/g, '\\$')}\\(`).test(own);
  const pieces = [{ source, text: own }];
  for (const [other, otherNode] of functions) if (other !== name && calls(other)) pieces.push({ source, text: otherNode.getText(source.tree) });
  for (const [imported, module] of importsOf(source)) {
    if (!calls(imported)) continue;
    const target = load(`${module}.ts`);
    const targetNode = target && functionsOf(target).get(imported);
    if (target && targetNode) pieces.push({ source: target, text: targetNode.getText(target.tree) });
  }
  return pieces;
}

/**
 * Why `writer` is not a writer of `table`, or null when it is: its function exists in its file and
 * writes an audit entry of the table, itself or through a function it calls (`this.audit(...)`, a
 * run of another module). A `table` of null checks the audit call only: the writer takes its table
 * from a registry, which the caller checks.
 */
export function writerProblem(writer: string, table: string | null, load: (file: string) => Source | null = readSource): string | null {
  const anchor = parseWriterAnchor(writer);
  if (!anchor) return `${writer}: not <file>#<function>`;
  const source = load(anchor.file);
  if (!source) return `${writer}: no such file`;
  let pieces: Array<{ source: Source; text: string }>;
  if ('name' in anchor) {
    const found = piecesOf(source, anchor.name, load);
    if (!found) return `${writer}: no function ${anchor.name} in ${anchor.file}`;
    pieces = found;
  } else {
    pieces = [{ source, text: source.text.split('\n').slice(Math.max(0, anchor.line - 1 - LINE_WINDOW), anchor.line + LINE_WINDOW).join('\n') }];
  }
  if (!pieces.some((piece) => AUDIT_CALL.test(piece.text))) return `${writer}: writes no audit entry`;
  if (table !== null && !pieces.some((piece) => namesTable(piece.source, piece.text, table, load))) return `${writer}: writes no entry of ${table}`;
  return null;
}
