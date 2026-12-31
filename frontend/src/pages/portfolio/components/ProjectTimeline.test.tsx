// West of Greenwich, a day read at midnight UTC falls on the day before.
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/New_York';

import { useEffect, type ReactElement, type ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';

type Task = { id: string; type: string; start: Date; end: Date };
type GanttProps = { tasks: Task[]; end: Date; onUpdateTask: (ev: unknown) => Promise<void>; init: (chart: unknown) => void; taskTemplate: (row: { data: unknown }) => ReactElement };
type DragGuard = (ev: { id: string }) => boolean;
const gantt = vi.hoisted(() => ({ props: undefined as unknown, mounts: 0, guards: {} as Record<string, DragGuard> }));
const api = vi.hoisted(() => ({ patch: vi.fn() }));
const png = vi.hoisted(() => ({ exportProjectTimelineGanttAsPng: vi.fn() }));

vi.mock('../../../api', () => ({ default: api }));
vi.mock('./project-timeline-png', () => png);
vi.mock('@svar-ui/react-gantt/style.css', () => ({}));
vi.mock('@svar-ui/react-gantt', () => ({
  registerScaleUnit: () => undefined,
  WillowDark: ({ children }: { children: ReactNode }) => <div data-testid="willow-dark">{children}</div>,
  Gantt: (props: GanttProps) => {
    gantt.props = props;
    useEffect(() => {
      gantt.mounts += 1;
      props.init({
        exec: () => undefined,
        getState: () => ({}),
        intercept: (event: string, guard: DragGuard) => { gantt.guards[event] = guard; },
      });
      // The library calls `init` once, when the chart is mounted.
    }, []);
    return <div data-testid="gantt" />;
  },
}));

import { ProjectTimeline } from './ProjectTimeline';

const props = () => gantt.props as GanttProps;

describe('Project timeline days, west of Greenwich', () => {
  beforeEach(async () => {
    api.patch.mockReset();
    api.patch.mockResolvedValue({ data: {} });
    png.exportProjectTimelineGanttAsPng.mockReset();
    await i18n.loadNamespaces(['portfolio', 'errors']);
    await i18n.changeLanguage('en');
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <ProjectTimeline
            projectId="prj-1"
            phases={[{ id: 'ph-1', name: 'Launch', planned_start: '2026-12-14', planned_end: '2026-12-14', status: 'pending', sequence: 1 }]}
            milestones={[{ id: 'ms-1', name: 'Opening', target_date: '2099-12-31', status: 'pending', phase_id: null }]}
            onUpdate={() => undefined}
            canManage
            tableView={null}
          />
        </KanapDialogProvider>
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Gantt' }));
  });

  it('draws a one-day phase from its day to the next, and a milestone on its day', () => {
    const [phase, milestone] = props().tasks;
    expect(phase).toMatchObject({ type: 'task', start: new Date(2026, 11, 14), end: new Date(2026, 11, 15) });
    expect(milestone).toMatchObject({ type: 'milestone', start: new Date(2099, 11, 31), end: new Date(2099, 11, 31) });
  });

  it('closes the chart after its last visible day, and exports that day included', () => {
    expect(props().end).toEqual(new Date(2100, 0, 1));
    fireEvent.click(screen.getByRole('button', { name: 'Export as image' }));
    expect(png.exportProjectTimelineGanttAsPng.mock.calls[0][0]).toMatchObject({ rangeEnd: new Date(2099, 11, 31) });
  });

  it('saves the days the bar covers', async () => {
    await props().onUpdateTask({ id: 'ph-1', task: { start: new Date(2026, 11, 14), end: new Date(2026, 11, 19) } });
    expect(api.patch).toHaveBeenCalledWith('/portfolio/projects/prj-1/phases/ph-1', {
      planned_start: '2026-12-14',
      planned_end: '2026-12-18',
    });
  });
});

describe('Project timeline gestures', () => {
  const onUpdate = vi.fn();
  const day = (d: number) => new Date(2026, 11, d);

  beforeEach(async () => {
    api.patch.mockReset();
    api.patch.mockResolvedValue({ data: {} });
    onUpdate.mockReset();
    gantt.mounts = 0;
    gantt.guards = {};
    await i18n.loadNamespaces(['portfolio', 'errors']);
    await i18n.changeLanguage('en');
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <ProjectTimeline
            projectId="prj-1"
            phases={[{ id: 'ph-1', name: 'Launch', planned_start: '2026-12-14', planned_end: '2026-12-18', status: 'pending', sequence: 1 }]}
            milestones={[{ id: 'ms-1', name: 'Opening', target_date: '2026-12-18', status: 'pending', phase_id: 'ph-1' }]}
            onUpdate={onUpdate}
            canManage
            tableView={null}
          />
        </KanapDialogProvider>
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Gantt' }));
  });

  // The library sends the whole task after the gesture, with an exclusive end.
  const drop = (id: string, start: Date, end: Date) => act(async () => {
    await props().onUpdateTask({ id, task: { start, end } });
  });

  it.each([
    ['a stretch', day(14), day(26), { planned_start: '2026-12-14', planned_end: '2026-12-25' }],
    ['a move', day(21), day(26), { planned_start: '2026-12-21', planned_end: '2026-12-25' }],
  ])('saves %s once, then reads the data again', async (_gesture, start, end, dates) => {
    await drop('ph-1', start, end);
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(api.patch).toHaveBeenCalledWith('/portfolio/projects/prj-1/phases/ph-1', dates);
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(gantt.mounts).toBe(1);
  });

  it('sends nothing when the dates have not changed', async () => {
    await drop('ph-1', day(14), day(19));
    expect(api.patch).not.toHaveBeenCalled();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('shows the refusal of the server, then draws the original dates again', async () => {
    api.patch.mockRejectedValue({ response: { status: 400, data: { message: 'The project is closed' } } });
    let done: Promise<void> | undefined;
    act(() => { done = props().onUpdateTask({ id: 'ph-1', task: { start: day(21), end: day(26) } }); });
    expect(await screen.findByText('The project is closed')).toBeTruthy();
    expect(gantt.mounts).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await act(async () => { await done; });
    await waitFor(() => expect(gantt.mounts).toBe(2));
    expect(props().tasks[0]).toMatchObject({ id: 'ph-1', start: day(14), end: day(19) });
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it('keeps a milestone still, and lets a phase move', async () => {
    expect(gantt.guards['drag-task']({ id: 'milestone-ms-1' })).toBe(false);
    expect(gantt.guards['drag-task']({ id: 'ph-1' })).toBe(true);
    await drop('milestone-ms-1', day(21), day(21));
    expect(api.patch).not.toHaveBeenCalled();
  });
});

describe('Project timeline theme', () => {
  beforeEach(async () => {
    png.exportProjectTimelineGanttAsPng.mockReset();
    await i18n.loadNamespaces(['portfolio', 'errors']);
    await i18n.changeLanguage('en');
  });

  it.each([
    { mode: 'dark', bar: '#60A5FA', text: 'rgba(0, 0, 0, 0.87)', milestone: '#F87171' },
    { mode: 'light', bar: '#1D4ED8', text: '#fff', milestone: '#B91C1C' },
  ] as const)('draws the chart in $mode mode, on the page and full screen, and exports it in light colours', ({ mode, bar, text, milestone }) => {
    render(
      <ThemeProvider theme={createAppTheme(mode)}>
        <KanapDialogProvider>
          <ProjectTimeline
            projectId="prj-1"
            phases={[{ id: 'ph-1', name: 'Launch', planned_start: '2026-12-14', planned_end: '2026-12-18', status: 'in_progress', sequence: 1 }]}
            milestones={[{ id: 'ms-1', name: 'Opening', target_date: '2026-12-18', status: 'missed', phase_id: 'ph-1' }]}
            onUpdate={() => undefined}
            canManage
            tableView={null}
          />
        </KanapDialogProvider>
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Gantt' }));
    const darkCharts = () => screen.getAllByTestId('gantt').filter((chart) => chart.closest('[data-testid="willow-dark"]'));
    expect(darkCharts()).toHaveLength(mode === 'dark' ? 1 : 0);

    const [phaseTask, milestoneTask] = props().tasks;
    expect(props().taskTemplate({ data: phaseTask }).props.style).toMatchObject({ backgroundColor: bar, color: text });
    // The diamond stands inside its tooltip.
    expect(props().taskTemplate({ data: milestoneTask }).props.children.props.style).toMatchObject({ backgroundColor: milestone });

    fireEvent.click(screen.getByRole('button', { name: 'Export as image' }));
    expect(png.exportProjectTimelineGanttAsPng.mock.calls[0][0].rows.map((row: { color: string }) => row.color))
      .toEqual(['#1D4ED8', '#B91C1C']);

    fireEvent.click(screen.getByRole('button', { name: 'Fullscreen' }));
    expect(screen.getAllByTestId('gantt')).toHaveLength(2);
    expect(darkCharts()).toHaveLength(mode === 'dark' ? 2 : 0);
  });
});
