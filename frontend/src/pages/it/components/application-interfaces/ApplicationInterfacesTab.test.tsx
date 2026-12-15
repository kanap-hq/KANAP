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

describe('ApplicationInterfacesTab', () => {
  beforeEach(async () => { await i18n.changeLanguage('en'); });
  afterEach(cleanup);

  it('groups the rows by real deployment, tells two instances apart and marks the one from another environment', () => {
    renderTab();
    const regions = screen.getAllByRole('region');
    expect(regions.map((region) => region.getAttribute('aria-labelledby') && document.getElementById(region.getAttribute('aria-labelledby')!)?.textContent))
      .toEqual(['Prod', 'QA', 'Without instance']);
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

  it('speaks French', async () => {
    await i18n.changeLanguage('fr');
    renderTab();
    expect(screen.getByText('Sans instance')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader', { name: 'Rôle' })).toHaveLength(3);
    expect(screen.getByRole('img', { name: 'Rattachement QA, utilise ce déploiement Prod' })).toBeInTheDocument();
    expect(screen.getByText('Cible')).toBeInTheDocument();
  });
});
