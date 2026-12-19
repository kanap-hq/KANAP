import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../../config/ThemeContext';
import portfolioEn from '../../../../locales/en/portfolio.json';
import RoadmapPanel from './RoadmapPanel';
import type { RoadmapProject, RoadmapResponse, RoadmapSelection, RoadmapWho } from './types';

// Keys resolve against the real English bundle, plural forms included.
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
vi.mock('../../../../i18n/useLocale', () => ({ useLocale: () => 'en-GB' }));

const theme = createAppTheme('light');
const ada: RoadmapWho = { personId: 'u-ada', teamId: 't1', persons: 1 };
const apps: RoadmapWho = { personId: null, teamId: 't1', persons: 2 };

function project(key: string, rank: number, over: Partial<RoadmapProject> = {}): RoadmapProject {
  return {
    key, id: key, ref: `PRJ-${rank}`, name: `Project ${rank}`, score: 43.96, started: true, status: 'in_progress', mode: 'collaborative',
    plannedStart: '2026-11-02', plannedEnd: '2026-12-18', blockers: [], deadline: null, rank,
    start: '2026-12-07', firstWork: '2026-12-14', end: '2027-01-08', partialEnd: null, noDates: false, reason: null,
    parts: [], heldBy: [ada], servedFirst: false, deadlineGapWeeks: null, deadlineMissing: [], deadlineLateBecause: [],
    againstCurrent: { code: 'late', weeks: 3, who: ada },
    ...over,
  };
}

function roadmap(over: Partial<RoadmapResponse> = {}): RoadmapResponse {
  return {
    launch: 'open', today: '2026-12-09', weekZero: '2026-12-07',
    settings: { maxParallel: 2, allowPause: true, countBusinessEffort: false },
    version: null, readsPersons: true,
    projects: [project('a', 1), project('hidden-1', 2, { id: null, ref: null, name: null, score: null })],
    onHold: [], idleTotal: 0, notCounted: { businessDays: 0 },
    missing: { excluded: [], signals: [], withoutCard: [], defaultAvailability: [] },
    capacity: [{ who: ada, daysPerWeek: 2.3 }],
    weeks: [
      { monday: '2026-12-14', load: [{ who: ada, projectKey: 'a', days: 2 }] },
      { monday: '2026-12-21', load: [{ who: ada, projectKey: 'a', days: 1.5 }] },
      { monday: '2026-12-28', load: [] },
    ],
    teams: [{ id: 't1', name: 'Applications' }],
    persons: [{ id: 'u-ada', firstName: 'Ada', lastName: 'Lovelace', ref: 'MEM-4', teamId: 't1' }],
    ...over,
  };
}

function renderPanel(data: RoadmapResponse, selection: NonNullable<RoadmapSelection>, canOpenContributors = true, canCreateContributors = false) {
  return render(
    <ThemeProvider theme={theme}>
      <MemoryRouter>
        <RoadmapPanel roadmap={data} selection={selection} onClose={() => undefined} canOpenContributors={canOpenContributors} canCreateContributors={canCreateContributors} />
      </MemoryRouter>
    </ThemeProvider>,
  );
}

const panel = () => screen.getByTestId('roadmap-panel');

describe('RoadmapPanel, why this date', () => {
  it('names the project with a real link, its rank and score, and who holds its date', () => {
    renderPanel(roadmap(), { kind: 'project', key: 'a' });
    expect(within(panel()).getByRole('link', { name: 'PRJ-1Project 1' })).toHaveAttribute('href', '/portfolio/projects/PRJ-1');
    expect(panel().textContent).toContain('Rank 1 · started');
    expect(panel().textContent).toContain('Priority44');
    expect(panel().textContent).toContain('Critical resource: Ada Lovelace (3.5 d to do, 2.3 d a week).');
    expect(panel().textContent).toContain('Starts on 7 Dec 2026; its first week of work is the week of 14 Dec 2026, 1 week later.');
    expect(panel().textContent).toContain('Planned end on 18 Dec 2026: late by 3 weeks.');
  });

  it('shows a hidden project without its name, its score or a link', () => {
    renderPanel(roadmap(), { kind: 'project', key: 'hidden-1' });
    expect(within(panel()).queryByRole('link')).toBeNull();
    expect(panel().textContent).toContain('Project you cannot read');
    expect(panel().textContent).toContain('Rank 2 · started');
    expect(panel().textContent).not.toContain('Priority');
  });

  it('names the team, never a person, without the portfolio reports', () => {
    const data = roadmap({
      readsPersons: false, persons: [],
      projects: [project('a', 1, {
        heldBy: [apps], againstCurrent: { code: 'late', weeks: 3, who: apps },
        parts: [{
          who: [apps], start: '2026-12-07', firstWork: '2026-12-14', end: '2027-01-08', waitWeeks: 2, pausedWeeks: 0,
          waitHolders: [{ projectKey: 'hidden-1', who: apps, weeks: 2 }], pauseHolders: [],
        }],
      }), project('hidden-1', 2, { id: null, ref: null, name: null, score: null })],
      capacity: [{ who: apps, daysPerWeek: 4.6 }],
      weeks: [{ monday: '2026-12-14', load: [{ who: apps, projectKey: 'a', days: 2 }] }],
    });
    renderPanel(data, { kind: 'project', key: 'a' });
    expect(panel().textContent).toContain('Critical resource: Applications team.');
    expect(panel().textContent).toContain('Delayed 2 weeks by a project you cannot read (Applications team, 2\u00a0wk).');
    expect(panel().textContent).not.toContain('Ada');
    expect(panel().textContent).not.toContain('to do');
    expect(within(panel()).getAllByRole('row')[1].textContent).toBe('Applications218 Dec 2026');
  });

  it('says how many places it lists no more than three of, and groups the projects that cannot be read', () => {
    const holders = ['b', 'c', 'd', 'e'].map((key, i) => ({ projectKey: key, who: ada, weeks: 4 - i }));
    const data = roadmap({
      projects: [
        project('a', 1, { parts: [{ who: [ada], start: '2026-12-07', firstWork: '2026-12-14', end: '2027-01-08', waitWeeks: 4, pausedWeeks: 0, waitHolders: holders, pauseHolders: [] }] }),
        project('b', 2), project('c', 3), project('d', 4), project('e', 5),
      ],
    });
    renderPanel(data, { kind: 'project', key: 'a' });
    expect(panel().textContent).toContain('Delayed 4 weeks by Project 2 (Ada Lovelace, 4\u00a0wk), Project 3 (Ada Lovelace, 3\u00a0wk), Project 4 (Ada Lovelace, 2\u00a0wk) and 1 other.');
    cleanup();
    const teams = roadmap({
      readsPersons: false, persons: [],
      projects: [
        project('a', 1, { heldBy: [apps], parts: [{ who: [apps], start: '2026-12-07', firstWork: '2026-12-14', end: '2027-01-08', waitWeeks: 2, pausedWeeks: 0, waitHolders: [{ projectKey: 'hidden-1', who: apps, weeks: 2 }, { projectKey: 'hidden-2', who: apps, weeks: 1 }], pauseHolders: [] }] }),
        project('hidden-1', 2, { id: null, ref: null, name: null, score: null }),
        project('hidden-2', 3, { id: null, ref: null, name: null, score: null }),
      ],
      capacity: [{ who: apps, daysPerWeek: 4.6 }],
      weeks: [],
    });
    renderPanel(teams, { kind: 'project', key: 'a' });
    expect(panel().textContent).toContain('Delayed 2 weeks by 2 projects you cannot read (Applications team).');
  });

  it('says a missed deadline, what it lacks and the deadlines served before it', () => {
    const data = roadmap({
      projects: [project('a', 1, {
        deadline: '2026-12-31', deadlineGapWeeks: 2, deadlineMissing: [{ who: ada, days: 4 }], deadlineLateBecause: ['hidden-1'],
        servedFirst: true, blockers: ['hidden-1'],
      }), project('hidden-1', 2, { id: null, ref: null, name: null, score: null })],
    });
    renderPanel(data, { kind: 'project', key: 'a' });
    expect(panel().textContent).toContain('This project gets priority because it risks missing its deadline.');
    expect(panel().textContent).toContain('Calculated end');
    expect(panel().textContent).toContain('Deadline of 31 Dec 2026: missed by 2 weeks.');
    expect(panel().textContent).toContain('Still to do: 4\u00a0d (Ada Lovelace).');
    expect(panel().textContent).toContain('Deadlines served before it: a project you cannot read.');
  });

  it.each([
    [true, true, 'Ada Lovelace has no contributor card.'],
    [true, false, 'Ada Lovelace has no availability for projects.'],
    [false, true, 'Not scheduled: a required contributor is unavailable'],
  ] as const)('explains unavailable people within report rights (%s, %s)', (readsPersons, noCard, expected) => {
    const data = roadmap({
      readsPersons, weeks: [], capacity: [],
      projects: [project('a', 1, {
        start: null, firstWork: null, end: null, heldBy: [], reason: { code: 'no_availability', who: [ada] },
      })],
    });
    data.missing.withoutCard = noCard ? [ada] : [];
    renderPanel(data, { kind: 'project', key: 'a' });
    expect(panel()).toHaveTextContent(expected);
    if (!readsPersons) expect(panel()).not.toHaveTextContent('Ada Lovelace');
  });

  it('never says held a deadline of a project without a calculated end', () => {
    const data = roadmap({
      projects: [project('a', 1, {
        start: null, firstWork: null, end: null, reason: { code: 'no_availability' },
        deadline: '2026-12-31', deadlineGapWeeks: null, deadlineMissing: [{ who: ada, days: 6 }],
      })],
    });
    renderPanel(data, { kind: 'project', key: 'a' });
    expect(panel().textContent).toContain('Deadline of 31 Dec 2026: missed, the project is not scheduled.');
    expect(panel().textContent).toContain('Still to do: 6\u00a0d (Ada Lovelace).');
    expect(panel().textContent).not.toContain('held.');
  });

  it('says a project without a priority with an empty value', () => {
    const data = roadmap();
    data.projects[0].score = null;
    renderPanel(data, { kind: 'project', key: 'a' });
    expect(panel().textContent).toContain('Priority—');
  });

  it('tells the wait for a place from the wait before the first week of work, each with its own number', () => {
    const data = roadmap({
      projects: [project('a', 1, {
        start: '2026-12-07', firstWork: '2026-12-21',
        parts: [{ who: [ada], start: '2026-12-07', firstWork: '2026-12-21', end: '2027-01-08', waitWeeks: 4, pausedWeeks: 0, waitHolders: [], pauseHolders: [] }],
      })],
    });
    renderPanel(data, { kind: 'project', key: 'a' });
    // The places lost before the start (the server's count), and the weeks between the start and
    // the first week of work (what the bar draws thin, and its tooltip says).
    expect(panel().textContent).toContain('Delayed 4 weeks.');
    expect(panel().textContent).toContain('its first week of work is the week of 21 Dec 2026, 2 weeks later.');
  });

  it('titles the panel as a heading', () => {
    renderPanel(roadmap(), { kind: 'project', key: 'a' });
    expect(within(panel()).getByRole('heading', { level: 2 })).toHaveTextContent('PRJ-1Project 1');
  });
});

describe('RoadmapPanel, person', () => {
  it('says her availability, her projects, when half of it is free, and the late ends she holds', () => {
    renderPanel(roadmap(), { kind: 'person', key: 'u-ada' });
    expect(within(panel()).getByRole('link', { name: 'MEM-4Ada Lovelace' })).toHaveAttribute('href', '/portfolio/contributors/MEM-4');
    expect(panel().textContent).toContain('Applications · 2.3 d/wk');
    expect(panel().textContent).toContain('Critical resource of: Project 1 (late) and Project you cannot read (late).');
    expect(panel().textContent).toContain('More than half free from the week of 28 Dec 2026.');
    const rows = within(panel()).getAllByRole('row');
    expect(rows[1].textContent).toBe('PRJ-1Project 13.525 Dec 2026');
  });

  it('gives no link to her page without the right to open contributors', () => {
    renderPanel(roadmap(), { kind: 'person', key: 'u-ada' }, false);
    expect(within(panel()).queryByRole('link')).toBeNull();
  });
});

describe('RoadmapPanel, to complete', () => {
  const data = roadmap({
    missing: {
      excluded: [
        { project: { key: 'x', ref: 'PRJ-7', name: 'No effort' }, code: 'effort_missing' },
        { project: { key: 'hidden-3', ref: null, name: null }, code: 'effort_missing' },
        { project: { key: 'w', ref: 'PRJ-8', name: 'Done work' }, code: 'nothing_left' },
      ],
      signals: [{ code: 'lead_only', projectKey: 'a' }],
      withoutCard: [],
      defaultAvailability: [ada],
    },
  });

  it('lists each code with its completion links, hidden projects counted, nothing left to do left out', () => {
    renderPanel(data, { kind: 'missing', key: 'missing' });
    expect(panel().textContent).toContain('2\u00a0projects without effort');
    expect(within(panel()).getByRole('link', { name: 'PRJ-7No effort' })).toHaveAttribute('href', '/portfolio/projects/PRJ-7/effort');
    expect(panel().textContent).toContain('Project you cannot read');
    expect(within(panel()).getByRole('link', { name: 'PRJ-1Project 1' })).toHaveAttribute('href', '/portfolio/projects/PRJ-1/team');
    expect(within(panel()).getByRole('link', { name: 'Ada Lovelace' })).toHaveAttribute('href', '/portfolio/contributors/MEM-4');
    expect(panel().textContent).not.toContain('Done work');
  });

  it('names an availability without a link when contributors cannot be opened', () => {
    renderPanel(data, { kind: 'missing', key: 'missing' }, false);
    expect(within(panel()).queryByRole('link', { name: 'Ada Lovelace' })).toBeNull();
    expect(panel().textContent).toContain('Ada Lovelace');
  });
});

describe('RoadmapPanel, a person without a contributor card', () => {
  const linus: RoadmapWho = { personId: 'u-linus', teamId: 't1', persons: 1 };
  const data = roadmap({
    missing: { excluded: [], signals: [], withoutCard: [linus], defaultAvailability: [] },
    persons: [
      { id: 'u-ada', firstName: 'Ada', lastName: 'Lovelace', ref: 'MEM-4', teamId: 't1' },
      { id: 'u-linus', firstName: 'Linus', lastName: 'Torvalds', ref: null, teamId: 't1' },
    ],
  });

  it('offers to create the card to whoever may create contributor cards', () => {
    renderPanel(data, { kind: 'missing', key: 'missing' }, true, true);
    expect(within(panel()).getByRole('link', { name: 'Create the contributor card: Linus Torvalds' }))
      .toHaveAttribute('href', '/portfolio/contributors?add=u-linus');
  });

  it('offers nothing without that right', () => {
    renderPanel(data, { kind: 'missing', key: 'missing' }, true, false);
    expect(panel().textContent).toContain('Linus Torvalds');
    expect(within(panel()).queryByRole('link', { name: /Create/ })).toBeNull();
  });
});
