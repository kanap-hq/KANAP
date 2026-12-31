import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import api from '../../../api';
import { KanapDialogProvider } from '../../../components/design';
import { NotifyProvider } from '../../../components/notify/NotifyProvider';
import { createAppTheme } from '../../../config/ThemeContext';
import ApplicationSoftwareSection, { ApplicationSoftwareIdentifiers } from './ApplicationSoftwareSection';
import { useApplicationSoftware, useSoftwareCountsWith, type ApplicationSoftware, type ApplicationSoftwareVersion } from './applicationSoftware';

vi.mock('../../../api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features: { vulnerabilityFeed: true } } }) }));
const mocked = vi.mocked(api);
const onError = vi.fn();

const TARGET = { kind: 'catalog', key: 'papercut' } as const;
const suggested: ApplicationSoftware = { state: 'suggested', software: null, suggestion: { target: TARGET, name: 'PaperCut MF', editor: 'PaperCut' }, versions: [], servers: [] };
const version = (over: Partial<ApplicationSoftwareVersion>): ApplicationSoftwareVersion => ({
  link_id: 'l-1', asset: { id: 'srv-1', reference: 'AST-1', name: 'PRINT-1' }, label: '22.0', installed_version: '22.0.4', source: 'manual', source_ref: null, observed_at: null,
  standard_support_end: '2020-01-31', extended_support_end: null, vulnerabilities: { open: 2, severe: 1 }, ...over,
});
const tracked: ApplicationSoftware = {
  state: 'tracked',
  software: { id: 's-1', name: 'PaperCut MF', editor: 'PaperCut', vulnerability_alerts: true, shared_with: [{ id: 'a-9', reference: 'APP-9', name: 'Print site B' }], shared_with_hidden: 0 },
  suggestion: null,
  versions: [version({}), version({ link_id: 'l-2', asset: null, label: '21.0', installed_version: null, vulnerabilities: { open: 0, severe: 0 }, standard_support_end: null })],
  servers: [{ id: 'srv-1', reference: 'AST-1', name: 'PRINT-1' }, { id: 'srv-2', reference: 'AST-2', name: 'PRINT-2' }],
};

let found: (answer: unknown) => void;
let identify = false;
function Section({ canManage }: { canManage: boolean }) {
  const { data } = useApplicationSoftware('app-1');
  const [vulnerabilities, setVulnerabilities] = React.useState<unknown>({ pending: true });
  found = setVulnerabilities;
  useSoftwareCountsWith('app-1', vulnerabilities);
  return data ? (
    <>
      <ApplicationSoftwareSection applicationId="app-1" applicationReference="APP-1" data={data} canManage={canManage} identify={identify} />
      <ApplicationSoftwareIdentifiers applicationId="app-1" data={data} canManage={canManage} onError={onError} />
    </>
  ) : null;
}
let answer: ApplicationSoftware;
async function show(data: ApplicationSoftware, canManage = true) {
  answer = data;
  mocked.get.mockImplementation(async (url: string) => (url.endsWith('/choices')
    ? { data: { items: [{ target: { kind: 'cve_name', vendor: 'papercut', product: 'ng' }, name: 'PaperCut NG', editor: 'PaperCut', applications: [] }] } }
    : url.endsWith('/known-versions') ? { data: { versions: [{ label: '23.0' }, { label: '22.0' }] } } : { data: answer }) as never);
  for (const verb of ['put', 'post', 'patch', 'delete'] as const) mocked[verb].mockImplementation(async () => ({ data: answer }) as never);
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><NotifyProvider><KanapDialogProvider><Section canManage={canManage} /></KanapDialogProvider></NotifyProvider></MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
  return screen.findByRole('region', { name: 'Tracked software' });
}

describe('ApplicationSoftwareSection', () => {
  beforeEach(() => { vi.clearAllMocks(); identify = false; });

  it('asks whether the application is the product recognised, follows it on yes, and takes it back', async () => {
    await show(suggested);
    expect(screen.getByText('Is it PaperCut MF, by PaperCut?')).toBeInTheDocument();
    answer = tracked;
    fireEvent.click(screen.getByRole('button', { name: 'Yes, track it' }));
    expect(await screen.findByText('PaperCut MF is tracked.')).toBeInTheDocument();
    expect(mocked.put).toHaveBeenLastCalledWith('/applications/app-1/software', { target: TARGET });
    expect(screen.getByRole('table', { name: 'Tracked software' })).toBeInTheDocument();
    answer = suggested;
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(mocked.put).toHaveBeenLastCalledWith('/applications/app-1/software', { none: true }));
    expect(await screen.findByText('Is it PaperCut MF, by PaperCut?')).toBeInTheDocument();
  });

  it('lists the versions on the servers, with their support and vulnerabilities, and who shares the software', async () => {
    const section = await show(tracked);
    const rows = within(screen.getByRole('table', { name: 'Tracked software' })).getAllByRole('row').slice(1);
    expect(rows[0].textContent).toMatch(/^22\.0\.4PRINT-1By hand31 Jan 202$/);
    expect(within(rows[0]).getByRole('link', { name: '2' })).toHaveAttribute('href', '/it/vulnerabilities?application=APP-1&technology=s-1');
    expect(rows[1].textContent).toContain('No server');
    expect(within(section).getByRole('link', { name: 'Print site B' })).toHaveAttribute('href', '/it/applications/APP-9');
    fireEvent.click(within(section).getByRole('checkbox', { name: 'Include in vulnerability alerts' }));
    await waitFor(() => expect(mocked.put).toHaveBeenLastCalledWith('/applications/app-1/software/alerts', { enabled: false }));
  });

  it('asks beside its vulnerabilities which product a software without identifier is', async () => {
    const unknown: ApplicationSoftware = { ...tracked, software: { ...tracked.software!, shared_with: [], cpe_products: [], cve_names: [] } };
    const close = { name: 'PaperCut NG', editor: 'PaperCut', catalog_key: 'papercut', cpe_products: ['a:papercut:papercut_ng'], cve_names: [], vulnerabilities: 12, record: null };
    identify = true;
    await show({ ...unknown, close_products: [close] });
    expect(screen.getByText('Is it this product?')).toBeInTheDocument();
    answer = tracked;
    fireEvent.click(screen.getByRole('button', { name: 'Choose PaperCut NG' }));
    // The versions of the application stay: only what is looked for changes.
    await waitFor(() => expect(mocked.put).toHaveBeenLastCalledWith('/applications/app-1/software/identifiers', { cpe_products: ['a:papercut:papercut_ng'], cve_names: [] }));
    expect(await screen.findByText('Linked to PaperCut NG.')).toBeInTheDocument();
    answer = unknown;
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(mocked.put).toHaveBeenLastCalledWith('/applications/app-1/software/identifiers', { cpe_products: [], cve_names: [] }));
    // Nothing resembles it: it may be made in house, and is then no gap any more.
    expect(await screen.findByText('No known product resembles this name: no vulnerability is looked for')).toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId('application-no-product')).getByRole('button'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(mocked.put).toHaveBeenLastCalledWith('/applications/app-1/software', { in_house: true }));
  });

  it('counts what the search has just found, without a reload', async () => {
    const section = await show({ ...tracked, versions: [version({ vulnerabilities: { open: 0, severe: 0 } })] });
    expect(within(section).queryByText('9')).toBeNull();
    answer = { ...tracked, versions: [version({ vulnerabilities: { open: 9, severe: 4 } })] };
    act(() => found({ pending: false }));
    expect(await within(section).findByText(/^9/)).toBeInTheDocument();
  });

  it('counts beside the alerts the applications the person does not see', async () => {
    const section = await show({ ...tracked, software: { ...tracked.software!, shared_with_hidden: 2 } });
    expect(within(section).getByText('Also applies to 2 applications you cannot see.')).toBeInTheDocument();
  });

  it('adds a version on a server, and changes the one of the application itself', async () => {
    await show(tracked);
    fireEvent.click(screen.getByRole('button', { name: 'Add a version' }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Server' }));
    fireEvent.click(screen.getByRole('option', { name: 'PRINT-2' }));
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Version' }), { target: { value: ' 22.1 ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/applications/app-1/software/versions', { asset_id: 'srv-2', version: '22.1' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Change version 21.0, No server' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Version' }), { target: { value: '21.2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/applications/app-1/software/versions/l-2', { version: '21.2' }));
  });

  it('offers the versions known of the software, and takes one with its exact number', async () => {
    await show(tracked);
    expect(mocked.get).not.toHaveBeenCalledWith('/applications/app-1/software/known-versions');
    fireEvent.click(screen.getByRole('button', { name: 'Add a version' }));
    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByRole('combobox', { name: 'Version' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Open' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['23.0', '22.0']);
    fireEvent.click(screen.getByRole('option', { name: '23.0' }));
    expect(field).toHaveValue('23.0');
    fireEvent.change(field, { target: { value: '23.0.7' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/applications/app-1/software/versions', { asset_id: 'srv-1', version: '23.0.7' }));
  });

  it('sets what the vulnerabilities of its software are searched on, under the rights of the application', async () => {
    await show({ ...tracked, software: { ...tracked.software!, cpe_products: ['a:papercut:mf'], cve_names: [] } });
    const group = screen.getByRole('button', { name: /Vulnerability identifiers/ });
    expect(group).toHaveTextContent('1 CPE identifier');
    fireEvent.click(group);
    const field = screen.getByRole('textbox', { name: 'Add a CPE product identifier' });
    fireEvent.change(field, { target: { value: 'a:papercut:papercut_mf' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(mocked.put).toHaveBeenCalledWith('/applications/app-1/software/identifiers', { cpe_products: ['a:papercut:mf', 'a:papercut:papercut_mf'] }));
    mocked.put.mockRejectedValueOnce(new Error('down'));
    fireEvent.click(screen.getByLabelText('Remove a:papercut:mf'));
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
  });

  it('counts no vulnerability on a software that nothing identifies', async () => {
    await show({ ...tracked, versions: [version({ vulnerabilities: { open: 0, severe: 0 } })], software: { ...tracked.software!, cpe_products: [], cve_names: [] } });
    const cells = within(screen.getByRole('table', { name: 'Tracked software' })).getAllByRole('cell');
    expect(cells.some((cell) => cell.textContent === '—')).toBe(true);
    expect(cells.some((cell) => cell.textContent === '0')).toBe(false);
  });

  it('says beside a version that its exact number may settle a vulnerability, and opens the version to give it', async () => {
    await show({ ...tracked, versions: [version({ label: '22.0', installed_version: null, vulnerabilities: { open: 2, severe: 1, may_be_fixed: 1 } })] });
    expect(screen.getByRole('img', { name: '1 may already be fixed: enter the exact number' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change version 22.0, PRINT-1' }));
    expect(within(await screen.findByRole('dialog')).getByRole('combobox', { name: 'Version' })).toHaveValue('22.0');
  });

  it('has no identifiers without a tracked software', async () => {
    await show(suggested);
    expect(screen.queryByRole('button', { name: /Vulnerability identifiers/ })).toBeNull();
  });

  it('asks before another software replaces one that has versions', async () => {
    await show(tracked);
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Name or publisher' }), { target: { value: 'papercut' } });
    fireEvent.click(await screen.findByRole('option', { name: /PaperCut NG/ }));
    const question = await screen.findByRole('dialog', { name: /Track PaperCut NG instead/ });
    expect(within(question).getByText('The 2 versions of PaperCut MF are removed from this application.')).toBeInTheDocument();
    expect(mocked.put).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(mocked.put).toHaveBeenCalledWith('/applications/app-1/software', { target: { kind: 'cve_name', vendor: 'papercut', product: 'ng' } }));
  });

  it('shows a reader what is tracked, without anything to change', async () => {
    const section = await show(tracked, false);
    expect(within(section).queryByRole('button')).toBeNull();
    expect(within(section).getByRole('checkbox')).toBeDisabled();
  });
});
