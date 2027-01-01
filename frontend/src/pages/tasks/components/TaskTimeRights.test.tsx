import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';
import api from '../../../api';
import ContributorTimeLog from '../../portfolio/components/ContributorTimeLog';
import TaskWorkLog from './TaskWorkLog';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { initReactI18next: { type: '3rdParty', init: () => undefined }, useTranslation: () => translation };
});
vi.mock('../../../api', () => ({ default: { get: vi.fn() } }));
const auth = vi.hoisted(() => ({ levels: {} as Record<string, string>, profile: { id: 'user-1' } }));
vi.mock('../../../auth/AuthContext', () => {
  const ranks = ['reader', 'contributor', 'member', 'admin'];
  return {
    useAuth: () => ({
      profile: auth.profile,
      hasLevel: (resource: string, level: string) => ranks.indexOf(auth.levels[resource]) >= ranks.indexOf(level),
    }),
  };
});

const ENTRY = {
  id: 'entry-1', user_id: 'user-1', user_name: 'Ada', user_email: null, hours: 2, category: 'it', notes: null,
  logged_at: '2026-10-01', logged_by_id: 'user-1', logged_by_name: 'Ada', created_at: '2026-10-01T08:00:00Z',
  source_type: 'task', source_label: 'T-1', task_id: 'task-1', project_id: 'project-1',
};

function show(element: ReactElement) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider><MemoryRouter>{element}</MemoryRouter></KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

// The time of a project's task is written with the project's right and the tasks' right.
describe.each([
  ['the work log of a task', () => <TaskWorkLog taskId="task-1" projectId="project-1" relatedObjectType="project" />],
  ['the time log of a contributor', () => <ContributorTimeLog contributorId="contributor-1" />],
])('%s', (_name, element) => {
  beforeEach(() => {
    vi.mocked(api.get).mockImplementation(async (url: string) => ({ data: url.endsWith('/sum') ? { total: 2 } : [ENTRY] }) as never);
  });

  it('offers no button to a person who only reads the tasks', async () => {
    auth.levels = { portfolio_projects: 'contributor', tasks: 'reader' };
    show(element());
    await screen.findByRole('table');
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('offers them with both rights', async () => {
    auth.levels = { portfolio_projects: 'contributor', tasks: 'member' };
    show(element());
    await screen.findByRole('table');
    expect(screen.getByRole('button', { name: /actions\.edit$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /actions\.delete$/ })).toBeInTheDocument();
  });
});

it('keeps the time of a task the person does not read, says "a task" and offers no button', async () => {
  auth.levels = { portfolio_projects: 'contributor', tasks: 'member' };
  vi.mocked(api.get).mockResolvedValue({ data: [{ ...ENTRY, source_label: null, task_id: null }] } as never);
  show(<ContributorTimeLog contributorId="contributor-1" />);
  expect(await screen.findByText('portfolio:reports.hiddenTask')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /actions\.(edit|delete)$/ })).toBeNull();
});
