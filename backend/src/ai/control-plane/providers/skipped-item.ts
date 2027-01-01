import { aiTicketMaxImageBytes } from '../../../installation/ai-installation-settings';
import { AdapterResult, AdapterSkipReason, TicketAttachmentReadResult } from './provider.types';

const SUPPORTED_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

/**
 * The answer of a tool that leaves the requested item aside while its provider works. The
 * dispatcher records the call as skipped, and the run keeps its result.
 */
export function skippedItem<T>(skipReason: AdapterSkipReason, message: string): AdapterResult<T> {
  const errorCode = skipReason === 'right_missing' ? 'forbidden'
    : skipReason === 'not_linked' || skipReason === 'gone' ? 'not_found' : 'invalid_response';
  return { ok: false, errorCode, message, retryable: false, skipReason };
}

export function normalizeMimeType(value: string | null | undefined): string {
  return String(value || 'application/octet-stream').split(';')[0].trim().toLowerCase();
}

export function isSupportedImageType(mimeType: string | null | undefined): boolean {
  return SUPPORTED_IMAGE_MIME_TYPES.has(normalizeMimeType(mimeType));
}

/** An attachment that was read, or a skipped one when the agents do not take its format or size. */
export function withReadableImage(result: AdapterResult<TicketAttachmentReadResult>): AdapterResult<TicketAttachmentReadResult> {
  if (!result.ok) return result;
  const mimeType = normalizeMimeType(result.data.mimeType);
  if (!isSupportedImageType(mimeType)) return skippedItem('format', `unsupported MIME type ${mimeType}.`);
  const maxBytes = aiTicketMaxImageBytes();
  return result.data.sizeBytes > maxBytes ? skippedItem('too_large', `image exceeds ${maxBytes} bytes.`) : result;
}
