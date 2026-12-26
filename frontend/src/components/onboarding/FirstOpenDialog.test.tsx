import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import { createFakeOnboardingServer } from '../../test/fakeOnboardingServer';
import FirstOpenDialog from './FirstOpenDialog';
import OnboardingStatusLine from './OnboardingStatusLine';
import AboutOnboardingLine from './AboutOnboardingLine';
import AboutDialog from '../about/AboutDialog';
import { PRODUCT_NAME } from '../../config/product';

const env = vi.hoisted(() => ({
  server: null as unknown as ReturnType<typeof import('../../test/fakeOnboardingServer').createFakeOnboardingServer>,
  administrator: true,
  trialing: true,
  deploymentMode: 'multi-tenant',
}));

vi.mock('../../api', () => ({
  default: {
    get: (url: string) => env.server.api.get(url),
    put: (url: string, body?: unknown) => env.server.api.put(url, body),
    post: (url: string, body?: unknown) => env.server.api.post(url, body),
    delete: (url: string) => env.server.api.delete(url),
  },
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: () => true,
    profile: { id: 'u1', email: 'ada@example.com', first_name: 'Ada', last_name: 'Lovelace' },
    claims: { isGlobalAdmin: env.administrator, isBillingAdmin: false, isPlatformAdmin: false, permissions: {} },
    subscription: env.trialing ? { status: 'trialing', is_subscription_healthy: true } : { status: 'active', is_subscription_healthy: true },
    refreshMe: vi.fn().mockResolvedValue(undefined),
  }),
}));
// The About window around the path line alone: the rest of its content plays no part here.
vi.mock('../about/AboutContent', async () => {
  const { default: Line } = await import('./AboutOnboardingLine');
  return { default: (props: React.ComponentProps<typeof Line>) => <Line {...props} /> };
});
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ isPlatformHost: false }) }));
vi.mock('../../config/FeaturesContext', () => ({
  useFeatures: () => ({ config: { deploymentMode: env.deploymentMode, features: { sampleData: true } } }),
}));

function stubStorage(store: Map<string, string>) {
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
}

function Where() {
  const location = useLocation();
  return <div data-testid="where">{location.pathname}</div>;
}

function renderWith(node: React.ReactNode, path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nextProvider i18n={i18n}>
        <ThemeProvider theme={createAppTheme('light')}>
          <MemoryRouter initialEntries={[path]}>{node}<Where /></MemoryRouter>
        </ThemeProvider>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

const choiceCalls = () => env.server.calls.filter((call) => call.method === 'put').map((call) => call.body);

describe('FirstOpenDialog', () => {
  let store: Map<string, string>;

  beforeEach(async () => {
    await i18n.changeLanguage('en');
    store = new Map();
    stubStorage(store);
    env.administrator = true;
    env.trialing = true;
    env.deploymentMode = 'multi-tenant';
    env.server = createFakeOnboardingServer();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks the angle, then the mode, and sends both at the end', async () => {
    renderWith(<FirstOpenDialog />);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(`What brings you to ${PRODUCT_NAME}?`);
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(
      expect.arrayContaining(['The IT budget', 'The IT landscape map', 'The portfolio', 'Just looking']),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'The IT budget' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('How do you want to start?');
    expect(choiceCalls()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Explore with the complete example' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(choiceCalls()).toEqual([{ angle: 'budget', mode: 'example' }]);
  });

  it('sends the mode alone after "just looking", and goes back to the angle', async () => {
    renderWith(<FirstOpenDialog />);
    fireEvent.click(await screen.findByRole('button', { name: 'Just looking' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('dialog')).toHaveTextContent(`What brings you to ${PRODUCT_NAME}?`);
    fireEvent.click(screen.getByRole('button', { name: 'Just looking' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start with my own data' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(choiceCalls()).toEqual([{ mode: 'own_data' }]);
  });

  it('stays closed when the user may not choose', async () => {
    env.administrator = false;
    env.server = createFakeOnboardingServer({ angle: 'budget', mode: 'example', administrator: false });
    renderWith(<FirstOpenDialog />);
    await waitFor(() => expect(env.server.calls.length).toBe(1));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('stays closed outside a running trial and on-premise', async () => {
    env.trialing = false;
    const { unmount } = renderWith(<FirstOpenDialog />);
    await waitFor(() => expect(env.server.calls.length).toBe(1));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    unmount();
    env.trialing = true;
    env.deploymentMode = 'single-tenant';
    env.server = createFakeOnboardingServer();
    renderWith(<FirstOpenDialog />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(env.server.calls).toEqual([]);
  });

  it('opens on the mode for a user who may not change the angle another user chose', async () => {
    env.administrator = false;
    env.server = createFakeOnboardingServer({ angle: 'cartography', administrator: false });
    renderWith(<FirstOpenDialog />);
    expect(await screen.findByRole('dialog')).toHaveTextContent('How do you want to start?');
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Explore with the complete example' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(choiceCalls()).toEqual([{ mode: 'example' }]);
  });

  it('does not offer "start with my own data" to a user who is not an administrator while the example is there', async () => {
    env.administrator = false;
    env.server = createFakeOnboardingServer({ administrator: false, sampleData: { status: 'loaded', step: null } });
    renderWith(<FirstOpenDialog />);
    fireEvent.click(await screen.findByRole('button', { name: 'The IT budget' }));
    expect(screen.getByRole('button', { name: 'Explore with the complete example' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Start with my own data/ })).not.toBeInTheDocument();
  });

  it('asks before erasing what was created since the example was loaded, then confirms', async () => {
    env.server = createFakeOnboardingServer({ sampleData: { status: 'loaded', step: null }, createdSinceLoad: 3 });
    renderWith(<FirstOpenDialog />);
    fireEvent.click(await screen.findByRole('button', { name: 'The portfolio' }));
    fireEvent.click(screen.getByRole('button', { name: /Start with my own data/ }));
    await screen.findByText('Erase the example?');
    const confirm = screen.getByRole('dialog');
    expect(confirm).toHaveTextContent('3 items created since the sample data was loaded will also be erased.');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Erase everything' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(choiceCalls()).toEqual([
      { angle: 'portfolio', mode: 'own_data' },
      { angle: 'portfolio', mode: 'own_data', confirm_reset: true },
    ]);
    expect(env.server.db.sampleData.status).toBe('resetting');
  });

  it('stays closed for this user once closed', async () => {
    const { unmount } = renderWith(<FirstOpenDialog />);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(store.get('kanap.onboarding.later.u1')).toBe('1');
    unmount();
    renderWith(<FirstOpenDialog />);
    await waitFor(() => expect(env.server.calls.filter((c) => c.method === 'get').length).toBe(2));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the refusal of the server in the dialog', async () => {
    env.server.api.put = () => Promise.reject(Object.assign(new Error('x'), { response: { status: 403, data: { code: 'administrator_required' } } }));
    renderWith(<FirstOpenDialog />);
    fireEvent.click(await screen.findByRole('button', { name: 'Just looking' }));
    fireEvent.click(screen.getByRole('button', { name: 'Explore with the complete example' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Only an administrator of this workspace can do this.');
  });
});

describe('OnboardingStatusLine', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    env.administrator = false;
    env.deploymentMode = 'multi-tenant';
  });

  it('says that the sample data is loading', async () => {
    env.server = createFakeOnboardingServer({ administrator: false, sampleData: { status: 'loading', step: 'companies' } });
    renderWith(<OnboardingStatusLine />);
    expect(await screen.findByRole('status')).toHaveTextContent(/^Loading sample data\. .+\.$/);
  });

  it('says that the workspace is being erased', async () => {
    env.server = createFakeOnboardingServer({ administrator: false, sampleData: { status: 'resetting', step: null } });
    renderWith(<OnboardingStatusLine />);
    expect(await screen.findByRole('status')).toHaveTextContent('Erasing the content of the workspace.');
  });

  it('says nothing otherwise', async () => {
    env.server = createFakeOnboardingServer({ administrator: false, sampleData: { status: 'loaded', step: null } });
    renderWith(<OnboardingStatusLine />);
    await waitFor(() => expect(env.server.calls.length).toBe(1));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('AboutOnboardingLine', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    env.trialing = true;
    env.deploymentMode = 'multi-tenant';
  });

  it('shows the path and lets an administrator change it', async () => {
    env.administrator = true;
    env.server = createFakeOnboardingServer({ angle: 'budget', mode: 'example' });
    renderWith(<AboutOnboardingLine />);
    expect(await screen.findByText(/Path: IT budget · example/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(await screen.findByRole('button', { name: 'The IT landscape map' }));
    fireEvent.click(screen.getByRole('button', { name: 'Explore with the complete example' }));
    await waitFor(() => expect(screen.getByText(/Path: IT landscape map · example/)).toBeInTheDocument());
    expect(choiceCalls()).toEqual([{ angle: 'cartography' }]);
  });

  it('erases a workspace that holds data before the example, the workspace name typed', async () => {
    env.administrator = true;
    env.server = createFakeOnboardingServer({ angle: 'budget', mode: 'own_data', holdsData: true });
    renderWith(<AboutOnboardingLine />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    fireEvent.click(await screen.findByRole('button', { name: 'The IT budget' }));
    fireEvent.click(screen.getByRole('button', { name: 'Explore with the complete example' }));
    await screen.findByText('Erase everything and start over');
    const confirm = screen.getByRole('dialog');
    expect(confirm).toHaveTextContent('This workspace already contains data.');
    expect(within(confirm).getByRole('link', { name: 'See what the workspace holds' })).toHaveAttribute('href', '/admin/sample-data');
    const erase = within(confirm).getByRole('button', { name: 'Erase everything' });
    expect(erase).toBeDisabled();
    fireEvent.change(within(confirm).getByRole('textbox', { name: 'Workspace name' }), { target: { value: 'acme' } });
    fireEvent.click(erase);
    await waitFor(() => expect(screen.getByText(/Path: IT budget · example/)).toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(choiceCalls()).toEqual([
      { mode: 'example' },
      { mode: 'example', confirm_reset: true, confirm_name: 'acme' },
    ]);
    expect(env.server.db.sampleData.status).toBe('resetting');
  });

  it('says why the example cannot load into a workspace that holds data once the trial is over', async () => {
    env.administrator = true;
    env.server = createFakeOnboardingServer({ angle: 'budget', mode: 'own_data', holdsData: true, trialRunning: false });
    renderWith(<AboutOnboardingLine />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    fireEvent.click(await screen.findByRole('button', { name: 'The IT budget' }));
    fireEvent.click(screen.getByRole('button', { name: 'Explore with the complete example' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This workspace already holds data.');
    expect(screen.queryByText('Erase everything and start over')).not.toBeInTheDocument();
    expect(screen.getByText(/Path: IT budget · my own data/)).toBeInTheDocument();
  });

  it('goes back to the home page when the choice erases the sample data of the record on screen', async () => {
    env.administrator = true;
    env.server = createFakeOnboardingServer({ angle: 'budget', mode: 'example', sampleData: { status: 'loaded', step: null } });
    renderWith(<AboutOnboardingLine />, '/projects/PRJ-3');
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    fireEvent.click(await screen.findByRole('button', { name: 'The IT budget' }));
    fireEvent.click(screen.getByRole('button', { name: /Start with my own data/ }));
    await waitFor(() => expect(screen.getByText(/Path: IT budget · my own data/)).toBeInTheDocument());
    expect(choiceCalls()).toEqual([{ mode: 'own_data' }]);
    expect(env.server.db.sampleData.status).toBe('resetting');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/));
  });

  it('goes back to the home page when the workspace is erased before the example loads', async () => {
    env.administrator = true;
    env.server = createFakeOnboardingServer({ angle: 'budget', mode: 'own_data', holdsData: true });
    renderWith(<AboutOnboardingLine />, '/projects/PRJ-3');
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    fireEvent.click(await screen.findByRole('button', { name: 'The IT budget' }));
    fireEvent.click(screen.getByRole('button', { name: 'Explore with the complete example' }));
    await screen.findByText('Erase everything and start over');
    const confirm = screen.getByRole('dialog');
    fireEvent.change(within(confirm).getByRole('textbox', { name: 'Workspace name' }), { target: { value: 'acme' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Erase everything' }));
    await waitFor(() => expect(screen.getByText(/Path: IT budget · example/)).toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/));
  });

  it('leaves the person where they are when the choice erases nothing', async () => {
    env.administrator = true;
    env.server = createFakeOnboardingServer({ angle: 'budget', mode: 'example', sampleData: { status: 'loaded', step: null } });
    renderWith(<AboutOnboardingLine />, '/projects/PRJ-3');
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    fireEvent.click(await screen.findByRole('button', { name: 'The IT landscape map' }));
    fireEvent.click(screen.getByRole('button', { name: 'Explore with the complete example' }));
    await waitFor(() => expect(screen.getByText(/Path: IT landscape map · example/)).toBeInTheDocument());
    expect(choiceCalls()).toEqual([{ angle: 'cartography' }]);
    expect(screen.getByTestId('where')).toHaveTextContent('/projects/PRJ-3');
  });

  it('only shows the path to a user who may not change it', async () => {
    env.administrator = false;
    env.server = createFakeOnboardingServer({ mode: 'example', administrator: false, angle: 'portfolio' });
    renderWith(<AboutOnboardingLine />);
    expect(await screen.findByText('Path: Portfolio · example')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change' })).not.toBeInTheDocument();
  });

  it('closes the About window when the example asks to erase the workspace first, and keeps it closed after a cancel', async () => {
    env.administrator = true;
    env.server = createFakeOnboardingServer({ angle: 'budget', mode: 'own_data', holdsData: true });
    function AboutWindow() {
      const [open, setOpen] = React.useState(true);
      return <AboutDialog open={open} onClose={() => setOpen(false)} />;
    }
    renderWith(<AboutWindow />);
    // The dialog on top hides the others from the accessibility tree: the About window is open
    // when its title is in the page and its modal is not hidden.
    const aboutOpen = () => {
      const title = Array.from(document.querySelectorAll('h2')).find((heading) => /^About /.test(heading.textContent ?? ''));
      const root = title?.closest('.MuiModal-root') as HTMLElement | null;
      return !!root && !root.classList.contains('MuiModal-hidden');
    };
    expect(aboutOpen()).toBe(true);

    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    const question = await screen.findByRole('dialog', { name: `What brings you to ${PRODUCT_NAME}?` });
    await waitFor(() => expect(aboutOpen()).toBe(false));
    fireEvent.click(within(question).getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(aboutOpen()).toBe(true));

    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    fireEvent.click(await screen.findByRole('button', { name: 'The IT budget' }));
    fireEvent.click(screen.getByRole('button', { name: 'Explore with the complete example' }));
    const confirm = (await screen.findByText('Erase everything and start over')).closest('[role="dialog"]') as HTMLElement;
    await waitFor(() => expect(aboutOpen()).toBe(false));

    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('dialog', { name: 'How do you want to start?' })).toBeInTheDocument();
    await waitFor(() => expect(aboutOpen()).toBe(false));

    fireEvent.click(within(screen.getByRole('dialog', { name: 'How do you want to start?' })).getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByText(/Path:/)).not.toBeInTheDocument();
    expect(choiceCalls()).toEqual([{ mode: 'example' }]);
  });

  it('calls the closing callback when a path is chosen, and not when the dialog is closed without a choice', async () => {
    env.administrator = true;
    env.server = createFakeOnboardingServer({ angle: 'budget', mode: 'example' });
    const onNavigate = vi.fn();
    renderWith(<AboutOnboardingLine onNavigate={onNavigate} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(onNavigate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(onNavigate).not.toHaveBeenCalled();

    // The same answers are not a choice: the path dialog closes and the window stays.
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(await screen.findByRole('button', { name: 'The IT budget' }));
    fireEvent.click(screen.getByRole('button', { name: 'Explore with the complete example' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(choiceCalls()).toEqual([]);
    expect(onNavigate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(await screen.findByRole('button', { name: 'The IT landscape map' }));
    fireEvent.click(screen.getByRole('button', { name: 'Explore with the complete example' }));
    await waitFor(() => expect(screen.getByText(/Path: IT landscape map · example/)).toBeInTheDocument());
    expect(onNavigate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
