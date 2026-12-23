import { BadRequestException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';

/**
 * PostgreSQL holds no null character: a search, a filter or a written value
 * that carries one fails with SQLSTATE 22021 (text, byte `0x00`) or 22P05
 * (jsonb, `\u0000`). That answer is a 400 `NULL_CHARACTER` instead of a 500.
 * Another invalid byte sequence, and any other database error, stay a 500.
 *
 * As with an invalid identifier, the database error does not say whether the
 * value came from the client or from the server.
 */
export const NULL_CHARACTER_CODE = 'NULL_CHARACTER';
export const NULL_CHARACTER_MESSAGE = 'Text cannot hold a null character.';

type DriverError = { code?: unknown; message?: unknown; detail?: unknown };

/** A 400 for a refused null character, or null for any other error. */
export function mapNullCharacterError(exception: unknown): BadRequestException | null {
  if (!(exception instanceof QueryFailedError)) return null;
  const driverError = exception.driverError as DriverError | undefined;
  // The byte and the escape are written as such whatever the language of the server's messages.
  const refused = (driverError?.code === '22021' && /\b0x00\b/.test(String(driverError.message)))
    || (driverError?.code === '22P05' && String(driverError.detail).includes('\\u0000'));
  if (!refused) return null;
  return new BadRequestException({ code: NULL_CHARACTER_CODE, message: NULL_CHARACTER_MESSAGE });
}

/** One warning line: method, path (without the query, which holds the value) and the answer. */
export function nullCharacterLogLine(req: { method?: string; originalUrl?: string; url?: string } | undefined): string {
  const path = String(req?.originalUrl ?? req?.url ?? '').split('?')[0];
  return `[db] ${req?.method ?? ''} ${path}: null character answered 400 ${NULL_CHARACTER_CODE}`;
}
