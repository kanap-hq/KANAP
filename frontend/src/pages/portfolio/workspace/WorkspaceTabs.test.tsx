import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import WorkspaceTabs from './WorkspaceTabs';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

/**
 * Beside an open properties panel the record tab row has 682 px at 1280 CSS (sidebar 220, page
 * padding 32, title padding 64, drawer reserve 282). The seven French application tabs need
 * 706 px at the full 24/30 rhythm, so «Historique» was reduced to «H ›»; they need 658 px at
 * the compact rhythm. Below xl the row narrows its gaps, as the top bar's tabs do, and every
 * locale fits; badge tabs keep their +6 px so the count pill clears the next label.
 */
function injectedCss(): string {
  return Array.from(document.querySelectorAll('style')).map((s) => s.textContent || '').join('\n');
}

function tabClass(tab: HTMLElement): string {
  return tab.className.split(/\s+/).find((name) => name.startsWith('css-')) ?? '';
}

describe('WorkspaceTabs', () => {
  it('narrows the tab rhythm below xl so a 1280 px row keeps its last tab whole', () => {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <WorkspaceTabs
          tabs={[
            { key: 'overview', label: 'Overview' },
            { key: 'relations', label: 'Relations', badge: 3 },
          ]}
          activeTab="overview"
          onTabChange={() => undefined}
        />
      </ThemeProvider>,
    );
    const [plain, badge] = screen.getAllByRole('tab');
    const plainClass = tabClass(plain);
    const badgeClass = tabClass(badge);
    expect(plainClass).toBeTruthy();
    expect(badgeClass).toBeTruthy();
    const css = injectedCss();
    // Compact gaps below xl.
    expect(css).toMatch(new RegExp(`\\.${plainClass}\\{margin-right:16px`));
    expect(css).toMatch(new RegExp(`\\.${badgeClass}\\{margin-right:22px`));
    // The full rhythm from xl up, as the top bar restores its own.
    expect(css).toMatch(new RegExp(`@media \\(min-width:1536px\\)\\{\\.${plainClass}\\{margin-right:24px`));
    expect(css).toMatch(new RegExp(`@media \\(min-width:1536px\\)\\{\\.${badgeClass}\\{margin-right:30px`));
  });
});