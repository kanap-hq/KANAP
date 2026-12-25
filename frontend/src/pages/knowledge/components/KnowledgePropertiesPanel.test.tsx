import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../../api';
import { createAppTheme } from '../../../config/ThemeContext';
import KnowledgePropertiesPanel from './KnowledgePropertiesPanel';

const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => translation,
}));
vi.mock('../../../api', () => ({ default: { get: vi.fn() } }));
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));

const theme = createAppTheme('light');
const FOLDERS_URL = '/knowledge-folders/tree';
const CLASSIFICATIONS_URL = '/knowledge/classification-options';

/** What the API answers, by address. A promise holds its list back. */
let choices: Record<string, unknown>;

function noDecision() {
  return { canDecide: false, pending: false, note: '', onNoteChange: vi.fn(), onApprove: vi.fn(), onRequestChanges: vi.fn() };
}

const FORM = {
  status: 'published',
  summary: '',
  folder_id: null as string | null,
  document_type_id: null,
  template_document_id: null as string | null,
  template_document_title: '',
};

const DOC = { id: 'doc-1', item_number: 9, contributors: [], classifications: [] };

function renderPanel(overrides: Record<string, unknown> = {}) {
  const props = {
    doc: DOC,
    form: FORM,
    onChange: vi.fn(),
    isCreate: false,
    canEdit: true,
    libraryId: 'library-1',
    currentUserId: 'user-1',
    contributorAssignments: { owner_user_id: null, author_user_ids: [], reviewer_user_ids: [], approver_user_ids: [] },
    onContributorAssignmentsChange: vi.fn(),
    classificationRows: [],
    onClassificationRowsChange: vi.fn(),
    versions: [],
    onOpenHistory: vi.fn(),
    activities: [],
    decision: noDecision(),
    onFollowLink: vi.fn(),
    ...overrides,
  };
  return render(
    <ThemeProvider theme={theme}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <KnowledgePropertiesPanel {...(props as any)} />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

function requested() {
  return vi.mocked(api.get).mock.calls.map(([url]) => String(url));
}

/** The property row whose label is `label` (the label box is the direct parent of the text). */
function fieldRow(label: string): HTMLElement {
  const row = screen.getByText(label).parentElement;
  if (!row) throw new Error(`missing row for ${label}`);
  return row;
}

const folderField = () => within(fieldRow('sidebar.fields.folder')).getByRole('combobox');
const categoryField = () => within(fieldRow('sidebar.classification.fields.category')).getByRole('combobox');

function openOptions(field: HTMLElement) {
  fireEvent.mouseDown(field);
  return within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);
}

beforeEach(() => {
  vi.clearAllMocks();
  choices = {};
  vi.mocked(api.get).mockImplementation(async (url: string) => ({ data: (await choices[url]) ?? (url === FOLDERS_URL ? { items: [] } : url === CLASSIFICATIONS_URL ? { categories: [], streams: [] } : []) }) as any);
});

describe('KnowledgePropertiesPanel read only', () => {
  it('shows the properties as values, and only the roles someone holds', async () => {
    renderPanel({
      canEdit: false,
      doc: {
        ...DOC,
        document_type_name: 'Procedure',
        folder_name: 'Contracts',
        contributors: [
          { user_id: 'u-1', role: 'owner', user_name: 'Marie Dupont' },
          { user_id: 'u-2', role: 'reviewer', user_name: 'Paul Martin' },
        ],
        classifications: [{ category_id: 'cat-1', stream_id: 'str-1', category_name: 'Quality', stream_name: 'Cellars' }],
      },
      form: { ...FORM, folder_id: 'folder-9', summary: 'What to do on an alert' },
      contributorAssignments: { owner_user_id: 'u-1', author_user_ids: [], reviewer_user_ids: ['u-2'], approver_user_ids: [] },
      classificationRows: [{ category_id: 'cat-1', stream_id: 'str-1' }],
    });
    for (const [label, value] of [
      ['sidebar.fields.status', 'statuses.published'],
      ['sidebar.fields.type', 'Procedure'],
      ['sidebar.fields.folder', 'Contracts'],
      ['sidebar.contributors.fields.owner', 'Marie Dupont'],
      ['sidebar.fields.summary', 'What to do on an alert'],
      ['sidebar.contributors.fields.reviewers', 'Paul Martin'],
      ['sidebar.sections.classification', 'Quality / Cellars'],
    ]) expect(fieldRow(label)).toHaveTextContent(value);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText('sidebar.contributors.fields.authors')).toBeNull();
    expect(screen.queryByText('sidebar.contributors.fields.approvers')).toBeNull();
    // No template, no review, no version: nothing says so.
    expect(screen.queryByText('sidebar.fields.basedOnTemplate')).toBeNull();
    expect(screen.queryByText('sidebar.workflow.lastApprovedVersion')).toBeNull();
    expect(screen.queryByText('columns.version')).toBeNull();
  });

  it('has the category under the folder, and the versions after everything else', () => {
    renderPanel({
      doc: { ...DOC, latest_approved_workflow: { approved_at: '2026-11-12T10:00:00Z' } },
      versions: [{ id: 'v-1', version_number: 1, created_at: '2026-11-01T10:00:00Z', change_note: null }],
    });
    const text = document.body.textContent!;
    const places = [
      'sidebar.fields.folder', 'sidebar.classification.fields.category', 'sidebar.contributors.fields.owner',
      'sidebar.workflow.lastApprovedVersion', 'columns.version',
    ].map((label) => text.indexOf(label));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it('opens the template through the page, at its reference', () => {
    const onFollowLink = vi.fn((event: React.MouseEvent) => event.preventDefault());
    renderPanel({
      canEdit: false,
      doc: { ...DOC, template_document_item_number: 4 },
      form: { ...FORM, template_document_id: 'tpl-1', template_document_title: 'Runbook template' },
      onFollowLink,
    });
    const link = screen.getByRole('link', { name: 'Runbook template' });
    expect(link).toHaveAttribute('href', '/knowledge/DOC-4');
    fireEvent.click(link);
    expect(onFollowLink).toHaveBeenCalledWith(expect.anything(), '/knowledge/DOC-4');
  });

  it('gives the current version with its date, the two before it, and the way to all of them', () => {
    const onOpenHistory = vi.fn();
    renderPanel({
      canEdit: false,
      onOpenHistory,
      versions: [
        { id: 'v-4', version_number: 4, created_at: '2026-11-12T10:00:00Z', change_note: 'Contacts added' },
        { id: 'v-3', version_number: 3, created_at: '2026-11-08T10:00:00Z', change_note: 'Revert to version 1' },
        { id: 'v-2', version_number: 2, created_at: '2026-11-04T10:00:00Z', change_note: null },
        { id: 'v-1', version_number: 1, created_at: '2026-11-01T10:00:00Z', change_note: 'Initial version' },
      ],
    });
    const versions = fieldRow('columns.version');
    expect(versions).toHaveTextContent(/v4.*12 Nov 26.*Contacts added.*v3.*sidebar\.versions\.notes\.revert.*v2/);
    expect(versions).not.toHaveTextContent('v1');
    fireEvent.click(within(versions).getByRole('button', { name: 'sidebar.tabs.history' }));
    expect(onOpenHistory).toHaveBeenCalled();
  });
});

describe('KnowledgePropertiesPanel of a document another record manages', () => {
  it('keeps what that record decides read only, with the reason, and the rest editable', () => {
    renderPanel({ doc: { ...DOC, is_managed_integrated_document: true } });
    for (const label of ['sidebar.fields.status', 'sidebar.fields.type', 'sidebar.fields.folder']) {
      expect(within(screen.getByText(label).parentElement!.parentElement!).queryByRole('combobox')).toBeNull();
    }
    for (const hint of ['managedStatus', 'managedType', 'managedFolder']) {
      expect(screen.getByRole('img', { name: `sidebar.tooltips.${hint}` })).toBeInTheDocument();
    }
    expect(within(fieldRow('sidebar.fields.summary')).getByRole('textbox')).toBeEnabled();
  });
});

describe('KnowledgePropertiesPanel selects while their options load', () => {
  // MUI writes its out-of-range warning through console.warn (SelectInput); both channels are
  // watched so the check holds whichever one the installed version uses.
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;
  const outOfRange = () => [...warn.mock.calls, ...error.mock.calls]
    .map((call) => String(call[0]))
    .filter((text) => text.includes('out-of-range'));

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
    error.mockRestore();
  });

  const filedForm = { ...FORM, folder_id: 'folder-9' };

  it('keeps the held folder in the field while the folder list is empty, and warns nothing', async () => {
    const onChange = vi.fn();
    let release: (value: unknown) => void = () => undefined;
    choices[FOLDERS_URL] = new Promise((resolve) => { release = resolve; });
    renderPanel({ form: filedForm, onChange });

    expect(outOfRange()).toEqual([]);
    // The field shows what it shows today for a folder the list does not name: MUI's blank (a
    // zero-width space), never the raw id.
    expect(folderField().textContent).toBe('\u200B');
    expect(onChange).not.toHaveBeenCalled();

    // The folders arrive: the field names the folder the record holds.
    release({ items: [{ id: 'folder-9', name: 'Contracts' }] });
    await waitFor(() => expect(folderField()).toHaveTextContent('Contracts'));
    expect(outOfRange()).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
    expect(openOptions(folderField())).toEqual(['shared.unfiled', 'Contracts']);
  });

  it('keeps a folder the list does not hold in the field and out of the list', async () => {
    choices[FOLDERS_URL] = { items: [{ id: 'folder-1', name: 'Policies' }] };
    renderPanel({ form: filedForm });
    await waitFor(() => expect(requested()).toContain(FOLDERS_URL));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(outOfRange()).toEqual([]);
    expect(folderField().textContent).toBe('\u200B');
    expect(openOptions(folderField())).toEqual(['shared.unfiled', 'Policies']);
  });

  it('keeps the held classification category in the field while the categories are empty, and warns nothing', async () => {
    let release: (value: unknown) => void = () => undefined;
    choices[CLASSIFICATIONS_URL] = new Promise((resolve) => { release = resolve; });
    renderPanel({ classificationRows: [{ category_id: 'cat-9', stream_id: null }] });

    expect(outOfRange()).toEqual([]);
    expect(categoryField().textContent).toBe('\u200B');

    // The categories arrive: the field names the category the row holds.
    release({ categories: [{ id: 'cat-9', name: 'Quality' }], streams: [] });
    await waitFor(() => expect(categoryField()).toHaveTextContent('Quality'));
    expect(outOfRange()).toEqual([]);
  });

  it('keeps an inactive category the record holds out of the list, without making it selectable again', async () => {
    choices[CLASSIFICATIONS_URL] = {
      categories: [{ id: 'cat-9', name: 'Quality', is_active: false }, { id: 'cat-8', name: 'Security' }],
      streams: [],
    };
    renderPanel({ classificationRows: [{ category_id: 'cat-9', stream_id: null }] });
    await waitFor(() => expect(requested()).toContain(CLASSIFICATIONS_URL));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(outOfRange()).toEqual([]);
    expect(categoryField().textContent).toBe('\u200B');
    expect(openOptions(categoryField())).toEqual(['sidebar.classification.values.select', 'Security']);
  });
});

describe('KnowledgePropertiesPanel folder field', () => {
  it('reads Unfiled for a document held in no folder', () => {
    renderPanel();
    // The closed list shows the chosen option's label: the label of the empty option, not a blank.
    expect(folderField()).toHaveTextContent('shared.unfiled');
  });

  it('saves no folder when the person picks Unfiled in the open list', () => {
    const onChange = vi.fn();
    renderPanel({ form: { ...FORM, folder_id: 'folder-9' }, onChange });
    fireEvent.mouseDown(folderField());
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'shared.unfiled' }));
    expect(onChange).toHaveBeenCalledWith('folder_id', null);
  });
});

describe('KnowledgePropertiesPanel review', () => {
  it('shows the stages, the decisions and the last approval by its date', () => {
    renderPanel({
      canEdit: false,
      doc: {
        ...DOC,
        workflow: {
          id: 'wf-1', is_active: true, current_stage: 'reviewer', requested_revision: 14, requested_by_name: 'Marie Dupont',
          participants: [
            { id: 'p-1', user_id: 'u-2', user_name: 'Paul Martin', stage: 'reviewer', decision: 'approved', comment: 'Clear' },
            { id: 'p-2', user_id: 'user-1', user_name: 'Ava Reader', stage: 'reviewer', decision: 'pending' },
            { id: 'p-3', user_id: 'u-3', user_name: 'Zoe Blanc', stage: 'approver', decision: 'pending' },
          ],
        },
        latest_approved_workflow: { requested_revision: 7, approved_at: '2026-11-12T10:00:00Z' },
      },
      activities: [
        { id: 'a-1', content: 'Review requested', author_name: 'Marie Dupont', created_at: '2026-12-01T10:00:00Z' },
        { id: 'a-2', content: 'Changes requested by Paul Martin: add the contacts', author_name: 'Paul Martin' },
        { id: 'a-3', content: 'A plain comment', author_name: 'Paul Martin' },
      ],
    });
    expect(screen.getByText('sidebar.workflow.values.awaitingReview')).toBeInTheDocument();
    expect(fieldRow('sidebar.workflow.stage1Review')).toHaveTextContent('Paul Martinsidebar.workflow.values.approvedClear');
    expect(fieldRow('sidebar.workflow.stage2Approval')).toHaveTextContent('Zoe Blancsidebar.workflow.values.waiting');
    expect(fieldRow('sidebar.workflow.lastApprovedVersion')).toHaveTextContent('12 Nov 26');
    const recent = fieldRow('sidebar.workflow.recentActivity');
    expect(recent).toHaveTextContent('sidebar.workflow.activity.reviewRequested • Marie Dupont');
    // The changes a former review asked for left with it: the comments keep them.
    expect(recent).toHaveTextContent('sidebar.workflow.activity.changesRequested • Paul Martin');
    expect(screen.queryByText('add the contacts')).toBeNull();
    expect(recent).not.toHaveTextContent('A plain comment');
    // The save counter shows nowhere, and nobody is asked for a decision here.
    expect(screen.queryByText(/revision/i)).toBeNull();
    expect(screen.queryByRole('button', { name: 'sidebar.workflow.actions.approve' })).toBeNull();
  });

  const review = () => screen.queryByText('sidebar.sections.workflow')?.parentElement ?? null;

  it('keeps the changes asked for, who asked and when, as the document gives them', () => {
    renderPanel({ doc: { ...DOC, last_changes_request: { note: 'Add the contacts\nand the dates', author_id: 'u-2', author_name: 'Paul Martin', requested_at: '2026-11-12T10:00:00Z' } } });
    expect(review()).toHaveTextContent('Add the contacts and the dates');
    expect(review()).toHaveTextContent('Paul Martin • 12 Nov 26');
  });

  it('has no review to show when the document gives none, whatever its activities say', () => {
    renderPanel({ activities: [{ id: 'a-1', type: 'decision', content: 'Changes requested by reviewer: Add the contacts' }] });
    expect(review()).toBeNull();
  });

  // The decision and the end of the review are written together: either may come first.
  const COMPLETED = [
    { id: 'a-4', type: 'decision', content: 'Approved as reviewer: Clear', author_name: 'Zoe Blanc', created_at: '2026-11-12T10:00:00Z' },
    { id: 'a-3', type: 'decision', content: 'Review completed', author_name: 'Zoe Blanc', created_at: '2026-11-12T10:00:00Z' },
    { id: 'a-2', type: 'decision', content: 'Approved as reviewer', author_name: 'Paul Martin' },
    { id: 'a-1', type: 'change', content: 'Review requested' },
    { id: 'a-0', type: 'decision', content: 'Approved as reviewer: From a former review', author_name: 'Marie Dupont' },
  ];

  it('gives the opinions of a review nobody had to approve', () => {
    renderPanel({ activities: COMPLETED });
    expect(review()).toHaveTextContent('sidebar.workflow.activity.reviewCompletedZoe BlancClearPaul Martin12 Nov 26');
    expect(screen.queryByText(/former review/)).toBeNull();
  });

  it('shows them until the next review', () => {
    renderPanel({ activities: [{ id: 'a-5', type: 'change', content: 'Review requested' }, ...COMPLETED] });
    expect(review()).toBeNull();
  });

  it('says that reviewers alone publish nothing', () => {
    renderPanel({
      canEdit: false,
      doc: { ...DOC, workflow: { id: 'wf-1', is_active: true, current_stage: 'reviewer', participants: [{ id: 'p-1', user_id: 'u-2', stage: 'reviewer', decision: 'pending' }] } },
    });
    expect(screen.getByText('sidebar.workflow.messages.reviewersPublishNothing')).toBeInTheDocument();
    // Published all the same while its changes are reviewed.
    expect(fieldRow('sidebar.fields.status')).toHaveTextContent('statuses.publishedstatuses.in_review');
  });
});
