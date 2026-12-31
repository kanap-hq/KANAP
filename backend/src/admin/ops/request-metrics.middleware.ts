import { Request, Response, NextFunction } from 'express';
import { OpsMetricsStore } from './ops-metrics.store';

/**
 * Express middleware that captures request timing and status for every HTTP request.
 * Must be registered BEFORE tenancy middleware in main.ts so it wraps the entire
 * NestJS pipeline — including guards (where 429/401/403 are thrown).
 */
/** The routes left out of the request metrics: orchestrator and monitoring probes. */
export const METRICS_SKIPPED_ROUTES = new Set(['/health', '/api/health', '/health/ready', '/api/health/ready', '/ops/metrics']);

/** The label of every request no route answers, whatever its address: the address is the caller's text. */
export const UNMATCHED_ROUTE = '(unmatched)';

/** The routes the authentication figures count, kept by name when a request is refused before its route is found. */
const NAMED_BEFORE_ROUTING = new Set(['/auth/login', '/auth/refresh']);

export function createRequestMetricsMiddleware(store: OpsMetricsStore) {
  return (req: Request, res: Response, next: NextFunction) => {
    const start = Date.now();

    res.on('finish', () => {
      const latencyMs = Date.now() - start;
      // req.route is populated by Express/NestJS after routing completes.
      // Without one (an unknown address, a request refused before routing), one label for all.
      const path = req.originalUrl?.split('?', 1)[0] || req.path;
      const route = (req as any).route?.path
        ? `${req.baseUrl || ''}${(req as any).route.path}`
        : NAMED_BEFORE_ROUTING.has(path) ? path : UNMATCHED_ROUTE;

      // Skip static/health noise (liveness and readiness probes), and the monitoring probe of the ops metrics
      if (METRICS_SKIPPED_ROUTES.has(route) || METRICS_SKIPPED_ROUTES.has(path)) return;

      // Capture error info from NestJS-attached error (if any)
      let errorType: string | undefined;
      let errorMessage: string | undefined;
      if (res.statusCode >= 500) {
        const err = (res as any).__opsError;
        if (err) {
          errorType = err.constructor?.name || 'UnknownError';
          errorMessage = typeof err.message === 'string' ? err.message.slice(0, 200) : undefined;
        } else {
          errorType = `HTTP ${res.statusCode}`;
        }
      }

      store.record({
        ts: Date.now(),
        method: req.method,
        route,
        statusCode: res.statusCode,
        latencyMs,
        errorType,
        errorMessage,
      });
    });

    next();
  };
}

/**
 * NestJS exception filter hook — attach error details to response for the
 * metrics middleware to pick up. This is called from the global exception filter.
 */
export function attachErrorToResponse(res: Response, error: unknown): void {
  (res as any).__opsError = error;
}
