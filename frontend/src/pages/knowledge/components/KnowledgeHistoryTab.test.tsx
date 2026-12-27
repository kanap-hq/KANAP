import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import i18n from '../../../i18n';
import deKnowledge from '../../../locales/de/knowledge.json';
import enKnowledge from '../../../locales/en/knowledge.json';
import esKnowledge from '../../../locales/es/knowledge.json';
import frKnowledge from '../../../locales/fr/knowledge.json';
import KnowledgeHistoryTab from './KnowledgeHistoryTab';

// The history reads the document from the API; the tab only mounts it and hands it the table and
// the document id, so a stand-in records exactly that.
vi.mock('../../../components/history/RecordHistory', () => ({
  default: ({ table, recordId }: { table: string; recordId: string }) => (
    <div data-testid="record-history" data-table={table} data-record={recordId} />
  ),
}));

const theme = createAppTheme('light');

function renderHistory(props: Partial<React.ComponentProps<typeof KnowledgeHistoryTab>> = {}) {
  return render(
    <ThemeProvider theme={theme}>
      <KnowledgeHistoryTab documentId="doc-1" versions={[]} reverting={false} {...props} />
    </ThemeProvider>,
  );
}

const STORED_NOTES = [
  { id: 'v3', version_number: 3, change_note: 'Revert to version 2' },
  { id: 'v2', version_number: 2, change_note: 'Correction du sommaire' },
  { id: 'v1', version_number: 1, change_note: 'Initial version' },
  { id: 'near', version_number: 4, change_note: 'Revert to version 2, schéma ajouté' },
  { id: 'req', version_number: 5, change_note: 'Imported from legacy request field' },
  { id: 'if', version_number: 6, change_note: 'Imported from legacy interface fields' },
  { id: 'app', version_number: 7, change_note: 'Imported from legacy application description' },
  { id: 'inc', version_number: 8, change_note: 'Imported from legacy incident fields' },
  { id: 'prj', version_number: 9, change_note: 'Imported from legacy project field' },
  { id: 'ask', version_number: 10, change_note: 'Review requested' },
  { id: 'ok', version_number: 11, change_note: 'Workflow approved' },
];

/** The version captions, without the leading dash the tab puts before a note. */
function versionNotes(): string[] {
  return screen.getAllByText((_, element) => {
    if (!element || element.children.length > 0) return false;
    return (element.textContent ?? '').trim().startsWith('-');
  }).map((element) => (element.textContent ?? '').trim().replace(/^- /, ''));
}

// The server writes these notes in English. The tab shows them in the reader's language,
// existing versions included. A note someone typed stays as written, including one that only
// starts like the revert sentence.
describe('KnowledgeHistoryTab version notes', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows the notes the app writes in French and a typed note as written', async () => {
    await i18n.changeLanguage('fr');
    renderHistory({ versions: STORED_NOTES });

    expect(versionNotes()).toEqual([
      'Restauration de la version 2',
      'Correction du sommaire',
      'Version initiale',
      'Revert to version 2, schéma ajouté',
      'Importé depuis l\'ancien champ de la demande',
      'Importé depuis les anciens champs de l\'interface',
      'Importé depuis l\'ancienne description de l\'application',
      'Importé depuis les anciens champs de l\'incident',
      'Importé depuis l\'ancien champ du projet',
      'Revue demandée',
      'Approuvé et publié',
    ]);
  });

  it('keeps the same note keys, and the version number, in every language', () => {
    const notes = {
      en: enKnowledge.sidebar.versions.notes,
      fr: frKnowledge.sidebar.versions.notes,
      de: deKnowledge.sidebar.versions.notes,
      es: esKnowledge.sidebar.versions.notes,
    };
    const keys = Object.keys(notes.en).sort();
    expect(keys).toEqual([
      'importedApplication',
      'importedIncident',
      'importedInterfaces',
      'importedProject',
      'importedRequest',
      'initial',
      'revert',
    ]);
    for (const locale of Object.values(notes)) {
      expect(Object.keys(locale).sort()).toEqual(keys);
      expect(locale.revert).toContain('{{version}}');
    }
    expect(notes.en.initial).toBe('Initial version');
    expect(notes.en.revert).toBe('Revert to version {{version}}');
    expect(notes.fr.initial).not.toBe(notes.en.initial);
    expect(notes.de.initial).not.toBe(notes.en.initial);
    expect(notes.es.initial).not.toBe(notes.en.initial);
  });
});

describe('KnowledgeHistoryTab', () => {
  it('lists the versions, then the changes of the document', async () => {
    renderHistory({ versions: STORED_NOTES.slice(2, 3) });
    const history = await screen.findByTestId('record-history');
    expect(history).toHaveAttribute('data-table', 'documents');
    expect(history).toHaveAttribute('data-record', 'doc-1');
    expect(screen.getByText('v1').compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('offers to go back to a version only while the document is being written', () => {
    const { unmount } = renderHistory({ versions: STORED_NOTES.slice(1, 2) });
    expect(screen.queryByRole('button', { name: enKnowledge.sidebar.versions.actions.revert })).toBeNull();
    unmount();
    const onRevertVersion = vi.fn();
    renderHistory({ versions: STORED_NOTES.slice(1, 2), onRevertVersion });
    fireEvent.click(screen.getByRole('button', { name: enKnowledge.sidebar.versions.actions.revert }));
    expect(onRevertVersion).toHaveBeenCalledWith(2);
  });

  it('lists the automatic saves apart, each with its date, its author when known and its note', () => {
    const onRevertVersion = vi.fn();
    renderHistory({
      onRevertVersion,
      authorName: (id) => (id === 'u-2' ? 'Paul Martin' : undefined),
      versions: [
        { id: 'auto-2', version_number: null, created_at: '2026-11-12T10:00:00Z', created_by: 'u-2', change_note: 'Draft discarded' },
        { id: 'v1', version_number: 1, created_at: '2026-11-08T10:00:00Z', change_note: null },
        { id: 'auto-1', version_number: null, created_at: '2026-11-04T10:00:00Z', created_by: 'gone', change_note: 'Before restore' },
      ],
    });
    const automatic = enKnowledge.sidebar.versions.automatic;
    const section = screen.getByText(automatic.title).parentElement as HTMLElement;
    expect(section).toHaveTextContent(new RegExp(`12 Nov 26.*Paul Martin - ${automatic.draftDiscarded}.*4 Nov 26.*${automatic.beforeRestore}`));
    expect(section).not.toHaveTextContent('v1');
    fireEvent.click(within(section).getAllByRole('button')[1]);
    expect(onRevertVersion).toHaveBeenCalledWith('auto-1');
  });
});
