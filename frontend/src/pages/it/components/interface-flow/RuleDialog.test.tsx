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

const graph = { complex_edits: true, singlePath: false, legs: [], deliveries: [], middleware: [], contributions: [] } as unknown as Flow;

function open(rule: Rule) {
  const onChange = vi.fn();
  render(<ThemeProvider theme={createAppTheme('light')}><KanapDialogProvider>
    <RuleDialog rule={rule} rules={[]} groups={[]} graph={graph} bindings={[]} canManage busy={false} error="" confirmation={null}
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
});
