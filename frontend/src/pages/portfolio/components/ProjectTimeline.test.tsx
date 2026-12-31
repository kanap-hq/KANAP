// West of Greenwich, a day read at midnight UTC falls on the day before.
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'America/New_York';

import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';

type Task = { id: string; type: string; start: Date; end: Date };
type GanttProps = { tasks: Task[]; end: Date; onupdatetask: (ev: unknown) => Promise<void> };
const gantt = vi.hoisted(() => ({ props: undefined as unknown }));
const api = vi.hoisted(() => ({ patch: vi.fn() }));
const png = vi.hoisted(() => ({ exportProjectTimelineGanttAsPng: vi.fn() }));

vi.mock('../../../api', () => ({ default: api }));
vi.mock('./project-timeline-png', () => png);
vi.mock('@svar-ui/react-gantt/style.css', () => ({}));
vi.mock('@svar-ui/react-gantt', () => ({
  registerScaleUnit: () => undefined,
  Gantt: (props: unknown) => {
    gantt.props = props;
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
    await props().onupdatetask({ id: 'ph-1', task: { start: new Date(2026, 11, 14), end: new Date(2026, 11, 19) } });
    expect(api.patch).toHaveBeenCalledWith('/portfolio/projects/prj-1/phases/ph-1', {
      planned_start: '2026-12-14',
      planned_end: '2026-12-18',
    });
  });
});
