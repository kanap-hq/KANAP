import '../../../i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../../api';
import { KanapDialogProvider } from '../../../components/design';
import { createAppTheme } from '../../../config/ThemeContext';
import type { ApplicationContainer, PackageCheck } from '../vulnerabilities/linuxPackages';
import ReachVulnerabilitiesSection, { type ReachVulnerabilities } from './ReachVulnerabilitiesSection';

vi.mock('../../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
const post = vi.mocked(api.post);
const remove = vi.mocked(api.delete);

const CHECK: PackageCheck = { state: 'examined', release: 'Alpine Linux 3.20', packages: 38, unrecognised: 1, unrecognised_names: ['nginx'], unfixed: null, unfixed_kernel: null, kernel: null };
const container = (over: Partial<ApplicationContainer> = {}): ApplicationContainer => ({
  id: 'c-1', name: 'nginx', version: '1.27-alpine', file_name: 'web.cdx.json', system: 'Alpine Linux 3.20', packages: 38, others: [{ kind: 'npm', count: 1412 }, { kind: 'other', count: 3 }],
  check: CHECK, generated_at: null, imported_at: '2026-12-20T10:00:00.000Z', imported_by: 'Ada Martin', ...over,
});
const NONE = { rows: [], packages: [], totals: { open: 0, severe: 0, exploited_severe: 0 } };
const NOTHING = 'No vulnerability to review on this application.';

function show(data: Partial<ReachVulnerabilities>, canEdit = true) {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const view = render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <KanapDialogProvider>
            <ReachVulnerabilitiesSection data={{ ...NONE, ...data }} kind="application" subjectReference="APP-2" applicationId="app-1" canEdit={canEdit} />
          </KanapDialogProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
  return { ...view, invalidate };
}
const block = () => screen.getByTestId('application-containers');
const choose = (...files: File[]) => fireEvent.change(block().querySelector('input[type="file"]')!, { target: { files } });

describe('ApplicationContainers', () => {
  beforeEach(() => { post.mockReset().mockResolvedValue({ data: {} }); remove.mockReset().mockResolvedValue({ data: {} }); });

  it('says of each container what was examined and what was not', () => {
    show({ containers: [container()] });
    const row = within(within(block()).getByRole('table', { name: 'Containers' })).getAllByRole('row')[1];
    for (const text of ['nginx:1.27-alpine', 'Alpine Linux 3.20 · 37 packages examined', '1 not recognised', 'only fixed vulnerabilities are published by this distribution', 'Not examined: 1,412 npm, 3 other components']) expect(row).toHaveTextContent(text);
  });

  it('never says that nothing is to review while something of the application is not examined', () => {
    const ZERO = { total: 0, items: [] };
    const cases: Array<[Partial<ReachVulnerabilities>, RegExp]> = [
      [{ containers: [container({ others: [], check: null })] }, /Packages being examined/],
      [{ containers: [container({ others: [], check: { ...CHECK, state: 'not_examined', release: 'Rocky Linux 9' } })] }, /this version of Kadratis does not cover Rocky Linux 9/],
      [{ containers: [container({ others: [], check: { ...CHECK, state: 'not_examined', release: null } })] }, /does not name a Linux distribution/],
      [{ containers: [container({ others: [], check: { ...CHECK, state: 'partial' } })] }, /the file lists only part of the packages of this image/],
      [{ containers: [container({ others: [], check: { ...CHECK, state: 'partial', reason: 'many_versions' } })] }, /not examined: the file lists more than 20 versions of one package/],
      [{ containers: [container({ others: [], check: { ...CHECK, state: 'failed' } })] }, /the examination of this container failed/],
      [{ containers: [container()] }, /Not examined: 1,412 npm/],
      [{ containers: [container({ others: [{ kind: 'other_versions', count: 980 }], check: { ...CHECK, state: 'partial' } })] }, /Not examined: 980 other versions of a package/],
      [{ containers: [], not_verified: { software: ZERO, search_failed: ZERO, applications_to_identify: ZERO, servers_without_system: ZERO, windows_servers: ZERO, linux_servers: { total: 1, items: [{ id: 's-1', name: 'SRV-1', reference: 'AST-1' }] }, containers: ZERO, devices: { ...ZERO, cves: 0, exploited: 0 } } }, /Not verified: 1 Linux server whose packages are not examined/],
    ];
    for (const [data, text] of cases) {
      const { unmount } = show(data);
      expect(screen.getByRole('region', { name: 'Vulnerabilities' })).toHaveTextContent(text);
      expect(screen.queryByText(NOTHING)).toBeNull();
      unmount();
    }
    show({ containers: [container({ others: [] })] });
    expect(screen.getByText(NOTHING)).toBeInTheDocument();
  });

  it('adds files, says why one is refused, and reads the vulnerabilities again', async () => {
    const { invalidate } = show({ containers: [] });
    expect(block()).toHaveTextContent('No container yet: add the CycloneDX file of an image to examine its packages.');
    choose(new File(['{}'], 'a.json'), new File(['{}'], 'b.json'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls.map(([url, form]) => [url, ((form as FormData).get('file') as File).name])).toEqual([['/applications/app-1/containers', 'a.json'], ['/applications/app-1/containers', 'b.json']]);
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['vulnerabilities'] }));
    post.mockRejectedValue({ response: { status: 400, data: { code: 'CONTAINER_LIST_SPDX', message: 'server text' } } });
    choose(new File(['{}'], 'c.json'));
    expect(await screen.findByRole('alert')).toHaveTextContent('This file is in SPDX format. Export the list in CycloneDX JSON format.');
  });

  it('names the container a file of the same image replaces, and offers to keep both', async () => {
    const same = { id: 'c-1', name: 'postgres:15', date: '2026-12-03T10:00:00.000Z', file_name: 'postgres:16', file_date: '2026-12-20T10:00:00.000Z', older: false };
    const refusal = (params: object) => ({ response: { status: 409, data: { code: 'CONTAINER_LIST_SAME_IMAGE', message: 'server text', params } } });
    const fields = () => post.mock.calls.map(([, form]) => [((form as FormData).get('file') as File).name, (form as FormData).get('same_image'), (form as FormData).get('replaces')]);
    show({ containers: [container()] });
    post.mockRejectedValueOnce(refusal(same));
    choose(new File(['{}'], 'a.json'), new File(['{}'], 'b.json'));
    let dialog = await screen.findByRole('dialog', { name: 'Same image' });
    expect(dialog).toHaveTextContent('postgres:16 replaces postgres:15, of 3 Dec 26.');
    expect(post).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(fields()).toEqual([['a.json', null, null], ['a.json', 'replace', 'c-1'], ['b.json', null, null]]));

    post.mockClear().mockRejectedValueOnce(refusal({ ...same, file_date: '2026-11-30T10:00:00.000Z', older: true }));
    choose(new File(['{}'], 'c.json'));
    dialog = await screen.findByRole('dialog', { name: 'Same image' });
    expect(dialog).toHaveTextContent('postgres:16, of 30 Nov 26, is older than postgres:15, of 3 Dec 26, that it replaces.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep both' }));
    await waitFor(() => expect(fields()).toEqual([['c.json', null, null], ['c.json', 'keep', null]]));

    post.mockClear().mockRejectedValueOnce(refusal(same));
    choose(new File(['{}'], 'd.json'));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Same image' })).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(fields()).toEqual([['d.json', null, null]]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('proposes to keep both when the tags have nothing in common, and still names the one it would replace', async () => {
    const params = { id: 'c-9', name: 'postgres:16', date: '2026-12-03T10:00:00.000Z', file_name: 'postgres:17', file_date: '2026-12-20T10:00:00.000Z', older: false, other_tag: true };
    const choices = () => post.mock.calls.map(([, form]) => [(form as FormData).get('same_image'), (form as FormData).get('replaces')]);
    show({ containers: [container()] });
    for (const [button, choice] of [['Keep both', ['keep', null]], ['Replace', ['replace', 'c-9']]] as const) {
      post.mockClear().mockRejectedValueOnce({ response: { status: 409, data: { code: 'CONTAINER_LIST_SAME_IMAGE', params } } });
      choose(new File(['{}'], 'a.json'));
      const dialog = await screen.findByRole('dialog', { name: 'Same image' });
      expect(dialog).toHaveTextContent('postgres:17 has another tag than postgres:16, of 3 Dec 26. Keep both if both are in use, or replace postgres:16.');
      expect(within(dialog).getAllByRole('button').map((one) => one.textContent).filter(Boolean).pop()).toBe('Keep both');
      fireEvent.click(within(dialog).getByRole('button', { name: button }));
      await waitFor(() => expect(choices()).toEqual([[null, null], choice]));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
  });

  it('removes a container after a confirmation', async () => {
    show({ containers: [container()] });
    fireEvent.click(within(block()).getByRole('button', { name: 'Delete nginx:1.27-alpine' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Delete the container nginx:1.27-alpine and what was found in it?');
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith('/applications/app-1/containers/c-1'));
  });

  it('leaves the files to the people who may change the application', () => {
    const { unmount } = show({ containers: [container()] }, false);
    expect(within(block()).queryByRole('button', { name: /Add a CycloneDX file|Delete/ })).toBeNull();
    unmount();
    show({ containers: [] }, false);
    expect(screen.queryByTestId('application-containers')).toBeNull();
  });
});
