import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../../config/ThemeContext';
import ProjectPropertyPanel from './ProjectPropertyPanel';

const stableT = (key: string) => key;
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: stableT, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
const patch = vi.hoisted(() => vi.fn());
vi.mock('../../../../api', () => ({ default: { get: vi.fn(), patch, post: vi.fn() } }));
// A user field is a button, named by its label, that picks `u-2`.
vi.mock('../../../../components/fields/UserSelect', () => ({
  default: (props: { label: string; onChange: (value: string) => void }) => (
    <button type="button" aria-label={props.label} onClick={() => props.onChange('u-2')} />
  ),
}));
vi.mock('../../../../components/fields/CompanySelect', () => ({ default: () => null }));
vi.mock('../../../../components/fields/DepartmentSelect', () => ({ default: () => null }));
// A date field is a text box holding its day, disabled as the field is.
vi.mock('../../../../components/fields/DateEUField', () => ({
  default: (props: { valueYmd: string; onChangeYmd: (value: string) => void; disabled?: boolean }) => (
    <input value={props.valueYmd} disabled={props.disabled} onChange={(event) => props.onChangeYmd(event.target.value)} />
  ),
}));
vi.mock('../../../../components/fields/TeamMemberMultiSelect', () => ({ default: () => null }));

// A project saved before a stream had to belong to its category (lot I7a of 26.12.1): category
// Business, stream "Ops" of IT. The picker shows it, its category in parentheses, without MUI's
// out-of-range warning; another category goes to the page, which clears the stream with it.
const IT = 'cat-it';
const BUSINESS = 'cat-business';
const OPS_IT = 'stream-ops-it';
const RUN_BUSINESS = 'stream-run-business';
const LEGACY = 'cat-legacy';
const OLD_SOURCE = 'source-old';
const CATALOG = {
  sources: [{ id: OLD_SOURCE, name: 'Old intake', is_active: false }],
  categories: [
    { id: IT, name: 'Infrastructure', is_active: true },
    { id: BUSINESS, name: 'Business applications', is_active: true },
    { id: LEGACY, name: 'Legacy', is_active: false },
  ],
  streams: [
    { id: OPS_IT, name: 'Ops', category_id: IT, is_active: true },
    { id: RUN_BUSINESS, name: 'Run', category_id: BUSINESS, is_active: true },
  ],
};

function renderPanel(
  form: Record<string, unknown>,
  handlers: {
    canManage?: boolean;
    onCategoryChange?: (v: string) => void;
    onStreamChange?: (v: string) => void;
    onUpdate?: (patch: Record<string, unknown>) => void;
  } = {},
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter>
          <ProjectPropertyPanel
            canManage={handlers.canManage ?? true}
            categories={CATALOG.categories.filter((category) => category.is_active)}
            classification={CATALOG}
            form={{ id: 'proj-1', status: 'in_progress', origin: 'fast_track', ...form }}
            onCategoryChange={handlers.onCategoryChange ?? (() => {})}
            onCompanyChange={() => {}}
            onLocalUpdate={() => {}}
            onPlannedEndChange={() => {}}
            onPlannedStartChange={() => {}}
            onRefetch={async () => undefined}
            onSourceChange={() => {}}
            onStatusChange={() => {}}
            onStreamChange={handlers.onStreamChange ?? (() => {})}
            onUpdate={handlers.onUpdate ?? (() => {})}
            originLabels={{}}
            sources={[]}
            statusOptions={[{ value: 'in_progress', label: 'In progress' }]}
            streams={CATALOG.streams}
          />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

/** The property row whose label is `label` (the label box is the direct parent of the text). */
function fieldRow(label: string): HTMLElement {
  const row = screen.getByText(label).parentElement;
  if (!row) throw new Error(`missing row for ${label}`);
  return row;
}

describe('ProjectPropertyPanel, a stream of another category kept from before the rule', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    error = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
    error.mockRestore();
  });

  it('shows the stream with its own category, and no warning', () => {
    renderPanel({ category_id: BUSINESS, stream_id: OPS_IT });
    expect(within(fieldRow('workspace.project.fields.stream')).getByText('Ops (Infrastructure)')).toBeTruthy();
    const warnings = [...warn.mock.calls, ...error.mock.calls].map((call) => String(call[0]));
    expect(warnings.filter((text) => /out-of-range|MUI/.test(text))).toEqual([]);
  });

  it('offers the streams of the category, and the one it carries', () => {
    renderPanel({ category_id: BUSINESS, stream_id: OPS_IT });
    fireEvent.mouseDown(within(fieldRow('workspace.project.fields.stream')).getByRole('combobox'));
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual(['common:labels.none', 'Run', 'Ops (Infrastructure)']);
  });

  it('names a stream of its own category without parentheses', () => {
    renderPanel({ category_id: BUSINESS, stream_id: RUN_BUSINESS });
    expect(within(fieldRow('workspace.project.fields.stream')).getByText('Run')).toBeTruthy();
  });

  it('hands another category to the page', () => {
    const onCategoryChange = vi.fn();
    renderPanel({ category_id: BUSINESS, stream_id: OPS_IT }, { onCategoryChange });
    fireEvent.mouseDown(within(fieldRow('workspace.project.fields.category')).getByRole('combobox'));
    fireEvent.click(within(screen.getByRole('listbox')).getByText('Infrastructure'));
    expect(onCategoryChange).toHaveBeenCalledWith(IT);
  });

  it('shows an inactive category and source it carries by their names, without a warning', () => {
    renderPanel({ category_id: LEGACY, source_id: OLD_SOURCE, stream_id: null });
    expect(within(fieldRow('workspace.project.fields.category')).getByText('Legacy')).toBeTruthy();
    expect(within(fieldRow('workspace.project.fields.source')).getByText('Old intake')).toBeTruthy();
    const warnings = [...warn.mock.calls, ...error.mock.calls].map((call) => String(call[0]));
    expect(warnings.filter((text) => /out-of-range|MUI/.test(text))).toEqual([]);
  });

  it('does not offer an inactive category to a record that does not carry it', () => {
    renderPanel({ category_id: BUSINESS, stream_id: RUN_BUSINESS });
    fireEvent.mouseDown(within(fieldRow('workspace.project.fields.category')).getByRole('combobox'));
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual(['common:labels.none', 'Infrastructure', 'Business applications']);
  });
});

describe('ProjectPropertyPanel, the costs beside it', () => {
  it('reads the costs again when the IT lead is saved', async () => {
    patch.mockResolvedValue({ data: {} });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    renderPanel({}, {}, client);
    fireEvent.click(screen.getByRole('button', { name: 'workspace.project.fields.itLead' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/portfolio/projects/proj-1', { it_lead_id: 'u-2' }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['portfolio-costs'] }), { timeout: 2_000 });
  });
});

describe('ProjectPropertyPanel, the schedule constraints', () => {
  const NOT_BEFORE = 'workspace.project.fields.notBefore';
  const DEADLINE = 'workspace.project.fields.deadline';
  const MODE = 'workspace.project.fields.schedulingMode';
  /** The mode's label sits beside its hint: the row is one level higher. */
  const modeRow = () => fieldRow(MODE).parentElement as HTMLElement;

  it('shows the not-before date, the deadline and the teamwork after the planned end', () => {
    renderPanel({ not_before: '2026-03-01', deadline: '2026-06-30', scheduling_mode: 'independent' });
    const labels = screen.getAllByText(/^workspace\.project\.fields\./).map((label) => label.textContent);
    expect(labels.slice(labels.indexOf('workspace.project.fields.plannedEnd'), labels.indexOf(MODE) + 1))
      .toEqual(['workspace.project.fields.plannedEnd', NOT_BEFORE, DEADLINE, MODE]);
    expect(within(fieldRow(NOT_BEFORE)).getByRole('textbox')).toHaveValue('2026-03-01');
    expect(within(fieldRow(DEADLINE)).getByRole('textbox')).toHaveValue('2026-06-30');
    expect(within(modeRow()).getByText('workspace.project.schedulingModes.independent')).toBeTruthy();
  });

  it('reads a project without a mode as working together', () => {
    renderPanel({});
    expect(within(modeRow()).getByText('workspace.project.schedulingModes.collaborative')).toBeTruthy();
  });

  it('leaves the three rows read-only to a contributor', () => {
    renderPanel({ deadline: '2026-06-30' }, { canManage: false });
    expect(within(fieldRow(NOT_BEFORE)).getByRole('textbox')).toBeDisabled();
    expect(within(fieldRow(DEADLINE)).getByRole('textbox')).toBeDisabled();
    expect(within(modeRow()).getByRole('combobox')).toHaveAttribute('aria-disabled', 'true');
  });

  it('saves each row alone, a cleared date as none', () => {
    const onUpdate = vi.fn();
    renderPanel({ deadline: '2026-06-30', scheduling_mode: 'collaborative' }, { onUpdate });
    fireEvent.change(within(fieldRow(NOT_BEFORE)).getByRole('textbox'), { target: { value: '2026-02-01' } });
    fireEvent.change(within(fieldRow(DEADLINE)).getByRole('textbox'), { target: { value: '' } });
    fireEvent.mouseDown(within(modeRow()).getByRole('combobox'));
    fireEvent.click(within(screen.getByRole('listbox')).getByText('workspace.project.schedulingModes.independent'));
    expect(onUpdate.mock.calls).toEqual([
      [{ not_before: '2026-02-01' }],
      [{ deadline: null }],
      [{ scheduling_mode: 'independent' }],
    ]);
  });
});
