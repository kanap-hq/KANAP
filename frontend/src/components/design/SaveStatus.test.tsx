import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key };
  return { useTranslation: () => translation };
});

import { SaveStatus } from './SaveStatus';
import type { AutosaveStatus } from '../../hooks/useAutosave';

const renderStatus = (status: AutosaveStatus) => render(
  <ThemeProvider theme={createAppTheme('light')}><SaveStatus status={status} /></ThemeProvider>,
);

describe('SaveStatus', () => {
  it('keeps the width of its longest word, whatever it says: the three words reserve it, hidden', () => {
    for (const status of ['idle', 'saving', 'saved', 'error'] as AutosaveStatus[]) {
      const { unmount } = renderStatus(status);
      const region = screen.getByRole('status');
      const line = region.querySelector('[data-save-status-width]') as HTMLElement;
      const reserved = Array.from(line.querySelectorAll('[data-word]'));
      expect(reserved.map((word) => word.getAttribute('data-word'))).toEqual([
        'common:status.saving', 'common:status.saved', 'common:status.notSaved',
      ]);
      // Drawn by the style sheet, on a hidden line of no height: no text of the page, nothing read aloud.
      expect(line).toHaveAttribute('aria-hidden', 'true');
      expect(line).toHaveStyle({ visibility: 'hidden', height: '0px' });
      expect(line).toHaveTextContent('');
      unmount();
    }
  });

  it('says each state once', () => {
    renderStatus('saving');
    expect(screen.getAllByText('common:status.saving')).toHaveLength(1);
    expect(screen.getByText('common:status.saving')).toHaveAttribute('role', 'status');
  });
});
