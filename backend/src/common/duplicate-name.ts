import { BadRequestException, ConflictException, HttpStatus } from '@nestjs/common';

/** What the screen words a taken value with (`errors:<code>`), and the field it shows it under. */
type TakenRefusal = { code: string; params?: Record<string, unknown>; field?: string };

/**
 * The refusal of a value another record already holds (a code, a name, an address), with the code
 * and values the screens translate it with. The status, the English message and the field are those
 * the route always answered with: the assistant, the imports and the specs read the message.
 */
export function takenRefusal(status: HttpStatus.BAD_REQUEST, message: string, taken: TakenRefusal): BadRequestException;
export function takenRefusal(status: HttpStatus.CONFLICT, message: string, taken: TakenRefusal): ConflictException;
export function takenRefusal(
  status: HttpStatus.BAD_REQUEST | HttpStatus.CONFLICT,
  message: string,
  taken: TakenRefusal,
): BadRequestException | ConflictException {
  const body = {
    statusCode: status,
    error: status === HttpStatus.CONFLICT ? 'Conflict' : 'Bad Request',
    message,
    ...(taken.field ? { field: taken.field } : {}),
    code: taken.code,
    ...(taken.params ? { params: taken.params } : {}),
  };
  return status === HttpStatus.CONFLICT ? new ConflictException(body) : new BadRequestException(body);
}

/**
 * The refusal of a name another record already has (whatever its case where the name is unique
 * ignoring case): the same answer as the database's unique key (409 `duplicate`, see
 * `filters/database-error.mapping.ts`), with a message that names what is taken. The pages show
 * their translated message under the name field.
 */
export function duplicateNameException(message: string): ConflictException {
  return new ConflictException({
    statusCode: HttpStatus.CONFLICT,
    error: 'Conflict',
    code: 'duplicate',
    message,
  });
}
