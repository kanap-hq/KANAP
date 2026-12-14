import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import ContributorDailyCostRow from './ContributorDailyCostRow';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('../../../api', () => ({ default: api }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options && typeof options === 'object' ? `${key} ${JSON.stringify(options)}` : key),
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));
vi.mock('../../../i18n/useLocale', () => ({ useLocale: () => 'en' }));

const TYPES = [{ id: 'internal', name: 'Internal team', is_system: false }];

function renderRow(
  own: number | null,
  canEdit = true,
  employmentTypeId: string | null = 'internal',
  extraProps: Partial<React.ComponentProps<typeof ContributorDailyCostRow>> = {},
) {
  api.get.mockResolvedValue({
    data: {
      currency: 'EUR',
      employment_types: [{ employment_type_id: 'internal', daily_rate: 480 }],
      contributors: own == null ? [] : [{ contributor_id: 'mem-1', user_id: 'u-1', daily_rate: own }],
    },
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <ContributorDailyCostRow contributorId="mem-1" employmentTypeId={employmentTypeId} employmentTypes={TYPES} canEdit={canEdit} {...extraProps} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const field = () => screen.findByRole('textbox', { name: 'workspace.contributor.fields.dailyCost' }) as Promise<HTMLInputElement>;

describe('ContributorDailyCostRow', () => {
  beforeEach(() => {
    api.get.mockReset();
    api.put.mockReset().mockResolvedValue({ data: {} });
    api.delete.mockReset().mockResolvedValue({ data: {} });
  });

  it('empty: the person takes the contract type cost, named with it; typing a cost sets their own', async () => {
    renderRow(null);
    const input = await field();
    expect(input.value).toBe('');
    expect(input.placeholder).toContain('workspace.costs.rate.inherited');
    expect(input.placeholder).toContain('"rate":"480 EUR","type":"Internal team"');
    expect(screen.queryByRole('button', { name: 'workspace.costs.rate.useType' })).toBeNull();
    fireEvent.change(input, { target: { value: '520,5' } });
    fireEvent.blur(input);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/portfolio/cost-rates/contributors/mem-1', { daily_rate: 520.5 }));
  });

  it('empty without a contract type: the cost is still to set, as the Costs tab says', async () => {
    renderRow(null, true, null);
    expect((await field()).placeholder).toBe('workspace.costs.rate.toSet');
  });

  it('an own cost: shown, and one gesture goes back to the contract type cost', async () => {
    renderRow(650);
    expect((await field()).value).toBe('650');
    fireEvent.click(screen.getByRole('button', { name: 'workspace.costs.rate.useType' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/portfolio/cost-rates/contributors/mem-1'));
  });

  it('zero: the days are not valued, and the field says so', async () => {
    renderRow(0);
    expect((await field()).value).toBe('0');
    expect(screen.getByText('workspace.costs.rate.zero')).toBeInTheDocument();
  });

  it('refuses a value that is not an amount without sending it, and reads only for a detailed reader', async () => {
    const { unmount } = renderRow(null);
    const input = await field();
    fireEvent.change(input, { target: { value: '-3' } });
    fireEvent.blur(input);
    expect(await screen.findByText('workspace.costs.rate.invalid')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
    unmount();

    renderRow(650, false);
    expect((await field()).readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'workspace.costs.rate.useType' })).toBeNull();
  });

  it('reports the save state to the page: saving, then saved, then quiet after its linger', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const statuses: string[] = [];
    try {
      renderRow(null, true, 'internal', { onStatusChange: (status) => { statuses.push(status); } });
      const input = await field();
      fireEvent.change(input, { target: { value: '520' } });
      fireEvent.blur(input);
      await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
      expect(statuses[0]).toBe('saving');
      await waitFor(() => expect(statuses).toContain('saved'));
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
      expect(statuses).toEqual(['saving', 'saved', 'idle']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not report an answer that is not the last one', async () => {
    const statuses: string[] = [];
    const putResolvers: Array<(value: unknown) => void> = [];
    api.put.mockImplementation(() => new Promise((resolve) => { putResolvers.push(resolve); }));
    renderRow(null, true, 'internal', { onStatusChange: (status) => { statuses.push(status); } });
    const input = await field();
    fireEvent.change(input, { target: { value: '520' } });
    fireEvent.blur(input);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    // A second rate typed while the first request is still on its way.
    fireEvent.change(input, { target: { value: '640' } });
    fireEvent.blur(input);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));

    // The first (older) answer lands after the newer edit: it says nothing.
    await act(async () => { putResolvers[0]({ data: {} }); });
    expect(statuses).not.toContain('saved');
    await act(async () => { putResolvers[1]({ data: {} }); });
    await waitFor(() => expect(statuses).toContain('saved'));
  });

  it('clears the status on leaving and ignores the eventual reply', async () => {
    const onStatusChange = vi.fn();
    let finish!: (value: unknown) => void;
    api.put.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const { unmount } = renderRow(null, true, 'internal', { onStatusChange });
    const input = await field();
    fireEvent.change(input, { target: { value: '520' } });
    fireEvent.blur(input);
    expect(onStatusChange).toHaveBeenLastCalledWith('saving');
    unmount();
    await act(async () => { finish({ data: {} }); });
    expect(onStatusChange).toHaveBeenLastCalledWith('idle');
    expect(onStatusChange).not.toHaveBeenCalledWith('saved');
  });

  it('reports the refusal of the last request, under the field and to the page', async () => {
    const statuses: string[] = [];
    api.put.mockRejectedValue(new Error('boom'));
    renderRow(null, true, 'internal', { onStatusChange: (status) => { statuses.push(status); } });
    const input = await field();
    fireEvent.change(input, { target: { value: '520' } });
    fireEvent.blur(input);
    await waitFor(() => expect(statuses).toContain('error'));
    expect(await screen.findByText('workspace.costs.rate.saveFailed')).toBeInTheDocument();
  });
});
