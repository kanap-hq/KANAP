import { BadRequestException } from '@nestjs/common';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A list filter of a query string: one value, or several comma separated under the same name
 * (`status=active,frozen`). Absent or empty: no value, so no filter. A key given twice, a value
 * outside `allowed` (`'uuid'`: any id) or a value named twice answers 400. Ids come back in lower
 * case.
 */
export function queryValues<T extends string>(raw: unknown, key: string, allowed: readonly T[] | 'uuid'): T[] {
  if (raw === undefined || raw === null || raw === '') return [];
  if (typeof raw !== 'string') throw new BadRequestException(`${key} must be given once.`);
  const values = raw.split(',').map((part) => part.trim());
  for (const value of values) {
    if (allowed === 'uuid' ? !UUID.test(value) : !(allowed as readonly string[]).includes(value)) {
      throw new BadRequestException(
        allowed === 'uuid' ? `${key} must be ids, comma separated.` : `${key} must be one of ${allowed.join(', ')}, comma separated.`,
      );
    }
  }
  const named = allowed === 'uuid' ? values.map((value) => value.toLowerCase()) : values;
  if (new Set(named).size !== named.length) throw new BadRequestException(`${key} names a value twice.`);
  return named as T[];
}
