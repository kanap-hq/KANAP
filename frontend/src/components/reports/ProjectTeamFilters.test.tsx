import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import {
  idsFromParams,
  idsParam,
  ProjectFilter,
  type ReportFilterProject,
  TeamFilter,
} from './ProjectTeamFilters';

vi.mock('../../api', () => ({ default: { get: vi.fn() } }));

const PROJECTS: ReportFilterProject[] = [
  { id: 'p-cancelled', ref: 'PRJ-9', name: 'Abandoned cave', status: 'cancelled' },
  { id: 'p-done', ref: 'PRJ-1', name: 'Aging room', status: 'done' },
  { id: 'p-open', ref: 'PRJ-3', name: 'Cellar probes', status: 'in_progress' },
  { id: 'p-hold', ref: 'PRJ-4', name: 'Dairy intake', status: 'on_hold' },
];

const TEAMS = [
  { id: 'team-1', name: 'Cheese makers' },
  { id: 'team-2', name: 'Infrastructure' },
];

function Harness({ onProjects, onTeams }: { onProjects: (ids: string[]) => void; onTeams: (ids: string[]) => void }) {
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [teamIds, setTeamIds] = useState<string[]>([]);
  return (
    <ThemeProvider theme={createAppTheme('light')}>
      <ProjectFilter
        options={PROJECTS}
        value={projectIds}
        onChange={(ids) => {
          setProjectIds(ids);
          onProjects(ids);
        }}
      />
      <TeamFilter
        options={TEAMS}
        value={teamIds}
        onChange={(ids) => {
          setTeamIds(ids);
          onTeams(ids);
        }}
      />
    </ThemeProvider>
  );
}

describe('ProjectTeamFilters', () => {
  it('lists the projects by reference and name, the closed ones last', () => {
    render(<Harness onProjects={() => {}} onTeams={() => {}} />);
    const field = screen.getByRole('combobox', { name: 'Project' });
    expect(field.textContent).toBe('All projects');

    fireEvent.mouseDown(field);
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map((node) => node.textContent);
    expect(options).toEqual([
      'All projects',
      'PRJ-3 · Cellar probes',
      'PRJ-4 · Dairy intake',
      'PRJ-1 · Aging room',
      'PRJ-9 · Abandoned cave',
    ]);
  });

  it('searches by reference, hands the picked ids over and reads them by name', () => {
    const onProjects = vi.fn();
    render(<Harness onProjects={onProjects} onTeams={() => {}} />);
    const field = screen.getByRole('combobox', { name: 'Project' });

    fireEvent.mouseDown(field);
    const search = screen.getByRole('combobox', { name: 'Search' });
    fireEvent.change(search, { target: { value: 'PRJ-4' } });
    const options = within(screen.getByRole('listbox')).getAllByRole('option');
    expect(options.map((node) => node.textContent)).toEqual(['PRJ-4 · Dairy intake']);
    fireEvent.click(options[0]);
    expect(onProjects).toHaveBeenLastCalledWith(['p-hold']);
    fireEvent.change(search, { target: { value: 'PRJ-3' } });
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'PRJ-3 · Cellar probes' }));
    expect(onProjects).toHaveBeenLastCalledWith(['p-hold', 'p-open']);
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(screen.getByRole('combobox', { name: 'Project' }).textContent).toBe('PRJ-4 · Dairy intake, PRJ-3 · Cellar probes');
  });

  it('goes back to every project with the all row', () => {
    const onProjects = vi.fn();
    render(<Harness onProjects={onProjects} onTeams={() => {}} />);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Project' }));
    const listbox = screen.getByRole('listbox');
    fireEvent.click(within(listbox).getByRole('option', { name: 'PRJ-1 · Aging room' }));
    expect(onProjects).toHaveBeenLastCalledWith(['p-done']);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'All projects' }));
    expect(onProjects).toHaveBeenLastCalledWith([]);
  });

  it('opens on the projects a link names', () => {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <ProjectFilter options={PROJECTS} value={idsFromParams(new URLSearchParams('projectIds=p-open,p-done'), 'projectIds')} onChange={() => {}} />
      </ThemeProvider>,
    );
    expect(screen.getByRole('combobox', { name: 'Project' }).textContent).toBe('PRJ-3 · Cellar probes, PRJ-1 · Aging room');
  });

  it('offers every team and reads one pick by its name', () => {
    const onTeams = vi.fn();
    render(<Harness onProjects={() => {}} onTeams={onTeams} />);
    const field = screen.getByRole('combobox', { name: 'Team' });
    expect(field.textContent).toBe('All teams');

    fireEvent.mouseDown(field);
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getAllByRole('option').map((node) => node.textContent)).toEqual([
      'All teams',
      'Cheese makers',
      'Infrastructure',
    ]);
    fireEvent.click(within(listbox).getByRole('option', { name: 'Infrastructure' }));
    expect(onTeams).toHaveBeenLastCalledWith(['team-2']);
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search' }), { key: 'Escape' });
    expect(screen.getByRole('combobox', { name: 'Team' }).textContent).toBe('Infrastructure');
  });

  it('shows a linked project the list no longer holds, and drops it from the filter when unticked', () => {
    const onChange = vi.fn();
    function Linked() {
      const [ids, setIds] = useState(['p-gone', 'p-open']);
      return (
        <ThemeProvider theme={createAppTheme('light')}>
          <ProjectFilter options={PROJECTS} value={ids} onChange={(next) => { setIds(next); onChange(next); }} />
        </ThemeProvider>
      );
    }
    render(<Linked />);
    const field = () => screen.getByRole('combobox', { name: 'Project', hidden: true });
    expect(field().textContent).toBe('Value no longer available, PRJ-3 · Cellar probes');
    fireEvent.mouseDown(field());
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getByRole('option', { name: 'All projects' })).toHaveAttribute('aria-selected', 'false');
    fireEvent.click(within(listbox).getByRole('option', { name: 'Value no longer available' }));
    expect(onChange).toHaveBeenLastCalledWith(['p-open']);
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search' }), { key: 'Escape' });
    expect(field().textContent).toBe('PRJ-3 · Cellar probes');
  });

  it('reads the linked projects as loading until the list arrives, never as every project', () => {
    const onChange = vi.fn();
    const ui = (options: ReportFilterProject[] | undefined) => (
      <ThemeProvider theme={createAppTheme('light')}>
        <ProjectFilter options={options} value={['p-open', 'p-done']} onChange={onChange} />
      </ThemeProvider>
    );
    const { rerender } = render(ui(undefined));
    expect(screen.getByRole('combobox', { name: 'Project' }).textContent).toBe('Loading…');
    rerender(ui(PROJECTS));
    expect(screen.getByRole('combobox', { name: 'Project' }).textContent).toBe('PRJ-3 · Cellar probes, PRJ-1 · Aging room');
  });

  describe('a linked project, whatever the order of the gestures', () => {
    function Linked({ options, onChange }: { options: ReportFilterProject[] | undefined; onChange: (ids: string[]) => void }) {
      const [ids, setIds] = useState(['p-gone', 'p-open']);
      return (
        <ThemeProvider theme={createAppTheme('light')}>
          <ProjectFilter options={options} value={ids} onChange={(next) => { setIds(next); onChange(next); }} />
        </ThemeProvider>
      );
    }
    const field = () => screen.getByRole('combobox', { name: 'Project', hidden: true });
    const listed = () => within(screen.getByRole('listbox')).getAllByRole('option');
    const close = () => fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search' }), { key: 'Escape' });
    /** Every row of the open list, ticked or unticked in turn, twice. */
    const clickEveryRow = () => {
      for (let round = 0; round < 2; round += 1) {
        for (let index = 0; index < listed().length; index += 1) fireEvent.click(listed()[index]);
      }
    };
    /** No identifier twice, none of a placeholder row, in any call. */
    const expectCleanCalls = (onChange: ReturnType<typeof vi.fn>) => {
      expect(onChange).toHaveBeenCalled();
      for (const [ids] of onChange.mock.calls as Array<[string[]]>) {
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids.every((id) => !id.startsWith('\u0000'))).toBe(true);
      }
    };

    it('opened while the projects load: the waiting row leaves once they arrive', () => {
      const onChange = vi.fn();
      const { rerender } = render(<Linked options={undefined} onChange={onChange} />);
      fireEvent.mouseDown(field());
      expect(listed().map((option) => option.textContent)).toEqual(['All projects', 'Loading…']);
      rerender(<Linked options={PROJECTS} onChange={onChange} />);
      expect(listed().map((option) => option.textContent)).not.toContain('Loading…');
      expect(listed().map((option) => [option.textContent, option.getAttribute('aria-selected')]).slice(0, 3)).toEqual([
        ['All projects', 'false'],
        ['Value no longer available', 'true'],
        ['PRJ-3 · Cellar probes', 'true'],
      ]);
      clickEveryRow();
      close();
      fireEvent.mouseDown(field());
      clickEveryRow();
      close();
      expectCleanCalls(onChange);
    });

    it('opened once the projects are there', () => {
      const onChange = vi.fn();
      const { rerender } = render(<Linked options={undefined} onChange={onChange} />);
      rerender(<Linked options={PROJECTS} onChange={onChange} />);
      fireEvent.mouseDown(field());
      expect(listed().map((option) => option.textContent)).not.toContain('Loading…');
      clickEveryRow();
      close();
      fireEvent.mouseDown(field());
      clickEveryRow();
      expectCleanCalls(onChange);
    });

    it('unticked while the projects load, then ticked again once they arrive', () => {
      const onChange = vi.fn();
      const { rerender } = render(<Linked options={undefined} onChange={onChange} />);
      fireEvent.mouseDown(field());
      fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Loading…' }));
      expect(onChange).toHaveBeenLastCalledWith([]);
      rerender(<Linked options={PROJECTS} onChange={onChange} />);
      expect(listed().map((option) => option.textContent)).not.toContain('Loading…');
      clickEveryRow();
      expectCleanCalls(onChange);
    });
  });

  it('leaves the waiting state when the projects cannot be read, and says so in the open list', () => {
    const onChange = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <ProjectFilter options={undefined} failed value={[]} onChange={onChange} />
        <TeamFilter options={undefined} failed value={['team-1']} onChange={onChange} />
      </ThemeProvider>,
    );
    const project = screen.getByRole('combobox', { name: 'Project' });
    expect(project.textContent).toBe('Failed to load data');
    fireEvent.mouseDown(project);
    expect(document.querySelector('[data-multi-choice-error]')?.textContent).toBe('Failed to load data');
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search' }), { key: 'Escape' });
    // A team the link names still applies: the field says it could not be named, never "All".
    expect(screen.getByRole('combobox', { name: 'Team' }).textContent).toBe('Failed to load data');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('reads the failure once in the closed field and once in the open list, a chosen project kept as unavailable', () => {
    const onChange = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <ProjectFilter options={undefined} failed value={['p-open', 'p-done']} onChange={onChange} />
      </ThemeProvider>,
    );
    const field = screen.getByRole('combobox', { name: 'Project', hidden: true });
    expect(field.textContent).toBe('Failed to load data');
    fireEvent.mouseDown(field);
    const popover = document.querySelector('.MuiPopover-paper') as HTMLElement;
    expect(popover.textContent?.split('Failed to load data').length).toBe(2);
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => [option.textContent, option.getAttribute('aria-selected')])).toEqual([
      ['All projects', 'false'],
      ['Value no longer available', 'true'],
      ['Value no longer available', 'true'],
    ]);
    fireEvent.click(within(screen.getByRole('listbox')).getAllByRole('option')[1]);
    expect(onChange).toHaveBeenLastCalledWith(['p-done']);
  });

  it('keeps its width whatever it holds, and sums up what does not fit as +N', () => {
    // jsdom has no layout: the text box is 100 px wide and each character 10 px.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const width = this.hasAttribute('data-multi-choice-text') ? 100 : (this.getAttribute('data-text') ?? '').length * 10;
      return { width, height: 16, top: 0, left: 0, right: width, bottom: 16, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    try {
      render(
        <ThemeProvider theme={createAppTheme('light')}>
          <ProjectFilter options={PROJECTS} value={['p-open', 'p-hold', 'p-done']} onChange={() => {}} />
        </ThemeProvider>,
      );
      const field = screen.getByRole('combobox', { name: 'Project' });
      const box = screen.getByText('Project').parentElement as HTMLElement;
      expect(getComputedStyle(box).width).toBe('260px');
      expect(getComputedStyle(box).minWidth).toBe('260px');
      expect(field.textContent).toBe('PRJ-3 · Cellar probes+2');
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('reads and writes the identifiers the way the URLs carry them', () => {
    expect(idsFromParams(new URLSearchParams('projectIds=a,%20b,,c'), 'projectIds')).toEqual(['a', 'b', 'c']);
    expect(idsFromParams(new URLSearchParams(''), 'projectIds')).toEqual([]);
    expect(idsParam(['a', 'b'])).toBe('a,b');
    expect(idsParam([])).toBeUndefined();
    expect(idsParam(['a'], true)).toBeUndefined();
  });
});
