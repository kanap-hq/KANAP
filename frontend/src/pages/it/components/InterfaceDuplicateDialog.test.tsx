import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number; side?: string }) => [key, options?.count, options?.side].filter((piece) => piece != null).join(':'),
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => undefined },
}));
vi.mock('../../../api', () => ({ default: { get: apiGet, post: apiPost } }));

import InterfaceDuplicateDialog from './InterfaceDuplicateDialog';

const COMPANIES = [{ id: 'c-1', name: 'Fromage SA' }, { id: 'c-2', name: 'Kaas BV' }];
const deployment = (companies: Array<{ id: string; name: string }>) => ({ environment: 'prod', name: null, companies, shared: false, alone: false });

describe('InterfaceDuplicateDialog', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiPost.mockReset();
    apiGet.mockImplementation(async (url: string, config?: { params?: { ids?: string } }) => {
      if (url === '/interfaces/int-1') return { data: { source_application_id: 'app-s', target_application_id: 'app-t', source_application_name: 'Caves', target_application_name: 'ERP' } };
      if (url === '/applications/app-s/companies') return { data: [{ company_id: 'c-1' }, { company_id: 'c-2' }] };
      if (url === '/applications/app-t/companies') return { data: [{ company_id: 'c-2' }] };
      if (url === '/companies/lookup') {
        const ids = String(config?.params?.ids ?? '').split(',');
        return { data: { items: COMPANIES.filter((company) => ids.includes(company.id)), has_more: false } };
      }
      throw new Error(`unexpected ${url}`);
    });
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
});
