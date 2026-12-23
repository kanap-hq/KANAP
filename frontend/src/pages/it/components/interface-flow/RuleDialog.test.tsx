import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../../components/design';
import i18n from '../../../../i18n';
import type { InterfaceMappingRule as Rule } from '../../../../api/endpoints/interfaces';
import type { Flow } from './flow';
import { newRule } from './mapping';
import RuleDialog from './RuleDialog';

const graph = { singlePath: false, legs: [], deliveries: [], middleware: [], contributions: [] } as unknown as Flow;

function open(rule: Rule, flow = graph, error = '') {
  const onChange = vi.fn();
  render(<ThemeProvider theme={createAppTheme('light')}><KanapDialogProvider>
    <RuleDialog rule={rule} rules={[]} groups={[]} graph={flow} bindings={[]} canManage busy={false} error={error} confirmation={null}
      onChange={onChange} onClose={vi.fn()} onSave={vi.fn()} onDelete={vi.fn()} onCopy={vi.fn()} />
  </KanapDialogProvider></ThemeProvider>);
  return onChange;
}

describe('Mapping rule window', () => {
  beforeEach(async () => { await i18n.changeLanguage('en'); });
  afterEach(cleanup);

  it('records a field type chosen in the list, and one typed by hand', () => {
    const rule = { ...newRule([], graph, '', null), title: 'Currency', source_bindings: [{ path: 'head.currency' }] };
    const onChange = open(rule);
    const [sourceType] = screen.getAllByRole('combobox', { name: 'Type' });
    fireEvent.mouseDown(sourceType);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'decimal' }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ source_bindings: [{ path: 'head.currency', type: 'decimal' }] }));
    fireEvent.change(sourceType, { target: { value: 'iso-4217' } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ source_bindings: [{ path: 'head.currency', type: 'iso-4217' }] }));
  });

  it('marks the input a source still waits for, and an unfinished path, once a save is refused', () => {
    const leg = (id: string, leg_type: string, name: string) => ({ id, leg_type, flow_label: name, order_index: 0,
      from_role: leg_type === 'load' ? 'middleware' : 'source', to_role: leg_type === 'load' ? 'target' : 'middleware' });
    const two = { ...graph, legs: [leg('a', 'extract', 'Orders'), leg('b', 'extract', 'Stock'), leg('out', 'load', 'Ledger')],
      deliveries: [{ output_leg_id: 'out', input_leg_ids: ['a', 'b'], step_leg_ids: [] }] } as unknown as Flow;
    const rule = { ...newRule([], two, 'out', null), title: 'Amount', source_bindings: [{ path: 'head.amount' }], target_bindings: [{ path: 'line.' }] };
    open(rule, two);
    expect(screen.getByRole('combobox', { name: 'Input' })).not.toHaveAttribute('aria-invalid', 'true');
    cleanup();
    open(rule, two, 'Check the fields');
    expect(screen.getByRole('combobox', { name: 'Input' })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('textbox', { name: 'Source field 1' })).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('textbox', { name: 'Target field 1' })).toHaveAttribute('aria-invalid', 'true');
  });
});
