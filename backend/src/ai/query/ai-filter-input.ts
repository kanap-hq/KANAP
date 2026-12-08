import { BadRequestException } from '@nestjs/common';

// The readers of a filter's input, shared by the queries that read a filter model: the models as
// the model sends them, a date cut to its day, a value that is a number. Each one refuses what it
// cannot read with the message the assistant shows.

export const DATE_OPS: Record<string, string> = { equals: '=', notEqual: '<>', greaterThan: '>', lessThan: '<' };

export const NUMBER_OPS: Record<string, string> = {
  equals: '=',
  notEqual: '<>',
  greaterThan: '>',
  greaterThanOrEqual: '>=',
  lessThan: '<',
  lessThanOrEqual: '<=',
};

export function filterModels(raw: unknown): Record<string, any> {
  if (raw == null || raw === '') return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      throw new BadRequestException('filters must be valid JSON.');
    }
  }
  return typeof raw === 'object' ? raw as Record<string, any> : {};
}

export function day(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(text) || Number.isNaN(Date.parse(text.slice(0, 10)))) {
    throw new BadRequestException(`"${text}" is not a date (YYYY-MM-DD).`);
  }
  return text.slice(0, 10);
}

export function finite(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new BadRequestException(`"${String(value)}" is not a number.`);
  return n;
}
