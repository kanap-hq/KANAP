import { AiMutationPreview } from '../aiTypes';

export function isMutationPreview(value: unknown): value is AiMutationPreview {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return typeof candidate.preview_id === 'string'
    && typeof candidate.status === 'string'
    && typeof candidate.tool_name === 'string'
    && candidate.target != null
    && candidate.changes != null;
}

export function extractMutationPreviews(value: unknown): AiMutationPreview[] {
  if (isMutationPreview(value)) {
    return [value];
  }
  if (!value || typeof value !== 'object') {
    return [];
  }
  const previews = (value as Record<string, unknown>).previews;
  return Array.isArray(previews)
    ? previews.filter(isMutationPreview)
    : [];
}

/** Bytes as the chat shows them: "840 B", "12 KB", "1.4 MB". */
export function formatAttachmentSize(size: number): string {
  if (!Number.isFinite(size) || size <= 0) return '';
  if (size >= 1024 * 1024) return `${Math.round((size / (1024 * 1024)) * 10) / 10} MB`;
  if (size >= 1024) return `${Math.round(size / 1024)} KB`;
  return `${size} B`;
}