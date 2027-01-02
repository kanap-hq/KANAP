import { BadRequestException, HttpStatus } from '@nestjs/common';

export const NAME_REQUIRED_MESSAGE = 'Name is required.';

/** The refusal of an empty name: the field it names, and the code the screens word it with (`errors:name_required`). */
export function nameRequiredException(field = 'name'): BadRequestException {
  return new BadRequestException({
    statusCode: HttpStatus.BAD_REQUEST,
    error: 'Bad Request',
    code: 'name_required',
    field,
    message: NAME_REQUIRED_MESSAGE,
  });
}

/** Refuses an empty name, spaces only included. An update that does not send it keeps the stored one. */
export function assertNameGiven(name: unknown, mode: 'create' | 'update', field?: string): void {
  if (mode === 'update' && name === undefined) return;
  if (typeof name !== 'string' || !name.trim()) throw nameRequiredException(field);
}
