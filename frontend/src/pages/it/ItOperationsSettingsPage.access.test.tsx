import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import ItOperationsSettingsPage from './ItOperationsSettingsPage';
import type { ItOpsSettings } from '../../services/itOpsSettings';

const harness = vi.hoisted(() => ({
  level: 'reader' as 'reader' | 'admin',
}));

const rank: Record<string, number> = { reader: 1, admin: 4 };

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level: string) => (
      resource === 'settings' && (rank[harness.level] ?? 0) >= (rank[level] ?? 99)
    ),
  }),
}));

const settings = {
  applicationCategories: [{ code: 'analytics', label: 'Analytics', deprecated: false }],
  hostingTypes: [{ code: 'colocation', label: 'Colocation', category: 'on_prem', deprecated: false }],
  serverKinds: [{ code: 'vm', label: 'Virtual machine', is_physical: false, deprecated: false }],
  serverRoles: [{ code: 'app', label: 'Application server', graph_tier: 'center', deprecated: false }],
  entities: [{ code: 'user', label: 'Directory user', graph_tier: 'top', deprecated: false }],
  adminZones: [{ code: 'tier_0', label: 'Tier 0', deprecated: false, admin_group: 'Domain admins', description: 'Identity core' }],
  connectionTypes: [{ code: 'https', label: 'HTTPS', category: 'Web', typicalPorts: '443', deprecated: false }],
  domains: [{ code: 'corp', label: 'Corp', dns_suffix: 'corp.example', deprecated: false, system: false, forest: 'corp.example', account_count: 12, machine_count: 4 }],
  subnets: [{ location_id: 'loc-1', cidr: '10.1.0.0/24', vlan_number: 20, network_zone: 'lan', description: 'Office', deprecated: false }],
  networkSegments: [{ code: 'lan', label: 'LAN', deprecated: false }],
  businessCriticalityLevels: [
    { code: 'critical', label: 'Critical', description: 'At most four hours', rank: 3, maxMtdMinutes: 240 },
    { code: 'high', label: 'High', description: 'Up to one day', rank: 2, maxMtdMinutes: 1440 },
  ],
  cyberCriticalityLevels: [{ code: 'critical', label: 'Critical', description: 'Catastrophic consequences', rank: 4 }],
  dataClasses: [{ code: 'restricted', label: 'Restricted', description: 'Strict disclosure controls', rank: 4 }],
  recoveryWaves: [{ code: 'vital', label: 'Vital', description: 'Restore first', order: 1 }],
  lifecycleStates: [{ code: 'proposed', label: 'Proposed', deprecated: false }],
  lockedCodes: { lifecycleStates: ['proposed'] },
  protectedCodes: {},
} as unknown as ItOpsSettings;

vi.mock('../../hooks/useItOpsSettings', () => ({
  default: () => ({ data: settings, isError: false }),
}));

vi.mock('../../hooks/useLocationOptions', () => ({
  useLocationOptions: () => ({ data: [{ id: 'loc-1', location_reference: 'LOC-1', name: 'HQ' }] }),
}));

vi.mock('../../api', () => ({
  default: { get: vi.fn(async () => ({ data: { total: 0, usage: [] } })), patch: vi.fn(), post: vi.fn() },
}));

vi.mock('./NetboxSyncPage', () => ({
  NetboxSyncPanel: () => <div>netbox panel</div>,
}));

const WRITE_BUTTONS = ['Add an item', 'Remove', 'Save changes', 'Add value'];

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={['/it/settings']}>
            <ItOperationsSettingsPage />
          </MemoryRouter>
        </KanapDialogProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

function expandEveryList() {
  const summaries = screen.getAllByRole('button').filter((button) => button.getAttribute('aria-expanded') === 'false');
  expect(summaries.length).toBeGreaterThan(10);
  summaries.forEach((button) => fireEvent.click(button));
}

function fields() {
  return [
    ...screen.queryAllByRole('textbox'),
    ...screen.queryAllByRole('spinbutton'),
    ...screen.queryAllByRole('checkbox'),
    ...screen.queryAllByRole('radio'),
    ...screen.queryAllByRole('combobox'),
  ];
}

/** A field the person cannot change: disabled, read-only, or an aria-disabled picker. */
function isLocked(control: HTMLElement) {
  const input = control as HTMLInputElement;
  return input.disabled === true
    || control.hasAttribute('disabled')
    || input.readOnly === true
    || control.getAttribute('aria-disabled') === 'true';
}

describe('IT settings write access', () => {
  afterEach(() => {
    harness.level = 'reader';
  });

  it('shows every value read-only to a settings reader', () => {
    renderPage();
    expect(screen.getByRole('tab', { name: 'Lists', selected: true })).toBeInTheDocument();
    expandEveryList();

    expect(screen.queryByRole('button', { name: 'Restore the default lists' })).not.toBeInTheDocument();
    WRITE_BUTTONS.forEach((name) => {
      expect(screen.queryAllByRole('button', { name })).toHaveLength(0);
    });
    expect(screen.queryAllByRole('button', { name: /Translate/ })).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: /^Delete / })).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: /^Drag to reorder/ })).toHaveLength(0);

    const controls = fields();
    expect(controls.length).toBeGreaterThan(0);
    controls.forEach((control) => expect(isLocked(control)).toBe(true));
    expect(screen.getByDisplayValue('Analytics')).toBeDisabled();
    expect(screen.getByDisplayValue('Corp')).toBeDisabled();
    expect(screen.getByDisplayValue('10.1.0.0/24')).toBeDisabled();
    expect(screen.getByDisplayValue('Tier 0')).toBeDisabled();
    // The classification is read in the same editor, its fields locked.
    expect(screen.getAllByDisplayValue('Critical')).toHaveLength(2);
    screen.getAllByDisplayValue('Critical').forEach((field) => expect(field).toBeDisabled());
    expect(screen.getByDisplayValue('Restricted')).toBeDisabled();
  });

  it('keeps the lists editable for a settings administrator', () => {
    harness.level = 'admin';
    renderPage();
    expect(screen.getByRole('button', { name: 'Restore the default lists' })).toBeInTheDocument();
    expandEveryList();

    expect(screen.getAllByRole('button', { name: 'Add an item' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Delete Analytics' })).toBeInTheDocument();
    // A handle on the administration zones and on each classification catalog, none on the other lists.
    expect(screen.getByRole('button', { name: 'Drag to reorder Tier 0' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Drag to reorder Critical' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Drag to reorder Restricted' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Drag to reorder Vital' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Drag to reorder HTTPS' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Drag to reorder Analytics' })).not.toBeInTheDocument();
    expect(screen.getAllByDisplayValue('Critical')[0]).toBeEnabled();
    expect(screen.queryAllByRole('button', { name: 'Save changes' })).toHaveLength(0);

    const controls = fields();
    expect(controls.some((control) => !isLocked(control))).toBe(true);
    expect(screen.getByDisplayValue('Analytics')).toBeEnabled();
    expect(screen.getByDisplayValue('Corp')).toBeEnabled();
    expect(screen.getByDisplayValue('Tier 0')).toBeEnabled();
    // A built-in lifecycle status is a line of text.
    expect(screen.getByText('Proposed')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Proposed')).not.toBeInTheDocument();
  });
});
