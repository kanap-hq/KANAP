import { describe, expect, it } from 'vitest';

// Two properties that fill the browser console every time one of these screens opens, and bury the
// real messages during an acceptance pass. Both stay out of the tree.
//
// AG Grid renamed the column property: `suppressMenu` is deprecated in favour of
// `suppressHeaderMenuButton` (ag-grid-community 32.3.9, dist/package/main.cjs.js, the
// COLUMN_DEFINITION_DEPRECATIONS table: "Use `suppressHeaderMenuButton` instead."). The two behave
// the same, `isColumnMenuInHeaderEnabled()` reads `suppressHeaderMenuButton ?? suppressMenu`.
//
// AG Charts 9 community holds `animation` among the options it refuses: `EXPECTED_ENTERPRISE_MODULES`
// lists `{ type: 'root', optionsKey: 'animation' }` (dist/package/main.esm.mjs:909) and
// `removeUsedEnterpriseOptions()` (:1071) reads the key whatever its value, warns "unable to use
// these enterprise features as 'ag-charts-enterprise' has not been loaded" (:1134) and deletes it
// (:1090). Only a null value passes (:1086), so neither `enabled: true` nor `enabled: false` may
// appear in chart options: the key is dropped either way and nothing animates.
//
// The axis line reads its colour from `color`: `AgAxisLineOptions` is `{ enabled, width, color }`
// (dist/types/src/options/chart/axisOptions.d.ts) and `updateAxisLine()` draws `stroke: line.color`
// (dist/package/main.esm.mjs:11561). A `stroke` key on the axis line is unknown to the class, so
// `jsonApply` warns "unable to set [axes[i].line.stroke] - property is unknown" at every draw
// (:1330). The grid lines keep `stroke` in their `style` entries (`AgAxisGridStyle` has it): the
// rule matches `line: {` only, and `gridLine:` does not hold the lowercase word `line` before its
// colon, so the grid line styles stay out of it.
//
// AG Grid deprecated `suppressRowClickSelection` in 32.2 ("Use `rowSelection.enableClickSelection`
// instead.", the deprecation table in dist/package/main.cjs.js:41633), and the validation service
// warns once per grid open. The two grids that dropped the option (the master data copy grid, the
// interface mapping grid) set neither `rowSelection` nor a checkbox, and with it unset the
// installed version (32.3.9) leaves row selection off: `_getRowSelectionMode` reads no mode, so
// `_isRowSelection` is false, `isRowSelectionBlocked()` is true and `onRowClick` returns before
// any selection work (:27030), the `rowClicked` event having been dispatched before that check
// (the mapping grid's edit dialog still opens on a click). A click and Space select nothing there;
// the option only produced the warning, and removing it keeps that, while writing the modern form
// would switch the selection machinery on. The other grids do set `rowSelection`
// (`ServerDataGrid`): they select by checkbox, their click selection stays off.
const sources = import.meta.glob<string>(
  ['../**/*.ts', '../**/*.tsx', '!../**/*.test.ts', '!../**/*.test.tsx'],
  { query: '?raw', import: 'default', eager: true },
);

// The property, not its replacement: `suppressHeaderMenuButton` does not hold the word together,
// and `suppressMenuHide` is another grid option that this rule leaves alone.
const OLD_COLUMN_MENU = /suppressMenu\s*:/;
// The object form marks a chart option. A CSS animation is a string, which is what MUI `sx` holds
// (`components/Layout.tsx`), and this rule is not about it.
const CHART_ANIMATION = /animation:\s*\{/;
// A `stroke` inside an axis `line` option: the installed chart wants `color` there.
const AXIS_LINE_STROKE = /\bline:\s*\{[^{}]*\bstroke\b/;
// The deprecated grid option, in its JSX shorthand (`<AgGridReact suppressRowClickSelection />`)
// or as an object property; no screen selects rows by click, so none may carry it.
const OLD_ROW_CLICK_SELECTION = /\bsuppressRowClickSelection\b/;

const filesUsing = (pattern: RegExp) =>
  Object.entries(sources)
    .filter(([, source]) => pattern.test(source))
    .map(([file]) => file)
    .sort();

describe('deprecated AG Grid and AG Charts properties', () => {
  it('names the column header menu button as the installed version does', () => {
    expect(filesUsing(OLD_COLUMN_MENU)).toEqual([]);
  });

  it('leaves the chart animation key to the enterprise edition', () => {
    expect(filesUsing(CHART_ANIMATION)).toEqual([]);
  });

  it('colors the axis line with the key the installed chart reads', () => {
    expect(filesUsing(AXIS_LINE_STROKE)).toEqual([]);
  });

  it('leaves row click selection to the version defaults, no grid carries the deprecated option', () => {
    expect(filesUsing(OLD_ROW_CLICK_SELECTION)).toEqual([]);
  });
});
