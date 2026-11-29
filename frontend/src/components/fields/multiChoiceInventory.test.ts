import { describe, expect, it } from 'vitest';

// Every multiple choice of the interface goes through `MultiChoiceField`: the same closed text,
// the same list (chosen values first, a search, keyboard moves) on every screen. This reads the
// sources and refuses an `Autocomplete`, a `Select` or a `TextField select` that carries
// `multiple` anywhere else. A file input (`<input type="file" multiple>`) and the relation
// picker's own `multiple` prop are other elements: they are not read.
// The frontend type-checks without Node's types: the two calls this test needs, typed here.
type DirEntry = { name: string; isDirectory(): boolean };
type NodeFs = {
  readdirSync(dir: string, options: { withFileTypes: true }): DirEntry[];
  readFileSync(file: string, encoding: 'utf8'): string;
};
const nodeProcess = (globalThis as unknown as { process: { cwd(): string; getBuiltinModule(id: 'node:fs'): NodeFs } }).process;

const FIELD_FILE = 'components/fields/MultiChoiceField.tsx';
/**
 * Files that still hold their own multiple choice, with the reason. Each must still hold one:
 * a file that no longer does leaves this list.
 */
const WAITING: Record<string, string> = {
  // Its filter grid is rewritten in a change of its own, which moves the data sources filter
  // to the common field.
  'pages/admin/master-data/MasterDataCopyPage.tsx': 'filter grid rewritten separately',
};

function sourceFiles(dir: string, prefix = ''): string[] {
  const fs = nodeProcess.getBuiltinModule('node:fs');
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const path = `${prefix}${entry.name}`;
    if (entry.isDirectory()) out.push(...sourceFiles(`${dir}/${entry.name}`, `${path}/`));
    else if (entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx')) out.push(path);
  }
  return out;
}

/** The opening tag that starts at `start` (`<Name ...>`), braces, strings and type arguments skipped. */
function openingTag(text: string, start: number): string {
  let braces = 0;
  let angles = 0;
  let quote: string | null = null;
  for (let i = start + 1; i < text.length; i += 1) {
    const char = text[i];
    if (quote) {
      if (char === '\\') i += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') quote = char;
    else if (char === '{') braces += 1;
    else if (char === '}') braces -= 1;
    else if (braces === 0 && char === '<') angles += 1;
    else if (braces === 0 && char === '>' && text[i - 1] !== '=') {
      if (angles === 0) return text.slice(start, i + 1);
      angles -= 1;
    }
  }
  return text.slice(start);
}

/** The lines of a file where an Autocomplete, a Select or a TextField carries `multiple`. */
function multipleChoices(text: string): number[] {
  const lines: number[] = [];
  const tag = /<(Autocomplete|Select|TextField)\b/g;
  for (let match = tag.exec(text); match; match = tag.exec(text)) {
    const opening = openingTag(text, match.index);
    if (/(^|[\s{,])multiple(\s*[=}\s/>]|$)/.test(opening.replace(/multiple\s*:/g, '')) || /\bmultiple\s*:\s*true\b/.test(opening)) {
      lines.push(text.slice(0, match.index).split('\n').length);
    }
  }
  return lines;
}

describe('multiple-choice fields', () => {
  const fs = nodeProcess.getBuiltinModule('node:fs');
  const root = `${nodeProcess.cwd()}/src`;
  const found = Object.fromEntries(
    sourceFiles(root)
      .map((file) => [file, multipleChoices(fs.readFileSync(`${root}/${file}`, 'utf8'))] as const)
      .filter(([, lines]) => lines.length > 0),
  );

  it('sees the multiple choice of the common field itself', () => {
    expect(found[FIELD_FILE]?.length ?? 0).toBeGreaterThan(0);
  });

  it('finds no other multiple choice than the common field', () => {
    const others = Object.entries(found)
      .filter(([file]) => file !== FIELD_FILE && !(file in WAITING))
      .map(([file, lines]) => `${file}:${lines.join(',')}`);
    expect(others).toEqual([]);
  });

  it('lists a waiting file only while it still holds its own multiple choice', () => {
    expect(Object.keys(WAITING).filter((file) => !found[file])).toEqual([]);
  });
});
