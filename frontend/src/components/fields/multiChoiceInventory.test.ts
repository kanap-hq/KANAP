import { describe, expect, it } from 'vitest';

// Every multiple choice of the interface goes through `MultiChoiceField`: the same closed text,
// the same list (chosen values first, a search, keyboard moves) on every screen. This reads the
// sources and refuses an `Autocomplete`, a `Select` or a `TextField select` that carries
// `multiple` anywhere else, and a `Popover` or a `Menu` holding check boxes outside the files listed.
// The floating filters of the grids (`CheckboxSetFilter`) are no choice fields: the grid hosts
// their list of check boxes, and they are not searched. A file input (`<input type="file" multiple>`) and the relation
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

/**
 * A list of check boxes in a popover or a menu: the other form a multiple choice takes. The files
 * that keep one, with the reason. Each must still hold one: a file that no longer does leaves this list.
 */
const CHECKBOX_LISTS: Record<string, string> = {
  // Which columns a grid shows: a setting of the view, not a value of a record.
  'components/ServerDataGrid.tsx': 'column chooser',
  'pages/it/workspace/InterfaceMappingTab.tsx': 'column chooser of the mapping rules',
  // Rows ticked, then added together by one confirmation: a picker of new links, not a value.
  'components/workspace/RelationAddPicker.tsx': 'add picker confirmed at once',
  'pages/it/workspace/TechnologyServersProposal.tsx': 'proposal confirmed at once',
  // The protocols open from a line of text items (a connection's bar, a hop of its path): the
  // common field's closed box would change that line, so they keep their own list for now.
  'pages/it/workspace/ConnectionMetadataBar.tsx': 'protocols of the connection bar',
  'pages/it/workspace/ConnectionPathSection.tsx': 'protocols of a hop',
};

/** Filter bars that are not a `ReportFilter`: their single-value choices are read too. */
const FILTER_BAR_FILES = [
  'components/EntityTasksPanel.tsx',
  'components/agents/helpdeskTargeting.tsx',
  'components/agents/monitoringTargeting.tsx',
  'pages/admin/AdminTenantsPage.tsx',
  'pages/admin/AdminTrialsPage.tsx',
  'pages/admin/McpJournalSection.tsx',
  'pages/agents/AgentsOverviewPage.tsx',
  'pages/it/ConnectionMapPage.tsx',
  'pages/it/InterfaceMapPage.tsx',
  'pages/it/VulnerabilitiesPage.tsx',
  'pages/it/workspace/InterfaceMappingTab.tsx',
  'pages/portfolio/CapacityHeatmapReport.tsx',
  'pages/portfolio/ContributorsPage.tsx',
  'pages/portfolio/PlanningPage.tsx',
  'pages/portfolio/components/ContributorsOrgChart.tsx',
  'pages/portfolio/components/ContributorsSkillsMatrix.tsx',
  'pages/portfolio/components/RoadmapGenerator.tsx',
  'pages/reports/BudgetColumnsCompareReport.tsx',
  'pages/reports/CompanyChargebackReport.tsx',
  'pages/reports/ComparisonReport.tsx',
  'pages/reports/ConsolidationReport.tsx',
  'pages/reports/GlobalChargebackReport.tsx',
  'pages/reports/OpexDeltaReport.tsx',
  'pages/reports/TopOpexReport.tsx',
];

/**
 * Single-value choices in a filter bar (inside a `ReportFilter`, or in a file above), counted per
 * file, with the reason each stays single. A filter that can take several values uses the common
 * field: it never enters this list, and a count that no longer matches fails.
 */
const SINGLE_IN_FILTER_BARS: Record<string, { count: number; reason: string }> = {
  'components/reports/BudgetReportFilters.tsx': { count: 1, reason: 'lines with or without people: a switch between two states' },
  'pages/admin/McpJournalSection.tsx': { count: 1, reason: 'the period: one time span' },
  'pages/admin/master-data/MasterDataCopyPage.tsx': { count: 4, reason: 'a source year and a destination year, then what to copy: one operation' },
  'pages/admin/master-data/MasterDataFreezePage.tsx': { count: 1, reason: 'the year to freeze: one year per operation' },
  'pages/it/EndOfSupportReportPage.tsx': { count: 1, reason: 'the horizon: one length of time' },
  'pages/operations/BudgetColumnResetPage.tsx': { count: 2, reason: 'the year and the column to empty: one operation' },
  'pages/operations/CopyBudgetPage.tsx': { count: 2, reason: 'the source and destination of a copy: one operation' },
  'pages/portfolio/ByAssigneeReport.tsx': { count: 1, reason: 'the inactivity window: one length of time' },
  'pages/portfolio/FlowReport.tsx': { count: 2, reason: 'the period of each chart: one length of time' },
  'pages/reports/AnalyticsCategoryReport.tsx': { count: 5, reason: 'the dimension, the start and end years, the measure and the chart type: one each' },
  'pages/reports/CostPerFteReport.tsx': { count: 3, reason: 'what to show and the two columns compared: one each' },
  'pages/reports/StaffingByMonthReport.tsx': { count: 2, reason: 'the year and the budget column: one each' },
  'pages/reports/reportGroup.tsx': { count: 2, reason: 'the grouping and its dimension: one axis' },
  'pages/reports/reportMeasure.tsx': { count: 1, reason: 'the measure: one quantity per chart' },
  'components/agents/helpdeskTargeting.tsx': { count: 3, reason: 'the field of a criterion row, a priority floor and a time unit: one each' },
  'components/agents/monitoringTargeting.tsx': { count: 3, reason: 'the field of a criterion row, a severity floor and an acknowledgement state: one each' },
  'pages/it/ConnectionMapPage.tsx': { count: 1, reason: 'the depth of the map: one number' },
  'pages/it/InterfaceMapPage.tsx': { count: 2, reason: 'the environment drawn and the depth: the map draws one of each' },
  'pages/it/VulnerabilitiesPage.tsx': { count: 3, reason: 'the state of a version (a field of its row, not a filter), the alerts and the publication window: one each' },
  'pages/it/workspace/InterfaceMappingTab.tsx': { count: 1, reason: 'the group whose rules are shown: one group edited at a time' },
  'pages/portfolio/PlanningPage.tsx': { count: 1, reason: 'the number of months shown: one span' },
  'pages/portfolio/components/ContributorsOrgChart.tsx': { count: 2, reason: 'the root of the chart and its depth: one each' },
  'pages/portfolio/components/ContributorsSkillsMatrix.tsx': { count: 1, reason: 'the orientation of the matrix: one of two' },
  'pages/portfolio/components/RoadmapGenerator.tsx': { count: 6, reason: 'a scheduling cell of the grid, the three settings of a generation, and the contributor or team whose load is drawn: one each' },
  'pages/reports/BudgetColumnsCompareReport.tsx': { count: 3, reason: 'the measure, the year and the budget column compared: one each' },
  'pages/reports/CompanyChargebackReport.tsx': { count: 3, reason: 'the company charged (a chargeback is one company\'s by nature), the year and the budget column: one each' },
  'pages/reports/ComparisonReport.tsx': { count: 3, reason: 'the measure, the start year and the end year: one each' },
  'pages/reports/ConsolidationReport.tsx': { count: 5, reason: 'the measure, the start and end years, the budget column and the chart type: one each' },
  'pages/reports/GlobalChargebackReport.tsx': { count: 2, reason: 'the year and the measure: one each' },
  'pages/reports/OpexDeltaReport.tsx': { count: 6, reason: 'the measure, the source year and column, the destination year and column, and the chart type: one each' },
  'pages/reports/TopOpexReport.tsx': { count: 4, reason: 'the measure, the year, the budget column and the chart type: one each' },
};

/** The single-value choices (without `multiple`) of a text. */
function singleChoices(text: string): number {
  let count = 0;
  // A Select, a TextField with `select`, an Autocomplete, or a field of the repository whose name
  // ends in Select (CompanySelect...), a multiple one (`...MultiSelect`) aside.
  const tag = /<(Select|TextField|Autocomplete|[A-Z][A-Za-z]*Select)\b/g;
  for (let match = tag.exec(text); match; match = tag.exec(text)) {
    const opening = openingTag(text, match.index);
    if (match[1] === 'TextField' && !/(^|\s)select(\s|=|\/|>)/.test(opening)) continue;
    if (/Multi[A-Za-z]*Select$/.test(match[1])) continue;
    if (/(^|[\s{,])multiple(\s*[=}\s/>]|$)/.test(opening)) continue;
    count += 1;
  }
  return count;
}

/** A text without its dialogs and drawers (the forms a page opens), which are no filter bar. */
function withoutDialogs(text: string): string {
  let rest = text;
  for (const name of ['Dialog', 'Drawer', 'KanapDialog', 'KanapDrawer']) {
    const tag = new RegExp(`<${name}\\b`);
    for (let match = tag.exec(rest); match; match = tag.exec(rest)) {
      rest = rest.slice(0, match.index) + rest.slice(match.index + element(rest, match.index, name).length);
    }
  }
  return rest;
}

/** The single-value choices of a file's filter bars. */
function singleChoicesInFilterBars(file: string, text: string): number {
  if (FILTER_BAR_FILES.includes(file)) return singleChoices(withoutDialogs(text.replace(/<PageHeader[\s\S]*?\/>/g, '')));
  let count = 0;
  const tag = /<ReportFilter\b/g;
  for (let match = tag.exec(text); match; match = tag.exec(text)) count += singleChoices(element(text, match.index, 'ReportFilter'));
  return count;
}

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

/** The element that starts at `start` (`<Name ...>` to its matching `</Name>`), nested ones counted. */
function element(text: string, start: number, name: string): string {
  const tags = new RegExp(`<(/?)${name}\\b`, 'g');
  tags.lastIndex = start;
  let depth = 0;
  for (let match = tags.exec(text); match; match = tags.exec(text)) {
    if (match[1]) depth -= 1;
    else if (!openingTag(text, match.index).endsWith('/>')) depth += 1;
    if (depth === 0) return text.slice(start, match.index + match[0].length);
  }
  return text.slice(start);
}

/** The lines of a file where a Popover or a Menu holds check boxes. */
function checkboxLists(text: string): number[] {
  const lines: number[] = [];
  const tag = /<(Popover|Menu)\b/g;
  for (let match = tag.exec(text); match; match = tag.exec(text)) {
    if (/<Checkbox\b/.test(element(text, match.index, match[1]))) lines.push(text.slice(0, match.index).split('\n').length);
  }
  return lines;
}

/** The keys of `HeldChoiceProps`, read from the hook's own type. */
function heldChoiceKeys(source: string): string[] {
  const block = /export type HeldChoiceProps<\w+> = \{([^]*?)\n\};/.exec(source)?.[1] ?? '';
  return Array.from(block.matchAll(/^\s*(\w+)\??:/gm), (key) => key[1]);
}

/** The attribute names of a piece of an opening tag, outside its `{…}` expressions. */
function attributeNames(tag: string): string[] {
  let depth = 0;
  let outside = '';
  for (const char of tag) {
    if (char === '{') depth += 1;
    else if (char === '}') depth -= 1;
    else if (depth === 0) outside += char;
  }
  return Array.from(outside.matchAll(/(?:^|\s)(\w+)\s*=(?![=>])/g), (name) => name[1]);
}

/**
 * The names a file gives to the props `useHeldChoices` returns, and the names it fails to spread
 * into a `MultiChoiceField` (takes apart instead of spreading, or replaces after the spread).
 */
function heldChoicesNotSpread(text: string, keys: string[]): string[] {
  // Only the hook of the common field (another page may hold a hook of the same name).
  if (!/import\s*\{[^}]*\buseHeldChoices\b[^}]*\}\s*from\s*'[^']*\/useHeldChoices'/.test(text)) return [];
  const missing: string[] = [];
  if (/const\s*\{[^}]*\}\s*=\s*useHeldChoices\b/.test(text)) missing.push('destructured');
  const helds = Array.from(text.matchAll(/const\s+(\w+)\s*=\s*useHeldChoices\b/g), (held) => held[1]);
  const spreads = new Set<string>();
  const tag = /<MultiChoiceField\b/g;
  for (let match = tag.exec(text); match; match = tag.exec(text)) {
    const opening = openingTag(text, match.index);
    for (const spread of opening.matchAll(/\{\s*\.\.\.\s*(\w+)\s*\}/g)) {
      spreads.add(spread[1]);
      if (!helds.includes(spread[1])) continue;
      // A prop written after the spread would silently replace what the hook hands over.
      const after = attributeNames(opening.slice((spread.index ?? 0) + spread[0].length)).filter((name) => keys.includes(name));
      missing.push(...after.map((name) => `${name} after {...${spread[1]}}`));
    }
  }
  for (const held of helds) {
    if (!spreads.has(held)) missing.push(held);
  }
  return missing;
}

describe('multiple-choice fields', () => {
  const fs = nodeProcess.getBuiltinModule('node:fs');
  const root = `${nodeProcess.cwd()}/src`;
  const heldKeys = heldChoiceKeys(fs.readFileSync(`${root}/components/fields/useHeldChoices.ts`, 'utf8'));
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

  const lists = Object.fromEntries(
    sourceFiles(root)
      .map((file) => [file, checkboxLists(fs.readFileSync(`${root}/${file}`, 'utf8'))] as const)
      .filter(([, lines]) => lines.length > 0),
  );

  it('sees the check boxes in the popover of the common field itself', () => {
    expect(lists[FIELD_FILE]?.length ?? 0).toBeGreaterThan(0);
  });

  it('finds no other list of check boxes in a popover or a menu than the files listed', () => {
    const others = Object.entries(lists)
      .filter(([file]) => file !== FIELD_FILE && !(file in CHECKBOX_LISTS))
      .map(([file, lines]) => `${file}:${lines.join(',')}`);
    expect(others).toEqual([]);
  });

  it('reads the props the hook hands over', () => {
    expect(heldKeys).toEqual(expect.arrayContaining(['options', 'value', 'onChange', 'getOptionWaiting', 'loading', 'loadError']));
  });

  it('spreads the props of useHeldChoices into the field, never recomposing or replacing them by hand', () => {
    const recomposed = sourceFiles(root)
      .filter((file) => !file.endsWith('useHeldChoices.ts'))
      .map((file) => [file, heldChoicesNotSpread(fs.readFileSync(`${root}/${file}`, 'utf8'), heldKeys)] as const)
      .filter(([, names]) => names.length > 0)
      .map(([file, names]) => `${file}: ${names.join(', ')}`);
    expect(recomposed).toEqual([]);
  });

  it('keeps a filter bar single-valued only where the list says why', () => {
    const found = Object.fromEntries(sourceFiles(root)
      .map((file) => [file, singleChoicesInFilterBars(file, fs.readFileSync(`${root}/${file}`, 'utf8'))] as const)
      .filter(([, count]) => count > 0));
    const listed = Object.fromEntries(Object.entries(SINGLE_IN_FILTER_BARS).map(([file, entry]) => [file, entry.count]));
    expect(found).toEqual(listed);
  });

  it('lists a file only while it still holds its list of check boxes', () => {
    expect(Object.keys(CHECKBOX_LISTS).filter((file) => !lists[file])).toEqual([]);
  });
});
