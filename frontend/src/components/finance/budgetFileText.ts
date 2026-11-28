import type { TFunction } from 'i18next';
import { dataAccessSentence, getApiErrorMessage } from '../../utils/apiErrorMessage';
import { BudgetFileFailure, BudgetFileSentence, DECODE_SENTENCE_CODES, OLD_LAYOUT_SENTENCE, XLSX_TOO_LARGE_START } from './budgetFile';

type Translate = (key: string, options?: Record<string, unknown>) => string;

const K = 'operations.budgetFile.';

/** A server sentence the dialog has in the screen language, or the sentence as the server wrote it. */
export function serverSentence(text: string, t: Translate): string {
  if (text === OLD_LAYOUT_SENTENCE) return t(`${K}oldLayout`);
  const code = DECODE_SENTENCE_CODES[text] ?? (text.startsWith(XLSX_TOO_LARGE_START) ? 'XLSX_TOO_LARGE' : undefined);
  if (code) return t(`errors:${code}`, { defaultValue: text });
  // A line refused for the person's data access: its sentence in the screen language.
  return dataAccessSentence(text, t) ?? text;
}

/** A sentence of the check in the screen language: by its code, else as `serverSentence` reads it. */
export function checkSentence(sentence: BudgetFileSentence, t: Translate): string {
  if (sentence.code) return t(`errors:${sentence.code}`, { ...sentence.params, defaultValue: sentence.message });
  return serverSentence(sentence.message, t);
}

/** The sentence a dialog shows for a failed export, check or load. Never raw error text. */
export function failureText(failure: BudgetFileFailure, t: Translate, action: 'export' | 'check' | 'load'): string {
  switch (failure.kind) {
    case 'running':
      return t(`${K}running`);
    case 'busy':
      return failure.seconds ? t(`${K}busyAfter`, { count: failure.seconds }) : t(`${K}busy`);
    case 'tooLarge':
      return t(`${K}tooLarge`);
    case 'stale':
      return t(`${K}stale`);
    case 'forbidden':
      return t(`${K}forbidden`);
    case 'dataAccess':
      return dataAccessSentence(failure.text, t) ?? (failure.text || t(`${K}forbidden`));
    case 'frozen':
      return getApiErrorMessage(failure.refusal, t as TFunction, t(`${K}${action}Failed`));
    case 'message':
      return serverSentence(failure.text, t);
    default:
      return t(`${K}${action}Failed`);
  }
}
