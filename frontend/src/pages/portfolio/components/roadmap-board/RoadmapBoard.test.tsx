import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../../config/ThemeContext';
import portfolioEn from '../../../../locales/en/portfolio.json';
import RoadmapBoard from './RoadmapBoard';
import type { RoadmapProject, RoadmapResponse, RoadmapScale, RoadmapSelection, RoadmapWho } from './types';

// Keys resolve against the real English bundle (plural forms included), so a key the board uses
// but never added to the locale file surfaces here instead of in the browser.
function resolveKey(key: string): unknown {
  return key.split('.').reduce<any>((node, part) => (node == null ? undefined : node[part]), portfolioEn);
}

const translate = (key: string, opts?: Record<string, unknown>) => {
  const plural = opts?.count != null ? resolveKey(`${key}_${opts.count === 1 ? 'one' : 'other'}`) : undefined;
  const template = typeof plural === 'string' ? plural : resolveKey(key);
  if (typeof template !== 'string') return key;
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(opts?.[name] ?? ''));
};

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: translate, i18n: { language: 'en', resolvedLanguage: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => undefined },
}));

const theme = createAppTheme('light');

const ada: RoadmapWho = { personId: 'u-ada', teamId: 't1', persons: 1 };
const grace: RoadmapWho = { personId: 'u-grace', teamId: 't1', persons: 1 };
const linus: RoadmapWho = { personId: 'u-linus', teamId: 't2', persons: 1 };

function project(key: string, rank: number, over: Partial<RoadmapProject> = {}): RoadmapProject {
  return {
    key, id: key, ref: `PRJ-${rank}`, name: `Project ${rank}`, score: null, started: false, status: 'planned', mode: 'collaborative', blockers: [],
    plannedStart: null, plannedEnd: null, deadline: null, rank,
    start: '2026-12-07', firstWork: '2026-12-07', end: '2026-12-25', partialEnd: null, noDates: false, reason: null,
    parts: [{ who: [ada], start: '2026-12-07', firstWork: '2026-12-07', end: '2026-12-25', waitWeeks: 0, pausedWeeks: 0, waitHolders: [], pauseHolders: [] }],
    heldBy: [], servedFirst: false, deadlineGapWeeks: null, deadlineMissing: [], deadlineLateBecause: [], againstCurrent: { code: 'holds', weeks: 0, who: null },
    ...over,
  };
}

function roadmap(over: Partial<RoadmapResponse> = {}): RoadmapResponse {
  return {
    launch: 'open',
    today: '2026-12-09',
    weekZero: '2026-12-07',
    settings: { maxParallel: 2, allowPause: true, countBusinessEffort: false },
    version: null,
    readsPersons: true,
    projects: [
      project('p-late', 1, {
        plannedStart: '2026-11-02', plannedEnd: '2026-12-18', end: '2027-01-08',
        againstCurrent: { code: 'late', weeks: 3, who: null },
      }),
      project('p-deadline', 2, {
        start: '2026-12-07', firstWork: '2026-12-21', end: '2027-01-08',
        deadline: '2026-12-31', deadlineGapWeeks: 2, servedFirst: true, againstCurrent: { code: 'holds', weeks: -1, who: null },
      }),
      project('hidden-1', 3, { id: null, ref: null, name: null }),
      project('p-solo', 4, {
        mode: 'independent',
        parts: [
          { who: [ada], start: '2026-12-07', firstWork: '2026-12-07', end: '2026-12-18', waitWeeks: 0, pausedWeeks: 0, waitHolders: [], pauseHolders: [] },
          { who: [linus], start: '2026-12-07', firstWork: '2026-12-14', end: '2026-12-25', waitWeeks: 1, pausedWeeks: 0, waitHolders: [], pauseHolders: [] },
        ],
      }),
      project('p-none', 5, { start: null, firstWork: null, end: null, reason: { code: 'no_availability' }, againstCurrent: { code: 'not_scheduled', weeks: null, who: null } }),
    ],
    onHold: [],
    idleTotal: 0, notCounted: { businessDays: 0 },
    missing: { excluded: [], signals: [], withoutCard: [], defaultAvailability: [] },
    capacity: [{ who: ada, daysPerWeek: 2.3 }, { who: grace, daysPerWeek: 2.3 }, { who: linus, daysPerWeek: 4.6 }],
    weeks: [
      { monday: '2026-12-07', load: [{ who: ada, projectKey: 'p-late', days: 2.3 }, { who: linus, projectKey: 'p-solo', days: 1 }] },
      { monday: '2026-12-14', load: [{ who: ada, projectKey: 'p-late', days: 1 }] },
    ],
    teams: [{ id: 't1', name: 'Applications' }, { id: 't2', name: 'Infrastructure' }],
    persons: [
      { id: 'u-ada', firstName: 'Ada', lastName: 'Lovelace', ref: null, teamId: 't1' },
      { id: 'u-grace', firstName: 'Grace', lastName: 'Hopper', ref: null, teamId: 't1' },
      { id: 'u-linus', firstName: 'Linus', lastName: 'Torvalds', ref: null, teamId: 't2' },
    ],
    ...over,
  };
}

function renderBoard(data: RoadmapResponse, props: { scale?: RoadmapScale; selection?: RoadmapSelection; onSelect?: (s: RoadmapSelection) => void } = {}) {
  const onSelect = props.onSelect ?? vi.fn();
  const view = render(
    <ThemeProvider theme={theme}>
      <MemoryRouter>
        <RoadmapBoard roadmap={data} scale={props.scale ?? 'week'} selection={props.selection ?? null} onSelect={onSelect} />
      </MemoryRouter>
    </ThemeProvider>,
  );
  return { ...view, onSelect };
}

// Role queries walk the whole board and time out on it while the tooltip settles: read it directly.
async function openTooltip(): Promise<Element | null> {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  return document.querySelector('[role="tooltip"]');
}

const projectRows = () => within(screen.getByRole('listbox', { name: 'Projects of the roadmap' })).getAllByRole('option');
const bandRows = () => within(screen.getByRole('listbox', { name: 'Load by team and person' })).getAllByRole('option');

describe('RoadmapBoard', () => {
  it('shows the score beside the name, rounded, and none for a hidden project', () => {
    const data = roadmap();
    data.projects[0].score = 43.96;
    data.projects[2].score = null;
    renderBoard(data);
    const rows = projectRows();
    expect(rows[0].querySelector('.rb-score')?.textContent).toBe('44');
    expect(rows[0].getAttribute('aria-label')).toContain('priority 44');
    expect(rows[2].querySelector('.rb-score')?.textContent).toBe('');
  });

  it('draws one row per project, in rank order, the reference leading to the project page', () => {
    renderBoard(roadmap());
    const rows = projectRows();
    expect(rows).toHaveLength(5);
    expect(rows.map((row) => row.getAttribute('data-row'))).toEqual(['p-late', 'p-deadline', 'hidden-1', 'p-solo', 'p-none']);
    expect(within(rows[0]).getByRole('link', { name: 'PRJ-1' })).toHaveAttribute('href', '/portfolio/projects/PRJ-1');
    expect(within(rows[3]).getByText('each on their own')).toBeInTheDocument();
    // Two parts at the same time: one lane each, both in sight and under the pointer.
    const parts = Array.from(rows[3].querySelectorAll<HTMLElement>('.rb-bar'));
    expect(parts).toHaveLength(2);
    expect(new Set(parts.map((bar) => bar.style.top)).size).toBe(2);
    // The tag sits beside the name, which alone gives way.
    expect(within(rows[3]).getByText('each on their own').closest('.rb-name')).toBeNull();
    expect(rows[3].querySelector('.rb-span')).not.toBeNull();
  });

  it('identifies a simulated request without crowding its name or implying its calculated dates are missing', async () => {
    const ref = 'REQ-3';
    const name = 'Cave Climate Digital Twin';
    renderBoard(roadmap({
      launch: 'propose',
      simulatedRequest: { ref, name, effortIt: 35, effortBusiness: 15, targetDeliveryDate: null, unreadable: [] },
      projects: [project(ref, 1, { ref, name, noDates: true }), project('p-none', 2, { noDates: true })],
    }));
    const [request, ordinary] = projectRows();
    expect(request).toHaveAccessibleName(/Simulated request/);
    expect(request).not.toHaveAccessibleName(/no dates/);
    expect(request).not.toHaveTextContent(/Simulated request|no dates/);
    expect(request.querySelector('[title]')).toBeNull();
    fireEvent.mouseOver(within(request).getByRole('link', { name: ref }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Simulated request');
    fireEvent.mouseOver(within(request).getByText(name));
    expect(await within(screen.getByRole('tooltip')).findByText(name + ' · Simulated request')).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(ordinary).toHaveTextContent('no dates');
  });

  it('hatches an end that does not hold and says the gap in text', () => {
    renderBoard(roadmap());
    const late = projectRows()[0];
    expect(late.querySelector('.rb-bar.rb-late')).not.toBeNull();
    expect(within(late).getByText('+3 wk')).toHaveClass('rb-alert');
    expect(late).toHaveAccessibleName(/3 weeks late/);
    expect(late.querySelector('.rb-inforce')).not.toBeNull();
    // No day in its third and fourth weeks, though the answer counts no pause: drawn thin.
    expect(late.querySelectorAll('.rb-bar')).toHaveLength(2);
    expect(late.querySelectorAll('.rb-wait')).toHaveLength(1);
    // A proposal shows the gap without the alert.
    cleanup();
    renderBoard(roadmap({ launch: 'propose' }));
    expect(projectRows().filter((row) => row.querySelector('.rb-late'))).toHaveLength(0);
  });

  it('writes the gap the answer gives, counted from Friday to Friday by the server', () => {
    renderBoard(roadmap({
      projects: [
        // 176 days apart (25.1 weeks), but the last Friday by Thursday 17 December is the 11th: 26 weeks.
        project('p-a', 1, { end: '2027-06-11', plannedEnd: '2026-12-17', againstCurrent: { code: 'late', weeks: 26, who: null } }),
        // Ends Friday 25 December; the end in force, Thursday 31, holds until Friday 25: equal.
        project('p-b', 2, { end: '2026-12-25', plannedEnd: '2026-12-31', againstCurrent: { code: 'holds', weeks: 0, who: null } }),
        project('p-c', 3, { end: '2026-12-25', plannedEnd: '2027-01-29', againstCurrent: { code: 'holds', weeks: -5, who: null } }),
      ],
    }));
    const [a, b, c] = projectRows();
    expect(within(a).getByText('+26 wk')).toBeInTheDocument();
    expect(a).toHaveAccessibleName(/26 weeks late/);
    expect(within(b).getByText('=')).toBeInTheDocument();
    expect(within(c).getByText('−5 wk')).toBeInTheDocument();
  });

  it('fills the diamond of a missed deadline and draws the wait apart from the work', () => {
    renderBoard(roadmap());
    const row = projectRows()[1];
    expect(row.querySelector('.rb-diamond.rb-missed')).not.toBeNull();
    expect(row).toHaveAccessibleName(/Deadline .*: missed by 2 weeks/);
    expect(row.querySelector('.rb-wait')).not.toBeNull();
    expect(within(row).getByText('deadline priority')).toBeInTheDocument();
    expect(row).toHaveAccessibleName(/deadline priority/);
  });

  it('writes the priority tag beside the bar, and nowhere when the bar leaves no room for it', () => {
    renderBoard(roadmap());
    expect(document.querySelector('.rb-note')).not.toBeNull();
    cleanup();
    renderBoard(roadmap({ projects: [project('p-long', 1, { end: '2027-09-24', deadline: '2027-01-01', deadlineGapWeeks: 38, servedFirst: true })] }));
    expect(projectRows()).toHaveLength(1);
    expect(document.querySelector('.rb-note')).toBeNull();
  });

  it('names neither a project the person cannot read nor links it', () => {
    renderBoard(roadmap());
    const hidden = projectRows()[2];
    expect(within(hidden).getByText('Project you cannot read')).toBeInTheDocument();
    expect(within(hidden).queryByRole('link')).toBeNull();
    expect(hidden).not.toHaveAccessibleName(/hidden-1|PRJ/);
  });

  it('says why a project is not scheduled', () => {
    renderBoard(roadmap());
    expect(within(projectRows()[4]).getByText('Not scheduled: a required contributor is unavailable')).toBeInTheDocument();
  });

  it('shows the teams alone when no person is named', () => {
    const team1: RoadmapWho = { personId: null, teamId: 't1', persons: 2 };
    const team2: RoadmapWho = { personId: null, teamId: 't2', persons: 1 };
    renderBoard(roadmap({
      readsPersons: false,
      persons: [],
      capacity: [{ who: team1, daysPerWeek: 4.6 }, { who: team2, daysPerWeek: 4.6 }],
      weeks: [{ monday: '2026-12-07', load: [{ who: team1, projectKey: 'p-late', days: 2.3 }] }],
    }));
    const rows = bandRows();
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'Applications, 2 people, capacity 4.6 days a week',
      'Infrastructure, 1 person, capacity 4.6 days a week',
    ]);
    expect(rows[0]).not.toHaveAttribute('aria-expanded');
    expect(within(rows[0]).getByText('50')).toBeInTheDocument();
    // Opaque over the board's surface: the "today" line passes under the cell, not over its figure.
    expect(within(rows[0]).getByText('50')).toHaveStyle({ backgroundColor: 'rgb(255, 255, 255)' });
  });

  it('folds a team and selects a person from the keyboard', () => {
    const { onSelect } = renderBoard(roadmap());
    expect(bandRows().map((row) => row.getAttribute('data-row'))).toEqual(['team:t1', 'p:u-ada', 'p:u-grace', 'team:t2']);
    const team = bandRows()[0];
    act(() => team.focus());
    fireEvent.keyDown(team, { key: 'Enter' });
    expect(bandRows()).toHaveLength(2);
    expect(bandRows()[0]).toHaveAttribute('aria-expanded', 'false');
    fireEvent.keyDown(bandRows()[0], { key: 'ArrowDown' });
    fireEvent.keyDown(bandRows()[1], { key: 'Enter' });
    expect(bandRows()).toHaveLength(3);
    fireEvent.keyDown(bandRows()[2], { key: 'Enter' });
    expect(onSelect).toHaveBeenLastCalledWith({ kind: 'person', key: 'u-linus' });
  });

  it('has one tab stop per zone, moves with the arrows, selects with Enter and leaves with Escape', async () => {
    const { onSelect, rerender } = renderBoard(roadmap());
    const rows = projectRows();
    expect(rows.filter((row) => row.tabIndex === 0)).toHaveLength(1);
    act(() => rows[0].focus());
    fireEvent.keyDown(rows[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rows[1]);
    expect(projectRows().filter((row) => row.tabIndex === 0).map((row) => row.getAttribute('data-row'))).toEqual(['p-deadline']);
    expect(await openTooltip()).toHaveTextContent(/Work from 21 Dec 26 to 8 Jan 27/);
    fireEvent.keyDown(rows[1], { key: 'Enter' });
    expect(onSelect).toHaveBeenLastCalledWith({ kind: 'project', key: 'p-deadline' });
    rerender(
      <ThemeProvider theme={theme}>
        <MemoryRouter>
          <RoadmapBoard roadmap={roadmap()} scale="week" selection={{ kind: 'project', key: 'p-deadline' }} onSelect={onSelect} />
        </MemoryRouter>
      </ThemeProvider>,
    );
    expect(projectRows()[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(projectRows()[1], { key: 'Escape' });
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('goes from the projects to the band with Tab and back with Shift+Tab', () => {
    renderBoard(roadmap());
    const first = projectRows()[0];
    act(() => first.focus());
    fireEvent.keyDown(first, { key: 'Tab' });
    expect(document.activeElement).toBe(bandRows()[0]);
    fireEvent.keyDown(bandRows()[0], { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(first);
  });

  it('says in the bar tooltip the waiting it draws, not the server count', async () => {
    renderBoard(roadmap({
      projects: [
        // Two weeks drawn as waiting (start 7 December, first work 21 December): said.
        project('p-drawn', 1, {
          start: '2026-12-07', firstWork: '2026-12-21', end: '2027-01-08',
          parts: [{ who: [ada], start: '2026-12-07', firstWork: '2026-12-21', end: '2027-01-08', waitWeeks: 0, pausedWeeks: 0, waitHolders: [], pauseHolders: [] }],
        }),
        // Waited two weeks before its start, nothing drawn: nothing said.
        project('p-before', 2, {
          parts: [{ who: [ada], start: '2026-12-07', firstWork: '2026-12-07', end: '2026-12-25', waitWeeks: 2, pausedWeeks: 0, waitHolders: [], pauseHolders: [] }],
        }),
      ],
      weeks: [],
    }));
    const [drawn, before] = projectRows();
    expect(drawn.querySelectorAll('.rb-wait')).toHaveLength(1);
    fireEvent.mouseOver(drawn.querySelector('.rb-wait')!);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
    expect(document.querySelector('[role="tooltip"]')).toHaveTextContent('Waits 2 weeks before its first week of work');
    expect(before.querySelector('.rb-wait')).toBeNull();
    fireEvent.mouseOver(before.querySelector('.rb-bar')!);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
    const tooltip = document.querySelector('[role="tooltip"]');
    expect(tooltip).toHaveTextContent('Work from');
    expect(tooltip).not.toHaveTextContent('Waits');
  });

  it('dims the projects the selected person does not work on', () => {
    renderBoard(roadmap(), { selection: { kind: 'person', key: 'u-linus' } });
    expect(projectRows().map((row) => row.classList.contains('rb-dim'))).toEqual([true, true, true, false, true]);
  });

  it('dims nothing for a selected project', () => {
    render(
      <ThemeProvider theme={theme}>
        <MemoryRouter>
          <RoadmapBoard roadmap={roadmap()} scale="week" selection={{ kind: 'project', key: 'p-solo' }} onSelect={vi.fn()} />
        </MemoryRouter>
      </ThemeProvider>,
    );
    expect(projectRows().some((row) => row.classList.contains('rb-dim'))).toBe(false);
    expect(projectRows()[3]).toHaveAttribute('aria-selected', 'true');
  });

  it('unfolds the team of a person selected by the address, once', () => {
    const onRevealed = vi.fn();
    render(
      <ThemeProvider theme={theme}>
        <MemoryRouter>
          <RoadmapBoard roadmap={roadmap()} scale="week" selection={{ kind: 'person', key: 'u-linus' }} onSelect={vi.fn()} reveal onRevealed={onRevealed} />
        </MemoryRouter>
      </ThemeProvider>,
    );
    expect(bandRows().map((row) => row.getAttribute('data-row'))).toContain('p:u-linus');
    expect(onRevealed).toHaveBeenCalled();
  });

  it('lets the team of the selected person fold, and never scrolls the page on a click', () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      const { onSelect, rerender } = renderBoard(roadmap());
      fireEvent.click(bandRows().find((row) => row.getAttribute('data-row') === 'p:u-ada')!);
      expect(onSelect).toHaveBeenLastCalledWith({ kind: 'person', key: 'u-ada' });
      rerender(
        <ThemeProvider theme={theme}>
          <MemoryRouter>
            <RoadmapBoard roadmap={roadmap()} scale="week" selection={{ kind: 'person', key: 'u-ada' }} onSelect={onSelect} />
          </MemoryRouter>
        </ThemeProvider>,
      );
      fireEvent.click(projectRows()[1]);
      fireEvent.click(bandRows()[0]);
      expect(bandRows().map((row) => row.getAttribute('data-row'))).not.toContain('p:u-ada');
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it('says the cause when there is no project to draw', () => {
    renderBoard(roadmap({ projects: [], onHold: [{ key: 'p-x', ref: 'PRJ-9', name: 'Paused project' }] }));
    expect(screen.getByText('Every project of the roadmap is on hold.')).toBeInTheDocument();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('gives the month its percent, and its days of load and capacity in the tooltip', async () => {
    const team: RoadmapWho = { personId: null, teamId: 't1', persons: 2 };
    const load = (days: number) => [{ who: team, projectKey: 'p-late', days }];
    const { container } = renderBoard(roadmap({
      readsPersons: false,
      persons: [],
      teams: [{ id: 't1', name: 'Applications' }],
      capacity: [{ who: team, daysPerWeek: 10 }],
      // The week of 28 December gives four days to December and one to January.
      weeks: [
        { monday: '2026-12-07', load: load(5) },
        { monday: '2026-12-14', load: load(5) },
        { monday: '2026-12-21', load: load(5) },
        { monday: '2026-12-28', load: load(10) },
      ],
    }), { scale: 'month' });
    // December starts on the 7th: 50 px, too short for its year, so the label drops it.
    expect(Array.from(container.querySelectorAll('.rb-month')).slice(0, 2).map((mark) => mark.textContent)).toEqual(['Dec', 'Jan 2027']);
    const row = bandRows()[0];
    expect(Array.from(row.querySelectorAll('.rb-cell')).map((cell) => cell.textContent)).toEqual(['61', '']);
    act(() => row.focus());
    fireEvent.keyDown(row, { key: 'ArrowRight' });
    expect(await openTooltip()).toHaveTextContent('December 2026: 23 d of load, 38 d of capacity (61%)');
  });

  it('draws 200 projects on 150 weeks', () => {
    const whos = Array.from({ length: 60 }, (_, i): RoadmapWho => ({ personId: `u-${i}`, teamId: `t${i % 10}`, persons: 1 }));
    const projects = Array.from({ length: 200 }, (_, i) => {
      const start = new Date(Date.UTC(2026, 11, 7 + 7 * (i % 100))).toISOString().slice(0, 10);
      const end = new Date(Date.UTC(2026, 11, 11 + 7 * ((i % 100) + 40))).toISOString().slice(0, 10);
      return project(`p-${i}`, i + 1, {
        start, firstWork: start, end,
        againstCurrent: i % 3 === 0 ? { code: 'late', weeks: 4, who: null } : { code: 'holds', weeks: -2, who: null },
        parts: [{ who: [whos[i % 60]], start, firstWork: start, end, waitWeeks: 0, pausedWeeks: 0, waitHolders: [], pauseHolders: [] }],
      });
    });
    const weeks = Array.from({ length: 150 }, (_, w) => ({
      monday: new Date(Date.UTC(2026, 11, 7 + 7 * w)).toISOString().slice(0, 10),
      load: whos.map((who, i) => ({ who, projectKey: `p-${i}`, days: 1 + (w % 3) })),
    }));
    const data = roadmap({
      projects,
      weeks,
      capacity: whos.map((who) => ({ who, daysPerWeek: 2.3 })),
      teams: Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, name: `Team ${i}` })),
      persons: whos.map((who, i) => ({ id: who.personId!, firstName: `Person`, lastName: String(i), ref: null, teamId: who.teamId })),
    });
    const started = performance.now();
    renderBoard(data);
    const firstRender = performance.now() - started;
    expect(projectRows()).toHaveLength(200);
    expect(bandRows().length).toBeGreaterThan(10);
    // Read by the lot's hand-over: the time of the first render in jsdom.
    console.info(`roadmap board, 200 projects x 150 weeks, first render: ${Math.round(firstRender)} ms`);
  });
});
