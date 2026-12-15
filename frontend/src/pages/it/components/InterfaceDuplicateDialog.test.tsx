import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
const model = vi.hoisted(() => ({ open: false }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number; side?: string; reason?: string; names?: string }) => [key, options?.count, options?.side, options?.reason, options?.names]
      .filter((piece) => piece != null).join(':'),
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => undefined },
}));
vi.mock('../../../api', () => ({ default: { get: apiGet, post: apiPost } }));
vi.mock('../../../config/useInterfaceTargetModel', () => ({ useInterfaceTargetModel: () => model.open }));
vi.mock('../../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({ labelFor: (_field: string, code?: string | null) => ({ active: 'Active', proposed: 'Proposed' } as Record<string, string>)[code ?? ''] ?? '' }),
}));

import InterfaceDuplicateDialog from './InterfaceDuplicateDialog';

const COMPANIES = [{ id: 'c-1', name: 'Fromage SA' }, { id: 'c-2', name: 'Kaas BV' }];
const deployment = (companies: Array<{ id: string; name: string }>) => ({ environment: 'prod', name: null, companies, shared: false, alone: false });

/** The reads of the window as the server answers them today. */
async function readToday(url: string, config?: { params?: { ids?: string } }) {
  if (url === '/interfaces/int-1') return { data: { source_application_id: 'app-s', target_application_id: 'app-t', source_application_name: 'Caves', target_application_name: 'ERP' } };
  if (url === '/applications/app-s/companies') return { data: [{ company_id: 'c-1' }, { company_id: 'c-2' }] };
  if (url === '/applications/app-t/companies') return { data: [{ company_id: 'c-2' }] };
  if (url === '/companies/lookup') {
    const ids = String(config?.params?.ids ?? '').split(',');
    return { data: { items: COMPANIES.filter((company) => ids.includes(company.id)), has_more: false } };
  }
  throw new Error(`unexpected ${url}`);
}

describe('InterfaceDuplicateDialog', () => {
  beforeEach(() => {
    model.open = false;
    apiGet.mockReset();
    apiPost.mockReset();
    apiGet.mockImplementation(readToday);
    apiPost.mockImplementation(async (url: string) => {
      if (url === '/interfaces/int-1/duplicate/preview') {
        return { data: { company: COMPANIES[1], bindings: [
          { binding_id: 'b-1', environment: 'prod', leg_type: 'direct', order_index: 0, copied: true, reason: null, side: null, source: deployment([COMPANIES[1]]), target: { ...deployment([]), shared: true }, candidates: [] },
          { binding_id: 'b-2', environment: 'qa', leg_type: 'direct', order_index: 0, copied: false, reason: 'tie', side: 'target', source: null, target: null, candidates: [] },
        ] } };
      }
      return { data: { id: 'int-2', name: 'Orders copy' } };
    });
  });
  afterEach(cleanup);

  function renderDialog() {
    const onDuplicated = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <InterfaceDuplicateDialog open interfaceId="int-1" interfaceName="Orders" onClose={vi.fn()} onDuplicated={onDuplicated} />
      </ThemeProvider>,
    );
    return onDuplicated;
  }

  it('lists the bindings the copy for a company takes, on its deployments, and those it leaves out with the reason', async () => {
    const onDuplicated = renderDialog();
    const company = await screen.findByRole('combobox', { name: 'it:pages.interfaces.duplicateCompany' });
    fireEvent.mouseDown(company);
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent))
      .toEqual(['it:pages.interfaces.duplicateCompanyNone', 'Fromage SA', 'Kaas BV']);
    fireEvent.click(screen.getByRole('option', { name: 'Kaas BV' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'it:pages.interfaces.copyEnvBindings' }));

    expect(await screen.findByText('it:pages.interfaces.duplicateCopied:1')).toBeInTheDocument();
    expect(apiPost).toHaveBeenCalledWith('/interfaces/int-1/duplicate/preview', { company_id: 'c-2' });
    const copied = screen.getByText('it:pages.interfaces.duplicateCopied:1').nextElementSibling?.textContent ?? '';
    expect(copied).toContain('Kaas BV →');
    expect(copied).toContain('it:components.deploymentLabel.allCompanies');
    const leftOut = screen.getByText('it:pages.interfaces.duplicateLeftOut:1').nextElementSibling?.textContent ?? '';
    expect(leftOut).toContain('it:pages.interfaces.duplicateReason.tie:ERP');

    fireEvent.click(screen.getByRole('button', { name: 'it:pages.interfaces.duplicate' }));
    await waitFor(() => expect(onDuplicated).toHaveBeenCalledWith({ id: 'int-2', name: 'Orders copy' }));
    expect(apiPost).toHaveBeenLastCalledWith('/interfaces/int-1/duplicate', { copyBindings: true, company_id: 'c-2' });
  });

  it('duplicates as before without a company, and asks for no preview', async () => {
    const onDuplicated = renderDialog();
    await screen.findByRole('combobox', { name: 'it:pages.interfaces.duplicateCompany' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'it:pages.interfaces.copyEnvBindings' }));
    fireEvent.click(screen.getByRole('button', { name: 'it:pages.interfaces.duplicate' }));
    await waitFor(() => expect(onDuplicated).toHaveBeenCalled());
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(apiPost).toHaveBeenCalledWith('/interfaces/int-1/duplicate', { copyBindings: true });
  });

  it('reads and sends nothing of the instance model while it is closed', async () => {
    renderDialog();
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'it:pages.interfaces.duplicateCompany' }));
    fireEvent.click(screen.getByRole('option', { name: 'Kaas BV' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'it:pages.interfaces.copyEnvBindings' }));
    await screen.findByText('it:pages.interfaces.duplicateCopied:1');
    expect(apiGet.mock.calls.find(([url]) => url === '/interfaces/int-1')).toEqual(['/interfaces/int-1']);
    expect(screen.queryByText('it:pages.interfaces.duplicateInstances')).toBeNull();
    expect(screen.getByText('it:pages.interfaces.copyEnvBindingsDescription')).toBeInTheDocument();
  });

  describe('with the instance model open', () => {
    const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const NORD = uuid(1), SUD = uuid(2);
    const prod = (n: number, application: number) => ({ id: uuid(n), application_id: uuid(application), environment: 'prod', name: null, companies: [], shared: true, alone: true });
    const instance = (id: string, name: string, lifecycle: string, restriction: string[]) => ({
      id, name, environment: 'prod', lifecycle, restriction, covered_legs: 1, total_legs: 1, continuity: 'continuous',
      effective_companies: [], usages: [{ id: uuid(id === NORD ? 21 : 22), source_application_name: 'Caves', target_application_name: 'ERP',
        source_deployment: prod(31, 41), target_deployment: prod(32, 42) }],
    });
    const planOf = (ids: string[]) => ({
      company: COMPANIES[1],
      interface_instances: [
        { id: NORD, name: 'Nord', environment: 'prod', selected: ids.includes(NORD), copied: ids.includes(NORD) },
        { id: SUD, name: 'Sud', environment: 'prod', selected: ids.includes(SUD), copied: false },
      ],
      bindings: [
        { binding_id: uuid(21), interface_instance_id: NORD, environment: 'prod', interface_leg_id: uuid(51), leg_type: 'direct', order_index: 0,
          copied: ids.includes(NORD), reason: ids.includes(NORD) ? null : 'not_selected', side: null, source: prod(33, 41), target: prod(34, 42), candidates: [] },
        { binding_id: uuid(22), interface_instance_id: SUD, environment: 'prod', interface_leg_id: uuid(51), leg_type: 'direct', order_index: 0,
          copied: false, reason: ids.includes(SUD) ? 'tie' : 'not_selected', side: 'target', source: null, target: null, candidates: [] },
      ],
    });

    beforeEach(() => {
      model.open = true;
      apiGet.mockImplementation(async (url: string, config?: { params?: { ids?: string } }) => (url === '/interfaces/int-1'
        ? { data: { ...(await readToday(url)).data, source_application_id: uuid(41), target_application_id: uuid(42),
          effective_companies: COMPANIES, instances: [instance(NORD, 'Nord', 'active', []), instance(SUD, 'Sud', 'proposed', ['c-2'])] } }
        : readToday(url.replace(uuid(41), 'app-s').replace(uuid(42), 'app-t'), config)));
      apiPost.mockImplementation(async (url: string, body: { interface_instance_ids?: string[] }) => (url.endsWith('/duplicate/preview')
        ? { data: planOf(body.interface_instance_ids ?? [NORD, SUD]) }
        : { data: { id: 'int-2', name: 'Orders copy' } }));
    });

    async function chooseCompanyAndBindings() {
      fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'it:pages.interfaces.duplicateCompany' }));
      fireEvent.click(screen.getByRole('option', { name: 'Kaas BV' }));
      fireEvent.click(screen.getByRole('checkbox', { name: 'it:pages.interfaces.copyEnvBindings' }));
    }

    it('lists the instances, all ticked, previews instance by instance and sends the selection', async () => {
      const onDuplicated = renderDialog();
      await chooseCompanyAndBindings();
      expect(apiGet).toHaveBeenCalledWith('/interfaces/int-1', { params: { include: 'instances' } });
      const boxes = await screen.findAllByRole('checkbox', { name: /Nord|Sud/ });
      expect(boxes.map((box) => (box as HTMLInputElement).checked)).toEqual([true, true]);
      expect(screen.getByText('Proposed · it:workspace.interface.instances.restrictedTo:Kaas BV')).toBeInTheDocument();
      expect(apiPost).toHaveBeenCalledWith('/interfaces/int-1/duplicate/preview', { company_id: 'c-2', interface_instance_ids: [NORD, SUD] }, { signal: undefined });

      // Two instances of one environment, each with its own outcome.
      const group = async (name: string) => (await screen.findAllByText(new RegExp(`· ${name}$`)))
        .map((node) => node.parentElement!).find((box) => box.querySelector('ul'))!;
      const nord = await group('Nord');
      expect(nord.textContent).toContain('Caves');
      expect(nord.textContent).toContain('→ ERP');
      expect(nord.textContent).not.toContain('it:pages.interfaces.duplicateInstanceNotCopied');
      const sud = await group('Sud');
      expect(sud.textContent).toContain('it:pages.interfaces.duplicateInstanceNotCopied');
      expect(sud.textContent).toContain('it:pages.interfaces.duplicateBindingLeftOut:it:pages.interfaces.duplicateReason.tie:ERP');
      expect(document.body.textContent).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);

      fireEvent.click(boxes[1]);
      await waitFor(() => expect(apiPost).toHaveBeenLastCalledWith('/interfaces/int-1/duplicate/preview', { company_id: 'c-2', interface_instance_ids: [NORD] }, { signal: undefined }));
      await waitFor(() => expect(screen.queryByText('it:pages.interfaces.duplicateInstanceNotCopied')).toBeNull());
      fireEvent.click(screen.getByRole('button', { name: 'it:pages.interfaces.duplicate' }));
      await waitFor(() => expect(onDuplicated).toHaveBeenCalled());
      expect(apiPost).toHaveBeenLastCalledWith('/interfaces/int-1/duplicate', { copyBindings: true, company_id: 'c-2', interface_instance_ids: [NORD] });
    });

    it('copies nothing without an instance, and says a selection the server refuses changed meanwhile', async () => {
      renderDialog();
      await chooseCompanyAndBindings();
      const boxes = await screen.findAllByRole('checkbox', { name: /Nord|Sud/ });
      boxes.forEach((box) => fireEvent.click(box));
      expect(screen.getByRole('button', { name: 'it:pages.interfaces.duplicate' })).toBeDisabled();
      apiPost.mockRejectedValueOnce({ response: { status: 400, data: { code: 'INTERFACE_INSTANCE_SELECTION_INVALID', message: 'interface_instance_ids must list flows of this interface.' } } });
      fireEvent.click(boxes[0]);
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('it:pages.interfaces.duplicateInstancesChanged'));
      expect(screen.queryByText(/must list flows/)).toBeNull();
    });

    it('keeps the copy without a company as it was: no instance list, no selection', async () => {
      const onDuplicated = renderDialog();
      await screen.findByRole('combobox', { name: 'it:pages.interfaces.duplicateCompany' });
      fireEvent.click(screen.getByRole('checkbox', { name: 'it:pages.interfaces.copyEnvBindings' }));
      expect(screen.queryByText('it:pages.interfaces.duplicateInstances')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'it:pages.interfaces.duplicate' }));
      await waitFor(() => expect(onDuplicated).toHaveBeenCalled());
      expect(apiPost).toHaveBeenCalledWith('/interfaces/int-1/duplicate', { copyBindings: true });
    });
  });
});
