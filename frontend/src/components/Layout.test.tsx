import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, createRoutesFromChildren, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Drawer from '@mui/material/Drawer';
import { ThemeProvider, type Theme } from '@mui/material/styles';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import Layout from './Layout';
import { writeActiveStep } from './onboarding/activeStep';
import { SampleDataWorkContext } from './onboarding/sampleDataWork';
import { ONBOARDING_QUERY_KEY } from './onboarding/useOnboarding';
import { aiAgentControlApi } from '../ai/aiApi';
import { registerLeaveGuard } from '../hooks/leaveGuard';
import { DeferredPageLocation } from '../lib/deferredPage';

vi.mock('react-i18next', async () => {
  // One stable `t`: keys render as themselves.
  const t = (key: string) => key;
  return { useTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

// Every right by default; a test may narrow it to a level per resource.
type Level = 'reader' | 'member' | 'admin';
const access = vi.hoisted(() => ({
  grants: null as Record<string, 'reader' | 'member' | 'admin'> | null,
  rank: { reader: 1, member: 3, admin: 4 } as Record<string, number>,
  isGlobalAdmin: false,
  isPlatformAdmin: false,
  limited: false,
  deploymentMode: 'multi-tenant' as 'multi-tenant' | 'single-tenant',
  sampleData: false,
  version: 'unknown',
  aiChat: false,
  aiSettings: false,
  aiData: undefined as unknown,
  vulnerabilityFeed: false,
  subscription: {
    status: 'trialing',
    is_subscription_healthy: false,
    trial_days_remaining: 5,
  } as null | {
    status: string;
    is_subscription_healthy: boolean;
    trial_days_remaining: number | null;
    access_allowed?: boolean;
  },
  profile: {
    id: null as string | null,
    first_name: 'Ada' as string | null,
    last_name: 'Lovelace' as string | null,
    email: 'ada@example.com' as string | null,
  } as {
    id?: string | null;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
  },
}));
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    logout: vi.fn(),
    token: 'token',
    hasLevel: (resource: string, level: Level) => {
      if (access.grants === null) return true;
      const granted = access.grants[resource];
      return !!granted && access.rank[granted] >= access.rank[level];
    },
    claims: { isGlobalAdmin: access.isGlobalAdmin, isPlatformAdmin: access.isPlatformAdmin, isBillingAdmin: false },
    dataAccess: access.limited ? { available: true, mode: 'limited', nodes: [], modules: [] } : null,
    profile: access.profile,
    refreshMe: vi.fn(),
    // A trial in progress by default: the subscription banner shows. A test may replace it.
    subscription: access.subscription,
  }),
}));

const onboardingGet = vi.hoisted(() => vi.fn());
vi.mock('./onboarding/onboardingApi', async () => {
  const actual = await vi.importActual<typeof import('./onboarding/onboardingApi')>('./onboarding/onboardingApi');
  return {
    ...actual,
    onboardingApi: {
      ...actual.onboardingApi,
      get: () => onboardingGet(),
    },
  };
});

const tenant = vi.hoisted(() => ({
  logoUrl: null as string | null,
  darkLogoUrl: null as string | null,
  isPlatformHost: false,
  useWorkspaceName: false,
}));

vi.mock('../tenant/TenantContext', () => ({
  useTenant: () => ({
    isPlatformHost: tenant.isPlatformHost,
    tenantName: 'Acme',
    organisationName: 'Acme Industries',
    logoUrl: tenant.logoUrl,
    darkLogoUrl: tenant.darkLogoUrl,
    useLogoInDark: false,
    useWorkspaceName: tenant.useWorkspaceName,
  }),
}));

vi.mock('../config/FeaturesContext', () => ({
  useFeatures: () => ({
    config: {
      deploymentMode: access.deploymentMode,
      features: { billing: true, aiChat: access.aiChat, aiSettings: access.aiSettings, sso: false, email: false, sampleData: access.sampleData, vulnerabilityFeed: access.vulnerabilityFeed },
      version: access.version,
    },
    isSingleTenant: access.deploymentMode === 'single-tenant',
    isLoading: false,
  }),
}));

vi.mock('../config/ThemeContext', () => ({
  useThemeMode: () => ({ mode: 'light', resolvedMode: 'light', setMode: vi.fn() }),
}));

vi.mock('../ai/useAiCapabilities', () => ({
  useAiCapabilities: () => ({ data: access.aiData, isLoading: false, isFetching: false }),
}));

vi.mock('../ai/aiApi', () => ({
  aiAgentControlApi: { getBadges: vi.fn().mockResolvedValue({ pendingApprovals: 0 }) },
}));

// The dialog itself is covered by its own test; here only the menu entry that opens it.
vi.mock('./about/AboutDialog', () => ({ default: ({ open }: { open: boolean }) => (open ? <div role="dialog">about-dialog</div> : null) }));
vi.mock('../i18n/useLocale', () => ({ useLocale: () => 'en' }));

const applicationVisibility = vi.hoisted(() => ({
  isLoading: false,
  hasScopedApplicationReaderAccess: false,
  shouldHideApplications: false,
}));
vi.mock('../hooks/useBusinessContributorApplicationVisibility', () => ({
  useBusinessContributorApplicationVisibility: () => applicationVisibility,
}));

function shell(client: QueryClient) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/ops/opex']}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/ops/opex" element={<div data-testid="page"><Link to="/ops/opex/1">open item</Link></div>} />
            <Route
              path="/ops/opex/:id"
              element={<div><div data-testid="column" data-primary-scroll="" tabIndex={-1}>content</div></div>}
            />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function renderShell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(shell(client));
  return { ...view, rerenderShell: () => view.rerender(shell(client)) };
}

describe('Layout header', () => {
  it('shows the full product logo, in the box of a workspace logo, when the tenant has no logo', () => {
    renderShell();
    const logo = screen.getByRole('img', { name: 'Kadratis' });
    expect(logo).toHaveAttribute('src', '/brand/kadratis-logo-couleur.svg');
    expect(logo.closest('a')).toHaveAttribute('href', '/');
    // A fixed box in the logo's proportions (603 x 145), within the 120 x 36 of a workspace logo:
    // the header keeps its width before the file loads, and the logo is not squeezed.
    expect(getComputedStyle(logo).width).toBe('120px');
    expect(parseFloat(getComputedStyle(logo).height)).toBeCloseTo(120 * 145 / 603, 1);
    expect(screen.queryByText('Acme Industries')).not.toBeInTheDocument();
  });

  it('shows the product logo of the mode when the workspace has a dark mode logo only', () => {
    tenant.darkLogoUrl = '/dark.png';
    try {
      renderShell();
      expect(screen.getByRole('img', { name: 'Kadratis' })).toHaveAttribute('src', '/brand/kadratis-logo-couleur.svg');
      expect(screen.queryByText('Acme Industries')).not.toBeInTheDocument();
    } finally {
      tenant.darkLogoUrl = null;
    }
  });

  it('names the workspace\'s organisation in place of any logo when it chose its name', () => {
    for (const logoUrl of [null, '/logo.png']) {
      tenant.logoUrl = logoUrl;
      tenant.useWorkspaceName = true;
      try {
        const { unmount } = renderShell();
        expect(screen.getByRole('link', { name: 'Acme Industries' })).toHaveAttribute('href', '/');
        expect(screen.queryByRole('img', { name: /Acme Industries|Kadratis/ })).not.toBeInTheDocument();
        unmount();
      } finally {
        tenant.logoUrl = null;
        tenant.useWorkspaceName = false;
      }
    }
  });

  it('keeps the logo at one size, however little room the section tabs leave', () => {
    tenant.logoUrl = '/logo.png';
    try {
      renderShell();
      const logo = screen.getByRole('img', { name: 'Acme Industries' });
      expect(getComputedStyle(logo.parentElement as HTMLElement).flexShrink).toBe('0');
      expect(getComputedStyle(logo).height).toBe('36px');
      expect(getComputedStyle(logo).maxWidth).toBe('120px');
    } finally {
      tenant.logoUrl = null;
    }
  });
});

describe('Layout page scroller', () => {
  it('renders the page inside the bounded scroller, not directly in <main>', () => {
    const { container } = renderShell();
    const main = container.querySelector('main');
    const scroller = container.querySelector('.kanap-app-scroll');

    expect(main).toHaveClass('kanap-app-main');
    expect(scroller).not.toBeNull();
    expect(main).toContainElement(scroller as HTMLElement);
    expect(scroller).toContainElement(screen.getByTestId('page'));
  });

  it('keeps the subscription banner above the scroller so a full-height page still fits', () => {
    const { container } = renderShell();
    const main = container.querySelector('main') as HTMLElement;
    const scroller = container.querySelector('.kanap-app-scroll') as HTMLElement;
    const banner = screen.getByRole('alert');

    expect(main).toContainElement(banner);
    expect(scroller).not.toContainElement(banner);
    // Banner first, scroller after it.
    expect(banner.compareDocumentPosition(scroller) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('bounds <main> to the viewport and lets only the scroller scroll', () => {
    const { container } = renderShell();
    const main = container.querySelector('main') as HTMLElement;
    const scroller = container.querySelector('.kanap-app-scroll') as HTMLElement;

    expect(getComputedStyle(main).overflow).toBe('hidden');
    expect(getComputedStyle(scroller).overflow).toBe('auto');
    expect(getComputedStyle(scroller).minHeight).toBe('0px');
  });

  it('never shrinks a page below its content, so ordinary pages scroll instead of clipping', () => {
    renderShell();
    expect(getComputedStyle(screen.getByTestId('page')).flexShrink).toBe('0');
  });

  it('after a navigation, starts at the top and focuses the workspace content column', () => {
    const { container } = renderShell();
    const scroller = container.querySelector('.kanap-app-scroll') as HTMLElement;
    expect(scroller).toHaveAttribute('tabindex', '-1');
    // A plain page: the app scroller takes keyboard focus.
    expect(document.activeElement).toBe(scroller);

    scroller.scrollTop = 300;
    const link = screen.getByRole('link', { name: 'open item' });
    link.focus();
    fireEvent.click(link);

    expect(scroller.scrollTop).toBe(0);
    expect(document.activeElement).toBe(screen.getByTestId('column'));
  });
});

describe('Layout while another page loads', () => {
  it('keeps the page on screen out of reach until the next page is ready', async () => {
    let showNext: () => void = () => undefined;
    const loadNext = new Promise<{ default: React.ComponentType }>((resolve) => {
      showNext = () => resolve({ default: () => <div data-testid="next-page">next</div> });
    });
    const NextPage = React.lazy(() => loadNext);
    const routeChildren = (
      <Route element={<Layout />}>
        <Route
          path="/ops/opex"
          element={<div data-testid="page"><Link to="/ops/next">go</Link></div>}
        />
        <Route path="/ops/next" element={<NextPage />} />
      </Route>
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/ops/opex']} useTransitions={false}>
          <React.Suspense fallback={<div data-testid="spinner" />}>
            <DeferredPageLocation routes={createRoutesFromChildren(routeChildren)}>
              <Routes>{routeChildren}</Routes>
            </DeferredPageLocation>
          </React.Suspense>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const scroller = container.querySelector('.kanap-app-scroll') as HTMLElement;
    expect(scroller).not.toHaveAttribute('inert');
    expect(getComputedStyle(scroller).pointerEvents).not.toBe('none');

    fireEvent.click(screen.getByRole('link', { name: 'go' }));
    // The old page stays on screen, but takes no pointer and no keyboard.
    expect(screen.getByTestId('page')).toBeInTheDocument();
    expect(scroller).toHaveAttribute('inert', '');
    expect(scroller).toHaveAttribute('aria-busy', 'true');
    expect(getComputedStyle(scroller).pointerEvents).toBe('none');

    await act(async () => { showNext(); await loadNext; });
    expect(await screen.findByTestId('next-page')).toBeInTheDocument();
    expect(screen.queryByTestId('page')).toBeNull();
    expect(scroller).not.toHaveAttribute('inert');
    expect(scroller).not.toHaveAttribute('aria-busy');
    expect(getComputedStyle(scroller).pointerEvents).not.toBe('none');
  });
});

describe('Layout links and a page with unsaved edits (lot 3C review)', () => {
  it('a link of the app asks the page first: stay keeps it, leave follows the link', async () => {
    const leave = vi.fn(async () => false);
    const unregister = registerLeaveGuard({ isBusy: () => true, leave });
    try {
      renderShell();
      const link = screen.getByRole('link', { name: 'open item' });
      fireEvent.click(link);
      await waitFor(() => expect(leave).toHaveBeenCalledTimes(1));
      expect(screen.getByTestId('page')).toBeInTheDocument();

      leave.mockResolvedValueOnce(true);
      fireEvent.click(link);
      expect(await screen.findByTestId('column')).toBeInTheDocument();
    } finally {
      unregister();
    }
  });
});

describe('Layout budget sidebar', () => {
  afterEach(() => {
    access.grants = null;
  });

  function renderSidebar(path = '/ops/opex') {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/ops" element={<div>overview</div>} />
              <Route path="/ops/budget" element={<div>budget</div>} />
              <Route path="/ops/opex" element={<div>opex</div>} />
              <Route path="/ops/capex/:id" element={<div>capex item</div>} />
              <Route path="/ops/opex/:id" element={<div>opex item</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('shows the administration entry to a budget administrator', () => {
    access.grants = { budget: 'admin', budget_ops: 'admin' };
    renderSidebar();

    expect(screen.getByRole('link', { name: 'nav:sidebar.ops.administration' })).toHaveAttribute('href', '/ops/operations');
  });

  it('shows the administration entry to a budget member, who reads its settings pages', () => {
    access.grants = { budget: 'member', budget_ops: 'reader', companies: 'reader', departments: 'member' };
    renderSidebar();

    expect(screen.getByRole('link', { name: 'nav:sidebar.ops.budgetLines' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'nav:sidebar.ops.administration' })).toHaveAttribute('href', '/ops/operations');
  });

  it('shows no administration entry to a budget reader, who reads the budget lines and not their settings', () => {
    access.grants = {
      budget: 'reader', contracts: 'reader', analytics: 'reader', reporting: 'reader', tasks: 'reader',
      companies: 'reader', departments: 'reader', cost_centers: 'reader', suppliers: 'reader', contacts: 'reader', accounts: 'reader',
    };
    renderSidebar();

    expect(screen.getByRole('link', { name: 'nav:sidebar.ops.budgetLines' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'nav:sidebar.ops.administration' })).not.toBeInTheDocument();
  });

  it('keeps the menu closed on a phone until its button opens it, and closes it once a page is chosen', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: /max-width/.test(query), media: query, onchange: null,
      addListener: () => undefined, removeListener: () => undefined,
      addEventListener: () => undefined, removeEventListener: () => undefined, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      renderSidebar('/ops/opex');
      expect(screen.queryByRole('link', { name: 'nav:sidebar.ops.budgetLines' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'nav:topBar.expandNav' }));
      fireEvent.click(await screen.findByRole('link', { name: 'nav:sidebar.ops.budgetLines' }));
      expect(await screen.findByText('budget')).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('link', { name: 'nav:sidebar.ops.budgetLines' })).toBeNull());
    } finally {
      window.matchMedia = original;
    }
  });

  it('has no home entry in Budget nor in Master data: the home page holds the budget tiles', () => {
    renderSidebar('/ops/budget');
    expect(screen.queryByRole('link', { name: 'nav:sidebar.ops.overview' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'nav:sidebar.masterData.home' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'nav:sidebar.ops.budgetLines' })[0]).toHaveAttribute('href', '/ops/budget');
  });
  it.each(['/ops/budget', '/ops/capex/BL-30', '/ops/opex/BL-1'])('selects the single budget entry on %s', (path) => {
    renderSidebar(path);
    const entry = screen.getByRole('link', { name: 'nav:sidebar.ops.budgetLines' });
    expect(entry).toHaveAttribute('href', '/ops/budget');
    expect(entry).toHaveClass('Mui-selected');
    expect(screen.queryByRole('link', { name: 'nav:sidebar.ops.opex' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'nav:sidebar.ops.capex' })).toBeNull();
  });
});

describe('Layout master data sidebar', () => {
  function renderAt(path: string) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/master-data/contacts/:id/:tab" element={<div>contact</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('selects Suppliers on a contact form opened from a supplier', () => {
    renderAt('/master-data/contacts/new/overview?supplier_id=s-1&returnTo=%2Fmaster-data%2Fsuppliers%2Fs-1%2Fcontacts');
    expect(screen.getByRole('link', { name: 'nav:sidebar.masterData.suppliers' })).toHaveClass('Mui-selected');
    expect(screen.getByRole('link', { name: 'nav:sidebar.masterData.contacts' })).not.toHaveClass('Mui-selected');
  });

  it('selects Contacts on a contact form opened from the contacts list', () => {
    renderAt('/master-data/contacts/new/overview');
    expect(screen.getByRole('link', { name: 'nav:sidebar.masterData.contacts' })).toHaveClass('Mui-selected');
  });

  it('ignores a return address outside the app', () => {
    renderAt('/master-data/contacts/new/overview?returnTo=%2F%2Fexample.com%2Fmaster-data%2Fsuppliers');
    expect(screen.getByRole('link', { name: 'nav:sidebar.masterData.contacts' })).toHaveClass('Mui-selected');
  });
});

describe('Layout portfolio settings', () => {
  it('selects Settings on the address of a tab', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/portfolio/settings/teams']}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/portfolio/settings/:tab" element={<div>settings</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByRole('link', { name: 'nav:sidebar.portfolio.settings' })).toHaveClass('Mui-selected');
    expect(screen.getByRole('link', { name: 'nav:sidebar.portfolio.contributors' })).not.toHaveClass('Mui-selected');
  });
});

describe('Layout on the refusal page', () => {
  function renderRefusal(from: string) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[{ pathname: '/403', state: { from } }]}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/403" element={<div>refusal</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('shows the section of the refused address', () => {
    renderRefusal('/master-data/contacts/new/overview');
    expect(screen.getByRole('tab', { name: 'nav:workspaces.masterData' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('link', { name: 'nav:sidebar.masterData.contacts' })).toHaveClass('Mui-selected');
  });

  it('ignores a refused address outside the app', () => {
    renderRefusal('//example.com/master-data/contacts');
    expect(screen.queryByRole('link', { name: 'nav:sidebar.masterData.contacts' })).not.toBeInTheDocument();
  });

  it('highlights no section for a refused address in a section the person does not see', () => {
    access.grants = { contacts: 'reader' };
    try {
      renderRefusal('/ops/budget');
      expect(screen.getAllByRole('tab').filter((tab) => tab.getAttribute('aria-selected') === 'true')).toEqual([]);
      expect(screen.queryByRole('link', { name: 'nav:sidebar.ops.budgetLines' })).not.toBeInTheDocument();
    } finally {
      access.grants = null;
    }
  });
});

describe('Layout administration sidebar: sample data', () => {
  afterEach(() => {
    access.isGlobalAdmin = false;
    access.deploymentMode = 'multi-tenant';
    access.sampleData = false;
  });

  function renderAdmin() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/admin/users']}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/admin/users" element={<div>users</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('shows Sample data after Branding to an Administrator of a cloud workspace', () => {
    access.isGlobalAdmin = true;
    access.sampleData = true;
    renderAdmin();

    const entry = screen.getByRole('link', { name: 'nav:sidebar.admin.sampleData' });
    expect(entry).toHaveAttribute('href', '/admin/sample-data');
    const branding = screen.getByRole('link', { name: 'nav:sidebar.admin.branding' });
    expect(branding.compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('hides it from a user who administers users without the Administrator role', () => {
    access.sampleData = true;
    renderAdmin();
    expect(screen.getByRole('link', { name: 'nav:sidebar.admin.branding' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'nav:sidebar.admin.sampleData' })).not.toBeInTheDocument();
  });

  it('hides it on-premise and when the server does not announce it', () => {
    access.isGlobalAdmin = true;
    access.deploymentMode = 'single-tenant';
    access.sampleData = true;
    renderAdmin();
    expect(screen.getByRole('link', { name: 'nav:sidebar.admin.branding' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'nav:sidebar.admin.sampleData' })).not.toBeInTheDocument();
  });

  it('hides it when the feature flag is off', () => {
    access.isGlobalAdmin = true;
    renderAdmin();
    expect(screen.getByRole('link', { name: 'nav:sidebar.admin.branding' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'nav:sidebar.admin.sampleData' })).not.toBeInTheDocument();
  });


});

describe('Layout administration sidebar: Installation', () => {
  afterEach(() => {
    access.isGlobalAdmin = false;
    access.isPlatformAdmin = false;
    access.limited = false;
    access.grants = null;
    access.deploymentMode = 'multi-tenant';
    tenant.isPlatformHost = false;
  });

  function renderAdmin() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/admin/installation/scheduled-tasks']}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/admin/installation/scheduled-tasks" element={<div>tasks</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }
  const menuLinks = () => within(screen.getByRole('list')).getAllByRole('link').map((link) => link.getAttribute('href'));

  it('ends the menu with the Installation section for the Administrator on site', () => {
    access.isGlobalAdmin = true;
    access.deploymentMode = 'single-tenant';
    renderAdmin();
    const heading = screen.getByText('nav:sidebar.admin.sections.installation');
    const entry = screen.getByRole('link', { name: 'nav:sidebar.platform.scheduledTasks' });
    expect(entry).toHaveAttribute('href', '/admin/installation/scheduled-tasks');
    expect(entry).toHaveClass('Mui-selected');
    expect(heading.compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(menuLinks().slice(-3)).toEqual(['/admin/installation/scheduled-tasks', '/admin/installation/configuration-file', '/admin/all-settings']);
    expect(menuLinks()).toContain('/admin/data-access');
  });

  it('shows neither Installation nor Data access to a limited Administrator on site', () => {
    access.isGlobalAdmin = true;
    access.limited = true;
    access.deploymentMode = 'single-tenant';
    renderAdmin();
    expect(screen.queryByText('nav:sidebar.admin.sections.installation')).not.toBeInTheDocument();
    expect(menuLinks()).not.toContain('/admin/installation/scheduled-tasks');
    expect(menuLinks()).not.toContain('/admin/data-access');
    expect(menuLinks()).toContain('/admin/users');
  });

  it('shows no Installation section to a users administrator on site', () => {
    access.grants = { users: 'admin' };
    access.deploymentMode = 'single-tenant';
    renderAdmin();
    expect(screen.queryByText('nav:sidebar.admin.sections.installation')).not.toBeInTheDocument();
    expect(menuLinks()).toContain('/admin/data-access');
  });

  it('shows no Installation section on a workspace host of the cloud', () => {
    access.isGlobalAdmin = true;
    renderAdmin();
    expect(screen.queryByText('nav:sidebar.admin.sections.installation')).not.toBeInTheDocument();
    expect(menuLinks()).not.toContain('/admin/installation/scheduled-tasks');
  });

  it('puts the Installation group after Platform AI and the Ops dashboard on the platform host', () => {
    tenant.isPlatformHost = true;
    access.isGlobalAdmin = true;
    access.isPlatformAdmin = true;
    renderAdmin();
    expect(screen.getByText('nav:sidebar.admin.sections.installation')).toBeInTheDocument();
    expect(menuLinks()).toEqual([
      '/admin/tenants', '/admin/trials', '/admin/coa-templates', '/admin/standard-accounts',
      '/admin/platform-ai', '/admin/ops-dashboard', '/admin/installation/email', '/admin/installation/security', '/admin/installation/feeds', '/admin/installation/scheduled-tasks',
      '/admin/installation/configuration-file',
    ]);
  });

  it('shows neither the platform pages nor the Installation group to an Administrator of the platform workspace', () => {
    tenant.isPlatformHost = true;
    access.isGlobalAdmin = true;
    renderAdmin();
    expect(screen.queryByText('nav:sidebar.admin.sections.installation')).not.toBeInTheDocument();
    expect(within(screen.getByRole('list')).queryAllByRole('link')).toEqual([]);
  });
});

describe('Layout: All settings', () => {
  afterEach(() => {
    access.isGlobalAdmin = false;
    access.isPlatformAdmin = false;
    access.grants = null;
    access.deploymentMode = 'multi-tenant';
    tenant.isPlatformHost = false;
  });

  function Where() {
    return <div data-testid="where">{useLocation().pathname}</div>;
  }

  function renderAt(path: string) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="*" element={<Where />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }
  const selectedTabs = () => screen.queryAllByRole('tab').filter((tab) => tab.getAttribute('aria-selected') === 'true');

  it('ends the Administration menu on site, under a divider after the Installation section', () => {
    access.isGlobalAdmin = true;
    access.deploymentMode = 'single-tenant';
    renderAt('/admin/all-settings');
    const list = screen.getByRole('list');
    const entry = within(list).getByRole('link', { name: 'nav:sidebar.admin.allSettings' });
    expect(entry).toHaveAttribute('href', '/admin/all-settings');
    expect(entry).toHaveClass('Mui-selected');
    const tasks = within(list).getByRole('link', { name: 'nav:sidebar.platform.scheduledTasks' });
    const divider = within(list).getAllByRole('separator').slice(-1)[0];
    expect(tasks.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(divider.compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(list).getAllByRole('link').slice(-1)[0]).toBe(entry);
    expect(screen.getByRole('tab', { name: 'nav:workspaces.admin' })).toHaveAttribute('aria-selected', 'true');
  });

  it('ends the Administration menu of a users administrator in the cloud', () => {
    access.grants = { users: 'admin' };
    renderAt('/admin/users');
    const links = within(screen.getByRole('list')).getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(links.slice(-1)).toEqual(['/admin/all-settings']);
  });

  it('is absent from the platform menu', () => {
    tenant.isPlatformHost = true;
    access.isGlobalAdmin = true;
    access.isPlatformAdmin = true;
    renderAt('/admin/tenants');
    expect(within(screen.getByRole('list')).queryByRole('link', { name: 'nav:sidebar.admin.allSettings' })).not.toBeInTheDocument();
  });

  it('gives no Administration tab nor side menu to a person who sees no other entry, and highlights no section', () => {
    access.grants = { budget: 'reader' };
    renderAt('/admin/all-settings');
    expect(screen.getByTestId('where')).toHaveTextContent('/admin/all-settings');
    expect(screen.queryByRole('tab', { name: 'nav:workspaces.admin' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'nav:workspaces.budgetManagement' })).toBeInTheDocument();
    expect(selectedTabs()).toEqual([]);
    expect(screen.queryByRole('link', { name: 'nav:sidebar.admin.allSettings' })).not.toBeInTheDocument();
  });

  it.each<[string, () => void]>([
    ['a person with no administration right', () => { access.grants = { budget: 'reader' }; }],
    ['an Administrator', () => { access.isGlobalAdmin = true; }],
    ['an Administrator on site', () => { access.isGlobalAdmin = true; access.deploymentMode = 'single-tenant'; }],
    ['the platform administrator, on the platform host', () => {
      tenant.isPlatformHost = true;
      access.isGlobalAdmin = true;
      access.isPlatformAdmin = true;
    }],
  ])('sits in the account menu above the profile for %s, and opens the page', (_person, setUp) => {
    setUp();
    renderAt('/');
    fireEvent.click(screen.getByRole('button', { name: 'nav:topBar.account' }));
    const menu = within(screen.getByRole('menu'));
    const items = menu.getAllByRole('menuitem').map((item) => item.textContent);
    expect(items.indexOf('nav:sidebar.admin.allSettings')).toBe(items.indexOf('nav:userMenu.myProfile') - 1);
    fireEvent.click(menu.getByRole('menuitem', { name: 'nav:sidebar.admin.allSettings' }));
    return waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/admin/all-settings'));
  });
});

describe('Layout agents menu: shared context', () => {
  afterEach(() => {
    access.grants = null;
    access.aiSettings = false;
    access.aiData = undefined;
  });

  it('shows the shared context profiles to an agents reader', () => {
    access.grants = { ai_agents: 'reader' };
    access.aiSettings = true;
    access.aiData = {
      surfaces: { chat: { available: false }, settings: { available: false } },
      instance_features: { ai_settings: true },
    };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/agents']}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/agents" element={<div>agents</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByRole('link', { name: 'nav:sidebar.agents.sharedContext' })).toHaveAttribute('href', '/agents/shared-context');
  });
});

describe('Layout administration sidebar: the Organization right', () => {
  afterEach(() => {
    access.grants = null;
    access.limited = false;
    access.deploymentMode = 'multi-tenant';
  });

  function renderAdmin() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/admin/branding']}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/admin/branding" element={<div>branding</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }
  const menuLinks = () => within(screen.getByRole('list')).getAllByRole('link').map((link) => link.getAttribute('href'));
  const adminTab = () => within(screen.getByRole('tablist', { name: 'nav:topBar.sectionNav' }))
    .queryByRole('tab', { name: 'nav:workspaces.admin' });

  it.each([['in the cloud', 'multi-tenant'], ['on site', 'single-tenant']] as const)(
    'gives an organization reader alone the Administration tab, Roles and the three pages, %s',
    (_place, mode) => {
      access.grants = { organization: 'reader' };
      access.deploymentMode = mode;
      renderAdmin();
      expect(adminTab()).toBeInTheDocument();
      expect(menuLinks()).toEqual(['/admin/roles', '/admin/audit-logs', '/admin/auth', '/admin/branding', '/admin/all-settings']);
    },
  );

  it('shows Branding and Authentication, neither Roles nor the Audit log, to an organization reader limited to one company', () => {
    access.grants = { organization: 'reader' };
    access.limited = true;
    renderAdmin();
    expect(adminTab()).toBeInTheDocument();
    expect(menuLinks()).toEqual(['/admin/auth', '/admin/branding', '/admin/all-settings']);
  });

  it('shows none of the three pages to a users administrator alone', () => {
    access.grants = { users: 'admin' };
    renderAdmin();
    expect(menuLinks()).toEqual(['/admin/users', '/admin/roles', '/admin/data-access', '/admin/all-settings']);
  });
});

describe('Layout user menu: about', () => {
  afterEach(() => {
    access.version = 'unknown';
  });

  it('shows About KANAP after Logout, with the version, and opens the dialog', () => {
    access.version = '26.10.1';
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'nav:topBar.account' }));

    const item = within(screen.getByRole('menu')).getByRole('menuitem', { name: /settings:about\.title/ });
    expect(item).toHaveTextContent('26.10.1');
    const logout = screen.getByRole('menuitem', { name: 'nav:userMenu.logout' });
    expect(logout.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(item);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('about-dialog')).toBeInTheDocument();
  });

  it('shows no version next to the item while the version is unknown', () => {
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'nav:topBar.account' }));

    const item = within(screen.getByRole('menu')).getByRole('menuitem', { name: /settings:about\.title/ });
    expect(item).toHaveTextContent(/^settings:about\.title$/);
  });
});

describe('Layout user menu: display name', () => {
  const namedProfile = { first_name: 'Ada' as string | null, last_name: 'Lovelace' as string | null, email: 'ada@example.com' as string | null };

  afterEach(() => {
    access.profile = { ...namedProfile };
  });

  function openAccountMenu() {
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'nav:topBar.account' }));
    return within(screen.getByRole('menu'));
  }

  it('shows the name and the email when the profile has a name', () => {
    const menu = openAccountMenu();
    expect(menu.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(menu.getByText('ada@example.com')).toBeInTheDocument();
  });

  it('shows the email once when the profile has no name', () => {
    access.profile = { first_name: null, last_name: null, email: 'owner@example.com' };
    const menu = openAccountMenu();
    expect(menu.getAllByText('owner@example.com')).toHaveLength(1);
    expect(menu.queryByText('User')).not.toBeInTheDocument();
  });

  it('treats a blank name as absent and still shows the email once', () => {
    access.profile = { first_name: '  ', last_name: '', email: 'owner@example.com' };
    const menu = openAccountMenu();
    expect(menu.getAllByText('owner@example.com')).toHaveLength(1);
    expect(menu.queryByText('User')).not.toBeInTheDocument();
  });

  it('keeps a partial name and the email under it', () => {
    access.profile = { first_name: 'Ada', last_name: null, email: 'ada@example.com' };
    const menu = openAccountMenu();
    expect(menu.getByText('Ada')).toBeInTheDocument();
    expect(menu.getByText('ada@example.com')).toBeInTheDocument();
  });
});

describe('Layout section tabs order', () => {
  it('puts the IT landscape before the portfolio', () => {
    renderShell();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'nav:workspaces.itOperations',
      'nav:workspaces.portfolio',
      'nav:workspaces.knowledge',
      'nav:workspaces.budgetManagement',
      'nav:workspaces.masterData',
      'nav:workspaces.admin',
    ]);
  });
});

describe('Layout section tabs on a narrow window', () => {
  it('scroll horizontally instead of clipping the first and last sections', () => {
    renderShell();
    const tablist = screen.getByRole('tablist', { name: 'nav:topBar.sectionNav' });
    const tabs = tablist.closest('.MuiTabs-root') as HTMLElement;
    // Centered tabs overflow on both sides and cut the first label; scrollable tabs keep every label whole.
    expect(tabs.querySelector('.MuiTabs-scrollableX')).not.toBeNull();
    expect(tablist.classList.contains('MuiTabs-centered')).toBe(false);
  });
});

describe('Layout section tabs underline', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('follows the active tab when the row changes width, as when the logo loads', () => {
    const watches: Array<{ callback: ResizeObserverCallback; targets: Element[]; live: boolean }> = [];
    class FakeResizeObserver {
      private watch: { callback: ResizeObserverCallback; targets: Element[]; live: boolean };
      constructor(callback: ResizeObserverCallback) { this.watch = { callback, targets: [], live: true }; watches.push(this.watch); }
      observe(target: Element) { this.watch.targets.push(target); }
      unobserve() {}
      disconnect() { this.watch.live = false; }
    }
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    renderShell();
    const nav = screen.getByRole('tablist', { name: 'nav:topBar.sectionNav' });
    const root = nav.closest('.MuiTabs-root') as HTMLElement;
    const active = within(nav).getByRole('tab', { selected: true });
    const indicator = root.querySelector('.MuiTabs-indicator') as HTMLElement;

    // The logo loads: the row narrows and its centred tabs move, without changing size.
    const rect = (left: number, width: number) => ({ left, width, right: left + width, top: 0, bottom: 48, height: 48, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this === active) return rect(420, 124);
      if (this.classList.contains('MuiTabs-scroller')) return rect(100, 1000);
      return rect(0, 0);
    });
    const rowWatches = watches.filter((w) => w.live && w.targets.includes(root));
    expect(rowWatches).toHaveLength(1);
    act(() => rowWatches[0].callback([], {} as ResizeObserver));

    expect(indicator.style.left).toBe('320px');
    expect(indicator.style.width).toBe('124px');
  });

  it('checks again whether the tabs overflow when the row changes width, as when the logo loads', () => {
    const watches: Array<{ callback: ResizeObserverCallback; targets: Element[]; live: boolean }> = [];
    class FakeResizeObserver {
      private watch: { callback: ResizeObserverCallback; targets: Element[]; live: boolean };
      constructor(callback: ResizeObserverCallback) { this.watch = { callback, targets: [], live: true }; watches.push(this.watch); }
      observe(target: Element) { this.watch.targets.push(target); }
      unobserve() {}
      disconnect() { this.watch.live = false; }
    }
    // MUI shows its scroll arrows from what an IntersectionObserver reports on the first and
    // last tabs: every new observer reports afresh.
    let intersectionChecks = 0;
    class FakeIntersectionObserver {
      constructor() { intersectionChecks += 1; }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
    renderShell();
    const root = screen.getByRole('tablist', { name: 'nav:topBar.sectionNav' }).closest('.MuiTabs-root') as HTMLElement;
    const rowWatches = watches.filter((w) => w.live && w.targets.includes(root));
    expect(rowWatches).toHaveLength(1);

    const before = intersectionChecks;
    act(() => rowWatches[0].callback([], {} as ResizeObserver));

    expect(intersectionChecks).toBeGreaterThan(before);
  });
});

describe('Layout section tabs scroll arrows', () => {
  // MUI shows each arrow while the first (or last) tab is out of view, watched by an IntersectionObserver.
  type Watch = { targets: Element[]; live: boolean };
  const watches: Watch[] = [];
  class FakeObserver {
    private watch: Watch = { targets: [], live: true };
    constructor() { watches.push(this.watch); }
    observe(target: Element) { this.watch.targets.push(target); }
    unobserve() {}
    disconnect() { this.watch.live = false; }
    takeRecords() { return []; }
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    watches.length = 0;
    access.aiChat = false;
    access.aiData = undefined;
  });

  it('watches the tab that is first now, after a workspace appears in front', () => {
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    access.aiChat = true;
    const { rerenderShell } = renderShell();
    // The AI capabilities arrive after the first render and add the AI tab in first place.
    access.aiData = { surfaces: { chat: { available: true }, settings: { available: false } }, instance_features: { ai_settings: false } };
    rerenderShell();
    const nav = screen.getByRole('tablist', { name: 'nav:topBar.sectionNav' });
    const tabs = within(nav).getAllByRole('tab');
    expect(tabs[0]).toHaveTextContent('nav:workspaces.ai');
    const watched = watches.filter((w) => w.live).flatMap((w) => w.targets);
    expect(watched).toContain(tabs[0]);
    expect(watched).toContain(tabs[tabs.length - 1]);
  });

  it('at 375 px, each arrow follows its end of the row and a click scrolls by the tabs that fit', () => {
    // The row's sizes on a 375 px phone: the scroller between the two arrows, each tab ~90 px.
    const SCROLLER = 247;
    const TAB = 90;
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('MuiTabs-scroller')) return SCROLLER;
      if (this.classList.contains('MuiTab-root')) return TAB;
      return 0;
    });
    // The observers report on demand, as the browser does once the row is laid out.
    const live: Array<{ callback: IntersectionObserverCallback; targets: Element[]; on: boolean }> = [];
    class ReportingObserver {
      private entry: { callback: IntersectionObserverCallback; targets: Element[]; on: boolean };
      constructor(callback: IntersectionObserverCallback) { this.entry = { callback, targets: [], on: true }; live.push(this.entry); }
      observe(target: Element) { this.entry.targets.push(target); }
      unobserve() {}
      disconnect() { this.entry.on = false; }
      takeRecords() { return []; }
    }
    vi.stubGlobal('IntersectionObserver', ReportingObserver);
    // MUI animates the scroll over animation frames: run them on demand, 16 ms apart.
    let frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
    const runFrames = () => {
      for (let time = 0; frames.length > 0 && time < 2000; time += 16) {
        const due = frames;
        frames = [];
        due.forEach((cb) => cb(time));
      }
    };
    try {
      renderShell();
      const nav = screen.getByRole('tablist', { name: 'nav:topBar.sectionNav' });
      const root = nav.closest('.MuiTabs-root') as HTMLElement;
      const scroller = root.querySelector('.MuiTabs-scroller') as HTMLElement;
      let scrollLeft = 0;
      Object.defineProperty(scroller, 'scrollLeft', { configurable: true, get: () => scrollLeft, set: (value: number) => { scrollLeft = value; } });
      const tabs = within(nav).getAllByRole('tab');
      expect(tabs.length * TAB).toBeGreaterThan(SCROLLER);
      const report = (first: boolean, last: boolean) => act(() => {
        for (const watch of live.filter((w) => w.on)) {
          for (const target of watch.targets) {
            const isIntersecting = target === tabs[0] ? first : last;
            watch.callback([{ isIntersecting, target } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
          }
        }
      });
      const arrows = () => Array.from(root.querySelectorAll('.MuiTabScrollButton-root')) as HTMLElement[];

      // At the start: the first tab in view, the last out of view.
      report(true, false);
      expect(arrows()).toHaveLength(2);
      expect(arrows()[0]).toHaveClass('Mui-disabled');
      expect(arrows()[1]).not.toHaveClass('Mui-disabled');

      // A click on the end arrow scrolls by the whole tabs that fit in the scroller: two of them.
      fireEvent.click(arrows()[1]);
      runFrames();
      expect(scrollLeft).toBe(2 * TAB);

      // At the end: the start arrow on, the end arrow off.
      report(false, true);
      expect(arrows()[0]).not.toHaveClass('Mui-disabled');
      expect(arrows()[1]).toHaveClass('Mui-disabled');
    } finally {
      width.mockRestore();
    }
  });
});

describe('Layout IT menu', () => {
  afterEach(() => {
    access.grants = null;
    access.vulnerabilityFeed = false;
    applicationVisibility.isLoading = false;
    applicationVisibility.hasScopedApplicationReaderAccess = false;
    applicationVisibility.shouldHideApplications = false;
  });

  function renderIt(path = '/it/assets') {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/it/*" element={<div>it page</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  /** Section titles and entries, in the order the drawer draws them. */
  function navTexts(container: HTMLElement): string[] {
    const drawer = container.querySelector('.MuiDrawer-paper');
    if (!drawer) throw new Error('IT drawer missing');
    return [...drawer.querySelectorAll('.MuiListSubheader-root, a')].map((node) => (node.textContent || '').trim());
  }

  it('lists applications, infrastructure, security and risks, then the import and the settings', () => {
    access.vulnerabilityFeed = true;
    const { container } = renderIt();

    expect(navTexts(container)).toEqual([
      'nav:sidebar.it.sections.applications',
      'nav:sidebar.it.applications',
      'nav:sidebar.it.utilities',
      'nav:sidebar.it.interfaces',
      'nav:sidebar.it.interfaceMap',
      'nav:sidebar.it.sections.infrastructure',
      'nav:sidebar.it.locations',
      'nav:sidebar.it.assets',
      'nav:sidebar.it.technologies',
      'nav:sidebar.it.connections',
      'nav:sidebar.it.connectionMap',
      'nav:sidebar.it.sections.securityAndRisks',
      'nav:sidebar.it.vulnerabilities',
      'nav:sidebar.it.endOfSupport',
      'nav:sidebar.it.administrationView',
      'nav:sidebar.it.incidents',
      'nav:sidebar.it.inventory',
      'nav:sidebar.it.settings',
    ]);
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.applications' })).toHaveAttribute('href', '/it/applications');
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.interfaceMap' })).toHaveAttribute('href', '/it/interface-map');
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.assets' })).toHaveAttribute('href', '/it/assets');
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.administrationView' })).toHaveAttribute('href', '/it/administration-view');
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.technologies' })).toHaveAttribute('href', '/it/technologies');
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.locations' })).toHaveAttribute('href', '/it/locations');
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.endOfSupport' })).toHaveAttribute('href', '/it/technologies/end-of-support');
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.vulnerabilities' })).toHaveAttribute('href', '/it/vulnerabilities');
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.settings' })).toHaveAttribute('href', '/it/settings');
    expect(screen.queryByRole('link', { name: 'nav:sidebar.it.netbox' })).not.toBeInTheDocument();
  });

  it('offers the inventory import to an administrator of the infrastructure only', () => {
    access.grants = { infrastructure: 'reader' };
    const { unmount } = renderIt();
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.assets' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'nav:sidebar.it.inventory' })).not.toBeInTheDocument();
    unmount();
    access.grants = { infrastructure: 'admin' };
    renderIt();
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.inventory' })).toHaveAttribute('href', '/it/inventory');
  });

  it('hides vulnerabilities while the feed is off, and still has no Netbox entry', () => {
    renderIt();
    expect(screen.queryByRole('link', { name: 'nav:sidebar.it.vulnerabilities' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'nav:sidebar.it.netbox' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.incidents' })).toBeInTheDocument();
  });

  it('drops a section title when every entry of that section is hidden', () => {
    access.grants = { locations: 'reader' };
    const { container } = renderIt('/it/locations');

    expect(navTexts(container)).toEqual(['nav:sidebar.it.sections.infrastructure', 'nav:sidebar.it.locations']);
  });

  it('shows the utilities, not the applications, to an infrastructure reader', () => {
    access.grants = { infrastructure: 'reader' };
    const { container } = renderIt();
    const texts = navTexts(container);

    expect(texts.slice(0, 3)).toEqual(['nav:sidebar.it.sections.applications', 'nav:sidebar.it.utilities', 'nav:sidebar.it.sections.infrastructure']);
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.utilities' })).toHaveAttribute('href', '/it/utilities');
    expect(screen.queryByRole('link', { name: 'nav:sidebar.it.applications' })).not.toBeInTheDocument();
  });

  it('leaves no section title when the only reachable page is settings', () => {
    access.grants = { settings: 'reader' };
    const { container } = renderIt('/it/settings');

    expect(navTexts(container)).toEqual(['nav:sidebar.it.settings']);
    expect(container.querySelectorAll('.MuiListSubheader-root')).toHaveLength(0);
  });

  it('leaves the utilities alone in their section when a scoped reader cannot see the applications', () => {
    applicationVisibility.hasScopedApplicationReaderAccess = true;
    applicationVisibility.shouldHideApplications = true;
    const { container } = renderIt();

    expect(navTexts(container).slice(0, 3)).toEqual(['nav:sidebar.it.sections.applications', 'nav:sidebar.it.utilities', 'nav:sidebar.it.sections.infrastructure']);
    expect(screen.queryByRole('link', { name: 'nav:sidebar.it.applications' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'nav:sidebar.it.interfaces' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'nav:sidebar.it.interfaceMap' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.assets' })).toBeInTheDocument();
  });

  it('keeps Applications when a scoped reader may see that list and not the interface pages', () => {
    applicationVisibility.hasScopedApplicationReaderAccess = true;
    const { container } = renderIt('/it/applications');
    const texts = navTexts(container);

    expect(texts).toContain('nav:sidebar.it.sections.applications');
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.applications' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'nav:sidebar.it.interfaces' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'nav:sidebar.it.interfaceMap' })).not.toBeInTheDocument();
  });

  it('shows Settings to someone who can open the lists or administer infrastructure', () => {
    access.grants = { settings: 'reader' };
    const { unmount } = renderIt('/it/settings');
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.settings' })).toBeInTheDocument();
    unmount();

    access.grants = { infrastructure: 'admin' };
    renderIt('/it/assets');
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.settings' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'nav:sidebar.it.netbox' })).not.toBeInTheDocument();
  });

  it('hides Settings from an infrastructure reader', () => {
    access.grants = { infrastructure: 'reader' };
    renderIt('/it/assets');
    expect(screen.queryByRole('link', { name: 'nav:sidebar.it.settings' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'nav:sidebar.it.assets' })).toBeInTheDocument();
  });

  it('opens the manual of the tab on screen', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    try {
      const { unmount } = renderIt('/it/settings/netbox?state=linked');
      fireEvent.click(screen.getByRole('button', { name: 'nav:topBar.openDocs' }));
      expect(open).toHaveBeenCalledWith('https://doc.kadratis.com/netbox/', '_blank', 'noopener,noreferrer');
      unmount();
      open.mockClear();

      renderIt('/it/settings/lists?state=linked');
      fireEvent.click(screen.getByRole('button', { name: 'nav:topBar.openDocs' }));
      expect(open).toHaveBeenCalledWith('https://doc.kadratis.com/it-ops-settings/', '_blank', 'noopener,noreferrer');
    } finally {
      open.mockRestore();
    }
  });
});

describe('Layout Plaid tab when chat is turned off', () => {
  afterEach(() => {
    access.aiChat = false;
    access.aiData = undefined;
  });

  function plaidTab() {
    const nav = screen.getByRole('tablist', { name: 'nav:topBar.sectionNav' });
    return within(nav).queryByRole('tab', { name: 'nav:workspaces.ai' });
  }

  it('keeps the Plaid tab for someone who may use the chat', () => {
    access.aiChat = true;
    access.aiData = {
      surfaces: {
        chat: {
          available: false,
          permission_granted: true,
          tenant_enabled: false,
          reasons: ['tenant_disabled'],
        },
        settings: { available: true },
      },
      instance_features: { ai_settings: true },
    };
    renderShell();
    expect(plaidTab()).toBeInTheDocument();
  });

  it('hides the Plaid tab when the chat right is missing', () => {
    access.aiChat = true;
    access.aiData = {
      surfaces: {
        chat: {
          available: false,
          permission_granted: false,
          tenant_enabled: false,
          reasons: ['tenant_disabled', 'permission_denied'],
        },
        settings: { available: false },
      },
      instance_features: { ai_settings: false },
    };
    renderShell();
    expect(plaidTab()).not.toBeInTheDocument();
  });
});

describe('Layout agent badges', () => {
  const trialSubscription = {
    status: 'trialing',
    is_subscription_healthy: false,
    trial_days_remaining: 5,
  };

  afterEach(() => {
    access.aiSettings = false;
    access.aiData = undefined;
    access.subscription = trialSubscription;
    vi.mocked(aiAgentControlApi.getBadges).mockClear();
  });

  // Agents are visible: the feature is on, the person may read them, and the instance allows it.
  function readerOfAgents() {
    access.aiSettings = true;
    access.aiData = {
      surfaces: { chat: { available: false }, settings: { available: false } },
      instance_features: { ai_settings: true },
    };
  }

  it('does not request agent badges when the subscription refuses access', async () => {
    readerOfAgents();
    access.subscription = { ...trialSubscription, access_allowed: false };
    renderShell();
    // The query starts in an effect. Give it the turn it would use, then check it stayed quiet.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(aiAgentControlApi.getBadges).not.toHaveBeenCalled();
  });

  it('requests agent badges when the subscription allows access', async () => {
    readerOfAgents();
    access.subscription = { ...trialSubscription, access_allowed: true };
    renderShell();
    await waitFor(() => expect(aiAgentControlApi.getBadges).toHaveBeenCalled());
  });

  it('requests agent badges when there is no subscription summary', async () => {
    readerOfAgents();
    access.subscription = null;
    renderShell();
    await waitFor(() => expect(aiAgentControlApi.getBadges).toHaveBeenCalled());
  });
});

describe('Layout while the workspace is erased or loaded', () => {
  afterEach(() => {
    access.profile.id = null;
    access.deploymentMode = 'multi-tenant';
    onboardingGet.mockReset();
  });

  const state = (status: string) => ({
    angle: null, mode: 'example', chosen_at: null, can_choose: true, steps: [], next_step: null, completed: false, dismissed_at: null,
    sample_data: { status, step: null }, reset_in_progress: status === 'resetting',
  });
  function Page() {
    return <div data-testid="work">{String(React.useContext(SampleDataWorkContext))}</div>;
  }
  function renderPage() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/it/applications']}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/it/*" element={<Page />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    return client;
  }

  it('tells the page on screen what runs, then that it ended', async () => {
    access.profile.id = 'user-1';
    onboardingGet.mockResolvedValue(state('resetting'));
    const client = renderPage();
    expect(screen.getByTestId('work')).toHaveTextContent('false');
    await waitFor(() => expect(screen.getByTestId('work')).toHaveTextContent('resetting'));
    onboardingGet.mockResolvedValue(state('loading'));
    await act(async () => { client.setQueryData(ONBOARDING_QUERY_KEY, state('loading')); });
    await waitFor(() => expect(screen.getByTestId('work')).toHaveTextContent('loading'));
    onboardingGet.mockResolvedValue(state('loaded'));
    await act(async () => { client.setQueryData(ONBOARDING_QUERY_KEY, state('loaded')); });
    await waitFor(() => expect(screen.getByTestId('work')).toHaveTextContent('false'));
  });

  it('says nothing on-premise, where there is no onboarding', async () => {
    access.profile.id = 'user-1';
    access.deploymentMode = 'single-tenant';
    onboardingGet.mockResolvedValue(state('loading'));
    renderPage();
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByTestId('work')).toHaveTextContent('false');
    expect(onboardingGet).not.toHaveBeenCalled();
  });
});

describe('Layout first-steps line', () => {
  let appTheme: Theme;

  beforeAll(async () => {
    // This file mocks ThemeContext for `useThemeMode`. The hint reads `palette.kanap` from the app theme.
    const actual = await vi.importActual<typeof import('../config/ThemeContext')>('../config/ThemeContext');
    appTheme = actual.createAppTheme('light');
  });

  afterEach(() => {
    access.profile.id = null;
    onboardingGet.mockReset();
    writeActiveStep(null);
  });

  function renderIt(path: string) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <ThemeProvider theme={appTheme}>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/it/*" element={<div>it page</div>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>,
    );
  }

  /** The side menu's scroll box: the drawer's content under the toolbar spacer. */
  function navScroll(container: HTMLElement): HTMLElement {
    const paper = container.querySelector('.MuiDrawer-paper');
    if (!paper) throw new Error('side menu missing');
    const box = [...paper.children].find((child) => getComputedStyle(child).overflowY === 'auto');
    if (!(box instanceof HTMLElement)) throw new Error('menu scroll area missing');
    return box;
  }

  function hintState() {
    return {
      angle: 'cartography' as const,
      mode: 'own_data' as const,
      chosen_at: '2026-11-02T09:00:00.000Z',
      can_choose: true,
      steps: [{ key: 'own_applications', done_at: '2026-11-02T09:20:00.000Z', automatic: true }],
      next_step: null,
      completed: true,
      dismissed_at: null,
      sample_data: { status: 'idle', step: null },
      reset_in_progress: false,
    };
  }

  function bottomPadding(container: HTMLElement): number {
    return Number.parseFloat(getComputedStyle(navScroll(container)).paddingBottom) || 0;
  }

  it('puts the line under the top bar, above the side menu and the page, and reserves nothing in the menu', async () => {
    const plain = renderIt('/it/applications');
    expect(bottomPadding(plain.container)).toBe(0);
    plain.unmount();

    access.profile.id = 'user-1';
    onboardingGet.mockResolvedValue(hintState());
    const { container } = renderIt('/it/applications?step=own_applications');
    const line = await screen.findByRole('region', { name: 'onboarding.firstSteps.steps.own_applications.title' });
    const appBar = container.querySelector('.MuiAppBar-root') as HTMLElement;
    const menu = container.querySelector('.MuiDrawer-paper') as HTMLElement;
    const main = container.querySelector('main') as HTMLElement;
    const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    // A line of the shell, outside the menu and the page, between the top bar and both.
    expect(menu).not.toContainElement(line);
    expect(main).not.toContainElement(line);
    expect(follows(appBar, line)).toBe(true);
    expect(follows(line, menu)).toBe(true);
    expect(follows(line, main)).toBe(true);
    // In the flow: the menu and the page start under it instead of under the window's top edge.
    expect(getComputedStyle(line).position).not.toBe('fixed');
    expect(getComputedStyle(menu).position).toBe('relative');
    expect(bottomPadding(container)).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'onboarding.firstSteps.gotIt' }));
    await waitFor(() => expect(screen.queryByRole('region')).not.toBeInTheDocument());
    expect(bottomPadding(container)).toBe(0);
  });

  it('takes the module of the top bar: on a refusal, the section of the refused address', async () => {
    access.profile.id = 'user-1';
    onboardingGet.mockResolvedValue(hintState());
    writeActiveStep({ key: 'own_applications' });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={appTheme}>
          <MemoryRouter initialEntries={[{ pathname: '/403', state: { from: '/it/applications/APP-1' } }]}>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/403" element={<div>refused</div>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>,
    );
    const line = await screen.findByRole('region', { name: 'onboarding.firstSteps.steps.own_applications.title' });
    expect(within(line).getByRole('button', { name: 'onboarding.firstSteps.gotIt' })).toBeInTheDocument();
    expect(within(line).queryByRole('button', { name: 'onboarding.firstSteps.line.resume' })).not.toBeInTheDocument();
  });

  it('puts an open drawer and a dialog in front of the line', async () => {
    access.profile.id = 'user-1';
    onboardingGet.mockResolvedValue(hintState());
    const { container } = renderIt('/it/applications?step=own_applications');
    const line = await screen.findByRole('region', { name: 'onboarding.firstSteps.steps.own_applications.title' });
    const menu = container.querySelector('.MuiDrawer-paper') as HTMLElement;
    const appBar = container.querySelector('.MuiAppBar-root') as HTMLElement;
    const drawer = render(
      <ThemeProvider theme={appTheme}>
        <Drawer anchor="right" open>
          <div>detail</div>
        </Drawer>
      </ThemeProvider>,
    );
    const modal = document.querySelector('.MuiModal-root') as HTMLElement;
    const z = appTheme.zIndex;

    // The line is a block of the page with no stacking level of its own: anything positioned
    // above the page, an open drawer (`drawer`) or a dialog (`modal`), stands in front of it.
    expect(['', 'static']).toContain(getComputedStyle(line).position);
    expect(['', 'auto']).toContain(getComputedStyle(line).zIndex);
    expect(Number(getComputedStyle(modal).zIndex)).toBe(z.drawer);
    expect(z.modal).toBeGreaterThan(z.drawer);
    expect(Number(getComputedStyle(menu).zIndex)).toBeLessThan(z.drawer);
    expect(Number(getComputedStyle(appBar).zIndex)).toBe(z.drawer + 1);
    drawer.unmount();
  });
});
