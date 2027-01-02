import { BadRequestException, HttpStatus } from '@nestjs/common';

export const NAME_REQUIRED_MESSAGE = 'Name is required.';

/** A 400 that names the field and carries the code the screens word it with (`errors:<code>`). */
function requiredException(code: string, field: string, message: string): BadRequestException {
  return new BadRequestException({ statusCode: HttpStatus.BAD_REQUEST, error: 'Bad Request', code, field, message });
}

/** The refusal of an empty name. */
export function nameRequiredException(field = 'name'): BadRequestException {
  return requiredException('name_required', field, NAME_REQUIRED_MESSAGE);
}

/** The refusal of an empty code the person types (a dimension, a cost center, a calendar). */
export function codeRequiredException(): BadRequestException {
  return requiredException('code_required', 'code', 'Code is required.');
}

/** Refuses an empty name, spaces only included. An update that does not send it keeps the stored one. */
export function assertNameGiven(name: unknown, mode: 'create' | 'update', field?: string): void {
  if (mode === 'update' && name === undefined) return;
  if (typeof name !== 'string' || !name.trim()) throw nameRequiredException(field);
}
