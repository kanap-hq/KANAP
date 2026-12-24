import { fireEvent, render, screen } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { describe, expect, it, vi } from 'vitest';
import { formatAmount } from '../../../i18n/formatters';

const LANG = 'en';
import api from '../../../api';
import { assetsSection, budgetLinesSection, contractsSection, processesSection, searchRelationItems } from './sections';
import type { BudgetLineRow, BusinessProcessRow, ContractRow } from './types';

vi.mock('../../../api', () => ({ default: { get: vi.fn() } }));

const t = ((key: string, opts?: Record<string, unknown>) =>
  (opts?.count != null ? `${key}(count=${opts.count})` : key)) as unknown as TFunction;

const line = (id: string, amount: number | null, status = 'enabled'): BudgetLineRow => ({
  id, item_number: 1, nature: 'opex', product_name: id, supplier_name: null, amount, currency: 'EUR', status,
});

const owner = { kind: 'projects', id: 'p1' } as const;

function totalsOf(lines: BudgetLineRow[]) {
  const section = budgetLinesSection({ t, owner, rows: lines, year: 2026, columnLabel: 'Budget', currency: 'EUR', lang: LANG });
  return section.totals!(lines);
}

describe('budget lines total', () => {
  it('adds the enabled lines only and says how many disabled lines it leaves out', () => {
    const totals = totalsOf([line('a', 100), line('b', 50), line('c', 1000, 'disabled')]);
    expect(totals.map((row) => row.key)).toEqual(['total', 'disabled']);
    expect(totals[0].cells.amount).toBe(formatAmount(150, LANG));
    render(<>{totals[1].label}</>);
    expect(screen.getByText('workspace.application.relations.disabledNotCounted(count=1)')).toBeInTheDocument();
  });

  it('counts every disabled line in the note, and shows a zero total when all are disabled', () => {
    const totals = totalsOf([line('a', 10, 'disabled'), line('b', 20, 'disabled')]);
    expect(totals[0].cells.amount).toBe(formatAmount(0, LANG));
    render(<>{totals[1].label}</>);
    expect(screen.getByText('workspace.application.relations.disabledNotCounted(count=2)')).toBeInTheDocument();
  });

  it('shows no total when no line has an amount, even with a disabled line', () => {
    expect(totalsOf([line('a', null), line('b', null), line('c', null, 'disabled')])).toEqual([]);
  });

  it('shows a zero total when the only amount is on a disabled line it leaves out', () => {
    const totals = totalsOf([line('a', null), line('b', 40, 'disabled')]);
    expect(totals.map((row) => row.key)).toEqual(['total', 'disabled']);
    expect(totals[0].cells.amount).toBe(formatAmount(0, LANG));
  });

  it('adds no note without a disabled line', () => {
    const totals = totalsOf([line('a', 100), line('b', null)]);
    expect(totals.map((row) => row.key)).toEqual(['total']);
    expect(totals[0].cells.amount).toBe(formatAmount(100, LANG));
  });
});

describe('relation picker search', () => {
  it('lists the page by business reference, whatever order the server answers in', async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: { items: [
        { id: 'p-14', item_number: 14, name: 'Fourteen' },
        { id: 'p-3', item_number: 3, name: 'Three' },
        { id: 'p-9', item_number: 9, name: 'Nine' },
        { id: 'p-x', item_number: null, name: 'No reference' },
      ] },
    } as never);
    const options = await searchRelationItems('/portfolio/projects', 'project', (row) => row.name ?? '')('');
    expect(options.map((option) => option.ref)).toEqual(['PRJ-3', 'PRJ-9', 'PRJ-14', null]);
  });
});

describe('asset relation picker', () => {
  it('names a cluster as the server pickers do, and leaves a plain asset as it is', async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: { items: [
        { id: 'a-1', name: 'QA-CL-A', asset_reference: 'AST-71', is_cluster: true },
        { id: 'a-2', name: 'QA-VM1', asset_reference: 'AST-74', is_cluster: false },
        { id: 'a-3', name: 'QA-VM2', asset_reference: 'AST-75' },
      ] },
    } as never);
    const label = (code?: string | null) => code ?? '';
    const section = assetsSection({ t, rows: [], kindLabel: label, environmentLabel: label, statusLabel: label });
    const options = await section.search!('QA');
    expect(options).toEqual([
      { id: 'a-1', label: 'common:selects.cluster QA-CL-A', ref: 'AST-71' },
      { id: 'a-2', label: 'QA-VM1', ref: 'AST-74' },
      { id: 'a-3', label: 'QA-VM2', ref: 'AST-75' },
    ]);
  });

  it('hints that a member belongs to its cluster, and leaves the cluster itself unmarked as a member', async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: { items: [
        { id: 'a-1', name: 'CL01', asset_reference: 'AST-1', is_cluster: true, cluster: 'CL01' },
        { id: 'a-2', name: 'vm-a', asset_reference: 'AST-2', is_cluster: false, cluster: 'CL01' },
        { id: 'a-3', name: 'plain', asset_reference: 'AST-3', is_cluster: false, cluster: null },
      ] },
    } as never);
    const label = (code?: string | null) => code ?? '';
    const hintT = ((key: string, opts?: { cluster?: string }) =>
      (opts?.cluster != null ? `${key}(${opts.cluster})` : key)) as unknown as TFunction;
    const section = assetsSection({ t: hintT, rows: [], kindLabel: label, environmentLabel: label, statusLabel: label });
    const options = await section.search!('CL01');
    expect(options).toEqual([
      { id: 'a-1', label: 'common:selects.cluster CL01', ref: 'AST-1' },
      { id: 'a-2', label: 'vm-a', ref: 'AST-2', hint: 'workspace.application.relations.memberOfCluster(CL01)' },
      { id: 'a-3', label: 'plain', ref: 'AST-3' },
    ]);
  });
});

describe('business process picker', () => {
  const linked: BusinessProcessRow = {
    id: 'bp-1', name: 'Aging', status: 'enabled', owner_name: null, path: 'Production › Aging',
  };

  it('offers the path in the list and keeps the name, with the path, on the linked row', async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: { items: [
        { id: 'bp-1', name: 'Aging', path: 'Production › Aging' },
        { id: 'bp-2', name: 'Production', path: 'Production' },
      ] },
    } as never);
    const section = processesSection({ t, rows: [linked] });
    expect(await section.search('')).toEqual([
      { id: 'bp-1', label: 'Production › Aging' },
      { id: 'bp-2', label: 'Production' },
    ]);
    expect(section.label(linked)).toBe('Aging');
    const name = section.columns.find((column) => column.key === 'name');
    render(<>{name!.render(linked)}</>);
    fireEvent.mouseOver(screen.getByText('Aging'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Production › Aging');
  });
});

describe('budget lines outside the data access', () => {
  const args = { t, owner, year: 2026, columnLabel: 'Budget', currency: 'EUR', lang: LANG };
  it('says "and N lines" under visible lines, "N lines" alone, and "N budget lines" without the budget right', () => {
    expect(budgetLinesSection({ ...args, rows: [line('a', 1)], hidden: 3 }).outside)
      .toEqual({ count: 3, text: 'workspace.application.relations.outside.and(count=3)' });
    expect(budgetLinesSection({ ...args, rows: [], hidden: 1 }).outside)
      .toEqual({ count: 1, text: 'workspace.application.relations.outside.only(count=1)' });
    expect(budgetLinesSection({ ...args, rows: null, hidden: 2 }).outside)
      .toEqual({ count: 2, text: 'workspace.application.relations.outside.count(count=2)' });
    expect(budgetLinesSection({ ...args, rows: [line('a', 1)] }).outside?.count).toBe(0);
  });
});

describe('contracts outside the data access', () => {
  const contract = (id: string): ContractRow => ({
    id,
    name: id,
    supplier_name: null,
    end_date: null,
    yearly_amount: null,
    currency: null,
    auto_renewal: false,
    in_renewal_window: false,
    status: 'enabled',
  });

  it('says "and N contracts" under visible contracts, "N contracts" alone, and "N contracts" without the module', () => {
    expect(contractsSection({ t, rows: [contract('k-1')], lang: 'en', hidden: 2 }).outside)
      .toEqual({ count: 2, text: 'workspace.application.relations.outside_contracts.and(count=2)' });
    expect(contractsSection({ t, rows: [], lang: 'en', hidden: 1 }).outside)
      .toEqual({ count: 1, text: 'workspace.application.relations.outside_contracts.only(count=1)' });
    expect(contractsSection({ t, rows: null, lang: 'en', hidden: 3 }).outside)
      .toEqual({ count: 3, text: 'workspace.application.relations.outside_contracts.count(count=3)' });
    expect(contractsSection({ t, rows: [contract('k-1')], lang: 'en' }).outside?.count).toBe(0);
  });
});

describe('contracts by their reference (lot R4)', () => {
  const row: ContractRow = {
    id: 'k-1', item_number: 12, name: 'SAP Maintenance', supplier_name: null, end_date: null, yearly_amount: null,
    currency: null, auto_renewal: false, in_renewal_window: false, status: 'enabled',
  };

  it('opens a linked contract by CTR-n, by its uuid without a number, and shows the reference first', () => {
    const section = contractsSection({ t, rows: [row], lang: 'en' });
    expect(section.href?.(row)).toBe('/ops/contracts/CTR-12/overview');
    expect(section.href?.({ ...row, item_number: null })).toBe('/ops/contracts/k-1/overview');
    const first = section.columns[0];
    expect(first.key).toBe('ref');
    render(<>{first.render(row)}</>);
    expect(screen.getByText('CTR-12')).toBeInTheDocument();
  });

  it('names the contracts of the picker by their reference', async () => {
    (api.get as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ data: { items: [{ id: 'k-1', item_number: 12, name: 'SAP Maintenance' }, { id: 'k-2', name: 'Old' }] } });
    const options = await contractsSection({ t, rows: [], lang: 'en' }).search!('', new AbortController().signal);
    expect(options.map((option) => [option.id, option.ref ?? null, option.label])).toEqual([['k-1', 'CTR-12', 'SAP Maintenance'], ['k-2', null, 'Old']]);
  });
});
