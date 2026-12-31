import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectAnchoredLeft, expectAnchoredRight, placeAnchor, stubPopoverPaperWidth } from '../../../test/popoverAnchor';
import { createAppTheme } from '../../../config/ThemeContext';
import api from '../../../api';
import AssetTechnologiesSection, { type AssetTechnologyRow } from './AssetTechnologiesSection';

const translation = {
  t: (key: string, opts?: Record<string, unknown>) => {
    const args = opts ? Object.entries(opts).filter(([k]) => k !== 'defaultValue').map(([k, v]) => `${k}=${v}`).join(',') : '';
    return args ? `${key}(${args})` : key;
  },
  i18n: { language: 'en', resolvedLanguage: 'en' },
};
vi.mock('react-i18next', () => ({ useTranslation: () => translation }));
vi.mock('../../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({ labelFor: (field: string, code: string) => (field === 'technologyFamily' && code === 'database' ? 'Database' : code) }),
}));

const mocked = vi.mocked(api);
const K = 'workspace.asset.technologies';

const ROWS: AssetTechnologyRow[] = [
  {
    kind: 'installed', removable: true, link_id: 'l-1', technology_id: 'sql', technology_name: 'SQL Server', technology_reference: 'TEC-3',
    family: 'database', technology_version_id: 'v19', version_label: '2019', via_asset_id: null, via_asset_name: null,
    is_operating_system: true,
    standard_support_end: '2029-01-09',
    extended_support_end: '2034-01-09',
  },
  {
    kind: 'installed', removable: true, link_id: 'l-2', technology_id: 'esxi', technology_name: 'ESXi', technology_reference: 'TEC-4',
    family: 'hypervisor', technology_version_id: 'v8', version_label: '8.0', via_asset_id: null, via_asset_name: null,
    is_operating_system: false,
  },
  {
    kind: 'carried', removable: false, link_id: null, technology_id: 'vsphere', technology_name: 'vSphere', technology_reference: 'TEC-1',
    family: 'virtualization', technology_version_id: null, version_label: null, via_asset_id: 'esx', via_asset_name: 'ESX-01',
  },
];

const picker = () => within(document.querySelector('.MuiPopover-paper') as HTMLElement);

function Location() {
  return <div data-testid="location">{useLocation().pathname}</div>;
}

function renderSection(items: AssetTechnologyRow[] = ROWS, canManage = true, isServer = true, vulnerabilities?: React.ComponentProps<typeof AssetTechnologiesSection>['vulnerabilities']) {
  mocked.get.mockImplementation(async (url: string) => {
    if (url === '/assets/asset-1/technologies') return { data: { items } } as never;
    if (url === '/technologies/lookup') return { data: { items: [{ id: 'tomcat', name: 'Tomcat', reference: 'TEC-5', editor: 'Apache' }] } } as never;
    if (url.endsWith('/versions')) return { data: { items: [{ id: 't10', label: '10.1' }, { id: 't9', label: '9.0' }] } } as never;
    throw new Error(`unexpected GET ${url}`);
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter initialEntries={['/it/assets/AST-1/operations']}>
          <Routes>
            <Route path="*" element={<><AssetTechnologiesSection assetId="asset-1" canManage={canManage} isServer={isServer} vulnerabilities={vulnerabilities} /><Location /></>} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocked.get.mockReset();
  mocked.post.mockReset();
  mocked.put.mockReset();
  mocked.patch.mockReset();
  mocked.delete.mockReset();
  mocked.post.mockResolvedValue({ data: { ok: true } } as never);
  mocked.put.mockResolvedValue({ data: { ok: true } } as never);
  mocked.patch.mockResolvedValue({ data: { ok: true } } as never);
  mocked.delete.mockResolvedValue({ data: { ok: true } } as never);
});

describe('AssetTechnologiesSection', () => {
  it('writes once a version that is its own number, and the number beside another', async () => {
    renderSection([{ ...ROWS[0], version_label: '8.0.36', installed_version: '8.0.36' }, { ...ROWS[1], installed_version: '8.0.3' }]);
    expect((await screen.findByText('8.0.36')).closest('tr, [role="row"]')?.textContent?.match(/8\.0\.36/g)).toHaveLength(1);
    // A number that says its version takes its place: "8.0" is not written before it.
    expect(screen.getByRole('button', { name: `${K}.changeVersion(name=ESXi)` }).textContent).toBe('8.0.3');
  });

  it('lists the installed and carried technologies with family, version and the server they come from', async () => {
    renderSection();
    const table = await screen.findByRole('table', { name: `${K}.title` });
    const rows = [...table.querySelectorAll('tbody tr')] as HTMLElement[];
    expect(rows.map((tr) => tr.querySelector('td')?.textContent)).toEqual(['TEC-3', 'TEC-4', 'TEC-1']);
    expect(within(rows[0]).getByText('Database')).toBeTruthy();
    expect(within(rows[0]).getByText(`${K}.operatingSystem`)).toBeTruthy();
    expect(within(rows[1]).queryByText(`${K}.operatingSystem`)).toBeNull();
    expect(within(rows[0]).getByText('2019')).toBeTruthy();
    expect(within(rows[2]).getByText('virtualization')).toBeTruthy();
    expect(within(rows[2]).getAllByText('—').some((item) => item.closest('[aria-description="workspace.technology.versionPicker.unknown"]'))).toBe(true);
    expect(within(rows[2]).getByText('ESX-01')).toBeTruthy();

    fireEvent.click(within(rows[0]).getByText('SQL Server'));
    expect(screen.getByTestId('location').textContent).toBe('/it/technologies/TEC-3');
  });

  it('keeps the utilities under a folded line, with the vulnerabilities that count or a way to the others', async () => {
    const utility = (id: string, name: string, reference: string): AssetTechnologyRow => ({
      ...ROWS[1], link_id: `l-${id}`, technology_id: id, technology_name: name, technology_reference: reference, technology_version_id: 'v1', version_label: '1.0', technology: { kind: 'utility' }, software_of: [],
    });
    renderSection([ROWS[0], utility('u1', 'Chrome', 'UTI-1'), utility('u2', '7-Zip', 'UTI-2')], true, true, {
      assetReference: 'AST-1',
      rows: [{ technology: { id: 'u1', kind: 'utility', name: 'Chrome', reference: 'UTI-1' }, version_id: 'v1', label: '1.0', open: { critical: 0, high: 2, medium: 1, low: 0, none: 0, unknown: 0 }, total: 3, severe: 2, exploited_severe: 0 }],
    });
    const technologies = await screen.findByRole('table', { name: `${K}.title` });
    expect(technologies.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(screen.queryByText('Chrome')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'utilities.titleCount(count=2)' }));
    const table = screen.getByRole('table', { name: 'utilities.title' });
    expect(within(table).queryByText(`${K}.columns.family`)).toBeNull();
    expect(within(table).getByTestId('vulnerabilities-to-review').getAttribute('href')).toBe('/it/vulnerabilities?asset=AST-1&technology=UTI-1');
    expect(within(table).getByRole('link', { name: 'pages.vulnerabilities.reach.seeOf(name=7-Zip)' }).getAttribute('href')).toBe('/it/vulnerabilities?asset=AST-1&technology=UTI-2&alerts=all');
    fireEvent.click(within(table).getByText('7-Zip'));
    expect(screen.getByTestId('location').textContent).toBe('/it/utilities/UTI-2');
  });

  it('shows the software of an application under its application, changed there only', async () => {
    renderSection([{
      ...ROWS[0], is_operating_system: false, technology_id: 'g', technology_name: 'Grafana Enterprise', technology_reference: null,
      technology: { kind: 'application' }, software_of: [{ id: 'a-4', reference: 'APP-4', name: 'Grafana' }],
    }]);
    const line = (await screen.findByText('Grafana')).closest('tr') as HTMLElement;
    expect(line.querySelector('td')?.textContent).toBe('APP-4');
    expect(within(line).getByText('pages.vulnerabilities.kinds.application')).toBeTruthy();
    expect(within(line).queryByRole('button')).toBeNull();
    fireEvent.click(within(line).getByText('Grafana'));
    expect(screen.getByTestId('location').textContent).toBe('/it/applications/APP-4');
  });

  it('shows the Via column, explained on hover, only when a technology is carried', async () => {
    renderSection();
    const table = await screen.findByRole('table', { name: `${K}.title` });
    expect(within(table).getByText(`${K}.columns.via`).getAttribute('aria-description')).toBe(`${K}.columns.viaHint`);
  });

  it('names every asset that carries a version on one line, each a link to its page', async () => {
    const cluster: AssetTechnologyRow = {
      ...ROWS[2], technology_version_id: 'v16', version_label: '16', via_asset_id: 'm1', via_asset_name: 'PAR-SQL-01',
      via_assets: [{ id: 'm1', name: 'PAR-SQL-01', reference: 'AST-1' }, { id: 'm2', name: 'PAR-SQL-02', reference: 'AST-2' }],
    };
    renderSection([ROWS[0], cluster]);
    const table = await screen.findByRole('table', { name: `${K}.title` });
    const rows = [...table.querySelectorAll('tbody tr')] as HTMLElement[];
    expect(rows).toHaveLength(2);
    expect(within(rows[1]).getByRole('link', { name: 'PAR-SQL-01' }).getAttribute('href')).toBe('/it/assets/AST-1');
    expect(within(rows[1]).getByRole('link', { name: 'PAR-SQL-02' }).getAttribute('href')).toBe('/it/assets/AST-2');
    expect(rows[1].querySelector('[aria-description="PAR-SQL-01, PAR-SQL-02"]')).toBeTruthy();
  });

  it('leaves the Via column out when every technology is installed', async () => {
    renderSection([ROWS[0]]);
    const table = await screen.findByRole('table', { name: `${K}.title` });
    expect(within(table).queryByText(`${K}.columns.via`)).toBeNull();
  });

  it('removes an installed technology and never a carried one', async () => {
    renderSection();
    await screen.findByRole('table', { name: `${K}.title` });
    expect(screen.queryByRole('button', { name: `${K}.remove(name=vSphere)` })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: `${K}.remove(name=SQL Server)` }));
    expect(mocked.delete).toHaveBeenCalledWith('/assets/asset-1/technologies/l-1');
  });

  it('adds a technology then one of its versions', async () => {
    renderSection();
    await screen.findByRole('table', { name: `${K}.title` });
    fireEvent.click(screen.getByText(`${K}.add`));
    fireEvent.click(await waitFor(() => picker().getByText('Tomcat')));
    fireEvent.click(await waitFor(() => picker().getByText('9.0')));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/assets/asset-1/technologies', { technology_id: 'tomcat', technology_version_id: 't9' }));
  });

  it('adds a technology with a version created from the label typed', async () => {
    renderSection();
    await screen.findByRole('table', { name: `${K}.title` });
    fireEvent.click(screen.getByText(`${K}.add`));
    fireEvent.click(await waitFor(() => picker().getByText('Tomcat')));
    const field = await waitFor(() => picker().getByPlaceholderText('workspace.technology.versionPicker.placeholder'));
    await waitFor(() => picker().getByText('10.1'));
    fireEvent.change(field, { target: { value: '11.0' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/assets/asset-1/technologies', { technology_id: 'tomcat', version_label: '11.0' }));
  });

  it('takes the section title of the page around it', async () => {
    mocked.get.mockImplementation(async () => ({ data: { items: ROWS } }) as never);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={createAppTheme('light')}>
          <MemoryRouter>
            <AssetTechnologiesSection assetId="asset-1" canManage heading={(title) => <span data-testid="page-title">{title}</span>} />
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>,
    );
    expect((await screen.findByTestId('page-title')).textContent).toBe(`${K}.title`);
    expect(screen.getByRole('region', { name: `${K}.title` })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: `${K}.title` })).toBeNull();
  });

  it('folds the platform underneath under one closed line, out of the count, and opens it in the table', async () => {
    const platform: AssetTechnologyRow = {
      ...ROWS[2], technology_id: 'esxi-host', technology_name: 'ESXi host', technology_reference: 'TEC-9',
      via_asset_id: 'h1', via_asset_name: 'ESX-HOST', through_host: true,
    };
    renderSection([...ROWS, platform]);
    const table = await screen.findByRole('table', { name: `${K}.title` });
    const fold = within(table).getByRole('button', { name: `${K}.platform(count=1)` });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(within(table).queryByText('TEC-9')).toBeNull();
    expect(within(screen.getByRole('region', { name: `${K}.title` })).getByText('3')).toBeTruthy();
    fireEvent.click(fold);
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    const rows = [...table.querySelectorAll('tbody tr')] as HTMLElement[];
    expect(rows.map((tr) => tr.querySelector('td')?.textContent)).toEqual(['TEC-3', 'TEC-4', 'TEC-1', `${K}.platform(count=1)`, 'TEC-9']);
    expect(within(rows[4]).getByText('ESX-HOST')).toBeTruthy();
  });

  it('keeps the empty line and adds the folded line when only the platform underneath reaches the asset', async () => {
    renderSection([{ ...ROWS[2], through_host: true }]);
    expect(await screen.findByText(`${K}.empty`)).toBeTruthy();
    const table = screen.getByRole('table', { name: `${K}.title` });
    expect(table.querySelector('thead')).toBeNull();
    expect(within(table).queryByText('TEC-1')).toBeNull();
    fireEvent.click(within(table).getByRole('button', { name: `${K}.platform(count=1)` }));
    expect(table.querySelector('thead')).toBeTruthy();
    expect(within(table).getByText('TEC-1')).toBeTruthy();
  });

  it('is one line when the server carries nothing, with no add for a reader', async () => {
    renderSection([], false);
    expect(await screen.findByText(`${K}.empty`)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText(`${K}.add`)).toBeNull();
  });

  it('says asset when nothing is recorded on a machine that is not a server', async () => {
    renderSection([], false, false);
    expect(await screen.findByText(`${K}.emptyAsset`)).toBeTruthy();
  });

  it('edits the version of an installed row from the pencil and skips carried rows', async () => {
    renderSection();
    await screen.findByRole('table', { name: `${K}.title` });
    expect(screen.queryByRole('button', { name: `${K}.editNamed(name=vSphere)` })).toBeNull();
    expect(screen.queryByRole('button', { name: `${K}.setAsOperatingSystem` })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: `${K}.editNamed(name=ESXi)` }));
    fireEvent.click(await waitFor(() => picker().getByText('9.0')));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/technologies/esxi/assets/l-2', { technology_version_id: 't9' }));
  });

  it('hides Edit for a reader', async () => {
    renderSection(ROWS, false);
    await screen.findByRole('table', { name: `${K}.title` });
    expect(screen.queryByRole('button', { name: `${K}.editNamed(name=SQL Server)` })).toBeNull();
    expect(screen.queryByRole('button', { name: `${K}.remove(name=SQL Server)` })).toBeNull();
  });

  it('changes the version of an installed row and colours it with the support dates', async () => {
    renderSection();
    const version = await screen.findByRole('button', { name: `${K}.changeVersion(name=SQL Server)` });
    expect(version.getAttribute('aria-description')).toContain('workspace.asset.technical.standardSupportEnds(date=');
    expect(version.getAttribute('aria-description')).toContain('workspace.asset.technical.extendedSupportEnds(date=');
    fireEvent.click(version);
    fireEvent.click(await waitFor(() => picker().getByText('9.0')));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/technologies/sql/assets/l-1', { technology_version_id: 't9' }));
  });

  it('shows the exact number beside the version, and saves the one typed', async () => {
    renderSection([{ ...ROWS[0], installed_version: '15.0.4430' }, ROWS[1]]);
    const version = await screen.findByRole('button', { name: `${K}.changeVersion(name=SQL Server)` });
    expect(version.textContent).toBe('2019 15.0.4430');
    expect(version.getAttribute('aria-description')).toMatch(/^15\.0\.4430 · 2019 · /);
    // Nothing more when nobody gave a number.
    expect(screen.getByRole('button', { name: `${K}.changeVersion(name=ESXi)` }).textContent).toBe('8.0');
    fireEvent.click(version);
    const field = picker().getByLabelText('workspace.technology.versionPicker.exact');
    fireEvent.change(field, { target: { value: '15.0.4445' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/technologies/sql/assets/l-1', { installed_version: '15.0.4445' }));
  });

  it('keeps a long version label in the cell title and gives the column room for a common one', async () => {
    renderSection([
      {
        kind: 'installed', removable: true, link_id: 'l-long', technology_id: 'sql', technology_name: 'SQL Server', technology_reference: 'TEC-3',
        family: 'database', technology_version_id: 'vlong', version_label: '16.99-c2check', via_asset_id: null, via_asset_name: null,
        standard_support_end: '2029-01-09',
      },
      {
        kind: 'installed', removable: true, link_id: 'l-win', technology_id: 'win', technology_name: 'Windows Server', technology_reference: 'TEC-8',
        family: 'operating_system', technology_version_id: 'v2019', version_label: '2019 (1809)', via_asset_id: null, via_asset_name: null,
      },
    ]);
    const table = await screen.findByRole('table', { name: `${K}.title` });
    const long = within(table).getByText(/^16\.99-c2check/);
    expect(long.getAttribute('aria-description')).toMatch(/^16\.99-c2check · /);
    expect(long.textContent).toBe('16.99-c2check');
    expect(within(table).getByText('2019 (1809)').textContent).toBe('2019 (1809)');
    expect(table.querySelectorAll('col')[3].style.width).toBe('148px');
  });

  describe('popover anchor', () => {
    const innerWidth = window.innerWidth;
    let restoreWidth: () => void = () => undefined;
    const addBox = { left: 280, top: 80, width: 160, height: 32 };
    const rowBox = { left: 900, top: 200, width: 32, height: 32 };

    beforeEach(() => {
      window.innerWidth = 1280;
      restoreWidth = stubPopoverPaperWidth();
    });

    afterEach(() => {
      window.innerWidth = innerWidth;
      restoreWidth();
    });

    it('opens the version picker under the Add button, on its left edge', async () => {
      renderSection();
      await screen.findByRole('table', { name: `${K}.title` });
      const button = screen.getByText(`${K}.add`).closest('button') as HTMLButtonElement;
      placeAnchor(button, addBox);
      fireEvent.click(button);
      fireEvent.click(await waitFor(() => picker().getByText('Tomcat')));
      await waitFor(() => picker().getByPlaceholderText('workspace.technology.versionPicker.placeholder'));
      expectAnchoredLeft({ left: 280, bottom: 112 });
    });

    it('keeps the version picker right-aligned on a row', async () => {
      renderSection();
      const button = await screen.findByRole('button', { name: `${K}.changeVersion(name=SQL Server)` });
      placeAnchor(button, rowBox);
      fireEvent.click(button);
      expect(await waitFor(() => picker().getByText('9.0'))).toBeTruthy();
      expectAnchoredRight(932, 300);
    });
  });
});
