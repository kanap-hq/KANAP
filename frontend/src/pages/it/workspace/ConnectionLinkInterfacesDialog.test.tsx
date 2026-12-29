import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { createAppTheme } from '../../../config/ThemeContext';
import ConnectionLinkInterfacesDialog from './ConnectionLinkInterfacesDialog';

const apiGet = vi.hoisted(() => vi.fn());
vi.mock('../../../api', () => ({ default: { get: apiGet, post: vi.fn() } }));
vi.mock('../../../hooks/useItOpsEnumOptions', () => ({ default: () => ({ labelFor: (_: string, code: string) => code }) }));

const CONNECTION_ID = '3f1c9a52-7d4e-4b8a-9c21-5e6f7a8b9c01';
const ORDERS_ID = '6a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c01';
const deployment = (id: string, environment: string, name: string | null, application = 'EHR') => ({
  id, application_id: '7b3c4d5e-6f70-4b8c-9d0e-1f2a3b4c5d01', application_name: application, application_reference: 'APP-1', environment, name, companies: [], shared: true, alone: true,
});

/** An option of `GET /connections/:id/interface-link-options?view=usages` (`linkOption`). */
function option(bindingId: string, instanceId: string, instanceName: string | null, source = deployment('d1a2b3c4-d5e6-4f70-8192-a3b4c5d6e701', 'prod', null)) {
  return {
    binding_id: bindingId, interface_id: ORDERS_ID, interface_reference: 'INT-1', interface_code: 'ORDERS', interface_name: 'Orders',
    environment: 'prod', leg_type: 'extract', source_endpoint: null, target_endpoint: null, pattern: '', binding_status: 'enabled',
    source_deployment: source, target_deployment: deployment('d1a2b3c4-d5e6-4f70-8192-a3b4c5d6e702', 'prod', null, 'EAI'),
    interface_instance_id: instanceId, interface_instance_name: instanceName,
  };
}

const renderDialog = () => render(
  <ThemeProvider theme={createAppTheme('light')}>
    <ConnectionLinkInterfacesDialog open connectionId={CONNECTION_ID} onClose={vi.fn()} onLinked={vi.fn()} />
  </ThemeProvider>,
);

describe('ConnectionLinkInterfacesDialog', () => {
  beforeEach(async () => {
    apiGet.mockReset();
    await i18n.changeLanguage('en');
  });
  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('en');
  });

  it('names each instance and the applications at both ends of the flow', async () => {
    apiGet.mockResolvedValue({
      data: {
        withheld: null,
        items: [
          option('b0a1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c01', '9c8d7e6f-5a4b-4c3d-8e2f-1a0b9c8d7e01', 'North'),
          option('b0a1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c02', '9c8d7e6f-5a4b-4c3d-8e2f-1a0b9c8d7e02', 'South'),
          option('b0a1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c03', '9c8d7e6f-5a4b-4c3d-8e2f-1a0b9c8d7e03', null,
            deployment('d1a2b3c4-d5e6-4f70-8192-a3b4c5d6e703', 'prod', 'Europe')),
          option('b0a1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c04', '9c8d7e6f-5a4b-4c3d-8e2f-1a0b9c8d7e04', null,
            deployment('d1a2b3c4-d5e6-4f70-8192-a3b4c5d6e704', 'prod', 'Asia', 'Laboratory')),
          { ...option('b0a1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c05', '9c8d7e6f-5a4b-4c3d-8e2f-1a0b9c8d7e05', null), environment: 'qa' },
        ],
      },
    });
    renderDialog();
    expect(await screen.findByText('North · EHR · Prod → EAI · Prod · Extract')).toBeInTheDocument();
    expect(screen.getByText('South · EHR · Prod → EAI · Prod · Extract')).toBeInTheDocument();
    expect(screen.getByText('EHR · Prod · Europe → EAI · Prod · Extract')).toBeInTheDocument();
    expect(screen.getByText('Laboratory · Prod · Asia → EAI · Prod · Extract')).toBeInTheDocument();
    // An instance of QA that runs on the Prod deployments keeps its own environment.
    expect(screen.getByText('QA · EHR · Prod → EAI · Prod · Extract')).toBeInTheDocument();
    expect(apiGet).toHaveBeenCalledWith(`/connections/${CONNECTION_ID}/interface-link-options`, { params: { q: undefined, limit: 100, view: 'usages' } });
    expect(document.body.textContent).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
  });

  it('without Applications: not readable, never "all linked", and nothing to link', async () => {
    apiGet.mockResolvedValue({ data: { items: [], withheld: 'applications' } });
    renderDialog();
    expect(await screen.findByText('Interfaces not readable with your access.')).toBeInTheDocument();
    expect(screen.queryByText(/already linked/)).toBeNull();
  });

  it.each(['withheld', '403'])('clears options and selections when the next search is refused (%s)', async (mode) => {
    const row = option('binding', 'instance', 'North');
    apiGet.mockResolvedValueOnce({ data: { items: [row] } });
    renderDialog();
    fireEvent.click(await screen.findByText('North · EHR · Prod → EAI · Prod · Extract'));
    expect(screen.getByRole('checkbox')).toBeChecked();
    if (mode === '403') apiGet.mockRejectedValueOnce({ response: { status: 403 } });
    else apiGet.mockResolvedValueOnce({ data: { items: [], withheld: 'applications' } });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'o' } });
    expect(document.body).not.toHaveTextContent('North');
    await screen.findByText(mode === '403' ? 'Failed to load interface flows' : 'Interfaces not readable with your access.');
    expect(screen.getByText('Link').closest('button')).toBeDisabled();
    apiGet.mockResolvedValueOnce({ data: { items: [row] } });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
    expect(await screen.findByRole('checkbox')).not.toBeChecked();
  });

  it('a failed reading says so in its own words and keeps the link closed', async () => {
    apiGet.mockRejectedValue({ response: { status: 500, data: { message: 'Internal server error' } } });
    renderDialog();
    expect(await screen.findByText('Failed to load interface flows')).toBeInTheDocument();
    expect(screen.queryByText('Internal server error')).toBeNull();
    expect(screen.queryByText(/already linked/)).toBeNull();
    await waitFor(() => expect(screen.getByText('Link').closest('button')).toBeDisabled());
  });
});
