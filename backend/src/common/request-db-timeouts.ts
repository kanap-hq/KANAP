import { ExecutionContext, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { QueryRunner } from 'typeorm';
import { DatabaseConnectionError } from './filters/database-error.mapping';

/**
 * Bounded waits of the request transaction (plan planning/perf-scale, lot 1D).
 *
 * Without them a request that meets a row held by a long operation waits until
 * that operation ends (up to the proxy's 300 s), holding one of the pool's
 * connections shared by every tenant. The request transaction therefore runs
 * with, as `SET LOCAL` (they end with the transaction):
 * - lock_timeout: a write waiting longer for a row lock gives up (55P03,
 *   answered 503 `busy`; the autosave retries it);
 * - statement_timeout: one statement running longer is cancelled (57014,
 *   503 `busy`);
 * - idle_in_transaction_session_timeout: a transaction left idle longer (a
 *   handler stuck in JavaScript or waiting on an outside service while it
 *   holds its transaction) is ended by the server, its locks released.
 *
 * Defaults 5 s / 30 s / 60 s, overridable by environment (milliseconds, 0 =
 * no limit): DB_LOCK_TIMEOUT_MS, DB_STATEMENT_TIMEOUT_MS,
 * DB_IDLE_IN_TRANSACTION_TIMEOUT_MS. A legitimately long route raises them with
 * `@LongRunningRequest({...})`; a value there never lowers the default.
 *
 * A file upload (`multipart/form-data`) gets the idle limit of outside work
 * (10 min) whatever its route: TenantInitGuard opens the transaction before
 * the route's FileInterceptor reads the body, so the whole upload counts as
 * idle in transaction (a 20 MB file on a slow line takes minutes). Reading the
 * body before the transaction would need every upload route rewired (the
 * permission checks run in the transaction, before the route's interceptors);
 * the transaction holds no row lock while the body arrives, only its
 * connection, as for any other outside work.
 */
export type RequestDbTimeouts = {
  lockTimeoutMs: number;
  statementTimeoutMs: number;
  idleInTransactionTimeoutMs: number;
};

export const DEFAULT_REQUEST_DB_TIMEOUTS: Readonly<RequestDbTimeouts> = Object.freeze({
  lockTimeoutMs: 5_000,
  statementTimeoutMs: 30_000,
  idleInTransactionTimeoutMs: 60_000,
});

const ENV: Record<keyof RequestDbTimeouts, string> = {
  lockTimeoutMs: 'DB_LOCK_TIMEOUT_MS',
  statementTimeoutMs: 'DB_STATEMENT_TIMEOUT_MS',
  idleInTransactionTimeoutMs: 'DB_IDLE_IN_TRANSACTION_TIMEOUT_MS',
};

export const REQUEST_DB_TIMEOUTS_KEY = 'kanap:requestDbTimeouts';

/** Raises the bounded waits of the route's request transaction (see the module comment). */
export const LongRunningRequest = (timeouts: Partial<RequestDbTimeouts>) => SetMetadata(REQUEST_DB_TIMEOUTS_KEY, timeouts);

/**
 * CSV imports, budget column copy and clear, allocation copy, year copy of
 * master data, freeze / unfreeze (FX pinning over every line of the year),
 * bulk delete of budget lines: all or nothing over many rows.
 * - lock 30 s: such an operation would rather wait for a user's save in
 *   flight than fail and lose its work; a save that meets the operation still
 *   gives up after the default 5 s (and its autosave retries);
 * - statement 2 min: one statement may cover every row (a cascade delete of
 *   lines and their months, a set-based insert);
 * - idle 5 min: parsing and checking a large file in JavaScript happens
 *   between two statements of the open transaction.
 */
export const BULK_WRITE_TIMEOUTS: Readonly<Partial<RequestDbTimeouts>> = Object.freeze({
  lockTimeoutMs: 30_000,
  statementTimeoutMs: 120_000,
  idleInTransactionTimeoutMs: 300_000,
});

/**
 * Outside work while the request transaction waits idle: the Microsoft Graph
 * directory sync, pandoc document rendering, Stripe calls (its client waits up
 * to 80 s per attempt). A route that needs nothing of its transaction meanwhile
 * gives its connection back instead (`createRequestReleaseConnection`). Only
 * the idle limit is raised (10 min). The transaction may hold a lock meanwhile:
 * `POST /billing/pay-invoice` holds the tenant's billing lock (shared with the
 * Stripe webhook) during its Stripe calls. A request waiting for that lock
 * still gives up after the default lock wait (the second call of a payment is
 * answered 409 INVOICE_PAYMENT_IN_PROGRESS).
 */
export const OUTSIDE_WORK_TIMEOUTS: Readonly<Partial<RequestDbTimeouts>> = Object.freeze({
  idleInTransactionTimeoutMs: 600_000,
});

/**
 * Tenant deletion: the purge runs in its own transaction and deletes every
 * stored file, one storage call each, while the platform request transaction
 * waits idle (30 min).
 */
export const TENANT_PURGE_TIMEOUTS: Readonly<Partial<RequestDbTimeouts>> = Object.freeze({
  idleInTransactionTimeoutMs: 1_800_000,
});

function parseMs(raw: string | undefined, fallback: number): number {
  if (raw == null || raw.trim() === '') return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

/** The defaults, after the environment overrides (an invalid value keeps the built-in default). */
export function requestDbTimeoutDefaults(env: NodeJS.ProcessEnv = process.env): RequestDbTimeouts {
  return {
    lockTimeoutMs: parseMs(env[ENV.lockTimeoutMs], DEFAULT_REQUEST_DB_TIMEOUTS.lockTimeoutMs),
    statementTimeoutMs: parseMs(env[ENV.statementTimeoutMs], DEFAULT_REQUEST_DB_TIMEOUTS.statementTimeoutMs),
    idleInTransactionTimeoutMs: parseMs(env[ENV.idleInTransactionTimeoutMs], DEFAULT_REQUEST_DB_TIMEOUTS.idleInTransactionTimeoutMs),
  };
}

/** The longer of two waits, 0 meaning no limit. */
function longer(a: number, b: number | undefined): number {
  if (b == null || !Number.isInteger(b) || b < 0) return a;
  if (a === 0 || b === 0) return 0;
  return Math.max(a, b);
}

/** A request whose body multer reads after the guards (a file upload). */
export function isMultipartRequest(req: { headers?: Record<string, unknown> } | null | undefined): boolean {
  const type = req?.headers?.['content-type'];
  return typeof type === 'string' && /^\s*multipart\/form-data\b/i.test(type);
}

/**
 * The defaults raised by the route's `@LongRunningRequest` (handler first,
 * then controller), and for a file upload by the idle limit of outside work
 * (see the module comment).
 */
export function resolveRequestDbTimeouts(
  reflector: Reflector,
  context: ExecutionContext,
  defaults: RequestDbTimeouts = requestDbTimeoutDefaults(),
): RequestDbTimeouts {
  const declared = reflector.getAllAndOverride<Partial<RequestDbTimeouts> | undefined>(REQUEST_DB_TIMEOUTS_KEY, [
    context.getHandler(),
    context.getClass(),
  ]);
  const req = typeof context.switchToHttp === 'function' ? context.switchToHttp().getRequest() : undefined;
  const upload = isMultipartRequest(req) ? OUTSIDE_WORK_TIMEOUTS : undefined;
  if (!declared && !upload) return defaults;
  const raised = (key: keyof RequestDbTimeouts) => longer(longer(defaults[key], declared?.[key]), upload?.[key]);
  return {
    lockTimeoutMs: raised('lockTimeoutMs'),
    statementTimeoutMs: raised('statementTimeoutMs'),
    idleInTransactionTimeoutMs: raised('idleInTransactionTimeoutMs'),
  };
}

/**
 * Takes the request's connection from the pool. A failure (the pool timed out
 * waiting for a free connection, the database is unreachable) becomes a
 * DatabaseConnectionError, answered 503 `busy` instead of a 500.
 */
export async function connectRequestRunner(runner: QueryRunner): Promise<void> {
  try {
    await runner.connect();
  } catch (error) {
    await runner.release().catch(() => undefined);
    throw new DatabaseConnectionError('no connection', { cause: error });
  }
}

/**
 * Opens the request transaction on the runner: the tenant and the bounded
 * waits, all transaction-local, in one round trip. The request keeps the
 * waits (`req._requestDbTimeouts`, see `rememberRequestDbTimeouts`) so a
 * runner opened later for it (`import-connection.ts`) gets the same ones.
 */
export async function startTenantTransaction(runner: QueryRunner, tenantId: string, timeouts: RequestDbTimeouts): Promise<void> {
  await runner.startTransaction();
  await runner.query(
    `SELECT set_config('app.current_tenant', $1, true),
            set_config('lock_timeout', $2, true),
            set_config('statement_timeout', $3, true),
            set_config('idle_in_transaction_session_timeout', $4, true)`,
    [tenantId, String(timeouts.lockTimeoutMs), String(timeouts.statementTimeoutMs), String(timeouts.idleInTransactionTimeoutMs)],
  );
}

/** Keeps the request's waits on it, for a runner opened later in the same request. */
export function rememberRequestDbTimeouts(req: any, timeouts: RequestDbTimeouts): void {
  if (req && typeof req === 'object') req._requestDbTimeouts = timeouts;
}

/** The waits the request's transaction was opened with, or the defaults. */
export function requestDbTimeoutsOf(req: any): RequestDbTimeouts {
  return (req?._requestDbTimeouts as RequestDbTimeouts | undefined) ?? requestDbTimeoutDefaults();
}
