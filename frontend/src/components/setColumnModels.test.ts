import { describe, expect, it } from 'vitest';
import { restoreSetColumnModels, setColumnValuesToCheck } from './setColumnModels';

const rule = { columns: ['supplier_name', 'owners_it', 'priority_level'], singleValue: ['supplier_name', 'priority_level'] };

describe('restoreSetColumnModels', () => {
  const text = { filterType: 'text', type: 'contains', filter: 'sage' };
  const equals = (filter: string) => ({ filterType: 'text', type: 'equals', filter });
  const set = { filterType: 'set', values: ['Sage'] };

  it('drops a text model on a column that now offers its values, and keeps every other model', () => {
    const model = { supplier_name: text, name: text, lifecycle: { filterType: 'set', values: ['active'] } };
    expect(restoreSetColumnModels(model, rule, {})).toEqual({
      name: text,
      lifecycle: { filterType: 'set', values: ['active'] },
    });
    // The saved filters themselves are left as they were.
    expect(model.supplier_name).toBe(text);
  });

  it('turns an equals model into the one value, when the column lists that value as such', () => {
    const values = { supplier_name: ['Cegid', 'Sage', null], priority_level: ['high', 'low'] };
    expect(restoreSetColumnModels({ supplier_name: equals('Sage') }, rule, values)).toEqual({ supplier_name: { filterType: 'set', values: ['Sage'] } });
    // The case differs, or the value is a translated label rather than the stored one: left out.
    expect(restoreSetColumnModels({ supplier_name: equals('sage') }, rule, values)).toEqual({});
    expect(restoreSetColumnModels({ priority_level: equals('Haute') }, rule, values)).toEqual({});
    expect(restoreSetColumnModels({ priority_level: equals('high') }, rule, values)).toEqual({ priority_level: { filterType: 'set', values: ['high'] } });
    // A column whose cell holds several values, or values not read: left out.
    expect(restoreSetColumnModels({ owners_it: equals('Ana Martin') }, rule, { owners_it: ['Ana Martin'] })).toEqual({});
    expect(restoreSetColumnModels({ supplier_name: equals('Sage') }, rule, {})).toEqual({});
    // A combined model (two conditions) is no single value.
    expect(restoreSetColumnModels({ supplier_name: { filterType: 'text', operator: 'OR', conditions: [equals('Sage'), equals('Cegid')] } }, rule, values)).toEqual({});
  });

  it('keeps a set model, and returns the same object when nothing changes', () => {
    const model = { supplier_name: set, name: text };
    expect(restoreSetColumnModels(model, rule, {})).toBe(model);
    expect(restoreSetColumnModels(null, rule, {})).toBeNull();
    expect(restoreSetColumnModels(undefined, rule, {})).toBeUndefined();
  });
});

describe('setColumnValuesToCheck', () => {
  it('names the single-value columns holding an equals model, each once', () => {
    const model = {
      supplier_name: { filterType: 'text', type: 'equals', filter: 'Sage' },
      priority_level: { filterType: 'text', type: 'contains', filter: 'hi' },
      owners_it: { filterType: 'text', type: 'equals', filter: 'Ana' },
    };
    expect(setColumnValuesToCheck(model, rule)).toEqual(['supplier_name']);
    expect(setColumnValuesToCheck(null, rule)).toEqual([]);
  });
});
