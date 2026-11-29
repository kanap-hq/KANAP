import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import ApplicationMultiSelect from './ApplicationMultiSelect';

vi.mock('../../api', () => ({
  default: {
    get: vi.fn(async () => ({
      data: {
        items: [
          { id: 'a-1', name: 'CheeseTrack' },
          { id: 'a-2', name: 'Salesforce' },
          { id: 'a-3', name: 'SAP S/4HANA' },
        ],
      },
    })),
  },
}));

function renderField(value: string[], onChange = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <ApplicationMultiSelect label="" value={value} onChange={onChange} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { ...utils, onChange };
}

describe('ApplicationMultiSelect', () => {
  it('reads the chosen applications as one line of text', async () => {
    const { container } = renderField(['a-3', 'a-1']);
    await waitFor(() => expect(screen.getByRole('combobox').textContent).toBe('CheeseTrack, SAP S/4HANA'));
    expect(container.querySelector('.MuiChip-root')).toBeNull();
  });

  it('lists the chosen applications first and adds one per tick', async () => {
    const { onChange } = renderField(['a-3']);
    await waitFor(() => expect(screen.getByRole('combobox').textContent).toBe('SAP S/4HANA'));
    fireEvent.mouseDown(screen.getByRole('combobox'));
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getAllByRole('option').map((option) => option.textContent)).toEqual(['SAP S/4HANA', 'CheeseTrack', 'Salesforce']);
    fireEvent.click(within(listbox).getByRole('option', { name: 'CheeseTrack' }));
    expect(onChange).toHaveBeenCalledWith(['a-3', 'a-1']);
    expect(screen.getByRole('listbox')).toBeTruthy();
  });
});
