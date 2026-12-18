import type { AiMutationPreview } from './aiTypes';

/** A pending card can become read-only when the person loses access to the records it names. */
export function offersAction(preview: AiMutationPreview, action: AiMutationPreview['actions'][number]): boolean {
  return preview.status === 'pending' && preview.requires_confirmation && preview.actions.includes(action);
}

/** A refused import can still be rejected, including with "Reject all". */
export function isRejectable(preview: AiMutationPreview): boolean {
  return offersAction(preview, 'reject');
}

/** "Approve all" also skips failed checks, empty imports and bulk edits with no remaining changes. */
export function isApprovable(preview: AiMutationPreview): boolean {
  const validation = preview.import_mapping?.validation;
  if (preview.bulk_edit && preview.bulk_edit.kept === 0) return false;
  return offersAction(preview, 'approve') && validation?.ok !== false && validation?.nothing_to_import !== true;
}
