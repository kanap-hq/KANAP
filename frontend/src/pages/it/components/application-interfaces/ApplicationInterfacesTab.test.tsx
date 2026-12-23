import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import ApplicationInterfacesTab, { type ApplicationInterfaceEntry } from './ApplicationInterfacesTab';

const APP = '3f1b6a52-8c4d-4e7f-9a2b-5c6d7e8f9a01';
const ERP = '9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a';
const PROD = { id: 'a7d3e1c2-4b5f-4a6e-8d9c-0b1a2c3d4e5f', application_id: APP, environment: 'prod', name: null, companies: [], shared: true, alone: true };
const QA = { id: 'b8e4f2d3-5c6a-4b7f-9e0d-1c2b3d4e5f6a', application_id: APP, environment: 'qa', name: null, companies: [], shared: true, alone: true };
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const entry = (over: Partial<ApplicationInterfaceEntry> & { id: string; name: string }): ApplicationInterfaceEntry => ({
  interface_reference: null, interface_id: null, environment: 'prod', via_middleware: false,
  source_application_id: APP, source_application_name: 'DPI', source_application_reference: 'APP-1',
  target_application_id: ERP, target_application_name: 'ERP', target_application_reference: 'APP-2',
  middleware_application_ids: [], middleware_application_names: [],
  interface_instance_id: null, interface_instance_name: null, deployment: null, roles: [],
  ...over,
});

// INT-31: two production instances on the one Prod deployment, and its QA instance that uses Prod.
// INT-32: an unnamed QA instance on the QA deployment. INT-33: no instance yet.
const INT31 = { id: 'c9f5a3e4-6d7b-4c8a-8f1e-2d3c4e5f6a7b', name: 'Movements', interface_reference: 'INT-31' };
const ROWS: ApplicationInterfaceEntry[] = [
  entry({ ...INT31, interface_instance_id: 'd0a6b4f5-7e8c-4d9b-8a2f-3e4d5f6a7b8c', interface_instance_name: 'North', deployment: PROD, roles: ['source'] }),
  entry({ ...INT31, interface_instance_id: 'e1b7c5a6-8f9d-4eac-9b3a-4f5e6a7b8c9d', interface_instance_name: 'South', deployment: PROD, roles: ['source'] }),
  entry({ ...INT31, environment: 'qa', interface_instance_id: 'f2c8d6b7-9a0e-4fbd-8c4b-5a6f7b8c9d0e', interface_instance_name: 'Acceptance', deployment: PROD, roles: ['source'] }),
  entry({ id: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', name: 'Invoices', interface_reference: 'INT-32', environment: 'qa',
    interface_instance_id: '1b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e', deployment: QA, roles: ['target'],
    source_application_id: ERP, source_application_name: 'ERP', source_application_reference: 'APP-2',
    target_application_id: APP, target_application_name: 'DPI', target_application_reference: 'APP-1' }),
  entry({ id: '2c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f', name: 'Leads', interface_reference: 'INT-33', environment: null }),
];

function renderTab(props: Partial<React.ComponentProps<typeof ApplicationInterfacesTab>> = {}) {
  const onRetry = vi.fn();
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <MemoryRouter>
        <ApplicationInterfacesTab
          appId={APP}
          rows={ROWS}
          loading={false}
          error={null}
          onRetry={onRetry}
          interfaceHref={(id) => `/it/interfaces/${id}/environments`}
          applicationHref={(id) => `/it/applications/${id}/overview`}
          {...props}
        />
      </MemoryRouter>
    </ThemeProvider>,
  );
  return onRetry;
}

const bodyRows = (region: HTMLElement) => within(region).getAllByRole('row').slice(1);

const headings = () => screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((cell) => cell.textContent);
let consoleError: { mock: { calls: unknown[][] }; mockRestore: () => void };

describe('ApplicationInterfacesTab', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    consoleError = vi.spyOn(console, 'error');
  });
  afterEach(() => {
    cleanup();
    // No row shares its key with another.
    expect(consoleError.mock.calls.filter((call) => String(call[0]).includes('same key'))).toEqual([]);
    consoleError.mockRestore();
  });

  it('groups the rows by real deployment, tells two instances apart and marks the one from another environment', () => {
    renderTab();
    const regions = screen.getAllByRole('region');
    expect(headings()).toEqual(['Prod', 'QA', 'No instance on this application']);
    expect(regions.map((region) => region.getAttribute('aria-labelledby') && document.getElementById(region.getAttribute('aria-labelledby')!)?.textContent))
      .toEqual(headings());
    const [prod, qa, none] = regions;
    // Two Prod instances on one deployment: two rows. The QA instance that uses Prod sits under Prod, with its environment and a marker.
    expect(bodyRows(prod).map((row) => within(row).getAllByRole('cell')[1].textContent)).toEqual(['North', 'South', 'AcceptanceQA']);
    expect(within(prod).getAllByRole('img', { name: 'Environment QA, uses this Prod deployment' })).toHaveLength(1);
    expect(within(bodyRows(prod)[0]).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['INT-31Movements', 'North', 'Source', 'ERP', '—']);
    // An unnamed instance is named by its environment; the application is its target, the other end its source.
    expect(within(bodyRows(qa)[0]).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['INT-32Invoices', 'QA', 'Target', 'ERP', '—']);
    expect(within(qa).queryByRole('img')).toBeNull();
    expect(within(bodyRows(none)[0]).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['INT-33Leads', '—', 'Source', 'ERP', '—']);
    expect(within(prod).getAllByRole('link', { name: /Movements/ })[0].getAttribute('href')).toBe('/it/interfaces/INT-31/environments');
    expect(within(prod).getAllByRole('link', { name: 'ERP' })[0].getAttribute('href')).toBe('/it/applications/APP-2/overview');
    expect(document.body.textContent).not.toMatch(UUID);
  });

  it('retains the exact instance and hides previous rows on revocation', () => {
    const rows = ['one', 'two'].map(interface_instance_id => entry({ ...INT31, interface_instance_id, deployment: PROD,
      usages: [{ id: 'usage', label: 'Absences', status: null }], counterparts: [
        { id: ERP, sequential_id: 'APP-2', name: 'ERP', routes: ['direct'] },
        { id: 'other', sequential_id: 'APP-3', name: 'Access', routes: ['via_middleware'] },
      ] }));
    renderTab({ rows });
    expect(screen.getAllByRole('link', { name: /Movements/ }).map(a => a.getAttribute('href'))).toEqual([
      '/it/interfaces/INT-31/environments?instance=one', '/it/interfaces/INT-31/environments?instance=two',
    ]);
    cleanup();
    renderTab({ rows, error: { response: { status: 403 } } });
    expect(screen.queryByText('Movements')).toBeNull();
    expect(screen.queryByText('Absences')).toBeNull();
  });

  it('says a read in progress, offers to retry a failed one and names a refusal, never as no interface', () => {
    renderTab({ rows: [], loading: true });
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.queryByText('No interfaces found for this application.')).toBeNull();
    cleanup();

    const onRetry = renderTab({ rows: [], error: { response: { status: 500 } } });
    expect(screen.getByText('The interfaces could not be loaded.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    cleanup();

    renderTab({ rows: [], error: { response: { status: 403 } } });
    expect(screen.getByText('Interfaces not readable with your access.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.queryByText('No interfaces found for this application.')).toBeNull();
  });

  it('makes one row of the instances it cannot tell apart, with their count and roles, and keeps named ones apart', async () => {
    const instance = (id: string, name: string | null, environment: string, roles: ApplicationInterfaceEntry['roles']) => entry({
      ...INT31, environment, interface_instance_id: id, interface_instance_name: name, deployment: PROD, roles,
    });
    renderTab({ rows: [
      instance('3d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f6a', 'North', 'prod', ['source']),
      instance('4e5f6a7b-8c9d-4e0f-9a1b-2c3d4e5f6a7b', ' North ', 'prod', ['middleware']),
      instance('5f6a7b8c-9d0e-4f1a-8b2c-3d4e5f6a7b8c', 'South', 'prod', ['source']),
      instance('6a7b8c9d-0e1f-4a2b-9c3d-4e5f6a7b8c9d', null, 'qa', ['source']),
      instance('7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e', null, 'qa', ['source']),
    ] });
    const [prod] = screen.getAllByRole('region');
    expect(bodyRows(prod).map(cells)).toEqual([
      ['INT-31Movements', 'North · 2 instances', 'Source, Middleware', 'ERP', '—'],
      ['INT-31Movements', 'South', 'Source', 'ERP', '—'],
      ['INT-31Movements', 'QA · 2 instances', 'Source', 'ERP', '—'],
    ]);
    expect(within(prod).getAllByRole('img', { name: 'Environment QA, uses this Prod deployment' })).toHaveLength(1);
    cleanup();
    await i18n.changeLanguage('fr');
    renderTab({ rows: [
      instance('6a7b8c9d-0e1f-4a2b-9c3d-4e5f6a7b8c9d', null, 'prod', ['source']),
      instance('7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e', null, 'prod', ['source']),
    ] });
    expect(screen.getByText('Prod · 2 instances')).toBeInTheDocument();
  });

  it('names the roles of a middleware, and of an application at both ends, without roles from the server', () => {
    const CRM = '8c9d0e1f-2a3b-4c4d-9e5f-6a7b8c9d0e1f';
    renderTab({ rows: [
      entry({ id: '9d0e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a', name: 'Orders', interface_reference: 'INT-40',
        source_application_id: ERP, source_application_name: 'ERP', target_application_id: CRM, target_application_name: 'CRM',
        middleware_application_ids: [APP], middleware_application_names: ['DPI'], via_middleware: true,
        interface_instance_id: '0e1f2a3b-4c5d-4e6f-9a7b-8c9d0e1f2a3b', deployment: PROD, roles: ['middleware'] }),
      entry({ id: '1f2a3b4c-5d6e-4f7a-8b8c-9d0e1f2a3b4c', name: 'Loopback', interface_reference: 'INT-41',
        target_application_id: APP, target_application_name: 'DPI',
        interface_instance_id: '2a3b4c5d-6e7f-4a8b-9c9d-0e1f2a3b4c5d', deployment: PROD, roles: [] }),
    ] });
    const [prod] = screen.getAllByRole('region');
    expect(bodyRows(prod).map(cells)).toEqual([
      ['INT-40Orders', 'Prod', 'Middleware', 'ERP → CRM', '—'],
      ['INT-41Loopback', 'Prod', 'Source, Target', 'DPI → DPI', '—'],
    ]);
    expect(within(prod).queryByRole('link', { name: /→/ })).toBeNull();
  });

  it('orders the deployments of one environment by their label, before the other environments', () => {
    const deployment = (id: string, environment: string, name: string) => ({ id, application_id: APP, environment, name, companies: [], shared: true, alone: false });
    const row = (instance: string, at: ReturnType<typeof deployment>) => entry({ ...INT31, environment: at.environment, interface_instance_id: instance, deployment: at, roles: ['source'] });
    renderTab({ rows: [
      row('3b4c5d6e-7f8a-4b9c-8d0e-1f2a3b4c5d6e', deployment('4c5d6e7f-8a9b-4c0d-9e1f-2a3b4c5d6e7f', 'qa', 'Central')),
      row('5d6e7f8a-9b0c-4d1e-8f2a-3b4c5d6e7f8a', deployment('6e7f8a9b-0c1d-4e2f-9a3b-4c5d6e7f8a9b', 'prod', 'Europe')),
      row('7f8a9b0c-1d2e-4f3a-8b4c-5d6e7f8a9b0c', deployment('8a9b0c1d-2e3f-4a4b-9c5d-6e7f8a9b0c1d', 'prod', 'Americas')),
    ] });
    expect(headings().map((text) => text?.split(' · ').slice(0, 2).join(' · '))).toEqual(['Prod · Americas', 'Prod · Europe', 'QA · Central']);
  });

  it('keeps the rows on screen when a new read fails, and says so', () => {
    const onRetry = renderTab({ error: { response: { status: 500 } } });
    expect(screen.getByText('The interfaces could not be loaded.')).toBeInTheDocument();
    expect(headings()).toEqual(['Prod', 'QA', 'No instance on this application']);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('speaks French', async () => {
    await i18n.changeLanguage('fr');
    renderTab();
    expect(screen.getByRole('heading', { name: 'Sans instance sur cette application' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader', { name: 'Rôle' })).toHaveLength(3);
    expect(screen.getByRole('img', { name: 'Environnement QA, utilise ce déploiement Prod' })).toBeInTheDocument();
    expect(screen.getByText('Cible')).toBeInTheDocument();
  });
});
