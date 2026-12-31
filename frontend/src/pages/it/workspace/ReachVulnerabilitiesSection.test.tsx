import '../../../i18n';
import i18n from '../../../i18n';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import { RelationsSection } from '../../../components/workspace/RelationsTable';
import ReachVulnerabilitiesSection, {
  REACH_VULNERABILITIES_ANCHOR,
  REACH_VULNERABILITIES_POLL_MS,
  reachVulnerabilitiesRefetchMs,
  type ReachPackageRow,
  type ReachVulnerabilities,
  type ReachVulnerabilityRow,
} from './ReachVulnerabilitiesSection';
import type { PackageCheck } from '../vulnerabilities/linuxPackages';

vi.mock('react-router-dom', async (importOriginal) => ({ ...(await importOriginal<any>()), useNavigate: () => vi.fn() }));

const row = (over: Partial<ReachVulnerabilityRow>): ReachVulnerabilityRow => ({
  technology: { id: 'tech-1', name: 'Tomcat', reference: 'TEC-7' },
  version_id: 'v-1',
  label: '9.0.80',
  open: { critical: 1, high: 2, medium: 0, low: 1, none: 2, unknown: 0 },
  total: 6,
  severe: 3,
  exploited_severe: 1,
  ...over,
});

function renderSection(props: Partial<React.ComponentProps<typeof ReachVulnerabilitiesSection>> & { data: ReachVulnerabilities }, mode: 'light' | 'dark' = 'light') {
  return render(
    <ThemeProvider theme={createAppTheme(mode)}>
      <MemoryRouter>
        <ReachVulnerabilitiesSection kind="asset" subjectReference="AST-12" {...props} />
      </MemoryRouter>
    </ThemeProvider>,
  );
}

describe('ReachVulnerabilitiesSection', () => {
  it('puts the lines of the software an application is apart from those of its technologies, and can show them alone', () => {
    const software = { state: 'tracked', software: { id: 'soft-1' } } as React.ComponentProps<typeof ReachVulnerabilitiesSection>['software'];
    const data: ReachVulnerabilities = {
      rows: [row({ servers: [{ id: 's', name: 'APP-SRV' }] }), row({ technology: { id: 'soft-1', name: 'PaperCut MF', reference: null }, label: '22.0', total: 1, servers: [{ id: 's', name: 'APP-SRV' }] })],
      totals: { open: 7, severe: 4, exploited_severe: 1 },
    };
    const view = renderSection({ kind: 'application', subjectReference: 'APP-1', software, data });
    const own = screen.getByRole('table', { name: 'Of the application' });
    expect(within(own).getAllByRole('row')[1].textContent).toMatch(/^22\.0APP-SRV/);
    expect(within(own).getByRole('link', { name: 'See' }).getAttribute('href')).toBe('/it/vulnerabilities?application=APP-1&technology=soft-1');
    const technologies = screen.getByRole('table', { name: 'Vulnerabilities' });
    expect(within(technologies).queryByText('PaperCut MF')).toBeNull();
    expect(within(technologies).getByText('Tomcat')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'The application only' }));
    expect(screen.queryByRole('table', { name: 'Vulnerabilities' })).toBeNull();
    expect(screen.getByRole('table', { name: 'Of the application' })).toBeInTheDocument();
    view.unmount();
    // Nothing known on either side, then an application nobody publishes about.
    const empty = { rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 } };
    renderSection({ kind: 'application', software, data: empty }).unmount();
    renderSection({ kind: 'application', software: { state: 'in_house', software: null }, data: empty });
    expect(screen.getByText('None to track.')).toBeInTheDocument();
    expect(screen.getByText('None to review.')).toBeInTheDocument();
  });

  it('says that nothing can be searched on an application software without an identifier, and leads to them', () => {
    const software = { state: 'tracked', software: { id: 'soft-1', cpe_products: [], cve_names: [] } } as unknown as React.ComponentProps<typeof ReachVulnerabilitiesSection>['software'];
    const data = { rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 } };
    const reader = renderSection({ kind: 'application', software, data });
    expect(screen.getByText('No vulnerability can be looked up: this software has no identifier.')).toBeInTheDocument();
    expect(screen.queryByText('No known vulnerability for the versions in service.')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Add one' })).toBeNull();
    reader.unmount();
    renderSection({ kind: 'application', software, data, canEdit: true });
    expect(screen.getByRole('link', { name: 'Add one' }).getAttribute('href')).toBe('/#vulnerability-identifiers');
  });

  it('shows one line per technology and version, None counted with Low, and links to the filtered page', () => {
    const { container } = renderSection({
      data: {
        rows: [row({}), row({ technology: { id: 'tech-2', name: 'OpenSSL', reference: 'TEC-9' }, version_id: null, label: null, open: { critical: 0, high: 0, medium: 1, low: 0, none: 0, unknown: 1 }, total: 2, severe: 0, exploited_severe: 0 })],
        totals: { open: 8, severe: 3, exploited_severe: 1 },
      },
    }, 'dark');
    const anchor = container.querySelector(`#${REACH_VULNERABILITIES_ANCHOR}`);
    // The anchor is the section itself.
    expect(anchor).toBe(screen.getByRole('region', { name: 'Vulnerabilities' }));
    expect(getComputedStyle(anchor as HTMLElement).scrollMarginTop).toBe('16px');
    const table = screen.getByRole('table', { name: 'Vulnerabilities' });
    // Abbreviated severity headers, the full name for screen readers and in the tooltip.
    const headers = within(table).getAllByRole('columnheader');
    expect(headers.map((th) => th.querySelector('[data-short]')?.textContent ?? th.textContent))
      .toEqual(['Software', 'Version', 'Crit.', 'High', 'Med.', 'Low', 'N/R', 'Total', '']);
    for (const name of ['Critical', 'High', 'Medium', 'Low', 'Not rated']) {
      expect(within(table).getByRole('columnheader', { name })).toBeTruthy();
    }
    const rows = within(table).getAllByRole('row').slice(1);
    // Low shows low + none (1 + 2); a zero is a quiet dot.
    expect(rows[0].textContent).toBe('Tomcat9.0.8012·3·6See');
    expect(rows[1].textContent).toBe('OpenSSLVersion not recorded (potentially concerned)··1·12See');
    expect(within(rows[0]).getByRole('link', { name: 'See' }).getAttribute('href')).toBe('/it/vulnerabilities?asset=AST-12&technology=TEC-7');
    // The count next to the title: distinct CVE to review.
    expect(screen.getByRole('region', { name: 'Vulnerabilities' }).textContent).toMatch(/^Vulnerabilities8/);
    // It opens the Vulnerabilities page filtered on the record.
    const count = screen.getByRole('link', { name: 'See the 8 vulnerabilities to review on the Vulnerabilities page' });
    expect(count.textContent).toBe('8');
    expect(count.getAttribute('href')).toBe('/it/vulnerabilities?asset=AST-12');
    expect(screen.queryByTestId('reach-indirect')).toBeNull();
  });

  it('names the software of an application by the application, and filters the page on the software', () => {
    renderSection({
      data: {
        rows: [row({ technology: { id: 'tech-9', kind: 'application', name: 'Grafana Enterprise', reference: null }, software_of: [{ id: 'a-4', reference: 'APP-4', name: 'Grafana' }] })],
        totals: { open: 6, severe: 3, exploited_severe: 1 },
      },
    });
    const line = within(screen.getByRole('table', { name: 'Vulnerabilities' })).getAllByRole('row')[1];
    expect(line.textContent).toMatch(/^Grafana9/);
    expect(within(line).getByRole('link', { name: 'See' }).getAttribute('href')).toBe('/it/vulnerabilities?asset=AST-12&technology=tech-9');
  });

  it('names the servers of an application, or says the line is only declared with the reminder', () => {
    const onRecordOnServer = vi.fn();
    renderSection({
      kind: 'application',
      subjectReference: 'APP-3',
      onRecordOnServer,
      data: {
        rows: [
          row({ servers: [{ id: 's-1', name: 'SRV-WEB-01' }, { id: 's-2', name: 'SRV-WEB-02' }], declared: true }),
          row({ technology: { id: 'tech-2', name: 'PostgreSQL', reference: 'TEC-4' }, servers: [], declared: true }),
        ],
        totals: { open: 6, severe: 3, exploited_severe: 1 },
      },
    });
    const table = screen.getByRole('table', { name: 'Vulnerabilities' });
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toContain('Servers');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0].textContent).toContain('SRV-WEB-01, SRV-WEB-02');
    expect(rows[1].textContent).toContain('Declared');
    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Record on a server' }));
    expect(onRecordOnServer).toHaveBeenCalledWith(expect.objectContaining({ technology: expect.objectContaining({ id: 'tech-2' }) }), expect.anything());
    expect(within(rows[1]).getByRole('link', { name: 'See' }).getAttribute('href')).toBe('/it/vulnerabilities?application=APP-3&technology=TEC-4');
  });

  it('shows "Declared" alone without the record action', () => {
    renderSection({ kind: 'application', subjectReference: 'APP-3', data: { rows: [row({ servers: [], declared: true })], totals: { open: 6, severe: 3, exploited_severe: 1 } } });
    // It leads to the technologies of the application, where the link is taken off.
    expect(screen.getByRole('link', { name: 'Declared' }).getAttribute('href')).toBe('/it/applications/APP-3/operations');
    expect(screen.queryByRole('button', { name: 'Record on a server' })).toBeNull();
  });

  it('leads nowhere from the software of the application itself, which is taken off in its own section', () => {
    const own = row({ technology: { id: 'sw-1', name: 'Adobe Acrobat', reference: null, kind: 'application' }, servers: [], declared: true });
    renderSection({ kind: 'application', subjectReference: 'APP-3', data: { rows: [own], totals: { open: 6, severe: 3, exploited_severe: 1 } } });
    expect(screen.getByText('Declared')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Declared' })).toBeNull();
  });

  it('lists apart, under its own title, what a cluster\'s members carry', () => {
    renderSection({
      data: {
        rows: [],
        indirect: [row({ technology: { id: 'tech-3', name: 'VMware ESXi', reference: 'TEC-2' }, via: { id: 'a-9', name: 'PAR-ESX-01', reference: 'AST-9' } })],
        totals: { open: 0, severe: 0, exploited_severe: 0 },
      },
    });
    expect(screen.queryByText('No vulnerability to review on this asset.')).toBeNull();
    const part = screen.getByTestId('reach-indirect');
    expect(part.textContent).toContain('On its members');
    const indirect = within(part).getByRole('table', { name: 'On its members' });
    const line = within(indirect).getAllByRole('row')[1];
    expect(line.textContent).toContain('PAR-ESX-01');
    expect(line.textContent).not.toContain('through');
    expect(within(line).getByRole('link', { name: 'See' }).getAttribute('href')).toBe('/it/vulnerabilities?asset=AST-9&technology=TEC-2');
    // No count next to the title: nothing counts.
    expect(screen.getByRole('region', { name: 'Vulnerabilities' }).querySelector('h2')?.nextSibling).toBeNull();
  });

  it('names every asset that carries an indirect line, once, each a link to its page', () => {
    renderSection({
      data: {
        rows: [],
        indirect: [row({
          technology: { id: 'tech-3', name: 'Microsoft SQL Server Enterprise Edition with a very long name', reference: 'TEC-2' },
          via: { id: 'a-1', name: 'PAR-SQL-01', reference: 'AST-1' },
          via_assets: [{ id: 'a-1', name: 'PAR-SQL-01', reference: 'AST-1' }, { id: 'a-2', name: 'PAR-SQL-02', reference: 'AST-2' }],
        })],
        totals: { open: 0, severe: 0, exploited_severe: 0 },
      },
    });
    const indirect = within(screen.getByTestId('reach-indirect')).getByRole('table', { name: 'On its members' });
    const lines = within(indirect).getAllByRole('row').slice(1);
    expect(lines).toHaveLength(1);
    expect(within(lines[0]).getByRole('link', { name: 'PAR-SQL-01' }).getAttribute('href')).toBe('/it/assets/AST-1');
    expect(within(lines[0]).getByRole('link', { name: 'PAR-SQL-02' }).getAttribute('href')).toBe('/it/assets/AST-2');
    expect(lines[0].querySelector('[aria-description="PAR-SQL-01, PAR-SQL-02"]')).toBeTruthy();
    // A long technology name is cut by the ellipsis, whole on hover; the counts keep their fixed room.
    expect(lines[0].querySelector('[aria-description="Microsoft SQL Server Enterprise Edition with a very long name"]')).toBeTruthy();
    expect(lines[0].querySelector('td.w')?.textContent).toBe('9.0.80');
  });

  it('folds the platform underneath of a VM under one closed line, with the usual empty line', () => {
    renderSection({
      data: {
        rows: [],
        indirect: [row({ technology: { id: 'tech-3', name: 'VMware ESXi', reference: 'TEC-2' }, via: { id: 'a-9', name: 'PAR-ESX-01', reference: 'AST-9' }, through_host: true })],
        totals: { open: 0, severe: 0, exploited_severe: 0 },
      },
    });
    expect(screen.getByText('No vulnerability to review on this asset.')).toBeTruthy();
    // No "On its members" part, no other text: the folded line only.
    expect(screen.queryByTestId('reach-indirect')).toBeNull();
    const part = screen.getByTestId('reach-platform');
    const fold = within(part).getByRole('button', { name: 'Underlying platform (1)' });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(part.textContent).toBe('Underlying platform (1)');
    fireEvent.click(fold);
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    const table = within(part).getByRole('table');
    expect(within(table).getAllByRole('columnheader').length).toBeGreaterThan(0);
    const line = within(table).getAllByRole('row').find((tr) => tr.textContent?.includes('VMware ESXi'))!;
    expect(line.textContent).toContain('PAR-ESX-01');
    expect(screen.getByRole('region', { name: 'Vulnerabilities' }).querySelector('h2')?.nextSibling).toBeNull();
  });

  it('folds the platform underneath of a cluster under the lines its members carry', () => {
    renderSection({
      data: {
        rows: [],
        indirect: [
          row({ via: { id: 'm-1', name: 'NODE-A', reference: 'AST-1' }, through_host: false }),
          row({ technology: { id: 'tech-3', name: 'VMware ESXi', reference: 'TEC-2' }, via: { id: 'a-9', name: 'PAR-ESX-01', reference: 'AST-9' }, through_host: true }),
        ],
        totals: { open: 0, severe: 0, exploited_severe: 0 },
        member_totals: { open: 6, severe: 3, exploited_severe: 1 },
      },
    });
    const indirect = within(screen.getByTestId('reach-indirect')).getByRole('table', { name: 'On its members' });
    const before = within(indirect).getAllByRole('row').slice(1);
    expect(before.map((tr) => tr.textContent?.includes('Tomcat'))).toEqual([true, false]);
    expect(before[1].textContent).toBe('Underlying platform (1)');
    fireEvent.click(within(indirect).getByRole('button', { name: 'Underlying platform (1)' }));
    expect(within(indirect).getAllByRole('row').slice(1).map((tr) => tr.textContent?.includes('VMware ESXi'))).toEqual([false, false, true]);
    expect(screen.queryByTestId('reach-platform')).toBeNull();
    expect(screen.getByTestId('reach-vulnerabilities-count').textContent).toBe('6');
  });

  it('counts a cluster on its members too: the count after the title follows member_totals', () => {
    renderSection({
      data: { rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 }, member_totals: { open: 9, severe: 4, exploited_severe: 1 } },
    });
    expect(screen.getByTestId('reach-vulnerabilities-count').textContent).toBe('9');
  });

  it('fits a record page with its properties panel open: no horizontal scroll, long cells wrap', () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(700);
    try {
      renderSection({
        kind: 'application',
        subjectReference: 'APP-42',
        onRecordOnServer: vi.fn(),
        data: {
          rows: [row({ label: null, servers: [], declared: true })],
          totals: { open: 6, severe: 3, exploited_severe: 1 },
        },
      });
      const table = screen.getByRole('table', { name: 'Vulnerabilities' });
      // The table needs no width beyond its frame: no horizontal bar.
      expect(table.style.minWidth).toBe('');
      const cells = within(table).getAllByRole('row')[1].querySelectorAll('td');
      for (const index of [0, 1, 2]) {
        const style = getComputedStyle(cells[index]);
        expect(style.textOverflow).not.toBe('ellipsis');
        expect(style.whiteSpace).toBe('normal');
      }
      // "Record on a server" sits on its own line, under "Declared".
      expect(getComputedStyle(cells[2].querySelector('[data-declared]')!).flexDirection).toBe('column');
      // The severity headers show the abbreviation; the name stays for screen readers.
      expect(within(table).getAllByRole('columnheader', { name: 'Critical' })).toHaveLength(1);
    } finally {
      width.mockRestore();
    }
  });

  it('hides the severity names of the compact headers in a 1px box', () => {
    renderSection({ data: { rows: [row({})], totals: { open: 6, severe: 3, exploited_severe: 1 } } });
    const header = screen.getAllByRole('columnheader').find((cell) => cell.querySelector('[data-severity="critical"]'))!;
    const label = Array.from(header.querySelectorAll('span')).find((span) => span.textContent === 'Critical' && span.children.length === 0)!;
    const style = getComputedStyle(label);
    // A label as wide as the record would give the whole page a horizontal bar.
    expect(style.position).toBe('absolute');
    expect(style.width).toBe('1px');
    expect(style.height).toBe('1px');
    expect(style.overflow).toBe('hidden');
    expect(style.margin).toBe('-1px');
  });

  it('gives the compact severity columns room for a four-digit count', () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(700);
    try {
      renderSection({ data: { rows: [row({ open: { critical: 2617, high: 0, medium: 0, low: 0, none: 0, unknown: 0 }, total: 2617 })], totals: null } });
      const table = screen.getByRole('table', { name: 'Vulnerabilities' });
      const headers = within(table).getAllByRole('columnheader');
      const cols = table.querySelectorAll('col');
      const severityIndexes = headers.map((cell, index) => (cell.querySelector('[data-severity]') ? index : -1)).filter((index) => index >= 0);
      expect(severityIndexes).toHaveLength(5);
      for (const index of severityIndexes) expect((cols[index] as HTMLElement).style.width).toBe('52px');
      expect(within(table).getAllByRole('row')[1].querySelectorAll('td')[severityIndexes[0]].textContent).toBe('2,617');
    } finally {
      width.mockRestore();
    }
  });

  it('keeps the version whole and wraps it on spaces, in an application table of 680px', () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(680);
    try {
      renderSection({
        kind: 'application',
        subjectReference: 'APP-42',
        data: { rows: [row({ label: null, servers: [{ id: 's-1', name: 'srv-app-01' }] })], totals: { open: 6, severe: 3, exploited_severe: 1 } },
      });
      const table = screen.getByRole('table', { name: 'Vulnerabilities' });
      expect(table.style.minWidth).toBe('');
      const headers = within(table).getAllByRole('columnheader');
      const versionIndex = headers.findIndex((cell) => cell.textContent === 'Version');
      // "(möglicherweise" is 102px wide in 13px, plus the 8px cell padding.
      expect(parseInt((table.querySelectorAll('col')[versionIndex] as HTMLElement).style.width, 10)).toBeGreaterThanOrEqual(110);
      const text = within(table).getByText('Version not recorded (potentially concerned)');
      const style = getComputedStyle(text);
      expect(style.overflowWrap).toBe('normal');
      expect(style.wordBreak).toBe('normal');
    } finally {
      width.mockRestore();
    }
  });

  it('lines up with a sibling section: both share one parent', () => {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter>
          <div>
            <RelationsSection title="Technologies"><span>None</span></RelationsSection>
            <ReachVulnerabilitiesSection kind="application" subjectReference="APP-1" data={{ rows: [], totals: null }} />
          </div>
        </MemoryRouter>
      </ThemeProvider>,
    );
    const technologies = screen.getByRole('region', { name: 'Technologies' });
    const vulnerabilities = screen.getByRole('region', { name: 'Vulnerabilities' });
    expect(vulnerabilities.id).toBe(REACH_VULNERABILITIES_ANCHOR);
    expect(vulnerabilities.parentElement).toBe(technologies.parentElement);
  });

  it('fits the indirect table in 680px, the Via column giving up room like Servers', () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(680);
    try {
      renderSection({
        data: {
          rows: [],
          indirect: [row({ via: { id: 'a-9', name: 'PAR-ESX-01', reference: 'AST-9' } })],
          totals: { open: 0, severe: 0, exploited_severe: 0 },
        },
      });
      const table = screen.getByRole('table', { name: 'On its members' });
      // Below the default 96px floor the table needs no width of its own: no horizontal bar.
      expect(table.style.minWidth).toBe('');
      expect(getComputedStyle(table).minWidth).not.toMatch(/px$/);
      const headers = within(table).getAllByRole('columnheader');
      const viaIndex = headers.findIndex((cell) => cell.textContent === 'Asset');
      expect(parseInt((table.querySelectorAll('col')[viaIndex] as HTMLElement).style.width, 10)).toBe(72);
    } finally {
      width.mockRestore();
    }
  });

  it('fits an application table of 680px with whole abbreviations, in every language, without a horizontal bar', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(680);
    const expected: Record<string, string[]> = {
      en: ['Crit.', 'High', 'Med.', 'Low', 'N/R'],
      fr: ['Crit.', 'Élev.', 'Moy.', 'Faible', 'N. éval.'],
      de: ['Krit.', 'Hoch', 'Mittel', 'Niedrig', 'N. bew.'],
      es: ['Crít.', 'Alta', 'Media', 'Baja', 'S. eval.'],
    };
    try {
      for (const [language, labels] of Object.entries(expected)) {
        await i18n.changeLanguage(language);
        const { unmount } = renderSection({
          kind: 'application',
          subjectReference: 'APP-42',
          data: { rows: [row({ servers: [{ id: 's-1', name: 'srv-app-01' }] })], totals: { open: 6, severe: 3, exploited_severe: 1 } },
        });
        const table = screen.getByRole('table');
        expect(Array.from(table.querySelectorAll('[data-short]')).map((span) => span.textContent)).toEqual(labels);
        // Every column with a width keeps its own: nothing goes below its floor, the frame does not scroll.
        expect(getComputedStyle(table).minWidth).not.toMatch(/px$/);
        const cols = Array.from(table.querySelectorAll('col')).map((col) => (col as HTMLElement).style.width);
        expect(cols.filter((w) => w === '52px')).toHaveLength(5);
        unmount();
      }
    } finally {
      await i18n.changeLanguage('en');
      width.mockRestore();
    }
  });

  const pack = (name: string, over: Partial<ReachPackageRow> = {}): ReachPackageRow => ({
    id: name, package: { release: 'Ubuntu 24.04', name, packages: [name], kernel: false, reasons: [], reserved: null },
    installed_version: '1.0-1', target_version: '1.0-3', open: { total: 6, exploited: 1, severe: 4 }, closed: { total: 6, exploited: 1, severe: 4 }, to_confirm: 0, ...over,
  });
  const CHECK: PackageCheck = {
    state: 'examined', release: 'Ubuntu 24.04', packages: 712, unrecognised: 12, unrecognised_names: ['docker-ce', 'grafana'], unfixed: 57, unfixed_kernel: 41,
    kernel: { known: false, name: 'linux-image-6.8.0-31-generic', version: '6.8.0-31.31' },
  };

  it('lists the packages of a server to update, the first ones before a fold, and what was examined', () => {
    const rows = [
      pack('openssl', { package: { ...pack('openssl').package, reasons: ['several_fixes'], reserved: { total: 2, exploited: 0, severe: 1, version: '1.0-3+esm1' } }, to_confirm: 3 }),
      ...Array.from({ length: 17 }, (_, index) => pack(`package-${index}`)),
    ];
    renderSection({ data: { rows: [], packages: rows, package_check: CHECK, totals: { open: 90, severe: 40, exploited_severe: 2 } } });
    const table = screen.getByRole('table', { name: 'Linux packages to update' });
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Package', 'Installed', 'To do', 'Exploited', 'Crit. or high', 'Closed', 'To confirm']);
    expect(within(within(table).getAllByRole('row')[1]).getAllByRole('cell').map((td) => td.textContent)).toEqual(['openssl', '1.0-1', '1.0-3', '1', '4', '6', '3']);
    // Exploited, critical and high in orange, as in the table of the software above it.
    expect(within(within(table).getAllByRole('row')[1]).getAllByRole('cell').map((td) => !!td.querySelector('[data-attention]'))).toEqual([false, false, false, true, true, false, false]);
    expect(within(table).getByRole('link', { name: 'openssl' })).toHaveAttribute('href', '/it/vulnerabilities?view=updates&asset=AST-12&q=openssl');
    expect(within(table).queryByText('package-16')).toBeNull();
    fireEvent.click(within(table).getByText('3 more packages'));
    expect(within(table).getByText('package-16')).toBeInTheDocument();
    // The count leads where the packages are.
    expect(screen.getByTestId('reach-vulnerabilities-count')).toHaveAttribute('href', '/it/vulnerabilities?view=updates&asset=AST-12');
    const check = screen.getByTestId('reach-package-check');
    for (const text of ['Ubuntu 24.04 · 700 packages examined', '12 not recognised', '98 known vulnerabilities with no published fix, or not assessed yet, of which 41 in the kernel', 'the newest one installed is examined (6.8.0-31.31)']) expect(check).toHaveTextContent(text);
    expect(within(check).getByRole('img', { name: /do not cover these packages, or not in these versions: docker-ce, grafana and 10 more/ })).toBeInTheDocument();
    expect(screen.queryByText('No vulnerability to review on this asset.')).toBeNull();
  });

  it('asks for a restart when the kernel that corrects it is installed, and says why a kernel is not examined', () => {
    const kernel = pack('linux-hwe-6.14', { target_version: '7.0.0-34.34~24.04.1', package: { ...pack('linux-hwe-6.14').package, kernel: true, reasons: ['restart'] } });
    renderSection({ data: { rows: [], packages: [kernel], package_check: CHECK, totals: { open: 6, severe: 4, exploited_severe: 1 } } });
    const cells = within(within(screen.getByRole('table', { name: 'Linux packages to update' })).getAllByRole('row')[1]).getAllByRole('cell');
    expect(cells[2]).toHaveTextContent(/^Restart$/);
    expect(cells[2].querySelector('[aria-description]')).toHaveAttribute('aria-description', 'Kernel 7.0.0-34.34~24.04.1, or a later one, is installed: restart to run it.');
    cleanup();
    for (const [missing, text] of [['not_listed', /6\.8\.0-31-generic not examined: the inventory does not list its package/], ['not_read', /its advisories are to be read/], ['not_published', /publishes almost nothing about its kernel/], ['foreign', /not one of the distribution's/]] as const) {
      const { unmount } = renderSection({ data: { rows: [], packages: [], totals: null, package_check: { ...CHECK, kernel: { known: true, name: '6.8.0-31-generic', version: null, missing } } } });
      expect(screen.getByTestId('reach-package-check')).toHaveTextContent(text);
      unmount();
    }
  });

  it('says that nothing was searched on a server without a technology, or whose technologies have no identifier', () => {
    const none = { rows: [], packages: [], totals: { open: 0, severe: 0, exploited_severe: 0 } };
    for (const [not_searched, text] of [['no_technology', 'No technology is recorded on this asset: no vulnerability was searched.'], ['no_identifier', 'The technologies of this asset have no identifier: no vulnerability was searched.'], ['retired', 'The technologies of this asset are retired: no vulnerability was searched.']] as const) {
      const { unmount } = renderSection({ data: { ...none, not_searched } });
      expect(screen.getByText(text)).toBeInTheDocument();
      expect(screen.queryByText('No vulnerability to review on this asset.')).toBeNull();
      unmount();
    }
    // The packages were examined: the line is true.
    renderSection({ data: { ...none, not_searched: 'no_technology', package_check: { ...CHECK, unrecognised: 0, unrecognised_names: [] } } });
    expect(screen.queryByText(/no vulnerability was searched/)).toBeNull();
  });

  it('never says that nothing is to review on a server whose packages are not examined', () => {
    const none = { rows: [], packages: [], totals: { open: 0, severe: 0, exploited_severe: 0 } };
    const NOTHING = 'No vulnerability to review on this asset.';
    for (const [state, text] of [['not_examined', /this version of Kadratis does not cover SUSE 15/], ['partial', /only part of the packages/], ['not_read', /advisories still to be read \(SUSE 15\)/]] as const) {
      const { unmount } = renderSection({ data: { ...none, package_check: { ...CHECK, state, release: 'SUSE 15' } } });
      expect(screen.getByRole('status')).toHaveTextContent(text);
      expect(screen.queryByText(NOTHING)).toBeNull();
      unmount();
    }
    const unnamed = renderSection({ data: { ...none, package_check: { ...CHECK, state: 'not_examined', release: null } } });
    expect(screen.getByRole('status')).toHaveTextContent('the inventory does not name the Linux distribution of this server.');
    unnamed.unmount();
    const { unmount } = renderSection({ data: { ...none, package_check: { ...CHECK, state: 'not_examined', reason: 'incomplete_advisories', release: 'SUSE Linux Enterprise Server 16' } } });
    expect(screen.getByRole('status')).toHaveTextContent('(OSV) do not have every update published for SUSE Linux Enterprise Server 16.');
    expect(screen.queryByText(NOTHING)).toBeNull();
    unmount();
    const off = renderSection({ data: { ...none, package_check: { ...CHECK, state: 'not_examined', reason: 'turned_off', release: 'Ubuntu 24.04' } } });
    expect(screen.getByRole('status')).toHaveTextContent('Packages not examined: the Linux packages source is turned off, on the External feeds page.');
    expect(screen.queryByText(NOTHING)).toBeNull();
    off.unmount();
    // Examined, and up to date: Red Hat publishes only what it fixed, which the line says.
    renderSection({ data: { ...none, package_check: { ...CHECK, release: 'Red Hat Enterprise Linux 9', unrecognised: 0, unrecognised_names: [], unfixed: null, unfixed_kernel: null, kernel: { known: true, name: 'kernel', version: null } } } });
    expect(screen.getByText(NOTHING)).toBeInTheDocument();
    expect(screen.getByTestId('reach-package-check')).toHaveTextContent('only fixed vulnerabilities are published by this distribution');
    expect(screen.getByTestId('reach-package-check')).toHaveTextContent('Kernel not examined');
  });

  it('names the servers of a package on an application, and counts them beyond two', () => {
    const servers = ['web-01', 'web-02', 'web-03'].map((name) => ({ id: name, name }));
    renderSection({ kind: 'application', subjectReference: 'APP-2', data: { rows: [], packages: [pack('curl', { servers: servers.slice(0, 2) }), pack('openssl', { servers })], package_check: null, totals: { open: 6, severe: 4, exploited_severe: 1 } } });
    const cells = within(screen.getByRole('table', { name: 'Linux packages to update' })).getAllByRole('row').slice(1).map((tr) => within(tr).getAllByRole('cell')[3].textContent);
    expect(cells).toEqual(['web-01, web-02', '3 servers']);
  });

  it('counts the vulnerabilities without a fix that the kernel alone has', () => {
    renderSection({ data: { rows: [], packages: [], package_check: { ...CHECK, unfixed: 0, unfixed_kernel: 41 }, totals: { open: 0, severe: 0, exploited_severe: 0 } } });
    expect(screen.getByTestId('reach-package-check')).toHaveTextContent('41 known vulnerabilities with no published fix, or not assessed yet, of which 41 in the kernel');
  });

  it('says why a package has no version to install: to confirm, or a subscription', () => {
    const none = (name: string, release: string, reason: 'reserved' | 'to_confirm', reasons: string[] = []) => pack(name, { target_version: null, reason, to_confirm: reasons.length, package: { ...pack(name).package, release, reasons } });
    renderSection({ data: { rows: [], packages: [none('bsdutils', 'Debian 12', 'to_confirm', ['source_version']), none('tomcat9', 'Ubuntu 24.04', 'reserved'), none('openssl-3', 'SUSE Linux Enterprise Server 15 SP6', 'reserved')], totals: { open: 6, severe: 4, exploited_severe: 1 } } });
    const targets = within(screen.getByRole('table', { name: 'Linux packages to update' })).getAllByRole('row').slice(1).map((tr) => within(tr).getAllByRole('cell')[2]);
    expect(targets.map((one) => one.textContent)).toEqual(['To confirm', 'Fixed by Ubuntu Pro only', 'Fixed by SUSE LTSS only']);
    fireEvent.mouseOver(within(targets[0]).getByText('To confirm'));
    return expect(screen.findByRole('tooltip')).resolves.toHaveTextContent('The installed version does not say which source version it was built from.');
  });

  it('names the images of a package on an application without servers, with their tags', () => {
    const image = (id: string, version: string) => ({ id, name: 'registry.example.com/app/postgres', version });
    renderSection({ kind: 'application', subjectReference: 'APP-2', data: { rows: [], packages: [pack('openssl', { id: 'p-1', servers: [], containers: [image('c-1', '15')] }), pack('openssl', { id: 'p-2', servers: [], containers: [image('c-2', '16')] })], totals: { open: 6, severe: 4, exploited_severe: 1 } } });
    const table = screen.getByRole('table', { name: 'Linux packages to update' });
    expect(within(table).getByRole('columnheader', { name: 'Containers' })).toBeInTheDocument();
    expect(within(table).getAllByRole('row').slice(1).map((tr) => within(tr).getAllByRole('cell')[3].textContent)).toEqual(['postgres:15', 'postgres:16']);
  });

  it('says what was not verified on the record, each part opening its list on the page', () => {
    const none = { total: 0, items: [] };
    const some = (total: number) => ({ total, items: [] });
    const data = { rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 }, not_verified: { software: some(2), search_failed: some(0), applications_to_identify: none, servers_without_system: some(1), windows_servers: some(1), linux_servers: none, containers: some(1), devices: { ...none, cves: 0, exploited: 0 } } } as ReachVulnerabilities;
    const show = (one: ReachVulnerabilities) => render(<MemoryRouter><ReachVulnerabilitiesSection data={one} kind="asset" subjectReference="AST-1" /></MemoryRouter>);
    const { unmount } = show(data);
    // The containers are listed on their application, each with its reason.
    expect(screen.getByTestId('not-verified')).toHaveTextContent(/^Not verified: 2 software products without an identifier · 1 Windows server without a patch level · 1 server without an operating system$/);
    expect(within(screen.getByTestId('not-verified')).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['software', 'servers'].map((kind) => `/it/vulnerabilities?view=updates&asset=AST-1&unverified=${kind}`));
    unmount();
    show({ ...data, not_verified: { software: none, search_failed: none, applications_to_identify: none, servers_without_system: none, windows_servers: none, linux_servers: none, containers: some(1), devices: { ...none, cves: 0, exploited: 0 } } });
    expect(screen.queryByTestId('not-verified')).toBeNull();
  });

  it('never says that nothing is to review on a device whose exact version is not known', () => {
    const none = { total: 0, items: [] };
    const nothing = { software: none, search_failed: none, applications_to_identify: none, servers_without_system: none, windows_servers: none, linux_servers: none, containers: none, devices: { ...none, cves: 0, exploited: 0 } };
    const data = { rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 }, not_verified: nothing } as ReachVulnerabilities;
    const show = (one: ReachVulnerabilities) => render(<MemoryRouter><ReachVulnerabilitiesSection data={one} kind="asset" subjectReference="AST-15" /></MemoryRouter>);
    const EMPTY = 'No vulnerability to review on this asset.';
    const first = show(data);
    expect(screen.getByText(EMPTY)).toBeInTheDocument();
    first.unmount();
    const second = show({ ...data, not_verified: { ...nothing, devices: { total: 1, items: [], cves: 118, exploited: 7 } } });
    expect(screen.queryByText(EMPTY)).toBeNull();
    const line = screen.getByRole('link', { name: '1 device without its exact version (7 exploited vulnerabilities possible)' });
    expect(line).toHaveAttribute('href', '/it/vulnerabilities?view=updates&asset=AST-15&unverified=devices');
    second.unmount();
    show({ ...data, not_verified: { ...nothing, windows_servers: { total: 1, items: [] } } });
    expect(screen.queryByText(EMPTY)).toBeNull();
  });

  it('wraps the headers of the packages on two lines rather than cutting them', () => {
    renderSection({ data: { rows: [], packages: [pack('bsdutils', { to_confirm: 1 })], totals: { open: 6, severe: 4, exploited_severe: 1 } } });
    const table = screen.getByRole('table', { name: 'Linux packages to update' });
    for (const name of ['To do', 'Exploited', 'Crit. or high', 'To confirm']) expect(within(table).getByText(name)).toHaveStyle({ whiteSpace: 'normal' });
  });

  it('names the containers of a package beside its servers', () => {
    const containers = [{ id: 'c-1', name: 'nginx', version: '1.27' }, { id: 'c-2', name: 'worker', version: null }];
    const servers = [{ id: 'web-01', name: 'web-01' }];
    renderSection({ kind: 'application', subjectReference: 'APP-2', data: { rows: [], packages: [pack('curl', { servers: [], containers }), pack('openssl', { servers, containers })], totals: { open: 6, severe: 4, exploited_severe: 1 } } });
    const table = screen.getByRole('table', { name: 'Linux packages to update' });
    expect(within(table).getByRole('columnheader', { name: 'Servers and containers' })).toBeInTheDocument();
    expect(within(table).getAllByRole('row').slice(1).map((tr) => within(tr).getAllByRole('cell')[3].textContent)).toEqual(['nginx:1.27, worker', '1 server, 2 containers']);
  });

  it('says in one line that nothing is to review', () => {
    renderSection({ kind: 'application', subjectReference: 'APP-3', data: { rows: [], totals: null } });
    expect(screen.getByText('No vulnerability to review on this application.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByTestId('reach-vulnerabilities-pending')).toBeNull();
  });

  it('counts the vulnerabilities kept out of the alerts and opens the page on them', () => {
    renderSection({ kind: 'application', subjectReference: 'APP-3', data: { rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 }, excluded: 4338 } });
    expect(screen.getByText('No vulnerability to review on this application.')).toBeTruthy();
    const link = screen.getByTestId('reach-vulnerabilities-excluded');
    // Written as the Vulnerabilities page writes its total: the `count` formatter of the language.
    expect(link.textContent).toBe('4,338 vulnerabilities excluded from alerts');
    expect(link.getAttribute('href')).toBe('/it/vulnerabilities?application=APP-3&alerts=excluded');
  });

  it('writes the excluded count with the French thousands separator', async () => {
    await i18n.changeLanguage('fr');
    try {
      renderSection({ kind: 'asset', subjectReference: 'AST-11', data: { rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 }, excluded: 5896 } });
      expect(screen.getByTestId('reach-vulnerabilities-excluded').textContent).toBe('5\u202f896 vulnérabilités exclues des alertes');
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('leaves out the excluded line while the search is in progress', () => {
    renderSection({ data: { rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 }, excluded: 12, pending: true } });
    expect(screen.getByTestId('reach-vulnerabilities-pending')).toBeTruthy();
    expect(screen.queryByTestId('reach-vulnerabilities-excluded')).toBeNull();
  });

  it('says nothing more when no vulnerability is kept out of the alerts', () => {
    renderSection({ data: { rows: [row({})], totals: { open: 6, severe: 3, exploited_severe: 1 }, excluded: 0 } });
    expect(screen.queryByTestId('reach-vulnerabilities-excluded')).toBeNull();
  });

  it('says the search is in progress while a match is pending, and keeps the rows once they are there', () => {
    const { unmount } = renderSection({ data: { rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 }, pending: true } });
    expect(screen.getByTestId('reach-vulnerabilities-pending').textContent).toBe('Searching for vulnerabilities…');
    expect(screen.queryByText('No vulnerability to review on this asset.')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    unmount();

    renderSection({ data: { rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 }, pending: false } });
    expect(screen.getByText('No vulnerability to review on this asset.')).toBeTruthy();
    expect(screen.queryByTestId('reach-vulnerabilities-pending')).toBeNull();
  });

  it('keeps the lines it already has while a match is still pending', () => {
    renderSection({ data: { rows: [row({})], totals: { open: 6, severe: 3, exploited_severe: 1 }, pending: true } });
    expect(screen.getByRole('table', { name: 'Vulnerabilities' }).textContent).toContain('Tomcat');
    expect(screen.queryByTestId('reach-vulnerabilities-pending')).toBeNull();
  });

  it('says the search could not be completed, and keeps searching while it is still pending', () => {
    const { unmount } = renderSection({ data: { rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 }, search_failed: true } });
    expect(screen.getByTestId('reach-vulnerabilities-failed').textContent).toBe('The search for vulnerabilities could not be completed.');
    expect(screen.queryByText('No vulnerability to review on this asset.')).toBeNull();
    expect(screen.queryByTestId('reach-vulnerabilities-pending')).toBeNull();
    unmount();

    renderSection({ data: { rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 }, pending: true, search_failed: true } });
    expect(screen.getByTestId('reach-vulnerabilities-pending').textContent).toBe('Searching for vulnerabilities…');
    expect(screen.queryByTestId('reach-vulnerabilities-failed')).toBeNull();
  });

  it('marks a version whose missing exact number may settle some of its vulnerabilities, and opens where it is filled in', () => {
    const server = (name: string, installed_version: string | null) => ({ id: name, name, installed_version });
    const totals = { open: 6, severe: 3, exploited_severe: 1 };
    const marked = { may_be_fixed: 1, label: '23.4', servers: [server('SRV-KNOWN', '23.4.90.1306'), server('SRV-A', null), server('SRV-B', null)] };
    const show = (over: Partial<ReachVulnerabilityRow>, props: Partial<React.ComponentProps<typeof ReachVulnerabilitiesSection>> = {}) => {
      const view = renderSection({ kind: 'application', subjectReference: 'APP-1', data: { rows: [row({ ...marked, ...over })], totals }, ...props });
      const found = {
        tip: view.container.querySelector('[data-exact-number]')?.getAttribute('aria-label') ?? null,
        page: screen.queryByRole('link', { name: '23.4' })?.getAttribute('href') ?? null,
        total: within(screen.getAllByRole('row')[1]).getAllByRole('cell').slice(-2)[0].textContent,
      };
      view.unmount();
      return found;
    };
    expect(show({})).toEqual({ tip: '1 may already be fixed: enter the exact number\nSRV-A, SRV-B', page: '/it/technologies/TEC-7/servers', total: '6' });
    expect(show({ may_be_fixed: 2, servers: [], declared: true })).toMatchObject({ tip: '2 may already be fixed: enter the exact number', page: '/it/technologies/TEC-7/applications' });
    expect(show({ technology: { id: 'u', kind: 'utility', name: 'Monitor', reference: 'UTI-2' } }).page).toBe('/it/utilities/UTI-2');
    // The versions of an application's own software are on the application itself.
    expect(show({ technology: { id: 's', kind: 'application', name: 'Monitor', reference: null } }).page).toBeNull();
    expect(show({ servers: undefined }, { kind: 'asset', subjectReference: 'AST-12' })).toMatchObject({ tip: '1 may already be fixed: enter the exact number', page: '/it/assets/AST-12/operations' });
    expect(show({ may_be_fixed: 0 })).toMatchObject({ tip: null, page: null });
  });

  it('names the exact numbers of a line in place of its version', () => {
    const totals = { open: 6, severe: 3, exploited_severe: 1 };
    const show = (over: Partial<ReachVulnerabilityRow>) => {
      const view = renderSection({ data: { rows: [row({ label: '2.4', ...over })], totals } });
      const text = screen.getAllByRole('row')[1].textContent ?? '';
      view.unmount();
      return text;
    };
    expect(show({ numbers: { names: ['2.4.52-1ubuntu4.6'], total: 1, unknown: false } })).toContain('2.4.52-1ubuntu4.6');
    expect(show({ numbers: { names: ['2.4.52', '2.4.58'], total: 2, unknown: true } })).toMatch(/2\.4\.52\s*\+ 2/);
    expect(show({ label: '2022', numbers: { names: ['10.0.20348.2000'], total: 1, unknown: false } })).toContain('10.0.20348.2000 (2022)');
    expect(show({ numbers: { names: [], total: 0, unknown: true } })).toContain('2.4');
  });

  it('refetches only while the answer is pending', () => {
    expect(reachVulnerabilitiesRefetchMs(undefined)).toBe(false);
    expect(reachVulnerabilitiesRefetchMs({ rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 } })).toBe(false);
    expect(reachVulnerabilitiesRefetchMs({ rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 }, pending: false })).toBe(false);
    expect(reachVulnerabilitiesRefetchMs({ rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 }, search_failed: true })).toBe(false);
    expect(reachVulnerabilitiesRefetchMs({ rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 }, pending: true, search_failed: true })).toBe(REACH_VULNERABILITIES_POLL_MS);
    expect(reachVulnerabilitiesRefetchMs({ rows: [], totals: { open: 0, severe: 0, exploited_severe: 0 }, pending: true })).toBe(REACH_VULNERABILITIES_POLL_MS);
  });
});
