import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

vi.mock('react-i18next', () => ({
  // A count rides on the key, so the words of the window show what they count.
  useTranslation: () => ({ t: (key: string, options?: { count?: number }) => (options?.count == null ? key : `${key}:${options.count}`), i18n: { language: 'en', resolvedLanguage: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => undefined },
}));

import ApplicationCompanyRemovalDialog, { companyRemovalOf, type CompanyRemoval } from './ApplicationCompanyRemovalDialog';

const KAAS = { id: 'c-2', name: 'Kaas BV' };
const deployment = (id: string, companies: Array<{ id: string; name: string }>) => ({
  id, application_id: 'app-1', environment: 'prod', name: null, companies, shared: false, alone: false,
});

const REMOVAL: CompanyRemoval = {
  companies: [KAAS],
  items: [
    { type: 'deployment', action: 'remove_companies', id: 'dep-1', reference: null, name: 'prod · Fromage SA, Kaas BV', companies: [KAAS], deployment: deployment('dep-1', [{ id: 'c-1', name: 'Fromage SA' }, KAAS]) },
    { type: 'deployment', action: 'delete', id: 'dep-2', reference: null, name: 'prod · Kaas BV', companies: [KAAS], deployment: deployment('dep-2', [KAAS]), contents: { server_assignments: 2, bindings: 1, connection_links: 0 } },
    {
      type: 'binding', action: 'delete', id: 'b-1', reference: 'INT-4', name: 'Orders to ERP', companies: [KAAS],
      deployment: deployment('dep-3', [{ id: 'c-3', name: 'Formaggio SRL' }]),
      binding: { interface_id: 'int-4', environment: 'prod', leg_type: 'direct', order_index: 1, side: 'target' },
      contents: { connection_links: 1 },
    },
  ],
  blockers: [],
  effects: {
    unbound_steps: [{ interface_id: 'int-4', reference: 'INT-4', name: 'Orders to ERP', environment: 'prod', leg_type: 'direct', order_index: 1 }],
    unlinked_connections: [{ id: 'cn-1', reference: 'CONN-2', name: 'ERP link' }],
  },
  fingerprint: 'fp-1',
};

function renderDialog(removal: CompanyRemoval) {
  render(
    <MemoryRouter>
      <ThemeProvider theme={createAppTheme('light')}>
        <ApplicationCompanyRemovalDialog removal={removal} changed={false} working={false} onConfirm={vi.fn()} onCancel={vi.fn()} />
      </ThemeProvider>
    </MemoryRouter>,
  );
  return screen.getByRole('dialog');
}
const rowOf = (dialog: HTMLElement, name: string) => within(dialog).getByRole('link', { name }).closest('li')?.textContent ?? '';

describe('ApplicationCompanyRemovalDialog', () => {
  afterEach(cleanup);

  it('names the deployments that lose the company and those deleted with what goes with them, by their label', () => {
    const dialog = renderDialog(REMOVAL);
    expect(within(dialog).getByText('workspace.application.removal.deployment.remove_companies:1')).toBeInTheDocument();
    expect(within(dialog).getByText('workspace.application.removal.deployment.delete:1')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'it:enums.environment.prod · Fromage SA, Kaas BV' })).toHaveAttribute('href', '/it/applications/app-1/deployments');
    const deleted = rowOf(dialog, 'it:enums.environment.prod · Kaas BV');
    expect(deleted).toContain('workspace.application.removal.contents.server_assignments:2');
    expect(deleted).toContain('workspace.application.removal.contents.bindings:1');
    expect(deleted).not.toContain('connection_links');
  });

  it('names a binding deleted by its interface, its leg and the deployment that breaks the rule', () => {
    const dialog = renderDialog(REMOVAL);
    expect(within(dialog).getByText('workspace.application.removal.binding.delete:1')).toBeInTheDocument();
    const links = within(dialog).getAllByRole('link', { name: 'Orders to ERP' });
    expect(links[0]).toHaveAttribute('href', '/it/interfaces/INT-4/environments');
    const row = links[0].closest('li')?.textContent ?? '';
    expect(row).toContain('INT-4');
    expect(row).toContain('enums.legType.direct');
    expect(row).toContain('Formaggio SRL');
    expect(row).toContain('workspace.application.removal.contents.connection_links:1');
  });

  it('lists the legs left without a binding and the connections that lose their interface', () => {
    const dialog = renderDialog(REMOVAL);
    expect(within(dialog).getByText('workspace.application.removal.effects.unboundSteps:1')).toBeInTheDocument();
    expect(within(dialog).getByText('workspace.application.removal.effects.unlinkedConnections:1')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'ERP link' })).toHaveAttribute('href', '/it/connections/CONN-2/overview');
  });

  it('says each blocker once and offers no confirmation', () => {
    const dialog = renderDialog({
      ...REMOVAL,
      blockers: [
        { code: 'DEPLOYMENT_SERVERS_MEMBER_REQUIRED', resource: 'infrastructure', level: 'member', item_ids: ['dep-2'] },
        { code: 'DEPLOYMENT_SET_TAKEN', resource: null, level: null, item_ids: ['dep-1'] },
        { code: 'DEPLOYMENT_SET_TAKEN', resource: null, level: null, item_ids: ['dep-4'] },
      ],
    });
    expect(within(dialog).getAllByRole('alert').map((node) => node.textContent)).toEqual([
      'workspace.application.removal.blockedServers',
      'workspace.application.removal.blockedSetTaken',
    ]);
    expect(within(dialog).queryByRole('button', { name: 'common:buttons.remove' })).toBeNull();
  });
});

describe('companyRemovalOf', () => {
  const answer = (code: string) => ({ response: { data: { code, removal: REMOVAL } } });

  it('reads the thread of the three entry points, and whether it moved', () => {
    expect(companyRemovalOf(answer('DEPLOYMENT_COMPANY_REMOVAL_HAS_EFFECTS'))).toEqual({ removal: REMOVAL, changed: false });
    expect(companyRemovalOf(answer('INTERFACE_COMPANY_REMOVAL_CHANGED'))).toEqual({ removal: REMOVAL, changed: true });
    expect(companyRemovalOf(answer('APPLICATION_COMPANY_REMOVAL_BLOCKED'))?.changed).toBe(false);
    expect(companyRemovalOf(answer('DEPLOYMENT_COMPANY_REMOVAL_FORBIDDEN'))).not.toBeNull();
  });

  it('leaves any other refusal to its message', () => {
    expect(companyRemovalOf(answer('deployment_last_company'))).toBeNull();
    expect(companyRemovalOf(new Error('network'))).toBeNull();
  });
});
