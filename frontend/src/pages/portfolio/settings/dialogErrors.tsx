import type { KeyboardEvent } from 'react';
import { Typography } from '@mui/material';
import type { TFunction } from 'i18next';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';

/** Enter in a row of a list inside a dialog moves nothing and saves nothing: the dialog saves from its name. */
export function keepEnterInRow(event: KeyboardEvent<HTMLElement>) {
  if (event.key === 'Enter') event.preventDefault();
}

/**
 * The sentence of a refused save that is not a taken name: the translated refusal when the answer
 * carries a code (or is a refused right, a failure of the server or of the network), else the
 * screen's own sentence. A plain server sentence is never shown as is.
 */
export function saveRefusal(error: unknown, t: TFunction, fallback: string): string {
  const response = (error as { response?: { status?: number; data?: { code?: unknown } } } | null)?.response;
  const translated = !response
    || response.status === 403
    || (typeof response.status === 'number' && response.status >= 500)
    || (typeof response.data?.code === 'string' && response.data.code.trim() !== '');
  return translated ? getApiErrorMessage(error, t, fallback) : fallback;
}

/** A refused save that is not a taken name, in the dialog's footer. */
export function SaveRefusal({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <Typography role="alert" sx={{ fontSize: 12, color: 'kanap.danger' }}>
      {message}
    </Typography>
  );
}
