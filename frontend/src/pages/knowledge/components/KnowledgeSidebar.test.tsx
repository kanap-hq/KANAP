import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import KnowledgeSidebar from './KnowledgeSidebar';

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));

// The history reads the document from the API; the panel only mounts it and hands it the table and
// the document id, so a stand-in records exactly that.
vi.mock('../../../components/history/RecordHistory', () => ({
  default: ({ table, recordId }: { table: string; recordId: string }) => (
    <div data-testid="record-history" data-table={table} data-record={recordId} />
  ),
}));

const theme = createAppTheme('light');

function relationSelections() {
  return { applications: [], assets: [], projects: [], requests: [], tasks: [], incidents: [] };
}

function props(overrides: Record<string, unknown> = {}) {
  return {
    doc: { id: 'doc-1', item_number: 9, status: 'published', contributors: [], classifications: [] },
    form: {
      status: 'published',
      summary: '',
      folder_id: null,
      library_id: 'library-1',
      document_type_id: null,
      template_document_id: null,
      template_document_title: '',
      revision: 1,
    },
    onChange: vi.fn(),
    isCreate: false,
    editMode: false,
    canManage: true,
    canComment: true,
    contributorOptions: [],
    contributorAssignments: {
      owner_user_id: null,
      author_user_ids: [],
      reviewer_user_ids: [],
      approver_user_ids: [],
    },
    onContributorAssignmentsChange: vi.fn(),
    contributorsError: null,
    documentTypeOptions: [],
    folderOptions: [],
    classificationCategories: [],
    classificationStreams: [],
    classificationRows: [],
    onClassificationRowsChange: vi.fn(),
    classificationError: null,
    relationSelections: relationSelections(),
    relationKeys: [],
    onRelationSelectionsChange: vi.fn(),
    relationSearch: { applications: '', assets: '', projects: '', requests: '', tasks: '', incidents: '' },
    onRelationSearchChange: vi.fn(),
    relationOptions: relationSelections(),
    relationsError: null,
    versions: [],
    onRevertVersion: vi.fn(),
    revertingVersion: false,
    lockToken: null,
    workflow: null,
    latestApprovedWorkflow: null,
    currentUserId: 'user-1',
    canApproveWorkflow: false,
    onApproveWorkflow: vi.fn(async () => undefined),
    approvingWorkflow: false,
    onRequestWorkflowChanges: vi.fn(async () => undefined),
    requestingWorkflowChanges: false,
    activities: [],
    commentText: '',
    onCommentTextChange: vi.fn(),
    onPostComment: vi.fn(),
    postingComment: false,
    ...overrides,
  };
}

/** The property row whose label is `label` (the label box is the direct parent of the text). */
function fieldRow(label: string): HTMLElement {
  const row = screen.getByText(label).parentElement;
  if (!row) throw new Error(`missing row for ${label}`);
  return row;
}

function renderSidebar(overrides: Record<string, unknown> = {}) {
  return render(
    <ThemeProvider theme={theme}>
      <KnowledgeSidebar {...(props(overrides) as any)} />
    </ThemeProvider>,
  );
}

describe('KnowledgeSidebar document reference', () => {
  const form = {
    status: 'draft',
    summary: '',
    folder_id: null,
    library_id: 'library-1',
    document_type_id: null,
    template_document_id: null,
    template_document_title: '',
    revision: 7,
  };

  it('shows the permanent reference and neither Version nor the save count', () => {
    renderSidebar({
      doc: { id: 'doc-12', item_number: 12, status: 'draft', contributors: [], classifications: [] },
      form,
    });

    const reference = screen.getByText('DOC-12');
    expect(reference.textContent).toBe('DOC-12');
    expect(reference.textContent).not.toContain('Version');
    expect(reference.textContent).not.toContain('7');
  });

  it('shows no reference line while the document is being created', () => {
    renderSidebar({
      isCreate: true,
      doc: { id: 'doc-new', status: 'draft', contributors: [], classifications: [] },
      form,
    });

    expect(screen.queryByText(/^DOC-\d/)).toBeNull();
  });
});

describe('KnowledgeSidebar relations', () => {
  it('says which relation selector opens, so its options load then', () => {
    const onRelationOpen = vi.fn();
    renderSidebar({ editMode: true, relationKeys: ['applications', 'projects'], onRelationOpen });
    expect(onRelationOpen).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'sidebar.relations.labels.applications' }));
    expect(onRelationOpen).toHaveBeenCalledWith('applications');
  });

  it('shows the relations as text to someone who may not manage the document, like its other fields', () => {
    const onRelationOpen = vi.fn();
    const selections = { ...relationSelections(), applications: [{ id: 'app-1', label: 'CheeseTrack' }] };
    renderSidebar({ editMode: true, canManage: false, relationKeys: ['applications', 'projects'], relationSelections: selections, onRelationOpen });
    const applications = screen.getByRole('combobox', { name: 'sidebar.relations.labels.applications' });
    expect(applications).toHaveTextContent('CheeseTrack');
    expect(applications).toHaveAttribute('aria-readonly', 'true');
    expect(applications).not.toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('combobox', { name: 'sidebar.relations.labels.projects' })).not.toHaveTextContent('sidebar.relations.search');
    fireEvent.mouseDown(applications);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onRelationOpen).not.toHaveBeenCalled();
  });
});

describe('KnowledgeSidebar history tab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('is the third tab, after comments, and mounts the history only when opened', () => {
    renderSidebar();

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'sidebar.tabs.properties',
      'sidebar.tabs.comments',
      'sidebar.tabs.history',
    ]);
    expect(screen.queryByTestId('record-history')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'sidebar.tabs.history' }));
    const history = screen.getByTestId('record-history');
    expect(history).toHaveAttribute('data-table', 'documents');
    expect(history).toHaveAttribute('data-record', 'doc-1');

    // Leaving the tab unmounts it: a page opened on properties never reads the history.
    fireEvent.click(screen.getByRole('tab', { name: 'sidebar.tabs.comments' }));
    expect(screen.queryByTestId('record-history')).toBeNull();
  });

  it('is absent while a document is created', () => {
    renderSidebar({ isCreate: true });
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'sidebar.tabs.properties',
      'sidebar.tabs.comments',
    ]);
  });
});

describe('KnowledgeSidebar selects while their options load', () => {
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

  const filedForm = { ...props().form, folder_id: 'folder-9' };

  it('keeps the held folder in the field while the folder list is empty, and warns nothing', () => {
    const onChange = vi.fn();
    const element = (folderOptions: Array<{ id: string; label: string }>) => (
      <ThemeProvider theme={theme}>
        <KnowledgeSidebar {...(props({ editMode: true, form: filedForm, folderOptions, onChange }) as any)} />
      </ThemeProvider>
    );
    const view = render(element([]));

    expect(outOfRange()).toEqual([]);
    // The field shows what it shows today for a folder the list does not name: MUI's blank (a
    // zero-width space), never the raw id.
    expect(within(fieldRow('sidebar.fields.folder')).getByRole('combobox').textContent).toBe('\u200B'); // MUI's blank: a zero-width space, never the raw id.
    expect(onChange).not.toHaveBeenCalled();

    // The folders arrive: the field names the folder the record holds.
    view.rerender(element([{ id: 'folder-9', label: 'Contracts' }]));
    expect(outOfRange()).toEqual([]);
    expect(within(fieldRow('sidebar.fields.folder')).getByRole('combobox')).toHaveTextContent('Contracts');
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.mouseDown(within(fieldRow('sidebar.fields.folder')).getByRole('combobox'));
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent))
      .toEqual(['shared.unfiled', 'Contracts']);
  });

  it('keeps a folder the list does not hold in the field and out of the list', () => {
    renderSidebar({ editMode: true, form: filedForm, folderOptions: [{ id: 'folder-1', label: 'Policies' }] });

    expect(outOfRange()).toEqual([]);
    expect(within(fieldRow('sidebar.fields.folder')).getByRole('combobox').textContent).toBe('\u200B'); // MUI's blank: a zero-width space, never the raw id.

    fireEvent.mouseDown(within(fieldRow('sidebar.fields.folder')).getByRole('combobox'));
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent))
      .toEqual(['shared.unfiled', 'Policies']);
  });

  it('keeps the held classification category in the field while the categories are empty, and warns nothing', () => {
    const classificationRows = [{ category_id: 'cat-9', stream_id: null }];
    const element = (classificationCategories: Array<{ id: string; name: string }>) => (
      <ThemeProvider theme={theme}>
        <KnowledgeSidebar {...(props({ editMode: true, classificationRows, classificationCategories }) as any)} />
      </ThemeProvider>
    );
    const view = render(element([]));

    expect(outOfRange()).toEqual([]);
    expect(within(fieldRow('sidebar.classification.fields.category')).getByRole('combobox').textContent).toBe('\u200B');

    // The categories arrive: the field names the category the row holds.
    view.rerender(element([{ id: 'cat-9', name: 'Quality' }]));
    expect(outOfRange()).toEqual([]);
    expect(within(fieldRow('sidebar.classification.fields.category')).getByRole('combobox')).toHaveTextContent('Quality');
  });

  it('keeps an inactive category the record holds out of the list, without making it selectable again', () => {
    // A category deactivated after it was assigned is filtered out of the list the sidebar receives.
    renderSidebar({
      editMode: true,
      classificationRows: [{ category_id: 'cat-9', stream_id: null }],
      classificationCategories: [{ id: 'cat-8', name: 'Security' }],
    });

    expect(outOfRange()).toEqual([]);
    expect(within(fieldRow('sidebar.classification.fields.category')).getByRole('combobox').textContent).toBe('\u200B');

    fireEvent.mouseDown(within(fieldRow('sidebar.classification.fields.category')).getByRole('combobox'));
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent))
      .toEqual(['sidebar.classification.values.select', 'Security']);
  });
});

describe('KnowledgeSidebar folder field', () => {
  const FOLDERS = [{ id: 'folder-9', label: 'Contracts' }];
  const folderField = () => within(fieldRow('sidebar.fields.folder')).getByRole('combobox');

  it('names the folder the document holds, and Unfiled for the one held in no folder', () => {
    const element = (folder_id: string | null) => (
      <ThemeProvider theme={theme}>
        <KnowledgeSidebar
          {...(props({ editMode: true, form: { ...props().form, folder_id }, folderOptions: FOLDERS }) as any)}
        />
      </ThemeProvider>
    );
    const view = render(element('folder-9'));
    expect(folderField()).toHaveTextContent('Contracts');

    // The closed list shows the chosen option's label: a document in no folder reads Unfiled, the
    // label of the empty option, and not a blank.
    view.rerender(element(null));
    expect(folderField()).toHaveTextContent('shared.unfiled');
  });

  it('saves no folder when the person picks Unfiled in the open list', () => {
    const onChange = vi.fn();
    renderSidebar({ editMode: true, form: { ...props().form, folder_id: 'folder-9' }, folderOptions: FOLDERS, onChange });

    fireEvent.mouseDown(folderField());
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'shared.unfiled' }));
    expect(onChange).toHaveBeenCalledWith('folder_id', null);
  });
});
