import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KanapDialogProvider } from '../../../../components/design';
import { createAppTheme } from '../../../../config/ThemeContext';
import i18n from '../../../../i18n';
import { formatShortDate } from '../../../../lib/dateFormat';
import { MemoryRouter } from 'react-router-dom';
import ProjectTimelineTab from './ProjectTimelineTab';
import {
  fitNameColumns,
  fixedWidth,
  MILESTONE_COLUMNS,
  NAME_MIN_WIDTH,
  PHASE_COLUMNS,
  PHASE_TEXT_CHROME,
} from './timelineColumns';

const auth = vi.hoisted(() => ({ tasksReader: true, tasksMember: false, roadmap: false }));
vi.mock('../../../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level: string) => (auth.tasksMember && resource === 'tasks' && level === 'member')
      || (auth.tasksReader && resource === 'tasks' && level === 'reader')
      || (auth.roadmap && (resource === 'portfolio_planning' || resource === 'portfolio_projects') && level === 'reader'),
  }),
}));

const get = vi.hoisted(() => vi.fn());
const apiDelete = vi.hoisted(() => vi.fn());
const patch = vi.hoisted(() => vi.fn());
vi.mock('../../../../api', () => ({ default: { get, post: vi.fn(), patch, delete: apiDelete } }));

vi.mock('../../components/ProjectTimeline', () => ({
  ProjectTimeline: ({ tableView }: any) => tableView,
}));

// A date field is a text box named by its hidden label, holding its day, disabled as the field is.
vi.mock('../../../../components/fields/DateEUField', () => ({
  default: (props: { label?: string; hideLabel?: boolean; valueYmd: string; onChangeYmd: (value: string) => void; disabled?: boolean }) => (
    <input
      aria-label={props.hideLabel ? props.label : undefined}
      value={props.valueYmd}
      disabled={props.disabled}
      onChange={(event) => props.onChangeYmd(event.target.value)}
    />
  ),
}));

vi.mock('../../../tasks/hooks/useDoneRequiresTime', () => ({
  useDoneRequiresTime: () => ({ runWithGuard: vi.fn() }),
}));

const FORM = {
  phases: [{
    id: 'phase-1',
    name: 'Cadrage',
    sequence: 0,
    status: 'pending',
    planned_start: null,
    planned_end: null,
  }],
  milestones: [],
};

/** The tab with its form held as the project's page holds it, so a typed name shows. */
function StatefulTimeline({ initial, ...props }: { initial: any } & Omit<React.ComponentProps<typeof ProjectTimelineTab>, 'form' | 'onSetForm'>) {
  const [form, setForm] = React.useState(initial);
  return <ProjectTimelineTab {...props} form={form} onSetForm={setForm} />;
}

function renderTimeline({
  canManage = true,
  form = FORM,
  tasks = [],
  onRefetch = vi.fn(async () => undefined),
  onUpdate = vi.fn(),
  stateful = false,
  roadmap = null,
}: {
  canManage?: boolean;
  form?: any;
  tasks?: any[];
  onRefetch?: () => Promise<unknown>;
  onUpdate?: (patch: Record<string, unknown>) => void;
  stateful?: boolean;
  roadmap?: unknown;
} = {}) {
  get.mockImplementation(async (url: string) => {
    if (url === '/portfolio/planning/roadmap') return { data: roadmap };
    if (url === '/portfolio/phase-templates') return { data: [] };
    if (url === '/portfolio/projects/project-1/tasks') return { data: tasks };
    return { data: [] };
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter>
          {stateful ? (
            <StatefulTimeline
              initial={form}
              canManage={canManage}
              projectId="project-1"
              onError={vi.fn()}
              onNavigateToTask={vi.fn()}
              onRefetch={onRefetch}
              onUpdate={onUpdate}
            />
          ) : (
            <ProjectTimelineTab
              canManage={canManage}
              form={form}
              projectId="project-1"
              onError={vi.fn()}
              onNavigateToTask={vi.fn()}
              onRefetch={onRefetch}
              onSetForm={vi.fn()}
              onUpdate={onUpdate}
            />
          )}
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { onRefetch, onUpdate };
}

async function openPhaseMenu() {
  const add = await screen.findByRole('button', { name: 'Add task to phase' });
  fireEvent.click(add);
  expect(await screen.findByText('Link existing task')).toBeInTheDocument();
}

const MILESTONE_FORM = {
  phases: [],
  milestones: [{
    id: 'milestone-1',
    name: 'Go live',
    phase_id: null,
    target_date: null,
    status: 'pending',
  }],
};

const TASKS = [{
  id: 'task-1',
  item_number: 1,
  phase_id: 'phase-1',
  title: 'Write the specification',
  assignee_name: 'Thomas Berger',
  start_date: '2026-01-05',
  due_date: '2026-02-05',
  status: 'in_progress',
}];

/** The milestone row's delete control has no accessible name of its own. */
function milestoneDeleteButton() {
  const icon = screen.getByTestId('DeleteIcon');
  const button = icon.closest('button');
  if (!button) throw new Error('milestone delete button missing');
  return button;
}

async function expectDeleteConfirm(message: string) {
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent(message);
  expect(within(dialog).getByRole('button', { name: 'Delete' }).className).toMatch(/action-danger/);
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  return dialog;
}

describe('ProjectTimelineTab task creation', () => {
  beforeEach(async () => {
    get.mockReset();
    apiDelete.mockReset();
    apiDelete.mockResolvedValue({ data: {} });
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('fr');
  });

  it('shows the tasks of a phase but changes and adds none without the tasks member right', async () => {
    auth.tasksMember = false;
    renderTimeline({ tasks: TASKS });

    expect(await screen.findByRole('button', { name: 'Add task to phase' })).toBeDisabled();
    fireEvent.click(await screen.findByLabelText('Show tasks'));
    const row = (await screen.findByRole('link', { name: 'Write the specification' })).closest('tr') as HTMLElement;
    expect(within(row).getByRole('combobox')).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows the phases without their tasks, and asks for none, without the tasks right', async () => {
    auth.tasksMember = false;
    auth.tasksReader = false;
    try {
      renderTimeline({ tasks: TASKS });
      expect(await screen.findByDisplayValue('Cadrage')).toBeInTheDocument();
      expect(screen.queryByLabelText('Show tasks')).toBeNull();
      expect(screen.queryByLabelText('Expand all')).toBeNull();
      expect(get).not.toHaveBeenCalledWith('/portfolio/projects/project-1/tasks');
    } finally {
      auth.tasksReader = true;
    }
  });

  it('shows the new task entry with the tasks member right', async () => {
    auth.tasksMember = true;
    renderTimeline();

    await openPhaseMenu();
    expect(screen.getByText('New task')).toBeInTheDocument();
  });

  it('says there are no milestones yet, in one line and without an alert', async () => {
    auth.tasksMember = false;
    renderTimeline();

    expect(await screen.findByText('No milestones yet.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('ProjectTimelineTab deletion', () => {
  beforeEach(async () => {
    get.mockReset();
    apiDelete.mockReset();
    apiDelete.mockResolvedValue({ data: {} });
    auth.tasksMember = false;
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('fr');
  });

  it('asks before deleting a phase, and sends the request only after Delete', async () => {
    const { onRefetch } = renderTimeline();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete phase' }));

    expect(apiDelete).not.toHaveBeenCalled();
    const dialog = await expectDeleteConfirm('Delete this phase?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(apiDelete).not.toHaveBeenCalled();
    expect(onRefetch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Delete phase' }));
    const again = await expectDeleteConfirm('Delete this phase?');
    fireEvent.click(within(again).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(apiDelete).toHaveBeenCalledTimes(1));
    expect(apiDelete).toHaveBeenCalledWith('/portfolio/projects/project-1/phases/phase-1');
    expect(onRefetch).toHaveBeenCalledTimes(1);
  });

  it('asks before deleting a milestone, and sends the request only after Delete', async () => {
    const { onRefetch } = renderTimeline({ form: MILESTONE_FORM });
    expect(await screen.findByDisplayValue('Go live')).toBeInTheDocument();
    fireEvent.click(milestoneDeleteButton());

    expect(apiDelete).not.toHaveBeenCalled();
    const dialog = await expectDeleteConfirm('Delete this milestone?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(apiDelete).not.toHaveBeenCalled();
    expect(onRefetch).not.toHaveBeenCalled();

    fireEvent.click(milestoneDeleteButton());
    const again = await expectDeleteConfirm('Delete this milestone?');
    fireEvent.click(within(again).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(apiDelete).toHaveBeenCalledTimes(1));
    expect(apiDelete).toHaveBeenCalledWith('/portfolio/projects/project-1/milestones/milestone-1');
    expect(onRefetch).toHaveBeenCalledTimes(1);
  });
});

describe('ProjectTimelineTab expanded phase', () => {
  beforeEach(async () => {
    get.mockReset();
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('fr');
  });

  it('keeps the task title of an expanded phase on the screen and clickable', async () => {
    renderTimeline({ tasks: TASKS });
    fireEvent.click(await screen.findByLabelText('Show tasks'));

    const link = await screen.findByRole('link', { name: 'Write the specification' });
    expect(link).toHaveAttribute('href', '/portfolio/tasks/T-1');
    // The title is cut with an ellipsis when the table is narrow: the whole of it stays in the
    // native tooltip.
    expect(link).toHaveAttribute('aria-description', 'Write the specification');
  });

  it('puts the dates and the status of a task in the columns of its phase', async () => {
    renderTimeline({ tasks: TASKS });
    fireEvent.click(await screen.findByLabelText('Show tasks'));
    const link = await screen.findByRole('link', { name: 'Write the specification' });
    // The task is a row of the phase table: its cells span the same columns as the header's.
    const row = link.closest('tr') as HTMLElement;
    const table = row.closest('table') as HTMLElement;
    const headers = Array.from(table.querySelectorAll('thead th'));
    const span = (cell: Element) => Number(cell.getAttribute('colspan') ?? 1);
    const columnOf = (cells: Element[], target: Element) => cells.slice(0, cells.indexOf(target)).reduce((sum, cell) => sum + span(cell), 0);
    const cells = Array.from(row.children);
    expect(cells.reduce((sum, cell) => sum + span(cell), 0)).toBe(headers.length);
    const statusCell = within(row).getByRole('combobox').closest('td') as Element;
    expect(columnOf(cells, statusCell)).toBe(headers.findIndex((header) => header.textContent === 'Status'));
    const nameCell = link.closest('td') as Element;
    expect(columnOf(cells, nameCell)).toBe(headers.findIndex((header) => header.textContent === 'Name'));
  });
});

describe('ProjectTimelineTab schedule', () => {
  beforeEach(async () => {
    get.mockReset();
    patch.mockReset();
    auth.tasksMember = false;
    // Today is 1 Apr 2027, inside the axis of the dates below: the strip reads the clock.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 3, 1, 12));
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    await i18n.changeLanguage('fr');
  });

  const SCHEDULED = {
    ...FORM,
    planned_start: '2027-03-08',
    planned_end: '2027-06-30',
    baseline_start_date: '2027-03-01',
    baseline_end_date: '2027-05-31',
    not_before: '2027-03-01',
    deadline: '2027-07-15',
    actual_start: '2027-03-08',
  };
  /** The templates and the tasks the tab reads once it opens, settled before the checks. */
  const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const day = (value: string) => formatShortDate(value, 'en');
  const strip = () => document.querySelector('.kanap-schedule-strip');
  const mark = (name: string) => strip()?.querySelector<HTMLElement>(`[data-mark="${name}"]`) ?? null;

  it('flags only outlying dates, including a milestone dated by its phase, without changing them', async () => {
    const milestone = MILESTONE_FORM.milestones[0];
    renderTimeline({ canManage: false, form: {
      ...SCHEDULED,
      phases: [{ ...FORM.phases[0], planned_end: '2027-07-01' }],
      milestones: [
        { ...milestone, phase_id: 'phase-1' },
        { ...milestone, id: 'm2', name: 'Early', target_date: '2027-03-07' },
        { ...milestone, id: 'm3', name: 'Start', target_date: SCHEDULED.planned_start },
        { ...milestone, id: 'm4', name: 'End', target_date: SCHEDULED.planned_end, phase_id: 'phase-1' },
      ],
    } });
    await settle();
    const flags = screen.getAllByRole('img', { name: 'Outside the planned project dates.' });
    expect(flags.map((icon) => icon.closest('tr')?.querySelector('input')?.value)).toEqual(['Cadrage', 'Go live', 'Early']);
    expect(patch).not.toHaveBeenCalled();
  });

  it('uses the available project boundary even if the other date is missing', async () => {
    renderTimeline({ form: {
      ...FORM, planned_end: '2027-06-30',
      phases: [{ ...FORM.phases[0], planned_start: '2027-07-01' }],
    } });
    await settle();
    expect(screen.getByRole('img', { name: 'Outside the planned project dates.' })).toBeVisible();
  });

  it('opens on the schedule, then the phases, the milestones and the dates', async () => {
    renderTimeline({ form: SCHEDULED });
    await settle();
    const titles = Array.from(document.querySelectorAll('.kanap-section-title')).map((title) => title.textContent);
    expect(titles).toEqual(['Schedule', 'Phases', 'Milestones', 'Actual and launch dates']);
  });

  const legend = () => Array.from(document.querySelectorAll<HTMLElement>('.kanap-schedule-legend [data-legend]'))
    .map((item) => [item.dataset.legend, item.textContent]);

  it('draws each date on the strip, its tooltip naming both dates of each part of the bar', async () => {
    renderTimeline({ form: SCHEDULED });
    await settle();
    // Axis from 1 Feb 2027 to 1 Aug 2027 (181 days): see scheduleStrip.test.ts. Started on 8 Mar:
    // lived up to today (1 Apr), then planned up to the planned end.
    expect(mark('bar-actual')?.style.left).toBe(`${(35 / 181) * 100}%`);
    expect(parseFloat(mark('bar-actual')!.style.width)).toBeCloseTo((25 / 181) * 100, 10);
    expect(mark('bar-actual')).toHaveAttribute('aria-label', `Actual start: ${day('2027-03-08')} · Today: ${day('2027-04-01')}`);
    expect(parseFloat(mark('bar-planned')!.style.left)).toBeCloseTo((60 / 181) * 100, 10);
    expect(mark('bar-planned')).toHaveAttribute('aria-label', `Today: ${day('2027-04-01')} · Planned end: ${day('2027-06-30')}`);
    expect(mark('bar-actual')).toHaveClass('ps-first');
    expect(mark('bar-planned')).toHaveClass('ps-last');
    expect(mark('baseline')).toHaveAttribute(
      'aria-label',
      `Start planned at launch: ${day('2027-03-01')} · End planned at launch: ${day('2027-05-31')}`,
    );
    expect(mark('not-before')).toHaveAttribute('aria-label', `Not before: ${day('2027-03-01')}`);
    expect(mark('deadline')).toHaveAttribute('aria-label', `Deadline: ${day('2027-07-15')} · Planned end: ${day('2027-06-30')}`);
    // The diamond stands at the end of 15 Jul, 165 days in.
    expect(parseFloat(mark('deadline')!.style.left)).toBeCloseTo((165 / 181) * 100, 10);
    // The actual start is the start of the bar: no mark of its own.
    expect(mark('actual-start')).toBeNull();
    expect(strip()!.querySelector('.ps-late')).toBeNull();
    expect(mark('deadline')).not.toHaveClass('ps-missed');
  });

  it('draws a project not started in its planned colour only', async () => {
    renderTimeline({ form: { ...SCHEDULED, actual_start: null } });
    await settle();
    expect(mark('bar-actual')).toBeNull();
    expect(mark('bar-planned')).toHaveAttribute('aria-label', `Planned start: ${day('2027-03-08')} · Planned end: ${day('2027-06-30')}`);
    expect(legend().map(([key]) => key)).toEqual(['planned', 'baseline', 'notBefore', 'deadline', 'today']);
  });

  it('draws a finished project as lived, to its actual end', async () => {
    renderTimeline({ form: { ...SCHEDULED, actual_end: '2027-03-31' } });
    await settle();
    expect(mark('bar-planned')).toBeNull();
    expect(mark('bar-actual')).toHaveAttribute('aria-label', `Actual start: ${day('2027-03-08')} · Actual end: ${day('2027-03-31')}`);
    expect(mark('deadline')).toHaveAttribute('aria-label', `Deadline: ${day('2027-07-15')} · Actual end: ${day('2027-03-31')}`);
    expect(legend()[0]).toEqual(['actual', 'Actual']);
    expect(legend().map(([key]) => key)).not.toContain('planned');
  });

  it('hatches the bar after a missed deadline and fills its diamond', async () => {
    renderTimeline({ form: { ...SCHEDULED, deadline: '2027-05-31' } });
    await settle();
    // The planned part runs from 2 Apr to 30 Jun (90 days), late from 1 Jun (60 days in).
    expect(mark('bar-actual')!.querySelector('.ps-late')).toBeNull();
    expect(mark('bar-planned')!.querySelector('.ps-late')).not.toBeNull();
    expect(parseFloat(mark('bar-planned')!.style.getPropertyValue('--ps-late-from'))).toBeCloseTo((60 / 90) * 100, 10);
    expect(mark('deadline')).toHaveClass('ps-missed');
    expect(mark('deadline')).toHaveAttribute('aria-label', `Deadline missed: ${day('2027-05-31')} · Planned end: ${day('2027-06-30')}`);
    expect(legend().map(([key]) => key)).toEqual(['actual', 'planned', 'baseline', 'notBefore', 'deadlineMissed', 'today']);
  });

  it('runs a project still open past its planned end and its deadline up to today, late', async () => {
    // Started 8 Mar, planned end 20 Mar and deadline 25 Mar behind; still running on 1 Apr.
    renderTimeline({ form: { ...FORM, actual_start: '2027-03-08', planned_end: '2027-03-20', deadline: '2027-03-25' } });
    await settle();
    expect(mark('bar-planned')).toBeNull();
    expect(mark('bar-actual')).toHaveAttribute('aria-label', `Actual start: ${day('2027-03-08')} · Today: ${day('2027-04-01')}`);
    expect(mark('bar-actual')!.querySelector('.ps-late')).not.toBeNull();
    expect(mark('deadline')).toHaveClass('ps-missed');
    expect(mark('deadline')).toHaveAttribute('aria-label', `Deadline missed: ${day('2027-03-25')} · Today: ${day('2027-04-01')}`);
    // The planned end left behind keeps its tick, named in the legend by the same tick.
    expect(mark('planned-end')).toHaveAttribute('aria-label', `Planned end: ${day('2027-03-20')}`);
    expect(mark('planned-end')).toHaveClass('ps-bar-point');
    expect(legend().map(([key]) => key)).toEqual(['actual', 'planned', 'deadlineMissed', 'today']);
    expect(document.querySelector('[data-legend="planned"] .ps-swatch-tick')).not.toBeNull();
    cleanup();
    // A planned end before the actual start: the same tick, on its day.
    renderTimeline({ form: { ...FORM, actual_start: '2027-03-08', planned_end: '2027-03-01' } });
    await settle();
    expect(mark('planned-end')).toHaveAttribute('aria-label', `Planned end: ${day('2027-03-01')}`);
    expect(parseFloat(mark('planned-end')!.style.left)).toBeLessThan(parseFloat(mark('bar-actual')!.style.left));
  });

  it('names in its legend the marks of this strip only', async () => {
    renderTimeline({ form: SCHEDULED });
    await settle();
    expect(legend()).toEqual([
      ['actual', 'Actual'],
      ['planned', 'Planned'],
      ['baseline', 'Planned at launch'],
      ['notBefore', 'Not before'],
      ['deadline', 'Deadline'],
      ['today', 'Today'],
    ]);
    cleanup();
    // Dates of 2028: today (2027) is off the axis.
    renderTimeline({ form: { ...FORM, planned_start: '2028-03-08', planned_end: '2028-06-30' } });
    await settle();
    expect(legend()).toEqual([['planned', 'Planned']]);
    expect(document.querySelector('[data-legend="planned"] .ps-swatch-bar')).not.toBeNull();
  });

  it('draws nothing for a date that is not set, and no strip without any date', async () => {
    renderTimeline({ form: { ...SCHEDULED, deadline: null, not_before: null } });
    await settle();
    expect(mark('bar-actual')).not.toBeNull();
    expect(mark('deadline')).toBeNull();
    expect(mark('not-before')).toBeNull();
    cleanup();
    renderTimeline();
    await settle();
    expect(strip()).toBeNull();
    expect(document.querySelector('.kanap-schedule-legend')).toBeNull();
    expect(screen.getByText('Schedule')).toBeInTheDocument();
  });

  it('holds the four dates of the project, each saved as the page saves the project', async () => {
    const { onUpdate } = renderTimeline({ form: SCHEDULED });
    await settle();
    expect(screen.getByRole('textbox', { name: 'Planned start' })).toHaveValue('2027-03-08');
    expect(screen.getByRole('textbox', { name: 'Planned end' })).toHaveValue('2027-06-30');
    expect(screen.getByRole('textbox', { name: 'Not before' })).toHaveValue('2027-03-01');
    expect(screen.getByRole('textbox', { name: 'Deadline' })).toHaveValue('2027-07-15');
    fireEvent.change(screen.getByRole('textbox', { name: 'Planned start' }), { target: { value: '2027-03-15' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Not before' }), { target: { value: '2027-02-01' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Deadline' }), { target: { value: '' } });
    expect((onUpdate as ReturnType<typeof vi.fn>).mock.calls).toEqual([
      [{ planned_start: '2027-03-15' }],
      [{ not_before: '2027-02-01' }],
      [{ deadline: null }],
    ]);
  });

  it('leaves the four dates readable and inert without the right to change the project', async () => {
    renderTimeline({ form: SCHEDULED, canManage: false });
    await settle();
    for (const name of ['Planned start', 'Planned end', 'Not before', 'Deadline']) {
      expect(screen.getByRole('textbox', { name })).toBeDisabled();
    }
    expect(screen.getByRole('textbox', { name: 'Deadline' })).toHaveValue('2027-07-15');
  });

  it('names the launch line by its day once the project has started, and keeps no planned line', async () => {
    renderTimeline({ form: SCHEDULED });
    await settle();
    const table = document.querySelector('.kanap-timeline-table') as HTMLElement;
    expect(within(table).getByText(`Planned at launch (${day('2027-03-08')})`)).toBeInTheDocument();
    expect(within(table).queryByText('Planned')).toBeNull();
    expect(within(table).getByText('End variance')).toBeInTheDocument();
    cleanup();
    renderTimeline({ form: { ...SCHEDULED, actual_start: null } });
    await settle();
    expect(within(document.querySelector('.kanap-timeline-table') as HTMLElement).getByText('Planned at launch')).toBeInTheDocument();
  });

  describe('the roadmap line', () => {
    const ON_ROADMAP = { ...SCHEDULED, id: 'project-1', item_number: 11, status: 'in_progress' };
    const roadmapAnswer = (over: Record<string, unknown> = {}) => ({
      projects: [{ key: 'project-1', id: 'project-1', ref: 'PRJ-11', start: '2027-03-08', end: '2027-07-16', ...over }],
    });
    const roadmapCalls = () => get.mock.calls.filter(([url]) => url === '/portfolio/planning/roadmap');
    afterEach(() => { auth.roadmap = false; });

    it('shows the start and end the roadmap computes, and its gap on the end, linked to the roadmap', async () => {
      auth.roadmap = true;
      renderTimeline({ form: ON_ROADMAP, roadmap: roadmapAnswer() });
      await settle();
      const row = await waitFor(() => {
        const found = document.querySelector('.kanap-timeline-table [data-row="roadmap"]') as HTMLElement | null;
        expect(found).not.toBeNull();
        return found!;
      });
      expect(within(row).getByRole('link', { name: 'Roadmap' })).toHaveAttribute('href', '/portfolio/planning?view=board&project=PRJ-11');
      expect(row.textContent).toContain(day('2027-03-08'));
      expect(row.textContent).toContain(day('2027-07-16'));
      // 16 July against the planned end of 30 June.
      expect(row.textContent).toContain('16d late');
      // The section then says it holds the roadmap's dates too.
      expect(Array.from(document.querySelectorAll('.kanap-section-title')).map((title) => title.textContent)).toContain('Actual, launch and roadmap dates');
    });

    it('asks nothing and shows no line without the planning right', async () => {
      renderTimeline({ form: ON_ROADMAP, roadmap: roadmapAnswer() });
      await settle();
      expect(roadmapCalls()).toHaveLength(0);
      expect(document.querySelector('[data-row="roadmap"]')).toBeNull();
    });

    it('asks nothing for a project the roadmap does not read', async () => {
      auth.roadmap = true;
      renderTimeline({ form: { ...ON_ROADMAP, status: 'done' }, roadmap: roadmapAnswer() });
      await settle();
      expect(roadmapCalls()).toHaveLength(0);
      expect(document.querySelector('[data-row="roadmap"]')).toBeNull();
    });

    it('shows no line for a project the roadmap does not compute', async () => {
      auth.roadmap = true;
      renderTimeline({ form: ON_ROADMAP, roadmap: roadmapAnswer({ start: null, end: null }) });
      await settle();
      await waitFor(() => expect(roadmapCalls()).toHaveLength(1));
      await settle();
      expect(document.querySelector('[data-row="roadmap"]')).toBeNull();
      cleanup();
      renderTimeline({ form: ON_ROADMAP, roadmap: { projects: [] } });
      await settle();
      expect(document.querySelector('[data-row="roadmap"]')).toBeNull();
    });
  });

  it('shows no end variance column without the launch line', async () => {
    renderTimeline({ form: { ...SCHEDULED, baseline_start_date: null, baseline_end_date: null } });
    await settle();
    const table = document.querySelector('.kanap-timeline-table') as HTMLElement;
    expect(within(table).queryByText('End variance')).toBeNull();
    expect(table.querySelectorAll('thead th')).toHaveLength(3);
  });

  it('marks a planned date given alone, and both dates when they are inverted', async () => {
    renderTimeline({ form: { ...FORM, planned_start: '2027-03-08' } });
    await settle();
    expect(mark('bar-planned')).toBeNull();
    expect(mark('bar-start')).toHaveAttribute('aria-label', `Planned start: ${day('2027-03-08')}`);
    // A date alone is drawn as a tick, and so is its legend.
    expect(document.querySelector('[data-legend="planned"] .ps-swatch-tick')).not.toBeNull();
    expect(document.querySelector('[data-legend="planned"] .ps-swatch-bar')).toBeNull();
    cleanup();
    renderTimeline({ form: { ...FORM, planned_start: '2027-06-30', planned_end: '2027-03-08', baseline_start_date: '2027-03-01' } });
    await settle();
    expect(mark('bar-planned')).toBeNull();
    expect(mark('bar-start')).not.toBeNull();
    expect(mark('bar-end')).toHaveAttribute('aria-label', `Planned end: ${day('2027-03-08')}`);
    expect(mark('baseline-start')).toHaveAttribute('aria-label', `Start planned at launch: ${day('2027-03-01')}`);
  });

  it('reaches every mark with the keyboard, from left to right', async () => {
    renderTimeline({ form: SCHEDULED });
    await settle();
    const marks = Array.from(strip()!.querySelectorAll<HTMLElement>('[data-mark]'));
    expect(marks.every((element) => element.tabIndex === 0)).toBe(true);
    const lefts = marks.map((element) => parseFloat(element.style.left));
    expect(lefts).toEqual([...lefts].sort((a, b) => a - b));
  });

  it('draws today as a line across the strip, named in the legend', async () => {
    const today = new Date();
    const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    renderTimeline({ form: { ...FORM, actual_start: ymd, planned_end: '2099-01-01', planned_start: ymd } });
    await settle();
    expect(mark('today')).toHaveClass('ps-today');
    expect(mark('bar-actual')).not.toBeNull();
    expect(legend().map(([key]) => key)).toEqual(['actual', 'planned', 'today']);
  });

  it('gives the name the width of the longest name, never under 240px, then the free width stays empty', () => {
    expect(NAME_MIN_WIDTH).toBe(240);
    const phases = fixedWidth(PHASE_COLUMNS);
    // Measured in Chromium at 150 % in German: "30 Sept. 2026" whole in a 121px date column,
    // "Abgeschlossen" whole in a 144px status column; the table holds in 855px beside the panel.
    expect(PHASE_COLUMNS.start).toBeGreaterThanOrEqual(121);
    expect(PHASE_COLUMNS.status).toBeGreaterThanOrEqual(144);
    expect(phases + NAME_MIN_WIDTH).toBeLessThanOrEqual(850);
    // A short name keeps 240px, a long one its own width, as long as the frame holds it.
    expect(fitNameColumns({ fixed: phases, name: 120, frame: 1135 })).toEqual({ name: 240, phase: null, width: phases + 240 });
    expect(fitNameColumns({ fixed: phases, name: 330.4, frame: 1135 })).toEqual({ name: 331, phase: null, width: phases + 331 });
    // A frame too narrow: the name gives way down to 240px, then the table scrolls.
    expect(fitNameColumns({ fixed: phases, name: 500, frame: 855 }).name).toBe(855 - phases);
    expect(fitNameColumns({ fixed: phases, name: 500, frame: 700 })).toEqual({ name: 240, phase: null, width: phases + 240 });
    // Before the frame is measured nothing gives way.
    expect(fitNameColumns({ fixed: phases, name: 500, frame: 0 }).name).toBe(500);
  });

  it("gives way with the milestone's name first, down to 240px, then with its phase", () => {
    const fixed = fixedWidth(MILESTONE_COLUMNS);
    // Everything holds: the name and the phase at their own widths.
    expect(fitNameColumns({ fixed, name: 310, phase: 243, phaseMin: 50, frame: 1135 })).toEqual({ name: 310, phase: 243, width: fixed + 553 });
    // 6px short: the name gives them.
    expect(fitNameColumns({ fixed, name: 310, phase: 243, phaseMin: 50, frame: fixed + 547 })).toEqual({ name: 304, phase: 243, width: fixed + 547 });
    // The name at 240px, the phase is cut to what is left.
    expect(fitNameColumns({ fixed, name: 310, phase: 243, phaseMin: 50, frame: fixed + 400 })).toEqual({ name: 240, phase: 160, width: fixed + 400 });
    // Then the phase keeps its header's width and the table scrolls.
    expect(fitNameColumns({ fixed, name: 310, phase: 243, phaseMin: 50, frame: fixed + 260 })).toEqual({ name: 240, phase: 50, width: fixed + 290 });
  });

  it('draws the tables at the widths of their definitions', async () => {
    renderTimeline({ form: { ...FORM, milestones: MILESTONE_FORM.milestones } });
    await settle();
    // A test page measures no text: every name takes the 240px floor.
    const phases = document.querySelector('.kanap-phases-table') as HTMLElement;
    expect(phases.style.width).toBe(`${fixedWidth(PHASE_COLUMNS) + NAME_MIN_WIDTH}px`);
    expect(within(phases).getByRole('columnheader', { name: 'Status' }).style.width).toBe(`${PHASE_COLUMNS.status}px`);
    expect(within(phases).getByRole('columnheader', { name: 'Name' }).style.width).toBe(`${NAME_MIN_WIDTH}px`);
    const milestones = document.querySelector('.kanap-milestones-table') as HTMLElement;
    expect(within(milestones).getByRole('columnheader', { name: 'Name' }).style.width).toBe(`${NAME_MIN_WIDTH}px`);
    // The phase column holds its header at least.
    const phaseHead = within(milestones).getByRole('columnheader', { name: 'Phase' });
    expect(parseFloat(phaseHead.style.width)).toBeGreaterThan(PHASE_TEXT_CHROME);
    expect(milestones.style.width).toBe(`${fixedWidth(MILESTONE_COLUMNS) + NAME_MIN_WIDTH + parseFloat(phaseHead.style.width)}px`);
    // A table too wide scrolls in its own frame, never the tab.
    expect(phases.parentElement).toHaveClass('kanap-table-frame');
    expect(milestones.parentElement).toHaveClass('kanap-table-frame');
  });

  it('widens the name column to a long name', async () => {
    const long = 'Documentation, competence transfer and handover to the support teams';
    renderTimeline({ form: { ...FORM, phases: [{ ...FORM.phases[0], name: long }] } });
    await settle();
    const phases = document.querySelector('.kanap-phases-table') as HTMLElement;
    const name = within(phases).getByRole('columnheader', { name: 'Name' });
    expect(parseFloat(name.style.width)).toBeGreaterThan(NAME_MIN_WIDTH);
    expect(phases.style.width).toBe(`${fixedWidth(PHASE_COLUMNS) + parseFloat(name.style.width)}px`);
  });

  it('gives an emptied phase or milestone name back on leaving the field, and sends nothing', async () => {
    renderTimeline({ form: { ...FORM, milestones: MILESTONE_FORM.milestones }, stateful: true });
    await settle();
    const phaseName = screen.getByDisplayValue('Cadrage');
    fireEvent.focus(phaseName);
    fireEvent.change(phaseName, { target: { value: '   ' } });
    expect(phaseName).toHaveValue('   ');
    fireEvent.blur(phaseName);
    await settle();
    expect(phaseName).toHaveValue('Cadrage');
    const milestoneName = screen.getByDisplayValue('Go live');
    fireEvent.focus(milestoneName);
    fireEvent.change(milestoneName, { target: { value: '' } });
    fireEvent.blur(milestoneName);
    await settle();
    expect(milestoneName).toHaveValue('Go live');
    expect(patch).not.toHaveBeenCalled();
    // A name given is saved as before.
    fireEvent.focus(phaseName);
    fireEvent.change(phaseName, { target: { value: 'Framing' } });
    fireEvent.blur(phaseName);
    await settle();
    expect(patch).toHaveBeenCalledWith('/portfolio/projects/project-1/phases/phase-1', { name: 'Framing' });
  });

  it("keeps the milestones' phase column while a linked phase's name is emptied in typing", async () => {
    const form = {
      ...FORM,
      phases: [{ ...FORM.phases[0], name: 'Documentation and competence transfer' }],
      milestones: [{ ...MILESTONE_FORM.milestones[0], phase_id: 'phase-1' }],
    };
    renderTimeline({ form, stateful: true });
    await settle();
    const milestones = document.querySelector('.kanap-milestones-table') as HTMLElement;
    const phaseHead = within(milestones).getByRole('columnheader', { name: 'Phase' });
    const width = phaseHead.style.width;
    const phaseName = screen.getByDisplayValue('Documentation and competence transfer');
    fireEvent.focus(phaseName);
    fireEvent.change(phaseName, { target: { value: '' } });
    expect(phaseHead.style.width).toBe(width);
    fireEvent.change(phaseName, { target: { value: 'Doc' } });
    expect(parseFloat(phaseHead.style.width)).toBeLessThan(parseFloat(width));
  });
});
