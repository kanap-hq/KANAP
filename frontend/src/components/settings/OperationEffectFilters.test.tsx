import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import OperationEffectFilters from './OperationEffectFilters';

const renderFilters = (effects: { id: string; label: string; count: number }[], value = 'all', onChange = vi.fn()) => {
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <OperationEffectFilters ariaLabel="Effect" allLabel="All" effects={effects} value={value} onChange={onChange} />
    </ThemeProvider>,
  );
  return onChange;
};

describe('OperationEffectFilters', () => {
  it('offers every line and each effect with its count, as buttons with a pressed state, an empty effect left out', () => {
    const onChange = renderFilters([{ id: 'copy', label: 'To copy', count: 16 }, { id: 'replace', label: 'To replace', count: 0 }, { id: 'skip', label: 'Not copied', count: 2 }]);
    const all = screen.getByRole('button', { name: 'All 18' });
    expect(all).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'To copy 16' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: /To replace/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Not copied 2' }));
    expect(onChange).toHaveBeenCalledWith('skip');
  });

  it('shows nothing when the lines have a single effect', () => {
    renderFilters([{ id: 'copy', label: 'To copy', count: 16 }, { id: 'skip', label: 'Not copied', count: 0 }]);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
