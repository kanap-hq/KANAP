import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../api';
import { useApplicationNav } from './useApplicationNav';
import { useTaskNav } from './useTaskNav';
import { APPLICATION_SET_COLUMNS_ONCE_TEXT, setColumnValuesFilters } from '../components/setColumnModels';
import { applicationFiltersFromSearch } from '../pages/it/ApplicationsPage';

vi.mock('../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

// The previous / next of a record opened from an address written before a column offered its
// values: the id list reads its filters as the list does when it opens.

function wrapper(search: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) => (
    <MemoryRouter initialEntries={[`/record${search}`]}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
}

const idsFilters = (endpoint: string) => {
  const call = vi.mocked(api.get).mock.calls.find(([url]) => url === endpoint);
  return call ? (call[1] as any).params.filters : 'not called';
};

describe('record navigation filters', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/applications/filter-values') return { data: { supplier_name: ['Cegid', 'Sage', null] } } as any;
      if (url === '/tasks/filter-values') return { data: { assignee_name: ['Ana Martin'] } } as any;
      return { data: { ids: ['a', 'b'], refs: [] } } as any;
    });
  });

  it('reads an application address of yesterday as the list opens it', async () => {
    const filters = JSON.stringify({
      supplier_name: { filterType: 'text', type: 'equals', filter: 'Sage' },
      owners_it: { filterType: 'text', type: 'contains', filter: 'ana' },
      name: { filterType: 'text', type: 'contains', filter: 'erp' },
    });
    renderHook(() => useApplicationNav({ id: 'a', sort: 'name:ASC', q: '', filters }), { wrapper: wrapper(`?filters=${encodeURIComponent(filters)}`) });
    await waitFor(() => expect(idsFilters('/applications/ids')).not.toBe('not called'));
    expect(JSON.parse(idsFilters('/applications/ids'))).toEqual({
      supplier_name: { filterType: 'set', values: ['Sage'] },
      name: { filterType: 'text', type: 'contains', filter: 'erp' },
    });
  });

  it('reads the values of a record opened from a criticality link as the list read them', async () => {
    // The list opened from the home page: `?criticality=` adds its filter to an old "equal to".
    const supplier = { filterType: 'text', type: 'equals', filter: 'Sage' };
    const listValuesFilters = setColumnValuesFilters(
      { supplier_name: supplier },
      APPLICATION_SET_COLUMNS_ONCE_TEXT,
      applicationFiltersFromSearch('?criticality=business_critical'),
    );
    // A record address holds the list's filters, criticality included, in `filters`.
    const filters = JSON.stringify({ supplier_name: supplier, criticality: { filterType: 'set', values: ['business_critical'] } });
    renderHook(() => useApplicationNav({ id: 'a', sort: 'name:ASC', q: '', filters }), { wrapper: wrapper(`?filters=${encodeURIComponent(filters)}`) });
    await waitFor(() => expect(idsFilters('/applications/ids')).not.toBe('not called'));
    const valuesCall = vi.mocked(api.get).mock.calls.find(([url]) => url === '/applications/filter-values');
    expect((valuesCall?.[1] as any).params).toEqual({ fields: 'supplier_name', filters: JSON.stringify(listValuesFilters) });
    expect(JSON.parse(idsFilters('/applications/ids'))).toEqual({
      supplier_name: { filterType: 'set', values: ['Sage'] },
      criticality: { filterType: 'set', values: ['business_critical'] },
    });
  });

  it('reads a task address of yesterday as the list opens it, and leaves a current one as it is', async () => {
    const filters = JSON.stringify({
      assignee_name: { filterType: 'text', type: 'equals', filter: 'Ana Martin' },
      phase_name: { filterType: 'text', type: 'contains', filter: 'des' },
    });
    renderHook(() => useTaskNav({ id: 'a', sort: 'created_at:DESC', q: '', filters }), { wrapper: wrapper(`?filters=${encodeURIComponent(filters)}`) });
    await waitFor(() => expect(idsFilters('/tasks/ids')).not.toBe('not called'));
    expect(JSON.parse(idsFilters('/tasks/ids'))).toEqual({ assignee_name: { filterType: 'set', values: ['Ana Martin'] } });

    vi.mocked(api.get).mockClear();
    const current = JSON.stringify({ assignee_name: { filterType: 'set', values: ['Ana Martin'] } });
    renderHook(() => useTaskNav({ id: 'a', sort: 'created_at:DESC', q: '', filters: current }), { wrapper: wrapper(`?filters=${encodeURIComponent(current)}`) });
    await waitFor(() => expect(idsFilters('/tasks/ids')).toBe(current));
    expect(vi.mocked(api.get).mock.calls.some(([url]) => url === '/tasks/filter-values')).toBe(false);
  });
});
