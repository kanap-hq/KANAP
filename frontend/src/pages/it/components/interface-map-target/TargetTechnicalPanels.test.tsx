import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import { TargetEdgePanel } from './TargetTechnicalPanels';
import type { TargetMapEdge, TargetMapInterface, TargetMapUsage } from './targetMap';

vi.mock('./TargetLinkConnections', () => ({ default: () => null }));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const usage = (n: number, values: Partial<TargetMapUsage> = {}): TargetMapUsage => ({
  id: id(n), interface_id: id(1), interface_instance_id: id(n + 10), interface_instance_name: null, interface_leg_id: id(n + 20),
  leg_type: 'extract', environment: 'prod', source_environment: 'prod', target_environment: 'prod', cross_environment: false,
  outside_interface_instance_environment: false, jobs: [], ...values,
});
const job = (name: string, source_addresses: string | null = null, target_addresses: string | null = null) => ({ id: name, name, source_addresses, target_addresses });
const edge = (shown: TargetMapUsage): TargetMapEdge => ({
  id: shown.id, source_deployment_id: id(60), target_deployment_id: id(61), source_environment: 'prod', target_environment: 'prod',
  cross_environment: false, outside_interface_instance_environment: false, usage: shown,
});
const interfaces = new Map([[id(1), { id: id(1), interface_reference: 'INT-4', name: 'Orders' } as TargetMapInterface]]);

const onOpenJob = vi.fn();
function renderPanel(shown: TargetMapUsage, group?: string[]) {
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <MemoryRouter>
        <TargetEdgePanel edge={edge(shown)} interfaces={interfaces} group={group} params={{}} heading="Network connections" onOpenJob={onOpenJob} />
      </MemoryRouter>
    </ThemeProvider>,
  );
}
const card = (name: string) => screen.getByRole('button', { name }).parentElement as HTMLElement;

describe('TargetEdgePanel', () => {
  beforeEach(async () => { await i18n.changeLanguage('en'); });
  afterEach(cleanup);

  it('shows each job of a flow with its addresses, and nothing for an empty value', async () => {
    renderPanel(usage(2, { jobs: [job('MOVE_01', 'sftp://records/out\nsftp://records/late', 'mq://hub/in'), job('CHECK_01')] }));
    const shown = card('INT-4 · Orders');
    expect(shown).toHaveTextContent(/Job: MOVE_01.*Job: CHECK_01/);
    fireEvent.click(within(shown).getByRole('button', { name: 'MOVE_01' }));
    expect(onOpenJob).toHaveBeenCalledWith(id(1), 'MOVE_01');
    expect(within(shown).getByText('Source endpoint: sftp://records/out, sftp://records/late')).toBeInTheDocument();
    expect(within(shown).getByText('Target endpoint: mq://hub/in')).toBeInTheDocument();
    cleanup();

    renderPanel(usage(3, { jobs: [job('LOAD_01', null, 'https://warehouse/stock')] }));
    const partial = card('INT-4 · Orders');
    expect(within(partial).getByText('Target endpoint: https://warehouse/stock')).toBeInTheDocument();
    expect(within(partial).queryByText(/Source endpoint:/)).toBeNull();
    cleanup();

    renderPanel(usage(4));
    expect(screen.queryByText(/Job:|endpoint:/)).toBeNull();
  });

  it('names the messages, each opening its mapping, and the companies, five then the count of the others', async () => {
    const named = (n: number, name: string) => ({ id: id(n), name });
    renderPanel(usage(2, { messages: [named(80, 'Order'), named(81, 'Bill')], companies: 'ABCDEFG'.split('').map((name, i) => named(90 + i, name)) }));
    const shown = within(card('INT-4 · Orders'));
    expect(shown.getByRole('link', { name: 'Bill' })).toHaveAttribute('href', `/it/interfaces/INT-4/data-mapping?message=${id(81)}`);
    expect(shown.getByRole('link', { name: 'Bill' })).toHaveAttribute('target', '_blank');
    expect(shown.getByText(/^Messages:/)).toHaveTextContent('Messages: Order, Bill');
    expect(shown.getByText(/^Companies:/)).toHaveTextContent('Companies: A, B, C, D, E +2');
    cleanup();
    renderPanel(usage(2, { companies: [named(90, 'A'), named(91, 'B')] }), [id(90), id(91)]);
    expect(screen.getByText(/^Companies:/)).toHaveTextContent('Companies: Whole group');
    cleanup();
    renderPanel(usage(3, { messages: [], companies: null }));
    expect(screen.queryByText(/Messages:|Companies:/)).toBeNull();
  });

  it('speaks French', async () => {
    await i18n.changeLanguage('fr');
    renderPanel(usage(2, { jobs: [job('MOVE_01', 'sftp://records/out')] }));
    expect(card('INT-4 · Orders')).toHaveTextContent('Job : MOVE_01');
    expect(screen.getByText('Point de terminaison source : sftp://records/out')).toBeInTheDocument();
  });
});
