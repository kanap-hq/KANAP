import { describe, expect, it } from 'vitest';
import { withoutTextModelsOn } from './setColumnModels';

describe('withoutTextModelsOn', () => {
  const text = { filterType: 'text', type: 'contains', filter: 'sage' };
  const set = { filterType: 'set', values: ['Sage'] };

  it('drops a text model on a column that now offers its values, and keeps every other model', () => {
    const model = { supplier_name: text, name: text, lifecycle: { filterType: 'set', values: ['active'] } };
    expect(withoutTextModelsOn(model, ['supplier_name', 'owners_it'])).toEqual({
      name: text,
      lifecycle: { filterType: 'set', values: ['active'] },
    });
    // The saved filters themselves are left as they were.
    expect(model.supplier_name).toBe(text);
  });

  it('keeps a set model, and returns the same object when nothing goes', () => {
    const model = { supplier_name: set, name: text };
    expect(withoutTextModelsOn(model, ['supplier_name'])).toBe(model);
    expect(withoutTextModelsOn(null, ['supplier_name'])).toBeNull();
    expect(withoutTextModelsOn(undefined, ['supplier_name'])).toBeUndefined();
  });
});
