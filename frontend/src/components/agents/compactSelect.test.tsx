import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import {
  COMPACT_SELECT_MAX_WIDTH,
  COMPACT_SELECT_MIN_WIDTH,
} from '../../theme/formSx';
import { HelpdeskTargetingFilterBuilder, buildFilter } from './helpdeskTargeting';

/**
 * Round-3 UAT regression: the agent dropdowns were reported as "half the screen
 * wide" and round 2's fix — bounding the *menu* paper — changed nothing the user
 * could see.
 *
 * Measured in a real browser on the Targeting builder (1600px viewport):
 *
 *   | element        | round-2 code | baseline (no MenuProps) |
 *   |----------------|--------------|-------------------------|
 *   | closed control | 1276px       | 1276px                  |
 *   | open menu      | 240px        | 1276px                  |
 *
 * So the menu bound worked and the *control* — what the user looks at whenever
 * the menu is shut, which is nearly always — was never touched. The real fix is
 * `pageSelectSx`, which caps the control at the same width as its menu.
 *
 * The status values now sit in the common multiple-choice field: its open list is as wide
 * as the control, so the cap on the control bounds both. jsdom does no layout, but the cap
 * arrives as an emotion class that `getComputedStyle` resolves.
 */

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: (key: string) => key }),
}));

const statusOptions = [
  { value: 'new', label: 'New' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'pending', label: 'Pending' },
];

vi.mock('../../ai/aiApi', () => ({
  aiAgentControlApi: {
    getAgentTargetingOptions: vi.fn(async (_agentId: string, field: string) => ({
      options: field === 'status' ? statusOptions : [],
    })),
  },
}));

function renderTargetingBuilder(onChange: (filters: ReturnType<typeof buildFilter>[]) => void = () => {}, values = ['new']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const filter = buildFilter('status', values);
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <HelpdeskTargetingFilterBuilder
          agentId="agent-1"
          filters={[filter]}
          onChange={onChange}
        />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return filter;
}

/** The multiple-choice field showing the status values. */
const statusControl = () => screen.getByRole('combobox', { name: 'settings.targetingFields.status' });

describe('page-level agent dropdowns are width-bounded', () => {
  it('caps the closed Targeting status control instead of letting it fill the row', async () => {
    renderTargetingBuilder();
    await waitFor(() => expect(statusControl()).toHaveTextContent('New'));

    // Without the cap the control inherits the grid cell's whole width.
    const control = statusControl().closest('.MuiFormControl-root') as HTMLElement;
    expect(getComputedStyle(control).maxWidth).toBe(`${COMPACT_SELECT_MAX_WIDTH}px`);
  });

  it('opens a list as wide as its rows, at least the minimum width, at most the compact menu width', async () => {
    renderTargetingBuilder();
    await waitFor(() => expect(statusControl()).toHaveTextContent('New'));

    fireEvent.mouseDown(statusControl());
    await screen.findByRole('listbox');

    // jsdom measures the control at 0px: the list takes the minimum width, or more for its rows.
    const paper = document.querySelector('.MuiPopover-paper') as HTMLElement;
    expect(paper).toHaveStyle({ width: 'max-content', minWidth: '240px', maxWidth: '420px' });
  });
});

describe('Targeting status values', () => {
  it('reads the chosen statuses, lists the others, and sends the ones ticked', async () => {
    const onChange = vi.fn();
    const filter = renderTargetingBuilder(onChange);
    await waitFor(() => expect(statusControl()).toHaveTextContent('New'));

    fireEvent.mouseDown(statusControl());
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getAllByRole('option').map((option) => [option.textContent, option.getAttribute('aria-selected')])).toEqual([
      ['New', 'true'],
      ['Assigned', 'false'],
      ['Pending', 'false'],
    ]);
    fireEvent.click(within(listbox).getByRole('option', { name: 'Pending' }));
    expect(onChange).toHaveBeenLastCalledWith([{ ...filter, value: ['new', 'pending'] }]);
  });

  it('keeps a stored status the connection no longer offers', async () => {
    const onChange = vi.fn();
    const filter = renderTargetingBuilder(onChange, ['new', 'legacy']);
    await waitFor(() => expect(statusControl()).toHaveTextContent('New, legacy'));

    fireEvent.mouseDown(statusControl());
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Assigned' }));
    expect(onChange).toHaveBeenLastCalledWith([{ ...filter, value: ['new', 'legacy', 'assigned'] }]);
  });
});
