import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../../config/ThemeContext';
import ProjectEffortTab from './ProjectEffortTab';
import enPortfolio from '../../../../locales/en/portfolio.json';

// A stable t that reads the English portfolio strings, so labels read as users see them.
const { t } = vi.hoisted(() => {
  const lookup = (key: string): unknown => key.replace(/^portfolio:/, '').split('.')
    .reduce<any>((node, part) => (node == null ? undefined : node[part]), enPortfolio);
  let enPortfolio: any = {};
  return {
    t: Object.assign((key: string, options?: Record<string, unknown>) => {
      const value = lookup(key);
      if (typeof value !== 'string') return key;
      return value.replace(/{{(\w+)}}/g, (_, name) => String(options?.[name] ?? ''));
    }, { load: (resource: unknown) => { enPortfolio = resource; } }),
  };
});
t.load(enPortfolio);

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t,
    i18n: {
      language: 'en',
      resolvedLanguage: 'en',
    },
    ready: true,
  }),
}));

vi.mock('../../../../api', () => ({
  default: {
    delete: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
}));

vi.mock('../../../../i18n/useLocale', () => ({
  useLocale: () => 'en-GB',
}));

vi.mock('../../../../components/design', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../components/design')>()),
  useKanapDialogs: () => ({
    confirm: vi.fn(async () => true),
  }),
}));

vi.mock('../../components/EffortAllocationDialog', () => ({
  default: () => null,
}));

vi.mock('../../components/LogTimeDialog', () => ({
  default: () => null,
}));

const theme = createAppTheme('light');

const baseForm = {
  id: 'project-1',
  execution_progress: 25,
  estimated_effort_it: 12,
  estimated_effort_business: 8,
  actual_effort_it: 0,
  actual_effort_business: 0,
  baseline_effort_it: null,
  baseline_effort_business: null,
  time_entries: [],
  it_lead_id: null,
  it_lead: null,
  it_team: [],
  business_lead_id: null,
  business_lead: null,
  business_team: [],
};

function renderEffortTab({
  canManage = true,
  form = baseForm,
  onUpdate = vi.fn<(patch: any) => void>(),
  taskTimeSummary = { it_hours: 0, business_hours: 0, total_hours: 0 },
  tasksRead = true,
  taskTimeEntries = [],
}: {
  canManage?: boolean;
  form?: any;
  onUpdate?: ReturnType<typeof vi.fn<(patch: any) => void>>;
  taskTimeSummary?: { it_hours: number; business_hours: number; total_hours: number };
  tasksRead?: boolean;
  taskTimeEntries?: any[];
} = {}) {
  const result = render(
    <ThemeProvider theme={theme}>
      <ProjectEffortTab
        businessAllocationData={null}
        canContributeToProject
        canManage={canManage}
        canProjectAdmin={canManage}
        form={form}
        itAllocationData={null}
        onError={vi.fn()}
        onRefetch={vi.fn(async () => undefined)}
        onRefetchBusinessAlloc={vi.fn(async () => undefined)}
        onRefetchItAlloc={vi.fn(async () => undefined)}
        onUpdate={onUpdate}
        profileId="user-1"
        projectId="project-1"
        taskTimeEntries={taskTimeEntries}
        taskTimeSummary={tasksRead ? taskTimeSummary : undefined}
      />
    </ThemeProvider>,
  );

  return { ...result, onUpdate };
}

describe('ProjectEffortTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the effort controls with mocked update props', () => {
    renderEffortTab();

    expect(screen.getByLabelText('IT estimated effort in MD')).toHaveValue(12);
    expect(screen.getByLabelText('Business estimated effort in MD')).toHaveValue(8);
    expect(screen.getByRole('slider')).toBeInTheDocument();
  });

  it('commits the IT estimate once on blur and not per keystroke', () => {
    const onUpdate = vi.fn();
    renderEffortTab({ onUpdate });

    const input = screen.getByLabelText('IT estimated effort in MD');
    fireEvent.change(input, { target: { value: '14' } });
    fireEvent.change(input, { target: { value: '145' } });

    expect(onUpdate).not.toHaveBeenCalled();

    fireEvent.blur(input);

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith({ estimated_effort_it: 145 });
  });

  it('commits the IT estimate once when Enter blurs the input', () => {
    const onUpdate = vi.fn();
    renderEffortTab({ onUpdate });

    const input = screen.getByLabelText('IT estimated effort in MD');
    input.focus();
    fireEvent.change(input, { target: { value: '16' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith({ estimated_effort_it: 16 });
  });

  it('commits null when the IT estimate is cleared', () => {
    const onUpdate = vi.fn();
    renderEffortTab({ onUpdate });

    const input = screen.getByLabelText('IT estimated effort in MD');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith({ estimated_effort_it: null });
  });

  it('reverts invalid IT estimates without committing', () => {
    const onUpdate = vi.fn();
    renderEffortTab({ onUpdate });

    const input = screen.getByLabelText('IT estimated effort in MD');
    fireEvent.change(input, { target: { value: '-5' } });
    fireEvent.blur(input);

    expect(onUpdate).not.toHaveBeenCalled();
    expect(input).toHaveValue(12);
  });

  it('preserves an uncommitted IT draft when unrelated form fields rerender', () => {
    const onUpdate = vi.fn();
    const { rerender } = renderEffortTab({ onUpdate });

    const input = screen.getByLabelText('IT estimated effort in MD');
    fireEvent.change(input, { target: { value: '123' } });

    rerender(
      <ThemeProvider theme={theme}>
        <ProjectEffortTab
          businessAllocationData={null}
          canContributeToProject
          canManage
          canProjectAdmin
          form={{ ...baseForm, name: 'Updated project name' }}
          itAllocationData={null}
          onError={vi.fn()}
          onRefetch={vi.fn(async () => undefined)}
          onRefetchBusinessAlloc={vi.fn(async () => undefined)}
          onRefetchItAlloc={vi.fn(async () => undefined)}
          onUpdate={onUpdate}
          profileId="user-1"
          projectId="project-1"
          taskTimeEntries={[]}
          taskTimeSummary={{ it_hours: 0, business_hours: 0, total_hours: 0 }}
        />
      </ThemeProvider>,
    );

    expect(screen.getByLabelText('IT estimated effort in MD')).toHaveValue(123);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('writes effort and logged hours with a decimal point in English', () => {
    renderEffortTab({
      form: {
        ...baseForm,
        actual_effort_it: 0.3,
        time_entries: [{
          id: 'entry-1',
          hours: 2,
          category: 'it',
          logged_at: '2026-03-01T10:00:00.000Z',
          user_first_name: 'Ada',
          user_last_name: 'Lovelace',
          notes: null,
        }],
      },
      taskTimeSummary: { it_hours: 2.4, business_hours: 0, total_hours: 2.4 },
    });

    expect(screen.getByText('0.3 / 20 MD')).toBeInTheDocument();
    expect(screen.getByText('(Project 0.3 · Task 0.3)')).toBeInTheDocument();
    expect(screen.getByText('2.00h')).toBeInTheDocument();
  });

  it('gives no share to the tasks when their time is not read', () => {
    renderEffortTab({ tasksRead: false });

    expect(screen.queryByText(/· Task/)).toBeNull();
  });

  it('disables the estimate input and progress slider when the user cannot manage', () => {
    renderEffortTab({ canManage: false });

    expect(screen.getByLabelText('IT estimated effort in MD')).toBeDisabled();
    expect(screen.getByRole('slider')).toBeDisabled();
  });

  it('says there is no time logged yet, in one line and without an alert', () => {
    renderEffortTab();

    expect(screen.getByText('No time logged yet.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('links the time of a task to the task by its reference, by its uuid without one', () => {
    const entry = { category: 'it', hours: 2, logged_at: '2026-11-03T00:00:00Z', user_id: 'user-1' };
    renderEffortTab({
      taskTimeEntries: [
        { ...entry, id: 'te-1', task_id: 'task-1', task_item_number: 9, task_title: 'Order cheese' },
        { ...entry, id: 'te-2', task_id: 'task-2', task_item_number: null, task_title: 'Taste cheese' },
      ],
    });
    expect(screen.getByRole('link', { name: 'Order cheese' })).toHaveAttribute('href', '/portfolio/tasks/T-9');
    expect(screen.getByRole('link', { name: 'Taste cheese' })).toHaveAttribute('href', '/portfolio/tasks/task-2');
  });
});

describe('ProjectEffortTab, the teamwork beside the allocation', () => {
  const teamwork = () => screen.getByRole('combobox', { name: 'Teamwork' });

  it('shows the project\'s teamwork, a project without one working together', () => {
    renderEffortTab({ form: { ...baseForm, scheduling_mode: 'independent' } });
    expect(teamwork()).toHaveTextContent('Each on their own');
    cleanup();
    renderEffortTab();
    expect(teamwork()).toHaveTextContent('Together');
  });

  it('saves another teamwork as the page saves the project', () => {
    const onUpdate = vi.fn();
    renderEffortTab({ onUpdate });
    fireEvent.mouseDown(teamwork());
    fireEvent.click(within(screen.getByRole('listbox')).getByText('Each on their own'));
    expect(onUpdate).toHaveBeenCalledWith({ scheduling_mode: 'independent' });
  });

  it('leaves it read-only without the right to change the project', () => {
    renderEffortTab({ canManage: false });
    expect(teamwork()).toHaveAttribute('aria-disabled', 'true');
  });
});
