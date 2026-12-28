import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../../api';
import { KanapDialogProvider } from '../../../components/design';
import { createAppTheme } from '../../../config/ThemeContext';
import TechnologyOverviewTab, { type TechnologyDetail } from './TechnologyOverviewTab';

const features = vi.hoisted(() => ({ vulnerabilityFeed: true, cveNames: false }));
vi.mock('../../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features } }) }));

vi.mock('../../../api', () => ({
  default: { get: vi.fn(async () => ({ data: { items: [] } })), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

const VERSION = { cpe_version: null, build_prefixes: [], extended_support_end: null, notes: null };
const TECHNOLOGY = {
  id: 'tech-1', reference: 'TEC-1', name: 'PostgreSQL', editor: 'PostgreSQL Global Development Group', family: 'database', hosting_type: 'on_prem',
  lifecycle: 'active', description: null, notes: null, cpe_products: ['a:postgresql:postgresql'], replaced_by_id: null, replaced_by: null, owners: [],
  catalog_key: 'postgresql',
  versions: [
    { ...VERSION, id: 'v-19', label: '19', standard_support_end: '2031-11-13', catalog_key: 'postgresql:19' },
    { ...VERSION, id: 'v-own', label: '17 custom', standard_support_end: null, catalog_key: null },
  ],
} as TechnologyDetail;

function renderTab(technology: TechnologyDetail = TECHNOLOGY, canManage = true, mode: 'light' | 'dark' = 'light', onPatch: (patch: Record<string, unknown>) => unknown = vi.fn()) {
  const onVersionsChanged = vi.fn(async () => undefined);
  const onError = vi.fn();
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const view = render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme(mode)}>
        <KanapDialogProvider>
          <TechnologyOverviewTab
            technology={technology}
            canManage={canManage}
            onPatch={onPatch as never}
            onVersionsChanged={onVersionsChanged}
            onError={onError}
          />
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { onVersionsChanged, onError, invalidate, unmount: view.unmount };
}

const ALERT_VERSIONS = {
  ...TECHNOLOGY,
  vulnerability_alerts: true,
  versions: [
    { ...VERSION, id: 'v-follow', label: '16', standard_support_end: null, catalog_key: null, vulnerability_alerts: null, vulnerability_alerts_effective: true },
  ],
} as TechnologyDetail;

describe('TechnologyOverviewTab', () => {
  it('suggests versions on a technology without a catalog version, beside Add and in the empty table', async () => {
    const bare = { ...TECHNOLOGY, catalog_key: null, versions: [] } as TechnologyDetail;
    const buttons = () => screen.queryAllByRole('button', { name: 'Suggest versions' });
    let view = renderTab(bare);
    expect(buttons()).toHaveLength(2);
    fireEvent.click(buttons()[1]);
    expect(await screen.findByRole('dialog', { name: 'Suggest versions' })).toBeInTheDocument();
    view.unmount();
    // A version typed by hand: the button alone. A catalog version, a retired technology, a reader: nothing.
    for (const [technology, canManage, count] of [
      [{ ...bare, versions: [TECHNOLOGY.versions[1]] }, true, 1], [TECHNOLOGY, true, 0], [{ ...bare, lifecycle: 'retired' }, true, 0], [bare, false, 0],
    ] as Array<[TechnologyDetail, boolean, number]>) {
      view = renderTab(technology, canManage);
      expect(buttons()).toHaveLength(count);
      view.unmount();
    }
  });

  it('says the versions follow the catalog and marks the versions that come from it', () => {
    renderTab();
    expect(screen.getByRole('img', { name: 'Versions and dates kept up to date from the catalog' })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Versions' });
    const rows = within(table).getAllByRole('row');
    const catalogRow = rows.find((row) => within(row).queryByText('19'))!;
    const ownRow = rows.find((row) => within(row).queryByText('17 custom'))!;
    expect(within(catalogRow).getByText('Catalog')).toBeInTheDocument();
    expect(within(ownRow).queryByText('Catalog')).not.toBeInTheDocument();
  });

  it('shows no catalog line for a technology typed by hand', () => {
    renderTab({ ...TECHNOLOGY, catalog_key: null, versions: [{ ...TECHNOLOGY.versions[1] }] });
    expect(screen.queryByRole('img', { name: 'Versions and dates kept up to date from the catalog' })).not.toBeInTheDocument();
    expect(screen.queryByText('Catalog')).not.toBeInTheDocument();
  });

  it('says that the catalog gives no version for a product, and claims no follow-up of its dates', () => {
    const said = 'The catalog gives no version for this product. Versions are added by hand.';
    const { unmount } = renderTab({ ...TECHNOLOGY, catalog_without_versions: true, versions: [] });
    expect(screen.getByRole('cell', { name: `${said} Suggest versions` })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Versions and dates kept up to date from the catalog' })).not.toBeInTheDocument();
    unmount();
    renderTab({ ...TECHNOLOGY, catalog_without_versions: true, versions: [{ ...TECHNOLOGY.versions[1] }] });
    expect(screen.getByRole('img', { name: said })).toBeInTheDocument();
  });

  it('names the source of a catalog version while its dates still match', () => {
    renderTab({
      ...TECHNOLOGY,
      versions: [{
        ...VERSION,
        id: 'v-r81',
        label: 'R81.20',
        standard_support_end: '2027-05-31',
        catalog_key: 'check-point-gaia:R81.20',
        catalog_source: {
          source_url: 'https://www.checkpoint.com/support-services/support-life-cycle-policy/',
          checked_on: '2026-10-20',
          editor: 'Check Point',
          no_planned_end: false,
        },
      }],
    });
    const row = within(screen.getByRole('table', { name: 'Versions' })).getByRole('row', { name: /R81.20/ });
    const link = within(row).getByRole('link', { name: 'Check Point' });
    expect(link).toHaveAttribute('href', 'https://www.checkpoint.com/support-services/support-life-cycle-policy/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(row).getByText(/verified on 20 Oct 26/)).toBeInTheDocument();
    expect(within(row).getByText('Catalog')).toBeInTheDocument();
  });

  it('hides the source once the stored dates leave the catalog', () => {
    renderTab({
      ...TECHNOLOGY,
      versions: [{
        ...VERSION,
        id: 'v-r81',
        label: 'R81.20',
        standard_support_end: '2028-01-15',
        catalog_key: 'check-point-gaia:R81.20',
        catalog_source: null,
      }],
    });
    const row = within(screen.getByRole('table', { name: 'Versions' })).getByRole('row', { name: /R81.20/ });
    expect(within(row).queryByRole('link', { name: 'Check Point' })).not.toBeInTheDocument();
    expect(within(row).queryByText(/verified on/)).not.toBeInTheDocument();
    expect(within(row).getByText('Catalog')).toBeInTheDocument();
  });

  it('replaces both empty dates when the vendor plans no end', () => {
    renderTab({
      ...TECHNOLOGY,
      versions: [{
        ...VERSION,
        id: 'v-was',
        label: '9.0.x',
        standard_support_end: null,
        extended_support_end: null,
        catalog_key: 'ibm-websphere:9.0.x',
        catalog_source: {
          source_url: 'https://www.ibm.com/support/pages/websphere-application-server90x',
          checked_on: '2026-10-20',
          editor: 'IBM',
          no_planned_end: true,
        },
      }],
    });
    const row = within(screen.getByRole('table', { name: 'Versions' })).getByRole('row', { name: /9\.0\.x/ });
    expect(within(row).getAllByText('No end planned by the vendor')).toHaveLength(2);
    expect(within(row).queryByText('Date unknown')).not.toBeInTheDocument();
    expect(within(row).queryByText('—')).not.toBeInTheDocument();
    expect(within(row).getByRole('link', { name: 'IBM' })).toHaveAttribute('href', 'https://www.ibm.com/support/pages/websphere-application-server90x');
  });

  it('points at the distributor package tracker under the versions', () => {
    renderTab({
      ...TECHNOLOGY,
      editor: 'Canonical',
      catalog_key: 'ubuntu',
      catalog_security_tracker: 'https://ubuntu.com/security/cves',
    });
    const link = screen.getByRole('link', { name: 'Ubuntu CVE tracker' });
    expect(link).toHaveAttribute('href', 'https://ubuntu.com/security/cves');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText(/publishes vulnerabilities per package/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Versions and dates kept up to date from the catalog' })).toBeInTheDocument();
  });

  it('names an unknown tracker from the editor, and a known one despite a trailing slash', () => {
    const { unmount } = renderTab({
      ...TECHNOLOGY,
      editor: 'Example',
      catalog_security_tracker: 'https://example.test/security',
    });
    expect(screen.getByRole('link', { name: 'Example security tracker' })).toHaveAttribute('href', 'https://example.test/security');
    unmount();
    renderTab({
      ...TECHNOLOGY,
      catalog_security_tracker: 'https://security-tracker.debian.org/tracker/',
    });
    expect(screen.getByRole('link', { name: 'Debian security tracker' })).toHaveAttribute('href', 'https://security-tracker.debian.org/tracker/');
  });

  it('shows no tracker line when the product publishes none', () => {
    renderTab();
    expect(screen.queryByText(/publishes vulnerabilities per package/)).not.toBeInTheDocument();
  });

  it('explains the catalog mark to a keyboard user', async () => {
    renderTab();
    const mark = screen.getByText('Catalog');
    expect(mark).toHaveAttribute('tabindex', '0');
    // Focus reached with the keyboard: MUI shows a tooltip on a focus that follows a key press.
    fireEvent.keyDown(document.body, { key: 'Tab' });
    act(() => mark.focus());
    expect(mark).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('From the catalog');
  });

  it('shows every end of support with its year, in the current year too', () => {
    const thisYear = new Date().getFullYear();
    renderTab({ ...TECHNOLOGY, versions: [{ ...TECHNOLOGY.versions[0], standard_support_end: `${thisYear}-11-12` }] });
    expect(screen.getByText(`12 Nov ${String(thisYear).slice(-2)}`)).toBeInTheDocument();
  });

  it('asks before deleting a version and names the servers and applications that use it', async () => {
    vi.mocked(api.delete).mockClear();
    renderTab({
      ...TECHNOLOGY,
      versions: [{
        ...VERSION, id: 'v-used', label: '2019 (1809)', standard_support_end: null, catalog_key: null, servers: 2, applications: 1,
      }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Delete version 2019 (1809)' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Delete version 2019 (1809)?')).toBeInTheDocument();
    expect(within(dialog).getByText('Version 2019 (1809) is used by 2 servers and 1 application. They will show "version unknown".')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('deletes an unused version only after confirmation', async () => {
    vi.mocked(api.delete).mockReset();
    vi.mocked(api.delete).mockResolvedValue({ data: {} });
    renderTab({
      ...TECHNOLOGY,
      versions: [{
        ...VERSION, id: 'v-free', label: '22.04 LTS', standard_support_end: null, catalog_key: null, servers: 0, applications: 0,
      }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Delete version 22.04 LTS' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Version 22.04 LTS is used by no server and no application. This cannot be undone.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/technologies/tech-1/versions/v-free'));
  });

  it('names no count when the detail did not bring one', async () => {
    renderTab({
      ...TECHNOLOGY,
      versions: [{ ...VERSION, id: 'v-plain', label: '16.99-c2check', standard_support_end: null, catalog_key: null }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Delete version 16.99-c2check' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Version 16.99-c2check will be deleted. This cannot be undone.')).toBeInTheDocument();
    expect(within(dialog).queryByText(/server/)).not.toBeInTheDocument();
  });

  it('turns technology alerts on without asking when no version has its own setting', async () => {
    vi.mocked(api.put).mockReset();
    vi.mocked(api.put)
      .mockResolvedValueOnce({ data: { versions_reset: 0 } })
      .mockResolvedValueOnce({ data: { enabled: true, versions_reset: 0 } });
    const { onVersionsChanged } = renderTab();
    const title = screen.getByRole('heading', { name: 'Versions' }).parentElement!;
    const header = within(title).getByRole('switch', { name: 'Include in vulnerability alerts' });
    expect(within(title).getByText('Include in vulnerability alerts')).toBeInTheDocument();
    expect(within(title).getByRole('button', { name: 'Add version' })).toBeInTheDocument();
    expect(header).not.toBeChecked();
    const table = screen.getByRole('table', { name: 'Versions' });
    const column = within(table).getByRole('columnheader', { name: /Alerts/ });
    expect(within(column).queryByRole('switch')).toBeNull();
    const hint = 'Includes this version in vulnerability alerts: the Vulnerabilities page, the counts and the summary email. Each version follows the setting of the record unless a dot marks its own setting.';
    const info = within(column).getByRole('img', { name: hint });
    fireEvent.keyDown(document.body, { key: 'Tab' });
    act(() => info.focus());
    expect(await screen.findByRole('tooltip')).toHaveTextContent(hint);
    fireEvent.click(header);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(api.put).toHaveBeenNthCalledWith(
      1,
      '/technologies/tech-1/vulnerability-alerts',
      { enabled: true },
      { params: { dry_run: true } },
    );
    expect(api.put).toHaveBeenNthCalledWith(2, '/technologies/tech-1/vulnerability-alerts', { enabled: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onVersionsChanged).toHaveBeenCalledTimes(1);
  });

  it('explains the technology switch and packs the Alerts title to the switches edge', async () => {
    renderTab();
    const title = screen.getByRole('heading', { name: 'Versions' }).parentElement!;
    const header = within(title).getByRole('switch', { name: 'Include in vulnerability alerts' });
    fireEvent.mouseOver(header);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Setting of the record: it applies to versions without their own setting, to versions added later, and to links with no version.',
    );
    const column = within(screen.getByRole('table', { name: 'Versions' })).getByRole('columnheader', { name: /Alerts/ });
    const info = within(column).getByRole('img');
    expect(getComputedStyle(info.parentElement!).justifyContent).toBe('flex-end');
  });

  it('asks before replacing version settings and writes only after confirmation', async () => {
    vi.mocked(api.put).mockReset();
    vi.mocked(api.put).mockResolvedValue({ data: { versions_reset: 2, enabled: false } });
    const { onVersionsChanged } = renderTab({ ...TECHNOLOGY, vulnerability_alerts: true });
    const header = screen.getByRole('switch', { name: 'Include in vulnerability alerts' });
    expect(header).toBeChecked();
    fireEvent.click(header);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Vulnerability alerts' })).toBeInTheDocument();
    expect(within(dialog).getByText('2 versions have their own setting. They will be replaced.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.put).toHaveBeenCalledWith(
      '/technologies/tech-1/vulnerability-alerts',
      { enabled: false },
      { params: { dry_run: true } },
    );
    expect(onVersionsChanged).not.toHaveBeenCalled();

    await waitFor(() => expect(screen.getByRole('switch', { name: 'Include in vulnerability alerts' })).toBeEnabled());
    fireEvent.click(screen.getByRole('switch', { name: 'Include in vulnerability alerts' }));
    const again = await screen.findByRole('dialog');
    fireEvent.click(within(again).getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(3));
    expect(api.put).toHaveBeenNthCalledWith(2, '/technologies/tech-1/vulnerability-alerts', { enabled: false }, { params: { dry_run: true } });
    expect(api.put).toHaveBeenNthCalledWith(3, '/technologies/tech-1/vulnerability-alerts', { enabled: false });
    expect(onVersionsChanged).toHaveBeenCalledTimes(1);
  });

  it('clears a version exception when the switch matches the technology and stores the other value', async () => {
    vi.mocked(api.patch).mockReset();
    vi.mocked(api.patch).mockResolvedValue({ data: {} });
    const technology = {
      ...TECHNOLOGY,
      vulnerability_alerts: true,
      versions: [
        { ...VERSION, id: 'v-follow', label: '16', standard_support_end: null, catalog_key: null, vulnerability_alerts: null, vulnerability_alerts_effective: true },
        { ...VERSION, id: 'v-own', label: '15', standard_support_end: null, catalog_key: null, vulnerability_alerts: false, vulnerability_alerts_effective: false },
      ],
    } as TechnologyDetail;
    const { onVersionsChanged } = renderTab(technology);
    expect(screen.getAllByRole('img', { name: 'Own setting for this version' })).toHaveLength(1);

    fireEvent.click(screen.getByRole('switch', { name: 'Vulnerability alerts for 16' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(
      '/technologies/tech-1/versions/v-follow',
      { vulnerability_alerts: false },
    ));
    fireEvent.click(screen.getByRole('switch', { name: 'Vulnerability alerts for 15' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(
      '/technologies/tech-1/versions/v-own',
      { vulnerability_alerts: null },
    ));
    expect(onVersionsChanged).toHaveBeenCalledTimes(2);
  });

  it('shows an operating system nobody decided on as included for its known servers, so that a person can say no', async () => {
    vi.mocked(api.put).mockReset();
    vi.mocked(api.put).mockResolvedValue({ data: { versions_reset: 0 } });
    vi.mocked(api.patch).mockReset();
    vi.mocked(api.patch).mockResolvedValue({ data: {} });
    renderTab({
      ...TECHNOLOGY,
      family: 'operating_system',
      vulnerability_alerts: false,
      system_alerts: 'when_known',
      versions: [{ ...VERSION, id: 'v-follow', label: '2019', standard_support_end: null, catalog_key: null, vulnerability_alerts: null, vulnerability_alerts_effective: false }],
    } as TechnologyDetail);
    const known = 'Include the servers whose exact version is known in vulnerability alerts';
    expect(screen.getByRole('switch', { name: known })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Vulnerability alerts for 2019' })).toBeChecked();

    fireEvent.click(screen.getByRole('switch', { name: 'Vulnerability alerts for 2019' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/technologies/tech-1/versions/v-follow', { vulnerability_alerts: false }));
    await waitFor(() => expect(screen.getByRole('switch', { name: known })).toBeEnabled());
    fireEvent.click(screen.getByRole('switch', { name: known }));
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith('/technologies/tech-1/vulnerability-alerts', { enabled: false }));
  });

  it('keeps the alert switches disabled for a reader and still marks an own setting', () => {
    renderTab({
      ...TECHNOLOGY,
      vulnerability_alerts: true,
      versions: [{
        ...VERSION, id: 'v-own', label: '15', standard_support_end: null, catalog_key: null,
        vulnerability_alerts: false, vulnerability_alerts_effective: false,
      }],
    }, false);
    expect(screen.getByRole('switch', { name: 'Include in vulnerability alerts' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Vulnerability alerts for 15' })).toBeDisabled();
    expect(screen.getByRole('img', { name: 'Own setting for this version' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete version 15' })).not.toBeInTheDocument();
  });

  it('shows no alerts column without the vulnerability feed', () => {
    features.vulnerabilityFeed = false;
    try {
      renderTab(TECHNOLOGY);
      expect(screen.queryByRole('switch')).toBeNull();
      expect(screen.getByText('19')).toBeInTheDocument();
    } finally {
      features.vulnerabilityFeed = true;
    }
  });

  it('keeps the technology alert switch when there is no version', () => {
    renderTab({ ...TECHNOLOGY, versions: [], vulnerability_alerts: false });
    expect(screen.getByRole('switch', { name: 'Include in vulnerability alerts' })).toBeInTheDocument();
    expect(screen.getByText('No version yet.')).toBeInTheDocument();
  });

  it('marks the vulnerability queries stale after each alert write', async () => {
    vi.mocked(api.patch).mockReset();
    vi.mocked(api.patch).mockResolvedValue({ data: {} });
    vi.mocked(api.put).mockReset();
    vi.mocked(api.put).mockResolvedValue({ data: { versions_reset: 0, enabled: false } });
    const { invalidate, onVersionsChanged } = renderTab(ALERT_VERSIONS);
    fireEvent.click(screen.getByRole('switch', { name: 'Vulnerability alerts for 16' }));
    await waitFor(() => expect(onVersionsChanged).toHaveBeenCalledTimes(1));
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenLastCalledWith({ queryKey: ['vulnerabilities'] });

    await waitFor(() => expect(screen.getByRole('switch', { name: 'Include in vulnerability alerts' })).toBeEnabled());
    fireEvent.click(screen.getByRole('switch', { name: 'Include in vulnerability alerts' }));
    await waitFor(() => expect(onVersionsChanged).toHaveBeenCalledTimes(2));
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(invalidate).toHaveBeenLastCalledWith({ queryKey: ['vulnerabilities'] });
  });

  it('reports a failed alert write and leaves the switches usable', async () => {
    vi.mocked(api.patch).mockReset();
    vi.mocked(api.patch).mockRejectedValue({ response: { status: 500, data: { message: 'Version write refused' } } });
    vi.mocked(api.put).mockReset();
    vi.mocked(api.put).mockRejectedValue({ response: { status: 500, data: { message: 'Preview refused' } } });
    const { invalidate, onVersionsChanged, onError } = renderTab(ALERT_VERSIONS);

    fireEvent.click(screen.getByRole('switch', { name: 'Vulnerability alerts for 16' }));
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Vulnerability alerts for 16' })).toBeEnabled());
    expect(screen.getByRole('switch', { name: 'Vulnerability alerts for 16' })).toBeChecked();

    fireEvent.click(screen.getByRole('switch', { name: 'Include in vulnerability alerts' }));
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(2));
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Include in vulnerability alerts' })).toBeEnabled());
    expect(screen.getByRole('switch', { name: 'Include in vulnerability alerts' })).toBeChecked();
    expect(onVersionsChanged).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('writes once when a switch is clicked twice during the write', async () => {
    vi.mocked(api.patch).mockReset();
    let release: (value: { data: object }) => void = () => undefined;
    vi.mocked(api.patch).mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    const { onVersionsChanged } = renderTab(ALERT_VERSIONS);
    const row = screen.getByRole('switch', { name: 'Vulnerability alerts for 16' });
    fireEvent.click(row);
    fireEvent.click(row);
    fireEvent.click(screen.getByRole('switch', { name: 'Include in vulnerability alerts' }));
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(api.put).not.toHaveBeenCalled();
    await act(async () => { release({ data: {} }); });
    await waitFor(() => expect(onVersionsChanged).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledTimes(1);
  });

  function versionRow(id: string, label: string, alerts: boolean | null = null, effective = false) {
    return {
      ...VERSION,
      id,
      label,
      standard_support_end: null,
      catalog_key: null,
      vulnerability_alerts: alerts,
      vulnerability_alerts_effective: effective,
    };
  }

  const SLES = {
    ...TECHNOLOGY,
    name: 'SUSE Linux Enterprise Server',
    cpe_products: ['o:suse:linux_enterprise_server'],
    vulnerability_alerts: false,
    versions: [
      versionRow('v-11', '11'),
      versionRow('v-sp4', '11 SP4'),
      versionRow('v-sp1', '11 SP1'),
      versionRow('v-sp2', '11 SP2'),
      versionRow('v-12', '12 SP1'),
    ],
  } as TechnologyDetail;

  it('names the service packs a base release switch includes, from the first to the last', async () => {
    renderTab(SLES);
    fireEvent.mouseOver(screen.getByRole('switch', { name: 'Vulnerability alerts for 11' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Includes the service packs 11 SP1 to 11 SP4');
  });

  it('names a single service pack in the singular', async () => {
    renderTab({ ...SLES, versions: [versionRow('v-11', '11'), versionRow('v-sp1', '11 SP1')] });
    fireEvent.mouseOver(screen.getByRole('switch', { name: 'Vulnerability alerts for 11' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Includes the service pack 11 SP1');
  });

  it('leaves the service-pack hint off a pack, off Windows, and off a product that does not file packs', async () => {
    const view = renderTab(SLES);
    fireEvent.mouseOver(screen.getByRole('switch', { name: 'Vulnerability alerts for 11 SP1' }));
    await expect(screen.findByRole('tooltip', {}, { timeout: 400 })).rejects.toThrow();
    view.unmount();

    const windows = renderTab({
      ...TECHNOLOGY,
      cpe_products: ['o:microsoft:windows_server_2012'],
      vulnerability_alerts: false,
      versions: [versionRow('v-2012', '2012'), versionRow('v-r2', '2012 R2')],
    });
    fireEvent.mouseOver(screen.getByRole('switch', { name: 'Vulnerability alerts for 2012' }));
    await expect(screen.findByRole('tooltip', {}, { timeout: 400 })).rejects.toThrow();
    windows.unmount();

    renderTab({
      ...TECHNOLOGY,
      cpe_products: ['o:microsoft:windows_server'],
      vulnerability_alerts: false,
      versions: [versionRow('v-11', '11'), versionRow('v-sp1', '11 SP1')],
    });
    fireEvent.mouseOver(screen.getByRole('switch', { name: 'Vulnerability alerts for 11' }));
    await expect(screen.findByRole('tooltip', {}, { timeout: 400 })).rejects.toThrow();
  });

  it('shows every service pack the base release switch just wrote', async () => {
    vi.mocked(api.patch).mockReset();
    vi.mocked(api.patch).mockResolvedValue({
      data: {
        id: 'v-11',
        vulnerability_alerts: true,
        vulnerability_alerts_effective: true,
        updated_versions: [
          { id: 'v-11', vulnerability_alerts: true, vulnerability_alerts_effective: true },
          { id: 'v-sp1', vulnerability_alerts: true, vulnerability_alerts_effective: true },
          { id: 'v-sp2', vulnerability_alerts: true, vulnerability_alerts_effective: true },
          { id: 'v-sp4', vulnerability_alerts: true, vulnerability_alerts_effective: true },
        ],
      },
    });
    const { onVersionsChanged } = renderTab(SLES);
    expect(screen.queryAllByRole('img', { name: 'Own setting for this version' })).toHaveLength(0);

    fireEvent.click(screen.getByRole('switch', { name: 'Vulnerability alerts for 11' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(
      '/technologies/tech-1/versions/v-11',
      { vulnerability_alerts: true },
    ));
    await waitFor(() => {
      expect(screen.getByRole('switch', { name: 'Vulnerability alerts for 11' })).toBeChecked();
      expect(screen.getByRole('switch', { name: 'Vulnerability alerts for 11 SP1' })).toBeChecked();
      expect(screen.getByRole('switch', { name: 'Vulnerability alerts for 11 SP2' })).toBeChecked();
      expect(screen.getByRole('switch', { name: 'Vulnerability alerts for 11 SP4' })).toBeChecked();
    });
    expect(screen.getByRole('switch', { name: 'Vulnerability alerts for 12 SP1' })).not.toBeChecked();
    expect(screen.getAllByRole('img', { name: 'Own setting for this version' })).toHaveLength(4);
    expect(onVersionsChanged).toHaveBeenCalledTimes(1);
  });

  it('updates only the service pack whose switch was changed', async () => {
    vi.mocked(api.patch).mockReset();
    vi.mocked(api.patch).mockResolvedValue({
      data: { id: 'v-sp1', vulnerability_alerts: true, vulnerability_alerts_effective: true },
    });
    renderTab(SLES);
    fireEvent.click(screen.getByRole('switch', { name: 'Vulnerability alerts for 11 SP1' }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Vulnerability alerts for 11 SP1' })).toBeChecked());
    expect(screen.getByRole('switch', { name: 'Vulnerability alerts for 11' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Vulnerability alerts for 11 SP2' })).not.toBeChecked();
    expect(api.patch).toHaveBeenCalledWith('/technologies/tech-1/versions/v-sp1', { vulnerability_alerts: true });
  });

  it('keeps every alert switch at the same place, with or without the own-setting dot', () => {
    renderTab({
      ...ALERT_VERSIONS,
      versions: [
        ...ALERT_VERSIONS.versions,
        { ...VERSION, id: 'v-own', label: '15', standard_support_end: null, catalog_key: null, vulnerability_alerts: false, vulnerability_alerts_effective: false },
      ],
    });
    const slots = ['Vulnerability alerts for 16', 'Vulnerability alerts for 15'].map((name) => {
      const row = screen.getByRole('switch', { name }).closest('td')!.firstElementChild as HTMLElement;
      // Trailing edge: every version switch lines up, the own-setting slot kept on each row.
      expect(getComputedStyle(row).justifyContent).toBe('flex-end');
      return row.lastElementChild!.children.length;
    });
    expect(slots).toEqual([2, 2]);
    const title = screen.getByRole('heading', { name: 'Versions' }).parentElement!;
    expect(within(title).getByRole('switch', { name: 'Include in vulnerability alerts' })).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Versions' })).queryByRole('switch', { name: 'Include in vulnerability alerts' })).toBeNull();
    expect(screen.getAllByRole('img', { name: 'Own setting for this version' })).toHaveLength(1);
  });

  it('names the alerts column like the other headers and keeps the table inside 1000px', () => {
    const pixelWidth = (cell: Element) => {
      const width = getComputedStyle(cell).width;
      const value = width.endsWith('px') ? parseFloat(width) : 0;
      return Number.isFinite(value) ? value : 0;
    };
    for (const mode of ['light', 'dark'] as const) {
      const view = renderTab({
        ...ALERT_VERSIONS,
        versions: [
          ...ALERT_VERSIONS.versions,
          { ...VERSION, id: 'v-own', label: '15', standard_support_end: null, catalog_key: null, vulnerability_alerts: false, vulnerability_alerts_effective: false },
        ],
      }, true, mode);
      const table = screen.getByRole('table', { name: 'Versions' });
      const headers = within(table).getAllByRole('columnheader');
      const header = headers.find((cell) => within(cell).queryByText('Alerts'));
      expect(header).toBeTruthy();
      const title = within(header!).getByText('Alerts');
      const status = within(table).getByRole('columnheader', { name: 'Status' });
      expect(getComputedStyle(title).fontSize).toBe(getComputedStyle(status).fontSize);
      expect(getComputedStyle(title).fontWeight).toBe(getComputedStyle(status).fontWeight);
      expect(getComputedStyle(title).color).toBe(getComputedStyle(status).color);
      expect(getComputedStyle(header!).whiteSpace).toBe('nowrap');
      expect(within(header!).queryByRole('switch')).toBeNull();
      expect(within(header!).getByRole('img', { name: /Includes this version in vulnerability alerts/ })).toBeTruthy();
      // The title and its icon, still narrow: the fixed columns leave the version column room at 1000px.
      expect(pixelWidth(header!)).toBeGreaterThan(40);
      expect(pixelWidth(header!)).toBeLessThan(200);
      expect(headers.reduce((sum, cell) => sum + pixelWidth(cell), 0)).toBeLessThan(1000);
      view.unmount();
    }
  });

  describe('vulnerability identifiers', () => {
    const NAMES = [
      { vendor: 'Microsoft', product: 'SQL Server 2019', version: null },
      { vendor: 'Microsoft', product: 'SQL Server 2022', version: null },
      { vendor: 'Microsoft', product: 'SQL Server 2017', version: '14' },
    ];
    const BARE = { ...TECHNOLOGY, cpe_products: [], cve_names: [] } as TechnologyDetail;
    const WARNING = 'Without a CPE identifier or a CVE.org name, no vulnerability is looked up for this software.';
    const UNMATCHED = 'These versions will not be matched to any vulnerability until the technology has an identifier.';

    function withCveNames(run: () => Promise<void> | void) {
      return async () => {
        features.cveNames = true;
        try { await run(); } finally { features.cveNames = false; }
      };
    }

    it('folds the group of a technology with identifiers and says what it holds', withCveNames(async () => {
      renderTab({ ...TECHNOLOGY, cpe_products: ['a:microsoft:sql_server', 'a:microsoft:sql_server_2019'], cve_names: NAMES });
      const toggle = screen.getByRole('button', { name: /Vulnerability identifiers/ });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(toggle).toHaveTextContent('Vulnerability identifiers · 2 CPE identifiers · 3 CVE.org names');
      expect(screen.queryByRole('heading', { name: 'CPE product identifiers' })).not.toBeInTheDocument();
      expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
      expect(screen.queryByText(UNMATCHED)).not.toBeInTheDocument();
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('heading', { name: 'CPE product identifiers' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'CVE.org names' })).toBeInTheDocument();
      await waitFor(() => expect(api.get).toHaveBeenCalled());
    }));

    it('opens the group with a warning when the technology has no identifier', withCveNames(() => {
      for (const mode of ['light', 'dark'] as const) {
        const view = renderTab(BARE, true, mode);
        const toggle = screen.getByRole('button', { name: /Vulnerability identifiers/ });
        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        expect(toggle).toHaveTextContent(/^Vulnerability identifiers$/);
        const warning = screen.getByText(WARNING);
        const theme = createAppTheme(mode);
        const expected = theme.palette.kanap.orangeText;
        const probe = document.createElement('span');
        probe.style.color = expected;
        expect(getComputedStyle(warning).color).toBe(probe.style.color);
        expect(screen.getByRole('heading', { name: 'CPE product identifiers' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'CVE.org names' })).toBeInTheDocument();
        // The same fact is said once, in this group. Versions carries no second sentence and no link.
        expect(screen.queryByText(UNMATCHED)).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Add an identifier' })).not.toBeInTheDocument();
        view.unmount();
      }
    }));

    it('names only the CPE identifiers without the CVE.org list', () => {
      renderTab(BARE);
      expect(screen.getByText('Without a CPE identifier, no vulnerability is looked up for this software.')).toBeInTheDocument();
      expect(screen.queryByText(UNMATCHED)).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'CVE.org names' })).not.toBeInTheDocument();
    });

    it('keeps the group open while its first identifier is added', withCveNames(() => {
      const client = new QueryClient();
      const tree = (technology: TechnologyDetail) => (
        <QueryClientProvider client={client}>
          <ThemeProvider theme={createAppTheme('light')}>
            <KanapDialogProvider>
              <TechnologyOverviewTab technology={technology} canManage onPatch={vi.fn()} onVersionsChanged={vi.fn(async () => undefined)} onError={vi.fn()} />
            </KanapDialogProvider>
          </ThemeProvider>
        </QueryClientProvider>
      );
      const view = render(tree(BARE));
      view.rerender(tree({ ...BARE, cpe_products: ['a:postgresql:postgresql'] }));
      expect(screen.getByRole('button', { name: /Vulnerability identifiers/ })).toHaveAttribute('aria-expanded', 'true');
      view.rerender(tree({ ...BARE, id: 'tech-2', cpe_products: ['a:postgresql:postgresql'] }));
      expect(screen.getByRole('button', { name: /Vulnerability identifiers/ })).toHaveAttribute('aria-expanded', 'false');
    }));

    it('says nothing about matching without the vulnerability feed', () => {
      features.vulnerabilityFeed = false;
      try {
        renderTab(BARE);
        expect(screen.queryByText(UNMATCHED)).not.toBeInTheDocument();
        expect(screen.queryByText(/no vulnerability is looked up/)).not.toBeInTheDocument();
      } finally {
        features.vulnerabilityFeed = true;
      }
    });
  });

  describe('text waiting to be saved', () => {
    const pause = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => vi.useRealTimers());

    it('saves the description once, with the last text, when the tab goes before the pause', async () => {
      const onPatch = vi.fn();
      const { unmount } = renderTab(TECHNOLOGY, true, 'light', onPatch);
      const description = screen.getByRole('textbox', { name: 'Description' });
      fireEvent.change(description, { target: { value: 'Relational' } });
      fireEvent.change(description, { target: { value: 'Relational database' } });
      expect(onPatch).not.toHaveBeenCalled();
      unmount();
      expect(onPatch).toHaveBeenCalledTimes(1);
      expect(onPatch).toHaveBeenCalledWith({ description: 'Relational database' });
      await pause(1700);
      expect(onPatch).toHaveBeenCalledTimes(1);
    });

    it('saves nothing when the text is back to the saved one', async () => {
      const onPatch = vi.fn();
      const { unmount } = renderTab({ ...TECHNOLOGY, notes: 'Keep' }, true, 'light', onPatch);
      const notes = screen.getByRole('textbox', { name: 'Notes' });
      fireEvent.change(notes, { target: { value: 'Keep this' } });
      fireEvent.change(notes, { target: { value: 'Keep' } });
      unmount();
      renderTab(TECHNOLOGY, true, 'light', onPatch).unmount();
      await pause(50);
      expect(onPatch).not.toHaveBeenCalled();
    });

    it('does not save a second time when the pause already ran', async () => {
      const onPatch = vi.fn();
      const { unmount } = renderTab(TECHNOLOGY, true, 'light', onPatch);
      fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), { target: { value: 'Relational' } });
      await pause(1700);
      expect(onPatch).toHaveBeenCalledTimes(1);
      unmount();
      expect(onPatch).toHaveBeenCalledTimes(1);
    });
  });
});

describe('TechnologyOverviewTab version dates', () => {
  it('names the date fields of a table row after their columns', () => {
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: 'Add version' }));
    for (const name of ['End of standard support', 'End of extended support']) {
      expect(screen.getByRole('textbox', { name })).toBeInTheDocument();
    }
  });
});
