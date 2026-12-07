import { describe, expect, it } from 'vitest';
import { taskContextOf, withTaskContextValues } from './taskContext';

describe('task context', () => {
  it('names a budget line by its nature, any other record by its type', () => {
    expect(taskContextOf({ related_object_type: 'spend_item', related_object_nature: 'capex' })).toBe('capex');
    expect(taskContextOf({ related_object_type: 'spend_item', related_object_nature: 'opex' })).toBe('opex');
    // A line without its nature (no longer there): OPEX, as the server's filter reads it.
    expect(taskContextOf({ related_object_type: 'spend_item', related_object_nature: null })).toBe('opex');
    expect(taskContextOf({ related_object_type: 'contract' })).toBe('contract');
    expect(taskContextOf({ related_object_type: null })).toBeNull();
    expect(taskContextOf(undefined)).toBeUndefined();
  });

  it('reads a context filter kept from before as the natures it meant', () => {
    const status = { filterType: 'set', values: ['open'] };
    expect(withTaskContextValues({ status, related_object_type: { filterType: 'set', values: ['capex_item', 'spend_item', 'contract', null] } }))
      .toEqual({ status, related_object_type: { filterType: 'set', values: ['capex', 'opex', 'contract', null] } });
    expect(withTaskContextValues({ related_object_type: { filterType: 'set', values: ['capex_item', 'capex'] } }))
      .toEqual({ related_object_type: { filterType: 'set', values: ['capex'] } });
    expect(withTaskContextValues({ related_object_type: { filterType: 'text', type: 'equals', filter: 'capex_item' } }))
      .toEqual({ related_object_type: { filterType: 'text', type: 'equals', filter: 'capex' } });
  });

  it('keeps a model without a filter of before as it is', () => {
    const model = { related_object_type: { filterType: 'set', values: ['opex', 'project'] } };
    expect(withTaskContextValues(model)).toBe(model);
    expect(withTaskContextValues(null)).toBeNull();
    const other = { status: { filterType: 'set', values: ['open'] } };
    expect(withTaskContextValues(other)).toBe(other);
  });
});
