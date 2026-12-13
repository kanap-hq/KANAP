import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../../config/ThemeContext';
import portfolioEn from '../../../../locales/en/portfolio.json';
import { RoadmapFacts, RoadmapSettings } from './RoadmapSummary';
import type { RoadmapProject, RoadmapResponse, RoadmapWho } from './types';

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

const ada: RoadmapWho = { personId: 'u-ada', teamId: 't1', persons: 1 };

function project(key: string, rank: number, over: Partial<RoadmapProject> = {}): RoadmapProject {
  return {
    key, id: key, ref: `PRJ-${rank}`, name: `Project ${rank}`, score: null, started: false, status: 'planned', mode: 'collaborative', blockers: [],
    plannedStart: null, plannedEnd: '2026-12-31', deadline: null, rank,
    start: '2026-12-07', firstWork: '2026-12-07', end: '2026-12-25', partialEnd: null, noDates: false, reason: null,
    parts: [], heldBy: [], servedFirst: false, deadlineGapWeeks: null, deadlineMissing: [], deadlineLateBecause: [], againstCurrent: { code: 'holds', weeks: 0, who: null },
    ...over,
  };
}

function roadmap(over: Partial<RoadmapResponse> = {}): RoadmapResponse {
  return {
    launch: 'open', today: '2026-12-09', weekZero: '2026-12-07',
    settings: { maxParallel: 2, allowPause: true, countBusinessEffort: false }, version: null,
    readsPersons: true, projects: [], onHold: [], idleTotal: 0, notCounted: { businessDays: 0 },
    missing: { excluded: [], signals: [], withoutCard: [], defaultAvailability: [] },
    capacity: [], weeks: [],
    teams: [{ id: 't1', name: 'Applications' }],
    persons: [{ id: 'u-ada', firstName: 'Ada', lastName: 'Lovelace', ref: null, teamId: 't1' }],
    ...over,
  };
}

const theme = createAppTheme('light');
const renderIn = (node: React.ReactNode) => render(<ThemeProvider theme={theme}>{node}</ThemeProvider>);
const fact = (title: string) => screen.getByText(title).parentElement as HTMLElement;

describe('RoadmapFacts', () => {
  // A hidden project and a named person never come together: both need the portfolio reports.
  const team1: RoadmapWho = { personId: null, teamId: 't1', persons: 3 };

  it('names the latest late end, a hidden one without its name, and the team that holds them', () => {
    renderIn(<RoadmapFacts roadmap={roadmap({
      readsPersons: false,
      persons: [],
      projects: [
        project('a', 1, { end: '2027-01-15', againstCurrent: { code: 'late', weeks: 2, who: team1 } }),
        project('hidden-1', 2, { id: null, ref: null, name: null, end: '2027-03-05', againstCurrent: { code: 'late', weeks: 9, who: team1 } }),
        project('c', 3),
      ],
      missing: { excluded: [], signals: [{ code: 'lead_only', projectKey: 'a' }], withoutCard: [], defaultAvailability: [{ personId: null, teamId: 't1', persons: 1 }] },
    })} />);
    expect(within(fact('Late projects')).getByText('2 of 3')).toBeInTheDocument();
    expect(within(fact('Late projects')).getByText('Project you cannot read: the latest, 9 weeks late')).toBeInTheDocument();
    // The team, never its number of persons.
    expect(within(fact('Critical resources')).getByText('Applications · 2 late projects')).toBeInTheDocument();
    expect(within(fact('Roadmap end')).getByText('5 Mar 2027')).toBeInTheDocument();
    expect(within(fact('To complete')).getByText('1 project with only its lead named')).toBeInTheDocument();
    expect(within(fact('To complete')).getByText('1 availability left at the default')).toBeInTheDocument();
  });

  it('names the person who holds a late end with the portfolio reports', () => {
    renderIn(<RoadmapFacts roadmap={roadmap({
      projects: [project('a', 1, { end: '2027-01-15', againstCurrent: { code: 'late', weeks: 2, who: ada } })],
    })} />);
    expect(within(fact('Critical resources')).getByText('Ada Lovelace · 1 late project')).toBeInTheDocument();
  });

  it('opens the panel of a critical resource named, and leaves a team as text', () => {
    const onPerson = vi.fn();
    const { unmount } = renderIn(<RoadmapFacts onPerson={onPerson} roadmap={roadmap({
      projects: [project('a', 1, { end: '2027-01-15', againstCurrent: { code: 'late', weeks: 2, who: ada } })],
    })} />);
    const name = within(fact('Critical resources')).getByRole('button', { name: 'Ada Lovelace' });
    expect(fact('Critical resources').textContent).toContain('Ada Lovelace · 1\u00a0late project');
    fireEvent.click(name);
    expect(onPerson).toHaveBeenCalledWith('u-ada');
    unmount();
    const team: RoadmapWho = { personId: null, teamId: 't1', persons: 2 };
    renderIn(<RoadmapFacts onPerson={onPerson} roadmap={roadmap({
      readsPersons: false, persons: [],
      projects: [project('a', 1, { end: '2027-01-15', againstCurrent: { code: 'late', weeks: 2, who: team } })],
    })} />);
    expect(within(fact('Critical resources')).queryByRole('button')).toBeNull();
  });

  it('counts the hidden projects of a fact once instead of repeating their label', () => {
    renderIn(<RoadmapFacts roadmap={roadmap({
      readsPersons: false,
      persons: [],
      projects: [
        project('a', 1, { deadline: '2026-12-18', deadlineGapWeeks: 1 }),
        project('hidden-1', 2, { id: null, ref: null, name: null, deadline: '2026-12-18', deadlineGapWeeks: 2 }),
        project('hidden-2', 3, { id: null, ref: null, name: null, deadline: '2026-12-18', deadlineGapWeeks: 3 }),
      ],
    })} />);
    expect(within(fact('Roadmap end')).getByText('3 deadlines missed: Project 1 and 2 projects you cannot read')).toBeInTheDocument();
  });

  it('lets a cut fact be reached by the keyboard and read whole in a tooltip, and only then', async () => {
    const late = (key: string, rank: number, name: string, end: string) =>
      project(key, rank, { name, end, againstCurrent: { code: 'late', weeks: 25, who: ada } });
    // jsdom lays nothing out: the second line of the first fact says it is cut, the others not.
    const height = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('rf-sub') && (this.textContent ?? '').startsWith('Segmentation') ? 80 : 0;
    });
    try {
      renderIn(<RoadmapFacts roadmap={roadmap({ projects: [late('a', 1, 'Segmentation du réseau des sites de production', '2027-01-22')] })} />);
      const cut = fact('Late projects');
      await waitFor(() => expect(cut).toHaveAttribute('tabindex', '0'));
      expect(fact('Critical resources')).not.toHaveAttribute('tabindex');
      fireEvent.mouseOver(cut);
      await waitFor(() => expect(document.querySelector('[role="tooltip"]')).toHaveTextContent('Segmentation du réseau des sites de production: the latest, 25 weeks late'));
    } finally {
      height.mockRestore();
    }
  });

  it('says nothing to report on an empty roadmap', () => {
    renderIn(<RoadmapFacts roadmap={roadmap()} />);
    expect(within(fact('Late projects')).getByText('None')).toBeInTheDocument();
    expect(within(fact('Critical resources')).getByText('None')).toBeInTheDocument();
    expect(within(fact('Roadmap end')).getByText('No date')).toBeInTheDocument();
    expect(within(fact('To complete')).getByText('Nothing')).toBeInTheDocument();
  });
});

describe('RoadmapSettings', () => {
  it('shows the three settings read only, the business days not counted and the version', () => {
    renderIn(<RoadmapSettings roadmap={roadmap({
      notCounted: { businessDays: 103.625 },
      version: { number: 3, validatedAt: '2026-12-10T12:00:00.000Z', validatedBy: { id: 'u-ada', firstName: 'Ada', lastName: 'Lovelace' } },
    })} />);
    const group = (name: string) => screen.getByRole('group', { name });
    for (const name of ['Simultaneous projects per person', 'Allow a project to be paused', 'Count business effort']) {
      within(group(name)).getAllByRole('button').forEach((button) => expect(button).toBeDisabled());
    }
    expect(within(group('Simultaneous projects per person')).getByRole('button', { name: '2' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group('Allow a project to be paused')).getByRole('button', { name: 'Yes' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group('Count business effort')).getByRole('button', { name: 'No' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('103.6 d not counted')).toBeInTheDocument();
    expect(screen.getByText('Version in force: 3, validated on 10 Dec 2026 by Ada Lovelace')).toBeInTheDocument();
  });

  it('names no author without the reports, and says when no version was validated', () => {
    const { unmount } = renderIn(<RoadmapSettings roadmap={roadmap({
      settings: { maxParallel: 1, allowPause: false, countBusinessEffort: true },
      notCounted: { businessDays: 0 },
      version: { number: 1, validatedAt: '2026-12-01T12:00:00.000Z', validatedBy: null },
    })} />);
    expect(screen.getByText('Version in force: 1, validated on 1 Dec 2026')).toBeInTheDocument();
    expect(screen.queryByText(/not counted/)).toBeNull();
    unmount();
    renderIn(<RoadmapSettings roadmap={roadmap()} />);
    expect(screen.getByText('Version in force: none')).toBeInTheDocument();
  });
});
