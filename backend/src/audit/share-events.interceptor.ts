import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { from, Observable } from 'rxjs';
import { map, mergeMap } from 'rxjs/operators';
import type { EntityManager } from 'typeorm';
import { writeAuditLog } from './audit.service';
import { isAuditUuid } from './audit-parent-rules';
import type { RecordHistoryTable } from './record-history.inventory';
import { handlerRoutePaths, shareEventEntry, shareRecordTable } from './security-events';

/**
 * The one place every "Send link" (`POST <object>/:id/share`) is recorded: the decorator
 * `ShareRateLimit()` places this interceptor on all twelve share routes, and it writes one `share`
 * row to the tenant's audit log (security-events.ts) once the send has gone out: the record, the
 * person, how many people the mail went to, and the address and the browser the send came from. No
 * recipient address and no message.
 *
 * The receipt is the row's, not the person's: the services answer with it and the interceptor stops
 * it here, so the answer that leaves the route is the handler's own without `record_id` and
 * `mailed_to` (`withoutReceipt`). A count under the list the person sent would otherwise tell them
 * that one of the accounts they named gets no mail.
 *
 * Registered by the decorator, so it runs inside the global pipeline (request-pipeline.ts): the row
 * is written in the request's tenant transaction, after the handler and before TenantInterceptor
 * commits it, and it lets the answer through only once the row is written. The guards run first, so
 * a send refused on its right or on the recipient budgets writes nothing; a body the route refuses
 * (no recipient, too many) fails its handler and writes nothing either. A route without a tenant
 * transaction writes nothing either.
 */
@Injectable()
export class ShareEventsInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req: any = context.switchToHttp().getRequest();
    if (!req || typeof req !== 'object') return next.handle();
    const route = shareRouteOf(context);
    if (!route) return next.handle();
    return next.handle().pipe(mergeMap((value) => from(recordShare(req, route, value)).pipe(map(() => withoutReceipt(value)))));
  }
}

const logger = new Logger('ShareEventsInterceptor');

type ShareRoute = { path: string; recordTable: RecordHistoryTable };

/** The route and the audit table of the record it names, undefined for a share route the map does not know. */
function shareRouteOf(context: ExecutionContext): ShareRoute | undefined {
  const path = handlerRoutePaths(context.getClass(), context.getHandler())[0];
  const recordTable = path ? shareRecordTable(path) : undefined;
  return path && recordTable ? { path, recordTable } : undefined;
}

/**
 * Writes the `share` row of the request's send, now, in the request transaction: nothing when the
 * handler did not report the record it sent and the number of people its mail went to
 * (`shareReceipt`; the server log says so, the answer goes through), or when the request has no
 * tenant transaction left.
 */
async function recordShare(req: any, { path, recordTable }: ShareRoute, result: unknown): Promise<void> {
  const receipt = shareReceipt(result);
  if (!receipt) {
    // A share service added without the receipt keys would never be recorded: make it audible.
    logger.warn(`the answer of ${path} carries no receipt (record_id, mailed_to): the send was not written to the audit log`);
    return;
  }
  const runner = req.queryRunner;
  const manager: EntityManager | undefined = runner && !runner.isReleased ? runner.manager : undefined;
  if (!manager || !req.tenant?.id) {
    // Committed before the row could be written: say so, a send must not go unrecorded unnoticed.
    if (req.tenant?.id) logger.warn('a link send was committed before its audit row was written');
    return;
  }
  await writeAuditLog(
    manager,
    shareEventEntry({ recordTable, recordId: receipt.recordId, recipients: receipt.recipients, userId: senderOf(req) }, req),
  );
}

function senderOf(req: any): string | null {
  return typeof req.user?.sub === 'string' && req.user.sub ? req.user.sub : null;
}

/**
 * What a share handler reports in its answer: the record it sent the link to and how many people
 * the mail went to (the persons of the workspace it could reach, then every address it typed). The
 * count is the one the send reached, not the one of the request body: a person of the workspace
 * whose account cannot be sent a mail is left out of it.
 */
export type ShareReceipt = { recordId: string; recipients: number };

/**
 * The answer the person gets: what the handler answered, without the two keys of the receipt
 * (`record_id`, `mailed_to`), which the audit row reads and the screen does not. Everything else
 * stays, `cannot_open` included. A value that is no object goes through as it is, and an answer with
 * no receipt (the case the server log warns of) leaves with its own content untouched.
 */
export function withoutReceipt(result: unknown): unknown {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return result;
  const answer = { ...(result as Record<string, unknown>) };
  delete answer.record_id;
  delete answer.mailed_to;
  return answer;
}

/**
 * The receipt of a share answer, null when the answer reports no record or no count: the keys every
 * share handler answers with (`record_id`, `mailed_to`).
 */
export function shareReceipt(result: unknown): ShareReceipt | null {
  if (!result || typeof result !== 'object') return null;
  const answer = result as Record<string, unknown>;
  const recipients = answer.mailed_to;
  if (!isAuditUuid(answer.record_id)) return null;
  if (typeof recipients !== 'number' || !Number.isSafeInteger(recipients) || recipients < 0) return null;
  return { recordId: answer.record_id as string, recipients };
}