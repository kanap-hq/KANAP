import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import type { AnalyticsAxisDetail } from '../../services/analytics';

const navigateMock = vi.hoisted(() => vi.fn());
const axesState = vi.hoisted(() => ({ list: [] as unknown[] }));
const levels = vi.hoisted(() => ({ value: 'admin' as 'reader' | 'member' | 'admin' }));
const dataAccessState = vi.hoisted(() => ({ limited: false }));

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (key === 'master-data:analytics.analyticsCategoryFallback' || key === 'analytics.analyticsCategoryFallback') return 'Analytics dimension';
      if (opts && 'code' in opts) return `${key}:${opts.code}`;
      // A delete confirmation shows what it carries: the name, the counts, the nested phrases.
      if (key.startsWith('analytics.forceDelete.') && opts) return `${key}:${Object.values(opts).join('|')}`;
      // The linked fields' reasons and confirmation show the names and counts they carry.
      if ((key.startsWith('analytics.linkedFields.') || key.startsWith('errors:')) && opts) return `${key}:${Object.values(opts).join('|')}`;
      // The usage line's count shows after its key, so a test sees the number of lines.
      return key.startsWith('analytics.usage.') && opts && 'count' in opts ? `${key}:${opts.count}` : key;
    },
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));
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
    dataAccess: dataAccessState.limited ? { available: true, mode: 'limited', nodes: [], modules: ['budget'] } : null,
  }),
}));
vi.mock('../../services/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/analytics')>()),
  getAnalyticsAxis: vi.fn(),
  createAnalyticsAxis: vi.fn(),
  updateAnalyticsAxis: vi.fn(),
  deleteAnalyticsAxis: vi.fn(),
  getAnalyticsLinkedFields: vi.fn(),
  addAnalyticsLinkedField: vi.fn(),
  getAnalyticsLinkedFieldDeleteCheck: vi.fn(),
  removeAnalyticsLinkedField: vi.fn(),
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
      ((key: string) => (key === 'master-data:analytics.analyticsCategoryFallback' ? 'Analytics dimension' : key)) as any,
    ),
  };
});

import { markedLabels } from '../../test/missingMarks';
import * as service from '../../services/analytics';
import AnalyticsDimensionWorkspacePage from './AnalyticsDimensionWorkspacePage';
import { findCreatedRecordField } from '../../components/workspace/creation/creationFieldFocus';
import { TITLE_FIELD } from '../../test/titleField';

const mocked = service as unknown as {
  getAnalyticsAxis: ReturnType<typeof vi.fn>;
  createAnalyticsAxis: ReturnType<typeof vi.fn>;
  updateAnalyticsAxis: ReturnType<typeof vi.fn>;
  deleteAnalyticsAxis: ReturnType<typeof vi.fn>;
  getAnalyticsLinkedFields: ReturnType<typeof vi.fn>;
  addAnalyticsLinkedField: ReturnType<typeof vi.fn>;
  getAnalyticsLinkedFieldDeleteCheck: ReturnType<typeof vi.fn>;
  removeAnalyticsLinkedField: ReturnType<typeof vi.fn>;
};

const DEFAULT: AnalyticsAxisDetail = {
  id: 'ax-default',
  code: 'default',
  name: null,
  description: null,
  sort_order: 0,
  is_default: true,
  applies_to: null,
  required: false,
  status: 'enabled',
  disabled_at: null,
  value_count: 15,
  opex_count: 27,
  capex_count: 0,
};
const NATURE: AnalyticsAxisDetail = {
  ...DEFAULT,
  id: 'ax-nature',
  code: 'nature',
  name: 'Nature',
  sort_order: 1,
  is_default: false,
  value_count: 3,
  opex_count: 2,
  capex_count: 2,
};

const requiredSwitch = () => screen.getByRole('checkbox', { name: 'analytics.fields.required' });
/** The path and the filters an href carries inline. */
const linkTarget = (href: string | null) => {
  const [path, search] = String(href).split('?');
  const params = new URLSearchParams(search);
  return { path, filters: JSON.parse(params.get('filters') ?? 'null'), statusScope: params.get('statusScope'), from: params.get('from') };
};

const usageSelect = () => screen.getByRole('combobox', { name: 'shared.lineTypeUsage.label' });

async function pickUsage(label: string) {
  fireEvent.mouseDown(usageSelect());
  fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: label }));
}

function renderAt(path: string, queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
        <MemoryRouter initialEntries={[path]}>
          <Link to="/master-data/analytics/dimensions/ax-default/overview">go to the default</Link>
          <Routes>
            <Route path="/master-data/analytics/dimensions/:id/:tab" element={<AnalyticsDimensionWorkspacePage />} />
          </Routes>
        </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('AnalyticsDimensionWorkspacePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    levels.value = 'admin';
    dataAccessState.limited = false;
    axesState.list = [DEFAULT, NATURE];
    // The server keeps what it saved: a read after a save returns it.
    const stored: Record<string, AnalyticsAxisDetail> = { 'ax-default': DEFAULT, 'ax-nature': NATURE };
    mocked.getAnalyticsAxis.mockImplementation(async (id: string) => stored[id]);
    mocked.updateAnalyticsAxis.mockImplementation(async (id: string, patch: Partial<AnalyticsAxisDetail>) => {
      stored[id] = { ...stored[id], ...patch };
      return stored[id];
    });
    mocked.getAnalyticsLinkedFields.mockResolvedValue([]);
  });

  it('opens the dimension history from the header, and never in creation', async () => {
    const history = renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByText('Nature');
    fireEvent.click(screen.getByRole('button', { name: 'admin:auditLogs.history.title' }));
    expect(await screen.findByText('analytics_axes:ax-nature')).toBeInTheDocument();
    history.unmount();

    renderAt('/master-data/analytics/dimensions/new/overview');
    expect(screen.queryByRole('button', { name: 'admin:auditLogs.history.title' })).toBeNull();
  });

  it('declares its description as the place of the cursor once a dimension is created', async () => {
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    const description = await screen.findByLabelText('analytics.fields.description');
    expect(findCreatedRecordField(document.body)).toBe(description);
  });

  it('saves name, code and description when each field loses focus, with no save button', async () => {
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    const code = await screen.findByLabelText('analytics.fields.code');
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
    fireEvent.change(code, { target: { value: 'kind' } });
    expect(mocked.updateAnalyticsAxis).not.toHaveBeenCalled();
    fireEvent.blur(code);
    await waitFor(() => expect(mocked.updateAnalyticsAxis).toHaveBeenCalledWith('ax-nature', { code: 'kind' }));

    // The name is the header title: no name field in the panel.
    expect(screen.queryByLabelText('analytics.fields.name')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.editTitle' }));
    const name = screen.getByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(name, { target: { value: ' Kind of cost ' } });
    fireEvent.blur(name);
    await waitFor(() => expect(mocked.updateAnalyticsAxis).toHaveBeenCalledWith('ax-nature', { name: 'Kind of cost' }));

    const description = screen.getByLabelText('analytics.fields.description');
    fireEvent.change(description, { target: { value: 'What the money buys' } });
    fireEvent.blur(description);
    await waitFor(() => expect(mocked.updateAnalyticsAxis).toHaveBeenCalledWith('ax-nature', { description: 'What the money buys' }));
  });

  it('refuses a malformed code under its field without saving', async () => {
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    const code = await screen.findByLabelText('analytics.fields.code');
    fireEvent.change(code, { target: { value: 'Kind of cost' } });
    fireEvent.blur(code);
    const message = await screen.findByText('analytics.messages.codeInvalid');
    expect(code.closest('.MuiFormControl-root')).toContainElement(message);
    expect(mocked.updateAnalyticsAxis).not.toHaveBeenCalled();
  });

  it('shows no Order field: the dimensions are reordered from the chip bar', async () => {
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByLabelText('analytics.fields.code');
    expect(screen.queryByLabelText('analytics.fields.order')).toBeNull();
    expect(screen.queryByText('analytics.fields.order')).toBeNull();
  });

  it('keeps a name on the other dimensions: clearing the title restores the stored one', async () => {
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByLabelText('analytics.fields.code');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.editTitle' }));
    const name = screen.getByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(name, { target: { value: '  ' } });
    fireEvent.blur(name);
    expect(await screen.findByRole('button', { name: 'common:buttons.editTitle' })).toHaveTextContent('Nature');
    expect(mocked.updateAnalyticsAxis).not.toHaveBeenCalled();
  });

  it('shows the default dimension by its translated label, and clearing its name stores none', async () => {
    mocked.getAnalyticsAxis.mockResolvedValue({ ...DEFAULT, name: 'Catégorie analytique' });
    renderAt('/master-data/analytics/dimensions/ax-default/overview');
    const name = await screen.findByLabelText('analytics.fields.name');
    // The code's tooltip is every dimension's.
    expect(screen.getByLabelText('analytics.hints.code:default')).toBeInTheDocument();
    fireEvent.change(name, { target: { value: '' } });
    fireEvent.blur(name);
    await waitFor(() => expect(mocked.updateAnalyticsAxis).toHaveBeenCalledWith('ax-default', { name: null }));
  });

  it('locks the lifecycle of the default dimension with its line, shown once, and offers no Delete', async () => {
    renderAt('/master-data/analytics/dimensions/ax-default/overview');
    await screen.findByLabelText('analytics.fields.code');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Analytics dimension');
    const drawer = screen.getByRole('complementary');
    expect(within(drawer).getByRole('checkbox', { name: 'statuses.enabled' })).toBeDisabled();
    expect(within(drawer).getAllByLabelText('analytics.hints.defaultLocked')).toHaveLength(1);
    // Used for is locked too, and says why.
    expect(usageSelect()).toHaveAttribute('aria-disabled', 'true');
    expect(within(drawer).getAllByLabelText('analytics.hints.appliesToDefault')).toHaveLength(1);
    // 27 OPEX lines and no CAPEX line: one link, on the default dimension's list column.
    const usage = screen.getByTestId('analytics-dimension-usage');
    expect(usage).toHaveTextContent('analytics.usage.values:15 · analytics.usage.dimensionLines:27');
    expect(linkTarget(within(usage).getByRole('link').getAttribute('href')).filters).toEqual({
      analytics_category_name: { filterType: 'set', mode: 'exclude', values: [null] },
    });
    expect(screen.queryByTestId('analytics-dimension-delete-block')).toBeNull();
    expect(screen.queryByRole('button', { name: 'common:buttons.delete' })).toBeNull();
  });

  it('keeps what the user types while an earlier save of the same field lands', async () => {
    let finishCode: (value: AnalyticsAxisDetail) => void = () => undefined;
    let finishDescription: (value: AnalyticsAxisDetail) => void = () => undefined;
    mocked.updateAnalyticsAxis
      .mockImplementationOnce(() => new Promise((resolve) => { finishCode = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishDescription = resolve; }));
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    const code = await screen.findByLabelText('analytics.fields.code');
    fireEvent.focus(code);
    fireEvent.change(code, { target: { value: 'kind' } });
    fireEvent.blur(code);
    await waitFor(() => expect(mocked.updateAnalyticsAxis).toHaveBeenCalledWith('ax-nature', { code: 'kind' }));
    fireEvent.focus(code);
    fireEvent.change(code, { target: { value: 'kind-of' } });
    finishCode({ ...NATURE, code: 'kind' });
    await waitFor(() => expect(screen.getByLabelText('analytics.hints.code:kind')).toBeInTheDocument());
    expect(code).toHaveValue('kind-of');

    const description = screen.getByLabelText('analytics.fields.description');
    fireEvent.focus(description);
    fireEvent.change(description, { target: { value: 'What the money' } });
    fireEvent.blur(description);
    await waitFor(() => expect(mocked.updateAnalyticsAxis).toHaveBeenCalledTimes(2));
    fireEvent.focus(description);
    fireEvent.change(description, { target: { value: 'What the money buys' } });
    finishDescription({ ...NATURE, code: 'kind', description: 'What the money' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(description).toHaveValue('What the money buys');
    // Leaving the field saves what it holds.
    fireEvent.blur(description);
    await waitFor(() => expect(mocked.updateAnalyticsAxis).toHaveBeenLastCalledWith('ax-nature', { description: 'What the money buys' }));
  });

  it('drops a late delete refusal once the user has moved to another dimension', async () => {
    let failDelete: (reason: unknown) => void = () => undefined;
    mocked.getAnalyticsAxis.mockImplementation(async (id: string) => (
      id === 'ax-default' ? DEFAULT : { ...NATURE, value_count: 0, opex_count: 0, capex_count: 0 }
    ));
    mocked.deleteAnalyticsAxis.mockImplementationOnce(() => new Promise((_resolve, reject) => { failDelete = reject; }));
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByLabelText('analytics.fields.code');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(mocked.deleteAnalyticsAxis).toHaveBeenCalledWith('ax-nature'));
    // The dialog waits for the answer; the page moves on behind it (as prev / next would).
    fireEvent.click(screen.getByRole('link', { name: 'go to the default', hidden: true }));
    await waitFor(() => expect(screen.getByLabelText('analytics.hints.defaultLocked')).toBeInTheDocument());
    failDelete({ response: { status: 409, data: { message: 'Nature still has values. Delete them first.' } } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText('Nature still has values. Delete them first.')).toBeNull();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('counts the lines of both natures once and links to exactly those lines', async () => {
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    const usage = await screen.findByTestId('analytics-dimension-usage');
    // 2 OPEX and 2 CAPEX lines: 4 lines, never split by nature.
    expect(usage).toHaveTextContent('analytics.usage.values:3 · analytics.usage.dimensionLines:4');
    expect(usage).not.toHaveTextContent('analytics.usage.opex');
    const link = within(usage).getByRole('link', { name: 'analytics.usage.dimensionLines:4' });
    expect(link).toHaveAttribute('target', '_blank');
    // Both natures (no nature filter), every status, the lines with any value of the dimension.
    expect(linkTarget(link.getAttribute('href'))).toEqual({
      path: '/ops/budget',
      filters: { 'analytics_ax-nature': { filterType: 'set', mode: 'exclude', values: [null] } },
      statusScope: 'all',
      from: 'report',
    });
  });

  it('gives no link for a disabled dimension: the list has no column to filter on', async () => {
    mocked.getAnalyticsAxis.mockResolvedValue({ ...NATURE, status: 'disabled', disabled_at: '2026-01-01T00:00:00.000Z' });
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    const usage = await screen.findByTestId('analytics-dimension-usage');
    expect(usage).toHaveTextContent('analytics.usage.values:3 · analytics.usage.dimensionLines:4');
    expect(within(usage).queryByRole('link')).toBeNull();
  });

  it('says a dimension with values and no line is not used yet, without a link', async () => {
    mocked.getAnalyticsAxis.mockResolvedValue({ ...NATURE, opex_count: 0, capex_count: 0 });
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    const usage = await screen.findByTestId('analytics-dimension-usage');
    expect(usage).toHaveTextContent('analytics.usage.values:3 · analytics.usage.dimensionUnused');
    expect(within(usage).queryByRole('link')).toBeNull();
  });

  it('asks before deleting a dimension without values, with a plain Delete', async () => {
    mocked.getAnalyticsAxis.mockResolvedValue({ ...NATURE, value_count: 0, opex_count: 0, capex_count: 0 });
    mocked.deleteAnalyticsAxis.mockResolvedValue(undefined);
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    expect(await screen.findByTestId('analytics-dimension-usage')).toHaveTextContent('analytics.usage.noValues');
    expect(screen.queryByText(/deleteBlocked/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('analytics-delete-confirmation')).toHaveTextContent('common:delete.cannotUndo');
    expect(mocked.deleteAnalyticsAxis).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(mocked.deleteAnalyticsAxis).toHaveBeenCalledWith('ax-nature'));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/master-data/analytics'));
    // The page being left does not read the deleted dimension again (a 404).
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(mocked.getAnalyticsAxis).toHaveBeenCalledTimes(1);
  });

  it('asks before deleting a dimension whose values no line uses: its values go too', async () => {
    mocked.getAnalyticsAxis.mockResolvedValue({ ...NATURE, opex_count: 0, capex_count: 0 });
    mocked.deleteAnalyticsAxis.mockResolvedValue(undefined);
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByTestId('analytics-dimension-usage');
    // The sentence that blocked Delete is gone: the button works.
    expect(screen.queryByText(/deleteBlocked/)).toBeNull();
    expect(within(screen.getByRole('complementary')).getByRole('checkbox', { name: 'statuses.enabled' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('analytics.forceDelete.title:Nature')).toBeInTheDocument();
    expect(within(dialog).getByTestId('analytics-delete-confirmation')).toHaveTextContent('analytics.forceDelete.dimensionValues:3');
    expect(mocked.deleteAnalyticsAxis).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.delete' }));
    await waitFor(() => expect(mocked.deleteAnalyticsAxis).toHaveBeenCalledWith('ax-nature', { force: true }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/master-data/analytics'));
  });

  it('asks "Delete anyway" before deleting a dimension used by lines, with the exact counts', async () => {
    mocked.deleteAnalyticsAxis.mockResolvedValue(undefined);
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByTestId('analytics-dimension-usage');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    // 3 values; 2 OPEX and 2 CAPEX lines: 4 distinct budget lines.
    expect(within(dialog).getByTestId('analytics-delete-confirmation')).toHaveTextContent(
      'analytics.forceDelete.dimensionUsed:analytics.forceDelete.dimensionUsedValues:3|analytics.forceDelete.budgetLines:4',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocked.deleteAnalyticsAxis).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'analytics.forceDelete.confirmAnyway' }));
    await waitFor(() => expect(mocked.deleteAnalyticsAxis).toHaveBeenCalledWith('ax-nature', { force: true }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/master-data/analytics'));
  });

  it('shows the refusal and closes the dialog when the forced delete fails', async () => {
    mocked.deleteAnalyticsAxis.mockRejectedValue({ response: { status: 409, data: { message: 'This dimension cannot be deleted.' } } });
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByTestId('analytics-dimension-usage');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'analytics.forceDelete.confirmAnyway' }));
    expect(await screen.findByText('This dimension cannot be deleted.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('offers no Delete to members, and no editing to readers', async () => {
    levels.value = 'member';
    const { unmount } = renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    expect(await screen.findByLabelText('analytics.fields.code')).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'common:buttons.delete' })).toBeNull();
    unmount();
    levels.value = 'reader';
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    expect(await screen.findByLabelText('analytics.fields.code')).toBeDisabled();
  });

  it('walks the dimensions in their order and goes back to the page on this dimension', async () => {
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByLabelText('analytics.fields.code');
    fireEvent.click(screen.getByRole('button', { name: 'analytics.previousDimension' }));
    expect(navigateMock).toHaveBeenCalledWith('/master-data/analytics/dimensions/ax-default/overview');
    expect(screen.getByRole('button', { name: 'analytics.nextDimension' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'analytics.title' }));
    expect(navigateMock).toHaveBeenLastCalledWith('/master-data/analytics?axis=ax-nature');
  });

  it('creates the dimension once its name is committed, with the code proposed from it and no position (the server places it last)', async () => {
    mocked.createAnalyticsAxis.mockResolvedValue({ ...NATURE, id: 'ax-new', creation_token: 'token-1' });
    renderAt('/master-data/analytics/dimensions/new/overview');
    // The dimension's own page: the code sits in its Properties drawer.
    expect(screen.getByRole('complementary')).toContainElement(screen.getByLabelText('analytics.fields.code'));
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: 'Nature de coût' } });
    expect(screen.getByLabelText('analytics.fields.code')).toHaveValue('nature-de-cout');
    expect(screen.queryByLabelText('analytics.fields.order')).toBeNull();
    expect(mocked.createAnalyticsAxis).not.toHaveBeenCalled();
    // The name gives way to another field of the page.
    fireEvent.blur(screen.getByRole('textbox', { name: TITLE_FIELD }), { relatedTarget: screen.getByLabelText('analytics.fields.code') });
    await waitFor(() => expect(mocked.createAnalyticsAxis).toHaveBeenCalledWith({
      code: 'nature-de-cout',
      name: 'Nature de coût',
      description: null,
      applies_to: null,
      required: false,
      open_values: false,
      status: 'enabled',
      disabled_at: null,
    }));
    // The new dimension opens in place.
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/master-data/analytics/dimensions/ax-new/overview', { replace: true }));
  });

  it('creates a dimension for one type of line', async () => {
    mocked.createAnalyticsAxis.mockResolvedValue({ ...NATURE, id: 'ax-new', applies_to: 'capex' });
    renderAt('/master-data/analytics/dimensions/new/overview');
    expect(usageSelect()).toHaveTextContent('master-data:shared.lineTypeUsage.both');
    await pickUsage('master-data:shared.lineTypeUsage.capex');
    expect(usageSelect()).toHaveTextContent('master-data:shared.lineTypeUsage.capex');
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: 'Investment type' } });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    await waitFor(() => expect(mocked.createAnalyticsAxis).toHaveBeenCalledWith(expect.objectContaining({
      code: 'investment-type',
      applies_to: 'capex',
    })));
  });

  it('saves what the dimension is used for at once, and says which lines keep a hidden value', async () => {
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByLabelText('analytics.fields.code');
    expect(usageSelect()).toHaveTextContent('master-data:shared.lineTypeUsage.both');
    expect(screen.queryByTestId('analytics-dimension-applies-to-conflict')).toBeNull();

    await pickUsage('master-data:shared.lineTypeUsage.opex');
    await waitFor(() => expect(mocked.updateAnalyticsAxis).toHaveBeenCalledWith('ax-nature', { applies_to: 'opex' }));
    // The 2 CAPEX lines keep their value, hidden.
    expect(await screen.findByTestId('analytics-dimension-applies-to-conflict')).toHaveTextContent('analytics.appliesToConflict.capex');
    expect(usageSelect()).toHaveTextContent('master-data:shared.lineTypeUsage.opex');

    await pickUsage('master-data:shared.lineTypeUsage.capex');
    await waitFor(() => expect(mocked.updateAnalyticsAxis).toHaveBeenLastCalledWith('ax-nature', { applies_to: 'capex' }));
    await waitFor(() => expect(screen.getByTestId('analytics-dimension-applies-to-conflict')).toHaveTextContent('analytics.appliesToConflict.opex'));

    // Both types again: null clears it, and no line hides a value.
    await pickUsage('master-data:shared.lineTypeUsage.both');
    await waitFor(() => expect(mocked.updateAnalyticsAxis).toHaveBeenLastCalledWith('ax-nature', { applies_to: null }));
    await waitFor(() => expect(screen.queryByTestId('analytics-dimension-applies-to-conflict')).toBeNull());
  });

  it('says nothing when no line of the other type has a value', async () => {
    mocked.getAnalyticsAxis.mockResolvedValue({ ...NATURE, applies_to: 'opex', opex_count: 5, capex_count: 0 });
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByLabelText('analytics.fields.code');
    expect(usageSelect()).toHaveTextContent('master-data:shared.lineTypeUsage.opex');
    expect(screen.queryByTestId('analytics-dimension-applies-to-conflict')).toBeNull();
  });

  it('shows a refusal of the choice under the field', async () => {
    mocked.updateAnalyticsAxis.mockRejectedValueOnce({
      response: { status: 400, data: { message: 'The default dimension applies to OPEX and CAPEX lines.', field: 'applies_to' } },
    });
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByLabelText('analytics.fields.code');
    await pickUsage('master-data:shared.lineTypeUsage.opex');
    expect(await screen.findByRole('alert')).toHaveTextContent('The default dimension applies to OPEX and CAPEX lines.');
    expect(usageSelect()).toHaveTextContent('master-data:shared.lineTypeUsage.both');
  });

  it('keeps the default dimension on both types', async () => {
    renderAt('/master-data/analytics/dimensions/ax-default/overview');
    await screen.findByLabelText('analytics.fields.code');
    expect(usageSelect()).toHaveTextContent('master-data:shared.lineTypeUsage.both');
    expect(usageSelect()).toHaveAttribute('aria-disabled', 'true');
  });

  it('saves Required at once, and shows the lines without a value from the response, with a link per type', async () => {
    mocked.updateAnalyticsAxis.mockResolvedValueOnce({ ...NATURE, required: true, opex_missing: 117, capex_missing: 15, unusable_for: [] });
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByLabelText('analytics.fields.code');
    expect(requiredSwitch()).not.toBeChecked();
    expect(screen.queryByTestId('analytics-dimension-required-missing')).toBeNull();

    fireEvent.click(requiredSwitch());
    await waitFor(() => expect(mocked.updateAnalyticsAxis).toHaveBeenCalledWith('ax-nature', { required: true }));
    // The response carries the counts: no second read.
    const note = await screen.findByTestId('analytics-dimension-required-missing');
    expect(mocked.getAnalyticsAxis).toHaveBeenCalledTimes(1);
    expect(requiredSwitch()).toBeChecked();
    expect(note).toHaveTextContent('analytics.required.missing.both');
    const opex = within(note).getByRole('link', { name: 'analytics.required.showLines.opex' });
    const capex = within(note).getByRole('link', { name: 'analytics.required.showLines.capex' });
    expect(opex).toHaveAttribute('target', '_blank');
    expect(linkTarget(opex.getAttribute('href'))).toEqual({
      path: '/ops/budget',
      filters: { 'analytics_ax-nature': { filterType: 'set', values: [null] }, nature: { filterType: 'set', values: ['opex'] } },
      statusScope: 'all',
      from: 'report',
    });
    expect(linkTarget(capex.getAttribute('href')).path).toBe('/ops/budget');
    expect(screen.queryByTestId('analytics-dimension-required-unusable')).toBeNull();
    expect(screen.queryByTestId('analytics-dimension-required-disabled')).toBeNull();

    fireEvent.click(requiredSwitch());
    await waitFor(() => expect(mocked.updateAnalyticsAxis).toHaveBeenLastCalledWith('ax-nature', { required: false }));
  });

  it('reads the lines without a value again when the window regains focus, unlike the app default', async () => {
    mocked.getAnalyticsAxis
      .mockResolvedValueOnce({ ...NATURE, required: true, opex_missing: 4, capex_missing: 0, unusable_for: [] })
      .mockResolvedValue({ ...NATURE, required: true, opex_missing: 1, capex_missing: 0, unusable_for: [] });
    // The app's client never refetches on focus by default (lib/queryClient.tsx).
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
    renderAt('/master-data/analytics/dimensions/ax-nature/overview', queryClient);
    await screen.findByTestId('analytics-dimension-required-missing');
    expect(mocked.getAnalyticsAxis).toHaveBeenCalledTimes(1);
    try {
      act(() => { focusManager.setFocused(false); });
      act(() => { focusManager.setFocused(true); });
      await waitFor(() => expect(mocked.getAnalyticsAxis).toHaveBeenCalledTimes(2));
    } finally {
      focusManager.setFocused(undefined);
    }
  });

  it('names a single type with one link, on the default dimension list column', async () => {
    mocked.getAnalyticsAxis.mockResolvedValue({ ...DEFAULT, required: true, opex_missing: 3, capex_missing: 0, unusable_for: [] });
    renderAt('/master-data/analytics/dimensions/ax-default/overview');
    const note = await screen.findByTestId('analytics-dimension-required-missing');
    expect(note).toHaveTextContent('analytics.required.missing.opex');
    const links = within(note).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveTextContent('analytics.showLines');
    expect(linkTarget(links[0].getAttribute('href'))).toMatchObject({
      path: '/ops/budget',
      filters: { analytics_category_name: { filterType: 'set', values: [null] }, nature: { filterType: 'set', values: ['opex'] } },
    });
  });

  it('says nothing more while every line has a value, or when the dimension is not required', async () => {
    mocked.getAnalyticsAxis.mockResolvedValue({ ...NATURE, required: true, opex_missing: 0, capex_missing: 0, unusable_for: [] });
    const { unmount } = renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByLabelText('analytics.fields.code');
    expect(requiredSwitch()).toBeChecked();
    expect(screen.queryByTestId('analytics-dimension-required-missing')).toBeNull();
    unmount();

    mocked.getAnalyticsAxis.mockResolvedValue({ ...NATURE, required: false, opex_missing: 4, capex_missing: 2, unusable_for: ['capex'] });
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByLabelText('analytics.fields.code');
    expect(screen.queryByTestId('analytics-dimension-required-missing')).toBeNull();
    expect(screen.queryByTestId('analytics-dimension-required-unusable')).toBeNull();
  });

  it('only hints that a disabled required dimension is not checked', async () => {
    mocked.getAnalyticsAxis.mockResolvedValue({
      ...NATURE, required: true, status: 'disabled', disabled_at: '2020-01-01T00:00:00.000Z',
      opex_missing: 4, capex_missing: 2, unusable_for: ['opex', 'capex'],
    });
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    expect(await screen.findByTestId('analytics-dimension-required-disabled')).toHaveTextContent('analytics.required.disabledHint');
    expect(screen.queryByTestId('analytics-dimension-required-missing')).toBeNull();
    expect(screen.queryByTestId('analytics-dimension-required-unusable')).toBeNull();
  });

  it('warns when a type the dimension applies to has no enabled value to choose', async () => {
    mocked.getAnalyticsAxis.mockResolvedValue({ ...NATURE, required: true, opex_missing: 0, capex_missing: 0, unusable_for: ['capex'] });
    const { unmount } = renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    expect(await screen.findByTestId('analytics-dimension-required-unusable')).toHaveTextContent('analytics.required.unusable.capex');
    unmount();

    mocked.getAnalyticsAxis.mockResolvedValue({ ...NATURE, required: true, opex_missing: 0, capex_missing: 0, unusable_for: ['opex', 'capex'] });
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    expect(await screen.findByTestId('analytics-dimension-required-unusable')).toHaveTextContent('analytics.required.unusable.both');
  });

  it('shows a refusal of Required under the switch', async () => {
    mocked.updateAnalyticsAxis.mockRejectedValueOnce({
      response: { status: 400, data: { message: 'Required refused.', field: 'required' } },
    });
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByLabelText('analytics.fields.code');
    fireEvent.click(requiredSwitch());
    expect(await screen.findByRole('alert')).toHaveTextContent('Required refused.');
    expect(requiredSwitch()).not.toBeChecked();
  });

  it('creates a required dimension', async () => {
    mocked.createAnalyticsAxis.mockResolvedValue({ ...NATURE, id: 'ax-new', required: true });
    renderAt('/master-data/analytics/dimensions/new/overview');
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: 'Investment type' } });
    expect(requiredSwitch()).not.toBeChecked();
    fireEvent.click(requiredSwitch());
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    await waitFor(() => expect(mocked.createAnalyticsAxis).toHaveBeenCalledWith(expect.objectContaining({
      code: 'investment-type',
      required: true,
    })));
  });

  it('keeps a code the user typed, and places a create refusal under its field', async () => {
    mocked.createAnalyticsAxis.mockRejectedValueOnce({
      response: { data: { message: 'A dimension with code nature already exists.', field: 'code' } },
    });
    renderAt('/master-data/analytics/dimensions/new/overview');
    const code = screen.getByLabelText('analytics.fields.code');
    fireEvent.focus(code);
    fireEvent.change(code, { target: { value: 'nature' } });
    fireEvent.blur(code);
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: 'Cost nature' } });
    expect(code).toHaveValue('nature');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    const message = await screen.findByText('A dimension with code nature already exists.');
    expect(code.closest('.MuiFormControl-root')).toContainElement(message);
  });

  it('refuses to create without a name: the message under the title, the empty code marked, no sentence under it', async () => {
    renderAt('/master-data/analytics/dimensions/new/overview');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(await screen.findByText('analytics.messages.nameRequired')).toBeInTheDocument();
    expect(markedLabels()).toEqual(['analytics.fields.code']);
    expect(screen.getByLabelText('analytics.fields.code')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('textbox', { name: TITLE_FIELD })).toHaveFocus();
    expect(screen.queryAllByText(/Required$/).map((el) => el.textContent)).toEqual(['analytics.messages.nameRequired']);
    expect(mocked.createAnalyticsAxis).not.toHaveBeenCalled();
  });

  it('puts the cursor in the empty code on Create when the name proposes none', async () => {
    renderAt('/master-data/analytics/dimensions/new/overview');
    const code = screen.getByLabelText('analytics.fields.code');
    fireEvent.change(screen.getByRole('textbox', { name: TITLE_FIELD }), { target: { value: '***' } });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(markedLabels()).toEqual(['analytics.fields.code']);
    await waitFor(() => expect(code).toHaveFocus());
    fireEvent.change(code, { target: { value: 'nature' } });
    fireEvent.blur(code);
    expect(markedLabels()).toEqual([]);
  });

  it('turns open values on and off from its switch, off by default, with what it means', async () => {
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    const openSwitch = await screen.findByRole('checkbox', { name: 'analytics.fields.openValues' });
    expect(openSwitch).not.toBeChecked();
    expect(screen.getByLabelText('analytics.hints.openValues')).toBeInTheDocument();
    fireEvent.click(openSwitch);
    await waitFor(() => expect(mocked.updateAnalyticsAxis).toHaveBeenCalledWith('ax-nature', { open_values: true }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'analytics.fields.openValues' })).toBeChecked());
    fireEvent.click(screen.getByRole('checkbox', { name: 'analytics.fields.openValues' }));
    await waitFor(() => expect(mocked.updateAnalyticsAxis).toHaveBeenLastCalledWith('ax-nature', { open_values: false }));
  });

  it('shows no open values switch to a limited person or to a reader', async () => {
    dataAccessState.limited = true;
    const { unmount } = renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    expect(await screen.findByLabelText('analytics.fields.code')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'analytics.fields.openValues' })).toBeNull();
    expect(screen.queryByLabelText('analytics.hints.openValues')).toBeNull();
    unmount();
    dataAccessState.limited = false;
    levels.value = 'reader';
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    expect(await screen.findByLabelText('analytics.fields.code')).toBeDisabled();
    expect(screen.queryByRole('checkbox', { name: 'analytics.fields.openValues' })).toBeNull();
  });
});

describe('AnalyticsDimensionWorkspacePage linked fields', () => {
  const ACTIVITY: AnalyticsAxisDetail = { ...NATURE, id: 'ax-activity', code: 'activity', name: 'Activity', sort_order: 2 };
  const PRIORITY: AnalyticsAxisDetail = { ...NATURE, id: 'ax-priority', code: 'priority', name: 'Priority', sort_order: 3 };
  const field = (over: Record<string, unknown>) => ({
    id: 'lf-1', axis_id: 'ax-nature', axis_name: 'Nature', field: 'run_build', target_axis_id: null, target_axis_name: null, linked_value_count: 0, ...over,
  });
  const linkedField = () => screen.findByRole('combobox', { name: 'analytics.fields.linkedFields' });
  async function openLinkedFields() {
    fireEvent.mouseDown(await linkedField());
    return screen.findByRole('listbox');
  }
  /** The reason a choice gives, read from its accessible description. */
  const reasonOf = (option: HTMLElement) => document.getElementById(String(option.getAttribute('aria-describedby')))?.textContent;

  beforeEach(() => {
    vi.clearAllMocks();
    levels.value = 'admin';
    dataAccessState.limited = false;
    axesState.list = [DEFAULT, NATURE, ACTIVITY, PRIORITY];
    const stored: Record<string, AnalyticsAxisDetail> = { 'ax-nature': NATURE };
    mocked.getAnalyticsAxis.mockImplementation(async (id: string) => stored[id]);
    mocked.getAnalyticsLinkedFields.mockResolvedValue([]);
    mocked.addAnalyticsLinkedField.mockResolvedValue(field({}));
    mocked.removeAnalyticsLinkedField.mockResolvedValue(undefined);
  });

  it('groups the properties: the dimension itself, then the lines and fields its values reach, then the lifecycle', async () => {
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    const linked = await linkedField();
    const drawer = screen.getByRole('complementary');
    const code = within(drawer).getByLabelText('analytics.fields.code');
    const required = within(drawer).getByRole('checkbox', { name: 'analytics.fields.required' });
    const openValues = within(drawer).getByRole('checkbox', { name: 'analytics.fields.openValues' });
    const usedFor = usageSelect();
    const lifecycle = within(drawer).getByRole('checkbox', { name: 'statuses.enabled' });
    /** The smallest element holding both. */
    const around = (a: HTMLElement, b: HTMLElement) => {
      let node: HTMLElement | null = a;
      while (node && !node.contains(b)) node = node.parentElement;
      return node!;
    };
    const own = around(code, openValues);
    expect(own).toContainElement(required);
    expect(own).not.toContainElement(usedFor);
    const reach = around(usedFor, linked);
    for (const other of [code, required, openValues, lifecycle]) expect(reach).not.toContainElement(other);
    // In that order on the panel.
    const order = [code, required, openValues, usedFor, linked, lifecycle];
    for (let index = 1; index < order.length; index += 1) {
      expect(order[index - 1].compareDocumentPosition(order[index]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // Only the default dimension explains its locked Used for.
    expect(within(drawer).queryByLabelText('analytics.hints.appliesToDefault')).toBeNull();
  });

  it('declares Run or build and a dimension at once, and shows no row in creation', async () => {
    const { unmount } = renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    let listbox = await openLinkedFields();
    // Run or build first, then the other dimensions, the dimension itself left out.
    expect(within(listbox).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'ops:opex.fields.runBuild', 'Analytics dimension', 'Activity', 'Priority',
    ]);
    fireEvent.click(within(listbox).getByRole('option', { name: 'Activity' }));
    await waitFor(() => expect(mocked.addAnalyticsLinkedField).toHaveBeenCalledWith('ax-nature', 'ax-activity'));
    listbox = await screen.findByRole('listbox');
    fireEvent.click(within(listbox).getByRole('option', { name: 'ops:opex.fields.runBuild' }));
    await waitFor(() => expect(mocked.addAnalyticsLinkedField).toHaveBeenCalledWith('ax-nature', null));
    expect(mocked.removeAnalyticsLinkedField).not.toHaveBeenCalled();
    unmount();
    renderAt('/master-data/analytics/dimensions/new/overview');
    expect(await screen.findByLabelText('analytics.fields.code')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'analytics.fields.linkedFields' })).toBeNull();
  });

  it('shows a choice the server would refuse inactive, with its reason', async () => {
    mocked.getAnalyticsLinkedFields.mockResolvedValue([
      // Activity fills Run or build and Priority: Run or build is taken, Activity fills, Priority is filled.
      field({ id: 'lf-a', axis_id: 'ax-activity', axis_name: 'Activity' }),
      field({ id: 'lf-b', axis_id: 'ax-activity', axis_name: 'Activity', field: 'dimension', target_axis_id: 'ax-priority', target_axis_name: 'Priority' }),
    ]);
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await waitFor(() => expect(mocked.getAnalyticsLinkedFields).toHaveBeenCalled());
    const listbox = await openLinkedFields();
    const runBuild = await within(listbox).findByRole('option', { name: 'ops:opex.fields.runBuild' });
    await waitFor(() => expect(runBuild).toHaveAttribute('aria-disabled', 'true'));
    expect(reasonOf(runBuild)).toBe('errors:ANALYTICS_LINK_FIELD_TAKEN:Activity');
    const activity = within(listbox).getByRole('option', { name: 'Activity' });
    expect(activity).toHaveAttribute('aria-disabled', 'true');
    expect(reasonOf(activity)).toBe('errors:ANALYTICS_LINK_TARGET_FILLS:Activity');
    const priority = within(listbox).getByRole('option', { name: 'Priority' });
    expect(reasonOf(priority)).toBe('errors:ANALYTICS_LINK_FIELD_TAKEN:Activity');
    expect(within(listbox).getByRole('option', { name: 'Analytics dimension' })).not.toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(runBuild);
    fireEvent.click(activity);
    expect(mocked.addAnalyticsLinkedField).not.toHaveBeenCalled();
  });

  it('words a reason naming the unnamed default dimension with its own sentence', async () => {
    mocked.getAnalyticsLinkedFields.mockResolvedValue([field({ id: 'lf-a', axis_id: 'ax-default', axis_name: null })]);
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await waitFor(() => expect(mocked.getAnalyticsLinkedFields).toHaveBeenCalled());
    const listbox = await openLinkedFields();
    const runBuild = within(listbox).getByRole('option', { name: 'ops:opex.fields.runBuild' });
    await waitFor(() => expect(reasonOf(runBuild)).toBe('errors:ANALYTICS_LINK_FIELD_TAKEN_default'));
  });

  it('is inactive when another dimension fills it, and says which', async () => {
    mocked.getAnalyticsLinkedFields.mockResolvedValue([
      field({ id: 'lf-a', axis_id: 'ax-activity', axis_name: 'Activity', field: 'dimension', target_axis_id: 'ax-nature', target_axis_name: 'Nature' }),
    ]);
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    expect(await screen.findByLabelText('errors:ANALYTICS_LINK_SOURCE_FILLED:Activity')).toBeInTheDocument();
    expect(await linkedField()).toHaveAttribute('aria-disabled', 'true');
  });

  it('removes a field no value fills without asking', async () => {
    mocked.getAnalyticsLinkedFields.mockResolvedValue([field({})]);
    mocked.getAnalyticsLinkedFieldDeleteCheck.mockResolvedValue(0);
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'analytics.fields.linkedFields' })).toHaveTextContent('ops:opex.fields.runBuild'));
    const listbox = await openLinkedFields();
    fireEvent.click(within(listbox).getByRole('option', { name: 'ops:opex.fields.runBuild' }));
    await waitFor(() => expect(mocked.removeAnalyticsLinkedField).toHaveBeenCalledWith('ax-nature', 'lf-1'));
    expect(mocked.getAnalyticsLinkedFieldDeleteCheck).toHaveBeenCalledWith('ax-nature', 'lf-1');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks before removing a field values fill, with its name and their count; Cancel keeps it', async () => {
    mocked.getAnalyticsLinkedFields.mockResolvedValue([
      field({ id: 'lf-2', field: 'dimension', target_axis_id: 'ax-activity', target_axis_name: 'Activity', linked_value_count: 4 }),
    ]);
    mocked.getAnalyticsLinkedFieldDeleteCheck.mockResolvedValue(4);
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'analytics.fields.linkedFields' })).toHaveTextContent('Activity'));
    let listbox = await openLinkedFields();
    fireEvent.click(within(listbox).getByRole('option', { name: 'Activity' }));
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('analytics.linkedFields.removeTitle:Activity')).toBeInTheDocument();
    expect(within(dialog).getByText('analytics.linkedFields.removeBody:4|Activity')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocked.removeAnalyticsLinkedField).not.toHaveBeenCalled();

    listbox = await screen.findByRole('listbox');
    fireEvent.click(within(listbox).getByRole('option', { name: 'Activity' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.remove' }));
    await waitFor(() => expect(mocked.removeAnalyticsLinkedField).toHaveBeenCalledWith('ax-nature', 'lf-2'));
  });

  it('shows a refusal of the server under the field', async () => {
    mocked.addAnalyticsLinkedField.mockRejectedValue({
      isAxiosError: true,
      response: { status: 400, data: { statusCode: 400, code: 'ANALYTICS_LINK_FIELD_TAKEN', message: 'This field is already filled by Activity.', params: { dimension: 'Activity' }, field: 'linked_fields' } },
    });
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    const listbox = await openLinkedFields();
    fireEvent.click(within(listbox).getByRole('option', { name: 'Priority' }));
    expect(await screen.findByText(/ANALYTICS_LINK_FIELD_TAKEN|already filled by Activity/)).toBeInTheDocument();
  });

  it('reads the linked fields without changing them for a reader or a limited person', async () => {
    mocked.getAnalyticsLinkedFields.mockResolvedValue([field({})]);
    levels.value = 'reader';
    const { unmount } = renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    let select = await linkedField();
    await waitFor(() => expect(select).toHaveTextContent('ops:opex.fields.runBuild'));
    expect(select).toHaveAttribute('aria-readonly', 'true');
    fireEvent.mouseDown(select);
    expect(screen.queryByRole('listbox')).toBeNull();
    unmount();
    levels.value = 'admin';
    dataAccessState.limited = true;
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    select = await linkedField();
    expect(select).toHaveAttribute('aria-readonly', 'true');
  });

  it('adds the linked values to what the delete of the dimension takes', async () => {
    mocked.getAnalyticsAxis.mockResolvedValue({ ...NATURE, opex_count: 0, capex_count: 0, linked_value_count: 5 });
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByTestId('analytics-dimension-usage');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('analytics-delete-confirmation')).toHaveTextContent(
      'analytics.forceDelete.dimensionValues:3 analytics.forceDelete.linkedValues:5',
    );
  });

  it('says the delete removes the linked field of the dimension that fills it', async () => {
    mocked.getAnalyticsAxis.mockResolvedValue({ ...NATURE, value_count: 0, opex_count: 0, capex_count: 0 });
    mocked.getAnalyticsLinkedFields.mockResolvedValue([
      field({ id: 'lf-a', axis_id: 'ax-activity', axis_name: 'Activity', field: 'dimension', target_axis_id: 'ax-nature', target_axis_name: 'Nature' }),
    ]);
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByLabelText('errors:ANALYTICS_LINK_SOURCE_FILLED:Activity');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('analytics-delete-confirmation')).toHaveTextContent(
      'common:delete.cannotUndo analytics.forceDelete.filledBy:Activity',
    );
  });

  it('says so in a sentence of its own when the unnamed default dimension fills it', async () => {
    mocked.getAnalyticsAxis.mockResolvedValue({ ...NATURE, value_count: 0, opex_count: 0, capex_count: 0 });
    mocked.getAnalyticsLinkedFields.mockResolvedValue([
      field({ id: 'lf-d', axis_id: 'ax-default', axis_name: null, field: 'dimension', target_axis_id: 'ax-nature', target_axis_name: 'Nature' }),
    ]);
    renderAt('/master-data/analytics/dimensions/ax-nature/overview');
    await screen.findByLabelText('errors:ANALYTICS_LINK_SOURCE_FILLED_default');
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('analytics-delete-confirmation')).toHaveTextContent(
      'common:delete.cannotUndo analytics.forceDelete.filledBy_default',
    );
  });
});
