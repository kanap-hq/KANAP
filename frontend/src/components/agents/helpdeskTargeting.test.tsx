import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import { aiAgentControlApi } from '../../ai/aiApi';
import {
  HelpdeskTargetingFilterBuilder,
  buildFilter,
  categoryFromFilters,
  entityFromFilters,
  filtersFromScope,
  targetingPredicatesFromFilters,
} from './helpdeskTargeting';

describe('service desk targeting: categories, entities and types', () => {
  it('writes eq for one value, in for several, and nothing for none', () => {
    const predicates = targetingPredicatesFromFilters([
      buildFilter('category', ['34']),
      buildFilter('entity', ['12', '13']),
      buildFilter('type', ['1', '2']),
      buildFilter('type', []),
    ]);
    expect(predicates).toEqual([
      { field: 'category', operator: 'eq', value: '34' },
      { field: 'entity', operator: 'in', value: ['12', '13'] },
      { field: 'type', operator: 'in', value: ['1', '2'] },
    ]);
    // A configuration saved with a single text value still writes eq.
    expect(targetingPredicatesFromFilters([buildFilter('type', '2')])).toEqual([{ field: 'type', operator: 'eq', value: '2' }]);
  });

  it('reads both forms back, and names a single category or entity for the older fields only', () => {
    const read = filtersFromScope({
      targeting: {
        predicates: [
          { field: 'category', operator: 'in', value: ['34', '35'] },
          { field: 'entity', operator: 'eq', value: '12' },
          { field: 'type', operator: 'in', value: ['1'] },
        ],
      },
    }, 'all_open');
    expect(read.filters.map((filter) => [filter.field, filter.value])).toEqual([
      ['category', ['34', '35']],
      ['entity', ['12']],
      ['type', ['1']],
    ]);
    expect([read.categoryId, read.entityId]).toEqual(['', '12']);
    expect(categoryFromFilters(read.filters)).toBe('');
    expect(entityFromFilters(read.filters)).toBe('12');
    // Read back then written again, the predicates do not change form.
    expect(targetingPredicatesFromFilters(read.filters)).toEqual([
      { field: 'category', operator: 'in', value: ['34', '35'] },
      { field: 'entity', operator: 'eq', value: '12' },
      { field: 'type', operator: 'eq', value: '1' },
    ]);
  });
});

describe('service desk targeting: the categories saved', () => {
  it('names each category saved, and reads one the tool no longer knows as no longer available', async () => {
    // The first page of the catalogue holds neither: each id is looked up by itself.
    const options = vi.spyOn(aiAgentControlApi, 'getAgentTargetingOptions').mockImplementation(async (_agent, field, params) => {
      if (field !== 'category') return { options: [] } as any;
      if (params?.query === '34') return { options: [{ value: '34', label: 'Hardware' }] } as any;
      if (params?.query === '36') return { options: [{ value: '36', label: 'Network' }] } as any;
      if (params?.query) return { options: [] } as any;
      return { options: [{ value: '1', label: 'Access' }] } as any;
    });
    const onChange = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={client}>
          <HelpdeskTargetingFilterBuilder agentId="agent-1" filters={[buildFilter('category', ['34', '35', '36'])]} onChange={onChange} />
        </QueryClientProvider>
      </ThemeProvider>,
    );
    const field = screen.getByRole('combobox', { name: /^Category/ });
    await waitFor(() => expect(field.textContent).toBe('Hardware, Value no longer available, Network'));
    // The one no longer known can be unticked.
    fireEvent.mouseDown(field);
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Value no longer available' }));
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ field: 'category', value: ['34', '36'] })]);
    options.mockRestore();
  });
});
