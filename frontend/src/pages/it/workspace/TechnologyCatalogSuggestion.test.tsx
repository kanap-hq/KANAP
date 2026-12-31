import '../../../i18n';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../../api';
import { createAppTheme } from '../../../config/ThemeContext';
import TechnologyCatalogSuggestion from './TechnologyCatalogSuggestion';

vi.mock('../../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
const features = vi.hoisted(() => ({ vulnerabilityFeed: true }));
vi.mock('../../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features } }) }));
const notify = vi.hoisted(() => vi.fn());
vi.mock('../../../components/notify/NotifyProvider', () => ({ useNotify: () => notify }));
const getMock = vi.mocked(api.get);
const postMock = vi.mocked(api.post);
const patchMock = vi.mocked(api.patch);

const NOTEPAD = { target: { kind: 'cve_name', vendor: 'Notepad++', product: 'Notepad++' }, name: 'Notepad++', editor: 'Notepad++' };
const VSPHERE = { target: { kind: 'catalog', key: 'vsphere' }, name: 'VMware vSphere', editor: 'Broadcom' };
const linked = (kind: string) => ({ data: { ok: true, technology: { id: 'tech-1', kind, reference: 'X-1', name: 'x' } } }) as any;

function serve(suggestion: unknown, items: unknown[] = [], more: Record<string, unknown> = {}) {
  getMock.mockImplementation(async (url: string) => ({ data: url === '/technologies/known-products' ? { items } : { suggestion, ...more } }) as any);
}

function Address() {
  return <div data-testid="address">{useLocation().pathname}</div>;
}

function renderLine(extra: Record<string, unknown> = {}, canManage = true, props: { quiet?: boolean; base?: '/utilities' } = {}) {
  const onAttached = vi.fn(async () => undefined);
  const onError = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidated = vi.spyOn(client, 'invalidateQueries');
  render(
    <MemoryRouter initialEntries={['/here']}>
      <Address />
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={client}>
          <TechnologyCatalogSuggestion technology={{ id: 'tech-1', name: 'vSphere', editor: null, ...extra }} canManage={canManage} onAttached={onAttached} onError={onError} {...props} />
        </QueryClientProvider>
      </ThemeProvider>
    </MemoryRouter>,
  );
  return { onAttached, onError, invalidated };
}

const search = async (text: string) => {
  fireEvent.change(await screen.findByRole('combobox', { name: 'Name or publisher' }), { target: { value: text } });
};

describe('TechnologyCatalogSuggestion', () => {
  beforeEach(() => {
    [getMock, postMock, patchMock, notify].forEach((mock) => mock.mockReset());
    features.vulnerabilityFeed = true;
  });

  it('asks whether it is the catalog entry, and links it with one gesture', async () => {
    serve(VSPHERE);
    postMock.mockResolvedValue(linked('technology'));
    const { onAttached, invalidated } = renderLine();
    expect(await screen.findByText('Is it VMware vSphere, by Broadcom?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(onAttached).toHaveBeenCalled());
    expect(postMock).toHaveBeenCalledWith('/technologies/tech-1/catalog-link', { target: VSPHERE.target, language: expect.any(String) });
    await waitFor(() => expect(invalidated).toHaveBeenCalled());
    // The versions and dates of an entry stay: nothing to take back in one gesture.
    expect(notify).toHaveBeenCalledWith({ message: 'Linked to VMware vSphere.' });
  });

  it('takes back a published name, with the publisher it brought', async () => {
    serve(NOTEPAD);
    postMock.mockResolvedValue(linked('utility'));
    patchMock.mockResolvedValue({ data: {} } as any);
    const { onAttached } = renderLine({ name: 'notepad++', cpe_products: [], cve_names: [] });
    // The publisher has the name of the product: written once.
    expect(await screen.findByText('Is it Notepad++?')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(notify).toHaveBeenCalled());
    await act(async () => { await notify.mock.calls[0][0].undo(); });
    expect(patchMock).toHaveBeenCalledWith('/utilities/tech-1', { cve_names: [], editor: null });
    expect(onAttached).toHaveBeenCalledTimes(2);
  });

  it('says a refusal', async () => {
    serve(NOTEPAD);
    postMock.mockRejectedValue(Object.assign(new Error('refused'), { response: { status: 409, data: { message: 'This suggestion no longer applies. Reload the page.' } } }));
    const { onAttached, onError } = renderLine();
    fireEvent.click(await screen.findByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(onError).toHaveBeenCalled());
    expect(onAttached).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('says no vulnerability is looked for without a proposal, and lets the person choose', async () => {
    serve(null, [{ ...NOTEPAD, record: null }]);
    postMock.mockResolvedValue(linked('utility'));
    renderLine();
    expect(await screen.findByText('No known product resembles this name: no vulnerability is looked for')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Choose the product' }));
    await search('note');
    fireEvent.click(await screen.findByRole('option', { name: /Notepad\+\+/ }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/technologies/tech-1/catalog-link', { target: NOTEPAD.target, language: expect.any(String) }));
    expect(getMock).toHaveBeenCalledWith('/technologies/known-products', expect.objectContaining({ params: { q: 'note', record: 'tech-1' } }));
  });

  it('asks which of the closest products it is, and looks for its vulnerabilities on that word', async () => {
    const ESXI = {
      name: 'ESXi', editor: 'VMware', catalog_key: null, cpe_products: ['o:vmware:esxi'], cve_names: [{ vendor: 'VMware', product: 'ESXi' }], vulnerabilities: 1250,
      record: { id: 't', kind: 'technology', reference: 'TEC-21', name: 'VMware vSphere' },
    };
    const ENTRY = { name: 'Grafana', editor: 'Grafana', catalog_key: 'grafana', cpe_products: [], cve_names: [], vulnerabilities: 0, record: null };
    serve(null, [], { close: [ESXI, ENTRY] });
    postMock.mockResolvedValue(linked('technology'));
    patchMock.mockResolvedValue({ data: {} } as any);
    const { onAttached } = renderLine({ name: 'Hypervisor' }, true, { base: '/utilities' });
    expect(await screen.findByText('Is it one of these products?')).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      'ESXi · VMwareAt least 1,250 published vulnerabilities · already tracked on VMware vSphereChoose', 'GrafanaNo published vulnerability knownChoose',
    ]);
    expect(screen.getByRole('link', { name: 'VMware vSphere' })).toHaveAttribute('href', '/it/technologies/TEC-21');
    expect(screen.getByRole('button', { name: 'Another product' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Choose ESXi' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith({ message: 'Linked to ESXi.', undo: expect.any(Function) }));
    expect(patchMock).toHaveBeenLastCalledWith('/utilities/tech-1', { cpe_products: ['o:vmware:esxi'], cve_names: [{ vendor: 'VMware', product: 'ESXi' }], editor: 'VMware' });
    await act(async () => { await notify.mock.calls[0][0].undo(); });
    expect(patchMock).toHaveBeenLastCalledWith('/utilities/tech-1', { cpe_products: [], cve_names: [], editor: null });
    expect(onAttached).toHaveBeenCalledTimes(2);
    // An entry of the catalog is linked, with its versions and its dates.
    fireEvent.click(screen.getByRole('button', { name: 'Choose Grafana' }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/technologies/tech-1/catalog-link', { target: { kind: 'catalog', key: 'grafana' }, language: expect.any(String) }));
  });

  it('leaves the closest products to the search away from the vulnerabilities', async () => {
    serve(null, [], { close: [{ name: 'ESXi', editor: null, catalog_key: null, cpe_products: ['o:vmware:esxi'], cve_names: [], vulnerabilities: 1, record: null }] });
    renderLine({}, true, { quiet: true });
    expect(await screen.findByText('No product linked: no vulnerability is looked for')).toBeTruthy();
    expect(screen.queryByTestId('close-products')).toBeNull();
  });

  it('says of a catalog entry that nothing is published under its name', async () => {
    serve(null, [], { nothing_published: true });
    renderLine({ catalog_key: 'active-directory', cpe_products: [], cve_names: [] }, false);
    expect(await screen.findByText('No vulnerability is published under the name of this product.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says before the choice how many vulnerabilities are published, and that a distributor lists them by package', async () => {
    serve({ target: { kind: 'catalog', key: 'amazon-linux' }, name: 'Amazon Linux', editor: 'Amazon', vulnerabilities: 3, by_package: true });
    renderLine({ name: 'Amazon Linux' });
    expect((await screen.findByTestId('technology-suggestion-published')).textContent)
      .toBe('At least 3 published vulnerabilities · This distributor publishes its vulnerabilities by package: few bear the name of the system');
  });

  it('proposes again the identifiers a person took off a catalog entry, and writes them on the same record', async () => {
    const ENTRY = { name: 'Amazon Linux', editor: 'Amazon', catalog_key: 'amazon-linux', cpe_products: ['o:amazon:amazon_linux'], cve_names: [], vulnerabilities: 3, record: null };
    serve(null, [], { close: [ENTRY] });
    patchMock.mockResolvedValue({ data: {} } as any);
    renderLine({ name: 'Amazon Linux', editor: 'Amazon', catalog_key: 'amazon-linux', cpe_products: [], cve_names: [] });
    fireEvent.click(await screen.findByRole('button', { name: 'Choose Amazon Linux' }));
    await waitFor(() => expect(patchMock).toHaveBeenCalledWith('/technologies/tech-1', { cpe_products: ['o:amazon:amazon_linux'], cve_names: [] }));
    expect(postMock).not.toHaveBeenCalled();
    // The search links a record to an entry, and this one has its own.
    expect(screen.queryByRole('button', { name: 'Another product' })).toBeNull();
  });

  it('opens the record that is this product already', async () => {
    serve(VSPHERE, [{ ...NOTEPAD, record: { id: 'u', kind: 'utility', reference: 'UTI-7', name: 'Notepad++' } }]);
    renderLine();
    fireEvent.click(await screen.findByRole('button', { name: 'Another product' }));
    await search('note');
    fireEvent.click(await screen.findByRole('option', { name: /UTI-7/ }));
    await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent('/it/utilities/UTI-7'));
    expect(postMock).not.toHaveBeenCalled();
  });

  it('asks nothing for a reader, a retired technology or one that has its entry', async () => {
    serve(null);
    renderLine({}, false);
    renderLine({ lifecycle: 'retired' });
    renderLine({ catalog_key: 'vsphere', cpe_products: ['a:vmware:vsphere'] });
    await Promise.resolve();
    expect(getMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId('technology-no-product')).toBeNull();
  });

  it('is silent on a record that has its identifiers, and while vulnerabilities are not looked for', async () => {
    serve(null);
    renderLine({ cve_names: [{ vendor: 'a', product: 'b' }] });
    features.vulnerabilityFeed = false;
    renderLine({ id: 'tech-2' });
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/technologies/tech-2/catalog-suggestion'));
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId('technology-no-product')).toBeNull();
    expect(screen.queryByTestId('technology-catalog-suggestion')).toBeNull();
  });
});
