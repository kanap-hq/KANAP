import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import RecordHistory from '../../../components/history/RecordHistory';
import { createAppTheme } from '../../../config/ThemeContext';
import i18n from '../../../i18n';
import TargetLinkConnections from './interface-map-target/TargetLinkConnections';
import ConnectionMapInterfaceLinks from './connection-interface-links/ConnectionMapInterfaceLinks';
import { CONNECTION_ID, LINKS, ORDERS_ID, PRIVATE_BINDING_ID, WITHHELD } from './connection-interface-links/connectionInterfaceLinks.testData';
import { LinksLine, useInterfaceLinks } from './interface-instances/UsageLinks';
import SharedConfigLinks from './interface-instances/SharedConfigLinks';

const get = vi.hoisted(() => vi.fn());
vi.mock('../../../api', () => ({ default: { get } }));
vi.mock('../../../hooks/useItOpsEnumOptions', () => ({ default: () => ({ settings: null, byField: {}, labelFor: () => '' }) }));
vi.mock('../../../components/history/useCatalogLabel', () => ({ historyCatalogs: () => ({}), useCatalogLabel: () => () => null }));

const name = 'Restricted connection';
const network = { withheld: null, items: [{
  id: 'link', owner: 'binding', shared_config_id: null, usage_count: 1,
  connection: { id: CONNECTION_ID, connection_reference: 'CONN-1', name, source_server_name: 'Hub-prod' },
  usages: [{ interface_binding_id: PRIVATE_BINDING_ID, environment: 'qa', interface_instance_name: 'QA', leg_type: 'extract' }],
}] };
const hidden = { items: [], withheld: 'infrastructure' };
const history = (hide: boolean) => ({
  items: [{
    id: CONNECTION_ID, at: '2026-10-15T12:34:00.000Z', action: 'create', actor: { kind: 'system', name: null },
    subject: { kind: 'link', carrier: 'binding', instance: 'North', label: 'prod', leg: 'extract' },
    changes: [{ field: 'link', event: 'added', after: hide ? { kind: 'connection', hidden: true } : { kind: 'connection', label: name, id: CONNECTION_ID } }],
  }], nextCursor: null,
});
function Cell() {
  const links = useInterfaceLinks(ORDERS_ID);
  return <LinksLine usage={{ id: PRIVATE_BINDING_ID } as React.ComponentProps<typeof LinksLine>['usage']} links={links} />;
}
const panel = (environment = 'qa') => <TargetLinkConnections interfaceId={ORDERS_ID} heading="Network" params={{ view: 'usages', environment }} />;
const cases = [
  ['interface map', panel(), network, hidden, name],
  ['instance cell', <Cell />, network, hidden, name],
  ['binding details', <SharedConfigLinks bindingId={PRIVATE_BINDING_ID} owner="binding" />, network, hidden, name],
  ['connection map', <ConnectionMapInterfaceLinks connectionId={CONNECTION_ID} />, LINKS, WITHHELD, 'Orders'],
  ['history', <RecordHistory table="interfaces" recordId={ORDERS_ID} />, history(false), history(true), name],
] as const;
let client: QueryClient;
function tree(element: React.ReactNode) {
  return (
    <MemoryRouter>
      <ThemeProvider theme={createAppTheme('light')}><QueryClientProvider client={client}>{element}</QueryClientProvider></ThemeProvider>
    </MemoryRouter>
  );
}
beforeEach(async () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  get.mockReset();
  await i18n.changeLanguage('en');
});
afterEach(() => { cleanup(); client.clear(); });

for (const [label, element, allowed, limited, secret] of cases) {
  it(`${label}: waits for a new answer before displaying a previously authorised value`, async () => {
    get.mockResolvedValueOnce({ data: allowed });
    const first = render(tree(element));
    await waitFor(() => expect(document.body).toHaveTextContent(secret));
    first.unmount();
    let answer!: (value: unknown) => void;
    get.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    render(tree(element));
    expect(get).toHaveBeenCalledTimes(2);
    expect(document.body).not.toHaveTextContent(secret);
    await act(async () => answer({ data: limited }));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(document.body).not.toHaveTextContent(secret);
  });
}

it('switching filters cannot reveal the previous or cached network, even when revalidation fails', async () => {
  get.mockResolvedValueOnce({ data: network });
  const page = render(tree(panel()));
  await waitFor(() => expect(document.body).toHaveTextContent(name));
  get.mockResolvedValueOnce({ data: hidden });
  page.rerender(tree(panel('prod')));
  expect(document.body).not.toHaveTextContent(name);
  await waitFor(() => expect(client.isFetching()).toBe(0));
  get.mockRejectedValue({ response: { status: 403, data: { code: 'MODULE_RIGHT_REQUIRED' } } });
  page.rerender(tree(panel()));
  expect(document.body).not.toHaveTextContent(name);
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(document.body).not.toHaveTextContent(name);
  expect(get.mock.calls.map(([, options]) => options.params.environment)).toEqual(['qa', 'prod', 'qa']);
});

it('retains the open panel through an outage, but a refusal takes precedence until the next success', async () => {
  get.mockResolvedValueOnce({ data: network });
  render(tree(panel()));
  await waitFor(() => expect(document.body).toHaveTextContent(name));
  const refresh = async (status: number) => {
    get.mockRejectedValueOnce({ response: { status } });
    await act(async () => { await client.invalidateQueries(); });
  };
  await refresh(503);
  expect(document.body).toHaveTextContent(name);
  await refresh(403);
  await waitFor(() => expect(document.body).not.toHaveTextContent(name));
  await refresh(503);
  await waitFor(() => expect(get).toHaveBeenCalledTimes(4));
  expect(document.body).not.toHaveTextContent(name);
  get.mockResolvedValueOnce({ data: network });
  await act(async () => { await client.invalidateQueries(); });
  await waitFor(() => expect(document.body).toHaveTextContent(name));
});

it('abandons the first connection panel request if closed before it completes', async () => {
  let answer!: (value: unknown) => void;
  get.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; })).mockResolvedValueOnce({ data: WITHHELD });
  const element = <ConnectionMapInterfaceLinks connectionId={CONNECTION_ID} />;
  const first = render(tree(element));
  const signal = get.mock.calls[0][1].signal;
  first.unmount();
  expect(signal.aborted).toBe(true);
  render(tree(element));
  await act(async () => answer({ data: LINKS }));
  await screen.findByText('Interfaces not readable with your access.');
  expect(document.body).not.toHaveTextContent('Orders');
});

it('hides the first page when the next history page is refused, including on an offline reopening', async () => {
  const element = <RecordHistory table="interfaces" recordId={ORDERS_ID} />;
  get.mockResolvedValueOnce({ data: { ...history(false), nextCursor: 'next' } });
  const first = render(tree(element));
  await waitFor(() => expect(document.body).toHaveTextContent(name));
  get.mockRejectedValueOnce({ response: { status: 403 } });
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  await screen.findByRole('button', { name: 'Retry' });
  expect(document.body).not.toHaveTextContent(name);
  first.unmount();
  onlineManager.setOnline(false);
  try {
    render(tree(element));
    expect(document.body).not.toHaveTextContent(name);
  } finally {
    cleanup();
    onlineManager.setOnline(true);
  }
});
