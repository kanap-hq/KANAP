import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number; side?: string; reason?: string; names?: string; name?: string }) => [key, options?.count, options?.side, options?.reason, options?.names, key.includes('duplicateCompanyOnly') || key.includes('completeCopyCompany') ? options?.name : null]
      .filter((piece) => piece != null).join(':'),
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => undefined },
}));
vi.mock('../../../api', () => ({ default: { get: apiGet, post: apiPost } }));
vi.mock('../../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({ labelFor: (_field: string, code?: string | null) => ({ active: 'Active', proposed: 'Proposed' } as Record<string, string>)[code ?? ''] ?? '' }),
}));

import InterfaceDuplicateDialog from './InterfaceDuplicateDialog';

const COMPANIES = [{ id: 'c-1', name: 'Fromage SA' }, { id: 'c-2', name: 'Kaas BV' }];
const deployment = (companies: Array<{ id: string; name: string }>) => ({ environment: 'prod', name: null, companies, shared: false, alone: false });

/** The reads of the window as the server answers them today. */
async function readToday(url: string) {
  if (url === '/interfaces/int-1') return { data: { source_application_id: 'app-s', target_application_id: 'app-t', source_application_name: 'Caves', target_application_name: 'ERP' } };
  if (url.endsWith('/duplicate/options')) return { data: { fingerprint: 'whole', companies: COMPANIES } };
  throw new Error(`unexpected ${url}`);
}

describe('InterfaceDuplicateDialog', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiPost.mockReset();
    apiGet.mockImplementation(readToday);
    apiPost.mockImplementation(async (url: string) => {
      if (url === '/interfaces/int-1/duplicate/preview') {
        return { data: { fingerprint: 'plan', company: COMPANIES[1], interface_instances: [
          { id: 'p', name: null, environment: 'prod', selected: true, copied: true },
          { id: 'q', name: null, environment: 'qa', selected: true, copied: false },
        ], bindings: [
          { binding_id: 'b-1', interface_instance_id: 'p', environment: 'prod', leg_type: 'direct', order_index: 0, copied: true, reason: null, side: null, source: deployment([COMPANIES[1]]), target: { ...deployment([]), shared: true }, candidates: [] },
          { binding_id: 'b-2', interface_instance_id: 'q', environment: 'qa', leg_type: 'direct', order_index: 0, copied: false, reason: 'tie', side: 'target', source: null, target: null, candidates: [] },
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

  it('explains why a model cannot be copied and hides irrelevant choices', async () => {
    apiGet.mockRejectedValueOnce({ response: { status: 409, data: { code: 'edit_conflict' } } });
    renderDialog();
    expect(await screen.findByRole('alert')).toHaveTextContent('it:pages.interfaces.copyUnavailable');
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'it:pages.interfaces.duplicate' })).toBeDisabled();
    expect(apiPost).not.toHaveBeenCalled();
  });

  it('skips the company details when unavailable and requires a fresh selection after a stale preview', async () => {
    apiGet.mockResolvedValueOnce({ data: { fingerprint: 'old', companies: [] } })
      .mockResolvedValueOnce({ data: { fingerprint: 'new', companies: [] } });
    apiPost.mockRejectedValueOnce({ response: { status: 409, data: { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED' } } });
    const onDuplicated = renderDialog();
    const button = () => screen.getByRole('button', { name: 'it:pages.interfaces.duplicate' });
    await waitFor(() => expect(button()).toBeEnabled());
    fireEvent.click(button());
    expect(await screen.findByRole('alert')).toHaveTextContent('it:components.interfaceChanges.changed');
    expect(onDuplicated).not.toHaveBeenCalled();
    await waitFor(() => expect(button()).toBeEnabled());
    fireEvent.click(button());
    await waitFor(() => expect(onDuplicated).toHaveBeenCalledTimes(1));
    expect(apiPost).toHaveBeenLastCalledWith('/interfaces/int-1/duplicate', { copyBindings: false, fingerprint: 'new' });
    expect(apiGet.mock.calls.map(c => c[0])).toEqual(['/interfaces/int-1/duplicate/options', '/interfaces/int-1/duplicate/options']);
  });

  it('lists the bindings the copy for a company takes, on its deployments, and those it leaves out with the reason', async () => {
    const onDuplicated = renderDialog();
    const company = await screen.findByRole('combobox', { name: 'it:pages.interfaces.duplicateCompany' });
    fireEvent.mouseDown(company);
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent))
      .toEqual(['it:pages.interfaces.duplicateCompanyNone', 'it:pages.interfaces.duplicateCompanyOnly:Fromage SA', 'it:pages.interfaces.duplicateCompanyOnly:Kaas BV']);
    fireEvent.click(screen.getByRole('option', { name: /duplicateCompanyOnly:Kaas BV$/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'it:pages.interfaces.copyEnvBindings' }));
    // The copy moves to the company: the text under the box no longer says that it keeps its deployments.
    expect(screen.getByText('it:pages.interfaces.completeCopyCompany:Kaas BV')).toBeVisible();

    const copied = (await screen.findByText(/Kaas BV →/)).textContent ?? '';
    expect(apiPost).toHaveBeenCalledWith('/interfaces/int-1/duplicate/preview', { company_id: 'c-2' }, { signal: undefined });

    expect(copied).toContain('Kaas BV →');
    expect(copied).toContain('it:components.deploymentLabel.allCompanies');
    const leftOut = screen.getByText(/duplicateReason.tie/).textContent ?? '';
    expect(leftOut).toContain('it:pages.interfaces.duplicateReason.tie:ERP');

    fireEvent.click(screen.getByRole('button', { name: 'it:pages.interfaces.duplicate' }));
    await waitFor(() => expect(onDuplicated).toHaveBeenCalledWith({ id: 'int-2', name: 'Orders copy' }));
    expect(apiPost).toHaveBeenLastCalledWith('/interfaces/int-1/duplicate', { copyBindings: true, fingerprint: 'plan', company_id: 'c-2' });
  });

  it('names the companies of the original while they are few', async () => {
    const named = (effective_companies: object[], group_company_ids: string[] = []) => apiGet.mockImplementation(async (url: string) => (url === '/interfaces/int-1'
      ? { data: { effective_companies, group_company_ids } } : readToday(url)));
    const shown = async () => (await screen.findByRole('combobox', { name: 'it:pages.interfaces.duplicateCompany' })).textContent;
    named(COMPANIES);
    renderDialog();
    expect(await shown()).toBe('it:pages.interfaces.duplicateCompaniesNamed:Fromage SA, Kaas BV');
    cleanup();
    named(COMPANIES, ['c-1', 'c-2']);
    renderDialog();
    expect(await shown()).toContain('duplicateCompaniesNamed:it:workspace.application.ownership.wholeGroup');
    cleanup();
    named(['a', 'b', 'c', 'd'].map((id) => ({ id, name: id })));
    renderDialog();
    expect(await shown()).toBe('it:pages.interfaces.duplicateCompanyNone');
  });

  it('duplicates as before without a company, and asks for no preview', async () => {
    const onDuplicated = renderDialog();
    await screen.findByRole('combobox', { name: 'it:pages.interfaces.duplicateCompany' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'it:pages.interfaces.copyEnvBindings' }));
    fireEvent.click(screen.getByRole('button', { name: 'it:pages.interfaces.duplicate' }));
    await waitFor(() => expect(onDuplicated).toHaveBeenCalled());
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(apiPost).toHaveBeenCalledWith('/interfaces/int-1/duplicate', { copyBindings: true, fingerprint: 'whole' });
  });

  describe('copy by instance', () => {
    const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const NORD = uuid(1), SUD = uuid(2);
    const prod = (n: number, application: number) => ({ id: uuid(n), application_id: uuid(application), environment: 'prod', name: null, companies: [], shared: true, alone: true });
    const instance = (id: string, name: string, lifecycle: string, restriction: string[]) => ({
      id, name, environment: 'prod', lifecycle, restriction, covered_legs: 1, total_legs: 1, continuity: 'continuous',
      effective_companies: [], usages: [{ id: uuid(id === NORD ? 21 : 22), source_application_name: 'Caves', target_application_name: 'ERP',
        source_deployment: prod(31, 41), target_deployment: prod(32, 42) }],
    });
    const planOf = (ids?: string[]) => {
      const on = (id: string) => !ids || ids.includes(id);
      return {
        fingerprint: 'plan', company: COMPANIES[1],
        interface_instances: [
          { id: NORD, name: 'Nord', environment: 'prod', selected: on(NORD), copied: on(NORD) },
          { id: SUD, name: 'Sud', environment: 'prod', selected: on(SUD), copied: false },
        ],
        bindings: [
          { binding_id: uuid(21), interface_instance_id: NORD, environment: 'prod', interface_leg_id: uuid(51), leg_type: 'direct', order_index: 0,
            copied: on(NORD), reason: on(NORD) ? null : 'not_selected', side: null, source: prod(33, 41), target: prod(34, 42), candidates: [] },
          { binding_id: uuid(22), interface_instance_id: SUD, environment: 'prod', interface_leg_id: uuid(51), leg_type: 'direct', order_index: 0,
            copied: false, reason: on(SUD) ? 'tie' : 'not_selected', side: 'target', source: null, target: null, candidates: [] },
        ],
      };
    };

    beforeEach(() => {
      apiGet.mockImplementation(async (url: string) => (url === '/interfaces/int-1'
        ? { data: { ...(await readToday(url)).data, source_application_id: uuid(41), target_application_id: uuid(42),
          effective_companies: COMPANIES, instances: [instance(NORD, 'Nord', 'active', []), instance(SUD, 'Sud', 'proposed', ['c-2'])] } }
        : readToday(url)));
      apiPost.mockImplementation(async (url: string, body: { interface_instance_ids?: string[] }) => (url.endsWith('/duplicate/preview')
        ? { data: planOf(body.interface_instance_ids) }
        : { data: { id: 'int-2', name: 'Orders copy' } }));
    });

    async function chooseCompanyAndBindings() {
      fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'it:pages.interfaces.duplicateCompany' }));
      fireEvent.click(screen.getByRole('option', { name: /duplicateCompanyOnly:Kaas BV$/ }));
      fireEvent.click(screen.getByRole('checkbox', { name: 'it:pages.interfaces.copyEnvBindings' }));
    }
    const duplicateButton = () => screen.getByRole('button', { name: 'it:pages.interfaces.duplicate' });
    const group = async (name: string) => (await screen.findAllByText(new RegExp(`· ${name}$`)))
      .map((node) => node.parentElement!).find((box) => box.querySelector('ul'))!;

    it('lists the instances all ticked, previews instance by instance, and with all ticked sends no selection', async () => {
      const onDuplicated = renderDialog();
      await chooseCompanyAndBindings();
      expect(apiGet).toHaveBeenCalledWith('/interfaces/int-1', { params: { include: 'instances' } });
      const boxes = await screen.findAllByRole('checkbox', { name: /Nord|Sud/ });
      expect(boxes.map((box) => (box as HTMLInputElement).checked)).toEqual([true, true]);
      expect(screen.getByText('Proposed · it:workspace.interface.instances.restrictedTo:Kaas BV')).toBeInTheDocument();
      expect(apiPost).toHaveBeenCalledWith('/interfaces/int-1/duplicate/preview', { company_id: 'c-2' }, { signal: undefined });

      // Two instances of one environment, each with its own outcome.
      const nord = await group('Nord');
      expect(nord.textContent).toContain('Caves');
      expect(nord.textContent).toContain('→ ERP');
      expect(nord.textContent).not.toContain('it:pages.interfaces.duplicateInstanceNotCopied');
      const sud = await group('Sud');
      expect(sud.textContent).toContain('it:pages.interfaces.duplicateInstanceNotCopied');
      expect(sud.textContent).toContain('it:pages.interfaces.duplicateBindingLeftOut:it:pages.interfaces.duplicateReason.tie:ERP');
      expect(screen.queryByText('it:pages.interfaces.duplicateNotSelected')).toBeNull();
      expect(document.body.textContent).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);

      fireEvent.click(duplicateButton());
      await waitFor(() => expect(onDuplicated).toHaveBeenCalled());
      expect(apiPost).toHaveBeenLastCalledWith('/interfaces/int-1/duplicate', { copyBindings: true, fingerprint: 'plan', company_id: 'c-2' });
    });

    it('sends a partial selection and names the instance it leaves out', async () => {
      const onDuplicated = renderDialog();
      await chooseCompanyAndBindings();
      fireEvent.click((await screen.findAllByRole('checkbox', { name: /Nord|Sud/ }))[1]);
      await waitFor(() => expect(apiPost).toHaveBeenLastCalledWith('/interfaces/int-1/duplicate/preview', { company_id: 'c-2', interface_instance_ids: [NORD] }, { signal: undefined }));
      const left = (await screen.findByText('it:pages.interfaces.duplicateNotSelected')).nextElementSibling!;
      expect([...left.querySelectorAll('li')].map((item) => item.textContent)).toEqual([
        expect.stringMatching(/· Sud$/),
      ]);
      fireEvent.click(duplicateButton());
      await waitFor(() => expect(onDuplicated).toHaveBeenCalled());
      expect(apiPost).toHaveBeenLastCalledWith('/interfaces/int-1/duplicate', { copyBindings: true, fingerprint: 'plan', company_id: 'c-2', interface_instance_ids: [NORD] });
    });

    it('keeps Duplicate off while the preview loads, has failed or has no instance, and says a refused selection changed meanwhile', async () => {
      let release: (value: unknown) => void = () => undefined;
      apiPost.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
      renderDialog();
      await chooseCompanyAndBindings();
      expect(duplicateButton()).toBeDisabled();
      release({ data: planOf() });
      await waitFor(() => expect(duplicateButton()).toBeEnabled());
      const boxes = await screen.findAllByRole('checkbox', { name: /Nord|Sud/ });
      boxes.forEach((box) => fireEvent.click(box));
      expect(duplicateButton()).toBeDisabled();
      apiPost.mockRejectedValueOnce({ response: { status: 400, data: { code: 'INTERFACE_INSTANCE_SELECTION_INVALID', message: 'interface_instance_ids must list flows of this interface.' } } });
      fireEvent.click(boxes[0]);
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('it:pages.interfaces.duplicateInstancesChanged'));
      expect(screen.queryByText(/must list flows/)).toBeNull();
      expect(duplicateButton()).toBeDisabled();
    });

    it('keeps the copy without a company as it was: no instance list, no selection', async () => {
      const onDuplicated = renderDialog();
      await screen.findByRole('combobox', { name: 'it:pages.interfaces.duplicateCompany' });
      fireEvent.click(screen.getByRole('checkbox', { name: 'it:pages.interfaces.copyEnvBindings' }));
      expect(screen.queryByText('it:pages.interfaces.duplicateInstances')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'it:pages.interfaces.duplicate' }));
      await waitFor(() => expect(onDuplicated).toHaveBeenCalled());
      expect(apiPost).toHaveBeenCalledWith('/interfaces/int-1/duplicate', { copyBindings: true, fingerprint: 'whole' });
    });
  });
});
