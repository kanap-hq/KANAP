import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reloadAsks } from '../../../test/reloadPage';
import { AutosaveText } from './TechnologyOverviewTab';

describe('AutosaveText', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('asks before a reload, and saves at once, while the text waits for its pause', async () => {
    const onSave = vi.fn();
    render(<AutosaveText value={null} onSave={onSave} ariaLabel="Notes" />);
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Supported until May' } });
    expect(reloadAsks()).toBe(true);
    expect(onSave).toHaveBeenCalledWith('Supported until May');
    await act(async () => { vi.advanceTimersByTime(2000); });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(reloadAsks()).toBe(false);
  });
});
