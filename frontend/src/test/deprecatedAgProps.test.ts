import { describe, expect, it } from 'vitest';

// Two properties the installed editions no longer act on, which fill the browser console at open
// time and bury the real messages. Both keep the tree free of them.
//
// AG Grid renamed the column property: `suppressMenu` is deprecated in favour of
// `suppressHeaderMenuButton` (ag-grid-community 32.3.9, dist/package/main.cjs.js, the
// COLUMN_DEFINITION_DEPRECATIONS table: "Use `suppressHeaderMenuButton` instead."). The two behave
// the same, `isColumnMenuInHeaderEnabled()` reads `suppressHeaderMenuButton ?? suppressMenu`.
//
// AG Charts 9 community never reads an `animation` option: the option key has no read in
// dist/package/main.esm.mjs, and its module types are `root`, `legend` and `series` only
// (dist/types/src/module/coreModules.d.ts). An `enabled: true` there asks for an edition that is
// not installed. `animation: { enabled: false }` stays: it is the value a chart wants.
const sources = import.meta.glob<string>(
  ['../**/*.ts', '../**/*.tsx', '!../**/*.test.ts', '!../**/*.test.tsx'],
  { query: '?raw', import: 'default', eager: true },
);

// The property, not its replacement: `suppressHeaderMenuButton` does not hold the word together,
// and `suppressMenuHide` is another grid option that this rule leaves alone.
const OLD_COLUMN_MENU = /suppressMenu\s*:/;
const ANIMATION_ON = /animation:\s*\{\s*enabled:\s*true/;

const filesUsing = (pattern: RegExp) =>
  Object.entries(sources)
    .filter(([, source]) => pattern.test(source))
    .map(([file]) => file)
    .sort();

describe('deprecated AG Grid and AG Charts properties', () => {
  it('names the column header menu button as the installed version does', () => {
    expect(filesUsing(OLD_COLUMN_MENU)).toEqual([]);
  });

  it('does not ask a community chart for an animation', () => {
    expect(filesUsing(ANIMATION_ON)).toEqual([]);
  });
});