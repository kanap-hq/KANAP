import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

vi.mock('react-i18next', () => ({
  // A count rides on the key, so the words of the window show what they count.
  // The companies an instance keeps ride on theirs; a refusal with no sentence of its own reads its fallback.
  useTranslation: () => ({ t: (key: string, options?: { count?: number; companies?: string; defaultValue?: string }) => {
    if (key.startsWith('errors:')) return options?.defaultValue ?? key;
    if (key.endsWith('.kept')) return `${key}:${options?.companies}`;
    return options?.count == null ? key : `${key}:${options.count}`;
  }, i18n: { language: 'en', resolvedLanguage: 'en' } }),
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

  it('shows a plan of one instance per attachment as before: no instance section, no instance named on a leg', () => {
    const today = { ...REMOVAL.effects!.unbound_steps[0], interface_instance_id: 'p-1' };
    const dialog = renderDialog({ ...REMOVAL, effects: { ...REMOVAL.effects!, unbound_steps: [today] } });
    expect(within(dialog).queryByText(/interface_instance/)).toBeNull();
    const links = within(dialog).getAllByRole('link', { name: 'Orders to ERP' });
    expect(links[links.length - 1].closest('li')?.textContent).toBe('INT-4 Orders to ERP · enums.environment.prod · it:enums.legType.direct');
  });

  const instance = (id: string, name: string | null, kept: Array<{ id: string; name: string }>): CompanyRemoval['items'][number] => ({
    type: 'interface_instance', action: 'remove_companies', id, reference: 'INT-4', name: 'Orders to ERP', companies: [KAAS],
    interface_instance: { interface_id: 'int-4', environment: 'prod', name, kept },
  });
  const FROMAGE = { id: 'c-1', name: 'Fromage SA' };

  it('names an interface instance that loses the company by its interface, attachment and name, with what it keeps', () => {
    const dialog = renderDialog({ ...REMOVAL, items: [instance('p-1', 'North', [FROMAGE])], effects: undefined });
    expect(within(dialog).getByText('workspace.application.removal.interface_instance.remove_companies:1')).toBeInTheDocument();
    const link = within(dialog).getByRole('link', { name: 'Orders to ERP' });
    expect(link).toHaveAttribute('href', '/it/interfaces/INT-4/environments');
    expect(link.closest('li')?.textContent).toBe('INT-4 Orders to ERP · enums.environment.prod · North · Kaas BV · workspace.application.removal.interface_instance.kept:Fromage SA');
    expect(within(dialog).getByRole('button', { name: 'common:buttons.remove' })).toBeInTheDocument();
  });

  it('tells two instances of one attachment apart, in their items and in the legs they leave without a binding', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const step = (instanceId: string, name: string) => ({
      interface_id: 'int-4', reference: 'INT-4', name: 'Orders to ERP', environment: 'prod', leg_type: 'direct', order_index: 1,
      interface_instance_id: instanceId, interface_instance_name: name,
    });
    const dialog = renderDialog({
      ...REMOVAL,
      items: [instance('p-1', 'North', [FROMAGE]), instance('p-2', 'South', [])],
      effects: { unbound_steps: [step('p-3', 'East'), step('p-4', 'West')], unlinked_connections: [] },
    });
    const rows = within(dialog).getAllByRole('link', { name: 'Orders to ERP' }).map((link) => link.closest('li')?.textContent ?? '');
    expect(rows).toEqual([
      'INT-4 Orders to ERP · enums.environment.prod · North · Kaas BV · workspace.application.removal.interface_instance.kept:Fromage SA',
      'INT-4 Orders to ERP · enums.environment.prod · South · Kaas BV',
      'INT-4 Orders to ERP · enums.environment.prod · it:enums.legType.direct · East',
      'INT-4 Orders to ERP · enums.environment.prod · it:enums.legType.direct · West',
    ]);
    expect(errors.mock.calls.some((call) => String(call[0]).includes('same key'))).toBe(false);
    errors.mockRestore();
  });

  it.each([
    ['INTERFACE_INSTANCE_RESTRICTION_EMPTIED', null, 'workspace.application.removal.blockedInstanceEmptied'],
    ['INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE', 'applications', 'workspace.application.removal.blockedInstanceScope'],
    ['A_BLOCKER_THE_WINDOW_DOES_NOT_KNOW', null, 'workspace.application.removal.blockedOther'],
  ])('says the blocker %s in its own sentence and offers no confirmation', (code, resource, sentence) => {
    const dialog = renderDialog({ ...REMOVAL, items: [instance('p-1', null, [])], blockers: [{ code, resource, level: null, item_ids: ['p-1'] }] });
    expect(within(dialog).getAllByRole('alert').map((node) => node.textContent)).toEqual([sentence]);
    expect(within(dialog).queryByRole('button', { name: 'common:buttons.remove' })).toBeNull();
  });

  it('says two blockers it does not know in one sentence', () => {
    const blocker = (code: string) => ({ code, resource: null, level: null, item_ids: ['p-1'] });
    const dialog = renderDialog({ ...REMOVAL, blockers: [blocker('A_FIRST_UNKNOWN_BLOCKER'), blocker('A_SECOND_UNKNOWN_BLOCKER')] });
    expect(within(dialog).getAllByRole('alert').map((node) => node.textContent)).toEqual(['workspace.application.removal.blockedOther']);
  });

  it('writes an instance without a name, alone in its attachment, without an empty piece', () => {
    const dialog = renderDialog({ ...REMOVAL, items: [instance('p-1', null, [])], effects: undefined });
    expect(within(dialog).getByRole('link', { name: 'Orders to ERP' }).closest('li')?.textContent).toBe('INT-4 Orders to ERP · enums.environment.prod · Kaas BV');
  });

  it('tells two instances without a name apart by the deployments at the ends of their route, in their items and their legs', () => {
    const route = (target: Array<{ id: string; name: string }>) => ({ source: deployment('dep-x', [FROMAGE]), target: deployment('dep-y', target) });
    const routeText = (company: string) => `it:enums.environment.prod · Fromage SA → it:enums.environment.prod · ${company}`;
    const unnamed = (id: string, target: Array<{ id: string; name: string }>) => {
      const item = instance(id, null, []);
      return { ...item, interface_instance: { ...item.interface_instance!, path: route(target) } };
    };
    const step = (instanceId: string, target: Array<{ id: string; name: string }>) => ({
      interface_id: 'int-4', reference: 'INT-4', name: 'Orders to ERP', environment: 'prod', leg_type: 'direct', order_index: 1,
      interface_instance_id: instanceId, interface_instance_name: null, interface_instance_path: route(target),
    });
    const dialog = renderDialog({
      ...REMOVAL,
      items: [unnamed('p-1', [KAAS]), unnamed('p-2', [{ id: 'c-3', name: 'Formaggio SRL' }])],
      effects: { unbound_steps: [step('p-3', [KAAS]), step('p-4', [{ id: 'c-3', name: 'Formaggio SRL' }])], unlinked_connections: [] },
    });
    expect(within(dialog).getAllByRole('link', { name: 'Orders to ERP' }).map((link) => link.closest('li')?.textContent)).toEqual([
      `INT-4 Orders to ERP · enums.environment.prod · ${routeText('Kaas BV')} · Kaas BV`,
      `INT-4 Orders to ERP · enums.environment.prod · ${routeText('Formaggio SRL')} · Kaas BV`,
      `INT-4 Orders to ERP · enums.environment.prod · it:enums.legType.direct · ${routeText('Kaas BV')}`,
      `INT-4 Orders to ERP · enums.environment.prod · it:enums.legType.direct · ${routeText('Formaggio SRL')}`,
    ]);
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
