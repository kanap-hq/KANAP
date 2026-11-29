import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

const apiGet = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../../api', () => ({ default: { get: apiGet } }));

import DepartmentMultiSelect from './DepartmentMultiSelect';

const PAYROLL = { id: 'd-5', item_number: 5, name: 'Finance', company_id: 'c-3' };

describe('DepartmentMultiSelect', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockImplementation(async (url: string, config?: { params?: { q?: string } }) => {
      if (url !== '/departments/lookup') throw new Error(`unexpected ${url}`);
      const q = config?.params?.q ?? '';
      return { data: { items: !q || q.toUpperCase() === 'DEPT-5' ? [PAYROLL] : [], has_more: false } };
    });
  });
  afterEach(cleanup);

  it('shows the reference in the list and the name in the closed field', async () => {
    const onChange = vi.fn();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    function Harness() {
      const [value, setValue] = React.useState<string[]>([]);
      return (
        <DepartmentMultiSelect
          label="Departments"
          companyId="c-3"
          value={value}
          onChange={(next) => { setValue(next); onChange(next); }}
        />
      );
    }
    render(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider theme={createAppTheme('light')}>
          <Harness />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    const field = screen.getByRole('combobox');
    fireEvent.mouseDown(field);
    const search = screen.getByRole('combobox', { name: 'selects.multiChoiceSearch' });
    fireEvent.change(search, { target: { value: 'DEPT-5' } });
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith('/departments/lookup', expect.objectContaining({
      params: expect.objectContaining({ q: 'DEPT-5', company_id: 'c-3' }),
    })));
    const option = await screen.findByRole('option', { name: /Finance/ });
    expect(within(option).getByText('DEPT-5')).toBeTruthy();
    fireEvent.click(option);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(['d-5']));
    fireEvent.keyDown(search, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(field.textContent).toBe('Finance');
  });

  it('keeps a chosen department the search no longer returns in the open list once unticked', async () => {
    const OTHER = { id: 'd-7', item_number: 7, name: 'Payroll', company_id: 'c-3' };
    apiGet.mockImplementation(async (url: string, config?: { params?: { q?: string } }) => {
      if (url !== '/departments/lookup') throw new Error(`unexpected ${url}`);
      const q = config?.params?.q ?? '';
      return { data: { items: q.toUpperCase() === 'DEPT-5' ? [PAYROLL] : [OTHER], has_more: false } };
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    function Harness() {
      const [value, setValue] = React.useState<string[]>([]);
      return <DepartmentMultiSelect label="Departments" companyId="c-3" value={value} onChange={setValue} />;
    }
    render(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider theme={createAppTheme('light')}>
          <Harness />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    const field = screen.getByRole('combobox');
    const search = () => screen.getByRole('combobox', { name: 'selects.multiChoiceSearch' });
    fireEvent.mouseDown(field);
    fireEvent.change(search(), { target: { value: 'DEPT-5' } });
    fireEvent.click(await screen.findByRole('option', { name: /Finance/ }));
    fireEvent.keyDown(search(), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());

    // Reopened on an empty search, the server returns another department: the chosen one is no option.
    fireEvent.mouseDown(field);
    await screen.findByRole('option', { name: /Payroll/ });
    const names = () => within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);
    expect(names()[0]).toContain('Finance');
    fireEvent.click(screen.getByRole('option', { name: /Finance/ }));
    expect(screen.getByRole('option', { name: /Finance/ })).toHaveAttribute('aria-selected', 'false');
    expect(names()[0]).toContain('Finance');
    fireEvent.click(screen.getByRole('option', { name: /Finance/ }));
    expect(screen.getByRole('option', { name: /Finance/ })).toHaveAttribute('aria-selected', 'true');
  });
});
