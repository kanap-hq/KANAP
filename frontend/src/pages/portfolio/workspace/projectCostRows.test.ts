import { describe, expect, it } from 'vitest';
import { projectCostRows, sumCosts, yearsWithoutAmount } from './projectCostRows';
import type { CostLine, CostPerson } from './costsTypes';

const person = (id: string): CostPerson => ({
  user_id: id, contributor_id: id, first_name: id, last_name: '', daily_rate: 880, rate_origin: 'contributor',
  years: [
    { year: 2026, estimate: 4321, actual: 2640, at_completion: 4730, estimate_days: 4.91, actual_days: 3, at_completion_days: 5.38 },
    { year: 2027, estimate: 343, actual: 0, at_completion: 3190, estimate_days: 0.39, actual_days: 0, at_completion_days: 3.63 },
  ],
});
const line = (ids: string[]): CostLine => ({
  id: 'contract', item_number: 1, product_name: 'Service', supplier_name: null, category_id: null,
  source: 'link', nature: 'opex', covered_user_ids: ids,
  years: [{ year: 2026, line_amount: 191840, amount: 191840, share: null, pct: 100,
    counted: { estimate: 187176, at_completion: 183920 } }],
});
const project = {
  view: 'detailed' as const, lines: [line(['one'])], items: [], hidden_lines: null,
  blocks: [{ employment_type_id: null, people: [person('one')], years: person('one').years }],
};

describe('project cost breakdown', () => {
  it('names the years counted of a line with no amount in any of them, and only then', () => {
    const none = { line_amount: null, share: null, pct: null, amount: 0 };
    expect(yearsWithoutAmount({ years: [{ year: 2027, ...none }, { year: 2028, ...none, line_amount: 0 }] })).toBe('2027, 2028');
    expect(yearsWithoutAmount({ years: [{ year: 2027, ...none }, { year: 2028, ...none, line_amount: 2400, amount: 2400 }] })).toBeNull();
    expect(yearsWithoutAmount({ years: [{ year: 2027, ...none, line_amount: 2400, pct: 0 }] })).toBeNull();
    expect(yearsWithoutAmount({ years: [{ year: 2027, ...none, fx_missing: true }] })).toBeNull();
    expect(yearsWithoutAmount({ years: [] })).toBeNull();
  });

  it('uses the net amount for each measure, including deductions for time in another year', () => {
    const { team, expenses } = projectCostRows(project, 2026);
    expect(expenses).toHaveLength(0);
    expect(team).toMatchObject([{ kind: 'person', time: { estimate: 4321 },
      amounts: { estimate: 191497, actual: 2640, at_completion: 188650 } }]);
    expect(projectCostRows(project, null).team[0].amounts).toEqual({ estimate: 191840, actual: 2640, at_completion: 191840 });
    expect(projectCostRows(project, 2027).team[0].amounts.estimate).toBe(343);
  });

  it('keeps multiple contracts on one person, including a fully deducted line', () => {
    const other = line(['one']);
    other.id = 'other';
    other.years[0].counted = { estimate: 0, at_completion: 0 };
    const { team, expenses } = projectCostRows({ ...project, lines: [...project.lines, other] }, null);
    expect(team).toMatchObject([{ contracts: [{ line: { id: 'contract' } }, { line: { id: 'other' } }], amounts: { estimate: 191840 } }]);
    expect(expenses).toEqual([]);
  });

  it('counts shared, hidden and unmatched balances once, alongside manual expenses', () => {
    const { team, expenses } = projectCostRows({
      ...project, blocks: [{ ...project.blocks[0], people: [person('one'), person('two')] }],
      lines: [line(['one', 'two']), { ...line(['former']), id: 'former', years: [] }],
      hidden_lines: { count: 2, years: [{ year: 2026, amount: 400, counted: { estimate: 10, at_completion: 12 } }], fx_missing: false },
      items: [{ id: 'manual', label: 'Training', category_id: null, years: [{ year: 2026, amount: 12000 }] }],
    }, 2026);
    expect(expenses.map(row => row.kind)).toEqual(['line', 'line', 'hidden', 'item']);
    expect(sumCosts([...team, ...expenses].map(row => row.amounts))).toEqual({
      estimate: 2 * 4321 + 187176 + 10 + 12000, actual: 5280, at_completion: 2 * 4730 + 183920 + 12 + 12000,
    });
  });

  it('preserves aggregate time and separate lines when the reader sees no individual costs', () => {
    const { team, expenses } = projectCostRows({
      ...project, view: 'reader', blocks: [{ employment_type_id: null, years: person('one').years }],
      lines: [line([])],
    }, 2026);
    expect(team).toMatchObject([{ kind: 'block', amounts: { estimate: 4321 } }]);
    expect(expenses).toMatchObject([{ kind: 'line', amounts: { estimate: 187176 } }]);
  });
});
