import { AiMutationPreview } from '../ai-mutation-preview.entity';
import { AiMutationPreviewPresentation } from './ai-mutation-operation.types';

/**
 * The target of an approval card, built the same way by every operation that changes one record: the
 * record's id from the preview, its reference and its title from the values the operation read before
 * the change, kept only while they are strings (a preview stored without them shows an unnamed card).
 */
export function previewTarget(
  preview: AiMutationPreview,
  entityType: AiMutationPreviewPresentation['target']['entity_type'],
): AiMutationPreviewPresentation['target'] {
  const current = preview.current_values ?? {};
  return {
    entity_type: entityType,
    entity_id: preview.target_entity_id ?? null,
    ref: typeof current.target_ref === 'string' ? current.target_ref : null,
    title: typeof current.target_title === 'string' ? current.target_title : null,
  };
}