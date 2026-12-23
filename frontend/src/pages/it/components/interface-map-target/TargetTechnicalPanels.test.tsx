import { cleanup, render, screen, within } from '@testing-library/react';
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
  outside_interface_instance_environment: false, source_endpoint: null, target_endpoint: null, env_job_name: null, ...values,
});
const edge = (usages: TargetMapUsage[], shared = false): TargetMapEdge => ({
  id: shared ? `shared:${id(70)}` : `private:${id(50)}`, provenance: shared ? 'shared' : 'private',
  shared_config_id: shared ? id(70) : null, shared_leg_name: shared ? 'Movements' : null, source_deployment_id: id(60),
  target_deployment_id: id(61), source_environment: 'prod', target_environment: 'prod', cross_environment: false,
  outside_interface_instance_environment: false, usage_count: usages.length, usages,
} as TargetMapEdge);
const interfaces = new Map([[id(1), { id: id(1), interface_reference: 'INT-4', name: 'Orders' } as TargetMapInterface]]);

function renderPanel(usages: TargetMapUsage[], shared = false, group?: string[]) {
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <MemoryRouter>
        <TargetEdgePanel edge={edge(usages, shared)} interfaces={interfaces} group={group} params={{}} heading="Network connections" />
      </MemoryRouter>
    </ThemeProvider>,
  );
}
const card = (name: string) => screen.getByRole('button', { name }).parentElement as HTMLElement;

describe('TargetEdgePanel', () => {
  beforeEach(async () => { await i18n.changeLanguage('en'); });
  afterEach(cleanup);

  it('shows the job name and the endpoints a usage has, one line each, and nothing for an empty value', async () => {
    renderPanel([usage(2, { env_job_name: 'MOVE_01', source_endpoint: 'sftp://records/out', target_endpoint: 'mq://hub/in' })]);
    const shown = card('INT-4 · Orders');
    expect(within(shown).getByText('Job: MOVE_01')).toBeInTheDocument();
    expect(within(shown).getByText('Source endpoint: sftp://records/out')).toBeInTheDocument();
    expect(within(shown).getByText('Target endpoint: mq://hub/in')).toBeInTheDocument();
    cleanup();

    renderPanel([usage(3, { target_endpoint: 'https://warehouse/stock', env_job_name: '  ' })]);
    const partial = card('INT-4 · Orders');
    expect(within(partial).getByText('Target endpoint: https://warehouse/stock')).toBeInTheDocument();
    expect(within(partial).queryByText(/Job:|Source endpoint:/)).toBeNull();
    cleanup();

    renderPanel([usage(4)]);
    expect(screen.queryByText(/Job:|endpoint:/)).toBeNull();
  });

  it('says the values of a shared configuration once for its link, not on each usage', async () => {
    const values = { env_job_name: 'MOVE_01', source_endpoint: 'sftp://records/out' };
    renderPanel([usage(2, values), usage(3, { ...values, interface_instance_name: 'Acceptance', environment: 'qa' })], true);
    expect(screen.getAllByText('Job: MOVE_01')).toHaveLength(1);
    expect(screen.getAllByText('Source endpoint: sftp://records/out')).toHaveLength(1);
    for (const shown of screen.getAllByRole('button', { name: 'INT-4 · Orders' })) {
      expect(within(shown.parentElement as HTMLElement).queryByText(/Job:|endpoint:/)).toBeNull();
    }
  });

  it('names the messages, each opening its mapping, and the companies, five then the count of the others', async () => {
    const named = (n: number, name: string) => ({ id: id(n), name });
    renderPanel([usage(2, { messages: [named(80, 'Order'), named(81, 'Bill')], companies: 'ABCDEFG'.split('').map((name, i) => named(90 + i, name)) })]);
    const shown = within(card('INT-4 · Orders'));
    expect(shown.getByRole('link', { name: 'Bill' })).toHaveAttribute('href', `/it/interfaces/INT-4/data-mapping?message=${id(81)}`);
    expect(shown.getByText(/^Messages:/)).toHaveTextContent('Messages: Order, Bill');
    expect(shown.getByText(/^Companies:/)).toHaveTextContent('Companies: A, B, C, D, E +2');
    cleanup();
    renderPanel([usage(2, { companies: [named(90, 'A'), named(91, 'B')] })], false, [id(90), id(91)]);
    expect(screen.getByText(/^Companies:/)).toHaveTextContent('Companies: Whole group');
    cleanup();
    renderPanel([usage(3, { messages: [], companies: null })]);
    expect(screen.queryByText(/Messages:|Companies:/)).toBeNull();
  });

  it('speaks French', async () => {
    await i18n.changeLanguage('fr');
    renderPanel([usage(2, { env_job_name: 'MOVE_01', source_endpoint: 'sftp://records/out' })]);
    expect(screen.getByText('Tâche : MOVE_01')).toBeInTheDocument();
    expect(screen.getByText('Point de terminaison source : sftp://records/out')).toBeInTheDocument();
  });
});
