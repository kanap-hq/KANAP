import { describe, expect, it } from 'vitest';
import {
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
