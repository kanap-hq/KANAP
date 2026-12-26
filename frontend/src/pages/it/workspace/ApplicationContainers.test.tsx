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
            <ReachVulnerabilitiesSection data={{ ...NONE, ...data }} kind="application" subjectReference="APP-2" applicationId="app-1" editContainers={canEdit} />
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
    const cases: Array<[Partial<ReachVulnerabilities>, RegExp]> = [
      [{ containers: [container({ others: [], check: null })] }, /Packages being examined/],
      [{ containers: [container({ others: [], check: { ...CHECK, state: 'not_examined', release: 'Rocky Linux 9' } })] }, /the advisories of Rocky Linux 9 are not read/],
      [{ containers: [container({ others: [], check: { ...CHECK, state: 'not_examined', release: null } })] }, /does not name a Linux distribution/],
      [{ containers: [container({ others: [], check: { ...CHECK, state: 'partial' } })] }, /the file lists only part of the packages of this image/],
      [{ containers: [container()] }, /Not examined: 1,412 npm/],
      [{ containers: [], servers_not_examined: [{ id: 's-1', name: 'SRV-1' }] }, /The packages of 1 server are not examined: SRV-1/],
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
