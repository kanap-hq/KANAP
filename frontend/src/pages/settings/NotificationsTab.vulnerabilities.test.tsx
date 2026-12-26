import '../../i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../api';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import NotificationsTab from './NotificationsTab';

vi.mock('../../api', () => ({ default: { get: vi.fn(), patch: vi.fn(), post: vi.fn() } }));
vi.mock('../../config/FeaturesContext', () => ({
  useFeatures: () => ({ config: { features: { vulnerabilityFeed: true } } }),
}));

/** The sentence K2a wrote. A revert of the locale fails this test. The screen itself is unchanged. */
const PHRASE = 'Vulnerabilities found on technologies I own for IT: from the severity set for the workspace, or known to be exploited';

const PREFS = {
  emails_enabled: true,
  weekly_review_enabled: false,
  weekly_review_day: 1,
  weekly_review_hour: 8,
  timezone: 'Europe/Paris',
  workspace_settings: {
    portfolio: { enabled: true, status_changes: true, team_additions: true, team_changes_as_lead: true, comments: true },
    tasks: { enabled: true, as_assignee: true, as_requestor: true, as_viewer: true, status_changes: true, comments: true },
    budget: { enabled: true, expiration_warnings: true, status_changes: true, comments: true },
    technologies: { enabled: true, vulnerabilities: true },
  },
};

describe('NotificationsTab vulnerability email', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/users/me/notification-preferences') return { data: PREFS } as any;
      throw new Error(`unexpected ${url}`);
    });
  });

  it('shows the preference for a critical, high or exploited vulnerability', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={client}>
          <KanapDialogProvider>
            <NotificationsTab />
          </KanapDialogProvider>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    expect(await screen.findByText(PHRASE)).toBeTruthy();
  });
});

describe('NotificationsTab preferences on the page autosave', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/users/me/notification-preferences') return { data: PREFS } as any;
      throw new Error(`unexpected ${url}`);
    });
    vi.mocked(api.patch).mockReset();
  });

  const open = async () => {
    const view = render(
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <KanapDialogProvider>
            <NotificationsTab />
          </KanapDialogProvider>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    await screen.findByText(PHRASE);
    return view;
  };

  it('sends a switch at once, alone, on the same route and with the same body as before', async () => {
    vi.mocked(api.patch).mockImplementation(async (_url: string, body: any) => ({ data: { ...PREFS, ...body } }) as any);
    await open();
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith('/users/me/notification-preferences', { emails_enabled: false });
    // An area's switch sends the areas as shown, as the page always did.
    fireEvent.click(screen.getAllByRole('checkbox')[1]);
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.patch).mock.calls[1]).toEqual(['/users/me/notification-preferences', {
      workspace_settings: { ...PREFS.workspace_settings, portfolio: { ...PREFS.workspace_settings.portfolio, enabled: false } },
    }]);
  });

  it('builds the areas when a save goes: a switch put off by a busy server never brings back an older choice', async () => {
    // The server merges the areas, as the preferences service does.
    let stored: any = JSON.parse(JSON.stringify(PREFS));
    const bodies: any[] = [];
    let putOff!: (failure: unknown) => void;
    vi.mocked(api.patch).mockImplementation((_url: string, body: any) => {
      bodies.push(JSON.parse(JSON.stringify(body)));
      if (bodies.length === 1) return new Promise((_resolve, reject) => { putOff = reject; }) as any;
      const areas = { ...stored.workspace_settings };
      for (const [area, values] of Object.entries<any>(body.workspace_settings ?? {})) areas[area] = { ...areas[area], ...values };
      stored = { ...stored, ...body, workspace_settings: areas };
      return Promise.resolve({ data: stored }) as any;
    });
    await open();
    const boxes = () => screen.getAllByRole('checkbox') as HTMLInputElement[];
    // The tasks area turned off, then the portfolio comments while the first save is on its way.
    fireEvent.click(boxes()[6]);
    await waitFor(() => expect(bodies).toHaveLength(1));
    fireEvent.click(boxes()[5]);
    putOff({ response: { status: 503, data: { code: 'busy' } } });
    await waitFor(() => expect(bodies).toHaveLength(3), { timeout: 5000 });
    expect(bodies[2].workspace_settings.portfolio.comments).toBe(false);
    expect(stored.workspace_settings.portfolio.comments).toBe(false);
    expect(stored.workspace_settings.tasks.enabled).toBe(false);
    expect(boxes()[5].checked).toBe(false);
    expect(boxes()[6].checked).toBe(false);
  }, 10000);

  it('shows the stored value again with the refusal when the server refuses a switch', async () => {
    vi.mocked(api.patch).mockRejectedValue({ response: { status: 400, data: { message: 'Refused by the server' } } });
    await open();
    const master = screen.getAllByRole('checkbox')[0] as HTMLInputElement;
    fireEvent.click(master);
    expect(master.checked).toBe(false);
    expect(await screen.findByText('Refused by the server')).toBeTruthy();
    expect((screen.getAllByRole('checkbox')[0] as HTMLInputElement).checked).toBe(true);
  });
});
