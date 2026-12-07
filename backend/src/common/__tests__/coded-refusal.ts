import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { HttpException } from '@nestjs/common';
import type { QueryRunner } from 'typeorm';

/** A refusal the screen translates: its status, code and English sentence, and its field and values when it has them. */
export type CodedRefusal = {
  status: number;
  code: string;
  message: string;
  field?: string;
  params?: Record<string, unknown>;
};

/**
 * `run` is refused with this code and these values, under the status, the English sentence and the
 * field the route always answered with. With a runner, the refusal is rolled back to a savepoint so
 * the transaction goes on.
 */
export async function expectCodedRefusal(expected: CodedRefusal, run: () => Promise<unknown>, runner?: QueryRunner): Promise<void> {
  const savepoint = `coded_${randomUUID().replace(/-/g, '')}`;
  if (runner) await runner.query(`SAVEPOINT ${savepoint}`);
  const error = await run().then(() => null, (caught: unknown) => caught);
  if (runner) await runner.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
  assert.ok(error instanceof HttpException, `${expected.code}: refused`);
  assert.equal(error.getStatus(), expected.status, `${expected.code}: status`);
  assert.equal(error.message, expected.message, `${expected.code}: message`);
  const body = error.getResponse() as Record<string, unknown>;
  assert.equal(body.statusCode, expected.status, `${expected.code}: status in the body`);
  assert.equal(body.error, expected.status === 409 ? 'Conflict' : 'Bad Request', `${expected.code}: error`);
  assert.equal(body.code, expected.code, expected.message);
  assert.equal(body.message, expected.message, `${expected.code}: message in the body`);
  assert.equal(body.field, expected.field, `${expected.code}: field`);
  assert.deepEqual(body.params, expected.params, `${expected.code}: params`);
}
