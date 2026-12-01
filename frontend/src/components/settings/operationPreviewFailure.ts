import type { TFunction } from 'i18next';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';

/** A failed preview in words, and whether trying again can help. */
export type PreviewFailure = { message: string; retry: boolean };

/**
 * The words of a failed preview. A refusal of the options (a 4xx the page does not know) reads
 * `refused`, in the person's language: the server's sentence is in English, and the same options get
 * the same refusal, so no retry is offered. A refusal of the access (403) or another operation running
 * (409) keeps its translated sentence; a 409 ends, so it may be tried again. With no answer or a 5xx:
 * `fallback`, and a retry.
 */
export function previewFailure(error: unknown, t: TFunction, words: { fallback: string; refused: string }): PreviewFailure {
  const status = (error as { response?: { status?: unknown } } | null)?.response?.status;
  if (typeof status !== 'number' || status >= 500 || status < 400) return { message: words.fallback, retry: true };
  if (status === 403 || status === 409) return { message: getApiErrorMessage(error, t, words.fallback), retry: status === 409 };
  return { message: words.refused, retry: false };
}
