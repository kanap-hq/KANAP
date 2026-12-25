/** What `GET /knowledge/:idOrRef/state` answers for a document the person may write. */
export function stateOf(doc: any) {
  return { revision: doc.revision, draft_revision: doc.draft?.revision ?? null, edit_lock: doc.edit_lock ?? null };
}
