import { cleanup, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../../config/ThemeContext';
import i18n from '../../../../i18n';
import type { InterfaceMappingRule as Rule } from '../../../../api/endpoints/interfaces';
import type { Flow } from './flow';
import MappingSections from './MappingSections';

const leg = (id: string, leg_type: string, name: string) => ({ id, leg_type, flow_label: null, job_name: null,
  from_role: leg_type === 'load' ? 'middleware' : 'source', [leg_type === 'load' ? 'target_name' : 'source_name']: name });
const graph = { legs: [leg('a', 'extract', 'Orders'), leg('b', 'extract', 'Stock'), leg('out', 'load', 'Ledger')],
  deliveries: [{ output_leg_id: 'out', input_leg_ids: ['a', 'b'] }], middleware: [] } as unknown as Flow;
const rule = (id: string, field_legs: Rule['field_legs']) => ({ id, title: id, group_id: null, operation_kind: 'direct_copy', lifecycle: 'active',
  source_bindings: [{ path: 'head.amount' }], target_bindings: [{ path: 'line.amount' }], field_legs }) as unknown as Rule;

beforeEach(async () => { await i18n.changeLanguage('en'); });
afterEach(cleanup);

it('says that a rule waits for another input once its own left the interface', () => {
  const show = (field_legs: Rule['field_legs']) => render(<ThemeProvider theme={createAppTheme('light')}>
    <MappingSections graph={graph} output={graph.legs[2]} rules={[rule('Amount', field_legs)]} groups={[]} hidden={[]} canManage onOpen={vi.fn()} onAdd={vi.fn()} />
  </ThemeProvider>);
  const lost = show({ source: [null], target: ['out'], place: null });
  expect(screen.getByText(i18n.t('it:workspace.interface.exchange.unknown'))).toBeInTheDocument();
  lost.unmount();
  const named = show({ source: ['b'], target: ['out'], place: null });
  expect(screen.getByText('Stock')).toBeInTheDocument();
  expect(screen.queryByText(i18n.t('it:workspace.interface.exchange.unknown'))).toBeNull();
  named.unmount();
  // A message without a destination: nothing to choose yet, so nothing is asked.
  show(null);
  expect(screen.queryByText(i18n.t('it:workspace.interface.exchange.unknown'))).toBeNull();
});
