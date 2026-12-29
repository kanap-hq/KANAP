import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import WorkspaceTabs from './WorkspaceTabs';

describe('WorkspaceTabs', () => {
  it('leaves room for badges in the compact layout and keeps History reachable from the keyboard', async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <WorkspaceTabs
          tabs={[
            { key: 'overview', label: 'Overview' },
            { key: 'relations', label: 'Relations', badge: 3 },
            { key: 'vulnerabilities', label: 'Vulnerabilities', badge: 5248 },
            { key: 'history', label: 'History' },
          ]}
          activeTab="overview"
          onTabChange={change}
        />
      </ThemeProvider>,
    );
    const [overview, relations, vulnerabilities, history] = screen.getAllByRole('tab');
    expect(overview).toHaveStyle({ marginRight: '16px' });
    expect(relations).toHaveStyle({ marginRight: '22px' });
    // A long count grows to the right, off the label.
    expect(vulnerabilities).toHaveStyle({ marginRight: '40px' });
    expect(screen.getByText('5,248')).toHaveStyle({ right: '-34px' });
    expect(screen.getByText('3')).toHaveStyle({ right: '-16px' });
    overview.focus();
    await user.keyboard('{End}');
    expect(history).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(change).toHaveBeenCalledWith('history');
  });
});
