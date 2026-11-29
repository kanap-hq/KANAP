import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import OperationEffectFilters, { ALL_EFFECTS, shownEffect } from './OperationEffectFilters';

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
  it('keeps the chosen effect only while the filters offer it, and every line otherwise', () => {
    const effects = [{ id: 'copy', label: 'To copy', count: 16 }, { id: 'replace', label: 'To replace', count: 0 }, { id: 'skip', label: 'Not copied', count: 2 }];
    expect(shownEffect('skip', effects)).toBe('skip');
    // The chosen effect has no line left, the filters are not shown, or a single effect is left: every line.
    expect(shownEffect('replace', effects)).toBe(ALL_EFFECTS);
    expect(shownEffect('skip', effects, false)).toBe(ALL_EFFECTS);
    expect(shownEffect('copy', [{ id: 'copy', label: 'To copy', count: 3 }, { id: 'skip', label: 'Not copied', count: 0 }])).toBe(ALL_EFFECTS);
    // The pressed filter is the one whose lines the grid shows.
    renderFilters(effects, 'replace');
    expect(screen.getByRole('button', { name: 'All 18' })).toHaveAttribute('aria-pressed', 'true');
  });

});
