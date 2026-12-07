import '../../i18n';
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../api', () => ({ default: { post: vi.fn() } }));

import api from '../../api';
import { createAppTheme } from '../../config/ThemeContext';
import type { AnalyticsLinkedField } from '../../services/analytics';
import LinkedAlignDialog from './LinkedAlignDialog';

const post = vi.mocked(api.post);

const FIELDS: AnalyticsLinkedField[] = [
  { id: 'f-rb', axis_id: 'orders', axis_name: 'Orders', field: 'run_build', target_axis_id: null, target_axis_name: null, linked_value_count: 2, target_axis_active: true },
  { id: 'f-act', axis_id: 'orders', axis_name: 'Orders', field: 'dimension', target_axis_id: 'activity', target_axis_name: 'Activity', linked_value_count: 2, target_axis_active: true },
];

const COUNT = {
  dry_run: true, rows: 3, changes: 1, unchanged: 1, refused: { read_only: 1 }, as_of: '2026-12-07T10:00:00.000Z', fingerprint: 'f'.repeat(64),
  fields: { 'f-act': 1 },
  lines: [{
    id: 'l-1', ref: 'BL-4', name: 'Office licences', nature: 'opex',
    changes: [{ field_id: 'f-act', field: 'dimension', target_axis_id: 'activity', target_axis_name: 'Activity', before: 'v-1', before_name: 'Projects', after: 'v-2', after_name: 'Operations' }],
  }],
  left: [{ id: 'l-2', ref: 'BL-9', name: 'Printers', nature: 'opex', reason: 'read_only' }],
};

function renderDialog() {
  const onDone = vi.fn();
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <LinkedAlignDialog open onClose={vi.fn()} selection={{ ids: ['l-1', 'l-2', 'l-3'] }} linkedFields={FIELDS} onDone={onDone} />
    </ThemeProvider>,
  );
  return { onDone };
}

describe('LinkedAlignDialog', () => {
  // A value returned by beforeEach is run as a clean-up: the mock reset returns the mock itself.
  beforeEach(() => { post.mockReset(); });

  it('counts every linked field at opening, then the fields left ticked', async () => {
    post.mockResolvedValue({ data: COUNT });
    renderDialog();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toEqual({ ids: ['l-1', 'l-2', 'l-3'], fields: ['f-rb', 'f-act'], dry_run: true });
    await screen.findByText('1 line will change');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Run or build' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][1]).toEqual({ ids: ['l-1', 'l-2', 'l-3'], fields: ['f-act'], dry_run: true });
    // No field ticked: nothing to count, nothing to align.
    await screen.findByText('1 line will change');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Activity' }));
    expect(screen.getByRole('button', { name: 'Align' })).toBeDisabled();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('lists each change line by line and names the lines left, then writes on the count', async () => {
    post.mockResolvedValueOnce({ data: COUNT }).mockResolvedValueOnce({ data: { rows: 3, changed: 1, unchanged: 1, refused: { read_only: 1 } } });
    const { onDone } = renderDialog();
    const lines = await screen.findByTestId('linked-align-lines');
    const changed = within(lines).getByText('BL-4').closest('tr')!;
    expect(within(changed).getByText('Office licences')).toBeTruthy();
    expect(within(changed).getByText('Activity')).toBeTruthy();
    expect(within(changed).getByText('Projects')).toBeTruthy();
    expect(within(changed).getByText('Operations')).toBeTruthy();
    const left = within(lines).getByText('BL-9').closest('tr')!;
    expect(within(left).getByText('Read only for you')).toBeTruthy();
    // Aligned already or without a linked value for the fields: one count, said as it is.
    expect(screen.getByText('1 line without change')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Align 1 line' }));
    await screen.findByTestId('linked-align-done');
    expect(post.mock.calls[1][1]).toEqual({
      ids: ['l-1', 'l-2', 'l-3'], fields: ['f-rb', 'f-act'], as_of: COUNT.as_of, expected_rows: 3, fingerprint: COUNT.fingerprint,
    });
    expect(screen.getByText('1 line aligned')).toBeTruthy();
    expect(screen.getByText('1 line without change')).toBeTruthy();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('leaves the scrolling to the body of the dialog: one scrolling area, never the table of changes', async () => {
    post.mockResolvedValue({ data: COUNT });
    renderDialog();
    const lines = await screen.findByTestId('linked-align-lines');
    const scrolling = Array.from(screen.getByRole('dialog').querySelectorAll<HTMLElement>('*'))
      .filter((element) => /auto|scroll/.test(getComputedStyle(element).overflowY));
    expect(scrolling.length).toBeLessThanOrEqual(1);
    expect(scrolling.some((element) => element === lines || lines.contains(element))).toBe(false);
    // The headings stay in view while the body scrolls.
    expect(getComputedStyle(within(lines).getByText('Before')).position).toBe('sticky');
  });

  it('says in plain words that the linked fields changed since the window opened', async () => {
    post.mockRejectedValue({ response: { status: 400, data: { code: 'linked_fields_changed', message: 'fields must name linked fields of this workspace.' } } });
    renderDialog();
    await screen.findByText('The linked fields changed since this window opened: close it and open it again.');
    expect(screen.queryByText(/fields must name/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Align' })).toBeDisabled();
  });

  it('counts again when the list changed since the count', async () => {
    post
      .mockResolvedValueOnce({ data: COUNT })
      .mockRejectedValueOnce({ response: { status: 409, data: { code: 'bulk_list_changed' } } })
      .mockResolvedValueOnce({ data: { ...COUNT, changes: 2 } });
    renderDialog();
    fireEvent.click(await screen.findByRole('button', { name: 'Align 1 line' }));
    await screen.findByRole('alert');
    await screen.findByText('2 lines will change');
    expect(post.mock.calls[2][1]).toMatchObject({ dry_run: true });
  });
});
