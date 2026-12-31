import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design/KanapDialogProvider';
import DeploymentsEditor, { type DeploymentRecord } from './DeploymentsEditor';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
const apiPatch = vi.hoisted(() => vi.fn());
const apiDelete = vi.hoisted(() => vi.fn());

vi.mock('../../../api', () => ({
  default: { get: apiGet, post: apiPost, patch: apiPatch, delete: apiDelete },
}));

vi.mock('../../../hooks/useItOpsEnumOptions', () => {
  const byField = {
    serverRole: [{ code: 'web', label: 'Web server', deprecated: true }, { code: 'app', label: 'Application server' }],
    lifecycleStatus: [{ code: 'active', label: 'Active' }, { code: 'deprecated', label: 'Deprecated' }, { code: 'frozen', label: 'Gelé', deprecated: true }],
  };
  return { default: () => ({ byField, labelFor: () => '' }) };
});

const theme = createAppTheme('light');

const deployment: DeploymentRecord = {
  id: 'dep-1',
  application_id: 'app-1',
  environment: 'prod',
  lifecycle: 'active',
  base_url: null,
  sso_enabled: false,
  mfa_supported: false,
  status: 'enabled',
  notes: null,
};

function withProviders(ui: React.ReactElement, queryClient = new QueryClient()) {
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ThemeProvider theme={theme}>
          <KanapDialogProvider>{ui}</KanapDialogProvider>
        </ThemeProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function renderEditor(readOnly: boolean, queryClient?: QueryClient, deployments: DeploymentRecord[] = [deployment]) {
  return render(withProviders(
    <DeploymentsEditor applicationId="app-1" deployments={deployments} onRefresh={vi.fn()} readOnly={readOnly} />,
    queryClient,
  ));
}

const serversPayload = {
  items: [
    {
      id: 'asg-1',
      app_instance_id: 'dep-1',
      server_id: 'srv-1',
      role: 'web',
      since_date: '2026-01-01T00:00:00.000Z',
      notes: null,
      server: { id: 'srv-1', name: 'CAVE-EDGE-01', provider: 'on_prem', environment: 'prod' },
    },
  ],
};

/** Routes the reads: the deployments' servers, then the server picker's search. */
function routeGets(url: string) {
  if (url.endsWith('/deployment-servers')) return Promise.resolve({ data: serversPayload });
  if (url.endsWith('/clusters') || url.endsWith('/members')) return Promise.resolve({ data: { items: [] } });
  return Promise.resolve({ data: { items: [{ id: 'srv-9', name: 'PAR-ESX-09', environment: 'prod', kind: 'vm', provider: 'on_prem' }] } });
}

describe('DeploymentsEditor lifecycle', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockImplementation((url: string) => routeGets(url));
  });

  it('offers a retired lifecycle only to the deployment that holds it (rule P7)', async () => {
    renderEditor(false, undefined, [{ ...deployment, id: 'dep-q', environment: 'qa', lifecycle: 'frozen' }, deployment]);
    const offered = async (name: string) => {
      fireEvent.click(screen.getByRole('button', { name }));
      const menu = await screen.findByRole('menu');
      const items = within(menu).getAllByRole('menuitem').map((item) => item.textContent);
      fireEvent.keyDown(menu, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
      return items;
    };
    const held = await offered('frozen');
    expect(held).toHaveLength(3);
    expect(held.slice(0, 2)).toEqual(['Active', 'Deprecated']);
    expect(held[2]).toContain('Gelé');
    expect(await offered('active')).toEqual(['Active', 'Deprecated']);
  });
});

describe('DeploymentsEditor servers', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiPost.mockReset();
    apiPatch.mockReset();
    apiDelete.mockReset().mockResolvedValue({ data: {} });
    apiGet.mockImplementation((url: string) => routeGets(url));
  });

  it.each([false, true])('links the server name to its asset page (read only: %s)', async (readOnly) => {
    renderEditor(readOnly);
    const link = await screen.findByRole('link', { name: 'CAVE-EDGE-01' });
    expect(link.getAttribute('href')).toBe('/it/assets/srv-1');
  });

  it('says at once what keeps a deployment, its servers named, and offers no removal the server would refuse', async () => {
    const row = (index: number, app_instance_id = 'dep-1', role = 'web') => ({ ...serversPayload.items[0], id: `asg-${index}-${role}`, app_instance_id,
      server_id: `srv-${index}`, role, server: { ...serversPayload.items[0].server, id: `srv-${index}`, name: `CAVE-0${index}` } });
    apiGet.mockImplementation(() => Promise.resolve({ data: {
      // A server with two roles is one server.
      items: [row(1), row(1, 'dep-1', 'db'), row(2), row(3), row(4), row(5, 'dep-2')], interface_flows: { 'dep-1': 2, 'dep-3': 1 },
    } }));
    renderEditor(false, undefined, [deployment, { ...deployment, id: 'dep-2', environment: 'qa' }, { ...deployment, id: 'dep-3', environment: 'test' }, { ...deployment, id: 'dep-4', environment: 'dev' }]);
    await screen.findByRole('link', { name: 'CAVE-05' });
    const said = async (env: string) => {
      fireEvent.click(screen.getByRole('button', { name: `Delete ${env} deployment` }));
      const dialog = await screen.findByRole('dialog');
      const text = dialog.textContent ?? '';
      const actions = within(dialog).getAllByRole('button').map((button) => button.textContent);
      fireEvent.keyDown(dialog, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      return { text, offered: actions.includes('Delete') };
    };
    const prod = await said('Prod');
    expect(prod.text).toContain('This deployment still has 2 interface flows and 4 servers (CAVE-01, CAVE-02, CAVE-03, and 1 other). Remove them first.');
    expect(prod.offered).toBe(false);
    expect((await said('QA')).text).toContain('This deployment still has 1 server (CAVE-05). Remove it first.');
    expect((await said('Test')).text).toContain('This deployment still has 1 interface flow. Remove it first.');
    expect(await said('Dev')).toMatchObject({ offered: true });
  });

  it('reads what keeps a deployment again on the click, and leaves the refusal to the server when it cannot', async () => {
    renderEditor(false);
    await screen.findByRole('link', { name: 'CAVE-EDGE-01' });
    // A colleague removes the server meanwhile.
    apiGet.mockImplementation(() => Promise.resolve({ data: { items: [], interface_flows: {} } }));
    const remove = () => fireEvent.click(screen.getByRole('button', { name: 'Delete Prod deployment' }));
    // A double click asks once.
    remove();
    remove();
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(apiDelete).toHaveBeenCalledWith('/app-deployments/dep-1'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    apiGet.mockImplementation(() => Promise.reject(new Error('offline')));
    remove();
    expect(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' })).toBeVisible();
  });

  it('shows the server that made the deletion of a deployment refused', async () => {
    apiGet.mockImplementation(() => Promise.resolve({ data: { items: [], interface_flows: {} } }));
    renderEditor(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Prod deployment' }));
    const dialog = await screen.findByRole('dialog');
    // A colleague adds a server before the confirmation.
    apiGet.mockImplementation((url: string) => routeGets(url));
    apiDelete.mockRejectedValue({ response: { status: 409, data: { code: 'DEPLOYMENT_IN_USE', usages: [{ type: 'server_assignments', total: 1 }] } } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('link', { name: 'CAVE-EDGE-01' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('This deployment still has');
  });

  it('keeps the row actions and opens no dialog on a link click', async () => {
    renderEditor(false);
    const link = await screen.findByRole('link', { name: 'CAVE-EDGE-01' });
    fireEvent.click(link);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getAllByRole('button', { name: /CAVE-EDGE-01/ })).toHaveLength(2);
  });

  it('reads the servers of every deployment in one call, and not again when a deployment only changes', async () => {
    const qa: DeploymentRecord = { ...deployment, id: 'dep-2', environment: 'qa' };
    const queryClient = new QueryClient();
    const view = (deployments: DeploymentRecord[]) => withProviders(
      <DeploymentsEditor applicationId="app-1" deployments={deployments} onRefresh={vi.fn()} readOnly />,
      queryClient,
    );
    const { rerender } = render(view([deployment, qa]));
    await screen.findByRole('link', { name: 'CAVE-EDGE-01' });
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(apiGet).toHaveBeenCalledWith('/applications/app-1/deployment-servers');
    rerender(view([{ ...deployment, lifecycle: 'retired' }, { ...qa }]));
    await screen.findByRole('link', { name: 'CAVE-EDGE-01' });
    expect(apiGet).toHaveBeenCalledTimes(1);
  });

  it('shows a dash for a row without a server', async () => {
    apiGet.mockImplementation(() => Promise.resolve({
      data: { items: [{ id: 'asg-2', app_instance_id: 'dep-1', server_id: 'srv-2', role: 'web', since_date: null, notes: null, server: null }] },
    }));
    renderEditor(true);
    await screen.findByText('web');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('addresses the server page by its reference when it has one', async () => {
    apiGet.mockImplementation(() => Promise.resolve({
      data: { items: [{ ...serversPayload.items[0], server: { ...serversPayload.items[0].server, asset_reference: 'AST-7' } }] },
    }));
    renderEditor(true);
    const link = await screen.findByRole('link', { name: 'CAVE-EDGE-01' });
    expect(link.getAttribute('href')).toBe('/it/assets/AST-7');
  });

  it('shows the date since without a leading zero', async () => {
    renderEditor(true);
    await screen.findByRole('link', { name: 'CAVE-EDGE-01' });
    expect(screen.getByText('1 Jan 26')).toBeTruthy();
  });

  it('names each deployment of an environment by its label, and creates a second one with its name and companies', async () => {
    apiGet.mockImplementation((url: string) => (url === '/companies/lookup'
      ? Promise.resolve({ data: { items: [{ id: 'c-1', name: 'Fromage SA' }, { id: 'c-2', name: 'Kaas BV' }], has_more: false } })
      : routeGets(url)));
    apiPost.mockResolvedValue({ data: {} });
    render(withProviders(
      <DeploymentsEditor
        applicationId="app-1"
        companyIds={['c-1', 'c-2']}
        deployments={[
          { ...deployment, id: 'dep-a', companies: [], shared: true, alone: false },
          { ...deployment, id: 'dep-b', name: 'Europe', companies: [{ id: 'c-1', name: 'Fromage SA' }], shared: false, alone: false },
        ]}
        onRefresh={vi.fn()}
      />,
    ));
    expect(await screen.findByText('Prod · Europe')).toBeInTheDocument();
    expect(screen.getByText('Prod')).toBeInTheDocument();
    expect(screen.getByText('All companies of the application')).toBeInTheDocument();
    expect(screen.getByText('Fromage SA')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add deployment' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: 'Benelux' } });
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Companies' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Kaas BV' }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/applications/app-1/deployments', expect.objectContaining({
      environment: 'pre_prod',
      name: 'Benelux',
      company_ids: ['c-2'],
    })));
  });

  it.each([false, true])('shows the companies of a deployment alone in its environment, sorted and shortened, in place of its URL (read only: %s)', async (readOnly) => {
    render(withProviders(
      <DeploymentsEditor
        applicationId="app-1"
        companyIds={['c-1', 'c-2', 'c-3']}
        readOnly={readOnly}
        deployments={[{
          ...deployment,
          base_url: 'https://prod.example',
          sso_enabled: true,
          companies: [{ id: 'c-3', name: 'Queso SL' }, { id: 'c-1', name: 'Fromage SA' }, { id: 'c-2', name: 'Kaas BV' }],
          shared: false,
          alone: true,
        }]}
        onRefresh={vi.fn()}
      />,
    ));
    expect(await screen.findByText('Prod')).toBeInTheDocument();
    expect(screen.getByText('Companies')).toBeInTheDocument();
    expect(screen.getByLabelText('Fromage SA, Kaas BV, Queso SL').textContent).toBe('Fromage SA, Kaas BV +1');
    expect(screen.queryByText('https://prod.example')).toBeNull();
    expect(screen.queryByText('SSO')).toBeNull();
  });

  it('shows no companies for an application without any', async () => {
    renderEditor(true, undefined, [{ ...deployment, companies: [], shared: true, alone: true }]);
    expect(await screen.findByText('Prod')).toBeInTheDocument();
    expect(screen.queryByText('Companies')).toBeNull();
    expect(screen.queryByText('All companies of the application')).toBeNull();
  });

  it('shows what a company leaving a deployment takes with it, then saves with the fingerprint of what it showed', async () => {
    apiGet.mockImplementation((url: string) => (url === '/companies/lookup'
      ? Promise.resolve({ data: { items: [{ id: 'c-1', name: 'Fromage SA' }, { id: 'c-2', name: 'Kaas BV' }], has_more: false } })
      : routeGets(url)));
    const removal = {
      companies: [{ id: 'c-2', name: 'Kaas BV' }],
      items: [{ type: 'binding', action: 'delete', id: 'b-1', reference: 'INT-4', name: 'Orders to ERP', companies: [{ id: 'c-2', name: 'Kaas BV' }] }],
      blockers: [],
      effects: { unbound_steps: [], unlinked_connections: [] },
      fingerprint: 'fp-1',
    };
    apiPatch.mockReset();
    apiPatch
      .mockRejectedValueOnce({ response: { status: 409, data: { code: 'DEPLOYMENT_COMPANY_REMOVAL_HAS_EFFECTS', removal } } })
      .mockResolvedValueOnce({ data: { id: 'dep-b', deleted: false } });
    render(withProviders(
      <DeploymentsEditor
        applicationId="app-1"
        companyIds={['c-1', 'c-2']}
        deployments={[{ ...deployment, id: 'dep-b', companies: [{ id: 'c-1', name: 'Fromage SA' }, { id: 'c-2', name: 'Kaas BV' }], shared: false, alone: true }]}
        onRefresh={vi.fn()}
      />,
    ));
    fireEvent.click(await screen.findByRole('button', { name: /^Edit .* deployment$/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Companies' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Kaas BV' }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    const review = await screen.findByRole('dialog', { name: /Kaas BV/ });
    expect(within(review).getByRole('link', { name: 'Orders to ERP' })).toBeInTheDocument();
    fireEvent.click(within(review).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(apiPatch).toHaveBeenLastCalledWith('/app-deployments/dep-b', expect.objectContaining({
      company_ids: ['c-1'],
      removal_fingerprint: 'fp-1',
    })));
  });

  it('lists the deployments in the one environment order and shows their notes', async () => {
    const deployments: DeploymentRecord[] = [
      { ...deployment, id: 'dep-d', environment: 'dev' },
      { ...deployment, id: 'dep-q', environment: 'qa', notes: 'Kept for the audit' },
      { ...deployment, id: 'dep-p', environment: 'prod' },
    ];
    renderEditor(true, undefined, deployments);
    await screen.findByText('Kept for the audit');
    const names = screen.getAllByText(/^(Prod|QA|Dev)$/).map((node) => node.textContent);
    expect(names).toEqual(['Prod', 'QA', 'Dev']);
  });

  it('keeps the row buttons visible when one of them has the focus', async () => {
    const { container } = renderEditor(false);
    await screen.findByRole('link', { name: 'CAVE-EDGE-01' });
    const hidden = container.querySelector('.hover-actions') as HTMLElement;
    const css = Array.from(document.querySelectorAll('style')).map((node) => node.textContent).join('');
    expect(hidden).toBeTruthy();
    expect(css).toMatch(/tr:focus-within \.hover-actions/);
  });

  it('gives a new assignment a role still offered (rule P7)', async () => {
    renderEditor(false);
    await screen.findByRole('link', { name: 'CAVE-EDGE-01' });
    fireEvent.click(screen.getByRole('button', { name: 'Add server' }));
    const dialog = await screen.findByRole('dialog');
    // The role list is not opened: in jsdom, the list of a select inside this dialog never ends opening.
    const comboboxes = within(dialog).getAllByRole('combobox');
    expect(comboboxes[comboboxes.length - 1].textContent).toBe('Application server');
  });

  it('shows the refusal of a server in the dialog, which stays open', async () => {
    apiPost.mockRejectedValue({ response: { status: 400, data: { code: 'assignment_duplicate', message: 'Asset already assigned with this role' } } });
    renderEditor(false);
    await screen.findByRole('link', { name: 'CAVE-EDGE-01' });
    fireEvent.click(screen.getByRole('button', { name: 'Add server' }));
    const dialog = await screen.findByRole('dialog');
    const [serverInput] = within(dialog).getAllByRole('combobox');
    fireEvent.mouseDown(serverInput);
    fireEvent.click(await screen.findByText('PAR-ESX-09'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalled());
    const alert = await within(screen.getByRole('dialog')).findByRole('alert');
    expect(alert.textContent).toContain('already has this role');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('reads the technologies, the vulnerabilities and the counters again after a server change or a lifecycle change', async () => {
    apiPost.mockResolvedValue({ data: {} });
    apiPatch.mockResolvedValue({ data: {} });
    const queryClient = new QueryClient();
    for (const key of [
      ['application-relations', 'app-1'],
      ['vulnerabilities', 'application', 'app-1'],
      ['application-workspace-relations-count', 'app-1'],
    ]) queryClient.setQueryData(key, { stale: false });
    const spy = vi.spyOn(queryClient, 'invalidateQueries');
    renderEditor(false, queryClient);
    await screen.findByRole('link', { name: 'CAVE-EDGE-01' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove CAVE-EDGE-01' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    for (const key of [
      ['application-relations', 'app-1'],
      ['vulnerabilities', 'application', 'app-1'],
      ['application-workspace-relations-count', 'app-1'],
    ]) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  });
});
