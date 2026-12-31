// West of Greenwich, a day read at midnight UTC falls on the day before.
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/New_York';

import { useEffect, type ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';

type Task = Record<string, unknown> & { start: Date; end: Date };
type GanttProps = { tasks: Task[]; taskTemplate: (arg: { data: Task }) => ReactNode };
const gantt = vi.hoisted(() => ({
  props: undefined as unknown,
  update: undefined as undefined | ((ev: unknown) => Promise<void>),
  mounts: 0,
  guards: {} as Record<string, (ev: { id: string }) => boolean>,
}));
const api = vi.hoisted(() => ({ patch: vi.fn() }));

vi.mock('../../../api', () => ({ default: api }));
vi.mock('../../../components/workspace/TextTooltip', () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => <div data-testid="tooltip" data-title={title}>{children}</div>,
}));
vi.mock('@svar-ui/react-gantt/style.css', () => ({}));
vi.mock('@svar-ui/react-gantt', () => ({
  registerScaleUnit: () => undefined,
  Gantt: (props: { init?: (chart: unknown) => void }) => {
    gantt.props = props;
    useEffect(() => { gantt.mounts += 1; }, []);
    props.init?.({
      exec: () => undefined,
      getState: () => ({}),
      intercept: (event: string, guard: (ev: { id: string }) => boolean) => { gantt.guards[event] = guard; },
      on: (event: string, handler: (ev: unknown) => Promise<void>) => {
        if (event === 'update-task') gantt.update = handler;
      },
    });
    return null;
  },
}));

import { PortfolioGantt } from './PortfolioGantt';

const renderChart = (project = {}) => render(
  <ThemeProvider theme={createAppTheme('light')}>
    <KanapDialogProvider>
      <MemoryRouter>
        <PortfolioGantt
          projects={[{
            id: 'prj-1', name: 'Cheese track', status: 'planned', category_id: null, execution_progress: 0,
            planned_start: '2026-12-14', planned_end: '2026-12-18', ...project,
          }]}
          milestones={[{ id: 'ms-1', project_id: 'prj-1', name: 'Opening', target_date: '2026-12-16', status: 'pending', project_name: 'Cheese track' }]}
          dependencies={[]}
        />
      </MemoryRouter>
    </KanapDialogProvider>
  </ThemeProvider>,
);
const tasks = () => (gantt.props as GanttProps).tasks;

describe('Planning timeline days, west of Greenwich', () => {
  beforeEach(async () => {
    api.patch.mockReset();
    api.patch.mockResolvedValue({ data: {} });
    await i18n.loadNamespaces(['portfolio', 'errors']);
    await i18n.changeLanguage('en');
  });

  it('draws a project over its first and last days, and a milestone on its day', () => {
    renderChart();
    expect(tasks()[0]).toMatchObject({ start: new Date(2026, 11, 14), end: new Date(2026, 11, 19) });
    expect(tasks()[1]).toMatchObject({ start: new Date(2026, 11, 16), end: new Date(2026, 11, 16) });
  });

  it('saves the days the bar was dropped on', async () => {
    renderChart();
    await act(async () => {
      await gantt.update?.({ id: 'prj-1', task: { start: new Date(2026, 11, 14), end: new Date(2026, 11, 19) } });
    });
    expect(api.patch).toHaveBeenCalledWith('/portfolio/projects/prj-1', { planned_start: '2026-12-14', planned_end: '2026-12-18' });
  });

  it('keeps the dates of the record in the tooltip, and shades whole inactive days', () => {
    renderChart({
      planned_start: '2026-12-07',
      planned_end: '2026-12-27',
      historical_start: '2026-11-30',
      active_week_starts: ['2026-12-07', '2026-12-21'],
    });
    const task = tasks()[0];
    expect(task).toMatchObject({ _sleepLeadDays: 7, _activeSpanDays: 21 });
    const bar = render(<>{(gantt.props as GanttProps).taskTemplate({ data: task })}</>);
    const title = bar.getByTestId('tooltip').getAttribute('data-title');
    expect(title).toContain('07/12');
    expect(title).toContain('27/12');
    expect(title).not.toContain('28/12');
    expect(title).toContain('30/11');
    expect(title).toContain('14/12 → 18/12');
    // Monday 14 to Friday 18: five days of twenty-one, seven days in.
    const gap = [...bar.container.querySelectorAll<HTMLElement>('div')].find((div) => div.style.width.startsWith('23.8'));
    expect(gap?.style.left).toMatch(/^33\.33/);
  });

  it('puts the bar back when the server refuses the dates', async () => {
    api.patch.mockRejectedValue({ response: { status: 400, data: { message: 'The project is closed' } } });
    gantt.mounts = 0;
    renderChart();
    expect(gantt.mounts).toBe(1);
    let done: Promise<void> | undefined;
    act(() => { done = gantt.update?.({ id: 'prj-1', task: { start: new Date(2026, 11, 21), end: new Date(2026, 11, 26) } }); });
    expect(await screen.findByText('The project is closed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await act(async () => { await done; });
    await waitFor(() => expect(gantt.mounts).toBe(2));
    expect(tasks()[0]).toMatchObject({ start: new Date(2026, 11, 14), end: new Date(2026, 11, 19) });
  });

  it('keeps a milestone still, and lets a project move', () => {
    renderChart();
    expect(gantt.guards['drag-task']({ id: 'milestone-ms-1' })).toBe(false);
    expect(gantt.guards['drag-task']({ id: 'prj-1' })).toBe(true);
  });
});
