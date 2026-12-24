import type { CostBlock, CostItem, CostLine, CostPerson, Counted, Figures, RecordCosts, YearAmount } from './costsTypes';

type Amounts = Omit<Figures, 'year'>;
type TimeRow = { kind: 'person'; person: CostPerson; typeId: string | null; time: Amounts; contracts: ContractRow[]; amounts: Amounts }
  | { kind: 'block'; block: CostBlock; amounts: Amounts };
type ContractRow = { kind: 'line'; line: CostLine; amounts: Amounts };
type ExpenseRow = ContractRow | { kind: 'item'; item: CostItem; amounts: Amounts }
  | { kind: 'hidden'; count: number; amounts: Amounts };

const empty = (): Amounts => ({ estimate: 0, actual: 0, at_completion: 0 });

export function sumCosts(rows: readonly Amounts[]): Amounts {
  const total = empty();
  for (const row of rows) {
    total.estimate += row.estimate;
    total.actual += row.actual;
    total.at_completion += row.at_completion;
  }
  return total;
}

/** The API has already deducted time across years. A zero balance is significant. */
function netCost(years: (YearAmount & { counted?: Counted })[], year: number | null): Amounts {
  const total = empty();
  for (const row of years) {
    if (year !== null && row.year !== year) continue;
    total.estimate += row.counted?.estimate ?? row.amount;
    total.at_completion += row.counted?.at_completion ?? row.amount;
  }
  return total;
}

/**
 * The years counted of a line that has no amount in any of them ("2027, 2028"): its money is in other
 * years, or nowhere yet, and its 0 would say nothing. Null for a line with an amount, or without a rate.
 */
export function yearsWithoutAmount(line: Pick<CostLine, 'years'>): string | null {
  if (!line.years.length || line.years.some(entry => entry.line_amount || entry.amount || entry.fx_missing)) return null;
  return line.years.map(entry => entry.year).join(', ');
}

/** Top-level rows alone add up to the project. Children explain their parent's figures. */
export function projectCostRows(data: Pick<RecordCosts, 'view' | 'blocks' | 'lines' | 'hidden_lines' | 'items'>, year: number | null) {
  const team: TimeRow[] = [];
  const expenses: ExpenseRow[] = [];
  const byPerson = new Map<string, ContractRow[]>();
  const period = (rows: Figures[]) => sumCosts(year === null ? rows : rows.filter(row => row.year === year));

  if (data.view === 'detailed') {
    for (const block of data.blocks) {
      for (const person of block.people ?? []) byPerson.set(person.user_id, []);
    }
  }
  for (const line of data.lines) {
    const row: ContractRow = { kind: 'line', line, amounts: netCost(line.years, year) };
    const ids = line.covered_user_ids ?? [];
    // A shared balance belongs to the contract once. Do not invent a split between people.
    const contracts = ids.length === 1 ? byPerson.get(ids[0]) : undefined;
    if (contracts) contracts.push(row);
    else expenses.push(row);
  }
  for (const block of data.blocks) {
    if (data.view === 'reader' || !block.people?.length) {
      team.push({ kind: 'block', block, amounts: period(block.years) });
      continue;
    }
    for (const person of block.people) {
      const contracts = byPerson.get(person.user_id) ?? [];
      const time = period(person.years);
      const amounts = sumCosts([time, ...contracts.map(row => row.amounts)]);
      team.push({ kind: 'person', typeId: block.employment_type_id, person, time, contracts, amounts });
    }
  }
  if (data.hidden_lines) {
    const { count, years } = data.hidden_lines;
    expenses.push({ kind: 'hidden', count, amounts: netCost(years, year) });
  }
  for (const item of data.items) {
    expenses.push({ kind: 'item', item, amounts: netCost(item.years, year) });
  }
  return { team, expenses };
}
