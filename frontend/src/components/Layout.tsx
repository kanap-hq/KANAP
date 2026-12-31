import TextTooltip from './workspace/TextTooltip';
import React from 'react';
import { AppBar, Box, useMediaQuery, CircularProgress, Divider, Drawer, IconButton, LinearProgress, List, ListItemButton, ListItemIcon, ListItemText, ListSubheader, Toolbar, Typography, Tooltip, Tabs, Tab, Menu, MenuItem } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import type { TabsActions } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { keyframes } from '@emotion/react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import WorkOutlineIcon from '@mui/icons-material/WorkOutline';
import HubIcon from '@mui/icons-material/Hub';
import PlaylistAddCheckIcon from '@mui/icons-material/PlaylistAddCheck';
import DnsIcon from '@mui/icons-material/Dns';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import HandymanOutlinedIcon from '@mui/icons-material/HandymanOutlined';
import GppMaybeOutlinedIcon from '@mui/icons-material/GppMaybeOutlined';
import EventBusyIcon from '@mui/icons-material/EventBusy';
import BusinessIcon from '@mui/icons-material/Business';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import SchemaIcon from '@mui/icons-material/Schema';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import PeopleIcon from '@mui/icons-material/People';
import MenuIcon from '@mui/icons-material/Menu';
import BarChartIcon from '@mui/icons-material/BarChart';
import DescriptionIcon from '@mui/icons-material/Description';
import CreditCardIcon from '@mui/icons-material/CreditCard';
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings';
import ApartmentIcon from '@mui/icons-material/Apartment';
import HourglassBottomIcon from '@mui/icons-material/HourglassBottom';
import SecurityIcon from '@mui/icons-material/Security';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import LanIcon from '@mui/icons-material/Lan';
import PolylineIcon from '@mui/icons-material/Polyline';
import InsightsIcon from '@mui/icons-material/Insights';
import SettingsIcon from '@mui/icons-material/Settings';
import MailOutlineIcon from '@mui/icons-material/MailOutline';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import CloudDownloadOutlinedIcon from '@mui/icons-material/CloudDownloadOutlined';
import AssignmentIcon from '@mui/icons-material/Assignment';
import StorageIcon from '@mui/icons-material/Storage';
import LocationCityIcon from '@mui/icons-material/LocationCity';
import InboxIcon from '@mui/icons-material/Inbox';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import DateRangeIcon from '@mui/icons-material/DateRange';
import AssessmentIcon from '@mui/icons-material/Assessment';
import HistoryIcon from '@mui/icons-material/History';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import MonitorHeartIcon from '@mui/icons-material/MonitorHeart';
import ScheduleIcon from '@mui/icons-material/Schedule';
import BrushIcon from '@mui/icons-material/Brush';
import DatasetIcon from '@mui/icons-material/Dataset';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import ExtensionIcon from '@mui/icons-material/Extension';
import ReportProblemOutlinedIcon from '@mui/icons-material/ReportProblemOutlined';
import { useAuth } from '../auth/AuthContext';
import { useDataAccessLimited } from '../auth/dataAccess';
import AccountCircleIcon from '@mui/icons-material/AccountCircle';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined';
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined';
import BrightnessAutoIcon from '@mui/icons-material/BrightnessAuto';
import { useTenant } from '../tenant/TenantContext';
import { headerLogo } from '../tenant/headerLogo';
import { PRODUCT_LOGO_RATIO, PRODUCT_NAME } from '../config/product';
import { useFeatures } from '../config/FeaturesContext';
import { useThemeMode } from '../config/ThemeContext';
import { getDocUrl } from '../utils/docUrls';
import AboutDialog from './about/AboutDialog';
import { formatUserName } from '../utils/userDisplay';
import SubscriptionBanner from './SubscriptionBanner';
import TrialChip, { TrialMenuLine } from './TrialChip';
import DevBuildIndicator from './DevBuildIndicator';
import NamePromptDialog from './NamePromptDialog';
import FirstOpenDialog from './onboarding/FirstOpenDialog';
import NavigationTracker from './navigation/NavigationTracker';
import { workspaceOfPath, type WorkspaceKey } from './navigation/workspaces';
import StepHint from './onboarding/StepHint';
import { SampleDataWorkContext } from './onboarding/sampleDataWork';
import { sampleDataWork, useOnboarding } from './onboarding/useOnboarding';
import { focusPageScroller } from './appScroll';
import { useAiCapabilities } from '../ai/useAiCapabilities';
import { chatAwaitsIncludedModelConfirmation, chatTurnedOffByAdmin } from '../ai/includedModel';
import { aiAgentControlApi } from '../ai/aiApi';
import { useTranslation } from 'react-i18next';
import { PagePendingContext } from '../lib/deferredPage';
import { useLocale } from '../i18n/useLocale';
import { useBusinessContributorApplicationVisibility } from '../hooks/useBusinessContributorApplicationVisibility';
import { useGuardedLeave, useInAppLinkGuard } from '../hooks/leaveGuard';
import { canUseAnyOperation } from '../pages/operations/operationAccess';
import { ADMIN_MENU_GROUPS, adminMenuEntries, firstAdminEntry, type AdminMenuContext, type AdminMenuIcon } from '../pages/admin/adminMenu';
import { NotifyProvider } from './notify/NotifyProvider';

/** The pending page bar appears only once a move to another page has lasted a moment. */
const appearLater = keyframes({ to: { opacity: 1 } });

const drawerWidth = 220;

type NavLevel = 'reader' | 'contributor' | 'member' | 'manager' | 'admin';
type NavGrant = { resource: string; level?: NavLevel };
type NavItem = {
  to: string;
  label: string;
  icon: React.ReactNode;
  resource?: string;
  /** Visible when the user has any one of these resources (instead of `resource`). */
  anyResource?: string[];
  level?: NavLevel;
  /** Visible when any one of these holds. Each names its own level. */
  anyOf?: NavGrant[];
};
type NavDivider = { divider: string };
type NavEntry = NavItem | NavDivider;

const workspaceRoutes: Record<WorkspaceKey, string> = {
  ai: '/ai',
  agents: '/agents',
  portfolio: '/portfolio',
  knowledge: '/knowledge',
  it: '/it',
  ops: '/ops',
  'master-data': '/master-data',
  admin: '/admin',
};

/** The icon of each Administration menu line (`pages/admin/adminMenu.ts`). */
const ADMIN_MENU_ICONS: Record<AdminMenuIcon, React.ReactNode> = {
  People: <PeopleIcon />,
  Security: <SecurityIcon />,
  LockOutlined: <LockOutlinedIcon />,
  History: <HistoryIcon />,
  CreditCard: <CreditCardIcon />,
  AdminPanelSettings: <AdminPanelSettingsIcon />,
  Brush: <BrushIcon />,
  Dataset: <DatasetIcon />,
  Storage: <StorageIcon />,
  AutoAwesome: <AutoAwesomeIcon />,
  MonitorHeart: <MonitorHeartIcon />,
  Extension: <ExtensionIcon />,
  Apartment: <ApartmentIcon />,
  HourglassBottom: <HourglassBottomIcon />,
  AccountBalance: <AccountBalanceIcon />,
  Schedule: <ScheduleIcon />,
  Settings: <SettingsIcon />,
  MailOutline: <MailOutlineIcon />,
  DescriptionOutlined: <DescriptionOutlinedIcon />,
  CloudDownloadOutlined: <CloudDownloadOutlinedIcon />,
};

function isNavItem(entry: NavEntry): entry is NavItem {
  return 'to' in entry;
}

/** The resources that grant an item: any one suffices. Empty for an item open to everyone. */
const itemResources = (item: NavItem): string[] => item.anyResource ?? (item.resource ? [item.resource] : []);

/** One grant per way in. `anyOf` carries a level per resource; the other forms share `item.level`. */
const itemGrants = (item: NavItem): NavGrant[] => {
  if (item.anyOf && item.anyOf.length > 0) return item.anyOf;
  return itemResources(item).map((resource) => ({ resource, level: item.level }));
};

// One requirement per granting resource; callers check `some`, so an item with
// several alternatives grants its workspace through any of them.
const getNavRequirements = (entries: NavEntry[]): Array<{ resource: string; level: NavLevel }> =>
  entries
    .filter(isNavItem)
    .flatMap((item) => itemGrants(item).map((grant) => ({ resource: grant.resource, level: grant.level ?? 'reader' })));

export default function Layout() {
  const location = useLocation();
  const navigate = useNavigate();
  // A page with edits it could not save yet asks before a link of the app takes the user away.
  useInAppLinkGuard(navigate);
  const guardedLeave = useGuardedLeave();
  const { logout, token, hasLevel, claims, profile, subscription } = useAuth();
  // Same fallback as the users list: an account with no name is shown by its email.
  // That email is the display name, so the line under it stays hidden.
  const accountLabel = formatUserName(profile);
  const accountEmail = String(profile?.email ?? '').trim();
  const dataAccessLimited = useDataAccessLimited();
  const tenant = useTenant();
  const { isPlatformHost, organisationName } = tenant;
  const { config, isSingleTenant } = useFeatures();
  const { mode, resolvedMode, setMode } = useThemeMode();
  const { state: onboarding } = useOnboarding();
  const aiCapabilities = useAiCapabilities();
  const canShowAgents = config.features.aiSettings
    && hasLevel('ai_agents', 'reader')
    && aiCapabilities.data?.instance_features.ai_settings === true;
  // The integrations page also hosts non-AI connectors (Netbox), so an infrastructure
  // admin reaches it even when the AI settings surface is unavailable.
  const aiSettingsAvailable = config.features.aiSettings
    && aiCapabilities.data?.surfaces.settings.available === true;
  const canShowIntegrations = aiSettingsAvailable || hasLevel('infrastructure', 'admin');
  const agentBadgesQuery = useQuery({
    queryKey: ['ai-agent-control-badges'],
    queryFn: () => aiAgentControlApi.getBadges(),
    // A frozen workspace refuses this route. Skip the request and its minute poll.
    // Without a subscription summary the request stays, as on-premise.
    enabled: canShowAgents && subscription?.access_allowed !== false,
    refetchInterval: 60_000,
  });
  const applicationVisibility = useBusinessContributorApplicationVisibility();
  const { t } = useTranslation(['nav', 'settings']);
  const pagePending = React.useContext(PagePendingContext);
  const locale = useLocale();
  const {
    hasScopedApplicationReaderAccess,
    shouldHideApplications,
  } = applicationVisibility;

  const operations: NavEntry[] = [
    { to: '/ops/budget', label: t('nav:sidebar.ops.budgetLines'), icon: <AccountBalanceWalletIcon />, resource: 'budget' },
    { to: '/ops/contracts', label: t('nav:sidebar.ops.contracts'), icon: <DescriptionIcon />, resource: 'contracts' },
    { to: '/ops/reports', label: t('nav:sidebar.ops.reporting'), icon: <BarChartIcon />, resource: 'reporting' },
    { to: '/ops/operations', label: t('nav:sidebar.ops.administration'), icon: <SettingsIcon />, anyResource: ['budget', 'budget_ops'] },
  ];

  const masterData: NavEntry[] = [
    { divider: t('nav:sidebar.masterData.sections.organization') },
    { to: '/master-data/companies', label: t('nav:sidebar.masterData.companies'), icon: <BusinessIcon />, resource: 'companies' },
    { to: '/master-data/departments', label: t('nav:sidebar.masterData.departments'), icon: <AccountTreeIcon />, resource: 'departments' },
    { to: '/master-data/cost-centers', label: t('nav:sidebar.masterData.costCenters'), icon: <SchemaIcon />, resource: 'cost_centers' },
    { divider: t('nav:sidebar.masterData.sections.externalParties') },
    { to: '/master-data/suppliers', label: t('nav:sidebar.masterData.suppliers'), icon: <LocalShippingIcon />, resource: 'suppliers' },
    { to: '/master-data/contacts', label: t('nav:sidebar.masterData.contacts'), icon: <PeopleIcon />, resource: 'contacts' },
    { divider: t('nav:sidebar.masterData.sections.finance') },
    { to: '/master-data/coa', label: t('nav:sidebar.masterData.chartsOfAccounts'), icon: <StorageIcon />, resource: 'accounts' },
    { to: '/master-data/analytics', label: t('nav:sidebar.masterData.analyticsDimensions'), icon: <InsightsIcon />, resource: 'analytics' },
    { to: '/master-data/working-day-calendars', label: t('nav:sidebar.masterData.workingDayCalendars'), icon: <DateRangeIcon />, resource: 'working_day_profiles' },
    { divider: t('nav:sidebar.masterData.sections.classification') },
    { to: '/master-data/business-processes', label: t('nav:sidebar.masterData.businessProcesses'), icon: <WorkOutlineIcon />, resource: 'business_processes' },
  ];

  const itMenu: NavEntry[] = [
    { divider: t('nav:sidebar.it.sections.applications') },
    { to: '/it/applications', label: t('nav:sidebar.it.applications'), icon: <WorkOutlineIcon />, resource: 'applications' },
    { to: '/it/utilities', label: t('nav:sidebar.it.utilities'), icon: <HandymanOutlinedIcon />, resource: 'infrastructure' },
    { to: '/it/interfaces', label: t('nav:sidebar.it.interfaces'), icon: <HubIcon />, resource: 'applications' },
    { to: '/it/interface-map', label: t('nav:sidebar.it.interfaceMap'), icon: <AccountTreeIcon />, resource: 'applications' },
    { divider: t('nav:sidebar.it.sections.infrastructure') },
    { to: '/it/locations', label: t('nav:sidebar.it.locations'), icon: <LocationCityIcon />, resource: 'locations' },
    { to: '/it/assets', label: t('nav:sidebar.it.assets'), icon: <DnsIcon />, resource: 'infrastructure' },
    { to: '/it/technologies', label: t('nav:sidebar.it.technologies'), icon: <LayersOutlinedIcon />, resource: 'infrastructure' },
    { to: '/it/connections', label: t('nav:sidebar.it.connections'), icon: <LanIcon />, resource: 'infrastructure' },
    { to: '/it/connection-map', label: t('nav:sidebar.it.connectionMap'), icon: <PolylineIcon />, resource: 'infrastructure' },
    { divider: t('nav:sidebar.it.sections.securityAndRisks') },
    ...(config.features.vulnerabilityFeed
      ? [{ to: '/it/vulnerabilities', label: t('nav:sidebar.it.vulnerabilities'), icon: <GppMaybeOutlinedIcon />, resource: 'infrastructure' }]
      : []),
    { to: '/it/technologies/end-of-support', label: t('nav:sidebar.it.endOfSupport'), icon: <EventBusyIcon />, resource: 'infrastructure' },
    { to: '/it/administration-view', label: t('nav:sidebar.it.administrationView'), icon: <AdminPanelSettingsIcon />, resource: 'infrastructure' },
    { to: '/it/incidents', label: t('nav:sidebar.it.incidents'), icon: <ReportProblemOutlinedIcon />, resource: 'incidents' },
    { divider: '' },
    { to: '/it/inventory', label: t('nav:sidebar.it.inventory'), icon: <PlaylistAddCheckIcon />, resource: 'infrastructure', level: 'admin' },
    // Lists need settings; Netbox, now a tab of this page, needs infrastructure admin.
    {
      to: '/it/settings',
      label: t('nav:sidebar.it.settings'),
      icon: <SettingsIcon />,
      anyOf: [{ resource: 'settings' }, { resource: 'infrastructure', level: 'admin' }],
    },
  ];

  const itOperations = itMenu.filter((entry) => (
    !hasScopedApplicationReaderAccess
    || !isNavItem(entry)
    || (
      entry.to !== '/it/interfaces'
      && entry.to !== '/it/interface-map'
      && (!shouldHideApplications || entry.to !== '/it/applications')
    )
  ));

  const portfolioNav: NavEntry[] = [
    { to: '/portfolio/tasks', label: t('nav:sidebar.portfolio.tasks'), icon: <AssignmentIcon />, resource: 'tasks' },
    { to: '/portfolio/requests', label: t('nav:sidebar.portfolio.requests'), icon: <InboxIcon />, resource: 'portfolio_requests' },
    { to: '/portfolio/projects', label: t('nav:sidebar.portfolio.projects'), icon: <AccountTreeIcon />, resource: 'portfolio_projects' },
    { to: '/portfolio/planning', label: t('nav:sidebar.portfolio.planning'), icon: <CalendarMonthIcon />, resource: 'portfolio_planning' },
    { to: '/portfolio/reports', label: t('nav:sidebar.portfolio.reporting'), icon: <AssessmentIcon />, resource: 'portfolio_reports' },
    { to: '/portfolio/contributors', label: t('nav:sidebar.portfolio.contributors'), icon: <PeopleIcon />, resource: 'portfolio_settings' },
    { to: '/portfolio/settings', label: t('nav:sidebar.portfolio.settings'), icon: <SettingsIcon />, resource: 'portfolio_settings' },
  ];

  const knowledgeNav: NavEntry[] = [];

  const agentsNav: NavEntry[] = [
    { to: '/agents', label: t('nav:sidebar.agents.overview'), icon: <AutoAwesomeIcon />, resource: 'ai_agents' },
    {
      to: '/agents/approvals',
      label: agentBadgesQuery.data?.pendingApprovals
        ? t('nav:sidebar.agents.approvalsWithCount', { count: agentBadgesQuery.data.pendingApprovals })
        : t('nav:sidebar.agents.approvals'),
      icon: <InboxIcon />,
      resource: 'ai_agents',
      level: 'reader',
    },
    { to: '/agents/activity', label: t('nav:sidebar.agents.activity'), icon: <HistoryIcon />, resource: 'ai_agents' },
    // An agents reader sees the profiles, read only; the page offers the changes to their administrators.
    { to: '/agents/shared-context', label: t('nav:sidebar.agents.sharedContext'), icon: <MenuBookIcon />, resource: 'ai_agents' },
  ];

  // The Administration menu: the pages the person may open here, from the menu module.
  const adminMenuContext = React.useMemo<AdminMenuContext>(() => ({
    singleTenant: isSingleTenant,
    platformHost: isPlatformHost,
    claims,
    hasLevel,
    dataAccessLimited,
    features: config.features,
    aiSettingsAvailable,
    canShowIntegrations,
  }), [isSingleTenant, isPlatformHost, claims, hasLevel, dataAccessLimited, config.features, aiSettingsAvailable, canShowIntegrations]);
  const adminNav: NavEntry[] = [];
  let adminGroup: string | null = null;
  for (const entry of adminMenuEntries(adminMenuContext)) {
    const { title } = ADMIN_MENU_GROUPS[entry.group];
    if (entry.group !== adminGroup && title !== null) adminNav.push({ divider: title ? t(title) : '' });
    adminGroup = entry.group;
    adminNav.push({ to: entry.to, label: t(entry.label), icon: ADMIN_MENU_ICONS[entry.icon] });
  }

  const [menuAnchor, setMenuAnchor] = React.useState<null | HTMLElement>(null);
  const openMenu = (e: React.MouseEvent<HTMLElement>) => setMenuAnchor(e.currentTarget);
  const closeMenu = () => setMenuAnchor(null);
  const [aboutOpen, setAboutOpen] = React.useState(false);

  // Check if user has access to any resource in a workspace
  const hasWorkspaceAccess = React.useCallback((ws: string): boolean => {
    if (ws === 'ai') {
      if (!config.features.aiChat) return false;
      // Still listed while the page can say why: the included model waits for a confirmation,
      // or an administrator turned chat off.
      return aiCapabilities.data?.surfaces.chat.available === true
        || chatAwaitsIncludedModelConfirmation(aiCapabilities.data)
        || chatTurnedOffByAdmin(aiCapabilities.data);
    }
    if (ws === 'agents') {
      return canShowAgents;
    }
    if (ws === 'knowledge') {
      return hasLevel('knowledge', 'reader');
    }
    if (claims?.isGlobalAdmin || claims?.isPlatformAdmin) return true;
    if (ws === 'admin' && !isPlatformHost) {
      // One page of the menu is enough to justify the admin workspace.
      return firstAdminEntry(adminMenuContext) !== null;
    }
    const resources = getNavRequirements(
      ws === 'ops' ? operations
        : ws === 'master-data' ? masterData
          : ws === 'it' ? itOperations
            : ws === 'portfolio' ? portfolioNav
              : ws === 'knowledge' ? knowledgeNav
                : [],
    );
    return resources.some(r => hasLevel(r.resource, r.level));
  }, [hasLevel, claims, config.features.aiChat, isPlatformHost, adminMenuContext, aiCapabilities.data, canShowAgents, hasScopedApplicationReaderAccess, shouldHideApplications]);

  // Determine which workspaces are visible
  const visibleWorkspaces = React.useMemo(() => {
    if (isPlatformHost) return ['admin'];
    const all = ['ai', 'agents', 'it', 'portfolio', 'knowledge', 'ops', 'master-data', 'admin'] as const;
    return all.filter(ws => hasWorkspaceAccess(ws));
  }, [isPlatformHost, hasWorkspaceAccess]);

  // The refusal page shows in the section of the address it refused, when the person sees that section.
  const refusedFrom = location.pathname === '/403' ? (location.state as { from?: unknown } | null)?.from : undefined;
  const shownPath = typeof refusedFrom === 'string' && refusedFrom.startsWith('/') && !refusedFrom.startsWith('//')
    && (visibleWorkspaces as readonly string[]).includes(workspaceOfPath(refusedFrom))
    ? refusedFrom
    : location.pathname;

  // Derive active workspace from the current route to keep the top bar highlight in sync
  // An Administration address belongs to that section only for whom its tab shows (All settings
  // opens to everyone): for the others it highlights no section and has no side menu.
  const workspace: WorkspaceKey | 'home' = React.useMemo(() => {
    if (isPlatformHost) return 'admin';
    const ws = workspaceOfPath(shownPath);
    return ws === 'admin' && !visibleWorkspaces.includes('admin') ? 'home' : ws;
  }, [shownPath, isPlatformHost, visibleWorkspaces]);
  // Below md the side menu opens over the page, closed at first and at each navigation, so that the
  // page has the whole width; what the person keeps on a wide screen (`navOpen`) stays theirs.
  const overlayNav = useMediaQuery(useTheme().breakpoints.down('md'));
  const [overlayNavOpen, setOverlayNavOpen] = React.useState(false);
  React.useEffect(() => { setOverlayNavOpen(false); }, [location.pathname, overlayNav]);
  const [wideNavOpen, setNavOpen] = React.useState<boolean>(() => {
    // Default to open unless explicitly stored as 'false'
    try {
      return window.localStorage.getItem('navOpen') !== 'false';
    } catch {
      return true;
    }
  });

  React.useEffect(() => {
    try {
      window.localStorage.setItem('navOpen', String(wideNavOpen));
    } catch {}
  }, [wideNavOpen]);
  /** The entries show with their names: always over the page. */
  const navOpen = overlayNav || wideNavOpen;
  const navShown = overlayNav ? overlayNavOpen : wideNavOpen;
  // The home page, Knowledge and Kad have no side menu.
  const hasSideNav = workspace !== 'home' && workspace !== 'knowledge' && workspace !== 'ai';

  const themeModeLabel = mode === 'system' ? t('settings:appearance.system') : mode === 'dark' ? t('settings:appearance.dark') : t('settings:appearance.light');
  const themeModeIcon = mode === 'dark'
    ? <DarkModeOutlinedIcon />
    : mode === 'light'
      ? <LightModeOutlinedIcon />
      : <BrightnessAutoIcon />;
  // The workspace's logo, else the product's; the name in their place when the workspace chose it.
  const logo = headerLogo(tenant, resolvedMode);
  const showHeaderLogo = !!logo;

  // Block initial render until AI capabilities resolve, so workspace/admin
  // gating doesn't decide on `undefined` data and hide Plaid tabs. Placed
  // after all hooks to satisfy Rules of Hooks (early return must not skip
  // useState/useCallback/useMemo/useEffect calls above).
  const aiGatingNeeded = config.features.aiChat || config.features.aiSettings;
  const waitingForAiGating = aiGatingNeeded
    && (aiCapabilities.isLoading || (!aiCapabilities.data && aiCapabilities.isFetching));
  const shellReady = !waitingForAiGating && !applicationVisibility.isLoading;

  // Each navigation starts at the top of the page and hands keyboard focus to the page's
  // scroller (see appScroll.ts), so PageDown / Space / arrows work without a click first.
  const pageScrollerRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    const scroller = pageScrollerRef.current;
    if (!shellReady || !scroller) return undefined;
    scroller.scrollTop = 0;
    return focusPageScroller(scroller);
  }, [location.pathname, shellReady]);

  // MUI moves the section underline and decides on its scroll arrows when a tab changes
  // size, not when the row does. The row's width changes when the logo or the workspace name
  // loads or the trial chip appears: the centred tabs move, and they may start or stop
  // overflowing (the logo keeps its size, so it loads after MUI's first check). Follow the
  // row's size.
  const sectionTabsActions = React.useRef<TabsActions | null>(null);
  const sectionTabsObserver = React.useRef<ResizeObserver | null>(null);
  const sectionTabsRef = React.useCallback((node: HTMLDivElement | null) => {
    sectionTabsObserver.current?.disconnect();
    sectionTabsObserver.current = null;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      sectionTabsActions.current?.updateIndicator();
      sectionTabsActions.current?.updateScrollButtons();
    });
    observer.observe(node);
    sectionTabsObserver.current = observer;
  }, []);

  if (waitingForAiGating) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="100vh">
        <CircularProgress />
      </Box>
    );
  }
  if (applicationVisibility.isLoading) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="100vh">
        <CircularProgress />
      </Box>
    );
  }

  // workspace is derived from route; no sync to localStorage required

  return (
    <NotifyProvider>
    {/* The shell is exactly one viewport tall: the top bar, the first-steps line when a step is
        open, then the side menu and the page. print.css unbinds it so a report prints in full. */}
    <Box className="kanap-app-shell" sx={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
      <AppBar position="fixed" sx={{ zIndex: (theme) => theme.zIndex.drawer + 1 }}>
        <Toolbar>
          <TextTooltip asChild title={navShown ? t('nav:topBar.collapseNav') : t('nav:topBar.expandNav')}>
            <IconButton
              edge="start"
              onClick={() => (overlayNav ? setOverlayNavOpen((v) => !v) : setNavOpen((v) => !v))}
              // Without a side menu it keeps its place, so that the logo and the tabs do not move; a phone needs the room.
              sx={{ mr: 1.5, color: 'text.secondary', ...(hasSideNav ? {} : { visibility: 'hidden', display: { xs: 'none', md: 'inline-flex' } }) }}
              aria-expanded={navShown}
              aria-label={navShown ? t('nav:topBar.collapseNav') : t('nav:topBar.expandNav')}
            >
              <MenuIcon />
            </IconButton>
          </TextTooltip>
          {/* The logo keeps one size whatever the room left by the section tabs: on a narrow
              window the tabs scroll instead. The workspace name gives way to the tabs: its
              large shrink factor makes it take nearly all of a shortfall, down to its minimum
              width (the name with an ellipsis), before the tabs shrink and show their arrows. */}
          {showHeaderLogo ? (
            <Box
              component={Link}
              to="/"
              sx={{ display: 'flex', alignItems: 'center', mr: { xs: 1, sm: 3 }, flexShrink: 0, textDecoration: 'none' }}
            >
              <Box
                component="img"
                src={logo?.url}
                alt={logo?.product ? PRODUCT_NAME : organisationName}
                // The product logo takes a fixed box in its proportions, within the 120 x 36 of a
                // workspace logo: the tabs do not move when the file arrives.
                sx={logo?.product
                  ? { width: 120, height: 120 / PRODUCT_LOGO_RATIO, objectFit: 'contain' }
                  : { height: 36, maxWidth: 120, objectFit: 'contain' }}
              />
            </Box>
          ) : (
            <TextTooltip asChild title={organisationName}>
              <Typography
                variant="h6"
                component={Link}
                to="/"
                noWrap
                sx={{ mr: { xs: 1, sm: 3 }, flexShrink: 1000, minWidth: 48, maxWidth: { xs: 140, md: 240 }, textDecoration: 'none', color: 'text.primary' }}
              >
                {organisationName}
              </Typography>
            </TextTooltip>
          )}
          {!isPlatformHost && visibleWorkspaces.length > 0 && (
            <Tabs
              // MUI watches the first and last tabs once, on mount, to show each scroll arrow only
              // while that end is out of view. Workspaces that appear later (AI, once its
              // capabilities load) would leave it watching stale tabs: remount on a new set.
              key={visibleWorkspaces.join(',')}
              ref={sectionTabsRef}
              action={sectionTabsActions}
              value={workspace === 'home' ? false : (visibleWorkspaces.includes(workspace) ? workspace : visibleWorkspaces[0])}
              onChange={(_, val) => {
                void guardedLeave(() => navigate(workspaceRoutes[val as WorkspaceKey] ?? workspaceRoutes.admin));
              }}
              // Scrollable rather than centered: on a narrow window centered tabs overflow on
              // both sides and cut the first and last labels. The auto margins centre them
              // while they fit; once they do not, the row scrolls and arrows appear.
              variant="scrollable"
              scrollButtons="auto"
              allowScrollButtonsMobile
              sx={{
                flex: '1 1 auto',
                minWidth: 0,
                '& .MuiTabs-flexContainer > :first-of-type': { ml: 'auto' },
                '& .MuiTabs-flexContainer > :last-of-type': { mr: 'auto' },
                // An arrow with nothing more to scroll is hidden by MUI but keeps its width: fold it,
                // so the first tab sits next to the logo until the row is scrolled.
                '& .MuiTabs-scrollButtons': { width: 28, flexShrink: 0, color: 'text.secondary', '&.Mui-disabled': { width: 0 } },
                '& .MuiTab-root': {
                  // Narrower tabs below xl: at 1280 px every section, Plaid included, fits without scrolling.
                  px: { xs: 1.25, xl: 2 },
                  minWidth: { xs: 0, xl: 90 },
                  color: 'text.secondary',
                  minHeight: 48,
                  whiteSpace: 'nowrap',
                  textDecoration: 'none',
                  '&:visited, &:hover, &:active': {
                    textDecoration: 'none',
                  },
                },
                '& .MuiTab-root.Mui-selected': {
                  color: 'text.primary',
                  fontWeight: 500,
                },
                '& .MuiTabs-indicator': {
                  backgroundColor: 'primary.main',
                  height: 2,
                },
              }}
              aria-label={t('nav:topBar.sectionNav')}
            >
              {visibleWorkspaces.includes('ai') && <Tab component={Link} to={workspaceRoutes.ai} value="ai" label={t('nav:workspaces.ai')} />}
              {visibleWorkspaces.includes('agents') && <Tab component={Link} to={workspaceRoutes.agents} value="agents" label={t('nav:workspaces.agents')} />}
              {visibleWorkspaces.includes('it') && <Tab component={Link} to={workspaceRoutes.it} value="it" label={t('nav:workspaces.itOperations')} />}
              {visibleWorkspaces.includes('portfolio') && <Tab component={Link} to={workspaceRoutes.portfolio} value="portfolio" label={t('nav:workspaces.portfolio')} />}
              {visibleWorkspaces.includes('knowledge') && <Tab component={Link} to={workspaceRoutes.knowledge} value="knowledge" label={t('nav:workspaces.knowledge')} />}
              {visibleWorkspaces.includes('ops') && <Tab component={Link} to={workspaceRoutes.ops} value="ops" label={t('nav:workspaces.budgetManagement')} />}
              {visibleWorkspaces.includes('master-data') && <Tab component={Link} to={workspaceRoutes['master-data']} value="master-data" label={t('nav:workspaces.masterData')} />}
              {visibleWorkspaces.includes('admin') && <Tab component={Link} to={workspaceRoutes.admin} value="admin" label={t('nav:workspaces.admin')} />}
            </Tabs>
          )}
          {isPlatformHost && <Box sx={{ flex: 1 }} />}
          <DevBuildIndicator />
          {token && (
            <>
              <TrialChip />
              <TextTooltip asChild title={t('nav:topBar.help')}>
                <IconButton
                  size="small"
                  sx={{ color: 'text.secondary' }}
                  onClick={() => window.open(getDocUrl(location.pathname, locale, location.search), '_blank', 'noopener,noreferrer')}
                  aria-label={t('nav:topBar.openDocs')}
                >
                  <HelpOutlineIcon />
                </IconButton>
              </TextTooltip>
              <Tooltip title={t('nav:topBar.themeTooltip', { mode: themeModeLabel })}>
                <IconButton
                  size="small"
                  sx={{ color: 'text.secondary' }}
                  onClick={() => setMode(mode === 'light' ? 'dark' : mode === 'dark' ? 'system' : 'light')}
                  aria-label={t('nav:topBar.themeLabel', { mode: themeModeLabel })}
                >
                  {themeModeIcon}
                </IconButton>
              </Tooltip>
              <TextTooltip asChild title={t('nav:topBar.account')}>
                <IconButton onClick={openMenu} size="small" sx={{ color: 'text.secondary' }} aria-label={t('nav:topBar.account')}>
                  <AccountCircleIcon />
                </IconButton>
              </TextTooltip>
              <Menu anchorEl={menuAnchor} open={!!menuAnchor} onClose={closeMenu} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
                <Box sx={{ px: 2, py: 1, minWidth: 200 }}>
                  {accountLabel ? (
                    <Typography variant="subtitle2" fontWeight={500}>
                      {accountLabel}
                    </Typography>
                  ) : null}
                  {accountEmail && accountEmail !== accountLabel ? (
                    <Typography variant="caption" color="text.secondary">
                      {accountEmail}
                    </Typography>
                  ) : null}
                  <TrialMenuLine onNavigate={closeMenu} />
                </Box>
                <Divider sx={{ my: 0.5 }} />
                <MenuItem onClick={() => { closeMenu(); void guardedLeave(() => navigate('/admin/all-settings')); }}>{t('nav:sidebar.admin.allSettings')}</MenuItem>
                <MenuItem onClick={() => { closeMenu(); void guardedLeave(() => navigate('/settings')); }}>{t('nav:userMenu.myProfile')}</MenuItem>
                <MenuItem onClick={() => { closeMenu(); void guardedLeave(logout); }}>{t('nav:userMenu.logout')}</MenuItem>
                <Divider sx={{ my: 0.5 }} />
                <MenuItem onClick={() => { closeMenu(); setAboutOpen(true); }} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                  {t('settings:about.title')}
                  {config.version !== 'unknown' && (
                    <Typography component="span" variant="caption" color="text.secondary">{config.version}</Typography>
                  )}
                </MenuItem>
              </Menu>
              <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
            </>
          )}
        </Toolbar>
      </AppBar>
      <Toolbar sx={{ flexShrink: 0 }} />
      {/* The open first step, on the whole width under the top bar. It stays when the page scrolls. */}
      <StepHint workspace={workspace} />

      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
      {hasSideNav && <Drawer
        variant={overlayNav ? 'temporary' : 'permanent'}
        open={overlayNav ? overlayNavOpen : undefined}
        onClose={() => setOverlayNavOpen(false)}
        sx={overlayNav ? {
          // Under the app bar, whose button closes it.
          [`& .MuiDrawer-paper`]: { width: drawerWidth, boxSizing: 'border-box', pt: { xs: 7, sm: 8 } },
        } : {
          width: (theme) => (navOpen ? drawerWidth : `calc(${theme.spacing(7)} + 1px)`),
          flexShrink: 0,
          [`& .MuiDrawer-paper`]: (theme) => ({
            width: navOpen ? drawerWidth : `calc(${theme.spacing(7)} + 1px)`,
            boxSizing: 'border-box',
            overflowX: 'hidden',
            // In the flow, under the top bar and the first-steps line, instead of fixed to the
            // window's top edge.
            position: 'relative',
            height: '100%',
            // Under an open temporary drawer (`drawer`) and the app bar (`drawer + 1`).
            zIndex: theme.zIndex.drawer - 1,
            transition: theme.transitions.create('width', {
              easing: theme.transitions.easing.sharp,
              duration: navOpen ? theme.transitions.duration.enteringScreen : theme.transitions.duration.leavingScreen,
            }),
          }),
        }}
      >
        <Box sx={{ overflowY: 'auto', overflowX: 'hidden' }}>
          {(() => {
            // Determine which nav entries to render
            let entries: NavEntry[];
            if (workspace === 'admin') {
              // Already filtered by the menu module.
              entries = adminNav;
            } else if (isPlatformHost) {
              entries = [];
            } else {
              const navMap: Record<string, NavEntry[]> = {
                ops: operations,
                'master-data': masterData,
                it: itOperations,
                agents: agentsNav,
                portfolio: portfolioNav,
                knowledge: knowledgeNav,
              };
              entries = navMap[workspace] || [];
            }

            // Filter items by permission (dividers pass through)
            const permitted = entries.filter((entry) => {
              if (!isNavItem(entry)) return true;
              // Administration shows only when one of its pages can be used.
              if (entry.to === '/ops/operations') return canUseAnyOperation(hasLevel, dataAccessLimited);
              const grants = itemGrants(entry);
              return grants.length === 0 || grants.some((grant) => hasLevel(grant.resource, grant.level ?? 'reader'));
            });
            // Drop group headers whose items were all filtered out.
            const visible = permitted.filter((entry, idx) => {
              if (isNavItem(entry)) return true;
              const next = permitted[idx + 1];
              return next !== undefined && isNavItem(next);
            });
            // One item selected: the one whose path matches the page most closely, so a section's
            // home (`/ops`) is not selected on every page under it (`/ops/budget`).
            // A form opened from another page of the app (`returnTo`, a contact created from a
            // supplier) keeps that page's entry selected.
            const returnTo = new URLSearchParams(location.search).get('returnTo');
            const navPath = returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//')
              ? returnTo.split(/[?#]/)[0]
              : shownPath;
            const matches = (to: string) => navPath === to || navPath.startsWith(to + '/')
              || (to === '/ops/budget' && /^\/ops\/(opex|capex)(\/|$)/.test(navPath));
            const selectedTo = visible.filter(isNavItem).map((entry) => entry.to).filter(matches)
              .reduce<string | null>((best, to) => (best == null || to.length > best.length ? to : best), null);

            return (
              <List>
                {visible.map((entry, idx) => {
                  // Render dividers
                  if (!isNavItem(entry)) {
                    if (!navOpen) return null;
                    if (entry.divider) {
                      return (
                        <ListSubheader
                          key={`divider-${idx}`}
                          sx={{
                            lineHeight: '16px',
                            fontSize: '0.6875rem',
                            fontWeight: 500,
                            color: 'text.secondary',
                            textTransform: 'none',
                            letterSpacing: 0,
                            pt: idx === 0 ? 1 : '18px',
                            pb: '10px',
                            px: '18px',
                          }}
                        >
                          {entry.divider}
                        </ListSubheader>
                      );
                    }
                    return <Divider key={`divider-${idx}`} sx={{ my: '8px', mx: 1 }} />;
                  }

                  // Render nav items
                  const button = (
                    <ListItemButton
                      key={entry.to}
                      component={Link}
                      to={entry.to}
                      selected={entry.to === selectedTo}
                      sx={{
                        justifyContent: navOpen ? 'initial' : 'center',
                        px: navOpen ? 1.5 : 2.5,
                      }}
                    >
                      <ListItemIcon sx={{
                        minWidth: 0,
                        mr: navOpen ? 1.5 : 'auto',
                        justifyContent: 'center',
                        '& .MuiSvgIcon-root': { fontSize: '1.3rem' },
                      }}>
                        {entry.icon}
                      </ListItemIcon>
                      {navOpen && <ListItemText primary={entry.label} primaryTypographyProps={{ variant: 'body1' }} />}
                    </ListItemButton>
                  );
                  return navOpen ? (
                    button
                  ) : (
                    <Tooltip key={entry.to} title={entry.label} placement="right">
                      <Box>{button}</Box>
                    </Tooltip>
                  );
                })}
              </List>
            );
          })()}
        </Box>
      </Drawer>}

      {/* The page takes the rest of the viewport's height and scrolls inside `kanap-app-scroll`,
          not the window. That bounded height is what lets a workspace root (`height: 100%`)
          keep its topbar and title in place while its content column scrolls. Ordinary pages
          are flex items that never shrink, so they keep their natural height and scroll in
          the same container. print.css unbinds both boxes so a report prints in full. */}
      <Box
        component="main"
        className="kanap-app-main"
        // Positioned: the helpers a grid or a chart places out of the flow are cut here, never by the window.
        sx={{ position: 'relative', flexGrow: 1, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}
      >
        {/* Another page is loading behind this one: a thin bar under the top bar, shown only
            when the wait lasts, so a quick move shows nothing. */}
        {pagePending && (
          <Box sx={{ position: 'relative', height: 0, flexShrink: 0, zIndex: 1 }}>
            <LinearProgress
              aria-label={t('common:status.loading')}
              sx={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, opacity: 0, animation: `${appearLater} 0s 300ms forwards` }}
            />
          </Box>
        )}
        {config.features.billing && <SubscriptionBanner />}
        {/* While another page loads, the one on screen stays visible but out of reach (no
            pointer, no keyboard): a click on it would act on a page about to leave. The
            scroller itself carries it, as a wrapper would come between it and the page root. */}
        <Box
          ref={pageScrollerRef}
          className="kanap-app-scroll"
          tabIndex={-1}
          aria-busy={pagePending || undefined}
          {...(pagePending ? ({ inert: '' } as React.HTMLAttributes<HTMLDivElement>) : {})}
          sx={{
            pointerEvents: pagePending ? 'none' : undefined,
            flex: 1,
            minHeight: 0,
            overflow: 'auto',
            outline: 'none',
            p: 2,
            display: 'flex',
            flexDirection: 'column',
            // Zero specificity (`:where`), so a page root that sets its own `flex` (the map
            // pages' `flex: 1, minHeight: 0`) always wins, whatever the order in which emotion
            // inserted the two rules.
            ':where(&) > *': { flexShrink: 0 },
          }}
        >
          {/* Pages are code-split: this keeps the nav shell on screen while a route chunk
              loads, instead of unmounting to the full-page spinner in App. */}
          <React.Suspense
            fallback={
              <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', py: 8 }}>
                <CircularProgress size={28} />
              </Box>
            }
          >
            <SampleDataWorkContext.Provider value={sampleDataWork(onboarding)}>
              <Outlet />
            </SampleDataWorkContext.Provider>
          </React.Suspense>
        </Box>
      </Box>
      </Box>
      {/* The previous in-app address, where a cancelled creation returns. */}
      <NavigationTracker />
      {/* The name prompt is mounted last, so it comes first when both are open. */}
      <FirstOpenDialog />
      <NamePromptDialog />
    </Box>
    </NotifyProvider>
  );
}
