import { describe, expect, it } from 'vitest';

// What comes and goes in a record's header (the save state, a change made elsewhere) is said at the
// right of its top bar, where it moves nothing. Beside the title, in the metadata or among the
// actions, it took their width while it showed: the metadata went to a second line and the whole
// page moved down, then up. The shell draws both; a record page only gives them.
const sources = import.meta.glob<string>(['../../**/*.tsx', '!../../**/*.test.tsx'], { query: '?raw', import: 'default', eager: true });

const recordPages = Object.entries(sources).filter(([, source]) => /<PortfolioDetailWorkspaceShell\b/.test(source));

const SAVE_WORDS = /common:status\.(saving|saved|notSaved)\b|<SaveStatus\b/;
const SHELL_SLOT = /\b(statusNotice|actions|metadata|notices|properties|titleEditor)=\{/g;

describe('record header status', () => {
  it('finds the record pages', () => {
    expect(recordPages.length).toBeGreaterThan(15);
  });

  it('a record page gives its save state to the shell (saveStatus) and never writes it', () => {
    const offenders = recordPages
      .filter(([, source]) => SAVE_WORDS.test(source))
      .map(([file]) => file);
    expect(offenders).toEqual([]);
  });

  it('a change made elsewhere is given to the shell top bar (statusNotice)', () => {
    const offenders: string[] = [];
    for (const [file, source] of recordPages) {
      for (const notice of source.matchAll(/<OthersChangesNotice\b/g)) {
        const slots = [...source.slice(0, notice.index).matchAll(SHELL_SLOT)];
        if (slots[slots.length - 1]?.[1] !== 'statusNotice') offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });
});
