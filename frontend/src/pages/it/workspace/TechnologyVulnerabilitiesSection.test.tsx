import '../../../i18n';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../../api';
import { createAppTheme } from '../../../config/ThemeContext';
import TechnologyVulnerabilitiesSection, { readAgainAfter, type TechnologyVulnerabilityVersion } from './TechnologyVulnerabilitiesSection';
import { filterModelFromSearch } from '../VulnerabilitiesPage';

vi.mock('../../../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const navigate = vi.hoisted(() => vi.fn());
const features = vi.hoisted(() => ({ vulnerabilityFeed: true }));
vi.mock('../../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features } }) }));
vi.mock('react-router-dom', async (importOriginal) => ({ ...(await importOriginal<any>()), useNavigate: () => navigate }));

const getMock = vi.mocked(api.get);
const postMock = vi.mocked(api.post);

const version = (over: Partial<TechnologyVulnerabilityVersion>): TechnologyVulnerabilityVersion => ({
  version_id: 'v-1', label: '10.1', alerts: true, installed: true, servers: 4,
  open: { critical: 2, high: 0, medium: 1, low: 0, none: 0, unknown: 0 }, total: 3, cves: 5, ...over,
});

const summary = (over: Record<string, unknown> = {}) => ({
  technology: { id: 'tech-1', name: 'Tomcat', reference: 'TEC-7' },
  technology_alerts: true,
  versions_excluded: 1,
  versions_included: 2,
  collecting: false,
  products: [],
  search: 'searched',
  to_review: 4,
  cves: 6,
  versions: [
    version({}),
    version({ version_id: 'v-2', label: '9.0', alerts: false, servers: 1, open: { critical: 0, high: 1, medium: 0, low: 0, none: 0, unknown: 0 }, total: 1, cves: 1 }),
    version({ version_id: null, label: null, alerts: true, servers: 0, open: { critical: 0, high: 0, medium: 0, low: 0, none: 0, unknown: 0 }, total: 0, cves: 2 }),
  ],
  ...over,
});

function renderSection(canEdit: boolean, path = '/it/technologies/TEC-7/vulnerabilities', mode: 'light' | 'dark' = 'dark') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider theme={createAppTheme(mode)}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}><TechnologyVulnerabilitiesSection technologyId="tech-1" canEdit={canEdit} /></MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

describe('TechnologyVulnerabilitiesSection', () => {
  beforeEach(() => {
    window.localStorage.clear();
    getMock.mockReset();
    postMock.mockReset();
    navigate.mockReset();
    features.vulnerabilityFeed = true;
    getMock.mockResolvedValue({ data: summary() } as any);
  });

  it('summarizes the versions, with the CVE to review by severity in fixed columns and a link to the page', async () => {
    renderSection(false);
    const table = await screen.findByRole('table', { name: 'Vulnerabilities' });
    expect(getMock).toHaveBeenCalledWith('/technologies/tech-1/vulnerabilities/summary');
    expect(screen.getByRole('region', { name: 'Vulnerabilities' }).textContent).toMatch(/^Vulnerabilities4/);
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent))
      .toEqual(['Version', 'Servers', 'Critical', 'High', 'Medium', 'Low', 'Not rated', 'Total', '']);
    const rows = within(table).getAllByRole('row').slice(1);
    // A zero is a tertiary dot; Total is the sum of the columns.
    expect(rows.map((row) => row.textContent)).toEqual([
      '10.142·1··3See',
      '9.0Excluded from alerts1·1···1See',
      'Version not recorded (potentially concerned)0·····0See',
    ]);
    // Every number column is right-aligned, its figures in tabular numbers.
    const cells = Array.from(rows[0].querySelectorAll('td'));
    expect(cells.slice(1, 8).every((td) => td.classList.contains('r'))).toBe(true);
    expect(getComputedStyle(cells[7].firstElementChild as HTMLElement).fontWeight).toBe('500');
    expect(getComputedStyle(cells[1].firstElementChild as HTMLElement).fontVariantNumeric).toBe('tabular-nums');
    // Critical in orange (dark mode), the same color as the Vulnerabilities page; Medium stays neutral.
    expect(getComputedStyle(cells[2].firstElementChild as HTMLElement).color).toBe('rgb(240, 168, 48)');
    expect(getComputedStyle(cells[4].firstElementChild as HTMLElement).color).not.toBe('rgb(240, 168, 48)');
    expect(getComputedStyle(cells[3].firstElementChild as HTMLElement).color).toBe('rgb(129, 136, 149)');
    // Each severity header carries its dot, and a hint that it counts the CVE to review.
    const critical = within(table).getByRole('columnheader', { name: 'Critical' });
    expect(critical.querySelector('[data-severity="critical"]')).toBeTruthy();
    fireEvent.mouseOver(critical.querySelector('[data-severity]') as HTMLElement);
    expect((await screen.findByRole('tooltip')).textContent).toBe('Critical: CVE still to review.');
    const links = within(table).getAllByRole('link', { name: 'See' });
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/it/vulnerabilities?technology=TEC-7&version=10.1',
      '/it/vulnerabilities?technology=TEC-7&version=9.0&alerts=all',
      // Every CVE of the unknown version is reviewed: the page opens on every state.
      '/it/vulnerabilities?technology=TEC-7&version=none&alerts=all&state=all',
    ]);
    expect(screen.getByRole('link', { name: 'See everything on the Vulnerabilities page' }).getAttribute('href'))
      .toBe('/it/vulnerabilities?technology=TEC-7&alerts=all&state=all');
    expect(screen.queryByTestId('vulnerabilities-unused-title')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Change' })).toBeNull();
  });

  it('says apart what the lines keep out of the alerts, with its own link', async () => {
    getMock.mockResolvedValue({
      data: summary({
        technology_alerts: false, system_alerts: 'when_known', to_review: 16, excluded: 6599, cves: 6615,
        versions: [version({ label: '2022', servers: 2, open: { critical: 0, high: 8, medium: 8, low: 0, none: 0, unknown: 0 }, total: 16, cves: 6615 })],
      }),
    } as any);
    renderSection(false);
    const table = await screen.findByRole('table', { name: 'Vulnerabilities' });
    expect(within(table).getAllByRole('row')[1].textContent).toBe('20222·88··16See');
    expect(screen.getByRole('link', { name: '6,599 vulnerabilities excluded from alerts' }).getAttribute('href'))
      .toBe('/it/vulnerabilities?technology=TEC-7&alerts=excluded');
    expect(within(table).getByRole('link', { name: 'See' }).getAttribute('href')).toBe('/it/vulnerabilities?technology=TEC-7&version=2022');
    expect(screen.getByRole('region', { name: 'Vulnerabilities' }).textContent).toMatch(/^Vulnerabilities16/);
  });

  it('counts a CVE rated None with Low, and one with no severity yet as Not rated', async () => {
    getMock.mockResolvedValue({
      data: summary({
        versions: [version({ open: { critical: 0, high: 1, medium: 0, low: 1, none: 1, unknown: 2 }, total: 5 })],
      }),
    } as any);
    renderSection(false);
    const table = await screen.findByRole('table', { name: 'Vulnerabilities' });
    const row = within(table).getAllByRole('row')[1];
    expect(row.textContent).toBe('10.14·1·225See');
  });

  it('opens See on every state when the only CVE to review has no severity yet, or on To review', async () => {
    getMock.mockResolvedValue({
      data: summary({
        versions: [
          version({ open: { critical: 0, high: 0, medium: 0, low: 0, none: 0, unknown: 1 }, total: 1, cves: 3 }),
          version({ version_id: 'v-2', label: '9.0', open: { critical: 0, high: 0, medium: 0, low: 0, none: 0, unknown: 0 }, total: 0, cves: 3 }),
        ],
      }),
    } as any);
    renderSection(false);
    const table = await screen.findByRole('table', { name: 'Vulnerabilities' });
    expect(within(table).getAllByRole('link', { name: 'See' }).map((link) => link.getAttribute('href'))).toEqual([
      '/it/vulnerabilities?technology=TEC-7&version=10.1',
      '/it/vulnerabilities?technology=TEC-7&version=9.0&alerts=all&state=all',
    ]);
    // The page reads `state`: absent is To review, `all` drops the state filter.
    const [toReview, every] = within(table).getAllByRole('link', { name: 'See' }).map((link) => link.getAttribute('href')!.split('?')[1]);
    expect(filterModelFromSearch(`?${toReview}`).state).toEqual({ filterType: 'set', values: ['to_review'] });
    expect(filterModelFromSearch(`?${every}`).state).toBeUndefined();
    const all = screen.getByRole('link', { name: 'See everything on the Vulnerabilities page' }).getAttribute('href')!.split('?')[1];
    expect(filterModelFromSearch(`?${all}`).state).toBeUndefined();
  });

  it('marks a version whose missing exact number may settle some of its vulnerabilities, and opens where it is filled in', async () => {
    getMock.mockResolvedValue({ data: summary({ versions: [
      version({ may_be_fixed: 1, without_number: { on: 'assets', names: ['SRV-A', 'SRV-B', 'SRV-C'], total: 4 } }),
      version({ version_id: 'v-2', label: '9.0', may_be_fixed: 2, without_number: { on: 'applications', names: ['Portal'], total: 1 } }),
      version({ version_id: 'v-3', label: '8.5', may_be_fixed: 0, without_number: null }),
    ] }) } as any);
    renderSection(false);
    const table = await screen.findByRole('table', { name: 'Vulnerabilities' });
    expect(Array.from(table.querySelectorAll('[data-exact-number]')).map((mark) => mark.getAttribute('aria-label'))).toEqual([
      '1 may already be fixed: enter the exact number\nSRV-A, SRV-B, SRV-C and 1 more',
      '2 may already be fixed: enter the exact number\nPortal',
    ]);
    expect(within(table).getByRole('link', { name: '10.1' })).toHaveAttribute('href', '/it/technologies/TEC-7/servers');
    expect(within(table).getByRole('link', { name: '9.0' })).toHaveAttribute('href', '/it/technologies/TEC-7/applications');
    expect(within(table).queryByRole('link', { name: '8.5' })).toBeNull();
  });

  it('dims a version that stays out of the alerts', async () => {
    renderSection(false);
    const table = await screen.findByRole('table', { name: 'Vulnerabilities' });
    const body = within(table).getAllByRole('row').slice(1);
    const versionCell = (rowEl: HTMLElement) => rowEl.querySelectorAll('td')[0];
    expect(getComputedStyle(versionCell(body[1])).color).toBe('rgb(129, 136, 149)');
    expect(getComputedStyle(versionCell(body[0])).color).not.toBe('rgb(129, 136, 149)');
  });

  it('says the technology is excluded from alerts when no version stays included', async () => {
    getMock.mockResolvedValue({
      data: summary({ technology_alerts: false, versions_included: 0, versions_excluded: 2, versions: [version({ alerts: false })] }),
    } as any);
    renderSection(true, '/it/technologies/TEC-7/vulnerabilities?q=tom&sort=name');
    const change = await screen.findByRole('link', { name: 'Change' });
    expect(change.parentElement?.textContent).toContain('Excluded from alerts');
    expect(change.getAttribute('href')).toBe('/it/technologies/TEC-7/overview?q=tom&sort=name#technology-versions');
  });

  it('gives a reader the line without the link to the settings', async () => {
    getMock.mockResolvedValue({
      data: summary({ technology_alerts: false, versions_included: 0, versions_excluded: 2, cves: 1, versions: [version({ alerts: true })] }),
    } as any);
    renderSection(false);
    expect(await screen.findByText('Excluded from alerts')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Change' })).toBeNull();
  });

  it('names the versions that stay included when the technology is excluded', async () => {
    getMock.mockResolvedValue({
      data: summary({ technology_alerts: false, versions_included: 2, versions_excluded: 3 }),
    } as any);
    renderSection(true);
    expect(await screen.findByText('Excluded from alerts, except 2 versions')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Change' })).toBeTruthy();
  });

  it('says which servers of an operating system nobody decided on are in alerts', async () => {
    getMock.mockResolvedValue({
      data: summary({ technology_alerts: false, system_alerts: 'when_known', versions_included: 1, versions_excluded: 3 }),
    } as any);
    renderSection(true);
    expect(await screen.findByText('In alerts for the servers whose exact version is known')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Change' })).toBeTruthy();
  });

  it('names the versions excluded when the technology stays included', async () => {
    getMock.mockResolvedValue({
      data: summary({ technology_alerts: true, versions_included: 4, versions_excluded: 1, excluded: 5 }),
    } as any);
    renderSection(true);
    expect(await screen.findByText('1 version excluded from alerts')).toBeTruthy();
    // That version counts its own vulnerabilities, on its line.
    expect(screen.queryByText('5 vulnerabilities excluded from alerts')).toBeNull();
    expect(screen.getByRole('link', { name: 'Change' })).toBeTruthy();
  });

  it('matches the technology again for a member, from the title line', async () => {
    postMock.mockResolvedValue({ data: { ok: true, added: 2, updated: 0, removed: 1, unmatched: 0 } } as any);
    renderSection(true);
    await screen.findByRole('table', { name: 'Vulnerabilities' });
    const titleLine = screen.getByRole('heading', { name: 'Vulnerabilities' }).parentElement!.parentElement as HTMLElement;
    fireEvent.click(within(titleLine).getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/technologies/tech-1/vulnerabilities/rematch'));
    expect((await within(titleLine).findByRole('status')).textContent).toBe('Matched again: 2 new, 1 removed.');
    await waitFor(() => expect(getMock).toHaveBeenCalledTimes(2));
  });

  it('renders nothing and reads nothing while the feed is off', () => {
    features.vulnerabilityFeed = false;
    const { container } = renderSection(true);
    expect(container.textContent).toBe('');
    expect(getMock).not.toHaveBeenCalled();
  });

  it('says in one line that the search is under way while a product is being collected', async () => {
    getMock.mockResolvedValue({
      data: summary({ collecting: true, search: 'collecting', products: [{ product: 'a:apache:tomcat', status: 'pending' }], versions: [], to_review: 0, cves: 0 }),
    } as any);
    renderSection(true);
    expect(await screen.findByText('Searching for vulnerabilities…')).toBeTruthy();
    expect(screen.queryByText('No known vulnerability concerns this software.')).toBeNull();
    expect(screen.queryByRole('link', { name: 'See everything on the Vulnerabilities page' })).toBeNull();
  });

  it('says the search could not be completed when the product collection failed', async () => {
    getMock.mockResolvedValue({
      data: summary({ collecting: false, search: 'failed', products: [{ product: 'a:apache:tomcat', status: 'failed' }], versions: [], to_review: 0, cves: 0 }),
    } as any);
    renderSection(true);
    expect((await screen.findByTestId('technology-vulnerabilities-failed')).textContent).toBe('The search for vulnerabilities could not be completed.');
    expect(screen.queryByText('No known vulnerability concerns this software.')).toBeNull();
    expect(screen.queryByText('Searching for vulnerabilities…')).toBeNull();
  });

  it('keeps searching when one product is still pending and another has failed', async () => {
    getMock.mockResolvedValue({
      data: summary({
        collecting: true,
        search: 'collecting',
        products: [{ product: 'a:apache:tomcat', status: 'pending' }, { product: 'a:apache:httpd', status: 'failed' }],
        versions: [],
        to_review: 0, cves: 0,
      }),
    } as any);
    renderSection(true);
    expect(await screen.findByText('Searching for vulnerabilities…')).toBeTruthy();
    expect(screen.queryByTestId('technology-vulnerabilities-failed')).toBeNull();
  });

  it('says in one line that nothing concerns the technology', async () => {
    getMock.mockResolvedValue({ data: summary({ versions: [], to_review: 0, cves: 0 }) } as any);
    renderSection(true);
    expect(await screen.findByText('No known vulnerability concerns this software.')).toBeTruthy();
  });

  it.each([
    ['unused', 'No server or application uses this software yet.'],
    ['no_version', 'Vulnerabilities are looked up by version, and this software has none yet.'],
    ['no_identifier', 'No vulnerability can be looked up: this software has no identifier.'],
    ['collecting', 'Searching for vulnerabilities…'],
    ['failed', 'The search for vulnerabilities could not be completed.'],
    ['cve_org_not_read', 'The CVE.org feed has not been read yet.'],
    ['retired', 'Retired software: vulnerabilities are not looked up.'],
  ])('says why and never "none known" when the search state is %s', async (search, sentence) => {
    const zero = { critical: 0, high: 0, medium: 0, low: 0, none: 0, unknown: 0 };
    getMock.mockResolvedValue({
      data: summary({ search, to_review: 0, cves: 0, versions: [version({ open: zero, total: 0, cves: 0 })] }),
    } as any);
    renderSection(false);
    expect(await screen.findByText(sentence)).toBeTruthy();
    expect(screen.queryByText('No known vulnerability concerns this software.')).toBeNull();
    // No line of dots and no "0" next to the title: both would read as "none".
    expect(screen.queryByRole('table', { name: 'Vulnerabilities' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Vulnerabilities' }).textContent).not.toMatch(/^Vulnerabilities0/);
    expect(screen.queryByRole('link', { name: 'Add one' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'See everything on the Vulnerabilities page' })).toBeNull();
  });

  it('gives a member the way to add the missing identifier', async () => {
    getMock.mockResolvedValue({ data: summary({ search: 'no_identifier', to_review: 0, cves: 0, versions: [] }) } as any);
    renderSection(true, '/it/technologies/TEC-7/vulnerabilities?sort=name');
    const link = await screen.findByRole('link', { name: 'Add one' });
    expect(link.getAttribute('href')).toBe('/it/technologies/TEC-7/vulnerabilities?sort=name#vulnerability-identifiers');
  });

  it('says what is read again after a change of the record', () => {
    expect([{ cpe_products: [] }, { cve_names: null }, { name: 'x' }].map((patch) => readAgainAfter(patch, 'vulnerabilities'))).toEqual([true, true, false]);
    expect([readAgainAfter({ name: 'x' }, 'technology-catalog-suggestion'), readAgainAfter({ name: 'x' }, 'contracts')]).toEqual([true, false]);
  });

  it('says it searches, and reads again, until the comparison that follows a change is done', async () => {
    getMock.mockResolvedValueOnce({ data: summary({ search: 'searched', pending: true, to_review: 0, cves: 0, versions: [] }) } as any)
      .mockResolvedValue({ data: summary({ search: 'searched', pending: false, to_review: 0, cves: 0, versions: [] }) } as any);
    renderSection(true);
    expect((await screen.findByRole('status')).textContent).toBe('Searching for vulnerabilities…');
    expect(screen.queryByText('No known vulnerability concerns this software.')).toBeNull();
    await waitFor(() => expect(screen.queryByText('Searching for vulnerabilities…')).toBeNull(), { timeout: 4_000 });
    expect(getMock.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('gives a member the way to add the missing version', async () => {
    getMock.mockResolvedValue({ data: summary({ search: 'no_version', to_review: 0, cves: 0, versions: [] }) } as any);
    renderSection(true, '/it/technologies/TEC-7/vulnerabilities?sort=name');
    const link = await screen.findByRole('link', { name: 'Add a version' });
    expect(link.getAttribute('href')).toBe('/it/technologies/TEC-7/overview?sort=name#technology-versions');
    fireEvent.click(screen.getByRole('button', { name: 'Suggest versions' }));
    expect(await screen.findByRole('dialog', { name: 'Suggest versions' })).toBeTruthy();
  });

  it('says how many published CVE name a technology without a version', async () => {
    getMock.mockResolvedValue({ data: summary({ search: 'no_version', published_cves: 7, cves: 0, versions: [] }) } as any);
    renderSection(true, '/it/technologies/TEC-7/vulnerabilities');
    expect(await screen.findByText('7 published vulnerabilities name this software. Record a version to know which ones concern you.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add a version' })).toBeTruthy();
    // Not a count of vulnerabilities to review.
    expect(screen.getByRole('region', { name: 'Vulnerabilities' }).textContent).not.toMatch(/^Vulnerabilities7/);
  });

  it('keeps the lines already found while the search is not complete', async () => {
    getMock.mockResolvedValue({ data: summary({ search: 'failed' }) } as any);
    renderSection(true);
    expect(await screen.findByRole('table', { name: 'Vulnerabilities' })).toBeTruthy();
    expect(screen.getByTestId('technology-vulnerabilities-failed')).toBeTruthy();
  });

  it('keeps the line of a version whose vulnerabilities are all reviewed while the search is not complete', async () => {
    getMock.mockResolvedValue({
      data: summary({
        search: 'failed', to_review: 0, cves: 2,
        versions: [version({ open: { critical: 0, high: 0, medium: 0, low: 0, none: 0, unknown: 0 }, total: 0, cves: 2 })],
      }),
    } as any);
    renderSection(false);
    const table = await screen.findByRole('table', { name: 'Vulnerabilities' });
    expect(within(table).getByRole('link', { name: 'See' }).getAttribute('href')).toContain('version=10.1&alerts=all&state=all');
    // No "0" next to the title: the search did not end.
    expect(screen.getByRole('region', { name: 'Vulnerabilities' }).textContent).not.toMatch(/^Vulnerabilities0/);
  });

  it('shows dots and no See for an installed version with no vulnerability', async () => {
    getMock.mockResolvedValue({
      data: summary({
        cves: 3,
        versions: [version({
          version_id: 'v-empty', label: '8.0', servers: 2,
          open: { critical: 0, high: 0, medium: 0, low: 0, none: 0, unknown: 0 }, total: 0, cves: 0,
        })],
      }),
    } as any);
    renderSection(false);
    const table = await screen.findByRole('table', { name: 'Vulnerabilities' });
    const row = within(table).getAllByRole('row')[1];
    expect(row.textContent).toBe('8.02·····0');
    expect(within(row).queryByRole('link', { name: 'See' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Vulnerabilities' }).textContent).toMatch(/^Vulnerabilities4/);
    expect(screen.queryByTestId('vulnerabilities-unused-title')).toBeNull();
  });

  const zero = { critical: 0, high: 0, medium: 0, low: 0, none: 0, unknown: 0 };
  const unusedVersion = (version_id: string, label: string) => version({ version_id, label, installed: false, servers: 0, open: zero, total: 0, cves: 0 });
  const answers = (data: unknown, published: unknown) => getMock.mockImplementation(async (url: string) => (
    url.endsWith('/published') ? { data: published } : { data }
  ) as any);

  it('lists the versions nothing uses under their own title, with their published CVE', async () => {
    answers(
      summary({ cves: 4, versions: [version({}), unusedVersion('v-11', '11.0'), unusedVersion('v-12', '12.0')] }),
      { versions: [
        { version_id: 'v-12', label: '12.0', open: zero, total: 0 },
        { version_id: 'v-11', label: '11.0', open: { ...zero, high: 3 }, total: 3 },
      ] },
    );
    renderSection(false);
    await screen.findByTestId('vulnerabilities-unused-title');
    const table = screen.getByRole('table', { name: 'Vulnerabilities' });
    expect(within(table).getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual([
      '10.142·1··3See', 'Versions nothing uses', '12.0·····0', '11.0·3···3',
    ]);
    expect(getMock).toHaveBeenCalledWith('/technologies/tech-1/vulnerabilities/published');
  });

  it('folds the versions nothing uses, keeps the choice, and does not read them while folded', async () => {
    window.localStorage.clear();
    answers(
      summary({ cves: 4, versions: [version({}), unusedVersion('v-11', '11.0')] }),
      { versions: [{ version_id: 'v-11', label: '11.0', open: { ...zero, high: 3 }, total: 3 }] },
    );
    const texts = () => within(screen.getByRole('table', { name: 'Vulnerabilities' })).getAllByRole('row').slice(1).map((row) => row.textContent);
    renderSection(false);
    const title = await screen.findByRole('button', { name: 'Versions nothing uses' });
    expect(title).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(title);
    expect(texts()).toEqual(['10.142·1··3See', 'Versions nothing uses']);
    cleanup();
    getMock.mockClear();
    renderSection(false);
    const kept = await screen.findByRole('button', { name: 'Versions nothing uses' });
    expect(kept).toHaveAttribute('aria-expanded', 'false');
    expect(getMock).not.toHaveBeenCalledWith('/technologies/tech-1/vulnerabilities/published');
    fireEvent.click(kept);
    await waitFor(() => expect(texts()).toHaveLength(3));
    window.localStorage.clear();
  });

  it('shows the published CVE of an unused technology under the sentence that nothing uses it', async () => {
    answers(
      summary({ search: 'unused', to_review: 0, cves: 0, versions: [unusedVersion('v-12', '12.0')] }),
      { versions: [{ version_id: 'v-12', label: '12.0', open: { ...zero, critical: 2 }, total: 2 }] },
    );
    renderSection(false);
    expect(await screen.findByText('No server or application uses this software yet.')).toBeTruthy();
    await screen.findByTestId('vulnerabilities-unused-title');
    expect(screen.queryByRole('link', { name: 'See' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'See everything on the Vulnerabilities page' })).toBeNull();
  });

  it('keeps only the unused versions with a CVE while the search is not complete', async () => {
    answers(
      summary({ search: 'failed', to_review: 0, cves: 0, versions: [unusedVersion('v-12', '12.0'), unusedVersion('v-11', '11.0')] }),
      { versions: [
        { version_id: 'v-12', label: '12.0', open: zero, total: 0 },
        { version_id: 'v-11', label: '11.0', open: { ...zero, low: 1 }, total: 1 },
      ] },
    );
    renderSection(false);
    await screen.findByTestId('vulnerabilities-unused-title');
    const table = screen.getByRole('table', { name: 'Vulnerabilities' });
    expect(within(table).getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual(['Versions nothing uses', '11.0···1·1']);
  });

  it('does not read published CVE without an identifier, or with every version in use', async () => {
    getMock.mockResolvedValue({ data: summary({ search: 'no_identifier', to_review: 0, cves: 0, versions: [unusedVersion('v-12', '12.0')] }) } as any);
    renderSection(false);
    expect(await screen.findByText('No vulnerability can be looked up: this software has no identifier.')).toBeTruthy();
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it('says the published CVE are being read', async () => {
    getMock.mockImplementation((url: string) => (url.endsWith('/published')
      ? new Promise(() => undefined)
      : Promise.resolve({ data: summary({ versions: [version({}), unusedVersion('v-11', '11.0')] }) })) as any);
    renderSection(false);
    expect(await screen.findByText('Reading published vulnerabilities…')).toBeTruthy();
    expect(screen.queryByTestId('vulnerabilities-unused-title')).toBeNull();
  });

  const hintOf = async (name: string) => {
    const header = await screen.findByRole('columnheader', { name });
    fireEvent.mouseOver(header.querySelector('[data-severity]') as HTMLElement);
    return (await screen.findByRole('tooltip')).textContent;
  };

  it('says on the headers that the versions nothing uses count every published CVE', async () => {
    answers(
      summary({ search: 'unused', to_review: 0, cves: 0, versions: [unusedVersion('v-12', '12.0')] }),
      { versions: [{ version_id: 'v-12', label: '12.0', open: { ...zero, critical: 2 }, total: 2 }] },
    );
    renderSection(false);
    await screen.findByTestId('vulnerabilities-unused-title');
    expect(await hintOf('Critical')).toBe('Critical: published CVE, for information.');
  });

  it('says both on the headers when versions in use and unused ones share them', async () => {
    answers(
      summary({ versions: [version({}), unusedVersion('v-12', '12.0')] }),
      { versions: [{ version_id: 'v-12', label: '12.0', open: { ...zero, critical: 2 }, total: 2 }] },
    );
    renderSection(false);
    await screen.findByTestId('vulnerabilities-unused-title');
    expect(await hintOf('Critical'))
      .toBe('Critical: CVE still to review on a version in use, every published CVE on a version nothing uses.');
  });
});
