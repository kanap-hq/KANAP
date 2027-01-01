import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import { STATUS_SCOPE_PARAM } from '../../utils/statusScopeParams';
import type { AnalyticsAxisDetail, AnalyticsValueDetail } from '../../services/analytics';

const navigateMock = vi.hoisted(() => vi.fn());
const navParams = vi.hoisted(() => ({ last: null as null | Record<string, any> }));
const axesState = vi.hoisted(() => ({ list: [] as unknown[] }));
const levels = vi.hoisted(() => ({ value: 'member' as 'reader' | 'member' | 'admin' }));
const apiGet = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      // Counts and dimension names show after the key, so a test sees what the sentence carries.
      const extras = [opts?.count, opts?.dimension].filter((extra) => extra !== undefined);
      return extras.length > 0 ? `${key}:${extras.join(':')}` : key;
    },
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));
// The linked value picker reads its values through the lookup; nothing else reaches the API here.
vi.mock('../../api', () => ({ default: { get: apiGet, post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => navigateMock,
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (_resource: string, level: string) => {
      const rank: Record<string, number> = { reader: 1, member: 2, manager: 3, admin: 4 };
      return rank[levels.value] >= rank[level];
    },
  }),
}));
vi.mock('../../services/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/analytics')>()),
  getAnalyticsValue: vi.fn(),
  getAnalyticsAxis: vi.fn(),
  createAnalyticsValue: vi.fn(),
  updateAnalyticsValue: vi.fn(),
  deleteAnalyticsValue: vi.fn(),
  getAnalyticsValueLinkedValues: vi.fn(),
  setAnalyticsValueLinkedValue: vi.fn(),
  getAnalyticsValuesLinkedValueCount: vi.fn(),
}));
vi.mock('../../components/history/RecordHistory', () => ({
  default: ({ table, recordId }: { table: string; recordId: string }) => <div>{`${table}:${recordId}`}</div>,
}));
vi.mock('../../hooks/useAnalyticsAxes', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../hooks/useAnalyticsAxes')>();
  return {
    ...actual,
    useAnalyticsAxes: () => actual.buildAnalyticsAxes(
      axesState.list as any,
    ),
  };
});
vi.mock('../../hooks/useAnalyticsNav', () => ({
  useAnalyticsNav: (params: Record<string, any>) => {
    navParams.last = params;
    return { ids: ['v-0', 'v-1'], index: 1, total: 2, hasPrev: true, hasNext: false, prevId: 'v-0', nextId: null };
  },
  useAnalyticsDimensionNav: () => ({ ids: [], index: 0, total: 0, hasPrev: false, hasNext: false, prevId: null, nextId: null }),
}));

import i18n from '../../i18n';
import { historyLines } from '../../components/history/recordHistoryText';
import type { Translate } from '../../lib/audit/auditLogLabels';
import { markedLabels } from '../../test/missingMarks';
import * as service from '../../services/analytics';
import AnalyticsWorkspacePage from './AnalyticsWorkspacePage';
import AnalyticsDimensionWorkspacePage from './AnalyticsDimensionWorkspacePage';
import { findCreatedRecordField } from '../../components/workspace/creation/creationFieldFocus';
import { TITLE_FIELD } from '../../test/titleField';

const mocked = service as unknown as {
  getAnalyticsValue: ReturnType<typeof vi.fn>;
  getAnalyticsAxis: ReturnType<typeof vi.fn>;
  createAnalyticsValue: ReturnType<typeof vi.fn>;
  updateAnalyticsValue: ReturnType<typeof vi.fn>;
  deleteAnalyticsValue: ReturnType<typeof vi.fn>;
  getAnalyticsValueLinkedValues: ReturnType<typeof vi.fn>;
  setAnalyticsValueLinkedValue: ReturnType<typeof vi.fn>;
  getAnalyticsValuesLinkedValueCount: ReturnType<typeof vi.fn>;
};

const AXES = [
  { id: 'ax-default', code: 'cost_pool', name: 'Cost pool', description: null, sort_order: 0, status: 'enabled', disabled_at: null },
  { id: 'ax-nature', code: 'nature', name: 'Nature', description: null, sort_order: 1, status: 'enabled', disabled_at: null },
  { id: 'ax-order', code: 'order', name: 'Internal order', description: null, sort_order: 2, status: 'disabled', disabled_at: '2026-01-01T00:00:00.000Z' },
];

const VALUE: AnalyticsValueDetail = {
  id: 'v-1',
  axis_id: 'ax-nature',
  name: 'Licenses',
  description: null,
  applies_to: null,
  sort_order: 1,
  status: 'enabled',
  disabled_at: null,
  axis_name: 'Nature',
  opex_count: 3,
  capex_count: 1,
};

function renderAt(path: string, queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
        <MemoryRouter initialEntries={[path]}>
          <Link to="/master-data/analytics/v-2/overview?axis=ax-nature">go to v-2</Link>
          <Routes>
            <Route path="/master-data/analytics/dimensions/:id/:tab" element={<AnalyticsDimensionWorkspacePage />} />
            <Route path="/master-data/analytics/:id/:tab" element={<AnalyticsWorkspacePage />} />
          </Routes>
        </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const usageSelect = () => screen.getByRole('combobox', { name: 'shared.lineTypeUsage.label' });

async function pickUsage(label: string) {
  fireEvent.mouseDown(usageSelect());
  fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: label }));
}

async function findTitle(): Promise<HTMLElement> {
  const heading = await screen.findByRole('heading', { level: 1 });
  await waitFor(() => expect(heading).toHaveTextContent('Licenses'));
  return within(heading).getByText('Licenses');
}

describe('AnalyticsWorkspacePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    levels.value = 'member';
    navParams.last = null;
    axesState.list = AXES;
    mocked.getAnalyticsValue.mockResolvedValue(VALUE);
    mocked.updateAnalyticsValue.mockImplementation(async (_id: string, patch: Partial<AnalyticsValueDetail>) => ({ ...VALUE, ...patch }));
    mocked.getAnalyticsValueLinkedValues.mockResolvedValue([]);
    mocked.getAnalyticsValuesLinkedValueCount.mockResolvedValue(0);
    apiGet.mockRejectedValue(new Error('no API in this test'));
  });

  it('counts links in both directions even when no budget line uses the value', async () => {
    mocked.getAnalyticsValue.mockResolvedValue({ ...VALUE, opex_count: 0, capex_count: 0, linked_value_count: 2, linked_from_count: 1 });
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    const usage = await screen.findByTestId('analytics-value-usage');
    expect(usage).toHaveTextContent('analytics.usage.links:2 · analytics.usage.linkedFrom:1');
    expect(usage).not.toHaveTextContent('analytics.usage.valueUnused');
  });

  it('counts the linked values the delete of the value takes, asked when Delete is clicked', async () => {
    levels.value = 'admin';
    mocked.getAnalyticsValuesLinkedValueCount.mockResolvedValue(3);
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await findTitle();
    expect(mocked.getAnalyticsValuesLinkedValueCount).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(mocked.getAnalyticsValuesLinkedValueCount).toHaveBeenCalledWith(['v-1']);
    expect(within(dialog).getByTestId('analytics-delete-confirmation')).toHaveTextContent(
      'analytics.forceDelete.valueUsed:4 analytics.forceDelete.linkedValues:3',
    );
  });

  it('opens the value history from the header, and never in creation', async () => {
    const history = renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await findTitle();
    fireEvent.click(screen.getByRole('button', { name: 'admin:auditLogs.history.title' }));
    expect(await screen.findByText('analytics_categories:v-1')).toBeInTheDocument();
    history.unmount();

    renderAt('/master-data/analytics/new/overview?axis=ax-nature');
    expect(screen.queryByRole('button', { name: 'admin:auditLogs.history.title' })).toBeNull();
  });

  it('lets a member rename the value from the title, saved on blur, with no save button', async () => {
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    fireEvent.click(await findTitle());
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
    const input = within(screen.getByRole('heading', { level: 1 })).getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Software licenses' } });
    expect(mocked.updateAnalyticsValue).not.toHaveBeenCalled();
    fireEvent.blur(input);
    await waitFor(() => expect(mocked.updateAnalyticsValue).toHaveBeenCalledWith('v-1', { name: 'Software licenses' }));
  });

  it('declares its description as the place of the cursor once a value is created', async () => {
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    const description = await screen.findByLabelText('analytics.fields.description');
    expect(findCreatedRecordField(document.body)).toBe(description);
  });

  it('saves the description on blur and the lifecycle on change', async () => {
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    const description = await screen.findByLabelText('analytics.fields.description');
    fireEvent.change(description, { target: { value: 'Software subscriptions' } });
    fireEvent.blur(description);
    await waitFor(() => expect(mocked.updateAnalyticsValue).toHaveBeenCalledWith('v-1', { description: 'Software subscriptions' }));
    fireEvent.click(within(screen.getByRole('complementary')).getByRole('checkbox', { name: 'statuses.enabled' }));
    await waitFor(() => expect(mocked.updateAnalyticsValue).toHaveBeenCalledTimes(2));
    const [, body] = mocked.updateAnalyticsValue.mock.calls[1];
    // Disable now: the status alone, the server sets the end of validity from its clock.
    expect(body).toEqual({ status: 'disabled' });
  });

  it('shows the dimension read only', async () => {
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await findTitle();
    const drawer = screen.getByRole('complementary');
    expect(within(drawer).getByTestId('analytics-value-dimension')).toHaveTextContent('Nature');
    expect(within(drawer).queryByLabelText('analytics.fields.dimension')).toBeNull();
    // The one select of the drawer is "Used for".
    expect(within(drawer).getAllByRole('combobox').map((el) => el.getAttribute('aria-label'))).toEqual(['shared.lineTypeUsage.label']);
  });

  it('saves which lines may use the value on change, and clears it back to both types', async () => {
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await findTitle();
    expect(usageSelect()).toHaveTextContent('master-data:shared.lineTypeUsage.both');
    expect(usageSelect()).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByTestId('analytics-value-applies-to-conflict')).toBeNull();
    await pickUsage('master-data:shared.lineTypeUsage.opex');
    await waitFor(() => expect(mocked.updateAnalyticsValue).toHaveBeenCalledWith('v-1', { applies_to: 'opex' }));
    await waitFor(() => expect(usageSelect()).toHaveTextContent('master-data:shared.lineTypeUsage.opex'));
    await pickUsage('master-data:shared.lineTypeUsage.both');
    await waitFor(() => expect(mocked.updateAnalyticsValue).toHaveBeenLastCalledWith('v-1', { applies_to: null }));
  });

  it('shows a refused "Used for" under the field', async () => {
    mocked.updateAnalyticsValue.mockRejectedValueOnce({
      response: { status: 400, data: { message: 'The Nature dimension is for OPEX lines only.', field: 'applies_to' } },
    });
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await findTitle();
    await pickUsage('master-data:shared.lineTypeUsage.capex');
    expect(await screen.findByRole('alert')).toHaveTextContent('The Nature dimension is for OPEX lines only.');
  });

  it('under a dimension restricted to one type, says why and offers every choice but the other type', async () => {
    axesState.list = AXES.map((axis) => (axis.id === 'ax-nature' ? { ...axis, applies_to: 'opex' } : axis));
    // A redundant restriction: the value is for OPEX lines only, as its dimension.
    mocked.getAnalyticsValue.mockResolvedValue({ ...VALUE, applies_to: 'opex' });
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await findTitle();
    expect(within(screen.getByRole('complementary')).getByLabelText('analytics.hints.valueDimensionAppliesTo.opex:Nature')).toBeInTheDocument();
    // The CAPEX lines do not show the dimension: no conflict line about them.
    expect(screen.queryByTestId('analytics-value-applies-to-conflict')).toBeNull();
    expect(usageSelect()).not.toHaveAttribute('aria-disabled');
    fireEvent.mouseDown(usageSelect());
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getByRole('option', { name: 'master-data:shared.lineTypeUsage.capex' })).toHaveAttribute('aria-disabled', 'true');
    expect(within(listbox).getByRole('option', { name: 'master-data:shared.lineTypeUsage.opex' })).not.toHaveAttribute('aria-disabled');
    // Clearing the restriction, as the dimension's refusal asks before it changes type.
    const both = within(listbox).getByRole('option', { name: 'master-data:shared.lineTypeUsage.both' });
    expect(both).not.toHaveAttribute('aria-disabled');
    fireEvent.click(both);
    await waitFor(() => expect(mocked.updateAnalyticsValue).toHaveBeenCalledWith('v-1', { applies_to: null }));
  });

  it('says how many lines of the other type keep the value, and opens them in a new tab', async () => {
    mocked.getAnalyticsValue.mockResolvedValue({ ...VALUE, applies_to: 'opex', opex_count: 3, capex_count: 4 });
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    const note = await screen.findByTestId('analytics-value-applies-to-conflict');
    expect(note).toHaveTextContent('analytics.valueAppliesToConflict.capex:4');
    const link = within(note).getByRole('link', { name: 'analytics.showLines' });
    expect(link).toHaveAttribute('target', '_blank');
    const url = new URL(link.getAttribute('href') as string, 'http://kanap.test');
    // The CAPEX list on this value of the dimension, every status, as a one-off view.
    expect(url.pathname).toBe('/ops/budget');
    expect(JSON.parse(url.searchParams.get('filters') as string)).toEqual({ 'analytics_ax-nature': { filterType: 'set', values: ['Licenses'] }, nature: { filterType: 'set', values: ['capex'] } });
    expect(url.searchParams.get(STATUS_SCOPE_PARAM)).toBe('all');
    expect(url.searchParams.get('from')).toBe('report');

    // The reverse choice: the OPEX lines keep it.
    await pickUsage('master-data:shared.lineTypeUsage.capex');
    await waitFor(() => expect(screen.getByTestId('analytics-value-applies-to-conflict')).toHaveTextContent('analytics.valueAppliesToConflict.opex:3'));
    const opexLink = within(screen.getByTestId('analytics-value-applies-to-conflict')).getByRole('link', { name: 'analytics.showLines' });
    expect(new URL(opexLink.getAttribute('href') as string, 'http://kanap.test').pathname).toBe('/ops/budget');

    // Both types allowed: no conflict left.
    await pickUsage('master-data:shared.lineTypeUsage.both');
    await waitFor(() => expect(screen.queryByTestId('analytics-value-applies-to-conflict')).toBeNull());
  });

  it('filters the cost pool on its own list column, as any dimension', async () => {
    mocked.getAnalyticsValue.mockResolvedValue({ ...VALUE, axis_id: 'ax-default', applies_to: 'capex', opex_count: 2, capex_count: 0 });
    renderAt('/master-data/analytics/v-1/overview');
    const note = await screen.findByTestId('analytics-value-applies-to-conflict');
    expect(note).toHaveTextContent('analytics.valueAppliesToConflict.opex:2');
    const url = new URL(within(note).getByRole('link').getAttribute('href') as string, 'http://kanap.test');
    expect(url.pathname).toBe('/ops/budget');
    expect(JSON.parse(url.searchParams.get('filters') as string)).toEqual({ 'analytics_ax-default': { filterType: 'set', values: ['Licenses'] }, nature: { filterType: 'set', values: ['opex'] } });
  });

  it('says nothing about lines of the other type under a disabled dimension', async () => {
    mocked.getAnalyticsValue.mockResolvedValue({ ...VALUE, axis_id: 'ax-order', applies_to: 'opex', opex_count: 0, capex_count: 5 });
    renderAt('/master-data/analytics/v-1/overview?axis=ax-order');
    await findTitle();
    await waitFor(() => expect(usageSelect()).toHaveTextContent('master-data:shared.lineTypeUsage.opex'));
    expect(screen.queryByTestId('analytics-value-applies-to-conflict')).toBeNull();
  });

  it('walks the values of its dimension and goes back to the page on it', async () => {
    renderAt('/master-data/analytics/v-1/overview?sort=name%3AASC&scope=enabled');
    await findTitle();
    // No dimension in the URL: the value's own one scopes the walk.
    await waitFor(() => expect(navParams.last?.extraParams).toEqual({ axis_id: 'ax-nature' }));
    expect(navParams.last?.statusScope).toBe('enabled');
    fireEvent.click(screen.getByRole('button', { name: 'analytics.previousValue' }));
    expect(navigateMock).toHaveBeenCalledWith('/master-data/analytics/v-0/overview?sort=name%3AASC&scope=enabled&axis=ax-nature');
    fireEvent.click(screen.getByRole('button', { name: 'analytics.title' }));
    expect(navigateMock).toHaveBeenLastCalledWith('/master-data/analytics?sort=name%3AASC&scope=enabled&axis=ax-nature');
  });

  it('keeps editing to members and deleting to admins, with the reason when lines use the value', async () => {
    levels.value = 'reader';
    const first = renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    expect(await screen.findByLabelText('analytics.fields.description')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'common:buttons.delete' })).toBeNull();
    // 3 OPEX lines and 1 CAPEX line: 4 lines, a link to exactly those lines.
    const usage = screen.getByTestId('analytics-value-usage');
    expect(usage).toHaveTextContent('analytics.usage.valueLines:4');
    const link = within(usage).getByRole('link', { name: 'analytics.usage.valueLines:4' });
    expect(link).toHaveAttribute('target', '_blank');
    const url = new URL(link.getAttribute('href') as string, 'http://kanap.test');
    expect(url.pathname).toBe('/ops/budget');
    // Both natures, every status, this value of the dimension.
    expect(JSON.parse(url.searchParams.get('filters') as string)).toEqual({ 'analytics_ax-nature': { filterType: 'set', values: ['Licenses'] } });
    expect(url.searchParams.get(STATUS_SCOPE_PARAM)).toBe('all');
    first.unmount();

    levels.value = 'admin';
    const second = renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await findTitle();
    expect(screen.getByRole('button', { name: 'common:buttons.delete' })).toBeEnabled();
    expect(screen.getByTestId('analytics-value-usage')).toHaveTextContent('analytics.usage.valueLines:4');
    second.unmount();

    mocked.getAnalyticsValue.mockResolvedValue({ ...VALUE, opex_count: 0, capex_count: 0 });
    mocked.deleteAnalyticsValue.mockResolvedValue(undefined);
    mocked.getAnalyticsValue.mockClear();
    mocked.getAnalyticsValueLinkedValues.mockClear();
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await findTitle();
    expect(screen.getByTestId('analytics-value-usage')).toHaveTextContent('analytics.usage.valueUnused');
    expect(within(screen.getByTestId('analytics-value-usage')).queryByRole('link')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    // Unused: a plain confirmation, then no force.
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('analytics-delete-confirmation')).toHaveTextContent('common:delete.cannotUndo');
    expect(mocked.deleteAnalyticsValue).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(mocked.deleteAnalyticsValue).toHaveBeenCalledWith('v-1'));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/master-data/analytics?axis=ax-nature'));
    // The page being left reads neither the deleted value nor its linked values again (a 404).
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(mocked.getAnalyticsValue).toHaveBeenCalledTimes(1);
    expect(mocked.getAnalyticsValueLinkedValues).toHaveBeenCalledTimes(1);
  });

  it('asks "Delete anyway" before deleting a value used by lines, with the exact line count', async () => {
    levels.value = 'admin';
    mocked.deleteAnalyticsValue.mockResolvedValue(undefined);
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await findTitle();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('analytics.forceDelete.title')).toBeInTheDocument();
    // 3 OPEX lines and 1 CAPEX line: removed from 4 budget lines.
    expect(within(dialog).getByTestId('analytics-delete-confirmation')).toHaveTextContent('analytics.forceDelete.valueUsed:4');
    expect(mocked.deleteAnalyticsValue).not.toHaveBeenCalled();

    // Cancel deletes nothing.
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocked.deleteAnalyticsValue).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'analytics.forceDelete.confirmAnyway' }));
    await waitFor(() => expect(mocked.deleteAnalyticsValue).toHaveBeenCalledWith('v-1', { force: true }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/master-data/analytics?axis=ax-nature'));
  });

  it('gives no link while the value\'s dimension is disabled: the list has no column to filter on', async () => {
    axesState.list = AXES.map((axis) => (axis.id === 'ax-nature' ? { ...axis, status: 'disabled', disabled_at: '2026-01-01T00:00:00.000Z' } : axis));
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await findTitle();
    const usage = screen.getByTestId('analytics-value-usage');
    expect(usage).toHaveTextContent('analytics.usage.valueLines:4');
    expect(within(usage).queryByRole('link')).toBeNull();
  });

  it('shows a refused rename above the workspace', async () => {
    mocked.updateAnalyticsValue.mockRejectedValueOnce({
      response: { data: { message: 'A value named Hardware already exists in Nature.', field: 'name' } },
    });
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    fireEvent.click(await findTitle());
    const input = within(screen.getByRole('heading', { level: 1 })).getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Hardware' } });
    fireEvent.blur(input);
    expect(await screen.findByRole('alert')).toHaveTextContent('A value named Hardware already exists in Nature.');
  });

  it('creates the value in the page dimension once its name is committed, then opens it', async () => {
    mocked.createAnalyticsValue.mockResolvedValue({ ...VALUE, id: 'v-new', creation_token: 'token-1' });
    renderAt('/master-data/analytics/new/overview?axis=ax-nature&sort=name%3AASC');
    const dimension = screen.getByLabelText('analytics.fields.dimension');
    expect(within(dimension.parentElement as HTMLElement).getByRole('combobox')).toHaveTextContent('Nature');
    const title = screen.getByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(title, { target: { value: ' Hardware ' } });
    // Enter gives the name.
    fireEvent.keyDown(title, { key: 'Enter' });
    await waitFor(() => expect(mocked.createAnalyticsValue).toHaveBeenCalledWith({
      axis_id: 'ax-nature',
      name: 'Hardware',
      description: null,
      applies_to: null,
      status: 'enabled',
      disabled_at: null,
    }));
    // The new value opens in place, in the list's context.
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/master-data/analytics/v-new/overview?sort=name%3AASC&axis=ax-nature', { replace: true }));
  });

  it('offers enabled dimensions only, and falls back to the first enabled one for a disabled one', async () => {
    mocked.createAnalyticsValue.mockResolvedValue({ ...VALUE, id: 'v-new', axis_id: 'ax-default' });
    renderAt('/master-data/analytics/new/overview?axis=ax-order');
    const dimension = screen.getByLabelText('analytics.fields.dimension');
    const combobox = within(dimension.parentElement as HTMLElement).getByRole('combobox');
    expect(combobox).toHaveTextContent('Cost pool');
    fireEvent.mouseDown(combobox);
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Cost pool', 'Nature']);
    fireEvent.click(options[1]);
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: 'Hardware' } });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    await waitFor(() => expect(mocked.createAnalyticsValue).toHaveBeenCalledWith(expect.objectContaining({ axis_id: 'ax-nature' })));
  });

  it('creates a value for one type of line', async () => {
    mocked.createAnalyticsValue.mockResolvedValue({ ...VALUE, id: 'v-new', applies_to: 'capex' });
    renderAt('/master-data/analytics/new/overview?axis=ax-nature');
    expect(usageSelect()).toHaveTextContent('master-data:shared.lineTypeUsage.both');
    await pickUsage('master-data:shared.lineTypeUsage.capex');
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: 'Leasing' } });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    await waitFor(() => expect(mocked.createAnalyticsValue).toHaveBeenCalledWith({
      axis_id: 'ax-nature',
      name: 'Leasing',
      description: null,
      applies_to: 'capex',
      status: 'enabled',
      disabled_at: null,
    }));
  });

  it('on create under a dimension restricted to one type, offers every choice but the other type', async () => {
    axesState.list = AXES.map((axis) => (axis.id === 'ax-nature' ? { ...axis, applies_to: 'capex' } : axis));
    mocked.createAnalyticsValue
      .mockRejectedValueOnce({ response: { status: 400, data: { message: 'The Nature dimension is for CAPEX lines only.', field: 'applies_to' } } })
      .mockResolvedValueOnce({ ...VALUE, id: 'v-new', axis_id: 'ax-nature', applies_to: 'capex' });
    renderAt('/master-data/analytics/new/overview?axis=ax-default');
    // The cost pool is for both types: every choice is open.
    await pickUsage('master-data:shared.lineTypeUsage.opex');
    // Nature is for CAPEX lines only: the OPEX choice falls back to both types and closes.
    const dimension = within(screen.getByLabelText('analytics.fields.dimension').parentElement as HTMLElement).getByRole('combobox');
    fireEvent.mouseDown(dimension);
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Nature' }));
    await waitFor(() => expect(usageSelect()).toHaveTextContent('master-data:shared.lineTypeUsage.both'));
    expect(usageSelect()).not.toHaveAttribute('aria-disabled');
    expect(screen.getByLabelText('analytics.hints.valueDimensionAppliesTo.capex:Nature')).toBeInTheDocument();
    fireEvent.mouseDown(usageSelect());
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getByRole('option', { name: 'master-data:shared.lineTypeUsage.opex' })).toHaveAttribute('aria-disabled', 'true');
    expect(within(listbox).getByRole('option', { name: 'master-data:shared.lineTypeUsage.capex' })).not.toHaveAttribute('aria-disabled');
    expect(within(listbox).getByRole('option', { name: 'master-data:shared.lineTypeUsage.both' })).not.toHaveAttribute('aria-disabled');
    fireEvent.keyDown(listbox, { key: 'Escape' });
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: 'Leasing' } });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    await waitFor(() => expect(mocked.createAnalyticsValue).toHaveBeenCalledWith(expect.objectContaining({ axis_id: 'ax-nature', applies_to: null })));
    // A refusal on the field shows under it.
    expect(await screen.findByRole('alert')).toHaveTextContent('The Nature dimension is for CAPEX lines only.');
    // The dimension's own type stays a choice.
    await pickUsage('master-data:shared.lineTypeUsage.capex');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    await waitFor(() => expect(mocked.createAnalyticsValue).toHaveBeenLastCalledWith(expect.objectContaining({ axis_id: 'ax-nature', applies_to: 'capex' })));
  });

  it('refuses to create without a name: the message under the title, the cursor in it, no sentence under a field', async () => {
    renderAt('/master-data/analytics/new/overview?axis=ax-nature');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(await screen.findByText('analytics.messages.nameRequired')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: TITLE_FIELD })).toHaveFocus();
    // The dimension always has one: the page's, else the default.
    expect(markedLabels()).toEqual([]);
    expect(screen.queryAllByText(/Required$/).map((el) => el.textContent)).toEqual(['analytics.messages.nameRequired']);
    expect(mocked.createAnalyticsValue).not.toHaveBeenCalled();
  });

  it('walks the own dimension of the value once loaded, whatever a stale link says', async () => {
    renderAt('/master-data/analytics/v-1/overview?axis=ax-order');
    await findTitle();
    await waitFor(() => expect(navParams.last?.extraParams).toEqual({ axis_id: 'ax-nature' }));
    fireEvent.click(screen.getByRole('button', { name: 'analytics.title' }));
    expect(navigateMock).toHaveBeenLastCalledWith('/master-data/analytics?axis=ax-nature');
  });

  it('refreshes the dimension counts once a value is deleted, so its Delete no longer says a value goes too', async () => {
    levels.value = 'admin';
    // The app keeps data fresh for 30 s: only an invalidation brings the new counts.
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const nature: AnalyticsAxisDetail = {
      id: 'ax-nature', code: 'nature', name: 'Nature', description: null, sort_order: 1,
      applies_to: null, required: false, status: 'enabled', disabled_at: null, value_count: 1, opex_count: 0, capex_count: 0,
    };
    mocked.getAnalyticsAxis.mockResolvedValue(nature);
    const first = renderAt('/master-data/analytics/dimensions/ax-nature/overview', queryClient);
    expect(await screen.findByTestId('analytics-dimension-usage')).toHaveTextContent('analytics.usage.values:1');
    // One value: Delete asks first, its value goes too.
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    expect(within(await screen.findByRole('dialog')).getByTestId('analytics-delete-confirmation'))
      .toHaveTextContent('analytics.forceDelete.dimensionValues:1');
    first.unmount();

    mocked.getAnalyticsValue.mockResolvedValue({ ...VALUE, opex_count: 0, capex_count: 0 });
    mocked.deleteAnalyticsValue.mockResolvedValue(undefined);
    const second = renderAt('/master-data/analytics/v-1/overview?axis=ax-nature', queryClient);
    await findTitle();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/master-data/analytics?axis=ax-nature'));
    second.unmount();

    mocked.getAnalyticsAxis.mockResolvedValue({ ...nature, value_count: 0 });
    renderAt('/master-data/analytics/dimensions/ax-nature/overview', queryClient);
    await waitFor(() => expect(screen.getByTestId('analytics-dimension-usage')).toHaveTextContent('analytics.usage.noValues'));
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    expect(within(await screen.findByRole('dialog')).getByTestId('analytics-delete-confirmation')).toHaveTextContent('common:delete.cannotUndo');
  });

  it('drops a late delete refusal once the user has moved to another value', async () => {
    levels.value = 'admin';
    let failDelete: (reason: unknown) => void = () => undefined;
    mocked.getAnalyticsValue.mockImplementation(async (id: string) => (
      id === 'v-2' ? { ...VALUE, id: 'v-2', name: 'Hardware' } : { ...VALUE, opex_count: 0, capex_count: 0 }
    ));
    mocked.deleteAnalyticsValue.mockImplementationOnce(() => new Promise((_resolve, reject) => { failDelete = reject; }));
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await findTitle();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(mocked.deleteAnalyticsValue).toHaveBeenCalledWith('v-1'));
    // The dialog waits for the answer; the page moves on behind it (as prev / next would).
    fireEvent.click(screen.getByRole('link', { name: 'go to v-2', hidden: true }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, hidden: true })).toHaveTextContent('Hardware'));
    failDelete({ response: { status: 409, data: { message: 'Licenses is used by 3 OPEX lines. Disable it instead.' } } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText('Licenses is used by 3 OPEX lines. Disable it instead.')).toBeNull();
    expect(navigateMock).not.toHaveBeenCalled();
  });
});

describe('AnalyticsWorkspacePage linked values', () => {
  const ACTIVITY_AXIS = { id: 'ax-activity', code: 'activity', name: 'Activity', description: null, sort_order: 3, status: 'enabled', disabled_at: null };
  const RUN_BUILD_ROW = { field_id: 'lf-rb', field: 'run_build', target_axis_id: null, target_axis_name: null, run_build: null, target_category_id: null, target_category_name: null, target_category_active: null };
  const ACTIVITY_ROW = { field_id: 'lf-act', field: 'dimension', target_axis_id: 'ax-activity', target_axis_name: 'Activity', run_build: null, target_category_id: null, target_category_name: null, target_category_active: null };
  const ACTIVITY_VALUES = [
    { id: 'v-build', axis_id: 'ax-activity', name: 'Build software', description: null, status: 'enabled', disabled_at: null },
    { id: 'v-run', axis_id: 'ax-activity', name: 'Run support', description: null, status: 'enabled', disabled_at: null },
  ];
  const runBuildSelect = () => screen.findByRole('combobox', { name: 'ops:opex.fields.runBuild' });
  const activityPicker = () => screen.findByRole('combobox', { name: 'Activity' });

  beforeEach(() => {
    vi.clearAllMocks();
    levels.value = 'member';
    axesState.list = [...AXES, ACTIVITY_AXIS];
    mocked.getAnalyticsValue.mockResolvedValue(VALUE);
    mocked.getAnalyticsValueLinkedValues.mockResolvedValue([RUN_BUILD_ROW, ACTIVITY_ROW]);
    mocked.setAnalyticsValueLinkedValue.mockImplementation(async () => [RUN_BUILD_ROW, ACTIVITY_ROW]);
    apiGet.mockImplementation(async (url: string, config?: { params?: Record<string, unknown> }) => {
      if (url !== '/analytics-categories/lookup') throw new Error(`unexpected ${url}`);
      const ids = config?.params?.ids;
      return { data: { items: ids ? ACTIVITY_VALUES.filter((value) => value.id === ids) : ACTIVITY_VALUES, has_more: false } };
    });
  });

  it('shows one row per linked field of the dimension, and none when it has none', async () => {
    const { unmount } = renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    expect(await runBuildSelect()).toBeInTheDocument();
    expect(await activityPicker()).toBeInTheDocument();
    expect(mocked.getAnalyticsValueLinkedValues).toHaveBeenCalledWith('v-1');
    unmount();
    mocked.getAnalyticsValueLinkedValues.mockResolvedValue([]);
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await findTitle();
    await waitFor(() => expect(mocked.getAnalyticsValueLinkedValues).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('combobox', { name: 'ops:opex.fields.runBuild' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Activity' })).toBeNull();
  });

  /** The server keeps what it saved: a read after a write returns it. */
  function storedLinkedValues() {
    let rows: any[] = [RUN_BUILD_ROW, ACTIVITY_ROW];
    mocked.getAnalyticsValueLinkedValues.mockImplementation(async () => rows);
    mocked.setAnalyticsValueLinkedValue.mockImplementation(async (_id: string, fieldId: string, body: Record<string, string> | null) => {
      const name = (id?: string) => ACTIVITY_VALUES.find((value) => value.id === id)?.name ?? null;
      rows = rows.map((row) => (row.field_id !== fieldId ? row : {
        ...row,
        run_build: body?.run_build ?? null,
        target_category_id: body?.target_category_id ?? null,
        target_category_name: name(body?.target_category_id),
        target_category_active: body?.target_category_id ? true : null,
      }));
      return rows;
    });
  }

  it('sets, changes and clears Run or build at once', async () => {
    storedLinkedValues();
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    const pick = async (name: string) => {
      fireEvent.mouseDown(await runBuildSelect());
      fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name }));
    };
    await pick('ops:opex.runBuild.run');
    await waitFor(() => expect(mocked.setAnalyticsValueLinkedValue).toHaveBeenLastCalledWith('v-1', 'lf-rb', { run_build: 'run' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'ops:opex.fields.runBuild' })).toHaveTextContent('ops:opex.runBuild.run'));
    await pick('ops:opex.runBuild.build');
    await waitFor(() => expect(mocked.setAnalyticsValueLinkedValue).toHaveBeenLastCalledWith('v-1', 'lf-rb', { run_build: 'build' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'ops:opex.fields.runBuild' })).toHaveTextContent('ops:opex.runBuild.build'));
    await pick('common:selects.notSet');
    await waitFor(() => expect(mocked.setAnalyticsValueLinkedValue).toHaveBeenLastCalledWith('v-1', 'lf-rb', null));
  });

  it('sets, changes and clears a linked value of a dimension, from its values with a search', async () => {
    storedLinkedValues();
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    const picker = await activityPicker();
    fireEvent.mouseDown(picker);
    fireEvent.click(await screen.findByRole('option', { name: 'Build software' }));
    await waitFor(() => expect(mocked.setAnalyticsValueLinkedValue).toHaveBeenLastCalledWith('v-1', 'lf-act', { target_category_id: 'v-build' }));
    await waitFor(() => expect(picker).toHaveValue('Build software'));
    fireEvent.mouseDown(picker);
    fireEvent.click(await screen.findByRole('option', { name: 'Run support' }));
    await waitFor(() => expect(mocked.setAnalyticsValueLinkedValue).toHaveBeenLastCalledWith('v-1', 'lf-act', { target_category_id: 'v-run' }));
    await waitFor(() => expect(picker).toHaveValue('Run support'));
    fireEvent.click(within(picker.closest('.MuiAutocomplete-root') as HTMLElement).getByLabelText('Clear'));
    await waitFor(() => expect(mocked.setAnalyticsValueLinkedValue).toHaveBeenLastCalledWith('v-1', 'lf-act', null));
    await waitFor(() => expect(picker).toHaveValue(''));
  });

  it('shows a refusal of the server under the linked value', async () => {
    mocked.setAnalyticsValueLinkedValue.mockRejectedValue({
      isAxiosError: true,
      response: { status: 400, data: { statusCode: 400, code: 'ANALYTICS_LINK_VALUE_INACTIVE', message: 'Build software is disabled.', field: 'target_category_id' } },
    });
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    fireEvent.mouseDown(await activityPicker());
    fireEvent.click(await screen.findByRole('option', { name: 'Build software' }));
    expect(await screen.findByText(/ANALYTICS_LINK_VALUE_INACTIVE|Build software is disabled/)).toBeInTheDocument();
  });

  it('keeps showing a linked value that was disabled since, marked by a hint, with no sentence', async () => {
    mocked.getAnalyticsValueLinkedValues.mockResolvedValue([
      { ...ACTIVITY_ROW, target_category_id: 'v-old', target_category_name: 'Old activity', target_category_active: false },
    ]);
    const { unmount } = renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    const picker = await activityPicker();
    await waitFor(() => expect(picker).toHaveValue('Old activity'));
    expect(screen.getByRole('img', { name: 'errors:ANALYTICS_LINK_VALUE_INACTIVE' })).toBeInTheDocument();
    // The state comes with the linked value: the value pointed to is not read again.
    expect(mocked.getAnalyticsValue).not.toHaveBeenCalledWith('v-old');
    unmount();
    mocked.getAnalyticsValueLinkedValues.mockResolvedValue([
      { ...ACTIVITY_ROW, target_category_id: 'v-build', target_category_name: 'Build software', target_category_active: true },
    ]);
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await waitFor(async () => expect(await activityPicker()).toHaveValue('Build software'));
    expect(screen.queryByRole('img', { name: 'errors:ANALYTICS_LINK_VALUE_INACTIVE' })).toBeNull();
  });

  it('says when a linked value is never proposed to a line type the value goes on', async () => {
    mocked.getAnalyticsValueLinkedValues.mockResolvedValue([
      { ...ACTIVITY_ROW, target_category_id: 'v-build', target_category_name: 'Build software', target_category_active: true, not_proposed_to: ['opex'] },
    ]);
    const { unmount } = renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await waitFor(async () => expect(await activityPicker()).toHaveValue('Build software'));
    expect(screen.getByRole('img', { name: 'analytics.linkedValues.notProposed.opex' })).toBeInTheDocument();
    unmount();
    // The value goes on OPEX lines only: its linked value is never proposed.
    mocked.getAnalyticsValue.mockResolvedValue({ ...VALUE, applies_to: 'opex' });
    const second = renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await waitFor(async () => expect(await activityPicker()).toHaveValue('Build software'));
    expect(screen.getByRole('img', { name: 'analytics.linkedValues.notProposed.all' })).toBeInTheDocument();
    second.unmount();
    mocked.getAnalyticsValue.mockResolvedValue(VALUE);
    mocked.getAnalyticsValueLinkedValues.mockResolvedValue([
      { ...ACTIVITY_ROW, target_category_id: 'v-build', target_category_name: 'Build software', target_category_active: true, not_proposed_to: [] },
    ]);
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    await waitFor(async () => expect(await activityPicker()).toHaveValue('Build software'));
    expect(screen.queryByRole('img', { name: /notProposed/ })).toBeNull();
  });

  it('shows the linked values read only to a reader', async () => {
    mocked.getAnalyticsValueLinkedValues.mockResolvedValue([
      { ...RUN_BUILD_ROW, run_build: 'build' },
      { ...ACTIVITY_ROW, target_category_id: 'v-build', target_category_name: 'Build software' },
    ]);
    levels.value = 'reader';
    renderAt('/master-data/analytics/v-1/overview?axis=ax-nature');
    const select = await runBuildSelect();
    expect(select).toHaveTextContent('ops:opex.runBuild.build');
    expect(select).toHaveAttribute('aria-disabled', 'true');
    const picker = await activityPicker();
    await waitFor(() => expect(picker).toHaveValue('Build software'));
    expect(picker).toBeDisabled();
  });

  it('reads a change of linked values in the value and dimension histories', () => {
    const t = i18n.getFixedT('en', ['admin', 'ops', 'common']) as unknown as Translate;
    const lines = historyLines({
      id: 'h-1',
      at: '2026-12-06T10:00:00.000Z',
      action: 'update',
      actor: { kind: 'user', name: 'Ava Reader' },
      subject: { kind: 'record' },
      // The server names the linked values of other dimensions as a budget line's (`analytics_values`).
      changes: [
        { field: 'run_build', before: null, after: 'build' },
        { field: 'dimension', dimension: 'Activity', before: 'Run support', after: 'Build software' },
      ],
    }, { t, locale: 'en', table: 'analytics_categories' });
    expect(lines).toEqual([
      { label: 'Dimension Activity', before: 'Run support', after: 'Build software' },
      { label: 'Run or build', before: '—', after: 'Build' },
    ]);
    // The dimension: one entry per linked field, the dimension it fills named as a reference.
    const fields = historyLines({
      id: 'h-2',
      at: '2026-12-06T10:00:00.000Z',
      action: 'update',
      actor: { kind: 'user', name: 'Ava Reader' },
      subject: { kind: 'record' },
      changes: [
        { field: 'linked_run_build', before: false, after: true },
        { field: 'linked_dimensions', before: null, after: { kind: 'analytics_axis', id: '11111111-2222-4333-8444-555555555555', label: 'Activity' } },
      ],
    }, { t, locale: 'en', table: 'analytics_axes' });
    expect(fields).toEqual([
      { label: 'Fills Run or build', before: 'No', after: 'Yes' },
      { label: 'Fills the dimension', before: '—', after: 'Activity' },
    ]);
  });
});
