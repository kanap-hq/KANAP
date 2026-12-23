import React from 'react';
import i18n from '../../i18n';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import InstallationConfigurationFilePage from './InstallationConfigurationFilePage';
import { createAppTheme } from '../../config/ThemeContext';
import api from '../../api';
import { SETTINGS_PAGES } from '../../settings/pages';
import type { ConfigurationFileState, ConfigurationVariable } from './installationConfigurationFileApi';

// The installation's configuration file page, read only: each variable by subject, where its value
// comes from in words, the value when the server sends one, "Set" or "Not set" for a masked one,
// and a link to the page that sets it when the person may open that page.

vi.mock('../../api', () => ({
  default: { get: vi.fn(), patch: vi.fn(), post: vi.fn(), put: vi.fn() },
}));
const openable = vi.hoisted(() => ({ ids: ['ops.security'] as string[] }));
vi.mock('./AllSettingsPage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./AllSettingsPage')>();
  const { SETTINGS_PAGES: pages } = await import('../../settings/pages');
  return {
    ...actual,
    useOpenableSettingsPages: () => ({ pages: pages.filter((entry) => openable.ids.includes(entry.id)), mode: 'onprem' }),
  };
});

function variable(name: string, changes: Partial<ConfigurationVariable>): ConfigurationVariable {
  return {
    name,
    domain: 'deployment',
    description: { en: `About ${name}`, fr: `À propos de ${name}`, de: `Über ${name}`, es: `Sobre ${name}` },
    source: 'default',
    masked: false,
    value: null,
    default: null,
    default_text: null,
    file_unreadable: false,
    screen: null,
    former_name_of: null,
    ...changes,
  };
}

const STATE: ConfigurationFileState = {
  mode: 'onprem',
  started_at: '2026-11-30T08:15:00.000Z',
  variables: [
    variable('DEPLOYMENT_MODE', { source: 'file', value: 'single-tenant' }),
    variable('JWT_SECRET', { domain: 'auth', source: 'file', masked: true }),
    variable('PASSWORD_RESET_SECRET', { domain: 'auth', masked: true }),
    variable('JWT_REFRESH_TOKEN_TTL', { domain: 'auth', source: 'database', value: '8h', screen: 'ops.security' }),
    variable('PASSWORD_RESET_TTL', { domain: 'auth', value: '1h', file_unreadable: true, screen: 'ops.security' }),
    variable('S3_REGION', { domain: 'storage', default: 'nbg1' }),
    variable('BRAVE_SEARCH_API_KEY', { domain: 'ai', source: 'database', masked: true, screen: 'org.ai' }),
    variable('PUBLIC_APP_URL', { domain: 'addresses', source: 'file', value: 'https://old.example.com', former_name_of: 'APP_BASE_URL' }),
  ],
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <InstallationConfigurationFilePage />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

const row = (name: string) => screen.getByRole('listitem', { name });
/** The variables are shown once the server answered. */
const ready = () => screen.findByRole('listitem', { name: 'DEPLOYMENT_MODE' });

describe('InstallationConfigurationFilePage', () => {
  beforeEach(() => {
    openable.ids = ['ops.security'];
    vi.mocked(api.get).mockResolvedValue({ data: STATE });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('reads the configuration file of the installation and says the rule with the start date', async () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Configuration file' })).toBeTruthy();
    await ready();
    expect(api.get).toHaveBeenCalledWith('/admin/installation/configuration-file');
    expect(screen.getByText(/remove its line from the file and restart/)).toBeTruthy();
    expect(screen.getByText(/30 Nov 26, /)).toBeTruthy();
    // Nothing to change on the page.
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('groups the variables by subject, in the order the server gives', async () => {
    renderPage();
    await ready();
    const sections = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(sections).toEqual(['Deployment', 'Sign-in and tokens', 'File storage', 'Artificial intelligence', 'Addresses and browser origins']);
  });

  it('says where each value comes from and shows a value only when the server sends one', async () => {
    renderPage();
    await ready();
    expect(within(row('DEPLOYMENT_MODE')).getByText('single-tenant')).toBeTruthy();
    expect(within(row('DEPLOYMENT_MODE')).getByText('Set in the file')).toBeTruthy();
    expect(within(row('JWT_REFRESH_TOKEN_TTL')).getByText('8h')).toBeTruthy();
    expect(within(row('JWT_REFRESH_TOKEN_TTL')).getByText(/Set on the screen/)).toBeTruthy();
    expect(within(row('S3_REGION')).getByText('nbg1')).toBeTruthy();
    expect(within(row('S3_REGION')).getByText('Default value')).toBeTruthy();
    expect(within(row('PASSWORD_RESET_TTL')).getByText(/cannot be read and is ignored/)).toBeTruthy();
    expect(within(row('PUBLIC_APP_URL')).getByText('Former name of APP_BASE_URL, still read.')).toBeTruthy();
  });

  it('shows "Set" or "Not set" for a secret, never a value', async () => {
    renderPage();
    await ready();
    expect(within(row('JWT_SECRET')).getByText('Set')).toBeTruthy();
    expect(within(row('PASSWORD_RESET_SECRET')).getByText('Not set')).toBeTruthy();
    expect(within(row('BRAVE_SEARCH_API_KEY')).getByText('Set')).toBeTruthy();
    expect(within(row('BRAVE_SEARCH_API_KEY')).getByText('Set on the screen')).toBeTruthy();
  });

  it('links to the page that sets a variable when the person may open it', async () => {
    renderPage();
    await ready();
    const security = SETTINGS_PAGES.find((entry) => entry.id === 'ops.security')!;
    const link = within(row('JWT_REFRESH_TOKEN_TTL')).getByRole('link', { name: 'Security' });
    expect(link.getAttribute('href')).toBe(security.path);
    // The AI page is not one this person opens here: no link.
    expect(within(row('BRAVE_SEARCH_API_KEY')).queryByRole('link')).toBeNull();
    expect(within(row('S3_REGION')).queryByRole('link')).toBeNull();
  });

  it('keeps every value inside its column, going to the line where it must', async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: {
        ...STATE,
        variables: [
          ...STATE.variables,
          variable('CVE_LIST_DOWNLOAD_URL', { domain: 'feeds', default: 'https://github.com/CVEProject/cvelistV5/releases/download' }),
          variable('KEV_FEED_URL', { domain: 'feeds', source: 'file', value: 'https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json' }),
        ],
      },
    });
    renderPage();
    await ready();
    for (const name of ['CVE_LIST_DOWNLOAD_URL', 'KEV_FEED_URL', 'JWT_SECRET', 'S3_REGION']) {
      const shown = row(name).querySelector('[data-value]')!;
      const style = getComputedStyle(shown);
      expect([style.overflowWrap, style.wordBreak], name).toEqual(['anywhere', 'break-word']);
      expect(getComputedStyle(row(name).querySelector('[data-value-column]')!).minWidth, name).toBe('0px');
    }
  });

  it('reads a default written as a phrase in the language of the person', async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: {
        ...STATE,
        variables: [
          ...STATE.variables,
          variable('EMAIL_QUEUE_MIN_INTERVAL_MS', {
            domain: 'email',
            default_text: { en: '700 with Resend, 2100 with SMTP', fr: '700 avec Resend, 2100 avec SMTP', de: '700 mit Resend, 2100 mit SMTP', es: '700 con Resend, 2100 con SMTP' },
          }),
        ],
      },
    });
    await i18n.changeLanguage('fr');
    try {
      renderPage();
      await ready();
      expect(within(row('EMAIL_QUEUE_MIN_INTERVAL_MS')).getByText('700 avec Resend, 2100 avec SMTP')).toBeTruthy();
      expect(within(row('EMAIL_QUEUE_MIN_INTERVAL_MS')).queryByText('700 with Resend, 2100 with SMTP')).toBeNull();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('sets every literal value in a fixed-width font and a phrase in the regular one', async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: {
        ...STATE,
        variables: [
          ...STATE.variables,
          variable('EMAIL_QUEUE_MIN_INTERVAL_MS', {
            domain: 'email',
            default_text: { en: '700 with Resend, 2100 with SMTP', fr: '700 avec Resend, 2100 avec SMTP', de: '700 mit Resend, 2100 mit SMTP', es: '700 con Resend, 2100 con SMTP' },
          }),
        ],
      },
    });
    renderPage();
    await ready();
    const font = (name: string) => getComputedStyle(row(name).querySelector('[data-value]')!).fontFamily;
    // From the file, the screen and the default.
    for (const name of ['DEPLOYMENT_MODE', 'JWT_REFRESH_TOKEN_TTL', 'S3_REGION']) expect(font(name), name).toBe('monospace');
    // A phrase, and the words said for a masked or unset value.
    for (const name of ['EMAIL_QUEUE_MIN_INTERVAL_MS', 'JWT_SECRET', 'PASSWORD_RESET_SECRET']) expect(font(name), name).not.toBe('monospace');
  });

  it('filters the variables by name or description', async () => {
    renderPage();
    await ready();
    fireEvent.change(screen.getByLabelText('Filter the variables'), { target: { value: 'region' } });
    expect(screen.getAllByRole('listitem').map((item) => item.getAttribute('aria-label'))).toEqual(['S3_REGION']);
    fireEvent.change(screen.getByLabelText('Filter the variables'), { target: { value: 'nothing like it' } });
    expect(screen.getByText('No variable matches “nothing like it”.')).toBeTruthy();
  });

  it('says when the configuration file cannot be read', async () => {
    vi.mocked(api.get).mockRejectedValue(new Error('network'));
    renderPage();
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
