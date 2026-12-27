// The server stores these version notes in English. They are shown in the reader's language,
// existing versions included. A note someone typed is shown as written.
const SYSTEM_VERSION_NOTES: Record<string, string> = {
  'Initial version': 'sidebar.versions.notes.initial',
  'Review requested': 'sidebar.workflow.activity.reviewRequested',
  'Workflow approved': 'sidebar.workflow.activity.approvedPublished',
  'Before editing': 'sidebar.versions.automatic.beforeEditing',
  'Before import': 'sidebar.versions.automatic.beforeImport',
  'Before restore': 'sidebar.versions.automatic.beforeRestore',
  'Draft discarded': 'sidebar.versions.automatic.draftDiscarded',
  'Replaced by the draft': 'sidebar.versions.automatic.replacedByDraft',
  'Revert to an automatic version': 'sidebar.versions.automatic.revert',
  'Imported from legacy request field': 'sidebar.versions.notes.importedRequest',
  'Imported from legacy interface fields': 'sidebar.versions.notes.importedInterfaces',
  'Imported from legacy application description': 'sidebar.versions.notes.importedApplication',
  'Imported from legacy incident fields': 'sidebar.versions.notes.importedIncident',
  'Imported from legacy project field': 'sidebar.versions.notes.importedProject',
};

const REVERT_VERSION_NOTE = /^Revert to version (\d+)$/;

export function versionChangeNote(
  note: string,
  translate: (key: string, options?: { version: string }) => string,
): string {
  if (Object.prototype.hasOwnProperty.call(SYSTEM_VERSION_NOTES, note)) {
    return translate(SYSTEM_VERSION_NOTES[note]);
  }
  const revert = REVERT_VERSION_NOTE.exec(note);
  if (revert) return translate('sidebar.versions.notes.revert', { version: revert[1] });
  return note;
}
