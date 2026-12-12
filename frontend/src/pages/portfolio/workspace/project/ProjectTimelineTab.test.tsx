import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KanapDialogProvider } from '../../../../components/design';
import { createAppTheme } from '../../../../config/ThemeContext';
import i18n from '../../../../i18n';
import { formatShortDate } from '../../../../lib/dateFormat';
import ProjectTimelineTab, {
  MILESTONE_COLUMNS,
  NAME_MIN_WIDTH,
  PHASE_COLUMNS,
  tableMinWidth,
} from './ProjectTimelineTab';

const auth = vi.hoisted(() => ({ tasksMember: false }));
vi.mock('../../../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level: string) => auth.tasksMember && resource === 'tasks' && level === 'member',
  }),
}));

const get = vi.hoisted(() => vi.fn());
const apiDelete = vi.hoisted(() => vi.fn());
vi.mock('../../../../api', () => ({ default: { get, post: vi.fn(), patch: vi.fn(), delete: apiDelete } }));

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

function renderTimeline({
  canManage = true,
  form = FORM,
  tasks = [],
  onRefetch = vi.fn(async () => undefined),
  onUpdate = vi.fn(),
}: {
  canManage?: boolean;
  form?: any;
  tasks?: any[];
  onRefetch?: () => Promise<unknown>;
  onUpdate?: (patch: Record<string, unknown>) => void;
} = {}) {
  get.mockImplementation(async (url: string) => {
    if (url === '/portfolio/phase-templates') return { data: [] };
    if (url === '/portfolio/projects/project-1/tasks') return { data: tasks };
    return { data: [] };
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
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
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { onRefetch, onUpdate };
}

async function openPhaseMenu() {
  const add = await screen.findByTitle('Add task to phase');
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

  it('hides the new task entry without the tasks member right', async () => {
    auth.tasksMember = false;
    renderTimeline();

    await openPhaseMenu();
    expect(screen.queryByText('New task')).toBeNull();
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
    fireEvent.click(await screen.findByTitle('Delete phase'));

    expect(apiDelete).not.toHaveBeenCalled();
    const dialog = await expectDeleteConfirm('Delete this phase?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(apiDelete).not.toHaveBeenCalled();
    expect(onRefetch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTitle('Delete phase'));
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
    expect(link).toHaveAttribute('title', 'Write the specification');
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
    auth.tasksMember = false;
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    cleanup();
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
  const day = (value: string) => formatShortDate(value, 'en', { year: 'always' });
  const strip = () => document.querySelector('.kanap-schedule-strip');
  const mark = (name: string) => strip()?.querySelector<HTMLElement>(`[data-mark="${name}"]`) ?? null;

  it('opens on the schedule, then the phases, the milestones and the dates', async () => {
    renderTimeline({ form: SCHEDULED });
    await settle();
    const titles = Array.from(document.querySelectorAll('.kanap-section-title')).map((title) => title.textContent);
    expect(titles).toEqual(['Schedule', 'Phases', 'Milestones', 'Actual and launch dates']);
  });

  it('draws each date on the strip, its tooltip naming it', async () => {
    renderTimeline({ form: SCHEDULED });
    await settle();
    // Axis from 1 Feb 2027 to 1 Aug 2027 (181 days): see scheduleStrip.test.ts.
    expect(mark('planned')?.style.left).toBe(`${(35 / 181) * 100}%`);
    expect(mark('planned')).toHaveAttribute('aria-label', `Planned: ${day('2027-03-08')} to ${day('2027-06-30')}`);
    expect(mark('baseline')).toHaveAttribute('aria-label', `Planned at launch: ${day('2027-03-01')} to ${day('2027-05-31')}`);
    expect(mark('not-before')).toHaveAttribute('aria-label', `Not before: ${day('2027-03-01')}`);
    expect(mark('deadline')).toHaveAttribute('aria-label', `Deadline: ${day('2027-07-15')}`);
    expect(mark('actual-start')).toHaveAttribute('aria-label', `Actual start: ${day('2027-03-08')}`);
  });

  it('draws nothing for a date that is not set, and no strip without any date', async () => {
    renderTimeline({ form: { ...SCHEDULED, deadline: null, not_before: null } });
    await settle();
    expect(mark('planned')).not.toBeNull();
    expect(mark('deadline')).toBeNull();
    expect(mark('not-before')).toBeNull();
    cleanup();
    renderTimeline();
    await settle();
    expect(strip()).toBeNull();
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
    expect(within(table).getByText(`Planned at launch (${formatShortDate('2027-03-08', 'en')})`)).toBeInTheDocument();
    expect(within(table).queryByText('Planned')).toBeNull();
    expect(within(table).getByText('End variance')).toBeInTheDocument();
    cleanup();
    renderTimeline({ form: { ...SCHEDULED, actual_start: null } });
    await settle();
    expect(within(document.querySelector('.kanap-timeline-table') as HTMLElement).getByText('Planned at launch')).toBeInTheDocument();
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
    expect(mark('planned')).toBeNull();
    expect(mark('planned-start')).toHaveAttribute('aria-label', `Planned start: ${day('2027-03-08')}`);
    cleanup();
    renderTimeline({ form: { ...FORM, planned_start: '2027-06-30', planned_end: '2027-03-08', baseline_start_date: '2027-03-01' } });
    await settle();
    expect(mark('planned')).toBeNull();
    expect(mark('planned-start')).not.toBeNull();
    expect(mark('planned-end')).toHaveAttribute('aria-label', `Planned end: ${day('2027-03-08')}`);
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

  it('keeps today and the actual start apart when they fall on the same day', async () => {
    const today = new Date();
    const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    renderTimeline({ form: { ...FORM, actual_start: ymd, planned_end: '2099-01-01', planned_start: ymd } });
    await settle();
    expect(mark('today')).not.toBeNull();
    expect(mark('actual-start')).not.toBeNull();
    // Today is a line across the strip; the actual start a triangle above the bar.
    expect(mark('today')).toHaveClass('ps-today');
    expect(mark('actual-start')).toHaveClass('ps-actual');
  });

  it('gives the name the only free column, never under 240px, and both tables fit in 855px beside the panel', () => {
    // The column definitions the tables are drawn from: every column but the name has a fixed width.
    for (const columns of [PHASE_COLUMNS, MILESTONE_COLUMNS] as Array<Record<string, number | null>>) {
      const free = Object.entries(columns).filter(([, width]) => width == null).map(([key]) => key);
      expect(free).toEqual(['name']);
      // The table's frame is 855px at 1440px and 150 % with the properties panel open.
      expect(tableMinWidth(columns)).toBeLessThanOrEqual(855);
      const fixed = Object.values(columns).reduce<number>((sum, width) => sum + (width ?? 0), 0);
      expect(tableMinWidth(columns) - fixed).toBe(NAME_MIN_WIDTH);
    }
    expect(NAME_MIN_WIDTH).toBe(240);
    // Measured in Chromium at 150 % in a 855px frame, in German: "30 Sept. 2026" whole in a 121px
    // date column, "Abgeschlossen" whole in a 144px status column, 7px before the select's arrow.
    expect(PHASE_COLUMNS.start).toBeGreaterThanOrEqual(121);
    expect(PHASE_COLUMNS.status).toBeGreaterThanOrEqual(144);
    expect(tableMinWidth(PHASE_COLUMNS)).toBeLessThanOrEqual(850);
  });

  it('draws the tables at the widths of their definitions', async () => {
    renderTimeline({ form: { ...FORM, milestones: MILESTONE_FORM.milestones } });
    await settle();
    const phases = document.querySelector('.kanap-phases-table') as HTMLElement;
    expect(phases.style.minWidth).toBe(`${tableMinWidth(PHASE_COLUMNS)}px`);
    expect(within(phases).getByRole('columnheader', { name: 'Status' }).style.width).toBe(`${PHASE_COLUMNS.status}px`);
    expect(within(phases).getByRole('columnheader', { name: 'Name' }).style.width).toBe('');
    const milestones = document.querySelector('.kanap-milestones-table') as HTMLElement;
    expect(milestones.style.minWidth).toBe(`${tableMinWidth(MILESTONE_COLUMNS)}px`);
    // A table too wide scrolls in its own frame, never the tab.
    expect(phases.parentElement).toHaveClass('kanap-table-frame');
    expect(milestones.parentElement).toHaveClass('kanap-table-frame');
  });
});
